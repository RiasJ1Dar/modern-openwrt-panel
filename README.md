# Modern OpenWrt Panel

A lightweight web interface for OpenWrt routers: a live status overview and every setting on one address. It is built as a replacement for LuCI on small routers. Nothing runs permanently on the router: the panel is about 240 KB of static files that talk to the services OpenWrt already has (`rpcd` over `/ubus`).

Languages: English and Ukrainian, switchable in the header. Adding a language is one file.

*Українською: [нижче](#українською).*

![Overview](docs/overview.jpg)

![Settings](docs/settings.jpg)

## Features

| Section | Pages |
|---|---|
| Overview | internet, speed, memory, load, devices on the network, Wi-Fi |
| Network | interfaces, bridges and VLANs, Wi-Fi, DHCP and static leases, DNS, routes, UPnP, diagnostics (ping, traceroute, DNS lookup) |
| Firewall | zones, port forwards, traffic rules, NAT, IP sets, includes |
| Status | system and kernel log, processes, connections, active nftables rules, charts, Wi-Fi scan |
| System | name and time, password, SSH, web access, services and startup, scheduler, packages, backup and restore, firmware upgrade, reset, mounts, LEDs |
| All settings | an editor for any UCI config file: every section and option as it is |

Anything without a dedicated form is still reachable: every section has an "Other options" block, and "All settings" edits any config file. The panel shows and lets you change every option, even ones it does not know.

The panel detects what the router has and shows only that: no Wi-Fi pages without Wi-Fi, no UPnP page without `miniupnpd`.

## Safety of changes

- Every settings change is applied with automatic rollback, the same mechanism LuCI uses: if the panel cannot reach the router within a minute after the change, the router restores the previous settings by itself.
- Before flashing, the router checks that the file fits the model; the panel shows its size and SHA-256.
- Everything that comes from the router or the network (device names, SSIDs, logs) is inserted into the page as plain text only. Pages have a strict `Content-Security-Policy`; there are no external libraries or fonts.
- You log in with the same password as LuCI and SSH (user `root`). The panel does not store the password; the session key lives in the tab's `sessionStorage`.

## Requirements

OpenWrt 23.05 or newer with `uhttpd`, `uhttpd-mod-ubus`, `rpcd`, `rpcd-mod-file`. Every image that ships LuCI has them.

Optional packages; without them the panel shows less:

| Package | What it adds |
|---|---|
| `rpcd-mod-iwinfo` | who is on Wi-Fi, signal, Wi-Fi scan |
| `rpcd-mod-luci` | names of devices in the DHCP lease list, Wi-Fi radio details |
| `rpcd-mod-rpcsys` | password change on an image without LuCI |
| `cgi-io` | backup download, restore, firmware upgrade from a file |
| `luci-base` | time zone picker, "sync time with this device", CPU share in the process list, the UPnP port list (with `luci-app-upnp`) |

LuCI is not needed for the panel, and does not get in the way: both can be installed side by side. On an image without LuCI every page still opens; only the extras from the last row of the table are missing.

## Install

On a computer, build one script with all files inside (needs Python 3):

    python tools/make-installer.py

Check the router without changing anything:

    ssh root@192.168.1.1 'ash -s -- check' < dist/install.sh

Install:

    ssh root@192.168.1.1 'ash -s -- install' < dist/install.sh

The panel opens at `http://<router>/panel/`.

### One language only

If the router needs a single language, bake it in at build time:

    python tools/make-installer.py --lang uk
    ssh root@192.168.1.1 'ash -s -- install' < dist/install-uk.sh

The texts are written straight into the pages: there is no language switch and no translation file on the router, and the panel is smaller (about 190 KB in Ukrainian, 175 KB with `--lang en`, against 235 KB with all languages). Installing such a build over a full one removes the translation files that are no longer needed.

### Building the panel into a firmware image

    python tools/make-installer.py --lang uk --tree files

writes the same files into `files/` under their final paths (`files/www/panel/...`, `files/usr/share/rpcd/acl.d/...`, `files/usr/libexec/...`) instead of an installer. Pass that directory to the OpenWrt ImageBuilder (`make image FILES=files ...`); set mode 755 on `usr/libexec/wrt-panel-job` if you build on Windows.

Other modes of the same script:

| Mode | What it does |
|---|---|
| `check` | only checks, writes nothing |
| `install` | installs or updates the panel, verifies the checksum of every file |
| `start-on` | makes the panel the start page: `http://<router>/` opens it; LuCI stays at `/cgi-bin/luci/` |
| `start-off` | restores the previous start page |
| `uninstall` | removes everything `install` has put on the router |

What appears on the router:

| Path | What it is |
|---|---|
| `/www/panel/` | the panel pages, about 240 KB |
| `/usr/share/rpcd/acl.d/wrt-panel.json` | ACL: which service calls the panel may use after login |
| `/usr/libexec/wrt-panel-job` | helper that runs package installs and removals in the background, because `rpcd` cuts commands off after 30 seconds |
| lines in `/etc/sysupgrade.conf` | so the panel survives a firmware upgrade |

After installing or updating the ACL file the script restarts `rpcd`; open panel and LuCI sessions have to log in again.

## Translating

Texts in the code are English: `T('Save & apply')`. A translation is one file, `www/lang-<code>.js`, with lines of the form `"English text": "translation"`.

To add a language:

1. Copy `www/lang-uk.js` to `www/lang-<code>.js`, for example `lang-de.js`.
2. Translate the right-hand side of every line. Leave the left-hand side as it is. Keep leading and trailing spaces the same as on the left: some texts are pieces of a longer sentence.
3. Add one line to the `LANGS` list at the top of `www/i18n.js`, for example `de: 'Deutsch'`.
4. Run `python tools/check-lang.py`: it lists texts that are missing in a translation and entries that are no longer used.

A text without a translation is simply shown in English. The panel picks the browser language on the first visit and remembers the choice made in the header.

## How it is built

    www/index.html, panel.js, panel.css     overview: read-only, polling is gentle on the router CPU
    www/admin.html, core.js, admin.css      settings core: login, menu, UCI forms, apply with rollback
    www/pages-net.js                        network and firewall
    www/pages-status.js                     logs, processes, charts
    www/pages-sys.js                        system, packages, backup, firmware, all-settings editor
    www/i18n.js, lang-*.js                  languages
    acl/wrt-panel.json                      rpcd ACL
    libexec/wrt-panel-job                   background package actions
    tools/make-installer.py                 builds dist/install.sh
    tools/check-lang.py                     checks translations

A settings page is a short list of fields (UCI option name, label, kind, validation). The form, the comparison with saved values and the `uci set/add/delete/order` calls are built by shared code in `core.js`, so a new settings page takes a few dozen lines.

## Limitations

- Tested on OpenWrt 25.12: x86_64 in a lab, and it runs on a MediaTek MT7621 router. Other versions and devices may differ.
- The "Switch" page (swconfig) of old firmware is not ported; on DSA devices ports and VLANs are configured on the "Interfaces" page.
- Comments in the source code are in Ukrainian.

## License

MIT, see [LICENSE](LICENSE).

---

## Українською

Легка вебпанель для роутерів на OpenWrt: огляд стану й усі налаштування на одній адресі. Написана як заміна LuCI для слабких роутерів. На самому роутері нічого не працює постійно: панель складається зі статичних файлів (близько 240 КБ) і розмовляє з уже наявними службами OpenWrt (`rpcd` через `/ubus`).

Мови: англійська й українська, перемикач у шапці. Нова мова додається одним файлом.

**Що вміє.** Огляд (інтернет, швидкість, пам'ять, пристрої, Wi-Fi), мережа (інтерфейси, мости й VLAN, Wi-Fi, DHCP, DNS, маршрути, UPnP, діагностика), фаєрвол (зони, проброс портів, правила, NAT, набори адрес), стан (журнали, процеси, з'єднання, правила nftables, графіки, ефір Wi-Fi), система (назва й час, пароль, SSH, служби, планувальник, пакети, копія й відновлення, прошивка, скидання, диски, індикатори) і редактор будь-якого файла налаштувань UCI.

**Безпека змін.** Кожна зміна застосовується з автовідкотом, як у LuCI: якщо після зміни панель за хвилину не достукається до роутера, він сам поверне попередні налаштування. Перед прошиванням роутер перевіряє, чи файл підходить для моделі.

**Що потрібно.** OpenWrt 23.05 або новіший з пакетами `uhttpd`, `uhttpd-mod-ubus`, `rpcd`, `rpcd-mod-file` (є в кожній збірці з LuCI). Необов'язкові: `rpcd-mod-iwinfo`, `rpcd-mod-luci`, `cgi-io`.

**Встановлення.**

    python tools/make-installer.py
    ssh root@192.168.1.1 'ash -s -- check' < dist/install.sh
    ssh root@192.168.1.1 'ash -s -- install' < dist/install.sh

Панель відкривається за адресою `http://<адреса роутера>/panel/`. Щоб поставити лише одну мову, без перемикача й файла перекладу: `python tools/make-installer.py --lang uk`, далі той самий `install` з файла `dist/install-uk.sh`. Режим `start-on` робить її початковою сторінкою роутера, `uninstall` прибирає все встановлене.

**Переклад.** Скопіюйте `www/lang-uk.js` у `www/lang-<код>.js`, перекладіть праві частини рядків, допишіть мову в список `LANGS` на початку `www/i18n.js` і запустіть `python tools/check-lang.py`.
