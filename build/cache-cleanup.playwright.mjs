/* C09 rework: two service workers for the same scope on the same origin
   (the old active worker and a newly published one, both running the real
   sw.js against synthetic manifests) must not lose the confirmed current
   release. The old worker starts installing v2 and stalls on a gated
   asset; the new worker then installs v3 to completion. v3's cleanup must
   not delete the still-loading v2 staging cache, and when the old worker
   finally finishes it must not replace the confirmed v3 pointer (least
   of all with a pointer to a deleted cache).
   C09 rework #2 (upgrade, second scenario in a fresh context): the live
   pre-claim worker (exact #310 fixture: no claim, unconditional
   pointer write) stalls loading v2; a newly published worker running
   the real sw.js then installs v3 for the same scope. Its cleanup must
   preserve the unclassified v2 staging cache, so when the old worker
   finishes and writes its pointer, that pointer names a complete cache
   that exists; the next check then reconverges to v3 with v2 as
   rollback. Synthetic contents only. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
  /* Real CacheStorage: use old exact names and legacy first-sight metadata. */
  const unknown = await page.evaluate(async () => {
    const old = Date.now() - 5 * 86400000;
    const names = ['ult-release-v2-7777777777-'+old+'-11111111-1111-4111-8111-111111111111',
      'ultima-8888888888', 'ult-release-v2-9999999999-'+old+'-22222222-2222-4222-8222-222222222222'];
    names.push('ult-installing-'+names[2]);
    const meta = await caches.open('ult-release-pointer-v2');
    const key = new URL('w1/__cleanup-ledger__', location.href);
    const ledger = await (await meta.match(key)).json();
    ledger.seen[names[0]] = old;
    await meta.put(key, new Response(JSON.stringify(ledger)));
    for (const n of names) await (await caches.open(n)).put(new URL('w1/__unknown_sample__', location.href), new Response(n));
    await (await caches.open(names[3])).put(new URL('w1/__installing__', location.href), new Response(String(old)));
    return names;
  });
  const publish = async version => {
    scopeVersion.w1 = version;
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration('w1/')).active.postMessage('check'));
    return waitFor('completed '+version, s => s.pointer?.startsWith('ult-release-v2-'+version+'-') &&
      s.pointerExists && !s.keys.includes('ult-installing-'+s.pointer));
  };
  const v4 = await publish('4444444444');
  assert.deepEqual(v4.keys.filter(k => k.startsWith('ult-release-v2-') && !unknown.includes(k)).sort(), [v3Name, v4.pointer].sort());
  const v5 = await publish('5555555555');
  await page.evaluate(async name => (await caches.open(name)).put(new URL('w1/js/app.js', location.href), new Response('damaged')), v5.pointer);
  const v6 = await publish('6666666666');
  assert.equal(await page.evaluate(async name => (await caches.match(new URL('w1/js/app.js', location.href), {cacheName: name})).text(), v4.pointer), '4444444444:js/app.js');
  const v7 = await publish('abcdef0123');
  assert.deepEqual(v7.keys.filter(k => k.startsWith('ult-release-v2-') && !unknown.includes(k)).sort(), [v6.pointer, v7.pointer].sort());
  assert.deepEqual(await page.evaluate(async names => Promise.all(names.map(async n => (await caches.match(new URL('w1/__unknown_sample__', location.href), {cacheName: n})).text())), unknown), unknown);
  const app = await ctx.newPage();
  await ctx.setOffline(true);
  try {
    assert.equal(await (await app.goto(new URL('w1/', base).href)).text(), 'abcdef0123:./');
    assert.equal(await app.evaluate(async () => (await fetch('js/app.js')).text()), 'abcdef0123:js/app.js');
  } finally { await ctx.setOffline(false); await app.close(); }
  console.log('PASS guarded Web Locks: legacy, old sighting and old-looking claim untouched; owned history bounded, valid rollback kept, app serves offline.');
  /* ---- Scenario 2: upgrade from the live pre-claim worker ---- */
  const oldWorker=await readFile(new URL('./fixtures/c09-public-310-preclaim.js', import.meta.url),'utf8');
  assert.equal(sha(oldWorker),'f39ae7afd897aa08064b1efcd86aea5daa043e28fe691c1c220f00d8068c7595','exact publicly served pre-claim #310 worker');
  const up = { version: '1111111111', gate: null, gateHit: false, releaseGate: null };
  const ctx2 = await browser.newContext();
  await ctx2.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return route.abort();
    const rel = u.pathname.slice(base.pathname.length);
    if (rel === 'c09-harness.html') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>c09 synthetic upgrade</title>' });
    }
    const m = rel.match(/^(w1)\/(.*)$/);
    if (!m) return route.abort();
    const [, , rest] = m, v = up.version;
    if (rest === 'sw.js' || rest === 'sw2.js') {
      return route.fulfill({
        contentType: 'text/javascript', headers: { 'cache-control': 'no-store' },
        body: rest === 'sw.js' ? oldWorker : worker + '\n/* upgraded publish */'
      });
    }
    if (rest === 'files.json') return route.fulfill({ contentType: 'application/json', body: manifest(v) });
    const path = rest === '' ? './' : rest;
    if (!files.includes(path)) return route.fulfill({ status: 404, body: 'nope' });
    if (v === '2222222222' && path === 'js/app.js' && up.gate) {
      up.gateHit = true;
      await up.gate;
    }
    return route.fulfill({ contentType: 'text/plain', body: `${v}:${path}` });
  });
  const page2 = await ctx2.newPage();
  await page2.goto(new URL('c09-harness.html', base).href);
  const state2 = () => page2.evaluate(async () => {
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
  const waitFor2 = async (what, fn, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const s = await state2();
      if (fn(s)) return s;
      if (Date.now() > deadline) assert.fail(`upgrade: timed out waiting for ${what}; state=${JSON.stringify(s)}`);
      await new Promise(r => setTimeout(r, 100));
    }
  };

  /* Pre-claim worker confirms v1, then stalls loading v2 (no claim). */
  await page2.evaluate(async () => {
    await navigator.serviceWorker.register('w1/sw.js', { scope: 'w1/' });
  });
  const upV1 = await waitFor2('v1 pointer', s => s.pointer?.startsWith('ult-release-v2-1111111111-') && s.pointerExists);
  const upV1Name = upV1.pointer;
  up.gate = new Promise(r => { up.releaseGate = r; });
  up.version = '2222222222';
  await page2.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    (reg.active || reg.waiting || reg.installing).postMessage('check');
  });
  const upLoading = await waitFor2('old v2 staging cache', s =>
    s.keys.some(k => k.startsWith('ult-release-v2-2222222222-')));
  const upV2Name = upLoading.keys.find(k => k.startsWith('ult-release-v2-2222222222-'));
  for (let i = 0; i < 100 && !up.gateHit; i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(up.gateHit, 'upgrade: old worker v2 install is genuinely stalled');
  assert.deepEqual(upLoading.keys.filter(k => k.startsWith('ult-installing-')), [],
    'upgrade: pre-claim worker holds no install claim');

  /* A newly published worker (real sw.js, same scope) installs v3 to
     completion while the old worker is still loading v2. */
  up.version = '3333333333';
  await page2.evaluate(async () => {
    await navigator.serviceWorker.register('w1/sw2.js', { scope: 'w1/' });
  });
  const upV3 = await waitFor2('v3 pointer', s => s.pointer?.startsWith('ult-release-v2-3333333333-') && s.pointerExists);
  const upV3Name = upV3.pointer;
  await page2.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    return reg && reg.active && !reg.installing && !reg.waiting;
  }, null, { timeout: 15000 });
  const upAfterCleanup = await state2();
  assert.equal(upAfterCleanup.pointer, upV3Name, 'upgrade: pointer is the confirmed v3');
  assert.ok(upAfterCleanup.keys.includes(upV2Name),
    `upgrade: v3 cleanup must preserve unclassified old-worker v2 staging ${upV2Name}; keys=${upAfterCleanup.keys}`);
  assert.ok(upAfterCleanup.keys.includes(upV1Name), 'upgrade: v1 rollback cache kept');

  /* Release the old worker: its unconditional pointer write may move
     the pointer back to v2, but never to a missing cache. */
  up.releaseGate();
  const upSettled = await waitFor2('old worker late finish', s => s.pointer === upV2Name);
  await new Promise(r => setTimeout(r, 500));
  const upFinal = await state2();
  assert.equal(upFinal.pointer, upV2Name,
    `upgrade: old worker pointer write landed on its staging cache (settled=${JSON.stringify(upSettled)})`);
  assert.ok(upFinal.pointerExists, 'upgrade: pointer target cache exists (not dangling)');
  const upServed = await page2.evaluate(async name => {
    const cache = await caches.open(name);
    const hit = await cache.match(new URL('w1/js/app.js', location.href));
    return hit && await hit.text();
  }, upV2Name);
  assert.equal(upServed, '2222222222:js/app.js', 'upgrade: v2 cache holds the complete v2 bytes');

  /* Next check reconverges to the newest manifest: fresh v3 current,
     v2 immediate rollback and the last verified receipt. */
  await page2.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    (reg.active || reg.waiting || reg.installing).postMessage('check');
  });
  const upReconverged = await waitFor2('reconverged v3 pointer', s =>
    s.pointer?.startsWith('ult-release-v2-3333333333-') && s.pointer !== upV3Name && s.pointerExists);
  await new Promise(r => setTimeout(r, 500));
  const upEnd = await state2();
  assert.equal(upEnd.pointer, upReconverged.pointer, 'upgrade: reconverged pointer stable');
  assert.ok(upEnd.pointerExists, 'upgrade: reconverged pointer target exists');
  assert.deepEqual(
    upEnd.keys.filter(k => k.startsWith('ult-release-v2-')).sort(),
    [upV2Name, upReconverged.pointer, upV3Name].sort(),
    'upgrade: preserve immediate rollback and verified v3 receipt');
  assert.deepEqual(upEnd.keys.filter(k => k.startsWith('ult-installing-')), [],
    'upgrade: no install claim caches left behind');
  console.log('PASS upgrade: v3 cleanup preserved unclassified pre-claim v2 staging; old pointer write landed on a complete existing cache; reconverged to v3, preserving v2 and the verified rollback.');
  await ctx2.close();
} finally { await browser.close(); }
