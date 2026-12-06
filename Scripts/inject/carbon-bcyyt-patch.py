#!/usr/bin/env python3
"""carbon 1.2.2 bcyyt 四块补丁注入器（ZTE徽章数据+渲染 / 接口流量修正）
用法: carbon-bcyyt-patch.py <carbon.js> <menu-carbon.js>
幂等: 已含补丁标记则跳过; 锚点缺失则该块告警跳过（不破坏文件）。
"""
import sys

def patch(content, anchor, insert, after=True, name="", replace_with=None):
    """在锚点后插入（或整段替换）"""
    if "bcyyt-patched" in content and insert[:60] in content:
        print(f"  [skip] {name} 已存在")
        return content
    if anchor not in content:
        print(f"  [WARN] {name} 锚点未找到, 跳过（新版本结构变化, 需人工适配）")
        return content
    if replace_with is not None:
        content = content.replace(anchor, replace_with, 1)
        print(f"  [ok] {name} 替换成功")
        return content
    pos = content.find(anchor) + len(anchor) if after else content.find(anchor)
    content = content[:pos] + insert + content[pos:]
    print(f"  [ok] {name} 注入成功")
    return content

ZTE_BLOCK = "/* ZTE mesh Wi-Fi clients via the zte-wifi daemon (the same zte-mesh\n\t   plugin as the Argon line): it logs into every ZTE mesh node with the\n\t   ZXSLC web protocol, polls each radio's clients and publishes them\n\t   through /cgi-bin/zteinfo. The daemon also feeds the mesh topology,\n\t   auto-discovers nodes and rate-limits itself on login failures. */\n\tzte: () => fetch('/cgi-bin/zteinfo', { cache: 'no-store' })\n\t\t.then((r) => (r && r.ok) ? r.json() : null)\n\t\t.then((d) => {\n\t\t\tif (!d || d.disabled)\n\t\t\t\treturn null;\n\t\t\tconst txt = (v) => v >= 1e6 ? (v / 1e6).toFixed(1) + 'Mbps'\n\t\t\t\t: v >= 1e3 ? (v < 1e4 ? (v / 1e3).toFixed(1) : Math.round(v / 1e3)) + 'Kbps'\n\t\t\t\t: '0Kbps';\n\t\t\tconst bands = { '5G': '5 GHz', '2.4G': '2.4 GHz' };\n\t\t\tconst rows = [];\n\t\t\tObject.keys(d.c || {}).forEach((ip) => {\n\t\t\t\tconst c = d.c[ip] || {};\n\t\t\t\tconst mac = String(c.mac || '').toLowerCase();\n\t\t\t\tif (!mac)\n\t\t\t\t\treturn;\n\t\t\t\trows.push({\n\t\t\t\t\tmac: mac,\n\t\t\t\t\tip: ip,\n\t\t\t\t\tname: c.m || '',\n\t\t\t\t\tband: bands[c.b] || c.b || 'Wi-Fi',\n\t\t\t\t\tup: c.ur || 0,\n\t\t\t\t\tupTxt: txt(c.ur || 0),\n\t\t\t\t\tdown: c.dr || 0,\n\t\t\t\t\tdownTxt: txt(c.dr || 0),\n\t\t\t\t\tdur: c.on || 0,\n\t\t\t\t\trssi: c.rs || 0,\n\t\t\t\t\tbrand: c.bd || '',\n\t\t\t\t\tvia: c.pd || '',\n\t\t\t\t\tnode: c.n || 'ZTE mesh'\n\t\t\t\t});\n\t\t\t});\n\t\t\treturn rows.length ? rows : null;\n\t\t}).catch(() => null),"

def main(carbon_path, menu_path):
    # ===== A. menu-carbon.js: zte 数据声明 =====
    menu = open(menu_path).read()
    zte_block = ZTE_BLOCK
    menu = patch(menu,
        "neighbors: () => fs.read('/proc/net/arp'),",
        "\n\t" + zte_block + "\n",
        name="A: menu-carbon zte 声明")
    open(menu_path, "w").write(menu)

    # ===== B. carbon.js: mergeDevices zte 分支 (1.2.2 变量名 p/Kt) =====
    src = open(carbon_path).read()
    src = patch(src,
        'p.wifi={band:(e.bands||{})[r.ifname]||null,signal:r.signal!=null&&r.signal<0?r.signal:null},p.wifiIfname=r.ifname||null)}),',
        '(e.zte||[]).forEach(r=>{const p=n(r.mac);p&&(p.active=!0,p.ipaddr=p.ipaddr||r.ip||"",p.hostname=p.hostname||Kt(r.name||""),p.zte=r)}),',
        name="B: mergeDevices zte 分支")

    # ===== C. carbon.js: 设备行 ZTE 徽章 (1.2.2 变量 O/ve/l) =====
    src = patch(src,
        've(ae||l("Wi-Fi"))+"</span>"}):null,',
        'O.zte?a("span",{class:"cb-tag cb-tag-zte",title:(O.zte.node||"ZTE mesh")+(O.zte.band?" · "+O.zte.band:"")+(O.zte.rssi<0?" · 信号"+O.zte.rssi+"dBm":"")+(O.zte.dur>0?" · 在线"+(O.zte.dur<3600?Math.floor(O.zte.dur/60)+"分钟":(O.zte.dur/3600).toFixed(1)+"小时"):"")+" · ↓"+(O.zte.downTxt||"0Kbps")+" ↑"+(O.zte.upTxt||"0Kbps"),html:\'<span class="cb-tag-text">\'+ve(O.zte.node||"ZTE mesh")+(O.zte.band?" · "+ve(O.zte.band):"")+(O.zte.rssi<0?" · "+O.zte.rssi+"dBm":"")+\'</span><span class="cb-zte-rate">\'+((O.zte.up||0)+(O.zte.down||0)>0?" · ↓"+O.zte.downTxt+" ↑"+O.zte.upTxt:"")+\'</span>\'}):null,',
        name="C: ZTE 徽章渲染")

    # ===== D. carbon.js: trafficSources PPPoE 物理口修正 (1.2.2 变量 u/r/p) =====
    src = patch(src,
        'let p=s.find(b=>b.dev===r);p||(s.push(p={dev:r,alt:u.device,names:[]}),c[r]=!0),p.names.push((u.interface||"").toUpperCase())',
        None, name="D: trafficSources 修正",
        replace_with=
        '/* bcyyt: IPQ95XX PPE hw offload 绕过 pppoe-wan 软件计数器, 选 wan 只见真实流量 ~1%; PPPoE 等虚接口(l3 以 ppp 开头且 device 不同)主计数改走物理口, l3 挂 alt 供回退 */'
        'let U=r,V=u.device;if(U!==V&&/^ppp/.test(U)&&(u.device&&!/^lo$/.test(u.device))){const w=U;U=V;V=w}'
        'let p=s.find(b=>b.dev===U);p||(s.push(p={dev:U,alt:V,names:[]}),c[U]=!0),p.names.push((u.interface||"").toUpperCase())')

    open(carbon_path, "w").write(src)
    print("完成")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
