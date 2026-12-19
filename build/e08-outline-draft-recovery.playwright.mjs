/* E08 draft recovery. Synthetic quota, account and data only; no provider requests.
   Separate from the large-conflict-copies path, which this does not touch. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const exe = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const browser = await chromium.launch({ executablePath: exe });
const draftKeys = p => p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ultima.outlineDraft.v1.')));
const saved = (p, id) => p.evaluate(async id => JSON.parse(await Ultima.data.read('/nodes/' + id + '.json')).title, id);

async function setup(ctx) {
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: localStorage.getItem('e08.access') || 'synthetic', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.od.account', JSON.stringify({ email: localStorage.getItem('e08.email') || 'sample@fixture.test' }));
  });
}
async function seed(p) {
  await p.goto(base.href);
  await p.locator('#signin.on').waitFor();
  await p.evaluate(async () => {
    for (const [id, parent, title, order] of [['e08d-root', null, 'Draft test', 0], ['e08d-one', 'e08d-root', 'Saved one', 10], ['e08d-two', 'e08d-root', 'Saved two', 20]]) {
      await Ultima.data.save('/nodes/' + id + '.json', JSON.stringify({ id, v: 1, title, parent, order }));
    }
  });
  await p.goto(new URL('#/p/e08d-root', base).href);
}
function patchRejections(p) {
  return p.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    window.testReject = {}; window.testRejectCount = {};
    IDBObjectStore.prototype.put = function (r, ...args) {
      if (this.name === 'files' && r?.path?.startsWith('/nodes/e08d-')) {
        const title = JSON.parse(r.content).title, name = window.testReject[title];
        if (name) { window.testRejectCount[title] = (window.testRejectCount[title] || 0) + 1; throw new DOMException('Synthetic rejected write', name); }
      }
      return put.call(this, r, ...args);
    };
  });
}
const reject = (p, title, name) => p.evaluate(([t, n]) => { if (n) window.testReject[t] = n; else delete window.testReject[t]; }, [title, name]);

try {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 820 } });
  await setup(ctx);
  const p = await ctx.newPage(); p.setDefaultTimeout(9000);
  let leave = false;
  p.on('dialog', async d => { if (leave) await d.accept(); else await d.dismiss(); });
  await seed(p);
  const edit = id => p.locator(`textarea[data-id="${id}"][aria-label="Line"]`);
  const one = edit('e08d-one'), two = edit('e08d-two');
  const banner = p.locator('#draftmsg'), status = p.locator('#savemsg');
  await patchRejections(p); await one.click();

  /* Two quota-rejected drafts are kept locally, independently. */
  await reject(p, 'Draft one', 'QuotaExceededError'); await reject(p, 'Draft two', 'QuotaExceededError');
  await one.fill('Draft one'); await one.blur();
  await status.getByText('kept on this device as a draft', { exact: false }).waitFor();
  await two.fill('Draft two'); await two.blur();
  await p.waitForFunction(() => window.testRejectCount['Draft two'] === 3);
  await banner.getByText('2 Outline drafts are kept on this device.', { exact: true }).waitFor();
  assert.equal((await draftKeys(p)).length, 2);
  assert.deepEqual([await saved(p, 'e08d-one'), await saved(p, 'e08d-two')], ['Saved one', 'Saved two']);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/e08-draft-kept.png', animations: 'disabled' });

  /* Reload (explicit Leave past the published warning): drafts survive,
     saved text is shown, nothing is applied without a preview. */
  leave = true; await p.reload(); await one.waitFor(); leave = false;
  assert.deepEqual([await one.inputValue(), await two.inputValue()], ['Saved one', 'Saved two']);
  await banner.getByText('2 Outline drafts are kept on this device.', { exact: true }).waitFor();

  /* A tab opened after the drafts exist sees them too. */
  const old = await ctx.newPage(); old.setDefaultTimeout(9000);
  await old.goto(new URL('#/p/e08d-root', base).href);
  await old.locator('#draftmsg').getByText('2 Outline drafts are kept on this device.', { exact: true }).waitFor();
  await old.close();

  /* Explicit preview before any restore; Keep for later changes nothing. */
  await banner.getByRole('button', { name: 'Review draft: Draft one' }).click();
  const review = p.getByRole('dialog', { name: 'Review Outline draft' }); await review.waitFor();
  await review.getByText('Saved text: Saved one', { exact: false }).waitFor();
  await review.getByText('Draft text: Draft one', { exact: false }).waitFor();
  assert.equal(await saved(p, 'e08d-one'), 'Saved one');
  await review.getByRole('button', { name: 'Keep for later' }).click();
  assert.equal((await draftKeys(p)).length, 2);

  /* A newer saved edit is never replaced; discarding that draft leaves the other. */
  await p.evaluate(() => Ultima.tree.patch('e08d-two', { title: 'Newer saved two' }));
  await banner.getByRole('button', { name: 'Review draft: Draft two' }).click(); await review.waitFor();
  await review.getByText('will not replace it', { exact: false }).waitFor();
  assert.equal(await review.getByRole('button', { name: 'Restore draft' }).count(), 0);
  await review.getByRole('button', { name: 'Discard draft' }).click();
  await banner.getByText('An Outline draft is kept on this device.', { exact: true }).waitFor();
  assert.equal(await saved(p, 'e08d-two'), 'Newer saved two');
  assert.equal((await draftKeys(p)).length, 1);

  /* Fake same-account renewal (new token, same identity) keeps the draft. */
  await p.evaluate(() => localStorage.setItem('e08.access', 'renewed-synthetic'));
  await p.reload(); await one.waitFor();
  await banner.getByText('An Outline draft is kept on this device.', { exact: true }).waitFor();

  /* Restore applies only after the preview choice, then clears only it. */
  await banner.getByRole('button', { name: 'Review draft: Draft one' }).click(); await review.waitFor();
  await review.getByRole('button', { name: 'Restore draft' }).click();
  await p.waitForFunction(async () => JSON.parse(await Ultima.data.read('/nodes/e08d-one.json')).title === 'Draft one');
  await banner.waitFor({ state: 'detached' });
  assert.equal((await draftKeys(p)).length, 0);

  /* No room for any local draft: no false promise, explicit copy offer. */
  await p.reload(); await one.waitFor(); await patchRejections(p); await one.click();
  await p.evaluate(() => {
    const set = Storage.prototype.setItem;
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied = t; } } });
    Storage.prototype.setItem = function (k, v) {
      if (String(k).startsWith('ultima.outlineDraft.v1.')) throw new DOMException('Synthetic quota full', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  });
  await reject(p, 'Unkept draft', 'QuotaExceededError');
  await one.fill('Unkept draft'); await one.blur();
  await status.getByText('no room to keep a draft on this device', { exact: false }).waitFor();
  await status.getByText('will not be recoverable after you leave this tab', { exact: false }).waitFor();
  assert.equal((await draftKeys(p)).length, 0);
  await status.getByRole('button', { name: 'Copy draft text: Unkept draft' }).click();
  await p.waitForFunction(() => window.__copied === 'Unkept draft');
  await status.getByRole('button', { name: 'Discard draft: Unkept draft' }).click();
  await status.waitFor({ state: 'detached' });
  await p.reload(); await one.waitFor();
  assert.equal(await one.inputValue(), 'Draft one');
  assert.equal(await banner.count(), 0);

  /* Account switch: no readable draft remains. */
  await patchRejections(p); await one.click();
  await reject(p, 'Switch draft', 'QuotaExceededError');
  await one.fill('Switch draft'); await one.blur();
  await banner.getByText('An Outline draft is kept on this device.', { exact: true }).waitFor();
  await p.evaluate(() => localStorage.setItem('e08.email', 'other@fixture.test'));
  leave = true; await p.reload(); await one.waitFor(); leave = false;
  assert.equal(await banner.count(), 0);
  assert.equal((await draftKeys(p)).length, 0);
  assert.equal(await one.inputValue(), 'Draft one');

  /* Log out through Settings: warned first, then no readable draft. */
  await p.evaluate(() => localStorage.setItem('e08.email', 'sample@fixture.test'));
  await p.reload(); await one.waitFor(); await patchRejections(p); await one.click();
  await reject(p, 'Logout draft', 'QuotaExceededError');
  await one.fill('Logout draft'); await one.blur();
  await banner.getByText('An Outline draft is kept on this device.', { exact: true }).waitFor();
  leave = true; await p.reload(); await one.waitFor(); leave = false;
  await p.locator('#signin').click(); await p.getByRole('button', { name: 'Settings', exact: true }).click();
  await p.getByRole('button', { name: 'Log out', exact: true }).click();
  const outDlg = p.getByRole('dialog', { name: 'Outline draft on this device' }); await outDlg.waitFor();
  await outDlg.getByRole('button', { name: 'Stay logged in' }).click();
  assert.equal((await draftKeys(p)).length, 1, 'staying keeps the draft');
  await p.locator('#signin').click(); await p.getByRole('button', { name: 'Settings', exact: true }).click();
  await p.getByRole('button', { name: 'Log out', exact: true }).click();
  await outDlg.waitFor();
  await outDlg.getByRole('button', { name: 'Log out and discard draft' }).click();
  const syncDlg = p.getByRole('dialog', { name: 'Log out' });
  await syncDlg.waitFor();
  await syncDlg.getByRole('button', { name: 'Log out anyway' }).click();
  await p.waitForFunction(() => !Object.keys(localStorage).some(k => k.startsWith('ultima.outlineDraft.v1.')));
  await ctx.close();

  /* Abrupt close and reopen of the same browser profile. */
  const dir = mkdtempSync(join(tmpdir(), 'e08-profile-'));
  try {
    let prof = await chromium.launchPersistentContext(dir, { executablePath: exe, serviceWorkers: 'block' });
    await setup(prof);
    let pp = prof.pages()[0] || await prof.newPage(); pp.setDefaultTimeout(9000);
    pp.on('dialog', async d => { await d.accept(); });
    await seed(pp);
    await patchRejections(pp);
    const pone = pp.locator('textarea[data-id="e08d-one"][aria-label="Line"]');
    await pone.click();
    await reject(pp, 'Crash draft', 'QuotaExceededError');
    await pone.fill('Crash draft'); await pone.blur();
    await pp.locator('#draftmsg').getByText('An Outline draft is kept on this device.', { exact: true }).waitFor();
    await prof.close(); /* no Retry, no restore: the profile just goes away */
    prof = await chromium.launchPersistentContext(dir, { executablePath: exe, serviceWorkers: 'block' });
    await setup(prof);
    pp = prof.pages()[0] || await prof.newPage(); pp.setDefaultTimeout(9000);
    await pp.goto(new URL('#/p/e08d-root', base).href);
    const rone = pp.locator('textarea[data-id="e08d-one"][aria-label="Line"]');
    await rone.waitFor();
    assert.equal(await rone.inputValue(), 'Saved one');
    await pp.locator('#draftmsg').getByRole('button', { name: 'Review draft: Crash draft' }).click();
    const rreview = pp.getByRole('dialog', { name: 'Review Outline draft' }); await rreview.waitFor();
    await rreview.getByRole('button', { name: 'Restore draft' }).click();
    await pp.waitForFunction(async () => JSON.parse(await Ultima.data.read('/nodes/e08d-one.json')).title === 'Crash draft');
    await prof.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }

  console.log('E08 draft recovery: two independent drafts kept after verified local write, reload/old-tab/abrupt-reopen preview before restore, newer saved edit not replaced, discard isolated, same-account renewal kept, account switch and log out left no readable draft, and no-room offered copy with no false promise.');
} finally { await browser.close(); }
