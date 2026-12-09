'use strict';
'require form';

/*
 * Carbon — 外置交换机拓扑节点管理 (topo-ext)
 * 拓扑大屏的外置 SNMP 交换机在这里增删改; 采集器(topoext-poll, cron 每分钟)
 * 实时读 uci, 保存后一分钟内生效, 无需重启任何服务。
 */

return L.view.extend({
	title: _('External switches'),

	render() {
		let m, s, o;

		m = new form.Map('topo-ext', _('External switches'),
			_('SNMP 交换机节点, 显示在总览拓扑的外置交换机分支卡片上。保存后约一分钟内生效。'));

		s = m.section(form.GridSection, 'node');
		s.addremove = true;
		s.anonymous = false;
		s.nodescriptions = true;
		s.modaltitle = _('Switch node');

		o = s.option(form.Value, 'name', _('Name'));
		o.placeholder = _('e.g. IK3009 交换机');
		o.rmempty = false;
		o.datatype = 'maxlength(32)';

		o = s.option(form.Value, 'ip', _('IP address'));
		o.placeholder = '192.168.10.2';
		o.datatype = 'ip4addr';
		o.rmempty = false;

		o = s.option(form.Value, 'community', _('SNMP community'));
		o.rmempty = false;
		o.datatype = 'maxlength(32)';

		o = s.option(form.ListValue, 'type', _('Protocol'));
		o.value('snmp', 'SNMP v2c');
		o.default = 'snmp';

		o = s.option(form.Value, 'password', _('Web password'),
			_('可选。提供后额外读取 SFP 光模块信息(厂商/型号/序列号)。'));
		o.password = true;
		o.rmempty = true;
		o.datatype = 'maxlength(64)';

		return m.render();
	}
});
