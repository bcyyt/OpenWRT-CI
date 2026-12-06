#!/bin/sh
# carbon-bcyyt-watch v2: 主题被升级/重装覆盖后自动恢复 bcyyt 补丁版
# 恢复范围: carbon.js(menu脚本+徽章渲染) / menu-carbon.js(zte声明+温度)
#          / header.ut(破缓存版本参数) / footer.ut(徽章载入行)
# 备份目录: /usr/share/carbon-bcyyt/  幂等, cron */5 一轮, 恢复写 syslog。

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
        [ -f /usr/share/carbon/version ] && cp /usr/share/carbon/version "$BK/version"
        log "首次运行: 已以当前补丁版建立备份基线"
    fi
    exit 0
fi

RESTORED=0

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

# header.ut: 破缓存版本参数(.bcy5 后缀)
if [ -f "$BK/header.ut" ] && ! grep -q '\.bcy5' $THEME_DIR/header.ut 2>/dev/null; then
    cp "$BK/header.ut" $THEME_DIR/header.ut
    log "header.ut 被覆盖, 已恢复(破缓存版本参数)"
    RESTORED=1
fi

# footer.ut: 徽章载入行
if [ -f "$BK/footer.ut" ] && ! grep -q 'carbon-bcyyt' $THEME_DIR/footer.ut 2>/dev/null; then
    cp "$BK/footer.ut" $THEME_DIR/footer.ut
    log "footer.ut 被覆盖, 已恢复(徽章载入行)"
    RESTORED=1
fi

# 版本文件同步
if [ "$RESTORED" = "1" ] && [ -f "$BK/version" ]; then
    mkdir -p /usr/share/carbon 2>/dev/null
    cp "$BK/version" /usr/share/carbon/version 2>/dev/null
fi

[ "$RESTORED" = "1" ] && log "主题升级覆盖已全部恢复至 bcyyt 补丁版基线"

exit 0
