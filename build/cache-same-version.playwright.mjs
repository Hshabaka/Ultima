/* C10: real Chromium, isolated profile, synthetic same-version cache.
   One ordinary entry of the confirmed current release is deleted from
   the local test copy only. Before: it cannot be served offline.
   Connectivity returns but the restore fetch fails: nothing changes,
   pointer and surviving entries stay. Then the fetch succeeds: the
   entry is restored from the same version, its SHA-256 matches the
   manifest, the pointer never moved, and offline it serves again.
   The real sw.js is fetched from BASE; all contents are synthetic. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const files = ['./', 'css/app.css', 'js/app.js'];
const sha = text => createHash('sha256').update(text).digest('hex');
const version = '2222222222';
const contents = Object.fromEntries(files.map(f => [f, `${version}:${f}`]));
const manifest = JSON.stringify({
  v: version, files,
  sha256: Object.fromEntries(files.map(f => [f, sha(contents[f])]))
});
const worker = await (await fetch(new URL('sw.js', base))).text();
assert.ok(worker.includes('ult-release-v2-'), 'fetched the real sw.js from BASE');

let failCss = false;
/* Route-level network-down: Playwright route fulfilment would otherwise
   bypass ctx.setOffline, so aborting every scoped request is what makes
   the worker's network fallback fail while cache hits still serve. */
let networkDown = false;
const cssRequests = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || undefined,
  args: ['--no-sandbox']
});
try {
  const ctx = await browser.newContext();
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return route.abort();
    const rel = u.pathname.slice(base.pathname.length);
    if (rel === 'c10-harness.html') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>c10 synthetic</title>' });
    }
    const m = rel.match(/^w1\/(.*)$/);
    if (!m) return route.abort();
    const rest = m[1];
    if (networkDown) return route.abort();
    if (rest === 'sw.js') {
      return route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: worker });
    }
    if (rest === 'files.json') return route.fulfill({ contentType: 'application/json', body: manifest });
    const path = rest === '' ? './' : rest;
    if (!files.includes(path)) return route.fulfill({ status: 404, body: 'nope' });
    if (path === 'css/app.css') {
      cssRequests.push(Date.now());
      if (failCss) return route.fulfill({ status: 500, body: 'boom' });
    }
    return route.fulfill({ contentType: 'text/plain', body: contents[path] });
  });
  const page = await ctx.newPage();
  await page.goto(new URL('c10-harness.html', base).href);
  await page.evaluate(async () => {
    window.__reg = await navigator.serviceWorker.register('w1/sw.js', { scope: 'w1/' });
  });

  const state = () => page.evaluate(async () => {
    const keys = await caches.keys();
    let pointer = null, entries = [];
    if (await caches.has('ult-release-pointer-v2')) {
      const meta = await caches.open('ult-release-pointer-v2');
      const key = (await meta.keys()).find(r => r.url.endsWith('/__current-release__'));
      const hit = key && await meta.match(key);
      pointer = hit && await hit.text();
    }
    if (pointer && await caches.has(pointer)) {
      const cache = await caches.open(pointer);
      entries = (await cache.keys()).map(r => new URL(r.url).pathname.split('/w1/')[1] || './').sort();
    }
    return { keys, pointer, entries };
  });
  const waitFor = async (what, fn, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const s = await state();
      if (fn(s)) return s;
      if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}; state=${JSON.stringify(s)}`);
      await new Promise(r => setTimeout(r, 100));
    }
  };
  const check = () => page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    (reg.active || reg.waiting || reg.installing).postMessage('check');
  });

  /* The synthetic version installs and becomes the confirmed current. */
  const installed = await waitFor('install complete', s =>
    s.pointer?.startsWith(`ult-release-v2-${version}-`) && s.entries.length === files.length);
  const pointer = installed.pointer;

  /* Delete one ordinary entry from the local test copy only. */
  await page.evaluate(async name => {
    const cache = await caches.open(name);
    const key = (await cache.keys()).find(r => r.url.endsWith('/w1/css/app.css'));
    await cache.delete(key);
  }, pointer);
  assert.deepEqual((await state()).entries, ['./', 'js/app.js']);

  /* Before: offline, the missing entry cannot be served; the rest can.
     (Fetch from a page inside the scope so the worker intercepts.) */
  const scoped = await ctx.newPage();
  await scoped.goto(new URL('w1/', base).href);
  const scopedFetch = path => scoped.evaluate(async p => {
    try {
      const res = await fetch(p);
      const buf = await res.arrayBuffer();
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)),
        b => b.toString(16).padStart(2, '0')).join('');
      return { ok: res.ok, status: res.status, text: new TextDecoder().decode(buf), digest };
    } catch (e) { return { ok: false, error: String(e) }; }
  }, path);
  networkDown = true;
  const beforeOffline = await scopedFetch('css/app.css');
  assert.equal(beforeOffline.ok, false, `before repair: missing entry broken offline (${JSON.stringify(beforeOffline)})`);
  assert.equal((await scopedFetch('js/app.js')).text, contents['js/app.js']);
  networkDown = false;

  /* Connectivity returns but the restore fetch fails: no partial
     switch, pointer and surviving entries unchanged, entry still gone. */
  failCss = true;
  const cssBefore = cssRequests.length;
  await check();
  for (let i = 0; i < 100 && cssRequests.length === cssBefore; i++) {
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(cssRequests.length > cssBefore, 'repair attempted the restore fetch');
  await new Promise(r => setTimeout(r, 500));
  const afterFail = await state();
  assert.equal(afterFail.pointer, pointer, 'pointer unchanged after failed repair');
  assert.deepEqual(afterFail.entries, ['./', 'js/app.js'], 'failed repair stored nothing');
  assert.deepEqual(afterFail.keys.filter(k => k.startsWith('ult-release-v2-')), [pointer],
    'no staging cache left behind');

  /* The fetch succeeds: same-version entry restored, hash-verified,
     pointer still the very same cache. */
  failCss = false;
  await check();
  const repaired = await waitFor('entry restored', s => s.entries.length === files.length);
  assert.equal(repaired.pointer, pointer, 'repair did not switch caches');

  /* After: offline, the restored entry serves with the manifest hash. */
  networkDown = true;
  const afterOffline = await scopedFetch('css/app.css');
  assert.equal(afterOffline.ok, true);
  assert.equal(afterOffline.text, contents['css/app.css']);
  assert.equal(afterOffline.digest, sha(contents['css/app.css']),
    'restored entry matches the manifest SHA-256 offline');
  assert.equal((await scopedFetch('js/app.js')).text, contents['js/app.js']);
  networkDown = false;

  console.log('PASS C10 real Chromium: missing same-version entry broken offline, ' +
    'failed restore changed nothing, hash-verified restore serves offline, pointer never moved.');
} finally { await browser.close(); }
