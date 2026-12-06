#!/usr/bin/env python3
"""carbon 1.2.x bcyyt 补丁注入器 v2（menu-carbon 6块 + carbon.js 4块）
menu-carbon: netDevAll/devStats直读/ifaceStatus/zte声明/温度slice24+mdio改名
carbon.js:  mergeDevices zte / ZTE徽章渲染 / trafficSources PPPoE物理口
幂等: 已注入则跳过; 锚点缺失告警跳过（上游新版本结构变化需人工适配）。
用法: carbon-bcyyt-patch.py <carbon.js> <menu-carbon.js>
"""
import sys

def patch(content, anchor, insert, name="", replace_with=None, key=None):
    key = (key or (insert or replace_with or "")[:60])
    if key and key in content:
        print(f"  [skip] {name}")
        return content
    if anchor not in content:
        print(f"  [WARN] {name} 锚点未找到, 跳过")
        return content
    if replace_with is not None:
        content = content.replace(anchor, replace_with, 1)
    else:
        pos = content.find(anchor) + len(anchor)
        content = content[:pos] + insert + content[pos:]
    print(f"  [ok] {name}")
    return content

NETDEVALL = """
\t/* /proc/net/dev 全量一次读回(所有设备同时间戳), 接口速率行用 —
\t * 保证 br-lan/wan 等所有接口同一时刻差分, 刷新完全同步 */
\tnetDevAll: () => fs.read('/proc/net/dev').then((t) => (t && t.indexOf('bytes') >= 0) ? t : null),
"""

DEVSTATS_NEW = """devStats: (dev, alt) => fs.read('/proc/net/dev').then((text) => {
\t\t/* bcyyt: ubus RPC 测速洪峰下阻塞数秒→差分窗口丢样; /proc/net/dev 直读毫秒级,
\t\t * 数据与 ubus statistics 同源(内核 dev->stats)。失败回退 ubus 路径 */
\t\tif (text) {
\t\t\tconst lines = text.split('\\n');
\t\t\tfor (let i = 0; i < lines.length; i++) {
\t\t\t\tconst mch = lines[i].match(/^\\s*([^:]+):\\s*((?:\\d+\\s+){15}\\d+)\\s*$/);
\t\t\t\tif (mch && (mch[1] === dev || (alt && mch[1] === alt))) {
\t\t\t\t\tconst f = mch[2].split(/\\s+/);
\t\t\t\t\treturn { rx_bytes: +f[0], tx_bytes: +f[8] };
\t\t\t\t}
\t\t\t}
\t\t}
\t\treturn Promise.reject('nodirect');
\t}).catch(() => callDevice(dev).then((r) => {
\t\tif (r && r.statistics && r.statistics.rx_bytes != null)
\t\t\treturn r.statistics;

\t\treturn callNetDevs().then((all) => {
\t\t\tconst d = (all && (all[dev] || (alt && all[alt]))) || null;
\t\t\treturn (d && d.stats) ? d.stats : null;
\t\t});
\t})),"""

DEVSTATS_OLD = """devStats: (dev, alt) => callDevice(dev).then((r) => {
\t\tif (r && r.statistics && r.statistics.rx_bytes != null)
\t\t\treturn r.statistics;

\t\treturn callNetDevs().then((all) => {
\t\t\tconst d = (all && (all[dev] || (alt && all[alt]))) || null;
\t\t\treturn (d && d.stats) ? d.stats : null;
\t\t});
\t}),"""

IFACESTATUS = """
\t/* bcyyt 接口物理层+计数器(接口卡速率行): speed 形如 "2500F"前端格式化;
\t * PPPoE 虚接口无 speed → 回退物理口; PPE offload 绕过虚口计数器,
\t * statistics 改取物理口(与 Live Traffic trafficSources 口径一致) */
\tifaceStatus: (dev, alt) => callDevice(dev).then((r) => {
\t\tif (r && r.up != null && r.speed)
\t\t\treturn { speed: r.speed, carrier: !!r.carrier,
\t\t\t         stats: (r.statistics && r.statistics.rx_bytes != null) ? r.statistics : null };
\t\treturn (alt ? callDevice(alt) : Promise.resolve(null)).then((r2) => {
\t\t\tlet speed = (r2 && r2.speed) || null;
\t\t\tconst stats = (r2 && r2.statistics && r2.statistics.rx_bytes != null) ? r2.statistics
\t\t\t\t: (r && r.statistics && r.statistics.rx_bytes != null) ? r.statistics : null;
\t\t\tif (!stats && !speed) return null;
\t\t\treturn { speed: speed, carrier: !!(r2 ? r2.carrier : r ? r.carrier : false), stats: stats };
\t\t});
\t}).catch(() => null),"""

ZTE_BLOCK = "\n\t/* ZTE mesh Wi-Fi clients via zte-wifi daemon (/cgi-bin/zteinfo, 同 Argon 线) */\n" + "\tzte: () => fetch('/cgi-bin/zteinfo', { cache: 'no-store' })\n\t\t.then((r) => (r && r.ok) ? r.json() : null)\n\t\t.then((d) => {\n\t\t\tif (!d || d.disabled) return null;\n\t\t\tconst txt = (v) => v >= 1e6 ? (v / 1e6).toFixed(1) + 'Mbps'\n\t\t\t\t: v >= 1e3 ? (v < 1e4 ? (v / 1e3).toFixed(1) : Math.round(v / 1e3)) + 'Kbps'\n\t\t\t\t: '0Kbps';\n\t\t\tconst bands = { '5G': '5 GHz', '2.4G': '2.4 GHz' };\n\t\t\tconst rows = [];\n\t\t\tObject.keys(d.c || {}).forEach((ip) => {\n\t\t\t\tconst c = d.c[ip] || {};\n\t\t\t\tconst mac = String(c.mac || '').toLowerCase();\n\t\t\t\tif (!mac) return;\n\t\t\t\trows.push({\n\t\t\t\t\tmac: mac, ip: ip, name: c.m || '',\n\t\t\t\t\tband: bands[c.b] || c.b || 'Wi-Fi',\n\t\t\t\t\tup: c.ur || 0, upTxt: txt(c.ur || 0),\n\t\t\t\t\tdown: c.dr || 0, downTxt: txt(c.dr || 0),\n\t\t\t\t\tdur: c.on || 0, rssi: c.rs || 0,\n\t\t\t\t\tbrand: c.bd || '', via: c.pd || '',\n\t\t\t\t\tnode: c.n || 'ZTE mesh'\n\t\t\t\t});\n\t\t\t});\n\t\t\treturn rows.length ? rows : null;\n\t\t}).catch(() => null),\n"

CE_AE_DEF = 'function Ce(){const l=o.ifs;if(!l||!f.interfaces)return;const phys=new Map;for(const q of l){const qd=q["l3_device"]||q.device;if(qd&&q.device&&q.device!==qd&&!/^ppp/.test(q.device)&&/^ppp/.test(qd))phys.set(qd,q.device)}l.filter(p=>p.interface!=="loopback").forEach(p=>{const b=p["l3_device"]||p.device||null,w=f.interfaces.list.querySelector(\'[data-iface="\'+(p.interface||"")+\'"]\');if(!w)return;const A2=phys.get(b)||b;const x=b?o.ifaceStats.get(A2)||o.ifaceStats.get(b):null;if(x&&x.speed){let S=x.speed;if(S.endsWith("F")||S.endsWith("H"))S=S.slice(0,-1);const P=parseInt(S,10);isNaN(P)?S=x.speed:P>=1000?(S=(P/1000).toFixed(P%1000===0?0:1)+" Gbps"):S=P+" Mbps",w.textContent=S}else w.textContent="—";if(b){if(!Ce._spd)Ce._spd=new Set;if(!Ce._spd.has(A2)){Ce._spd.add(A2);const S=document.createElement("span");S.className="cb-mono",S.textContent=" · ↓ 0 B/s ↑ 0 B/s",w.appendChild(S),S.setAttribute("data-rate-dev",A2)}}})}async function Ae(){if(!f.interfaces)return;const l=o.ifs||[];o.ifaceStats=o.ifaceStats||new Map;const phys=new Map;for(const p of l){if(p.interface==="loopback")continue;const b=p["l3_device"]||p.device;if(b&&p.device&&p.device!==b&&!/^ppp/.test(p.device)&&/^ppp/.test(b))phys.set(b,p.device)}const x=Date.now();const txt=await _(()=>n.netDevAll());if(txt){const dmap={};const lines=txt.split("\\n");for(let li=0;li<lines.length;li++){const ci=lines[li].indexOf(":");if(ci<2)continue;const nm=lines[li].slice(0,ci).trim();const fl=lines[li].slice(ci+1).trim().split(/\\s+/);fl.length>=9&&(dmap[nm]={rx_bytes:+fl[0],tx_bytes:+fl[8]})}const seen=new Map;for(const q of l){if(q.interface==="loopback")continue;const b=q["l3_device"]||q.device;if(!b)continue;const A2=phys.get(b)||b;if(seen.has(A2))continue;seen.set(A2,!0);const I=dmap[A2];if(!I)continue;let S=o.ifaceStats.get(A2);S||(S={prev:null,rates:[0,0],speed:null},o.ifaceStats.set(A2,S));if(S.prev){const P=(x-S.prev.t)/1e3;P>0&&P<=45&&I.rx_bytes>=S.prev.rx&&I.tx_bytes>=S.prev.tx?(S.rates=[(I.rx_bytes-S.prev.rx)/P,(I.tx_bytes-S.prev.tx)/P]):P>45&&(S.rates=[0,0])}S.prev={rx:I.rx_bytes,tx:I.tx_bytes,t:x};const D=f.interfaces.list.querySelectorAll(\'[data-rate-dev="\'+A2+\'"]\');if(D.length){const P=Te.bytes(S.rates[0],!0).join(" "),K=Te.bytes(S.rates[1],!0).join(" ");D.forEach(V=>{V.textContent=" · ↓ "+P+" ↑ "+K})}}}const needSpd=[];for(const q of l){if(q.interface==="loopback")continue;const b=q["l3_device"]||q.device;if(!b)continue;const A2=phys.get(b)||b,S2=o.ifaceStats.get(A2);S2&&!S2.speed&&!needSpd.includes(A2)&&needSpd.push(A2)}for(const A2 of needSpd){const w=await _(()=>n.ifaceStatus(A2,null)),S2=o.ifaceStats.get(A2);w&&S2&&w.speed&&(S2.speed=w.speed)}o.ifaceNext=x+5e3}'

def main(carbon_path, menu_path):
    # ============ menu-carbon.js: 6 块 ============
    menu = open(menu_path).read()

    # M1: netDevAll（cpuStat 后 interfaces 前）
    menu = patch(menu, "\tcpuStat: () => fs.read('/proc/stat'),\n", NETDEVALL,
                 name="M1: netDevAll 全量读")

    # M2: devStats 直读替换
    menu = patch(menu, DEVSTATS_OLD, None, name="M2: devStats 直读",
                 replace_with=DEVSTATS_NEW)

    # M3: ifaceStatus（netDevices 行后）
    menu = patch(menu,
        "\tnetDevices: () => callNetDevs().then((r) => (r && typeof r === 'object' && Object.keys(r).length) ? r : null),\n",
        IFACESTATUS, name="M3: ifaceStatus 物理层")

    # M4: zte 声明（neighbors 后）
    menu = patch(menu, "\tneighbors: () => fs.read('/proc/net/arp'),\n", ZTE_BLOCK,
                 name="M4: zte 声明")

    # M5: thermal zones slice(8→24) + mdio 改名
    menu = patch(menu,
        "\tconst thermal = listNames('/sys/class/thermal', /^thermal_zone\\d+$/).then((zones) => Promise.all(zones.slice(0, 8).map((z) =>\n\t\treadName('/sys/class/thermal/' + z + '/type', z).then((name) => ({ name: name, path: '/sys/class/thermal/' + z + '/temp' })))));",
        None, name="M5: thermal slice24+mdio改名", key="slice(0, 24).map((z)",
        replace_with="\tconst thermal = listNames('/sys/class/thermal', /^thermal_zone\\d+$/).then((zones) => Promise.all(zones.slice(0, 24).map((z) =>\n\t\treadName('/sys/class/thermal/' + z + '/type', z).then((name) => ({ name: /mdio/i.test(name) ? '10G PHY' : name, path: '/sys/class/thermal/' + z + '/temp' })))));")

    # M6: hwmon slice(8→24) + mdio 改名
    menu = patch(menu,
        "\tconst hwmon = listEntries('/sys/class/hwmon', /^hwmon\\d+$/).then((devs) => Promise.all(devs.slice(0, 8).map((d) =>\n\t\tlistNames('/sys/class/hwmon/' + d.name, /^temp\\d+_input$/).then((inputs) => inputs.length ? readName('/sys/class/hwmon/' + d.name + '/name', d.name)\n\t\t\t.then((name) => ({ name: name, path: '/sys/class/hwmon/' + d.name + '/' + inputs[0], target: d.target || '' })) : null))));",
        None, name="M6: hwmon slice24+mdio改名", key="slice(0, 24).map((d)",
        replace_with="\tconst hwmon = listEntries('/sys/class/hwmon', /^hwmon\\d+$/).then((devs) => Promise.all(devs.slice(0, 24).map((d) =>\n\t\tlistNames('/sys/class/hwmon/' + d.name, /^temp\\d+_input$/).then((inputs) => inputs.length ? readName('/sys/class/hwmon/' + d.name + '/name', d.name)\n\t\t\t.then((name) => ({ name: /mdio/i.test(name) ? '10G PHY' : name, path: '/sys/class/hwmon/' + d.name + '/' + inputs[0], target: d.target || '' })) : null))));")

    open(menu_path, "w").write(menu)

    # ============ carbon.js: 4 块 ============
    src = open(carbon_path).read()

    src = patch(src,
        'p.wifi={band:(e.bands||{})[r.ifname]||null,signal:r.signal!=null&&r.signal<0?r.signal:null},p.wifiIfname=r.ifname||null)}),',
        '(e.zte||[]).forEach(r=>{const p=n(r.mac);p&&(p.active=!0,p.ipaddr=p.ipaddr||r.ip||"",p.hostname=p.hostname||Kt(r.name||""),p.zte=r)}),',
        name="C1: mergeDevices zte 分支")

    src = patch(src,
        've(ae||l("Wi-Fi"))+"</span>"}):null,',
        'O.zte?a("span",{class:"cb-tag cb-tag-zte",title:(O.zte.node||"ZTE mesh")+(O.zte.band?" · "+O.zte.band:"")+(O.zte.rssi<0?" · 信号"+O.zte.rssi+"dBm":"")+(O.zte.dur>0?" · 在线"+(O.zte.dur<3600?Math.floor(O.zte.dur/60)+"分钟":(O.zte.dur/3600).toFixed(1)+"小时"):"")+" · ↓"+(O.zte.downTxt||"0Kbps")+" ↑"+(O.zte.upTxt||"0Kbps"),html:\'<span class="cb-tag-text">\'+ve(O.zte.node||"ZTE mesh")+(O.zte.band?" · "+ve(O.zte.band):"")+(O.zte.rssi<0?" · "+O.zte.rssi+"dBm":"")+\'</span><span class="cb-zte-rate">\'+((O.zte.up||0)+(O.zte.down||0)>0?" · ↓"+O.zte.downTxt+" ↑"+O.zte.upTxt:"")+\'</span>\'}):null,',
        name="C2: ZTE 徽章渲染")

    src = patch(src,
        'let p=s.find(b=>b.dev===r);p||(s.push(p={dev:r,alt:u.device,names:[]}),c[r]=!0),p.names.push((u.interface||"").toUpperCase())',
        None, name="C3: trafficSources PPPoE 修正",
        replace_with=
        '/* bcyyt: PPE hw offload 绕过 pppoe-wan 软件计数器, 主计数改走物理口 */'
        'let U=r,V=u.device;if(U!==V&&/^ppp/.test(U)&&(u.device&&!/^lo$/.test(u.device))){const w=U;U=V;V=w}'
        'let p=s.find(b=>b.dev===U);p||(s.push(p={dev:U,alt:V,names:[]}),c[U]=!0),p.names.push((u.interface||"").toUpperCase())')


    # C4: fe 渲染行加 cb-iface-rate span（数组内插入）
    src = patch(src,
        'g?a("span",{class:"cb-mono",text:g}):null])',
        None, name="C4: 接口速率行 span",
        replace_with='g?a("span",{class:"cb-mono",text:g}):null,a("span",{class:"cb-list-sub cb-iface-rate","data-iface":d.interface||"",text:""})])')

    # C5: fe 体内尾调 Ce()
    src = patch(src,
        'text:l(y?"Connected":"Not connected")})]))})',
        ',Ce()',
        name="C5: fe 尾 Ce() 调用", key=',Ce()}function Ie(){')

    # C6: Ce + Ae 函数定义（fe 与 Ie 之间）
    src = patch(src,
        'function Ie(){if(!f.clients)return;const i=o.rateData;',
        None, name="C6: Ce+Ae 引擎定义",
        replace_with=CE_AE_DEF + 'function Ie(){if(!f.clients)return;const i=o.rateData;')

    # C7: 数据刷新调度加 Ae()
    src = patch(src,
        'o.fetched.ifs=!0,M&&y[6]&&typeof y[6]=="object"&&(o.netdevs=y[6],o.netdevsAt=Date.now()),W(),H(),fe(),$&&$.refreshSources()}',
        None, name="C7: 调度 Ae()", key=",Ae(),$&&",
        replace_with='o.fetched.ifs=!0,M&&y[6]&&typeof y[6]=="object"&&(o.netdevs=y[6],o.netdevsAt=Date.now()),W(),H(),fe(),Ae(),$&&$.refreshSources()}')

    open(carbon_path, "w").write(src)

    open(carbon_path, "w").write(src)
    print("完成")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
