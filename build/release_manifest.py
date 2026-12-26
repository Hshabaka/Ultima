#!/usr/bin/env python3
"""Write files.json: every file the app needs offline, plus a version.
Run from the repo root before every publish:  python3 build/release_manifest.py
The application shell is stored once as './'. The browser manages sw.js
separately, while its contents still count toward the release version.
Only explicitly approved paths go into the offline manifest. Keep vendored license notices available
with the decoders offline."""
import base64, hashlib, json, os, posixpath, re, sys
from html.parser import HTMLParser
from urllib.parse import urlsplit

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

def pdf_dependencies():
    """Read the viewer's actual renderer, ordered worker parts and decoder requests."""
    with open(os.path.join(ROOT, 'js', 'viewer.js'), encoding='utf-8') as file:
        viewer = file.read()
    renderer = re.findall(r"import\('\./(vendor/[^']+\.js)'\)", viewer)
    worker = re.findall(r"Promise\.all\(\[([\d, ]+)\]\.map\(function \(i\) \{\s*return pdfResponse\('([^']+)' \+ i \+ '([^']+)'\)", viewer)
    decoder = re.findall(r"wasmUrl: new URL\('([^']+/)', location.href\)", viewer)
    if len(renderer) != 1 or len(worker) != 1 or len(decoder) != 1:
        raise ValueError('Cannot verify the PDF viewer dependency layout')
    order, prefix, suffix = worker[0]
    parts = [prefix + str(int(i)) + suffix for i in order.split(',')]
    fallbacks = set()
    for part in parts:
        with open(os.path.join(ROOT, part), encoding='utf-8') as file:
            fallbacks.update(re.findall(r'\b[\w-]+_nowasm_fallback\.js\b', file.read()))
    if len(parts) != 3 or len(set(parts)) != len(parts) or len(fallbacks) != 2:
        raise ValueError('Cannot verify the complete PDF renderer pack')
    return ['js/' + renderer[0], *parts], {decoder[0] + name for name in fallbacks}

def pinned_pdf_lists(pdf, write=False):
    if not pdf and not os.path.isfile(os.path.join(ROOT, 'viewer.html')):
        return  # Small build fixtures without a viewer.
    expected, decoders = pdf_dependencies()
    if (not isinstance(pdf, list) or pdf[:len(expected)] != expected
            or len(pdf) != len(expected) + len(decoders) or set(pdf[len(expected):]) != decoders):
        raise ValueError('Approved PDF group does not match the viewer and decoder dependencies')
    # These runtime declarations are generated from the same approved list as the offline pins.
    quotes = ["'" + name + "'" for name in pdf]
    array = '[' + ',\n  '.join(', '.join(quotes[i:i + 2]) for i in range(0, len(quotes), 2)) + '];'
    for path, declaration in [('sw.js', 'var PDF = '), ('js/pdf-offline.js', 'const pdfFiles = ')]:
        path = os.path.join(ROOT, path)
        with open(path, 'rb') as file:
            source = file.read()
        prefix = declaration.encode()
        updated, count = re.subn(rb'^' + re.escape(prefix) + rb'\[[^\]]*\];', lambda _: prefix + array.encode(), source, flags=re.M)
        if count != 1:
            raise ValueError('Expected exactly one generated PDF list in ' + path)
        if updated != source:
            if not write:
                raise ValueError('Generated PDF list is stale: run python3 build/release_manifest.py')
            with open(path, 'wb') as file:
                file.write(updated)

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

class BootReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.references = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        ref = a.get('src') if tag == 'script' else a.get('href') if tag == 'link' else None
        if not ref:
            return
        url = urlsplit(ref)
        if url.scheme or url.netloc:
            return
        path = posixpath.normpath(url.path)
        self.references.append(path)
        if tag == 'script':
            self.scripts.append(path)

def pinned_generation_bundle(config, write=False):
    bundle = 'js/generation-bundle.js'
    sources = config.get('generation_bundle')
    cached = config['cache']
    if sources is None and bundle not in cached:
        return  # Older releases and build fixtures have no generation bundle.
    if (not isinstance(sources, list) or not sources
            or sources[0] != 'js/onedrive.js' or len(sources) < 2
            or any(not isinstance(path, str) or not re.fullmatch(r'js/generation-[a-z-]+\.js', path)
                   for path in sources[1:])
            or len(sources) != len(set(sources)) or bundle in sources or bundle not in cached
            or any(path in cached or path in config.get('pdf', []) or path in config.get('serve', {})
                   or path in config.get('serve', {}).values() for path in sources)):
        raise ValueError('Invalid approved generation bundle sources')
    with open(os.path.join(ROOT, 'index.html'), 'rb') as shell_file:
        shell = shell_file.read()
    parser = BootReferences()
    parser.feed(shell.decode('utf-8'))
    if parser.scripts.count(bundle) != 1 or shell.count(b'<script src="js/generation-bundle.js"></script>') != 1:
        raise ValueError('Invalid generation bundle position in the application shell')
    at = parser.scripts.index(bundle)
    if at == 0 or parser.scripts[at-1:at+2] != ['js/file-size-policy.js', bundle, 'js/device-registry.js']:
        raise ValueError('Invalid generation bundle position in the application shell')
    viewer = os.path.join(ROOT, 'viewer.html')
    if os.path.isfile(viewer):
        with open(viewer, encoding='utf-8') as f:
            parser.feed(f.read())
    if set(parser.references).intersection(sources) or parser.scripts.count(bundle) != 1:
        raise ValueError('Invalid or duplicate generation bundle source or served file')
    check_bundle(bundle, sources, 'Generation', write)

def check_bundle(bundle, sources, label, write):
    expected = bytearray(b'/* Generated in order by build/release_manifest.py; edit the source modules. */\n')
    for path in sources:
        source = os.path.join(ROOT, path)
        if os.path.islink(source):
            raise ValueError(label + ' source may not be a symlink')
        with open(source, 'rb') as module:
            expected.extend(b';\n/* ' + path.encode() + b' */\n' + module.read())
            if not expected.endswith(b'\n'):
                expected.extend(b'\n')
    output = os.path.join(ROOT, bundle)
    if os.path.islink(output):
        raise ValueError(label + ' bundle may not be a symlink')
    if write:
        with open(output, 'wb') as f:
            f.write(expected)
    else:
        with open(output, 'rb') as f:
            if f.read() != expected:
                raise ValueError(label + ' bundle is stale: run python3 build/release_manifest.py')

def pinned_startup_bundles(config, write=False):
    groups = config.get('startup_bundles', [])
    if not groups:
        if any(re.fullmatch(r'js/workspace-[a-z-]+-bundle\.js', path) for path in config['cache']):
            raise ValueError('Approved startup bundle configuration is missing')
        return
    served = set(config['cache']) | set(config.get('pdf', [])) | set(config.get('serve', {})) | set(config.get('serve', {}).values())
    with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as f:
        shell = f.read()
    boot = BootReferences()
    boot.feed(shell)
    startup = boot.scripts[:]
    viewer = os.path.join(ROOT, 'viewer.html')
    if os.path.isfile(viewer):
        with open(viewer, encoding='utf-8') as f:
            boot.feed(f.read())
    duplicate_refs = set(boot.references)
    sources_seen = set(config.get('generation_bundle', []))
    bundles_seen = set()
    for group in groups:
        path, sources, after, before = (group[k] for k in ('path', 'sources', 'after', 'before'))
        if (not re.fullmatch(r'js/workspace-[a-z-]+-bundle\.js', path) or path in bundles_seen
                or path not in config['cache'] or startup.count(path) != 1 or not sources
                or len(sources) != len(set(sources)) or any(not re.fullmatch(r'js/[a-z0-9-]+\.js', v)
                    or v in sources_seen or v in served or v in duplicate_refs for v in sources)):
            raise ValueError('Invalid or duplicate startup bundle source or served file')
        at = startup.index(path)
        if at == 0 or startup[at-1:at+2] != [after, path, before] or shell.count('<script src="'+path+'"></script>') != 1:
            raise ValueError('Invalid startup bundle position in application shell')
        bundles_seen.add(path)
        sources_seen.update(sources)
        check_bundle(path, sources, 'Startup', write)

def pinned_shell_styles(config, write=False):
    sources = config.get('shell_styles')
    bundle = 'workspace-shell.css'
    if sources is None and bundle not in config['cache']:
        return
    served = set(config['cache']) | set(config.get('pdf', [])) | set(config.get('serve', {})) | set(config.get('serve', {}).values())
    if sources != ['css/app.css', 'quiet-focus-network.css'] or bundle not in config['cache'] or set(sources).intersection(served):
        raise ValueError('Invalid or duplicate shell stylesheet source or served file')
    class Styles(HTMLParser):
        def __init__(self):
            super().__init__()
            self.links = []
        def handle_starttag(self, tag, attrs):
            a = dict(attrs)
            if tag == 'link' and a.get('href'):
                u = urlsplit(a['href'])
                if not u.scheme and not u.netloc:
                    self.links.append((a.get('rel'),posixpath.normpath(u.path)))
    parser = Styles()
    with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as f:
        parser.feed(f.read())
    if [v for rel,v in parser.links if rel == 'stylesheet'] != [bundle]:
        raise ValueError('The workspace shell must link its single approved stylesheet')
    with open(os.path.join(ROOT, 'viewer.html'), encoding='utf-8') as f:
        parser.feed(f.read())
    if sum(path == bundle for _,path in parser.links) != 1 or set(sources).intersection(path for _,path in parser.links):
        raise ValueError('Invalid or duplicate shell stylesheet references')
    joined = bytearray()
    for name in sources:
        path = os.path.join(ROOT,name)
        if os.path.islink(path):
            raise ValueError('Shell stylesheet source may not be a symlink')
        with open(path,'rb') as f:
            css = f.read()
        # Linked source files have distinct base URLs and grammar boundaries. Refuse constructs whose meaning could change.
        if re.search(rb'@(?:import|charset|namespace)\b|url\(\s*[\"\']?[^#]',css,re.I):
            raise ValueError('Shell stylesheet has a relative URL or standalone directive')
        joined.extend(css + b'\n')
    path = os.path.join(ROOT,bundle)
    if os.path.islink(path):
        raise ValueError('Shell stylesheet bundle may not be a symlink')
    if write:
        with open(path,'wb') as f:
            f.write(joined)
    else:
        with open(path,'rb') as f:
            if f.read() != joined:
                raise ValueError('Shell stylesheet bundle is stale')

def build(write=False):
    config = configured_paths()
    files = collect()
    pdf = config.get('pdf', [])
    if len(set(files + pdf)) != len(files + pdf):
        raise ValueError('Duplicate release path')
    pinned_pdf_lists(pdf)
    pinned_pdf_pack(pdf)
    pinned_generation_bundle(config)
    pinned_startup_bundles(config)
    pinned_shell_styles(config)
    h = hashlib.sha256()
    digests = {}
    raw_shell = pinned_shell()
    marker = rb'(data-device-release=")[a-f0-9]{64}(")'
    with open(os.path.join(ROOT, 'sw.js'), 'rb') as worker:
        h.update(b'sw.js\0')
        worker_hash = hashlib.sha256(worker.read()).digest()
        h.update(worker_hash)
    for f in files + pdf:
        with open(os.path.join(ROOT, f), 'rb') as served:
            digest = hashlib.sha256(served.read()).digest()
        h.update(f.encode() + b'\0')
        h.update(digest)
        digests[f] = digest.hex()
    if pdf:
        h.update(b'pdf-on-demand\0')
        h.update('\0'.join(pdf).encode())
    compatible = {}
    if b'data-device-release=' in raw_shell:
        if len(re.findall(marker, raw_shell)) != 1:
            raise ValueError('Expected exactly one hexadecimal device release tag')
        normalized = re.sub(marker, lambda m: m[1] + b'0' * 64 + m[2], raw_shell)
        tag_hash = h.copy()
        tag_hash.update(b'device-shell\0' + hashlib.sha256(normalized).digest())
        tag = tag_hash.hexdigest()
        new_shell, count = re.subn(marker, lambda m: m[1] + tag.encode() + m[2], raw_shell)
        if count != 1 or (new_shell != raw_shell and not write):
            raise ValueError('Device release tag is stale: run python3 build/release_manifest.py')
        if new_shell != raw_shell:
            with open(os.path.join(ROOT, 'index.html'), 'wb') as shell_file:
                shell_file.write(new_shell)
        raw_shell = new_shell
        compatible['deviceRelease'] = tag
    # Preserve the existing release digest order and layout on shells without a device tag.
    release = hashlib.sha256()
    shell = hashlib.sha256(raw_shell).digest()
    release.update(b'./\0' + shell + b'sw.js\0' + worker_hash)
    for f, digest in digests.items():
        release.update(f.encode() + b'\0' + bytes.fromhex(digest))
    if pdf:
        release.update(b'pdf-on-demand\0' + '\0'.join(pdf).encode())
    digests['./'] = shell.hex()
    return {'v': release.hexdigest()[:10], 'files': ['./'] + files, **({'pdf': pdf} if pdf else {}), 'sha256': digests, **compatible}

if __name__ == '__main__':
    check = len(sys.argv) > 1 and sys.argv[1] == '--check'
    if not check:
        config = configured_paths()
        pdf = config.get('pdf', [])
        pinned_generation_bundle(config, write=True)
        pinned_startup_bundles(config, write=True)
        pinned_shell_styles(config, write=True)
        pinned_pdf_lists(pdf, write=True)
        pinned_shell(write=True)
        pinned_pdf_pack(pdf, write=True)
    data = build(write=not check)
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
