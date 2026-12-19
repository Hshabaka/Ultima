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
   orphaned, and a failed update cleans up nothing. Synthetic
   contents only; no user data or accounts. */

const base = 'https://local.invalid/Ultima/';
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const files = ['./', 'css/app.css', 'js/app.js'];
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
      return { async match(k) { return map.get(k.url || k)?.clone(); }, async put(k, v) { map.set(k, v.clone()); } };
    }
  };
  const h = {
    version: '1111111111', network: true, failPath: null, now: 1700000000000,
    stores, caches,
    pointer: async () => stores.get('ult-release-pointer-v2')?.get(base + '__current-release__')?.clone().text(),
    releases: () => [...stores.keys()].filter(k => k.startsWith('ult-release-v2-')).sort(),
    legacy: () => [...stores.keys()].filter(k => /^ultima-[a-f0-9]{10}$/.test(k)).sort(),
    seed(name, entries) {
      stores.set(name, new Map(Object.entries(entries).map(([p, text]) =>
        [p === './' ? base : base + p, new Response(text)])));
    }
  };
  class FakeDate extends Date { static now() { return h.now; } }
  function emit() {
    const events = new Map();
    runInNewContext(worker, {
      URL, Uint8Array, Response, caches, crypto: webcrypto, Date: FakeDate,
      self: {
        registration: { scope: base }, location: { origin: new URL(base).origin },
        addEventListener: (type, cb) => events.set(type, cb),
        clients: { matchAll: async () => [], claim: async () => {} }, skipWaiting: async () => {}
      },
      async fetch(input) {
        if (!h.network) throw Error('Offline');
        const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
        if (path === h.failPath) return new Response('boom', { status: 500 });
        if (path === 'files.json') {
          return new Response(JSON.stringify({
            v: h.version, files,
            sha256: Object.fromEntries(files.map(f => [f, sha(contentsFor(h.version)[f])]))
          }));
        }
        return new Response(contentsFor(h.version)[path]);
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

  const versions = ['1111111111', '2222222222', '3333333333', '4444444444', '5555555555', '6666666666'];
  let previous = null;
  for (const v of versions) {
    const current = await h.publish(w, v);
    assert.ok(current.startsWith('ult-release-v2-' + v + '-'), 'pointer at ' + v);
    const expected = previous ? [previous, current].sort() : [current];
    assert.deepEqual(h.releases(), expected,
      `after publishing ${v}: exactly current + rollback (orphan/superseded gone)`);
    assert.deepEqual(h.legacy(), []);
    previous = current;
  }

  /* Same-version re-check must not delete the rollback target. */
  await w.check();
  assert.equal(h.releases().length, 2, 'rollback survives a same-version re-check');

  /* Unrelated caches are never cleanup targets. */
  assert.ok(h.stores.has('dismiss-v1'), 'dismiss-v1 untouched');
  assert.ok(h.stores.has('some-other-cache'), 'unknown cache untouched');
  assert.ok(h.stores.has('ult-release-pointer-v2'), 'pointer cache kept');

  /* Latest serves offline after a worker restart; rollback holds the
     previous version's bytes. */
  h.network = false;
  const restarted = h.emit();
  assert.equal(await (await restarted.request('js/app.js')).text(), '6666666666:js/app.js');
  const rollback = h.releases().find(k => k.includes('-5555555555-'));
  assert.equal(await h.stores.get(rollback).get(base + 'js/app.js').clone().text(), '5555555555:js/app.js');
});

test('C09: staging newer than this install survives one round, later publish removes it if orphaned', async () => {
  const h = harness(), w = h.emit();
  await h.publish(w, '1111111111');
  const inflight = 'ult-release-v2-7777777777-' + (h.now + 90000) + '-inflight';
  h.seed(inflight, { './': 'partial' });

  await h.publish(w, '2222222222');
  assert.ok(h.stores.has(inflight),
    'newer staging (possibly another worker still populating) is not deleted mid-flight');
  assert.equal(h.releases().length, 3, 'current + rollback + in-flight staging only');

  /* Once time passes it and another publish succeeds, the orphan goes. */
  await h.publish(w, '3333333333');
  assert.equal(h.stores.has(inflight), false, 'orphaned staging removed by the next publish');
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
  await h.publish(w, '2222222222');
  assert.ok((await h.pointer()).startsWith('ult-release-v2-2222222222-'));
  assert.equal(h.stores.has(orphan), false, 'orphan removed after the successful retry');
  assert.deepEqual(h.legacy(), [], 'legacy removed after the successful retry');
  assert.deepEqual(h.releases(), [first, await h.pointer()].sort(), 'current + rollback only');
});
