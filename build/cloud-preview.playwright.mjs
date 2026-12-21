/* B15: a long cloud preview must keep working past the old 10-minute blob-URL
   timeout, and the temporary link must be cleaned up when the preview truly
   ends (its window closes). The download path must stay unchanged.
   Synthetic dummy files only; no provider account is touched: the real
   js/cloud-ui.js runs against a stubbed Ultima surface whose cloud download
   returns in-memory bytes, and the real viewer.html renders the preview.
   Run from the repo with Playwright installed: node build/cloud-preview.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const harnessUrl = new URL('__b15_harness.html', base).href;
const fieldsScript = new URL('js/fields.js', base).href;
const cloudScript = new URL('js/cloud-ui.js', base).href;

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

const TEXT = '<notes> & stock count: 2\nمرحبا café 日本語\n';
const TOO_LARGE = 'a'.repeat(1024 * 1024 + 1);
const INVALID_UTF8 = [0x66, 0x6f, 0x80, 0x6f];
const GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const WEBM = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIZEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggElTbuMU6uEHFO7a1OsggID7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjIuMTIuMTAzV0GNTGF2ZjYyLjEyLjEwM0SJiEB/QAAAAAAAFlSua8iuAQAAAAAAAD/XgQFzxYjqO0wtHEVuQJyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgkLCBELqBEJqBAlWwhFW5gQESVMNn/HNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjIuMTIuMTAzc3PWY8CLY8WI6jtMLRxFbkBnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjI4LjEwMyBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjUwMDAwMDAwMAAfQ7Z12OeBAKO8gQAAgLACAJ0BKhAAEAAARwiFhYiFhIgCAgJ1qgP4Agz9KAD+/00S//xYV/FhX8WFf/FhX/z8zu3F/OYAo5WBAPoAsQEABRCsABgAGFgv9AAIAAAcU7trkbuPs4EAt4r3gQHxggGm8IED';
function wav() {
  const out = Buffer.alloc(2044);
  out.write('RIFF', 0); out.writeUInt32LE(out.length - 8, 4);
  out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(8000, 24); out.writeUInt32LE(16000, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(out.length - 44, 40);
  return out.toString('base64');
}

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
    modal: { open: function () {}, close: function () {}, ask: function () { return Promise.resolve(true); } },
    cloudFiles: {
      download: function (item) {
        var blob;
        if (item.name === 'notes.txt') blob = new Blob([${JSON.stringify(TEXT)}], { type: 'text/plain' });
        else if (item.name === 'long.txt') blob = new Blob(['a'.repeat(${TOO_LARGE.length})], { type: 'text/plain' });
        else if (item.name === 'legacy.txt') blob = new Blob([new Uint8Array(${JSON.stringify(INVALID_UTF8)})], { type: 'text/plain' });
        else if (item.name === 'image.gif') blob = new Blob([Uint8Array.from(atob('${GIF}'), c => c.charCodeAt(0))], { type: 'image/gif' });
        else if (item.name === 'tone.wav') blob = new Blob([Uint8Array.from(atob('${wav()}'), c => c.charCodeAt(0))], { type: 'audio/wav' });
        else if (item.name === 'clip.webm') blob = new Blob([Uint8Array.from(atob('${WEBM}'), c => c.charCodeAt(0))], { type: 'video/webm' });
        else if (item.name.endsWith('.pdf')) blob = new Blob([pdfBytes], { type: 'application/pdf' });
        else blob = new Blob(['synthetic download bytes'], { type: 'application/octet-stream' });
        return Promise.resolve({ item: item, blob: blob });
      }
    }
  };
</script>
<script src="${fieldsScript}"></script>
<script src="${cloudScript}"></script>
<script>
  document.body.appendChild(Ultima.cloudUI.line({ provider: 'od', id: 'dummy-pdf', rev: 'r1', name: 'dummy.pdf', size: ${PDF.length} }));
  document.body.appendChild(Ultima.cloudUI.line({ provider: 'od', id: 'dummy-bin', rev: 'r1', name: 'dummy.bin', size: 24 }));
  ['notes.txt', 'long.txt', 'legacy.txt', 'image.gif', 'tone.wav', 'clip.webm'].forEach(function (name, i) {
    document.body.appendChild(Ultima.cloudUI.line({ provider: 'od', id: 'example-' + i, rev: 'r1', name: name, size: 10 }));
  });
</script>
</body></html>`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome" });
let offlineBrowser;
try {
  const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
  await ctx.route('**/*', route => {
    const url = route.request().url();
    if (url === harnessUrl) return route.fulfill({ contentType: 'text/html', body: harness });
    return new URL(url).origin === base.origin && route.request().method() === 'GET' ? route.continue() : route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
  /* Fake clock on the opener so the old 10-minute timeout can be crossed
     instantly; resumed so normal rendering still flows in real time. */
  await page.clock.install();
  await page.clock.resume();
  await page.goto(harnessUrl);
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
  if (process.env.SHOTS) await view.screenshot({ path: process.env.SHOTS + '/b15-second-page-after-timeout.png' });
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

  async function open(name) {
    const [popup] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('button', { name: 'Open ' + name }).click()]);
    await popup.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
    return popup;
  }

  const notes = await open('notes.txt');
  const text = notes.locator('pre.textview');
  await text.waitFor({ state: 'visible' });
  assert.equal(await text.textContent(), TEXT);
  assert.equal(await text.locator('*').count(), 0, 'text is visible as characters, not document nodes');
  assert.equal(notes.frames().length, 1, 'text preview does not open a frame');
  assert.equal(await notes.title(), 'notes.txt');
  if (process.env.SHOTS) await notes.screenshot({ path: process.env.SHOTS + '/d08-inert-text.png' });
  await notes.close();

  for (const [name, expected] of [['long.txt', Buffer.from(TOO_LARGE)], ['legacy.txt', Buffer.from(INVALID_UTF8)]]) {
    const fallback = await open(name);
    const link = fallback.getByRole('link', { name: 'Download ' + name });
    await link.waitFor({ state: 'visible' });
    assert.equal(await fallback.locator('pre.textview').count(), 0, 'out-of-scope text not rendered');
    assert.equal(fallback.frames().length, 1);
    if (process.env.SHOTS && name === 'long.txt') {
      await fallback.setViewportSize({width:390,height:844});
      await fallback.screenshot({ path: process.env.SHOTS + '/d08-download-fallback.png' });
    }
    const [saved] = await Promise.all([fallback.waitForEvent('download'), link.click()]);
    assert.equal(saved.suggestedFilename(), name);
    assert.deepEqual(await readFile(await saved.path()), expected);
    await fallback.close();
  }
  console.log('ok: text is literal and frame-free; large and non-UTF-8 text download byte-for-byte');

  const image = await open('image.gif');
  await image.waitForFunction(() => document.querySelector('img')?.naturalWidth === 1);
  await image.close();
  const tone = await open('tone.wav');
  await tone.waitForFunction(() => document.querySelector('audio')?.duration === 0.125);
  await tone.close();
  const clip = await open('clip.webm');
  await clip.waitForFunction(() => document.querySelector('video')?.videoWidth === 16);
  await clip.close();
  console.log('ok: ordinary image, audio and video previews still load');
  // Use the real service worker and real device-cache UI, with an in-memory provider.
  offlineBrowser = await chromium.launch({ executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome" });
  const offlineCtx = await offlineBrowser.newContext({ viewport: { width: 390, height: 844 } });
  const offlinePage = await offlineCtx.newPage();
  await offlinePage.goto(base.href);
  await offlinePage.waitForFunction(async () => {
    if (!navigator.serviceWorker.controller) return false;
    const pointer = await caches.open('ult-release-pointer-v2');
    const selected = await pointer.match(new URL('__current-release__', location.href));
    if (!selected) return false;
    const cache = await caches.open(await selected.text());
    return !!(await cache.match(new URL('viewer.html', location.href)) && await cache.match(new URL('js/viewer.js', location.href)));
  }, null, { timeout: 30000 });
  async function mountDeviceCopy(available) {
    await offlinePage.evaluate(({ text, available }) => {
      const item = { provider: 'od', id: 'synthetic-offline-notes', rev: 'r1', name: 'device-notes.txt', size: new TextEncoder().encode(text).length };
      const U = window.Ultima;
      U.session.get = provider => provider === 'od' ? { auth: { signedIn: () => true, account: () => ({ email: 'fixture@example.invalid' }) } } : null;
      window.fixtureDownloadCalls = 0;
      U.cloudFiles.download = async () => {
        window.fixtureDownloadCalls++;
        if (!available) throw new Error('Synthetic provider offline');
        return { item, blob: new Blob([text], { type: 'text/plain' }) };
      };
      const root = document.createElement('main');
      root.style.cssText = 'position:fixed;inset:0;z-index:100000;background:white';
      root.appendChild(U.cloudUI.line(item));
      document.body.appendChild(root);
    }, { text: TEXT, available });
  }
  await mountDeviceCopy(true);
  await offlinePage.getByRole('button', { name: 'Download for offline use' }).click();
  await offlinePage.getByRole('img', { name: 'On this device' }).waitFor();
  assert.equal(await offlinePage.evaluate(() => window.fixtureDownloadCalls), 1);
  await offlinePage.evaluate(() => {
    window.fixtureDownloadCalls = 0;
    window.Ultima.cloudFiles.download = async () => { window.fixtureDownloadCalls++; throw new Error('Synthetic provider offline'); };
  });
  await offlinePage.getByRole('img', { name: 'On this device' }).waitFor();
  const [devicePreview] = await Promise.all([offlineCtx.waitForEvent('page'), offlinePage.getByRole('button', { name: 'Open device-notes.txt' }).click()]);
  await devicePreview.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  const deviceText = devicePreview.locator('pre.textview');
  await deviceText.waitFor({ state: 'visible' });
  assert.equal(await deviceText.textContent(), TEXT);
  assert.equal(devicePreview.frames().length, 1);
  assert.equal(await offlinePage.evaluate(() => window.fixtureDownloadCalls), 0);
  if (process.env.SHOTS) await devicePreview.screenshot({ path: process.env.SHOTS + '/d08-inert-text-device-copy-mobile.png' });
  await offlineCtx.close();
  console.log('ok: the saved device copy reopened without contacting the simulated provider');
  console.log('B15/D08 cloud-preview: all checks passed');
} finally {
  if (offlineBrowser) await offlineBrowser.close();
  await browser.close();
}
