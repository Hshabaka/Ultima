/* Ultima end-to-end UI checks (Playwright). Proof for the cloud-file behaviors: viewer, rename,
   offline open, instant delete, row/badge treatment - for OneDrive (S1-S6, desktop) and Dropbox (S7).
   Not part of CI and not served. Run locally:
     python3 -m http.server 8901     # from the repository root
     SHOTS=/tmp node build/ui.playwright.mjs
   Uses synthetic files and mocked providers only; never a real account. */
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
import assert from 'node:assert/strict';

const SHOTS = process.env.SHOTS || '/downloads';
const BASE = process.env.BASE || 'http://localhost:8901';
const calls = [];

/* Synthetic files (never user data) */
const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 62>>stream
BT /F1 18 Tf 30 100 Td (Ultima synthetic test page) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`);

/* Cloud file state the mocks serve */
const files = {
  'od-file-1': { id: 'od-file-1', name: 'report.pdf', size: PDF.length, eTag: '"v1"', file: {}, parentReference: { id: 'od-folder' }, bytes: PDF, ctype: 'application/pdf' },
  'od-file-2': { id: 'od-file-2', name: 'photo.png', size: 0, eTag: '"v1"', file: {}, parentReference: { id: 'od-folder' }, bytes: null, ctype: 'image/png' },
  'od-file-3': { id: 'od-file-3', name: 'old-scan.pdf', size: PDF.length, eTag: '"v1"', file: {}, parentReference: { id: 'od-folder' }, bytes: PDF, ctype: 'application/pdf' }
};
const deleted = {};

const json = (o, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(o) });

function graphRoute(route) {
  const u = new URL(route.request().url()), m = route.request().method(), p = u.pathname;
  calls.push(m + ' ' + p + (u.search ? u.search.replace(/%20/g, ' ').slice(0, 60) : ''));
  if (p.endsWith('/special/approot')) return route.fulfill(json({ id: 'od-folder', folder: {} }));
  if (p.includes('/delta')) return route.fulfill(json({ value: [], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/me/drive/special/approot/delta?token=t1' }));
  if (p.endsWith(':/Cloud%20files:') || p.endsWith(':/Cloud files:')) return route.fulfill(json({ id: 'od-folder', folder: {} }));
  const im = p.match(/\/items\/(od-file-\d)$/);
  if (im && m === 'GET') {
    const f = files[im[1]];
    if (!f || deleted[im[1]]) return route.fulfill(json({ error: { code: 'itemNotFound' } }, 404));
    const out = { id: f.id, name: f.name, size: f.size, eTag: f.eTag, file: {}, parentReference: f.parentReference };
    if (!u.searchParams.has('$select')) out['@microsoft.graph.downloadUrl'] = 'https://test.1drv.com/dl/' + f.id;
    return route.fulfill(json(out));
  }
  if (im && m === 'PATCH') {
    const f = files[im[1]], body = JSON.parse(route.request().postData());
    assert.equal(route.request().headers()['if-match'], f.eTag, 'PATCH carries the fresh eTag');
    calls.push('PATCH-BODY ' + JSON.stringify(body));
    f.name = body.name; f.eTag = '"v' + (parseInt(f.eTag.slice(2, -1)) + 1) + '"';
    return route.fulfill(json({ id: f.id, name: f.name, size: f.size, eTag: f.eTag, file: {}, parentReference: f.parentReference }));
  }
  if (im && m === 'DELETE') {
    const f = files[im[1]];
    assert.equal(route.request().headers()['if-match'], f.eTag, 'DELETE carries the fresh eTag');
    deleted[im[1]] = true;
    return route.fulfill({ status: 204 });
  }
  if (p.includes('createUploadSession')) return route.fulfill(json({ uploadUrl: 'https://test.1drv.com/up' }));
  if (m === 'PUT' && p.endsWith('/content')) {
    const body = route.request().postDataBuffer() || Buffer.alloc(0);
    return route.fulfill(json({ id: 'w-' + encodeURIComponent(p), name: 'x.json', size: body.length, eTag: '"wv1"', file: {} }));
  }
  return route.fulfill(json({ error: { code: 'unmocked', path: p, m } }, 500));
}

async function routeAll(ctx) {
  await ctx.route('https://graph.microsoft.com/**', graphRoute);
  await ctx.route('https://test.1drv.com/**', route => {
    const u = new URL(route.request().url());
    calls.push(route.request().method() + ' ' + u.hostname + u.pathname);
    const dm = u.pathname.match(/^\/dl\/(od-file-\d)$/);
    if (dm && route.request().method() === 'GET') {
      const f = files[dm[1]];
      return route.fulfill({ status: 200, contentType: f.ctype, body: f.bytes });
    }
    if (u.pathname === '/up' && route.request().method() === 'PUT') {
      const body = route.request().postDataBuffer() || Buffer.alloc(0);
      return route.fulfill(json({ id: 'w-up', name: 'x.json', size: body.length, eTag: '"wv1"', file: {} }, 201));
    }
    return route.fulfill({ status: 500, body: 'unmocked 1drv' });
  });
  await ctx.route('https://login.microsoftonline.com/**', route => route.fulfill({ status: 500, body: 'auth not expected' }));
}

async function boot(ctx) {
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'fake-od', refresh: 'r', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.od.account', JSON.stringify({ email: 'hossam@example.com', name: 'Hossam' }));
    localStorage.setItem('ultima.sync', '0');
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error') console.log('PAGE[error]', m.text().slice(0, 200)); });
  await page.goto(BASE + '/');
  await page.waitForSelector('#dock-composer', { timeout: 20000 });
  return page;
}

async function waitSW(page) {
  const ok = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    await navigator.serviceWorker.ready;
    var v = (await (await fetch('files.json', { cache: 'no-store' })).json()).v;
    for (var i = 0; i < 60; i++) {
      const key = new URL('__current-release__', location.href);
      if (await caches.has('ult-release-pointer-v2')) {
        const pointer = await (await caches.open('ult-release-pointer-v2')).match(key);
        if (pointer && (await pointer.text()).startsWith('ult-release-v2-' + v + '-')) return v;
      }
      await new Promise(r => setTimeout(r, 250));
    }
    return false;
  });
  assert.ok(ok, 'service worker cached the app set');
  return ok;
}

function shotPath(n) { return SHOTS + '/u2-' + n + '.png'; }

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });

/* Make the synthetic image first: a real 1600x900 PNG produced by the browser itself. */
{
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const p = await ctx.newPage();
  await p.setContent('<div style="width:1600px;height:900px;background:linear-gradient(135deg,#0364b8,#50c9f5 55%,#ffd75e);display:grid;place-items:center"><span style="font:700 90px sans-serif;color:#fff">SYNTH 1600x900</span></div>');
  files['od-file-2'].bytes = await p.screenshot();
  files['od-file-2'].size = files['od-file-2'].bytes.length;
  await ctx.close();
}
const PDFLEN = PDF.length, PNGLEN = files['od-file-2'].size;

/* ================= PHONE ================= */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 } });
  await installPostEnrollmentFixture(ctx);
  await routeAll(ctx);
  const page = await boot(ctx);
  const ids = await page.evaluate(async (sizes) => {
    var U = window.Ultima, out = {};
    var mk = async (title, fid, size) => {
      var n = await U.tree.create({ title: title });
      await U.tree.patch(n.id, { t: 'cloud', cloud: { provider: 'od', id: fid, name: title, rev: '"v1"', size: size } });
      return n.id;
    };
    out.n1 = await mk('report.pdf', 'od-file-1', sizes[0]);
    out.n2 = await mk('photo.png', 'od-file-2', sizes[1]);
    out.n3 = await mk('old-scan.pdf', 'od-file-3', sizes[0]);
    await U.cloudUI.remember({ provider: 'od', id: 'od-file-3', name: 'old-scan.pdf', rev: '"v1"', size: sizes[0] }, 'Home');
    return out;
  }, [PDFLEN, PNGLEN]);
  await page.evaluate(() => window.Ultima.go('h/nd'));
  await page.waitForSelector('.cl-line', { timeout: 20000 });
  await page.waitForTimeout(400);

  /* S1: slim row, no status text, badge ring, tight spacing */
  const row = await page.evaluate(() => {
    var w = document.querySelector('.oitem[data-id] .cl-line');
    var dl = w.querySelector('.cl-ibtn[aria-label="Download for offline use"]');
    var st = w.querySelector('.cl-status');
    var dot = w.closest('.oline').querySelector('.seldot');
    var r = e => e.getBoundingClientRect();
    return {
      height: r(w).height,
      gapDlPencil: r(st).left - r(dl).right,
      gapPencilDot: r(dot).left - r(st).right,
      textStatus: !!w.querySelector('.cl-detail'),
      badgeHasCloud: !!st.querySelector('.cl-badge svg'),
      badgeLabel: st.querySelector('.cl-badge').getAttribute('aria-label'),
      rowText: w.textContent
    };
  });
  assert.equal(row.textStatus, false, 'no text status on the row');
  assert.equal(row.badgeHasCloud, true, 'badge icon present');
  assert.equal(row.badgeLabel, 'Cloud only');
  assert.ok(!row.rowText.includes('Cloud only'), 'row has no status words');
  assert.ok(row.height <= 44, 'row is slim, got ' + row.height);
  assert.ok(row.gapDlPencil <= 10 && row.gapPencilDot <= 14, 'controls close together: ' + JSON.stringify(row));
  await page.screenshot({ path: shotPath('01-row-phone') });
  console.log('S1 ok:', JSON.stringify(row));

  /* S2: PDF opens the full-window viewer */
  const pWait = ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null);
  await page.click('.oitem[data-id="' + ids.n1 + '"] .cl-open');
  const pdfPage = await pWait;
  if (!pdfPage) {
    const st = await page.evaluate(() => {
      var b = document.getElementById('sets');
      return { modal: b.hidden ? '(hidden)' : b.textContent.slice(0, 300), pagesNote: 'none' };
    });
    console.log('S2 DEBUG', JSON.stringify(st), 'pages:', ctx.pages().length, 'calls:', calls.filter(c => c.includes('od-file-1') || c.includes('1drv')).join(' | '));
    throw new Error('no viewer page');
  }
  await pdfPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  assert.ok(pdfPage.url().startsWith(BASE + '/viewer.html?src=blob%3A'), 'viewer page with blob: ' + pdfPage.url());
  assert.ok(decodeURIComponent(pdfPage.url()).includes('type=application/pdf'));
  await pdfPage.waitForSelector('.pdfwrap canvas', { timeout: 15000 });
  await pdfPage.waitForTimeout(1500);
  const v = await pdfPage.evaluate(() => {
    var wrap = document.querySelector('.pdfwrap');
    var c = document.querySelector('.pdfwrap canvas');
    var r = c.getBoundingClientRect();
    var g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    var dark = 0, tot = 0;
    for (var i = 0; i < g.length; i += 409 * 4) { tot++; if (!(g[i] > 235 && g[i+1] > 235 && g[i+2] > 235)) dark++; }
    return { w: innerWidth, h: innerHeight, cw: r.width, ch: r.height, wh: wrap.getBoundingClientRect().height, title: document.title, darkPct: Math.round(dark / tot * 10000) / 100 };
  });
  assert.equal(v.title, 'report.pdf');
  assert.ok(v.wh >= v.h - 2 && v.cw >= v.w - 2, 'pdf canvas fills the window width: ' + JSON.stringify(v));
  assert.ok(v.darkPct > 0.05, 'pdf canvas has rendered glyphs (not blank): ' + JSON.stringify(v));
  await pdfPage.screenshot({ path: shotPath('02-pdf-viewer-phone') });
  await pdfPage.close();
  console.log('S2 ok:', JSON.stringify(v));

  /* S3: image fits the screen, no crop or stretch */
  const [imgPage] = await Promise.all([
    ctx.waitForEvent('page'),
    page.click('.oitem[data-id="' + ids.n2 + '"] .cl-open')
  ]);
  await imgPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await imgPage.waitForSelector('img.view', { timeout: 10000 });
  const im = await imgPage.evaluate(async () => {
    var i = document.querySelector('img.view');
    if (!i.complete) await new Promise(r => { i.onload = r; i.onerror = r; });
    var b = i.getBoundingClientRect();
    return { w: innerWidth, h: innerHeight, bw: b.width, bh: b.height, fit: getComputedStyle(i).objectFit, nw: i.naturalWidth, nh: i.naturalHeight, complete: i.complete };
  });
  assert.equal(im.complete, true); assert.equal(im.nw, 1600); assert.equal(im.nh, 900);
  assert.equal(im.fit, 'contain');
  assert.ok(im.bh >= im.h - 2 && im.bw >= im.w - 2, 'image element fills the window');
  await imgPage.screenshot({ path: shotPath('03-image-viewer-phone') });
  await imgPage.close();
  console.log('S3 ok:', JSON.stringify(im));

  /* S5: rename dialog keeps the extension unless it is edited */
  await page.click('.oitem[data-id="' + ids.n1 + '"] .cl-status .cl-ibtn');
  await page.waitForSelector('.cl-renrow', { timeout: 10000 });
  const dlg = await page.evaluate(() => {
    var base = document.querySelector('.cl-renrow .cl-rename:not(.cl-renext)');
    var ext = document.querySelector('.cl-rename.cl-renext');
    var bw = base.getBoundingClientRect().width, ew = ext.getBoundingClientRect().width;
    return { base: base.value, ext: ext.value, bw: bw, ew: ew };
  });
  assert.deepEqual({ base: dlg.base, ext: dlg.ext }, { base: 'report', ext: 'pdf' });
  assert.ok(dlg.bw > dlg.ew * 2, 'name field much wider than extension: ' + JSON.stringify(dlg));
  await page.screenshot({ path: shotPath('04-rename-phone') });
  await page.fill('.cl-renrow .cl-rename:not(.cl-renext)', 'minutes');
  await page.click('#sets .ubtn.pri');
  await page.waitForTimeout(800);
  assert.ok(calls.includes('PATCH-BODY {"name":"minutes.pdf"}'), 'extension preserved: ' + calls.filter(c => c.startsWith('PATCH')).join(' | '));
  const t1 = await page.evaluate(async (id) => { var n = (await window.Ultima.tree.load()).get(id); return n && n.cloud; }, ids.n1);
  assert.equal(t1.name, 'minutes.pdf'); assert.equal(t1.rev, '"v2"');
  /* now change the extension on purpose */
  await page.click('.oitem[data-id="' + ids.n1 + '"] .cl-status .cl-ibtn');
  await page.waitForSelector('.cl-renrow', { timeout: 10000 });
  await page.fill('.cl-rename.cl-renext', 'txt');
  await page.click('#sets .ubtn.pri');
  await page.waitForTimeout(800);
  assert.ok(calls.includes('PATCH-BODY {"name":"minutes.txt"}'), 'extension change goes through when edited');
  console.log('S5 ok: rename keeps .pdf unless edited; edited .txt applied');

  /* S4: a downloaded copy opens with the network fully off */
  await waitSW(page);
  await page.click('.oitem[data-id="' + ids.n2 + '"] .cl-ibtn[aria-label="Download for offline use"]');
  await page.waitForSelector('.oitem[data-id="' + ids.n2 + '"] .cl-status.local', { timeout: 15000 });
  const cached = await page.evaluate(async () => (await (await caches.open('ult-device-cloudfiles-v1')).keys()).length);
  assert.equal(cached, 1, 'one file on the device');
  await page.screenshot({ path: shotPath('05-downloaded-phone') });
  await ctx.setOffline(true);
  const [offPage] = await Promise.all([
    ctx.waitForEvent('page'),
    page.click('.oitem[data-id="' + ids.n2 + '"] .cl-open')
  ]);
  await offPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await offPage.waitForSelector('img.view', { timeout: 15000 });
  const off = await offPage.evaluate(async () => {
    var i = document.querySelector('img.view');
    if (!i.complete) await new Promise(r => { i.onload = r; i.onerror = r; });
    return { nw: i.naturalWidth, nh: i.naturalHeight, complete: i.complete, online: navigator.onLine };
  });
  assert.equal(off.complete, true); assert.equal(off.nw, 1600);
  await offPage.screenshot({ path: shotPath('06-offline-open-phone') });
  await offPage.close();
  await ctx.setOffline(false);
  console.log('S4 ok: downloaded file opens with network off', JSON.stringify(off));

  /* S6: Delete from OneDrive removes cloud file, device copy, line and saved link - nothing restorable */
  await page.click('.oitem[data-id="' + ids.n3 + '"] .cl-ibtn[aria-label="Download for offline use"]');
  await page.waitForSelector('.oitem[data-id="' + ids.n3 + '"] .cl-status.local', { timeout: 15000 });
  await page.click('.oitem[data-id="' + ids.n3 + '"] .seldot');
  await page.waitForSelector('#seldel', { timeout: 10000 });
  await page.click('#seldel');
  await page.waitForSelector('#sets .cl-action.cl-danger', { timeout: 10000 });
  await page.screenshot({ path: shotPath('07-delete-scope-phone') });
  await page.click('#sets .cl-action.cl-danger');
  /* No confirmation dialog anymore: the delete must start immediately. */
  await page.waitForFunction(() => !document.querySelector('#sets') || !document.querySelector('#sets .ubtn'), { timeout: 10000 });
  await page.waitForTimeout(1200);
  assert.ok(calls.some(c => c === 'DELETE /v1.0/me/drive/items/od-file-3'), 'cloud DELETE called: ' + calls.join(' | '));
  const after = await page.evaluate(async (id) => {
    var U = window.Ultima;
    var keys = await (await caches.open('ult-device-cloudfiles-v1')).keys();
    var links = await U.data.list('/cloud-links/');
    var rec = await U.data.read('/nodes/' + id + '.json');
    var inDom = !!document.querySelector('.oitem[data-id="' + id + '"]');
    return { cacheLeft: keys.length, savedLinks: links.length, nodeRecord: rec, inDom: inDom };
  }, ids.n3);
  assert.equal(after.savedLinks, 0, 'saved link removed');
  assert.equal(after.nodeRecord, null, 'line fully purged - no Deleted pages entry to restore');
  assert.equal(after.inDom, false, 'line removed from the page');
  assert.equal(after.cacheLeft, 1, 'its device copy removed; the other download untouched');
  console.log('S6 ok:', JSON.stringify(after));
  await ctx.close();
}

/* ================= DROPBOX PARITY (S7) ================= */
/* Every behavior Hossam approved for OneDrive must work identically for Dropbox: same row with the
   source badge, download for offline, offline open, rename keeping the extension, instant delete. */
{
  const dbxState = { deleted: false, f: { '.tag': 'file', id: 'id:dbx-file-1', name: 'dbx-report.pdf', size: PDF.length, rev: 'abc123abc123', path_lower: '/cloud files/dbx-report.pdf' } };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 } });
  await installPostEnrollmentFixture(ctx);
  await routeAll(ctx);
  await ctx.route('https://api.dropboxapi.com/**', route => {
    const u = new URL(route.request().url()), p = u.pathname;
    const arg = route.request().postData() || '{}';
    calls.push('DBX ' + p.split('/2/')[1] + ' ' + arg.slice(0, 90));
    if (p.endsWith('/files/get_metadata')) {
      if (dbxState.deleted) return route.fulfill(json({ error_summary: 'path/not_found/' }, 409));
      return route.fulfill(json(dbxState.f));
    }
    if (p.endsWith('/files/move_v2')) {
      const a = JSON.parse(arg);
      assert.equal(a.from_path, 'id:dbx-file-1');
      assert.equal(a.autorename, false);
      const target = a.to_path.split('/').pop();
      dbxState.f = { '.tag': 'file', id: 'id:dbx-file-1', name: target, size: PDF.length, rev: 'def456def456', path_lower: '/cloud files/' + target.toLowerCase() };
      return route.fulfill(json({ metadata: dbxState.f }));
    }
    if (p.endsWith('/files/delete_v2')) {
      const a = JSON.parse(arg);
      assert.equal(a.path, 'id:dbx-file-1');
      assert.equal(a.parent_rev, dbxState.f.rev, 'delete carries the just-read rev');
      dbxState.deleted = true;
      return route.fulfill(json({}));
    }
    if (p.endsWith('/files/list_folder')) return route.fulfill(json({ entries: [], has_more: false }));
    return route.fulfill(json({ error_summary: 'unmocked ' + p }, 500));
  });
  await ctx.route('https://content.dropboxapi.com/**', route => {
    const u = new URL(route.request().url());
    calls.push('DBX-CONTENT ' + u.pathname);
    const hdr = route.request().headers()['dropbox-api-arg'];
    if (u.pathname.endsWith('/files/download')) {
      assert.equal(JSON.parse(hdr).path, 'rev:abc123abc123', 'download pins the known rev');
      /* Real Dropbox always answers octet-stream; the app must still open the PDF in the viewer
         from its extension, exactly like OneDrive, instead of downloading it to the phone. */
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: PDF });
    }
    return route.fulfill({ status: 500, body: 'unmocked content' });
  });
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.dbx.token', JSON.stringify({ access: 'fake-dbx', refresh: 'r', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.dbx.account', JSON.stringify({ email: 'hossam@example.com', name: 'Hossam' }));
  });
  const page = await boot(ctx);
  const ids = await page.evaluate(async (size) => {
    var U = window.Ultima, out = {};
    var mk = async (title, cloud) => {
      var n = await U.tree.create({ title: title });
      await U.tree.patch(n.id, { t: 'cloud', cloud: cloud });
      return n.id;
    };
    out.od = await mk('report.pdf', { provider: 'od', id: 'od-file-1', name: 'report.pdf', rev: '"v1"', size: size });
    out.dbx = await mk('dbx-report.pdf', { provider: 'dbx', id: 'id:dbx-file-1', name: 'dbx-report.pdf', rev: 'abc123abc123', size: size });
    return out;
  }, PDFLEN);
  await page.evaluate(() => window.Ultima.go('h/nd'));
  await page.waitForSelector('.cl-line', { timeout: 20000 });
  await page.waitForTimeout(400);

  /* identical row treatment: Dropbox brand in the label slot, cloud badge on the pencil, no box */
  const rowInfo = await page.evaluate((ids) => {
    var out = {};
    ['od', 'dbx'].forEach(function (k) {
      var row = document.querySelector('.oitem[data-id="' + ids[k] + '"] .cl-line');
      var cs = getComputedStyle(row);
      out[k] = {
        bg: cs.backgroundColor, border: cs.borderTopWidth,
        brand: !!row.querySelector('svg'), label: row.querySelector('.cl-label').textContent,
        badge: row.querySelector('.cl-badge [role], .cl-badge svg') ? row.querySelector('.cl-badge').getAttribute('aria-label') || row.querySelector('.cl-badge svg') ? true : false : false,
        badgeLabel: (row.querySelector('.cl-badge [aria-label]') || {}).ariaLabel || null
      };
    });
    return out;
  }, ids);
  ['od', 'dbx'].forEach(function (k) {
    assert.ok(rowInfo[k].bg === 'rgba(0, 0, 0, 0)' || rowInfo[k].bg === 'transparent', k + ' row has no fill: ' + rowInfo[k].bg);
    assert.equal(rowInfo[k].border, '0px', k + ' row has no box border');
    assert.ok(rowInfo[k].brand, k + ' row carries its brand mark');
    assert.ok(rowInfo[k].badge, k + ' row carries the source badge');
  });
  const dbxBrand = await page.evaluate((id) => !!document.querySelector('.oitem[data-id="' + id + '"] .cl-line svg .cl-dbmark, .oitem[data-id="' + id + '"] .cl-line .cl-dbmark'), ids.dbx);
  assert.ok(dbxBrand, 'Dropbox row shows the Dropbox mark');
  await page.screenshot({ path: shotPath('12-dbx-row-phone') });
  console.log('S7a ok: identical rows for OneDrive and Dropbox', JSON.stringify(rowInfo));

  /* online open: Dropbox answers octet-stream, but the extension routes to the viewer exactly like
     OneDrive, and nothing is pushed to the browser's downloads (the phone's Download folder) */
  const dlEvents = [];
  page.on('download', d => dlEvents.push(d.suggestedFilename()));
  const [viewPage] = await Promise.all([
    ctx.waitForEvent('page'),
    page.click('.oitem[data-id="' + ids.dbx + '"] .cl-open')
  ]);
  await viewPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await viewPage.waitForSelector('.pdfwrap canvas', { timeout: 20000 });
  assert.deepEqual(dlEvents, [], 'no browser download fired');
  await viewPage.screenshot({ path: shotPath('12b-dbx-online-viewer-phone') });
  await viewPage.close();
  console.log('S7a2 ok: Dropbox PDF opens in the viewer online, nothing downloaded to the phone');

  /* download for offline, badge flips to computer */
  await page.click('.oitem[data-id="' + ids.dbx + '"] .cl-ibtn[aria-label="Download for offline use"]');
  await page.waitForSelector('.oitem[data-id="' + ids.dbx + '"] .cl-status.local', { timeout: 15000 });
  assert.ok(calls.some(c => c === 'DBX-CONTENT /2/files/download'), 'Dropbox download called: ' + calls.filter(c => c.startsWith('DBX')).join(' | '));

  /* offline open renders the PDF (viewer + pdf.js come from the service worker cache) */
  await waitSW(page);
  await ctx.setOffline(true);
  const [offPage] = await Promise.all([
    ctx.waitForEvent('page'),
    page.click('.oitem[data-id="' + ids.dbx + '"] .cl-open')
  ]);
  await offPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  /* The canvas is attached before pdf.js finishes painting. Wait for the same
     nonblank pixel threshold that the assertion requires, not for attachment. */
  const painted = await offPage.waitForFunction(() => {
    var c = document.querySelector('.pdfwrap canvas');
    if (!c || !c.width || !c.height) return false;
    var x = c.getContext('2d'); var d = x.getImageData(0, 0, c.width, c.height).data;
    var dark = 0; for (var i = 0; i < d.length; i += 4) {
      if (d[i+3] && (d[i] < 240 || d[i+1] < 240 || d[i+2] < 240)) dark++;
    }
    var darkPct = +(100 * dark / (c.width * c.height)).toFixed(2);
    return darkPct > 1 ? { online: navigator.onLine, darkPct: darkPct } : false;
  }, null, { timeout: 20000, polling: 100 });
  const offD = await painted.jsonValue();
  await painted.dispose();
  assert.equal(offD.online, false);
  assert.ok(offD.darkPct > 1, 'Dropbox PDF renders offline, pixels: ' + JSON.stringify(offD));
  await offPage.screenshot({ path: shotPath('13-dbx-offline-pdf-phone') });
  await offPage.close();
  await ctx.setOffline(false);
  console.log('S7b ok: Dropbox file downloads and opens offline', JSON.stringify(offD));

  /* rename keeps the extension, calls move_v2, relinks the stored reference */
  await page.click('.oitem[data-id="' + ids.dbx + '"] .cl-status .cl-ibtn');
  await page.waitForSelector('.cl-renrow', { timeout: 10000 });
  const dd = await page.evaluate(() => ({
    base: document.querySelector('.cl-renrow .cl-rename:not(.cl-renext)').value,
    ext: document.querySelector('.cl-rename.cl-renext').value
  }));
  assert.deepEqual(dd, { base: 'dbx-report', ext: 'pdf' });
  await page.screenshot({ path: shotPath('14-dbx-rename-phone') });
  await page.fill('.cl-renrow .cl-rename:not(.cl-renext)', 'renamed-db');
  await page.click('#sets .ubtn.pri');
  await page.waitForTimeout(900);
  assert.ok(calls.some(c => c.indexOf('DBX files/move_v2') === 0 && c.indexOf('renamed-db.pdf') > 0), 'move_v2 to the new name: ' + calls.filter(c => c.startsWith('DBX')).join(' | '));
  const t2 = await page.evaluate(async (id) => { var n = (await window.Ultima.tree.load()).get(id); return n && n.cloud; }, ids.dbx);
  assert.equal(t2.name, 'renamed-db.pdf'); assert.equal(t2.rev, 'def456def456');
  console.log('S7c ok: Dropbox rename keeps .pdf and relinks');

  /* instant delete from Dropbox: no confirmation, everything purged */
  await page.click('.oitem[data-id="' + ids.dbx + '"] .seldot');
  await page.waitForSelector('#seldel', { timeout: 10000 });
  await page.click('#seldel');
  await page.waitForSelector('#sets .cl-action.cl-danger', { timeout: 10000 });
  await page.screenshot({ path: shotPath('15-dbx-delete-scope-phone') });
  await page.click('#sets .cl-action.cl-danger');
  await page.waitForFunction(() => !document.querySelector('#sets') || !document.querySelector('#sets .ubtn'), { timeout: 10000 });
  await page.waitForTimeout(1200);
  assert.ok(calls.some(c => c.indexOf('DBX files/delete_v2') === 0), 'delete_v2 called: ' + calls.filter(c => c.startsWith('DBX')).join(' | '));
  const afterD = await page.evaluate(async (id) => {
    var U = window.Ultima;
    var keys = await (await caches.open('ult-device-cloudfiles-v1')).keys();
    var links = await U.data.list('/cloud-links/');
    var rec = await U.data.read('/nodes/' + id + '.json');
    return { cacheLeft: keys.length, savedLinks: links.length, nodeRecord: rec, inDom: !!document.querySelector('.oitem[data-id="' + id + '"]') };
  }, ids.dbx);
  assert.equal(afterD.savedLinks, 0, 'dbx saved link removed');
  assert.equal(afterD.nodeRecord, null, 'dbx line fully purged');
  assert.equal(afterD.inDom, false, 'dbx line removed from the page');
  assert.equal(afterD.cacheLeft, 0, 'dbx device copy removed');
  assert.deepEqual(dlEvents, [], 'still no browser download after the whole Dropbox flow');
  console.log('S7d ok: instant Dropbox delete purges everything', JSON.stringify(afterD));
  await ctx.close();
}

/* ================= DESKTOP ================= */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await installPostEnrollmentFixture(ctx);
  await routeAll(ctx);
  const page = await boot(ctx);
  const ids = await page.evaluate(async (sizes) => {
    var U = window.Ultima, out = {};
    var mk = async (title, fid, size) => {
      var n = await U.tree.create({ title: title });
      await U.tree.patch(n.id, { t: 'cloud', cloud: { provider: 'od', id: fid, name: title, rev: '"v1"', size: size } });
      return n.id;
    };
    out.n1 = await mk('report.pdf', 'od-file-1', sizes[0]);
    out.n2 = await mk('photo.png', 'od-file-2', sizes[1]);
    return out;
  }, [PDFLEN, PNGLEN]);
  await page.evaluate(() => window.Ultima.go('h/nd'));
  await page.waitForSelector('.cl-line', { timeout: 20000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: shotPath('09-row-desktop') });

  const [pdfPage] = await Promise.all([
    ctx.waitForEvent('page'),
    page.click('.oitem[data-id="' + ids.n1 + '"] .cl-open')
  ]);
  await pdfPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await pdfPage.waitForSelector('.pdfwrap canvas', { timeout: 15000 });
  await pdfPage.waitForTimeout(1500);
  const v = await pdfPage.evaluate(() => {
    var wrap = document.querySelector('.pdfwrap');
    var c = document.querySelector('.pdfwrap canvas');
    var r = c.getBoundingClientRect();
    var g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    var dark = 0, tot = 0;
    for (var i = 0; i < g.length; i += 409 * 4) { tot++; if (!(g[i] > 235 && g[i+1] > 235 && g[i+2] > 235)) dark++; }
    return { w: innerWidth, h: innerHeight, cw: r.width, wh: wrap.getBoundingClientRect().height, darkPct: Math.round(dark / tot * 10000) / 100 };
  });
  assert.ok(v.wh >= v.h - 2 && v.cw >= v.w - 2, 'desktop viewer fills the window: ' + JSON.stringify(v));
  assert.ok(v.darkPct > 0.05, 'desktop pdf canvas has rendered glyphs: ' + JSON.stringify(v));
  await pdfPage.screenshot({ path: shotPath('10-pdf-viewer-desktop') });
  await pdfPage.close();

  const [imgPage] = await Promise.all([
    ctx.waitForEvent('page'),
    page.click('.oitem[data-id="' + ids.n2 + '"] .cl-open')
  ]);
  await imgPage.waitForURL('**/viewer.html?*', { waitUntil: 'domcontentloaded' });
  await imgPage.waitForSelector('img.view', { timeout: 10000 });
  const im = await imgPage.evaluate(async () => {
    var i = document.querySelector('img.view');
    if (!i.complete) await new Promise(r => { i.onload = r; i.onerror = r; });
    var b = i.getBoundingClientRect();
    return { w: innerWidth, h: innerHeight, bw: b.width, bh: b.height, fit: getComputedStyle(i).objectFit, nw: i.naturalWidth };
  });
  assert.equal(im.fit, 'contain'); assert.equal(im.nw, 1600);
  assert.ok(im.bh >= im.h - 2 && im.bw >= im.w - 2);
  await imgPage.screenshot({ path: shotPath('11-image-viewer-desktop') });
  await imgPage.close();
  console.log('DESKTOP ok: pdf + image viewer fill the window', JSON.stringify({ v, im }));

  /* rename dialog on desktop */
  await page.click('.oitem[data-id="' + ids.n1 + '"] .cl-status .cl-ibtn');
  await page.waitForSelector('.cl-renrow', { timeout: 10000 });
  await page.screenshot({ path: shotPath('12-rename-desktop') });
  await page.click('#sets .ubtn:not(.pri)'); /* cancel */
  await ctx.close();
}

/* A page with no children, tags or slash blocks must appear at any depth. */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 } });
  await installPostEnrollmentFixture(ctx);
  await routeAll(ctx);
  const page = await boot(ctx);
  await page.evaluate(async () => {
    var U = window.Ultima;
    var top = await U.tree.create({ title: 'Empty top page' });
    var parent = await U.tree.create({ title: 'Parent page' });
    await U.tree.create({ title: 'Empty nested page', parent: parent.id });
    var input = await U.tree.create({ title: 'Slash block' });
    await U.tree.patch(input.id, { plain: true, t: 'h' });
    var removed = await U.tree.create({ title: 'Deleted page' });
    await U.tree.patch(removed.id, { deleted: true });
    window.graphDraw = { arcs: 0, labels: [] };
    var proto = CanvasRenderingContext2D.prototype;
    ['clearRect', 'arc', 'fillText'].forEach(function (name) {
      var original = proto[name];
      proto[name] = function (...args) {
        if (this.canvas.classList.contains('gcv')) {
          if (name === 'clearRect') window.graphDraw = { arcs: 0, labels: [] };
          if (name === 'arc') window.graphDraw.arcs++;
          if (name === 'fillText') window.graphDraw.labels.push(args[0]);
        }
        return original.apply(this, args);
      };
    });
    U.go('graph');
  });
  await page.waitForSelector('.gchip:enabled');
  const labels = await page.evaluate(() => window.graphDraw.labels);
  for (const k of ['Empty top page', 'Empty nested page', 'Parent page']) assert.ok(labels.includes(k), k + ' missing');
  for (const k of ['Slash block', 'Deleted page']) assert.ok(!labels.includes(k), k + ' should not be drawn');
  await page.screenshot({ path: shotPath('16-graph-all-pages-phone') });
  const expected = await page.evaluate(async () => {
    var U = window.Ultima;
    var tree = await U.tree.load();
    for (var j = 0; j < 325; j++) tree.nodes['fixture' + j] = { title: 'Fixture ' + j, tab: 'nd' };
    U.tree.load = async () => tree;
    U.refresh();
    return 325 + 3 + (await U.home.load()).length + 1;
  });
  await page.waitForFunction(n => window.graphDraw.arcs === n, expected);
  console.log('GRAPH ok: empty top-level and nested pages appear; ' + expected + ' dots drawn without capping pages');
  await ctx.close();
}

await browser.close();
console.log('ALL UI CHECKS PASSED');
