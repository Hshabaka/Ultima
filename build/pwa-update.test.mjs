import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

/* C12: repeated foreground/online events must not each fetch files.json.
   This fixture runs the real js/pwa.js (page) against the real sw.js
   (worker) with synthetic data only, and counts actual files.json
   requests reaching the worker's fetch. */

const base = 'https://local.invalid/Ultima/';
const page = readFileSync(new URL('../js/pwa.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const version = '1111111111';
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
  const h = { calls: 0, clock: 1_700_000_000_000, online: true, hidden: false };
  const fakeDate = { now: () => h.clock };

  /* Worker side: real sw.js, counting files.json fetches. */
  const workerEvents = new Map();
  runInNewContext(worker, {
    URL, Uint8Array, Response, caches, crypto: webcrypto, Date: fakeDate,
    self: {
      registration: { scope: base }, location: { origin: new URL(base).origin },
      addEventListener: (type, cb) => workerEvents.set(type, cb),
      clients: { matchAll: async () => [], claim: async () => {} }, skipWaiting: async () => {}
    },
    async fetch(input) {
      const path = (typeof input === 'string' ? input : input.url).slice(base.length) || './';
      if (path === 'files.json') {
        h.calls++;
        return new Response(JSON.stringify({ v: version, files, sha256: Object.fromEntries(files.map(f => [f, sha(`${version}:${f}`)])) }));
      }
      return new Response(`${version}:${path}`);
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
  runInNewContext(page, {
    Date: fakeDate,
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
    visibility: () => documentEvents.get('visibilitychange')()
  };
}

test('C12: initial check is immediate, bursts are throttled, next eligible check runs', async () => {
  const { h, settle, load, online, visibility } = harness();

  load();
  await settle();
  assert.equal(h.calls, 1, 'initial load check fetches files.json once, without delay');

  /* Sequential, settled events: real app switching. (Simultaneous posts
     would share one worker refresh and hide the burst.) */
  for (let i = 0; i < 10; i++) { visibility(); await settle(); online(); await settle(); }
  assert.equal(h.calls, 1, '20 rapid foreground/online events fetch nothing extra');

  h.clock += 14 * MINUTE;
  visibility(); online();
  await settle();
  assert.equal(h.calls, 1, 'still throttled inside the minimum interval');

  /* Suppressed attempts must not push the window out: 15 minutes after the
     last actual check, the next event is eligible and must run. */
  h.clock += 1 * MINUTE;
  visibility();
  await settle();
  assert.equal(h.calls, 2, 'first event after the interval checks again');

  for (let i = 0; i < 10; i++) { visibility(); await settle(); online(); await settle(); }
  assert.equal(h.calls, 2, 'burst after the second check is throttled too');

  h.clock += 15 * MINUTE;
  h.hidden = true;
  visibility();
  await settle();
  assert.equal(h.calls, 2, 'becoming hidden never checks');
  h.hidden = false;
  online();
  await settle();
  assert.equal(h.calls, 3, 'online after the interval checks again');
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
