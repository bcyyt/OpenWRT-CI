#!/bin/sh
# carbon-bcyyt-watch v3: 主题在线升级/重装后自动恢复 bcyyt 定制
# v2 范围: carbon.js(ZTE徽章+管道) / menu-carbon.js(zte声明+温度slice24)
#          / header.ut(破缓存.bcy5) / footer.ut(徽章载入行)
# v3 新增(2026-12-31 1.2.6 升级实机教训——上游 apk 全量替换, 非包内文件被清):
#   topology.js(外置交换机拓扑) / rpcd luci.carbon_topology(swlive+zte UCI)
#   / acl.d(swlive+topo-ext 授权, 1.2.6 上游版+bcyyt 合并基线)
#   / menu.d(外置交换机页入口) / topoext-poll.sh / carbon-topoext.js
#   / custom/logo.png(站点图标)
# 备份目录: /usr/share/carbon-bcyyt/  幂等, cron */5 一轮, 恢复写 syslog。
# 注意: ACL/后端按标记恢复到备份基线, 若上游新版新增授权项, 需人工重做合并基线。

BK=/usr/share/carbon-bcyyt
LOG_TAG=carbon-bcyyt-watch
THEME_DIR=/usr/share/ucode/luci/template/themes/carbon

log() { logger -t $LOG_TAG "$1"; }

need_backup=0
[ -f "$BK/carbon.js" ] || need_backup=1

# 首次运行(无备份): 若在线版含补丁标记则以当前版建基线; 否则退出等补丁部署
if [ "$need_backup" = "1" ]; then
    if grep -q 'cb-tag-zte' /www/luci-static/carbon/carbon.js 2>/dev/null; then
        mkdir -p "$BK"
        cp /www/luci-static/carbon/carbon.js "$BK/carbon.js"
        cp /www/luci-static/resources/menu-carbon.js "$BK/menu-carbon.js"
        cp $THEME_DIR/header.ut "$BK/header.ut" 2>/dev/null
        cp $THEME_DIR/footer.ut "$BK/footer.ut" 2>/dev/null
        cp /www/luci-static/carbon/topology.js "$BK/topology.js" 2>/dev/null
        cp /usr/share/rpcd/ucode/luci.carbon_topology "$BK/luci.carbon_topology" 2>/dev/null
        cp /usr/share/rpcd/acl.d/luci-theme-carbon.json "$BK/luci-theme-carbon.json" 2>/dev/null
        cp /usr/share/luci/menu.d/luci-theme-carbon.json "$BK/luci-theme-carbon.menu.json" 2>/dev/null
        cp /usr/libexec/topoext-poll.sh "$BK/topoext-poll.sh" 2>/dev/null
        cp /www/luci-static/resources/view/system/carbon-topoext.js "$BK/carbon-topoext.js" 2>/dev/null
        mkdir -p "$BK/custom"
        cp /www/luci-static/carbon/custom/logo.png "$BK/custom/logo.png" 2>/dev/null
        [ -f /usr/share/carbon/version ] && cp /usr/share/carbon/version "$BK/version"
        log "首次运行: 已以当前补丁版建立备份基线"
    fi
    exit 0
fi

RESTORED=0
NEED_RPCD=0

# carbon.js: 徽章渲染标记
if ! grep -q 'cb-tag-zte' /www/luci-static/carbon/carbon.js 2>/dev/null; then
    cp "$BK/carbon.js" /www/luci-static/carbon/carbon.js
    log "carbon.js 被主题升级覆盖, 已恢复补丁版(ZTE徽章/管道zte)"
    RESTORED=1
fi

# menu-carbon.js: 温度 slice24 + zte 声明标记
if ! grep -q '10G PHY' /www/luci-static/resources/menu-carbon.js 2>/dev/null; then
    cp "$BK/menu-carbon.js" /www/luci-static/resources/menu-carbon.js
    log "menu-carbon.js 被覆盖, 已恢复补丁版(温度slice24/10G PHY/zte声明)"
    RESTORED=1
fi

# header.ut: 强刷版本参数(time() bust, 2026-12-31 起取代 .bcy5)
if [ -f "$BK/header.ut" ] && ! grep -q '{{ bust }}' $THEME_DIR/header.ut 2>/dev/null; then
    cp "$BK/header.ut" $THEME_DIR/header.ut
    log "header.ut 被覆盖, 已恢复(强刷版本参数)"
    RESTORED=1
fi

# footer.ut: 徽章载入行
if [ -f "$BK/footer.ut" ] && ! grep -q 'carbon-bcyyt' $THEME_DIR/footer.ut 2>/dev/null; then
    cp "$BK/footer.ut" $THEME_DIR/footer.ut
    log "footer.ut 被覆盖, 已恢复(徽章载入行)"
    RESTORED=1
fi

# topology.js: 外置交换机拓扑视图(1.2.6 起上游也自带该文件, 以 cb-sw-node 区分)
if ! grep -q 'cb-sw-node' /www/luci-static/carbon/topology.js 2>/dev/null; then
    cp "$BK/topology.js" /www/luci-static/carbon/topology.js 2>/dev/null
    log "topology.js 被覆盖, 已恢复补丁版(外置交换机拓扑)"
    RESTORED=1
fi

# rpcd 拓扑后端: swlive 方法(swte 标记)
if [ -f "$BK/luci.carbon_topology" ]; then
    if ! grep -q 'swlive' /usr/share/rpcd/ucode/luci.carbon_topology 2>/dev/null; then
        cp "$BK/luci.carbon_topology" /usr/share/rpcd/ucode/luci.carbon_topology
        log "rpcd luci.carbon_topology 被覆盖, 已恢复补丁版(swlive+zte UCI)"
        RESTORED=1; NEED_RPCD=1
    fi
fi

# acl: topo-ext 授权标记
if [ -f "$BK/luci-theme-carbon.json" ]; then
    if ! grep -q 'topo-ext' /usr/share/rpcd/acl.d/luci-theme-carbon.json 2>/dev/null; then
        cp "$BK/luci-theme-carbon.json" /usr/share/rpcd/acl.d/luci-theme-carbon.json
        log "acl.d/luci-theme-carbon.json 被覆盖, 已恢复合并版(swlive+topo-ext)"
        RESTORED=1; NEED_RPCD=1
    fi
fi

# menu: 外置交换机页入口
if [ -f "$BK/luci-theme-carbon.menu.json" ]; then
    if ! grep -q 'carbon-topoext' /usr/share/luci/menu.d/luci-theme-carbon.json 2>/dev/null; then
        cp "$BK/luci-theme-carbon.menu.json" /usr/share/luci/menu.d/luci-theme-carbon.json
        log "menu.d/luci-theme-carbon.json 被覆盖, 已恢复(外置交换机页入口)"
        RESTORED=1
    fi
fi

# topoext 采集守护: 存在性
if [ ! -f /usr/libexec/topoext-poll.sh ] && [ -f "$BK/topoext-poll.sh" ]; then
    cp "$BK/topoext-poll.sh" /usr/libexec/topoext-poll.sh
    chmod 755 /usr/libexec/topoext-poll.sh
    log "topoext-poll.sh 被清, 已恢复(交换机SNMP采集)"
    RESTORED=1
fi

# topoext 页面视图: 存在性
if [ ! -f /www/luci-static/resources/view/system/carbon-topoext.js ] && [ -f "$BK/carbon-topoext.js" ]; then
    cp "$BK/carbon-topoext.js" /www/luci-static/resources/view/system/carbon-topoext.js
    log "carbon-topoext.js 被清, 已恢复(外置交换机页)"
    RESTORED=1
fi

# 自定义站点图标: 存在性
if [ ! -f /www/luci-static/carbon/custom/logo.png ] && [ -f "$BK/custom/logo.png" ]; then
    mkdir -p /www/luci-static/carbon/custom
    cp "$BK/custom/logo.png" /www/luci-static/carbon/custom/logo.png
    log "custom/logo.png 被清, 已恢复(站点图标)"
    RESTORED=1
fi

# 版本文件同步
if [ "$RESTORED" = "1" ] && [ -f "$BK/version" ]; then
    mkdir -p /usr/share/carbon 2>/dev/null
    cp "$BK/version" /usr/share/carbon/version 2>/dev/null
fi

[ "$NEED_RPCD" = "1" ] && /etc/init.d/rpcd restart >/dev/null 2>&1

[ "$RESTORED" = "1" ] && log "主题升级覆盖已全部恢复至 bcyyt 补丁版基线"

exit 0
