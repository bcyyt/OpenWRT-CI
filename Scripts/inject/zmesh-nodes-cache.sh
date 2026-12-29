#!/bin/sh
# zmesh-nodes-cache: 缓存 zmesh 节点 ip+name 到 /tmp/zmesh-nodes.json
CACHE=/tmp/zmesh-nodes.json
[ -x /usr/bin/ubus ] || exit 0
[ -x /usr/bin/jsonfilter ] || exit 0

RAW=$(ubus call luci.zmesh get_dashboard 2>/dev/null)
[ -z "$RAW" ] && exit 0

IPS=$(echo "$RAW" | jsonfilter -e '@.nodes[*].ip' 2>/dev/null)
NAMES=$(echo "$RAW" | jsonfilter -e '@.nodes[*].name' 2>/dev/null)
[ -z "$IPS" ] && exit 0

CACHE_FILE="$CACHE.tmp"
echo '{"nodes":[' > "$CACHE_FILE"
first=1
i=0
echo "$IPS" | while IFS= read -r ip; do
    [ -z "$ip" ] && continue
    i=$((i+1))
    name=$(echo "$NAMES" | sed -n "${i}p")
    [ -z "$name" ] && name="$ip"
    [ $first -eq 1 ] && first=0 || echo "," >> "$CACHE_FILE"
    printf '{"ip":"%s","name":"%s"}' "$ip" "$name" >> "$CACHE_FILE"
done
echo ']}' >> "$CACHE_FILE"
mv -f "$CACHE_FILE" "$CACHE" 2>/dev/null
exit 0
