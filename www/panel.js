/* Панель роутера: лише показує стан. Дані бере у служб, які на OpenWrt уже працюють (rpcd через /ubus),
   тими самими викликами, що й LuCI. Нічого не записує й не змінює.
   Навантаження на роутер виміряно на MT7621 (tools/measure.sh), опитування складено за цими числами:
   раз на 3 с лише стан інтернету й лічильники потрібних портів (два виклики), раз на 15 с пристрої, пам'ять і навантаження,
   раз на 5 хв те, що майже не змінюється (опис Wi-Fi, перелік мережевих пристроїв). Усе одним запитом за раз:
   у вебсервера роутера кожен виклик коштує близько 2,3 мс, тож зайвих викликів тут немає.
   На прихованій вкладці або паузі запитів немає; запит, на який роутер не відповів за 10 с, скасовується. */
'use strict';
(function () {
  var UBUS = '/ubus', ZERO = '00000000000000000000000000000000';
  var FAST = 3000, SLOW_EVERY = 5, RARE = 300000, TIMEOUT = 10000, HIST = 20, KEY = 'panel.sid';
  var $ = function (id) { return document.getElementById(id); };
  var nf0 = new Intl.NumberFormat(I18N.lang, { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat(I18N.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat(I18N.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  var S = { sid: null, timer: null, ageTimer: null, tick: 0, fails: 0, paused: false, last: 0,
            prev: null, hist: [], lan: [], devs: [], nets: [], want: [], kind: null, rareAt: 0, gen: 0, ac: null };
  var SIG = {}, STALE = {};

  // ---------- виклики ----------
  function AuthError() {}
  // виклик = [об'єкт, метод, параметри, soft]; soft: відмову в доступі вважати "немає даних", а не кінцем сеансу
  // poll: запит опитування; його скасовує stop(), щоб після паузи чи виходу не лишалось запитів у дорозі
  function ubus(calls, poll) {
    var body = calls.map(function (c, i) {
      return { jsonrpc: '2.0', id: i, method: 'call', params: [S.sid || ZERO, c[0], c[1], c[2] || {}] };
    });
    // зайнятий роутер може не відповісти: тоді запит скасовуємо, щоб опитування не завмерло назавжди
    var ac = new AbortController(), tm = setTimeout(function () { ac.abort(); }, TIMEOUT);
    if (poll) S.ac = ac;
    return fetch(UBUS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: ac.signal })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (arr) { clearTimeout(tm); return arr; }, function (e) { clearTimeout(tm); throw e; })
      .then(function (arr) {
        var out = new Array(calls.length).fill(null);
        (Array.isArray(arr) ? arr : [arr]).forEach(function (x) {
          if (x.error && x.error.code === -32002) { if (calls[x.id] && calls[x.id][3]) return; throw new AuthError(); }
          if (x.result && x.result[0] === 0) out[x.id] = x.result[1] || {};
        });
        return out;
      });
  }

  // ---------- формат ----------
  function rate(bps) {
    if (!(bps >= 0)) return '—';
    if (bps < 1e6) return nf0.format(bps / 1e3) + T(' kbit/s');
    return nf1.format(bps / 1e6) + T(' Mbit/s');
  }
  function bytes(n) {
    if (!(n >= 0)) return '—';
    if (n < 1048576) return nf0.format(n / 1024) + T(' KB');
    if (n < 1073741824) return nf1.format(n / 1048576) + T(' MB');
    return nf2.format(n / 1073741824) + T(' GB');
  }
  function dur(s) {
    if (!(s >= 0)) return '—';
    var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    if (d) return d + T(' d ') + h + T(' h');
    if (h) return h + T(' h ') + m + T(' min');
    if (m) return m + T(' min');
    return Math.floor(s) + T(' s');
  }
  function ip2int(ip) {
    var p = String(ip).split('.'); if (p.length !== 4) return null;
    return ((+p[0] << 24) | (+p[1] << 16) | (+p[2] << 8) | +p[3]) >>> 0;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;   // лише textContent: назви пристроїв надходять іззовні
    return e;
  }
  function text(id, v) { var n = $(id); if (n.textContent !== v) n.textContent = v; }
  // чи змінився видимий вміст блоку: якщо ні, таблицю не перебудовуємо
  function fresh(key, data) { var s = JSON.stringify(data); if (SIG[key] === s) return false; SIG[key] = s; return true; }
  function bar(id, pct) {
    var b = $(id); pct = Math.max(0, Math.min(100, pct || 0));
    b.firstElementChild.style.setProperty('--v', pct.toFixed(0) + '%');
    b.className = 'bar' + (pct >= 90 ? ' bad' : pct >= 75 ? ' warn' : '');
  }
  function state(node, cls, label) {
    node.className = (node.id === 'live' ? 'live ' : 'big ') + cls;
    node.lastElementChild.textContent = label;
  }

  // ---------- вхід / вихід ----------
  function showLogin(msg) {
    stop(); clearInterval(S.ageTimer); S.ageTimer = null; S.last = 0; S.sid = null; S.kind = null; sessionStorage.removeItem(KEY);
    $('app').hidden = true; $('login').hidden = false;
    text('login-err', msg || ''); $('pw').value = ''; $('pw').focus();
  }
  function showApp() { $('login').hidden = true; $('app').hidden = false; start(); }

  $('login-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('login-btn'), pw = $('pw').value;
    btn.disabled = true; btn.textContent = T('Logging in…'); text('login-err', '');
    S.sid = null;
    ubus([['session', 'login', { username: 'root', password: pw, timeout: 3600 }]]).then(function (r) {
      if (!r[0] || !r[0].ubus_rpc_session) { text('login-err', T('Wrong password. Try again.')); $('pw').select(); return; }
      S.sid = r[0].ubus_rpc_session; sessionStorage.setItem(KEY, S.sid); $('pw').value = '';
      showApp();
    }).catch(function () {
      text('login-err', T('The router is not responding. Check the connection.'));
    }).then(function () { btn.disabled = false; btn.textContent = T('Log in'); });
  });

  $('logout').addEventListener('click', function () {
    var sid = S.sid;
    if (sid) ubus([['session', 'destroy', {}]]).catch(function () {});
    showLogin('');
  });

  $('pause').addEventListener('click', function () {
    S.paused = !S.paused;
    this.setAttribute('aria-pressed', String(S.paused));
    this.textContent = S.paused ? T('Resume') : T('Pause');
    if (S.paused) { stop(); state($('live'), 'warn', T('paused')); } else { state($('live'), 'warn', T('updating…')); start(); }
  });

  document.addEventListener('visibilitychange', function () {
    if (!S.sid || S.paused) return;
    if (document.hidden) stop(); else start();
  });

  $('filter').addEventListener('input', renderDevices);

  // ---------- цикл опитування ----------
  // gen: номер запуску опитування. Відповідь, що прийшла після зупинки чи перезапуску, відкидається:
  // інакше пауза й швидке продовження запустили б два ланцюжки запитів замість одного.
  function stop() {
    S.gen++; clearTimeout(S.timer); S.timer = null; S.prev = null;
    if (S.ac) { S.ac.abort(); S.ac = null; }
  }
  function start() {
    stop(); S.tick = 0; S.fails = 0;
    if (!S.ageTimer) S.ageTimer = setInterval(age, 1000);
    loop();
  }
  function age() {
    if (!S.last) return;
    var s = Math.round((Date.now() - S.last) / 1000);
    text('live-age', s < 2 ? T('· just now') : '· ' + s + T(' s ago'));
  }
  function loop() {
    // rare: раз на 5 хв і на початку; тоді ж оновлюємо й пристрої
    var rare = !S.kind || Date.now() - S.rareAt >= RARE, slow = rare || S.tick % SLOW_EVERY === 0;
    S.tick++;
    var gen = S.gen, a = fastJob(rare), job;
    function cur(f) { return function (r) { if (gen !== S.gen) throw STALE; return f(r); }; }
    if (slow && !rare) {                 // один запит на все
      var b = slowJob(), n = a.calls.length;
      job = ubus(a.calls.concat(b.calls), 1).then(cur(function (r) { a.done(r.slice(0, n)); b.done(r.slice(n)); }));
    } else {
      job = ubus(a.calls, 1).then(cur(a.done)).then(function () {
        if (!slow) return null;          // після рідкісного запиту перелік мереж Wi-Fi міг змінитись, тому пристрої питаємо другим запитом
        var c = slowJob(); return ubus(c.calls, 1).then(cur(c.done));
      });
    }
    job.then(function () {
      S.fails = 0; S.last = Date.now(); age();
      if ($('live').className !== 'live ok') state($('live'), 'ok', T('live'));
    }).catch(function (e) {
      if (gen !== S.gen) return 'stale';
      if (e instanceof AuthError) { showLogin(T('Session expired. Please log in again.')); return 'auth'; }
      // після збою не повторюємо дорогі запити позачергово: зайнятому роутеру це лише додало б роботи
      S.fails++; S.prev = null;
      state($('live'), 'bad', T('no connection to the router'));
    }).then(function (r) {
      if (r === 'auth' || r === 'stale' || gen !== S.gen || document.hidden || !S.sid) return;
      S.timer = setTimeout(loop, Math.min(FAST * Math.pow(2, S.fails), 30000));
    });
  }

  // ---------- швидкі дані: інтернет, швидкість, мережі ----------
  // Лічильники питаємо лише в тих портів, які показуємо (зазвичай це один порт wan): на MT7621 це 3 мс замість 13 мс за всі пристрої.
  function fastJob(rare) {
    var calls = [['network.interface', 'dump']], at = {};
    var names = rare || S.want.length > 3 ? null : S.want.slice();
    if (names) names.forEach(function (n) { calls.push(['network.device', 'status', { name: n }]); });
    else at.devs = calls.push(['network.device', 'status']) - 1;
    if (rare) {
      at.wl = calls.push(['luci-rpc', 'getWirelessDevices', {}, 1]) - 1;
      at.fw = calls.push(['uci', 'get', { config: 'firewall', type: 'defaults' }, 1]) - 1;
    }
    if (!S.board) at.board = calls.push(['system', 'board']) - 1;
    return { calls: calls, done: function (r) {
      var devs = {};
      if (names) names.forEach(function (n, i) { if (r[1 + i]) devs[n] = r[1 + i]; });
      else devs = r[at.devs] || {};
      if (rare) {
        S.kind = {}; S.rareAt = Date.now();
        if (r[at.wl]) readWifi(r[at.wl]);
        if (r[at.fw]) {
          var v = r[at.fw].values || {};
          S.offload = Object.keys(v).some(function (k) { return v[k].flow_offloading === '1' || v[k].flow_offloading_hw === '1'; });
        }
      }
      Object.keys(devs).forEach(function (k) { S.kind[k] = devs[k].type; });
      if (at.board != null && r[at.board]) { S.board = r[at.board]; renderBoard(S.board); }
      renderNet((r[0] && r[0].interface) || [], devs);
    } };
  }

  function renderBoard(b) {
    text('host', b.hostname || T('Router'));
    document.title = (b.hostname || T('Router')) + T(' · panel');
    text('model', b.model || '');
    text('fw', b.release ? (b.release.distribution + ' ' + b.release.version) : '—');
  }

  function renderSystem(i) {
    var m = i.memory || {}, used = m.total - (m.available != null ? m.available : m.free);
    var mp = m.total ? used / m.total * 100 : 0;
    text('mem-pct', nf0.format(mp) + ' %'); bar('mem-bar', mp);
    text('mem-note', T('free ') + bytes(m.total - used) + T(' of ') + bytes(m.total));
    var f = i.root || {}, fp = f.total ? f.used / f.total * 100 : 0;      // root.* у кілобайтах
    text('fl-pct', nf0.format(fp) + ' %'); bar('fl-bar', fp);
    text('fl-note', T('free ') + bytes((f.avail || 0) * 1024) + T(' of ') + bytes((f.total || 0) * 1024));
    var l = (i.load || []).map(function (x) { return nf2.format(x / 65536); });
    text('load-1', l[0] || '—');
    text('load-note', l.length === 3 ? T('5 min: ') + l[1] + T(', 15 min: ') + l[2] : '');
    text('uptime', dur(i.uptime));
  }

  function renderNet(ifs, devs) {
    var wan = null; S.lan = []; S.own = {};
    ifs.forEach(function (x) {
      (x['ipv4-address'] || []).forEach(function (a) { S.own[a.address] = 1; });
      var def = (x.route || []).some(function (r) { return r.target === '0.0.0.0' && r.mask === 0; });
      if (def || (!wan && x.interface === 'wan')) wan = wan && !def ? wan : x;
      if (x.interface !== 'loopback' && !/^wan/.test(x.interface))
        (x['ipv4-address'] || []).forEach(function (a) {
          var n = ip2int(a.address); if (n == null) return;
          var mask = a.mask ? (0xffffffff << (32 - a.mask)) >>> 0 : 0;
          S.lan.push([(n & mask) >>> 0, mask]);
        });
    });

    // інтернет
    var ws = $('wan-state');
    if (!wan) { state(ws, 'warn', T('Not configured')); ['wan-ip', 'wan-gw', 'wan-dns', 'wan-up'].forEach(function (id) { text(id, '—'); }); }
    else {
      state(ws, wan.up ? 'ok' : 'bad', wan.up ? T('Connected') : T('No connection'));
      var a = (wan['ipv4-address'] || [])[0], gw = (wan.route || []).filter(function (r) { return r.mask === 0 && r.nexthop; })[0];
      text('wan-ip', a ? a.address + '/' + a.mask : '—');
      text('wan-gw', gw ? gw.nexthop : '—');
      text('wan-dns', (wan['dns-server'] || []).join(', ') || '—');
      text('wan-up', wan.up ? dur(wan.uptime) : '—');
    }

    // швидкість: різниця лічильників порту WAN між двома опитуваннями
    // з фізичного порту: його лічильники бачать і трафік з апаратним прискоренням (перевірено на MT7621)
    var wname = wan && (wan.device || wan.l3_device), wdev = wan && devs[wname], st = wdev && wdev.statistics, now = Date.now();
    if (st) {
      if (S.prev && S.prev.dev === wname && st.rx_bytes >= S.prev.rx && st.tx_bytes >= S.prev.tx) {
        var dt = (now - S.prev.t) / 1000;
        if (dt > 0.5) {
          var d = (st.rx_bytes - S.prev.rx) * 8 / dt, u = (st.tx_bytes - S.prev.tx) * 8 / dt;
          text('sp-down', rate(d)); text('sp-up', rate(u));
          S.hist.push([d, u]); if (S.hist.length > HIST) S.hist.shift();
          spark();
        }
      }
      S.prev = { dev: wname, t: now, rx: st.rx_bytes, tx: st.tx_bytes };
    } else { text('sp-down', '—'); text('sp-up', '—'); S.prev = null; }

    // мережі; заодно збираємо, лічильники яких портів питати наступного разу
    var data = [], hidden = false, want = {};
    if (wname) want[wname] = 1;
    ifs.forEach(function (x) {
      if (x.interface === 'loopback') return;
      var dn = x.l3_device || x.device, dv = devs[dn] || {}, a = (x['ipv4-address'] || [])[0];
      var partial = S.offload && S.kind[dn] === 'bridge', s = x.up && !partial ? dv.statistics : null;
      if (partial) hidden = true; else if (dn) want[dn] = 1;
      data.push([x.interface, (dn || '—') + ' · ' + x.proto, !!x.up, a ? a.address + '/' + a.mask : '—',
                 s ? bytes(s.rx_bytes) : '—', s ? bytes(s.tx_bytes) : '—']);
    });
    S.want = Object.keys(want);
    $('net-note').hidden = !hidden;
    if (!fresh('net', data)) return;
    var body = $('net-body'), rows = data.map(function (d) {
      var tr = el('tr'), n = el('td', 'name', d[0]); n.appendChild(el('span', 'sub', d[1]));
      var stt = el('td'); stt.appendChild(el('span', d[2] ? 'ok' : 'muted', d[2] ? T('up') : T('off')));
      tr.appendChild(n); tr.appendChild(stt);
      tr.appendChild(el('td', 'mono', d[3]));
      tr.appendChild(el('td', 'hide-sm', d[4]));
      tr.appendChild(el('td', 'hide-sm', d[5]));
      return tr;
    });
    if (!rows.length) { var e = el('tr'); var c = el('td', 'muted', T('No networks')); c.colSpan = 5; e.appendChild(c); rows.push(e); }
    body.replaceChildren.apply(body, rows);
  }

  function spark() {
    var max = 1; S.hist.forEach(function (p) { max = Math.max(max, p[0], p[1]); });
    function pts(k) {
      return S.hist.map(function (p, i) {
        return (120 - (S.hist.length - 1 - i) * 120 / (HIST - 1)).toFixed(1) + ',' + (30 - p[k] / max * 28).toFixed(1);
      }).join(' ');
    }
    $('spark-down').setAttribute('points', pts(0)); $('spark-up').setAttribute('points', pts(1));
    text('sp-note', T('last minute · peak ') + rate(max));
  }

  // ---------- повільні дані: пристрої й Wi-Fi ----------
  var BAND = { '2g': T('2.4 GHz'), '5g': T('5 GHz'), '6g': T('6 GHz') };

  // Опис мереж Wi-Fi (назва, канал, захист). Це найдорожчий запит (на MT7621 близько 90 мс роботи роутера),
  // а змінюється він лише після переналаштування, тому питаємо раз на 5 хв.
  function readWifi(radios) {
    var nets = [];
    Object.keys(radios).forEach(function (rn) {
      var rd = radios[rn] || {};
      (rd.interfaces || []).forEach(function (w) {
        var c = w.config || {}, iw = w.iwinfo || {};
        delete c.key;                       // пароль Wi-Fi у відповіді є: панелі він не потрібен, викидаємо одразу
        if (!w.ifname) return;
        nets.push({ ifname: w.ifname, ssid: iw.ssid || c.ssid || w.ifname, band: BAND[(rd.config || {}).band] || '',
                    channel: iw.channel, noise: iw.noise, enc: iw.encryption, up: rd.up !== false && !c.disabled, sta: 0 });
      });
    });
    S.nets = nets;
  }

  // Раз на 15 с: пам'ять і навантаження, назви пристроїв, оренди адрес і хто зараз на Wi-Fi
  function slowJob() {
    var nets = S.nets, calls = [['luci-rpc', 'getHostHints', {}, 1], ['luci-rpc', 'getDHCPLeases', {}, 1], ['system', 'info']];
    nets.forEach(function (n) { calls.push(['iwinfo', 'assoclist', { device: n.ifname }, 1]); });
    return { calls: calls, done: function (r) {
      var hints = r[0] || {}, leases = (r[1] && r[1].dhcp_leases) || [], assoc = {};
      if (r[2]) renderSystem(r[2]);
      nets.forEach(function (n, i) {
        n.sta = 0;
        ((r[3 + i] && r[3 + i].results) || []).forEach(function (s) {
          n.sta++;
          assoc[String(s.mac).toUpperCase()] = { net: n, signal: s.signal, rx: s.rx && s.rx.rate, tx: s.tx && s.tx.rate };
        });
      });
      buildDevices(hints, leases, assoc);
      renderWifi(nets);
    } };
  }

  function buildDevices(hints, leases, assoc) {
    var by = {};
    function get(mac) { mac = String(mac).toUpperCase(); return by[mac] || (by[mac] = { mac: mac }); }
    Object.keys(hints).forEach(function (mac) {
      var h = hints[mac], d = get(mac);
      d.name = h.name; d.ip = (h.ipaddrs || [])[0];
    });
    leases.forEach(function (l) {
      if (!l.macaddr) return; var d = get(l.macaddr);
      d.name = l.hostname || d.name; d.ip = l.ipaddr || d.ip; d.lease = l.expires;
    });
    Object.keys(assoc).forEach(function (mac) { get(mac).wifi = assoc[mac]; });
    S.devs = Object.keys(by).map(function (k) { return by[k]; }).filter(function (d) {
      if (d.ip && S.own && S.own[d.ip]) return false;                       // це сам роутер
      if (d.wifi) return true;
      var n = d.ip && ip2int(d.ip); if (n == null || !d.ip) return false;
      return !S.lan.length || S.lan.some(function (s) { return ((n & s[1]) >>> 0) === s[0]; });   // лише домашня мережа, без сусідів з боку провайдера
    }).sort(function (a, b) {
      return (b.wifi ? 1 : 0) - (a.wifi ? 1 : 0) || (ip2int(a.ip) || 0) - (ip2int(b.ip) || 0);
    });
    var onWifi = S.devs.filter(function (d) { return d.wifi; }).length;
    text('dev-count', S.devs.length + (onWifi ? T(' · on Wi-Fi: ') + onWifi : ''));
    renderDevices();
  }

  function sigLevel(dbm) { return dbm >= -55 ? 4 : dbm >= -65 ? 3 : dbm >= -75 ? 2 : dbm >= -85 ? 1 : 0; }
  function sigNode(dbm) {
    var td = el('td');
    if (typeof dbm !== 'number' || !dbm) { td.textContent = '—'; td.className = 'muted'; return td; }
    var s = el('span', 'sig l' + sigLevel(dbm)); s.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 4; i++) s.appendChild(el('i'));
    td.appendChild(s); td.appendChild(document.createTextNode(dbm + T(' dBm')));
    return td;
  }

  function renderDevices() {
    var q = $('filter').value.trim().toLowerCase(), body = $('dev-body'), rows = [];
    var list = S.devs.filter(function (d) {
      return !q || ((d.name || '') + ' ' + (d.ip || '') + ' ' + d.mac).toLowerCase().indexOf(q) >= 0;
    });
    if (!fresh('dev', [q, list.map(function (d) {
      return [d.mac, d.name, d.ip, d.wifi && [d.wifi.net.ifname, d.wifi.signal, d.wifi.tx, d.wifi.rx], d.lease > 0 ? dur(d.lease) : d.lease];
    })])) return;
    list.forEach(function (d) {
      var tr = el('tr'), n = el('td', 'name', d.name || T('Unnamed'));
      var kind = d.wifi ? 'Wi-Fi' + (d.wifi.net.band ? ' ' + d.wifi.net.band : '') : T('Wired or offline');
      n.appendChild(el('span', 'sub', d.mac));
      n.appendChild(el('span', 'sub show-sm', (d.ip ? d.ip + ' · ' : '') + kind));   // на телефоні колонки "Адреса" й "Підключення" сховано, вони тут
      tr.appendChild(n);
      tr.appendChild(el('td', 'mono hide-sm', d.ip || '—'));
      var c = el('td', 'hide-sm'); c.appendChild(el('span', 'tag', kind)); tr.appendChild(c);
      tr.appendChild(sigNode(d.wifi && d.wifi.signal));
      tr.appendChild(el('td', 'hide-sm', d.wifi && (d.wifi.tx || d.wifi.rx) ? '↓ ' + nf0.format((d.wifi.tx || 0) / 1000) + ' · ↑ ' + nf0.format((d.wifi.rx || 0) / 1000) + T(' Mbit/s') : '—'));
      tr.appendChild(el('td', 'hide-sm', d.lease > 0 ? T('left: ') + dur(d.lease) : d.lease != null ? T('permanent') : '—'));
      rows.push(tr);
    });
    if (!rows.length) {
      var e = el('tr'), cell = el('td', 'muted', q ? T('Nothing found for "') + q + '»' : T('No devices seen yet'));
      cell.colSpan = 6; e.appendChild(cell); rows.push(e);
    }
    body.replaceChildren.apply(body, rows);
  }

  function renderWifi(nets) {
    var box = $('wifi-list'), items = [];
    if (!fresh('wifi', nets)) return;
    nets.forEach(function (n) {
      var a = el('div', 'wifi'), top = el('p', 'row');
      top.appendChild(el('b', null, n.ssid));
      top.appendChild(el('span', n.up ? 'ok' : 'muted', n.up ? T('up') : T('off')));
      a.appendChild(top);
      var bits = [];
      if (n.band) bits.push(n.band);
      if (n.channel) bits.push(T('channel ') + n.channel);
      bits.push(T('devices: ') + n.sta);
      var open = n.enc && n.enc.enabled === false;
      if (n.enc && n.enc.enabled) bits.push(T('security ') + (n.enc.wpa && n.enc.wpa.length ? 'WPA' + Math.max.apply(null, n.enc.wpa) : T('on')));
      if (n.noise) bits.push(T('noise ') + n.noise + T(' dBm'));
      a.appendChild(el('p', 'muted small', bits.join(' · ')));
      if (open && n.up) a.appendChild(el('p', 'warn small', T('No password: anyone nearby can connect.')));
      items.push(a);
    });
    if (!items.length) items.push(el('p', 'muted', T('This device has no Wi-Fi.')));
    box.replaceChildren.apply(box, items);
  }

  // ---------- старт ----------
  S.sid = sessionStorage.getItem(KEY);
  if (S.sid) showApp(); else showLogin('');
})();
