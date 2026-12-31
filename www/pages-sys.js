/* Сторінки «Система»: назва й час, доступ, автозапуск, планувальник, пакети, копія та прошивка, диски, індикатори, усі налаштування. */
'use strict';
(function () {
  var h = P.h, V = P.V, G = T('System');
  function F(o, l, t, x) { var f = { o: o, l: l, t: t || 'text' }; if (x) Object.keys(x).forEach(function (k) { f[k] = x[k]; }); return f; }
  // редактор текстового файла роутера
  function fileEditor(title, path, hint, after, rows) {
    var ta = h('textarea', { rows: rows || 10, spellcheck: 'false', 'aria-label': title }), box = P.card(title, hint && h('p', { cls: 'muted small', text: hint }), ta,
      h('div', 'row', P.btn(T('Save'), function () {
        var t = ta.value.replace(/\r\n/g, '\n'); if (t && t.slice(-1) !== '\n') t += '\n';
        P.write(path, t).then(function () { return after ? after() : null; }).then(function () { P.toast(T('Saved')); }, P.fail);
      }, 'primary'), h('span', { cls: 'muted small mono', text: path })));
    P.read(path).then(function (t) { ta.value = t || ''; });
    return box;
  }
  // чекати, доки роутер знову відповість
  function waitBack(text, first) {
    P.busy(text); P.leave = null;
    var until = Date.now() + 6 * 60000;
    setTimeout(function tick() {
      fetch('/ubus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'call', params: ['00000000000000000000000000000000', 'session', 'access', {}] }) })
        .then(function (r) { if (!r.ok) throw 0; location.href = 'index.html'; })
        .catch(function () {
          if (Date.now() < until) return setTimeout(tick, 3000);
          P.busy(null); P.dialog(T('The router is not responding'), T('6 minutes have passed. Check that the router LEDs are on and that its address has not changed.'));
        });
    }, first || 20000);
  }

  // ---------- назва й час ----------
  P.page('sys/system', { group: G, title: T('Name & time'), render: function (view) {
    return P.uciPage(view, function (d, tz) {
      var zones = tz ? Object.keys(tz).sort().map(function (z) { return [z, z]; }) : null;
      return [{ config: 'system', sections: [
        { type: 'system', title: T('Router'), single: true, label: function () { return T('Basics'); }, fields: [
          F('hostname', T('Router name'), 'text', { req: true, v: V.host }), F('description', T('Description'), 'text'), F('notes', T('Notes'), 'area'),
          zones ? F('zonename', T('Time zone'), 'select', { opts: zones, def: 'UTC', also: function (v) { return { timezone: (tz[v] || {}).tzstring || 'UTC0' }; } }) : F('zonename', T('Time zone (name)'), 'text', { ph: 'Europe/Kyiv' }),
          zones ? null : F('timezone', T('Time zone (TZ string)'), 'text', { ph: 'EET-2EEST,M3.5.0/3,M10.5.0/4' }),
          F('log_size', T('In-memory log size, KB'), 'num', { ph: '128' }), F('log_ip', T('Send the log to a server (address)'), 'text', { v: V.ip }),
          F('log_port', T('Log server port'), 'num', { v: V.range(1, 65535), ph: '514' }), F('log_proto', T('Log server protocol'), 'select', { opts: [['', 'UDP'], ['udp', T('UDP (explicit)')], ['tcp', 'TCP']] }),
          F('log_file', T('Write the log to a file'), 'text', { ph: '/tmp/system.log' }), F('conloglevel', T('Console log level'), 'num', { v: V.range(1, 8), ph: '7' }),
          F('cronloglevel', T('Cron log level'), 'num', { v: V.range(0, 9), hint: T('9: errors only, 8: normal, 5: everything') }),
          F('ttylogin', T('Ask for a password on the console'), 'bool', { def: '0' })].filter(Boolean) },
        { type: 'timeserver', title: T('Time synchronisation (NTP)'), single: true, label: function () { return T('Time servers'); }, fields: [
          F('enabled', T('Sync time with the internet'), 'bool', { def: '1' }), F('enable_server', T('Serve time to devices on the network'), 'bool', { def: '0' }),
          F('server', T('Time servers'), 'list', { ph: '0.openwrt.pool.ntp.org' }), F('interface', T('Serve only on interface'), 'text', { dep: function (v) { return v.enable_server === '1'; } }),
          F('use_dhcp', T('Use time servers from the ISP'), 'bool', { def: '1' })] }
      ] }];
    }, { configs: ['system'], prepare: function () { return P.has('luci', 'getTimezones') ? P.soft('luci', 'getTimezones') : null; }, extra: function () {
      var t = h('b', { text: '…' });
      P.soft('system', 'info').then(function (i) { if (i && i.localtime) { var d = new Date(i.localtime * 1000); t.textContent = d.toISOString().slice(0, 19).replace('T', ' '); } });
      return P.card(T('Router time'), h('p', null, t), P.has('luci', 'setLocaltime') && h('div', 'row', P.btn(T('Sync with this device'), function () {
        P.call('luci', 'setLocaltime', { localtime: Math.floor(Date.now() / 1000) }).then(function () { P.toast(T('Time set')); P.pages['sys/system'].render(view); }, P.fail);
      }, 'small')));
    } });
  } });

  // ---------- доступ ----------
  P.page('sys/access', { group: G, title: T('Password & access'), render: function (view) {
    var p1 = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': T('New password') }), p2 = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': T('New password again') });
    function setPw() {
      if (p1.value.length < 1) return P.toast(T('Enter a new password'), 'bad');
      if (p1.value !== p2.value) return P.toast(T('Passwords do not match'), 'bad');
      var job = P.has('luci', 'setPassword') ? P.call('luci', 'setPassword', { username: 'root', password: p1.value }).then(function (r) { if (r.result === false) throw new Error(T('The router rejected the password')); })
        : P.call('rpc-sys', 'password_set', { user: 'root', password: p1.value });
      job.then(function () { p1.value = p2.value = ''; P.toast(T('Password changed. It also applies to SSH.')); }, P.fail);
    }
    var pw = P.card(T('Router password'), h('p', { cls: 'muted small', text: T('One password for this panel and for SSH login (user root).') }),
      h('div', 'grid', h('div', 'fld', h('label', { text: T('New password') }), p1), h('div', 'fld', h('label', { text: T('Again') }), p2)), h('div', 'row', P.btn(T('Change password'), setPw, 'primary')));
    return P.uciPage(view, [
      { config: 'dropbear', sections: [{ type: 'dropbear', title: T('SSH access'), add: true, remove: true, addLabel: T('another port'), label: function (s) { return T('port ') + (s.Port || '22') + (s.Interface ? ' · ' + s.Interface : ''); }, fields: [
        F('enable', T('Enabled'), 'bool', { def: '1' }), F('Port', T('Port'), 'num', { v: V.range(1, 65535), ph: '22' }), F('Interface', T('Only from network'), 'text', { ph: 'lan', hint: T('Empty: from all networks') }),
        F('PasswordAuth', T('Allow password login'), 'bool', { def: 'on' }), F('RootPasswordAuth', T('Allow root login with password'), 'bool', { def: 'on' }),
        F('GatewayPorts', T('Other hosts may use SSH port forwards'), 'bool', { def: '0' }), F('IdleTimeout', T('Drop idle sessions after, s'), 'num'), F('MaxAuthTries', T('Login attempts'), 'num', { ph: '3' })] }] },
      { config: 'uhttpd', sections: [
        { type: 'uhttpd', title: T('Web access (this panel)'), label: function (s) { return s['.name']; }, fields: [
          F('listen_http', T('HTTP addresses and ports'), 'list', { ph: '0.0.0.0:80' }), F('listen_https', T('HTTPS addresses and ports'), 'list', { ph: '0.0.0.0:443' }),
          F('redirect_https', T('Redirect HTTP to HTTPS'), 'bool', { def: '0' }), F('rfc1918_filter', T('Reject requests from private addresses to the public one'), 'bool', { def: '1' }),
          F('max_requests', T('Concurrent requests'), 'num', { ph: '3' }), F('max_connections', T('Concurrent connections'), 'num', { ph: '100' }),
          F('script_timeout', T('Script timeout, s'), 'num', { ph: '60' }), F('network_timeout', T('Network timeout, s'), 'num', { ph: '30' }),
          F('index_page', T('Index pages'), 'list', { ph: 'index.html' }), F('cert', T('Certificate'), 'text'), F('key', T('Certificate key'), 'text'), F('home', T('Document root'), 'text')] },
        { type: 'cert', title: T('Self-signed certificate'), fields: [F('days', T('Valid for, days'), 'num'), F('key_type', T('Key type'), 'select', { opts: [['ec', 'EC'], ['rsa', 'RSA']] }), F('bits', T('RSA key length'), 'num'),
          F('ec_curve', T('EC curve'), 'text'), F('commonname', T('Common name'), 'text'), F('country', T('Country'), 'text'), F('state', T('State'), 'text'), F('location', T('City'), 'text')] }] }
    ], { extra: function () {
      return [pw, fileEditor(T('SSH keys'), '/etc/dropbear/authorized_keys', T('Public keys that can log in over SSH without a password. One key per line.'), null, 5)];
    }, intro: T('Be careful when changing the web access port or address: the panel may become unreachable, and the router will then restore the previous settings by itself.') });
  } });

  // ---------- автозапуск ----------
  P.page('sys/startup', { group: G, title: T('Services & startup'), need: function () { return P.has('rc'); }, render: function (view) {
    var box = h('div');
    function load() {
      return P.call('rc', 'list').then(function (r) {
        var rows = Object.keys(r).sort(function (a, b) { return (r[a].start || 999) - (r[b].start || 999) || (a < b ? -1 : 1); }).map(function (n) {
          var s = r[n], act = function (a, label) { return P.btn(label, function () {
            P.call('rc', 'init', { name: n, action: a }, 60000).then(function () { P.toast(n + ': ' + label.toLowerCase()); setTimeout(load, 1200); }, P.fail);
          }, 'small'); };
          return [h('span', { cls: 'mono', text: n }), s.start == null ? '—' : s.start, s.enabled ? h('span', { cls: 'ok', text: T('yes') }) : h('span', { cls: 'muted', text: T('no') }),
            s.running == null ? '—' : s.running ? h('span', { cls: 'ok', text: T('up') }) : h('span', { cls: 'muted', text: T('stopped') }),
            h('div', 'row', act(s.enabled ? 'disable' : 'enable', s.enabled ? T('Disable autostart') : T('Enable autostart')), act('start', T('Start')), act('restart', T('Restart service')), act('stop', T('Stop service')))];
        });
        P.clear(box).appendChild(P.table([T('Service'), T('Order'), T('Autostart'), T('Now'), T('Actions')], rows));
      });
    }
    P.clear(view);
    view.appendChild(P.card(T('Services'), h('p', { cls: 'muted small', text: T('Stopping network, uhttpd or rpcd will cut off access to the panel.') }), box));
    view.appendChild(fileEditor(T('Custom startup commands'), '/etc/rc.local', T('Run at the end of the router boot. The last line must stay exit 0.')));
    return load();
  } });

  // ---------- планувальник ----------
  P.page('sys/cron', { group: G, title: T('Scheduler'), render: function (view) {
    P.clear(view).appendChild(fileEditor(T('Scheduled tasks'), '/etc/crontabs/root', T('Line format: minute hour day month weekday command. For example "0 4 * * * reboot" reboots the router every day at 4:00.'), function () {
      return P.exec('/etc/init.d/cron', ['reload']).catch(function () { return P.soft('rc', 'init', { name: 'cron', action: 'reload' }); });
    }, 14));
  } });

  // ---------- пакети ----------
  P.page('sys/pkg', { group: G, title: T('Software (packages)'), render: function (view) {
    return Promise.all([P.soft('file', 'stat', { path: '/usr/bin/apk' }), P.soft('file', 'stat', { path: '/bin/opkg' }), P.soft('system', 'info')]).then(function (st) {
      var apk = !!st[0], bin = apk ? '/usr/bin/apk' : '/bin/opkg';
      P.clear(view);
      if (!st[0] && !st[1]) { view.appendChild(h('p', { cls: 'muted', text: T('This router has no package manager.') })); return; }
      var out = P.pre(''), box = h('div'), q = h('input', { type: 'search', placeholder: T('Name or part of the name'), 'aria-label': T('Package search') });
      var root = (st[2] || {}).root;
      // довгі дії (оновлення списків, встановлення, вилучення) йдуть у фоні через допоміжний сценарій; короткі запити напряму
      function run(args, label, job) {
        out.textContent = label + '…'; out.hidden = false;
        var p = job ? P.job(job[0], job[1], function (log) { out.textContent = label + '…\n' + log; out.scrollTop = out.scrollHeight; }) : P.exec(bin, args);
        return p.then(function (r) {
          out.textContent = ((r.out + (r.err ? '\n' + r.err : '')).trim() || T('Done')) + (job ? (r.code ? T('\n\nFailed (code ') + r.code + ').' : T('\n\nDone.')) : '');
          if (job && r.code) throw new Error(T('Action failed')); return r;
        }, function (e) { out.textContent = e.message; throw e; });
      }
      function parse(text) {
        return text.split('\n').map(function (l) {
          var m = apk ? /^(\S+?)-(\d[^\s-]*(?:-r\d+)?)\s.*?(\[[^\]]*\])?\s*$/.exec(l + ' ') : /^(\S+) - (\S+)/.exec(l);
          return m ? { name: m[1], ver: m[2], inst: apk ? /installed|upgradable/.test(m[3] || '') : null } : null;
        }).filter(Boolean);
      }
      function show(list, installed) {
        var rows = list.slice(0, 400).map(function (p) {
          var isIn = installed || p.inst;
          return [h('span', { cls: 'mono', text: p.name }), p.ver, isIn ? P.btn(T('Delete'), function () {
            P.confirm(T('Remove ') + p.name + '?', T('If the router or this panel depends on the package, they may break.'), T('Delete'), true).then(function (y) { if (y) run(null, T('Removing ') + p.name, ['remove', p.name]).then(listInstalled, function () {}); });
          }, 'small danger') : P.btn(T('Install'), function () {
            P.confirm(T('Install ') + p.name + '?', T('The package will take space in the router flash memory.'), T('Install')).then(function (y) { if (y) run(null, T('Installing ') + p.name, ['install', p.name]).then(function () {}, function () {}); });
          }, 'small')];
        });
        P.clear(box).appendChild(P.table([T('Package'), T('Version'), ''], rows, T('Nothing found. If you were looking for a new package, update the lists first.')));
        if (list.length > 400) box.appendChild(h('p', { cls: 'muted small', text: T('Showing the first 400 of ') + list.length + T('. Refine the search.') }));
      }
      function listInstalled() { return P.exec(bin, apk ? ['list', '-I'] : ['list-installed']).then(function (r) { var t = q.value.trim().toLowerCase(); show(parse(r.out).filter(function (p) { return !t || p.name.indexOf(t) >= 0; }), true); }, P.fail); }
      function search() {
        var t = q.value.trim(); if (!/^[a-zA-Z0-9_.+-]+$/.test(t)) return P.toast(T('Enter part of the name in Latin letters'), 'bad');
        P.exec(bin, ['list', '*' + t + '*']).then(function (r) { show(parse(r.out), false); }, P.fail);
      }
      var up = h('input', { type: 'file', accept: apk ? '.apk' : '.ipk', 'aria-label': T('Package file') });
      out.hidden = true;
      view.appendChild(P.card(null, root && h('p', { cls: 'muted', text: T('Free flash space: ') + P.bytes(root.avail * 1024) + T(' of ') + P.bytes(root.total * 1024) + '.' }),
        h('div', 'row', q, P.btn(T('Installed'), listInstalled), P.btn(T('Search new'), search), P.btn(T('Update lists'), function () { run(null, T('Downloading package lists'), ['update']).catch(function () {}); }),
          P.btn(T('Available upgrades'), function () { run(apk ? ['list', '-u'] : ['list-upgradable'], T('Checking')).catch(function () {}); })), out, box));
      view.appendChild(P.card(T('Install from file'), h('p', { cls: 'muted small', text: T('The router does not verify the signature of a package file. Install only what you trust.') }), h('div', 'row', up, P.btn(T('Install file'), function () {
        var f = up.files[0]; if (!f) return P.toast(T('Choose a file'), 'bad');
        var path = apk ? '/tmp/upload.apk' : '/tmp/upload.ipk';
        P.confirm(T('Install ') + f.name + '?', T('The package signature is not verified.'), T('Install'), true).then(function (y) {
          if (y) P.upload(f, path).then(function () { return run(null, T('Installing ') + f.name, ['install-file']); }).catch(P.fail);
        });
      }))));
      view.appendChild(h('details', 'more', h('summary', { text: T('Package feeds') }),
        fileEditor(T('Custom feeds'), apk ? '/etc/apk/repositories.d/customfeeds.list' : '/etc/opkg/customfeeds.conf', T('Additional repositories, one per line.'), null, 4),
        fileEditor(T('Firmware feeds'), apk ? '/etc/apk/repositories.d/distfeeds.list' : '/etc/opkg/distfeeds.conf', T('Default OpenWrt repositories. Do not change without need.'), null, 7)));
      return listInstalled();
    });
  } });

  // ---------- копія й прошивка ----------
  P.page('sys/backup', { group: G, title: T('Backup & firmware'), render: function (view) {
    var host = P.feat.board.hostname || 'router', day = new Date().toISOString().slice(0, 10), cgi = P.feat.cgi;
    var noCgi = h('p', { cls: 'err', text: T('File transfer needs the cgi-io package. It is not installed on this router.') });
    P.clear(view);
    // копія
    var listOut = P.pre(''); listOut.hidden = true;
    view.appendChild(P.card(T('Settings backup'), h('p', { cls: 'muted', text: T('An archive with all router settings. It contains Wi-Fi passwords and other secrets: keep it safe.') }),
      cgi ? h('div', 'row', P.btn(T('Download backup'), function () { P.download('/cgi-bin/cgi-backup', { sessionid: P.sid }, 'backup-' + host + '-' + day + '.tar.gz').then(function () { P.toast(T('Backup saved')); }, P.fail); }, 'primary'),
        P.btn(T('What goes into the backup'), function () { P.exec('/sbin/sysupgrade', ['--list-backup']).then(function (r) { listOut.hidden = false; listOut.textContent = r.out || r.err; }, P.fail); })) : noCgi, listOut));
    // відновлення
    var bf = h('input', { type: 'file', accept: '.gz,.tgz,.tar', 'aria-label': T('Backup file') });
    view.appendChild(P.card(T('Restore from backup'), h('p', { cls: 'muted', text: T('Settings from the archive will replace the current ones, then the router will reboot.') }), cgi ? h('div', 'row', bf, P.btn(T('Restore'), function () {
      var f = bf.files[0]; if (!f) return P.toast(T('Choose a backup file'), 'bad');
      P.busy(T('Uploading file…'));
      P.upload(f, '/tmp/backup.tar.gz').then(function () { return P.exec('/bin/tar', ['-tzf', '/tmp/backup.tar.gz']); }).then(function (r) {
        P.busy(null);
        if (r.code) throw new Error(T('This is not a settings backup archive.'));
        return P.dialog(T('Restore these files?'), h('div', 'stack', h('p', { text: T('The backup contains ') + r.out.split('\n').filter(Boolean).length + T(' files. Current settings will be replaced and the router will reboot.') }), P.pre(r.out)), [[T('Cancel'), false], [T('Restore & reboot'), true, 'danger']]);
      }).then(function (y) {
        if (!y) return;
        P.busy(T('Restoring…'));
        return P.exec('/sbin/sysupgrade', ['--restore-backup', '/tmp/backup.tar.gz']).then(function (r) {
          if (r.code) throw new Error(T('Restore failed: ') + (r.err || r.out));
          return P.call('system', 'reboot').then(function () { waitBack(T('The router is rebooting with the restored settings…')); });
        });
      }).catch(function (e) { P.busy(null); P.fail(e); });
    }, 'danger')) : null));
    view.appendChild(fileEditor(T('What to keep during a firmware upgrade'), '/etc/sysupgrade.conf', T('Extra files and directories that go into the backup and survive a firmware upgrade. One path per line.'), null, 6));
    // прошивка
    var ff = h('input', { type: 'file', accept: '.bin,.img,.itb,.gz', 'aria-label': T('Firmware file') }), prog = h('span', 'muted small');
    view.appendChild(P.card(T('Upgrade firmware'), h('p', { cls: 'muted', text: T('A sysupgrade file for exactly this model is required') + (P.feat.board.model ? ' (' + P.feat.board.model + ')' : '') + T('. Do not power off during flashing.') }),
      cgi ? h('div', 'row', ff, P.btn(T('Verify file'), function () {
        var f = ff.files[0]; if (!f) return P.toast(T('Choose a firmware file'), 'bad');
        var info;
        P.busy(T('Uploading the file to the router…'));
        P.upload(f, '/tmp/firmware.bin', function (p) { prog.textContent = Math.round(p * 100) + ' %'; }).then(function (u) { info = u; return P.call('system', 'validate_firmware_image', { path: '/tmp/firmware.bin' }); }).then(function (v) {
          P.busy(null); prog.textContent = '';
          var keep = h('input', { type: 'checkbox', id: 'fw-keep', checked: v.allow_backup !== false }), force = h('input', { type: 'checkbox', id: 'fw-force' });
          var ok = v.valid, body = h('div', 'stack',
            h('p', { cls: ok ? 'ok' : 'err', text: ok ? T('The router confirmed: the file fits this model.') : T('The router says the file does NOT fit this model. Flashing may brick the router.') }),
            P.kv([[T('File'), f.name], [T('Size'), P.bytes(info.size)], ['SHA-256', h('span', { cls: 'mono small', text: info.sha256sum || '—' })]]),
            h('div', 'fld chk', h('label', { 'for': 'fw-keep' }, keep, h('span', { text: T('Keep settings') }))),
            !ok && v.forceable ? h('div', 'fld chk', h('label', { 'for': 'fw-force' }, force, h('span', { text: T('Flash despite the warning (at your own risk)') }))) : null);
          if (v.allow_backup === false) keep.disabled = true;
          return P.dialog(T('Flash the router?'), body, [[T('Cancel'), false], [T('Flash'), true, 'danger']]).then(function (y) {
            if (!y) return P.soft('file', 'remove', { path: '/tmp/firmware.bin' });
            if (!ok && !(v.forceable && force.checked)) return P.toast(T('The file does not fit, flashing cancelled'), 'bad');
            var args = []; if (!ok) args.push('--force'); if (!keep.checked) args.push('-n'); args.push('/tmp/firmware.bin');
            waitBack(T('The router is being flashed. Do not power off. This takes 2–4 minutes…'), 90000);
            P.exec('/sbin/sysupgrade', args).catch(function () {});
          });
        }).catch(function (e) { P.busy(null); prog.textContent = ''; P.fail(e); });
      }, 'primary'), prog) : null));
    // перезавантаження й скидання
    view.appendChild(P.card(T('Reboot & reset'), h('div', 'row', P.btn(T('Reboot the router'), function () {
      P.confirm(T('Reboot the router?'), T('Internet and Wi-Fi will be gone for about a minute.'), T('Reboot')).then(function (y) { if (y) P.call('system', 'reboot').then(function () { waitBack(T('The router is rebooting…')); }, P.fail); });
    }), P.btn(T('Factory reset'), function () {
      P.prompt(T('Reset all settings?'), T('All settings and installed packages will be erased. To confirm, type the word RESET')).then(function (v) {
        if (v == null) return; if (v !== T('RESET')) return P.toast(T('Reset cancelled'), 'bad');
        waitBack(T('The router is resetting and rebooting. Its address will become the default one (usually 192.168.1.1)…'), 60000);
        P.exec('/sbin/firstboot', ['-r', '-y']).catch(function () {});
      });
    }, 'danger'))));
    // розділи флеш-пам'яті
    if (cgi) P.read('/proc/mtd').then(function (t) {
      var rows = (t || '').split('\n').map(function (l) { return /^mtd(\d+): ([0-9a-f]+) [0-9a-f]+ "(.*)"/.exec(l); }).filter(Boolean).map(function (m) {
        return [m[3], P.bytes(parseInt(m[2], 16)), P.btn(T('Download'), function () { P.download('/cgi-bin/cgi-download', { sessionid: P.sid, path: '/dev/mtdblock' + m[1], filename: host + '.mtd' + m[1] + '.bin' }, host + '.mtd' + m[1] + '.bin').catch(P.fail); }, 'small')];
      });
      if (rows.length) view.appendChild(h('details', 'more', h('summary', { text: T('Flash partitions (for a full firmware backup)') }), P.table([T('Partition'), T('Size'), ''], rows)));
    });
  } });

  // ---------- диски ----------
  P.page('sys/mounts', { group: G, title: T('Disks & mount points'), render: function (view) {
    var get = P.has('luci', 'getMountPoints') ? P.soft('luci', 'getMountPoints').then(function (r) { return ((r || {}).result || []).map(function (m) { return [m.device, m.mount, P.bytes(m.size), P.bytes(m.avail)]; }); })
      : P.read('/proc/mounts').then(function (t) { return (t || '').split('\n').filter(Boolean).map(function (l) { var p = l.split(' '); return [p[0], p[1], p[2], '—']; }); });
    return get.then(function (rows) {
      var card = P.card(T('Mounted now'), P.table([T('Device'), T('To'), T('Size'), T('Free')], rows));
      if (P.feat.configs.indexOf('fstab') < 0) { P.clear(view).appendChild(card); return; }
      return P.uciPage(view, [{ config: 'fstab', sections: [
        { type: 'global', title: T('General'), single: true, label: function () { return T('Automation'); }, fields: [F('auto_mount', T('Mount attached disks automatically'), 'bool', { def: '1' }), F('auto_swap', T('Enable detected swap'), 'bool', { def: '1' }),
          F('anon_mount', T('Mount disks that are not listed'), 'bool', { def: '0' }), F('anon_swap', T('Enable swap that is not listed'), 'bool', { def: '0' }), F('check_fs', T('Check the filesystem before mounting'), 'bool', { def: '0' }), F('delay_root', T('Wait for the root disk, s'), 'num')] },
        { type: 'mount', title: T('Mount points'), add: true, remove: true, addLabel: T('mount point'), label: function (s) { return s.target || T('(new entry)'); }, note: function (s) { return s.uuid || s.label || s.device || ''; },
          fields: [F('enabled', T('Enabled'), 'bool', { def: '1' }), F('target', T('Mount to'), 'text', { req: true, ph: '/mnt/usb' }), F('uuid', T('Disk UUID'), 'text'), F('label', T('Disk label'), 'text'), F('device', T('Device'), 'text', { ph: '/dev/sda1' }),
            F('fstype', T('Filesystem'), 'text', { ph: 'auto' }), F('options', T('Mount options'), 'text', { ph: 'rw,noatime' }), F('enabled_fsck', T('Check before mounting'), 'bool', { def: '0' })] },
        { type: 'swap', title: 'Swap', add: true, remove: true, addLabel: 'swap', label: function (s) { return s.device || s.uuid || s.label || T('(new)'); },
          fields: [F('enabled', T('Enabled'), 'bool', { def: '1' }), F('device', T('Device'), 'text'), F('uuid', 'UUID', 'text'), F('label', T('Mark'), 'text')] }
      ] }], { extra: function () { return card; } });
    });
  } });

  // ---------- індикатори ----------
  P.page('sys/leds', { group: G, title: T('LEDs'), render: function (view) {
    return P.uciPage(view, function (d, leds) {
      var names = ((leds || {}).entries || []).map(function (e) { return [e.name, e.name]; });
      return [{ config: 'system', sections: [{ type: 'led', title: T('LEDs'), add: true, remove: true, addLabel: T('LED'), label: function (s) { return s.name || s.sysfs || T('(new)'); }, note: function (s) { return s.trigger || ''; },
        hint: names.length ? null : T('The system sees no controllable LEDs on this device.'), fields: [
          F('name', T('Name'), 'text'), F('sysfs', T('LED name'), names.length ? 'select' : 'text', { opts: names, req: true }),
          F('trigger', T('Trigger'), 'select', { opts: [['none', T('default state only')], ['default-on', T('always on')], ['heartbeat', T('heartbeat (load)')], ['timer', T('timer blink')], ['netdev', T('network activity')]] }),
          F('default', T('On by default'), 'bool', { def: '0' }), F('dev', T('Network device'), 'text', { ph: 'wan', dep: function (v) { return v.trigger === 'netdev'; } }),
          F('mode', T('Reacts to'), 'list', { ph: 'link', hint: 'link, tx, rx', dep: function (v) { return v.trigger === 'netdev'; } }),
          F('delayon', T('On time, ms'), 'num', { dep: function (v) { return v.trigger === 'timer'; } }), F('delayoff', T('Off time, ms'), 'num', { dep: function (v) { return v.trigger === 'timer'; } })] }] }];
    }, { configs: ['system'], prepare: function () { return P.soft('file', 'list', { path: '/sys/class/leds' }); } });
  } });

  // ---------- усі налаштування ----------
  P.page('sys/uci', { group: G, title: T('All settings'), intro: T('Every router config file (UCI) as it is: all sections and options. For anything not covered by the other pages.'), render: function (view) {
    var sel = h('select', { 'aria-label': T('Config file') }, P.feat.configs.slice().sort().map(function (c) { return h('option', { value: c, text: c }); })), body = h('div', 'stack'), extra = [];
    function draw() {
      var cfg = sel.value;
      return P.uciPage(body, function (d) {
        var types = []; (d[cfg] || []).forEach(function (s) { if (types.indexOf(s['.type']) < 0) types.push(s['.type']); });
        extra.forEach(function (t) { if (types.indexOf(t) < 0) types.push(t); });
        return [{ config: cfg, sections: types.map(function (t) { return { type: t, title: t, add: true, remove: true, sort: true, named: 'opt', raw: true, fields: [], nameLabel: T('Section name (empty: anonymous)') }; }) }];
      }, { configs: [cfg], extra: function () {
        return h('div', 'row', P.btn(T('+ section of a new type'), function () {
          P.prompt(T('New section type'), T('Section type (as in the file: for example rule or interface)'), V.name).then(function (t) { if (t) { extra.push(t); draw(); } });
        }, 'small'));
      } });
    }
    sel.addEventListener('change', function () { extra = []; draw(); });
    var hash = /[?&]c=([a-zA-Z0-9_-]+)/.exec(location.hash); if (hash && P.feat.configs.indexOf(hash[1]) >= 0) sel.value = hash[1];
    P.clear(view); view.appendChild(P.card(null, h('div', 'row', h('label', { text: T('File:') }), sel))); view.appendChild(body);
    return draw();
  } });
})();
