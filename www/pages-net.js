/* Сторінки «Мережа»: інтерфейси, Wi-Fi, DHCP, DNS, маршрути, фаєрвол, UPnP, діагностика. */
'use strict';
(function () {
  var h = P.h, V = P.V, G = T('Network');
  // коротке оголошення поля: F('параметр', 'підпис', 'тип', {інше})
  function F(o, l, t, x) { var f = { o: o, l: l, t: t || 'text' }; if (x) Object.keys(x).forEach(function (k) { f[k] = x[k]; }); return f; }
  function names(list, type) { return (list || []).filter(function (s) { return s['.type'] === type; }).map(function (s) { return s['.name']; }); }
  function pick(arr, more) { return (more || []).concat(arr.map(function (n) { return [n, n]; })); }
  var POLICY = [['ACCEPT', T('accept')], ['REJECT', T('reject')], ['DROP', T('drop')]];
  var FAMILY = [['', T('IPv4 and IPv6')], ['ipv4', T('IPv4 only')], ['ipv6', T('IPv6 only')]];
  var PROTO = [['', T('TCP and UDP')], ['tcp udp', T('TCP and UDP (explicit)')], ['tcp', 'TCP'], ['udp', 'UDP'], ['icmp', 'ICMP'], ['all', T('any')]];
  function isProto(list) { return function (v) { return list.indexOf(v.proto || '') >= 0; }; }

  // ---------- інтерфейси ----------
  P.page('net/ifaces', { group: G, title: T('Interfaces'), render: function (view) {
    var status = h('div');
    function drawStatus() {
      return P.call('network.interface', 'dump').then(function (r) {
        var rows = (r.interface || []).map(function (i) {
          var a4 = (i['ipv4-address'] || []).map(function (a) { return a.address + '/' + a.mask; }), a6 = (i['ipv6-address'] || []).map(function (a) { return a.address + '/' + a.mask; });
          var act = function (cmd, label) { return P.btn(label, function () {
            P.confirm(label + ' «' + i.interface + '»?', T('If you are connected through this interface, the connection to the router will drop for a moment.'), label).then(function (y) {
              if (y) P.exec('/sbin/' + cmd, [i.interface]).then(function () { P.toast(T('Done')); setTimeout(drawStatus, 2500); }, P.fail);
            });
          }, 'small'); };
          return [i.interface, i.up ? h('span', { cls: 'ok', text: T('up') }) : h('span', { cls: 'muted', text: T('off') }), i.proto, i.l3_device || i.device || '—',
            a4.concat(a6).join(', ') || '—', i.up ? P.dur(i.uptime) : '—', h('div', 'row', act('ifup', T('Restart')), act('ifdown', T('Stop')))];
        });
        P.clear(status).appendChild(P.table([T('Name'), T('Status'), T('Protocol'), T('Device'), T('Addresses'), T('Uptime'), T('Actions')], rows));
      });
    }
    drawStatus().catch(function () {});
    return P.uciPage(view, function (d) {
      var devs = names(d.network, 'device');
      return [{ config: 'network', sections: [
        { type: 'interface', title: T('Interfaces'), add: true, remove: true, named: true, addLabel: T('interface'), fresh: { proto: 'static' },
          note: function (s) { return (s.proto || '') + (s.ipaddr ? ' · ' + s.ipaddr : '') + (s.device ? ' · ' + s.device : ''); },
          fields: [
            F('proto', T('Protocol'), 'select', { opts: [['static', T('static address')], ['dhcp', T('DHCP (address from the ISP)')], ['dhcpv6', 'DHCPv6'], ['pppoe', T('PPPoE (username and password)')], ['none', T('unmanaged')]] }),
            F('device', T('Device'), 'text', { hint: T('For example br-lan, wan, eth0.2') + (devs.length ? T('. Defined below: ') + devs.join(', ') : '') }),
            F('ipaddr', T('IPv4 address'), 'list', { v: V.cidr, ph: '192.168.1.1', dep: isProto(['static']) }),
            F('netmask', T('Netmask'), 'text', { v: V.ip4, ph: '255.255.255.0', dep: isProto(['static']) }),
            F('gateway', T('Gateway'), 'text', { v: V.ip4, dep: isProto(['static']) }),
            F('broadcast', T('Broadcast address'), 'text', { v: V.ip4, dep: isProto(['static']) }),
            F('ip6addr', T('IPv6 address'), 'list', { v: V.cidr, dep: isProto(['static']) }),
            F('ip6gw', T('IPv6 gateway'), 'text', { v: V.ip6, dep: isProto(['static']) }),
            F('ip6assign', T('IPv6 prefix length for this network'), 'num', { ph: '60', dep: isProto(['static']) }),
            F('username', T('PPPoE username'), 'text', { dep: isProto(['pppoe']) }),
            F('password', T('PPPoE password'), 'pass', { dep: isProto(['pppoe']) }),
            F('hostname', T('Hostname sent to the ISP'), 'text', { dep: isProto(['dhcp']) }),
            F('reqaddress', T('Request IPv6 address'), 'select', { opts: [['', T('default (try)')], ['try', T('try')], ['force', T('force')], ['none', T('do not request')]], dep: isProto(['dhcpv6']) }),
            F('reqprefix', T('Request IPv6 prefix'), 'text', { ph: 'auto', dep: isProto(['dhcpv6']) }),
            F('dns', T('Custom DNS servers'), 'list', { v: V.ip, dep: function (v) { return v.proto !== 'none'; } }),
            F('peerdns', T('Use DNS from the ISP'), 'bool', { def: '1', dep: isProto(['dhcp', 'dhcpv6', 'pppoe']) }),
            F('defaultroute', T('Default route through this interface'), 'bool', { def: '1', dep: isProto(['dhcp', 'dhcpv6', 'pppoe']) }),
            F('metric', T('Route metric'), 'num', { ph: '0' }),
            F('mtu', 'MTU', 'num', { v: V.range(68, 9200), ph: '1500' }),
            F('macaddr', T('Override MAC address'), 'text', { v: V.mac }),
            F('auto', T('Bring up on boot'), 'bool', { def: '1' }),
            F('delegate', T('Delegate IPv6 prefix downstream'), 'bool', { def: '1' })
          ] },
        { type: 'device', title: T('Devices (bridges, VLANs)'), add: true, remove: true, addLabel: T('device'), label: function (s) { return s.name || T('(unnamed)'); },
          note: function (s) { return (s.type || T('network port')) + (s.ports ? ' · ' + [].concat(s.ports).join(' ') : ''); },
          fields: [
            F('name', T('Name'), 'text', { req: true }),
            F('type', T('Type'), 'select', { opts: [['', T('plain port')], ['bridge', T('bridge (joins ports)')], ['8021q', 'VLAN 802.1q'], ['8021ad', 'VLAN 802.1ad'], ['macvlan', 'MAC VLAN'], ['veth', T('virtual pair')]] }),
            F('ports', T('Bridge ports'), 'list', { ph: 'lan1', dep: function (v) { return v.type === 'bridge'; } }),
            F('ifname', T('Base device'), 'text', { dep: function (v) { return ['8021q', '8021ad', 'macvlan'].indexOf(v.type) >= 0; } }),
            F('vid', T('VLAN ID'), 'num', { v: V.range(1, 4094), dep: function (v) { return v.type === '8021q' || v.type === '8021ad'; } }),
            F('vlan_filtering', T('VLAN filtering on the bridge'), 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('stp', T('Loop protection (STP)'), 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('igmp_snooping', 'IGMP snooping', 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('bridge_empty', T('Create the bridge even without ports'), 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('macaddr', T('MAC address'), 'text', { v: V.mac }), F('mtu', 'MTU', 'num', { v: V.range(68, 9200) }),
            F('ipv6', T('IPv6 on this device'), 'bool', { def: '1' })
          ] },
        { type: 'bridge-vlan', title: T('Bridge VLANs'), add: true, remove: true, addLabel: 'VLAN', label: function (s) { return (s.device || '') + ' · VLAN ' + (s.vlan || ''); },
          fields: [F('device', T('Bridge'), 'select', { opts: pick(devs) }), F('vlan', T('VLAN ID'), 'num', { v: V.range(1, 4094), req: true }),
            F('ports', T('Ports'), 'list', { ph: 'lan1:u*', hint: T(':t tagged, :u untagged, * primary VLAN of the port') })] },
        { type: 'globals', title: T('General'), single: true, fields: [F('ula_prefix', T('Internal IPv6 prefix (ULA)'), 'text'),
          F('packet_steering', T('Packet steering across CPU cores'), 'select', { opts: [['', T('default')], ['0', T('off')], ['1', T('enabled')], ['2', T('enabled (all cores)')]] })] }
      ] }];
    }, { configs: ['network'], intro: T('Changing the address or protocol of the network you are connected through may cut the connection: the router will then restore the previous settings by itself.'),
      extra: function () { return P.card(T('Current status'), status); } });
  } });

  // ---------- Wi-Fi ----------
  var ENC = [['none', T('no password (open)')], ['psk2', T('WPA2 (password)')], ['sae', T('WPA3 (password)')], ['sae-mixed', T('WPA2/WPA3 (password)')], ['psk-mixed', T('WPA/WPA2 (password)')],
    ['psk', T('WPA (legacy)')], ['owe', T('OWE (encryption without password)')], ['wpa2', 'WPA2 Enterprise'], ['wpa3', 'WPA3 Enterprise']];
  function hasKey(v) { return ['psk2', 'sae', 'sae-mixed', 'psk-mixed', 'psk'].indexOf(String(v.encryption || 'none').split('+')[0]) >= 0; }
  function wifiIfaces() {
    return P.soft('network.wireless', 'status').then(function (r) {
      var out = [];
      Object.keys(r || {}).forEach(function (radio) { (r[radio].interfaces || []).forEach(function (i) { if (i.ifname) out.push({ radio: radio, ifname: i.ifname, ssid: (i.config || {}).ssid, mode: (i.config || {}).mode }); }); });
      return out;
    });
  }
  P.wifiIfaces = wifiIfaces;
  P.page('net/wifi', { group: G, title: 'Wi-Fi', need: function (f) { return f.wifi; }, render: function (view) {
    var live = h('div', 'stack');
    function drawLive() {
      return wifiIfaces().then(function (ifs) {
        return Promise.all(ifs.map(function (i) { return P.soft('iwinfo', 'assoclist', { device: i.ifname }); })).then(function (lists) {
          var rows = [];
          ifs.forEach(function (i, n) { ((lists[n] || {}).results || []).forEach(function (s) {
            rows.push([i.ssid || i.ifname, h('span', { cls: 'mono', text: s.mac }), s.signal + T(' dBm'), ((s.rx || {}).rate / 1000 || 0).toFixed(0) + ' / ' + ((s.tx || {}).rate / 1000 || 0).toFixed(0) + T(' Mbit/s'),
              P.has('hostapd.' + i.ifname) ? P.btn(T('Disconnect'), function () {
                P.call('hostapd.' + i.ifname, 'del_client', { addr: s.mac, deauth: true, reason: 5, ban_time: 60000 }).then(function () { P.toast(T('Device disconnected for a minute')); setTimeout(drawLive, 1500); }, P.fail);
              }, 'small') : '']);
          }); });
          P.clear(live).appendChild(P.table([T('Network'), T('Device'), T('Signal'), T('RX / TX'), ''], rows, T('No devices are connected to Wi-Fi right now.')));
        });
      });
    }
    drawLive().catch(function () {});
    return P.uciPage(view, function (d) {
      var radios = names(d.wireless, 'wifi-device'), nets = names(d.network, 'interface').filter(function (n) { return n !== 'loopback'; });
      return [{ config: 'wireless', sections: [
        { type: 'wifi-iface', title: T('Wi-Fi networks'), add: true, remove: true, addLabel: T('network'), fresh: { mode: 'ap', encryption: 'psk2', network: 'lan', device: radios[0] || '' },
          label: function (s) { return s.ssid || T('(unnamed)'); },
          note: function (s) { return (s.device || '') + (s.disabled === '1' ? T(' · disabled') : '') + (s.mode && s.mode !== 'ap' ? ' · ' + s.mode : ''); },
          fields: [
            F('ssid', T('Network name (SSID)'), 'text', { req: true, v: function (s) { return new TextEncoder().encode(s).length <= 32 ? null : T('at most 32 bytes'); } }),
            F('encryption', T('Security'), 'select', { opts: ENC, def: 'none' }),
            F('key', T('Wi-Fi password'), 'pass', { v: V.wpa, dep: hasKey }),
            F('device', T('Radio'), 'select', { opts: pick(radios) }),
            F('mode', T('Mode'), 'select', { opts: [['ap', T('access point')], ['sta', T('client (join another network)')], ['mesh', 'mesh 802.11s'], ['adhoc', 'ad-hoc'], ['monitor', T('monitor')]], def: 'ap' }),
            F('network', T('Router network it belongs to'), 'select', { opts: pick(nets) }),
            F('disabled', T('Disable this network'), 'bool', { def: '0' }),
            F('hidden', T('Hide the name'), 'bool', { def: '0' }),
            F('isolate', T('Isolate devices from each other'), 'bool', { def: '0' }),
            F('ieee80211w', T('Management frame protection (802.11w)'), 'select', { opts: [['', T('default')], ['0', T('off')], ['1', T('optional')], ['2', T('required')]] }),
            F('ieee80211r', T('Fast roaming (802.11r)'), 'bool', { def: '0' }),
            F('ieee80211k', T('Neighbour reports (802.11k)'), 'bool', { def: '0' }),
            F('bss_transition', T('Transition hints (802.11v)'), 'bool', { def: '0' }),
            F('wds', T('WDS (bridge between access points)'), 'bool', { def: '0' }),
            F('wmm', T('WMM (traffic priorities)'), 'bool', { def: '1' }),
            F('maxassoc', T('Maximum devices'), 'num'),
            F('macfilter', T('MAC filter'), 'select', { opts: [['', T('off')], ['allow', T('only listed')], ['deny', T('all except listed')]] }),
            F('maclist', T('MAC list'), 'list', { v: V.mac, dep: function (v) { return v.macfilter === 'allow' || v.macfilter === 'deny'; } }),
            F('bssid', 'BSSID', 'text', { v: V.mac }), F('ifname', T('System interface name'), 'text')
          ] },
        { type: 'wifi-device', title: T('Radios'), label: function (s) { return s['.name'] + ' · ' + ({ '2g': T('2.4 GHz'), '5g': T('5 GHz'), '6g': T('6 GHz') }[s.band] || s.band || ''); },
          note: function (s) { return T('channel ') + (s.channel || 'auto') + (s.disabled === '1' ? T(' · disabled') : ''); },
          fields: [
            F('disabled', T('Disable the radio'), 'bool', { def: '0' }),
            F('channel', T('Channel'), 'text', { ph: 'auto', hint: T('auto or channel number'), v: function (s) { return s === 'auto' || /^\d+$/.test(s) ? null : T('auto or a number'); } }),
            F('band', T('Band'), 'select', { opts: [['2g', T('2.4 GHz')], ['5g', T('5 GHz')], ['6g', T('6 GHz')], ['60g', T('60 GHz')]] }),
            F('htmode', T('Channel width'), 'select', { opts: ['HT20', 'HT40', 'VHT20', 'VHT40', 'VHT80', 'VHT160', 'HE20', 'HE40', 'HE80', 'HE160', 'EHT20', 'EHT40', 'EHT80', 'EHT160', 'EHT320', 'NOHT'].map(function (x) { return [x, x]; }) }),
            F('country', T('Country code'), 'text', { ph: 'UA', v: function (s) { return /^[A-Z0-9]{2}$/.test(s) ? null : T('two capital Latin letters, e.g. UA'); } }),
            F('txpower', T('Power, dBm'), 'num', { v: V.range(0, 40), ph: T('maximum allowed') }),
            F('cell_density', T('Density of nearby networks'), 'select', { opts: [['', T('default')], ['0', T('ignore')], ['1', T('normal')], ['2', T('high')], ['3', T('very high')]] }),
            F('noscan', T('Wide channel even next to neighbours'), 'bool', { def: '0' }),
            F('channels', T('Channels allowed for auto'), 'text', { ph: '1 6 11' })
          ] }
      ] }];
    }, { configs: ['wireless', 'network'], extra: function () {
      return P.card(T('Connected devices'), live, h('div', 'row', P.btn(T('Refresh'), function () { drawLive().catch(P.fail); }, 'small'),
        P.btn(T('Restart Wi-Fi'), function () {
          P.confirm(T('Restart Wi-Fi?'), T('All Wi-Fi devices will disconnect for a few seconds.'), T('Restart')).then(function (y) { if (y) P.exec('/sbin/wifi', ['reload']).then(function () { P.toast(T('Wi-Fi is restarting')); }, P.fail); });
        }, 'small')));
    } });
  } });

  // ---------- DHCP ----------
  function leases() {
    if (P.has('luci-rpc', 'getDHCPLeases')) return P.soft('luci-rpc', 'getDHCPLeases').then(function (r) {
      return ((r || {}).dhcp_leases || []).map(function (l) { return { mac: l.macaddr, ip: l.ipaddr, name: l.hostname, left: l.expires }; });
    });
    return P.read('/tmp/dhcp.leases').then(function (t) {
      var now = Date.now() / 1000;
      return (t || '').split('\n').filter(Boolean).map(function (l) { var p = l.split(' '); return { mac: p[1], ip: p[2], name: p[3] === '*' ? '' : p[3], left: +p[0] ? +p[0] - now : -1 }; });
    });
  }
  P.leases = leases;
  P.page('net/dhcp', { group: G, title: T('DHCP and addresses'), need: function (f) { return f.configs.indexOf('dhcp') >= 0; }, render: function (view) {
    return P.uciPage(view, function (d, ls) {
      var nets = names(d.network, 'interface').filter(function (n) { return n !== 'loopback'; });
      return [{ config: 'dhcp', sections: [
        { type: 'host', title: T('Static leases'), add: true, remove: true, addLabel: T('device'), hint: T('A device with this MAC address will always get the same address.'),
          label: function (s) { return s.name || s.ip || T('(new)'); }, note: function (s) { return [].concat(s.mac || []).join(' ') + (s.ip ? ' → ' + s.ip : ''); },
          fields: [F('name', T('Name'), 'text', { v: V.host }), F('mac', T('MAC address'), 'list', { v: V.mac }), F('ip', T('IPv4 address'), 'text', { v: function (s) { return s === 'ignore' ? null : V.ip4(s); } }),
            F('leasetime', T('Lease time'), 'text', { ph: '12h' }), F('duid', T('DUID (for IPv6)'), 'text'), F('hostid', T('IPv6 address suffix'), 'text'), F('dns', T('Add the name to DNS'), 'bool', { def: '0' })] },
        { type: 'dhcp', title: T('Address pools per network'), add: true, remove: true, named: true, addLabel: T('network'), label: function (s) { return s.interface || s['.name']; },
          note: function (s) { return s.ignore === '1' ? T('off') : T('from ') + (s.start || '100') + T(', count ') + (s.limit || '150') + T(', for ') + (s.leasetime || '12h'); },
          fields: [F('interface', T('Network'), 'select', { opts: pick(nets) }), F('ignore', T('Do not hand out addresses in this network'), 'bool', { def: '0' }),
            F('start', T('First address (offset in the network)'), 'num', { ph: '100' }), F('limit', T('Number of addresses'), 'num', { ph: '150' }), F('leasetime', T('Lease time'), 'text', { ph: '12h', v: function (s) { return /^(\d+[smhdw]?|infinite)$/.test(s) ? null : T('for example 12h, 30m or infinite'); } }),
            F('dhcpv4', 'DHCPv4', 'select', { opts: [['', T('default')], ['server', T('server')], ['disabled', T('off')]] }),
            F('dhcpv6', 'DHCPv6', 'select', { opts: [['', T('default')], ['server', T('server')], ['relay', T('relay')], ['hybrid', T('hybrid')], ['disabled', T('off')]] }),
            F('ra', T('IPv6 router advertisement'), 'select', { opts: [['', T('default')], ['server', T('server')], ['relay', T('relay')], ['hybrid', T('hybrid')], ['disabled', T('off')]] }),
            F('ra_flags', T('RA flags'), 'list', { ph: 'managed-config' }), F('dhcp_option', T('Extra DHCP options'), 'list', { ph: '6,192.168.1.1', hint: T('number,value; for example 6 sets the DNS servers') }),
            F('dns', T('IPv6 DNS servers for clients'), 'list'), F('force', T('Serve even if another DHCP server is on the network'), 'bool', { def: '0' })] },
        { type: 'odhcpd', title: T('IPv6 service (odhcpd)'), fields: [F('maindhcp', T('Serve IPv4 with this service too'), 'bool', { def: '0' }), F('leasefile', T('Lease file'), 'text'), F('loglevel', T('Log level'), 'num', { v: V.range(0, 7) })] }
      ] }];
    }, { configs: ['dhcp', 'network'], prepare: function () { return leases(); }, extra: function (d, ls) {
      var hosts = (d.dhcp || []).filter(function (s) { return s['.type'] === 'host'; });
      var rows = (ls || []).map(function (l) {
        var fixed = hosts.some(function (x) { return [].concat(x.mac || []).some(function (m) { return String(m).toLowerCase() === String(l.mac).toLowerCase(); }); });
        return [l.name || '—', h('span', { cls: 'mono', text: l.ip }), h('span', { cls: 'mono', text: l.mac }), l.left < 0 ? T('infinite') : P.dur(l.left),
          fixed ? h('span', { cls: 'tag', text: T('static') }) : P.btn(T('Make static'), function () {
            var v = { mac: [l.mac], ip: l.ip }; if (l.name && !V.host(l.name)) v.name = l.name;
            P.apply([['uci', 'add', { config: 'dhcp', type: 'host', values: v }]]).then(function (ok) { if (ok) P.pages['net/dhcp'].render(view); });
          }, 'small')];
      });
      return P.card(T('Active leases'), P.table([T('Name'), T('Address'), 'MAC', T('Remaining'), ''], rows, T('The router has not handed out any addresses yet.')));
    } });
  } });

  // ---------- DNS ----------
  P.page('net/dns', { group: G, title: 'DNS', need: function (f) { return f.configs.indexOf('dhcp') >= 0; }, render: function (view) {
    return P.uciPage(view, [{ config: 'dhcp', sections: [
      { type: 'dnsmasq', title: T('DNS service (dnsmasq)'), single: true, label: function (s) { return s['.anonymous'] ? T('Basic settings') : s['.name']; },
        fields: [F('server', T('Forward queries to'), 'list', { ph: '1.1.1.1', hint: T('Empty: ISP servers. Also /domain/address') }),
          F('noresolv', T('Ignore ISP servers'), 'bool', { def: '0' }), F('strictorder', T('Query servers strictly in order'), 'bool', { def: '0' }),
          F('domain', T('Local network domain'), 'text', { ph: 'lan' }), F('local', T('Do not forward queries for this domain'), 'text', { ph: '/lan/' }),
          F('expandhosts', T('Append the domain to device names'), 'bool', { def: '0' }), F('authoritative', T('The only DHCP server on the network'), 'bool', { def: '0' }),
          F('rebind_protection', T('DNS rebinding protection'), 'bool', { def: '1' }), F('rebind_localhost', T('Allow 127.0.0.0/8 answers'), 'bool', { def: '0' }),
          F('rebind_domain', T('Domains allowed to resolve to private addresses'), 'list'), F('domainneeded', T('Do not forward names without a domain'), 'bool', { def: '0' }),
          F('boguspriv', T('Do not forward reverse lookups of private addresses'), 'bool', { def: '0' }), F('localservice', T('Answer local networks only'), 'bool', { def: '1' }),
          F('filter_aaaa', T('Strip IPv6 answers'), 'bool', { def: '0' }), F('filter_a', T('Strip IPv4 answers'), 'bool', { def: '0' }),
          F('address', T('Custom answers'), 'list', { ph: '/example.lan/192.168.1.5' }), F('cachesize', T('Cache size (entries)'), 'num', { ph: '1000' }),
          F('port', T('DNS port'), 'num', { v: V.range(0, 65535), ph: '53' }), F('logqueries', T('Log queries'), 'bool', { def: '0' }),
          F('addnhosts', T('Additional hosts files'), 'list'), F('interface', T('Listen only on interfaces'), 'list'), F('notinterface', T('Do not listen on interfaces'), 'list'),
          F('readethers', T('Read /etc/ethers'), 'bool', { def: '0' }), F('leasefile', T('Lease file'), 'text'), F('resolvfile', T('File with ISP servers'), 'text'),
          F('dnsforwardmax', T('Maximum concurrent queries'), 'num'), F('ednspacket_max', T('Maximum EDNS packet size'), 'num')] },
      { type: 'domain', title: T('Custom hostnames'), add: true, remove: true, addLabel: T('hostname'), label: function (s) { return s.name || T('(new entry)'); }, note: function (s) { return s.ip ? '→ ' + s.ip : ''; },
        fields: [F('name', T('Name'), 'text', { req: true, v: V.host }), F('ip', T('Address'), 'text', { req: true, v: V.ip })] },
      { type: 'cname', title: T('Aliases (CNAME)'), add: true, remove: true, addLabel: T('alias'), label: function (s) { return s.cname || T('(new)'); }, note: function (s) { return s.target ? '→ ' + s.target : ''; },
        fields: [F('cname', T('Alias'), 'text', { req: true, v: V.host }), F('target', T('Canonical name'), 'text', { req: true, v: V.host })] }
    ] }]);
  } });

  // ---------- маршрути ----------
  P.page('net/routes', { group: G, title: T('Routes'), render: function (view) {
    var now = h('div', 'stack');
    Promise.all([P.exec('/sbin/ip', ['-4', 'route', 'show', 'table', 'all']), P.exec('/sbin/ip', ['-6', 'route', 'show', 'table', 'all']), P.exec('/sbin/ip', ['-4', 'neigh', 'show'])]).then(function (r) {
      now.appendChild(h('details', 'more', h('summary', { text: T('Active IPv4 routes') }), P.pre(r[0].out || r[0].err)));
      now.appendChild(h('details', 'more', h('summary', { text: T('Active IPv6 routes') }), P.pre(r[1].out || r[1].err)));
      now.appendChild(h('details', 'more', h('summary', { text: T('Neighbours (ARP)') }), P.pre(r[2].out || r[2].err)));
    }).catch(function (e) { now.appendChild(h('p', { cls: 'muted', text: T('Active routes are unavailable: ') + e.message })); });
    return P.uciPage(view, function (d) {
      var nets = pick(names(d.network, 'interface'));
      function route(type, title, v) {
        return { type: type, title: title, add: true, remove: true, addLabel: T('route'), label: function (s) { return s.target || T('(new)'); }, note: function (s) { return (s.gateway ? T('via ') + s.gateway : '') + (s.interface ? ' · ' + s.interface : ''); },
          fields: [F('interface', T('Interface'), 'select', { opts: nets }), F('target', T('Target (network)'), 'text', { req: true, v: V.cidr, ph: v === 4 ? '10.0.0.0/8' : '2001:db8::/32' }),
            v === 4 ? F('netmask', T('Netmask'), 'text', { v: V.ip4 }) : null, F('gateway', T('Via gateway'), 'text', { v: v === 4 ? V.ip4 : V.ip6 }), F('metric', T('Metric'), 'num'), F('mtu', 'MTU', 'num'),
            F('table', T('Table'), 'text'), F('source', T('Source address'), 'text', { v: V.ip }), F('onlink', T('Gateway is on-link'), 'bool', { def: '0' }),
            F('type', T('Type'), 'select', { opts: [['', T('unicast')], ['unicast', 'unicast'], ['local', 'local'], ['blackhole', T('blackhole')], ['unreachable', T('unreachable')], ['prohibit', T('prohibit')]] }),
            F('disabled', T('Disable'), 'bool', { def: '0' })].filter(Boolean) };
      }
      function rule(type, title) {
        return { type: type, title: title, add: true, remove: true, sort: true, addLabel: T('rule'), label: function (s) { return (s.src || T('from anywhere')) + ' → ' + (s.dest || T('to anywhere')); }, note: function (s) { return s.lookup ? T('table ') + s.lookup : ''; },
          fields: [F('in', T('Incoming interface'), 'select', { opts: [['', T('any')]].concat(nets) }), F('out', T('Outgoing interface'), 'select', { opts: [['', T('any')]].concat(nets) }),
            F('src', T('From'), 'text', { v: V.cidr }), F('dest', T('To'), 'text', { v: V.cidr }), F('lookup', T('Routing table'), 'text'), F('priority', T('Priority'), 'num'),
            F('mark', T('Packet mark'), 'text'), F('invert', T('Invert (does not match)'), 'bool', { def: '0' }), F('disabled', T('Disable'), 'bool', { def: '0' })] };
      }
      return [{ config: 'network', sections: [route('route', T('Static IPv4 routes'), 4), route('route6', T('Static IPv6 routes'), 6), rule('rule', T('IPv4 table selection rules')), rule('rule6', T('IPv6 table selection rules'))] }];
    }, { configs: ['network'], extra: function () { return P.card(T('Currently active'), now); } });
  } });

  // ---------- фаєрвол ----------
  var fwNeed = function (f) { return f.configs.indexOf('firewall') >= 0; };
  function zones(d, any) { return (any ? [['', any]] : []).concat(d.firewall.filter(function (s) { return s['.type'] === 'zone'; }).map(function (s) { return [s.name, s.name]; })); }
  var onOff = F('enabled', T('Enabled'), 'bool', { def: '1' });
  function fwPage(path, title, build, intro) {
    P.page(path, { group: T('Firewall'), title: title, need: fwNeed, render: function (view) {
      return P.uciPage(view, function (d) { return [{ config: 'firewall', sections: build(d) }]; }, { configs: ['firewall', 'network'], intro: intro });
    } });
  }
  fwPage('fw/zones', T('Zones & general'), function (d) {
    var nets = names(d.network, 'interface');
    return [
      { type: 'defaults', title: T('General rules'), single: true, label: function () { return T('Default policy'); }, fields: [
        F('input', T('Input (to the router)'), 'select', { opts: POLICY, def: 'REJECT' }), F('output', T('Output (from the router)'), 'select', { opts: POLICY, def: 'ACCEPT' }), F('forward', T('Forward (between zones)'), 'select', { opts: POLICY, def: 'REJECT' }),
        F('synflood_protect', T('SYN-flood protection'), 'bool', { def: '0' }), F('drop_invalid', T('Drop invalid packets'), 'bool', { def: '0' }),
        F('flow_offloading', T('Software flow offloading'), 'bool', { def: '0' }),
        F('flow_offloading_hw', T('Hardware flow offloading'), 'bool', { def: '0', dep: function (v) { return v.flow_offloading === '1'; } })] },
      { type: 'zone', title: T('Zones'), add: true, remove: true, addLabel: T('zone'), fresh: { input: 'REJECT', output: 'ACCEPT', forward: 'REJECT' }, label: function (s) { return s.name || T('(new entry)'); },
        note: function (s) { return [].concat(s.network || []).join(' ') + (s.masq === '1' ? ' · NAT' : ''); }, fields: [
          F('name', T('Name'), 'text', { req: true, v: function (s) { return V.name(s) || (s.length > 11 ? T('at most 11 characters') : null); } }),
          F('network', T('Zone networks'), 'list', { ph: nets[0] || 'lan', hint: T('Available: ') + nets.join(', ') }),
          F('input', T('Input (to the router)'), 'select', { opts: POLICY }), F('output', T('Output (from the router)'), 'select', { opts: POLICY }), F('forward', T('Forward within the zone'), 'select', { opts: POLICY }),
          F('masq', T('NAT (masquerading)'), 'bool', { def: '0' }), F('mtu_fix', T('MSS clamping'), 'bool', { def: '0' }), F('masq6', T('NAT for IPv6'), 'bool', { def: '0' }),
          F('family', T('Address family'), 'select', { opts: FAMILY }), F('device', T('Raw devices'), 'list'), F('subnet', T('Raw subnets'), 'list', { v: V.neg(V.cidr) }),
          F('masq_src', T('NAT only for sources'), 'list'), F('masq_dest', T('NAT only for destinations'), 'list'), F('log', T('Log dropped packets'), 'bool', { def: '0' })] },
      { type: 'forwarding', title: T('Allowed forwarding between zones'), add: true, remove: true, addLabel: T('forwarding'), label: function (s) { return (s.src || '?') + ' → ' + (s.dest || '?'); },
        fields: [F('src', T('From zone'), 'select', { opts: zones(d) }), F('dest', T('To zone'), 'select', { opts: zones(d) }), F('family', T('Address family'), 'select', { opts: FAMILY }), onOff] }
    ];
  });
  fwPage('fw/forwards', T('Port forwards'), function (d) {
    return [{ type: 'redirect', title: T('Port forwards'), add: true, remove: true, sort: true, addLabel: T('port forward'), fresh: { target: 'DNAT', src: 'wan', dest: 'lan', proto: 'tcp udp' },
      filter: function (s) { return (s.target || 'DNAT') === 'DNAT'; }, label: function (s) { return s.name || T('(unnamed)'); },
      note: function (s) { return (s.src_dport || '') + ' → ' + (s.dest_ip || '') + (s.dest_port ? ':' + s.dest_port : '') + (s.enabled === '0' ? T(' · disabled') : ''); },
      fields: [F('name', T('Name'), 'text'), F('proto', T('Protocol'), 'select', { opts: PROTO, def: 'tcp udp' }), F('src', T('From zone'), 'select', { opts: zones(d) }),
        F('src_dport', T('External port'), 'text', { v: V.ports, req: true }), F('dest', T('To zone'), 'select', { opts: zones(d) }), F('dest_ip', T('To internal address'), 'text', { v: V.ip, req: true }),
        F('dest_port', T('To port'), 'text', { v: V.ports, hint: T('Empty: the same port') }), F('src_ip', T('Only from address'), 'text', { v: V.neg(V.cidr) }), F('src_dip', T('Only to external address'), 'text', { v: V.neg(V.cidr) }),
        F('src_port', T('Only from source port'), 'text', { v: V.ports }), F('src_mac', T('Only from MAC'), 'list', { v: V.mac }),
        F('reflection', T('NAT loopback (reach the external address from inside)'), 'bool', { def: '1' }), F('family', T('Address family'), 'select', { opts: FAMILY }), F('target', T('Action'), 'select', { opts: [['DNAT', T('port forward (DNAT)')]] }), onOff] }];
  }, T('Makes a device in the home network reachable from outside.'));
  fwPage('fw/rules', T('Traffic rules'), function (d) {
    return [{ type: 'rule', title: T('Rules'), add: true, remove: true, sort: true, addLabel: T('rule'), fresh: { target: 'ACCEPT', src: 'wan' }, label: function (s) { return s.name || T('(unnamed)'); },
      note: function (s) { return (s.src || T('router')) + ' → ' + (s.dest || T('router')) + (s.dest_port ? ':' + s.dest_port : '') + ' · ' + (s.target || 'ACCEPT') + (s.enabled === '0' ? T(' · disabled') : ''); },
      hint: T('Rules are checked top to bottom: the first match decides.'),
      fields: [F('name', T('Name'), 'text'), F('target', T('Action'), 'select', { opts: POLICY.concat([['NOTRACK', T('do not track')], ['MARK', T('set mark')], ['DSCP', T('set DSCP')], ['HELPER', T('conntrack helper')]]) }),
        F('proto', T('Protocol'), 'list', { ph: 'tcp', hint: T('Empty: TCP and UDP') }), F('src', T('From zone'), 'select', { opts: zones(d, T('from the router itself')) }), F('dest', T('To zone'), 'select', { opts: zones(d, T('to the router itself')) }),
        F('src_ip', T('From addresses'), 'list', { v: V.neg(V.cidr) }), F('src_port', T('From ports'), 'text', { v: V.ports }), F('src_mac', T('From MAC'), 'list', { v: V.mac }),
        F('dest_ip', T('To addresses'), 'list', { v: V.neg(V.cidr) }), F('dest_port', T('To ports'), 'text', { v: V.ports }), F('icmp_type', T('ICMP types'), 'list', { ph: 'echo-request' }),
        F('family', T('Address family'), 'select', { opts: FAMILY }), F('limit', T('Rate limit'), 'text', { ph: '10/minute' }), F('set_mark', T('Mark'), 'text', { dep: function (v) { return v.target === 'MARK'; } }),
        F('device', T('Device'), 'text'), F('direction', T('Direction for the device'), 'select', { opts: [['', T('not set')], ['in', T('in')], ['out', T('out')]] }), F('ipset', T('IP set'), 'text'),
        F('weekdays', T('Weekdays'), 'text', { ph: 'Mon Tue' }), F('start_time', T('Start (hh:mm:ss)'), 'text'), F('stop_time', T('Stop (hh:mm:ss)'), 'text'), F('log', T('Log'), 'bool', { def: '0' }), onOff] }];
  });
  fwPage('fw/nat', T('NAT, IP sets, includes'), function (d) {
    return [
      { type: 'nat', title: T('NAT rules (source address rewriting)'), add: true, remove: true, sort: true, addLabel: T('rule'), fresh: { target: 'MASQUERADE', src: 'wan' }, label: function (s) { return s.name || T('(unnamed)'); },
        fields: [F('name', T('Name'), 'text'), F('target', T('Action'), 'select', { opts: [['MASQUERADE', T('masquerade with the interface address')], ['SNAT', T('rewrite to the given address')], ['ACCEPT', T('do not rewrite')]] }),
          F('src', T('Outbound zone'), 'select', { opts: zones(d, T('any zone')) }), F('proto', T('Protocol'), 'list', { ph: 'all' }), F('src_ip', T('From addresses'), 'text', { v: V.neg(V.cidr) }), F('dest_ip', T('To addresses'), 'text', { v: V.neg(V.cidr) }),
          F('src_port', T('From ports'), 'text', { v: V.ports }), F('dest_port', T('To ports'), 'text', { v: V.ports }), F('snat_ip', T('New source address'), 'text', { v: V.ip, dep: function (v) { return v.target === 'SNAT'; } }),
          F('snat_port', T('New source port'), 'text', { v: V.ports, dep: function (v) { return v.target === 'SNAT'; } }), F('device', T('Outbound device'), 'text'), F('family', T('Address family'), 'select', { opts: FAMILY }), onOff] },
      { type: 'redirect', title: T('Other redirects (SNAT)'), remove: true, filter: function (s) { return (s.target || 'DNAT') !== 'DNAT'; }, label: function (s) { return s.name || T('(unnamed)'); },
        fields: [F('name', T('Name'), 'text'), F('target', T('Action'), 'select', { opts: [['SNAT', 'SNAT'], ['DNAT', 'DNAT']] }), F('src', T('From zone'), 'select', { opts: zones(d) }), F('dest', T('To zone'), 'select', { opts: zones(d) }),
          F('proto', T('Protocol'), 'text'), F('src_ip', T('From address'), 'text'), F('src_dip', T('New source address'), 'text'), F('src_dport', T('New source port'), 'text'), F('dest_ip', T('To address'), 'text'), F('dest_port', T('To port (destination)'), 'text'), onOff] },
      { type: 'ipset', title: T('IP sets'), add: true, remove: true, addLabel: T('IP set entry'), label: function (s) { return s.name || T('(new)'); },
        fields: [F('name', T('Name'), 'text', { req: true, v: V.name }), F('family', T('Address family'), 'select', { opts: [['', 'IPv4'], ['ipv4', T('IPv4 (explicit)')], ['ipv6', 'IPv6']] }),
          F('match', T('What to match'), 'list', { ph: 'src_ip', hint: 'src_ip, dest_ip, src_port, dest_port, src_mac, src_net, dest_net' }), F('entry', T('Entries'), 'list'),
          F('loadfile', T('Load entries from file'), 'text'), F('timeout', T('Entry timeout, s'), 'num'), F('maxelem', T('Maximum entries'), 'num'), F('counters', T('Counters'), 'bool', { def: '0' }), onOff] },
      { type: 'include', title: T('Custom rule includes'), add: true, remove: true, addLabel: T('include'), label: function (s) { return s.path || T('(new entry)'); },
        fields: [F('path', T('File path'), 'text', { req: true }), F('type', T('Type'), 'select', { opts: [['', T('script')], ['script', T('shell script')], ['nftables', T('nftables rules')], ['restore', 'iptables-restore']] }),
          F('position', T('nftables position'), 'text', { ph: 'table-append' }), F('chain', T('Chain'), 'text'), F('fw4_compatible', T('fw4 compatible'), 'bool', { def: '0' }), onOff] }
    ];
  });

  // ---------- UPnP ----------
  P.page('net/upnp', { group: G, title: 'UPnP', need: function (f) { return f.configs.indexOf('upnpd') >= 0; }, render: function (view) {
    return P.uciPage(view, [{ config: 'upnpd', sections: [
      { type: 'upnpd', title: T('Service'), single: true, label: function () { return T('Automatic port opening on request from devices'); }, fields: [
        F('enabled', T('Enable the service'), 'bool', { def: '0' }), F('enable_upnp', T('UPnP IGD protocol'), 'bool', { def: '1' }), F('enable_natpmp', T('NAT-PMP and PCP protocols'), 'bool', { def: '1' }),
        F('secure_mode', T('A device may open a port only to itself'), 'bool', { def: '1' }), F('igdv1', T('Compatibility with old devices (IGDv1)'), 'bool', { def: '0' }),
        F('log_output', T('Verbose log'), 'bool', { def: '0' }), F('download', T('Download speed, kbit/s'), 'num'), F('upload', T('Upload speed, kbit/s'), 'num'),
        F('internal_iface', T('Internal networks'), 'text', { ph: 'lan' }), F('external_iface', T('External network'), 'text', { ph: 'wan' }), F('port', T('Service port'), 'num', { v: V.range(1, 65535), ph: '5000' }),
        F('uuid', T('Device UUID'), 'text'), F('upnp_lease_file', T('Active forwards file'), 'text'), F('use_stun', T('Detect the external address via STUN'), 'bool', { def: '0' }),
        F('stun_host', T('STUN server'), 'text', { dep: function (v) { return v.use_stun === '1'; } }), F('stun_port', T('STUN port'), 'num', { dep: function (v) { return v.use_stun === '1'; } })] },
      { type: 'perm_rule', title: T('Permissions'), add: true, remove: true, sort: true, addLabel: T('rule'), fresh: { action: 'allow', ext_ports: '1024-65535', int_addr: '0.0.0.0/0', int_ports: '1024-65535' },
        hint: T('Checked top to bottom.'), label: function (s) { return (s.action === 'deny' ? T('deny') : T('accept')) + ' ' + (s.int_addr || '') + ' : ' + (s.int_ports || ''); }, note: function (s) { return s.comment || ''; },
        fields: [F('action', T('Action'), 'select', { opts: [['allow', T('accept')], ['deny', T('deny')]] }), F('ext_ports', T('External ports'), 'text', { v: V.ports }), F('int_addr', T('Device addresses'), 'text', { v: V.cidr }),
          F('int_ports', T('Device ports'), 'text', { v: V.ports }), F('comment', T('Comment'), 'text')] }
    ] }], { extra: function () {
      var box = h('div');
      function draw() {
        if (!P.has('luci.upnp')) { P.clear(box).appendChild(h('p', { cls: 'muted', text: T('The list of active forwards is not available on this router.') })); return; }
        P.soft('luci.upnp', 'get_status').then(function (r) {
          var rows = ((r || {}).rules || []).map(function (x) {
            return [x.descr || '—', x.host_hint || x.intaddr, x.proto, x.extport + ' → ' + x.intport, P.btn(T('Close'), function () { P.call('luci.upnp', 'delete_rule', { token: x.num + '' }).then(draw, P.fail); }, 'small')];
          });
          P.clear(box).appendChild(P.table([T('Application'), T('Device'), T('Protocol'), T('Ports'), ''], rows, T('No device has opened any ports right now.')));
        });
      }
      draw(); return P.card(T('Currently open ports'), box);
    } });
  } });

  // ---------- діагностика ----------
  P.page('net/diag', { group: G, title: T('Diagnostics'), render: function (view) {
    var host = h('input', { type: 'text', value: 'openwrt.org', 'aria-label': T('Address or hostname'), spellcheck: 'false' }), out = P.pre('');
    function run(cmds, params) {
      var t = host.value.trim();
      if (!/^[a-zA-Z0-9._:-]+$/.test(t)) return P.toast(T('Enter a site name or address'), 'bad');
      out.textContent = T('Running…');
      (function next(i) {
        return P.exec(cmds[i], params.concat([t]), 45000).catch(function (e) { if (i + 1 < cmds.length) return next(i + 1); throw e; });
      })(0).then(function (r) { out.textContent = (r.out + (r.err ? '\n' + r.err : '')).trim() || T('No answer (code ') + r.code + ')'; }, function (e) { out.textContent = e.message; });
    }
    P.clear(view).appendChild(P.card(null, h('div', 'row', host,
      P.btn('Ping', function () { run(['/bin/ping', '/usr/bin/ping'], ['-c', '5', '-W', '1']); }),
      P.btn('Ping IPv6', function () { run(['/bin/ping6', '/usr/bin/ping6', '/bin/ping'], ['-c', '5', '-W', '1']); }),
      P.btn(T('Route trace (traceroute)'), function () { run(['/bin/traceroute', '/usr/bin/traceroute'], ['-q', '1', '-w', '1', '-n', '-m', '20']); }),
      P.btn(T('DNS lookup'), function () { run(['/usr/bin/nslookup'], []); })), out));
  } });
})();
