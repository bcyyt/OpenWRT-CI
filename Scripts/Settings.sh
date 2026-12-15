#!/bin/bash
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 VIKINGYFY

#修正 firewall4 镜像哈希：VIKINGYFY owrt 2026-11-11 批次 PKG_MIRROR_HASH 有误
#（70cbaec5 无法复现，官方镜像下载与 git 重生成实测均为 a95c6cfe），上游修复后此 sed 自动失效
sed -i 's/70cbaec533e7d635c00f5288a31a1d5d44cd43390d18c2df296e00079d1e4efe/a95c6cfe419c7d4e22bda5608aa6e46c67dadc9c7096879702d614cc498759d0/' ./package/network/config/firewall4/Makefile 2>/dev/null || true

#移除luci-app-attendedsysupgrade
find ./feeds/luci/collections/ -type f -name "Makefile" -exec sed -i "/attendedsysupgrade/d" {} +
#修改默认主题
find ./feeds/luci/collections/ -type f -name "Makefile" -exec sed -i "s/luci-theme-bootstrap/luci-theme-$WRT_THEME/g" {} +
#修改immortalwrt.lan关联IP
find ./feeds/luci/modules/luci-mod-system/ -type f -name "flash.js" -exec sed -i "s/192\.168\.[0-9]*\.[0-9]*/$WRT_IP/g" {} +
#添加编译日期标识
find ./feeds/luci/modules/luci-mod-status/ -type f -name "10_system.js" -exec sed -i "s/(\(luciversion || ''\))/(\1) + (' \/ $WRT_MARK-$WRT_DATE')/g" {} +

#修改默认WIFI账号密码
WIFI_UC="./package/network/config/wifi-scripts/files/lib/wifi/mac80211.uc"
ROUTER_TOOL="./package/emortal/luci-app-router-tool/root/etc/config/router-tool"
for file in "$ROUTER_TOOL" "$WIFI_UC"; do
        [ -f "$file" ] && sed -i "s/ssid '.*'/ssid '$WRT_SSID'/g; s/key '.*'/key '$WRT_WORD'/g" "$file"
done

CFG_FILE="./package/base-files/files/bin/config_generate"
#修改默认IP地址
sed -i "s/192\.168\.[0-9]*\.[0-9]*/$WRT_IP/g" $CFG_FILE
#修改默认主机名
sed -i "s/hostname='.*'/hostname='$WRT_NAME'/g" $CFG_FILE

#===内核 rmem_max/wmem_max 统一默认 64M（2026-11-24 按需定案，取消内存分档）===
#两值均为"上限"而非预分配，低内存机器设置无实际代价；覆盖包内置的 15-iptav-auth.conf 下限值
mkdir -p ./package/base-files/files/etc/uci-defaults
cat > ./package/base-files/files/etc/uci-defaults/99-rmemmax <<'RMEMMAX'
#!/bin/sh
mkdir -p /etc/sysctl.d
{
        echo "net.core.rmem_max=67108864"
        echo "net.core.wmem_max=67108864"
} > /etc/sysctl.d/99-rmem.conf
exit 0
RMEMMAX

#===自动挂载eMMC剩余分区为数据盘：mmcblk0p6(data) → /mnt/data===
#首次启动自动格式化并写入fstab；幂等：已挂载/已配置则跳过；绝不重格已有数据的分区
mkdir -p ./package/base-files/files/etc/uci-defaults
#===刷机保配置：daed/natfrp/iptv-auth 数据目录进 sysupgrade 保留列表（幂等，开机自检）===
# LuCI 保存配置时会重写 sysupgrade.conf 洗掉非包声明行，故开机每次自检补齐
# /etc/iptv-auth：Lan.m3u 频道表等生成数据（2026-11-24 实际翻车点：不在保留清单，
# 每次升级被抹 → 开机向 IPTV 平台全量拉取重建；config 本身走包 conffiles 已保留）
mkdir -p ./package/base-files/files/etc/uci-defaults
cat > ./package/base-files/files/etc/uci-defaults/99-keep-confs <<'KEEPCONF'
#!/bin/sh
# 去掉存在性检查：首启时 /etc/natfrp 尚未生成也要先写入保留清单
#（sysupgrade 对缺失路径自动跳过，natfrp 配置好后的下一次升级即受保护；2026-11-20 实际翻车点）
for f in /etc/config/daed /etc/config/natfrp /etc/daed /etc/natfrp /etc/statusflow /etc/statusmon /etc/iptv-auth; do
        grep -qxF "$f" /etc/sysupgrade.conf 2>/dev/null || echo "$f" >> /etc/sysupgrade.conf
done
# /mnt/data 整树保护（2026-11-24 实机翻车点2）：SBE1V1K 无独立数据分区，
# /mnt/data 是 overlay 普通目录（iptv-auth dataroot，含 phoenix 扫描历史/EPG/
# 预览图共 ~82M），升级即被重置 → 开机全量拉取+全量扫描。整树入保留清单根治；
# S20 系列有真数据分区（99-datadisk 挂载，升级不丢），跳过以免白拷贝 80M+ 进备份
case "$(cat /tmp/sysinfo/board_name 2>/dev/null)" in
        supergateway,s20*) ;;
        *) grep -qxF '/mnt/data' /etc/sysupgrade.conf 2>/dev/null || echo '/mnt/data' >> /etc/sysupgrade.conf ;;
esac
exit 0
KEEPCONF

cat > ./package/base-files/files/etc/uci-defaults/99-datadisk <<'DATADISK'
#!/bin/sh
#机型守卫（2026-11-21）：p6 预留数据分区仅 SuperGateway S20 系列成立；
#SBE1V1K(IPQ9574) eMMC 为 OEM 多分区布局（p1..p27+），误格 p6 会毁厂商分区
case "$(cat /tmp/sysinfo/board_name 2>/dev/null)" in
        supergateway,s20*) ;;
        *) exit 0 ;;
esac
DEV="/dev/mmcblk0p6"
MNT="/mnt/data"
[ -b "$DEV" ] || exit 0
mkdir -p "$MNT"
UUID=$(blkid -s UUID -o value "$DEV" 2>/dev/null)
if [ -z "$UUID" ]; then
        command -v mkfs.ext4 >/dev/null 2>&1 || exit 0
        mount | grep -q " on $MNT " && exit 0
        mkfs.ext4 -L data "$DEV" >/dev/null 2>&1 || exit 0
        UUID=$(blkid -s UUID -o value "$DEV" 2>/dev/null)
        [ -n "$UUID" ] || exit 0
fi
# 已配置 = 存在 enabled=1 且 target=$MNT 的条目（不能只按 uuid 去重：
# block detect 也会生成同 uuid 的 enabled=0 条目，裸 uuid 匹配会被骗过 → 数据盘双挂载）
_ok=0
_i=0
while uci -q get fstab.@mount[$_i] >/dev/null 2>&1; do
        [ "$(uci -q get fstab.@mount[$_i].target)" = "$MNT" ] && [ "$(uci -q get fstab.@mount[$_i].enabled)" = "1" ] && _ok=1
        _i=$((_i+1))
done
if [ "$_ok" = "0" ]; then
        touch /etc/config/fstab
        uci -q batch <<UCI >/dev/null 2>&1
add fstab mount
set fstab.@mount[-1].target='$MNT'
set fstab.@mount[-1].uuid='$UUID'
set fstab.@mount[-1].enabled='1'
commit fstab
UCI
fi
# fstab 修复完成后，已挂载即可收工（下次开机由 blockd 正式认领，不再匿名双挂）
mount | grep -q " on $MNT " && exit 0
block mount >/dev/null 2>&1
mount | grep -q " on $MNT " || mount "$DEV" "$MNT" 2>/dev/null
exit 0
DATADISK


#===DNS 上游固化（2026-11-19）：dnsmasq → AliDNS 双上游并发 + 大缓存，开机首启/升级后自动生效===
# 注：daed 对 53 端口仅计数放行（不劫持不代理），DNS 全链路走 dnsmasq → AliDNS 直连
# 选项名依据固件源码 dnsmasq.init 校验：noresolv/allservers/cachesize/min_cache_ttl/nonegcache 均有效
# use_stale_cache 已删：init 脚本无此 uci 映射（stale-cache 需 conf-dir 逃生通道，暂不做）
cat > ./package/base-files/files/etc/uci-defaults/99-dns-tune <<'DNSTUNE'
#!/bin/sh
uci -q batch <<UCI >/dev/null 2>&1
delete dhcp.@dnsmasq[0].server
delete dhcp.@dnsmasq[0].noresolvers
add_list dhcp.@dnsmasq[0].server='223.5.5.5'
add_list dhcp.@dnsmasq[0].server='223.6.6.6'
set dhcp.@dnsmasq[0].noresolv='1'
set dhcp.@dnsmasq[0].allservers='1'
set dhcp.@dnsmasq[0].cachesize='8000'
set dhcp.@dnsmasq[0].min_cache_ttl='3600'
set dhcp.@dnsmasq[0].nonegcache='1'
commit dhcp
UCI
exit 0
DNSTUNE

#===NTP 时间源统一阿里云（2026-11-20）：cn.ntp.org.cn 被 dnsmasq rebind 防护拦截，时间同步反复失败===
# 顺带消掉每 4 分钟一次的 DNS-rebind 告警噪音；uci-defaults 首启/升级后自动生效
cat > ./package/base-files/files/etc/uci-defaults/99-ntp-aliyun <<'NTPALI'
#!/bin/sh
uci -q batch <<UCI >/dev/null 2>&1
delete system.ntp.server
add_list system.ntp.server='ntp.aliyun.com'
add_list system.ntp.server='ntp1.aliyun.com'
add_list system.ntp.server='ntp2.aliyun.com'
commit system
UCI
exit 0
NTPALI


#===无线卡运行时挂起（2026-12-04）：无 WiFi 构建功耗优化===
# 背景：无驱动绑定时 QCN9274 默认 control=on 滞留 D0 空转，三颗卡瓦级白耗；
#       移交内核 runtime PM 后降至毫瓦级（SBE1V1K 实机验证 2026-12-04）
# 范围：仅 *WIFI-NO* 配置注入；规则按设备 ID 0x1109 匹配（QCN9274/QCN9074
#       同 ID，IPQ95XX/IPQ807X 无线剥离机通用），WiFi 版构建不进固件
# 守卫：rc.local 已有规则幂等跳过；ath12k 模块在位（误刷场景）不动
mkdir -p ./package/base-files/files/etc/uci-defaults
case "${WRT_CONFIG^^}" in
        *WIFI-NO*)
                cat > ./package/base-files/files/etc/uci-defaults/99-suspend-wifi <<'SUSPEND'
#!/bin/sh
# Suspend undriven QCN9274/QCN9074 wifi cards (vendor 0x17cb device 0x1109)
RL=/etc/rc.local
grep -q '0x1109' $RL 2>/dev/null && exit 0
ls /lib/modules/*/ath12k* >/dev/null 2>&1 && exit 0
BLOCK='
# Suspend unused QCN9274 wifi cards (vendor 0x17cb device 0x1109)
for d in /sys/bus/pci/devices/*; do
  [ "$(cat $d/device 2>/dev/null)" = "0x1109" ] && echo auto > $d/power/control
done
'
if grep -q '^exit 0' $RL 2>/dev/null; then
        awk -v blk="$BLOCK" '/^exit 0/{print blk} {print}' $RL > $RL.tmp && mv $RL.tmp $RL
else
        printf '%s\nexit 0\n' "$BLOCK" >> $RL
fi
exit 0
SUSPEND
                echo "uci-defaults: 99-suspend-wifi 已注入（无 WiFi 构建无线卡挂起）"
                ;;
esac


#===PHY 温度（2026-12-05）：tempinfo 追加 10G PHY 温度（fanctl 已迁移独立包，见 Packages.sh）===
# tempinfo: autocore 温度行追加 RTL8261BE 10G PHY 温度（"CPU: xx°C; 10G PHY: 61°C"）；
#         wrapper 方式不动 autocore 包源码，uci-defaults 首启/升级后自愈重建
cat > ./package/base-files/files/etc/uci-defaults/99-phy-tempinfo <<'PHYTEMP'
#!/bin/sh
# tempinfo 追加 10G PHY 温度（RTL8261BE hwmon，name=*mdio*）；幂等，升级后自愈
[ -f /sbin/tempinfo.core ] || cp /sbin/tempinfo /sbin/tempinfo.core 2>/dev/null
[ -f /sbin/tempinfo.core ] || exit 0
grep -q '10G PHY' /sbin/tempinfo 2>/dev/null && exit 0
cat > /sbin/tempinfo <<'WRAP'
#!/bin/sh
out=$(/sbin/tempinfo.core 2>/dev/null)
[ -n "$out" ] || out="CPU: ?"
for h in /sys/class/hwmon/hwmon*; do
        case "$(cat $h/name 2>/dev/null)" in
        *mdio*)
                t=$(cat $h/temp1_input 2>/dev/null)
                [ -n "$t" ] && out="$out; 10G PHY: $((t/1000))°C"
                ;;
        esac
done
echo "$out"
WRAP
chmod +x /sbin/tempinfo
exit 0
PHYTEMP

#===daed 防DNS投毒路由工具（2026-11-19）：8.8.8.8 DNS 走代理 + dnsmasq 不再豁免劫持===
# 现网已生效；/etc/daed 在 sysupgrade 保留清单内，仅全新安装/重置 daed 后需手动跑一次：
#   daed-routing-tune
mkdir -p ./package/base-files/files/usr/bin
cat > ./package/base-files/files/usr/bin/daed-routing-tune <<'TUNE'
#!/bin/sh
# daed 路由防投毒调优：dip(8.8.8.8,8.8.4.4)->proxy 置顶 + dnsmasq 移出 must_direct 豁免
python3 - <<'PY' || exit 1
import sqlite3, subprocess, sys, time
DB = '/etc/daed/wing.db'
NEW = (
    "routing {\n"
    "dip(8.8.8.8, 8.8.4.4) -> proxy\n"
    "pname(NetworkManager, systemd-resolved, natfrp-frpc) -> must_direct\n"
    "dip(geoip:private) -> direct\n"
    "domain(geosite:gfw) -> proxy\n"
    "fallback: direct\n"
    "}"
)
try:
    import sqlite3 as s
except ImportError:
    print('缺 python3-sqlite3，请先安装：apk add python3-sqlite3（或 opkg）'); sys.exit(1)
def sh(c): return subprocess.run(c, shell=True, capture_output=True, text=True, timeout=90)
def pid(): return sh("pgrep -f 'daed run' | head -1").stdout.strip()
try:
    db = s.connect('file:%s?mode=ro' % DB, uri=True)
    row = db.execute('SELECT routing FROM routings WHERE selected=1').fetchone()
    db.close()
    if row and row[0].strip() == NEW.strip():
        print('路由已是目标配置，无需修改'); sys.exit(0)
except Exception as e:
    print('读取 daed 配置库失败(%s)：请先启动一次 daed 再运行本工具' % e); sys.exit(1)
sh('/etc/init.d/daed stop; sleep 2')
if pid():
    sh('pkill -f "daed run"; sleep 3')
db = s.connect(DB)
db.execute('UPDATE routings SET routing=?, version=version+1 WHERE selected=1', (NEW,))
db.commit(); db.close()
sh('/etc/init.d/daed start'); time.sleep(5)
ok = bool(pid())
print('daed ' + ('防投毒路由已应用，运行中' if ok else '启动失败！请检查 /etc/init.d/daed'))
sys.exit(0 if ok else 1)
PY
TUNE
chmod +x ./package/base-files/files/usr/bin/daed-routing-tune

#配置文件修改
echo "CONFIG_PACKAGE_luci=y" >> ./.config
echo "CONFIG_LUCI_LANG_zh_Hans=y" >> ./.config
echo "CONFIG_PACKAGE_luci-theme-$WRT_THEME=y" >> ./.config
# luci-app-<theme>/-config 仅对有配套 app 的主题有效(argon/vantage);
# carbon(2026-11-28 起 QCB 线)官方 feed 无对应 app 包, 盲写为无效 CONFIG 行
if [ "$WRT_THEME" != "carbon" ]; then
echo "CONFIG_PACKAGE_luci-app-$WRT_THEME=y" >> ./.config
echo "CONFIG_PACKAGE_luci-app-$WRT_THEME-config=y" >> ./.config
fi

#===仪表盘/代理运行时包固化（2026-11-17）：原依赖 workflow_dispatch 手动输入 PACKAGE，不输入即丢失===
# 仅 MEDIATEK-WIFI-*（VIKINGYFY 源，无 statusfw）；2026-11-21: IPQ95XX（SBE1V1K）线并入
# 2026-11-19: S20P-612 线（Argon）Vantage 主题件（zte-wifi 等）维持取消；
#   状态监控以"原生独立页面"方案恢复——luci-app-statusmon-dash 全功能仪表盘页
# 2026-11-19: CS 线已整体下线删除（workflow + Config）
case "$WRT_CONFIG" in
  MEDIATEK-WIFI-*|IPQ95XX|IPQ95XX-CA|IPQ95XX-CA-WIFI-NO)
        # adash（2026-11-24）：IPQ95XX 按主题分流——vantage 走 statusmon 后端，
        # argon/carbon（QCB 线）走 luci-app-adash（2026-11-28 减配：CGI+cron 后端
        # + Carbon 徽章层，页面已裁撤，无常驻采样）
        if [ "$WRT_THEME" = "vantage" ]; then
                echo "CONFIG_PACKAGE_luci-app-statusmon=y" >> ./.config
        else
                echo "CONFIG_PACKAGE_luci-app-adash=y" >> ./.config
        fi
        # zte-wifi（2026-11-29 Carbon 线回归）：Carbon 仪表盘客户端列表已接入
        # zteinfo 徽章层（节点名/频段/实时速率/在线时长，menu-carbon.js 数据源），
        # 全主题线统一编入；argon 线 adash 徽章同源
        echo "CONFIG_PACKAGE_zte-wifi=y" >> ./.config
        # luci-app-fanctl（2026-12-05）：SBE1V1K 风扇调速独立包（Packages.sh 组装，
        # v15 平滑斜坡+PHY 应急）。daemon 内置 compatible 机型检测，非 SBE1V1K 空载退出，
        # 全 IPQ95XX 线编入无副作用。此前缺失此勾选导致镜像装配 no such package（#56 失败根因）
        echo "CONFIG_PACKAGE_luci-app-fanctl=y" >> ./.config
        # ledctl（2026-12-05）：SBE1V1K RGB 状态灯效（有网绿/无网黄/升级三色交替），
        # 非 SBE1V1K 无 RGB 灯 sysfs 时守护自动退出
        echo "CONFIG_PACKAGE_ledctl=y" >> ./.config
        # luci-app-ledctl（2026-12-12）：状态灯与存储一页配（Packages.sh 组装），
        # 网口灯/面板灯/eMMC 活动灯全可配；无对应硬件的灯自动隐藏，不影响其它功能
        echo "CONFIG_PACKAGE_luci-app-ledctl=y" >> ./.config
        # 2026-11-18: daed 全面接管代理，openclash 移出固件（运行时也可 apk del）
        ;;
  MEDIATEK-S20P-*)
        echo "CONFIG_PACKAGE_luci-app-statusmon-dash=y" >> ./.config
        ;;
esac

#===IPQ95XX-WIFI-NO（SBE1V1K 纯有线线，2026-11-21）：完整剥离无线栈===
#仪表盘保留（有线侧监控全功能）；zte-wifi 双线拆分（2026-11-28）：argon 线还原
#11-23 起的编入状态，仅 Carbon 线随实机卸载剥离
case "$WRT_CONFIG" in
  IPQ95XX-WIFI-NO|IPQ95XX-CA-WIFI-NO|LEDE-IPQ95XX-WIFI-NO)
        #2026-11-21: LEDE 纯有线线并入（无线剥离逻辑同源，lede ipq95xx.mk 设备定义与 owrt 一字不差）
        #仪表盘后端按主题门控：bootstrap 非 v 主题线不编入 statusmon（同 2026-11-21 LEDE 决策）
        #2026-11-24: argon 主题（QCB-ARGON 线）→ luci-app-adash 低 CPU 仪表盘
        if [ "$WRT_THEME" = "vantage" ]; then
                echo "CONFIG_PACKAGE_luci-app-statusmon=y" >> ./.config
        elif [[ "$WRT_THEME" = "argon" || "$WRT_THEME" = "carbon" ]]; then
                echo "CONFIG_PACKAGE_luci-app-adash=y" >> ./.config
        fi
        # zte-wifi（2026-11-29 Carbon 线回归）：全主题线统一编入（见 IPQ95XX 块注释）
        echo "CONFIG_PACKAGE_zte-wifi=y" >> ./.config
        # luci-app-fanctl（2026-12-05）：SBE1V1K 主力线必编（同 IPQ95XX 块说明）
        echo "CONFIG_PACKAGE_luci-app-fanctl=y" >> ./.config
        # ledctl（2026-12-05）：RGB 状态灯效，WIFI-NO 主力线必编
        echo "CONFIG_PACKAGE_ledctl=y" >> ./.config
        # luci-app-ledctl（2026-12-12）：状态灯与存储一页配（Packages.sh 组装），
        # 网口灯/面板灯/eMMC 活动灯全可配；无对应硬件的灯自动隐藏，不影响其它功能
        echo "CONFIG_PACKAGE_luci-app-ledctl=y" >> ./.config
        #设备定义剥无线包：ath12k 固件 blob + 校准数据。
        #DEVICE_PACKAGES 是镜像级依赖，config 负选项拦不住，必须改 .mk；
        #保留风扇/LED/RTL8261 万兆 PHY 四件套
        [ -f target/linux/qualcommbe/image/ipq95xx.mk ] && sed -i \
                '/^define Device\/askey_sbe1v1k$/,/^endef$/{
                        s/ipq-wifi-askey_sbe1v1k //g
                        s/ath12k-firmware-qcn9274-ddwrt //g
                }' target/linux/qualcommbe/image/ipq95xx.mk
        #双保险：防止固件/校准包从其它依赖链回流
        echo "CONFIG_PACKAGE_ath12k-firmware-qcn9274-ddwrt=n" >> ./.config
        echo "CONFIG_PACKAGE_ipq-wifi-askey_sbe1v1k=n" >> ./.config
        ;;
esac

#===SBE1V1K 升级脚本布局自适应（2026-11-22）：LuCI sysupgrade 双布局安全===
#背景: 原生/mainline 布局内核窗仅 7MiB, V大源系内核 7.59MiB 超窗 → LuCI 直刷必截断软砖;
#     固化大分区(large, v4.0 工具)后有 32MiB kernel 分区
#补丁: CI_KERNPART 优先取 GPT 标签 kernel(large 布局 P28, 32MiB 窗);
#     无 kernel 标签(find_mmc_part 精确匹配, 原生/mainline 布局)回退 0:HLOS = 原行为不变
#生效: 刷了本补丁版固件后, large 布局上 LuCI 网页/sysupgrade 命令均安全可用
python3 - <<'PYEOF' || echo "[警告] platform.sh 补丁未命中(上游结构变了?), 请人工检查升级路径!"
import sys
p = 'target/linux/qualcommbe/ipq95xx/base-files/lib/upgrade/platform.sh'
try:
    s = open(p).read()
except FileNotFoundError:
    sys.exit(0)  # 非 qualcommbe/ipq95xx 构建, 静默跳过
old = '''\tarista,c-460|\\
\taskey,sbe1v1k)
\t\tCI_KERNPART="0:HLOS"
\t\tCI_ROOTPART="rootfs"'''
new = '''\tarista,c-460|\\
\taskey,sbe1v1k)
\t\tCI_KERNPART="kernel"
\t\t[ -z "$(find_mmc_part kernel)" ] && CI_KERNPART="0:HLOS"
\t\tCI_ROOTPART="rootfs"'''
if old in s:
    open(p, 'w').write(s.replace(old, new, 1))
    print('SBE1V1K platform.sh 布局自适应补丁 OK: kernel标签优先 / 0:HLOS回退')
elif 'find_mmc_part kernel' in s:
    print('platform.sh 已含布局自适应补丁, 幂等跳过')
else:
    sys.exit(1)
PYEOF

#===daede 前端切换（2026-11-19）：daed 包源已在 Packages.sh 替换为 kenzok8/openwrt-daede 的线（MTK 两线 + IPQ95XX(owrt) 两线，2026-11-24 扩展）===
#官方 luci-app-daed 关闭防双管理，改用 luci-app-daede（UCI 统一管 dae/daed，可热切换）
case "$WRT_CONFIG" in
  MEDIATEK-S20P-*|MEDIATEK-WIFI-*|IPQ95XX*)
        echo "CONFIG_PACKAGE_luci-app-daed=n" >> ./.config
        echo "CONFIG_PACKAGE_luci-app-daede=y" >> ./.config
        ;;
esac

#===IPQ95XX-FWX（fanchmwrt 主题线，2026-12-06）：SBE1V1K 硬件组件补齐===
# fanctl（风扇 v15）与 ledctl（RGB 三色灯）是 SBE1V1K 硬件功能，与主题无关，
# 该线此前两包缺编（仅 IPQ95XX/IPQ95XX-WIFI-NO 段有）。网口 LED 注入走前述
# 全局 qualcommbe 守卫段，FWX 线自动覆盖，无需重复。
case "$WRT_CONFIG" in
  IPQ95XX-FWX)
        echo "CONFIG_PACKAGE_luci-app-fanctl=y" >> ./.config
        echo "CONFIG_PACKAGE_ledctl=y" >> ./.config
        # luci-app-ledctl（2026-12-12）：状态灯与存储一页配（Packages.sh 组装），
        # 网口灯/面板灯/eMMC 活动灯全可配；无对应硬件的灯自动隐藏，不影响其它功能
        echo "CONFIG_PACKAGE_luci-app-ledctl=y" >> ./.config
        ;;
esac

#===LEDE mac80211 sockaddr_unsized 修复 v2（2026-11-22，run#3-#6 根因终判）===
#内核 stable 在 6.18.61+ 把 sockaddr_unsized 从 include/linux/socket.h 回退
#（实测 v6.18.60 有 / v6.18.64 无，文件小 674B）。lede 的 160 补丁 guard
#<6.18.57 是为 .57-.60 时代写的（内核自带类型），在 6.18.64 上它把 backports
#自己的定义也编译掉→类型凭空消失→net.h 垫片原型作用域→qmi.c 类型不匹配
#-Werror 致命。V大树 6.18.60 构建成功正因为未踩回退。修法：移除 lede 的
#160，让 backports 原生 <6.19 guard 提供定义（6.18.64 内核侧无此类型，
#零重定义风险）。
case "$WRT_SOURCE" in
  coolsnowwolf/lede)
        rm -f package/kernel/mac80211/patches-qualcommbe/build/160-backports-sockaddr_unsized-is-in-6.18.57.patch
        echo "lede: 已移除 160 补丁（6.18.61+ 内核回退了 sockaddr_unsized，该补丁反而致命）"
        # samba4 全家禁用（run#8 WIFI-NO 腿：lede 默认包集带入 samba4-server 4.24.6，
        # pidl 在新 perl 下解析 smbXsrv.idl 报 Unable to determine origin of type，
        # package/install Error 255。SBE1V1K 作 IPTV 路由器无需 samba。）
        echo "CONFIG_PACKAGE_samba4-server=n" >> ./.config
        echo "CONFIG_PACKAGE_samba4-client=n" >> ./.config
        echo "CONFIG_PACKAGE_luci-app-samba4=n" >> ./.config
        echo "lede: samba4 全家已禁用（默认带入且 pidl 编译失败）"
        # 金丝雀 v2：defconfig 后 V=s 单包预编 prepare（解包+补丁+kconfig），
        # 失败即熔断（exit 1），15 分钟暴露问题，省 3 小时陪葬编译。
        make defconfig -j1 >/dev/null 2>&1
        if ! make package/kernel/mac80211/prepare V=s -j1 > /tmp/m82.log 2>&1; then
                echo "⚠️ mac80211 canary prepare 失败 —— 诊断输出（尾部120行）："
                tail -n 120 /tmp/m82.log
                echo "⚠️ canary 熔断：补丁链存在未修复问题，中止构建"
                exit 1
        else
                echo "✓ mac80211 canary prepare 通过（补丁链健康）"
        fi
        ;;
esac

#===irq-tune（MT7988 以太网中断分核 + TX XPS，2026-11-18）：WIFI/CS 两线通用，包内自带 rc.d 自启===
case "$WRT_CONFIG" in
  MEDIATEK-*)
        echo "CONFIG_PACKAGE_irq-tune=y" >> ./.config
        ;;
esac

#引入私有扩展配置
if [ -f "$GITHUB_WORKSPACE/Config/PRIVATE.txt" ]; then
        echo "Applying private configurations from PRIVATE.txt..."
        cat $GITHUB_WORKSPACE/Config/PRIVATE.txt >> ./.config
fi

#手动调整的插件
if [ -n "$WRT_PACKAGE" ]; then
        echo -e "$WRT_PACKAGE" >> ./.config
fi

#高通平台调整
DTS_PATH="./target/linux/qualcommax/dts/"
if [[ "${WRT_TARGET^^}" == *"QUALCOMMAX"* ]]; then
        #无WIFI配置调整Q6大小
        if [[ "$WRT_WIFI" == "WIFI-NO" ]]; then
                find $DTS_PATH -type f ! -iname '*nowifi*' -exec sed -i 's/ipq\(6018\|8074\).dtsi/ipq\1-nowifi.dtsi/g' {} +
                echo "qualcommax set up nowifi successfully!"
        fi
fi

#dae eBPF kernel support stack (kmod-sched-bpf/kmod-xdp-sockets-diag/kmod-veth + BTF)
#2026-11-19: 按源码树实际内核版本自适应（VIKINGYFY@owrt=6.18 / chasey-dev@25.12=6.12，daede 需 BTF）
KCF=$(ls -1 target/linux/mediatek/filogic/config-6.* 2>/dev/null | sort -V | tail -1)
KCF=${KCF:-target/linux/mediatek/filogic/config-6.18}
if ! grep -q "^CONFIG_BPF_SYSCALL=y" $KCF 2>/dev/null; then
cat >> $KCF <<'BPFEO'
CONFIG_BPF=y
CONFIG_BPF_SYSCALL=y
CONFIG_BPF_JIT=y
CONFIG_BPF_UNPRIV_DEFAULT_OFF=y
CONFIG_CGROUP_BPF=y
CONFIG_NET_SCHED=y
CONFIG_NET_CLS_BPF=y
CONFIG_NET_CLS_ACT=y
CONFIG_XDP_SOCKETS=y
CONFIG_XDP_SOCKETS_DIAG=y
CONFIG_VETH=y
CONFIG_DEBUG_INFO=y
# CONFIG_DEBUG_INFO_REDUCED is not set
CONFIG_DEBUG_INFO_BTF=y
BPFEO
fi

#===qualcommbe CMA 提至 256MB（2026-11-22，恩山 gubin_nt 实测）===
#ath12k 三颗 QCN9274 经 dma_alloc_coherent 各需 ~28MB 连续内存（合计 ~241MB），
#尺寸不足时 probe 报 qmi dma allocation failed → 无线全灭。实测两树现状：
#V大树 config-6.18 自带 CMA 栈但 SIZE=128MB、lede 只有 64MB（#12 守卫只查
#CONFIG_CMA=y 存在性而误跳过，实为尺寸问题）。此为内核层配置，须改
#target/linux/qualcommbe/config-6.* 分片（种子 .config 里 raw 键会被丢弃）。
QCCF=$(ls -1 target/linux/qualcommbe/config-6.* 2>/dev/null | sort -V | tail -1)
if [ -n "$QCCF" ] && ! grep -q "^CONFIG_CMA_SIZE_MBYTES=256" "$QCCF"; then
        if grep -q "^CONFIG_CMA_SIZE_MBYTES=" "$QCCF"; then
                sed -i 's/^CONFIG_CMA_SIZE_MBYTES=.*/CONFIG_CMA_SIZE_MBYTES=256/' "$QCCF"
        else
                sed -i '/^CONFIG_CMA=y/a CONFIG_DMA_CMA=y\nCONFIG_CMA_SIZE_MBYTES=256\nCONFIG_CMA_SIZE_SEL_MBYTES=y' "$QCCF"
        fi
        echo "qualcommbe: CMA 提至 256MB → $QCCF（gubin 实测三颗 QCN9274 需 ~241MB）"
fi



#===SBE1V1K 网口 LED（2026-12-06 移植自 Crescentm/sbe1v1k-firmware，hurrian 原作）===
# wan(RTL8261BE 10G)/lan2/lan3(QCA8075 1G) DTS leds 声明 + 744 RTL826x LED 驱动
# 补丁（hack 系在 pending 742/743 之后应用）+ board.d 01_leds netdev 规则。
# 灯效全硬件 offload：绿=高速率 黄=低速率，均随流量闪；lan1(QCA8081) DTS
# 上游已有 LED 节点（led@0 黄/led@2 绿），仅需 01_leds 规则。
# 非 qualcommbe 构建静默跳过（MTK 线零影响）。
if grep -q "^CONFIG_TARGET_qualcommbe=y" .config 2>/dev/null; then
        LED744=744-net-phy-realtek-add-rtl826x-led-support.patch
        if [ -f "$GITHUB_WORKSPACE/Scripts/inject/$LED744" ] \
           && [ ! -f "target/linux/generic/hack-6.18/$LED744" ]; then
                cp "$GITHUB_WORKSPACE/Scripts/inject/$LED744" "target/linux/generic/hack-6.18/$LED744"
                KDIR=$(ls -d build_dir/target-*/linux-qualcommbe_ipq95xx/linux-6.18* 2>/dev/null | head -1)
                [ -n "$KDIR" ] && rm -rf "$KDIR" && echo "744 注入: 内核目录已重置（防缓存跳过补丁链）"
                echo "网口LED: 744 RTL826x LED 驱动补丁已注入 (hack-6.18/$LED744)"
        fi
        python3 - <<'PYLED' || echo "[警告] 网口LED DTS 注入未命中(上游结构变了?), 请人工检查!"
import sys
p = 'target/linux/qualcommbe/dts/ipq9570-sbe1v1k.dts'
try:
    s = open(p).read()
except FileNotFoundError:
    sys.exit(0)
ok = []

WAN_OLD = '\trtl8261be_0: ethernet-phy@0 {\n\t\tcompatible = "ethernet-phy-ieee802.3-c45";\n\t\treg = <0>;\n\t};'
WAN_NEW = '\trtl8261be_0: ethernet-phy@0 {\n\t\tcompatible = "ethernet-phy-ieee802.3-c45";\n\t\treg = <0>;\n\n\t\t/* WAN port LEDs (amber=LED0, green=LED1), netdev trigger offload.\n\t\t * Needs hack-6.18/744 (RTL826x LED support). */\n\t\tleds {\n\t\t\t#address-cells = <1>;\n\t\t\t#size-cells = <0>;\n\n\t\t\tled@0 {\n\t\t\t\treg = <0>;\n\t\t\t\tcolor = <LED_COLOR_ID_AMBER>;\n\t\t\t\tfunction = LED_FUNCTION_WAN;\n\t\t\t};\n\n\t\t\tled@1 {\n\t\t\t\treg = <1>;\n\t\t\t\tcolor = <LED_COLOR_ID_GREEN>;\n\t\t\t\tfunction = LED_FUNCTION_WAN;\n\t\t\t};\n\t\t};\n\t};'
if WAN_OLD in s:
    s = s.replace(WAN_OLD, WAN_NEW, 1); ok.append('wan')
elif 'LED_COLOR_ID_AMBER' in s:
    ok.append('wan(idempotent)')
else:
    sys.exit(1)

def phy(node, reg, label):
    OLD = '\t\t%s: ethernet-phy@%d {\n\t\t\tcompatible = "ethernet-phy-ieee802.3-c22";\n\t\t\treg = <%d>;\n\t\t};' % (node, reg, reg)
    NEW = '\t\t%s: ethernet-phy@%d {\n\t\t\tcompatible = "ethernet-phy-ieee802.3-c22";\n\t\t\treg = <%d>;\n\n\t\t\t/* %s port LEDs: reg 0 = LED_100N pin (MMD7 0x8074), reg 1 =\n\t\t\t * LED_1000N pin (0x8076); colors unconfirmed, swap if reversed.\n\t\t\t * No active-low/-high: qca807x lacks led_polarity_set, either\n\t\t\t * property would fail the PHY probe. */\n\t\t\tleds {\n\t\t\t\t#address-cells = <1>;\n\t\t\t\t#size-cells = <0>;\n\n\t\t\t\tled@0 {\n\t\t\t\t\treg = <0>;\n\t\t\t\t\tcolor = <LED_COLOR_ID_YELLOW>;\n\t\t\t\t\tdefault-state = "keep";\n\t\t\t\t\tfunction = LED_FUNCTION_LAN;\n\t\t\t\t\t};\n\n\t\t\t\tled@1 {\n\t\t\t\t\treg = <1>;\n\t\t\t\t\tcolor = <LED_COLOR_ID_GREEN>;\n\t\t\t\t\tdefault-state = "keep";\n\t\t\t\t\tfunction = LED_FUNCTION_LAN;\n\t\t\t\t\t};\n\t\t\t\t};\n\t\t};' % (node, reg, reg, label)
    return OLD, NEW

for node, reg, label in [('qca8075_18', 18, 'lan2'), ('qca8075_19', 19, 'lan3')]:
    OLD, NEW = phy(node, reg, label)
    if OLD in s:
        s = s.replace(OLD, NEW, 1); ok.append(label)
    elif node + ': ethernet-phy@' + str(reg) in s and 'LED_1000N' in s:
        ok.append(label + '(idempotent)')
    else:
        sys.exit(1)

open(p, 'w').write(s)
print('SBE1V1K 网口LED DTS 注入 OK:', ', '.join(ok))
PYLED
        BD=target/linux/qualcommbe/ipq95xx/base-files/etc/board.d
        mkdir -p ./$BD
        cp "$GITHUB_WORKSPACE/Scripts/inject/01_leds" ./$BD/01_leds
        [ -f ./$BD/01_leds ] && echo "网口LED: board.d 01_leds 规则已注入（首启生成 LED 段, 全硬件 offload）"
        # uci-defaults 自愈版：保留配置刷机后首次启动也执行（board.d 只跑首启），
        # 幂等（LED 段已存在不覆盖），非 SBE1V1K 板静默跳过。
        # 必须走 target overlay（rootfs 装配直叠）：package/base-files/files 走
        # ipk 打包，缓存命中时不重打包，文件会丢（15.19 版实测缺此文件）
        UD=target/linux/qualcommbe/ipq95xx/base-files/etc/uci-defaults
        mkdir -p ./$UD
        cp "$GITHUB_WORKSPACE/Scripts/inject/99-port-leds" ./$UD/99-port-leds
        chmod +x ./$UD/99-port-leds
        [ -f ./$UD/99-port-leds ] && echo "网口LED: uci-defaults 99-port-leds 已注入（target overlay, 保留配置刷机自愈）"
fi

#===IPQ95XX-CA（CA 线 2026-12-08, QCB-CARBON 基础）: wan/lan1 物理口互换 + 双WAN 网络默认===
#互换: port@5(QCA8081 2.5G) 标签 lan1→wan 且 MAC 换 base(ethaddr 0)——上行走 2.5G 口,
#      port@6(RTL8261BE 10G) 标签 wan→lan1 且 MAC base+1——10G 口转唯一 LAN(br-lan);
#      PPPoE 拨号 MAC 与现网一致(base 跟 wan 角色走)。lan3→wan2(DHCP, IPTV 认证
#      vendorid SCITV, 不抢默认路由/DNS), lan2 空闲不入桥。LED 规则 netdev 绑定
#      同步互换——灯跟物理口不跟逻辑名(sysfs 锚在 PHY 上, 仅换 dev 指向)。
case "$WRT_CONFIG" in
  IPQ95XX-CA|IPQ95XX-CA-WIFI-NO)
        python3 - <<'PYCA' || { echo "FATAL: CA 线 DTS 物理口互换未命中(上游结构变了?)"; exit 1; }
import re, sys
p = 'target/linux/qualcommbe/dts/ipq9570-sbe1v1k.dts'
try:
    s = open(p).read()
except FileNotFoundError:
    sys.exit(0)
m5 = re.search(r'port@5 \{.*?\n\t\t\};', s, re.S)
m6 = re.search(r'port@6 \{.*?\n\t\t\};', s, re.S)
if not (m5 and m6):
    sys.exit(1)
b5, b6 = m5.group(0), m6.group(0)
# 幂等: 已是目标状态(port@5=wan+ethaddr 0, port@6=lan1+ethaddr 1)
if ('label = "wan"' in b5 and 'ethaddr 0' in b5
        and 'label = "lan1"' in b6 and 'ethaddr 1' in b6):
    print('CA: 物理口互换已是目标状态(幂等)'); sys.exit(0)
def swap(b, lf, lt, mf, mt):
    nb = b.replace('label = "%s";' % lf, 'label = "%s";' % lt, 1)
    return nb.replace('nvmem-cells = <&ethaddr %d>;' % mf,
                      'nvmem-cells = <&ethaddr %d>;' % mt, 1)
n5, n6 = swap(b5, 'lan1', 'wan', 1, 0), swap(b6, 'wan', 'lan1', 0, 1)
if n5 == b5 or n6 == b6:
    sys.exit(1)  # 结构与预期不符, 熔断防错改
s = s.replace(b5, n5, 1).replace(b6, n6, 1)
open(p, 'w').write(s)
print('CA: wan/lan1 物理口互换 OK (2.5G口→wan+base MAC, 10G口→lan1+MAC+1)')
PYCA
        # LED netdev 绑定互换: 01_leds 用双引号, 99-port-leds 用单引号, 两种都处理
        for LEDF in ./target/linux/qualcommbe/ipq95xx/base-files/etc/board.d/01_leds \
                    ./target/linux/qualcommbe/ipq95xx/base-files/etc/uci-defaults/99-port-leds; do
                if [ -f "$LEDF" ]; then
                        sed -i -e 's/"wan"/"@TMP@"/g' -e "s/'wan'/'@TMP@'/g" \
                               -e 's/"lan1"/"wan"/g' -e "s/'lan1'/'wan'/g" \
                               -e 's/"@TMP@"/"lan1"/g' -e "s/'@TMP@'/'lan1'/g" "$LEDF"
                        echo "CA 线: LED netdev 绑定已互换($LEDF)"
                fi
        done
        # 网络默认: br-lan 只留 lan1(物理10G口) + lan3→wan2(DHCP,IPTV) + lan2 空闲
        mkdir -p ./package/base-files/files/etc/uci-defaults
        cat > ./package/base-files/files/etc/uci-defaults/99-ca-portmap <<'CAMAP'
#!/bin/sh
# CA 线双WAN网络默认（2026-12-08）：DTS 已物理互换 wan/lan1
# br-lan 只留 lan1(物理10G口) / lan3→wan2(DHCP,IPTV) / lan2 空闲不入桥
# 幂等; uci-defaults 首启/重置配置后生效
i=0
while uci -q get network.@device[$i] >/dev/null 2>&1; do
        if [ "$(uci -q get network.@device[$i].name)" = "br-lan" ]; then
                for p in $(uci -q get network.@device[$i].ports 2>/dev/null); do
                        uci del_list network.@device[$i].ports="$p"
                done
                uci add_list network.@device[$i].ports='lan1'
        fi
        i=$((i+1))
done
uci -q delete network.wan2
uci set network.wan2=interface
uci set network.wan2.device='lan3'
uci set network.wan2.proto='dhcp'
uci set network.wan2.vendorid='SCITV'
uci set network.wan2.defaultroute='0'
uci set network.wan2.peerdns='0'
z=0
while uci -q get firewall.@zone[$z] >/dev/null 2>&1; do
        if [ "$(uci -q get firewall.@zone[$z].name)" = "wan" ]; then
                uci del_list firewall.@zone[$z].network='wan2' 2>/dev/null
                uci add_list firewall.@zone[$z].network='wan2'
        fi
        z=$((z+1))
done
uci commit network
uci commit firewall
exit 0
CAMAP
        chmod +x ./package/base-files/files/etc/uci-defaults/99-ca-portmap
        echo "CA 线: uci-defaults 99-ca-portmap 已注入(br-lan=10G口 / wan2=lan3 DHCP)"
        # 内核目录重置: 防 Actions 缓存跳过 DTS 变更(同 744 注入先例)
        KDIR=$(ls -d build_dir/target-*/linux-qualcommbe_ipq95xx/linux-6.18* 2>/dev/null | head -1)
        [ -n "$KDIR" ] && rm -rf "$KDIR" && echo "CA 线: 内核目录已重置(DTS 变更防缓存跳过)"
        ;;
esac

#===wan6 开机竞态自愈（2026-11-27 SBE1V1K 实机验证，详 TROUBLESHOOTING.md 坑4）===
#固件 bug(保留出厂形态,不做源码修复): wan ifup 高峰期 wan6(DHCPv6) 的 proto notify
#      撞上未就绪的 netifd proto 状态机 → ubus Invalid argument → 开机后 wan6 拿不到
#      前缀/地址。netifd 稳定后重拉即 100% 成功。
#自愈: wan ifup 后每 30s 巡检 wan6, 未 up 则 ifdown/ifup 重拉, 最多 6 次, 全程约 1
#      分钟内自动完成。带 PID 锁防并发。hotplug.d/iface 随包文件注入, 不改任何出厂
#      配置/行为——"先没有、过一会儿又有了"是设计内的自愈窗口, 非玄学。
mkdir -p ./package/base-files/files/etc/hotplug.d/iface
cp "$GITHUB_WORKSPACE/Scripts/inject/99-wan6-retry" ./package/base-files/files/etc/hotplug.d/iface/99-wan6-retry
chmod +x ./package/base-files/files/etc/hotplug.d/iface/99-wan6-retry
[ -f ./package/base-files/files/etc/hotplug.d/iface/99-wan6-retry ] && \
        echo "hotplug: 99-wan6-retry 已注入（wan6 开机竞态自愈，坑4）"

#===RA MTU 动态同步（2026-11-27 SBE1V1K 实机验证，详 TROUBLESHOOTING.md 坑5）===
#盲区: fw4 mtu_fix 只钳 TCP MSS(v4/v6 双栈)；QUIC/UDP 无 MSS 概念，内网设备按
#      链路默认 1500 发包时超 1492 的大包在 PPPoE 处丢弃，靠 ICMPv6 PTB 回弹
#      补救多一跳 RTT（QUIC 首包黑洞窗口）。
#方案: 98-ra-mtu 随包注入——wan ifup 时把 WAN 实际 MTU 写入 dhcp.lan.ra_mtu 并
#      reload odhcpd，内网设备从 RA 得知正确 MTU（主流系统全支持）。DHCP 上网
#      时 MTU=1500 等于默认值无副作用，一套逻辑通吃。值有变化才写 flash，
#      首开后重拨零磨损。
cp "$GITHUB_WORKSPACE/Scripts/inject/98-ra-mtu" ./package/base-files/files/etc/hotplug.d/iface/98-ra-mtu
chmod +x ./package/base-files/files/etc/hotplug.d/iface/98-ra-mtu
[ -f ./package/base-files/files/etc/hotplug.d/iface/98-ra-mtu ] && \
        echo "hotplug: 98-ra-mtu 已注入（RA MTU 动态同步，坑5）"

#===WAN IPv6 地址交给内核 SLAAC（2026-12-15 SBE1V1K 实机验证，详 TROUBLESHOOTING.md 坑7）===
#盲区: odhcp6c 2026.06.27(r6, 含上游 123 补丁) 起, RA 地址仅在"内容有变化且已绑定"
#      时才经 dhcpv6.script 下发; 重庆电信 BRAS 只应答 RS、RA 迟到 1~3 分钟, 开机时
#      RA 与 DHCPv6 绑定先后不定 → wan6 有 PD 前缀却无公网地址(实测开机 16 分钟无地址)。
#      重庆电信只下发 IA_PD、不给 IA_NA, WAN 地址全靠 RA/SLAAC, 重拉 wan6 只是重掷
#      骰子(时好时坏, 且会换 PD 前缀导致 LAN 重编号), 延时启动实测同样无效。
#方案: 纯 sysctl, 不加任何脚本/二进制——default.accept_ra=2 让内核即使 forwarding=1
#      也处理 RA, 新建的 pppoe-wan 自动继承(netifd 不会重置), 内核直接生成/刷新 WAN
#      地址与前缀路由(实机验收: proto kernel 的 /64 路由), 与爱快等商业固件同路径,
#      彻底绕开 odhcp6c 转发竞态。accept_ra_defrtr=0 保证默认路由仍归 netifd/odhcp6c,
#      PD 前缀获取与 LAN 下发完全不变。
#落点: 随包文件注入 /etc/sysctl.d/, S11sysctl 在 network 之前加载; 不用 uci-defaults
#      (首启后不再执行, 且 /etc/sysctl.d 不在 sysupgrade 保留清单, 升级即丢)。
mkdir -p ./package/base-files/files/etc/sysctl.d
cp "$GITHUB_WORKSPACE/Scripts/inject/99-wan-ra.conf" ./package/base-files/files/etc/sysctl.d/99-wan-ra.conf
[ -f ./package/base-files/files/etc/sysctl.d/99-wan-ra.conf ] && \
	echo "sysctl: 99-wan-ra.conf 已注入（WAN IPv6 内核 SLAAC，坑7）"
