/* C09 rework: two service workers for the same scope on the same origin
   (the old active worker and a newly published one, both running the real
   sw.js against synthetic manifests) must not lose the confirmed current
   release. The old worker starts installing v2 and stalls on a gated
   asset; the new worker then installs v3 to completion. v3's cleanup must
   not delete the still-loading v2 staging cache, and when the old worker
   finally finishes it must not replace the confirmed v3 pointer (least
   of all with a pointer to a deleted cache). Synthetic contents only. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const files = ['./', 'css/app.css', 'js/app.js'];
const sha = text => createHash('sha256').update(text).digest('hex');
const manifest = v => JSON.stringify({
  v, files, sha256: Object.fromEntries(files.map(f => [f, sha(`${v}:${f}`)]))
});
const worker = await (await fetch(new URL('sw.js', base))).text();
assert.ok(worker.includes('ult-release-v2-'), 'fetched the real sw.js from BASE');

const scopeVersion = { w1: '1111111111' };
let scriptTag = 'A';
let gate = null, gateHit = false, releaseGate = null;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox']
});
try {
  const ctx = await browser.newContext();
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return route.abort();
    const rel = u.pathname.slice(base.pathname.length);
    if (rel === 'c09-harness.html') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>c09 synthetic</title>' });
    }
    const m = rel.match(/^(w1)\/(.*)$/);
    if (!m) return route.abort();
    const [, scope, rest] = m, v = scopeVersion[scope];
    if (rest === 'sw.js' || rest === 'sw2.js') return route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: worker + '\n/* publish ' + scriptTag + ' */' });
    if (rest === 'files.json') return route.fulfill({ contentType: 'application/json', body: manifest(v) });
    const path = rest === '' ? './' : rest;
    if (!files.includes(path)) return route.fulfill({ status: 404, body: 'nope' });
    if (scope === 'w1' && v === '2222222222' && path === 'js/app.js' && gate) {
      gateHit = true;
      await gate;
    }
    return route.fulfill({ contentType: 'text/plain', body: `${v}:${path}` });
  });
  const page = await ctx.newPage();
  await page.goto(new URL('c09-harness.html', base).href);

  const state = () => page.evaluate(async () => {
    const keys = await caches.keys();
    let pointer = null;
    if (await caches.has('ult-release-pointer-v2')) {
      const meta = await caches.open('ult-release-pointer-v2');
      const key = (await meta.keys()).find(r => r.url.endsWith('/__current-release__'));
      const hit = key && await meta.match(key);
      pointer = hit && await hit.text();
    }
    return { keys, pointer, pointerExists: pointer ? await caches.has(pointer) : false };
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

  /* v1 becomes the confirmed current release via w1. */
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.register('w1/sw.js', { scope: 'w1/' });
    window.__w1 = reg;
  });
  const v1 = await waitFor('v1 pointer', s => s.pointer?.startsWith('ult-release-v2-1111111111-') && s.pointerExists);
  const v1Name = v1.pointer;

  /* w1 starts v2 and stalls mid-download on the gated asset. */
  gate = new Promise(r => { releaseGate = r; });
  scopeVersion.w1 = '2222222222';
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    (reg.active || reg.waiting || reg.installing).postMessage('check');
  });
  const loading = await waitFor('v2 staging cache', s =>
    s.keys.some(k => k.startsWith('ult-release-v2-2222222222-')));
  const v2Name = loading.keys.find(k => k.startsWith('ult-release-v2-2222222222-'));
  for (let i = 0; i < 100 && !gateHit; i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(gateHit, 'w1 v2 install is genuinely stalled on the gated asset');

  /* A newly published worker (same scope, new script) installs v3 to
     completion while the old worker is still loading v2. */
  scopeVersion.w1 = '3333333333';
  scriptTag = 'B';
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('w1/sw2.js', { scope: 'w1/' });
  });
  const v3 = await waitFor('v3 pointer', s => s.pointer?.startsWith('ult-release-v2-3333333333-') && s.pointerExists);
  const v3Name = v3.pointer;
  /* Activation follows the install waitUntil (refresh + cleanup), so the
     new worker being active means v3 cleanup has run. */
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    return reg && reg.active && !reg.installing && !reg.waiting;
  }, null, { timeout: 15000 });
  const afterCleanup = await state();
  assert.equal(afterCleanup.pointer, v3Name, 'pointer is the confirmed v3');
  assert.ok(afterCleanup.keys.includes(v2Name),
    `v3 cleanup must not delete the still-loading v2 staging cache ${v2Name}; keys=${afterCleanup.keys}`);
  assert.ok(afterCleanup.keys.includes(v1Name), 'v1 rollback cache kept');

  /* Release the old worker: the older install finishing late must not replace the
     confirmed v3 pointer, and must leave no staging/claim behind. */
  releaseGate();
  const settled = await waitFor('w1 late finish to settle', s =>
    s.pointer !== v3Name || !s.keys.includes(v2Name));
  await new Promise(r => setTimeout(r, 500));
  const final = await state();
  assert.equal(final.pointer, v3Name,
    `older v2 install must not replace confirmed v3 pointer (settled=${JSON.stringify(settled)})`);
  assert.ok(final.pointerExists, 'pointer target cache exists');
  assert.deepEqual(
    final.keys.filter(k => k.startsWith('ult-release-v2-')).sort(),
    [v1Name, v3Name].sort(),
    'exactly current v3 + rollback v1 release caches remain');
  assert.deepEqual(final.keys.filter(k => k.startsWith('ult-installing-')), [],
    'no install claim caches left behind');
  const served = await page.evaluate(async name => {
    const cache = await caches.open(name);
    const hit = await cache.match(new URL('w1/js/app.js', location.href));
    return hit && await hit.text();
  }, v3Name);
  assert.equal(served, '3333333333:js/app.js', 'v3 cache holds the complete v3 bytes');
  console.log('PASS multi-worker: v3 cleanup spared still-loading v2 staging; late v2 finish did not replace confirmed v3 pointer; final caches v3+v1 only.');
} finally { await browser.close(); }
