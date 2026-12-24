#!/bin/sh
# PPE BE 流优先级规则一键部署（QCB-109+ 固件 / V大树 qca-ppe-qos）
# 平台语义: 优先级 1-3=bulk 档, 4-7=middle 档, 8-11=最高档
# flow_rule 对 conntrack 原始元组匹配, flowtable 双向同优先级, 不改 DSCP
C=qca-ppe-qos

# 0) 幂等: 清掉旧 flow_rule
for id in $(uci show $C 2>/dev/null | sed -n "s/^$C\.\(cfg[0-9a-f]*\)=flow_rule$/\1/p"); do
	uci -q delete $C.$id
done

# 1) 总开关: BE 流优先级启用
uci set $C.global.active='1'
uci set $C.global.flow_enabled='1'

# 2) DNS 解析零延迟（首条匹配, 放最前）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='DNS'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='tcpudp'
uci set $C.@flow_rule[-1].dest_port='53'
uci set $C.@flow_rule[-1].priority='8'

# 3) 主机游戏（Xbox / CoD / Battle.net / 暴雪）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='Game consoles / CoD'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='3074-3079 6112-6119 20500 20510 28960'
uci set $C.@flow_rule[-1].priority='8'

# 4) PC 游戏（Steam / CS2 / Riot 同段可自行追加）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='PC games - Steam/CS2'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='27000-27250 4379 4380'
uci set $C.@flow_rule[-1].priority='8'

# 5) BT / 大流量下载压到 bulk 档
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='Bulk / torrents'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='tcpudp'
uci set $C.@flow_rule[-1].dest_port='6881-6889'
uci set $C.@flow_rule[-1].priority='1'

uci commit $C
/etc/init.d/qca-ppe-qos restart 2>/dev/null || service $C restart
echo "═══ 流控规则部署完成: 4 条 flow_rule + 总开关开启 ═══"
echo "验证: LuCI → 网络 → PPE 硬件 QoS → 流优先级 / 状态"
