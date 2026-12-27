/* Сторінки «Система»: назва й час, доступ, автозапуск, планувальник, пакети, копія та прошивка, диски, індикатори, усі налаштування. */
'use strict';
(function () {
  var h = P.h, V = P.V, G = 'Система';
  function F(o, l, t, x) { var f = { o: o, l: l, t: t || 'text' }; if (x) Object.keys(x).forEach(function (k) { f[k] = x[k]; }); return f; }
  // редактор текстового файла роутера
  function fileEditor(title, path, hint, after, rows) {
    var ta = h('textarea', { rows: rows || 10, spellcheck: 'false', 'aria-label': title }), box = P.card(title, hint && h('p', { cls: 'muted small', text: hint }), ta,
      h('div', 'row', P.btn('Зберегти', function () {
        var t = ta.value.replace(/\r\n/g, '\n'); if (t && t.slice(-1) !== '\n') t += '\n';
        P.write(path, t).then(function () { return after ? after() : null; }).then(function () { P.toast('Збережено'); }, P.fail);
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
          P.busy(null); P.dialog('Роутер не відповідає', 'Минуло 6 хвилин. Перевірте, чи світяться індикатори роутера і чи не змінилась його адреса.');
        });
    }, first || 20000);
  }

  // ---------- назва й час ----------
  P.page('sys/system', { group: G, title: 'Назва й час', render: function (view) {
    return P.uciPage(view, function (d, tz) {
      var zones = tz ? Object.keys(tz).sort().map(function (z) { return [z, z]; }) : null;
      return [{ config: 'system', sections: [
        { type: 'system', title: 'Роутер', single: true, label: function () { return 'Основне'; }, fields: [
          F('hostname', 'Назва роутера', 'text', { req: true, v: V.host }), F('description', 'Опис', 'text'), F('notes', 'Нотатки', 'area'),
          zones ? F('zonename', 'Часовий пояс', 'select', { opts: zones, def: 'UTC', also: function (v) { return { timezone: (tz[v] || {}).tzstring || 'UTC0' }; } }) : F('zonename', 'Часовий пояс (назва)', 'text', { ph: 'Europe/Kyiv' }),
          zones ? null : F('timezone', 'Часовий пояс (рядок TZ)', 'text', { ph: 'EET-2EEST,M3.5.0/3,M10.5.0/4' }),
          F('log_size', 'Розмір журналу в пам\u2019яті, КБ', 'num', { ph: '128' }), F('log_ip', 'Надсилати журнал на сервер (адреса)', 'text', { v: V.ip }),
          F('log_port', 'Порт сервера журналу', 'num', { v: V.range(1, 65535), ph: '514' }), F('log_proto', 'Протокол сервера журналу', 'select', { opts: [['', 'UDP'], ['udp', 'UDP (явно)'], ['tcp', 'TCP']] }),
          F('log_file', 'Писати журнал у файл', 'text', { ph: '/tmp/system.log' }), F('conloglevel', 'Докладність журналу на консолі', 'num', { v: V.range(1, 8), ph: '7' }),
          F('cronloglevel', 'Докладність журналу планувальника', 'num', { v: V.range(0, 9), hint: '9: писати лише помилки, 8: звичайно, 5: усе' }),
          F('ttylogin', 'Питати пароль на консолі', 'bool', { def: '0' })].filter(Boolean) },
        { type: 'timeserver', title: 'Синхронізація часу (NTP)', single: true, label: function () { return 'Сервери часу'; }, fields: [
          F('enabled', 'Звіряти час з інтернетом', 'bool', { def: '1' }), F('enable_server', 'Роздавати час пристроям у мережі', 'bool', { def: '0' }),
          F('server', 'Сервери часу', 'list', { ph: '0.openwrt.pool.ntp.org' }), F('interface', 'Роздавати лише на інтерфейсі', 'text', { dep: function (v) { return v.enable_server === '1'; } }),
          F('use_dhcp', 'Брати сервери часу від провайдера', 'bool', { def: '1' })] }
      ] }];
    }, { configs: ['system'], prepare: function () { return P.has('luci', 'getTimezones') ? P.soft('luci', 'getTimezones') : null; }, extra: function () {
      var t = h('b', { text: '…' });
      P.soft('system', 'info').then(function (i) { if (i && i.localtime) { var d = new Date(i.localtime * 1000); t.textContent = d.toISOString().slice(0, 19).replace('T', ' '); } });
      return P.card('Час на роутері', h('p', null, t), P.has('luci', 'setLocaltime') && h('div', 'row', P.btn('Звірити з цим пристроєм', function () {
        P.call('luci', 'setLocaltime', { localtime: Math.floor(Date.now() / 1000) }).then(function () { P.toast('Час виставлено'); P.pages['sys/system'].render(view); }, P.fail);
      }, 'small')));
    } });
  } });

  // ---------- доступ ----------
  P.page('sys/access', { group: G, title: 'Пароль і доступ', render: function (view) {
    var p1 = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Новий пароль' }), p2 = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Новий пароль ще раз' });
    function setPw() {
      if (p1.value.length < 1) return P.toast('Введіть новий пароль', 'bad');
      if (p1.value !== p2.value) return P.toast('Паролі не збігаються', 'bad');
      var job = P.has('luci', 'setPassword') ? P.call('luci', 'setPassword', { username: 'root', password: p1.value }).then(function (r) { if (r.result === false) throw new Error('Роутер не прийняв пароль'); })
        : P.call('rpc-sys', 'password_set', { user: 'root', password: p1.value });
      job.then(function () { p1.value = p2.value = ''; P.toast('Пароль змінено. Він діє і для SSH.'); }, P.fail);
    }
    var pw = P.card('Пароль роутера', h('p', { cls: 'muted small', text: 'Один пароль для цієї панелі та для входу по SSH (користувач root).' }),
      h('div', 'grid', h('div', 'fld', h('label', { text: 'Новий пароль' }), p1), h('div', 'fld', h('label', { text: 'Ще раз' }), p2)), h('div', 'row', P.btn('Змінити пароль', setPw, 'primary')));
    return P.uciPage(view, [
      { config: 'dropbear', sections: [{ type: 'dropbear', title: 'Вхід по SSH', add: true, remove: true, addLabel: 'ще один порт', label: function (s) { return 'порт ' + (s.Port || '22') + (s.Interface ? ' · ' + s.Interface : ''); }, fields: [
        F('enable', 'Увімкнено', 'bool', { def: '1' }), F('Port', 'Порт', 'num', { v: V.range(1, 65535), ph: '22' }), F('Interface', 'Лише з мережі', 'text', { ph: 'lan', hint: 'Порожньо: з усіх мереж' }),
        F('PasswordAuth', 'Дозволити вхід за паролем', 'bool', { def: 'on' }), F('RootPasswordAuth', 'Дозволити root вхід за паролем', 'bool', { def: 'on' }),
        F('GatewayPorts', 'Чужі пристрої можуть користуватись пробросом SSH', 'bool', { def: '0' }), F('IdleTimeout', 'Розривати бездіяльний сеанс через, с', 'num'), F('MaxAuthTries', 'Спроб входу', 'num', { ph: '3' })] }] },
      { config: 'uhttpd', sections: [
        { type: 'uhttpd', title: 'Вебдоступ (ця панель)', label: function (s) { return s['.name']; }, fields: [
          F('listen_http', 'Адреси й порти HTTP', 'list', { ph: '0.0.0.0:80' }), F('listen_https', 'Адреси й порти HTTPS', 'list', { ph: '0.0.0.0:443' }),
          F('redirect_https', 'Переводити з HTTP на HTTPS', 'bool', { def: '0' }), F('rfc1918_filter', 'Відхиляти запити з приватних адрес до публічної', 'bool', { def: '1' }),
          F('max_requests', 'Одночасних запитів', 'num', { ph: '3' }), F('max_connections', 'Одночасних з\u2019єднань', 'num', { ph: '100' }),
          F('script_timeout', 'Час на відповідь служби, с', 'num', { ph: '60' }), F('network_timeout', 'Час очікування мережі, с', 'num', { ph: '30' }),
          F('index_page', 'Початкові сторінки', 'list', { ph: 'index.html' }), F('cert', 'Сертифікат', 'text'), F('key', 'Ключ сертифіката', 'text'), F('home', 'Тека сайту', 'text')] },
        { type: 'cert', title: 'Самопідписаний сертифікат', fields: [F('days', 'Діє днів', 'num'), F('key_type', 'Вид ключа', 'select', { opts: [['ec', 'EC'], ['rsa', 'RSA']] }), F('bits', 'Довжина ключа RSA', 'num'),
          F('ec_curve', 'Крива EC', 'text'), F('commonname', 'Назва в сертифікаті', 'text'), F('country', 'Країна', 'text'), F('state', 'Область', 'text'), F('location', 'Місто', 'text')] }] }
    ], { extra: function () {
      return [pw, fileEditor('Ключі SSH', '/etc/dropbear/authorized_keys', 'Відкриті ключі, з якими можна входити по SSH без пароля. Один ключ на рядок.', null, 5)];
    }, intro: 'Обережно зі зміною порту чи адреси вебдоступу: панель може стати недосяжною, і тоді роутер сам поверне попередні налаштування.' });
  } });

  // ---------- автозапуск ----------
  P.page('sys/startup', { group: G, title: 'Служби й автозапуск', need: function () { return P.has('rc'); }, render: function (view) {
    var box = h('div');
    function load() {
      return P.call('rc', 'list').then(function (r) {
        var rows = Object.keys(r).sort(function (a, b) { return (r[a].start || 999) - (r[b].start || 999) || (a < b ? -1 : 1); }).map(function (n) {
          var s = r[n], act = function (a, label) { return P.btn(label, function () {
            P.call('rc', 'init', { name: n, action: a }, 60000).then(function () { P.toast(n + ': ' + label.toLowerCase()); setTimeout(load, 1200); }, P.fail);
          }, 'small'); };
          return [h('span', { cls: 'mono', text: n }), s.start == null ? '—' : s.start, s.enabled ? h('span', { cls: 'ok', text: 'так' }) : h('span', { cls: 'muted', text: 'ні' }),
            s.running == null ? '—' : s.running ? h('span', { cls: 'ok', text: 'працює' }) : h('span', { cls: 'muted', text: 'зупинено' }),
            h('div', 'row', act(s.enabled ? 'disable' : 'enable', s.enabled ? 'Не запускати' : 'Запускати'), act('start', 'Старт'), act('restart', 'Перезапуск'), act('stop', 'Стоп'))];
        });
        P.clear(box).appendChild(P.table(['Служба', 'Черга', 'Автозапуск', 'Зараз', 'Дії'], rows));
      });
    }
    P.clear(view);
    view.appendChild(P.card('Служби', h('p', { cls: 'muted small', text: 'Зупинка служб network, uhttpd чи rpcd обірве доступ до панелі.' }), box));
    view.appendChild(fileEditor('Власні команди під час запуску', '/etc/rc.local', 'Виконуються наприкінці завантаження роутера. Останнім рядком має лишатись exit 0.'));
    return load();
  } });

  // ---------- планувальник ----------
  P.page('sys/cron', { group: G, title: 'Планувальник', render: function (view) {
    P.clear(view).appendChild(fileEditor('Завдання за розкладом', '/etc/crontabs/root', 'Рядок: хвилина година день місяць день_тижня команда. Наприклад «0 4 * * * reboot» перезавантажує роутер щодня о 4:00.', function () {
      return P.exec('/etc/init.d/cron', ['reload']).catch(function () { return P.soft('rc', 'init', { name: 'cron', action: 'reload' }); });
    }, 14));
  } });

  // ---------- пакети ----------
  P.page('sys/pkg', { group: G, title: 'Програми (пакети)', render: function (view) {
    return Promise.all([P.soft('file', 'stat', { path: '/usr/bin/apk' }), P.soft('file', 'stat', { path: '/bin/opkg' }), P.soft('system', 'info')]).then(function (st) {
      var apk = !!st[0], bin = apk ? '/usr/bin/apk' : '/bin/opkg';
      P.clear(view);
      if (!st[0] && !st[1]) { view.appendChild(h('p', { cls: 'muted', text: 'На цьому роутері немає менеджера пакетів.' })); return; }
      var out = P.pre(''), box = h('div'), q = h('input', { type: 'search', placeholder: 'Назва або частина назви', 'aria-label': 'Пошук пакета' });
      var root = (st[2] || {}).root;
      // довгі дії (оновлення списків, встановлення, вилучення) йдуть у фоні через допоміжний сценарій; короткі запити напряму
      function run(args, label, job) {
        out.textContent = label + '…'; out.hidden = false;
        var p = job ? P.job(job[0], job[1], function (log) { out.textContent = label + '…\n' + log; out.scrollTop = out.scrollHeight; }) : P.exec(bin, args);
        return p.then(function (r) {
          out.textContent = ((r.out + (r.err ? '\n' + r.err : '')).trim() || 'Готово') + (job ? (r.code ? '\n\nНе вдалося (код ' + r.code + ').' : '\n\nГотово.') : '');
          if (job && r.code) throw new Error('Дія не вдалася'); return r;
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
          return [h('span', { cls: 'mono', text: p.name }), p.ver, isIn ? P.btn('Вилучити', function () {
            P.confirm('Вилучити ' + p.name + '?', 'Якщо від пакета залежить робота роутера чи цієї панелі, вони можуть зламатись.', 'Вилучити', true).then(function (y) { if (y) run(null, 'Вилучаю ' + p.name, ['remove', p.name]).then(listInstalled, function () {}); });
          }, 'small danger') : P.btn('Встановити', function () {
            P.confirm('Встановити ' + p.name + '?', 'Пакет займе місце у флеш-пам\u2019яті роутера.', 'Встановити').then(function (y) { if (y) run(null, 'Встановлюю ' + p.name, ['install', p.name]).then(function () {}, function () {}); });
          }, 'small')];
        });
        P.clear(box).appendChild(P.table(['Пакет', 'Версія', ''], rows, 'Нічого не знайдено. Якщо шукали новий пакет, спершу оновіть списки.'));
        if (list.length > 400) box.appendChild(h('p', { cls: 'muted small', text: 'Показано перші 400 з ' + list.length + '. Уточніть пошук.' }));
      }
      function listInstalled() { return P.exec(bin, apk ? ['list', '-I'] : ['list-installed']).then(function (r) { var t = q.value.trim().toLowerCase(); show(parse(r.out).filter(function (p) { return !t || p.name.indexOf(t) >= 0; }), true); }, P.fail); }
      function search() {
        var t = q.value.trim(); if (!/^[a-zA-Z0-9_.+-]+$/.test(t)) return P.toast('Введіть частину назви латинкою', 'bad');
        P.exec(bin, ['list', '*' + t + '*']).then(function (r) { show(parse(r.out), false); }, P.fail);
      }
      var up = h('input', { type: 'file', accept: apk ? '.apk' : '.ipk', 'aria-label': 'Файл пакета' });
      out.hidden = true;
      view.appendChild(P.card(null, root && h('p', { cls: 'muted', text: 'Вільно у флеш-пам\u2019яті: ' + P.bytes(root.avail * 1024) + ' з ' + P.bytes(root.total * 1024) + '.' }),
        h('div', 'row', q, P.btn('Встановлені', listInstalled), P.btn('Шукати нові', search), P.btn('Оновити списки', function () { run(null, 'Завантажую списки пакетів', ['update']).catch(function () {}); }),
          P.btn('Що можна оновити', function () { run(apk ? ['list', '-u'] : ['list-upgradable'], 'Перевіряю').catch(function () {}); })), out, box));
      view.appendChild(P.card('Встановити з файла', h('p', { cls: 'muted small', text: 'Пакет з файла роутер не перевіряє за підписом. Ставте лише те, чому довіряєте.' }), h('div', 'row', up, P.btn('Встановити файл', function () {
        var f = up.files[0]; if (!f) return P.toast('Виберіть файл', 'bad');
        var path = apk ? '/tmp/upload.apk' : '/tmp/upload.ipk';
        P.confirm('Встановити ' + f.name + '?', 'Підпис пакета не перевіряється.', 'Встановити', true).then(function (y) {
          if (y) P.upload(f, path).then(function () { return run(null, 'Встановлюю ' + f.name, ['install-file']); }).catch(P.fail);
        });
      }))));
      view.appendChild(h('details', 'more', h('summary', { text: 'Джерела пакетів' }),
        fileEditor('Власні джерела', apk ? '/etc/apk/repositories.d/customfeeds.list' : '/etc/opkg/customfeeds.conf', 'Додаткові сховища, по одному на рядок.', null, 4),
        fileEditor('Джерела прошивки', apk ? '/etc/apk/repositories.d/distfeeds.list' : '/etc/opkg/distfeeds.conf', 'Типові сховища OpenWrt. Без потреби не змінюйте.', null, 7)));
      return listInstalled();
    });
  } });

  // ---------- копія й прошивка ----------
  P.page('sys/backup', { group: G, title: 'Копія й прошивка', render: function (view) {
    var host = P.feat.board.hostname || 'router', day = new Date().toISOString().slice(0, 10), cgi = P.feat.cgi;
    var noCgi = h('p', { cls: 'err', text: 'Для передавання файлів потрібен пакет cgi-io. Його немає на цьому роутері.' });
    P.clear(view);
    // копія
    var listOut = P.pre(''); listOut.hidden = true;
    view.appendChild(P.card('Копія налаштувань', h('p', { cls: 'muted', text: 'Архів з усіма налаштуваннями роутера. У ньому є паролі Wi-Fi та інші секрети: зберігайте його надійно.' }),
      cgi ? h('div', 'row', P.btn('Завантажити копію', function () { P.download('/cgi-bin/cgi-backup', { sessionid: P.sid }, 'backup-' + host + '-' + day + '.tar.gz').then(function () { P.toast('Копію збережено'); }, P.fail); }, 'primary'),
        P.btn('Що потрапить у копію', function () { P.exec('/sbin/sysupgrade', ['--list-backup']).then(function (r) { listOut.hidden = false; listOut.textContent = r.out || r.err; }, P.fail); })) : noCgi, listOut));
    // відновлення
    var bf = h('input', { type: 'file', accept: '.gz,.tgz,.tar', 'aria-label': 'Файл копії' });
    view.appendChild(P.card('Відновити з копії', h('p', { cls: 'muted', text: 'Налаштування з архіву замінять теперішні, після чого роутер перезавантажиться.' }), cgi ? h('div', 'row', bf, P.btn('Відновити', function () {
      var f = bf.files[0]; if (!f) return P.toast('Виберіть файл копії', 'bad');
      P.busy('Передаю файл…');
      P.upload(f, '/tmp/backup.tar.gz').then(function () { return P.exec('/bin/tar', ['-tzf', '/tmp/backup.tar.gz']); }).then(function (r) {
        P.busy(null);
        if (r.code) throw new Error('Це не архів копії налаштувань.');
        return P.dialog('Відновити ці файли?', h('div', 'stack', h('p', { text: 'У копії ' + r.out.split('\n').filter(Boolean).length + ' файлів. Теперішні налаштування буде замінено, роутер перезавантажиться.' }), P.pre(r.out)), [['Скасувати', false], ['Відновити й перезавантажити', true, 'danger']]);
      }).then(function (y) {
        if (!y) return;
        P.busy('Відновлюю…');
        return P.exec('/sbin/sysupgrade', ['--restore-backup', '/tmp/backup.tar.gz']).then(function (r) {
          if (r.code) throw new Error('Не вдалося відновити: ' + (r.err || r.out));
          return P.call('system', 'reboot').then(function () { waitBack('Роутер перезавантажується з відновленими налаштуваннями…'); });
        });
      }).catch(function (e) { P.busy(null); P.fail(e); });
    }, 'danger')) : null));
    view.appendChild(fileEditor('Що зберігати під час оновлення прошивки', '/etc/sysupgrade.conf', 'Додаткові файли й теки, які потрапляють у копію та переживають оновлення прошивки. По одному шляху на рядок.', null, 6));
    // прошивка
    var ff = h('input', { type: 'file', accept: '.bin,.img,.itb,.gz', 'aria-label': 'Файл прошивки' }), prog = h('span', 'muted small');
    view.appendChild(P.card('Оновити прошивку', h('p', { cls: 'muted', text: 'Потрібен файл sysupgrade саме для цієї моделі' + (P.feat.board.model ? ' (' + P.feat.board.model + ')' : '') + '. Під час прошивання не вимикайте живлення.' }),
      cgi ? h('div', 'row', ff, P.btn('Перевірити файл', function () {
        var f = ff.files[0]; if (!f) return P.toast('Виберіть файл прошивки', 'bad');
        var info;
        P.busy('Передаю файл на роутер…');
        P.upload(f, '/tmp/firmware.bin', function (p) { prog.textContent = Math.round(p * 100) + ' %'; }).then(function (u) { info = u; return P.call('system', 'validate_firmware_image', { path: '/tmp/firmware.bin' }); }).then(function (v) {
          P.busy(null); prog.textContent = '';
          var keep = h('input', { type: 'checkbox', id: 'fw-keep', checked: v.allow_backup !== false }), force = h('input', { type: 'checkbox', id: 'fw-force' });
          var ok = v.valid, body = h('div', 'stack',
            h('p', { cls: ok ? 'ok' : 'err', text: ok ? 'Роутер підтвердив: файл підходить для цієї моделі.' : 'Роутер каже, що файл НЕ підходить для цієї моделі. Прошивання може зробити роутер непрацездатним.' }),
            P.kv([['Файл', f.name], ['Розмір', P.bytes(info.size)], ['SHA-256', h('span', { cls: 'mono small', text: info.sha256sum || '—' })]]),
            h('div', 'fld chk', h('label', { 'for': 'fw-keep' }, keep, h('span', { text: 'Зберегти налаштування' }))),
            !ok && v.forceable ? h('div', 'fld chk', h('label', { 'for': 'fw-force' }, force, h('span', { text: 'Прошити попри попередження (на власний ризик)' }))) : null);
          if (v.allow_backup === false) keep.disabled = true;
          return P.dialog('Прошити роутер?', body, [['Скасувати', false], ['Прошити', true, 'danger']]).then(function (y) {
            if (!y) return P.soft('file', 'remove', { path: '/tmp/firmware.bin' });
            if (!ok && !(v.forceable && force.checked)) return P.toast('Файл не підходить, прошивання скасовано', 'bad');
            var args = []; if (!ok) args.push('--force'); if (!keep.checked) args.push('-n'); args.push('/tmp/firmware.bin');
            waitBack('Роутер прошивається. Не вимикайте живлення. Це триває 2–4 хвилини…', 90000);
            P.exec('/sbin/sysupgrade', args).catch(function () {});
          });
        }).catch(function (e) { P.busy(null); prog.textContent = ''; P.fail(e); });
      }, 'primary'), prog) : null));
    // перезавантаження й скидання
    view.appendChild(P.card('Перезавантаження й скидання', h('div', 'row', P.btn('Перезавантажити роутер', function () {
      P.confirm('Перезавантажити роутер?', 'Інтернет і Wi-Fi зникнуть приблизно на хвилину.', 'Перезавантажити').then(function (y) { if (y) P.call('system', 'reboot').then(function () { waitBack('Роутер перезавантажується…'); }, P.fail); });
    }), P.btn('Скинути до заводських', function () {
      P.prompt('Скинути всі налаштування?', 'Усі налаштування й встановлені пакети буде стерто. Щоб підтвердити, введіть слово СКИНУТИ').then(function (v) {
        if (v == null) return; if (v !== 'СКИНУТИ') return P.toast('Скидання скасовано', 'bad');
        waitBack('Роутер скидає налаштування й перезавантажується. Його адреса стане типовою (зазвичай 192.168.1.1)…', 60000);
        P.exec('/sbin/firstboot', ['-r', '-y']).catch(function () {});
      });
    }, 'danger'))));
    // розділи флеш-пам'яті
    if (cgi) P.read('/proc/mtd').then(function (t) {
      var rows = (t || '').split('\n').map(function (l) { return /^mtd(\d+): ([0-9a-f]+) [0-9a-f]+ "(.*)"/.exec(l); }).filter(Boolean).map(function (m) {
        return [m[3], P.bytes(parseInt(m[2], 16)), P.btn('Завантажити', function () { P.download('/cgi-bin/cgi-download', { sessionid: P.sid, path: '/dev/mtdblock' + m[1], filename: host + '.mtd' + m[1] + '.bin' }, host + '.mtd' + m[1] + '.bin').catch(P.fail); }, 'small')];
      });
      if (rows.length) view.appendChild(h('details', 'more', h('summary', { text: 'Розділи флеш-пам\u2019яті (для резервної копії всієї прошивки)' }), P.table(['Розділ', 'Розмір', ''], rows)));
    });
  } });

  // ---------- диски ----------
  P.page('sys/mounts', { group: G, title: 'Диски й точки монтування', render: function (view) {
    var get = P.has('luci', 'getMountPoints') ? P.soft('luci', 'getMountPoints').then(function (r) { return ((r || {}).result || []).map(function (m) { return [m.device, m.mount, P.bytes(m.size), P.bytes(m.avail)]; }); })
      : P.read('/proc/mounts').then(function (t) { return (t || '').split('\n').filter(Boolean).map(function (l) { var p = l.split(' '); return [p[0], p[1], p[2], '—']; }); });
    return get.then(function (rows) {
      var card = P.card('Змонтовано зараз', P.table(['Пристрій', 'Куди', 'Розмір', 'Вільно'], rows));
      if (P.feat.configs.indexOf('fstab') < 0) { P.clear(view).appendChild(card); return; }
      return P.uciPage(view, [{ config: 'fstab', sections: [
        { type: 'global', title: 'Загальне', single: true, label: function () { return 'Автоматика'; }, fields: [F('auto_mount', 'Монтувати підключені диски самостійно', 'bool', { def: '1' }), F('auto_swap', 'Вмикати знайдений swap', 'bool', { def: '1' }),
          F('anon_mount', 'Монтувати диски, яких немає у списку', 'bool', { def: '0' }), F('anon_swap', 'Вмикати swap, якого немає у списку', 'bool', { def: '0' }), F('check_fs', 'Перевіряти файлову систему перед монтуванням', 'bool', { def: '0' }), F('delay_root', 'Чекати на диск для кореня, с', 'num')] },
        { type: 'mount', title: 'Точки монтування', add: true, remove: true, addLabel: 'точку', label: function (s) { return s.target || '(нова)'; }, note: function (s) { return s.uuid || s.label || s.device || ''; },
          fields: [F('enabled', 'Увімкнено', 'bool', { def: '1' }), F('target', 'Куди монтувати', 'text', { req: true, ph: '/mnt/usb' }), F('uuid', 'UUID диска', 'text'), F('label', 'Мітка диска', 'text'), F('device', 'Пристрій', 'text', { ph: '/dev/sda1' }),
            F('fstype', 'Файлова система', 'text', { ph: 'auto' }), F('options', 'Параметри монтування', 'text', { ph: 'rw,noatime' }), F('enabled_fsck', 'Перевіряти перед монтуванням', 'bool', { def: '0' })] },
        { type: 'swap', title: 'Swap', add: true, remove: true, addLabel: 'swap', label: function (s) { return s.device || s.uuid || s.label || '(новий)'; },
          fields: [F('enabled', 'Увімкнено', 'bool', { def: '1' }), F('device', 'Пристрій', 'text'), F('uuid', 'UUID', 'text'), F('label', 'Мітка', 'text')] }
      ] }], { extra: function () { return card; } });
    });
  } });

  // ---------- індикатори ----------
  P.page('sys/leds', { group: G, title: 'Індикатори', render: function (view) {
    return P.uciPage(view, function (d, leds) {
      var names = ((leds || {}).entries || []).map(function (e) { return [e.name, e.name]; });
      return [{ config: 'system', sections: [{ type: 'led', title: 'Індикатори', add: true, remove: true, addLabel: 'індикатор', label: function (s) { return s.name || s.sysfs || '(новий)'; }, note: function (s) { return s.trigger || ''; },
        hint: names.length ? null : 'На цьому пристрої система не бачить керованих індикаторів.', fields: [
          F('name', 'Назва', 'text'), F('sysfs', 'Індикатор', names.length ? 'select' : 'text', { opts: names, req: true }),
          F('trigger', 'Коли світиться', 'select', { opts: [['none', 'лише за типовим станом'], ['default-on', 'завжди'], ['heartbeat', 'пульс (навантаження)'], ['timer', 'блимає за таймером'], ['netdev', 'мережева активність']] }),
          F('default', 'Типово світиться', 'bool', { def: '0' }), F('dev', 'Мережевий пристрій', 'text', { ph: 'wan', dep: function (v) { return v.trigger === 'netdev'; } }),
          F('mode', 'На що реагує', 'list', { ph: 'link', hint: 'link, tx, rx', dep: function (v) { return v.trigger === 'netdev'; } }),
          F('delayon', 'Світиться, мс', 'num', { dep: function (v) { return v.trigger === 'timer'; } }), F('delayoff', 'Не світиться, мс', 'num', { dep: function (v) { return v.trigger === 'timer'; } })] }] }];
    }, { configs: ['system'], prepare: function () { return P.soft('file', 'list', { path: '/sys/class/leds' }); } });
  } });

  // ---------- усі налаштування ----------
  P.page('sys/uci', { group: G, title: 'Усі налаштування', intro: 'Кожен файл налаштувань роутера (UCI) як є: усі розділи й параметри. Для того, чого немає на інших сторінках.', render: function (view) {
    var sel = h('select', { 'aria-label': 'Файл налаштувань' }, P.feat.configs.slice().sort().map(function (c) { return h('option', { value: c, text: c }); })), body = h('div', 'stack'), extra = [];
    function draw() {
      var cfg = sel.value;
      return P.uciPage(body, function (d) {
        var types = []; (d[cfg] || []).forEach(function (s) { if (types.indexOf(s['.type']) < 0) types.push(s['.type']); });
        extra.forEach(function (t) { if (types.indexOf(t) < 0) types.push(t); });
        return [{ config: cfg, sections: types.map(function (t) { return { type: t, title: t, add: true, remove: true, sort: true, named: 'opt', raw: true, fields: [], nameLabel: 'Назва розділу (порожньо: без назви)' }; }) }];
      }, { configs: [cfg], extra: function () {
        return h('div', 'row', P.btn('+ розділ нового виду', function () {
          P.prompt('Новий вид розділу', 'Вид розділу (як у файлі: наприклад rule чи interface)', V.name).then(function (t) { if (t) { extra.push(t); draw(); } });
        }, 'small'));
      } });
    }
    sel.addEventListener('change', function () { extra = []; draw(); });
    var hash = /[?&]c=([a-zA-Z0-9_-]+)/.exec(location.hash); if (hash && P.feat.configs.indexOf(hash[1]) >= 0) sel.value = hash[1];
    P.clear(view); view.appendChild(P.card(null, h('div', 'row', h('label', { text: 'Файл:' }), sel))); view.appendChild(body);
    return draw();
  } });
})();
