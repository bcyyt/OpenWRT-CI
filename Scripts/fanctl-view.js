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

		o = s.option(form.Value, 'interval', '采样周期', '秒，默认 15');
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

			var lo = Math.min(cmin, fmin, 30) - 3, hi = Math.max(cmax, fmax) + 3;
			var W = 720, H = 360, L = 70, R = 102, T = 74, B = 48;
			function x(t) { return L + (t - lo) / (hi - lo) * (W - R - L); }
			function y(p) { return H - B - (p - pmin) / (pmax - pmin) * (H - B - T); }

			var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;max-width:660px;height:auto;display:block">';
			svg += '<text x="' + (W-R+6) + '" y="' + (T+17) + '" font-size="18" fill="#888">RPM</text>';
			svg += '<text x="' + L + '" y="' + (T-7) + '" font-size="18" fill="#888">PWM</text>';
			var pstep = Math.max(1, Math.round((pmax - pmin) / 5));
			for (var p = pmin; p <= pmax; p += pstep) {
				svg += '<line x1="' + L + '" y1="' + y(p) + '" x2="' + (W-R) + '" y2="' + y(p) + '" stroke="#e8e8e8" stroke-width="1"/>';
				svg += '<text x="' + (L-6) + '" y="' + (y(p)+4) + '" font-size="19" fill="#555" text-anchor="end">' + p + '</text>';
				svg += '<text x="' + (W-R+6) + '" y="' + (y(p)+4) + '" font-size="18" fill="#888">' + pwmToRpm(p) + '</text>';
			}
			var tstep = (hi - lo > 45) ? 10 : 5;
			var lastT = lo;
			for (var t = Math.ceil(lo/tstep)*tstep; t <= hi; t += tstep) {
				svg += '<text x="' + x(t) + '" y="' + (H-B+22) + '" font-size="19" fill="#555" text-anchor="middle">' + t + '°C</text>';
				lastT = t;
			}
			var tEnd = hi - 3;
			if (tEnd > lastT + 4) {
				svg += '<text x="' + x(tEnd) + '" y="' + (H-B+22) + '" font-size="19" fill="#555" text-anchor="middle">' + tEnd + '°C</text>';
			}
			svg += '<line x1="' + L + '" y1="' + (H-B) + '" x2="' + (W-R) + '" y2="' + (H-B) + '" stroke="#999"/>';

			var mi = 0;
			sensors.forEach(function(s) {
				if (!s.curve) return;
				var tmin = (s.k === 'cpu') ? cmin : fmin;
				var tmax = (s.k === 'cpu') ? cmax : fmax;
				var pts = [];
				for (var t = lo; t <= hi; t += 0.5) {
					pts.push(x(t).toFixed(1) + ',' + y(linPwm(t, tmin, tmax, pmin, pmax)).toFixed(1));
				}
				svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="2.5"/>';
				svg += '<circle cx="' + x(tmax) + '" cy="' + y(pmax) + '" r="3.5" fill="' + s.color + '"/>';
				svg += '<text x="' + (x(tmax)-4) + '" y="' + (y(pmax)-12-mi*24) + '" font-size="17" fill="' + s.color + '" text-anchor="end">' + s.name + ' ' + tmax + '°C满速</text>';
				mi++;
			});

			sensors.forEach(function(s) {
				if (s.cur === null) return;
				if (s.curve) {
					var tmin = (s.k === 'cpu') ? cmin : fmin;
					var tmax = (s.k === 'cpu') ? cmax : fmax;
					var cp = linPwm(s.cur, tmin, tmax, pmin, pmax);
					svg += '<circle cx="' + x(s.cur) + '" cy="' + y(cp) + '" r="5" fill="' + s.color + '" stroke="#fff" stroke-width="1.5"/>';
					svg += '<text x="' + x(s.cur) + '" y="' + (y(cp)-11) + '" font-size="19" font-weight="bold" fill="' + s.color + '" text-anchor="middle">' + s.cur.toFixed(1) + '°C</text>';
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

			function row(label, fn) {
				var r = '<tr><td style="padding:4px 2px;font-weight:bold;white-space:nowrap;font-size:12px;border-bottom:1px solid #eee">' + label + '</td>';
				temps.forEach(function(t) { r += '<td style="padding:4px 2px;text-align:center;white-space:nowrap;font-size:12.5px;border-bottom:1px solid #eee">' + fn(t) + '</td>'; });
				return r + '</tr>';
			}
			var h = '<table style="width:100%;max-width:660px;table-layout:fixed;border-collapse:collapse;margin-top:6px"><tr><td style="padding:3px 2px;color:#888;font-size:12px;width:34px">°C</td>';
			temps.forEach(function(t) { h += '<td style="padding:3px 2px;text-align:center;color:#888;font-size:12px;border-bottom:1px solid #ddd">' + t + '</td>'; });
			h += '</tr>';
			h += row('CPU', function(t) { return pwmToRpm(linPwm(t, cmin, cmax, pmin, pmax)); });
			h += row('PHY', function(t) { return pwmToRpm(linPwm(t, fmin, fmax, pmin, pmax)); });
			return h + '</table>';
		}

		return m.render().then(function(node) {
			var localChart = E('div', { 'id': '__fanctl_chart' });
			var localTbl = E('div', { 'id': '__fanctl_tbl' });
			var wrap = E('div', { 'style': 'margin-top:1.2em' }, [
				E('p', { 'class': 'cbi-section-description' },
					'曲线预览：实线为 CPU/PHY 调速曲线，▲三角为 NSS/NAND/WiFi/SoC 监测温度，转速为实测标定估算（±5%）。'),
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
