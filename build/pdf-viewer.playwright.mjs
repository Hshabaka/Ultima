/* D07: dedicated PDF viewer checks (Playwright). A normal synthetic dummy PDF must render
   in viewer.html both online and offline after the service worker has prepared the
   release, and the vendored pdf.js must report the pinned version. Synthetic data only;
   never a real account or file. Not part of CI and not served. Run locally:
     python3 build/files.py          # manifest hashes must match the vendored files,
                                      # or the service worker refuses the release offline
     python3 -m http.server 8901     # from the repository root
     node build/pdf-viewer.playwright.mjs
   EXPECT_PDFJS overrides the expected vendored version (default: the D07 pin). */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://localhost:8901';
const EXPECT = process.env.EXPECT_PDFJS || '6.5.438';

/* Synthetic one-page PDF (standard Helvetica, not embedded), same shape as ui.playwright. */
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 62>>stream
BT /F1 18 Tf 30 100 Td (Ultima synthetic test page) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 760 } });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', e => problems.push('app pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') problems.push('app console: ' + m.text()); });

async function renderDummy(label) {
  const [viewer] = await Promise.all([
    ctx.waitForEvent('page', { timeout: 15000 }),
    page.evaluate(pdf => {
      const src = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
      const q = new URLSearchParams({ src, name: 'dummy.pdf', type: 'application/pdf' });
      window.open('viewer.html?' + q, '_blank');
    }, PDF)
  ]);
  viewer.on('pageerror', e => problems.push(label + ' viewer pageerror: ' + e.message));
  viewer.on('console', m => { if (m.type() === 'error') problems.push(label + ' viewer console: ' + m.text()); });
  await viewer.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await viewer.waitForSelector('.pdfwrap canvas', { timeout: 20000 });
  /* Wait until glyphs are actually painted, not just the canvas element present. */
  const stats = await viewer.waitForFunction(() => {
    const c = document.querySelector('.pdfwrap canvas');
    if (!c || !c.width) return false;
    const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let dark = 0, tot = 0;
    for (let i = 0; i < g.length; i += 409 * 4) { tot++; if (!(g[i] > 235 && g[i + 1] > 235 && g[i + 2] > 235)) dark++; }
    const darkPct = Math.round(dark / tot * 10000) / 100;
    return darkPct > 0.05 ? { w: c.width, h: c.height, darkPct, title: document.title } : false;
  }, null, { timeout: 20000 }).then(h => h.jsonValue());
  assert.equal(stats.title, 'dummy.pdf');
  assert.ok(stats.darkPct > 0.05, label + ': canvas has rendered glyphs: ' + JSON.stringify(stats));
  await viewer.close();
  console.log(label + ' ok:', JSON.stringify(stats));
  return stats;
}

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });

/* The vendored build is an ES module: importing it must report the pinned version. */
const version = await page.evaluate(async () => {
  const lib = await import('/js/vendor/pdf.min.js');
  return lib.version;
});
console.log('vendored pdf.js version:', version);
if (EXPECT !== 'any') assert.equal(version, EXPECT, 'vendored pdf.js version is the D07 pin');

/* Online render. */
await renderDummy('online');

/* Prepare offline: service worker active and the whole release (viewer + pdf.js
   vendor parts) present in a release cache. */
const prepared = await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  const want = ['viewer.html', 'js/viewer.js', 'js/vendor/pdf.min.js',
    'js/vendor/pdf.worker.part1.txt', 'js/vendor/pdf.worker.part2.txt', 'js/vendor/pdf.worker.part3.txt'];
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (navigator.serviceWorker.controller) {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        const urls = (await cache.keys()).map(r => new URL(r.url).pathname);
        if (want.every(w => urls.some(u => u.endsWith('/' + w)))) return true;
      }
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
});
assert.ok(prepared, 'service worker prepared the release cache');
console.log('offline preparation ok: release cache holds viewer + pdf.js parts');

await ctx.setOffline(true);
await page.reload({ waitUntil: 'domcontentloaded' });
await renderDummy('offline');
await ctx.setOffline(false);

assert.deepEqual(problems, [], 'no page errors or console errors');
await browser.close();
console.log('pdf-viewer ok: version ' + version + ', dummy renders online and offline');
