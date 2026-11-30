#!/bin/bash
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 VIKINGYFY

#===FWX 全家桶移植注入（QCB-FWX 线专用，2026-11-30 建）===
#源: fanchmwrt/fanchmwrt (fanchmwrt-25.12.6 分支) + fanchmwrt/fanchmwrt-packages
#目标: VIKINGYFY/immortalwrt owrt 分支 IPQ95XX (SBE1V1K, kernel 6.18)
#
#移植内容（源分析结论 2026-11-30）:
#  package/fcm/{fwx,fwxd,libfwx_common,shortcut-fe,luci-theme-fanchmwrt}   → ./package/fcm/
#  fanchmwrt-packages 仓 19 个 luci-app-fwx-*                              → ./package/
#  target/linux/generic/hack-6.12/950-fwx-nf-conn-struct-user-hook.patch → hack-6.18/954-*
#    (首轮实测教训 2026-11-30: fwx_main.c 报 'struct nf_conn has no member named
#     fwx_data' —— fanchmwrt 还有第二个自研内核补丁漏移植。内容: ① nf_conntrack.h
#     定义 struct nf_fwx_data 并插入 struct nf_conn ② 新文件 nf_fwx_user.h
#     (fwx_user_ops 注册接口) ③ nf_conntrack_core.c 三处(ops 实现/alloc 初始化/
#     destroy 调 nf_fwx_user_conn_del) ④ nf_conntrack_standalone.c 三处。
#     fwx.ko 与 sfe_cm.c(dpi_compat 检查 ct->fwx_data.app_id) 都依赖它)
#  target/linux/generic/hack-6.12/952-net-netfilter-shortcut-fe-hook.patch → hack-6.18/955-*
#    (内核补丁三件事: ① net/dev.c athrs_fast_nat_recv 收包快路径钩子
#     ② skbuff.h fast_forwarded 标记位 ③ net/Kconfig CONFIG_SHORTCUT_FE
#     ④ nf_conntrack_core.c SFE 独立 destroy 通知链——fanchmwrt 版 sfe_cm.c
#     调用 nf_sfe_register_destroy_notifier() 自定义符号, 没有此补丁模块编不过)
#
#不移植（源分析结论）:
#  fullconenat / fullconenat-nft — owrt 树 986-add-sonic-fullcone-to-nft.patch 已有
#    原生 fullcone, fcm 版 KernelPackage/nft-fullcone 符号与其撞车
#  fcm 的 LuCI 路由均为独立命名空间(admin/fwx_*/admin/fwx_advance), 不与标准
#  LuCI 页面冲突, 19 应用可全量编入
#
#已知风险观察点（按 CI 日志定位后在此追加适配）:
#  R1 [已解除 2026-11-30 首轮] 952→955 补丁打 6.18 通过（内核 prepare 存活远超窗口）
#  R2 [已解除 2026-11-30 首轮] shortcut-fe.ko 6.18 编译未报错
#  R4 [首轮实测修复 2026-11-30] 950→954 补丁补移植（fwx_data 漏带）,
#     待本轮验证 nf_conntrack.h/standalone.c 在 6.18 的 hunk fuzz
#  R3 fwxd 用户态依赖 libmosquitto/libsqlite3/rpcd-mod-iwinfo 均在官方 feed

FWX_BRANCH="fanchmwrt-25.12.6"
FWX_TMP="/tmp/fwx-src"

#1) feeds 去重（防御性: fanchmwrt 组件官方 feed 本没有, 但防 feed 漚动引入同名件）
for NAME in fwx fwxd libfwx_common shortcut-fe fanchmwrt; do
        FOUND=$(find ./feeds/luci/ ./feeds/packages/ -maxdepth 3 -type d -iname "*$NAME*" 2>/dev/null)
        [ -n "$FOUND" ] && echo "$FOUND" | while read -r DIR; do rm -rf "$DIR"; echo "FWX dedup: $DIR"; done
done

#2) sparse clone fanchmwrt 主仓（blob:none + sparse 只取 package/fcm 与内核补丁,
#   避免拉全树 44+ targets 的 checkout 开销）
rm -rf "$FWX_TMP"
git clone --depth 1 --single-branch --branch "$FWX_BRANCH" --filter=blob:none --sparse \
        "https://github.com/fanchmwrt/fanchmwrt.git" "$FWX_TMP" || { echo "FATAL: fanchmwrt 主仓克隆失败"; exit 1; }
(cd "$FWX_TMP" && git sparse-checkout set package/fcm target/linux/generic/hack-6.12) || { echo "FATAL: sparse-checkout 失败"; exit 1; }
FWX_HASH=$(git -C "$FWX_TMP" rev-parse --short HEAD)
echo "fanchmwrt 源: $FWX_HASH ($FWX_BRANCH)"

#3) 提取 5 个 fcm 包（fullconenat 两件不移植, 见头部注释）
mkdir -p ./package/fcm
for PKG in fwx fwxd libfwx_common shortcut-fe luci-theme-fanchmwrt; do
        [ -f "$FWX_TMP/package/fcm/$PKG/Makefile" ] || { echo "FATAL: fcm/$PKG/Makefile 缺失（上游结构变了？）"; exit 1; }
        rm -rf "./package/fcm/$PKG"
        cp -a "$FWX_TMP/package/fcm/$PKG" "./package/fcm/"
        rm -rf "./package/fcm/$PKG/.git" 2>/dev/null
        echo "fcm 包注入: package/fcm/$PKG"
done

#4) SFE 内核补丁 952 → hack-6.18/955（避开 owrt 树已有的 952 多注册者补丁,
#   两者同文件不同函数——owrt952 只改 nf_conntrack_init_net, fanchmwrt 版只改
#   nf_ct_delete, 无 hunk 冲突, 机制独立共存）
SRC_PATCH="$FWX_TMP/target/linux/generic/hack-6.12/952-net-netfilter-shortcut-fe-hook.patch"
[ -f "$SRC_PATCH" ] || { echo "FATAL: 952 SFE 内核补丁缺失（上游改名？）"; exit 1; }
DST_PATCH="./target/linux/generic/hack-6.18/955-net-netfilter-shortcut-fe-hook.patch"

#4.1) 确定性适配: 删除 skbuff.h 的第二个 hunk（纯注释 typo, 见头部注释 R1）
python3 - "$SRC_PATCH" "$DST_PATCH" <<'PYEOF'
import sys, re
src, dst = sys.argv[1], sys.argv[2]
text = open(src, encoding='utf-8', errors='replace').read()

# 定位 skbuff.h 段, 段内保留第一个 hunk, 删除第二个及之后（第二个就是注释 typo hunk）;
# 正则容忍 --- / +++ 行尾时间戳（fanchmwrt patch 以 diff -urN 生成带时间戳）
m = re.search(r'(--- a/include/linux/skbuff\.h[^\n]*\n\+\+\+ b/include/linux/skbuff\.h[^\n]*\n)(.*?)(?=--- a/|\Z)', text, re.S)
if m:
    seg = m.group(2)
    hunks = seg.split('\n@@ ')
    keep = hunks[0]
    if len(hunks) > 1:
        dropped = 0
        rest = []
        for h in hunks[1:]:
            # 注释 typo hunk: 上游把注释行改成反引号开头的废行, 对功能无意义
            if '` *' in h:
                dropped += 1
                continue
            rest.append(h)
        seg_new = keep + ''.join('\n@@ ' + h for h in rest)
        text = text[:m.start(2)] + seg_new + text[m.end(2):]
        print(f"952 补丁适配: 删除 skbuff.h 注释 typo hunk x{dropped}")
    else:
        print("952 补丁适配: skbuff.h 仅单 hunk, 原样保留")
else:
    print("952 补丁适配: 未找到 skbuff.h 段, 原样输出")
open(dst, 'w', encoding='utf-8').write(text)
PYEOF
chmod 0644 "$DST_PATCH"
echo "SFE 内核补丁 → $DST_PATCH"

#4.2) fwx_data 内核补丁 950 → hack-6.18/954（首轮实测漏带, 见头部 R4 注释;
#     编号 954 排在 955 前, fwx_data 结构先于 SFE 补丁就位; 两补丁同改
#     nf_conntrack_core.c 但函数区不同——954 改 include/ops/alloc/destroy,
#     955 改 nf_ct_delete, 串行应用靠上下文锚点+fuzz 匹配）
SRC_PATCH2="$FWX_TMP/target/linux/generic/hack-6.12/950-fwx-nf-conn-struct-user-hook.patch"
[ -f "$SRC_PATCH2" ] || { echo "FATAL: 950 fwx 内核补丁缺失（上游改名？）"; exit 1; }
DST_PATCH2="./target/linux/generic/hack-6.18/954-fwx-nf-conn-struct-user-hook.patch"
cp -a "$SRC_PATCH2" "$DST_PATCH2"
chmod 0644 "$DST_PATCH2"
echo "fwx_data 内核补丁 → $DST_PATCH2"

#5) 19 个 luci-app-fwx-*（fanchmwrt-packages 仓, luci.mk 绝对路径引用, 放 package/ 根即可）
rm -rf /tmp/fcm-apps
git clone --depth 1 --single-branch "https://github.com/fanchmwrt/fanchmwrt-packages.git" /tmp/fcm-apps || { echo "FATAL: fanchmwrt-packages 克隆失败"; exit 1; }
FWX_APPS_HASH=$(git -C /tmp/fcm-apps rev-parse --short HEAD)
APP_COUNT=0
for APP in /tmp/fcm-apps/luci-app-fwx-*; do
        [ -f "$APP/Makefile" ] || { echo "FATAL: $(basename $APP)/Makefile 缺失"; exit 1; }
        rm -rf "./package/$(basename "$APP")"
        cp -a "$APP" "./package/"
        rm -rf "./package/$(basename "$APP")/.git" 2>/dev/null
        APP_COUNT=$((APP_COUNT + 1))
done
echo "fanchmwrt-packages 源: $FWX_APPS_HASH (luci-app-fwx-* x$APP_COUNT)"
[ "$APP_COUNT" -ge 19 ] || echo "::warning::luci-app-fwx 应用数 $APP_COUNT 少于预期的 19（上游增删了应用？）"

#6) 注入完整性校验（FATAL 早退, 不带病进入 2 小时的编译）:
#   6 件 fcm 包 + 内核补丁 + 应用计数 + kmod Makefile 语法抽检
CHECK_FAIL=0
for PKG in fwx fwxd libfwx_common shortcut-fe luci-theme-fanchmwrt; do
        [ -f "./package/fcm/$PKG/Makefile" ] || { echo "FATAL: package/fcm/$PKG 未落盘"; CHECK_FAIL=1; }
done
[ -f "$DST_PATCH" ] || { echo "FATAL: 955 内核补丁未落盘"; CHECK_FAIL=1; }
[ -f "$DST_PATCH2" ] || { echo "FATAL: 954 内核补丁未落盘"; CHECK_FAIL=1; }
[ -f "./package/luci-app-fwx-appfilter/Makefile" ] || { echo "FATAL: luci-app-fwx-appfilter 未落盘"; CHECK_FAIL=1; }
[ "$APP_COUNT" -ge 19 ] || CHECK_FAIL=1

#   kmod Makefile 语法抽检: 仅告警不判死——KernelPackage 宏在无内核准备变量的
#   dry-run 下可能误报, 真正的硬门禁在 TEST 轮 make defconfig 的包元数据扫描
#   （坏 Makefile 在那步立即 FATAL, 等价于 HIOP 线 missing separator 的提前拦截）
WRT_ROOT=$PWD
for KMOD in package/fcm/fwx package/fcm/shortcut-fe; do
        (cd "$KMOD" && make --no-print-directory -f Makefile TOPDIR="$WRT_ROOT" INCLUDE_DIR="$WRT_ROOT/include" -n >/dev/null 2>/tmp/fwx_syntax.err) \
                && echo "$KMOD Makefile 语法: OK" \
                || { echo "::warning::$KMOD Makefile dry-run 未通过（KernelPackage 宏无内核变量时可能误报, 以 TEST 轮 defconfig 为准）"; head -3 /tmp/fwx_syntax.err; }
done

if [ "$CHECK_FAIL" = "1" ]; then
        echo "=== FWX 注入校验失败, 中止（避免浪费整轮编译）==="
        exit 1
fi

echo "=== FWX 全家桶注入完成 ==="
echo "  fcm 内核/用户态件: fwx kmod + fwxd + libfwx_common + shortcut-fe(SFE) + fanchmwrt 主题"
echo "  LuCI 应用: $APP_COUNT 件（防火墙/应用过滤/MAC过滤/上网记录/家长控制/仪表盘/加速开关等）"
echo "  内核补丁: hack-6.18/954（nf_fwx_data 字段 + fwx_user_ops 注册接口）
            hack-6.18/955（SFE 收包钩子 + CONFIG_SHORTCUT_FE + 独立 destroy 通知链）"
echo "  源版本: fanchmwrt@$FWX_HASH + fanchmwrt-packages@$FWX_APPS_HASH"
