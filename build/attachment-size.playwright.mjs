/* B26: an attachment that cannot fit must be refused before FileReader
   starts reading it into memory, while the exact 2,800,000-character
   data-URL limit and the shrinkable-image path stay as they were. That
   includes the legacy fallback used when createImageBitmap is absent or
   rejects the image: a metadata-only 500 MiB fake is refused with zero
   reads there too, while a valid 5.76 MB BMP still downscales through
   the legacy HTML image path instead of being refused. The fallback gate
   is dimension-derived (header slice only, no blanket input cap): a
   1920x1500 BMP of 8,640,054 bytes downscales in both fallback modes,
   while a huge-dimension header is refused before any full read.
   Synthetic files only; no account, cloud or real data is touched. Run:
     python3 -m http.server 8901     # from the repository root
     node build/attachment-size.playwright.mjs */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Local app only');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 }, serviceWorkers: 'block' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base.href);
  await page.waitForFunction(() => window.Ultima && Ultima.outline && Ultima.outline.readMedia);

  const results = await page.evaluate(async () => {
    /* Instrumentation: count every FileReader read that actually starts. */
    window.__reads = 0; window.__readSizes = []; window.__slices = [];
    for (const m of ['readAsDataURL', 'readAsArrayBuffer', 'readAsText', 'readAsBinaryString']) {
      const orig = FileReader.prototype[m];
      if (orig) FileReader.prototype[m] = function (...args) { window.__reads++; window.__readSizes.push(args[0] && args[0].size); return orig.apply(this, args); };
    }
    const origSlice = Blob.prototype.slice;
    Blob.prototype.slice = function (a, b, t) { window.__slices.push([a || 0, b === undefined ? this.size : b]); return origSlice.call(this, a, b, t); };
    async function attempt(label, file) {
      window.__reads = 0; window.__readSizes = []; window.__slices = [];
      try {
        const m = await Ultima.outline.readMedia(file);
        return { label, size: file.size, type: file.type, ok: true, name: m.name, mime: m.mime, dataLen: m.data.length, dataPrefix: m.data.slice(0, 30), reads: window.__reads, readSizes: window.__readSizes.slice(), slices: window.__slices.slice() };
      } catch (e) {
        return { label, size: file.size, type: file.type, ok: false, code: e.code || '', message: e.message, reads: window.__reads, readSizes: window.__readSizes.slice(), slices: window.__slices.slice() };
      }
    }
    const out = [];
    const big = new Uint8Array(2200000);   /* data URL would be ~2,933,359 chars, over the 2,800,000 limit */
    out.push(await attempt('oversized-text', new File([big], 'big.txt', { type: 'text/plain' })));
    out.push(await attempt('oversized-gif', new File([big], 'big.gif', { type: 'image/gif' })));
    out.push(await attempt('oversized-undecodable-png', new File([big], 'big.png', { type: 'image/png' })));
    /* Exact boundary: prefix "data:text/plainx;base64," is 24 chars and
       2,099,982 bytes encode to 2,799,976, so the data URL is exactly
       2,800,000; three more bytes make it 2,800,004. */
    out.push(await attempt('exact-limit', new File([new Uint8Array(2099982)], 'exact.bin', { type: 'text/plainx' })));
    out.push(await attempt('just-over-limit', new File([new Uint8Array(2099985)], 'over.bin', { type: 'text/plainx' })));
    out.push(await attempt('oversized-no-type', new File([big], 'big.bin')));
    out.push(await attempt('small-text', new File(['hello'], 'small.txt', { type: 'text/plain' })));
    out.push(await attempt('small-no-type', new File(['hello'], 'small.bin')));
    const pc = document.createElement('canvas'); pc.width = 64; pc.height = 48;
    pc.getContext('2d').fillStyle = '#c33'; pc.getContext('2d').fillRect(0, 0, 64, 48);
    const pngBlob = await new Promise(r => pc.toBlob(r, 'image/png'));
    out.push(await attempt('small-png', new File([pngBlob], 'dot.png', { type: 'image/png' })));
    /* A large but shrinkable raster (1600x1200 BMP, ~5.76 MB raw) must
       still be accepted after shrinking, as it was before B26. */
    const w = 1600, h = 1200, px = w * h * 3, buf = new ArrayBuffer(54 + px), dv = new DataView(buf), u8 = new Uint8Array(buf);
    u8[0] = 0x42; u8[1] = 0x4d; dv.setUint32(2, 54 + px, true); dv.setUint32(10, 54, true);
    dv.setUint32(14, 40, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true);
    dv.setUint16(26, 1, true); dv.setUint16(28, 24, true); dv.setUint32(34, px, true);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 54 + (y * w + x) * 3;
      u8[i] = x % 256; u8[i + 1] = y % 256; u8[i + 2] = (x + y) % 256;
    }
    out.push(await attempt('large-shrinkable-bmp', new File([buf], 'photo.bmp', { type: 'image/bmp' })));
    function makeBmp(w2, h2) {
      const px2 = w2 * h2 * 3, b2 = new ArrayBuffer(54 + px2), d2 = new DataView(b2), u2 = new Uint8Array(b2);
      u2[0] = 0x42; u2[1] = 0x4d; d2.setUint32(2, 54 + px2, true); d2.setUint32(10, 54, true);
      d2.setUint32(14, 40, true); d2.setInt32(18, w2, true); d2.setInt32(22, h2, true);
      d2.setUint16(26, 1, true); d2.setUint16(28, 24, true); d2.setUint32(34, px2, true);
      for (let i = 54; i < u2.length; i++) u2[i] = (i * 31) % 256;
      return b2;
    }
    const bmp1920 = makeBmp(1920, 1500);   /* 8,640,054 bytes: over the old 6,553,600 fallback cap */
    /* Header-only PNG claiming 30000x30000 (900 MP decoded): tiny file,
       refused from the header slice before any full read/decode. */
    function hugeDimPng() {
      const b = new Uint8Array(57), d = new DataView(b.buffer);
      b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      d.setUint32(8, 13); b.set([0x49, 0x48, 0x44, 0x52], 12);   /* IHDR */
      d.setUint32(16, 30000); d.setUint32(20, 30000); b[24] = 8; b[25] = 6;
      d.setUint32(33, 0); b.set([0x49, 0x45, 0x4e, 0x44], 37);   /* IEND (crc ignored by the gate) */
      return new File([b], 'huge-dim.png', { type: 'image/png' });
    }
    /* Noisy 1600x1200 PNG (~5.7 MB, incompressible): dimension bound is
       the raw RGBA size, so it must still downscale via the fallback. */
    const nc = document.createElement('canvas'); nc.width = 1600; nc.height = 1200;
    const nctx = nc.getContext('2d'), nid = nctx.createImageData(1600, 1200);
    for (let i = 0; i < nid.data.length; i += 65536) crypto.getRandomValues(nid.data.subarray(i, Math.min(i + 65536, nid.data.length)));
    for (let i = 3; i < nid.data.length; i += 4) nid.data[i] = 255;
    nctx.putImageData(nid, 0, 0);
    const noisyPng = await new Promise(r => nc.toBlob(r, 'image/png'));
    const noisyJpeg = await new Promise(r => nc.toBlob(r, 'image/jpeg', 1));
    const noisyWebp = await new Promise(r => nc.toBlob(r, 'image/webp', 1));

    /* Legacy fallback: createImageBitmap absent, then rejecting. The
       500 MiB PNG is metadata only (a small real PNG whose size property
       is overridden); no file that large is ever created or read. */
    const realCIB = window.createImageBitmap;
    function fake500MiBPng() {
      const f = new File([pngBlob], 'huge.png', { type: 'image/png' });
      Object.defineProperty(f, 'size', { value: 500 * 1024 * 1024 });
      return f;
    }
    window.createImageBitmap = undefined;
    out.push(await attempt('fallback-500mib-png-no-cib', fake500MiBPng()));
    out.push(await attempt('fallback-large-bmp-no-cib', new File([buf], 'photo.bmp', { type: 'image/bmp' })));
    out.push(await attempt('fallback-bmp1920-no-cib', new File([bmp1920], 'photo1920.bmp', { type: 'image/bmp' })));
    out.push(await attempt('fallback-huge-dim-no-cib', hugeDimPng()));
    out.push(await attempt('fallback-noisy-png-no-cib', new File([noisyPng], 'noise.png', { type: 'image/png' })));
    out.push(await attempt('fallback-noisy-jpeg-no-cib', new File([noisyJpeg], 'noise.jpg', { type: 'image/jpeg' })));
    out.push(await attempt('fallback-noisy-webp-no-cib', new File([noisyWebp], 'noise.webp', { type: 'image/webp' })));
    out.push(await attempt('fallback-small-png-no-cib', new File([pngBlob], 'dot.png', { type: 'image/png' })));
    out.push(await attempt('exact-limit-fallback', new File([new Uint8Array(2099982)], 'exact.bin', { type: 'text/plainx' })));
    out.push(await attempt('just-over-limit-fallback', new File([new Uint8Array(2099985)], 'over.bin', { type: 'text/plainx' })));
    window.createImageBitmap = () => Promise.reject(new Error('native decode failed'));
    out.push(await attempt('fallback-500mib-png-cib-rejects', fake500MiBPng()));
    out.push(await attempt('fallback-large-bmp-cib-rejects', new File([buf], 'photo.bmp', { type: 'image/bmp' })));
    out.push(await attempt('fallback-bmp1920-cib-rejects', new File([bmp1920], 'photo1920.bmp', { type: 'image/bmp' })));
    out.push(await attempt('fallback-huge-dim-cib-rejects', hugeDimPng()));
    out.push(await attempt('fallback-small-png-cib-rejects', new File([pngBlob], 'dot.png', { type: 'image/png' })));
    window.createImageBitmap = realCIB;
    return out;
  });

  for (const r of results) console.log(JSON.stringify(r));
  const by = Object.fromEntries(results.map(r => [r.label, r]));

  for (const label of ['oversized-text', 'oversized-gif', 'just-over-limit', 'oversized-no-type',
                       'fallback-500mib-png-no-cib', 'fallback-500mib-png-cib-rejects', 'just-over-limit-fallback',
                       'fallback-huge-dim-no-cib', 'fallback-huge-dim-cib-rejects']) {
    assert.equal(by[label].ok, false, label + ' is refused');
    assert.equal(by[label].code, 'MEDIA_TOO_BIG', label + ' keeps the MEDIA_TOO_BIG code');
    assert.equal(by[label].message, 'Files up to about 2 MB can be kept. This one is bigger.', label + ' keeps the message');
    assert.equal(by[label].reads, 0, label + ' is refused before any FileReader read starts');
  }
  /* Undecodable oversized image: native decode rejects and the header
     slice is not a parseable image header, so it is refused before any
     full read rather than kept over the limit. */
  assert.equal(by['oversized-undecodable-png'].ok, false, 'oversized-undecodable-png is refused');
  assert.equal(by['oversized-undecodable-png'].code, 'MEDIA_TOO_BIG');
  assert.equal(by['oversized-undecodable-png'].reads, 0, 'oversized-undecodable-png is refused from its header slice');
  for (const label of ['fallback-500mib-png-no-cib', 'fallback-500mib-png-cib-rejects',
                       'fallback-huge-dim-no-cib', 'fallback-huge-dim-cib-rejects']) {
    assert.ok(by[label].slices.every(([a, b]) => b - a <= 65536), label + ' reads only a bounded header slice');
  }
  assert.equal(by['exact-limit'].ok, true, 'a data URL of exactly 2,800,000 is still accepted');
  assert.equal(by['exact-limit'].dataLen, 2800000, 'exact-limit data URL length');
  assert.equal(by['small-text'].ok, true, 'small valid attachment is accepted');
  assert.equal(by['small-text'].mime, 'text/plain');
  assert.equal(by['small-text'].dataPrefix, 'data:text/plain;base64,aGVsbG8');
  assert.equal(by['small-text'].dataLen, 31);
  assert.equal(by['small-no-type'].ok, true, 'small typeless attachment is accepted');
  assert.equal(by['small-no-type'].mime, 'application/octet-stream');
  assert.equal(by['small-png'].ok, true, 'small valid image is accepted');
  assert.ok(by['small-png'].dataLen <= 2800000, 'small png within the limit');
  assert.equal(by['large-shrinkable-bmp'].ok, true, 'large shrinkable image is still accepted after shrinking');
  assert.equal(by['large-shrinkable-bmp'].mime, 'image/jpeg');
  assert.ok(by['large-shrinkable-bmp'].dataLen <= 2800000, 'shrunk image within the limit');
  assert.equal(by['large-shrinkable-bmp'].reads, 0, 'large shrinkable image is never read as a data URL');
  for (const label of ['fallback-large-bmp-no-cib', 'fallback-large-bmp-cib-rejects']) {
    assert.equal(by[label].ok, true, label + ': valid 5.76 MB BMP still downscales via the legacy path');
    assert.equal(by[label].mime, 'image/jpeg', label + ' shrinks to jpeg');
    assert.ok(by[label].dataLen <= 2800000, label + ' shrunk image within the limit');
    assert.equal(by[label].reads, 1, label + ' uses exactly one bounded legacy read');
  }
  for (const label of ['fallback-small-png-no-cib', 'fallback-small-png-cib-rejects']) {
    assert.equal(by[label].ok, true, label + ': small valid image is accepted via the legacy path');
    assert.ok(by[label].dataLen <= 2800000, label + ' within the limit');
  }
  for (const label of ['fallback-bmp1920-no-cib', 'fallback-bmp1920-cib-rejects']) {
    assert.equal(by[label].size, 8640054, label + ' is the 8,640,054-byte BMP');
    assert.equal(by[label].ok, true, label + ': 1920x1500 BMP downscales via the legacy path (no blanket input cap)');
    assert.equal(by[label].mime, 'image/jpeg', label + ' shrinks to jpeg');
    assert.ok(by[label].dataLen <= 2800000, label + ' shrunk image within the limit');
    assert.equal(by[label].reads, 1, label + ' uses exactly one legacy read, after the header gate');
    assert.deepEqual(by[label].readSizes, [8640054], label + ' read is the dimension-bounded file itself');
  }
  assert.equal(by['fallback-noisy-png-no-cib'].ok, true, 'noisy 1600x1200 PNG downscales via the legacy path');
  assert.ok(by['fallback-noisy-png-no-cib'].size > 2800000, 'noisy png starts over the kept limit');
  assert.ok(by['fallback-noisy-png-no-cib'].dataLen <= 2800000, 'noisy png shrunk within the limit');
  for (const label of ['fallback-noisy-jpeg-no-cib', 'fallback-noisy-webp-no-cib']) {
    assert.equal(by[label].ok, true, label + ': large noisy image downscales via the legacy path');
    assert.ok(by[label].dataLen <= 2800000, label + ' shrunk within the limit');
  }
  assert.equal(by['exact-limit-fallback'].ok, true, 'fallback: a data URL of exactly 2,800,000 is still accepted');
  assert.equal(by['exact-limit-fallback'].dataLen, 2800000, 'fallback exact-limit data URL length');
  assert.deepEqual(errors, [], 'no page errors');
  console.log('PASS B26 (rework 2): oversized attachments (incl. metadata-only 500 MiB in the legacy fallback) are refused with zero FileReader reads; exact-limit, small and large-shrinkable attachments are still accepted, and the 5.76 MB BMP downscales via the legacy path when native decode is absent or rejects.');
} finally {
  await browser.close();
}
