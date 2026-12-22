/* B18 rework: a recording failure must be clear in the actual Outline UI, with
   retry from the same place. Synthetic data and a mocked MediaRecorder only;
   no real microphone, account or cloud is touched. Run locally:
     python3 -m http.server 8901     # from the repository root
     node build/record-outline.playwright.mjs */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext({ viewport: { width: Number(process.env.WIDTH || 1280), height: 820 }, serviceWorkers: 'block' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    /* Mocked recorder: mode 'error' fails mid-recording, 'deny' refuses the
       microphone, 'ok' records and stops with one chunk. */
    window.__recMock = { mode: 'error', made: 0, tracksStopped: 0 };
    const gum = async () => {
      if (window.__recMock.mode === 'deny') throw new Error('synthetic mic denial');
      const track = { stop() { window.__recMock.tracksStopped++; } };
      return { getTracks: () => [track] };
    };
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} });
    navigator.mediaDevices.getUserMedia = gum;
    window.MediaRecorder = class {
      constructor(stream) {
        this.stream = stream; this.mimeType = 'audio/webm;codecs=opus'; this.state = 'inactive';
        this.ondataavailable = null; this.onstop = null; this.onerror = null;
        window.__recMock.made++;
      }
      start() {
        this.state = 'recording';
        if (window.__recMock.mode === 'error') setTimeout(() => {
          this.state = 'inactive';
          if (this.onerror) this.onerror({ error: new Error('synthetic recorder failure') });
        }, 60);
      }
      stop() {
        if (this.state === 'inactive') throw new Error('InvalidStateError');
        this.state = 'inactive';
        if (this.ondataavailable) this.ondataavailable({ data: new Blob(['synthetic-audio']) });
        if (this.onstop) this.onstop();
      }
    };
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base.href);
  await page.locator('#signin.on').waitFor();
  await page.evaluate(async () => {
    await Ultima.tree.createFromDraft('b18-page', { title: 'B18 synthetic page', order: 0 });
    await Ultima.tree.createFromDraft('b18-line', { title: 'Voice note line', parent: 'b18-page', order: 0 });
    window.__noReload = 'alive';
  });
  await page.goto(new URL('#/p/b18-page', base).href);
  const row = page.locator('.oitem[data-id="b18-line"]');
  const lineBox = row.getByRole('textbox', { name: 'Line', exact: true });
  await lineBox.waitFor();
  const setMode = mode => page.evaluate(m => { window.__recMock.mode = m; }, mode);
  const shot = async key => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/Ultima-b18-' + key + '.png' }); };

  /* A: mid-recording error on an existing line -> visible failure + Retry in
     the same row, partial never saved; retry then succeeds with no reload. */
  await lineBox.click();
  await lineBox.press('End');
  await lineBox.pressSequentially(' /');
  await page.getByRole('option', { name: 'Add record', exact: true }).click();
  const alertA = row.getByRole('alert');
  await alertA.waitFor();
  assert.match(await alertA.textContent(), /Recording failed/, 'failure is stated in the row');
  const retryA = row.getByRole('button', { name: 'Retry recording', exact: true });
  assert.equal(await retryA.isVisible(), true, 'retry offered in the same place');
  assert.equal(await page.evaluate(() => Ultima.record.isBusy()), false, 'not busy after the error');
  assert.equal(await page.evaluate(() => window.__recMock.tracksStopped), 1, 'mic released');
  assert.equal(await page.evaluate(async () => {
    const t = await Ultima.tree.load(); const n = t.children('b18-page')[0]; return n.a || null;
  }), null, 'partial recording was not saved');
  await shot('error-existing-line');

  await setMode('ok');
  await retryA.click();
  await row.getByRole('button', { name: 'Stop', exact: true }).waitFor();
  assert.equal(await alertA.count(), 0, 'error clears when the retry starts');
  await page.waitForTimeout(1200);
  await row.getByRole('button', { name: 'Stop', exact: true }).click();
  await row.getByRole('button', { name: 'Play', exact: true }).waitFor();
  assert.equal(await row.getByRole('alert').count(), 0, 'no error left after a successful retry');
  const durA = await page.evaluate(async () => {
    const t = await Ultima.tree.load(); return t.children('b18-page')[0].a.dur;
  });
  assert.ok(durA >= 1, 'retry saved a recording, dur=' + durA);
  assert.equal(await page.evaluate(() => window.__noReload), 'alive', 'no page reload was needed');
  await shot('retry-saved');
  console.log('PASS A: recorder error is visible in Outline with in-place Retry; retry recorded and saved without reload.');

  /* B: error on a brand-new empty line from the add bar -> the line and its
     Retry stay instead of the draft silently vanishing; retry succeeds. */
  await setMode('error');
  if (!await page.locator('.addbar').isVisible()) await page.locator('#dock-add').click();
  await page.locator('.addbar .abin').fill('/');
  await page.getByRole('option', { name: 'Add record', exact: true }).click();
  const alertB = page.getByRole('alert');
  await alertB.waitFor();
  assert.match(await alertB.textContent(), /Recording failed/);
  const retryB = page.getByRole('button', { name: 'Retry recording', exact: true });
  assert.equal(await retryB.isVisible(), true, 'new-line failure keeps a visible Retry');
  await shot('error-new-line');
  await setMode('ok');
  await retryB.click();
  const stopB = page.getByRole('button', { name: 'Stop', exact: true });
  await stopB.waitFor();
  await page.waitForTimeout(1200);
  await stopB.click();
  await page.waitForFunction(async () => {
    const t = await Ultima.tree.load();
    return t.children('b18-page').filter(n => n.a && n.a.dur >= 1).length === 2;
  });
  assert.equal(await page.getByRole('alert').count(), 0, 'new-line retry cleared the error');
  assert.equal(await page.evaluate(() => window.__noReload), 'alive');
  console.log('PASS B: new empty line survives the failure with Retry in place; retry saved.');

  /* C: microphone refused -> same clear failure; Dismiss removes it. */
  await setMode('deny');
  if (!await page.locator('.addbar').isVisible()) await page.locator('#dock-add').click();
  await page.locator('.addbar .abin').fill('/');
  await page.getByRole('option', { name: 'Add record', exact: true }).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Retry recording', exact: true }).isVisible(), true);
  const failedRow = await page.getByRole('alert').evaluate(n => n.closest('.oitem').dataset.id);
  await page.getByRole('button', { name: 'Dismiss recording error', exact: true }).click();
  assert.equal(await page.getByRole('alert').count(), 0, 'dismiss removes the failure row');
  assert.equal(await page.locator('.oitem[data-id="' + failedRow + '"]').count(), 0, 'dismiss removes the empty unsaved draft only');
  assert.equal(await page.evaluate(id => Ultima.data.read('/nodes/' + id + '.json'), failedRow), null);
  console.log('PASS C: microphone refusal shows the same retryable failure; Dismiss clears it.');

  assert.deepEqual(errors, [], 'no page errors');
  await ctx.close();
} finally { await browser.close(); }
