/* Мови інтерфейсу. Тексти в коді англійські: T('Save'). Переклад лежить у файлі lang-<код>.js.
   Додати мову: скопіювати lang-uk.js у lang-<код>.js, перекласти праві частини рядків
   і дописати один рядок у LANGS нижче. Перевірка повноти: python tools/check-lang.py */
(function () {
  'use strict';
  var LANGS = {
    en: 'English',
    uk: 'Українська'
  };
  var KEY = 'wrt-panel.lang', ATTRS = ['placeholder', 'title', 'aria-label'];
  var dict = null, lang = null, root = document.documentElement, me = document.currentScript;

  try { lang = localStorage.getItem(KEY); } catch (e) { /* сховище вимкнено */ }
  if (!LANGS[lang]) {
    lang = 'en';
    var want = navigator.languages || [navigator.language || 'en'];
    for (var i = 0; i < want.length; i++) {
      var c = String(want[i]).slice(0, 2).toLowerCase();
      if (LANGS[c]) { lang = c; break; }
    }
  }
  root.lang = lang;

  window.T = function (s) {
    return dict && Object.prototype.hasOwnProperty.call(dict, s) ? dict[s] : s;
  };

  function tr(s) {           // текст із розмітки: пробіли довкола лишаються як були
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    return m[2] ? m[1] + window.T(m[2]) + m[3] : s;
  }
  function staticText() {    // те, що написано просто в HTML
    document.title = window.T(document.title);
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, list = [];
    while ((n = w.nextNode())) if (n.nodeValue.trim() && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentNode.nodeName)) list.push(n);
    list.forEach(function (t) { t.nodeValue = tr(t.nodeValue); });
    ATTRS.forEach(function (a) {
      [].forEach.call(document.querySelectorAll('[' + a + ']'), function (el) { el.setAttribute(a, window.T(el.getAttribute(a))); });
    });
  }
  function ready() { root.classList.remove('i18n-wait'); }

  window.WRT_LANG = function (d) { dict = d; staticText(); ready(); };

  window.I18N = {
    lang: lang,
    langs: LANGS,
    set: function (l) {
      if (!LANGS[l] || l === lang) return;
      try { localStorage.setItem(KEY, l); } catch (e) { /* сховище вимкнено */ }
      location.reload();
    }
  };

  // перемикачі мови: кожен <select class="lang"> на сторінці
  [].forEach.call(document.querySelectorAll('select.lang'), function (sel) {
    Object.keys(LANGS).forEach(function (l) {
      var o = document.createElement('option');
      o.value = l; o.textContent = LANGS[l]; o.selected = l === lang;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function () { window.I18N.set(sel.value); });
  });

  // далі по черзі: файл мови (якщо не англійська), потім сценарії сторінки з data-app
  var list = (me.getAttribute('data-app') || '').split(/\s+/).filter(Boolean);
  if (lang !== 'en') { root.classList.add('i18n-wait'); list.unshift('lang-' + lang + '.js'); }
  list.forEach(function (src, n) {
    var s = document.createElement('script');
    s.src = src; s.async = false;
    if (n === 0 && lang !== 'en') s.onerror = ready;   // файла мови немає: лишається англійська
    document.body.appendChild(s);
  });
})();
