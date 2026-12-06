#!/bin/sh
# carbon-bcyyt-watch: 主题被升级/重装覆盖后自动恢复 bcyyt 补丁版
# 机制: 对比 /www 下 carbon.js/menu-carbon.js 与备份的补丁版 md5,
#       不一致(被官方版覆盖)则恢复, 并写 syslog。幂等, 5 分钟一轮。

BK=/usr/share/carbon-bcyyt
LOG_TAG=carbon-bcyyt-watch

log() { logger -t $LOG_TAG "$1"; }

# 备份目录不存在(首次/异常)则用当前在线版建立基线(仅当在线版含补丁标记)
if [ ! -f "$BK/carbon.js" ]; then
    if grep -q 'cb-tag-zte' /www/luci-static/carbon/carbon.js 2>/dev/null; then
        mkdir -p "$BK"
        cp /www/luci-static/carbon/carbon.js "$BK/carbon.js"
        cp /www/luci-static/resources/menu-carbon.js "$BK/menu-carbon.js"
        log "首次运行: 已以当前补丁版建立备份基线"
    fi
    exit 0
fi

RESTORED=0

# carbon.js 被覆盖(补丁标记消失)则恢复
if ! grep -q 'cb-tag-zte' /www/luci-static/carbon/carbon.js 2>/dev/null; then
    cp "$BK/carbon.js" /www/luci-static/carbon/carbon.js
    log "carbon.js 被主题升级覆盖, 已恢复 bcyyt 补丁版(ZTE徽章/接口速率/PPPoE修正)"
    RESTORED=1
fi

# menu-carbon.js 被覆盖(slice24/10G PHY 标记消失)则恢复
if ! grep -q '10G PHY' /www/luci-static/resources/menu-carbon.js 2>/dev/null; then
    cp "$BK/menu-carbon.js" /www/luci-static/resources/menu-carbon.js
    log "menu-carbon.js 被主题升级覆盖, 已恢复 bcyyt 补丁版(温度slice24/10G PHY/zte声明)"
    RESTORED=1
fi

# 版本文件同步(升级器可能改了 version, 保持一致避免重复升级提示)
if [ "$RESTORED" = "1" ] && [ -f "$BK/version" ]; then
    mkdir -p /usr/share/carbon 2>/dev/null
    cp "$BK/version" /usr/share/carbon/version 2>/dev/null
    log "版本文件已同步为补丁版基线"
fi

exit 0
