'use strict';
'require view';
'require fs';

const CSS = `
.emmc-wrap{max-width:980px;margin:0 auto;padding:2px 0 40px;font-size:13px;color:var(--cb-text)}
.emmc-top{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px}
.emmc-title{font-size:18px;font-weight:600;letter-spacing:.2px}
.emmc-sub{font-size:11.5px;color:var(--cb-text-3);margin-top:4px;font-variant-numeric:tabular-nums}
.emmc-badges{display:flex;gap:8px;flex-wrap:wrap}
.emmc-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:99px;font-size:11.5px;font-weight:600;letter-spacing:.2px;white-space:nowrap}
.emmc-badge i{width:7px;height:7px;border-radius:50%;background:currentColor;display:block}
.b-ok{background:color-mix(in srgb,var(--cb-green) 12%,transparent);color:var(--cb-green);border:1px solid color-mix(in srgb,var(--cb-green) 30%,transparent)}
.b-warn{background:color-mix(in srgb,var(--cb-orange) 12%,transparent);color:var(--cb-orange);border:1px solid color-mix(in srgb,var(--cb-orange) 32%,transparent)}
.b-bad{background:color-mix(in srgb,var(--cb-red) 12%,transparent);color:var(--cb-red);border:1px solid color-mix(in srgb,var(--cb-red) 32%,transparent)}
.b-muted{background:var(--cb-fill);color:var(--cb-text-2);border:1px solid var(--cb-border)}
.emmc-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:6px}
.emmc-card{background:var(--cb-card);border:1px solid var(--cb-border);border-radius:12px;padding:14px 15px;position:relative;overflow:hidden;box-shadow:var(--cb-shadow)}
.emmc-card:before{content:'';position:absolute;left:0;top:0;width:100%;height:1px;background:linear-gradient(90deg,transparent,var(--cb-card-edge),transparent)}
.emmc-k{font-size:10.5px;color:var(--cb-text-3);letter-spacing:.6px;text-transform:uppercase;margin-bottom:8px}
.emmc-v{font-size:19px;font-weight:600;line-height:1.15;color:var(--cb-text);font-variant-numeric:tabular-nums}
.emmc-note{font-size:10.5px;color:var(--cb-text-3);margin-top:6px;font-variant-numeric:tabular-nums}
.emmc-bar{height:4px;border-radius:3px;background:var(--cb-fill);margin-top:9px;overflow:hidden}
.emmc-bar span{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,var(--cb-accent),var(--cb-green))}
.emmc-sec{margin:18px 0 10px;font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px}
.emmc-sec:before{content:'';width:3px;height:13px;border-radius:2px;background:var(--cb-accent)}
.emmc-panel{background:var(--cb-card);border:1px solid var(--cb-border);border-radius:12px;padding:14px 16px;box-shadow:var(--cb-shadow)}
.emmc-rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px 20px}
.emmc-row .k{font-size:10.5px;color:var(--cb-text-3);margin-bottom:5px}
.emmc-row .v{font-size:13.5px;font-weight:500;font-variant-numeric:tabular-nums}
.emmc-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:0 -4px;padding:0 4px}
.emmc-table{width:100%;border-collapse:collapse;margin-top:2px;min-width:540px}
.emmc-table th{text-align:left;font-size:10.5px;font-weight:500;color:var(--cb-text-3);text-transform:uppercase;letter-spacing:.5px;padding:7px 10px 7px 4px;border-bottom:1px solid var(--cb-sep);white-space:nowrap}
.emmc-table td{padding:9px 10px 9px 4px;font-variant-numeric:tabular-nums;font-size:12.5px;border-bottom:1px solid var(--cb-sep);white-space:nowrap}
.emmc-table tr:last-child td{border-bottom:none}
.emmc-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--cb-text-2)}
.emmc-usage{display:flex;align-items:center;gap:9px;min-width:118px}
.emmc-usage .bar{flex:1;height:5px;border-radius:3px;background:var(--cb-fill);overflow:hidden}
.emmc-usage .bar i{display:block;height:100%;border-radius:3px;background:var(--cb-green)}
.emmc-usage .bar i.mid{background:var(--cb-orange)}
.emmc-usage .bar i.high{background:var(--cb-red)}
.emmc-usage b{font-size:11px;font-weight:500;color:var(--cb-text-2);min-width:32px;text-align:right}
.emmc-on{color:var(--cb-green);font-weight:600}
.emmc-off{color:var(--cb-text-3);font-weight:600}
.emmc-list{display:none}
.emmc-item{border-bottom:1px solid var(--cb-sep);padding:11px 0}
.emmc-item:last-child{border-bottom:none}
.emmc-item .h{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:4px}
.emmc-item .nm{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:600}
.emmc-item .sz{font-size:11.5px;color:var(--cb-text-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.emmc-item .m{font-size:10.5px;color:var(--cb-text-3);margin-bottom:7px;overflow-wrap:anywhere}
.emmc-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px 18px;margin-top:6px}
.emmc-form .k{font-size:10.5px;color:var(--cb-text-3);margin-bottom:5px;display:block}
.emmc-in{width:100%;box-sizing:border-box;padding:6px 9px;font-size:12.5px;border-radius:8px;
 border:1px solid var(--cb-border-strong,var(--cb-border));background:var(--cb-field);color:var(--cb-text);
 font-family:inherit;font-variant-numeric:tabular-nums}
.emmc-in:focus{outline:none;border-color:var(--cb-accent);box-shadow:0 0 0 2px var(--cb-focus,rgba(79,91,234,.25))}
.emmc-act{display:flex;gap:9px;flex-wrap:wrap;margin-top:14px;align-items:center}
.emmc-btn{padding:7px 16px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;
 border:1px solid var(--cb-border-strong,var(--cb-border));background:var(--cb-btn-bg);color:var(--cb-text);
 box-shadow:var(--cb-shadow)}
.emmc-btn:hover{background:var(--cb-hover)}
.emmc-btn.pri{background:var(--cb-accent);border-color:var(--cb-accent);color:var(--cb-on-accent,#fff)}
.emmc-btn.pri:hover{background:var(--cb-accent-strong)}
.emmc-msg{font-size:12px;color:var(--cb-text-2);font-variant-numeric:tabular-nums}
.emmc-msg.ok{color:var(--cb-green)}
.emmc-msg.bad{color:var(--cb-red)}
.emmc-err{padding:16px;text-align:center;color:var(--cb-text-3)}
.cbi-page-actions{display:none}
@media (max-width:640px){
.emmc-grid{grid-template-columns:repeat(2,1fr)}
.emmc-rows{grid-template-columns:repeat(2,1fr);gap:12px 14px}
.emmc-table{display:none}
.emmc-list{display:block}
}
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
		return Promise.all([
			execJSON(fs, '/usr/libexec/emmc-info'),
			execJSON(fs, '/usr/libexec/emmc-alert', ['--status'])
		]).then(function(r) {
			return { d: r[0], a: r[1] };
		});
	},

	render: function(res) {
		const d = res.d || {};
		if (d.ok !== true)
			return E('div', { class: 'emmc-err' }, [ '读取 eMMC 信息失败 — ', d.message || '' ]);

		const a = res.a || { ok: false };
		const badgeCls = (d.level === '正常' || d.level === '良好') ? 'b-ok' : (d.level === '注意' ? 'b-warn' : 'b-bad');
		const eolCls = d.eol_txt === '正常' ? 'b-ok' : (d.eol_txt === '预警' ? 'b-warn' : 'b-bad');
		const tmode = d.timing || '';
		const speed = Math.round(d.clock_mhz * (d.bus / 8) * (tmode.indexOf('HS400') >= 0 ? 2 : 1));
		const fw = (d.fwrev || '').replace(/^0x/, '').replace(/(..)(..)(..).*/, '$1.$2.$3');

		const st = (v) => (v === '0x00')
			? E('span', { class: 'emmc-off' }, [ '关闭' ])
			: E('span', { class: 'emmc-on' }, [ '开启' ]);

		const parts = Array.isArray(d.parts) ? d.parts : [];

		const rows = parts.map(function(p) {
			const cls = p.ro ? '' : (p.pct > 85 ? 'high' : (p.pct > 60 ? 'mid' : ''));
			return E('tr', {}, [
				E('td', { class: 'emmc-mono' }, [ p.name ]),
				E('td', { class: 'emmc-mono' }, [ p.mount || '未挂载' ]),
				E('td', {}, [ p.fs === '—' ? '—' : p.fs + (p.ro ? ' · 只读' : '') ]),
				E('td', {}, [ P(p.size * 1048576) ]),
				E('td', {}, [ p.mount ? P(p.used * 1048576) : '—' ]),
				E('td', {}, [ E('div', { class: 'emmc-usage' }, [
					E('div', { class: 'bar' }, [ E('i', { class: cls, style: 'width:' + (p.ro || !p.mount ? 0 : Math.min(100, p.pct)) + '%' }) ]),
					E('b', {}, [ p.ro ? '只读' : (p.mount ? p.pct + '%' : '—') ])
				]) ])
			]);
		});

		const items = parts.map(function(p) {
			const cls = p.ro ? '' : (p.pct > 85 ? 'high' : (p.pct > 60 ? 'mid' : ''));
			return E('div', { class: 'emmc-item' }, [
				E('div', { class: 'h' }, [
					E('span', { class: 'nm' }, [ p.name ]),
					E('span', { class: 'sz' }, [ P(p.size * 1048576) + (p.mount ? ' · 已用 ' + P(p.used * 1048576) : '') ])
				]),
				E('div', { class: 'm' }, [ (p.mount || '未挂载'), ' · ', (p.fs === '—' ? '无文件系统' : p.fs + (p.ro ? '（只读）' : '')) ]),
				E('div', { class: 'emmc-usage' }, [
					E('div', { class: 'bar' }, [ E('i', { class: cls, style: 'width:' + (p.ro || !p.mount ? 0 : Math.min(100, p.pct)) + '%' }) ]),
					E('b', {}, [ p.ro ? '只读' : (p.mount ? p.pct + '%' : '—') ])
				])
			]);
		});

		/* ---------- 告警表单 ---------- */
		const c = a || {};

		const inpEnabled = E('input', { class: 'emmc-in', type: 'checkbox', style: 'width:16px;height:16px;margin-top:2px',
			checked: (c.enabled === '0' || c.enabled === 0) ? null : '' });
		const selInterval = E('select', { class: 'emmc-in' },
			[1, 6, 12, 24].map(function(h) {
				return E('option', { value: h, selected: String(h) === String(c.interval || 6) ? '' : null }, [ h + ' 小时' ]);
			}));
		const selLife = E('select', { class: 'emmc-in' },
			[30, 50, 70, 80, 90].map(function(p) {
				return E('option', { value: p, selected: String(p) === String(c.life_threshold || 50) ? '' : null }, [ '已用 ≥ ' + p + '%' ]);
			}));
		const selPart = E('select', { class: 'emmc-in' },
			[70, 80, 85, 90, 95].map(function(p) {
				return E('option', { value: p, selected: String(p) === String(c.part_threshold || 85) ? '' : null }, [ '占用 ≥ ' + p + '%' ]);
			}));
		const inpHook = E('input', { class: 'emmc-in', type: 'url', placeholder: 'https://…（留空则仅记日志）', value: c.webhook || '' });
		const msg = E('span', { class: 'emmc-msg' }, []);

		const btnSave = E('button', { class: 'emmc-btn pri', type: 'button', click: function() {
			msg.className = 'emmc-msg'; msg.textContent = '保存中…';
			execJSON(fs, '/usr/libexec/emmc-alert', [
				'--set',
				'enabled=' + (inpEnabled.checked ? '1' : '0'),
				'interval=' + selInterval.value,
				'life_threshold=' + selLife.value,
				'part_threshold=' + selPart.value,
				'webhook=' + inpHook.value.trim()
			]).then(function(r) {
				msg.className = 'emmc-msg ' + (r && r.ok ? 'ok' : 'bad');
				msg.textContent = (r && r.message) || '保存失败';
			});
		} }, [ '保存并应用' ]);

		const btnTest = E('button', { class: 'emmc-btn', type: 'button', click: function() {
			msg.className = 'emmc-msg'; msg.textContent = '发送中…';
			execJSON(fs, '/usr/libexec/emmc-alert', ['--test']).then(function(r) {
				msg.className = 'emmc-msg ' + (r && r.sent ? 'ok' : 'bad');
				msg.textContent = (r && r.message) || '无响应';
			});
		} }, [ '发送测试告警' ]);

		const alertLevel = a.ok ? a.level : '未知';
		const alertCls = !a.ok ? 'b-muted'
			: (a.enabled ? (alertLevel === '正常' ? 'b-ok' : (alertLevel === '提示' ? 'b-warn' : 'b-bad')) : 'b-muted');

		return E('div', { class: 'emmc-wrap' }, [
			E('style', {}, [ CSS ]),

			E('div', { class: 'emmc-top' }, [
				E('div', {}, [
					E('div', { class: 'emmc-title' }, [ 'eMMC 体检报告' ]),
					E('div', { class: 'emmc-sub' }, [ d.name + ' · ' + d.device + ' · ' + d.capacity + ' MB · ' + tmode ])
				]),
				E('div', { class: 'emmc-badges' }, [
					E('span', { class: 'emmc-badge ' + badgeCls }, [ E('i'), '健康 ' + d.level ]),
					E('span', { class: 'emmc-badge ' + eolCls }, [ E('i'), 'Pre EOL ' + d.eol_txt ])
				])
			]),

			E('div', { class: 'emmc-grid' }, [
				E('div', { class: 'emmc-card' }, [
					E('div', { class: 'emmc-k' }, [ '健康评级' ]),
					E('div', { class: 'emmc-v' }, [ d.level ]),
					E('div', { class: 'emmc-note' }, [ '综合 Life Time 与 Pre EOL' ])
				]),
				E('div', { class: 'emmc-card' }, [
					E('div', { class: 'emmc-k' }, [ 'Life Time A (SLC)' ]),
					E('div', { class: 'emmc-v' }, [ d.life_a_pct + '–' + (d.life_a_pct + 10) + '%' ]),
					E('div', { class: 'emmc-bar' }, [ E('span', { style: 'width:' + Math.min(100, d.life_a * 10) + '%' }) ])
				]),
				E('div', { class: 'emmc-card' }, [
					E('div', { class: 'emmc-k' }, [ 'Pre EOL 预留块' ]),
					E('div', { class: 'emmc-v' }, [ d.eol_txt ]),
					E('div', { class: 'emmc-note' }, [ '原始值 ' + d.eol_raw ])
				]),
				E('div', { class: 'emmc-card' }, [
					E('div', { class: 'emmc-k' }, [ '接口速率' ]),
					E('div', { class: 'emmc-v' }, [ tmode ? speed + ' MB/s' : '—' ]),
					E('div', { class: 'emmc-note' }, [ d.clock_mhz + ' MHz · ' + d.bus + '-bit' ])
				])
			]),

			E('div', { class: 'emmc-sec' }, [ '告警' ]),
			E('div', { class: 'emmc-panel' }, [
				E('div', { style: 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px' }, [
					E('span', { class: 'emmc-badge ' + alertCls }, [ E('i'), a.ok ? (a.enabled ? '监控中' : '已停用') : '状态未知' ]),
					E('span', { class: 'emmc-msg' }, [ (a && a.message) || '' ])
				]),
				E('div', { class: 'emmc-rows' }, [
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '上次检查' ]), E('div', { class: 'v' }, [ a.ok ? (a.checked_min < 0 ? '尚未检查' : (a.checked_min === 0 ? '刚刚' : a.checked_min + ' 分钟前')) : '—' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '检查间隔' ]), E('div', { class: 'v' }, [ (a.interval || 6) + ' 小时' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '当前寿命已用' ]), E('div', { class: 'v' }, [ a.life_pct + '%（阈值 ' + (a.life_th || 50) + '%）' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '最高分区占用' ]), E('div', { class: 'v' }, [ (a.maxpct || 0) + '% ' + (a.maxpart ? '（' + a.maxpart + '）' : '') ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '通知渠道' ]), E('div', { class: 'v' }, [ a.hook ? 'Webhook 已配置' : '仅系统日志' ]) ])
				]),

				E('div', { class: 'emmc-form' }, [
					E('div', { style: 'display:flex;align-items:center;gap:9px;padding-top:17px' }, [ inpEnabled, E('label', { class: 'k', style: 'margin:0' }, [ '启用监控' ]) ]),
					E('div', {}, [ E('label', { class: 'k' }, [ '检查间隔' ]), selInterval ]),
					E('div', {}, [ E('label', { class: 'k' }, [ '寿命阈值' ]), selLife ]),
					E('div', {}, [ E('label', { class: 'k' }, [ '分区占用阈值' ]), selPart ]),
					E('div', { style: 'grid-column:1/-1' }, [ E('label', { class: 'k' }, [ 'Webhook（POST JSON，可留空）' ]), inpHook ])
				]),
				E('div', { class: 'emmc-act' }, [ btnSave, btnTest, msg ]),
				E('div', { class: 'emmc-note', style: 'margin-top:12px' }, [
					'告警只在状态变化时推送，检查记录保存在内存里，不会周期性写 flash。'
				])
			]),

			E('div', { class: 'emmc-sec' }, [ '设备身份' ]),
			E('div', { class: 'emmc-panel' }, [
				E('div', { class: 'emmc-rows' }, [
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '型号' ]), E('div', { class: 'v' }, [ d.name ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '序列号' ]), E('div', { class: 'v' }, [ d.serial ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '生产日期' ]), E('div', { class: 'v' }, [ d.date ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '产品版本' ]), E('div', { class: 'v' }, [ d.prv ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '固件版本' ]), E('div', { class: 'v' }, [ fw ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ 'MID / OEM' ]), E('div', { class: 'v' }, [ d.manfid + ' / ' + d.oemid ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ 'eMMC 标准' ]), E('div', { class: 'v' }, [ d.ext_rev ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '容量' ]), E('div', { class: 'v' }, [ d.capacity + ' MB' ]) ])
				])
			]),

			E('div', { class: 'emmc-sec' }, [ '性能与链路' ]),
			E('div', { class: 'emmc-panel' }, [
				E('div', { class: 'emmc-rows' }, [
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '时钟频率' ]), E('div', { class: 'v' }, [ d.clock_mhz + ' MHz（实测 ' + d.act_mhz + '）' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '时序模式' ]), E('div', { class: 'v' }, [ tmode || '—' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '总线位宽' ]), E('div', { class: 'v' }, [ d.bus + '-bit' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '信号电压' ]), E('div', { class: 'v' }, [ d.volt + ' V' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '驱动强度' ]), E('div', { class: 'v' }, [ 'Type ' + (d.drive || '—') ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '内部缓存' ]), E('div', { class: 'v' }, [ st(d.cache), ' · ' + (d.cache_sz || 0) + ' KiB' ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '命令队列' ]), E('div', { class: 'v' }, [ d.cmdq_en == 1 ? '开启' : '关闭', ' · 深度 ' + d.cmdq_dep ]) ]),
					E('div', { class: 'emmc-row' }, [ E('div', { class: 'k' }, [ '擦除单元' ]), E('div', { class: 'v' }, [ (d.erase_kb / 1024) + ' MB（优选 ' + d.pref_mb + ' MB）' ]) ])
				])
			]),

			E('div', { class: 'emmc-sec' }, [ '分区使用情况' ]),
			E('div', { class: 'emmc-panel' }, [
				E('div', { class: 'emmc-scroll' }, [
					E('table', { class: 'emmc-table' }, [
						E('thead', {}, [ E('tr', {}, [
							E('th', {}, [ '分区' ]), E('th', {}, [ '挂载点' ]), E('th', {}, [ '文件系统' ]),
							E('th', {}, [ '大小' ]), E('th', {}, [ '已用' ]), E('th', {}, [ '使用率' ])
						]) ]),
						E('tbody', {}, rows)
					])
				]),
				E('div', { class: 'emmc-list' }, items),
				d.hidden ? E('div', { class: 'emmc-note', style: 'margin-top:11px' }, [
					'另有 ' + d.hidden + ' 个空分区（0 B，未分配空间）已折叠'
				]) : ''
			])
		]);
	},

	handleSave: null,
	handleSaveApply: null
});
