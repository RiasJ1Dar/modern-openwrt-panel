"""Check translation files against the texts used in the panel.

    python tools/check-lang.py            all lang-*.js files
    python tools/check-lang.py de         only lang-de.js

Prints texts that are missing in a language file and entries that are no longer used.
Exit code 1 if anything is missing.
"""
import glob
import json
import os
import re
import sys

WWW = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www')
LIT = re.compile(r"\bT\('((?:[^'\\]|\\.)*)'\)")
ATTR = re.compile(r'(?:placeholder|aria-label|title)="([^"]*)"')


def unescape(s):
    return s.replace('\\n', '\n').replace("\\'", "'").replace('\\\\', '\\')


def used():
    keys = {}
    for path in sorted(glob.glob(os.path.join(WWW, '*.js'))):
        name = os.path.basename(path)
        if name.startswith('lang-') or name == 'i18n.js':
            continue
        for m in LIT.finditer(open(path, encoding='utf-8').read()):
            keys.setdefault(unescape(m.group(1)), name)
    for path in sorted(glob.glob(os.path.join(WWW, '*.html'))):
        name = os.path.basename(path)
        html = re.sub(r'<!--.*?-->|<(script|style|noscript)\b.*?</\1>', '', open(path, encoding='utf-8').read(), flags=re.S)
        for m in re.finditer(r'<title>(.*?)</title>', html, re.S):
            keys.setdefault(m.group(1).strip(), name)
        for m in ATTR.finditer(html):
            keys.setdefault(m.group(1), name)
        body = html.split('<body', 1)[-1]
        for text in re.split(r'<[^>]+>', body):
            if re.search(r'[A-Za-z]{2}', text):
                keys.setdefault(text.strip(), name)
    # only-language strings and pure symbols need no translation
    return {k: v for k, v in keys.items() if re.search(r'[A-Za-z]', k)}


def main():
    want = sys.argv[1:]
    keys = used()
    print('texts in the panel: %d' % len(keys))
    bad = 0
    for path in sorted(glob.glob(os.path.join(WWW, 'lang-*.js'))):
        code = os.path.basename(path)[5:-3]
        if want and code not in want:
            continue
        src = open(path, encoding='utf-8').read()
        body = src[src.index('WRT_LANG(') + 9:src.rindex(')')]
        try:
            d = json.loads(body)
        except ValueError as e:
            print('%s: not valid JSON inside WRT_LANG(...): %s' % (code, e))
            bad = 1
            continue
        missing = [k for k in keys if k not in d]
        unused = [k for k in d if k not in keys]
        spaces = [k for k in d if k in keys and (k[:1].isspace() != d[k][:1].isspace() or k[-1:].isspace() != d[k][-1:].isspace())]
        print('%s: translated %d, missing %d, unused %d' % (code, len(d) - len(unused), len(missing), len(unused)))
        for k in missing:
            print('  missing  %s   (%s)' % (json.dumps(k, ensure_ascii=False), keys[k]))
        for k in unused:
            print('  unused   %s' % json.dumps(k, ensure_ascii=False))
        for k in spaces:
            print('  spaces   %s -> %s (leading/trailing spaces differ)' % (json.dumps(k, ensure_ascii=False), json.dumps(d[k], ensure_ascii=False)))
        bad = bad or bool(missing)
    sys.exit(bad)


if __name__ == '__main__':
    main()
