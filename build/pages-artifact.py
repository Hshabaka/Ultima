#!/usr/bin/env python3
"""Build the exact allowed GitHub Pages tree without using a repository-wide copy."""
import argparse
import hashlib
import json
import posixpath
import sys
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

sys.dont_write_bytecode = True
import release_manifest as files

root = Path(files.ROOT)

def relative(value):
    if not isinstance(value, str):
        raise ValueError('Publication path must be text')
    path = PurePosixPath(value)
    if (not path.parts or path.is_absolute() or path.as_posix() != value
            or any(part.startswith('.') or '\\' in part for part in path.parts)):
        raise ValueError(f'Invalid publication path: {value!r}')
    return path

def source_for(value):
    path = root
    for part in relative(value).parts:
        path = path / part
        if path.is_symlink():
            raise ValueError(f'Must not publish a symlink: {value!r}')
    if not path.is_file():
        raise ValueError(f'Approved publication source missing: {value!r}')
    return path

class ShellDependencies(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []
        self.manifests = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script':
            self.references.append(attrs.get('src'))
            if attrs.get('src') == 'js/registry.js':
                self.references.extend('js/' + attr[5:-10] + '.js' for attr in attrs
                                       if attr.startswith('data-') and attr.endswith('-integrity'))
        elif tag == 'link':
            rel = set((attrs.get('rel') or '').lower().split())
            if rel & {'stylesheet', 'manifest', 'icon', 'apple-touch-icon', 'preload', 'modulepreload', 'prefetch'}:
                self.references.append(attrs.get('href'))
            if 'manifest' in rel:
                self.manifests.append(attrs.get('href'))


def verify_local_dependency(source, ref, static, approved):
    url = urlsplit(ref)
    if url.scheme or url.netloc or not url.path:
        return None
    dest = posixpath.normpath(posixpath.join(posixpath.dirname(source), url.path))
    if dest not in approved or dest not in static:
        raise ValueError(f'{source} references {ref!r}, missing from the approved precache')
    return dest


def verify_shell_dependencies(static, precache, pdf):
    approved = set(precache) | {'index.html'}  # './' in files.json
    if pdf and not {'viewer.html', 'js/pdf-offline.js', 'js/pdf-pack.json'}.issubset(approved):
        raise ValueError('PDF viewer shell and offline pins must be in the precache')
    manifests = set()
    for page, contents in static.items():
        if not page.endswith('.html'):
            continue
        parser = ShellDependencies()
        parser.feed(contents.decode('utf-8'))
        parser.close()
        for ref in filter(None, parser.references):
            dest = verify_local_dependency(page, ref, static, approved)
            if dest and ref in parser.manifests:
                manifests.add(dest)
    for manifest in sorted(manifests):
        for icon in json.loads(static[manifest]).get('icons', []):
            if icon.get('src'):
                verify_local_dependency(manifest, icon['src'], static, approved)


def publish(output):
    config = files.configured_paths()
    cache_list = files.collect() + config.get('pdf', [])
    cache = {path: path for path in cache_list}
    served = config['serve']
    if set(cache).intersection(served):
        raise ValueError('List each site path exactly once')
    if not {'index.html', 'sw.js', 'files.json'}.issubset(served):
        raise ValueError('Missing required application runtime path')
    mapping = cache | served
    for destination, source in mapping.items():
        relative(destination)
        source_for(source)
    manifest = json.loads((root / 'files.json').read_text(encoding='utf-8'))
    if manifest != files.build():
        raise ValueError('files.json does not match the approved precache and current bytes')
    static = {name: source_for(source).read_bytes() for name, source in mapping.items()}
    verify_shell_dependencies(static, files.collect(), config.get('pdf', []))
    for name, digest in manifest['sha256'].items():
        if hashlib.sha256(static['index.html' if name == './' else name]).hexdigest() != digest:
            raise ValueError(f'Manifest hash mismatch in artifact: {name}')
    # Preserve historical evidence contents, not the live build tree.
    if hashlib.sha256(static['build/files.py']).hexdigest() != '3567f44a6b5421de2bf80809a9bd734043028819c1ed3b87c05b36fc8516d2a4':
        raise ValueError('The historical Pages evidence URL no longer has its pinned bytes')
    size = sum(map(len, static.values()))
    if size > config['max_total_bytes'] or any(len(val) > config['max_file_bytes'] for val in static.values()):
        raise ValueError('Publication exceeds the allowed byte limits')
    output.mkdir(parents=True, exist_ok=True)
    if output.is_symlink() or any(output.iterdir()):
        raise ValueError('Artifact destination must be empty before publishing')
    for name, val in static.items():
        f = output / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(val)
    observed = {p.relative_to(output).as_posix() for p in output.rglob('*') if p.is_file()}
    if observed != set(mapping):
        raise ValueError('Artifact contains extra or missing paths')
    print(f"Artifact: {len(static)} explicitly approved paths, {size} bytes, manifest {manifest['v']}")

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True, type=Path)
    publish(parser.parse_args().out)
