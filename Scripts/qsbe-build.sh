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
# bcyyt-qos: 流级硬件 QoS——实时流/DNS 走 PPE 高优先 band(0645), 先于 fw4 flow add
P etc/uci-defaults/92-bcyyt-qos          755 bcyyt-qos-priority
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

echo "== [4.4/6] snmp-utils 运行文件 (cq 实机静态注入, 不覆盖底包已有) =="
# 底包无 snmp 客户端(topoext-poll.sh 交换机轮询依赖); 官方 24.10 feed 无 snmp-utils,
# 文件取自 VI 树编译实机(musl aarch64, 仅依赖 musl/libgcc/openssl——底包齐备)。
# 不覆盖策略: 底包已有的同名库(如 libpcre2)跳过, 避免版本冲突。
( cd "$INJ/inject/snmp-files" && find . -type f ) | while read -r f; do
        rel="${f#./}"
        if [ -e "$R/$rel" ]; then echo "  =  $rel (底包已有, 跳过)"; continue; fi
        mkdir -p "$R/$(dirname "$rel")"
        cp -a "$INJ/inject/snmp-files/$rel" "$R/$rel"
        echo "  +$rel"
done

echo "== [4.5/6] iptv-auth (OTA 预编译 ipk) + 缺失依赖自动补齐 =="
# 两腿均装(用户 IPQ95XX/IPQ95XX-WIFI-NO 线同款)。OTA 仓免凭据, 版本跟随 version.json,
# ipk 404 时回退最近可用历史版本(同 Packages.sh 逻辑); ipk 为 tar.gz(内含 data.tar.gz)。
OTA_RAW="https://gitee.com/bcyyt/my-openwrt/raw/main/packages"
IPTV_VER=$(curl -fsSL --retry 3 --connect-timeout 15 "$OTA_RAW/iptv-auth/version.json" | jq -r ".version" 2>/dev/null || true)
[ -n "$IPTV_VER" ] || IPTV_VER="2.3.80-r5"
iptv_ipk_ok() { curl -fsIL --retry 2 --connect-timeout 10 "$OTA_RAW/iptv-auth/iptv-auth_${1}_aarch64.ipk" >/dev/null 2>&1; }
if ! iptv_ipk_ok "$IPTV_VER"; then
        echo "  iptv-auth $IPTV_VER ipk 未上传(OTA apk-only release), 回退历史版本..."
        for IPTV_FB in $(curl -fsSL --retry 2 "$OTA_RAW/iptv-auth/version.json" | jq -r ".changelogs[].version" 2>/dev/null) 2.3.80-r5; do
                if iptv_ipk_ok "$IPTV_FB"; then IPTV_VER="$IPTV_FB"; break; fi
        done
fi
echo "  iptv-auth 版本: $IPTV_VER"
curl -fsSL --retry 3 -o "$WORK/iptv-auth.ipk" "$OTA_RAW/iptv-auth/iptv-auth_${IPTV_VER}_aarch64.ipk"
rm -rf "$WORK/iptv" && mkdir -p "$WORK/iptv"
tar -xzf "$WORK/iptv-auth.ipk" -C "$WORK/iptv"
[ -f "$WORK/iptv/data.tar.gz" ] && tar -xzf "$WORK/iptv/data.tar.gz" -C "$R" && echo "  +iptv-auth $IPTV_VER (data 树已并入)"
[ -f "$WORK/iptv/data.tar.gz" ] || { echo "FATAL: iptv-auth ipk 无 data.tar.gz" >&2; exit 1; }

# python3 依赖链补齐: 底包无 python3, 从官方 24.10 packages feed 递归拉缺失依赖(用户态纯文件,
# 与 24.10-SNAPSHOT 同系兼容; kmod 类不涉及)。已装包集以 rootfs 的 opkg control 清单为准。
# feed 路径动态探测: 24.10.x 小版本会被 downloads 收紧(24.10.2 已 404), 取最新可用;
# packages feed 架构目录为 aarch64_generic(不细分 cortex 变体)
PKGVER=$(curl -fsSL "https://downloads.openwrt.org/releases/" 2>/dev/null | grep -oE '24\.10\.[0-9]+' | sort -V | tail -1)
[ -n "$PKGVER" ] || PKGVER=24.10.8
curl -fsSL -o "$WORK/Packages.gz" "https://downloads.openwrt.org/releases/$PKGVER/packages/aarch64_generic/packages/Packages.gz" \
        || { echo "FATAL: 官方 packages index 拉取失败($PKGVER)" >&2; exit 1; }
R="$R" IDXGZ="$WORK/Packages.gz" PKGVER="$PKGVER" python3 - <<'PYDEPS'
import gzip, os, subprocess, sys, tarfile, tempfile, urllib.request, shutil
R = os.environ['R'] + '/'
have = {f[:-8] for f in os.listdir(R + 'usr/lib/opkg/info') if f.endswith('.control')}
idx = {}
for blk in gzip.decompress(open(os.environ['IDXGZ'],'rb').read()).decode('utf-8', 'ignore').split('\n\n'):
    n = d = fn = None
    for line in blk.splitlines():
        if line.startswith('Package: '): n = line[9:].strip()
        elif line.startswith('Depends: '): d = line[9:].strip()
        elif line.startswith('Filename: '): fn = line[10:].strip()
    if n and fn: idx[n] = (d, fn)
need, done = ['python3'], set()
while need:
    pkg = need.pop(0)
    if pkg in done or pkg in have: continue
    if pkg not in idx:
        print('  ! %s 不在官方 feed, 跳过' % pkg); done.add(pkg); continue
    deps, fname = idx[pkg]
    done.add(pkg)
    with tempfile.NamedTemporaryFile(suffix='.ipk') as tf:
        urllib.request.urlretrieve('https://downloads.openwrt.org/releases/%s/packages/aarch64_generic/packages/' % os.environ['PKGVER'] + fname, tf.name)
        ddir = tf.name + '.d'
        os.makedirs(ddir, exist_ok=True)
        with open(tf.name, 'rb') as fh:
            magic = fh.read(8)
        if magic.startswith(b'!<arch>'):
            subprocess.run(['ar', 'x', tf.name], cwd=ddir, check=True)
        else:
            with tarfile.open(tf.name) as t:
                t.extractall(ddir)
        inner = os.path.join(ddir, 'data.tar.gz')
        with tarfile.open(inner) as t2:
            t2.extractall(R)
    shutil.rmtree(ddir, ignore_errors=True)
    print('  +%s (官方 24.10 补齐)' % pkg)
    if deps:
        for x in deps.split(','):
            n = x.strip().split(' ')[0]
            if n and n != 'libc': need.append(n)
print('  依赖补齐完成, 新装 %d 包' % len(done))
PYDEPS

echo "== [4.6/6] lucky (本体二进制 + LuCI 前端, 两腿均装) =="
# LuCI 前端: gdy666/luci-app-lucky 仓库 root/ 整树 + lucky/files/{init,call,watchdog}
# 本体: gdy666/lucky latest release 的 linux_arm64 tar.gz(纯静态 go 二进制, 无额外依赖)
rm -rf "$WORK/lal" && git clone -q --depth 1 https://github.com/gdy666/luci-app-lucky.git "$WORK/lal"
( cd "$WORK/lal/luci-app-lucky/root" && find . -type f ) | while read -r f; do
        rel="${f#./}"; mkdir -p "$R/$(dirname "$rel")"
        cp -a "$WORK/lal/luci-app-lucky/root/$rel" "$R/$rel"
done
echo "  +luci-app-lucky 前端整树"
for lf in lucky-call lucky-watchdog; do
        [ -f "$WORK/lal/lucky/files/$lf" ] && install -m 755 "$WORK/lal/lucky/files/$lf" "$R/usr/bin/$lf" && echo "  +usr/bin/$lf"
done
LKY_TAG=$(curl -fsSL "https://api.github.com/repos/gdy666/lucky/releases/latest" | jq -r ".tag_name")
LKY_URL="https://github.com/gdy666/lucky/releases/download/$LKY_TAG/lucky_${LKY_TAG#v}_linux_arm64.tar.gz"
curl -fsSL --retry 3 -o "$WORK/lucky.tgz" "$LKY_URL"
tar -xzf "$WORK/lucky.tgz" -C "$WORK"
LKY_BIN=$(find "$WORK" -maxdepth 2 -name lucky -type f | head -1)
[ -n "$LKY_BIN" ] && install -m 755 "$LKY_BIN" "$R/usr/bin/lucky" && echo "  +usr/bin/lucky ($LKY_TAG)"
mkdir -p "$R/etc/init.d"
cp -a "$WORK/lal/lucky/files/lucky.init" "$R/etc/init.d/lucky"
# FIRMWARE-PERM-FIX 2026-12-21(与编译线同款): restore/migration 重写配置为 0666,
# root_managed() 拒读; init start 前幂等归一化回 700/600
R="$R" python3 - <<'PYLUCKY'
import os, sys
p = os.environ['R'].rstrip('/') + '/etc/init.d/lucky'

s = open(p, encoding='utf-8').read()
old = '\tumask 077\n\tmkdir -p "$config_dir" || return 1\n'
if 'FIRMWARE-PERM-FIX' in s:
    print('  lucky: 权限补丁已存在(幂等)'); sys.exit(0)
inject = (
    '\t# FIRMWARE-PERM-FIX 2026-12-21: restore/migration rewrites configs\n'
    '\t# world-writable (0666); luci lucky_core.lua root_managed() then refuses\n'
    '\t# to read them ("Cannot safely read base configuration"). Normalize.\n'
    '\tchmod 700 "$config_dir" 2>/dev/null\n'
    '\tchmod 600 "$config_dir"/*.lkcf 2>/dev/null\n'
    '\tfind "$config_dir" -maxdepth 1 \\( -name "admin.toml" -o -name ".admin.*" -o -name "admin.toml.*" \\) -exec chmod 600 {} + 2>/dev/null\n'
)
if old not in s:
    print('  lucky: 权限补丁未命中(init 结构变了), 保持原样'); sys.exit(0)
open(p, 'w', encoding='utf-8').write(s.replace(old, old + inject, 1))
print('  lucky: 配置权限归一化补丁已应用')
PYLUCKY
chmod 755 "$R/etc/init.d/lucky"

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
for s in fanctl ledctl-leds adash iptv-auth lucky; do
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
