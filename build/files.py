#!/usr/bin/env python3
"""Write files.json: every file the app needs offline, plus a version.
Run from the repo root before every publish:  python3 build/files.py
Anything new in the repo is picked up automatically. Left out: build/,
files.json, dot files, documentation (*.md and LICENSE* files, e.g.
js/vendor/VENDOR.md and js/vendor/wasm/LICENSE_*),
sw.js (the browser fetches and stores the worker itself), and index.html
(the './' entry is the same document, so listing both would download and
store the app shell twice; sw.js serves './' for index.html requests)."""
import hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {'build', '.git', 'node_modules'}
SKIP_FILES = {'files.json', 'sw.js', 'CNAME'}

def collect():
    out = []
    for d, dirs, names in os.walk(ROOT):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS and not x.startswith('.'))
        for n in sorted(names):
            if n in SKIP_FILES or n.startswith('.') or n.endswith('.md') or n.startswith('LICENSE'):
                continue
            rel = os.path.relpath(os.path.join(d, n), ROOT).replace(os.sep, '/')
            if rel == 'index.html':
                continue
            out.append(rel)
    return out

def build():
    files = collect()
    h = hashlib.sha256()
    digests = {}
    with open(os.path.join(ROOT, 'index.html'), 'rb') as served:
        shell = hashlib.sha256(served.read()).digest()
    h.update(b'./\0')
    h.update(shell)
    for f in files:
        with open(os.path.join(ROOT, f), 'rb') as served:
            digest = hashlib.sha256(served.read()).digest()
        h.update(f.encode() + b'\0')
        h.update(digest)
        digests[f] = digest.hex()
    digests['./'] = shell.hex()
    return {'v': h.hexdigest()[:10], 'files': ['./'] + files, 'sha256': digests}

if __name__ == '__main__':
    data = build()
    text = json.dumps(data, indent=1) + '\n'
    path = os.path.join(ROOT, 'files.json')
    if len(sys.argv) > 1 and sys.argv[1] == '--check':
        cur = open(path).read() if os.path.exists(path) else ''
        if cur != text:
            print('files.json is out of date: run python3 build/files.py'); sys.exit(1)
        print('files.json is current, version', data['v'], '-', len(data['files']), 'entries')
    else:
        open(path, 'w').write(text)
        print('files.json written, version', data['v'], '-', len(data['files']), 'entries')
