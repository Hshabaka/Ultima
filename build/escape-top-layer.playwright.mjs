/* Escape top-layer checks (B22): one Escape closes only the layer opened
   last; the next Escape closes the next layer. B23 (modal focus trap and
   restore) and B24 (date panel close) behaviour must survive. Synthetic
   local data only; providers are blocked. Run from the repo root with
   Playwright installed beside the copy of this file (as CI does):
     BASE=http://127.0.0.1:8901 node build/escape-top-layer.playwright.mjs
   Without BASE it serves the repo itself. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

let base = process.env.BASE || '';
let server = null;
if (!base) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = join(root, normalize(p));
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ['--ignore-certificate-errors'] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' });
await ctx.route('**/*', r => new URL(r.request().url()).origin === new URL(base).origin && r.request().method() === 'GET' ? r.continue() : r.abort());
await ctx.addInitScript(() => {
  localStorage.setItem('ultima.sync', '0');
  localStorage.setItem('ultima.autobackup', 'off');
  localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
});
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(base);
await page.waitForFunction(() => window.Ultima && Ultima.modal && Ultima.datepick && Ultima.select);

let checks = 0;
function ok(cond, label) { checks++; assert.ok(cond, label); console.log('ok -', label); }
const state = () => page.evaluate(() => ({
  modal: Ultima.modal.isOpen(),
  date: Ultima.datepick.isOpen(),
  alerts: !!document.querySelector('.alp'),
  pop: !document.getElementById('pop').hidden,
  selected: Ultima.select.count(),
  dateCloses: window.__dateCloses || 0,
  modalCloses: window.__modalCloses || 0,
  focus: document.activeElement && document.activeElement.id || '',
  focusInModal: document.getElementById('sets').contains(document.activeElement)
}));
const esc = () => page.keyboard.press('Escape');

await page.evaluate(() => {
  const opener = document.createElement('button');
  opener.id = 'opener'; opener.textContent = 'Open';
  document.body.appendChild(opener);
  const anchor = document.createElement('button');
  anchor.id = 'dateAnchor'; anchor.textContent = 'Date';
  anchor.style.cssText = 'position:fixed;top:80px;left:80px';
  document.body.appendChild(anchor);
  window.__openDate = () => {
    window.__dateCloses = 0;
    Ultima.datepick.open(anchor, { d: '2026-12-20', t: '09:30', rem: false, rep: '' },
      () => {}, () => { window.__dateCloses++; });
  };
  window.__openModal = title => {
    const wrap = document.createElement('div');
    const b = document.createElement('button');
    b.id = 'modalBtn'; b.textContent = 'Inside';
    wrap.appendChild(b);
    Ultima.modal.open(title || 'Synthetic', wrap, { onClose: () => { window.__modalCloses = (window.__modalCloses || 0) + 1; } });
  };
});

/* 1. Date panel first, modal on top: Escape takes the modal only (focus
   back to its opener, B23), the next Escape takes the date panel (B24),
   a third Escape closes nothing twice. */
await page.evaluate(() => { window.__modalCloses = 0; document.getElementById('opener').focus(); window.__openDate(); window.__openModal(); });
let s = await state();
ok(s.modal && s.date, 'date + modal both open');
await esc(); s = await state();
ok(!s.modal && s.date, 'Escape 1 closes modal only, date panel stays');
ok(s.focus === 'opener', 'B23: focus restored to modal opener');
ok(s.modalCloses === 1 && s.dateCloses === 0, 'modal onClose once, date onClose not yet');
await esc(); s = await state();
ok(!s.modal && !s.date && s.dateCloses === 1, 'Escape 2 closes date panel, onClose once');
await esc(); s = await state();
ok(s.modalCloses === 1 && s.dateCloses === 1, 'Escape 3 with nothing open closes nothing twice');

/* 2. Modal first, date panel on top: Escape takes the date panel only;
   the modal and its Tab trap (B23) survive underneath. */
await page.evaluate(() => { window.__modalCloses = 0; document.getElementById('opener').focus(); window.__openModal(); window.__openDate(); });
s = await state();
ok(s.modal && s.date, 'modal + date both open');
await esc(); s = await state();
ok(s.modal && !s.date && s.dateCloses === 1, 'Escape 1 closes date panel only, modal stays');
await page.evaluate(() => document.querySelector('#sets .x').focus());
await page.keyboard.press('Tab'); s = await state();
ok(s.focusInModal, 'B23: Tab still trapped in surviving modal');
await esc(); s = await state();
ok(!s.modal && s.modalCloses === 1 && s.focus === 'opener', 'Escape 2 closes modal, focus restored');

/* 3. Alerts panel, then account popover on top (synthetic clicks, no
   outside mousedown): Escape takes the popover, then the alerts. */
await page.evaluate(() => { document.getElementById('bellbtn').click(); document.getElementById('signin').click(); });
s = await state();
ok(s.alerts && s.pop, 'alerts + pop both open');
await esc(); s = await state();
ok(s.alerts && !s.pop, 'Escape 1 closes pop only, alerts stay');
await esc(); s = await state();
ok(!s.alerts && !s.pop, 'Escape 2 closes alerts');

/* 4. Selection under a modal: Escape takes the modal, selection survives;
   the next Escape clears the selection. */
await page.evaluate(() => {
  Ultima.select.toggle('synthetic-line');
  document.getElementById('opener').focus();
  window.__openModal();
});
s = await state();
ok(s.modal && s.selected === 1, 'selection + modal open');
await esc(); s = await state();
ok(!s.modal && s.selected === 1, 'Escape 1 closes modal only, selection stays');
await esc(); s = await state();
ok(s.selected === 0, 'Escape 2 clears selection');

/* 5. A replacement dialog opened from onClose is a new top layer: the
   Escape that closed its predecessor must not close it too. */
await page.evaluate(() => {
  document.getElementById('opener').focus();
  const wrap = document.createElement('div');
  Ultima.modal.open('First', wrap, { onClose: () => {
    const wrap2 = document.createElement('div');
    Ultima.modal.open('Replacement', wrap2);
  } });
});
await esc(); s = await state();
ok(s.modal, 'Escape closes first dialog, replacement opened by onClose stays');
ok(await page.evaluate(() => document.getElementById('sets').getAttribute('aria-label')) === 'Replacement', 'replacement is the open dialog');
await esc(); s = await state();
ok(!s.modal && s.focus === 'opener', 'next Escape closes replacement, focus restored');

/* 6. One physical press = one layer: holding Escape down fires auto-repeat
   keydowns (repeat:true); they must not close the next layer. Only a fresh
   press (repeat:false) closes it. A repeat with no fresh press before it
   closes nothing either. */
const escRepeat = () => page.evaluate(() => {
  (document.activeElement || document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', repeat: true, bubbles: true, cancelable: true }));
});
await page.evaluate(() => { window.__modalCloses = 0; document.getElementById('opener').focus(); window.__openDate(); window.__openModal(); });
s = await state();
ok(s.modal && s.date, 'repeat case: date + modal both open');
await escRepeat(); s = await state();
ok(s.modal && s.date, 'repeat keydown alone closes nothing');
await esc(); s = await state();
ok(!s.modal && s.date, 'fresh press closes modal only');
await escRepeat(); await escRepeat(); await escRepeat(); s = await state();
ok(!s.modal && s.date && s.dateCloses === 0, 'held-key repeats do not close the date panel underneath');
await esc(); s = await state();
ok(!s.modal && !s.date && s.dateCloses === 1, 'next fresh press closes date panel');

assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
await browser.close();
if (server) server.close();
console.log(`PASS escape-top-layer: ${checks}/${checks} checks passed`);
