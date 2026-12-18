#!/usr/bin/python3
# -*- coding: utf-8 -*-
# zte-wifi.py — 中兴 mesh（ZXSLC WebUI 协议）无线客户端采集守护 v4
#
# 功能：
#   登录每个 mesh 节点拉取 vue_client_data（本节点 WiFi 客户端），
#   从主节点拉取 vue_topo_data（mesh 拓扑），合并输出：
#   /tmp/zte-wifi.json
#     {"ts":<unix秒>,
#      "c":{ "<ip>": {"b":"5G","n":"节点名"} },        # WiFi 客户端
#      "n":{ "<ip>": {"r":"主","m":"客厅AX5400 Pro+"} }} # mesh 节点本身
#   失败时保留上次数据（只更新 ts）。
#
# v4 自动发现：
#   · 零配置引导：只填密码不配节点 → 从 ARP 表 + DHCP 租约取候选，
#     用 login_token_json 敲门识别 ZXSLC 设备（其他设备 404/超时），
#     登录成功后拉拓扑一次性获得全部 mesh 节点（含主/子角色）。
#   · 拓扑反哺：每轮将拓扑结果同步回 UCI 节点表 —— 新节点自动加入、
#     主节点标记自动校正、连续 STALE_FAILS 轮失败且不在拓扑中的节点自动移除。
#   · 韧性：配置的拓扑源全部失败时，每 5 分钟从任一在线节点补拉一次拓扑，
#     避免"主节点一挂 n 段全空"。
#   · 探测只使用守护常规端点（login_token_json / login / vue_client_data /
#     vue_topo_data），绝不请求未知页面（2026-11-18 教训：未知 _tag 可致节点崩溃）。
#   · 选项 autodiscover '0' 关闭拓扑反哺；scan '0' 关闭零配置引导扫描（默认全开）。
#
# 配置（UCI /etc/config/zte-wifi，LuCI「系统 → ZTE Mesh 无线」维护）：
#   config main 'main'
#       option password '...'      # 中兴 Web 管理密码（必填，未填时待机）
#       option interval '30'       # 采集间隔秒（≥10）
#       option autodiscover '1'    # v4：拓扑反哺节点表（默认开）
#       option scan '1'            # v4：零配置引导扫描（默认开）
#   config node
#       option ip '192.168.10.101'  # 节点管理 IP（可留空由自动发现填写）
#       option name '客厅...'      # 节点显示名（自动发现用拓扑 DeviceName）
#       option topo '1'            # 主节点（额外拉拓扑；角色由拓扑自动校正）
#   每轮检查配置 mtime，LuCI 保存后无需重启即生效；未配置密码时守护待机
#   （不退出，配置出现后自动开始）。旧版 JSON /etc/zte-wifi.conf 自动回退兼容。
#
# 协议（ZXSLC WebUI，巡天/问天/晴天系）：
#   1) GET /?_type=loginsceneData&_tag=login_token_json → {logintoken,_sessionToken}
#   2) Password = sha256(密码 + logintoken)（小写 hex）
#   3) POST /?_type=loginData&_tag=login_entry
#      Username=admin&Password=<hash>&action=login&Frm_Logintoken=&captchaCode=&_sessionTOKEN=<_sessionToken>
#      响应 login_need_refresh=true 即成功，Set-Cookie SID
#   4) GET /?_type=vueData&_tag=vue_client_data&_=<ms>
#   5) GET /?_type=vueData&_tag=vue_topo_data&Action=GetALLAP&_=<ms>（主节点，JSON）

import hashlib
import http.cookiejar
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

CONF_UCI = '/etc/config/zte-wifi'
CONF_JSON = '/etc/zte-wifi.conf'  # 旧版 JSON（UCI 无密码时回退）
OUT = '/tmp/zte-wifi.json'
UA = {'User-Agent': 'Mozilla/5.0'}
TIMEOUT = 6
# 实证频段映射(2026-11-29 双机型): SR7115/SR6211/AX5400系 wlan2=2.4G、
# wlan4=5G; SR6211 低配 mesh 主 SSID 走 wlan0=2.4G(海康摄像头/电视类
# 2.4G 设备实挂)。未列出的接口名原样透传, 便于发现新机型时排查。
DEFAULT_BANDS = {'wlan0': '2.4G', 'wlan2': '2.4G', 'wlan4': '5G'}

# v4 自动发现参数
SCAN_PER_CYCLE = 10          # 引导期每轮最多探测候选数
PROBE_TIMEOUT = 2.5          # 敲门超时（秒）
PROBE_TTL = 600              # 候选否定结果缓存（秒），避免反复骚扰非中兴设备
STALE_FAILS = 3              # 连续失败 N 轮且不在拓扑 → 移除
TOPO_RETRY = 300             # 拓扑兜底补拉间隔（秒）
LANINFO_EVERY = 6            # 大包(RSSI/品牌)每 N 轮拉一次; 包体大(0.1-0.4MB), RSSI 变化慢


class Node:
    def __init__(self, ip, name='', topo=False):
        self.ip = ip
        self.base = 'http://' + ip
        self.name = name or ip
        self.topo = topo
        self.cj = http.cookiejar.CookieJar()

    def _op(self):
        return urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cj))

    def get(self, path):
        req = urllib.request.Request(self.base + path, headers=UA)
        with self._op().open(req, timeout=TIMEOUT) as r:
            return r.read().decode('utf-8', 'ignore')

    def post(self, path, data):
        body = '&'.join('%s=%s' % (k, urllib.parse.quote(str(v), safe=''))
                        for k, v in data.items()).encode()
        req = urllib.request.Request(self.base + path, data=body, headers=dict(
            UA, **{'Content-Type': 'application/x-www-form-urlencoded'}))
        with self._op().open(req, timeout=TIMEOUT) as r:
            return r.read().decode('utf-8', 'ignore')

    def login(self, pw):
        t = json.loads(self.get('/?_type=loginsceneData&_tag=login_token_json'))
        h = hashlib.sha256((pw + t.get('logintoken', '')).encode()).hexdigest()
        r = json.loads(self.post('/?_type=loginData&_tag=login_entry', {
            'Username': 'admin', 'Password': h, 'action': 'login',
            'Frm_Logintoken': '', 'captchaCode': '',
            '_sessionTOKEN': t.get('_sessionToken', '')}))
        return r.get('login_need_refresh') is True

    def clients(self):
        ts = int(time.time() * 1000)
        x = self.get('/?_type=vueData&_tag=vue_client_data&_=%d' % ts)
        seg = re.search(r'<OBJ_CLIENTS_ID>(.*?)</OBJ_CLIENTS_ID>', x, re.S)
        out = []
        if not seg:
            return out
        for ins in re.findall(r'<Instance>(.*?)</Instance>', seg.group(1), re.S):
            d = dict(re.findall(r'<ParaName>([^<]+)</ParaName>'
                                r'<ParaValue>([^<]*)</ParaValue>', ins))
            out.append(d)
        return out

    def topology(self):
        ts = int(time.time() * 1000)
        s = self.get('/?_type=vueData&_tag=vue_topo_data&Action=GetALLAP&_=%d' % ts)
        d = json.loads(s)
        return d.get('apData') or {}

    def laninfo(self):
        """大包: OBJ_LAN_INFO_ID 每设备一实例, 含 Rssi/Brand/Model/Mesh 父节点等
        (vue_client_data 没有的字段)。包体大(0.1~0.4MB), 由调用方低频轮询。"""
        x = self.get('/?_type=vueData&_tag=localnet_lan_info_lua')
        seg = re.search(r'<OBJ_LAN_INFO_ID>(.*?)</OBJ_LAN_INFO_ID>', x, re.S)
        out = {}
        if not seg:
            return out
        for ins in re.findall(r'<Instance>(.*?)</Instance>', seg.group(1), re.S):
            d = dict(re.findall(r'<ParaName>([^<]+)</ParaName>'
                                r'<ParaValue>([^<]*)</ParaValue>', ins))
            mac = (d.get('MACAddress') or '').lower()
            if not mac:
                continue
            try:
                rssi = int(float(d.get('Rssi') or 0))
            except ValueError:
                rssi = 0
            out[mac] = {
                'rs': rssi if rssi < 0 else 0,   # 仅取负值, 非法/未知归 0
                'bd': xml_unescape(d.get('Brand') or ''),
                'pd': xml_unescape(d.get('ParentDeviceName') or ''),
            }
        return out


def probe_zxslc(ip):
    """敲门识别：只有 ZXSLC WebUI 会对 login_token_json 返回 JSON。"""
    try:
        req = urllib.request.Request(
            'http://%s/?_type=loginsceneData&_tag=login_token_json' % ip,
            headers=UA)
        with urllib.request.urlopen(req, timeout=PROBE_TIMEOUT) as r:
            return 'logintoken' in r.read().decode('utf-8', 'ignore')
    except Exception:
        return False


def lan_candidates():
    """LAN 候选 IP：内核 ARP 表（已完成解析的）+ dnsmasq 租约。"""
    ips = set()
    try:
        with open('/proc/net/arp') as f:
            for ln in f.read().splitlines()[1:]:
                p = ln.split()
                # flags 0x2 = 完整条目；FAILED/Incomplete 不进候选
                if len(p) >= 4 and p[2] == '0x2':
                    ips.add(p[0])
    except OSError:
        pass
    try:
        with open('/tmp/dhcp.leases') as f:
            for ln in f:
                p = ln.split()
                if len(p) >= 3:
                    ips.add(p[2])
    except OSError:
        pass
    return sorted(ips)


def lan_subnet():
    """路由器 LAN(br-lan) 直连子网 → (网段, 掩码) 整数; 识别失败返回 None。"""
    try:
        with open('/proc/net/route') as f:
            for ln in f.read().splitlines()[1:]:
                p = ln.split()
                if len(p) < 8 or p[0] != 'br-lan':
                    continue
                # /proc/net/route 的字段是小端十六进制
                gw, dest, mask = (
                    int.from_bytes(bytes.fromhex(p[2].zfill(8)), 'little'),
                    int.from_bytes(bytes.fromhex(p[1].zfill(8)), 'little'),
                    int.from_bytes(bytes.fromhex(p[7].zfill(8)), 'little'))
                if gw == 0 and mask and mask != 0xFFFFFFFF:
                    return (dest & mask, mask)
    except OSError:
        pass
    return None


def in_lan(ip):
    """IP 是否在路由器 LAN 网段内（识别不了时放行，不误杀）。"""
    sub = lan_subnet()
    if not sub:
        return True
    try:
        v = int.from_bytes(socket.inet_aton(ip), 'big')
    except (OSError, ValueError):
        return False
    return (v & sub[1]) == sub[0]


def parse_topology_nodes(ap):
    """apData → {ip: {'name': 显示名, 'main': 是否主节点}}"""
    out = {}
    for k, v in (ap or {}).items():
        if k == 'MGET_INST_NUM' or not isinstance(v, dict):
            continue
        ip = v.get('IpAddr', '')
        if ip and in_lan(ip):
            out[ip] = {
                'name': (xml_unescape(v.get('DeviceName')
                                      or v.get('ModelName', '')) or ip),
                'main': v.get('role') == 'controller',
            }
    return out


def uci_safe(s):
    return (s or '').replace("'", '').replace('"', '').replace('\n', ' ').strip()


def save_nodes_uci(nodes):
    """只重写 node 段；main 段及注释原样保留（原子替换）。"""
    try:
        head = []
        with open(CONF_UCI) as f:
            for ln in f:
                if re.match(r'^\s*config\s+node', ln):
                    break
                head.append(ln)
        if not head:
            head = ["config main 'main'\n"]
    except OSError:
        head = ["config main 'main'\n"]
    body = ['\n']
    for nd in nodes:
        body.append('config node\n')
        body.append("\toption ip '%s'\n" % nd.ip)
        name = uci_safe(nd.name)
        if name and name != nd.ip:
            body.append("\toption name '%s'\n" % name)
        if nd.topo:
            body.append("\toption topo '1'\n")
        body.append('\n')
    tmp = CONF_UCI + '.tmp'
    with open(tmp, 'w') as f:
        f.writelines(head + body)
    os.replace(tmp, CONF_UCI)


def xml_unescape(s):
    return (s.replace('&#32;', ' ').replace('&amp;', '&')
             .replace('&quot;', '"').replace('&lt;', '<').replace('&gt;', '>'))


def uci_unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in ('"', "'"):
        v = v[1:-1]
    return (v.replace("\\'", "'").replace('\\"', '"')
              .replace('\\\\', '\\'))


def load_conf():
    """读 UCI 配置；无密码时回退旧版 JSON。返回 dict 或 None。"""
    pw = ''
    interval = 30
    enabled = True
    autodiscover = True
    scan = True
    nodes = []
    try:
        cur = None
        with open(CONF_UCI) as f:
            for line in f:
                line = line.strip()
                m = re.match(r"^config\s+(\S+)", line)
                if m:
                    if cur and cur.get('ip'):
                        nodes.append(cur)
                    cur = {'type': m.group(1)}
                    continue
                if cur is None:
                    continue
                m = re.match(r"^option\s+(\S+)\s+(.+)$", line)
                if not m:
                    continue
                k, v = m.group(1), uci_unquote(m.group(2))
                if cur.get('type') == 'main':
                    if k == 'password':
                        pw = v
                    elif k == 'interval':
                        try:
                            interval = max(10, int(v))
                        except ValueError:
                            pass
                    elif k == 'enabled':
                        enabled = v not in ('0', 'off', 'false', 'no')
                    elif k == 'autodiscover':
                        autodiscover = v not in ('0', 'off', 'false', 'no')
                    elif k == 'scan':
                        scan = v not in ('0', 'off', 'false', 'no')
                elif cur.get('type') == 'node':
                    if k == 'ip':
                        cur['ip'] = v
                    elif k == 'name':
                        cur['name'] = v
                    elif k == 'topo':
                        cur['topo'] = v in ('1', 'true', 'on', 'yes')
        if cur and cur.get('ip'):
            nodes.append(cur)
    except OSError:
        pass

    if pw:
        return {
        'enabled': enabled,'password': pw, 'interval': interval,
                'autodiscover': autodiscover, 'scan': scan,
                'nodes': [Node(n['ip'], n.get('name', ''), n.get('topo', False))
                          for n in nodes if n.get('ip')]}

    # 回退：旧版 JSON（迁移前）
    try:
        with open(CONF_JSON) as f:
            j = json.load(f)
        return {'password': j.get('password', ''),
                'interval': max(10, int(j.get('interval', 30))),
                'autodiscover': True, 'scan': True,
                'nodes': [Node(n['ip'], n.get('name', ''), n.get('topo', False))
                          for n in j.get('nodes', []) if n.get('ip')]}
    except (OSError, ValueError, KeyError, TypeError):
        return None


RATE_MULT = {'bps': 1, 'Kbps': 1e3, 'Mbps': 1e6, 'Gbps': 1e9}


def parse_rate(s):
    """'123.4Kbps'/'0bps' -> bps 整数。"""
    m = re.match(r'^([\d.]+)\s*(bps|Kbps|Mbps|Gbps)$', (s or '').strip())
    if m:
        return int(float(m.group(1)) * RATE_MULT.get(m.group(2), 1))
    return parse_num(s) or 0


def parse_num(s):
    try:
        return int(float(s))
    except Exception:
        return None


def collect(conf, cycle=0, lan_cache=None, topo_fallback_ts=[0]):
    """跑一轮采集，返回 (cur, ok_any, ap, ok_map)。"""
    cur = {'ts': int(time.time()), 'c': {}, 'n': {}}
    ok_any = False
    ap = {}
    ok_map = {}
    if lan_cache is None:
        lan_cache = {}
    want_lan = (cycle % LANINFO_EVERY == 0)
    for nd in conf['nodes']:
        try:
            if not nd.login(conf['password']):
                continue
            ok_any = True
            ok_map[nd.ip] = True
            if want_lan or nd.ip not in lan_cache:
                li = nd.laninfo()
                if li:
                    lan_cache[nd.ip] = li
            for d in nd.clients():
                ip = d.get('IPAddress', '')
                ifc = d.get('Interface', '')
                if ip and ifc.startswith('wlan'):
                    cur['c'][ip] = {
                        'b': DEFAULT_BANDS.get(ifc, ifc),
                        'n': nd.name,
                        'm': (xml_unescape(d.get('AliasName', ''))
                              or xml_unescape(d.get('HostName', '')) or ''),
                        'mac': d.get('MACAddress', ''),
                        'ur': parse_rate(d.get('UpRate')),
                        'dr': parse_rate(d.get('DownRate')),
                        'ut': parse_num(d.get('UpThroughput')),
                        'dt': parse_num(d.get('DownThroughput')),
                        'on': parse_num(d.get('OnlineDuration')),
                        'lc': xml_unescape(d.get('LastConnection', '')),
                    }
                    li = (lan_cache.get(nd.ip) or {}).get(
                        d.get('MACAddress', '').lower())
                    if li:
                        cur['c'][ip].update(li)  # rs/bd/pd
            if nd.topo:
                t = nd.topology()
                if t:
                    ap.update(t)
        except Exception:
            pass  # 单节点失败不影响其他节点；保留旧数据

    # v4 韧性：拓扑源全失败 → 每 TOPO_RETRY 秒从任一在线节点补拉一次
    if not ap and ok_map and time.time() - topo_fallback_ts[0] >= TOPO_RETRY:
        topo_fallback_ts[0] = time.time()
        for nd in conf['nodes']:
            if ok_map.get(nd.ip):
                try:
                    t = nd.topology()
                    if t:
                        ap = t
                        break
                except Exception:
                    pass

    if ap:
        for k, v in ap.items():
            if k == 'MGET_INST_NUM':
                continue
            ip = v.get('IpAddr', '')
            if ip:
                cur['n'][ip] = {
                    'r': '主' if v.get('role') == 'controller' else '子',
                    'm': xml_unescape(v.get('DeviceName')
                                      or v.get('ModelName', '')),
                    'md': v.get('ModelName', ''),
                    'sv': v.get('SoftwareVer', ''),
                    'at': v.get('AccessType', ''),
                    'ls': v.get('LinkSpeed', ''),
                    'ms': v.get('MeshStatus', '')}
    return cur, ok_any, ap, ok_map


def sync_nodes(conf, ap, fails):
    """拓扑 → 节点表同步。返回是否变化（调用方负责落盘）。"""
    disc = parse_topology_nodes(ap)
    if not disc:
        return False
    changed = False
    byip = {nd.ip: nd for nd in conf['nodes']}
    # 新节点加入（名字用拓扑 DeviceName）
    for ip, info in disc.items():
        if ip not in byip:
            conf['nodes'].append(Node(ip, info['name'], info['main']))
            changed = True
    # 已知节点角色校正
    for nd in conf['nodes']:
        info = disc.get(nd.ip)
        if info and bool(nd.topo) != info['main']:
            nd.topo = info['main']
            changed = True
    # 失联清理：连续 STALE_FAILS 轮失败 且 拓扑中不存在
    # 网段清理：非路由器 LAN 网段的节点直接丢弃（如光猫管理 IP）
    keep = []
    dropped = []
    for nd in conf['nodes']:
        if not in_lan(nd.ip):
            changed = True
            dropped.append('%s(%s)' % (nd.ip, nd.name))
            continue
        if fails.get(nd.ip, 0) >= STALE_FAILS and nd.ip not in disc:
            changed = True
            continue
        keep.append(nd)
    if dropped:
        _log('丢弃非 LAN 网段节点: %s' % ', '.join(dropped))
    conf['nodes'] = keep
    return changed


def bootstrap_scan(conf, probed):
    """零配置引导：敲门候选 → 登录 → 拓扑一次性拿全 mesh。"""
    now = time.time()
    cands = [ip for ip in lan_candidates()
             if in_lan(ip) and now - probed.get(ip, 0) >= PROBE_TTL]
    found = []
    ap = {}
    for ip in cands[:SCAN_PER_CYCLE]:
        probed[ip] = now
        if not probe_zxslc(ip):
            continue
        n = Node(ip)
        try:
            if not n.login(conf['password']):
                continue  # 中兴设备但密码不符（非自家设备），跳过
            try:
                t = n.topology()
            except Exception:
                t = {}
            if t:
                ap = t
                break
            found.append(n)  # 子节点：先记下，等拓扑校正
        except Exception:
            pass
    if ap:
        disc = parse_topology_nodes(ap)
        conf['nodes'] = [Node(ip, i['name'], i['main'])
                         for ip, i in disc.items()]
        save_nodes_uci(conf['nodes'])
        _log('自动发现 %d 个 mesh 节点: %s' % (
            len(conf['nodes']),
            ', '.join('%s(%s)' % (nd.name, '主' if nd.topo else '子')
                      for nd in conf['nodes'])))
    elif found:
        found[0].topo = True  # 暂作拓扑源，角色由后续拓扑校正
        conf['nodes'] = found
        save_nodes_uci(found)
        _log('自动发现 %d 个节点（单点模式，待拓扑校正）: %s' % (
            len(found), ', '.join(nd.ip for nd in found)))


def _log(msg):
    sys.stderr.write('zte-wifi: %s\n' % msg)
    sys.stderr.flush()


def main():
    once = '--once' in sys.argv
    cycle = 0
    lan_cache = {}
    last = {'ts': 0, 'c': {}, 'n': {}}
    conf_mtime = object()  # 强制首轮加载
    conf = None
    warned = False
    fails = {}     # ip → 连续失败轮数
    probed = {}    # ip → 上次敲门时间（否定缓存）
    while True:
        try:
            mt = os.stat(CONF_UCI).st_mtime
        except OSError:
            mt = None
        if mt != conf_mtime:
            conf = load_conf()
            conf_mtime = mt
            warned = False

        if conf and not conf.get('enabled', True):
            if not warned:
                _log('总开关关闭（LuCI → 系统 → ZTE Mesh 无线），待机中')
                warned = True
        elif conf and conf['password'] and conf['nodes']:
            cur, ok_any, ap, ok_map = collect(conf, cycle, lan_cache)
            for nd in conf['nodes']:
                if ok_map.get(nd.ip):
                    fails[nd.ip] = 0
                else:
                    fails[nd.ip] = fails.get(nd.ip, 0) + 1
            if ok_any or not last.get('ts'):
                last = cur
            else:
                last['ts'] = cur['ts']  # 全失败：保旧数据只推进时间戳
            tmp = OUT + '.tmp'
            with open(tmp, 'w') as f:
                json.dump(last, f, ensure_ascii=False, separators=(',', ':'))
            os.chmod(tmp, 0o644)
            os.replace(tmp, OUT)
            # v4 拓扑反哺
            if conf.get('autodiscover', True) and ap:
                if sync_nodes(conf, ap, fails):
                    save_nodes_uci(conf['nodes'])
                    _log('节点表已同步（自动发现）: %s' % ', '.join(
                        '%s(%s)' % (nd.name, '主' if nd.topo else '子')
                        for nd in conf['nodes']))
        elif (conf and conf['password'] and not conf['nodes']
              and conf.get('scan', True)):
            # v4 零配置引导
            bootstrap_scan(conf, probed)
            if once:
                return 0 if conf['nodes'] else 1
        elif not warned:
            _log('未配置密码（LuCI → 系统 → ZTE Mesh 无线），待机中'
                 if not conf else '未配置密码/节点，待机中')
            warned = True

        if once:
            return 0 if (conf and conf['password']) else 1
        cycle += 1
        time.sleep(conf['interval'] if conf else 30)
    return 0





# ═════════════════════════════════════════════════════════════════════
# v5 无线参数下发（2026-12-03）— 从主节点官方 WebUI JS 逆向
#
# 写链路（全部已在子节点 netwlanscan_data 上实测验证）：
#   登录(login_entry 带 _sessionTOKEN) → GET 页面取 x_xsrf_token 响应头
#   → POST 表单 + _sessionTOKEN=<最新token> → 每个响应头刷新 token
#
# 三个写端点（均来自官方 app.js/chunks，绝不发明新 tag）：
#   1) vueData &_tag=wiazrdAuthor_data   SSID/密码  (Wizard_Apply=ApplyALL)
#      主节点加 ACTION_MESHTYPE=ApplyToMesh → 全 mesh 同步
#   2) vueData &_tag=wlanConfig_data     信道/频宽/射频 (IF_ACTION=Apply,
#      _InstID=DEV.WIFI.RD1/RD2, BandWidth="40MHz" 等字符串)
#   3) vueData &_tag=vuecfg_data         GetPassword 动作读回当前密码
#      (后端用 会话token 的 AES 加密回传, 可解密验证)
#
# 密码编码（encodePara/encodeKey, 与前端 CryptoJS 完全一致）：
#   l,r = 各 16 位随机数字串
#   WPAPSK = AES-256-CBC(明文, key=SHA256(l), iv=SHA256(r)前16字节, ZeroPadding) b64
#   encode = RSA-PKCS1v1.5("l+r", 内置公钥) b64   ← 后端私钥解出 l,r 再解 AES
# ═════════════════════════════════════════════════════════════════════

import base64
import socket

ZTE_RSA_PUB = (
    '-----BEGIN PUBLIC KEY-----\n'
    'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAodPTerkUVCYmv28SOfRV\n'
    '7UKHVujx/HjCUTAWy9l0L5H0JV0LfDudTdMNPEKloZsNam3YrtEnq6jqMLJV4ASb\n'
    '1d6axmIgJ636wyTUS99gj4BKs6bQSTUSE8h/QkUYv4gEIt3saMS0pZpd90y6+B/9\n'
    'hZxZE/RKU8e+zgRqp1/762TB7vcjtjOwXRDEL0w71Jk9i8VUQ59MR1Uj5E8X3WIc\n'
    'fYSK5RWBkMhfaTRM6ozS9Bqhi40xlSOb3GBxCmliCifOJNLoO9kFoWgAIw5hkSIb\n'
    'GH+4Csop9Uy8VvmmB+B3ubFLN35qIa5OG5+SDXn4L7FeAA5lRiGxRi8tsWrtew8w\n'
    'nwIDAQAB\n'
    '-----END PUBLIC KEY-----'
)


def _aes_tables():
    log = [0] * 256
    alog = [0] * 256
    x = 1
    for i in range(255):
        alog[i] = x
        log[x] = i
        x = (x << 1) ^ x          # 生成元必须是 3(2 在 0x11b 下阶只有 51)
        if x & 0x100:
            x ^= 0x11b
    sbox = [0] * 256
    isbox = [0] * 256
    for i in range(256):
        inv = alog[(255 - log[i]) % 255] if i else 0
        s = r = inv
        for _ in range(4):
            s = ((s << 1) | (s >> 7)) & 0xff
            r ^= s
        sbox[i] = r ^ 0x63
    for i in range(256):
        isbox[sbox[i]] = i

    def mul(a, b):
        if a == 0 or b == 0:
            return 0
        return alog[(log[a] + log[b]) % 255]
    return sbox, isbox, mul


_SBOX, _ISBOX, _MUL = _aes_tables()


def _key_expand(key):
    words = [list(key[4 * i:4 * i + 4]) for i in range(8)]
    rcon = 1
    for i in range(8, 60):
        t = list(words[i - 1])
        if i % 8 == 0:
            t = t[1:] + t[:1]
            t = [_SBOX[b] for b in t]
            t[0] ^= rcon
            rcon = _MUL(rcon, 2)
        elif i % 8 == 4:
            t = [_SBOX[b] for b in t]
        words.append([a ^ b for a, b in zip(words[i - 8], t)])
    return words


def _rk(words, rnd):
    """第 rnd 轮 16 字节轮密钥(展平)"""
    return [b for w in words[4 * rnd:4 * rnd + 4] for b in w]


def _shift_rows(s, inv=False):
    ns = list(s)
    for c in range(4):
        for r in range(4):
            src = ((c - r) % 4) if inv else ((c + r) % 4)
            ns[4 * c + r] = s[4 * src + r]
    return ns


def _aes_enc_block(blk, words):
    s = [a ^ b for a, b in zip(blk, _rk(words, 0))]
    for rnd in range(1, 15):
        s = [_SBOX[b] for b in s]
        s = _shift_rows(s)
        if rnd != 14:
            for c in range(4):
                a = s[4 * c:4 * c + 4]
                s[4 * c] = _MUL(a[0], 2) ^ _MUL(a[1], 3) ^ a[2] ^ a[3]
                s[4 * c + 1] = a[0] ^ _MUL(a[1], 2) ^ _MUL(a[2], 3) ^ a[3]
                s[4 * c + 2] = a[0] ^ a[1] ^ _MUL(a[2], 2) ^ _MUL(a[3], 3)
                s[4 * c + 3] = _MUL(a[0], 3) ^ a[1] ^ a[2] ^ _MUL(a[3], 2)
        s = [a ^ b for a, b in zip(s, _rk(words, rnd))]
    return s


def _aes_dec_block(blk, words):
    s = [a ^ b for a, b in zip(blk, _rk(words, 14))]
    for rnd in range(13, -1, -1):
        s = _shift_rows(s, inv=True)
        s = [_ISBOX[b] for b in s]
        s = [a ^ b for a, b in zip(s, _rk(words, rnd))]
        if rnd:
            for c in range(4):
                a = s[4 * c:4 * c + 4]
                s[4 * c] = _MUL(a[0], 14) ^ _MUL(a[1], 11) ^ _MUL(a[2], 13) ^ _MUL(a[3], 9)
                s[4 * c + 1] = _MUL(a[0], 9) ^ _MUL(a[1], 14) ^ _MUL(a[2], 11) ^ _MUL(a[3], 13)
                s[4 * c + 2] = _MUL(a[0], 13) ^ _MUL(a[1], 9) ^ _MUL(a[2], 14) ^ _MUL(a[3], 11)
                s[4 * c + 3] = _MUL(a[0], 11) ^ _MUL(a[1], 13) ^ _MUL(a[2], 9) ^ _MUL(a[3], 14)
    return s


def aes_cbc_encrypt(data, key, iv):
    words = _key_expand(key)
    if len(data) % 16:
        data += b'\x00' * (16 - len(data) % 16)   # ZeroPadding(与 CryptoJS 一致)
    out = b''
    prev = iv
    for i in range(0, len(data), 16):
        blk = [a ^ b for a, b in zip(data[i:i + 16], prev)]
        cb = _aes_enc_block(blk, words)
        prev = bytes(cb)
        out += prev
    return out


def aes_cbc_decrypt(data, key, iv):
    words = _key_expand(key)
    out = b''
    prev = iv
    for i in range(0, len(data), 16):
        pb = _aes_dec_block(list(data[i:i + 16]), words)
        out += bytes(a ^ b for a, b in zip(pb, prev))
        prev = data[i:i + 16]
    return out


def _rsa_pub_der(pem):
    body = ''.join(ln for ln in pem.strip().splitlines()
                   if '-----' not in ln)
    der = base64.b64decode(body)

    def tlv(d, i):
        tag = d[i]
        ln = d[i + 1]
        i += 2
        if ln & 0x80:
            nb = ln & 0x7f
            ln = int.from_bytes(d[i:i + nb], 'big')
            i += nb
        return tag, d[i:i + ln], i + ln
    _, body, _ = tlv(der, 0)
    _, _, i = tlv(body, 0)
    _, bits, _ = tlv(body, i)
    assert bits[0] == 0
    _, keyseq, _ = tlv(bits[1:], 0)
    _, n, i2 = tlv(keyseq, 0)
    _, e, _ = tlv(keyseq, i2)
    return int.from_bytes(n.lstrip(b'\x00'), 'big'), \
        int.from_bytes(e.lstrip(b'\x00'), 'big')


_RSA_N, _RSA_E = _rsa_pub_der(ZTE_RSA_PUB)


def rsa_encrypt(msg):
    """RSAES-PKCS1-v1_5 (jsencrypt 同款) → base64"""
    k = (_RSA_N.bit_length() + 7) // 8
    msg = msg.encode() if isinstance(msg, str) else msg
    ps = bytes(os.urandom(k - 3 - len(msg)))
    ps = bytes(b or 1 for b in ps)          # 非零字节
    em = b'\x00\x02' + ps + b'\x00' + msg
    c = pow(int.from_bytes(em, 'big'), _RSA_E, _RSA_N)
    return base64.b64encode(c.to_bytes(k, 'big')).decode()


def encode_para(text, l16, r16):
    """前端 encodePara: AES-256-CBC, key=SHA256(l), iv=SHA256(r)前16字节"""
    key = hashlib.sha256(l16.encode()).digest()
    iv = hashlib.sha256(r16.encode()).digest()[:16]
    return base64.b64encode(
        aes_cbc_encrypt(text.encode(), key, iv)).decode()


def decode_para(cipher_b64, l16, r16):
    key = hashlib.sha256(l16.encode()).digest()
    iv = hashlib.sha256(r16.encode()).digest()[:16]
    pt = aes_cbc_decrypt(base64.b64decode(cipher_b64), key, iv)
    return pt.rstrip(b'\x00').decode('utf-8', 'ignore')


def encode_key(l16, r16):
    """前端 encodeKey: RSA(l+r) → 后端解出 AES 密钥材料"""
    return rsa_encrypt('%s+%s' % (l16, r16))


def rand_num(n=16):
    return ''.join(str(os.urandom(1)[0] % 10) for _ in range(n))


class SetClient(object):
    """写链路客户端: 登录 → 令牌链(header x_xsrf_token) → 表单POST"""

    def __init__(self, ip, password):
        self.ip = ip
        self.base = 'http://' + ip
        self.password = password
        self.cj = http.cookiejar.CookieJar()
        self.token = ''

    def _op(self):
        return urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cj))

    def _req(self, path, data=None, _retry=True):
        req = urllib.request.Request(self.base + path, data=data,
                                     headers=dict(
                                         UA,
                                         **({'Content-Type':
                                             'application/x-www-form-urlencoded'}
                                            if data else {})))
        with self._op().open(req, timeout=15) as r:
            tk = None
            for k, v in r.headers.items():
                if k.lower().replace('-', '_') == 'x_xsrf_token':
                    tk = v
                    break
            if tk:
                self.token = tk
            out = r.read().decode('utf-8', 'ignore')
        # 会话被挤占(守护采集同时登录该节点)时节点回登录页 HTML
        # (注意: 正常 XML 响应体里也含 logintoken 字段, 不能作为判据!
        #          只认登录页特征: 开头是 <!DOCTYPE html>)
        if _retry and out[:400].lower().startswith('<!doctype html'):
            self.login()
            return self._req(path, data, _retry=False)
        return out

    def login(self):
        t = json.loads(self._req(
            '/?_type=loginsceneData&_tag=login_token_json', _retry=False))
        self.token = t.get('_sessionToken', '')
        h = hashlib.sha256((self.password + t.get('logintoken', '')).encode()
                           ).hexdigest()
        body = '&'.join('%s=%s' % (k, urllib.parse.quote(str(v), safe=''))
                        for k, v in {'Username': 'admin', 'Password': h,
                                     'action': 'login', 'Frm_Logintoken': '',
                                     'captchaCode': ''}.items())
        body += '&_sessionTOKEN=' + self.token
        for attempt in range(3):
            r = json.loads(self._req('/?_type=loginData&_tag=login_entry',
                                      body.encode(), _retry=False))
            if r.get('login_need_refresh') is True:
                return True
            if attempt < 2:
                # logintoken 被并发登录(守护采集)刷新导致哈希失效, 退避重试
                time.sleep(0.6)
                t = json.loads(self._req(
                    '/?_type=loginsceneData&_tag=login_token_json',
                    _retry=False))
                self.token = t.get('_sessionToken', '')
                h = hashlib.sha256(
                    (self.password + t.get('logintoken', '')).encode()).hexdigest()
                body = ''.join(
                    '%s=%s&' % (k, urllib.parse.quote(str(v), safe=''))
                    for k, v in {
                        'Username': 'admin', 'Password': h, 'action': 'login',
                        'Frm_Logintoken': '', 'captchaCode': ''}.items()
                ) + '_sessionTOKEN=' + self.token
        raise RuntimeError('登录失败: %s' % str(r)[:120])

    def get_obj(self, tag, vtype='vueData'):
        """GET 并解析全部 Instance → {OBJ名: [ {字段:值}, ... ]}"""
        x = self._req('/?_type=%s&_tag=%s&_=%d' % (vtype, tag,
                                                   int(time.time() * 1000)))
        out = {}
        for sec in re.findall(r'<(OBJ_[A-Z0-9_]+)>(.*?)</\1>', x, re.S):
            name, body = sec
            lst = []
            for ins in re.findall(r'<Instance>(.*?)</Instance>', body, re.S):
                lst.append(dict(re.findall(
                    r'<ParaName>([^<]+)</ParaName>'
                    r'<ParaValue>([^<]*)</ParaValue>', ins)))
            out[name] = lst
        if not out and 'IF_ERRORID' in x and '>0<' not in x[:200]:
            raise RuntimeError('GET %s 失败: %s' % (tag, x[:150]))
        return out

    def post_write(self, tag, payload, vtype='vueData'):
        """写请求: 表单编码 + 末尾追加 _sessionTOKEN(与前端拦截器一致)"""
        items = list(payload.items())
        items.append(('_sessionTOKEN', self.token))
        body = '&'.join('%s=%s' % (k, urllib.parse.quote(str(v), safe=''))
                        for k, v in items).encode()
        return self._req('/?_type=%s&_tag=%s&_=%d'
                         % (vtype, tag, int(time.time() * 1000)), body)

    @staticmethod
    def _err(x):
        m = re.search(r'<IF_ERRORID>(-?\d+)</IF_ERRORID>', x)
        s = re.search(r'<IF_ERRORSTR>([^<]*)</IF_ERRORSTR>', x)
        e = re.search(r'<IF_ERRORPARAM>([^<]*)</IF_ERRORPARAM>', x)
        if m and m.group(1) == '0':
            return None
        try:
            j = json.loads(x)
            if str(j.get('errPara', '')) == 'SUCC':
                return None
            return j.get('errMsg') or str(j)[:150]
        except Exception:
            pass
        return (s.group(1) if s else '?') + '/' + \
               (e.group(1) if e else '?') + (('/id=%s' % m.group(1)) if m else '')

    # ---- 对象读取 ----

    def read_wifi(self):
        """读 AP/PSK/射频 全量对象, 归一化为带宽序"""
        aps = self.get_obj('wifiAP_data')
        rd = self.get_obj('wlanConfig_data')
        ap_list = aps.get('OBJ_WLANAP_ID', [])
        psk_list = aps.get('OBJ_WLANPSK_ID', [])
        rd_list = rd.get('OBJ_WLANSETTING_ID', [])
        dual = '1'
        for d in aps.get('OBJ_DUALBANDSYNC_ID', []):
            dual = d.get('DualBandSync', '1')
        mode = 'Master'
        for g in aps.get('OBJ_GLOBAL_ENV', []):
            mode = g.get('Mode', '') or 'Master'
            mesh = g.get('MeshEnable', '1')
        rd24 = rd5 = None
        for r in rd_list:
            if r.get('Band') == '2.4GHz' and rd24 is None:
                rd24 = r
            elif r.get('Band') == '5GHz' and rd5 is None:
                rd5 = r
        channels = {'2.4GHz': {}, '5GHz': {}}
        for c in rd.get('OBJ_CHANNEL_ID', []):
            b = c.get('Band', '')
            if b in channels:
                lst = [x.strip() for x in (c.get('ChannelList') or
                                           '').split(',') if x.strip()]
                if lst:
                    channels[b][c.get('BandWidth', '')] = lst
        ap24 = ap5 = None
        psk24 = psk5 = ''
        for a in ap_list:
            view = a.get('WLANViewName', '')
            if view == (rd24 or {}).get('_InstID', 'DEV.WIFI.RD1') and ap24 is None:
                ap24 = a
            elif view == (rd5 or {}).get('_InstID', 'DEV.WIFI.RD2') and ap5 is None:
                ap5 = a
        # PSK 实例与 AP 一一对应(顺序): 第一个=2.4G, 第二个=5G
        if len(psk_list) >= 2:
            psk24, psk5 = psk_list[0].get('_InstID_PSK', ''), \
                psk_list[1].get('_InstID_PSK', '')
        mlo = None
        for mm in aps.get('OBJ_MLO_ID', []):
            if 'MLOEnable' in mm:
                mlo = mm.get('MLOEnable', '0')
        return {'ap24': ap24 or {}, 'ap5': ap5 or {},
                'psk24': psk24, 'psk5': psk5,
                'rd24': rd24 or {}, 'rd5': rd5 or {},
                'dual': dual, 'mode': mode,
                'mesh': '1' if mode == 'Master' else '0',
                'channels': channels, 'mlo': mlo}

    def get_password(self, psk_inst):
        """GetPassword: 读回当前密码(后端用本次会话token加密, 解密验证)"""
        tok = self.token
        payload = {'IF_ACTION': 'GetPassword',
                   'ACTION_TYPE': 'wlanPassword',
                   '_InstID_PASS': psk_inst, 'PASSTYPE': 'PSK'}
        x = self.post_write('vuecfg_data', payload)
        err = self._err(x)
        if err:
            return None
        m = re.search(r'<ParaName>KeyPassphrase</ParaName>'
                      r'<ParaValue>([^<]+)</ParaValue>', x)
        if not m:
            return None
        blob = m.group(1)
        try:
            return decode_para(blob, tok, tok[::-1])
        except Exception:
            return None

    # ---- 下发 ----

    def build_ssid_payload(self, cur, ssid2=None, key2=None, ssid5=None,
                           key5=None, mesh_sync=False, dual_sync=None):
        """真实 Wi-Fi 设置页保存载荷(官方 wifi_advancedssid_data)。
        实测(浏览器抓包)关键规则:
          · DualBandSync=1(双频合一): 主字段【无 1/5 后缀】, 只发 2.4G 一组
            (ESSID/Enable/_InstID/KeyPassphrase/...), 功率/频段字段带 1/5
          · DualBandSync=0(双频分离): 主字段带 1/5 后缀, 两组各一份
          · RadioStatus1/5 必带; encode=encodeKey(l,r) 与 KeyPassphrase 配对"""
        l16, r16 = rand_num(), rand_num()
        pwd2 = key2 if key2 is not None else \
            (self.get_password(cur['psk24']) or '')
        pwd5 = key5 if key5 is not None else \
            (self.get_password(cur['psk5']) or '')
        changed = False
        ap24, ap5 = cur['ap24'], cur['ap5']
        rd24, rd5 = cur['rd24'], cur['rd5']
        essid1 = ssid2 if ssid2 is not None else ap24.get('ESSID', '')
        essid5 = ssid5 if ssid5 is not None else ap5.get('ESSID', '')
        dual = cur['dual'] if dual_sync is None else str(dual_sync)
        pwd = None
        if dual == '1':
            # 双频合一: 名称/密码联动, 主字段用 2.4G 的值
            if ssid2 is not None or ssid5 is not None:
                essid1 = essid5 = (ssid2 if ssid2 is not None
                                   else (ssid5 if ssid5 is not None
                                         else essid1))
            if key2 is not None or key5 is not None:
                pwd2 = pwd5 = (key2 if key2 is not None
                               else (key5 if key5 is not None else pwd2))
            pwd = pwd2
        else:
            if pwd2:
                pwd = pwd2  # encode 字段只需一个密钥对(与官方一致, 取 2.4G)

        p = {'IF_ACTION': 'Apply', 'DualBandSync': dual}

        def main_fields(ap, essid, kp, n, suff):
            d = {
                'Enable' + suff: ap.get('Enable', '1'),
                'ESSID' + suff: essid,
                '_InstID' + suff: ap.get('_InstID', ''),
                '_WLANCONIG' + suff: 'Y',
                '_WEPCONIG' + suff: 'N',
                '_PSKCONIG' + suff: 'Y',
                'KeyPassphrase' + suff: kp,
                'WEPKey' + suff: kp,
                # 双频分离: 2.4G 块 suff='1' 必须指回 psk24, 否则固件会把
                # 2.4G 的 KeyPassphrase 写进 5G 的密码实例（实测密码错乱根因）
                '_InstID_PSK' + suff: (cur['psk5'] if suff == '5'
                                        else cur['psk24']),
                'BeaconType' + suff: ap.get('BeaconType', ''),
                'WEPAuthMode' + suff: ap.get('WEPAuthMode', 'SharedAuthentication'),
                'WEPEncryptionLevel' + suff: ap.get('WEPEncryptionLevel', '40-bit'),
                'WEPKeyIndex' + suff: ap.get('WEPKeyIndex', '1'),
                'WPAAuthMode' + suff: ap.get('WPAAuthMode', ''),
                'WPAEncryptType' + suff: ap.get('WPAEncryptType', ''),
                '11iAuthMode' + suff: ap.get('11iAuthMode', ''),
                '11iEncryptType' + suff: ap.get('11iEncryptType', ''),
                'ESSIDHideEnable' + suff: ap.get('ESSIDHideEnable', '0'),
                'WEPEncryptionLevel_Bit' + suff: ap.get('WEPEncryptionLevel', '40-bit'),
            }
            return d

        if dual == '1':
            kp = encode_para(pwd, l16, r16) if pwd else ''
            p.update(main_fields(ap24, essid1, kp, 1, ''))
            if (key2 is not None and key2 != pwd5) or pwd:
                changed = True
        else:
            kp2 = encode_para(pwd2, l16, r16) if pwd2 else ''
            kp5 = encode_para(pwd5, l16, r16) if pwd5 else ''
            p.update(main_fields(ap24, essid1, kp2, 1, '1'))
            p.update(main_fields(ap5, essid5, kp5, 5, '5'))
            # pwd2/pwd5 在开头已被覆盖为本次输入, 与其比较恒 False 会导致
            # encode 永远缺失（双频合一分支有 or pwd 兜底, 分离分支没有）。
            # 载荷中只要有任一加密口令, 就必须带 encode 密钥对。
            if kp2 or kp5:
                changed = True

        p.update({
            'PowerEnhance1': rd24.get('PowerEnhance', '1'),
            'TxPower1': rd24.get('TxPower', '100%'),
            'PowerEnhance5': rd5.get('PowerEnhance', '1'),
            'TxPower5': rd5.get('TxPower', '100%'),
            'Band1': rd24.get('Band', '2.4GHz'),
            'Band5': rd5.get('Band', '5GHz'),
            '_InstID_Frq1': rd24.get('_InstID', 'DEV.WIFI.RD1'),
            '_InstID_Frq5': rd5.get('_InstID', 'DEV.WIFI.RD2'),
            'RadioStatus1': rd24.get('RadioStatus', '1'),
            'RadioStatus5': rd5.get('RadioStatus', '1'),
        })
        if cur.get('mlo') is not None:
            p['MLOEnable'] = cur['mlo']
        if changed:
            p['encode'] = encode_key(l16, r16)
        return p, {'pwd2': pwd2, 'pwd5': pwd5, 'changed': changed}

    def build_radio_payload(self, cur, band, channel=None, bw=None):
        """构建射频载荷: channel 'auto'/数字, bw '20'/'40'/'80'/'160'"""
        rd = cur['rd24'] if band == '2g' else cur['rd5']
        auto = (str(channel).lower() == 'auto')
        p = {
            'IF_ACTION': 'Apply',
            '_InstID': rd.get('_InstID', ''),
            'Band': rd.get('Band', ''),
            'Channel': 'NULL' if auto else str(channel),
            'AutoChannelEnabled': '1' if auto else '0',
            'Standard': rd.get('Standard', ''),
            'PowerEnhance': rd.get('PowerEnhance', '1'),
            'TxPower': rd.get('TxPower', '100%'),
            'WlanRate': '0' if rd.get('PowerEnhance') == '1' else
                       ('1' if rd.get('TxPower') == '100%' else '2'),
            'RadioStatus': rd.get('RadioStatus', '1'),
        }
        if bw:
            p['BandWidth'] = '%sMHz' % bw
        elif rd.get('BandWidth') and rd.get('Standard', '') != 'b,g':
            p['BandWidth'] = rd.get('BandWidth')
        return p

    def verify(self, expect):
        """下发后回读验证"""
        cur = self.read_wifi()
        res = {}
        if 'ssid2' in expect:
            res['ssid2'] = (cur['ap24'].get('ESSID') == expect['ssid2'],
                            cur['ap24'].get('ESSID'))
            res['ssid5'] = (cur['ap5'].get('ESSID') == expect['ssid5'],
                            cur['ap5'].get('ESSID'))
        if 'channel2' in expect:
            rd = cur['rd24']
            ok = (rd.get('Channel') == expect['channel2'] or
                  (expect['channel2'] == 'auto' and
                   rd.get('AutoChannelEnabled') == '1'))
            res['channel2'] = (ok, rd.get('Channel'))
        if 'bw2' in expect:
            ok = cur['rd24'].get('BandWidth') == ('%sMHz' % expect['bw2'])
            res['bw2'] = (ok, cur['rd24'].get('BandWidth'))
        if 'channel5' in expect:
            rd = cur['rd5']
            ok = (rd.get('Channel') == expect['channel5'] or
                  (expect['channel5'] == 'auto' and
                   rd.get('AutoChannelEnabled') == '1'))
            res['channel5'] = (ok, rd.get('Channel'))
        if 'bw5' in expect:
            ok = cur['rd5'].get('BandWidth') == ('%sMHz' % expect['bw5'])
            res['bw5'] = (ok, cur['rd5'].get('BandWidth'))
        if 'key2' in expect and expect['key2']:
            got = self.get_password(cur['psk24'])
            res['key2'] = (got == expect['key2'], '***' if got else None)
        if 'key5' in expect and expect['key5']:
            got = self.get_password(cur['psk5'])
            res['key5'] = (got == expect['key5'], '***' if got else None)
        return res


# ═══════════════════ CLI: 无线参数下发 ═══════════════════

CLI_CMDS = ('--show', '--set-wifi', '--rollback', '--list-backups', '--ui-info')

CLI_HELP = '''
用法（采集守护默认不受影响，不带参数仍按原样运行）：
  python3 zte-wifi.py --show [--node IP]
      查看节点当前无线配置（含当前密码，走 GetPassword 解密）
  python3 zte-wifi.py --set-wifi --node IP [--band 2g|5g|both]
        [--ssid 名称] [--key 密码]
        [--channel 信道号|auto] [--bw 20|40|80|160]
        [--mesh-sync] [--apply]
      下发无线参数。默认 dry-run（只构建载荷预览不发送），
      确认无误后加 --apply 实发。下发前自动备份到 /tmp/zte-wifi-backup-*.json
  python3 zte-wifi.py --rollback /tmp/zte-wifi-backup-*.json --apply
      从备份恢复
  python3 zte-wifi.py --set-selftest
      本机加密自测（AES 与 NIST 向量比对）
'''


def _mask(s):
    return s if s and len(s) <= 4 else (s[:2] + '***') if s else '(空)'


def _xml_backup_node(x):
    """备份原始 XML 文本"""
    return x


BACKUP_KEEP = 5              # 自动备份最多保留最近 N 个


def prune_backups():
    """只保留最近 BACKUP_KEEP 个备份, 返回被删除的文件列表"""
    import glob
    fs = sorted(glob.glob('/tmp/zte-wifi-backup-*.json'),
                key=os.path.getmtime, reverse=True)
    removed = []
    for f in fs[BACKUP_KEEP:]:
        try:
            os.remove(f)
            removed.append(f)
        except OSError:
            pass
    return removed


def cli_ui_info(args):
    """LuCI 下发面板一次性数据: 当前配置 + 各频段信道表(JSON)"""
    conf = load_conf()
    ip = args.node or _default_node(conf)
    cli = SetClient(ip, conf['password'])
    cli.login()
    cur = cli.read_wifi()
    ch = cur.get('channels', {})

    def band_info(ap, rd, psk):
        chmap = {}
        allch = []
        for bw, lst in sorted((ch.get(rd.get('Band', '')) or {}).items()):
            chmap[bw] = ['auto'] + lst
            for c in lst:
                if c not in allch:
                    allch.append(c)
        return {
            'ssid': ap.get('ESSID', ''),
            'password': cli.get_password(psk),
            'channel': rd.get('Channel', ''),
            'auto': rd.get('AutoChannelEnabled', ''),
            'bw': rd.get('BandWidth', ''),
            'standard': rd.get('Standard', ''),
            'radio': rd.get('RadioStatus', ''),
            'channels': ['auto'] + allch,
            'chmap': chmap,
            'bws': [''] + sorted((ch.get(rd.get('Band', '')) or {}).keys()),
        }
    out = {
        'node': ip, 'mode': cur['mode'], 'dual': cur['dual'],
        'bands': {
            '2.4G': band_info(cur['ap24'], cur['rd24'], cur['psk24']),
            '5G': band_info(cur['ap5'], cur['rd5'], cur['psk5']),
        },
    }
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


def cli_show(args):
    conf = load_conf()
    ip = args.node or _default_node(conf)
    cli = SetClient(ip, conf['password'])
    cli.login()
    cur = cli.read_wifi()
    out = {'node': ip, 'mode': cur['mode'],
           'dual_band_sync': cur['dual']}
    for b, apk, rdk, pk in (('2.4G', 'ap24', 'rd24', 'psk24'),
                            ('5G', 'ap5', 'rd5', 'psk5')):
        ap, rd = cur[apk], cur[rdk]
        out[b] = {
            'ssid': ap.get('ESSID', ''),
            'password': cli.get_password(cur[pk]),
            'channel': rd.get('Channel', ''),
            'auto_channel': rd.get('AutoChannelEnabled', ''),
            'bandwidth': rd.get('BandWidth', ''),
            'standard': rd.get('Standard', ''),
            'radio_on': rd.get('RadioStatus', ''),
            'security': ap.get('BeaconType', ''),
            'max_users': ap.get('MaxUserNum', ''),
        }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


def _default_node(conf):
    # conf['nodes'] 是守护的 Node 对象列表(属性: ip/name/topo)
    for nd in conf.get('nodes', []):
        if getattr(nd, 'topo', False):
            return nd.ip
    if conf.get('nodes'):
        return conf['nodes'][0].ip
    raise RuntimeError('未配置节点')


def cli_set(args):
    conf = load_conf()
    ip = args.node or _default_node(conf)
    cli = SetClient(ip, conf['password'])
    cli.login()
    cur = cli.read_wifi()
    print('节点 %s (Mode=%s, 双频合一=%s)' % (ip, cur['mode'],
                                            '开' if cur['dual'] == '1' else '关'))
    band = (args.band or 'both').lower()
    do_ssid = args.ssid is not None or args.key is not None
    do_radio = args.channel is not None or args.bw is not None
    if not do_ssid and not do_radio:
        print('未指定要修改的参数（--ssid/--key/--channel/--bw）')
        return 2
    plan = []
    backup = {'node': ip, 'ts': int(time.time()), 'raw': {}}
    expect = {}
    # ---- SSID/密码 ----
    if do_ssid:
        if band == 'both':
            s2 = s5 = args.ssid
            k2 = k5 = args.key
        elif band == '2g':
            s2, k2, s5, k5 = args.ssid, args.key, None, None
        else:
            s2, k2, s5, k5 = None, None, args.ssid, args.key
        p, meta = cli.build_ssid_payload(cur, s2, k2, s5, k5,
                                         mesh_sync=bool(args.mesh_sync),
                                         dual_sync=(int(args.dual_sync)
                                                    if args.dual_sync is not None
                                                    else None))
        plan.append(('wifi_advancedssid_data', p, 'vueData'))
        backup['ssid_payload'] = p
        backup['wifi_before'] = {
            'ESSID1': cur['ap24'].get('ESSID'), 'ESSID5': cur['ap5'].get('ESSID'),
            'pwd2': meta['pwd2'], 'pwd5': meta['pwd5'],
            'psk1': cur['psk24'], 'psk5': cur['psk5'],
            'dual': cur['dual']}
        if s2 is not None or s5 is not None:
            expect['ssid2'] = p.get('ESSID', p.get('ESSID1'))
            expect['ssid5'] = p.get('ESSID', p.get('ESSID5'))
        if k2 is not None or k5 is not None:
            expect['key2'] = meta['pwd2']
            expect['key5'] = meta['pwd5']
        print('◇ SSID/密码 载荷:')
        for k, v in p.items():
            vv = v
            if k.startswith(('KeyPassphrase', 'encode')):
                vv = str(v)[:18] + '...'
            print('    %s = %s' % (k, vv))
        if cur['dual'] == '1' and (band != 'both'):
            print('    ⚠ 双频合一开启中，名称/密码将两频段联动')
        if args.mesh_sync and cur['mode'] == 'Master':
            print('    ⚡ ApplyToMesh: 将同步到全部 mesh 子节点')
    # ---- 信道/频宽 ----
    radio_done = []
    if do_radio:
        for b in (['2g', '5g'] if band == 'both' else [band]):
            rd = cur['rd24'] if b == '2g' else cur['rd5']
            if args.channel is None and args.bw is None:
                continue
            if (rd.get('Channel') == str(args.channel) or
                    (args.channel == 'auto' and
                     rd.get('AutoChannelEnabled') == '1')) and \
               (args.bw is None or rd.get('BandWidth') == '%sMHz' % args.bw):
                print('◇ %s 射频无需变更(已是 信道%s/频宽%s)' %
                      (b, rd.get('Channel'), rd.get('BandWidth')))
                continue
            # 预校验: 信道×频宽 必须在节点固件返回的信道表内
            band = '2.4GHz' if b == '2g' else '5GHz'
            chmap = cur.get('channels', {}).get(band, {})
            bwkey = ('%sMHz' % args.bw) if args.bw else rd.get('BandWidth', '')
            if args.channel and args.channel != 'auto':
                allow = chmap.get(bwkey) or []
                if allow and args.channel not in allow:
                    print('✗ 信道 %s 在频宽 %s 下不可用（该频宽仅支持: %s）。'
                          '可选频宽: %s' % (
                              args.channel, bwkey or '当前',
                              ','.join(allow[:8]),
                              ','.join(sorted(chmap.keys()))))
                    return 2
            p = cli.build_radio_payload(cur, b, args.channel, args.bw)
            plan.append(('wlanConfig_data', p, 'vueData'))
            radio_done.append(b)
            backup['radio_' + b + '_before'] = dict(rd)
            expect['channel%s' % ('2' if b == '2g' else '5')] = \
                'auto' if args.channel == 'auto' else str(args.channel)
            if args.bw:
                expect['bw%s' % ('2' if b == '2g' else '5')] = args.bw
            print('◇ %s 射频载荷:' % b)
            for k, v in p.items():
                print('    %s = %s' % (k, v))
    if not plan:
        print('无变更需要下发')
        return 0
    if not args.apply:
        print()
        print('⏸ dry-run 预览结束（未发送）。确认后加 --apply 实发。')
        return 0
    # ---- 备份 ----
    bk = '/tmp/zte-wifi-backup-%d.json' % backup['ts']
    with open(bk, 'w') as f:
        json.dump(backup, f, ensure_ascii=False, indent=1)
    os.chmod(bk, 0o600)
    print('✓ 已备份 → %s' % bk)
    for old in prune_backups():
        print('  清理旧备份: %s' % old)
    # ---- 发送 ----
    for tag, p, vt in plan:
        if tag == 'wifi_advancedssid_data':
            # 页面级标签: 必须先 GET 打开页面(与官方 UI 页面加载一致),
            # 否则 POST 会 404
            cli.get_obj(tag)
        x = cli.post_write(tag, p, vt)
        err = cli._err(x)
        if err:
            print('✗ %s 下发失败: %s' % (tag, err))
            print('  原始响应: %s' % x[:300])
            return 1
        print('✓ %s 下发成功' % tag)
        time.sleep(0.3)
    # ---- 回读验证 ----
    time.sleep(1)
    res = cli.verify(expect)
    bad = 0
    for k, (ok, got) in sorted(res.items()):
        print('%s %s → %s' % ('✓' if ok else '✗', k,
                              got if got else '(未知)'))
        if not ok:
            bad += 1
    return 1 if bad else 0


def cli_rollback(args):
    conf = load_conf()
    ip = args.node or _default_node(conf)
    with open(args.rollback) as f:
        bk = json.load(f)
    cli = SetClient(ip, conf['password'])
    cli.login()
    cur = cli.read_wifi()
    plan = []
    if 'wifi_before' in bk:
        w = bk['wifi_before']
        p, _ = cli.build_ssid_payload(cur, w['ESSID1'], w['pwd2'],
                                      w['ESSID5'], w['pwd5'],
                                      mesh_sync=False)
        plan.append(('wifi_advancedssid_data', p, 'vueData'))
    for b in ('2g', '5g'):
        rd = bk.get('radio_%s_before' % b)
        if rd:
            p = {
                'IF_ACTION': 'Apply', '_InstID': rd['_InstID'],
                'Band': rd['Band'], 'Channel': rd['Channel'],
                'AutoChannelEnabled': rd['AutoChannelEnabled'],
                'Standard': rd['Standard'],
                'PowerEnhance': rd['PowerEnhance'],
                'TxPower': rd['TxPower'], 'WlanRate': '0',
                'RadioStatus': rd['RadioStatus']}
            if rd.get('BandWidth') and rd['Standard'] != 'b,g':
                p['BandWidth'] = rd['BandWidth']
            plan.append(('wlanConfig_data', p, 'vueData'))
    if not args.apply:
        for tag, p, _ in plan:
            print('◇ 将恢复 %s:' % tag)
            for k, v in p.items():
                vv = v
                if k.startswith(('KeyPassphrase', 'encode')):
                    vv = str(v)[:18] + '...'
                print('    %s = %s' % (k, vv))
        print('⏸ dry-run。加 --apply 实发。')
        return 0
    for tag, p, vt in plan:
        if tag == 'wifi_advancedssid_data':
            cli.get_obj(tag)
        x = cli.post_write(tag, p, vt)
        err = cli._err(x)
        print(('✓ %s 恢复成功' % tag) if not err
              else ('✗ %s 恢复失败: %s' % (tag, err)))
        if err:
            return 1
    return 0


def cli_selftest():
    """加密自测: pycryptodome 随机交叉 + 往返 + RSA 结构"""
    ok = True
    try:
        from Crypto.Cipher import AES
        bad = 0
        for i in range(30):
            k = os.urandom(32)
            iv = os.urandom(16)
            d = os.urandom(1 + i)                    # 变长(含非对齐)
            pad = d + b'\x00' * ((-len(d)) % 16)
            mine = aes_cbc_encrypt(d, k, iv)
            ref = AES.new(k, AES.MODE_CBC, iv).encrypt(pad)
            if mine != ref:
                bad += 1
            if aes_cbc_decrypt(mine, k, iv) != pad:
                bad += 1
        print('① AES-256-CBC pycryptodome 随机交叉30组+往返: %s' %
              ('✓' if bad == 0 else '✗ %d 组失败' % bad))
        ok &= bad == 0
    except ImportError:
        print('① pycryptodome 不可用, 仅往返自测')
        d = os.urandom(40)
        k, iv = os.urandom(32), os.urandom(16)
        e = aes_cbc_encrypt(d, k, iv)
        ok &= aes_cbc_decrypt(e, k, iv) == d + b'\x00' * ((-len(d)) % 16)
        print('   往返: %s' % ('✓' if ok else '✗'))
    m = 'test-密码-123'
    l16, r16 = rand_num(), rand_num()
    e = encode_para(m, l16, r16)
    t3 = decode_para(e, l16, r16) == m
    print('② encodePara/decodePara 往返(含中文): %s' % ('✓' if t3 else '✗'))
    ok &= t3
    enc = encode_key(l16, r16)
    raw = base64.b64decode(enc)
    t4 = len(raw) == 256 and int.from_bytes(raw, 'big') < _RSA_N
    print('③ RSA-PKCS1v1.5 (2048bit, 公钥解析 n=%d bit): %s' %
          (_RSA_N.bit_length(), '✓' if t4 else '✗'))
    ok &= t4
    t5 = len(rand_num()) == 16 and rand_num().isdigit()
    print('④ randNum(16位数字串): %s' % ('✓' if t5 else '✗'))
    ok &= t5
    print('结论: %s' % ('全部通过 ✅' if ok else '有失败项 ❌'))
    return 0 if ok else 1


def cli_main():
    class A(object):
        pass
    a = A()
    argv = sys.argv[1:]
    cmd = argv[0] if argv else ''

    def val(flag, default=None):
        return argv[argv.index(flag) + 1] if flag in argv else default
    has = lambda f: f in argv
    a.node = val('--node')
    a.apply = has('--apply')
    if cmd == '--show':
        return cli_show(a)
    if cmd == '--set-wifi':
        a.band = val('--band')
        a.ssid = val('--ssid')
        a.key = val('--key')
        a.channel = val('--channel')
        a.bw = val('--bw')
        a.dual_sync = val('--dual-sync')
        a.mesh_sync = has('--mesh-sync')
        return cli_set(a)
    if cmd == '--ui-info':
        return cli_ui_info(a)
    if cmd == '--rollback':
        a.rollback = argv[1] if len(argv) > 1 else ''
        return cli_rollback(a)
    if cmd == '--list-backups':
        prune_backups()
        import glob
        fs = sorted(glob.glob('/tmp/zte-wifi-backup-*.json'),
                    key=os.path.getmtime, reverse=True)
        if not fs:
            print('（/tmp 下暂无备份文件）')
            return 0
        print('（自动备份最多保留最近 %d 个）' % BACKUP_KEEP)
        for f in fs[:BACKUP_KEEP]:
            print(f)
        return 0
    if cmd == '--set-selftest':
        return cli_selftest()
    print(CLI_HELP)
    return 2


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] in CLI_CMDS + ('--set-selftest',):
        sys.exit(cli_main())
    sys.exit(main())
