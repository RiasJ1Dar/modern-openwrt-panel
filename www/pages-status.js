/* Сторінки «Стан»: журнали, процеси, з'єднання, правила фаєрвола, графіки, ефір Wi-Fi. Нічого не змінюють, крім зупинки процесу. */
'use strict';
(function () {
  var h = P.h, G = T('Status');
  var LEVEL = [T('emergency'), T('alert'), T('critical'), T('error'), T('warning'), T('notice'), T('info'), T('debug')];
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function clock(ms) { var d = new Date(ms); return two(d.getDate()) + '.' + two(d.getMonth() + 1) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); }

  // текстовий журнал з пошуком і автооновленням
  function logPage(view, load, hint) {
    var q = h('input', { type: 'search', placeholder: T('Search the log'), 'aria-label': T('Search the log') }), out = P.pre(''), lines = [], auto = h('input', { type: 'checkbox', id: 'log-auto', checked: true });
    var count = h('span', 'muted small');
    function draw() {
      var t = q.value.trim().toLowerCase(), list = t ? lines.filter(function (l) { return l.toLowerCase().indexOf(t) >= 0; }) : lines;
      var stick = out.scrollTop + out.clientHeight >= out.scrollHeight - 30;
      out.textContent = list.join('\n') || T('Empty'); count.textContent = list.length + T(' of ') + lines.length + T(' lines');
      if (stick) out.scrollTop = out.scrollHeight;
    }
    function refresh() { return load().then(function (l) { lines = l; draw(); }); }
    q.addEventListener('input', draw);
    P.clear(view).appendChild(P.card(null, h('div', 'row', q, h('div', 'fld chk', h('label', { 'for': 'log-auto' }, auto, h('span', { text: T('auto-refresh') }))), P.btn(T('Refresh'), function () { refresh().catch(P.fail); }, 'small'),
      P.btn(T('Save to file'), function () { var a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' })), download: 'log.txt' }); a.click(); }, 'small')), hint && h('p', { cls: 'muted small', text: hint }), out, count));
    out.scrollTop = 1e9;
    return refresh().then(function () { out.scrollTop = out.scrollHeight; P.every(5000, function () { return auto.checked ? refresh() : null; }); });
  }
  P.page('status/log', { group: G, title: T('System log'), render: function (view) {
    return logPage(view, function () {
      return P.soft('log', 'read', { lines: 500, stream: false, oneshot: true }).then(function (r) {
        if (r && r.log) return r.log.map(function (e) { return clock(e.time) + ' ' + (LEVEL[e.priority & 7] || '') + ': ' + e.msg; });
        return P.exec('/sbin/logread', ['-l', '500']).then(function (x) { return x.out.split('\n').filter(Boolean); });
      });
    });
  } });
  P.page('status/dmesg', { group: G, title: T('Kernel log'), render: function (view) {
    return logPage(view, function () {
      return P.exec('/bin/dmesg', ['-r']).then(function (x) { return x.out.split('\n').filter(Boolean).map(function (l) { return l.replace(/^<(\d+)>/, function (m, p) { return (LEVEL[p & 7] || '') + ' '; }); }); });
    }, T('Kernel messages: drivers, network ports, Wi-Fi.'));
  } });

  // ---------- процеси ----------
  P.page('status/proc', { group: G, title: T('Processes'), render: function (view) {
    var box = h('div');
    function parsePs(t) {
      var ls = t.split('\n').filter(Boolean), head = ls.shift() || '', at = head.indexOf('COMMAND');
      return ls.map(function (l) { var p = l.trim().split(/\s+/); return { PID: p[0], USER: p[1], VSZ: p[2], COMMAND: at > 0 ? l.slice(at) : p.slice(4).join(' ') }; });
    }
    function load() {
      var get = P.has('luci', 'getProcessList') ? P.soft('luci', 'getProcessList').then(function (r) { return (r || {}).result || []; })
        : P.exec('/bin/ps', ['w']).then(function (r) { return parsePs(r.out); });
      return get.then(function (list) {
        list.sort(function (a, b) { return (parseFloat(b['%CPU']) || 0) - (parseFloat(a['%CPU']) || 0) || (parseInt(b.VSZ, 10) || 0) - (parseInt(a.VSZ, 10) || 0); });
        var kill = function (p, sig, label) { return P.btn(label, function () {
          P.confirm(label + T(' process ') + p.PID + '?', p.COMMAND, label, true).then(function (y) { if (y) P.exec('/bin/kill', ['-' + sig, String(p.PID)]).then(function () { P.toast(T('Signal sent')); setTimeout(load, 800); }, P.fail); });
        }, 'small'); };
        var rows = list.filter(function (p) { return !/^\[.*\]$/.test(p.COMMAND); }).map(function (p) {
          return [p.PID, p.USER, h('span', { cls: 'mono', text: p.COMMAND }), p['%CPU'] || '—', p['%MEM'] || (p.VSZ ? p.VSZ + T(' KB') : '—'), h('div', 'row', kill(p, 'TERM', T('Terminate')), kill(p, 'KILL', T('Kill')))];
        });
        P.clear(box).appendChild(P.table(['PID', T('Owner'), T('Command'), T('CPU'), T('Memory'), ''], rows));
      });
    }
    P.clear(view).appendChild(P.card(null, h('div', 'row', P.btn(T('Refresh'), function () { load().catch(P.fail); }, 'small'), h('span', { cls: 'muted small', text: T('Kernel threads are hidden.') })), box));
    return load();
  } });

  // ---------- з'єднання ----------
  P.page('status/conn', { group: G, title: T('Connections'), render: function (view) {
    var box = h('div'), sum = h('p', 'muted');
    function fromProc(t) {
      return (t || '').split('\n').filter(Boolean).map(function (l) {
        var p = l.split(/\s+/), kv = {}; p.forEach(function (x) { var i = x.indexOf('='); if (i > 0 && !(x.slice(0, i) in kv)) kv[x.slice(0, i)] = x.slice(i + 1); });
        return { layer3: p[0], layer4: p[2], src: kv.src, dst: kv.dst, sport: kv.sport, dport: kv.dport, bytes: +kv.bytes || 0, packets: +kv.packets || 0 };
      });
    }
    function load() {
      var get = P.has('luci', 'getConntrackList') ? P.soft('luci', 'getConntrackList').then(function (r) { return (r || {}).result || []; }) : P.read('/proc/net/nf_conntrack').then(fromProc);
      return Promise.all([get, P.read('/proc/sys/net/netfilter/nf_conntrack_count'), P.read('/proc/sys/net/netfilter/nf_conntrack_max')]).then(function (r) {
        var list = r[0].sort(function (a, b) { return (b.bytes || 0) - (a.bytes || 0); });
        sum.textContent = T('Connections now: ') + ((r[1] || '').trim() || list.length) + (r[2] ? T(' of ') + r[2].trim() + T(' maximum') : '') + T('. The most active are shown.');
        var rows = list.slice(0, 200).map(function (c) {
          return [(c.layer4 || '').toUpperCase(), h('span', { cls: 'mono', text: c.src + (c.sport ? ':' + c.sport : '') }), h('span', { cls: 'mono', text: c.dst + (c.dport ? ':' + c.dport : '') }), P.bytes(c.bytes), c.packets || '—'];
        });
        P.clear(box).appendChild(P.table([T('Protocol'), T('From'), T('To'), T('Transferred'), T('Packets')], rows, T('No connections.')));
      });
    }
    P.clear(view).appendChild(P.card(null, h('div', 'row', P.btn(T('Refresh'), function () { load().catch(P.fail); }, 'small')), sum, box));
    return load();
  } });

  // ---------- правила фаєрвола ----------
  function nftText(j) {
    var out = [], chains = {};
    function val(x) {
      if (x == null) return ''; if (typeof x !== 'object') return String(x);
      if (Array.isArray(x)) return x.map(val).join(', ');
      if (x.payload) return x.payload.protocol + ' ' + x.payload.field; if (x.meta) return x.meta.key; if (x.ct) return 'ct ' + x.ct.key;
      if (x.set) return '{ ' + val(x.set) + ' }'; if (x.prefix) return x.prefix.addr + '/' + x.prefix.len; if (x.range) return val(x.range[0]) + '-' + val(x.range[1]);
      return JSON.stringify(x);
    }
    function expr(e) {
      var k = Object.keys(e)[0], v = e[k];
      if (k === 'match') return val(v.left) + ' ' + (v.op === '==' ? '' : v.op + ' ') + val(v.right);
      if (k === 'counter') return ''; if (v == null) return k;
      if (k === 'jump' || k === 'goto') return k + ' ' + v.target;
      if (k === 'dnat' || k === 'snat' || k === 'redirect' || k === 'masquerade') return k + (v && v.addr ? ' to ' + val(v.addr) : '') + (v && v.port ? ':' + val(v.port) : '');
      if (k === 'reject') return 'reject'; if (k === 'log') return 'log' + (v.prefix ? ' "' + v.prefix + '"' : '');
      return k + ' ' + val(v);
    }
    (j.nftables || []).forEach(function (o) {
      if (o.chain) { var c = o.chain; chains[c.family + c.table + c.name] = c; c.rules = []; }
      if (o.rule) { var r = o.rule, ch = chains[r.family + r.table + r.chain]; if (ch) ch.rules.push((r.expr || []).map(expr).filter(Boolean).join('  ') + (r.comment ? '   # ' + r.comment : '')); }
    });
    Object.keys(chains).forEach(function (k) {
      var c = chains[k];
      out.push(c.family + ' ' + c.table + ' / ' + c.name + (c.hook ? '   [' + c.type + ', ' + c.hook + T(', priority ') + c.prio + T(', policy ') + c.policy + ']' : ''));
      c.rules.forEach(function (r) { out.push('    ' + r); }); out.push('');
    });
    return out.join('\n');
  }
  P.page('status/nft', { group: G, title: T('Firewall rules'), render: function (view) {
    return P.exec('/usr/sbin/nft', ['--terse', 'list', 'ruleset']).then(function (r) { if (r.code || !r.out) throw new Error('x'); return r.out; }).catch(function () {
      return P.exec('/usr/sbin/nft', ['--terse', '--json', 'list', 'ruleset']).then(function (r) { return nftText(JSON.parse(r.out)); });
    }).then(function (t) {
      P.clear(view).appendChild(P.card(null, h('p', { cls: 'muted small', text: T('What is really active in the kernel right now (nftables). Changed on the pages of the "Firewall" section.') }), P.pre(t)));
    });
  } });

  // ---------- графіки ----------
  function chart(title, series, fmt) {
    var N = 100, data = series.map(function () { return []; }), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), lines = [], vals = [];
    svg.setAttribute('class', 'chart'); svg.setAttribute('viewBox', '0 0 100 40'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', title);
    series.forEach(function (s, i) { var p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); p.setAttribute('class', 'abc'.charAt(i)); svg.appendChild(p); lines.push(p); });
    var legend = h('div', 'legend', series.map(function (s, i) { var v = h('b', { text: '—' }); vals.push(v); return h('span', 'abc'.charAt(i), h('i'), s + ': ', v); })), peak = h('span', 'muted small');
    return { node: P.card(title, svg, legend, peak), push: function (arr) {
      var max = 0;
      arr.forEach(function (v, i) { data[i].push(v); if (data[i].length > N) data[i].shift(); vals[i].textContent = v == null ? '—' : fmt(v); });
      data.forEach(function (d) { d.forEach(function (v) { if (v > max) max = v; }); });
      data.forEach(function (d, i) { lines[i].setAttribute('points', d.map(function (v, n) { return ((N - d.length + n) / (N - 1) * 100).toFixed(1) + ',' + (39 - (max ? (v || 0) / max * 38 : 0)).toFixed(1); }).join(' ')); });
      peak.textContent = T('Peak on the chart: ') + fmt(max) + T('. Step 3 s, window 5 min.');
    } };
  }
  function bps(v) { return v < 1e6 ? (v / 1e3).toFixed(0) + T(' kbit/s') : (v / 1e6).toFixed(1) + T(' Mbit/s'); }
  P.page('status/live', { group: G, title: T('Charts'), render: function (view) {
    return Promise.all([P.call('network.device', 'status'), P.wifiIfaces ? P.wifiIfaces() : []]).then(function (r) {
      var devs = Object.keys(r[0]).filter(function (d) { return d !== 'lo' && r[0][d].up; }).sort(), wl = r[1] || [];
      var sel = h('select', { 'aria-label': T('Network device') }, devs.map(function (d) { return h('option', { value: d, text: d }); }));
      if (devs.indexOf('wan') >= 0) sel.value = 'wan'; else if (devs.indexOf('br-lan') >= 0) sel.value = 'br-lan';
      var cT = chart(T('Speed'), [T('download'), T('upload')], bps), cL = chart(T('CPU load'), [T('1 min'), T('5 min'), T('15 min')], function (v) { return v.toFixed(2); });
      var cC = chart(T('Connections'), [T('active')], function (v) { return String(Math.round(v)); });
      var cW = wl.map(function (i) { return chart('Wi-Fi ' + (i.ssid || i.ifname), [T('signal, dB above noise'), T('rate, Mbit/s')], function (v) { return v.toFixed(0); }); });
      var prev = null;
      sel.addEventListener('change', function () { prev = null; });
      P.clear(view); view.appendChild(P.card(null, h('div', 'row', h('label', { text: T('Device for the speed chart:') }), sel)));
      [cT, cL, cC].concat(cW).forEach(function (c) { view.appendChild(c.node); });
      P.every(3000, function () {
        var calls = [['network.device', 'status', { name: sel.value }], ['system', 'info'], ['file', 'read', { path: '/proc/sys/net/netfilter/nf_conntrack_count' }]]
          .concat(wl.map(function (i) { return ['iwinfo', 'info', { device: i.ifname }]; }));
        return P.rpc(calls).then(function (x) {
          var st = (x[0].data || {}).statistics, now = Date.now();
          if (st) { if (prev && prev.dev === sel.value) { var dt = (now - prev.t) / 1000; cT.push([Math.max(0, (st.rx_bytes - prev.rx) * 8 / dt), Math.max(0, (st.tx_bytes - prev.tx) * 8 / dt)]); } prev = { t: now, rx: st.rx_bytes, tx: st.tx_bytes, dev: sel.value }; }
          if (x[1].ok) cL.push((x[1].data.load || []).map(function (v) { return v / 65536; }));
          if (x[2].ok) cC.push([parseInt(x[2].data.data, 10) || 0]);
          wl.forEach(function (i, n) { var d = x[3 + n].data; if (d && d.signal != null) cW[n].push([Math.max(0, d.signal - (d.noise || -95)), (d.bitrate || 0) / 1000]); });
        });
      });
    });
  } });

  // ---------- ефір Wi-Fi ----------
  P.page('status/air', { group: G, title: T('Wi-Fi scan'), need: function (f) { return f.wifi && P.has('iwinfo'); }, render: function (view) {
    var box = h('div', 'stack');
    function scan() {
      P.clear(box).appendChild(h('p', { cls: 'muted', text: T('Scanning, this takes up to 15 seconds…') }));
      return P.wifiIfaces().then(function (ifs) {
        var seen = {}; ifs = ifs.filter(function (i) { if (seen[i.radio]) return false; seen[i.radio] = 1; return true; });
        return Promise.all(ifs.map(function (i) { return P.call('iwinfo', 'scan', { device: i.ifname }, 40000).catch(function () { return null; }); })).then(function (res) {
          P.clear(box);
          ifs.forEach(function (i, n) {
            var list = ((res[n] || {}).results || []).sort(function (a, b) { return b.signal - a.signal; }), per = {}, max = 1;
            list.forEach(function (x) { per[x.channel] = (per[x.channel] || 0) + 1; if (per[x.channel] > max) max = per[x.channel]; });
            var bars = Object.keys(per).sort(function (a, b) { return a - b; }).map(function (c) { var b = h('i', 'hbar'); b.style.setProperty('--v', (per[c] / max * 100).toFixed(0) + '%'); return [T('channel ') + c, per[c] + T(' networks'), b]; });
            var rows = list.map(function (x) { return [x.ssid || T('(hidden)'), x.channel, x.signal + T(' dBm'), (x.encryption && x.encryption.enabled) ? T('with password') : T('open'), h('span', { cls: 'mono', text: x.bssid })]; });
            box.appendChild(P.card(T('Radio ') + i.radio + ' (' + i.ifname + ')', res[n] ? null : h('p', { cls: 'err', text: T('This radio could not scan.') }),
              P.table([T('Channel'), T('Number of networks'), T('Occupancy')], bars, T('No networks found.')), P.table([T('Network'), T('Channel'), T('Signal'), T('Security'), 'BSSID'], rows, '')));
          });
          if (!ifs.length) box.appendChild(h('p', { cls: 'muted', text: T('No radios are enabled.') }));
        });
      });
    }
    P.clear(view).appendChild(P.card(null, h('p', { cls: 'muted', text: T('Shows nearby networks and which channels are crowded. Wi-Fi may stutter for a moment during the scan.') }),
      h('div', 'row', P.btn(T('Scan'), function () { scan().catch(P.fail); }, 'primary'))));
    view.appendChild(box);
  } });
})();
