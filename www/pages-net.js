/* Сторінки «Мережа»: інтерфейси, Wi-Fi, DHCP, DNS, маршрути, фаєрвол, UPnP, діагностика. */
'use strict';
(function () {
  var h = P.h, V = P.V, G = 'Мережа';
  // коротке оголошення поля: F('параметр', 'підпис', 'тип', {інше})
  function F(o, l, t, x) { var f = { o: o, l: l, t: t || 'text' }; if (x) Object.keys(x).forEach(function (k) { f[k] = x[k]; }); return f; }
  function names(list, type) { return (list || []).filter(function (s) { return s['.type'] === type; }).map(function (s) { return s['.name']; }); }
  function pick(arr, more) { return (more || []).concat(arr.map(function (n) { return [n, n]; })); }
  var POLICY = [['ACCEPT', 'дозволити'], ['REJECT', 'відхилити з відповіддю'], ['DROP', 'мовчки відкинути']];
  var FAMILY = [['', 'IPv4 та IPv6'], ['ipv4', 'лише IPv4'], ['ipv6', 'лише IPv6']];
  var PROTO = [['', 'TCP і UDP'], ['tcp udp', 'TCP і UDP (явно)'], ['tcp', 'TCP'], ['udp', 'UDP'], ['icmp', 'ICMP'], ['all', 'будь-який']];
  function isProto(list) { return function (v) { return list.indexOf(v.proto || '') >= 0; }; }

  // ---------- інтерфейси ----------
  P.page('net/ifaces', { group: G, title: 'Інтерфейси', render: function (view) {
    var status = h('div');
    function drawStatus() {
      return P.call('network.interface', 'dump').then(function (r) {
        var rows = (r.interface || []).map(function (i) {
          var a4 = (i['ipv4-address'] || []).map(function (a) { return a.address + '/' + a.mask; }), a6 = (i['ipv6-address'] || []).map(function (a) { return a.address + '/' + a.mask; });
          var act = function (cmd, label) { return P.btn(label, function () {
            P.confirm(label + ' «' + i.interface + '»?', 'Якщо ви підключені через цей інтерфейс, зв\u2019язок з роутером на мить зникне.', label).then(function (y) {
              if (y) P.exec('/sbin/' + cmd, [i.interface]).then(function () { P.toast('Готово'); setTimeout(drawStatus, 2500); }, P.fail);
            });
          }, 'small'); };
          return [i.interface, i.up ? h('span', { cls: 'ok', text: 'працює' }) : h('span', { cls: 'muted', text: 'вимкнено' }), i.proto, i.l3_device || i.device || '—',
            a4.concat(a6).join(', ') || '—', i.up ? P.dur(i.uptime) : '—', h('div', 'row', act('ifup', 'Перезапустити'), act('ifdown', 'Зупинити'))];
        });
        P.clear(status).appendChild(P.table(['Назва', 'Стан', 'Протокол', 'Пристрій', 'Адреси', 'Працює', 'Дії'], rows));
      });
    }
    drawStatus().catch(function () {});
    return P.uciPage(view, function (d) {
      var devs = names(d.network, 'device');
      return [{ config: 'network', sections: [
        { type: 'interface', title: 'Інтерфейси', add: true, remove: true, named: true, addLabel: 'інтерфейс', fresh: { proto: 'static' },
          note: function (s) { return (s.proto || '') + (s.ipaddr ? ' · ' + s.ipaddr : '') + (s.device ? ' · ' + s.device : ''); },
          fields: [
            F('proto', 'Протокол', 'select', { opts: [['static', 'статична адреса'], ['dhcp', 'DHCP (адресу видає провайдер)'], ['dhcpv6', 'DHCPv6'], ['pppoe', 'PPPoE (логін і пароль)'], ['none', 'без адреси']] }),
            F('device', 'Пристрій', 'text', { hint: 'Наприклад br-lan, wan, eth0.2' + (devs.length ? '. Описані нижче: ' + devs.join(', ') : '') }),
            F('ipaddr', 'Адреса IPv4', 'list', { v: V.cidr, ph: '192.168.1.1', dep: isProto(['static']) }),
            F('netmask', 'Маска', 'text', { v: V.ip4, ph: '255.255.255.0', dep: isProto(['static']) }),
            F('gateway', 'Шлюз', 'text', { v: V.ip4, dep: isProto(['static']) }),
            F('broadcast', 'Широкомовна адреса', 'text', { v: V.ip4, dep: isProto(['static']) }),
            F('ip6addr', 'Адреса IPv6', 'list', { v: V.cidr, dep: isProto(['static']) }),
            F('ip6gw', 'Шлюз IPv6', 'text', { v: V.ip6, dep: isProto(['static']) }),
            F('ip6assign', 'Довжина префікса IPv6 для цієї мережі', 'num', { ph: '60', dep: isProto(['static']) }),
            F('username', 'Логін PPPoE', 'text', { dep: isProto(['pppoe']) }),
            F('password', 'Пароль PPPoE', 'pass', { dep: isProto(['pppoe']) }),
            F('hostname', 'Назва, яку роутер повідомляє провайдеру', 'text', { dep: isProto(['dhcp']) }),
            F('reqaddress', 'Запит адреси IPv6', 'select', { opts: [['', 'типово (спробувати)'], ['try', 'спробувати'], ['force', 'вимагати'], ['none', 'не просити']], dep: isProto(['dhcpv6']) }),
            F('reqprefix', 'Запит префікса IPv6', 'text', { ph: 'auto', dep: isProto(['dhcpv6']) }),
            F('dns', 'Власні DNS-сервери', 'list', { v: V.ip, dep: function (v) { return v.proto !== 'none'; } }),
            F('peerdns', 'Брати DNS від провайдера', 'bool', { def: '1', dep: isProto(['dhcp', 'dhcpv6', 'pppoe']) }),
            F('defaultroute', 'Типовий маршрут через цей інтерфейс', 'bool', { def: '1', dep: isProto(['dhcp', 'dhcpv6', 'pppoe']) }),
            F('metric', 'Метрика маршруту', 'num', { ph: '0' }),
            F('mtu', 'MTU', 'num', { v: V.range(68, 9200), ph: '1500' }),
            F('macaddr', 'Підмінити MAC-адресу', 'text', { v: V.mac }),
            F('auto', 'Вмикати під час запуску', 'bool', { def: '1' }),
            F('delegate', 'Роздавати префікс IPv6 далі', 'bool', { def: '1' })
          ] },
        { type: 'device', title: 'Пристрої (мости, VLAN)', add: true, remove: true, addLabel: 'пристрій', label: function (s) { return s.name || '(без назви)'; },
          note: function (s) { return (s.type || 'мережевий порт') + (s.ports ? ' · ' + [].concat(s.ports).join(' ') : ''); },
          fields: [
            F('name', 'Назва', 'text', { req: true }),
            F('type', 'Вид', 'select', { opts: [['', 'звичайний порт'], ['bridge', 'міст (об\u2019єднує порти)'], ['8021q', 'VLAN 802.1q'], ['8021ad', 'VLAN 802.1ad'], ['macvlan', 'MAC VLAN'], ['veth', 'віртуальна пара']] }),
            F('ports', 'Порти моста', 'list', { ph: 'lan1', dep: function (v) { return v.type === 'bridge'; } }),
            F('ifname', 'Базовий пристрій', 'text', { dep: function (v) { return ['8021q', '8021ad', 'macvlan'].indexOf(v.type) >= 0; } }),
            F('vid', 'Номер VLAN', 'num', { v: V.range(1, 4094), dep: function (v) { return v.type === '8021q' || v.type === '8021ad'; } }),
            F('vlan_filtering', 'Фільтрація VLAN на мосту', 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('stp', 'Захист від петель (STP)', 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('igmp_snooping', 'IGMP snooping', 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('bridge_empty', 'Створювати міст навіть без портів', 'bool', { def: '0', dep: function (v) { return v.type === 'bridge'; } }),
            F('macaddr', 'MAC-адреса', 'text', { v: V.mac }), F('mtu', 'MTU', 'num', { v: V.range(68, 9200) }),
            F('ipv6', 'IPv6 на цьому пристрої', 'bool', { def: '1' })
          ] },
        { type: 'bridge-vlan', title: 'VLAN на мостах', add: true, remove: true, addLabel: 'VLAN', label: function (s) { return (s.device || '') + ' · VLAN ' + (s.vlan || ''); },
          fields: [F('device', 'Міст', 'select', { opts: pick(devs) }), F('vlan', 'Номер VLAN', 'num', { v: V.range(1, 4094), req: true }),
            F('ports', 'Порти', 'list', { ph: 'lan1:u*', hint: ':t з міткою, :u без мітки, * основний VLAN порту' })] },
        { type: 'globals', title: 'Загальне', single: true, fields: [F('ula_prefix', 'Внутрішній префікс IPv6 (ULA)', 'text'),
          F('packet_steering', 'Розподіл пакетів між ядрами', 'select', { opts: [['', 'типово'], ['0', 'вимкнено'], ['1', 'увімкнено'], ['2', 'увімкнено (усі ядра)']] })] }
      ] }];
    }, { configs: ['network'], intro: 'Зміна адреси чи протоколу мережі, через яку ви підключені, може обірвати зв\u2019язок: тоді роутер сам поверне попередні налаштування.',
      extra: function () { return P.card('Стан зараз', status); } });
  } });

  // ---------- Wi-Fi ----------
  var ENC = [['none', 'без пароля (відкрита)'], ['psk2', 'WPA2 (пароль)'], ['sae', 'WPA3 (пароль)'], ['sae-mixed', 'WPA2/WPA3 (пароль)'], ['psk-mixed', 'WPA/WPA2 (пароль)'],
    ['psk', 'WPA (застаріле)'], ['owe', 'OWE (шифрування без пароля)'], ['wpa2', 'WPA2 Enterprise'], ['wpa3', 'WPA3 Enterprise']];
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
            rows.push([i.ssid || i.ifname, h('span', { cls: 'mono', text: s.mac }), s.signal + ' дБм', ((s.rx || {}).rate / 1000 || 0).toFixed(0) + ' / ' + ((s.tx || {}).rate / 1000 || 0).toFixed(0) + ' Мбіт/с',
              P.has('hostapd.' + i.ifname) ? P.btn('Від\u2019єднати', function () {
                P.call('hostapd.' + i.ifname, 'del_client', { addr: s.mac, deauth: true, reason: 5, ban_time: 60000 }).then(function () { P.toast('Пристрій від\u2019єднано на хвилину'); setTimeout(drawLive, 1500); }, P.fail);
              }, 'small') : '']);
          }); });
          P.clear(live).appendChild(P.table(['Мережа', 'Пристрій', 'Сигнал', 'Прийом / передача', ''], rows, 'Зараз до Wi-Fi ніхто не підключений.'));
        });
      });
    }
    drawLive().catch(function () {});
    return P.uciPage(view, function (d) {
      var radios = names(d.wireless, 'wifi-device'), nets = names(d.network, 'interface').filter(function (n) { return n !== 'loopback'; });
      return [{ config: 'wireless', sections: [
        { type: 'wifi-iface', title: 'Мережі Wi-Fi', add: true, remove: true, addLabel: 'мережу', fresh: { mode: 'ap', encryption: 'psk2', network: 'lan', device: radios[0] || '' },
          label: function (s) { return s.ssid || '(без назви)'; },
          note: function (s) { return (s.device || '') + (s.disabled === '1' ? ' · вимкнено' : '') + (s.mode && s.mode !== 'ap' ? ' · ' + s.mode : ''); },
          fields: [
            F('ssid', 'Назва мережі (SSID)', 'text', { req: true, v: function (s) { return new TextEncoder().encode(s).length <= 32 ? null : 'не довше 32 байтів'; } }),
            F('encryption', 'Захист', 'select', { opts: ENC, def: 'none' }),
            F('key', 'Пароль Wi-Fi', 'pass', { v: V.wpa, dep: hasKey }),
            F('device', 'Радіо', 'select', { opts: pick(radios) }),
            F('mode', 'Режим', 'select', { opts: [['ap', 'точка доступу'], ['sta', 'клієнт (підключитись до іншої мережі)'], ['mesh', 'mesh 802.11s'], ['adhoc', 'ad-hoc'], ['monitor', 'монітор']], def: 'ap' }),
            F('network', 'До якої мережі роутера належить', 'select', { opts: pick(nets) }),
            F('disabled', 'Вимкнути цю мережу', 'bool', { def: '0' }),
            F('hidden', 'Приховати назву', 'bool', { def: '0' }),
            F('isolate', 'Ізолювати пристрої один від одного', 'bool', { def: '0' }),
            F('ieee80211w', 'Захист службових кадрів (802.11w)', 'select', { opts: [['', 'типово'], ['0', 'вимкнено'], ['1', 'за бажанням'], ['2', 'обов\u2019язково']] }),
            F('ieee80211r', 'Швидкий роумінг (802.11r)', 'bool', { def: '0' }),
            F('ieee80211k', 'Звіти про сусідів (802.11k)', 'bool', { def: '0' }),
            F('bss_transition', 'Підказки переходу (802.11v)', 'bool', { def: '0' }),
            F('wds', 'WDS (міст між точками)', 'bool', { def: '0' }),
            F('wmm', 'WMM (пріоритети трафіку)', 'bool', { def: '1' }),
            F('maxassoc', 'Найбільше пристроїв', 'num'),
            F('macfilter', 'Фільтр за MAC', 'select', { opts: [['', 'вимкнено'], ['allow', 'лише зі списку'], ['deny', 'усі, крім списку']] }),
            F('maclist', 'Список MAC', 'list', { v: V.mac, dep: function (v) { return v.macfilter === 'allow' || v.macfilter === 'deny'; } }),
            F('bssid', 'BSSID', 'text', { v: V.mac }), F('ifname', 'Назва інтерфейсу в системі', 'text')
          ] },
        { type: 'wifi-device', title: 'Радіомодулі', label: function (s) { return s['.name'] + ' · ' + ({ '2g': '2,4 ГГц', '5g': '5 ГГц', '6g': '6 ГГц' }[s.band] || s.band || ''); },
          note: function (s) { return 'канал ' + (s.channel || 'auto') + (s.disabled === '1' ? ' · вимкнено' : ''); },
          fields: [
            F('disabled', 'Вимкнути радіо', 'bool', { def: '0' }),
            F('channel', 'Канал', 'text', { ph: 'auto', hint: 'auto або номер каналу', v: function (s) { return s === 'auto' || /^\d+$/.test(s) ? null : 'auto або число'; } }),
            F('band', 'Діапазон', 'select', { opts: [['2g', '2,4 ГГц'], ['5g', '5 ГГц'], ['6g', '6 ГГц'], ['60g', '60 ГГц']] }),
            F('htmode', 'Ширина каналу', 'select', { opts: ['HT20', 'HT40', 'VHT20', 'VHT40', 'VHT80', 'VHT160', 'HE20', 'HE40', 'HE80', 'HE160', 'EHT20', 'EHT40', 'EHT80', 'EHT160', 'EHT320', 'NOHT'].map(function (x) { return [x, x]; }) }),
            F('country', 'Код країни', 'text', { ph: 'UA', v: function (s) { return /^[A-Z0-9]{2}$/.test(s) ? null : 'дві великі латинські літери, наприклад UA'; } }),
            F('txpower', 'Потужність, дБм', 'num', { v: V.range(0, 40), ph: 'найбільша дозволена' }),
            F('cell_density', 'Щільність мереж довкола', 'select', { opts: [['', 'типово'], ['0', 'не враховувати'], ['1', 'звичайна'], ['2', 'висока'], ['3', 'дуже висока']] }),
            F('noscan', 'Широкий канал навіть поруч із сусідами', 'bool', { def: '0' }),
            F('channels', 'Дозволені канали для auto', 'text', { ph: '1 6 11' })
          ] }
      ] }];
    }, { configs: ['wireless', 'network'], extra: function () {
      return P.card('Підключені пристрої', live, h('div', 'row', P.btn('Оновити', function () { drawLive().catch(P.fail); }, 'small'),
        P.btn('Перезапустити Wi-Fi', function () {
          P.confirm('Перезапустити Wi-Fi?', 'Усі пристрої на Wi-Fi від\u2019єднаються на кілька секунд.', 'Перезапустити').then(function (y) { if (y) P.exec('/sbin/wifi', ['reload']).then(function () { P.toast('Wi-Fi перезапускається'); }, P.fail); });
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
  P.page('net/dhcp', { group: G, title: 'DHCP і адреси', need: function (f) { return f.configs.indexOf('dhcp') >= 0; }, render: function (view) {
    return P.uciPage(view, function (d, ls) {
      var nets = names(d.network, 'interface').filter(function (n) { return n !== 'loopback'; });
      return [{ config: 'dhcp', sections: [
        { type: 'host', title: 'Закріплені адреси', add: true, remove: true, addLabel: 'пристрій', hint: 'Пристрій з цією MAC-адресою завжди отримуватиме ту саму адресу.',
          label: function (s) { return s.name || s.ip || '(новий)'; }, note: function (s) { return [].concat(s.mac || []).join(' ') + (s.ip ? ' → ' + s.ip : ''); },
          fields: [F('name', 'Назва', 'text', { v: V.host }), F('mac', 'MAC-адреса', 'list', { v: V.mac }), F('ip', 'Адреса IPv4', 'text', { v: function (s) { return s === 'ignore' ? null : V.ip4(s); } }),
            F('leasetime', 'Термін оренди', 'text', { ph: '12h' }), F('duid', 'DUID (для IPv6)', 'text'), F('hostid', 'Хвіст адреси IPv6', 'text'), F('dns', 'Додати назву в DNS', 'bool', { def: '0' })] },
        { type: 'dhcp', title: 'Роздавання адрес у мережах', add: true, remove: true, named: true, addLabel: 'мережу', label: function (s) { return s.interface || s['.name']; },
          note: function (s) { return s.ignore === '1' ? 'вимкнено' : 'з ' + (s.start || '100') + ', штук ' + (s.limit || '150') + ', на ' + (s.leasetime || '12h'); },
          fields: [F('interface', 'Мережа', 'select', { opts: pick(nets) }), F('ignore', 'Не роздавати адреси в цій мережі', 'bool', { def: '0' }),
            F('start', 'Перша адреса (номер у мережі)', 'num', { ph: '100' }), F('limit', 'Скільки адрес', 'num', { ph: '150' }), F('leasetime', 'Термін оренди', 'text', { ph: '12h', v: function (s) { return /^(\d+[smhdw]?|infinite)$/.test(s) ? null : 'наприклад 12h, 30m чи infinite'; } }),
            F('dhcpv4', 'DHCPv4', 'select', { opts: [['', 'типово'], ['server', 'сервер'], ['disabled', 'вимкнено']] }),
            F('dhcpv6', 'DHCPv6', 'select', { opts: [['', 'типово'], ['server', 'сервер'], ['relay', 'переспрямування'], ['hybrid', 'гібрид'], ['disabled', 'вимкнено']] }),
            F('ra', 'Оголошення маршрутизатора IPv6', 'select', { opts: [['', 'типово'], ['server', 'сервер'], ['relay', 'переспрямування'], ['hybrid', 'гібрид'], ['disabled', 'вимкнено']] }),
            F('ra_flags', 'Прапорці RA', 'list', { ph: 'managed-config' }), F('dhcp_option', 'Додаткові параметри DHCP', 'list', { ph: '6,192.168.1.1', hint: 'номер,значення; наприклад 6 задає DNS-сервери' }),
            F('dns', 'DNS-сервери IPv6 для клієнтів', 'list'), F('force', 'Роздавати, навіть якщо в мережі є інший DHCP', 'bool', { def: '0' })] },
        { type: 'odhcpd', title: 'Служба IPv6 (odhcpd)', fields: [F('maindhcp', 'Роздавати й IPv4 цією службою', 'bool', { def: '0' }), F('leasefile', 'Файл оренд', 'text'), F('loglevel', 'Докладність журналу', 'num', { v: V.range(0, 7) })] }
      ] }];
    }, { configs: ['dhcp', 'network'], prepare: function () { return leases(); }, extra: function (d, ls) {
      var hosts = (d.dhcp || []).filter(function (s) { return s['.type'] === 'host'; });
      var rows = (ls || []).map(function (l) {
        var fixed = hosts.some(function (x) { return [].concat(x.mac || []).some(function (m) { return String(m).toLowerCase() === String(l.mac).toLowerCase(); }); });
        return [l.name || '—', h('span', { cls: 'mono', text: l.ip }), h('span', { cls: 'mono', text: l.mac }), l.left < 0 ? 'безстроково' : P.dur(l.left),
          fixed ? h('span', { cls: 'tag', text: 'закріплено' }) : P.btn('Закріпити', function () {
            var v = { mac: [l.mac], ip: l.ip }; if (l.name && !V.host(l.name)) v.name = l.name;
            P.apply([['uci', 'add', { config: 'dhcp', type: 'host', values: v }]]).then(function (ok) { if (ok) P.pages['net/dhcp'].render(view); });
          }, 'small')];
      });
      return P.card('Видані адреси', P.table(['Назва', 'Адреса', 'MAC', 'Лишилось', ''], rows, 'Роутер ще нікому не видав адрес.'));
    } });
  } });

  // ---------- DNS ----------
  P.page('net/dns', { group: G, title: 'DNS', need: function (f) { return f.configs.indexOf('dhcp') >= 0; }, render: function (view) {
    return P.uciPage(view, [{ config: 'dhcp', sections: [
      { type: 'dnsmasq', title: 'Служба DNS (dnsmasq)', single: true, label: function (s) { return s['.anonymous'] ? 'Основні налаштування' : s['.name']; },
        fields: [F('server', 'Куди пересилати запити', 'list', { ph: '1.1.1.1', hint: 'Порожньо: сервери провайдера. Можна /домен/адреса' }),
          F('noresolv', 'Не брати сервери провайдера', 'bool', { def: '0' }), F('strictorder', 'Питати сервери строго по черзі', 'bool', { def: '0' }),
          F('domain', 'Домен локальної мережі', 'text', { ph: 'lan' }), F('local', 'Не пересилати запити цього домену', 'text', { ph: '/lan/' }),
          F('expandhosts', 'Додавати домен до назв пристроїв', 'bool', { def: '0' }), F('authoritative', 'Єдиний DHCP-сервер у мережі', 'bool', { def: '0' }),
          F('rebind_protection', 'Захист від DNS rebinding', 'bool', { def: '1' }), F('rebind_localhost', 'Дозволити відповіді 127.0.0.0/8', 'bool', { def: '0' }),
          F('rebind_domain', 'Домени, яким дозволено приватні адреси', 'list'), F('domainneeded', 'Не пересилати назви без домену', 'bool', { def: '0' }),
          F('boguspriv', 'Не пересилати зворотні запити приватних адрес', 'bool', { def: '0' }), F('localservice', 'Відповідати лише своїм мережам', 'bool', { def: '1' }),
          F('filter_aaaa', 'Прибирати відповіді IPv6', 'bool', { def: '0' }), F('filter_a', 'Прибирати відповіді IPv4', 'bool', { def: '0' }),
          F('address', 'Власні відповіді', 'list', { ph: '/example.lan/192.168.1.5' }), F('cachesize', 'Розмір кешу (записів)', 'num', { ph: '1000' }),
          F('port', 'Порт DNS', 'num', { v: V.range(0, 65535), ph: '53' }), F('logqueries', 'Писати запити в журнал', 'bool', { def: '0' }),
          F('addnhosts', 'Додаткові файли hosts', 'list'), F('interface', 'Слухати лише на інтерфейсах', 'list'), F('notinterface', 'Не слухати на інтерфейсах', 'list'),
          F('readethers', 'Читати /etc/ethers', 'bool', { def: '0' }), F('leasefile', 'Файл оренд', 'text'), F('resolvfile', 'Файл із серверами провайдера', 'text'),
          F('dnsforwardmax', 'Найбільше одночасних запитів', 'num'), F('ednspacket_max', 'Найбільший пакет EDNS', 'num')] },
      { type: 'domain', title: 'Власні назви', add: true, remove: true, addLabel: 'назву', label: function (s) { return s.name || '(нова)'; }, note: function (s) { return s.ip ? '→ ' + s.ip : ''; },
        fields: [F('name', 'Назва', 'text', { req: true, v: V.host }), F('ip', 'Адреса', 'text', { req: true, v: V.ip })] },
      { type: 'cname', title: 'Псевдоніми (CNAME)', add: true, remove: true, addLabel: 'псевдонім', label: function (s) { return s.cname || '(новий)'; }, note: function (s) { return s.target ? '→ ' + s.target : ''; },
        fields: [F('cname', 'Псевдонім', 'text', { req: true, v: V.host }), F('target', 'Справжня назва', 'text', { req: true, v: V.host })] }
    ] }]);
  } });

  // ---------- маршрути ----------
  P.page('net/routes', { group: G, title: 'Маршрути', render: function (view) {
    var now = h('div', 'stack');
    Promise.all([P.exec('/sbin/ip', ['-4', 'route', 'show', 'table', 'all']), P.exec('/sbin/ip', ['-6', 'route', 'show', 'table', 'all']), P.exec('/sbin/ip', ['-4', 'neigh', 'show'])]).then(function (r) {
      now.appendChild(h('details', 'more', h('summary', { text: 'Чинні маршрути IPv4' }), P.pre(r[0].out || r[0].err)));
      now.appendChild(h('details', 'more', h('summary', { text: 'Чинні маршрути IPv6' }), P.pre(r[1].out || r[1].err)));
      now.appendChild(h('details', 'more', h('summary', { text: 'Сусіди (ARP)' }), P.pre(r[2].out || r[2].err)));
    }).catch(function (e) { now.appendChild(h('p', { cls: 'muted', text: 'Чинні маршрути недоступні: ' + e.message })); });
    return P.uciPage(view, function (d) {
      var nets = pick(names(d.network, 'interface'));
      function route(type, title, v) {
        return { type: type, title: title, add: true, remove: true, addLabel: 'маршрут', label: function (s) { return s.target || '(новий)'; }, note: function (s) { return (s.gateway ? 'через ' + s.gateway : '') + (s.interface ? ' · ' + s.interface : ''); },
          fields: [F('interface', 'Інтерфейс', 'select', { opts: nets }), F('target', 'Куди (мережа)', 'text', { req: true, v: V.cidr, ph: v === 4 ? '10.0.0.0/8' : '2001:db8::/32' }),
            v === 4 ? F('netmask', 'Маска', 'text', { v: V.ip4 }) : null, F('gateway', 'Через шлюз', 'text', { v: v === 4 ? V.ip4 : V.ip6 }), F('metric', 'Метрика', 'num'), F('mtu', 'MTU', 'num'),
            F('table', 'Таблиця', 'text'), F('source', 'Адреса джерела', 'text', { v: V.ip }), F('onlink', 'Шлюз напряму на лінії', 'bool', { def: '0' }),
            F('type', 'Вид', 'select', { opts: [['', 'звичайний'], ['unicast', 'unicast'], ['local', 'local'], ['blackhole', 'відкидати мовчки'], ['unreachable', 'недосяжно'], ['prohibit', 'заборонено']] }),
            F('disabled', 'Вимкнути', 'bool', { def: '0' })].filter(Boolean) };
      }
      function rule(type, title) {
        return { type: type, title: title, add: true, remove: true, sort: true, addLabel: 'правило', label: function (s) { return (s.src || 'будь-звідки') + ' → ' + (s.dest || 'будь-куди'); }, note: function (s) { return s.lookup ? 'таблиця ' + s.lookup : ''; },
          fields: [F('in', 'Вхідний інтерфейс', 'select', { opts: [['', 'будь-який']].concat(nets) }), F('out', 'Вихідний інтерфейс', 'select', { opts: [['', 'будь-який']].concat(nets) }),
            F('src', 'Звідки', 'text', { v: V.cidr }), F('dest', 'Куди', 'text', { v: V.cidr }), F('lookup', 'Таблиця маршрутів', 'text'), F('priority', 'Пріоритет', 'num'),
            F('mark', 'Мітка пакета', 'text'), F('invert', 'Навпаки (не збігається)', 'bool', { def: '0' }), F('disabled', 'Вимкнути', 'bool', { def: '0' })] };
      }
      return [{ config: 'network', sections: [route('route', 'Власні маршрути IPv4', 4), route('route6', 'Власні маршрути IPv6', 6), rule('rule', 'Правила вибору таблиці IPv4'), rule('rule6', 'Правила вибору таблиці IPv6')] }];
    }, { configs: ['network'], extra: function () { return P.card('Що діє зараз', now); } });
  } });

  // ---------- фаєрвол ----------
  var fwNeed = function (f) { return f.configs.indexOf('firewall') >= 0; };
  function zones(d, any) { return (any ? [['', any]] : []).concat(d.firewall.filter(function (s) { return s['.type'] === 'zone'; }).map(function (s) { return [s.name, s.name]; })); }
  var onOff = F('enabled', 'Увімкнено', 'bool', { def: '1' });
  function fwPage(path, title, build, intro) {
    P.page(path, { group: 'Фаєрвол', title: title, need: fwNeed, render: function (view) {
      return P.uciPage(view, function (d) { return [{ config: 'firewall', sections: build(d) }]; }, { configs: ['firewall', 'network'], intro: intro });
    } });
  }
  fwPage('fw/zones', 'Зони й загальне', function (d) {
    var nets = names(d.network, 'interface');
    return [
      { type: 'defaults', title: 'Загальні правила', single: true, label: function () { return 'Типова поведінка'; }, fields: [
        F('input', 'Вхідні до роутера', 'select', { opts: POLICY, def: 'REJECT' }), F('output', 'Вихідні з роутера', 'select', { opts: POLICY, def: 'ACCEPT' }), F('forward', 'Транзит між зонами', 'select', { opts: POLICY, def: 'REJECT' }),
        F('synflood_protect', 'Захист від SYN-flood', 'bool', { def: '0' }), F('drop_invalid', 'Відкидати хибні пакети', 'bool', { def: '0' }),
        F('flow_offloading', 'Програмне прискорення (flow offloading)', 'bool', { def: '0' }),
        F('flow_offloading_hw', 'Апаратне прискорення', 'bool', { def: '0', dep: function (v) { return v.flow_offloading === '1'; } })] },
      { type: 'zone', title: 'Зони', add: true, remove: true, addLabel: 'зону', fresh: { input: 'REJECT', output: 'ACCEPT', forward: 'REJECT' }, label: function (s) { return s.name || '(нова)'; },
        note: function (s) { return [].concat(s.network || []).join(' ') + (s.masq === '1' ? ' · NAT' : ''); }, fields: [
          F('name', 'Назва', 'text', { req: true, v: function (s) { return V.name(s) || (s.length > 11 ? 'не довше 11 символів' : null); } }),
          F('network', 'Мережі зони', 'list', { ph: nets[0] || 'lan', hint: 'Є такі: ' + nets.join(', ') }),
          F('input', 'Вхідні до роутера', 'select', { opts: POLICY }), F('output', 'Вихідні з роутера', 'select', { opts: POLICY }), F('forward', 'Транзит усередині зони', 'select', { opts: POLICY }),
          F('masq', 'NAT (підміна адреси на виході)', 'bool', { def: '0' }), F('mtu_fix', 'Виправляти MSS', 'bool', { def: '0' }), F('masq6', 'NAT для IPv6', 'bool', { def: '0' }),
          F('family', 'Сімейство адрес', 'select', { opts: FAMILY }), F('device', 'Пристрої напряму', 'list'), F('subnet', 'Підмережі напряму', 'list', { v: V.neg(V.cidr) }),
          F('masq_src', 'NAT лише для джерел', 'list'), F('masq_dest', 'NAT лише для призначень', 'list'), F('log', 'Писати відкинуте в журнал', 'bool', { def: '0' })] },
      { type: 'forwarding', title: 'Дозволені переходи між зонами', add: true, remove: true, addLabel: 'перехід', label: function (s) { return (s.src || '?') + ' → ' + (s.dest || '?'); },
        fields: [F('src', 'Із зони', 'select', { opts: zones(d) }), F('dest', 'У зону', 'select', { opts: zones(d) }), F('family', 'Сімейство адрес', 'select', { opts: FAMILY }), onOff] }
    ];
  });
  fwPage('fw/forwards', 'Проброс портів', function (d) {
    return [{ type: 'redirect', title: 'Проброс портів', add: true, remove: true, sort: true, addLabel: 'проброс', fresh: { target: 'DNAT', src: 'wan', dest: 'lan', proto: 'tcp udp' },
      filter: function (s) { return (s.target || 'DNAT') === 'DNAT'; }, label: function (s) { return s.name || '(без назви)'; },
      note: function (s) { return (s.src_dport || '') + ' → ' + (s.dest_ip || '') + (s.dest_port ? ':' + s.dest_port : '') + (s.enabled === '0' ? ' · вимкнено' : ''); },
      fields: [F('name', 'Назва', 'text'), F('proto', 'Протокол', 'select', { opts: PROTO, def: 'tcp udp' }), F('src', 'Із зони', 'select', { opts: zones(d) }),
        F('src_dport', 'Зовнішній порт', 'text', { v: V.ports, req: true }), F('dest', 'У зону', 'select', { opts: zones(d) }), F('dest_ip', 'На адресу в мережі', 'text', { v: V.ip, req: true }),
        F('dest_port', 'На порт', 'text', { v: V.ports, hint: 'Порожньо: той самий порт' }), F('src_ip', 'Лише від адреси', 'text', { v: V.neg(V.cidr) }), F('src_dip', 'Лише на зовнішню адресу', 'text', { v: V.neg(V.cidr) }),
        F('src_port', 'Лише з порту джерела', 'text', { v: V.ports }), F('src_mac', 'Лише від MAC', 'list', { v: V.mac }),
        F('reflection', 'Доступ за зовнішньою адресою зсередини', 'bool', { def: '1' }), F('family', 'Сімейство адрес', 'select', { opts: FAMILY }), F('target', 'Дія', 'select', { opts: [['DNAT', 'проброс (DNAT)']] }), onOff] }];
  }, 'Відкриває пристрій з домашньої мережі для доступу ззовні.');
  fwPage('fw/rules', 'Правила трафіку', function (d) {
    return [{ type: 'rule', title: 'Правила', add: true, remove: true, sort: true, addLabel: 'правило', fresh: { target: 'ACCEPT', src: 'wan' }, label: function (s) { return s.name || '(без назви)'; },
      note: function (s) { return (s.src || 'роутер') + ' → ' + (s.dest || 'роутер') + (s.dest_port ? ':' + s.dest_port : '') + ' · ' + (s.target || 'ACCEPT') + (s.enabled === '0' ? ' · вимкнено' : ''); },
      hint: 'Правила діють згори донизу: перше, що підійшло, вирішує.',
      fields: [F('name', 'Назва', 'text'), F('target', 'Дія', 'select', { opts: POLICY.concat([['NOTRACK', 'не відстежувати'], ['MARK', 'поставити мітку'], ['DSCP', 'змінити DSCP'], ['HELPER', 'помічник з\u2019єднань']]) }),
        F('proto', 'Протокол', 'list', { ph: 'tcp', hint: 'Порожньо: TCP і UDP' }), F('src', 'Із зони', 'select', { opts: zones(d, 'з самого роутера') }), F('dest', 'У зону', 'select', { opts: zones(d, 'до самого роутера') }),
        F('src_ip', 'Від адрес', 'list', { v: V.neg(V.cidr) }), F('src_port', 'З портів', 'text', { v: V.ports }), F('src_mac', 'Від MAC', 'list', { v: V.mac }),
        F('dest_ip', 'До адрес', 'list', { v: V.neg(V.cidr) }), F('dest_port', 'До портів', 'text', { v: V.ports }), F('icmp_type', 'Види ICMP', 'list', { ph: 'echo-request' }),
        F('family', 'Сімейство адрес', 'select', { opts: FAMILY }), F('limit', 'Обмеження частоти', 'text', { ph: '10/minute' }), F('set_mark', 'Мітка', 'text', { dep: function (v) { return v.target === 'MARK'; } }),
        F('device', 'Пристрій', 'text'), F('direction', 'Напрямок для пристрою', 'select', { opts: [['', 'не задано'], ['in', 'вхід'], ['out', 'вихід']] }), F('ipset', 'Набір адрес', 'text'),
        F('weekdays', 'Дні тижня', 'text', { ph: 'Mon Tue' }), F('start_time', 'Початок (гг:хх:сс)', 'text'), F('stop_time', 'Кінець (гг:хх:сс)', 'text'), F('log', 'Писати в журнал', 'bool', { def: '0' }), onOff] }];
  });
  fwPage('fw/nat', 'NAT, набори, вставки', function (d) {
    return [
      { type: 'nat', title: 'Правила NAT (підміна адреси джерела)', add: true, remove: true, sort: true, addLabel: 'правило', fresh: { target: 'MASQUERADE', src: 'wan' }, label: function (s) { return s.name || '(без назви)'; },
        fields: [F('name', 'Назва', 'text'), F('target', 'Дія', 'select', { opts: [['MASQUERADE', 'підмінити адресою інтерфейсу'], ['SNAT', 'підмінити заданою адресою'], ['ACCEPT', 'не підміняти']] }),
          F('src', 'Вихідна зона', 'select', { opts: zones(d, 'будь-яка') }), F('proto', 'Протокол', 'list', { ph: 'all' }), F('src_ip', 'Від адрес', 'text', { v: V.neg(V.cidr) }), F('dest_ip', 'До адрес', 'text', { v: V.neg(V.cidr) }),
          F('src_port', 'З портів', 'text', { v: V.ports }), F('dest_port', 'До портів', 'text', { v: V.ports }), F('snat_ip', 'Нова адреса джерела', 'text', { v: V.ip, dep: function (v) { return v.target === 'SNAT'; } }),
          F('snat_port', 'Новий порт джерела', 'text', { v: V.ports, dep: function (v) { return v.target === 'SNAT'; } }), F('device', 'Вихідний пристрій', 'text'), F('family', 'Сімейство адрес', 'select', { opts: FAMILY }), onOff] },
      { type: 'redirect', title: 'Інші перенаправлення (SNAT)', remove: true, filter: function (s) { return (s.target || 'DNAT') !== 'DNAT'; }, label: function (s) { return s.name || '(без назви)'; },
        fields: [F('name', 'Назва', 'text'), F('target', 'Дія', 'select', { opts: [['SNAT', 'SNAT'], ['DNAT', 'DNAT']] }), F('src', 'Із зони', 'select', { opts: zones(d) }), F('dest', 'У зону', 'select', { opts: zones(d) }),
          F('proto', 'Протокол', 'text'), F('src_ip', 'Від адреси', 'text'), F('src_dip', 'Нова адреса джерела', 'text'), F('src_dport', 'Новий порт джерела', 'text'), F('dest_ip', 'До адреси', 'text'), F('dest_port', 'До порту', 'text'), onOff] },
      { type: 'ipset', title: 'Набори адрес', add: true, remove: true, addLabel: 'набір', label: function (s) { return s.name || '(новий)'; },
        fields: [F('name', 'Назва', 'text', { req: true, v: V.name }), F('family', 'Сімейство адрес', 'select', { opts: [['', 'IPv4'], ['ipv4', 'IPv4 (явно)'], ['ipv6', 'IPv6']] }),
          F('match', 'Що порівнювати', 'list', { ph: 'src_ip', hint: 'src_ip, dest_ip, src_port, dest_port, src_mac, src_net, dest_net' }), F('entry', 'Записи', 'list'),
          F('loadfile', 'Брати записи з файла', 'text'), F('timeout', 'Термін життя запису, с', 'num'), F('maxelem', 'Найбільше записів', 'num'), F('counters', 'Лічильники', 'bool', { def: '0' }), onOff] },
      { type: 'include', title: 'Вставки власних правил', add: true, remove: true, addLabel: 'вставку', label: function (s) { return s.path || '(нова)'; },
        fields: [F('path', 'Шлях до файла', 'text', { req: true }), F('type', 'Вид', 'select', { opts: [['', 'сценарій (script)'], ['script', 'сценарій'], ['nftables', 'правила nftables'], ['restore', 'iptables-restore']] }),
          F('position', 'Місце для nftables', 'text', { ph: 'table-append' }), F('chain', 'Ланцюжок', 'text'), F('fw4_compatible', 'Сумісно з fw4', 'bool', { def: '0' }), onOff] }
    ];
  });

  // ---------- UPnP ----------
  P.page('net/upnp', { group: G, title: 'UPnP', need: function (f) { return f.configs.indexOf('upnpd') >= 0; }, render: function (view) {
    return P.uciPage(view, [{ config: 'upnpd', sections: [
      { type: 'upnpd', title: 'Служба', single: true, label: function () { return 'Автоматичне відкриття портів на запит пристроїв'; }, fields: [
        F('enabled', 'Увімкнути службу', 'bool', { def: '0' }), F('enable_upnp', 'Протокол UPnP IGD', 'bool', { def: '1' }), F('enable_natpmp', 'Протоколи NAT-PMP і PCP', 'bool', { def: '1' }),
        F('secure_mode', 'Пристрій може відкривати порт лише на себе', 'bool', { def: '1' }), F('igdv1', 'Сумісність зі старими пристроями (IGDv1)', 'bool', { def: '0' }),
        F('log_output', 'Докладний журнал', 'bool', { def: '0' }), F('download', 'Швидкість прийому, кбіт/с', 'num'), F('upload', 'Швидкість передачі, кбіт/с', 'num'),
        F('internal_iface', 'Внутрішні мережі', 'text', { ph: 'lan' }), F('external_iface', 'Зовнішня мережа', 'text', { ph: 'wan' }), F('port', 'Порт служби', 'num', { v: V.range(1, 65535), ph: '5000' }),
        F('uuid', 'UUID пристрою', 'text'), F('upnp_lease_file', 'Файл активних пробросів', 'text'), F('use_stun', 'Визначати зовнішню адресу через STUN', 'bool', { def: '0' }),
        F('stun_host', 'Сервер STUN', 'text', { dep: function (v) { return v.use_stun === '1'; } }), F('stun_port', 'Порт STUN', 'num', { dep: function (v) { return v.use_stun === '1'; } })] },
      { type: 'perm_rule', title: 'Дозволи', add: true, remove: true, sort: true, addLabel: 'правило', fresh: { action: 'allow', ext_ports: '1024-65535', int_addr: '0.0.0.0/0', int_ports: '1024-65535' },
        hint: 'Діють згори донизу.', label: function (s) { return (s.action === 'deny' ? 'заборонити' : 'дозволити') + ' ' + (s.int_addr || '') + ' : ' + (s.int_ports || ''); }, note: function (s) { return s.comment || ''; },
        fields: [F('action', 'Дія', 'select', { opts: [['allow', 'дозволити'], ['deny', 'заборонити']] }), F('ext_ports', 'Зовнішні порти', 'text', { v: V.ports }), F('int_addr', 'Адреси пристроїв', 'text', { v: V.cidr }),
          F('int_ports', 'Порти пристроїв', 'text', { v: V.ports }), F('comment', 'Примітка', 'text')] }
    ] }], { extra: function () {
      var box = h('div');
      function draw() {
        if (!P.has('luci.upnp')) { P.clear(box).appendChild(h('p', { cls: 'muted', text: 'Перелік активних пробросів на цьому роутері недоступний.' })); return; }
        P.soft('luci.upnp', 'get_status').then(function (r) {
          var rows = ((r || {}).rules || []).map(function (x) {
            return [x.descr || '—', x.host_hint || x.intaddr, x.proto, x.extport + ' → ' + x.intport, P.btn('Закрити', function () { P.call('luci.upnp', 'delete_rule', { token: x.num + '' }).then(draw, P.fail); }, 'small')];
          });
          P.clear(box).appendChild(P.table(['Програма', 'Пристрій', 'Протокол', 'Порти', ''], rows, 'Зараз жоден пристрій не відкрив портів.'));
        });
      }
      draw(); return P.card('Відкриті зараз порти', box);
    } });
  } });

  // ---------- діагностика ----------
  P.page('net/diag', { group: G, title: 'Діагностика', render: function (view) {
    var host = h('input', { type: 'text', value: 'openwrt.org', 'aria-label': 'Адреса або назва', spellcheck: 'false' }), out = P.pre('');
    function run(cmds, params) {
      var t = host.value.trim();
      if (!/^[a-zA-Z0-9._:-]+$/.test(t)) return P.toast('Введіть назву сайту або адресу', 'bad');
      out.textContent = 'Виконую…';
      (function next(i) {
        return P.exec(cmds[i], params.concat([t]), 45000).catch(function (e) { if (i + 1 < cmds.length) return next(i + 1); throw e; });
      })(0).then(function (r) { out.textContent = (r.out + (r.err ? '\n' + r.err : '')).trim() || 'Відповіді немає (код ' + r.code + ')'; }, function (e) { out.textContent = e.message; });
    }
    P.clear(view).appendChild(P.card(null, h('div', 'row', host,
      P.btn('Ping', function () { run(['/bin/ping', '/usr/bin/ping'], ['-c', '5', '-W', '1']); }),
      P.btn('Ping IPv6', function () { run(['/bin/ping6', '/usr/bin/ping6', '/bin/ping'], ['-c', '5', '-W', '1']); }),
      P.btn('Шлях (traceroute)', function () { run(['/bin/traceroute', '/usr/bin/traceroute'], ['-q', '1', '-w', '1', '-n', '-m', '20']); }),
      P.btn('Запит DNS', function () { run(['/usr/bin/nslookup'], []); })), out));
  } });
})();
