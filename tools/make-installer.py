"""Зібрати встановлювач панелі: один сценарій для роутера з усіма файлами всередині.

    python tools/make-installer.py        ->  dist/install.sh

Сценарій виконується на роутері (OpenWrt) і має режими:
    check      лише перевіряє, чи панель стане й чи запрацює; нічого не записує (режим за замовчуванням)
    install    записує файли панелі, файл дозволів і допоміжний сценарій; звіряє контрольні суми
    uninstall  прибирає все, що поставив install (і початкову сторінку, якщо її вмикали)
    start-on   робить панель початковою сторінкою роутера (http://<адреса>/ відкриває панель)
    start-off  повертає початкову сторінку, як була

Запуск з комп'ютера:   ssh root@<адреса> 'ash -s -- check' < dist/install.sh
Запуск на роутері:     ash install.sh check
"""
import hashlib
import os
import time

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.normpath(os.path.join(HERE, '..'))
OUT = os.path.join(APP, 'dist', 'install.sh')

WWW = sorted(f for f in os.listdir(os.path.join(APP, 'www')) if os.path.isfile(os.path.join(APP, 'www', f)))
# (ключ, файл у сховищі, куди на роутері, права); @DIR@ = <корінь вебсервера>/panel
TARGETS = [('w%d' % i, 'www/' + f, '@DIR@/' + f, '644') for i, f in enumerate(WWW)] + [
    ('acl', 'acl/wrt-panel.json', '/usr/share/rpcd/acl.d/wrt-panel.json', '644'),
    ('job', 'libexec/wrt-panel-job', '/usr/libexec/wrt-panel-job', '755'),
]

HEAD = r'''#!/bin/sh
# Встановлювач вебпанелі для OpenWrt. Згенеровано tools/make-installer.py @BUILT@; руками не правити.
# Режими: check (нічого не записує, за замовчуванням) | install | uninstall | start-on | start-off
MODE="${1:-check}"
NEED_KB=@NEED@
KEYS="@KEYS@"
@META@
START=wrt-panel.html
bad=0
ok()   { echo "  ок    $*"; }
info() { echo "  інфо  $*"; }
err()  { echo "  НІ    $*"; bad=1; }
die()  { echo "  НІ    $*"; exit 1; }
sha()  { sha256sum "$1" 2>/dev/null | cut -d' ' -f1; }
val()  { eval echo "\$$1_$2"; }
has()  { echo "$UBUS_LIST" | grep -qx "$1"; }
UBUS_LIST=$(ubus list 2>/dev/null)

ROOT=$(uci -q get uhttpd.main.home); [ -n "$ROOT" ] || ROOT=/www
DIR="$ROOT/panel"
dst()  { val DST "$1" | sed "s#^@DIR@#$DIR#"; }

echo "== вебпанель: $MODE (тека $DIR)"
case "$MODE" in check|install|uninstall|start-on|start-off) ;; *) echo "режим має бути check, install, uninstall, start-on або start-off"; exit 2 ;; esac

# ---------- перевірки: лише читання ----------
[ "$(id -u)" = 0 ] && ok "запущено від root" || err "потрібен root"
[ -f /etc/openwrt_release ] && ok "це OpenWrt: $(. /etc/openwrt_release; echo "$DISTRIB_RELEASE")" || err "це не OpenWrt"
command -v sha256sum >/dev/null && ok "є sha256sum для звірки файлів" || err "немає sha256sum"
[ -d "$ROOT" ] && ok "корінь вебсервера: $ROOT" || err "немає теки $ROOT"
[ -f /usr/lib/uhttpd_ubus.so ] && ok "вебсервер уміє /ubus (uhttpd-mod-ubus)" || err "немає пакета uhttpd-mod-ubus: панель не отримає даних"
[ "$(uci -q get uhttpd.main.ubus_prefix)" = /ubus ] && ok "адреса даних: /ubus" || err "uhttpd.main.ubus_prefix не /ubus"
[ -d /usr/share/rpcd/acl.d ] && ok "є rpcd" || err "немає rpcd"
for o in session system uci file network.interface network.device; do has "$o" || err "немає служби $o (потрібні пакети rpcd і rpcd-mod-file)"; done
[ $bad = 0 ] && ok "служби, потрібні панелі, на місці"
has iwinfo && ok "є iwinfo: буде розділ Wi-Fi" || info "немає iwinfo (rpcd-mod-iwinfo): розділ Wi-Fi покаже менше"
has luci && ok "є rpcd-mod-luci: зміна пароля, часові пояси, перелік з'єднань" || info "немає rpcd-mod-luci: частина сторінок покаже менше"
[ -x "$ROOT/cgi-bin/cgi-upload" ] && ok "є cgi-io: копія налаштувань і прошивання з панелі" || info "немає cgi-io: копія й прошивання з панелі не працюватимуть"
FREE=$(df -k "$ROOT" 2>/dev/null | awk 'NR==2{print $4}')
case "$MODE" in check|install) [ "${FREE:-0}" -ge $NEED_KB ] && ok "вільного місця $FREE КБ (треба до $NEED_KB КБ)" || err "мало місця: $FREE КБ, треба $NEED_KB КБ" ;; esac
same=0; have=0; n=0
for k in $KEYS; do
  n=$((n+1)); f=$(dst $k)
  if [ -e "$f" ]; then have=$((have+1)); [ "$(sha "$f")" = "$(val SUM $k)" ] && same=$((same+1)); fi
done
if [ $have = 0 ]; then info "панель зараз не встановлена"
elif [ $same = $n ]; then info "встановлено цю саму версію"
else info "встановлено іншу версію (збігається файлів: $same з $n)"; fi
if [ -d "$DIR" ]; then
  for x in "$DIR"/* "$DIR"/.[!.]*; do
    [ -e "$x" ] || continue; known=0
    for k in $KEYS; do [ "$(dst $k)" = "$x" ] && known=1; done
    [ $known = 1 ] || info "у теці є сторонній файл: $x"
  done
fi
[ "$(uci -q get uhttpd.main.index_page | cut -d' ' -f1)" = "$START" ] && info "панель зараз є початковою сторінкою роутера" || info "початкова сторінка роутера зараз не панель"
case "$MODE" in uninstall|start-off) [ "$(id -u)" = 0 ] && bad=0 ;; esac
if [ $bad != 0 ]; then echo "== перевірку не пройдено, нічого не змінено"; exit 1; fi
if [ "$MODE" = check ]; then echo "== перевірку пройдено, нічого не змінено"; exit 0; fi

start_off() {
  if [ "$(uci -q get uhttpd.main.index_page | cut -d' ' -f1)" = "$START" ]; then
    uci -q delete uhttpd.main.index_page; uci commit uhttpd; /etc/init.d/uhttpd restart
    ok "початкова сторінка знову типова"
  fi
  rm -f "$ROOT/$START"; unkeep "$ROOT/$START"
}
keep() { grep -qxF "$1" /etc/sysupgrade.conf 2>/dev/null || { echo "$1" >> /etc/sysupgrade.conf && ok "додано до /etc/sysupgrade.conf: $1"; }; }
unkeep() { [ -f /etc/sysupgrade.conf ] && grep -qxF "$1" /etc/sysupgrade.conf && { grep -vxF "$1" /etc/sysupgrade.conf > /tmp/.sysupgrade.conf.$$; cat /tmp/.sysupgrade.conf.$$ > /etc/sysupgrade.conf; rm -f /tmp/.sysupgrade.conf.$$; }; }

if [ "$MODE" = start-off ]; then start_off; echo "== готово"; exit 0; fi
if [ "$MODE" = start-on ]; then
  [ -f "$DIR/index.html" ] || die "спершу встановіть панель (install)"
  printf '<!doctype html>\n<meta charset="utf-8">\n<meta http-equiv="refresh" content="0; URL=panel/">\n<a href="panel/">panel</a>\n' > "$ROOT/$START" || die "не вдалось записати $ROOT/$START"
  if [ "$(uci -q get uhttpd.main.index_page | cut -d' ' -f1)" != "$START" ]; then
    [ -z "$(uci -q get uhttpd.main.index_page)" ] || die "uhttpd.main.index_page уже змінено вручну; не чіпаю"
    uci add_list uhttpd.main.index_page="$START"; uci add_list uhttpd.main.index_page='index.html'; uci commit uhttpd; /etc/init.d/uhttpd restart
  fi
  keep "$ROOT/$START"
  ok "http://<адреса роутера>/ тепер відкриває панель; LuCI лишилась за адресою /cgi-bin/luci/"
  echo "== готово"; exit 0
fi
if [ "$MODE" = uninstall ]; then
  start_off
  for k in $KEYS; do f=$(dst $k); rm -f "$f" "$f.new"; done
  rmdir "$DIR" 2>/dev/null
  for l in "$DIR/" "/usr/share/rpcd/acl.d/wrt-panel.json" "/usr/libexec/wrt-panel-job" "$ROOT/$START"; do unkeep "$l"; done
  /etc/init.d/rpcd restart
  echo "== прибрано"; exit 0
fi

# ---------- вміст файлів ----------
'''

TAIL = r'''
# ---------- запис ----------
mkdir -p "$DIR" || die "не вдалось створити $DIR"
ACL_BEFORE=$(sha "$(dst acl)")
# спершу всі файли поруч під тимчасовими назвами й звірка; лише потім заміна. Невдача нічого не ламає.
for k in $KEYS; do
  f=$(dst $k)
  emit_$k > "$f.new" && [ "$(sha "$f.new")" = "$(val SUM $k)" ] || {
    echo "  НІ    $f записався з помилкою; прибираю тимчасові файли, старі лишаю як були"
    for g in $KEYS; do rm -f "$(dst $g).new"; done; exit 1; }
done
for k in $KEYS; do f=$(dst $k); chmod "$(val MODE $k)" "$f.new" && mv -f "$f.new" "$f" || die "не вдалось замінити $f"; done
for k in $KEYS; do [ "$(sha "$(dst $k)")" = "$(val SUM $k)" ] || die "$(dst $k) не збігається"; done
ok "файлів на місці: $n, суми збігаються"
# файли попередньої версії панелі, яких у цій уже немає
for old in @OLD@; do [ -e "$DIR/$old" ] && rm -f "$DIR/$old" && info "прибрано застарілий $old"; done
if [ "$ACL_BEFORE" != "$(val SUM acl)" ]; then
  /etc/init.d/rpcd restart && ok "дозволи панелі застосовано (rpcd перезапущено; відкриті сеанси панелі й LuCI треба ввійти знову)"
fi
keep "$DIR/"; keep "/usr/share/rpcd/acl.d/wrt-panel.json"; keep "/usr/libexec/wrt-panel-job"
info "зайнято: $(du -k "$DIR" | tail -n 1 | cut -f1) КБ; вільно лишилось $(df -k "$ROOT" | awk 'NR==2{print $4}') КБ"
echo "== встановлено: http://<адреса роутера>/panel/"
'''


def main():
    parts, meta, total = [], [], 0
    for key, src, dest, mode in TARGETS:
        data = open(os.path.join(APP, src), 'rb').read().replace(b'\r\n', b'\n')
        if not data.endswith(b'\n'):
            data += b'\n'
        total += len(data)
        mark = 'WRT_PANEL_EOF_' + key.upper()
        text = data.decode('utf-8')
        assert mark not in text and '\x00' not in text, src
        meta += ['SUM_%s=%s' % (key, hashlib.sha256(data).hexdigest()), "DST_%s='%s'" % (key, dest), 'MODE_%s=%s' % (key, mode)]
        parts.append("emit_%s() {\ncat <<'%s'\n%s%s\n}\n" % (key, mark, text, mark))
    need = total // 1024 + 64
    head = (HEAD.replace('@BUILT@', time.strftime('%d.%m.%Y %H:%M')).replace('@KEYS@', ' '.join(t[0] for t in TARGETS))
            .replace('@META@', '\n'.join(meta)).replace('@NEED@', str(need)))
    out = head + ''.join(parts) + TAIL.replace('@OLD@', '')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(out)
    print('готово: %s, %d КБ, файлів усередині: %d' % (OUT, len(out.encode('utf-8')) // 1024, len(TARGETS)))


if __name__ == '__main__':
    main()
