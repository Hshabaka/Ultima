import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

/* C07: the precache list must not download/store duplicates or dead weight:
   the worker itself (the browser stores it), documentation such as
   js/vendor/VENDOR.md, or the app shell twice ('./' and 'index.html').
   This runs the real generator (build/release_manifest.py, in memory only — the
   committed files.json is regenerated at merge/publish) and the real
   sw.js against the generated list, serving the repo's own app files.
   No user data or accounts are involved. */

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(execFileSync('python3', ['-c', `
import importlib.util, json, sys
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('files', 'build/release_manifest.py')
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
print(json.dumps(mod.build()))
`], { cwd: root, encoding: 'utf8' }));
const worker = readFileSync(new URL('sw.js', root), 'utf8');
const base = 'https://local.invalid/Ultima/';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('C07: generated precache list has no worker, docs, or shell duplicate', () => {
  const { files, pdf, sha256 } = manifest;
  assert.equal(new Set(files).size, files.length, 'no duplicate entries');
  assert.ok(files.includes('./'), 'app shell listed once as ./');
  assert.ok(!files.includes('index.html'), 'index.html is not listed again');
  assert.ok(!files.includes('sw.js'), 'the worker itself is not precached');
  assert.ok(!files.includes('js/vendor/VENDOR.md'), 'developer notes are not precached');
  for (const name of ['LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_PDFJS_JBIG2', 'LICENSE_PDFJS_OPENJPEG']) {
    assert.ok(files.includes('js/vendor/wasm/' + name), 'keep the notice with its decoder offline');
  }
  assert.equal(pdf.length, 6, 'only the PDF renderer assets load on demand');
  assert.ok(pdf.every(path => !files.includes(path)), 'PDF renderer assets are not in the startup list');
  assert.deepEqual(Object.keys(sha256).sort(), [...files, ...pdf].sort(), 'a digest for each core or on-demand file');
  assert.equal(sha256['./'], sha(readFileSync(new URL('index.html', root))), './ digest is the shell document');
});

test('C07: fresh install fetches each entry once, then root and index.html open offline', async () => {
  const stores = new Map();
  const caches = {
    async keys() { return [...stores.keys()]; },
    async has(name) { return stores.has(name); },
    async delete(name) { return stores.delete(name); },
    async match(request, { cacheName, ignoreSearch } = {}) {
      const entries = stores.get(cacheName);
      const key = request.url || request;
      if (!entries || !ignoreSearch) return entries?.get(key)?.clone();
      const href = new URL(key); href.search = '';
      for (const [k, response] of entries) {
        const target = new URL(k); target.search = '';
        if (target.href === href.href) return response.clone();
      }
    },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const map = stores.get(name);
      return { async match(k) { return map.get(k.url || k)?.clone(); }, async put(k, v) { map.set(k, v.clone()); } };
    }
  };
  const state = { network: true, requests: [] };
  function emit() {
    const events = new Map();
    runInNewContext(worker, {
      URL, Uint8Array, Response, caches, crypto: webcrypto,
      self: {
        registration: { scope: base }, location: { origin: new URL(base).origin },
        addEventListener: (type, cb) => events.set(type, cb),
        clients: { matchAll: async () => [], claim: async () => {} }, skipWaiting: async () => {}
      },
      async fetch(input) {
        if (!state.network) throw Error('Offline');
        const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
        state.requests.push(path);
        if (path === 'files.json') return new Response(JSON.stringify(manifest));
        return new Response(readFileSync(new URL(path === './' ? 'index.html' : path, root)));
      }
    });
    return {
      install: () => new Promise((resolve, reject) =>
        events.get('install')({ waitUntil: p => p.then(resolve, reject) })),
      request: (path, mode) => new Promise((resolve, reject) =>
        events.get('fetch')({ request: { method: 'GET', url: base + path, mode }, respondWith: p => p.then(resolve, reject) }))
    };
  }

  await emit().install();
  assert.deepEqual([...state.requests].sort(), ['files.json', ...manifest.files].sort(),
    'fresh install requests files.json plus each precache entry exactly once');
  const release = [...stores.keys()].find(k => k.startsWith('ult-release-v2-'));
  assert.ok(release, 'a release cache was committed');
  assert.equal(stores.get(release).size, manifest.files.length, 'one stored response per entry');

  /* Controlled offline reload after a worker restart. */
  state.network = false;
  const restarted = emit();
  const shell = readFileSync(new URL('index.html', root), 'utf8');
  assert.equal(await (await restarted.request('', 'navigate')).text(), shell, 'root opens offline');
  assert.equal(await (await restarted.request('index.html', 'navigate')).text(), shell,
    'index.html opens offline from the single ./ entry');
  assert.equal(await (await restarted.request('js/workspace-ui-bundle.js')).text(),
    readFileSync(new URL('js/workspace-ui-bundle.js', root), 'utf8'), 'app code opens offline');
});

test('C07: a worker-only edit changes the release version without adding it to the cache', () => {
  const states = JSON.parse(execFileSync('python3', ['-c', `
import importlib.util, json, pathlib, sys, tempfile
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('files', 'build/release_manifest.py')
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
with tempfile.TemporaryDirectory() as path:
    mod.ROOT = path
    root = pathlib.Path(path)
    (root / 'build').mkdir()
    (root / 'js').mkdir()
    (root / 'js' / 'graph.js').write_text('// synthetic graph')
    (root / 'js' / 'graph-model.js').write_text('// synthetic graph model')
    (root / 'js' / 'tasks-model.js').write_text('// synthetic tasks model')
    (root / 'js' / 'tagpage.js').write_text('// synthetic tag page')
    (root / 'js' / 'backup.js').write_text('// synthetic backup')
    (root / 'js' / 'zip.js').write_text('// synthetic ZIP')
    (root / 'js' / 'cloud-picker.js').write_text('// synthetic cloud picker')
    (root / 'build' / 'published-files.json').write_text('{"cache": ["js/graph.js", "js/tagpage.js"]}')
    (root / 'index.html').write_text('<script src="js/registry.js" data-graph-integrity="" data-graph-model-integrity="" data-tasks-model-integrity="" data-tagpage-integrity="" data-backup-integrity="" data-zip-integrity="" data-cloud-picker-integrity=""></script>')
    mod.pinned_shell(write=True)
    (root / 'sw.js').write_text('// synthetic worker 1')
    first = mod.build()
    (root / 'sw.js').write_text('// synthetic worker 2')
    print(json.dumps([first, mod.build()]))
`], { cwd: root, encoding: 'utf8' }));
  assert.notEqual(states[0].v, states[1].v);
  assert.deepEqual(states[0].files, ['./', 'js/graph.js', 'js/tagpage.js']);
  assert.deepEqual(states[1].sha256, states[0].sha256);
});

test('C06: Graph and tag page changes update their pins, and stale shells are refused', () => {
  const states = JSON.parse(execFileSync('python3', ['-c', `
import importlib.util, json, pathlib, sys, tempfile
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('files', 'build/release_manifest.py')
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
with tempfile.TemporaryDirectory() as path:
    mod.ROOT = path
    root = pathlib.Path(path)
    (root / 'build').mkdir()
    (root / 'js').mkdir()
    graph = root / 'js' / 'graph.js'
    graph.write_text('// synthetic graph v1')
    (root / 'js' / 'graph-model.js').write_text('// synthetic graph model')
    (root / 'js' / 'tasks-model.js').write_text('// synthetic tasks model')
    (root / 'js' / 'tagpage.js').write_text('// synthetic tag page')
    (root / 'js' / 'backup.js').write_text('// synthetic backup')
    (root / 'js' / 'zip.js').write_text('// synthetic ZIP')
    (root / 'js' / 'cloud-picker.js').write_text('// synthetic cloud picker')
    (root / 'build' / 'published-files.json').write_text('{"cache": ["js/graph.js", "js/tagpage.js"]}')
    (root / 'index.html').write_text('<script src="js/registry.js" data-graph-integrity="" data-graph-model-integrity="" data-tasks-model-integrity="" data-tagpage-integrity="" data-backup-integrity="" data-zip-integrity="" data-cloud-picker-integrity=""></script>')
    (root / 'sw.js').write_text('// synthetic worker')
    mod.pinned_shell(write=True)
    first = mod.build()
    graph.write_text('// synthetic graph v2')
    error = None
    try:
        mod.build()
    except ValueError as exc:
        error = str(exc)
    mod.pinned_shell(write=True)
    second = mod.build()
    model = root / 'js' / 'graph-model.js'
    model.write_text('// synthetic graph model v2')
    model_error = None
    try:
        mod.build()
    except ValueError as exc:
        model_error = str(exc)
    mod.pinned_shell(write=True)
    third = mod.build()
    (root / 'js' / 'tagpage.js').write_text('// synthetic tag page v2')
    tag_error = None
    try:
        mod.build()
    except ValueError as exc:
        tag_error = str(exc)
    mod.pinned_shell(write=True)
    print(json.dumps([error, first, second, tag_error, mod.build(), model_error, third]))
`], { cwd: root, encoding: 'utf8' }));
  assert.match(states[0], /Graph version pin is stale/);
  assert.notEqual(states[1].v, states[2].v);
  assert.notEqual(states[1].sha256['./'], states[2].sha256['./']);
  assert.notEqual(states[1].sha256['js/graph.js'], states[2].sha256['js/graph.js']);
  assert.match(states[3], /Tag page version pin is stale/);
  assert.match(states[5], /Graph model version pin is stale/);
  assert.notEqual(states[2].sha256['./'], states[6].sha256['./']);
  assert.notEqual(states[2].v, states[4].v);
  assert.notEqual(states[2].sha256['./'], states[4].sha256['./']);
  assert.notEqual(states[2].sha256['js/tagpage.js'], states[4].sha256['js/tagpage.js']);
  assert.equal(states[2].sha256['js/graph.js'], states[4].sha256['js/graph.js']);
});
