'use strict';
'require view';
'require fs';

const CSS = `
.lc-wrap{max-width:980px;margin:0 auto;padding:2px 0 40px;font-size:13px;color:var(--cb-text)}
.lc-top{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px}
.lc-title{font-size:18px;font-weight:600;letter-spacing:.2px}
.lc-sub{font-size:11.5px;color:var(--cb-text-3);margin-top:4px;font-variant-numeric:tabular-nums}
.lc-badges{display:flex;gap:8px;flex-wrap:wrap}
.lc-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:99px;font-size:11.5px;font-weight:600;letter-spacing:.2px;white-space:nowrap}
.lc-badge i{width:7px;height:7px;border-radius:50%;background:currentColor;display:block}
.b-ok{background:color-mix(in srgb,var(--cb-green) 12%,transparent);color:var(--cb-green);border:1px solid color-mix(in srgb,var(--cb-green) 30%,transparent)}
.b-warn{background:color-mix(in srgb,var(--cb-orange) 12%,transparent);color:var(--cb-orange);border:1px solid color-mix(in srgb,var(--cb-orange) 32%,transparent)}
.b-bad{background:color-mix(in srgb,var(--cb-red) 12%,transparent);color:var(--cb-red);border:1px solid color-mix(in srgb,var(--cb-red) 32%,transparent)}
.b-muted{background:var(--cb-fill);color:var(--cb-text-2);border:1px solid var(--cb-border)}
.lc-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:6px}
.lc-card{background:var(--cb-card);border:1px solid var(--cb-border);border-radius:12px;padding:14px 15px;position:relative;overflow:hidden;box-shadow:var(--cb-shadow)}
.lc-card:before{content:'';position:absolute;left:0;top:0;width:100%;height:1px;background:linear-gradient(90deg,transparent,var(--cb-card-edge),transparent)}
.lc-k{font-size:10.5px;color:var(--cb-text-3);letter-spacing:.6px;text-transform:uppercase;margin-bottom:8px}
.lc-v{font-size:19px;font-weight:600;line-height:1.15;color:var(--cb-text);font-variant-numeric:tabular-nums;display:flex;align-items:center;gap:9px}
.lc-note{font-size:10.5px;color:var(--cb-text-3);margin-top:6px;font-variant-numeric:tabular-nums}
.lc-dot{width:13px;height:13px;border-radius:50%;box-shadow:0 0 8px 2px rgba(0,0,0,.12) inset;border:1px solid rgba(0,0,0,.15)}
.lc-sec{margin:18px 0 10px;font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px}
.lc-sec:before{content:'';width:3px;height:13px;border-radius:2px;background:var(--cb-accent)}
.lc-panel{background:var(--cb-card);border:1px solid var(--cb-border);border-radius:12px;padding:14px 16px;box-shadow:var(--cb-shadow)}
.lc-rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px 20px}
.lc-row .k{font-size:10.5px;color:var(--cb-text-3);margin-bottom:5px}
.lc-row .v{font-size:13.5px;font-weight:500;font-variant-numeric:tabular-nums}
.lc-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px 18px;margin-top:6px}
.lc-form .k{font-size:10.5px;color:var(--cb-text-3);margin-bottom:5px;display:block}
.lc-in{width:100%;box-sizing:border-box;padding:6px 9px;font-size:12.5px;border-radius:8px;
 border:1px solid var(--cb-border-strong,var(--cb-border));background:var(--cb-field);color:var(--cb-text);
 font-family:inherit;font-variant-numeric:tabular-nums}
.lc-in:focus{outline:none;border-color:var(--cb-accent);box-shadow:0 0 0 2px var(--cb-focus,rgba(79,91,234,.25))}
.lc-act{display:flex;gap:9px;flex-wrap:wrap;margin-top:14px;align-items:center}
.lc-btn{padding:7px 16px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;
 border:1px solid var(--cb-border-strong,var(--cb-border));background:var(--cb-btn-bg);color:var(--cb-text);
 box-shadow:var(--cb-shadow)}
.lc-btn:hover{background:var(--cb-hover)}
.lc-btn.pri{background:var(--cb-accent);border-color:var(--cb-accent);color:var(--cb-on-accent,#fff)}
.lc-btn.pri:hover{background:var(--cb-accent-strong)}
.lc-btn.test{min-width:88px}
.lc-msg{font-size:12px;color:var(--cb-text-2);font-variant-numeric:tabular-nums}
.lc-msg.ok{color:var(--cb-green)}
.lc-msg.bad{color:var(--cb-red)}
.lc-err{padding:16px;text-align:center;color:var(--cb-text-3)}
.lc-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 -4px;padding:0 4px}
.lc-table{width:100%;border-collapse:collapse;margin-top:2px;min-width:520px}
.lc-table th{text-align:left;font-size:10.5px;font-weight:500;color:var(--cb-text-3);text-transform:uppercase;letter-spacing:.5px;padding:7px 10px 7px 4px;border-bottom:1px solid var(--cb-sep);white-space:nowrap}
.lc-table td{padding:9px 10px 9px 4px;font-variant-numeric:tabular-nums;font-size:12.5px;border-bottom:1px solid var(--cb-sep);white-space:nowrap}
.lc-table tr:last-child td{border-bottom:none}
.lc-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--cb-text-2)}
.lc-usage{display:flex;align-items:center;gap:9px;min-width:118px}
.lc-usage .bar{flex:1;height:5px;border-radius:3px;background:var(--cb-fill);overflow:hidden}
.lc-usage .bar i{display:block;height:100%;border-radius:3px;background:var(--cb-green)}
.lc-usage .bar i.mid{background:var(--cb-orange)}
.lc-usage .bar i.high{background:var(--cb-red)}
.lc-usage b{font-size:11px;font-weight:500;color:var(--cb-text-2);min-width:32px;text-align:right}
.lc-on{color:var(--cb-green);font-weight:600}
.lc-off{color:var(--cb-text-3);font-weight:600}
.lc-port{padding:13px 0;border-bottom:1px solid var(--cb-sep)}
.lc-port:first-child{padding-top:2px}
.lc-port:last-child{border-bottom:none;padding-bottom:2px}
.lc-port-h{display:flex;align-items:center;gap:9px;margin-bottom:10px;flex-wrap:wrap}
.lc-port-nm{font-size:12.5px;font-weight:600;letter-spacing:.4px}
.lc-ledrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.lc-ledtag{width:52px;font-size:11.5px;font-weight:600;display:flex;align-items:center;gap:5px;flex:none}
.lc-ledtag i{width:9px;height:9px;border-radius:50%}
.lc-modes{display:flex;gap:6px;flex-wrap:wrap;flex:1;min-width:230px}
.lc-mode{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:7px;font-size:11.5px;
 border:1px solid var(--cb-border);background:var(--cb-fill);cursor:pointer;user-select:none}
.lc-mode.on{border-color:var(--cb-accent);background:color-mix(in srgb,var(--cb-accent) 12%,transparent);color:var(--cb-accent);font-weight:600}
.lc-st{font-size:10.5px;color:var(--cb-text-3);font-variant-numeric:tabular-nums}
.lc-grouph{font-size:10.5px;font-weight:600;letter-spacing:.4px;color:var(--cb-text-3);margin:16px 0 8px;padding-left:2px}
.lc-grouph:first-child{margin-top:0}
.lc-dot{display:inline-block;border-radius:50%;flex:none}
.lc-lock{opacity:.75}
.cbi-page-actions{display:none}
@media (max-width:640px){.lc-grid{grid-template-columns:repeat(2,1fr)}}
`;

function P(n) {
        if (n < 1024) return n + ' B';
        if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
        if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
        return (n / 1073741824).toFixed(2) + ' GB';
}

function execJSON(fs, cmd, args) {
        return fs.exec(cmd, args || []).then(function(res) {
                if (!res || res.code !== 0 || !res.stdout)
                        return { ok: false, message: (res && res.stderr || '').trim() || ('exit ' + (res ? res.code : '?')) };
                try { return JSON.parse(res.stdout); }
                catch (e) { return { ok: false, message: '解析失败' }; }
        });
}

return view.extend({
        load: function() {
                return execJSON(fs, '/usr/libexec/ledctl-ctl', ['--status']).then(function(d) {
                        return { d: d };
                });
        },

        render: function(res) {
                const d = res.d || {};
                const c = d.config || {};
                const svc = d.service || {};
                const col = d.color || { r: 0, g: 0, b: 0, label: '未知' };
                const em = d.emmc || { present: false };
                const mm = d.mmcled || { present: false, on: false };
                const errs = d.errors || { ext4: 0, mmc: 0 };

                if (d.ok !== true)
                        return E('div', { class: 'lc-err' }, [ '读取状态失败 — ', d.message || '' ]);

                const colorStyle = 'background:rgb(' + col.r + ',' + col.g + ',' + col.b + ')';
                const svcCls = svc.running ? 'b-ok' : 'b-muted';
                const lvlCls = em.level === '正常' ? 'b-ok' : (em.level === '良好' ? 'b-ok' : (em.level === '注意' ? 'b-warn' : 'b-bad'));
                const eolCls = em.eol_txt === '正常' ? 'b-ok' : (em.eol_txt === '预警' ? 'b-warn' : (em.eol_txt === '未定义' ? 'b-muted' : 'b-bad'));

                /* ---------- 配置表单 ---------- */
                const inpEnabled = E('input', { class: 'lc-in', type: 'checkbox', style: 'width:16px;height:16px;margin-top:2px',
                        checked: String(c.enabled) === '0' ? null : '' });
                const selInterval = E('select', { class: 'lc-in' },
                        [5, 10, 15, 30, 60].map(function(v) {
                                return E('option', { value: v, selected: String(v) === String(c.interval) ? '' : null }, [ v + ' 秒' ]);
                        }));
                const inpPing1 = E('input', { class: 'lc-in', type: 'text', value: c.ping1 || '223.5.5.5', placeholder: 'IP 或域名' });
                const inpPing2 = E('input', { class: 'lc-in', type: 'text', value: c.ping2 || '119.29.29.29', placeholder: 'IP 或域名' });

                const msg = E('span', { class: 'lc-msg' }, []);
                const msg2 = E('span', { class: 'lc-msg' }, []);
                const say2 = function(cls, text) { msg2.className = 'lc-msg ' + cls; msg2.textContent = text; };
                const say = function(cls, text) { msg.className = 'lc-msg ' + cls; msg.textContent = text; };

                const act = function(args, okText) {
                        say('', '处理中…');
                        execJSON(fs, '/usr/libexec/ledctl-ctl', args).then(function(r) {
                                const ok = r && r.ok;
                                say(ok ? 'ok' : 'bad', (r && r.message) || (ok ? okText : '操作失败'));
                                if (ok) setTimeout(function() { location.reload(); }, 1200);
                        });
                };

                const btnSave = E('button', { class: 'lc-btn pri', type: 'button', click: function() {
                        act(['--set',
                                'enabled=' + (inpEnabled.checked ? '1' : '0'),
                                'interval=' + selInterval.value,
                                'ping1=' + inpPing1.value.trim(),
                                'ping2=' + inpPing2.value.trim()], '已保存');
                } }, [ '保存并应用' ]);

                const btnReset = E('button', { class: 'lc-btn', type: 'button', click: function() {
                        act(['--set', 'enabled=1', 'interval=10', 'ping1=223.5.5.5', 'ping2=119.29.29.29'], '已恢复默认');
                } }, [ '恢复默认' ]);

                /* ---------- 颜色测试 ---------- */
                const btnTest = function(name, label) {
                        return E('button', { class: 'lc-btn test', type: 'button', click: function() {
                                act(['--test', name], '测试已开始');
                        } }, [ label ]);
                };

                /* ---------- eMMC 活动灯（已并入 LED 自定义） ---------- */

                /* ---------- eMMC 详情 ---------- */
                const parts = Array.isArray(d.parts) ? d.parts : [];
                const rows = parts.map(function(p) {
                        const cls = p.ro ? '' : (p.pct > 85 ? 'high' : (p.pct > 60 ? 'mid' : ''));
                        return E('tr', {}, [
                                E('td', { class: 'lc-mono' }, [ p.name ]),
                                E('td', { class: 'lc-mono' }, [ p.mount || '未挂载' ]),
                                E('td', {}, [ p.fs === '—' ? '—' : p.fs + (p.ro ? ' · 只读' : '') ]),
                                E('td', {}, [ P(p.size * 1048576) ]),
                                E('td', {}, [ p.mount ? P(p.used * 1048576) : '—' ]),
                                E('td', {}, [ E('div', { class: 'lc-usage' }, [
                                        E('div', { class: 'bar' }, [ E('i', { class: cls, style: 'width:' + (p.ro || !p.mount ? 0 : Math.min(100, p.pct)) + '%' }) ]),
                                        E('b', {}, [ p.ro ? '只读' : (p.mount ? p.pct + '%' : '—') ])
                                ]) ])
                        ]);
                });

                /* ---------- 高级：逐颗 LED 自定义 ---------- */
                const allLeds = Array.isArray(d.leds) ? d.leds : [];
                const ifaces = (d.ifaces || '').split(/\s+/).filter(Boolean);
                const MODE_LABEL = {
                        link_10000: '10G', link_5000: '5G', link_2500: '2.5G', link_1000: '1000M',
                        link_100: '100M', link_10: '10M'
                };
                const SRC_LABEL = { daemon: '状态灯守护', custom: '自定义', system: '标准' };
                const TRIG_LABEL = { netdev: '跟随网口', mmc0: '跟随 eMMC 读写', heartbeat: '心跳闪烁',
                                      timer: '定时闪烁', 'default-on': '常亮', none: '常灭' };
                const ledCnName = function(l) {
                        if (l.sysfs === 'mmc0::') return 'eMMC 活动灯';
                        if (/:status$/.test(l.sysfs)) {
                                const c = l.sysfs.split(':')[0];
                                return '面板 ' + ({ green: '绿', red: '红', blue: '蓝' }[c] || c) + '灯';
                        }
                        const m = l.sysfs.match(/:(green|yellow|amber):/);
                        if (m) return '网口 ' + (l.dev ? l.dev.toUpperCase() + ' ' : '') + (m[1] === 'green' ? '绿灯' : '黄灯');
                        return l.sysfs;
                };

                const ledRows = [];
                const devRank = { wan: 1, lan1: 2, lan2: 3, lan3: 4 };
                const devOf = function(l) {
                        const m = (l.section || '').match(/^led_(wan|lan\d+)_/);
                        if (m) return m[1];
                        return l.dev || '';
                };
                const colorRank = function(l) { return /:green:/.test(l.sysfs) ? 0 : 1; };
                const groupOf = function(l) {
                        if (l.sysfs === 'mmc0::') return 2;
                        if (/:status$/.test(l.sysfs)) return 3;
                        return 1;
                };
                const sortKey = function(l) {
                        const g = groupOf(l);
                        if (g === 1) return 100 + (devRank[devOf(l)] || 5) * 10 + colorRank(l);
                        if (g === 2) return 200;
                        const n = l.sysfs.split(':')[0];
                        return 300 + ({ red: 1, green: 2, blue: 3 }[n] || 9);
                };
                const GROUP_LABEL = {
                        1: '网口灯（WAN → LAN，绿在前黄在后）',
                        2: '',
                        3: '面板灯（状态灯守护接管，不可直接改）'
                };
                const dotColorOf = function(l) {
                        if (/:green:/.test(l.sysfs)) return 'var(--cb-green)';
                        if (/:yellow:|:amber:/.test(l.sysfs)) return 'var(--cb-orange)';
                        if (/:status$/.test(l.sysfs)) {
                                const c = l.sysfs.split(':')[0];
                                return ({ red: 'var(--cb-red)', green: 'var(--cb-green)', blue: '#4f8ef7' })[c] || 'var(--cb-text-3)';
                        }
                        return 'var(--cb-text-3)';
                };

                const mkLedCard = function(l) {
                        const locked = !!l.managed;

                        /* 面板灯：一行说明，不摆一堆禁用控件 */
                        if (locked) {
                                return E('div', { class: 'lc-port lc-lock' }, [
                                        E('div', { class: 'lc-ledrow', style: 'margin-bottom:0' }, [
                                                E('span', { class: 'lc-ledtag', style: 'width:auto;min-width:150px' }, [
                                                        E('i', { style: 'background:' + dotColorOf(l) }), ledCnName(l)
                                                ]),
                                                E('span', { class: 'lc-badge b-warn' }, [ '状态灯守护' ]),
                                                E('span', { class: 'lc-st' }, [ '由 /usr/bin/ledctl 按网络状态自动变色；停用守护后可自定义。' ])
                                        ])
                                ]);
                        }
                        const trgs = (l.triggers || '').split(/\s+/).filter(Boolean);
                        const selTrg = E('select', { class: 'lc-in', style: 'width:auto', disabled: locked ? '' : null },
                                trgs.map(function(t) {
                                        return E('option', { value: t, selected: t === l.trigger ? '' : null },
                                                [ TRIG_LABEL[t] || t ]);
                                }));
                        const selDev = E('select', { class: 'lc-in', style: 'width:auto', disabled: locked ? '' : null },
                                ifaces.map(function(i) {
                                        return E('option', { value: i, selected: i === l.dev ? '' : null }, [ i ]);
                                }));
                        const inpBri = E('input', { class: 'lc-in', type: 'number', min: 0, max: l.max, style: 'width:86px',
                                value: l.brightness, disabled: locked ? '' : null });

                        const sup = (l.modes_supported || []).filter(function(m) { return m.indexOf('link_') === 0; });
                        const curm = l.modes_active || [];
                        const chips = sup.map(function(m) {
                                const on = curm.indexOf(m) >= 0;
                                const cb = E('input', { type: 'checkbox', checked: on ? '' : null, style: 'margin:0', disabled: locked ? '' : null });
                                const lab = E('label', { class: 'lc-mode' + (on ? ' on' : '') }, [ cb, MODE_LABEL[m] || m ]);
                                cb.addEventListener('change', function() { lab.className = 'lc-mode' + (cb.checked ? ' on' : ''); });
                                return { key: m, cb: cb, node: lab };
                        });

                        const netdevBox = E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' },
                                [ E('span', { class: 'lc-st' }, [ '网口' ]), selDev, E('span', { class: 'lc-st' }, [ '点亮条件' ]) ]
                                .concat(chips.map(function(c) { return c.node; })));
                        const briBox = E('div', { style: 'display:flex;gap:8px;align-items:center' },
                                [ E('span', { class: 'lc-st' }, [ '亮度' ]), inpBri, E('span', { class: 'lc-st' }, [ '/ ' + l.max ]) ]);

                        const upd = function() {
                                netdevBox.style.display = (selTrg.value === 'netdev') ? '' : 'none';
                                briBox.style.display = (selTrg.value === 'none' || selTrg.value === 'default-on') ? '' : 'none';
                        };
                        selTrg.addEventListener('change', upd);
                        upd();

                        if (!locked) ledRows.push({ l: l, selTrg: selTrg, selDev: selDev, inpBri: inpBri, chips: chips });

                        const src = l.source || '';
                        return E('div', { class: 'lc-port' + (locked ? ' lc-lock' : '') }, [
                                E('div', { class: 'lc-ledrow' }, [
                                        E('span', { style: 'min-width:210px' }, [
                                                E('div', { style: 'font-size:12.5px;font-weight:600;display:flex;align-items:center;gap:6px' }, [
                                                        E('i', { class: 'lc-dot', style: 'width:9px;height:9px;background:' + dotColorOf(l) }), ledCnName(l)
                                                ]),
                                                E('div', { class: 'lc-mono', style: 'font-size:10.5px' }, [ l.sysfs ])
                                        ]),
                                        E('span', { class: 'lc-badge ' + (src === 'custom' ? 'b-ok' : (src === 'daemon' ? 'b-warn' : 'b-muted')) },
                                                [ (src === 'daemon' && !l.managed) ? '守护已停用' : (SRC_LABEL[src] || '未配置') ]),
                                        E('span', { class: 'lc-st' }, [ '当前：' + (TRIG_LABEL[l.trigger] || l.trigger || '未设置') ])
                                ]),
                                locked ? E('div', { class: 'lc-st', style: 'margin:6px 0 2px' },
                                        [ '该灯由状态灯守护接管，会每秒刷新颜色；停用守护后才能自定义。' ]) : '',
                                E('div', { class: 'lc-ledrow' }, [
                                        E('span', { class: 'lc-st' }, [ '触发器' ]), selTrg,
                                        netdevBox, briBox
                                ])
                        ]);
                };

                const lifePct = em.life_a_pct || 0;
                const errCls = (errs.ext4 || errs.mmc) ? 'b-bad' : 'b-ok';

                return E('div', { class: 'lc-wrap' }, [
                        E('style', {}, [ CSS ]),

                        E('div', { class: 'lc-top' }, [
                                E('div', {}, [
                                        E('div', { class: 'lc-title' }, [ '状态灯与存储' ]),
                                        E('div', { class: 'lc-sub' }, [ em.present ? (em.name + ' · eMMC ' + P(em.capacity * 1048576) + ' · ' + em.ext_rev) : '未检测到 eMMC' ])
                                ]),
                                E('div', { class: 'lc-badges' }, [
                                        E('span', { class: 'lc-badge ' + lvlCls }, [ E('i'), 'eMMC ' + (em.level || '未知') ]),
                                        E('span', { class: 'lc-badge ' + eolCls }, [ E('i'), 'Pre EOL ' + (em.eol_txt || '—') ])
                                ])
                        ]),

                        E('div', { class: 'lc-grid' }, [
                                E('div', { class: 'lc-card' }, [
                                        E('div', { class: 'lc-k' }, [ '当前灯色' ]),
                                        E('div', { class: 'lc-v' }, [ E('span', { class: 'lc-dot', style: colorStyle }), col.label || '未知' ]),
                                        E('div', { class: 'lc-note' }, [ 'RGB ' + col.r + ', ' + col.g + ', ' + col.b ])
                                ]),
                                E('div', { class: 'lc-card' }, [
                                        E('div', { class: 'lc-k' }, [ '守护进程' ]),
                                        E('div', { class: 'lc-v' }, [ svc.running ? '运行中' : '已停止' ]),
                                        E('div', { class: 'lc-note' }, [ svc.running ? ('ledctl · PID ' + (svc.pid || '?')) : '面板灯不再自动更新' ])
                                ]),
                                E('div', { class: 'lc-card' }, [
                                        E('div', { class: 'lc-k' }, [ 'eMMC 寿命已用' ]),
                                        E('div', { class: 'lc-v' }, [ lifePct + '–' + (lifePct + 10) + '%' ]),
                                        E('div', { class: 'lc-note' }, [ 'Life Time A 原始值 ' + (em.life_a_raw || '—') ])
                                ]),
                                E('div', { class: 'lc-card' }, [
                                        E('div', { class: 'lc-k' }, [ 'Pre EOL 预留块' ]),
                                        E('div', { class: 'lc-v' }, [ em.eol_txt || '—' ]),
                                        E('div', { class: 'lc-note' }, [ '原始值 ' + (em.eol_raw || '—') ])
                                ])
                        ]),

                        E('div', { class: 'lc-sec' }, [ '状态灯配置' ]),
                        E('div', { class: 'lc-panel' }, [
                                E('div', { class: 'lc-form' }, [
                                        E('div', { style: 'display:flex;align-items:center;gap:9px;padding-top:17px' }, [ inpEnabled, E('label', { class: 'k', style: 'margin:0' }, [ '启用状态灯守护' ]) ]),
                                        E('div', {}, [ E('label', { class: 'k' }, [ '探测间隔' ]), selInterval ]),
                                        E('div', {}, [ E('label', { class: 'k' }, [ '探测目标 1' ]), inpPing1 ]),
                                        E('div', {}, [ E('label', { class: 'k' }, [ '探测目标 2' ]), inpPing2 ])
                                ]),
                                E('div', { class: 'lc-act' }, [ btnSave, btnReset, msg ]),
                                E('div', { class: 'lc-note', style: 'margin-top:12px' }, [
                                        '联网=绿 · 离线=黄（连续两次探测失败）· 启动中=蓝 · 故障=红 · 三色循环=系统升级中'
                                ])
                        ]),

                        E('div', { class: 'lc-sec' }, [ '颜色测试' ]),
                        E('div', { class: 'lc-panel' }, [
                                E('div', { class: 'lc-act', style: 'margin-top:0' }, [
                                        btnTest('green', '绿色'), btnTest('yellow', '黄色'), btnTest('red', '红色'), btnTest('rainbow', '彩虹（9 秒）')
                                ]),
                                E('div', { class: 'lc-note', style: 'margin-top:11px' }, [
                                        '测试会临时暂停守护进程，结束后自动恢复；彩虹为红→绿→蓝循环三遍。'
                                ])
                        ]),

                        E('div', { class: 'lc-sec' }, [ '灯配置' ]),
                        E('div', { class: 'lc-panel' },
                                (allLeds.length ? allLeds.slice().sort(function(a, b) { return sortKey(a) - sortKey(b); })
                                        .reduce(function(acc, l) {
                                                const g = groupOf(l);
                                                if (acc.lastGroup !== g) {
                                                        if (GROUP_LABEL[g]) acc.nodes.push(E('div', { class: 'lc-grouph' }, [ GROUP_LABEL[g] ]));
                                                        acc.lastGroup = g;
                                                }
                                                acc.nodes.push(mkLedCard(l));
                                                return acc;
                                        }, { nodes: [], lastGroup: null }).nodes
                                        : [ E('div', { class: 'lc-err' }, [ '未发现 LED 设备' ]) ])
                                .concat([ E('div', { class: 'lc-act' }, [
                                        E('button', { class: 'lc-btn pri', type: 'button', click: function() {
                                                const specs = [];
                                                let bad = '';
                                                ledRows.forEach(function(r) {
                                                        if (bad) return;
                                                        const trg = r.selTrg.value;
                                                        const sel = r.chips.filter(function(c) { return c.cb.checked; }).map(function(c) { return c.key; });
                                                        const needBr = (trg === 'none' || trg === 'default-on');
                                                        const br = needBr ? r.inpBri.value : '';
                                                        const linkOnly = function(arr) {
                                                                return (arr || []).filter(function(m) { return m.indexOf('link_') === 0; }).slice().sort().join(',');
                                                        };
                                                        const cur = [ r.l.trigger || '', (r.l.trigger === 'netdev' ? (r.l.dev || '') : ''),
                                                                linkOnly(r.l.modes_active),
                                                                ((r.l.trigger === 'none' || r.l.trigger === 'default-on') ? String(r.l.brightness) : '') ].join('|');
                                                        const nxt = [ trg, (trg === 'netdev' ? r.selDev.value : ''),
                                                                sel.slice().sort().join(','), br ].join('|');
                                                        /* 只有绿灯跟收发闪烁；黄灯纯指示速率，否则两颗灯会同时闪 */
                                                        const outModes = (trg === 'netdev' && /:green:/.test(r.l.sysfs)) ? sel.concat([ 'tx', 'rx' ]) : sel;
                                                        if (cur !== nxt) specs.push([ r.l.sysfs, trg, br, (trg === 'netdev' ? r.selDev.value : ''), outModes.join(',') ].join('|'));
                                                });
                                                if (bad) { say2('bad', bad); return; }
                                                if (!specs.length) { say2('ok', '没有改动'); return; }
                                                say2('', '保存中…');
                                                execJSON(fs, '/usr/libexec/ledctl-ctl', ['--leds-apply', specs.join(';')]).then(function(r) {
                                                        const ok = r && r.ok;
                                                        say2(ok ? 'ok' : 'bad', (r && r.message) || (ok ? '已保存' : '保存失败'));
                                                        if (ok) setTimeout(function() { location.reload(); }, 900);
                                                });
                                        } }, [ '保存应用' ]),
                                        msg2
                                ]),
                                E('div', { class: 'lc-note', style: 'margin-top:11px' }, [
                                        '改完点「保存应用」一次提交，立即生效并写入开机配置；没改动的灯不会重复写。'
                                ]) ])),

                        E('div', { class: 'lc-sec' }, [ 'eMMC 详情' ]),
                        E('div', { class: 'lc-panel' }, [
                                E('div', { class: 'lc-rows' }, [
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ '型号' ]), E('div', { class: 'v' }, [ em.name || '—' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ 'MID / OEM' ]), E('div', { class: 'v' }, [ (em.manfid || '—') + ' / ' + (em.oemid || '—') ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ '生产日期' ]), E('div', { class: 'v' }, [ em.date || '—' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ '容量' ]), E('div', { class: 'v' }, [ em.capacity ? (em.capacity + ' MB') : '—' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ 'eMMC 标准' ]), E('div', { class: 'v' }, [ em.ext_rev || '—' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ '擦除单元' ]), E('div', { class: 'v' }, [ em.erase_kb ? (em.erase_kb + ' KiB') : '—' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ '固件版本' ]), E('div', { class: 'v' }, [ em.fwrev || '—' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ '序列号' ]), E('div', { class: 'v' }, [ em.serial || '—' ]) ])
                                ])
                        ]),

                        E('div', { class: 'lc-sec' }, [ '分区使用' ]),
                        E('div', { class: 'lc-panel' }, [
                                E('div', { class: 'lc-scroll' }, [
                                        E('table', { class: 'lc-table' }, [
                                                E('thead', {}, [ E('tr', {}, [
                                                        E('th', {}, [ '分区' ]), E('th', {}, [ '挂载点' ]), E('th', {}, [ '文件系统' ]),
                                                        E('th', {}, [ '大小' ]), E('th', {}, [ '已用' ]), E('th', {}, [ '使用率' ])
                                                ]) ]),
                                                E('tbody', {}, rows)
                                        ])
                                ])
                        ]),

                        E('div', { class: 'lc-sec' }, [ '错误统计' ]),
                        E('div', { class: 'lc-panel' }, [
                                E('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap' }, [
                                        E('span', { class: 'lc-badge ' + errCls }, [ E('i'), (errs.ext4 || errs.mmc) ? '发现错误' : '无错误' ])
                                ]),
                                E('div', { class: 'lc-rows', style: 'margin-top:12px' }, [
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ 'EXT4-fs 报错' ]), E('div', { class: 'v' }, [ String(errs.ext4 || 0) + ' 条' ]) ]),
                                        E('div', { class: 'lc-row' }, [ E('div', { class: 'k' }, [ 'MMC 错误 / CRC / 超时' ]), E('div', { class: 'v' }, [ String(errs.mmc || 0) + ' 条' ]) ])
                                ]),
                                E('div', { class: 'lc-note', style: 'margin-top:11px' }, [
                                        '统计来自当前内核日志（dmesg），重启后重新计数。'
                                ])
                        ]),

                        E('div', { class: 'lc-note', style: 'margin-top:16px' }, [
                                '网口灯选「跟随网口」+ 勾选速率即可：绿灯勾高速率、黄灯勾低速率，就能区分协商速率；有数据收发时灯会自动闪。'
                        ])
                ]);
        },

        handleSave: null,
        handleSaveApply: null
});
