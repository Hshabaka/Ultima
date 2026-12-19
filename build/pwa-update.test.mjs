import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

/* C12 + C10 rework: repeated foreground/online events must not each
   fetch files.json, and the full update check stays throttled for
   15 minutes — but an actual reconnect inside that window still
   triggers one bounded same-version repair (debounced, at most one
   per 30s), which restores a missing entry without installing a
   newer version or showing the update notice. This fixture runs the
   real js/pwa.js (page) against the real sw.js (worker) with
   synthetic data only, and counts actual requests reaching the
   worker's fetch. */

const base = 'https://local.invalid/Ultima/';
const page = readFileSync(new URL('../js/pwa.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const version = '1111111111';
const newerVersion = '2222222222';
const files = ['./', 'index.html', 'js/app.js'];
const sha = text => createHash('sha256').update(text).digest('hex');
const MINUTE = 60 * 1000;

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
    calls: 0, clock: 1_700_000_000_000, online: true, hidden: false,
    version, requests: [], told: [], stores,
    pointer: async () => stores.get('ult-release-pointer-v2')?.get(base + '__current-release__')?.clone().text(),
    entry: async (cacheName, path) => {
      const hit = stores.get(cacheName)?.get(path === './' ? base : base + path);
      return hit ? hit.clone().text() : null;
    }
  };
  const fakeDate = { now: () => h.clock };

  /* Worker side: real sw.js, counting files.json fetches. */
  const workerEvents = new Map();
  runInNewContext(worker, {
    URL, Uint8Array, Response, caches, crypto: webcrypto, Date: fakeDate,
    self: {
      registration: { scope: base }, location: { origin: new URL(base).origin },
      addEventListener: (type, cb) => workerEvents.set(type, cb),
      clients: {
        matchAll: async () => [{ postMessage: m => h.told.push(m) }],
        claim: async () => {}
      }, skipWaiting: async () => {}
    },
    async fetch(input) {
      const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
      h.requests.push(path);
      if (path === 'files.json') {
        h.calls++;
        return new Response(JSON.stringify({ v: h.version, files, sha256: Object.fromEntries(files.map(f => [f, sha(`${h.version}:${f}`)])) }));
      }
      return new Response(`${h.version}:${path}`);
    }
  });

  /* Page side: real js/pwa.js. Its postMessage('check') is delivered to
     the worker's message handler exactly as the browser would. */
  const pageEvents = new Map();
  const documentEvents = new Map();
  const active = {
    postMessage(data) {
      workerEvents.get('message')({ data, waitUntil: p => p.catch(() => {}) });
    }
  };
  const timers = new Map();
  let timerSeq = 0;
  runInNewContext(page, {
    Date: fakeDate,
    setTimeout: cb => { const id = ++timerSeq; timers.set(id, cb); return id; },
    clearTimeout: id => timers.delete(id),
    window: { Ultima: { el: () => ({ setAttribute() {}, append() {}, appendChild() {} }) } },
    navigator: {
      get onLine() { return h.online; },
      serviceWorker: {
        ready: Promise.resolve({ active }),
        register: async () => ({ active }),
        addEventListener() {}
      }
    },
    document: {
      get hidden() { return h.hidden; },
      addEventListener: (type, cb) => documentEvents.set(type, cb)
    },
    addEventListener: (type, cb) => pageEvents.set(type, cb),
    location: { reload() {} }
  });

  /* Let the ask -> postMessage -> worker check -> fetch chain settle. */
  async function settle() {
    let last = -1;
    for (let i = 0; i < 200 && h.calls !== last; i++) {
      last = h.calls;
      await new Promise(r => setTimeout(r, 5));
    }
  }
  return {
    h, settle,
    load: () => pageEvents.get('load')(),
    online: () => pageEvents.get('online')(),
    offline: () => pageEvents.get('offline')(),
    visibility: () => documentEvents.get('visibilitychange')(),
    /* Fire pending page timers (the reconnect-repair debounce). */
    runTimers: () => { const cbs = [...timers.values()]; timers.clear(); cbs.forEach(cb => cb()); },
    pendingTimers: () => timers.size
  };
}

test('C12: full check throttled 15m; reconnect bursts coalesce to one bounded repair', async () => {
  const { h, settle, load, online, visibility, runTimers, pendingTimers } = harness();

  load();
  await settle();
  assert.equal(h.calls, 1, 'initial load check fetches files.json once, without delay');

  /* Sequential, settled events: real app switching. Foreground events
     inside the window fetch nothing; online events only schedule the
     debounced bounded repair, coalesced into a single pending ask. */
  for (let i = 0; i < 10; i++) { visibility(); await settle(); online(); await settle(); }
  assert.equal(h.calls, 1, '20 rapid foreground/online events fetch nothing immediately');
  assert.equal(pendingTimers(), 1, 'reconnect burst coalesces to one pending repair ask');
  runTimers();
  await settle();
  assert.equal(h.calls, 2, 'exactly one bounded repair check after the burst, not one per event');
  assert.deepEqual(h.told, [], 'bounded repair never shows the update notice');

  /* Inside the repair interval, more reconnects fetch nothing. */
  for (let i = 0; i < 10; i++) { visibility(); await settle(); online(); await settle(); }
  runTimers();
  await settle();
  assert.equal(h.calls, 2, 'reconnects inside the 30s repair interval fetch nothing extra');

  h.clock += 14 * MINUTE;
  visibility();
  await settle();
  assert.equal(h.calls, 2, 'foreground event still throttled inside the full-check interval');
  online();
  runTimers();
  await settle();
  assert.equal(h.calls, 3, 'reconnect inside the window gets one bounded repair, not a full check');
  assert.deepEqual(h.told, [], 'still no update notice from repair');

  /* Suppressed attempts must not push the window out: 15 minutes after the
     last actual full check, the next event is eligible and must run. */
  h.clock += 1 * MINUTE;
  visibility();
  await settle();
  assert.equal(h.calls, 4, 'first event after the interval full-checks again');

  h.clock += 15 * MINUTE;
  h.hidden = true;
  visibility();
  await settle();
  assert.equal(h.calls, 4, 'becoming hidden never checks');
  h.hidden = false;
  online();
  await settle();
  assert.equal(h.calls, 5, 'online after the interval full-checks again, with no repair delay');
  assert.equal(pendingTimers(), 0, 'a due full check leaves no pending repair ask');
});

test('C12: an offline start does not consume the throttle window', async () => {
  const { h, settle, load, online, visibility } = harness();
  h.online = false;
  load();
  visibility();
  await settle();
  assert.equal(h.calls, 0, 'no files.json request while offline');

  h.online = true;
  online();
  await settle();
  assert.equal(h.calls, 1, 'coming online checks immediately, not 15 minutes later');
});

test('C10 rework: actual reconnect inside the window restores a missing entry, pointer same, no notice', async () => {
  const { h, settle, load, online, offline, runTimers } = harness();
  load();
  await settle();
  const pointer = await h.pointer();
  assert.ok(pointer.startsWith(`ult-release-v2-${version}-`));

  /* One ordinary entry is deleted after the first check. */
  h.stores.get(pointer).delete(base + 'js/app.js');
  assert.equal(await h.entry(pointer, 'js/app.js'), null);
  h.requests = [];
  const callsBefore = h.calls;

  /* Offline, then back online seconds later — deep inside the
     15-minute full-check window. The real page path (online event,
     debounce, repair message) must restore it. */
  h.online = false;
  offline();
  h.clock += 5 * 1000;
  h.online = true;
  online();
  await settle();
  assert.equal(h.calls, callsBefore, 'repair is debounced, not an instant burst');
  runTimers();
  await settle();
  assert.deepEqual(h.requests, ['files.json', 'js/app.js'],
    'bounded repair fetches only files.json + the missing entry');
  assert.equal(await h.entry(pointer, 'js/app.js'), `${version}:js/app.js`,
    'missing entry restored byte-identical from the same version');
  assert.equal(await h.pointer(), pointer, 'pointer never moved');
  assert.deepEqual(h.told, [], 'no update notification for a repair');
});

test('C10 rework: online flapping causes no repeated request bursts', async () => {
  const { h, settle, load, online, offline, runTimers, pendingTimers } = harness();
  load();
  await settle();
  const pointer = await h.pointer();
  h.stores.get(pointer).delete(base + 'js/app.js');
  h.requests = [];

  /* Five rapid offline/online flaps: each offline cancels the pending
     ask, so only the final stable reconnect asks, exactly once. */
  for (let i = 0; i < 5; i++) {
    h.online = false; offline();
    h.online = true; online();
  }
  assert.equal(pendingTimers(), 1, 'flapping leaves one pending repair ask');
  runTimers();
  await settle();
  assert.deepEqual(h.requests, ['files.json', 'js/app.js'], 'one bounded repair for the whole flap');
  assert.equal(await h.entry(pointer, 'js/app.js'), `${version}:js/app.js`);

  /* Another flap inside the 30s repair interval fetches nothing. */
  h.requests = [];
  for (let i = 0; i < 5; i++) {
    h.online = false; offline();
    h.online = true; online();
  }
  runTimers();
  await settle();
  assert.deepEqual(h.requests, [], 'no repeated burst inside the repair interval');

  /* After the interval, a genuine reconnect may ask once again —
     and a complete cache costs only the manifest fetch. */
  h.clock += 31 * 1000;
  h.online = false; offline();
  h.online = true; online();
  runTimers();
  await settle();
  assert.deepEqual(h.requests, ['files.json'], 'complete cache: bounded repair is manifest-only');
});

test('C10 rework: newer version inside the window is not installed by repair; full check still owns it', async () => {
  const { h, settle, load, online, offline, visibility, runTimers } = harness();
  load();
  await settle();
  const pointer = await h.pointer();

  /* A newer version appears, then the device reconnects inside the
     full-check window: bounded repair must stand down — no install,
     no pointer move, no notice, no asset downloads. */
  h.version = newerVersion;
  h.requests = [];
  h.online = false; offline();
  h.online = true; online();
  runTimers();
  await settle();
  assert.deepEqual(h.requests, ['files.json'], 'repair fetched only the manifest before standing down');
  assert.equal(await h.pointer(), pointer, 'repair did not install the newer version');
  assert.deepEqual(h.told, [], 'repair posted no update notice');

  /* The full check, once its 15 minutes are up, installs and tells. */
  h.clock += 15 * MINUTE;
  visibility();
  await settle();
  const updated = await h.pointer();
  assert.ok(updated.startsWith(`ult-release-v2-${newerVersion}-`), 'full check installed the newer version');
  assert.equal(h.told.length, 1);
  assert.equal(h.told[0].type, 'update-ready');
  assert.equal(h.told[0].v, newerVersion);
});
