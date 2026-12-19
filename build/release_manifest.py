#!/usr/bin/env python3
"""Write files.json: every file the app needs offline, plus a version.
Run from the repo root before every publish:  python3 build/release_manifest.py
The application shell is stored once as './'. The browser manages sw.js
separately, while its contents still count toward the release version.
Only explicitly approved paths go into the offline manifest. Keep vendored license notices available
with the decoders offline."""
import hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def configured_paths():
    with open(os.path.join(ROOT, 'build', 'published-files.json'), encoding='utf-8') as config:
        return json.load(config)

def collect():
    requested = configured_paths()['cache']
    if len(set(requested)) != len(requested):
        raise ValueError('Duplicate precache path')
    return requested

def build():
    files = collect()
    h = hashlib.sha256()
    digests = {}
    with open(os.path.join(ROOT, 'index.html'), 'rb') as served:
        shell = hashlib.sha256(served.read()).digest()
    h.update(b'./\0')
    h.update(shell)
    with open(os.path.join(ROOT, 'sw.js'), 'rb') as worker:
        h.update(b'sw.js\0')
        h.update(hashlib.sha256(worker.read()).digest())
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
            print('files.json is out of date: run python3 build/release_manifest.py'); sys.exit(1)
        print('files.json is current, version', data['v'], '-', len(data['files']), 'entries')
    else:
        open(path, 'w').write(text)
        print('files.json written, version', data['v'], '-', len(data['files']), 'entries')
