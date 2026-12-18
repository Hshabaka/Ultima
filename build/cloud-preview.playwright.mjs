/* B15: a long cloud preview must keep working past the old 10-minute blob-URL
   timeout, and the temporary link must be cleaned up when the preview truly
   ends (its window closes). The download path must stay unchanged.
   Synthetic dummy files only; no provider account is touched: the real
   js/cloud-ui.js runs against a stubbed Ultima surface whose cloud download
   returns in-memory bytes, and the real viewer.html renders the preview.
   Run from the repo with Playwright installed: node build/cloud-preview.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = process.env.REPO || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* Synthetic 2-page PDF (dummy data only). */
function pdfPage(id, contentsId, label) {
  const stream = `BT /F1 18 Tf 30 100 Td (${label}) Tj ET`;
  return [
    `${id} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents ${contentsId} 0 R/Resources<</Font<</F1 7 0 R>>>>>>endobj`,
    `${contentsId} 0 obj<</Length ${Buffer.byteLength(stream)}>>stream\n${stream}\nendstream endobj`
  ];
}
const PDF = Buffer.from([
  '%PDF-1.4',
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
  '2 0 obj<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>endobj',
  ...pdfPage(3, 4, 'Synthetic preview page one'),
  ...pdfPage(5, 6, 'Synthetic preview page two'),
  '7 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj',
  'trailer<</Root 1 0 R>>',
  '%%EOF'
].join('\n'));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(REPO, p === '/' ? 'index.html' : p);
    if (!file.startsWith(REPO)) { res.writeHead(403).end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch (e) { res.writeHead(404).end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const harness = `<!doctype html><html><head><meta charset="utf-8"><title>B15 harness</title></head><body>
<script>
  window.__created = []; window.__revoked = [];
  var realCreate = URL.createObjectURL.bind(URL), realRevoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = function (b) { var u = realCreate(b); window.__created.push(u); return u; };
  URL.revokeObjectURL = function (u) { window.__revoked.push(u); return realRevoke(u); };
  var pdfBytes = Uint8Array.from(atob('${PDF.toString('base64')}'), function (c) { return c.charCodeAt(0); });
  window.Ultima = {
    el: function (tag, text, cls) {
      var n = document.createElement(tag);
      if (text) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    },
    session: { get: function () { return null; } },
    fields: { svg: function () { return document.createElement('span'); } },
    modal: { open: function () {}, close: function () {}, ask: function () { return Promise.resolve(true); } },
    cloudFiles: {
      download: function (item) {
        var blob = item.name.endsWith('.pdf')
          ? new Blob([pdfBytes], { type: 'application/pdf' })
          : new Blob(['synthetic download bytes'], { type: 'application/octet-stream' });
        return Promise.resolve({ item: item, blob: blob });
      }
    }
  };
</script>
<script src="/js/cloud-ui.js"></script>
<script>
  document.body.appendChild(Ultima.cloudUI.line({ provider: 'od', id: 'dummy-pdf', rev: 'r1', name: 'dummy.pdf', size: ${PDF.length} }));
  document.body.appendChild(Ultima.cloudUI.line({ provider: 'od', id: 'dummy-bin', rev: 'r1', name: 'dummy.bin', size: 24 }));
</script>
</body></html>`;

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ acceptDownloads: true });
  await ctx.route(BASE + '/__b15_harness.html', route => route.fulfill({ contentType: 'text/html', body: harness }));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
  /* Fake clock on the opener so the old 10-minute timeout can be crossed
     instantly; resumed so normal rendering still flows in real time. */
  await page.clock.install();
  await page.clock.resume();
  await page.goto(BASE + '/__b15_harness.html');
  await page.waitForSelector('[aria-label="Open dummy.pdf"]');

  /* Normal preview of the dummy file. */
  const popupPromise = ctx.waitForEvent('page');
  await page.click('[aria-label="Open dummy.pdf"]');
  const view = await popupPromise;
  view.on('pageerror', e => console.log('VIEWER PAGEERROR', String(e).slice(0, 300)));
  await view.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  const src = new URL(view.url()).searchParams.get('src');
  assert.ok(src && src.startsWith('blob:'), 'viewer handed a blob link: ' + view.url());
  await view.waitForFunction(() => document.querySelectorAll('canvas').length === 2, null, { timeout: 20000 });
  console.log('ok: normal preview renders both dummy PDF pages');

  const fetchSrc = () => view.evaluate(async u => {
    try { const r = await fetch(u); return { ok: r.ok, size: (await r.arrayBuffer()).byteLength }; }
    catch (e) { return { ok: false, size: 0 }; }
  }, src);
  assert.deepEqual(await fetchSrc(), { ok: true, size: PDF.length }, 'blob link fetches before the old timeout');

  /* Advance past the old 10-minute revoke while the preview stays open. */
  await page.clock.fastForward(11 * 60 * 1000);
  const revokedEarly = await page.evaluate(() => window.__revoked.slice());
  assert.ok(!revokedEarly.includes(src), 'preview link not revoked while preview is still open past 10 minutes');
  assert.deepEqual(await fetchSrc(), { ok: true, size: PDF.length }, 'blob link still fetches past 10 minutes');

  /* PDF paging still works: reload re-renders from the same link, page 2 shows. */
  await view.reload({ waitUntil: 'domcontentloaded' });
  await view.waitForFunction(() => document.querySelectorAll('canvas').length === 2, null, { timeout: 20000 });
  const page2Visible = await view.evaluate(() => {
    const c = document.querySelectorAll('canvas')[1];
    c.scrollIntoView();
    const r = c.getBoundingClientRect();
    return r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
  });
  assert.ok(page2Visible, 'second PDF page reachable past 10 minutes');
  console.log('ok: preview keeps working past the old 10-minute timeout (link fetch + PDF paging)');

  /* Cleanup when the preview truly ends: close its window. */
  await view.close();
  await page.clock.fastForward(10 * 1000);
  const revoked = await page.evaluate(() => window.__revoked.slice());
  assert.equal(revoked.filter(u => u === src).length, 1, 'preview link revoked exactly once after the preview window closed');
  console.log('ok: temporary preview link cleaned up after the preview ended');

  /* Navigating the preview window away also ends the preview; a mere hash
     change on the viewer URL does not. */
  const popup2Promise = ctx.waitForEvent('page');
  await page.click('[aria-label="Open dummy.pdf"]');
  const view2 = await popup2Promise;
  await view2.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  const src2 = new URL(view2.url()).searchParams.get('src');
  await view2.waitForFunction(() => document.querySelectorAll('canvas').length === 2, null, { timeout: 20000 });
  await page.clock.fastForward(2 * 1000);
  await view2.evaluate(() => { location.hash = 'page=2'; });
  await page.clock.fastForward(3 * 1000);
  assert.ok(!(await page.evaluate(() => window.__revoked.slice())).includes(src2), 'hash change does not revoke the preview link');
  await view2.goto('about:blank');
  await page.clock.fastForward(3 * 1000);
  assert.equal((await page.evaluate(() => window.__revoked.slice())).filter(u => u === src2).length, 1,
    'preview link revoked exactly once after navigating away');
  await view2.close();
  console.log('ok: navigating away cleans up; hash change does not');

  /* Download path unchanged: non-preview file downloads, link revoked at 30s. */
  const downloadPromise = page.waitForEvent('download');
  await page.click('[aria-label="Open dummy.bin"]');
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'dummy.bin', 'download filename unchanged');
  const dlUrl = await page.evaluate(() => window.__created[window.__created.length - 1]);
  assert.ok(!(await page.evaluate(() => window.__revoked.slice())).includes(dlUrl), 'download link alive right after download starts');
  await page.clock.fastForward(29 * 1000);
  assert.ok(!(await page.evaluate(() => window.__revoked.slice())).includes(dlUrl), 'download link still alive at 29s');
  await page.clock.fastForward(2 * 1000);
  assert.ok((await page.evaluate(() => window.__revoked.slice())).includes(dlUrl), 'download link revoked after 30s as before');
  console.log('ok: download unchanged (file delivered, link revoked after 30s)');

  console.log('B15 cloud-preview: all checks passed');
} finally {
  await browser.close();
  server.close();
}
