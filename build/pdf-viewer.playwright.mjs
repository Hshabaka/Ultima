/* D07: dedicated PDF viewer checks (Playwright). Synthetic PDFs must render in
   viewer.html both online and offline after the service worker has prepared the
   release, and the vendored pdf.js must report the pinned version:
     - plain: standard Helvetica text (no image decoder involved);
     - jpx:   a JPEG2000 (JPXDecode) image, left half red / right half blue,
              decoded by the vendored OpenJPEG fallback under vendor/wasm/;
     - ccitt: a CCITTFaxDecode (Group 4) image, half black, decoded by the
              vendored JBIG2 fallback (the same module serves JBIG2Decode).
   Without the decoder assets provisioned (wasmUrl) the image samples render
   blank, which is the D07 return this test guards. Synthetic data only; never
   a real account or file. Not part of CI and not served. Run locally:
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
const PLAIN = `%PDF-1.4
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

/* Synthetic image PDFs (64x64 image filling a 300x300 page), base64. Generated
   once with Pillow: JPX from a lossless JPEG2000 encode, CCITT from a Group 4
   TIFF strip; both are plain valid files, no other content. */
const JPX_B64 = [
  'JVBERi0xLjcKJYCBgoMKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBl',
  'L1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlh',
  'Qm94WzAgMCAzMDAgMzAwXS9Db250ZW50cyA0IDAgUi9SZXNvdXJjZXM8PC9YT2JqZWN0PDwvSW0gNSAwIFI+Pj4+Pj4KZW5kb2Jq',
  'CjQgMCBvYmoKPDwvTGVuZ3RoIDI5Pj4Kc3RyZWFtCnEgMzAwIDAgMCAzMDAgMCAwIGNtIC9JbSBEbyBRCmVuZHN0cmVhbQplbmRv',
  'YmoKNSAwIG9iago8PC9UeXBlL1hPYmplY3QvU3VidHlwZS9JbWFnZS9XaWR0aCA2NC9IZWlnaHQgNjQvQ29sb3JTcGFjZS9EZXZp',
  'Y2VSR0IvQml0c1BlckNvbXBvbmVudCA4L0ZpbHRlci9KUFhEZWNvZGUvTGVuZ3RoIDM5OT4+CnN0cmVhbQoAAAAMalAgIA0KhwoA',
  'AAAUZnR5cGpwMiAAAAAAanAyIAAAAC1qcDJoAAAAFmloZHIAAABAAAAAQAADBwcAAAAAAA9jb2xyAQAAAAAAEAAAAUJqcDJj/0//',
  'UQAvAAAAAABAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEABQQEAAH/XAATQEBISFBISFBI',
  'SFBISFBISFD/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjD/kAAKAAAAAAC7AAH/k9+AMAKXTFCoT9+AEAiQ',
  '34AwCU9gUKhQx9oKAAFgi3bfgMfaCgAIGJ94v8faFAAX1uM4Ln+i+nh/gMfaEgAXKuE4Ln+i+1DPwDQiGg5kVwmf9AAAwGFFgM/A',
  'QCFuDGRXCcIELwZqYNVz/3/PwDw2nkHjfcvGRJQe/iSO/3+Az8BkNfI/433LysixWwccvG6+cevYNhsCskGw18/AGF+mxz//CoDH',
  '2gwAXvrFP5v8/9kKZW5kc3RyZWFtCmVuZG9iagp0cmFpbGVyPDwvUm9vdCAxIDAgUj4+CiUlRU9GCg=='
].join('');
const CCITT_B64 = [
  'JVBERi0xLjcKJYCBgoMKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PC9UeXBl',
  'L1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlh',
  'Qm94WzAgMCAzMDAgMzAwXS9Db250ZW50cyA0IDAgUi9SZXNvdXJjZXM8PC9YT2JqZWN0PDwvSW0gNSAwIFI+Pj4+Pj4KZW5kb2Jq',
  'CjQgMCBvYmoKPDwvTGVuZ3RoIDI5Pj4Kc3RyZWFtCnEgMzAwIDAgMCAzMDAgMCAwIGNtIC9JbSBEbyBRCmVuZHN0cmVhbQplbmRv',
  'YmoKNSAwIG9iago8PC9UeXBlL1hPYmplY3QvU3VidHlwZS9JbWFnZS9XaWR0aCA2NC9IZWlnaHQgNjQvQ29sb3JTcGFjZS9EZXZp',
  'Y2VHcmF5L0JpdHNQZXJDb21wb25lbnQgMS9GaWx0ZXIvQ0NJVFRGYXhEZWNvZGUvRGVjb2RlUGFybXM8PC9LIC0xL0NvbHVtbnMg',
  'NjQvUm93cyA2ND4+L0xlbmd0aCAyOT4+CnN0cmVhbQojYNX/////////+TUGr///////////////wAQAQAplbmRzdHJlYW0KZW5k',
  'b2JqCnRyYWlsZXI8PC9Sb290IDEgMCBSPj4KJSVFT0YK'
].join('');

const SAMPLES = [
  { id: 'plain', b64: Buffer.from(PLAIN).toString('base64'),
    ok: s => s.darkPct > 0.05 },
  { id: 'jpx', b64: JPX_B64,
    ok: s => s.redPct > 40 && s.bluePct > 40 },
  { id: 'ccitt', b64: CCITT_B64,
    ok: s => s.darkPct > 40 }
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 760 } });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', e => problems.push('app pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') problems.push('app console: ' + m.text()); });

async function renderSample(label, sample) {
  const [viewer] = await Promise.all([
    ctx.waitForEvent('page', { timeout: 15000 }),
    page.evaluate(b64 => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const src = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const q = new URLSearchParams({ src, name: 'dummy.pdf', type: 'application/pdf' });
      window.open('viewer.html?' + q, '_blank');
    }, sample.b64)
  ]);
  viewer.on('pageerror', e => problems.push(label + ' viewer pageerror: ' + e.message));
  viewer.on('console', m => {
    const text = m.text();
    if (m.type() === 'error') problems.push(label + ' viewer console: ' + text);
    /* A missing/unloadable decoder asset surfaces as a pdf.js warning and a
       blank image, not an error: treat it as a failure explicitly. */
    if (/Unable to decode image|failed to initialize|wasmUrl/.test(text))
      problems.push(label + ' decoder warning: ' + text);
  });
  await viewer.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await viewer.waitForSelector('.pdfwrap canvas', { timeout: 20000 });
  /* Wait until pixels are actually painted, not just the canvas element present. */
  let stats = null;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    stats = await viewer.evaluate(() => {
      const c = document.querySelector('.pdfwrap canvas');
      if (!c || !c.width) return null;
      const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let red = 0, blue = 0, dark = 0, tot = 0;
      for (let i = 0; i < g.length; i += 4) {
        tot++;
        if (g[i] > 150 && g[i + 1] < 100 && g[i + 2] < 100) red++;
        if (g[i + 2] > 120 && g[i] < 100 && g[i + 1] < 100) blue++;
        if (g[i] < 80 && g[i + 1] < 80 && g[i + 2] < 80) dark++;
      }
      const pct = n => Math.round(n / tot * 10000) / 100;
      return { w: c.width, h: c.height, redPct: pct(red), bluePct: pct(blue),
        darkPct: pct(dark), title: document.title };
    });
    if (stats && sample.ok(stats)) break;
    await viewer.waitForTimeout(250);
  }
  assert.equal(stats.title, 'dummy.pdf');
  assert.ok(sample.ok(stats),
    label + ': canvas has the expected painted pixels: ' + JSON.stringify(stats));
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

/* Online renders. */
for (const sample of SAMPLES) await renderSample('online ' + sample.id, sample);

/* Prepare offline: service worker active and the whole release (viewer + pdf.js
   vendor parts + decoder fallbacks) present in a release cache. */
const prepared = await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  const want = ['viewer.html', 'js/viewer.js', 'js/vendor/pdf.min.js',
    'js/vendor/pdf.worker.part1.txt', 'js/vendor/pdf.worker.part2.txt', 'js/vendor/pdf.worker.part3.txt',
    'js/vendor/wasm/openjpeg_nowasm_fallback.js', 'js/vendor/wasm/jbig2_nowasm_fallback.js'];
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
console.log('offline preparation ok: release cache holds viewer + pdf.js parts + decoder fallbacks');

await ctx.setOffline(true);
await page.reload({ waitUntil: 'domcontentloaded' });
for (const sample of SAMPLES) await renderSample('offline ' + sample.id, sample);
await ctx.setOffline(false);

assert.deepEqual(problems, [], 'no page errors, console errors, or decoder warnings');
await browser.close();
console.log('pdf-viewer ok: version ' + version + ', plain/JPX/CCITT render online and offline');
