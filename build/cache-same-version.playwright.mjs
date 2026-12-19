/* C10: real Chromium, isolated profile, synthetic same-version cache.
   One ordinary entry of the confirmed current release is deleted from
   the local test copy only. Before: it cannot be served offline.
   Connectivity returns but the restore fetch fails: nothing changes,
   pointer and surviving entries stay. Then the fetch succeeds: the
   entry is restored from the same version, its SHA-256 matches the
   manifest, the pointer never moved, and offline it serves again.
   Then the entry is deleted again and restored through the REAL app
   path — the real js/pwa.js in a page, an actual offline/online
   reconnect seconds after the first check (deep inside the 15-minute
   full-check throttle). That reconnect first fails with a 503 on the
   entry: exactly one manifest + one entry fetch, and a delayed
   second tab asking 1.8s later starts no second round (the failed
   attempt recorded the shared worker throttle), pointer and cache
   intact, no update notice. After the 30s throttle expires, a
   healthy reconnect restores it with exactly one manifest fetch and
   the same pointer; rapid flapping after that fetches nothing more.
   The real sw.js and js/pwa.js are fetched from BASE; all cached
   contents are synthetic. */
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
const pwa = await (await fetch(new URL('js/pwa.js', base))).text();
assert.ok(pwa.includes("'repair'"), 'fetched the real js/pwa.js (with bounded repair) from BASE');
const harnessHtml = '<!doctype html><title>c10 synthetic</title><script>' +
  'window.Ultima = { el: (tag, text, cls) => { const e = document.createElement(tag);' +
  ' if (text) e.textContent = text; if (cls) e.className = cls; return e; },' +
  ' session: {}, record: { isBusy: () => false }, outline: { flushAndCheck: async () => true } };' +
  '</scr' + 'ipt><script src="js/pwa.js"></scr' + 'ipt>';

let failCss = false;
/* Route-level network-down: Playwright route fulfilment would otherwise
   bypass ctx.setOffline, so aborting every scoped request is what makes
   the worker's network fallback fail while cache hits still serve. */
let networkDown = false;
const cssRequests = [];
let manifestRequests = 0;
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
    if (rel === 'w1/harness.html') {
      return route.fulfill({ contentType: 'text/html', body: harnessHtml });
    }
    if (rel === 'w1/js/pwa.js') {
      return route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: pwa });
    }
    const m = rel.match(/^w1\/(.*)$/);
    if (!m) return route.abort();
    const rest = m[1];
    if (networkDown) return route.abort();
    if (rest === 'sw.js') {
      return route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' }, body: worker });
    }
    if (rest === 'files.json') {
      manifestRequests++;
      return route.fulfill({ contentType: 'application/json', body: manifest });
    }
    const path = rest === '' ? './' : rest;
    if (!files.includes(path)) return route.fulfill({ status: 404, body: 'nope' });
    if (path === 'css/app.css') {
      cssRequests.push(Date.now());
      if (failCss) return route.fulfill({ status: 503, body: 'boom' });
    }
    return route.fulfill({ contentType: 'text/plain', body: contents[path] });
  });
  /* The real app path: js/pwa.js registers sw.js and asks for the
     first full check on load, starting the 15-minute throttle. */
  const page = await ctx.newPage();
  await page.goto(new URL('w1/harness.html', base).href);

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

  /* Real reconnect inside the throttle window: delete the entry
     again, go actually offline/online in the browser seconds after
     the first check, and let js/pwa.js itself ask for the bounded
     repair. The entry fetch 503s, so this attempt fails; a delayed
     second tab asking 1.8s after it must not start a second round.
     Only after the shared 30s throttle expires does a healthy
     reconnect restore the entry. */
  const delayedTab = await ctx.newPage();
  await delayedTab.goto(new URL('w1/harness.html', base).href);
  await new Promise(r => setTimeout(r, 500));
  await page.evaluate(async name => {
    const cache = await caches.open(name);
    const key = (await cache.keys()).find(r => r.url.endsWith('/w1/css/app.css'));
    await cache.delete(key);
  }, pointer);
  assert.deepEqual((await state()).entries, ['./', 'js/app.js']);
  failCss = true;
  const manifestBeforeFail = manifestRequests, cssBeforeFail = cssRequests.length;
  await ctx.setOffline(true);
  await new Promise(r => setTimeout(r, 300));
  assert.deepEqual((await state()).entries, ['./', 'js/app.js'], 'still missing while offline');
  await ctx.setOffline(false);
  for (let i = 0; i < 100 && cssRequests.length === cssBeforeFail; i++) {
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(cssRequests.length - cssBeforeFail, 1, 'failed reconnect attempted the entry fetch once');
  const failedAttemptAt = cssRequests[cssRequests.length - 1];
  await new Promise(r => setTimeout(r, 500));
  assert.equal(manifestRequests - manifestBeforeFail, 1,
    'failed reconnect fetched files.json exactly once');
  assert.deepEqual((await state()).entries, ['./', 'js/app.js'],
    'failed reconnect repair stored nothing');
  assert.equal((await state()).pointer, pointer, 'pointer unchanged after failed reconnect repair');
  assert.equal(await page.evaluate(() => document.querySelector('.upd')), null,
    'no update notice shown for a failed reconnect repair');

  /* Delayed second tab: its repair ask reaches the worker 1.8s after
     the failed attempt, with the network healthy again. The failed
     attempt recorded the shared throttle, so no second manifest or
     entry fetch may start. */
  failCss = false;
  const manifestBeforeDelayed = manifestRequests, cssBeforeDelayed = cssRequests.length;
  const delayMs = Math.max(0, failedAttemptAt + 1800 - Date.now());
  await new Promise(r => setTimeout(r, delayMs));
  await delayedTab.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('w1/');
    (reg.active || reg.waiting || reg.installing).postMessage('repair');
  });
  await new Promise(r => setTimeout(r, 1500));
  assert.equal(manifestRequests, manifestBeforeDelayed,
    'delayed tab inside the throttle fetched no second files.json');
  assert.equal(cssRequests.length, cssBeforeDelayed,
    'delayed tab inside the throttle fetched no second entry');
  assert.deepEqual((await state()).entries, ['./', 'js/app.js'],
    'delayed suppressed ask stored nothing');
  assert.equal((await state()).pointer, pointer, 'pointer unchanged after delayed ask');

  /* Healthy reconnect after the throttle expires restores it. */
  const manifestBefore = manifestRequests, cssBeforeReconnect = cssRequests.length;
  const waitMs = Math.max(0, failedAttemptAt + 31 * 1000 - Date.now());
  await new Promise(r => setTimeout(r, waitMs));
  await ctx.setOffline(true);
  await new Promise(r => setTimeout(r, 300));
  await ctx.setOffline(false);
  const reconnected = await waitFor('reconnect repair restores entry', s2 => s2.entries.length === files.length);
  assert.equal(reconnected.pointer, pointer, 'reconnect repair did not switch caches');
  assert.equal(manifestRequests - manifestBefore, 1,
    'bounded repair fetched files.json exactly once inside the full-check window');
  assert.equal(cssRequests.length - cssBeforeReconnect, 1,
    'bounded repair fetched only the missing entry');
  assert.equal(await page.evaluate(() => document.querySelector('.upd')), null,
    'no update notice shown for a reconnect repair');
  const restoredText = await page.evaluate(async name => {
    const cache = await caches.open(name);
    const key = (await cache.keys()).find(r => r.url.endsWith('/w1/css/app.css'));
    return (await cache.match(key)).text();
  }, pointer);
  assert.equal(restoredText, contents['css/app.css'], 'reconnect-restored entry is byte-identical');
  assert.equal(sha(restoredText), sha(contents['css/app.css']));

  /* Rapid flapping right after must not burst: inside the repair
     interval, further offline/online cycles fetch nothing. */
  const manifestAfterRepair = manifestRequests, cssAfterRepair = cssRequests.length;
  for (let i = 0; i < 3; i++) {
    await ctx.setOffline(true);
    await new Promise(r => setTimeout(r, 150));
    await ctx.setOffline(false);
    await new Promise(r => setTimeout(r, 150));
  }
  await new Promise(r => setTimeout(r, 2500));
  assert.equal(manifestRequests, manifestAfterRepair, 'flapping fetched no extra files.json');
  assert.equal(cssRequests.length, cssAfterRepair, 'flapping fetched no extra entries');
  assert.equal((await state()).pointer, pointer, 'pointer still unchanged after flapping');
  assert.equal(await page.evaluate(() => document.querySelector('.upd')), null,
    'still no update notice after flapping');

  console.log('PASS C10 real Chromium: missing same-version entry broken offline, ' +
    'failed restore changed nothing, hash-verified restore serves offline, pointer never moved; ' +
    'actual offline/online reconnect inside the 15m window failed with a 503 in exactly ' +
    '1 manifest + 1 entry fetch, a delayed second tab 1.8s later fetched nothing more, ' +
    'and a healthy reconnect after the 30s throttle expiry restored it via js/pwa.js ' +
    '(1 manifest + 1 entry fetch, no notice); flapping fetched nothing more.');
} finally { await browser.close(); }
