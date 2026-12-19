/* B14 rework (Nour's return): in a real browser, with real Cache Storage,
   renaming a cloud file whose device copies DIFFER -- the newest bytes in a
   non-canonical copy -- must not lose those bytes when relink is refused.
   Only proven duplicates (identical bytes and version) are cleaned; differing
   copies and their versions are preserved and the dialog warns precisely.
   Synthetic data only; no provider account is touched: the real
   js/cloud-ui.js runs against a stubbed Ultima surface and a mock cloud.
   SIMULATION BOUNDARY (explicit): the provider is FAKE -- rename/download
   answers, version changes and refusals are simulated. Real here: Chromium,
   Cache Storage, js/cloud-ui.js and its header/size/hash checks. Conditional
   rename on a real provider (OneDrive If-Match, Dropbox move_v2 which has no
   rev condition, auth, eTag rotation) is NOT proven by this test.
   Run from the repo with Playwright installed: node build/cloud-rename.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const harnessUrl = new URL('__b14_harness.html', base).href;
const cloudScriptUrl = new URL('js/cloud-ui.js', base).href;
/* Fetched from the served repo (not ../js) so the CI copy of this test in a
   temp dir runs the same script the server serves. */
const cloudScript = await (await fetch(cloudScriptUrl)).text();

const OLD = { provider: 'od', id: 'od-file-1', name: 'Old.pdf', rev: '"v1"', size: 3 };
const NEWEST = { provider: 'od', id: OLD.id, name: 'Old.pdf', rev: '"v9"', size: 12 };
const EMAIL = 'a@b.c';
const hex = s => Array.from(new TextEncoder().encode(s)).map(b => b.toString(16).padStart(2, '0')).join('');
const KEY = new URL('./__device-files/od/' + hex(EMAIL) + '/' + hex(OLD.id), base).href;
const STALE_KEY = KEY + '-stale-copy';

function harness(treeFailures) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>B14 harness</title></head><body>
<div id="modal"></div><div id="row"></div>
<script>
  window.__state = { renameCalls: 0, downloadCalls: 0, treeFailures: ${treeFailures}, node: { cloud: ${JSON.stringify(OLD)}, title: 'Old.pdf' }, onClose: null };
  window.Ultima = {
    el: function (tag, text, cls) {
      var n = document.createElement(tag);
      if (text) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    },
    fields: { svg: function () { return document.createElement('span'); } },
    modal: {
      open: function (title, body, o) {
        var m = document.getElementById('modal');
        m.replaceChildren(body);
        window.__state.onClose = o && o.onClose;
      },
      close: function () {
        document.getElementById('modal').replaceChildren();
        var f = window.__state.onClose; window.__state.onClose = null;
        if (f) f();
      },
      ask: function () { return Promise.resolve(true); }
    },
    session: { get: function () { return { auth: { signedIn: function () { return true; }, account: function () { return { email: '${EMAIL}' }; } } }; } },
    store: { persist: function () {} },
    format: { encode: function (v) { return JSON.stringify(v); } },
    tree: {
      load: function () { return Promise.resolve({ nodes: { n1: window.__state.node } }); },
      change: function (id, fn) {
        if (window.__state.treeFailures > 0) {
          window.__state.treeFailures--;
          var e = new Error('"nodes/n1.json" was written by a newer Ultima (format v2; this app writes v1), so it is read-only here. Update Ultima to edit it. Nothing was changed.'); e.kind = 'format';
          return Promise.reject(e);
        }
        var patch = fn(window.__state.node);
        if (patch) Object.assign(window.__state.node, patch);
        return Promise.resolve();
      }
    },
    data: {
      list: function () { return Promise.resolve([]); },
      change: function (path, fn) { fn(''); return Promise.resolve(); },
      remove: function () { return Promise.resolve(); }
    },
    cloudFiles: {
      splitName: function (name) { var d = name.lastIndexOf('.'); return d <= 0 ? { base: name, ext: '' } : { base: name.slice(0, d), ext: name.slice(d + 1) }; },
      rename: function (item, name) {
        window.__state.renameCalls++;
        return Promise.resolve({ provider: 'od', id: item.id, name: name, rev: '"v2"', size: item.size });
      },
      download: function (item) {
        window.__state.downloadCalls++;
        var blob = new Blob(['current-cloud-bytes'], { type: 'application/pdf' });
        return Promise.resolve({ item: { provider: 'od', id: item.id, name: 'New.pdf', rev: '"v2"', size: blob.size }, blob: blob });
      }
    }
  };
</script>
<script src="${cloudScriptUrl}"></script>
<script>
  document.getElementById('row').appendChild(Ultima.cloudUI.line(${JSON.stringify(OLD)}, 'Home', null));
</script>
</body></html>`;
}

async function seed(page, copies) {
  await page.evaluate(async copies => {
    const cache = await caches.open('ult-device-cloudfiles-v1');
    for (const copy of copies) {
      const item = copy.verified === false ? copy.item : { ...copy.item, verified: 1 };
      await cache.put(copy.key, new Response(copy.text, {
        headers: { 'X-Ultima-File': encodeURIComponent(JSON.stringify(item)), 'Content-Type': 'application/pdf' }
      }));
    }
  }, copies);
}
async function cacheEntries(page) {
  return page.evaluate(async () => {
    const cache = await caches.open('ult-device-cloudfiles-v1');
    const entries = [];
    for (const key of await cache.keys()) {
      const r = await cache.match(key);
      entries.push({ url: key.url, text: await r.text(), item: JSON.parse(decodeURIComponent(r.headers.get('X-Ultima-File'))) });
    }
    return entries;
  });
}

const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {});
try {
  async function openPage(treeFailures) {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.route('**/*', route => {
      const url = route.request().url();
      if (url === harnessUrl) return route.fulfill({ contentType: 'text/html', body: harness(treeFailures) });
      if (url === cloudScriptUrl) return route.fulfill({ contentType: 'text/javascript', body: cloudScript });
      if (url.startsWith(new URL('viewer.html', base).href)) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><script>var q=new URLSearchParams(location.search);fetch(q.get("src")).then(r=>r.text()).then(t=>{document.body.textContent=q.get("name")+"|"+t;});</' + 'script></body>' });
      return route.abort();
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
    await page.goto(harnessUrl);
    await page.waitForSelector('[aria-label="Rename Old.pdf"]');
    return { ctx, page };
  }
  async function renameToNew(page) {
    await page.click('[aria-label="Rename Old.pdf"]');
    await page.fill('[aria-label="File name"]', 'New');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
  }

  /* Nour's scenario: differing copies, newest bytes non-canonical, relink refused. */
  {
    const { ctx, page } = await openPage(1);
    await seed(page, [
      { key: KEY, item: OLD, text: 'pdf' },
      { key: STALE_KEY, item: NEWEST, text: 'newest-bytes' }
    ]);
    await renameToNew(page);
    const msg = page.locator('.cl-error');
    await msg.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('.cl-error')?.textContent.includes('NOT deleted'));
    const warning = await msg.textContent();
    assert.match(warning, /Old\.pdf/, 'warning names the preserved copy');
    assert.match(warning, /"v9"/, 'warning gives the preserved version');
    assert.match(warning, /12 bytes/, 'warning gives the preserved size');
    assert.doesNotMatch(warning, /Nothing was changed/, 'message must not claim nothing changed after a cloud rename');
    assert.match(warning, /stored link was left unchanged/, 'message scopes the refusal to the stored link');
    assert.match(warning, /kept on this device is New\.pdf, version "v1", 3 bytes/, 'warning states the kept copy true version');
    assert.match(warning, /not relabelled as the new cloud version/);
    let entries = await cacheEntries(page);
    assert.equal(entries.length, 2, 'differing copy preserved in real Cache Storage');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes', 'newest bytes survive relink refusal');
    assert.equal(entries.find(e => e.url === STALE_KEY).item.rev, '"v9"', 'preserved version kept');
    assert.equal(entries.find(e => e.url === KEY).item.name, 'New.pdf', 'canonical copy follows the rename');
    assert.equal(entries.find(e => e.url === KEY).item.rev, '"v1"', 'kept old bytes keep their true version, not the new cloud version');
    assert.equal(entries.find(e => e.url === KEY).item.size, 3, 'kept copy records its true byte size');
    assert.equal(entries.find(e => e.url === KEY).text, 'pdf');
    console.log('ok: relink refusal preserves differing newest copy in real Cache Storage, precise warning shown');

    /* Retry finishes the relink without re-renaming and still preserves. */
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByRole('button', { name: 'Close', exact: true }).waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => window.__state.renameCalls), 1, 'retry does not re-rename in the cloud');
    assert.equal(await page.evaluate(() => window.__state.node.cloud.name), 'New.pdf', 'relink completed on retry');
    assert.match(await msg.textContent(), /NOT deleted/, 'warning still shown after successful retry');
    entries = await cacheEntries(page);
    assert.equal(entries.length, 2, 'retry neither deletes nor duplicates the differing copy');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes');
    const downloads = await page.evaluate(() => Ultima.cloudUI.downloads());
    assert.equal(downloads.length, 2, 'preserved copy listed as a download');
    assert.ok(downloads.some(d => d.rev === '"v9"'), 'preserved copy listed under its old version');
    const preservedRow = downloads.find(d => d.rev === '"v9"');
    assert.ok(preservedRow && preservedRow.deviceKey, 'preserved row carries its exact device key');
    assert.equal(preservedRow.name, 'Old.pdf');
    assert.equal(preservedRow.size, 12, 'downloads list shows true byte size');
    const [preservedPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.evaluate(row => Ultima.cloudUI.openDownload(row), preservedRow)
    ]);
    await preservedPopup.waitForFunction(() => document.body.textContent.includes('|'));
    assert.equal(await preservedPopup.evaluate(() => document.body.textContent), 'Old.pdf|newest-bytes', 'preserved copy opens its own bytes under its exact preserved name');
    assert.equal(await page.evaluate(() => window.__state.downloadCalls), 0, 'opening the preserved copy never downloads current cloud bytes');
    await preservedPopup.close();
    console.log('ok: preserved copy opens locally under its exact name and version, no cloud substitution');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('modal').children.length === 0);
    console.log('ok: retry completes relink, preserved copy stays listed, Close dismisses the warning');
    /* Normal opener must not serve the kept old bytes as the new version. */
    const [openPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.click('[aria-label="Open New.pdf"]')
    ]);
    await openPopup.waitForFunction(() => document.body.textContent.includes('|'));
    assert.equal(await openPopup.evaluate(() => document.body.textContent), 'New.pdf|current-cloud-bytes', 'normal opener shows current bytes, not kept old bytes');
    assert.equal(await page.evaluate(() => window.__state.downloadCalls), 1, 'stale local copy triggers a current download');
    await openPopup.close();
    entries = await cacheEntries(page);
    assert.equal(entries.find(e => e.url === KEY).text, 'current-cloud-bytes', 'device copy refreshed to the bytes it now claims');
    assert.equal(entries.find(e => e.url === KEY).item.rev, '"v2"', 'refreshed copy honestly carries the new version');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes', 'preserved copy untouched by the refresh');
    console.log('ok: normal opener fetches current bytes instead of serving stale kept bytes as new');
    await ctx.close();
  }

  /* Proven duplicate (identical bytes and version) still cleans to one. */
  {
    const { ctx, page } = await openPage(0);
    await seed(page, [
      { key: KEY, item: OLD, text: 'pdf' },
      { key: STALE_KEY, item: OLD, text: 'pdf' }
    ]);
    await renameToNew(page);
    await page.waitForFunction(() => document.getElementById('modal').children.length === 0);
    const entries = await cacheEntries(page);
    assert.equal(entries.length, 1, 'proven duplicate cleaned to exactly one copy');
    assert.equal(entries[0].url, KEY);
    assert.equal(entries[0].item.name, 'New.pdf');
    console.log('ok: proven duplicate still cleaned to one copy, dialog closes silently');
    await ctx.close();
  }
  /* Legacy pre-marker copies (possibly mis-tagged before rework#2): rename
     warns version-unverified, keeps them unverified, and the normal opener
     re-checks against the (fake) cloud, preserving differing legacy bytes. */
  {
    const { ctx, page } = await openPage(0);
    await seed(page, [
      { key: KEY, item: OLD, text: 'pdf', verified: false },
      { key: STALE_KEY, item: NEWEST, text: 'newest-bytes', verified: false }
    ]);
    await renameToNew(page);
    const msg = page.locator('.cl-error');
    await page.waitForFunction(() => document.querySelector('.cl-error')?.textContent.includes('NOT deleted'));
    assert.match(await msg.textContent(), /version unverified/, 'legacy copies labelled version-unverified in the warning');
    let entries = await cacheEntries(page);
    assert.equal(entries.find(e => e.url === KEY).item.verified, undefined, 'rename does not upgrade a legacy copy to trusted');
    const downloads = await page.evaluate(() => Ultima.cloudUI.downloads());
    assert.ok(downloads.every(d => d.unverified), 'Downloads lists legacy copies as version-unverified');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const [openPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.click('[aria-label="Open New.pdf"]')
    ]);
    await openPopup.waitForFunction(() => document.body.textContent.includes('|'));
    assert.equal(await openPopup.evaluate(() => document.body.textContent), 'New.pdf|current-cloud-bytes');
    await openPopup.close();
    entries = await cacheEntries(page);
    assert.equal(entries.find(e => e.url === KEY).item.verified, 1, 'refreshed copy verified');
    assert.ok(entries.some(e => e.url.includes('-preserved-') && e.text === 'pdf'), 'differing legacy bytes preserved in real Cache Storage');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes', 'preserved differing copy untouched');
    console.log('ok: legacy unverified copies warned, re-checked and preserved in real Cache Storage');
    await ctx.close();
  }
  console.log('B14 cloud-rename browser test: all ok');
} finally {
  await browser.close();
}
