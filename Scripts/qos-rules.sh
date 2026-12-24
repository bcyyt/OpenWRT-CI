#!/bin/sh
# PPE BE 流优先级规则一键部署（QCB-109+ 固件 / V大树 qca-ppe-qos）
# 平台语义: 优先级 1-3=bulk 档, 4-7=middle 档, 8-11=最高档
# flow_rule 对 conntrack 原始元组匹配, flowtable 双向同优先级, 不改 DSCP
#
# 11 条规则 = 4 条基础 + 7 条国内手游段（实测+公开社区表并集, 2026-12-24 路由器实况沉淀）
#   手游段来源: 王者 8900/7000-9000/17000-18000/14000-14016（实测+路由优化资料）,
#   AOV/PUBG Mobile/CODM/ML/LOLM/FF（bilhanet Mikrotik 社区表 gist）,
#   原神 22101-22102（HoYoLAB 官方）, 网易系 10000-12500（网易断线修复文档）
# 匹配顺序 first match wins: 基础 4 条在前, 手游段在后; BT 与所有游戏段零重叠
C=qca-ppe-qos

# 0) 幂等: 清掉旧 flow_rule (uci 匿名 section 为 @flow_rule[i] 索引显示,
#    逐次删除 [0] 直至为空; delete 失败即退出循环, 天然幂等)
while uci -q delete $C.@flow_rule[0] 2>/dev/null; do :; done

# 1) 总开关: BE 流优先级 + Wi-Fi 策略启用
uci set $C.global.active='1'
uci set $C.global.flow_enabled='1'
uci set $C.global.wifi_enabled='1'

# 2) DNS 域名解析零延迟（首条匹配, 放最前）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='DNS 域名解析'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='tcpudp'
uci set $C.@flow_rule[-1].dest_port='53'
uci set $C.@flow_rule[-1].priority='8'

# 3) 主机游戏（Xbox / PSN / 使命召唤 / Battle.net / 暴雪）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='主机游戏（Xbox/PSN/使命召唤）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='3074-3079 6112-6119 20500 20510 28960'
uci set $C.@flow_rule[-1].priority='8'

# 4) PC 游戏（Steam / CS2 / DOTA2 27000-28998 完整段 + Riot 39000）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='PC 游戏（Steam/CS2/DOTA2）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='4379-4380 27000-28998 39000'
uci set $C.@flow_rule[-1].priority='8'

# 5) BT / 大流量下载压到 bulk 档（与所有游戏段零重叠）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='BT 下载（低优先级）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='tcpudp'
uci set $C.@flow_rule[-1].dest_port='6881-6889'
uci set $C.@flow_rule[-1].priority='1'

# 6) 王者荣耀网关（实测抓包 8900）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='王者荣耀（腾讯手游网关）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='8900'
uci set $C.@flow_rule[-1].priority='8'

# 7) 手游网关与大厅通用段（腾讯系网关/大厅 7000-9000）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='手游网关与大厅（7000-9000）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='7000-9000'
uci set $C.@flow_rule[-1].priority='8'

# 8) 手游对战服务器段（王者/AOV 国际版 17000-18000 + PUBG Mobile 对战）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='手游对战服务器段（17000-18000）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='17000-18000'
uci set $C.@flow_rule[-1].priority='8'

# 9) 原神/米哈游 KCP（官方确认必须可达 22101-22102）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='原神/米哈游 KCP'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='22101-22102'
uci set $C.@flow_rule[-1].priority='8'

# 10) 王者 TCP 心跳/登录（14000-14016）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='王者 TCP 心跳（14000-14016）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='tcpudp'
uci set $C.@flow_rule[-1].dest_port='14000-14016'
uci set $C.@flow_rule[-1].priority='8'

# 11) 手游大厅散段（无尽对决 4001-4010 / LOL手游 5100 / AOV 大厅+Free Fire+网易系 10000-12500）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='手游大厅（无尽对决/LOL手游/网易系）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='4001-4010 5100 10000-12500'
uci set $C.@flow_rule[-1].priority='8'

# 12) 和平精英/无尽对决对战尾巴（20000-20002 20371 / ML 对战 30000-30300 / PUBG 41182-41192）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='和平精英/ML 对战尾巴'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='20000-20002 20371 30000-30300 41182-41192'
uci set $C.@flow_rule[-1].priority='8'

# 12) 王者开黑语音（实测 2026-12-24 对战抓包: v4/v6 双栈 9681/9921, 腾讯江苏节点）
uci add $C flow_rule
uci set $C.@flow_rule[-1].name='王者语音（9681/9921）'
uci set $C.@flow_rule[-1].enabled='1'
uci set $C.@flow_rule[-1].proto='udp'
uci set $C.@flow_rule[-1].dest_port='9681 9921'
uci set $C.@flow_rule[-1].priority='8'

uci commit $C
/etc/init.d/qca-ppe-qos restart 2>/dev/null || service $C restart
echo "═══ 流控规则部署完成: 12 条 flow_rule + 三开关开启 ═══"
echo "验证: LuCI → 网络 → PPE 硬件 QoS → 流优先级 / 状态"
