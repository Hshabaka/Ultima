#!/usr/bin/env python3
"""Write files.json: every file the site serves, plus a version.
Run from the repo root before every publish:  python3 build/files.py
Anything new in the repo is picked up automatically. Only build/, files.json, README, FORMAT.md, DECISIONS.md and dot files are left out."""
import hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_DIRS = {'build', '.git', 'node_modules'}
SKIP_FILES = {'files.json', 'README.md', 'FORMAT.md', 'DECISIONS.md', 'CNAME'}

def collect():
    out = []
    for d, dirs, names in os.walk(ROOT):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS and not x.startswith('.'))
        for n in sorted(names):
            if n in SKIP_FILES or n.startswith('.'):
                continue
            out.append(os.path.relpath(os.path.join(d, n), ROOT).replace(os.sep, '/'))
    return out

def build():
    files = collect()
    h = hashlib.sha256()
    digests = {}
    for f in files:
        with open(os.path.join(ROOT, f), 'rb') as served:
            digest = hashlib.sha256(served.read()).digest()
        h.update(f.encode() + b'\0')
        h.update(digest)
        digests[f] = digest.hex()
    digests['./'] = digests['index.html']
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
