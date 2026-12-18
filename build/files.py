#!/usr/bin/env python3
"""Write files.json: every file the site serves, plus a version.
Run from the repo root before every publish:  python3 build/files.py

C18 allowlist: only the paths/extensions below are served and precached.
Anything else in the repo (stray notes, secrets, a new folder, a wrong
extension in a served folder) is left out with a warning, and --check
(the CI gate) fails on it, so publishing a new kind of asset is a
deliberate edit to this list, never an accident. Known repo-only files
are ignored silently.

Size guard: a single served file may not exceed MAX_FILE_BYTES and the
served total may not exceed MAX_TOTAL_BYTES. --check (already run by CI)
enforces both caps, so crossing one fails CI until the cap is raised
deliberately here; --sizes just prints the current total against the cap."""
import hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Exact files served from the repo root.
ROOT_FILES = {'index.html', 'viewer.html', 'sw.js',
              'manifest.webmanifest', 'quiet-focus-network.css'}
# Directory -> extensions served from its direct children only.
DIR_EXTENSIONS = {'css': {'.css'}, 'js': {'.js'}, 'js/vendor': {'.js', '.txt'}}
# Exact extra served files outside the patterns above.
EXTRA_FILES = {'js/vendor/VENDOR.md'}

# Repo files/dirs that are deliberately not served (no warning).
NOT_SERVED_FILES = {'files.json', 'README.md', 'FORMAT.md', 'DECISIONS.md', 'CNAME'}
NOT_SERVED_DIRS = {'build', '.git', 'node_modules'}

# Size caps (bytes). Current main: largest file 377,887; served total
# 2,395,254 across 51 files (+ './' = 52 entries).
MAX_FILE_BYTES = 512 * 1024
MAX_TOTAL_BYTES = 3_000_000

def allowed(rel):
    if rel in ROOT_FILES or rel in EXTRA_FILES:
        return True
    directory, _, name = rel.rpartition('/')
    return os.path.splitext(name)[1] in DIR_EXTENSIONS.get(directory, set())

def scan(root=ROOT):
    """Return (served, excluded): allowlisted files, and unknown files
    that were left out (known repo-only files are in neither list)."""
    served, excluded = [], []
    for d, dirs, names in os.walk(root):
        dirs[:] = sorted(x for x in dirs
                         if x not in NOT_SERVED_DIRS and not x.startswith('.'))
        for n in sorted(names):
            rel = os.path.relpath(os.path.join(d, n), root).replace(os.sep, '/')
            if n.startswith('.') or rel in NOT_SERVED_FILES:
                continue
            # A symlink could point outside the repo; never serve one.
            if allowed(rel) and not os.path.islink(os.path.join(d, n)):
                served.append(rel)
            else:
                excluded.append(rel)
    return served, excluded

def collect(root=ROOT):
    return scan(root)[0]

def check_sizes(root, files):
    """Return (total_bytes, problems) for the served files."""
    total, problems = 0, []
    for f in files:
        size = os.path.getsize(os.path.join(root, f))
        total += size
        if size > MAX_FILE_BYTES:
            problems.append('%s is %d bytes, over the %d-byte per-file cap'
                            % (f, size, MAX_FILE_BYTES))
    if total > MAX_TOTAL_BYTES:
        problems.append('served total is %d bytes, over the %d-byte cap'
                        % (total, MAX_TOTAL_BYTES))
    return total, problems

def build(root=ROOT):
    files, excluded = scan(root)
    total, problems = check_sizes(root, files)
    if problems:
        for p in problems:
            print('size guard:', p, file=sys.stderr)
        sys.exit(1)
    h = hashlib.sha256()
    digests = {}
    for f in files:
        with open(os.path.join(root, f), 'rb') as served:
            digest = hashlib.sha256(served.read()).digest()
        h.update(f.encode() + b'\0')
        h.update(digest)
        digests[f] = digest.hex()
    digests['./'] = digests['index.html']
    return {'v': h.hexdigest()[:10], 'files': ['./'] + files, 'sha256': digests}, excluded, total

if __name__ == '__main__':
    data, excluded, total = build()
    for f in excluded:
        print('warning: not served (outside the build/files.py allowlist):', f,
              file=sys.stderr)
    if len(sys.argv) > 1 and sys.argv[1] == '--sizes':
        print('served size %d bytes (cap %d), largest file cap %d - ok'
              % (total, MAX_TOTAL_BYTES, MAX_FILE_BYTES))
        sys.exit(0)
    text = json.dumps(data, indent=1) + '\n'
    path = os.path.join(ROOT, 'files.json')
    if len(sys.argv) > 1 and sys.argv[1] == '--check':
        if excluded:
            print('files.json check failed:', len(excluded),
                  'file(s) outside the allowlist (see warnings above);'
                  ' serve them deliberately via build/files.py or remove them')
            sys.exit(1)
        cur = open(path).read() if os.path.exists(path) else ''
        if cur != text:
            print('files.json is out of date: run python3 build/files.py'); sys.exit(1)
        print('files.json is current, version', data['v'], '-', len(data['files']),
              'entries,', total, 'served bytes')
    else:
        open(path, 'w').write(text)
        print('files.json written, version', data['v'], '-', len(data['files']), 'entries')
