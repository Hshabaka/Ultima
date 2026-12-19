import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

/* C10: same-version offline cache completeness. If an entry of the
   confirmed current release is missing (or its bytes no longer match
   the manifest SHA-256), the next online check restores exactly that
   entry from the same version, hash-verified before it is stored.
   Repair is all-or-nothing and never moves the pointer: every needed
   file is downloaded and verified first, then stored under the same
   cross-worker commit lock after re-checking the pointer, so a failed
   or wrong-bytes fetch leaves the existing caches (current entries and
   the complete rollback) exactly as they were, with no partial switch
   and no staging cache left behind. A still-loading install's staging
   cache and claim are untouched. Synthetic contents only. */

const base = 'https://local.invalid/Ultima/';
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const files = ['./', 'css/app.css', 'js/app.js', 'js/extra.js'];
const sha = text => createHash('sha256').update(text).digest('hex');
const contentsFor = v => Object.fromEntries(files.map(f => [f, `${v}:${f}`]));

function harness() {
  const stores = new Map();
  const caches = {
    async keys() { return [...stores.keys()]; },
    async has(name) { return stores.has(name); },
    async delete(name) { return stores.delete(name); },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const map = stores.get(name);
      return {
        async match(k) { return map.get(k.url || k)?.clone(); },
        async put(k, v) { map.set(k, v.clone()); },
        async delete(k) { return map.delete(k.url || k); }
      };
    }
  };
  let lockTail = Promise.resolve();
  const locks = {
    request(name, cb) {
      const run = lockTail.then(cb, cb);
      lockTail = run.then(() => {}, () => {});
      return run;
    }
  };
  const h = {
    version: '1111111111', contents: contentsFor('1111111111'),
    clock: 1_700_000_000_000,
    network: true, failPath: null, corruptPath: null, onFetch: null,
    requests: [], told: [], stores, caches,
    pointer: async () => stores.get('ult-release-pointer-v2')?.get(base + '__current-release__')?.clone().text(),
    releases: () => [...stores.keys()].filter(k => k.startsWith('ult-release-v2-')).sort(),
    entry: async (cacheName, path) => {
      const hit = stores.get(cacheName)?.get(path === './' ? base : base + path);
      return hit ? hit.clone().text() : null;
    }
  };
  function emit() {
    const events = new Map();
    runInNewContext(worker, {
      URL, Uint8Array, Response, caches, crypto: webcrypto,
      Date: { now: () => h.clock },
      self: {
        registration: { scope: base }, location: { origin: new URL(base).origin },
        navigator: { locks },
        addEventListener: (type, cb) => events.set(type, cb),
        clients: {
          matchAll: async () => [{ postMessage: m => h.told.push(m) }],
          claim: async () => {}
        }, skipWaiting: async () => {}
      },
      async fetch(input) {
        if (!h.network) throw Error('Offline');
        const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
        h.requests.push(path);
        if (h.onFetch) await h.onFetch(path);
        if (path === h.failPath) return new Response('boom', { status: 503 });
        if (path === 'files.json') {
          return new Response(JSON.stringify({
            v: h.version, files,
            sha256: Object.fromEntries(files.map(f => [f, sha(h.contents[f])]))
          }));
        }
        return new Response(path === h.corruptPath ? 'wrong bytes' : h.contents[path]);
      }
    });
    return {
      check: () => new Promise((resolve, reject) =>
        events.get('message')({ data: 'check', waitUntil: p => p.then(resolve, reject) })),
      repair: () => new Promise((resolve, reject) =>
        events.get('message')({ data: 'repair', waitUntil: p => p.then(resolve, reject) })),
      request: (path, mode) => new Promise((resolve, reject) =>
        events.get('fetch')({ request: { method: 'GET', url: base + path, mode }, respondWith: p => p.then(resolve, reject) }))
    };
  }
  h.emit = emit;
  /* Install v1, then v2, so v1 is the complete rollback and v2 current. */
  h.installTwo = async () => {
    const w = emit();
    await w.check();
    const rollback = await h.pointer();
    h.version = '2222222222';
    h.contents = contentsFor('2222222222');
    await w.check();
    const current = await h.pointer();
    assert.ok(rollback.startsWith('ult-release-v2-1111111111-'));
    assert.ok(current.startsWith('ult-release-v2-2222222222-'));
    h.requests = [];
    return { w, rollback, current };
  };
  return h;
}

test('C10: a missing same-version entry is restored hash-verified, then serves offline', async () => {
  const h = harness();
  const { w, rollback, current } = await h.installTwo();

  /* Before: one ordinary entry of the current version is gone, and
     offline it cannot be served even though the pointer names v2. */
  h.stores.get(current).delete(base + 'css/app.css');
  h.network = false;
  await assert.rejects(() => h.emit().request('css/app.css'), /Offline/,
    'before repair: missing entry is broken offline');
  assert.equal(await (await h.emit().request('js/app.js')).text(), '2222222222:js/app.js');

  /* Connectivity returns: the check restores only the missing entry
     from the same version; pointer and rollback do not move. */
  h.network = true;
  h.requests = [];
  await w.check();
  assert.deepEqual(h.requests, ['files.json', 'css/app.css'],
    'repair downloads only files.json + the missing entry');
  assert.equal(await h.pointer(), current, 'pointer unchanged: no switch, partial or otherwise');
  assert.deepEqual(h.releases(), [rollback, current].sort(), 'no staging cache created or left behind');
  const restored = await h.entry(current, 'css/app.css');
  assert.equal(restored, '2222222222:css/app.css');
  assert.equal(sha(restored), sha(h.contents['css/app.css']), 'restored bytes match the manifest SHA-256');

  /* After: offline again, the restored entry serves from the cache. */
  h.network = false;
  const restarted = h.emit();
  assert.equal(await (await restarted.request('css/app.css')).text(), '2222222222:css/app.css');
  assert.equal(await (await restarted.request('', 'navigate')).text(), '2222222222:./');
});

test('C10: a damaged same-version entry is replaced only by hash-verified bytes', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.stores.get(current).set(base + 'js/extra.js', new Response('corrupted'));
  h.requests = [];
  await w.check();
  assert.deepEqual(h.requests, ['files.json', 'js/extra.js']);
  assert.equal(await h.entry(current, 'js/extra.js'), '2222222222:js/extra.js');
  assert.equal(await h.pointer(), current);
});

test('C10: failed or wrong-bytes repair changes nothing; the complete rollback stays', async () => {
  const h = harness();
  const { w, rollback, current } = await h.installTwo();
  h.stores.get(current).delete(base + 'css/app.css');
  h.stores.get(current).delete(base + 'js/extra.js');

  /* Fetch failure on one of two needed files: all-or-nothing, so the
     other file is not stored either and nothing else changes. */
  h.failPath = 'js/extra.js';
  await w.check();
  assert.equal(await h.pointer(), current, 'pointer did not move on failed repair');
  assert.equal(await h.entry(current, 'css/app.css'), null, 'no partial repair was stored');
  assert.equal(await h.entry(current, 'js/extra.js'), null);
  assert.equal(await h.entry(current, 'js/app.js'), '2222222222:js/app.js', 'surviving entries untouched');
  assert.deepEqual(h.releases(), [rollback, current].sort(), 'no staging cache left behind');
  for (const f of files) {
    assert.equal(await h.entry(rollback, f), `1111111111:${f}`,
      'last complete version (rollback) still fully available');
  }

  /* Wrong bytes (hash mismatch) are never stored. */
  h.failPath = null;
  h.corruptPath = 'css/app.css';
  await w.check();
  assert.equal(await h.entry(current, 'css/app.css'), null, 'unverified bytes were not stored');
  assert.equal(await h.entry(current, 'js/extra.js'), null, 'still all-or-nothing');
  assert.equal(await h.pointer(), current);

  /* Once the network serves the real files, repair completes. */
  h.corruptPath = null;
  h.requests = [];
  await w.check();
  assert.deepEqual([...h.requests].sort(), ['css/app.css', 'files.json', 'js/extra.js']);
  assert.equal(await h.entry(current, 'css/app.css'), '2222222222:css/app.css');
  assert.equal(await h.entry(current, 'js/extra.js'), '2222222222:js/extra.js');
  assert.equal(await h.pointer(), current);
});

test('C10: repair leaves a still-loading install cache and its claim untouched', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  const staging = 'ult-release-v2-3333333333-1700000000000-still-loading';
  h.stores.set(staging, new Map([[base + 'js/app.js', new Response('partial v3')]]));
  h.stores.set('ult-installing-' + staging,
    new Map([[base + '__installing__', new Response(String(Date.now()))]]));
  h.stores.get(current).delete(base + 'css/app.css');

  await w.check();
  assert.equal(await h.entry(current, 'css/app.css'), '2222222222:css/app.css', 'repair still happened');
  assert.equal(await h.entry(staging, 'js/app.js'), 'partial v3',
    'in-progress install cache was not removed or altered');
  assert.ok(h.stores.has('ult-installing-' + staging), 'install claim was not removed');
  assert.equal(await h.pointer(), current);
});

test('C10: if another worker confirms a newer release mid-repair, repair stands down', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.stores.get(current).delete(base + 'css/app.css');
  const newer = 'ult-release-v2-3333333333-1700000000001-confirmed';
  h.stores.set(newer, new Map(files.map(f =>
    [f === './' ? base : base + f, new Response(`3333333333:${f}`)])));
  /* While the repair download is in flight, the pointer moves. */
  h.onFetch = async path => {
    if (path === 'css/app.css') {
      h.stores.get('ult-release-pointer-v2').set(base + '__current-release__', new Response(newer));
    }
  };
  await w.check();
  assert.equal(await h.pointer(), newer, 'confirmed newer release keeps the pointer');
  assert.equal(await h.entry(current, 'css/app.css'), null,
    'stale repair stored nothing after standing down');
});

test('C10: a complete same-version cache downloads only files.json', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.requests = [];
  await w.check();
  assert.deepEqual(h.requests, ['files.json']);
  assert.equal(await h.pointer(), current);
});

test('C10 rework: bounded repair ask restores same version, repeats are suppressed, no notice', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.stores.get(current).delete(base + 'css/app.css');
  h.requests = [];
  h.told = [];
  await w.repair();
  assert.deepEqual(h.requests, ['files.json', 'css/app.css'],
    'bounded repair downloads only files.json + the missing entry');
  assert.equal(await h.entry(current, 'css/app.css'), '2222222222:css/app.css');
  assert.equal(await h.pointer(), current, 'pointer unchanged');
  assert.deepEqual(h.told, [], 'repair never posts update-ready');

  /* An immediate repeat (another tab, another flap) fetches nothing:
     the worker suppresses repeat bounded attempts for 30s. */
  h.requests = [];
  await w.repair();
  assert.deepEqual(h.requests, [], 'repeat repair inside the interval is suppressed in the worker');
});

test('C10 rework: bounded repair stands down for a newer version; full check installs it', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.version = '3333333333';
  h.contents = contentsFor('3333333333');
  h.requests = [];
  h.told = [];
  await w.repair();
  assert.deepEqual(h.requests, ['files.json'], 'repair fetched only the manifest, no assets');
  assert.equal(await h.pointer(), current, 'repair did not install the newer version');
  assert.deepEqual(h.told, [], 'no update notice from repair');
  await w.check();
  assert.ok((await h.pointer()).startsWith('ult-release-v2-3333333333-'),
    'full check still installs the newer version');
  assert.equal(h.told.length, 1);
  assert.equal(h.told[0].type, 'update-ready');
  assert.equal(h.told[0].v, '3333333333');
});

test('C10 rework: a failed bounded repair records the shared throttle; retry after expiry restores', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.stores.get(current).delete(base + 'css/app.css');
  h.failPath = 'css/app.css';
  h.requests = [];
  h.told = [];
  await w.repair();
  assert.deepEqual(h.requests, ['files.json', 'css/app.css'],
    'failed attempt is exactly one manifest + one entry fetch');
  assert.equal(await h.entry(current, 'css/app.css'), null, 'failed repair stored nothing');
  assert.equal(await h.pointer(), current, 'pointer unchanged after failed repair');
  assert.deepEqual(h.told, [], 'failed repair posts no update notice');

  /* A delayed second tab asking 1.8s later must not start a second
     round, even though the network is healthy again by then: the
     failed attempt recorded the shared worker throttle. */
  h.failPath = null;
  h.clock += 1800;
  h.requests = [];
  await w.repair();
  assert.deepEqual(h.requests, [],
    'delayed ask inside the interval fetches no manifest and no entry');
  assert.equal(await h.entry(current, 'css/app.css'), null, 'suppressed ask stored nothing');
  assert.equal(await h.pointer(), current);

  /* The suppressed ask did not extend the window: once 30s have
     passed since the failed attempt started, a healthy reconnect
     retries and restores. */
  h.clock += 30 * 1000 - 1800;
  h.requests = [];
  await w.repair();
  assert.deepEqual(h.requests, ['files.json', 'css/app.css'],
    'healthy retry after throttle expiry fetches manifest + missing entry once');
  assert.equal(await h.entry(current, 'css/app.css'), '2222222222:css/app.css');
  assert.equal(await h.pointer(), current);
  assert.deepEqual(h.told, [], 'retry repair posts no update notice');
});

test('C10 rework: concurrent bounded repair asks coalesce into one attempt', async () => {
  const h = harness();
  const { w, current } = await h.installTwo();
  h.stores.get(current).delete(base + 'css/app.css');
  /* Hold the manifest fetch open so the second ask arrives while the
     first attempt is genuinely in flight. */
  let releaseManifest;
  const gate = new Promise(resolve => { releaseManifest = resolve; });
  h.onFetch = async path => { if (path === 'files.json') await gate; };
  h.requests = [];
  const first = w.repair();
  const second = w.repair();
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(h.requests, ['files.json'],
    'second ask while in flight starts no second manifest fetch');
  releaseManifest();
  await Promise.all([first, second]);
  assert.deepEqual(h.requests, ['files.json', 'css/app.css'],
    'coalesced asks share exactly one manifest + one entry fetch');
  assert.equal(await h.entry(current, 'css/app.css'), '2222222222:css/app.css');
  assert.equal(await h.pointer(), current);
});
