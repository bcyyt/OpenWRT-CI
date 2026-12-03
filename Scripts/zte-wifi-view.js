'use strict';
'require view';
'require form';
'require rpc';
'require ui';
'require uci';

/* ZTE Mesh 无线详情配置 — zte-wifi 守护（/usr/lib/zte-wifi.py）的 LuCI 前端。
   v5.1（2026-12-03）：无线参数下发面板——2.4G/5G 独立设置，信道/频宽下拉可选；
   通过 ubus file.exec 调 CLI（不带 env、绝对路径直执）；默认预览，确认后实发，
   实发自动备份并回读验证，支持一键回滚。 */

var ZTE = '/usr/lib/zte-wifi.py';

/* 本 LuCI 构建无 ui.confirm 对话框 API, 用官方 showModal 模式自建 */
function confirmDlg(title, message, okLabel) {
	return new Promise(function(resolve) {
		ui.showModal(title, [
			E('p', {}, message),
			E('div', { 'class': 'button-row' }, [
				E('button', {
					'class': 'btn cbi-button',
					'click': function(ev) { ui.hideModal(); resolve(false); }
				}, _('取消')),
				' ',
				E('button', {
					'class': 'btn cbi-button cbi-button-negative important',
					'click': function(ev) { ui.hideModal(); resolve(true); }
				}, okLabel || _('确认'))
			])
		]);
	});
}

var callExec = rpc.declare({
	object: 'file',
	method: 'exec',
	params: [ 'command', 'params' ]
});

function runZte(args) {
	/* 注意: 不传 env(带 env 会被 rpcd ACL 拒绝)。
	   35s 硬超时兜底: 保证 UI 永不卡死。 */
	return new Promise(function(resolve) {
		var done = false;
		var t = setTimeout(function() {
			if (done) return; done = true;
			resolve({ code: -1, output: _('⏱ 超时（35秒）：结果未知，可稍后用「读取配置」核对节点实际状态。') });
		}, 35000);
		callExec(ZTE, args).then(function(ret) {
			if (done) return; done = true; clearTimeout(t);
			var code = (ret && ret.code != null) ? ret.code : -1;
			var out = ((ret && ret.stdout) || '') + ((ret && ret.stderr) ? '\n[stderr]\n' + ret.stderr : '');
			resolve({ code: code, output: out.trim() || '(无输出)' });
		}, function(err) {
			if (done) return; done = true; clearTimeout(t);
			resolve({ code: -1, output: _('调用失败: ') + err });
		});
	});
}

return view.extend({
	title: function() { return _('ZTE Mesh 无线'); },

	load: function() {
		return uci.load('zte-wifi');
	},

	render: function() {
		var m, s, o, self = this;

		m = new form.Map('zte-wifi', _('ZTE Mesh 无线详情'),
			_('zte-wifi 守护通过中兴路由器本地 API 登录各 mesh 节点，采集无线客户端的频段与挂载节点，在仪表盘客户端列表显示徽标。保存后约一个采集周期内自动生效，无需重启。'));

		s = m.section(form.TypedSection, 'main', _('基本设置'));
		s.anonymous = true;

		o = s.option(form.Flag, 'enabled', _('总开关（启用采集）'),
			_('关闭后守护待机、不再登录各节点采集，仪表盘同时隐藏中兴 mesh 徽标与遥测；重新打开后约一个采集周期内自动恢复，无需重启。'));
		o.default = o.enabled = true;
		o.rmempty = false;

		o = s.option(form.Value, 'password', _('管理密码'),
			_('中兴路由器 Web 管理密码（与浏览器登录节点管理页相同），仅保存在本机。'));
		o.password = true;
		o.rmempty = true;

		o = s.option(form.Value, 'interval', _('采集间隔（秒）'),
			_('轮询各节点的周期，范围 10–3600，默认 30。'));
		o.datatype = 'and(uinteger, min(10), max(3600))';
		o.placeholder = '30';
		o.rmempty = true;

		s = m.section(form.GridSection, 'node', _('Mesh 节点'),
			_('要采集的中兴 mesh 节点管理 IP；「主节点」会额外拉取 mesh 拓扑（节点名称与主/子角色）。'));
		s.addremove = true;
		s.anonymous = true;
		s.nodescriptions = true;

		o = s.option(form.Value, 'ip', _('IP 地址'));
		o.datatype = 'ipaddr';
		o.placeholder = '192.168.10.1';
		o.rmempty = false;

		o = s.option(form.Value, 'name', _('节点名称'),
			_('显示在客户端徽标上的节点名，如「客厅AX5400」。'));
		o.placeholder = '客厅 AX5400';
		o.rmempty = true;

		o = s.option(form.Flag, 'topo', _('主节点（拉拓扑）'),
			_('mesh 主控制器节点才需要勾选；只需一个。'));
		o.rmempty = true;

		/* ══ v5.1 无线参数下发面板 ════════════════════════════ */

		var nodeChoices = {};
		uci.sections('zte-wifi', 'node').forEach(function(nd) {
			if (nd.ip)
				nodeChoices[nd.ip] = {
					label: (nd.name ? nd.name + '（' : '') + nd.ip +
						(nd.name ? '）' : '') + (nd.topo ? ' [主]' : ''),
					main: !!nd.topo
				};
		});

		function isMainNode() {
			var c = nodeChoices[fNode.value];
			return !c || !!c.main;
		}

		var fNode, fDual, fMeshSync, fOut, bkOut, fBkFile;
		var B2 = { ssid: null, key: null, chan: null, bw: null },
		    B5 = { ssid: null, key: null, chan: null, bw: null };

		var updDual = function() {
			/* 双频合一仅联动名称/密码; 信道/频宽始终按频段独立设置。
			   子节点只允许改信道/频宽, 名称/密码与全网同步仅主节点可用。 */
			var on = fDual.checked, main = isMainNode();
			B2.ssid.disabled = B2.key.disabled = !main;
			B5.ssid.disabled = B5.key.disabled = (!main || on);
			if (on) [ B5.ssid, B5.key ].forEach(function(el) { el.value = B2.ssid.value; });
			fMeshSync.disabled = !main;
			fMeshSync.title = main ? '' : '仅主节点可用';
			if (main) fMeshSync.checked = true;  /* 默认全网下发 */
		};

		function fillBand(bk, info) {
			bk.ssid.value = info.ssid || '';
			bk.key.value = info.password || '';
			bk.chmap = info.chmap || {};
			fillChans(bk, (info.auto === '1') ? 'auto' : (info.channel || ''));
			bwOpts(bk, info);
		}

		function fillChans(bk, keep) {
			/* 信道选项按所选频宽过滤(节点固件的信道表),
			   组合如 信道157+160MHz 固件会拒绝(-257) */
			var bwKey = bk.bw.value ? bk.bw.value : (bk.curBw || '');
			var list = (bk.chmap && bk.chmap[bwKey]) || bk.chmap && [];
			if (!list.length) {
				bk.chmap && Object.keys(bk.chmap).forEach(function(k) {
					if (!list.length) list = bk.chmap[k];
				});
			}
			bk.chan.innerHTML = '';
			(list || []).forEach(function(c) {
				bk.chan.appendChild(E('option', { value: c },
					c === 'auto' ? _('自动') : c));
			});
			bk.chan.insertBefore(E('option', { value: '' }, _('— 不改 —')), bk.chan.firstChild);
			bk.chan.value = (keep && ([].concat(list, ['']).indexOf(keep) >= 0)) ? keep : '';
			if (bk.chan.value === '' && keep)
				bk.chan.title = _('原信道 %s 在该频宽下不可用').format(keep);
			else
				bk.chan.title = '';
		}

		function bwOpts(bk, info) {
			var keep = bk.bw.value;
			bk.curBw = info.bw || '';
			bk.bw.innerHTML = '';
			bk.bw.appendChild(E('option', { value: '' }, _('— 不改 —')));
			(info.bws || []).forEach(function(b) {
				if (b) bk.bw.appendChild(E('option', { value: b }, b));
			});
			bk.bw.value = keep || (info.bw || '') || '';
		}

		function ssidKeyArgs(bk) {
			var a = [ ];
			if (bk.ssid.value) a = a.concat([ '--ssid', bk.ssid.value ]);
			if (bk.key.value) a = a.concat([ '--key', bk.key.value ]);
			return a;
		}

		function radioArgs(bk) {
			var a = [ ];
			if (bk.chan.value) a = a.concat([ '--channel', bk.chan.value ]);
			if (bk.bw.value) a = a.concat([ '--bw', String(bk.bw.value).replace('MHz', '') ]);
			return a;
		}

		function hasChange(bk) {
			return !!(bk.ssid.value || bk.key.value || bk.chan.value || bk.bw.value);
		}

		function collectCalls() {
			var calls = [];
			if (!isMainNode()) {
				/* 子节点: 仅信道/频宽 */
				var r2 = [ '--band', '2g' ].concat(radioArgs(B2));
				if (B2.chan.value || B2.bw.value) calls.push(r2);
				var r5 = [ '--band', '5g' ].concat(radioArgs(B5));
				if (B5.chan.value || B5.bw.value) calls.push(r5);
				return calls;
			}
			if (fDual.checked) {
				/* 双频合一: 名称/密码双频联动, 信道/频宽只作用于 2.4G 射频 */
				var a = [ '--band', 'both', '--dual-sync', '1' ].concat(ssidKeyArgs(B2));
				if (fMeshSync.checked) a.push('--mesh-sync');
				if (B2.ssid.value || B2.key.value) calls.push(a);
				var ra2 = [ '--band', '2g' ].concat(radioArgs(B2));
				if (B2.chan.value || B2.bw.value) calls.push(ra2);
				var ra5 = [ '--band', '5g' ].concat(radioArgs(B5));
				if (B5.chan.value || B5.bw.value) calls.push(ra5);
			} else {
				if (hasChange(B2))
					calls.push([ '--band', '2g', '--dual-sync', '0' ]
						.concat(ssidKeyArgs(B2), radioArgs(B2)));
				if (hasChange(B5))
					calls.push([ '--band', '5g', '--dual-sync', '0' ]
						.concat(ssidKeyArgs(B5), radioArgs(B5)));
			}
			return calls;
		}

		function doRead() {
			fOut.style.display = 'block';
			fOut.textContent = _('读取节点配置中…（登录+解密密码，约 5 秒）');
			return runZte([ '--ui-info' ].concat(fNode.value ? [ '--node', fNode.value ] : []))
				.then(function(r) {
					try {
						var info = JSON.parse(r.output);
						fDual.checked = (info.dual === '1');
						fillBand(B2, info.bands['2.4G'] || {});
						fillBand(B5, info.bands['5G'] || {});
						updDual();
						fOut.textContent = _('✓ 已读取 %s（模式: %s）').format(
							info.node, info.mode) + '\n' +
							_('2.4G: %s / 信道 %s / %s').format(
								(info.bands['2.4G'] || {}).ssid,
								(info.bands['2.4G'] || {}).auto === '1' ? '自动' : ((info.bands['2.4G'] || {}).channel || '?'),
								(info.bands['2.4G'] || {}).bw || '?') + '\n' +
							_('5G: %s / 信道 %s / %s').format(
								(info.bands['5G'] || {}).ssid,
								(info.bands['5G'] || {}).auto === '1' ? '自动' : ((info.bands['5G'] || {}).channel || '?'),
								(info.bands['5G'] || {}).bw || '?');
					} catch (e) {
						fOut.textContent = '✗ 解析失败:\n' + r.output;
					}
				});
		}

		function doPreview() {
			var calls = collectCalls();
			if (!calls.length) {
				ui.addNotification(null, E('p', {}, _('请至少在一个频段填写要修改的参数（建议先「读取配置」获取当前值与信道表）')), 'info');
				return;
			}
			fOut.style.display = 'block';
			fOut.textContent = _('构建预览中…');
			var p = Promise.resolve();
			calls.forEach(function(args) {
				p = p.then(function() {
					return runZte([ '--set-wifi' ].concat(fNode.value ? [ '--node', fNode.value ] : [], args));
				}).then(function(r) {
					fOut.textContent += '\n════ %s ════\n'.replace('%s', args[1] === '2g' ? '2.4G' : args[1] === '5g' ? '5G' : '双频') + r.output + '\n';
				});
			});
			return p.then(function() {
				fOut.textContent += '\n' + _('⏸ 预览完成（未发送）。核对无误后点「确认下发」。');
			}).catch(function(e) {
				fOut.textContent += '\n✗ 异常: ' + e;
			});
		}

		function doApply() {
			var calls = collectCalls();
			if (!calls.length) {
				ui.addNotification(null, E('p', {}, _('请至少在一个频段填写要修改的参数')), 'info');
				return;
			}
			return confirmDlg(_('确认下发？'),
					_('将向节点 %s 实发无线参数（%s），无线客户端会短暂掉线重连；实发前自动备份，可在下方回滚。')
						.format(fNode.value || '主节点', calls.length + ' 项'))
				.then(function() {
					fOut.style.display = 'block';
					fOut.textContent = _('下发中（登录→下发→回读验证，约 10–20 秒）…');
					var p = Promise.resolve();
					calls.forEach(function(args) {
						p = p.then(function() {
							return runZte([ '--set-wifi' ].concat(fNode.value ? [ '--node', fNode.value ] : [], args, [ '--apply' ]));
						}).then(function(r) {
							fOut.textContent += '\n════ ' + (r.code === 0 ? '✓' : '✗') + ' ════\n' + r.output + '\n';
						});
					});
					return p;
				}, function() {});
		}

		function bandBlock(title, bk, is24) {
			return E('div', { 'class': 'cbi-section-node', 'style': 'margin:8px 0;padding:10px;border:1px solid #dcdcdc;border-radius:6px' }, [
				E('h4', { 'style': 'margin:0 0 8px' }, title),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('无线名称')),
					E('div', { 'class': 'cbi-value-field' },
						(bk.ssid = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'placeholder': _('未读取（点击「读取配置」）') })))
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('无线密码')),
					E('div', { 'class': 'cbi-value-field' },
						(bk.key = E('input', { 'type': 'password', 'class': 'cbi-input-password' })))
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('信道')),
					E('div', { 'class': 'cbi-value-field' },
						(bk.chan = E('select', { 'class': 'cbi-input-select' },
							[ E('option', { 'value': '' }, _('— 先读取配置 —')) ])))
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('频宽')),
					E('div', { 'class': 'cbi-value-field' },
						(bk.bw = E('select', { 'class': 'cbi-input-select' },
							[ E('option', { 'value': '' }, _('— 不改 —')) ])))
				])
			]);
		}

		var panel = E('div', { 'class': 'cbi-section', 'id': 'zte-wifi-set' }, [
			E('h3', {}, _('无线参数下发（v5.1）')),
			E('div', { 'class': 'cbi-section-descr' },
				_('2.4G 与 5G 独立设置。先「读取配置」获取当前值与可选信道表；实发自动备份到 /tmp/zte-wifi-backup-*.json 并回读验证。改信道/频宽前注意 mesh 回程频段，固件会拦截影响组网的信道。')),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('目标节点')),
				E('div', { 'class': 'cbi-value-field' }, (fNode = E('select', { 'class': 'cbi-input-select' },
					Object.keys(nodeChoices).length
						? Object.keys(nodeChoices).map(function(ip) {
							return E('option', { 'value': ip }, nodeChoices[ip].label);
						})
						: [ E('option', { 'value': '' }, _('（未配置节点）')) ])))
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('双频合一')),
				E('div', { 'class': 'cbi-value-field' }, [
					(fDual = E('input', { 'type': 'checkbox' })),
					E('div', { 'class': 'cbi-value-description' }, _('勾选后两频段共用 2.4G 的名称/密码；信道/频宽仍按频段独立设置'))
				])
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('全网同步')),
				E('div', { 'class': 'cbi-value-field' }, [
					(fMeshSync = E('input', { 'type': 'checkbox', 'checked': 'checked', 'disabled': 'disabled' })),
					E('div', { 'class': 'cbi-value-description' }, _('中兴 mesh 主节点修改名称/密码后由固件自动同步到全部子节点（固定开启）'))
				])
			]),
			bandBlock(_('2.4G 频段'), B2, true),
			bandBlock(_('5G 频段'), B5, false),
			E('div', { 'class': 'cbi-page-actions' }, [
				E('button', {
					'class': 'btn cbi-button cbi-button-neutral',
					'click': ui.createHandlerFn(self, doRead)
				}, _('读取配置')),
				E('button', {
					'class': 'btn cbi-button cbi-button-apply important',
					'click': ui.createHandlerFn(self, doPreview)
				}, _('预览载荷（不发送）')),
				E('button', {
					'class': 'btn cbi-button cbi-button-negative important',
					'click': ui.createHandlerFn(self, doApply)
				}, _('确认下发'))
			]),
			(fOut = E('pre', { 'class': 'cbi-section', 'style': 'max-height:420px;overflow:auto;white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:4px;font-size:12px;display:none;' }, '')),

			E('h3', { 'style': 'margin-top:28px' }, _('从备份恢复')),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('备份文件')),
				E('div', { 'class': 'cbi-value-field' }, [
					(fBkFile = E('input', { 'type': 'text', 'class': 'cbi-input-text', 'placeholder': '/tmp/zte-wifi-backup-xxx.json' })),
					E('button', {
						'class': 'btn cbi-button cbi-button-neutral',
						'style': 'margin-left:8px',
						'click': ui.createHandlerFn(self, function() {
							bkOut.style.display = 'block';
							bkOut.textContent = _('列出备份中…');
							return runZte([ '--list-backups' ]).then(function(r) { bkOut.textContent = r.output; });
						})
					}, _('列出最近备份'))
				])
			]),
			E('div', { 'class': 'cbi-page-actions' }, [
				E('button', {
					'class': 'btn cbi-button cbi-button-neutral',
					'click': ui.createHandlerFn(self, function() {
						if (!fBkFile.value) {
							ui.addNotification(null, E('p', {}, _('请先填写备份文件路径')), 'info');
							return;
						}
						bkOut.style.display = 'block';
						bkOut.textContent = _('构建恢复预览…');
						return runZte([ '--rollback', fBkFile.value ].concat(fNode.value ? [ '--node', fNode.value ] : []))
							.then(function(r) { bkOut.textContent = r.output; });
					})
				}, _('预览恢复（不发送）')),
				E('button', {
					'class': 'btn cbi-button cbi-button-apply important',
					'click': ui.createHandlerFn(self, function() {
						if (!fBkFile.value) {
							ui.addNotification(null, E('p', {}, _('请先填写备份文件路径')), 'info');
							return;
						}
						return confirmDlg(_('确认恢复？'), _('将按备份 %s 恢复节点无线参数，客户端会短暂掉线重连。').format(fBkFile.value))
							.then(function() {
								bkOut.style.display = 'block';
								bkOut.textContent = _('恢复中…');
								return runZte([ '--rollback', fBkFile.value, '--apply' ]
									.concat(fNode.value ? [ '--node', fNode.value ] : []))
									.then(function(r) {
										bkOut.textContent = (r.code === 0 ? '✓ 恢复完成' : '✗ 失败') + '\n' + r.output;
									});
							}, function() {});
					})
				}, _('确认恢复'))
			]),
			(bkOut = E('pre', { 'class': 'cbi-section', 'style': 'max-height:240px;overflow:auto;white-space:pre-wrap;background:#f5f5f5;padding:12px;border-radius:4px;font-size:12px;display:none;' }, ''))
		]);

		fDual.addEventListener('change', updDual);
		fNode.addEventListener('change', updDual);
		[ B2, B5 ].forEach(function(bk) {
			bk.bw.addEventListener('change', function() { fillChans(bk, bk.chan.value); });
		});
		updDual();

		return m.render().then(function(mapNode) {
			return E('div', {}, [ mapNode, panel ]);
		});
	}
});
