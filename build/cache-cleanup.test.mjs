import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

/* C09: deterministic cleanup after a successful install. Keep the new
   current release plus exactly one immediate rollback target (the
   previous release, or — during migration, before any v2 pointer
   exists — the one complete legacy cache current() would serve).
   Delete superseded releases, orphan staging caches and excess legacy
   caches, so repeated publishes cannot accumulate caches. Unrelated
   caches (e.g. dismiss-v1) are never touched, a staging cache newer
   than this install (possibly still being populated by another
   worker) survives this round and is removed by a later publish if
   orphaned, and a failed update cleans up nothing.
   C09 rework (multi-worker): a still-loading install claims its
   staging cache with a heartbeat, so another worker's cleanup never
   deletes it however old it is; only a stopped heartbeat is orphaned.
   Pointer commit + cleanup are coordinated across workers (Web Locks
   where available, plus a pointer re-check inside), so an older
   install finishing late cannot replace a confirmed current pointer.
   C09 rework #2 (upgrade): the live pre-claim worker holds no claim
   and writes the pointer unconditionally, so a staging cache this
   worker cannot classify (never a known committed release, no live
   or stale claim) may be that old worker still loading. Such caches
   are preserved for a 24h grace from first sight (ledger in the
   pointer cache) and only then deleted if still unclassified; known
   superseded releases and stopped-heartbeat staging still go at
   once. The real-browser versions of these scenarios are
   build/cache-cleanup.playwright.mjs. Synthetic contents only; no
   user data or accounts. */

const base = 'https://local.invalid/Ultima/';
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const files = ['./', 'css/app.css', 'js/app.js'];
const sha = text => createHash('sha256').update(text).digest('hex');
const contentsFor = v => Object.fromEntries(files.map(f => [f, `${v}:${f}`]));

/* Faithful miniature of the live pre-C09 worker's relevant behaviour:
   no install claim, no commit lock/re-check, pointer written
   unconditionally once loading finishes, and its only cleanup deletes
   release caches older than a day (never the previous release). */
const oldWorker = `
'use strict';
var PREFIX = 'ult-release-v2-', META = 'ult-release-pointer-v2';
function url(p) { return new URL(p, self.registration.scope).href; }
async function refreshOnce() {
  var list = await (await fetch(url('files.json'), { cache: 'no-store' })).json();
  var pointer = await caches.open(META), key = url('__current-release__');
  var previous = await pointer.match(key), previousName = previous && await previous.text();
  if (previousName && previousName.startsWith(PREFIX + list.v + '-') && await caches.has(previousName)) return;
  var old = await caches.keys();
  var name = PREFIX + list.v + '-' + Date.now() + '-' + crypto.randomUUID();
  var cache = await caches.open(name);
  try {
    await Promise.all(list.files.map(async function (f) {
      var r = await fetch(url(f), { cache: 'reload' });
      if (!r.ok) throw new Error(f + ' ' + r.status);
      await cache.put(url(f), r);
    }));
    await pointer.put(key, new Response(name));
  } catch (e) { await caches.delete(name); throw e; }
  var older = old.filter(function (k) {
    var timestamp = k.startsWith(PREFIX) && Number(k.split('-')[4]);
    return k !== previousName && timestamp && Date.now() - timestamp > 86400000;
  });
  await Promise.allSettled(older.map(function (k) { return caches.delete(k); }));
}
self.addEventListener('message', function (e) {
  if (e.data === 'check') e.waitUntil(refreshOnce().catch(function () {}));
});
`;

function harness({ noLocks = false } = {}) {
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
  /* Shared cross-worker lock, as navigator.locks behaves in a browser. */
  let lockTail = Promise.resolve();
  const locks = {
    request(name, cb) {
      const run = lockTail.then(cb, cb);
      lockTail = run.then(() => {}, () => {});
      return run;
    }
  };
  const h = {
    version: '1111111111', network: true, failPath: null, now: 1700000000000,
    gate: null, stores, caches,
    claims: () => [...stores.keys()].filter(k => k.startsWith('ult-installing-')).sort(),
    pointer: async () => stores.get('ult-release-pointer-v2')?.get(base + '__current-release__')?.clone().text(),
    releases: () => [...stores.keys()].filter(k => k.startsWith('ult-release-v2-')).sort(),
    legacy: () => [...stores.keys()].filter(k => /^ultima-[a-f0-9]{10}$/.test(k)).sort(),
    seed(name, entries) {
      stores.set(name, new Map(Object.entries(entries).map(([p, text]) =>
        [p === './' ? base : base + p, new Response(text)])));
    }
  };
  class FakeDate extends Date { static now() { return h.now; } }
  function emit(ref, source = worker) {
    const events = new Map();
    const version = () => (ref ? ref.v : h.version);
    runInNewContext(source, {
      URL, Uint8Array, Response, caches, crypto: webcrypto, Date: FakeDate,
      self: {
        registration: { scope: base }, location: { origin: new URL(base).origin },
        navigator: noLocks ? {} : { locks },
        addEventListener: (type, cb) => events.set(type, cb),
        clients: { matchAll: async () => [], claim: async () => {} }, skipWaiting: async () => {}
      },
      async fetch(input) {
        if (!h.network) throw Error('Offline');
        const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
        if (path === h.failPath) return new Response('boom', { status: 500 });
        if (h.gate && path === h.gate.path && version() === h.gate.version) {
          h.gate.hit = true;
          await h.gate.promise;
        }
        if (path === 'files.json') {
          return new Response(JSON.stringify({
            v: version(), files,
            sha256: Object.fromEntries(files.map(f => [f, sha(contentsFor(version())[f])]))
          }));
        }
        return new Response(contentsFor(version())[path]);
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
  h.publish = async (w, version) => {
    h.version = version;
    h.now += 60000;
    await w.check();
    return h.pointer();
  };
  return h;
}

test('C09: repeated publishes keep only current + immediate rollback, no accumulation', async () => {
  const h = harness(), w = h.emit();
  h.seed('dismiss-v1', { '__dismiss/x': '1' });
  h.seed('some-other-cache', { './': 'not ours' });
  /* Orphan staging + a superseded release from before this worker. */
  h.seed('ult-release-v2-9999999999-' + (h.now - 5000) + '-orphan', { './': 'partial' });
  h.seed('ult-release-v2-8888888888-' + (h.now - 9000) + '-superseded', contentsFor('8888888888'));

  /* The seeded orphan/superseded caches are unclassified (never known
     committed, no claim): either could be a pre-claim worker still
     loading, so both get the 24h first-sight grace. Every release
     this worker itself committed and later superseded is known and
     is deleted at once, so publishes do not accumulate. */
  const unclassified = h.releases();
  const versions = ['1111111111', '2222222222', '3333333333', '4444444444', '5555555555', '6666666666'];
  let previous = null;
  for (const v of versions) {
    const current = await h.publish(w, v);
    assert.ok(current.startsWith('ult-release-v2-' + v + '-'), 'pointer at ' + v);
    const expected = [...unclassified, ...(previous ? [previous] : []), current].sort();
    assert.deepEqual(h.releases(), expected,
      `after publishing ${v}: current + rollback + graced unclassified only`);
    assert.deepEqual(h.legacy(), []);
    previous = current;
  }

  /* Same-version re-check must not delete the rollback target. */
  await w.check();
  assert.equal(h.releases().length, 4, 'rollback + graced unclassified survive a same-version re-check');

  /* Once the grace expires, the next publish deletes the still
     unclassified caches; back to exactly current + rollback. */
  h.now += 24 * 3600000;
  const current = await h.publish(w, '7777777777');
  assert.deepEqual(h.releases(), [previous, current].sort(),
    'unclassified caches deleted after the 24h grace');
  previous = current;

  /* Unrelated caches are never cleanup targets. */
  assert.ok(h.stores.has('dismiss-v1'), 'dismiss-v1 untouched');
  assert.ok(h.stores.has('some-other-cache'), 'unknown cache untouched');
  assert.ok(h.stores.has('ult-release-pointer-v2'), 'pointer cache kept');

  /* Latest serves offline after a worker restart; rollback holds the
     previous version's bytes. */
  h.network = false;
  const restarted = h.emit();
  assert.equal(await (await restarted.request('js/app.js')).text(), '7777777777:js/app.js');
  const rollback = h.releases().find(k => k.includes('-6666666666-'));
  assert.equal(await h.stores.get(rollback).get(base + 'js/app.js').clone().text(), '6666666666:js/app.js');
});

test('C09: staging newer than this install survives, then the unclassified grace, then removal', async () => {
  const h = harness(), w = h.emit();
  await h.publish(w, '1111111111');
  const inflight = 'ult-release-v2-7777777777-' + (h.now + 90000) + '-inflight';
  h.seed(inflight, { './': 'partial' });

  await h.publish(w, '2222222222');
  assert.ok(h.stores.has(inflight),
    'newer staging (possibly another worker still populating) is not deleted mid-flight');
  assert.equal(h.releases().length, 3, 'current + rollback + in-flight staging only');

  /* Once time passes it, it is unclassified (no claim): the 24h
     first-sight grace starts at this publish, so it still survives. */
  await h.publish(w, '3333333333');
  assert.ok(h.stores.has(inflight), 'unclassified staging preserved through its grace');
  assert.equal(h.releases().length, 3, 'current + rollback + graced staging only');

  h.now += 24 * 3600000;
  await h.publish(w, '4444444444');
  assert.equal(h.stores.has(inflight), false, 'orphaned staging removed after the grace');
  assert.equal(h.releases().length, 2, 'back to current + rollback');
});

test('C09: migration keeps one complete legacy rollback, excess legacy deleted, then legacy fully retired', async () => {
  const h = harness(), w = h.emit();
  const complete = { './': 'old shell', 'index.html': 'old shell', 'js/app.js': 'old app' };
  h.seed('ultima-aaaaaaaaaa', complete);
  h.seed('ultima-bbbbbbbbbb', complete);
  h.seed('ultima-cccccccccc', { './': 'incomplete' });

  await h.publish(w, '1111111111');
  assert.deepEqual(h.legacy(), ['ultima-bbbbbbbbbb'],
    'exactly the complete legacy cache current() would serve is kept as rollback');
  assert.equal(h.releases().length, 1, 'only the new current release');

  await h.publish(w, '2222222222');
  assert.deepEqual(h.legacy(), [], 'legacy retired once a v2 rollback target exists');
  assert.equal(h.releases().length, 2, 'current + v2 rollback');
});

test('C09: failed update cleans up nothing; the successful retry does', async () => {
  const h = harness(), w = h.emit();
  const first = await h.publish(w, '1111111111');
  const orphan = 'ult-release-v2-9999999999-' + (h.now - 5000) + '-orphan';
  h.seed(orphan, { './': 'partial' });
  h.seed('ultima-dddddddddd', { './': 'old', 'index.html': 'old', 'js/app.js': 'old' });

  h.failPath = 'js/app.js';
  await h.publish(w, '2222222222');
  assert.equal(await h.pointer(), first, 'pointer did not advance on failure');
  assert.ok(h.stores.has(orphan), 'no cleanup after a failed install');
  assert.deepEqual(h.legacy(), ['ultima-dddddddddd'], 'legacy untouched after a failed install');

  h.failPath = null;
  const second = await h.publish(w, '2222222222');
  assert.ok(second.startsWith('ult-release-v2-2222222222-'));
  assert.ok(h.stores.has(orphan),
    'unclassified orphan preserved through its grace after the successful retry');
  assert.deepEqual(h.legacy(), [], 'legacy removed after the successful retry');
  assert.deepEqual(h.releases(), [first, second, orphan].sort(),
    'current + rollback + graced unclassified only');

  h.now += 24 * 3600000;
  const third = await h.publish(w, '3333333333');
  assert.equal(h.stores.has(orphan), false, 'orphan removed once its grace expires');
  assert.deepEqual(h.releases(), [second, third].sort(), 'back to current + rollback');
});

test('C09 rework: older install still loading survives newer cleanup and cannot replace its pointer', async () => {
  const h = harness();
  const oldRef = { v: '1111111111' }, newRef = { v: '3333333333' };
  const oldWorker = h.emit(oldRef), newWorker = h.emit(newRef);

  h.now += 60000;
  await oldWorker.check();
  const v1 = await h.pointer();
  assert.ok(v1.startsWith('ult-release-v2-1111111111-'));

  /* Old worker starts v2 and stalls mid-download. */
  let release;
  h.gate = { path: 'js/app.js', version: '2222222222', hit: false, promise: new Promise(r => { release = r; }) };
  oldRef.v = '2222222222';
  h.now += 60000;
  const lateFinish = oldWorker.check();
  for (let i = 0; i < 200 && !h.gate.hit; i++) await new Promise(r => setTimeout(r, 5));
  assert.ok(h.gate.hit, 'v2 install is genuinely stalled');
  const v2Staging = h.releases().find(k => k.includes('-2222222222-'));
  assert.ok(v2Staging, 'v2 staging cache exists');
  assert.deepEqual(h.claims(), ['ult-installing-' + v2Staging], 'still-loading v2 holds an install claim');

  /* New worker installs v3 to completion; its cleanup must spare the
     claimed v2 staging cache even though it started earlier. */
  h.now += 60000;
  await newWorker.check();
  const v3 = await h.pointer();
  assert.ok(v3.startsWith('ult-release-v2-3333333333-'), 'pointer confirmed at v3');
  assert.ok(h.stores.has(v2Staging), 'v3 cleanup did not delete still-loading v2 staging');
  assert.ok(h.stores.has(v1), 'v1 rollback kept');

  /* The older install finishes late: it stands down, removes its own
     staging + claim, and the confirmed v3 pointer does not move. */
  release();
  await lateFinish;
  assert.equal(await h.pointer(), v3, 'late v2 finish did not replace confirmed v3 pointer');
  assert.ok(h.stores.has(v3), 'pointer target cache exists');
  assert.deepEqual(h.releases(), [v1, v3].sort(), 'exactly current v3 + rollback v1 remain');
  assert.deepEqual(h.claims(), [], 'no install claims left behind');
});

test('C09 rework: live claim protects an old staging cache; stopped heartbeat is orphaned and pruned', async () => {
  const h = harness(), w = h.emit();
  const loading = 'ult-release-v2-7777777777-' + (h.now - 3600000) + '-loading';
  h.seed(loading, { './': 'partial' });
  h.seed('ult-installing-' + loading, { '__installing__': String(h.now) });
  const orphan = 'ult-release-v2-8888888888-' + (h.now - 3600000) + '-orphan';
  h.seed(orphan, { './': 'partial' });
  h.seed('ult-installing-' + orphan, { '__installing__': String(h.now - 3600000) });

  await h.publish(w, '1111111111');
  assert.ok(h.stores.has(loading), 'claimed staging survives cleanup however old it is');
  assert.ok(h.stores.has('ult-installing-' + loading), 'live claim kept');
  assert.equal(h.stores.has(orphan), false, 'stopped-heartbeat staging is orphaned and deleted');
  assert.equal(h.stores.has('ult-installing-' + orphan), false, 'stale claim pruned with it');

  /* Once that heartbeat also stops, a later publish removes it. */
  h.now += 10 * 60000;
  await h.publish(w, '2222222222');
  assert.equal(h.stores.has(loading), false, 'formerly loading staging removed after heartbeat stopped');
  assert.deepEqual(h.claims(), [], 'no install claims left behind');
  assert.equal(h.releases().length, 2, 'current + rollback only');
});

test('C09 rework #2: upgrade from live pre-claim worker never leaves a dangling pointer', async () => {
  const h = harness();
  const oldRef = { v: '1111111111' }, newRef = { v: '3333333333' };
  const oldWorkerInstance = h.emit(oldRef, oldWorker);
  const newWorkerInstance = h.emit(newRef);

  h.now += 60000;
  await oldWorkerInstance.check();
  const v1 = await h.pointer();
  assert.ok(v1.startsWith('ult-release-v2-1111111111-'), 'old worker confirmed v1');
  assert.deepEqual(h.claims(), [], 'pre-claim worker holds no claim');

  /* Old worker starts v2 and stalls mid-download, holding no claim. */
  let release;
  h.gate = { path: 'js/app.js', version: '2222222222', hit: false, promise: new Promise(r => { release = r; }) };
  oldRef.v = '2222222222';
  h.now += 60000;
  const lateFinish = oldWorkerInstance.check();
  for (let i = 0; i < 200 && !h.gate.hit; i++) await new Promise(r => setTimeout(r, 5));
  assert.ok(h.gate.hit, 'old v2 install is genuinely stalled');
  const v2Staging = h.releases().find(k => k.includes('-2222222222-'));
  assert.ok(v2Staging, 'old v2 staging cache exists');
  assert.deepEqual(h.claims(), [], 'old v2 staging is unclassified: no claim at all');

  /* The upgraded worker installs v3 to completion. Its cleanup must
     preserve the unclassified v2 staging cache: it cannot tell it
     apart from the old worker still loading. */
  h.now += 60000;
  await newWorkerInstance.check();
  const v3 = await h.pointer();
  assert.ok(v3.startsWith('ult-release-v2-3333333333-'), 'pointer confirmed at v3');
  assert.ok(h.stores.has(v2Staging), 'v3 cleanup preserved unclassified old-worker v2 staging');
  assert.ok(h.stores.has(v1), 'v1 rollback kept');

  /* Old worker finishes late and writes the pointer unconditionally.
     The pointer may move back to v2, but it must name a cache that
     exists and is complete — never a deleted staging cache. */
  release();
  await lateFinish;
  assert.equal(await h.pointer(), v2Staging, 'old worker pointer write landed on its staging cache');
  assert.ok(h.stores.has(await h.pointer()), 'pointer target cache exists (not dangling)');
  assert.equal(await h.stores.get(v2Staging).get(base + 'js/app.js').clone().text(),
    '2222222222:js/app.js', 'v2 cache is complete');

  /* Next check reconverges to the newest manifest: fresh v3 current,
     v2 becomes the rollback, known v1/old v3 are deleted at once. */
  h.now += 60000;
  await newWorkerInstance.check();
  const reconverged = await h.pointer();
  assert.ok(reconverged.startsWith('ult-release-v2-3333333333-'), 'reconverged to v3');
  assert.notEqual(reconverged, v3, 'reconverged v3 is a fresh complete cache');
  assert.ok(h.stores.has(reconverged), 'reconverged pointer target exists');
  assert.deepEqual(h.releases(), [v2Staging, reconverged].sort(),
    'exactly current v3 + rollback v2 remain');
  assert.deepEqual(h.claims(), [], 'no install claims left behind');
});

test('C09 fallback: without either coordinator, complete offline releases still update and nothing is retired', async () => {
  const h=harness({ noLocks:true }), w=h.emit();
  h.seed('dismiss-v1',{'__dismiss/x':'unrelated'});
  const legacy='ultima-7777777777';
  h.seed(legacy,{'./':'legacy root', 'index.html':'legacy index', 'js/app.js':'legacy app'});
  const unclassified='ult-release-v2-8888888888-'+(h.now-48*3600000)+'-aging';
  h.seed(unclassified,{'./':'unclassified'});
  const v1=await h.publish(w,'1111111111');
  const v2=await h.publish(w,'2222222222');
  const v3=await h.publish(w,'3333333333');
  assert.ok(h.stores.has(v1)&&h.stores.has(v2)&&h.stores.has(v3));
  assert.ok(h.stores.has(legacy)&&h.stores.has(unclassified)&&h.stores.has('dismiss-v1'));
  assert.deepEqual(h.claims(),[]);
  assert.equal((await h.stores.get('ult-release-pointer-v2').get(base+'__cleanup-ledger__')),undefined);
  h.network=false;
  assert.equal(await (await w.request('js/app.js','same-origin')).text(),contentsFor('3333333333')['js/app.js']);
});
