/* Основа сторінок налаштувань: виклики до роутера, вхід, меню, форми налаштувань (UCI), застосування з автовідкотом.
   Працює через rpcd (/ubus), як і LuCI. Сторінки реєструються в pages-*.js через P.page().
   Правило безпеки: усе, що прийшло з роутера чи з мережі, вставляється лише як текст (textContent), ніколи як HTML. */
'use strict';
(function () {
  var UBUS = '/ubus', ZERO = '00000000000000000000000000000000', KEY = 'panel.sid';
  var ROLLBACK = 60, HOLD = 3000;
  var ERR = { 1: T('unknown command'), 2: T('invalid parameters'), 3: T('the router does not know this action'), 4: T('not found'), 5: T('no data'),
    6: T('permission denied'), 7: T('the router did not answer in time'), 8: T('not supported'), 9: T('unknown error'), 10: T('no connection') };
  var P = window.P = { sid: null, feat: { objs: {}, configs: [], board: {} }, pages: {}, order: [] };
  var $ = function (id) { return document.getElementById(id); };

  // ---------- DOM ----------
  function h(tag, a) {
    var e = document.createElement(tag), i, k;
    if (typeof a === 'string') e.className = a;
    else if (a) for (k in a) {
      var v = a[k];
      if (v == null || v === false) continue;
      if (k === 'text') e.textContent = v;
      else if (k === 'cls') e.className = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked') e.checked = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function add(e, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(e, x); });
    else e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  function btn(label, fn, cls) { return h('button', { type: 'button', cls: 'btn ' + (cls || ''), onclick: fn }, label); }
  P.h = h; P.clear = clear; P.btn = btn;

  function toast(msg, kind) {
    var t = h('p', { cls: 'toast ' + (kind || 'ok'), role: kind === 'bad' ? 'alert' : 'status' }, msg);
    $('toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'bad' ? 9000 : 4000);
  }
  P.toast = toast;
  P.fail = function (e) { if (e && e.auth) return; toast((e && e.message) || String(e), 'bad'); };

  // діалог: body — вузол або текст; buttons — [[напис, значення, клас]]
  function dialog(title, body, buttons) {
    return new Promise(function (res) {
      var d = $('dlg'), done = false;
      function close(v) { if (done) return; done = true; d.close(); res(v); }
      clear(d);
      add(d, [h('h2', { text: title }), typeof body === 'string' ? h('p', { text: body }) : body,
        h('div', 'row end', (buttons || [[T('OK'), true, 'primary']]).map(function (b) {
          return btn(b[0], function () { close(typeof b[1] === 'function' ? b[1]() : b[1]); }, b[2]);
        }))]);
      d.oncancel = function (ev) { ev.preventDefault(); close(null); };
      d.showModal();
    });
  }
  P.dialog = dialog;
  P.confirm = function (title, text, okLabel, danger) {
    return dialog(title, text, [[T('Cancel'), false], [okLabel || T('Yes'), true, danger ? 'danger' : 'primary']]);
  };
  P.prompt = function (title, label, check, init) {
    var inp = h('input', { type: 'text', value: init || '', 'aria-label': label }), err = h('p', 'err');
    return dialog(title, h('div', 'stack', h('label', { text: label }), inp, err), [[T('Cancel'), null], [T('Next'), function () { return inp.value.trim(); }, 'primary']])
      .then(function (v) {
        if (v == null) return null;
        var m = check ? check(v) : null;
        if (m) { toast(m, 'bad'); return null; }
        return v;
      });
  };
  function busy(text) {
    var d = $('busy');
    if (text == null) { if (d.open) d.close(); return; }
    clear(d); add(d, [h('div', 'spin'), h('p', { text: text, role: 'status' })]);
    if (!d.open) d.showModal();
    d.oncancel = function (ev) { ev.preventDefault(); };
  }
  P.busy = busy;

  // ---------- виклики ----------
  function post(body, timeout) {
    var ac = new AbortController(), tm = setTimeout(function () { ac.abort(); }, timeout || 35000);
    return fetch(UBUS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: ac.signal })
      .then(function (r) { clearTimeout(tm); if (!r.ok) throw new Error(T('The router returned error ') + r.status); return r.json(); },
        function () { clearTimeout(tm); throw new Error(T('The router is not responding')); });
  }
  // calls: [[об'єкт, метод, параметри]] -> [{ok, code, data}]
  function rpc(calls, timeout, sid) {
    if (!calls.length) return Promise.resolve([]);
    var body = calls.map(function (c, i) { return { jsonrpc: '2.0', id: i, method: 'call', params: [sid || P.sid || ZERO, c[0], c[1], c[2] || {}] }; });
    return post(body, timeout).then(function (arr) {
      var out = calls.map(function () { return { ok: false, code: 9, data: null }; }), denied = 0;
      (Array.isArray(arr) ? arr : [arr]).forEach(function (x) {
        var o = out[x.id]; if (!o) return;
        if (x.error) { o.code = x.error.code === -32002 ? 6 : x.error.code === -32000 ? 4 : 9; if (x.error.code === -32002) denied++; }
        else if (x.result) { o.code = x.result[0]; o.ok = o.code === 0; o.data = x.result[1] || {}; }
      });
      if (denied && denied === calls.length && P.sid && !sid) return alive().then(function (yes) {
        if (!yes) { logout(T('Session expired. Please log in again.')); var e = new Error(T('Session expired')); e.auth = true; throw e; }
        return out;
      });
      return out;
    });
  }
  function alive() {
    return post([{ jsonrpc: '2.0', id: 0, method: 'call', params: [P.sid, 'session', 'access', { scope: 'ubus', object: 'system', 'function': 'board' }] }], 8000)
      .then(function (a) { a = Array.isArray(a) ? a[0] : a; return !!(a && a.result && a.result[0] === 0); }, function () { return true; });
  }
  function call(obj, method, args, timeout) {
    return rpc([[obj, method, args]], timeout).then(function (r) {
      if (!r[0].ok) { var e = new Error(obj + ' ' + method + ': ' + (ERR[r[0].code] || T('error ') + r[0].code)); e.code = r[0].code; throw e; }
      return r[0].data;
    });
  }
  function soft(obj, method, args) { return call(obj, method, args).catch(function (e) { if (e.auth) throw e; return null; }); }
  P.rpc = rpc; P.call = call; P.soft = soft;
  P.has = function (obj, method) { var o = P.feat.objs[obj]; return !!o && (!method || !!o[method]); };

  // файли й команди
  P.read = function (path) { return soft('file', 'read', { path: path }).then(function (r) { return r && r.data != null ? r.data : null; }); };
  P.write = function (path, data, mode) { return call('file', 'write', { path: path, data: data, mode: mode || 420 }); };
  P.exec = function (cmd, params, timeout) {
    return call('file', 'exec', { command: cmd, params: params || [] }, timeout || 40000)
      .then(function (r) { return { code: r.code, out: r.stdout || '', err: r.stderr || '' }; });
  };
  // довга дія з пакетами: допоміжний сценарій запускає її у фоні (rpcd обриває команди за 30 с), панель стежить за перебігом
  var JOB = '/usr/libexec/wrt-panel-job';
  P.job = function (action, arg, onlog) {
    return P.exec(JOB, arg ? [action, arg] : [action]).then(function (r) {
      if (r.code === 4) throw new Error(T('The router is still running the previous package action. Please wait.'));
      if (r.code) throw new Error(T('The router did not start the action: ') + (r.out || r.err || r.code).trim());
      var until = Date.now() + 10 * 60000;
      return new Promise(function (res, rej) {
        (function poll() {
          rpc([['file', 'read', { path: '/tmp/wrt-panel-job.log' }], ['file', 'read', { path: '/tmp/wrt-panel-job.rc' }]]).then(function (x) {
            var log = (x[0].ok && x[0].data.data) || '';
            if (onlog) onlog(log);
            if (x[1].ok) return res({ code: parseInt(x[1].data.data, 10) || 0, out: log });
            if (Date.now() > until) return rej(new Error(T('The action is taking too long. Check the system log.')));
            setTimeout(poll, 1500);
          }, function () { setTimeout(poll, 3000); });
        })();
      });
    });
  };
  P.upload = function (file, path, onprog) {
    return new Promise(function (res, rej) {
      var fd = new FormData(), x = new XMLHttpRequest();
      fd.append('sessionid', P.sid); fd.append('filename', path); fd.append('filedata', file);
      x.open('POST', '/cgi-bin/cgi-upload');
      if (onprog) x.upload.onprogress = function (e) { if (e.lengthComputable) onprog(e.loaded / e.total); };
      x.onload = function () {
        var j = null; try { j = JSON.parse(x.responseText); } catch (e) {}
        if (x.status === 200 && j && !j.failure) res(j); else rej(new Error(T('File upload failed') + (j && j.message ? ': ' + j.message : '')));
      };
      x.onerror = function () { rej(new Error(T('Connection lost during file upload'))); };
      x.send(fd);
    });
  };
  P.download = function (url, fields, name) {
    var body = Object.keys(fields).map(function (k) { return k + '=' + encodeURIComponent(fields[k]); }).join('&');
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(T('The router refused: ') + r.status); return r.blob(); })
      .then(function (b) {
        var a = h('a', { href: URL.createObjectURL(b), download: name });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      });
  };

  // ---------- перевірки значень ----------
  function ip4(s) { var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s); return !!m && m.slice(1).every(function (x) { return +x <= 255; }); }
  function ip6(s) { return /^[0-9a-fA-F:.]+$/.test(s) && s.indexOf(':') >= 0 && s.split(':').length <= 9; }
  function int(s, a, b) { return /^\d+$/.test(s) && +s >= a && +s <= b; }
  function port(s) { return int(s, 1, 65535); }
  var V = P.V = {
    ip4: function (s) { return ip4(s) ? null : T('IPv4 address required, e.g. 192.168.1.1'); },
    ip6: function (s) { return ip6(s) ? null : T('IPv6 address required'); },
    ip: function (s) { return ip4(s) || ip6(s) ? null : T('IP address required'); },
    cidr: function (s) {
      var p = s.split('/');
      if (p.length > 2 || !(ip4(p[0]) || ip6(p[0]))) return T('address or network required, e.g. 192.168.1.0/24');
      return p.length === 1 || int(p[1], 0, ip4(p[0]) ? 32 : 128) || (ip4(p[0]) && ip4(p[1])) ? null : T('invalid mask after "/"');
    },
    neg: function (f) { return function (s) { return f(s.replace(/^!\s*/, '')); }; },
    mac: function (s) { return /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(s) ? null : T('MAC address required, e.g. 00:11:22:33:44:55'); },
    port: function (s) { return port(s) ? null : T('port from 1 to 65535 required'); },
    ports: function (s) {
      return s.split(/\s+/).every(function (x) { var p = x.split(/[-:]/); return p.length <= 2 && p.every(port); }) ? null : T('port or range required, e.g. 80 or 1000-2000');
    },
    uint: function (s) { return /^\d+$/.test(s) ? null : T('whole number required'); },
    range: function (a, b) { return function (s) { return int(s, a, b) ? null : T('number required, from ') + a + T(' to ') + b; }; },
    host: function (s) { return /^[a-zA-Z0-9]([a-zA-Z0-9_.-]{0,251}[a-zA-Z0-9])?$/.test(s) ? null : T('only Latin letters, digits, dot and hyphen'); },
    name: function (s) { return /^[a-zA-Z0-9_]+$/.test(s) ? null : T('only Latin letters, digits and underscore'); },
    wpa: function (s) { return s.length >= 8 && s.length <= 63 || /^[0-9a-fA-F]{64}$/.test(s) ? null : T('Wi-Fi password: 8 to 63 characters'); }
  };

  // ---------- UCI ----------
  var uci = P.uci = {
    load: function (config) {
      return call('uci', 'get', { config: config }).then(function (r) {
        var v = r.values || {};
        return Object.keys(v).map(function (k) { return v[k]; }).sort(function (a, b) { return a['.index'] - b['.index']; });
      });
    },
    loadSoft: function (config) { return uci.load(config).catch(function (e) { if (e.auth) throw e; return []; }); }
  };

  // Після автовідкоту роутер повертає й незастосовані зміни нашого сеансу. Якщо їх лишити, наступне збереження
  // застосувало б їх знову, а форми показували б їх як чинні. Тому перед читанням і записом такі залишки відкидаємо.
  uci.clean = function () {
    return call('uci', 'changes', {}).then(function (r) {
      var c = Object.keys(r.changes || {});
      return c.length ? rpc(c.map(function (x) { return ['uci', 'revert', { config: x }]; })) : null;
    }).catch(function (e) { if (e.auth) throw e; });
  };

  // Застосувати виклики зміни налаштувань. Роутер сам поверне старі налаштування, якщо панель не підтвердить зв'язок.
  // opts.unsafe: без автовідкоту (потрібно, коли міняється адреса самого роутера).
  P.apply = function (calls, opts) {
    opts = opts || {};
    if (!calls.length) { toast(T('No changes')); return Promise.resolve(false); }
    var configs = {}; calls.forEach(function (c) { if (c[0] === 'uci' && c[2] && c[2].config) configs[c[2].config] = 1; });
    function revert() { return rpc(Object.keys(configs).map(function (c) { return ['uci', 'revert', { config: c }]; })).catch(function () {}); }
    busy(T('Saving changes…'));
    return uci.clean().then(function () { return rpc(calls); }).then(function (r) {
      var bad = r.filter(function (x) { return !x.ok; })[0];
      if (bad) return revert().then(function () { throw new Error(T('The router rejected the changes: ') + (ERR[bad.code] || bad.code) + T('. Nothing was changed.')); });
      return call('uci', 'apply', opts.unsafe ? { rollback: false } : { rollback: true, timeout: ROLLBACK }).catch(function (e) {
        if (e.code === 5) return revert().then(function () { throw new Error(T('No changes')); });
        return revert().then(function () { throw e; });
      });
    }).then(function () {
      if (opts.unsafe) { busy(null); toast(T('Applied without connection check')); return true; }
      busy(T('Applying and checking the connection to the router…'));
      var until = Date.now() + (ROLLBACK - 8) * 1000;
      return new Promise(function (res) { setTimeout(res, HOLD); }).then(function tryConfirm() {
        return rpc([['uci', 'confirm', {}]], 4000).then(function (r) { return r[0].ok || r[0].code === 5; }, function () { return false; }).then(function (ok) {
          if (ok) { busy(null); toast(T('Applied')); return true; }
          if (Date.now() > until) {
            busy(null);
            return dialog(T('Changes not applied'), T('After the change the panel could not reach the router, so the router is restoring the previous settings by itself. Wait a minute and reload the page.')).then(function () { return false; });
          }
          return new Promise(function (res) { setTimeout(res, 2000); }).then(tryConfirm);
        });
      });
    }).catch(function (e) { busy(null); if (e.message === T('No changes')) { toast(T('No changes')); return false; } P.fail(e); return false; });
  };

  // ---------- форми ----------
  /* Опис поля: {o: 'параметр', l: 'підпис', t: 'text|pass|num|bool|select|list|area', opts: [[значення, підпис]], def: 'типове',
       v: перевірка, hint: 'пояснення', ph: 'підказка в полі', dep: function (vals) -> показувати?, req: обов'язкове}
     Опис розділу: {type, title, fields, add, remove, sort, named, filter(s), label(s), fresh: значення нового розділу, open} */
  var uid = 0;
  function isEmpty(v) { return v == null || v === '' || (Array.isArray(v) && !v.length); }
  function same(a, b) { return JSON.stringify(isEmpty(a) ? null : a) === JSON.stringify(isEmpty(b) ? null : b); }

  function listInput(values, f, onchange) {
    var box = h('div', 'list'), rows = h('div', 'stack');
    function row(v) {
      var inp = h('input', { type: 'text', value: v || '', placeholder: f.ph, 'aria-label': f.l, oninput: onchange });
      var r = h('div', 'row', inp, btn('×', function () { r.remove(); onchange(); }, 'icon'));
      r.lastChild.setAttribute('aria-label', T('Remove'));
      rows.appendChild(r); return inp;
    }
    (Array.isArray(values) ? values : isEmpty(values) ? [] : String(values).split(/\s+/)).forEach(row);
    add(box, [rows, btn(T('+ add'), function () { row('').focus(); }, 'small')]);
    box.get = function () { return Array.prototype.map.call(rows.querySelectorAll('input'), function (i) { return i.value.trim(); }).filter(Boolean); };
    return box;
  }

  function field(f, sec, onchange) {
    var id = 'f' + (++uid), cur = sec[f.o], inp, get, opts = typeof f.opts === 'function' ? f.opts(sec) : f.opts;
    var eff = isEmpty(cur) ? f.def : cur;
    if (f.t === 'bool') {
      inp = h('input', { type: 'checkbox', id: id, checked: eff === '1' || eff === 'on' || eff === 'true' || eff === 'yes' || eff === 'enabled', onchange: onchange });
      var was = inp.checked;
      get = function () { return inp.checked === was ? cur : (inp.checked ? '1' : '0'); };
    } else if (f.t === 'select') {
      inp = h('select', { id: id, onchange: onchange });
      var seen = false, val = eff == null ? '' : String(eff);
      (opts || []).forEach(function (o) { if (String(o[0]) === val) seen = true; inp.appendChild(h('option', { value: o[0], text: o[1] == null ? o[0] : o[1] })); });
      if (!seen) inp.appendChild(h('option', { value: val, text: val === '' ? T('(not set)') : val }));
      inp.value = val;
      get = function () { return inp.value === (f.def == null ? '' : String(f.def)) && isEmpty(cur) ? cur : inp.value; };
    } else if (f.t === 'list') {
      inp = listInput(cur, f, onchange);
      get = function () { return inp.get(); };
    } else if (f.t === 'area') {
      inp = h('textarea', { id: id, rows: f.rows || 4, spellcheck: 'false', oninput: onchange }); inp.value = cur || '';
      get = function () { return inp.value; };
    } else {
      inp = h('input', { id: id, type: f.t === 'pass' ? 'password' : 'text', inputmode: f.t === 'num' ? 'numeric' : null, value: isEmpty(cur) ? '' : String(cur),
        placeholder: f.ph || (f.def != null ? String(f.def) : null), autocomplete: f.t === 'pass' ? 'new-password' : 'off', spellcheck: 'false', oninput: onchange });
      get = function () { return inp.value.trim(); };
    }
    var err = h('p', 'err'), node;
    var extra = f.t === 'pass' ? btn(T('show'), function () { inp.type = inp.type === 'password' ? 'text' : 'password'; this.textContent = inp.type === 'password' ? T('show') : T('hide'); }, 'small') : null;
    if (f.t === 'bool') node = h('div', 'fld chk', h('label', { 'for': id }, inp, h('span', { text: f.l })), f.hint && h('p', { cls: 'muted small', text: f.hint }), err);
    else node = h('div', 'fld', h('label', { 'for': f.t === 'list' ? null : id, text: f.l }), extra ? h('div', 'row', inp, extra) : inp, f.hint && h('p', { cls: 'muted small', text: f.hint }), err);
    return { f: f, node: node, get: get, check: function () {
      if (node.hidden) return true;
      var v = get(), m = null, vals = Array.isArray(v) ? v : isEmpty(v) ? [] : [String(v)];
      if (f.req && !vals.length) m = T('required field');
      else if (f.t === 'num' && vals.length && !/^-?\d+$/.test(vals[0])) m = T('number required');
      else if (f.v && f.t !== 'bool') vals.some(function (x) { m = f.v(x); return m; });
      err.textContent = m || ''; return !m;
    } };
  }

  // один розділ UCI
  function sectionBox(spec, sec, ctx) {
    var flds = [], known = { }, body = h('div', 'grid'), isNew = !sec['.name'] || sec['.new'];
    function deps() {
      var vals = {}; flds.forEach(function (x) { vals[x.f.o] = x.get(); });
      Object.keys(sec).forEach(function (k) { if (!(k in vals)) vals[k] = sec[k]; });
      flds.forEach(function (x) { if (x.f.dep) x.node.hidden = !x.f.dep(vals); });
    }
    function refresh() { deps(); ctx.changed(); }
    (spec.fields || []).forEach(function (f) { known[f.o] = 1; var x = field(f, sec, refresh); flds.push(x); body.appendChild(x.node); });
    // решта параметрів, про які форма не знає: щоб жодна можливість не загубилась
    var others = h('div', 'grid'), oth = [];
    function other(k, v) {
      var x = field({ o: k, l: k, t: Array.isArray(v) ? 'list' : 'text' }, (function () { var o = {}; o[k] = v; return o; })(), refresh);
      var del = btn('×', function () { x.gone = true; x.node.remove(); refresh(); }, 'icon'); del.setAttribute('aria-label', T('Delete option ') + k);
      x.node.appendChild(del); x.node.classList.add('oth'); oth.push(x); others.appendChild(x.node);
    }
    Object.keys(sec).forEach(function (k) { if (k.charAt(0) !== '.' && !known[k]) other(k, sec[k]); });
    var more = h('details', 'more', h('summary', { text: T('Other options') + (oth.length ? ' (' + oth.length + ')' : '') }), others,
      h('div', 'row', btn(T('+ option'), function () {
        P.prompt(T('New option'), T('Option name (as in the config file)'), V.name).then(function (k) {
          if (!k) return; if (known[k] || oth.some(function (x) { return x.f.o === k && !x.gone; })) return toast(T('This option already exists'), 'bad');
          other(k, ''); refresh();
        });
      }, 'small'), btn(T('+ list'), function () {
        P.prompt(T('New list'), T('List option name'), V.name).then(function (k) { if (k) { other(k, []); refresh(); } });
      }, 'small')));
    if (spec.raw) more.open = true;
    var box = { sec: sec, node: null, removed: false,
      check: function () { return flds.concat(oth.filter(function (x) { return !x.gone; })).map(function (x) { return x.check(); }).every(Boolean); },
      // зміни цього розділу як виклики uci
      calls: function (config) {
        var set = {}, del = [], n = 0, base = isNew ? {} : sec;   // у нового розділу записуємо все, що задано
        function one(k, v, orig) {
          if (same(v, orig)) return;
          if (isEmpty(v)) { if (!isEmpty(orig)) del.push(k); } else { set[k] = v; n++; }
        }
        flds.forEach(function (x) {
          var v = x.get(); one(x.f.o, v, base[x.f.o]);
          // also: параметри, що мають змінюватись разом із цим (наприклад рядок TZ разом з назвою поясу)
          if (x.f.also && !same(v, base[x.f.o])) { var m = x.f.also(v); Object.keys(m).forEach(function (k) { one(k, m[k], base[k]); }); }
        });
        oth.forEach(function (x) { if (x.gone) { if (!isEmpty(base[x.f.o])) del.push(x.f.o); } else one(x.f.o, x.get(), base[x.f.o]); });
        if (isNew) {
          var a = { config: config, type: sec['.type'], values: set };
          if (!sec['.anonymous'] && sec['.name']) a.name = sec['.name'];
          return [['uci', 'add', a]];
        }
        var out = [];
        if (n) out.push(['uci', 'set', { config: config, section: sec['.name'], values: set }]);
        if (del.length) out.push(['uci', 'delete', { config: config, section: sec['.name'], options: del }]);
        return out;
      } };
    var title = spec.label ? spec.label(sec) : (sec['.anonymous'] ? '' : sec['.name']);
    var head = h('summary', null, h('span', { cls: 'sec-t', text: title || spec.title || sec['.type'] }),
      spec.note && h('span', { cls: 'muted small', text: ' ' + (spec.note(sec) || '') }));
    var tools = h('div', 'row end');
    if (spec.sort) add(tools, [btn('↑', function () { ctx.move(box, -1); }, 'icon'), btn('↓', function () { ctx.move(box, 1); }, 'icon')]);
    if (spec.remove) tools.appendChild(btn(T('Delete'), function () { ctx.remove(box); }, 'small danger'));
    box.node = h('details', { cls: 'sec', open: spec.open || isNew || spec.single }, head, body, more, tools.childNodes.length ? tools : null);
    deps();
    return box;
  }

  /* Форма одного файла налаштувань: P.form({config, sections: [...]}, усі розділи файла) -> {node, check(), calls()} */
  P.form = function (schema, all, changed) {
    var root = h('div', 'stack'), groups = [];
    schema.sections.forEach(function (spec) {
      var boxes = [], gone = [], order0, list = h('div', 'stack'), dirtyOrder = false;
      var ctx = { changed: function () { if (changed) changed(); },
        remove: function (b) {
          P.confirm(T('Delete?'), T('Section "') + (b.node.querySelector('.sec-t').textContent) + T('" will be deleted after applying.'), T('Delete'), true).then(function (y) {
            if (!y) return; b.node.remove(); boxes.splice(boxes.indexOf(b), 1); if (!b.sec['.new']) gone.push(b.sec['.name']); if (changed) changed();
          });
        },
        move: function (b, d) {
          var i = boxes.indexOf(b), j = i + d; if (j < 0 || j >= boxes.length) return;
          boxes.splice(i, 1); boxes.splice(j, 0, b); list.insertBefore(b.node, d < 0 ? boxes[j + 1].node : (boxes[j - 1].node.nextSibling));
          dirtyOrder = true; if (changed) changed();
        } };
      all.filter(function (s) { return s['.type'] === spec.type && (!spec.filter || spec.filter(s)); }).forEach(function (s) {
        var b = sectionBox(spec, s, ctx); boxes.push(b); list.appendChild(b.node);
      });
      order0 = boxes.map(function (b) { return b.sec['.name']; });
      var head = h('div', 'row between', h('h2', { text: spec.title || spec.type }), spec.add && btn('+ ' + (spec.addLabel || T('add')), function () {
        var go = function (name) {
          var s = { '.type': spec.type, '.new': true, '.anonymous': !name, '.name': name || '' }, fr = typeof spec.fresh === 'function' ? spec.fresh() : spec.fresh || {};
          Object.keys(fr).forEach(function (k) { s[k] = fr[k]; });
          var b = sectionBox(spec, s, ctx); boxes.push(b); list.appendChild(b.node); b.node.scrollIntoView({ block: 'nearest' }); if (changed) changed();
        };
        if (!spec.named) return go('');
        P.prompt(T('New section'), spec.nameLabel || T('Name (Latin letters, no spaces)'), function (v) {
          if (!v && spec.named === 'opt') return null;
          return V.name(v) || (all.concat(boxes.map(function (b) { return b.sec; })).some(function (s) { return s['.name'] === v; }) ? T('this name already exists') : null);
        }).then(function (n) { if (n || (n === '' && spec.named === 'opt')) go(n); });
      }, 'small'));
      if (spec.hint) head = h('div', 'stack', head, h('p', { cls: 'muted small', text: spec.hint }));
      var empty = !boxes.length && !spec.add;
      if (!empty) add(root, h('section', 'card stack', head, list));
      groups.push({ check: function () { return boxes.map(function (b) { return b.check(); }).every(Boolean); },
        calls: function () {
          var out = gone.map(function (n) { return ['uci', 'delete', { config: schema.config, section: n }]; });
          boxes.forEach(function (b) { out = out.concat(b.calls(schema.config)); });
          if (dirtyOrder) {
            var now = boxes.map(function (b) { return b.sec['.name']; }).filter(function (n) { return n && order0.indexOf(n) >= 0; });
            // переставляємо лише між собою: ті самі місця у файлі, новий порядок
            var slots = all.filter(function (s) { return now.indexOf(s['.name']) >= 0; }).map(function (s) { return s['.index']; });
            var names = all.map(function (s) { return s['.name']; });
            var live = function (n) { return gone.indexOf(n) < 0; };
            now.forEach(function (n, i) { names[slots[i]] = n; });
            out.push(['uci', 'order', { config: schema.config, sections: names.filter(live) }]);
          }
          return out;
        } });
    });
    return { node: root, check: function () { return groups.map(function (g) { return g.check(); }).every(Boolean); },
      calls: function () { return groups.reduce(function (a, g) { return a.concat(g.calls()); }, []); } };
  };

  /* Сторінка з формами: P.uciPage(view, [схеми] | function (дані) -> [схеми], {intro, extra(дані) -> вузол, after(зміни)}) */
  P.uciPage = function (view, schemas, opts) {
    opts = opts || {};
    var configs = opts.configs || (Array.isArray(schemas) ? schemas.map(function (s) { return s.config; }) : []);
    function draw() {
      return uci.clean().then(function () { return Promise.all(configs.map(uci.loadSoft)); }).then(function (data) {
        var byCfg = {}; configs.forEach(function (c, i) { byCfg[c] = data[i]; });
        return Promise.resolve(opts.prepare ? opts.prepare(byCfg) : null).then(function (prep) {
          var list = typeof schemas === 'function' ? schemas(byCfg, prep) : schemas, dirty = false;
          var saveBtn = btn(T('Save & apply'), function () { save(false); }, 'primary'), state = h('span', { cls: 'muted small', text: T('no changes') });
          function changed() { dirty = true; state.textContent = T('unsaved changes'); state.className = 'warn small'; }
          var forms = list.map(function (s) { return P.form(s, byCfg[s.config] || [], changed); });
          function save(unsafe) {
            if (!forms.map(function (f) { return f.check(); }).every(Boolean)) {
              var bad = view.querySelector('.err:not(:empty)'); if (bad) { var d = bad.closest('details'); while (d) { d.open = true; d = d.parentElement.closest('details'); } bad.scrollIntoView({ block: 'center' }); }
              return toast(T('Fix the highlighted fields'), 'bad');
            }
            var calls = forms.reduce(function (a, f) { return a.concat(f.calls()); }, []);
            P.apply(calls, { unsafe: unsafe }).then(function (ok) { if (ok) { if (opts.after) opts.after(calls); draw(); } });
          }
          clear(view);
          add(view, [opts.intro && h('p', { cls: 'muted', text: opts.intro }), opts.extra && opts.extra(byCfg, prep), forms.map(function (f) { return f.node; }),
            h('div', 'savebar', saveBtn, btn(T('Discard changes'), function () { draw(); }), state,
              h('details', 'more', h('summary', { text: T('More') }), h('p', { cls: 'muted small', text: T('Without the connection check the router will not restore the old settings by itself. Needed only when you change the address of the router itself.') }),
                btn(T('Apply without check'), function () {
                  P.confirm(T('No auto-rollback?'), T('If the settings turn out to be wrong, the router will not revert them by itself.'), T('Apply'), true).then(function (y) { if (y) save(true); });
                }, 'small danger')))]);
          P.leave = function () { return dirty; };
        });
      }).catch(function (e) { if (!e.auth) { clear(view); add(view, h('p', { cls: 'err', text: e.message })); } });
    }
    return draw();
  };

  // ---------- таблиця ----------
  P.table = function (cols, rows, empty) {
    if (!rows.length) return h('p', { cls: 'muted', text: empty || T('Empty') });
    var t = h('table', null, h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { scope: 'col', text: c }); }))),
      h('tbody', null, rows.map(function (r) { return h('tr', null, r.map(function (c, i) { var td = h('td', { 'data-l': cols[i] }); add(td, c == null ? '—' : c); return td; })); })));
    return h('div', 'tbl', t);
  };
  P.pre = function (text) { return h('pre', { cls: 'out', tabindex: '0', text: text }); };
  P.kv = function (pairs) { return h('dl', 'kv', pairs.filter(Boolean).map(function (p) { return [h('dt', { text: p[0] }), h('dd', null, p[1] == null || p[1] === '' ? '—' : p[1])]; })); };
  P.card = function (title) { var c = h('section', 'card stack', title && h('h2', { text: title })); for (var i = 1; i < arguments.length; i++) add(c, arguments[i]); return c; };
  // оновлювати блок, доки сторінка відкрита
  P.every = function (ms, fn) {
    var gen = P.gen, t;
    (function tick() { if (gen !== P.gen) return; Promise.resolve(document.hidden ? null : fn()).catch(function () {}).then(function () { if (gen === P.gen) t = setTimeout(tick, ms); }); })();
  };
  P.bytes = function (n) {
    if (!(n >= 0)) return '—';
    if (n < 1024) return n + T(' B'); if (n < 1048576) return (n / 1024).toFixed(0) + T(' KB');
    if (n < 1073741824) return (n / 1048576).toFixed(1) + T(' MB'); return (n / 1073741824).toFixed(2) + T(' GB');
  };
  P.dur = function (s) {
    if (!(s >= 0)) return '—';
    var d = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return d ? d + T(' d ') + hh + T(' h') : hh ? hh + T(' h ') + m + T(' min') : m ? m + T(' min') : Math.floor(s) + T(' s');
  };

  // ---------- сторінки й меню ----------
  // P.page('net/wifi', {group: 'Мережа', title: 'Wi-Fi', need: function (feat) -> bool, render: function (view) })
  P.page = function (path, def) { def.path = path; P.pages[path] = def; P.order.push(path); };
  P.gen = 0;
  function nav() {
    var n = clear($('nav')), groups = {}, cur = location.hash.slice(2).split('?')[0] || P.order[0];
    n.appendChild(h('a', { cls: 'nav-a', href: 'index.html', text: T('Overview') }));
    P.order.forEach(function (p) {
      var d = P.pages[p]; if (d.need && !d.need(P.feat)) return;
      var g = groups[d.group]; if (!g) { g = groups[d.group] = h('div', 'nav-g', h('p', { cls: 'nav-t', text: d.group })); n.appendChild(g); }
      g.appendChild(h('a', { cls: 'nav-a', href: '#/' + p, 'aria-current': p === cur ? 'page' : null, text: d.title }));
    });
    if (P.feat.luci) n.appendChild(h('div', 'nav-g', h('p', { cls: 'nav-t', text: T('Fallback access') }), h('a', { cls: 'nav-a', href: '/cgi-bin/luci/', text: T('Old LuCI panel') })));
  }
  function route() {
    var path = location.hash.slice(2).split('?')[0] || P.order[0], d = P.pages[path], view = $('view');
    if (P.leave && P.leave() && !window.confirm(T('There are unsaved changes. Leave the page?'))) { history.replaceState(null, '', '#/' + P.cur); return; }
    P.leave = null; P.gen++; P.cur = path; nav(); $('navbox').open = window.innerWidth >= 900;
    clear(view);
    if (!d || (d.need && !d.need(P.feat))) { add(view, h('p', { cls: 'muted', text: T('This page is not available on this router.') })); return; }
    document.title = d.title + ' · ' + (P.feat.board.hostname || T('router'));
    var body = h('div', 'stack');
    add(view, [h('h1', { cls: 'page-t', text: d.title }), d.intro && h('p', { cls: 'muted', text: d.intro }), body]);
    add(body, h('p', { cls: 'muted', text: T('Loading…') }));
    Promise.resolve().then(function () { return d.render(body); }).catch(function (e) { if (!e.auth) { clear(body); add(body, h('p', { cls: 'err', text: e.message })); } });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', function (ev) { if (P.leave && P.leave()) { ev.preventDefault(); ev.returnValue = ''; } });

  // ---------- вхід ----------
  function logout(msg) {
    P.sid = null; P.gen++; P.leave = null; sessionStorage.removeItem(KEY);
    $('app').hidden = true; $('login').hidden = false; busy(null);
    $('login-err').textContent = msg || ''; $('pw').value = ''; $('pw').focus();
  }
  function detect() {
    return Promise.all([
      rpc([['system', 'board'], ['uci', 'configs']]),
      post({ jsonrpc: '2.0', id: 1, method: 'list', params: ['*'] }, 15000).catch(function () { return null; }),
      fetch('/cgi-bin/cgi-upload', { method: 'POST', cache: 'no-store' }).then(function (r) { return r.status !== 404; }, function () { return false; })
    ]).then(function (r) {
      var f = P.feat; f.board = (r[0][0].ok && r[0][0].data) || {}; f.configs = (r[0][1].ok && r[0][1].data.configs) || [];
      f.objs = (r[1] && r[1].result) || {}; f.cgi = r[2];
      f.acl = r[0][1].ok;
      f.wifi = f.configs.indexOf('wireless') >= 0; f.luci = f.configs.indexOf('luci') >= 0;
      $('host').textContent = f.board.hostname || T('Router'); $('model').textContent = f.board.model || '';
    });
  }
  function enter() {
    return detect().then(function () {
      $('login').hidden = true; $('app').hidden = false;
      if (!P.feat.acl) add(clear($('view')), h('p', { cls: 'err', text: T('The router does not give the panel access to settings. Install the panel ACL file (see README).') }));
      else route();
    });
  }
  $('login-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var b = $('login-btn'), user = $('user').value.trim() || 'root';
    b.disabled = true; $('login-err').textContent = '';
    rpc([['session', 'login', { username: user, password: $('pw').value, timeout: 3600 }]], 15000, ZERO).then(function (r) {
      if (!r[0].ok || !r[0].data.ubus_rpc_session) { $('login-err').textContent = T('Wrong password. Try again.'); $('pw').select(); return; }
      P.sid = r[0].data.ubus_rpc_session; sessionStorage.setItem(KEY, P.sid); $('pw').value = '';
      return enter();
    }).catch(function () { $('login-err').textContent = T('The router is not responding. Check the connection.'); }).then(function () { b.disabled = false; });
  });
  $('logout').addEventListener('click', function () { if (P.sid) rpc([['session', 'destroy', {}]]).catch(function () {}); logout(''); });

  P.start = function () {
    P.sid = sessionStorage.getItem(KEY);
    if (!P.sid) return logout('');
    alive().then(function (yes) { if (yes) return enter(); logout(''); }).catch(function () { logout(T('The router is not responding. Check the connection.')); });
  };
})();
