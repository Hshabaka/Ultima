/* Dialog keyboard focus checks (B23): Tab/Shift+Tab stay inside the active
   modal dialog, and closing returns focus to the opener (or an accessible
   fallback when the opener is gone). Synthetic local data only; providers
   are blocked. Run from the repo root with Playwright installed beside the
   copy of this file (as CI does for the other browser checks):
     python3 -m http.server 8901 --bind 127.0.0.1   # from the repository root
     BASE=http://127.0.0.1:8901 node build/modal-focus.playwright.mjs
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
await page.locator('#signin.on').waitFor();
await page.waitForFunction(() => window.Ultima && Ultima.modal && Ultima.fields);

/* Synthetic openers and dialog bodies, built in the page. Every focusable
   element gets an id so the focused element can be named exactly. */
await page.evaluate(() => {
  const mk = (tag, id, text, parent) => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (text) e.textContent = text;
    (parent || document.body).appendChild(e);
    return e;
  };
  window.__mk = mk;
  const opener1 = mk('button', 'opener1', 'Open one');
  opener1.onclick = () => {
    const body = mk('div', null, null, document.createElement('div'));
    const wrap = document.createElement('div');
    mk('input', 'field1', null, wrap).type = 'text';
    const dis = mk('button', 'disabledBtn', 'Disabled', wrap); dis.disabled = true;
    const hid = mk('input', 'hiddenField', null, wrap); hid.type = 'hidden';
    const gone = mk('button', 'displayNoneBtn', 'Gone', wrap); gone.style.display = 'none';
    const skip = mk('span', 'minusOne', 'Not tabbable', wrap); skip.tabIndex = -1;
    mk('button', 'btnA', 'Alpha', wrap);
    mk('button', 'btnB', 'Beta', wrap);
    Ultima.modal.open('Synthetic one', wrap);
  };
  const opener2 = mk('button', 'opener2', 'Open plain');
  opener2.onclick = () => {
    const wrap = document.createElement('div');
    mk('p', null, 'No editable elements here.', wrap);
    const dis = mk('button', 'plainDisabled', 'Disabled', wrap); dis.disabled = true;
    Ultima.modal.open('Synthetic plain', wrap);
  };
  const opener3 = mk('button', 'opener3', 'Open nested');
  opener3.onclick = () => {
    const wrap = document.createElement('div');
    const inner = mk('button', 'innerOpen', 'Open replacement', wrap);
    inner.onclick = () => {
      const wrap2 = document.createElement('div');
      mk('button', 'btnC', 'Gamma', wrap2);
      Ultima.modal.open('Synthetic replacement', wrap2);
    };
    Ultima.modal.open('Synthetic nested', wrap);
  };
  const opener4 = mk('button', 'opener4', 'Open ask');
  opener4.onclick = () => { window.__ask = Ultima.modal.ask('Synthetic ask', 'Pick one.', [{ label: 'Cancel', value: 'no' }, { label: 'Delete', value: 'yes', primary: true }], 'no'); };
  const opener5 = mk('button', 'opener5', 'Open vanishing');
  opener5.onclick = () => {
    const wrap = document.createElement('div');
    mk('button', 'btnD', 'Delta', wrap);
    Ultima.modal.open('Synthetic vanishing', wrap);
  };
  const opener6 = mk('button', 'opener6', 'Open radios');
  opener6.onclick = () => {
    const wrap = document.createElement('div');
    ['r1', 'r2', 'r3'].forEach((id, i) => {
      const r = mk('input', id, null, wrap);
      r.type = 'radio'; r.name = 'synthetic-radio'; r.checked = i === 1;
    });
    mk('button', 'btnE', 'Epsilon', wrap);
    Ultima.modal.open('Synthetic radios', wrap);
  };
  const opener7 = mk('button', 'opener7', 'Open chained');
  opener7.onclick = () => {
    let chained = false;
    const wrap = document.createElement('div');
    mk('button', 'btnF', 'Zeta', wrap);
    Ultima.modal.open('Synthetic chained', wrap, { onClose: () => {
      if (chained) return;
      chained = true;
      const wrap2 = document.createElement('div');
      mk('button', 'btnG', 'Eta', wrap2);
      Ultima.modal.open('Synthetic chained replacement', wrap2);
    } });
  };
  const opener8 = mk('button', 'opener8', 'Open disabling');
  opener8.onclick = () => {
    const wrap = document.createElement('div');
    mk('button', 'btnH', 'Theta', wrap);
    Ultima.modal.open('Synthetic disabling', wrap);
  };
  const picker = Ultima.modal.fieldPicker('synthetic', 'Synthetic picker',
    [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }, { id: 'c', label: 'Gamma' }], 'b', () => {});
  picker.id = 'pickerTrigger';
  document.body.appendChild(picker);
});

const focused = () => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return 'body';
  return a.id || a.className || a.tagName;
});
const insideDialog = () => page.evaluate(() => document.getElementById('sets').contains(document.activeElement));
async function expectFocus(id, label) {
  assert.equal(await focused(), id, label);
  console.log('ok -', label, '->', id);
}
async function tab(shift = false) {
  await page.keyboard.press(shift ? 'Shift+Tab' : 'Tab');
  assert.equal(await insideDialog(), true, 'focus stays inside the dialog after ' + (shift ? 'Shift+Tab' : 'Tab'));
}
const openViaKeyboard = async id => { await page.focus('#' + id); await page.keyboard.press('Enter'); };

/* 1. Loop through a dialog with an input and buttons; disabled, hidden and
   tabindex=-1 elements are skipped. Initial focus is the close button. */
await openViaKeyboard('opener1');
await expectFocus('x', 'dialog one opens on its close button');
await tab(); await expectFocus('field1', 'Tab to the input');
await tab(); await expectFocus('btnA', 'Tab skips disabled/hidden/-1 to Alpha');
await tab(); await expectFocus('btnB', 'Tab to Beta');
await tab(); await expectFocus('x', 'Tab wraps from last back to close');
await tab(true); await expectFocus('btnB', 'Shift+Tab wraps from close back to last');
await tab(true); await expectFocus('btnA', 'Shift+Tab to Alpha');
await tab(true); await expectFocus('field1', 'Shift+Tab to the input');
await tab(true); await expectFocus('x', 'Shift+Tab to close');

/* Focus forced outside while the dialog is open is pulled back inside. */
await page.evaluate(() => document.getElementById('opener2').focus());
await tab(); await expectFocus('x', 'Tab from outside re-enters at the first element');
await page.evaluate(() => document.getElementById('opener2').focus());
await tab(true); await expectFocus('btnB', 'Shift+Tab from outside re-enters at the last element');

/* 2. Closing returns focus to the opener. */
await page.evaluate(() => document.querySelector('#sets .x').focus());
await page.keyboard.press('Enter');
await expectFocus('opener1', 'close returns focus to opener1');
assert.equal(await page.evaluate(() => Ultima.modal.isOpen()), false, 'dialog one is closed');

/* 3. Dialog with no editable elements: only the close button is tabbable. */
await openViaKeyboard('opener2');
await expectFocus('x', 'plain dialog opens on its close button');
await tab(); await expectFocus('x', 'Tab stays on close in a dialog with no editable elements');
await tab(true); await expectFocus('x', 'Shift+Tab stays on close in a dialog with no editable elements');
await page.keyboard.press('Enter');
await expectFocus('opener2', 'plain dialog close returns focus to opener2');

/* 4. Nested replacement: a button inside dialog A replaces it with dialog B;
   closing B returns to A's opener, not to the removed inner button. */
await openViaKeyboard('opener3');
await expectFocus('x', 'nested dialog A opens on close');
await tab(); await expectFocus('innerOpen', 'Tab to the inner opener');
await page.keyboard.press('Enter');
await expectFocus('x', 'replacement dialog B opens on close');
assert.equal(await page.evaluate(() => document.getElementById('sets').getAttribute('aria-label')), 'Synthetic replacement');
await tab(); await expectFocus('btnC', 'Tab to Gamma in replacement');
await tab(); await expectFocus('x', 'Tab wraps in replacement');
await tab(true); await expectFocus('btnC', 'Shift+Tab wraps in replacement');
await page.evaluate(() => document.querySelector('#sets .x').focus());
await page.keyboard.press('Enter');
await expectFocus('opener3', 'closing replacement returns focus to the original opener');

/* 5. ask() dialog loops and returns focus to its opener after a choice. */
await openViaKeyboard('opener4');
await expectFocus('x', 'ask dialog opens on close');
await tab();
const firstChoice = await focused();
assert.notEqual(firstChoice, 'x', 'Tab moves to a choice button');
await tab(); await tab();
await expectFocus('x', 'Tab wraps around the ask choices back to close');
await tab(); /* first choice again */
await page.keyboard.press('Enter');
await expectFocus('opener4', 'choosing in ask returns focus to opener4');
assert.equal(await page.evaluate(() => window.__ask), 'no', 'ask resolves with the chosen value');

/* 6. Opener disappears while the dialog is open: focus lands on the
   accessible Home fallback, never on the body. */
await openViaKeyboard('opener5');
await expectFocus('x', 'vanishing dialog opens on close');
await page.evaluate(() => document.getElementById('opener5').remove());
await page.keyboard.press('Enter');
await expectFocus('homebtn', 'close with opener gone falls back to the Home button');
assert.equal(await page.evaluate(() => document.getElementById('homebtn').getAttribute('aria-label')), 'Home');

/* 7. Field picker keeps its loop and trigger return through the same trap. */
await page.focus('#pickerTrigger');
await page.keyboard.press('Enter');
await page.waitForFunction(() => Ultima.modal.isOpen());
const pickerStart = await focused();
assert.equal(await insideDialog(), true, 'picker focus starts inside the dialog');
console.log('ok - picker opens focused inside ->', pickerStart);
for (let i = 0; i < 6; i++) await tab();
console.log('ok - picker Tab loop stays inside for a full cycle');
for (let i = 0; i < 6; i++) await tab(true);
console.log('ok - picker Shift+Tab loop stays inside for a full cycle');
await page.evaluate(() => document.querySelector('#sets .x').focus());
await page.keyboard.press('Enter');
await expectFocus('pickerTrigger', 'picker close returns focus to its trigger');

/* 8. A radio group is one Tab stop (the checked radio). */
await openViaKeyboard('opener6');
await expectFocus('x', 'radio dialog opens on close');
await tab(); await expectFocus('r2', 'Tab lands on the checked radio only');
await tab(); await expectFocus('btnE', 'Tab moves past the radio group');
await tab(); await expectFocus('x', 'Tab wraps after the radio group');
await tab(true); await expectFocus('btnE', 'Shift+Tab back to Epsilon');
await tab(true); await expectFocus('r2', 'Shift+Tab lands on the checked radio only');
await tab(true); await expectFocus('x', 'Shift+Tab back to close');
await page.keyboard.press('Enter');
await expectFocus('opener6', 'radio dialog close returns focus to opener6');

/* 9. Replacement opened from onClose inherits the original opener. */
await openViaKeyboard('opener7');
await expectFocus('x', 'chained dialog opens on close');
await page.keyboard.press('Enter'); /* closes A, whose onClose opens B */
await page.waitForFunction(() => Ultima.modal.isOpen() &&
  document.getElementById('sets').getAttribute('aria-label') === 'Synthetic chained replacement');
await expectFocus('x', 'onClose replacement opens on close');
await tab(); await expectFocus('btnG', 'Tab inside onClose replacement');
await tab(); await expectFocus('x', 'Tab wraps inside onClose replacement');
await page.keyboard.press('Enter');
await expectFocus('opener7', 'closing onClose replacement returns focus to the original opener');

/* 10. Opener disabled while open falls back; a dialog whose close button is
   disabled holds focus on the card instead of letting Tab escape. */
await openViaKeyboard('opener8');
await expectFocus('x', 'disabling dialog opens on close');
await page.evaluate(() => {
  document.getElementById('opener8').disabled = true;
  document.querySelector('#sets .x').disabled = true;
  document.getElementById('btnH').disabled = true;
});
await tab(); await expectFocus('card', 'Tab with nothing tabbable holds focus on the card');
await tab(true); await expectFocus('card', 'Shift+Tab with nothing tabbable holds focus on the card');
await page.evaluate(() => Ultima.modal.close());
await expectFocus('homebtn', 'close with opener disabled falls back to the Home button');

assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
await browser.close();
if (server) server.close();
console.log('PASS modal-focus: all dialog focus checks passed');
