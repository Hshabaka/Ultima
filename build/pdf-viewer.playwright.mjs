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
   a real account or file. Included in CI and not served. Run locally:
     python3 build/release_manifest.py          # manifest hashes must match the vendored files,
                                      # or the service worker refuses the release offline
     python3 -m http.server 8901     # from the repository root
     node build/pdf-viewer.playwright.mjs
   EXPECT_PDFJS overrides the expected vendored version (default: the D07 pin). */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = new URL(process.env.BASE || 'http://localhost:8901/');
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

/* Both checkerboards were generated locally from synthetic imagery. JBIG2
   was encoded by pinned upstream jbig2enc 0.32, generic regions, no scripting. */
const ORIGINAL_JPX_B64 = [
  'JVBERi0xLjcKJYCBgoMKMSAwIG9iago8PC9UeXBlIC9DYXRhbG9nIC9QYWdlcyAyIDAgUj4+CmVuZG9iagoyIDAgb2JqCjw8',
  'L1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlIC9QYWdlIC9QYXJl',
  'bnQgMiAwIFIgL01lZGlhQm94IFswIDAgMzAwIDMwMF0gL0NvbnRlbnRzIDQgMCBSIC9SZXNvdXJjZXMgPDwvWE9iamVjdCA8',
  'PC9QaWN0dXJlIDUgMCBSPj4+Pj4+CmVuZG9iago0IDAgb2JqCjw8L0xlbmd0aCAzNT4+CnN0cmVhbQpxIDMwMCAwIDAgMzAw',
  'IDAgMCBjbSAvUGljdHVyZSBEbyBRCmVuZHN0cmVhbQplbmRvYmoKNSAwIG9iago8PC9UeXBlIC9YT2JqZWN0IC9TdWJ0eXBl',
  'IC9JbWFnZSAvV2lkdGggNjQgL0hlaWdodCA2NCAvQ29sb3JTcGFjZSAvRGV2aWNlUkdCIC9CaXRzUGVyQ29tcG9uZW50IDgg',
  'L0ZpbHRlciAvSlBYRGVjb2RlIC9MZW5ndGggOTQwPj4Kc3RyZWFtCgAAAAxqUCAgDQqHCgAAABRmdHlwanAyIAAAAABqcDIg',
  'AAAALWpwMmgAAAAWaWhkcgAAAEAAAABAAAMHBwAAAAAAD2NvbHIBAAAAAAAQAAADX2pwMmP/T/9RAC8AAAAAAEAAAABAAAAA',
  'AAAAAAAAAABAAAAAQAAAAAAAAAAAAAMHAQEHAQEHAQH/UgAMAAAAAQAFBAQAAf9cABNAQEhIUEhIUEhIUEhIUEhIUP9kACUA',
  'AUNyZWF0ZWQgYnkgT3BlbkpQRUcgdmVyc2lvbiAyLjUuNP+QAAoAAAAAAtgAAf+T34AoCtF+TEPfgDAH91XR7H/fgDAHs+kM',
  'It/H2gsfaCwfUCAQQi2IbxCNfE2fCW3W8M/AGn4A0PtBQAX8VbD3vwoEYaeM7wluWfXLz8AafgDQfUCgDTEZlve3C1UkzPW/',
  'CW3W4r/H2hMfaFQfUDgZHDAeJUh/WFQbuDEmBekH/Fx/FfwqkOtgGM/ANn4B0PtCABXYqX0hEN1dAD0mso8V9vBmGyBCJ8Am',
  'mtQmvxX8KpDrYBsvz8AufgFwfUDgFf9dUAJOnmh24m4V/DaKJY9g24aNtRX8KpDrYBrPwDp+AbD7QgBJzdsd+VmuFoxILKJa',
  'fy5CMcI1MSS2egYhCeok3Tq0ztne4c/ATn4CUfgEgCFs2H3jFvqypS6TfWcaet/tyH8AyB0CeiVU5z3AUyc7kgo6LE8k3Tq0',
  'zu3lLH/PwEJ+AhD7QgAhbQJd12dRXd4uZRjuDSi/AMrSUQPWMPkPX6omwWMqvyTdOrTO2d7Vz8BCfgIQ+0JAk4/+zVRDlVtb',
  'qy2OU5jBRoUwqGRa6fwb5Qt5V5czsU+C/zqy6NWnLH/PwGp+A5H4BIA18jb8MlYkKj2XtEGyY8eRtuyP4pvUiibGR2dqf0uU',
  '05Ejn6s6hU2Fj17tEXtOExD9DQmJ1g+C/zqy6NWnLsvPwFp+AtD7QkA18jechRhX49itz22Pr9Zl2eQ6CV9/Z2qBym+J/SnB',
  '2lom8Q62NK3VX8Uij4L/OrLo1acuf8/ALn4BcPtBANCcIC8lVOETrJIfyL6Ka5i51dzqbBvIMgKXz8CSfgSQ+0EAyDGnimaQ',
  'BxMVBdIRNcnQYFpacfmxAYe3NiAQyebEAFP5sP9/yDCtXZrYpG0mC6IEIpC7UGBaa2Gc2IHOf5sQLyjzYgKV7mw/yDH7DM/A',
  'Pn4CEH1AgMgx9+GUyGskz1++Kzavf8gx8CQXB9Bi4kjoeRtL/3/IMfsL/9kKZW5kc3RyZWFtCmVuZG9iagp4cmVmCjAgNgow',
  'MDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA2MiAwMDAwMCBuIAowMDAwMDAwMTE3IDAw',
  'MDAwIG4gCjAwMDAwMDAyNDUgMDAwMDAgbiAKMDAwMDAwMDMyNyAwMDAwMCBuIAp0cmFpbGVyCjw8L1NpemUgNiAvUm9vdCAx',
  'IDAgUj4+CnN0YXJ0eHJlZgoxNDMwCiUlRU9GCg=='
].join('');
const JBIG2_B64 = [
  'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvT3V0bGluZXMgMiAwIFIgL1BhZ2VzIDMgMCBSID4+CmVuZG9i',
  'agoKMiAwIG9iago8PCAvVHlwZSAvT3V0bGluZXMgL0NvdW50IDAgPj4KZW5kb2JqCgozIDAgb2JqCjw8IC9UeXBlIC9QYWdl',
  'cyAvQ291bnQgMSAvS2lkcyBbNyAwIFJdID4+CmVuZG9iagoKNCAwIG9iago8PCAvVHlwZSAvWE9iamVjdCAvU3VidHlwZSAv',
  'SW1hZ2UgL1dpZHRoIDY0IC9IZWlnaHQgNjQgL0NvbG9yU3BhY2UgL0RldmljZUdyYXkgL0JpdHNQZXJDb21wb25lbnQgMSAv',
  'RmlsdGVyIC9KQklHMkRlY29kZSAvTGVuZ3RoIDkxID4+CnN0cmVhbQoAAAAAMAABAAAAEwAAAEAAAABAAAAAAAAAAAABAAAA',
  'AAABJgABAAAAMgAAAEAAAABAAAAAAAAAAAAAAAP//f8C/v7+/04WoY0mFhAZP/9//38cnRK3zJ//f/+sCmVuZHN0cmVhbQpl',
  'bmRvYmoKCjUgMCBvYmoKPDwgL0xlbmd0aCAzMiA+PgpzdHJlYW0KcSA2NC4wIDAgMCA2NC4wIDAgMCBjbSAvSW0xIERvIFEK',
  'ZW5kc3RyZWFtCmVuZG9iagoKNiAwIG9iago8PCAvUHJvY1NldCBbL1BERiAvSW1hZ2VCXSAvWE9iamVjdCA8PCAvSW0xIDQg',
  'MCBSID4+ID4+CmVuZG9iagoKNyAwIG9iago8PCAvVHlwZSAvUGFnZSAvUGFyZW50IDMgMCBSIC9NZWRpYUJveCBbIDAgMCA2',
  'NC4wIDY0LjAgXSAvQ29udGVudHMgNSAwIFIgL1Jlc291cmNlcyA2IDAgUiA+PgplbmRvYmoKCnhyZWYKMCA4CjAwMDAwMDAw',
  'MDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDc1IDAwMDAwIG4gCjAwMDAwMDAxMjIgMDAwMDAgbiAK',
  'MDAwMDAwMDE4MCAwMDAwMCBuIAowMDAwMDAwNDM5IDAwMDAwIG4gCjAwMDAwMDA1MjIgMDAwMDAgbiAKMDAwMDAwMDU5NCAw',
  'MDAwMCBuIAp0cmFpbGVyCjw8IC9TaXplIDgKL1Jvb3QgMSAwIFIgPj4Kc3RhcnR4cmVmCjcwMwolJUVPRg=='
].join('');

const SAMPLES = [
  { id: 'plain', b64: Buffer.from(PLAIN).toString('base64'),
    ok: s => s.darkPct > 0.05 && s.darkPct < 35 && s.whitePct > 60 },
  { id: 'jpx', b64: JPX_B64,
    ok: s => s.redPct > 40 && s.bluePct > 40 },
  { id: 'ccitt', b64: CCITT_B64,
    ok: s => s.darkPct > 40 && s.darkPct < 60 && s.whitePct > 40 },
  { id: 'nour-jpx', b64: ORIGINAL_JPX_B64,
    ok: s => s.left[0] > 200 && s.left[1] < 30 && s.right[2] > 200 && s.right[0] < 30 },
  { id: 'jbig2decode', b64: JBIG2_B64,
    ok: s => s.darkPct > 40 && s.darkPct < 60 && s.whitePct > 40 }
];

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 760 } });
const workerFetches = [];
ctx.on('request', req => { if (req.serviceWorker()) workerFetches.push(new URL(req.url()).pathname); });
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
  if (label === 'online plain') {
    const ready = viewer.getByText('PDF viewer ready offline for files saved on this device.', {exact: true});
    await ready.waitFor({timeout: 14000});
  }
  await viewer.waitForSelector('.pdfwrap canvas', { timeout: 20000 });
  /* Wait until pixels are actually painted, not just the canvas element present. */
  let stats = null;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    stats = await viewer.evaluate(() => {
      const c = document.querySelector('.pdfwrap canvas');
      if (!c || !c.width) return null;
      const g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let red = 0, blue = 0, dark = 0, white = 0, tot = 0;
      for (let i = 0; i < g.length; i += 4) {
        tot++;
        if (g[i] > 150 && g[i + 1] < 100 && g[i + 2] < 100) red++;
        if (g[i + 2] > 120 && g[i] < 100 && g[i + 1] < 100) blue++;
        if (g[i + 3] > 240 && g[i] < 80 && g[i + 1] < 80 && g[i + 2] < 80) dark++;
        if (g[i + 3] > 240 && g[i] > 235 && g[i + 1] > 235 && g[i + 2] > 235) white++;
      }
      const pct = n => Math.round(n / tot * 10000) / 100;
      return { w: c.width, h: c.height, redPct: pct(red), bluePct: pct(blue),
        darkPct: pct(dark), whitePct: pct(white), title: document.title,
        left: [...c.getContext('2d').getImageData(Math.floor(c.width/4),Math.floor(c.height/4),1,1).data],
        right: [...c.getContext('2d').getImageData(Math.floor(c.width*3/4),Math.floor(c.height*3/4),1,1).data] };
    });
    if (stats && sample.ok(stats)) break;
    await viewer.waitForTimeout(250);
  }
  assert.equal(stats.title, 'dummy.pdf');
  assert.ok(sample.ok(stats),
    label + ': canvas has the expected painted pixels: ' + JSON.stringify(stats));
  if (process.env.SHOTS) await viewer.screenshot({ path: process.env.SHOTS + '/' + label.replace(' ', '-') + '.png' });
  if (process.env.SHOTS && label === 'online plain') await viewer.screenshot({path: process.env.SHOTS + '/ready-status.png'});
  await viewer.close();
  console.log(label + ' ok:', JSON.stringify(stats));
  return stats;
}

await page.goto(BASE.href, { waitUntil: 'domcontentloaded' });

/* A fresh app is usable offline without having fetched the PDF pack. Opening
   an unprepared PDF offline must explain what to do and keep the original. */
const assets = await page.evaluate(async () => {
  const list = await (await fetch('files.json')).json();
  await navigator.serviceWorker.ready;
  const until = Date.now() + 30000;
  while (!navigator.serviceWorker.controller && Date.now() < until) {
    await new Promise(r => setTimeout(r, 100));
  }
  const ptr = await (await caches.open('ult-release-pointer-v2')).match(new URL('__current-release__', location.href));
  const release = await caches.open(await ptr.text());
  return {pdf:list.pdf, initial:(await Promise.all(list.pdf.map(f => release.match(new URL(f, location.href))))).filter(Boolean).length};
});
assert.equal(assets.pdf.length, 6);
assert.equal(assets.initial, 0, 'the PDF renderer did not enter the fresh release cache');
assert.ok(workerFetches.some(url => url.endsWith('/files.json')), 'observed the worker fetching the manifest');
assert.ok(assets.pdf.every(file => workerFetches.every(url => !url.endsWith('/' + file))),
  'fresh service worker startup makes zero PDF renderer requests');
console.log('C03 startup: no PDF pack downloads before first PDF use');
await ctx.setOffline(true);
const [cold] = await Promise.all([
  ctx.waitForEvent('page'),
  page.evaluate(() => {
    const src = URL.createObjectURL(new Blob(['saved fixture'], { type: 'application/pdf' }));
    window.open('viewer.html?' + new URLSearchParams({src, name: 'unprepared.pdf', type: 'application/pdf'}), '_blank');
  })
]);
await cold.getByText('Open a PDF while online to prepare the viewer for offline use.').waitFor();
await cold.getByRole('link', {name:'Download unprepared.pdf'}).waitFor();
if (process.env.SHOTS) await cold.screenshot({path: process.env.SHOTS + '/unprepared-offline.png'});
await cold.close();
await ctx.setOffline(false);
console.log('fresh offline PDF gives preparation guidance and preserves the original download');


/* The vendored build is an ES module: importing it must report the pinned version. */
const version = await page.evaluate(async () => {
  const lib = await import(new URL('js/vendor/pdf.min.js', location.href).href);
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
const sampleText = '<notes> & stock count: 2\nمرحبا';
const [textViewer] = await Promise.all([
  ctx.waitForEvent('page', { timeout: 15000 }),
  page.evaluate(text => {
    const src = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    window.open('viewer.html?' + new URLSearchParams({ src, name: 'notes.txt', type: 'text/plain' }), '_blank');
  }, sampleText)
]);
await textViewer.locator('pre.textview').waitFor({ state: 'visible' });
assert.equal(await textViewer.locator('pre.textview').textContent(), sampleText);
assert.equal(textViewer.frames().length, 1);
await textViewer.close();
console.log('offline text viewer renders ordinary UTF-8 without a frame');
await ctx.setOffline(false);

assert.deepEqual(problems, [], 'no page errors, console errors, or decoder warnings');
await browser.close();
console.log('pdf-viewer ok: version ' + version + ', plain, both JPX fixtures, CCITT and JBIG2Decode render online and offline');
