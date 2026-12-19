/* B14 rework (Nour's return): in a real browser, with real Cache Storage,
   renaming a cloud file whose device copies DIFFER -- the newest bytes in a
   non-canonical copy -- must not lose those bytes when relink is refused.
   Only proven duplicates (identical bytes and version) are cleaned; differing
   copies and their versions are preserved and the dialog warns precisely.
   Synthetic data only; no provider account is touched: the real
   js/cloud-ui.js runs against a stubbed Ultima surface and a mock cloud.
   Run from the repo with Playwright installed: node build/cloud-rename.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const harnessUrl = new URL('__b14_harness.html', base).href;
const cloudScriptUrl = new URL('js/cloud-ui.js', base).href;
const cloudScript = await readFile(new URL('../js/cloud-ui.js', import.meta.url), 'utf8');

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
  window.__state = { renameCalls: 0, treeFailures: ${treeFailures}, node: { cloud: ${JSON.stringify(OLD)}, title: 'Old.pdf' }, onClose: null };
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
          var e = new Error('Newer format refused'); e.kind = 'format';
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
      await cache.put(copy.key, new Response(copy.text, {
        headers: { 'X-Ultima-File': encodeURIComponent(JSON.stringify(copy.item)), 'Content-Type': 'application/pdf' }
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
    let entries = await cacheEntries(page);
    assert.equal(entries.length, 2, 'differing copy preserved in real Cache Storage');
    assert.equal(entries.find(e => e.url === STALE_KEY).text, 'newest-bytes', 'newest bytes survive relink refusal');
    assert.equal(entries.find(e => e.url === STALE_KEY).item.rev, '"v9"', 'preserved version kept');
    assert.equal(entries.find(e => e.url === KEY).item.name, 'New.pdf', 'canonical copy follows the rename');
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
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('modal').children.length === 0);
    console.log('ok: retry completes relink, preserved copy stays listed, Close dismisses the warning');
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
  console.log('B14 cloud-rename browser test: all ok');
} finally {
  await browser.close();
}
