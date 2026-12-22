#!/usr/bin/env python3
"""Build the exact allowed GitHub Pages tree without using a repository-wide copy."""
import argparse
import hashlib
import json
import sys
from pathlib import Path, PurePosixPath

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
