/* carbon-bcyyt v3.7 — PPE 环+明细 / IPv6 完整显示 / CPU 环点击历史曲线
 * v3.13: 分端保底——v3.12 的 main 220px 固定在手机窄行把侧列挤坏(用户反馈),
 *        手机(<768px)改 45% 自适应, 桌面保持 220px; aside 收缩两端通用
 * v3.12: aside 收缩方案——45% 保底把 aside(shrink:0) 挤出卡片致跨卡文字叠印(用户反馈),
 *        改 main 固定 220px 保底 + aside 可收缩 + MAC 省略号, 动态验证: 拆断0/溢出0
 * v3.11: 客户端主列保底宽(IP 竖排修复)
 * v3.10: break-all→overflow-wrap:break-word——桌面端IP在数字中间断行/竖排(用户截图反馈),
 *        break-word 只在整词放不下时于空格处换行, IP 永不拆断, 手机完整/桌面单行
 * v3.9: 列表行(.cb-list-sub)放开单行省略号截断(手机IP完整显示)
 * v3.8: ZTE 徽章只改色不改模式——仅 background/color 两条,
 *       显示模式(圆角/padding/换行/光标)完全继承通用 .cb-tag(用户需求)
 * v3.7: ZTE 徽章 teal 配色迁移; 速率行恢复显示(用户反馈 v3.6 隐藏后不如灰色版全), 去除截断全单行显示
 * v3.6: ZTE 徽章 teal 配色迁移(主题 css 无 cb-tag-zte, 外挂注入), 移动端 132px 截断
 * v3.5: MTK-CARBON 线 PPE 适配——MTK 的 PPE 与 QCB 不一样(2026-12-04)：
 *       ①容量口径按布局(layout 字段, CGI 同步升级): 仅 qcom(active_flows) 有真实
 *       容量; dual/mtk/hnat 无内核容量接口 → 删除硬回退 4096(QCB 专属值, MTK 上
 *       占用率失真), 无 cap 时环改按绑定率(绑定/表项)计算
 *       ②绑定明细: bv4/bv6 可分时显示分计行, 仅绑定合计可读(hnat 回退/mtk 防御
 *       解析)时显示"绑定合计"行
 *       ③host/下一跳资源池行为 qcom 专属(CGI 输出 null)自动隐藏, MTK 不再显示
 *       数据端 CGI 四布局: dual(ppe0/ppe1) / mtk(mtk_ppe) / hnat(mtkhnat) / qcom
 * v3.4: CPU 历史曲线移动端修复——①触摸滑动跟随显示数值: 捕获层补
 *       touch-action:none + touch 事件兜底(iOS Safari SVG 内不连续派发
 *       pointermove, preventDefault 阻止浏览器抢手势滚页面); ②提示框翻转
 *       定位: 数据点在下半区数值置图表顶部/上半区置数据点下方, 手指
 *       永不遮挡数值(实机反馈: 数值在最底部被手指挡住)
 * v3.3: 删「PPE 条目 v4/v6」行——IPQ95XX 条目分布与绑定数值恒等(实机 42/0
 *       两行重复), 按需求只留绑定行
 * v3.2: PPE 明细行口径修正——表项改"占用/容量"(152/4096)对齐环副标;
 *       v4/v6 正名为条目分布, 新增真绑定明细 bv4/bv6(用户实机反馈)
 * v3.1: 非概览页静默自毁(修跨页污染弹标 bug, 2026-11-28 实机)
 * v3.0: ① CPU 环可点击 → 弹出 3h/24h 历史曲线(数据 /cgi-bin/adash?sys_hist=1)
 *       ② IPv6 手机/电脑显示不全修复(.cb-ip6 放开换行 word-break)
 * v2.2: MutationObserver 抗 Carbon 15s 重渲染
 * 数据源: /cgi-bin/adash (25s 缓存) + ?sys_hist=1 (每分钟点列, 60s 前端缓存)
 * 卸载: 删本文件 + footer.ut 中标 <!-- bcyyt badges --> 的行
 */
(function () {
        'use strict';
        if (window.__carbonBcyytLoaded) return;
        window.__carbonBcyytLoaded = true;

        var dbg = 0;
        var timer = null;
        var fmtOk = null;
                var lastFan = null;

        function esc(s) {
                return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
                        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
                });
        }

        /* ═══════════ ① 样式注入: IPv6 修复 + CPU 环手势 + 弹层 ═══════════ */
        function injectStyle() {
                if (document.getElementById('cb-bcyyt-style')) return;
                var st = document.createElement('style');
                st.id = 'cb-bcyyt-style';
                st.textContent =
                        /* ZTE 徽章配色(原 carbon-bcyyt css 版迁移): teal 主色, 速率行默认隐藏悬停见 */
                        '.cb-tag-zte{background:color-mix(in srgb,var(--cb-teal) 14%,transparent);' +
                        'color:var(--cb-teal)}' +
                        /* 列表行(设备IP/接口等)放开单行省略号截断, 允许换行完整显示(手机) */
                        '.cb-list-sub{white-space:normal !important;overflow:visible !important;' +
                        'text-overflow:clip !important;overflow-wrap:break-word;line-height:1.45}' +
                        /* 列表主列保底宽度: 官方 .cb-list-main{min-width:0} 允许被右侧租约/MAC列
                           压缩到 1 字符宽, IP 任何 break 策略都会逐字符竖排; 45% 保底后 IP 单行 */
                        '.cb-clients .cb-list-main{min-width:220px !important}' +
                        /* 手机窄行 220px 固定保底吃满行宽把侧列挤坏, 手机改 45% 自适应保底 */
                        '@media(max-width:767px){.cb-clients .cb-list-main{min-width:45% !important}}' +
                        /* 官方 aside flex:0 0 auto(shrink:0) 不可收缩——main 保底后 aside 被挤出卡片,
                           跨卡片文字叠印; 改可收缩+MAC 省略号, 总宽恒不超行宽 */
                        '.cb-clients .cb-list-aside{flex-shrink:1 !important;min-width:0 !important;overflow:hidden}' +
                        '.cb-clients .cb-list-aside .cb-mono{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
                        /* IPv6 完整显示: 放开 nowrap+ellipsis, 允许在任意字符处换行 (手机/电脑通用) */
                        '.cb-ip6{white-space:normal !important;word-break:break-all !important;' +
                        'overflow:visible !important;text-overflow:clip !important;line-height:1.45 !important;display:inline-block !important;max-width:100% !important}' +
                        /* CPU 环可点手势 */
                        '.cb-rings .cb-ring:first-child{cursor:pointer}' +
                        /* CPU 历史弹层 (Carbon 玻璃风格, 深浅色随 --cb-* 变量) */
                        '.cb-cpu-ov{position:fixed;inset:0;z-index:99998;background:rgba(15,23,42,.45);' +
                        '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);display:flex;' +
                        'align-items:center;justify-content:center;padding:16px;animation:cbFade .18s}' +
                        '@keyframes cbFade{from{opacity:0}to{opacity:1}}' +
                        '.cb-cpu-card{background:var(--cb-card,#fff);border:1px solid var(--cb-border,#e5e5ea);' +
                        'border-radius:16px;box-shadow:0 18px 48px rgba(0,0,0,.25);width:min(92vw,560px);' +
                        'padding:16px 18px 14px;color:inherit;max-height:88vh;overflow:auto}' +
                        '.cb-cpu-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}' +
                        '.cb-cpu-title{font-weight:600;font-size:14px;display:flex;align-items:center;gap:7px}' +
                        '.cb-cpu-x{border:0;background:transparent;font-size:18px;line-height:1;cursor:pointer;' +
                        'color:inherit;opacity:.55;padding:4px 8px;border-radius:8px}' +
                        '.cb-cpu-x:hover{opacity:1;background:var(--cb-fill,rgba(0,0,0,.06))}' +
                        '.cb-cpu-tabs{display:flex;gap:6px;margin-bottom:10px}' +
                        '.cb-cpu-metric-tabs{margin-top:2px;margin-bottom:14px}' +
                        '.cb-cpu-tab{border:1px solid var(--cb-border,#e5e5ea);background:transparent;color:inherit;' +
                        'font-size:12px;padding:4px 14px;border-radius:99px;cursor:pointer}' +
                        '.cb-cpu-tab.on{background:var(--cb-accent,#0a84ff);border-color:var(--cb-accent,#0a84ff);color:#fff}' +
                        '.cb-cpu-svg{display:block;width:100%;height:190px}' +
                        '.cb-cpu-stats{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}' +
                        '.cb-cpu-st{flex:1;min-width:90px;border:1px solid var(--cb-border,#e5e5ea);border-radius:12px;' +
                        'padding:8px 10px;text-align:center}' +
                        '.cb-cpu-st small{display:block;opacity:.6;font-size:10px;margin-bottom:2px}' +
                        '.cb-cpu-st b{font-size:15px;font-variant-numeric:tabular-nums}';
                document.head.appendChild(st);
        }

        /* ═══════════ ② PPE 环 + 绑定明细 (v3.5 布局自适应) ═══════════ */
        function renderPpe(p) {
                var rings = document.querySelector('.cb-res-body .cb-rings');
                if (!rings) return false;
                var p0 = p && p.ppe0 ? p.ppe0 : null;
                var used = p0 ? (p0.t || p0.b || 0) : 0;
                var cap = (p && p.cap) || 0;
                var bnd = ((p0 && p0.b) || 0) + (p && p.ppe1 ? (p.ppe1.b || 0) : 0);
                /* 容量口径按布局: 仅 qcom(active_flows) 提供 cap → 占用率;
                 * dual/mtk/hnat 无内核容量接口 → 绑定率(绑定/表项), 绑定不可读时 0 */
                var pct = cap > 0
                        ? Math.min(100, Math.round(used / cap * 100))
                        : (p && p.hw && used > 0 ? Math.min(100, Math.round(bnd / used * 100)) : 0);
                var ring = document.getElementById('cb-ppe-ring');
                if (!ring) {
                        ring = document.createElement('div');
                        ring.className = 'cb-ring';
                        ring.id = 'cb-ppe-ring';
                        ring.innerHTML =
                                '<svg viewBox="0 0 100 100" aria-hidden="true">' +
                                '<circle class="cb-ring-track" cx="50" cy="50" r="42"></circle>' +
                                '<circle class="cb-ring-bar" cx="50" cy="50" r="42" style="stroke:var(--cb-blue);stroke-dashoffset:263.89" stroke-dasharray="263.89"></circle>' +
                                '</svg>' +
                                '<div class="cb-ring-center"><b>0<small>%</small></b></div>' +
                                '<div class="cb-ring-label">PPE</div>' +
                                '<div class="cb-ring-sub" id="cb-ppe-sub">--</div>';
                        ring.title = 'PPE 硬件加速表项占用';
                        rings.appendChild(ring);
                }
                ring.querySelector('.cb-ring-center b').innerHTML = pct + '<small>%</small>';
                ring.querySelector('.cb-ring-bar').style.strokeDashoffset = (263.89 * (1 - pct / 100)).toFixed(2);
                var sub = ring.querySelector('#cb-ppe-sub');
                if (sub) {
                        sub.textContent = p && p.hw
                                ? (cap > 0 ? used + ' / ' + cap : used + ' 条 · 绑定 ' + bnd)
                                : '已关闭';
                        ring.title = p && p.hw
                                ? (cap > 0
                                        ? 'PPE 硬件加速 · ' + (p0 ? '表项 ' + p0.t + '/' + cap + ' · 绑定 v4 ' + p0.v4 + ' / v6 ' + p0.v6 : '')
                                        : 'PPE 硬件加速(' + ((p && p.layout) || 'MTK') + ' 布局) · 表项 ' + used + ' · 绑定 ' + bnd)
                                : 'PPE 硬件加速未启用';
                }
                ring.style.opacity = (p && p.hw) ? '' : '.45';
                renderKvDetail(p);
                return true;
        }

        var lastPpe = null;

        function renderKvDetail(p) {
                if (p) lastPpe = p;
                var kv = document.querySelector('.cb-res-body .cb-kv');
                var loadLi = kv && kv.querySelector('li');
                if (!kv || !loadLi) return;
                var box = document.getElementById('cb-ppe-kv');
                if (!box) {
                        box = document.createElement('div');
                        box.id = 'cb-ppe-kv';
                        box.style.cssText = 'margin-top:6px;border-top:1px solid var(--cb-border);padding-top:6px';
                        loadLi.insertAdjacentElement('afterend', box);
                }
                var q = p || lastPpe;
                var q0 = q && q.ppe0 ? q.ppe0 : null;
                var cap = (q && q.cap) || 0; /* renderKvDetail 独立作用域, 自取容量(qcom 才有, 见 v3.5) */
                if (!q || !q.hw) {
                        box.style.display = 'none';
                } else {
                        box.style.display = '';
                        var rows = [];
                        if (q0) {
                                /* 表项: 有容量(qcom)显示占用/容量, MTK 布局显示条数(无容量接口) */
                                rows.push(['PPE 表项',
                                        (cap > 0 ? q0.t + ' / ' + cap + ' (' + Math.round(q0.t / cap * 100) + '%)' : q0.t + ' 条') +
                                        (q.ppe1 && q.ppe1.t ? '  (+PPE1 ' + (cap > 0 ? q.ppe1.t + '/' + cap : q.ppe1.t + ' 条') + ')' : '')]);
                                /* 绑定明细: bv4/bv6 分计可读(qcom/hnat all_entry)显示分计行;
                                 * 仅绑定合计可读(hnat hnat_stats 回退)显示合计行;
                                 * 全不可读(mtk_ppe dump 无 state 字段)显示占位 0/0, 待实机 dump 格式精修 */
                                var q1 = q.ppe1 || {};
                                if (q0.bv4 || q0.bv6 || q1.bv4 || q1.bv6)
                                        rows.push(['PPE 绑定 v4 / v6', q0.bv4 + ' / ' + q0.bv6]);
                                else if (q0.b || q1.b)
                                        rows.push(['PPE 绑定', q0.b + (q1.b ? ' + PPE1 ' + q1.b : '')]);
                                else
                                        rows.push(['PPE 绑定 v4 / v6', '0 / 0']);
                        }
                        if (q.host && q.host.c) rows.push(['Host 表占用', q.host.a + ' / ' + q.host.c + ' (' + Math.round(q.host.a / q.host.c * 100) + '%)']);
                        if (q.nh && q.nh.c) rows.push(['下一跳表占用', q.nh.a + ' / ' + q.nh.c + ' (' + Math.round(q.nh.a / q.nh.c * 100) + '%)']);
                        box.innerHTML = rows.map(function (r) {
                                return '<li class="cb-kv-help" style="list-style:none" title="' + esc(r[0]) + '"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></li>';
                        }).join('');
                }
                renderFanRow(kv);
        }

        /* 风扇转速行: 插在最后一个温度行下(v4.52; 数据 adash system.fan_rpm,
         * SBE1V1K 为 hwmon14 pwmfan fan1_input; 无风扇/读数无效时隐藏行) */
        var fanLi = null;
        function renderFanRow(kv) {
                if (!kv) return;
                if (!lastFan || lastFan <= 0 || lastFan > 20000) {
                        if (fanLi) { fanLi.remove(); fanLi = null; }
                        return;
                }
                /* 每轮重校准位置: 温度行由 Carbon 核心异步渲染, 首次可能尚未出现;
                 * anchor=最后一个温度行(值匹配 °C/℃ 或标签含 温度/Temp), fanLi 紧随其后,
                 * 位置不对(DOM move)或未挂载时重插, 无温度行则附列表末尾 */
                var lis = kv.querySelectorAll('li'), anchor = null;
                for (var i = 0; i < lis.length; i++) {
                        if (lis[i].id === 'cb-fan-kv') continue;
                        var sp = lis[i].querySelectorAll('span');
                        var val = sp.length ? sp[sp.length - 1].textContent : '';
                        var lab = sp.length ? sp[0].textContent : '';
                        if (/^\s*\d+(\.\d+)?\s*(°C|℃)/.test(val) || /温度|Temp/i.test(lab)) anchor = lis[i];
                }
                if (!fanLi) {
                        fanLi = document.createElement('li');
                        fanLi.id = 'cb-fan-kv';
                        fanLi.className = 'cb-kv-help';
                        fanLi.style.cssText = 'list-style:none';
                }
                if (anchor) { if (fanLi.previousElementSibling !== anchor) anchor.insertAdjacentElement('afterend', fanLi); }
                else if (!fanLi.isConnected) kv.appendChild(fanLi);
                fanLi.innerHTML = '<span>风扇转速</span><span>' + lastFan + ' RPM</span>';
        }

        var kvObserver = null;
        function watchKv() {
                var kv = document.querySelector('.cb-res-body .cb-kv');
                if (!kv || kvObserver) return;
                kvObserver = new MutationObserver(function () {
                        if (!document.getElementById('cb-ppe-kv')) renderKvDetail(null);
                });
                kvObserver.observe(kv, { childList: true, subtree: true });
        }

        function refresh() {
                fetch('/cgi-bin/adash', { cache: 'no-store' })
                        .then(function (r) { return r.json(); })
                        .then(function (d) {
                                        lastFan = (d && d.system && d.system.fan_rpm) ? +d.system.fan_rpm : null;
                                        fmtOk = renderPpe(d && d.ppe ? d.ppe : null);
                                })
                        .catch(function () { });
        }

        /* ═══════════ ③ 历史曲线弹层（CPU/内存/温度三曲线同图）═══════════ */
        var histCache = null, histTs = 0, curRange = 1;

        var SERIES = [
                { key: 'c', label: 'CPU', color: 'var(--cb-blue,#0a84ff)' },
                { key: 'm', label: '内存', color: 'var(--cb-teal,#30d158)' },
                { key: 'p', label: '温度', color: 'var(--cb-orange,#ff9f0a)', scale: function(v){return v/80*100;} }
        ];

        function fetchHist() {
                if (histCache && Date.now() - histTs < 60000)
                        return Promise.resolve(histCache);
                return fetch('/cgi-bin/adash?sys_hist=1', { cache: 'no-store' })
                        .then(function (r) { return r.json(); })
                        .then(function (d) {
                                histCache = (d && d.points) ? d.points : [];
                                histTs = Date.now();
                                return histCache;
                        });
        }

        function hm(t) {
                var d = new Date(t * 1000);
                return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        }

        function drawChart(svg, pts) {
                var W = svg.clientWidth || 480, H = svg.clientHeight || 200;
                var padX = 10, padT = 14, padB = 24, N = pts.length;
                if (N < 2) { svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" font-size="12" opacity=".5">暂无数据</text>'; return; }
                var x = function (i) { return padX + i / (N - 1) * (W - 2 * padX); };
                var y = function (v) { return padT + (1 - v / 100) * (H - padT - padB); };
                var s = '';
                /* grid */
                [25, 50, 75].forEach(function (g) {
                        s += '<line x1="' + padX + '" y1="' + y(g).toFixed(1) + '" x2="' + (W - padX) + '" y2="' + y(g).toFixed(1) + '" stroke="rgba(128,128,128,.18)" stroke-dasharray="3,4"/>';
                });
                /* three curves */
                SERIES.forEach(function (sr) {
                        var line = pts.map(function (p, i) {
                                var raw = +p[sr.key] || 0;
                                var v = sr.scale ? sr.scale(raw) : raw;
                                return x(i).toFixed(1) + ',' + y(v).toFixed(1);
                        }).join(' ');
                        s += '<polyline points="' + line + '" fill="none" stroke="' + sr.color + '" stroke-width="1.5" stroke-linejoin="round"/>';
                });
                /* time axis */
                for (var k = 0; k < 4; k++) {
                        var idx = Math.round(k / 3 * (N - 1));
                        s += '<text x="' + x(idx).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === 3 ? 'end' : 'middle') + '" font-size="10" fill="rgba(128,128,128,.8)">' + hm(pts[idx].t) + '</text>';
                }
                /* y-axis labels */
                s += '<text x="' + padX + '" y="12" font-size="10" fill="rgba(128,128,128,.8)">100%</text>';
                s += '<text x="' + padX + '" y="' + y(50).toFixed(1) + '" dy="-4" font-size="10" fill="rgba(128,128,128,.8)">50%</text>';
                /* legend */
                var lx = W - padX - 150;
                SERIES.forEach(function (sr, i) {
                        var ly = padT + i * 16;
                        s += '<line x1="' + lx + '" y1="' + (ly + 4) + '" x2="' + (lx + 14) + '" y2="' + (ly + 4) + '" stroke="' + sr.color + '" stroke-width="2"/>';
                        s += '<text x="' + (lx + 18) + '" y="' + (ly + 8) + '" font-size="10" fill="rgba(128,128,128,.8)">' + sr.label + '</text>';
                });
                /* hover */
                s += '<rect id="cb-hv-catch" x="' + padX + '" y="' + padT + '" width="' + (W - 2 * padX) + '" height="' + (H - padT - padB) + '" fill="transparent" style="cursor:crosshair;touch-action:none"/>' +
                        '<g id="cb-cpu-hover" style="display:none" pointer-events="none">' +
                        '<line id="cb-hv-line" x1="0" x2="0" y1="' + padT + '" y2="' + (H - padB) + '" stroke="rgba(128,128,128,.45)" stroke-dasharray="2,3"/>' +
                        '<g id="cb-hv-tip"><rect width="96" height="56" rx="7" ry="7" fill="rgba(15,23,42,.92)"/>' +
                        '<text id="cb-hv-t" x="48" y="14" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.75)"></text>' +
                        '<text id="cb-hv-c" x="12" y="30" font-size="11" fill="#0a84ff">CPU: </text>' +
                        '<text id="cb-hv-m" x="12" y="44" font-size="11" fill="#30d158">内存: </text>' +
                        '<text id="cb-hv-p" x="60" y="44" font-size="11" fill="#ff9f0a">温度: </text></g></g>';
                svg.innerHTML = s;
                /* hover */
                var hov = svg.querySelector('#cb-cpu-hover');
                if (hov) {
                        var hvLine = hov.querySelector('#cb-hv-line'),
                                hvTip = hov.querySelector('#cb-hv-tip'),
                                hvT = hov.querySelector('#cb-hv-t'),
                                hvC = hov.querySelector('#cb-hv-c'),
                                hvM = hov.querySelector('#cb-hv-m'),
                                hvP = hov.querySelector('#cb-hv-p'),
                                hvLast = -1;
                        var hvShow = function (clientX) {
                                var r = svg.getBoundingClientRect();
                                var i = Math.round((clientX - r.left - padX) / (W - 2 * padX) * (N - 1));
                                i = Math.max(0, Math.min(N - 1, i));
                                if (i === hvLast) return;
                                hvLast = i;
                                var px = x(i);
                                hov.style.display = '';
                                hvLine.setAttribute('x1', px.toFixed(1));
                                hvLine.setAttribute('x2', px.toFixed(1));
                                var tw = 96, tx = Math.max(padX, Math.min(W - padX - tw, px - tw / 2));
                                var ty = 16;
                                hvTip.setAttribute('transform', 'translate(' + tx.toFixed(1) + ',' + ty + ')');
                                hvT.textContent = hm(pts[i].t);
                                hvC.textContent = 'CPU: ' + (+pts[i].c || 0) + '%';
                                hvM.textContent = '内存: ' + (+pts[i].m || 0) + '%';
                                hvP.textContent = '温度: ' + (+pts[i].p || 0) + '°C';
                        };
                        var hvHide = function () { hov.style.display = 'none'; hvLast = -1; };
                        var catchEl = svg.querySelector('#cb-hv-catch');
                        if (catchEl) {
                                catchEl.addEventListener('pointermove', function (e) { hvShow(e.clientX); });
                                catchEl.addEventListener('pointerdown', function (e) { hvShow(e.clientX); });
                                catchEl.addEventListener('pointerleave', hvHide);
                                var touchX = function (e) {
                                        if (e.touches && e.touches.length) { e.preventDefault(); hvShow(e.touches[0].clientX); }
                                };
                                catchEl.addEventListener('touchstart', touchX, { passive: false });
                                catchEl.addEventListener('touchmove', touchX, { passive: false });
                                catchEl.addEventListener('touchend', function () { hvHide(); });
                        }
                }
        }

        function hm(t) {
                var d = new Date(t * 1000);
                return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        }

        function drawChart(svg, pts) {
                var W = svg.clientWidth || 480, H = svg.clientHeight || 190;
                var padX = 10, padT = 14, padB = 24, N = pts.length;
                if (N < 2) { svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" font-size="12" opacity=".5">暂无数据</text>'; return; }
                var M = METRICS[curMetric] || METRICS.cpu;
                var x = function (i) { return padX + i / (N - 1) * (W - 2 * padX); };
                var y = function (v) { return padT + (1 - v / M.max) * (H - padT - padB); };
                var peak = 0, sum = 0;
                pts.forEach(function (p) { var v = +p[M.field] || 0; if (v > peak) peak = v; sum += v; });
                var avg = sum / N;
                var line = pts.map(function (p, i) { return x(i).toFixed(1) + ',' + y(+p[M.field] || 0).toFixed(1); }).join(' ');
                var s = '';
                /* grid */
                M.grid.forEach(function (g) {
                        s += '<line x1="' + padX + '" y1="' + y(g).toFixed(1) + '" x2="' + (W - padX) + '" y2="' + y(g).toFixed(1) + '" stroke="rgba(128,128,128,.18)" stroke-dasharray="3,4"/>';
                });
                /* area + curve */
                s += '<polygon points="' + x(0).toFixed(1) + ',' + (H - padB) + ' ' + line + ' ' + x(N - 1).toFixed(1) + ',' + (H - padB) + '" fill="rgba(10,132,255,.14)"/>';
                s += '<polyline points="' + line + '" fill="none" stroke="' + M.color + '" stroke-width="1.6" stroke-linejoin="round"/>';
                /* peak line */
                s += '<line x1="' + padX + '" y1="' + y(peak).toFixed(1) + '" x2="' + (W - padX) + '" y2="' + y(peak).toFixed(1) + '" stroke="rgba(255,159,10,.55)" stroke-dasharray="4,4"/>';
                s += '<text x="' + (W - padX) + '" y="' + Math.max(y(peak) - 4, 10).toFixed(1) + '" text-anchor="end" font-size="10" fill="rgba(255,159,10,.9)">' + M.label + '峰值 ' + peak + M.unit + '</text>';
                /* time axis */
                for (var k = 0; k < 4; k++) {
                        var idx = Math.round(k / 3 * (N - 1));
                        s += '<text x="' + x(idx).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === 3 ? 'end' : 'middle') + '" font-size="10" fill="rgba(128,128,128,.8)">' + hm(pts[idx].t) + '</text>';
                }
                s += '<text x="' + padX + '" y="12" font-size="10" fill="rgba(128,128,128,.8)">' + M.max + M.unit + '</text>';
                s += '<text x="' + padX + '" y="' + y(M.grid[1]).toFixed(1) + '" dy="-4" font-size="10" fill="rgba(128,128,128,.8)">' + M.grid[1] + M.unit + '</text>';
                                /* 悬停交互: 捕获层 + 十字线/圆点/提示组 (v3.1)
                 * 捕获层随每次重绘重建 → 事件监听器随元素销毁, 3h/24h 切换不残留 */
                s += '<rect id="cb-hv-catch" x="' + padX + '" y="' + padT + '" width="' + (W - 2 * padX) + '" height="' + (H - padT - padB) + '" fill="transparent" style="cursor:crosshair;touch-action:none"/>' +
                        '<g id="cb-cpu-hover" style="display:none" pointer-events="none">' +
                        '<line id="cb-hv-line" x1="0" x2="0" y1="' + padT + '" y2="' + (H - padB) + '" stroke="rgba(128,128,128,.45)" stroke-dasharray="2,3"/>' +
                        '<circle id="cb-hv-dot" r="3.5" fill="var(--cb-accent,#0a84ff)" stroke="var(--cb-card,#fff)" stroke-width="1.5"/>' +
                        '<g id="cb-hv-tip"><rect width="76" height="34" rx="7" ry="7" fill="rgba(15,23,42,.9)"/>' +
                        '<text id="cb-hv-t" x="38" y="14" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.75)"></text>' +
                        '<text id="cb-hv-c" x="38" y="28" text-anchor="middle" font-size="12" font-weight="600" fill="#7dd3fc"></text></g></g>';
svg.innerHTML = s;
                /* 悬停: 移动到哪个位置就显示该位置的时间与占用率 (鼠标/触摸通用) */
                var hov = svg.querySelector('#cb-cpu-hover');
                if (hov) {
                        var hvLine = hov.querySelector('#cb-hv-line'),
                                hvDot = hov.querySelector('#cb-hv-dot'),
                                hvTip = hov.querySelector('#cb-hv-tip'),
                                hvT = hov.querySelector('#cb-hv-t'),
                                hvC = hov.querySelector('#cb-hv-c'),
                                hvLast = -1;
                        var hvShow = function (clientX) {
                                var r = svg.getBoundingClientRect();
                                var i = Math.round((clientX - r.left - padX) / (W - 2 * padX) * (N - 1));
                                i = Math.max(0, Math.min(N - 1, i));
                                if (i === hvLast) return;
                                hvLast = i;
                                var px = x(i), py = y(+pts[i].c || 0);
                                hov.style.display = '';
                                hvLine.setAttribute('x1', px.toFixed(1));
                                hvLine.setAttribute('x2', px.toFixed(1));
                                hvDot.setAttribute('cx', px.toFixed(1));
                                hvDot.setAttribute('cy', py.toFixed(1));
                                /* 提示框翻转定位: 数据点在下半区时数值放图表顶部, 在上半区时放数据点下方——
                                 * 手机触摸时手指就在数据点上, 数值永远在远端不被手指/手掌挡住 (v3.2) */
                                var tw = 76, tx = Math.max(padX, Math.min(W - padX - tw, px - tw / 2));
                                var ty = (py > H - padB - (H - padT - padB) * 0.5) ? 16 : Math.min(H - padB - 38, py + 14);
                                hvTip.setAttribute('transform', 'translate(' + tx.toFixed(1) + ',' + ty.toFixed(1) + ')');
                                hvT.textContent = hm(pts[i].t);
                                hvC.textContent = (+pts[i].c || 0) + '%';
                        };
                        var hvHide = function () { hov.style.display = 'none'; hvLast = -1; };
                        var catchEl = svg.querySelector('#cb-hv-catch');
                        if (catchEl) {
                                catchEl.addEventListener('pointermove', function (e) { hvShow(e.clientX); });
                                catchEl.addEventListener('pointerdown', function (e) { hvShow(e.clientX); });
                                catchEl.addEventListener('pointerleave', hvHide);
                                /* 触摸兜底 (v3.2): iOS Safari 等在 SVG 内不连续派发 pointermove,
                                 * touch 事件手动驱动; passive:false + preventDefault 阻止浏览器
                                 * 抢走手势滚页面, 手指划过曲线全程跟随显示数值 */
                                var touchX = function (e) {
                                        if (e.touches && e.touches.length) { e.preventDefault(); hvShow(e.touches[0].clientX); }
                                };
                                catchEl.addEventListener('touchstart', touchX, { passive: false });
                                catchEl.addEventListener('touchmove', touchX, { passive: false });
                                catchEl.addEventListener('touchend', function () { hvHide(); });
                        }
                }

                /* stats */
                var last = +pts[N - 1][M.field] || 0;
                var st = document.getElementById('cb-cpu-stats');
                if (st) st.innerHTML =
                        '<div class="cb-cpu-st"><small>当前</small><b>' + last + M.unit + '</b></div>' +
                        '<div class="cb-cpu-st"><small>平均</small><b>' + avg.toFixed(1) + M.unit + '</b></div>' +
                        '<div class="cb-cpu-st"><small>峰值</small><b>' + peak + M.unit + '</b></div>';
        }

        function openModal(range) {
                curRange = range || curRange;
                closeModal(true);
                var ov = document.createElement('div');
                ov.className = 'cb-cpu-ov'; ov.id = 'cb-cpu-modal';
                ov.innerHTML =
                        '<div class="cb-cpu-card">' +
                        '<div class="cb-cpu-head"><div class="cb-cpu-title">系统监控</div>' +
                        '<button class="cb-cpu-x" aria-label="关闭">✕</button></div>' +
                        '<div class="cb-cpu-tabs">' +
                        '<button class="cb-cpu-tab" data-r="1">1 小时</button>' +
                        '<button class="cb-cpu-tab" data-r="3">3 小时</button>' +
                        '<button class="cb-cpu-tab" data-r="24">24 小时</button></div>' +
                        '<svg class="cb-cpu-svg" id="cb-cpu-svg"><text x="50%" y="50%" text-anchor="middle" font-size="12" opacity=".5">加载中…</text></svg>' +
                        '</div>';
                document.body.appendChild(ov);
                ov.addEventListener('click', function (e) {
                        if (e.target === ov) closeModal();
                        else if (e.target.closest('.cb-cpu-x')) closeModal();
                        else {
                                var tab = e.target.closest('.cb-cpu-tab');
                                if (tab && tab.dataset.r) openModal(+tab.dataset.r);
                        }
                });
                syncTabs();
                fetchHist().then(function (pts) {
                        if (!document.getElementById('cb-cpu-modal')) return;
                        pts = pts.slice(-(curRange * 60));
                        drawChart(document.getElementById('cb-cpu-svg'), pts);
                }).catch(function () {
                        var svg = document.getElementById('cb-cpu-svg');
                        if (svg) svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" font-size="12" opacity=".5">数据加载失败</text>';
                });
        }

        function syncTabs() {
                document.querySelectorAll('.cb-cpu-tab[data-r]').forEach(function (t) {
                        t.classList.toggle('on', +t.dataset.r === curRange);
                });
        }

        function closeModal() {
                var m = document.getElementById('cb-cpu-modal');
                if (m) m.remove();
        }

        /* 事件委托: CPU 环点击 / Esc 关闭 (环被 Carbon 重渲染也不丢) */
        document.addEventListener('click', function (e) {
                var ring = e.target.closest('.cb-rings .cb-ring');
                if (ring && ring.parentElement && ring.parentElement.firstElementChild === ring)
                        openModal();
        });
        document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') closeModal();
        });

        /* ═══════════ 挂载 ═══════════ */
        function isDashPage() {
                /* Carbon 概览页判定: menu-carbon 挂载 dashboard 的唯一页面
                 * (/admin/status/overview)。menu-carbon 需在 footer 执行后已加载。 */
                var dp = (window.L && L.env && L.env.dispatchpath) ? L.env.dispatchpath.join('/') : '';
                return dp.indexOf('status/overview') >= 0 || !!document.querySelector('.cb-dash');
        }

        function mount() {
                var host = document.querySelector('.cb-res-body .cb-rings');
                dbg++;
                if (!host) {
                        /* 非概览页: 静默自毁, 不重试不弹提示(footer 下次进页重新注入) */
                        if (dbg > 4 && !isDashPage()) {
                                window.__carbonBcyytLoaded = false;
                                return;
                        }
                        if (dbg > 60) {
                                /* 概览页 24s 仍无资源卡 → 一次性提示后自毁(仅概览页可见) */
                                var tip = document.createElement('div');
                                tip.id = 'cb-bcyyt-dbg';
                                tip.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;padding:6px 10px;border-radius:8px;background:rgba(15,23,42,.85);color:#7dd3fc;font:11px/1.4 monospace;max-width:260px';
                                tip.textContent = 'PPE环: 资源卡未出现 ' + location.pathname;
                                document.body.appendChild(tip);
                                window.__carbonBcyytLoaded = false;
                                return;
                        }
                        setTimeout(mount, 400);
                        return;
                }
                if (document.getElementById('cb-ppe-ring')) return;
                injectStyle();
                refresh();
                watchKv();
                timer = setInterval(function () {
                        if (!document.hidden && document.querySelector('.cb-res-body')) {
                                refresh();
                                watchKv();
                        } else if (!document.querySelector('.cb-res-body')) {
                                clearInterval(timer);
                                if (kvObserver) { kvObserver.disconnect(); kvObserver = null; }
                                window.__carbonBcyytLoaded = false;
                        }
                }, 15000);
        }

        if (document.readyState === 'loading')
                document.addEventListener('DOMContentLoaded', mount);
        else
                mount();
})();
