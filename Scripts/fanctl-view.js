'use strict';
'require form';
'require fs';
'require ui';

return L.view.extend({
	load: function() {
		return L.resolveDefault(fs.read('/tmp/fanctl_status'), '-');
	},

	render: function(data) {
		var st = {};
		String(data).trim().split(/\s+/).forEach(function(kv) {
			var p = kv.split('=');
			if (p.length === 2) st[p[0]] = p[1];
		});
		var sensors = [
			{ k: 'cpu',  name: 'CPU',  color: '#d9534f', curve: true },
			{ k: 'phy',  name: 'PHY',  color: '#337ab7', curve: true },
			{ k: 'nss',  name: 'NSS',  color: '#5cb85c', curve: false },
			{ k: 'nand', name: 'NAND', color: '#f0ad4e', curve: false },
			{ k: 'wifi', name: 'WiFi', color: '#9467bd', curve: false },
			{ k: 'soc',  name: 'SoC',  color: '#8c564b', curve: false }
		];
		sensors.forEach(function(s) { s.cur = parseInt(st[s.k], 10) || null; });
		var statusLine = sensors.filter(function(s) { return s.cur !== null; })
			.map(function(s) { return s.name + ' ' + s.cur + '°C'; }).join(' ｜ ') || '无传感器数据（风扇控制未运行）';
		statusLine += ' ｜ PWM ' + (st.pwm || '-') + ' ｜ 转速 ' + (st.rpm || '-') + ' RPM（15 秒内更新）';

		var m, s, o;

		m = new form.Map('fanctl', '风扇调速',
			'双通道线性调速：CPU 与 PHY 各自按温度线性映射到 PWM 后取最大值，谁热跟谁，温度区间内平滑上升下降。NSS/NAND/WiFi/SoC 仅监测不调速。<br />' +
			'当前：' + statusLine);

		s = m.section(form.NamedSection, 'fan', 'fanctl', '运行参数');
		s.addremove = false;

		o = s.option(form.Flag, 'enabled', '启用调速', '关闭后开机不启动风扇控制');
		o.rmempty = false;

		o = s.option(form.Value, 'interval', '采样周期', '秒，默认 8');
		o.datatype = 'range(3,300)';
		o.rmempty = false;
		o.placeholder = '15';

		o = s.option(form.Value, 'pwm_min', 'PWM 下限', '1-255，默认 50');
		o.datatype = 'range(1,255)';
		o.rmempty = false;
		o.placeholder = '50';

		o = s.option(form.Value, 'pwm_max', 'PWM 上限', '1-255，默认 255（实测这颗风扇 PWM 255 = 5370 RPM 真满速，PWM 100 仅约一半转速）');
		o.datatype = 'range(1,255)';
		o.rmempty = false;
		o.placeholder = '255';

		o = s.option(form.Value, 'cpu_min', 'CPU 起步温度', '°C，低于此温度维持 PWM 下限（cpu0-3 四核取最大）');
		o.datatype = 'range(20,100)';
		o.rmempty = false;
		o.placeholder = '50';

		o = s.option(form.Value, 'cpu_max', 'CPU 满速温度', '°C，达到后 PWM 拉满');
		o.datatype = 'range(30,120)';
		o.rmempty = false;
		o.placeholder = '70';

		o = s.option(form.Value, 'phy_min', 'PHY 起步温度', '°C，万兆 RTL8261BE，空载约 53-55');
		o.datatype = 'range(20,100)';
		o.rmempty = false;
		o.placeholder = '50';

		o = s.option(form.Value, 'phy_max', 'PHY 满速温度', '°C，达到后 PWM 拉满');
		o.datatype = 'range(30,120)';
		o.rmempty = false;
		o.placeholder = '75';

		o = s.option(form.Value, 'phy_emerg', 'PHY 应急温度', '°C，PHY 达到此温度无视调速曲线强制满速（硬保护），0=禁用，默认 80');
		o.datatype = 'range(0,120)';
		o.rmempty = false;
		o.placeholder = '80';

		o = s.option(form.Button, '_apply', '立即生效', '保存后点此按钮立刻重启风扇控制（不等 1 分钟热重载）');
		o.inputstyle = 'apply';
		o.inputtitle = '立即生效';
		o.onclick = function() {
			return fs.exec('/etc/init.d/fanctl', ['restart']).then(function() {
				ui.addNotification(null, E('p', '风扇控制已按新配置重启'), 'info');
			});
		};

		var RPM_ANCHORS = [[50,1116],[55,1288],[60,1458],[65,1623],[70,1786],[75,1945],[80,2100],[85,2252],[90,2401],[95,2546],[100,2688],[105,2826],[110,2961],[115,3093],[120,3221],[125,3345],[130,3467],[135,3584],[140,3699],[145,3809],[150,3917],[155,4021],[160,4121],[165,4219],[170,4312],[175,4402],[180,4489],[185,4573],[190,4653],[195,4729],[200,4802],[205,4872],[210,4938],[215,5001],[220,5060],[225,5116],[230,5168],[235,5218],[240,5263],[245,5305],[250,5344],[255,5379]];

		function pwmToRpm(pwm) {
			var a = RPM_ANCHORS;
			if (pwm <= a[0][0]) return Math.round(a[0][1] - (a[0][0]-pwm) * 34);
			for (var i = 1; i < a.length; i++) {
				if (pwm <= a[i][0]) {
					var t = (pwm - a[i-1][0]) / (a[i][0] - a[i-1][0]);
					return Math.round(a[i-1][1] + t * (a[i][1] - a[i-1][1]));
				}
			}
			return a[a.length-1][1];
		}

		function linPwm(t, tmin, tmax, pmin, pmax) {
			if (t <= tmin) return pmin;
			if (t >= tmax) return pmax;
			return pmin + Math.round((t - tmin) * (pmax - pmin) / (tmax - tmin));
		}

		function num(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }

		function buildChart(root) {
			var g = function(id) { return root.querySelector('input[type=text][id*="fanctl.fan.' + id + '"]'); };
			var pmin = num(g('pwm_min') && g('pwm_min').value, 50);
			var pmax = num(g('pwm_max') && g('pwm_max').value, 255);
			var cmin = num(g('cpu_min') && g('cpu_min').value, 50);
			var cmax = num(g('cpu_max') && g('cpu_max').value, 70);
			var fmin = num(g('phy_min') && g('phy_min').value, 50);
			var fmax = num(g('phy_max') && g('phy_max').value, 75);
			if (cmax <= cmin) cmax = cmin + 1;
			if (fmax <= fmin) fmax = fmin + 1;
			if (pmax < pmin) pmax = pmin;

			var pe = Math.max(0, Math.min(120, num(g('phy_emerg') && g('phy_emerg').value, 80)));
			var lo = Math.min(cmin, fmin, 30) - 3, hi = Math.max(cmax, fmax, pe) + 3;
			var W = 1080, H = 470, L = 78, R = 108, T = 82, B = 56;
			function x(t) { return L + (t - lo) / (hi - lo) * (W - R - L); }
			function y(p) { return H - B - (p - pmin) / (pmax - pmin) * (H - B - T); }

			var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">';
			svg += '<defs>';
			svg += '<linearGradient id="gCpu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e74c3c" stop-opacity="0.22"/><stop offset="1" stop-color="#e74c3c" stop-opacity="0"/></linearGradient>';
			svg += '<linearGradient id="gPhy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2980b9" stop-opacity="0.22"/><stop offset="1" stop-color="#2980b9" stop-opacity="0"/></linearGradient>';
			svg += '</defs>';
			svg += '<rect x="' + L + '" y="' + T + '" width="' + (W-R-L) + '" height="' + (H-B-T) + '" fill="#fdfdfd" rx="6"/>';
			svg += '<text x="' + (W-R+8) + '" y="' + (T+18) + '" font-size="18" fill="#888">RPM</text>';
			svg += '<text x="' + L + '" y="' + (T-8) + '" font-size="18" fill="#888">PWM</text>';
			var pstep = Math.max(1, Math.round((pmax - pmin) / 5));
			for (var p = pmin; p <= pmax; p += pstep) {
				svg += '<line x1="' + L + '" y1="' + y(p) + '" x2="' + (W-R) + '" y2="' + y(p) + '" stroke="#e5e5e5" stroke-width="1" stroke-dasharray="5,7"/>';
				svg += '<text x="' + (L-8) + '" y="' + (y(p)+5) + '" font-size="19" fill="#555" text-anchor="end">' + p + '</text>';
				svg += '<text x="' + (W-R+8) + '" y="' + (y(p)+5) + '" font-size="18" fill="#888">' + pwmToRpm(p) + '</text>';
			}
			var tstep = (hi - lo > 45) ? 10 : 5;
			var lastT = lo;
			for (var t = Math.ceil(lo/tstep)*tstep; t <= hi; t += tstep) {
				if (t > lo) svg += '<line x1="' + x(t) + '" y1="' + T + '" x2="' + x(t) + '" y2="' + (H-B) + '" stroke="#ececec" stroke-width="1" stroke-dasharray="5,7"/>';
				svg += '<text x="' + x(t) + '" y="' + (H-B+26) + '" font-size="19" fill="#555" text-anchor="middle">' + t + '°C</text>';
				lastT = t;
			}
			var tEnd = hi - 3;
			if (tEnd > lastT + 4) {
				svg += '<text x="' + x(tEnd) + '" y="' + (H-B+26) + '" font-size="19" fill="#555" text-anchor="middle">' + tEnd + '°C</text>';
			}
			svg += '<line x1="' + L + '" y1="' + (H-B) + '" x2="' + (W-R) + '" y2="' + (H-B) + '" stroke="#666" stroke-width="1.5"/>';
			svg += '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H-B) + '" stroke="#ccc" stroke-width="1"/>';
			svg += '<line x1="' + (W-R) + '" y1="' + T + '" x2="' + (W-R) + '" y2="' + (H-B) + '" stroke="#ccc" stroke-width="1"/>';

			if (pe > 0 && pe >= lo && pe <= hi) {
				svg += '<line x1="' + x(pe) + '" y1="' + T + '" x2="' + x(pe) + '" y2="' + (H-B) + '" stroke="#e74c3c" stroke-width="2" stroke-dasharray="8,6" opacity="0.55"/>';
				svg += '<text x="' + (x(pe)-8) + '" y="' + (T+22) + '" font-size="16" font-weight="bold" fill="#e74c3c" text-anchor="end">' + pe + '°C 应急满速</text>';
			}
			var mi = 0;
			sensors.forEach(function(s) {
				if (!s.curve) return;
				var tmin = (s.k === 'cpu') ? cmin : fmin;
				var tmax = (s.k === 'cpu') ? cmax : fmax;
				var pw = function(t) { var v = linPwm(t, tmin, tmax, pmin, pmax); return (s.k === 'phy' && pe > 0 && t >= pe) ? pmax : v; };
				var pts = [];
				for (var t = lo; t <= hi; t += 0.5) {
					pts.push(x(t).toFixed(1) + ',' + y(pw(t)).toFixed(1));
				}
				var grad = (s.k === 'cpu') ? 'url(#gCpu)' : 'url(#gPhy)';
				var base = y(pmin);
				svg += '<polygon points="' + x(lo) + ',' + base + ' ' + pts.join(' ') + ' ' + x(hi) + ',' + base + '" fill="' + grad + '"/>';
				svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity="0.10"/>';
				svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>';
				svg += '<circle cx="' + x(tmax) + '" cy="' + y(pmax) + '" r="6" fill="' + s.color + '" stroke="#fff" stroke-width="2"/>';
				svg += '<text x="' + (x(tmax)-6) + '" y="' + (y(pmax)-16-mi*28) + '" font-size="17" font-weight="bold" fill="' + s.color + '" text-anchor="end">' + s.name + ' ' + tmax + '°C满速</text>';
				mi++;
			});

			sensors.forEach(function(s) {
				if (s.cur === null) return;
				if (s.curve) {
					var tmin = (s.k === 'cpu') ? cmin : fmin;
					var tmax = (s.k === 'cpu') ? cmax : fmax;
					var cp = linPwm(s.cur, tmin, tmax, pmin, pmax);
					svg += '<circle cx="' + x(s.cur) + '" cy="' + y(cp) + '" r="12" fill="' + s.color + '" opacity="0.16"/>';
					svg += '<circle cx="' + x(s.cur) + '" cy="' + y(cp) + '" r="6" fill="' + s.color + '" stroke="#fff" stroke-width="2"/>';
					svg += '<text x="' + x(s.cur) + '" y="' + (y(cp)-20) + '" font-size="20" font-weight="bold" fill="' + s.color + '" text-anchor="middle">' + s.cur.toFixed(1) + '°C</text>';
				} else {
					var yy = y(pmin) + 14;
					svg += '<polygon points="' + x(s.cur) + ',' + (yy-6) + ' ' + (x(s.cur)-4) + ',' + (yy+2) + ' ' + (x(s.cur)+4) + ',' + (yy+2) + '" fill="' + s.color + '"/>';
				}
			});
			svg += '</svg>';
			return svg;
		}

		function buildTable(root) {
			var g = function(id) { return root.querySelector('input[type=text][id*="fanctl.fan.' + id + '"]'); };
			var pmin = num(g('pwm_min') && g('pwm_min').value, 50);
			var pmax = num(g('pwm_max') && g('pwm_max').value, 255);
			var cmin = num(g('cpu_min') && g('cpu_min').value, 50);
			var cmax = num(g('cpu_max') && g('cpu_max').value, 70);
			var fmin = num(g('phy_min') && g('phy_min').value, 50);
			var fmax = num(g('phy_max') && g('phy_max').value, 75);
			if (cmax <= cmin) cmax = cmin + 1;
			if (fmax <= fmin) fmax = fmin + 1;
			if (pmax < pmin) pmax = pmin;

			var lo = Math.min(cmin, fmin), hi = Math.max(cmax, fmax);
			var step = Math.max(5, Math.ceil((hi - lo) / 5));
			var temps = [];
			for (var t = lo; t < hi; t += step) temps.push(t);
			if (temps[temps.length-1] !== hi) temps.push(hi);

			function row(label, fn, zebra) {
				var r = '<tr><td style="padding:7px 4px;font-weight:bold;white-space:nowrap;font-size:13px;border:1px solid #e3e5e8;background:' + (zebra ? '#fafbfc' : '#fff') + '">' + label + '</td>';
				temps.forEach(function(t) { r += '<td style="padding:7px 4px;text-align:center;white-space:nowrap;font-size:13.5px;border:1px solid #e3e5e8;background:' + (zebra ? '#fafbfc' : '#fff') + '">' + fn(t) + '</td>'; });
				return r + '</tr>';
			}
			var h = '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-top:8px;font-size:13px;box-shadow:0 1px 3px rgba(0,0,0,0.06)"><tr><td style="padding:6px 4px;color:#666;font-weight:bold;font-size:13px;width:40px;background:#f5f6f7;border:1px solid #e3e5e8;border-bottom:2px solid #ccd0d4">°C</td>';
			temps.forEach(function(t) { h += '<td style="padding:6px 4px;text-align:center;color:#555;font-weight:bold;font-size:13px;background:#f5f6f7;border:1px solid #e3e5e8;border-bottom:2px solid #ccd0d4">' + t + '</td>'; });
			h += '</tr>';
			h += row('CPU', function(t) { return pwmToRpm(linPwm(t, cmin, cmax, pmin, pmax)); }, false);
			h += row('PHY', function(t) { return pwmToRpm(linPwm(t, fmin, fmax, pmin, pmax)); }, true);
			return h + '</table>';
		}

		return m.render().then(function(node) {
			var localChart = E('div', { 'id': '__fanctl_chart' });
			var localTbl = E('div', { 'id': '__fanctl_tbl' });
			var wrap = E('div', { 'style': 'margin-top:1.2em' }, [
				E('style', {}, '.cb-content{max-width:none !important}'),
				E('p', { 'class': 'cbi-section-description' },
					'曲线预览：实线为 CPU/PHY 调速曲线（红色虚线为 PHY 应急满速线），▲三角为 NSS/NAND/WiFi/SoC 监测温度，转速为实测标定估算（±5%）。'),
				localChart, localTbl
			]);
			node.appendChild(wrap);

			function refresh(root) {
				var c = document.getElementById('__fanctl_chart') || localChart;
				var t = document.getElementById('__fanctl_tbl') || localTbl;
				if (c) {
					var legend = '<div style="margin-top:4px;font-size:13.5px;line-height:1.7">监测：';
					sensors.forEach(function(s) {
						if (s.curve || s.cur === null) return;
						legend += ' <span style="color:' + s.color + ';white-space:nowrap">▲' + s.name + ' ' + s.cur + '°C</span> &nbsp;';
					});
					legend += '</div>';
					c.innerHTML = buildChart(root || document) + legend;
				}
				if (t) t.innerHTML = buildTable(root || document);
			}

			document.addEventListener('input', function(ev) {
				if (ev.target && String(ev.target.id||'').indexOf('fanctl.fan.') >= 0) refresh();
			});
			document.addEventListener('change', function(ev) {
				if (ev.target && String(ev.target.id||'').indexOf('fanctl.fan.') >= 0) refresh();
			});
			refresh(node);
			return node;
		});
	}
});
