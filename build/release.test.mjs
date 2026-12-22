import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';

const base = 'https://local.invalid/Ultima/';
const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const version1 = '1111111111', version2 = '2222222222';
const files = ['./', 'index.html', 'js/app.js'];
const sha = text => createHash('sha256').update(text).digest('hex');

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
  const h = { version: version1, network: true, damaged: false, gate: null, calls: 0, caches };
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
        if (path === 'files.json') {
          h.calls++;
          return new Response(JSON.stringify({ v: h.version, files, sha256: Object.fromEntries(files.map(f => [f, sha(`${h.version}:${f}`)])) }));
        }
        if (h.gate && path === 'js/app.js') await h.gate;
        return new Response(`${h.damaged && path === 'js/app.js' ? 'incomplete' : h.version}:${path}`);
      }
    });
    return {
      check() { return new Promise((resolve, reject) => events.get('message')({ data: 'check', waitUntil: p => p.then(resolve, reject) })); },
      request(path) { return new Promise((resolve, reject) => events.get('fetch')({ request: { method: 'GET', url: base + path }, respondWith: p => p.then(resolve, reject) })); }
    };
  }
  return { caches, state: h, emit };
}

test('hash mismatch preserves the last complete release after a worker restart', async () => {
  const h = harness(), w = h.emit();
  await w.check();
  h.state.version = version2;
  h.state.damaged = true;
  await w.check();
  assert.equal((await h.caches.keys()).some(k => k.startsWith('ult-release-v2-' + version2 + '-')), false);
  h.state.network = false;
  assert.equal(await (await h.emit().request('js/app.js')).text(), `${version1}:js/app.js`);
});

test('overlapping refreshes share work and staging is never selected on worker restart', async () => {
  const h = harness(), w = h.emit();
  await w.check();
  h.state.version = version2;
  let done;
  h.state.gate = new Promise(r => { done = r; });
  const checking = Promise.all([w.check(), w.check()]);
  while (!((await h.caches.keys()).some(k => k.startsWith('ult-release-v2-' + version2 + '-')))) await new Promise(r => setTimeout(r, 1));
  assert.equal(h.state.calls, 2);
  h.state.network = false;
  assert.equal(await (await h.emit().request('js/app.js')).text(), `${version1}:js/app.js`);
  h.state.network = true;
  done();
  await checking;
  h.state.network = false;
  assert.equal(await (await h.emit().request('js/app.js')).text(), `${version2}:js/app.js`);
});
