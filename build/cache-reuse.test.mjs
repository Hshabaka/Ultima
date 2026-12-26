import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

/* C08: a release that changes one file must download only that file plus
   files.json. Unchanged assets are copied from the previous release cache
   (after their SHA-256 is re-checked against the new manifest, so a
   missing or damaged cached entry is fetched instead of copied). The
   pointer must not advance until the new cache is complete: a failed
   update deletes its staging cache and the old release keeps serving
   offline. Synthetic contents only; no user data or accounts. */

const base = 'https://local.invalid/Ultima/';
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const files = ['./', 'css/app.css', 'js/app.js', 'js/extra.js'];
const sha = text => createHash('sha256').update(text).digest('hex');
const v1 = { './': 'shell v1', 'css/app.css': 'css v1', 'js/app.js': 'app v1', 'js/extra.js': 'extra v1' };
/* v2 changes exactly one file. */
const v2 = { ...v1, 'js/app.js': 'app v2' };

function harness() {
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
  const h = {
    version: '1111111111', contents: v1, network: true, failPath: null,
    requests: [], stores, caches,
    pointer: async () => stores.get('ult-release-pointer-v2')?.get(base + '__current-release__')?.clone().text()
  };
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
        if (!h.network) throw Error('Offline');
        const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
        h.requests.push(path);
        if (path === h.failPath) return new Response('boom', { status: 500 });
        if (path === 'files.json') {
          return new Response(JSON.stringify({
            v: h.version, files,
            sha256: Object.fromEntries(files.map(f => [f, sha(h.contents[f])]))
          }));
        }
        return new Response(h.contents[path]);
      }
    });
    return {
      check: () => new Promise((resolve, reject) =>
        events.get('message')({ data: 'check', waitUntil: p => p.then(resolve, reject) })),
      request: (path, mode) => new Promise((resolve, reject) =>
        events.get('fetch')({ request: { method: 'GET', url: base + path, mode }, respondWith: p => p.then(resolve, reject) }))
    };
  }
  h.emit = emit;
  h.releaseV2 = async () => {
    h.version = '2222222222';
    h.contents = v2;
    h.requests = [];
  };
  return h;
}

test('C08: one-file change downloads only that file + files.json, then works offline', async () => {
  const h = harness(), w = h.emit();
  await w.check();
  assert.deepEqual([...h.requests].sort(), ['files.json', ...files].sort(),
    'first install (no previous cache) downloads files.json + every entry');
  const firstPointer = await h.pointer();
  assert.ok(firstPointer.startsWith('ult-release-v2-1111111111-'));

  await h.releaseV2();
  await w.check();
  assert.deepEqual(h.requests, ['files.json', 'js/app.js'],
    'one-file change fetches only files.json and the changed file');
  const secondPointer = await h.pointer();
  assert.ok(secondPointer.startsWith('ult-release-v2-2222222222-'), 'pointer advanced to the complete new release');
  assert.ok(h.stores.has(firstPointer), 'previous release cache is kept');
  assert.equal(h.stores.get(secondPointer).size, files.length, 'new cache holds every entry');

  /* Re-checking the same release downloads nothing but files.json. */
  h.requests = [];
  await w.check();
  assert.deepEqual(h.requests, ['files.json']);

  /* Offline after the update, from a restarted worker: changed file is
     new, reused files still serve their (unchanged) contents. */
  h.network = false;
  const restarted = h.emit();
  assert.equal(await (await restarted.request('', 'navigate')).text(), 'shell v1');
  assert.equal(await (await restarted.request('js/app.js')).text(), 'app v2');
  assert.equal(await (await restarted.request('css/app.css')).text(), 'css v1');
  assert.equal(await (await restarted.request('js/extra.js')).text(), 'extra v1');
});

test('C08: failed update keeps the old pointer/cache serving; retry then succeeds reusing', async () => {
  const h = harness(), w = h.emit();
  await w.check();
  const firstPointer = await h.pointer();

  await h.releaseV2();
  h.failPath = 'js/app.js';
  await w.check();
  assert.deepEqual(h.requests, ['files.json', 'js/app.js'],
    'even the failed attempt only tried files.json + the changed file');
  assert.equal(await h.pointer(), firstPointer, 'pointer did not advance on failure');
  assert.equal([...h.stores.keys()].some(k => k.startsWith('ult-release-v2-2222222222-')), false,
    'incomplete staging cache was deleted');

  h.network = false;
  const restarted = h.emit();
  assert.equal(await (await restarted.request('js/app.js')).text(), 'app v1',
    'old release still serves offline after the failed update');
  assert.equal(await (await restarted.request('', 'navigate')).text(), 'shell v1');

  /* Retry once the network heals: still only the changed file downloads. */
  h.network = true;
  h.failPath = null;
  h.requests = [];
  await w.check();
  assert.deepEqual(h.requests, ['files.json', 'js/app.js']);
  assert.ok((await h.pointer()).startsWith('ult-release-v2-2222222222-'));
});

test('C08: at real manifest scale, one changed file out of the full list downloads 2 requests', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../files.json', import.meta.url), 'utf8'));
  const startup = manifest.files.includes('js/app.js') ? 'js/app.js' : 'js/workspace-ui-bundle.js';
  const contents = Object.fromEntries([...manifest.files, ...manifest.pdf].map(f =>
    [f, readFileSync(new URL('../' + (f === './' ? 'index.html' : f), import.meta.url))]));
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
  const state = { version: manifest.v, sha256: manifest.sha256, changed: null, requests: [], network: true };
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
        if (path === 'files.json') {
          return new Response(JSON.stringify({ v: state.version, files: manifest.files, pdf: manifest.pdf, sha256: state.sha256 }));
        }
        return new Response(path === startup && state.changed ? state.changed : contents[path]);
      }
    });
    return {
      check: () => new Promise((resolve, reject) =>
        events.get('message')({ data: 'check', waitUntil: p => p.then(resolve, reject) })),
      request: (path, mode) => new Promise((resolve, reject) =>
        events.get('fetch')({ request: { method: 'GET', url: base + path, mode }, respondWith: p => p.then(resolve, reject) }))
    };
  }

  const w = emit();
  await w.check();
  assert.equal(state.requests.length, manifest.files.length + 1, 'fresh install: files.json + every entry');

  assert.ok(manifest.pdf.every(f => !state.requests.includes(f)), 'cold startup makes no PDF asset request');
  const preparedCache = [...stores.entries()].find(([name]) => name.startsWith('ult-release-v2-'))[1];
  for (const f of manifest.pdf) preparedCache.set(base + f, new Response(contents[f]));

  state.changed = Buffer.concat([contents[startup], Buffer.from('\n/* synthetic one-file change */\n')]);
  state.sha256 = { ...manifest.sha256, [startup]: sha(state.changed) };
  state.version = 'ffffffffff';
  state.requests = [];
  await w.check();
  assert.deepEqual(state.requests, ['files.json', startup],
    `one-file release over ${manifest.files.length} entries fetches only files.json + the changed file`);

  state.network = false;
  const restarted = emit();
  assert.equal(await (await restarted.request('', 'navigate')).text(), contents['./'].toString());
  assert.ok((await (await restarted.request(startup)).text()).endsWith('/* synthetic one-file change */\n'));
  for (const file of manifest.pdf) assert.deepEqual(Buffer.from(await (await restarted.request(file)).arrayBuffer()), contents[file],
    'unchanged, previously prepared PDF bytes serve offline after an unrelated release');
});

test('C08: missing or damaged previous entries are fetched, intact ones reused', async () => {
  const h = harness(), w = h.emit();
  await w.check();
  const firstPointer = await h.pointer();
  const previous = h.stores.get(firstPointer);
  previous.delete(base + 'css/app.css');
  previous.set(base + 'js/extra.js', new Response('corrupted'));

  await h.releaseV2();
  await w.check();
  assert.deepEqual([...h.requests].sort(), ['css/app.css', 'files.json', 'js/app.js', 'js/extra.js'],
    'changed + missing + damaged download; only the intact shell is reused');
  assert.ok((await h.pointer()).startsWith('ult-release-v2-2222222222-'));

  h.network = false;
  const restarted = h.emit();
  assert.equal(await (await restarted.request('css/app.css')).text(), 'css v1');
  assert.equal(await (await restarted.request('js/extra.js')).text(), 'extra v1');
  assert.equal(await (await restarted.request('js/app.js')).text(), 'app v2');
});
