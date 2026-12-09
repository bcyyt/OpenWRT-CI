#!/bin/sh
# topoext-poll — Carbon 拓扑外置 SNMP 节点轮询器（IK-S3009MT 交换机等）
# 由 cron */1 触发; 读 /etc/config/topo-ext 的 type=snmp 节点,
# snmpget/snmpwalk 采集 sysName/sysDescr/ifTable/每口octets → /tmp/topoext/<ip>.json
# SFP 口(uci password 可选)再抓交换机 Web /sfp.json 解析 A0h 厂商/型号/序列。
# rpcd 端 luci.carbon_topology 只读缓存; 5 秒级实时速率由 rpcd swlive 方法现测。
# SPDX-License-Identifier: MIT

OUT="/tmp/topoext"
SNMP_TIMEOUT="2"
SNMP_RETRIES="1"

mkdir -p "$OUT"

hex_ascii() { # $1=hex串(可含空格) $2=起 $3=长 → stdout ASCII(去尾空格)
        echo "$1" | tr -d ' \r\n' | cut -c $(( $2 * 2 + 1 ))-$(( ( $2 + $3 ) * 2 )) \
        | sed 's/../\\x&/g' | xargs -0 printf '%b' 2>/dev/null | sed 's/[[:space:]]*$//'
}

poll_node() {
        local node="$1" ip comm name pass
        ip=$(uci -q get topo-ext.$node.ip)
        comm=$(uci -q get topo-ext.$node.community)
        name=$(uci -q get topo-ext.$node.name)
        pass=$(uci -q get topo-ext.$node.password)
        [ -n "$ip" ] && [ -n "$comm" ] || return 0

        local tmp="$OUT/.$ip.tmp"

        # 系统名(离线探测哨: 取不到即跳过, 不覆盖旧缓存)
        local sysname sysdescr
        sysname=$(snmpget -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.1.5.0 2>/dev/null | tr -d '"')
        [ -n "$sysname" ] || { rm -f "$tmp"; return 0; }
        sysdescr=$(snmpget -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.1.1.0 2>/dev/null | tr -d '"')

        # 学习 MAC 私有列(31.1.1.1.20): 整列一次 walk(1 个进程替代 9 个),
        # OID 带端口序, Hex-STRING 多行续行由 awk 归并; 空口("")自然为空
        local macmap AWKMAC
        AWKMAC='/\.20\.[0-9]+ = / {
                        if (port != "") print port, hex
                        port = 0; hex = ""
                        if (match($0, /\.20\.[0-9]+/)) {
                                s = substr($0, RSTART + 4, RLENGTH - 4)
                                port = s + 0
                        }
                        if (idx = index($0, "Hex-STRING: ")) {
                                hex = substr($0, idx + 12)
                                gsub(/ /, "", hex)
                        }
                        next
                }
                port > 0 && /^[0-9A-Fa-f ]+$/ {
                        t = $0
                        gsub(/ /, "", t)
                        hex = hex t
                }
                END { if (port != "") print port, hex }'
        macmap=$(snmpwalk -v2c -c "$comm" -m '' -t $SNMP_TIMEOUT -r $SNMP_RETRIES \
                        "$ip" 1.3.6.1.2.1.31.1.1.1.20 2>/dev/null | awk "$AWKMAC")
$(snmpwalk -v2c -c "$comm" -m '' -Ov -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.31.1.1.1.20 2>/dev/null)
MACTAB

        # ifTable: ifDescr(2) / ifOperStatus(8) / ifSpeed(5)
        local descr status speed
        descr=$(snmpwalk -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.2.2.1.2 2>/dev/null | tr -d '"')
        status=$(snmpwalk -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.2.2.1.8 2>/dev/null)
        speed=$(snmpwalk -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.2.2.1.5 2>/dev/null)

        [ -n "$descr" ] || return 0

        local dl sl pl
        dl=$(echo "$descr" | wc -l)
        sl=$(echo "$status" | wc -l)
        pl=$(echo "$speed" | wc -l)
        [ "$dl" = "$sl" ] && [ "$dl" = "$pl" ] || return 0   # 三表行数不齐, 放弃本次

        # 每口 octets(10=入/16=出): 一轮 walk 全拿, 与上次采样差分得分钟级均值
        local ino outo oct_dir="$OUT/$ip.oct" now prev pt pin pout
        ino=$(snmpwalk -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.2.2.1.10 2>/dev/null)
        outo=$(snmpwalk -v2c -c "$comm" -m '' -Ovq -t $SNMP_TIMEOUT -r $SNMP_RETRIES "$ip" 1.3.6.1.2.1.2.2.1.16 2>/dev/null)
        now=$(date +%s)
        prev=""; [ -f "$oct_dir" ] && prev=$(cat "$oct_dir" 2>/dev/null)
        pt=$(echo "$prev" | sed -n 's/^ts://p')
        pin=$(echo "$prev" | sed -n 's/^i://p')
        pout=$(echo "$prev" | sed -n 's/^o://p')
        echo "ts:$now" > "$oct_dir"
        echo "i:$(echo "$ino" | tr '\n' ' ')" >> "$oct_dir"
        echo "o:$(echo "$outo" | tr '\n' ' ')" >> "$oct_dir"

        # 交换机管理MAC对应本机端口(bridge fdb) → 拓扑"lan1 ↔ Port7"提示
        RPORT=""
        SWMAC=$(awk -v ip="$ip" '$1==ip && $3=="0x2" {print $4; exit}' /proc/net/arp 2>/dev/null)
        if [ -n "$SWMAC" ]; then
                FDBL=$(bridge fdb show 2>/dev/null | grep -i "$SWMAC" | head -1)
                RPORT=$(echo "$FDBL" | sed -n 's/.* port \([^ ]*\).*/\1/p')
                # extern_learn 直挂行无 port 字段, 用 dev 兜底(排除桥自身)
                [ -z "$RPORT" ] && RPORT=$(echo "$FDBL" | sed -n 's/^[0-9a-f:]* dev \([^ ]*\).*/\1/p')
                case "$RPORT" in br-*|"") RPORT="" ;; esac
        fi

        # SFP 模块信息(uci password 提供时): Web 登录 → /sfp.json A0h 原始hex → 厂商/PN/SN
        SFPJSON=""
        if [ -n "$pass" ]; then
                SJ=$(curl -s -m 3 -c /tmp/.cb-sw-cook -d "pwd=$pass" "http://$ip/" >/dev/null 2>&1; \
                     curl -s -m 4 -b /tmp/.cb-sw-cook "http://$ip/sfp.json" 2>/dev/null)
                # 形如 {"9":"48494c494e4b..."} 且 hex 非空才收
                case "$SJ" in
                        '{"'*'":"'*[0-9A-Fa-f]*'}') SFPJSON="$SJ" ;;
                esac
        fi

        {
        echo -n "{\"ts\":$now,\"ip\":\"$ip\",\"name\":\"$sysname\""
        [ -n "$RPORT" ] && echo -n ",\"rport\":\"$RPORT\""
        [ -n "$name" ] && echo -n ",\"label\":\"$name\""
        [ -n "$sysdescr" ] && echo -n ",\"model\":\"$(echo "$sysdescr" | cut -c1-64)\""
        echo -n ",\"ports\":["
        local i=1 d s up mbps sp first=1 macs rx tx iN oN iPo oPo
        while [ "$i" -le "$dl" ]; do
                d=$(echo "$descr" | sed -n "${i}p")
                s=$(echo "$status" | sed -n "${i}p")
                sp=$(echo "$speed" | sed -n "${i}p")
                macs=""
                # 当前行(自增前)同步取 octets, 防差一
                iN=$(echo "$ino" | sed -n "${i}p"); oN=$(echo "$outo" | sed -n "${i}p")
                iPo=$(echo "$pin" | sed -n "${i}p"); oPo=$(echo "$pout" | sed -n "${i}p")
                # 该口 MAC: 从整列 walk 的 macmap 取(1 个进程替代 9 个)
                HX=$(printf '%s\n' "$macmap" | awk -v p="$i" '$1 == p { print $2 }')
                if [ -n "$HX" ]; then
                        while [ -n "$HX" ]; do
                                M=$(echo "$HX" | cut -c1-12 | sed 's/../&:/g; s/:$//')
                                if [ -n "$macs" ]; then macs="$macs,$M"; else macs="$M"; fi
                                HX=$(echo "$HX" | cut -c13-)
                        done
                fi
                i=$(( i + 1 ))
                [ -n "$d" ] || continue
                up=0; [ "$s" = "1" ] && up=1
                mbps=$((sp / 1000000))
                # 分钟级速率: 与上次采样差分(默认60s窗, 除数容错)
                rx=""; tx=""
                if [ "$up" = "1" ] && [ -n "$iN" ] && [ -n "$pt" ] && [ "$now" -gt "$pt" ]; then
                        dtr=$(( now - pt )); [ "$dtr" -lt 10 ] && dtr=60
                        iPo=$(echo "$pin" | cut -d' ' -f$i)
                        oPo=$(echo "$pout" | cut -d' ' -f$i)
                        [ -n "$iPo" ] && [ "$iN" -ge "$iPo" ] 2>/dev/null && rx=$(( (iN - iPo) / dtr ))
                        [ -n "$oPo" ] && [ "$oN" -ge "$oPo" ] 2>/dev/null && tx=$(( (oN - oPo) / dtr ))
                fi
                [ "$first" = "1" ] && first=0 || echo -n ","
                echo -n "{\"name\":\"$d\",\"up\":$up,\"mbps\":$mbps$([ -n "$rx" ] && echo -n ",\"rx\":$rx")$([ -n "$tx" ] && echo -n ",\"tx\":$tx")$([ -n "$macs" ] && echo -n ",\"macs\":\"$macs\"")}"
        done
        echo "]"
        # SFP 模块段: "9":"hex..." → 厂商(A0h 20-35)/PN(40-55)/SN(68-83)
        if [ -n "$SFPJSON" ]; then
                SPORT=$(echo "$SFPJSON" | sed 's/{"//; s/".*//')
                A0=$(echo "$SFPJSON" | sed 's/.*":"//; s/"//')
                V=$(hex_ascii "$A0" 20 16); P=$(hex_ascii "$A0" 40 16); S=$(hex_ascii "$A0" 68 16)
                [ -n "$V" ] && echo ",\"sfp\":{\"port\":\"$SPORT\",\"vendor\":\"$V\",\"pn\":\"$P\",\"sn\":\"$S\"}"
        fi
        echo "}"
        } > "$tmp"

        # 行数校验(1 系统名 + dl 个口) 防半截缓存
        if [ "$(grep -o '"name":' "$tmp" 2>/dev/null | wc -l)" = "$((dl + 1))" ]; then
                mv "$tmp" "$OUT/$ip.json"
        else
                rm -f "$tmp"
        fi
}

for node in $(uci -q show topo-ext 2>/dev/null | sed -n "s/^topo-ext\.\([^.]*\)=node$/\1/p"); do
        [ "$(uci -q get topo-ext.$node.type)" = "snmp" ] && poll_node "$node"
done
exit 0
