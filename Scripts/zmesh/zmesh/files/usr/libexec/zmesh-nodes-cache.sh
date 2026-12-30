#!/bin/sh
# zmesh-nodes-cache: 缓存 zmesh 节点 ip+alias 到 /tmp/zmesh-nodes.json
# cron 每30s 调用, 避免 rpcd 内 popen ubus 阻塞 topology 端点
CACHE=/tmp/zmesh-nodes.json
[ -x /bin/ubus ] || exit 0
[ -x /usr/bin/jsonfilter ] || exit 0

RAW=$(ubus call luci.zmesh get_dashboard 2>/dev/null)
[ -z "$RAW" ] && exit 0

# 优先 alias(用户备注), 回退 name(型号), 再回退 ip
IPS=$(echo "$RAW" | jsonfilter -e '@.nodes[*].ip' 2>/dev/null)
ALIASES=$(echo "$RAW" | jsonfilter -e '@.nodes[*].alias' 2>/dev/null)
NAMES=$(echo "$RAW" | jsonfilter -e '@.nodes[*].name' 2>/dev/null)
[ -z "$IPS" ] && exit 0

CACHE_FILE="$CACHE.tmp"
echo '{"nodes":[' > "$CACHE_FILE"
first=1
i=0
echo "$IPS" | while IFS= read -r ip; do
    [ -z "$ip" ] && continue
    i=$((i+1))
    alias=$(echo "$ALIASES" | sed -n "${i}p")
    name=$(echo "$NAMES" | sed -n "${i}p")
    [ -z "$alias" ] && alias="$name"
    [ -z "$alias" ] && alias="$ip"
    [ $first -eq 1 ] && first=0 || echo "," >> "$CACHE_FILE"
    printf '{"ip":"%s","name":"%s"}' "$ip" "$alias" >> "$CACHE_FILE"
done
echo ']}' >> "$CACHE_FILE"
mv -f "$CACHE_FILE" "$CACHE" 2>/dev/null
exit 0
