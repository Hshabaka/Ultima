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
   B14 rework#5: the optional compare step is read-only -- with any copy
   already held it fetches cloud bytes only to report same / different /
   version uncertain and overwrites, moves, replaces and deletes nothing;
   storing is only a genuine first download (no copy held, main key
   empty). B14 rework#6: read-only intent is pinned at click time -- a
   held copy disappearing during the cloud fetch never turns compare
   into a write into the original key. CI wiring: check.yml browser-smoke cp list + run line; if a
   workflow push is blocked (403, as in earlier reworks), Nour needs to
   add cloud-rename.playwright.mjs there.
   Run from the repo with Playwright installed: node build/cloud-rename.playwright.mjs */
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
import assert from 'node:assert/strict';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const harnessUrl = new URL('__b14_harness.html', base).href;
const fieldsScriptUrl = new URL('js/fields.js', base).href;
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
  window.__state = { renameCalls: 0, downloadCalls: 0, treeFailures: ${treeFailures}, node: { cloud: ${JSON.stringify(OLD)}, title: 'Old.pdf' }, onClose: null, asks: [] };
  window.Ultima = {
    el: function (tag, text, cls) {
      var n = document.createElement(tag);
      if (text) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    },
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
      ask: function (title, message) { window.__state.asks.push({ title: title, message: message }); return Promise.resolve(true); }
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
      replaceSession: function () { return function () { return true; }; },
      change: function (path, fn) { fn(''); return Promise.resolve(); },
      remove: function () { return Promise.resolve(); }
    },
    cloudFiles: {
      splitName: function (name) { var d = name.lastIndexOf('.'); return d <= 0 ? { base: name, ext: '' } : { base: name.slice(0, d), ext: name.slice(d + 1) }; },
      metadata: function (item) { return Promise.resolve(window.__state.current || item); },
      rename: function (item, name) {
        window.__state.renameCalls++;
        window.__state.current = { provider: 'od', id: item.id, name: name, rev: '"v2"', size: item.size };
        return Promise.resolve(window.__state.current);
      },
      download: function (item) {
        window.__state.downloadCalls++;
        var blob = new Blob(['current-cloud-bytes'], { type: 'application/pdf' });
        return Promise.resolve({ item: { provider: 'od', id: item.id, name: 'New.pdf', rev: '"v2"', size: blob.size }, blob: blob });
      }
    }
  };
</script>
<script src="${fieldsScriptUrl}"></script>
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
        headers: { 'X-Ultima-File': copy.rawHeader || encodeURIComponent(JSON.stringify(item)), 'Content-Type': 'application/pdf' }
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
      let item; try { item = JSON.parse(decodeURIComponent(r.headers.get('X-Ultima-File'))); } catch { item = { rawHeader: r.headers.get('X-Ultima-File') }; }
      entries.push({ url: key.url, text: await r.text(), item });
    }
    return entries;
  });
}

const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {});
try {
  async function openPage(treeFailures) {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await installPostEnrollmentFixture(ctx);
    await ctx.route('**/*', route => {
      const url = route.request().url();
      if (url === harnessUrl) return route.fulfill({ contentType: 'text/html', body: harness(treeFailures) });
      if (url === fieldsScriptUrl) return route.continue();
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
    /* B14 rework#4: normal open downloads nothing, replaces nothing and
       moves nothing; the older device copy opens as held with a
       version-uncertain notice, never claimed as current. */
    const beforeOpen = JSON.stringify(await cacheEntries(page));
    const [openPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.click('[aria-label="Open New.pdf"]')
    ]);
    await openPopup.waitForFunction(() => document.body.textContent.includes('|'));
    assert.equal(await openPopup.evaluate(() => document.body.textContent), 'New.pdf|pdf', 'normal open serves the device copy exactly as held');
    assert.equal(await page.evaluate(() => window.__state.downloadCalls), 0, 'normal open makes zero provider downloads');
    await openPopup.close();
    const notice = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Version uncertain'));
    assert.ok(notice && /version is uncertain/.test(notice.message) && /not claimed to be the current/.test(notice.message), 'older copy not presented as current');
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeOpen, 'main-key bytes unchanged, old copy untouched in place');
    console.log('ok: normal open is local, untouched, and labelled version-uncertain');
    /* The optional user step is a READ-ONLY comparison: differing cloud
       bytes are fetched and reported, but the main key is not rewritten
       and no old copy is moved or lost. Pressing it is not consent to
       replace. */
    const beforeCompare = JSON.stringify(await cacheEntries(page));
    await page.click('[aria-label="Compare with cloud (read-only)"]');
    await page.waitForFunction(() => window.__state.downloadCalls === 1);
    await page.waitForFunction(() => window.__state.asks.some(a => a.title === 'Cloud comparison'));
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeCompare,
      'compare left every local key, header and byte identical in real Cache Storage');
    const cmp = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Cloud comparison'));
    assert.match(cmp.message, /read-only/);
    assert.match(cmp.message, /different bytes from the cloud version/);
    assert.match(cmp.message, /Nothing on this device was overwritten, moved, replaced or deleted/);
    assert.match(cmp.message, /not a replacement/);
    entries = await cacheEntries(page);
    assert.equal(entries.find(e => e.url === KEY).text, 'pdf', 'main key still holds the held bytes, not cloud bytes');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes', 'preserved copy untouched');
    console.log('ok: optional compare is read-only in real Cache Storage, differing cloud bytes replace nothing');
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
  /* B14 rework#4, legacy pre-marker copies: an edit marks only a copy
     distinguishable as uncertain-version, not every unmarked copy. These
     size-agreeing unmarked copies are not marked; normal open downloads
     nothing and leaves both in place; only the explicit Compare button
     fetches the (fake) cloud, read-only, replacing/moving nothing. A
     size-mismatched copy in the same browser IS marked and, opened
     offline, says its version is uncertain instead of claiming current. */
  {
    const { ctx, page } = await openPage(0);
    await seed(page, [
      { key: KEY, item: OLD, text: 'pdf', verified: false },
      { key: STALE_KEY, item: NEWEST, text: 'newest-bytes', verified: false }
    ]);
    await renameToNew(page);
    const msg = page.locator('.cl-error');
    await page.waitForFunction(() => document.querySelector('.cl-error')?.textContent.includes('NOT deleted'));
    assert.doesNotMatch(await msg.textContent(), /version unverified/, 'edit marks no merely-unmarked copy');
    let entries = await cacheEntries(page);
    assert.equal(entries.find(e => e.url === KEY).item.verified, undefined, 'rename does not upgrade a legacy copy to trusted');
    const downloads = await page.evaluate(() => Ultima.cloudUI.downloads());
    assert.ok(downloads.every(d => !d.unverified), 'Downloads marks no merely-unmarked copy');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const beforeOpen = JSON.stringify(await cacheEntries(page));
    const [openPopup] = await Promise.all([
      page.waitForEvent('popup'),
      page.click('[aria-label="Open New.pdf"]')
    ]);
    await openPopup.waitForFunction(() => document.body.textContent.includes('|'));
    assert.equal(await openPopup.evaluate(() => document.body.textContent), 'New.pdf|pdf', 'normal open serves held bytes');
    assert.equal(await page.evaluate(() => window.__state.downloadCalls), 0, 'normal open: zero provider downloads in real Chromium');
    await openPopup.close();
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeOpen, 'main key and old copy untouched in place');
    /* explicit compare only now fetches the cloud, read-only: differing
       held bytes stay exactly where they were, nothing is preserved by
       moving because nothing is overwritten */
    const beforeCompare = JSON.stringify(await cacheEntries(page));
    await page.click('[aria-label="Compare with cloud (read-only)"]');
    await page.waitForFunction(() => window.__state.downloadCalls === 1);
    await page.waitForFunction(() => window.__state.asks.some(a => a.title === 'Cloud comparison'));
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeCompare,
      'compare left all local keys/headers/bytes identical in real Cache Storage');
    entries = await cacheEntries(page);
    assert.equal(entries.find(e => e.url === KEY).item.verified, undefined, 'compare does not rewrite the legacy header');
    assert.ok(!entries.some(e => e.url.includes('-preserved-')), 'compare created no preserved copy by moving bytes');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes', 'old copy still in place with same bytes');
    const cmp = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Cloud comparison'));
    assert.match(cmp.message, /different bytes from the cloud version/);
    assert.doesNotMatch(cmp.message, /uncertain/, 'merely unmarked copies not branded uncertain by compare');
    console.log('ok: unmarked copies unmarked, normal open local, compare read-only in real Cache Storage');
    await ctx.close();
  }
  /* Distinguishable uncertain copy, offline: marked, opened as held with a
     version-uncertain notice, zero downloads, cache untouched. */
  {
    const { ctx, page } = await openPage(0);
    await seed(page, [
      { key: KEY, item: { provider: 'od', id: OLD.id, name: 'New.pdf', rev: '"v2"', size: 19 }, text: 'pdf', verified: false }
    ]);
    const downloads = await page.evaluate(() => Ultima.cloudUI.downloads());
    assert.equal(downloads[0].unverified, true, 'size-mismatched copy is the marked one');
    await ctx.setOffline(true);
    const beforeOpen = JSON.stringify(await cacheEntries(page));
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.evaluate(() => {
        const row = Ultima.cloudUI.line({ provider: 'od', id: 'od-file-1', name: 'New.pdf', rev: '"v2"', size: 19 }, 'Home', null);
        document.getElementById('row').replaceChildren(row);
        row.querySelector('[aria-label="Open New.pdf"]').click();
      })
    ]);
    await popup.waitForFunction(() => document.body.textContent.includes('|'));
    assert.equal(await popup.evaluate(() => document.body.textContent), 'New.pdf|pdf', 'offline held bytes opened as held');
    assert.equal(await page.evaluate(() => window.__state.downloadCalls), 0, 'offline open attempts no download');
    await popup.close();
    const notice = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Version uncertain'));
    assert.ok(notice && /offline/i.test(notice.message) && /version is uncertain/.test(notice.message) && /not claimed to be the current/.test(notice.message), 'offline notice clarifies version uncertain');
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeOpen, 'offline open left the copy in place unchanged');
    console.log('ok: offline uncertain copy marked, labelled uncertain, untouched in real Cache Storage');
    await ctx.close();
  }

  /* B14 rework#5: genuine first download is the only storing path; once a
     copy is held the button becomes read-only compare (same bytes here),
     and an unreadable main-key entry is version-uncertain, never
     overwritten. Real Cache Storage throughout. */
  {
    const { ctx, page } = await openPage(0);
    await page.waitForSelector('[aria-label="Download for offline use"]');
    await page.click('[aria-label="Download for offline use"]');
    await page.waitForFunction(() => window.__state.downloadCalls === 1);
    await page.waitForSelector('[aria-label="Compare with cloud (read-only)"]');
    let entries = await cacheEntries(page);
    assert.equal(entries.length, 1, 'first download stored exactly one copy');
    assert.equal(entries[0].url, KEY);
    assert.equal(entries[0].text, 'current-cloud-bytes');
    assert.equal(entries[0].item.verified, 1, 'first download stored verified');
    const beforeCompare = JSON.stringify(entries);
    await page.evaluate(() => {
      window.__cacheMutations = [];
      for (const name of ['put', 'delete', 'add', 'addAll']) {
        const original = Cache.prototype[name];
        Cache.prototype[name] = function (...args) {
          window.__cacheMutations.push(name);
          return original.apply(this, args);
        };
      }
    });
    await page.click('[aria-label="Compare with cloud (read-only)"]');
    await page.waitForFunction(() => window.__state.downloadCalls === 2);
    await page.waitForFunction(() => window.__state.asks.some(a => a.title === 'Cloud comparison'));
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeCompare, 'compare after first download stored/moved/deleted nothing');
    assert.deepEqual(await page.evaluate(() => window.__cacheMutations), [], 'explicit Compare invokes no Cache entry writes or deletes');
    const cmp = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Cloud comparison'));
    assert.match(cmp.message, /identical bytes to the cloud version/, 'same outcome reported');
    console.log('ok: first download stores once, then compare is read-only (same) in real Cache Storage');
    await ctx.close();
  }
  {
    const { ctx, page } = await openPage(0);
    await seed(page, [{ key: KEY, item: OLD, text: 'mystery-bytes', rawHeader: 'not-a-header' }]);
    const beforeCompare = JSON.stringify(await cacheEntries(page));
    await page.evaluate(() => {
      const row = Ultima.cloudUI.line({ provider: 'od', id: 'od-file-1', name: 'Old.pdf', rev: '"v1"', size: 3 }, 'Home', null);
      document.getElementById('row').replaceChildren(row);
    });
    await page.waitForSelector('[aria-label="Compare with cloud (read-only)"]');
    await page.click('[aria-label="Compare with cloud (read-only)"]');
    await page.waitForFunction(() => window.__state.downloadCalls === 1);
    await page.waitForFunction(() => window.__state.asks.some(a => a.title === 'Cloud comparison'));
    assert.equal(JSON.stringify(await cacheEntries(page)), beforeCompare, 'unreadable main-key entry left byte-identical');
    const cmp = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Cloud comparison'));
    assert.match(cmp.message, /cannot be identified/);
    assert.match(cmp.message, /version is uncertain/, 'uncertain outcome reported');
    console.log('ok: unreadable main-key entry compared read-only, version uncertain, untouched');
    await ctx.close();
  }
  /* B14 rework#6: compare pressed while a copy is held, the copy
     disappears during the cloud-fetch wait (simulated provider deletes
     the real Cache Storage entry before answering): the pinned
     read-only request must write nothing into the original key and
     report honestly that the copy vanished and nothing was stored. */
  {
    const { ctx, page } = await openPage(0);
    await seed(page, [{ key: KEY, item: OLD, text: 'pdf', verified: false }]);
    await page.evaluate(() => {
      const row = Ultima.cloudUI.line({ provider: 'od', id: 'od-file-1', name: 'Old.pdf', rev: '"v1"', size: 3 }, 'Home', null);
      document.getElementById('row').replaceChildren(row);
    });
    await page.waitForSelector('[aria-label="Compare with cloud (read-only)"]');
    await page.evaluate(key => {
      Ultima.cloudFiles.download = async item => {
        window.__state.downloadCalls++;
        const cache = await caches.open('ult-device-cloudfiles-v1');
        await cache.delete(key);   /* the held copy disappears mid-fetch */
        const blob = new Blob(['current-cloud-bytes'], { type: 'application/pdf' });
        return { item: { provider: 'od', id: item.id, name: 'New.pdf', rev: '"v2"', size: blob.size }, blob };
      };
    }, KEY);
    await page.click('[aria-label="Compare with cloud (read-only)"]');
    await page.waitForFunction(() => window.__state.downloadCalls === 1);
    await page.waitForFunction(() => window.__state.asks.some(a => a.title === 'Cloud comparison'));
    assert.equal((await cacheEntries(page)).length, 0, 'compare wrote nothing into the original key after the copy disappeared');
    const cmp = await page.evaluate(() => window.__state.asks.find(a => a.title === 'Cloud comparison'));
    assert.match(cmp.message, /no longer on this device/, 'honest disappearance message');
    assert.match(cmp.message, /Nothing was stored/, 'honest nothing-stored message');
    await page.waitForSelector('[aria-label="Download for offline use"]');
    console.log('ok: copy disappearing mid-compare is never rewritten, honest message, real Cache Storage');
    await ctx.close();
  }
  console.log('B14 cloud-rename browser test: all ok');
} finally {
  await browser.close();
}
