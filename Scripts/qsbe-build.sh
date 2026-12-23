#!/usr/bin/env bash
# QSBE 线构建：SBE1V1K QSDK14 底包 + Carbon 主题 + bcyyt 私有插件 → 文件级 repack
# 两条腿: wifi(全量) / wifi-no(剥离 ath12k, 纯有线)
# 依赖: squashfs-tools; 只改 rootfs, kernel/NSS/PPE/ECM 驱动保持底包版本
# 用法: ./Scripts/qsbe-build.sh wifi|wifi-no
set -euo pipefail

VARIANT="${1:?用法: qsbe-build.sh wifi|wifi-no}"
case "$VARIANT" in
        wifi|wifi-no) ;;
        *) echo "未知变体: $VARIANT" >&2; exit 1 ;;
esac

ROOT="$(pwd)"
QSDK="$ROOT/qsdk-src"
CI="$ROOT"
WORK="$ROOT/.qsbe-work"
OUT="$ROOT/out"
BASE_SHA256=71baf1848eaabedc01100d292e02172584f0512768f72dd10fb2f263c851bc06
KERNEL_OFF=7168000
INJ="$CI/Scripts"
mkdir -p "$OUT"

command -v unsquashfs >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq squashfs-tools; }

rm -rf "$WORK"; mkdir -p "$WORK"
# trap 移除: 后台跑时避免外部 kill 触发清理

echo "== [1/6] 拼装并校验底包 =="
cat "$QSDK"/prebuilt/base-v104-open.bin.part* > "$WORK/base.bin"
GOT=$(sha256sum "$WORK/base.bin" | cut -d' ' -f1)
[ "$GOT" = "$BASE_SHA256" ] || { echo "底包校验失败: $GOT" >&2; exit 1; }
tar xf "$WORK/base.bin" -C "$WORK"
D="$WORK/sysupgrade-sbe1v1k"
[ -f "$D/kernel" ] && [ -f "$D/root" ] || { echo "底包布局异常" >&2; exit 1; }

echo "== [2/6] 解 rootfs =="
unsquashfs -f -q -d "$WORK/rootfs" "$D/root" >/dev/null
[ -f "$WORK/rootfs/www/index.html" ] || { echo "rootfs 解包不完整" >&2; exit 1; }
R="$WORK/rootfs"
P(){ mkdir -p "$R/$(dirname "$1")" && install -m "$2" "$INJ/$3" "$R/$1"; echo "  +$1"; }

echo "== [3/6] Carbon 主题 (Scripts/carbon-theme 静态树) =="
( cd "$INJ/carbon-theme" && find . -type f ) | while read -r f; do
        rel="${f#./}"
        mkdir -p "$R/$(dirname "$rel")"
        cp -a "$INJ/carbon-theme/$rel" "$R/$rel"
done
echo "  carbon-theme 文件树已覆盖"

echo "== [4/6] 注入私有插件与 bcyyt 修改 =="
# adash: Carbon 徽章仪表盘 (CGI + cron 后端 + conntrack sysctl)
P www/cgi-bin/adash                      755 adash-cgi
P www/luci-static/resources/carbon-bcyyt.js 644 carbon-bcyyt.js
P etc/uci-defaults/99_adash-cron         755 adash-ucid
P etc/sysctl.d/21-adash-conntrack.conf   644 adash-sysctl.conf
# luci-app-fanctl: SBE1V1K 风扇双通道调速
P usr/bin/fanctl                         755 fanctl-daemon
P etc/init.d/fanctl                      755 fanctl-initd
P etc/config/fanctl                      644 fanctl-config
P www/luci-static/resources/view/fanctl.js    644 fanctl-view.js
P usr/share/luci/menu.d/luci-app-fanctl.json  644 fanctl-menu.json
P usr/share/rpcd/acl.d/luci-app-fanctl.json   644 fanctl-acl.json
# luci-app-ledctl: 状态灯/存储一页配
P usr/libexec/ledctl-ctl                 755 ledctlapp-ctl
P etc/init.d/ledctl-leds                 755 ledctlapp-initd
P www/luci-static/resources/view/ledctl.js    644 ledctlapp-view.js
P usr/share/luci/menu.d/luci-app-ledctl.json  644 ledctlapp-menu.json
P usr/share/rpcd/acl.d/luci-app-ledctl.json   644 ledctlapp-acl.json
# bcyyt-base: LuCI 仅内网 80 防御性固化
P etc/uci-defaults/99-bcyyt-base         755 bcyyt-base-defaults
# SBE1V1K 网络自愈三件套 (坑4/坑5/坑7)
P etc/hotplug.d/iface/99-wan6-retry      755 inject/99-wan6-retry
P etc/hotplug.d/iface/98-ra-mtu          755 inject/98-ra-mtu
P etc/sysctl.d/99-wan-ra.conf            644 inject/99-wan-ra.conf
# zte-wifi: ZTE mesh 无线客户端详情 (仅 wifi 腿)
if [ "$VARIANT" = "wifi" ]; then
        P usr/lib/zte-wifi.py            755 zte-wifi.py
        P etc/init.d/zte-wifi            755 zte-initd
        P www/cgi-bin/zteinfo            755 zteinfo-cgi.sh
        P www/luci-static/resources/view/zte-wifi.js 644 zte-wifi-view.js
        P usr/share/luci/menu.d/luci-app-zte-wifi.json   644 zte-menu.json
        P usr/share/rpcd/acl.d/luci-app-zte-wifi.json    644 zte-acl.json
fi

echo "== [5/6] uci-defaults 与变体差异 =="
# Carbon 默认主题 + 服务自启 + 主机名 (底包无线配置保持原样, sbe1v1k-wifi 机制接管)
mkdir -p "$R/etc/uci-defaults"
cat > "$R/etc/uci-defaults/99-qsbe-enable" <<'EN'
#!/bin/sh
uci -q set luci.main.mediaurlbase='/luci-static/carbon'
uci -q commit luci
uci -q set system.@system[0].hostname='OWRT'
uci -q set system.@system[0].timezone='CST-8'
uci -q set system.@system[0].zonename='Asia/Shanghai'
uci -q commit system
for s in fanctl ledctl-leds adash; do
        [ -x /etc/init.d/$s ] && /etc/init.d/$s enable 2>/dev/null
done
exit 0
EN
chmod 755 "$R/etc/uci-defaults/99-qsbe-enable"
if [ "$VARIANT" = "wifi-no" ]; then
        echo "  wifi-no: 剥离 ath12k 无线栈"
        rm -rf "$R"/lib/modules/*/ath12k* "$R"/lib/firmware/ath12k \
               "$R"/etc/modules.d/ath12k "$R"/etc/ath12k-module-params.d \
               "$R"/etc/init.d/sbe1v1k-wifi "$R"/usr/sbin/sbe1v1k-wifi-apply \
               "$R"/lib/firmware/ath11k 2>/dev/null || true
        cat > "$R/etc/uci-defaults/99-qsbe-wifi-off" <<'WO'
#!/bin/sh
# QSBE wifi-no: 无线栈已剥离, 兜底禁用任何残留 radio
uci -q show wireless | grep -q '=wifi-iface\|=wifi-device' && {
        for r in $(uci -q show wireless | sed -n 's/^wireless\.\([^.]*\)=wifi-device.*/\1/p'); do
                uci -q set wireless.$r.disabled='1'
        done
        uci -q commit wireless
}
for s in sbe1v1k-wifi zte-wifi; do
        [ -x /etc/init.d/$s ] && /etc/init.d/$s disable 2>/dev/null
done
exit 0
WO
        chmod 755 "$R/etc/uci-defaults/99-qsbe-wifi-off"
fi

echo "== [6/6] 重打 squashfs + tar/raw =="
mksquashfs "$R" "$D/root.new" -comp xz -b 262144 -all-root -noappend -no-xattrs \
        > "$WORK/mksquashfs.log" 2>&1 || { echo "mksquashfs 失败:"; tail -15 "$WORK/mksquashfs.log" >&2; exit 1; }
mv "$D/root.new" "$D/root"
STAMP=$(date +%Y%m%d)
TAG="sbe1v1k-qsdk14-carbon-$VARIANT-$STAMP"
tar -C "$WORK" -cf "$OUT/$TAG-sysupgrade.bin" sysupgrade-sbe1v1k
cp "$D/kernel" "$OUT/$TAG-raw.bin"
truncate -s "$KERNEL_OFF" "$OUT/$TAG-raw.bin"
cat "$D/root" >> "$OUT/$TAG-raw.bin"
( cd "$OUT" && sha256sum "$TAG-sysupgrade.bin" "$TAG-raw.bin" > "$TAG.sha256" )
ls -lh "$OUT"/$TAG*
echo "QSBE $VARIANT 构建完成: $TAG"
