#!/usr/bin/env python3
"""Write files.json: every file the app needs offline, plus a version.
Run from the repo root before every publish:  python3 build/release_manifest.py
The application shell is stored once as './'. The browser manages sw.js
separately, while its contents still count toward the release version.
Only explicitly approved paths go into the offline manifest. Keep vendored license notices available
with the decoders offline."""
import base64, hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def configured_paths():
    with open(os.path.join(ROOT, 'build', 'published-files.json'), encoding='utf-8') as config:
        return json.load(config)

def collect():
    requested = configured_paths()['cache']
    if len(set(requested)) != len(requested):
        raise ValueError('Duplicate precache path')
    return requested

def pinned_shell(write=False):
    path = os.path.join(ROOT, 'index.html')
    with open(path, 'rb') as f:
        shell = f.read()
    scripts = list(re.finditer(rb'<script src="js/registry\.js"[^>]*>', shell))
    if len(scripts) != 1:
        raise ValueError('Expected exactly one registry.js script')
    script = scripts[0]
    attrs = script[0]
    for name, label in [('graph', 'Graph'), ('graph-model', 'Graph model'), ('tasks-model', 'Tasks model'), ('tagpage', 'Tag page'), ('backup', 'Backup'), ('zip', 'Backup ZIP'), ('cloud-picker', 'Cloud picker')]:
        with open(os.path.join(ROOT, 'js', name + '.js'), 'rb') as f:
            integrity = b'sha384-' + base64.b64encode(hashlib.sha384(f.read()).digest())
        pattern = rb'(\bdata-' + name.encode() + rb'-integrity=")[^"]*(")'
        following, count = re.subn(pattern, lambda m: m[1] + integrity + m[2], attrs)
        if count != 1:
            raise ValueError('Expected exactly one ' + label + ' version pin on registry.js')
        if following != attrs and not write:
            raise ValueError('The ' + label + ' version pin is stale: run python3 build/release_manifest.py')
        attrs = following
    next_shell = shell[:script.start()] + attrs + shell[script.end():]
    if next_shell != shell:
        with open(path, 'wb') as f:
            f.write(next_shell)
    return next_shell

def pinned_pdf_pack(pdf, write=False):
    if not pdf:
        return
    pins = {}
    for name in pdf:
        with open(os.path.join(ROOT, name), 'rb') as file:
            pins[name] = hashlib.sha256(file.read()).hexdigest()
    text = json.dumps(pins, indent=1) + '\n'
    path = os.path.join(ROOT, 'js', 'pdf-pack.json')
    if write:
        with open(path, 'w', encoding='utf-8') as file:
            file.write(text)
    else:
        with open(path, encoding='utf-8') as file:
            if file.read() != text:
                raise ValueError('PDF pack pins are stale: run python3 build/release_manifest.py')

def build():
    files = collect()
    pdf = configured_paths().get('pdf', [])
    pinned_pdf_pack(pdf)
    if len(set(files + pdf)) != len(files + pdf):
        raise ValueError('Duplicate release path')
    h = hashlib.sha256()
    digests = {}
    shell = hashlib.sha256(pinned_shell()).digest()
    h.update(b'./\0')
    h.update(shell)
    with open(os.path.join(ROOT, 'sw.js'), 'rb') as worker:
        h.update(b'sw.js\0')
        h.update(hashlib.sha256(worker.read()).digest())
    for f in files + pdf:
        with open(os.path.join(ROOT, f), 'rb') as served:
            digest = hashlib.sha256(served.read()).digest()
        h.update(f.encode() + b'\0')
        h.update(digest)
        digests[f] = digest.hex()
    digests['./'] = shell.hex()
    if pdf:
        h.update(b'pdf-on-demand\0')
        h.update('\0'.join(pdf).encode())
    return {'v': h.hexdigest()[:10], 'files': ['./'] + files, **({'pdf': pdf} if pdf else {}), 'sha256': digests}

if __name__ == '__main__':
    check = len(sys.argv) > 1 and sys.argv[1] == '--check'
    if not check:
        pinned_shell(write=True)
        pinned_pdf_pack(configured_paths().get('pdf', []), write=True)
    data = build()
    text = json.dumps(data, indent=1) + '\n'
    path = os.path.join(ROOT, 'files.json')
    if check:
        cur = open(path).read() if os.path.exists(path) else ''
        if cur != text:
            print('files.json is out of date: run python3 build/release_manifest.py'); sys.exit(1)
        print('files.json is current, version', data['v'], '-', len(data['files']), 'entries')
    else:
        open(path, 'w').write(text)
        print('files.json written, version', data['v'], '-', len(data['files']), 'entries')
