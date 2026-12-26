#!/usr/bin/env python3
"""Read-only Pages delivery check; no browser, credentials, or site mutations.

Run after the intended Pages deployment is verified, not against a preview PR.
First build the artifact from the deployed revision with pages-artifact.py, then
run this script with --artifact DIR --manifest EXPECTED_VERSION.
Cache-Control and Service-Worker-Allowed are recorded, not release policy.
"""
import argparse
from email.message import Message
import gzip
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from urllib import parse, request

PUBLIC = 'https://hshabaka.github.io/Ultima/'
FILES = {
    '': ('index.html', {'text/html'}),
    'files.json': ('files.json', {'application/json'}),
    'manifest.webmanifest': ('manifest.webmanifest', {'application/manifest+json'}),
    'sw.js': ('sw.js', {'application/javascript', 'text/javascript'}),
    'viewer.html': ('viewer.html', {'text/html'}),
}

class RefuseRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError(f'{req.full_url}: unexpected HTTP {code} redirect')


def response_contract(path, url, response_url, status, headers: Message, raw, encoding, expected, types):
    if response_url != url or status != 200:
        raise ValueError(f'{path or "/"}: unexpected response URL or status')
    media = headers.get('Content-Type', '').partition(';')[0].strip().lower()
    if media not in types:
        raise ValueError(f'{path or "/"}: unexpected Content-Type {media!r}')
    observed = headers.get('Content-Encoding', 'identity').strip().lower()
    if observed != encoding:
        raise ValueError(f'{path or "/"}: expected {encoding} response, got {observed!r}')
    if encoding == 'gzip':
        vary = {v.strip().lower() for h in headers.get_all('Vary', []) for v in h.split(',')}
        if 'accept-encoding' not in vary:
            raise ValueError(f'{path or "/"}: gzip response missing Vary: Accept-Encoding')
        try:
            with gzip.GzipFile(fileobj=BytesIO(raw)) as stream:
                decoded = stream.read(len(expected) + 1)
        except (OSError, EOFError) as exc:
            raise ValueError(f'{path or "/"}: gzip body does not decode') from exc
    else:
        decoded = raw
    if decoded != expected:
        raise ValueError(f'{path or "/"}: response differs from reviewed artifact')
    return {'url': url, 'status': status, 'content_type': headers['Content-Type'], 'encoding': observed,
            'vary': headers.get_all('Vary', []), 'cache_control': headers.get_all('Cache-Control', []),
            'wire_body_bytes': len(raw), 'decoded_sha256': sha256(decoded).hexdigest()}


def run(artifact, version):
    if not re.fullmatch(r'[0-9a-f]{10}', version):
        raise ValueError('Expected the exact ten-hex-character manifest version')
    manifest = json.loads((artifact / 'files.json').read_bytes())
    if manifest['v'] != version:
        raise ValueError('Local artifact does not match the expected manifest version')
    opener = request.build_opener(request.ProxyHandler(), RefuseRedirect())
    report = {}
    startup = 'js/app.js' if 'js/app.js' in manifest['files'] else 'js/workspace-ui-bundle.js'
    if startup not in manifest['files']:
        raise ValueError('Expected reviewed app startup script missing from the precache')
    css = 'workspace-shell.css' if 'workspace-shell.css' in manifest['files'] else 'css/app.css'
    files = {**FILES, css: (css, {'text/css'}), startup: (startup, {'application/javascript', 'text/javascript'})}
    for path, (file, types) in files.items():
        expected = (artifact / file).read_bytes()
        url = parse.urljoin(PUBLIC, path)
        rows = {}
        for encoding in ('identity', 'gzip'):
            with opener.open(request.Request(url, headers={'Cache-Control':'no-cache','Accept-Encoding':encoding}), timeout=12) as r:
                raw = r.read(4_000_001)
                if len(raw) > 4_000_000:
                    raise ValueError(f'{path or "/"}: response exceeds 4 MB')
                rows[encoding] = response_contract(path, url, r.url, r.status, r.headers, raw, encoding, expected, types)
                if path == 'sw.js':
                    rows[encoding]['scope_header'] = r.headers.get('Service-Worker-Allowed')
        report[path or '/'] = rows
    return {'manifest': version, 'checks': report}


def cli():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--artifact', type=Path, required=True)
    args.add_argument('--manifest', required=True)
    ns = args.parse_args()
    print(json.dumps(run(ns.artifact, ns.manifest), indent=2))


if __name__ == '__main__':
    cli()
