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

			return m.render();
	}
});
