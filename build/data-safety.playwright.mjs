/* Local Chromium only. Synthetic data, no real accounts or provider requests.
   Run with a local static server and Playwright installed: node build/data-safety.playwright.mjs */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.BASE || 'http://localhost:8901';
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === new URL(base).origin ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('test-initialized')) return;
    sessionStorage.setItem('test-initialized', '1');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.sync', '0');
  });
  const a = await ctx.newPage(), b = await ctx.newPage();
  for (const page of [a, b]) {
    await page.goto(base);
    await page.evaluate(() => { window.Ultima.runSync = () => Promise.resolve(); });
  }
  await a.evaluate(async () => {
    const U = window.Ultima;
    await U.store.clear();
    await U.tree.patch('demo', { title: 'Base' });
  });
  await Promise.all([
    a.evaluate(() => window.Ultima.tree.patch('demo', { title: 'New title' })),
    b.evaluate(() => window.Ultima.tree.patch('demo', { cb: 2 })),
  ]);
  const node = await a.evaluate(async () => JSON.parse(await window.Ultima.data.read('/nodes/demo.json')));
  assert.equal(node.title, 'New title');
  assert.equal(node.cb, 2);
  await a.evaluate(async () => {
    const U = window.Ultima;
    await U.store.clear();
    await U.tags.saveData({ id: 'demo', tags: ['work'], values: { work: {} } });
  });
  await Promise.all([
    a.evaluate(() => window.Ultima.tags.setValue('demo', 'work', 'a', 'A')),
    b.evaluate(() => window.Ultima.tags.setValue('demo', 'work', 'b', 'B')),
  ]);
  assert.deepEqual(await a.evaluate(async () => (await window.Ultima.tags.dataOf('demo')).values.work), { a: 'A', b: 'B' });
  await a.evaluate(async () => {
    const U = window.Ultima;
    await U.store.clear();
    await U.data.save('/draft.json', 'draft');
    const R = U.session.get('od');
    R.api.list = async () => ({ entries: [], cursor: 'fake', full: false });
    let started, read = new Promise(r => { started = r; });
    R.api.upload = async () => { started(); await new Promise(r => { window.finishUpload = r; }); return { rev: 'rev1' }; };
    window.inFlight = U.sync.run();
    await read;
  });
  await b.evaluate(() => window.Ultima.data.remove('/draft.json'));
  await a.evaluate(async () => { window.finishUpload(); await window.inFlight; });
  const tombstone = await a.evaluate(() => window.Ultima.store.get('/draft.json'));
  assert.equal(tombstone.deleted, true);
  assert.equal(tombstone.revs.od, 'rev1');
  const deletes = await a.evaluate(async () => {
    const U = window.Ultima, calls = [];
    U.session.get('od').api.remove = async (p, rev) => calls.push([p, rev]);
    await U.sync.run();
    return calls;
  });
  assert.deepEqual(deletes, [['/draft.json', 'rev1']]);
  assert.equal(await a.evaluate(() => window.Ultima.data.read('/draft.json')), null);
  await a.evaluate(async () => { const U = window.Ultima; await U.store.clear(); await U.store.addQueue({ nid: 'memo', data: 'sample' }); });
  const pending = await a.evaluate(() => window.Ultima.store.logoutState());
  assert.equal(pending.edits, 0);
  assert.equal(pending.recordings, 1);
  await b.evaluate(() => window.Ultima.data.save('/new.json', 'new edit'));
  const recheck = await a.evaluate(k => window.Ultima.store.logoutState(k), pending.key);
  assert.equal(recheck.cleared, false);
  assert.equal(recheck.edits, 1);
  await a.evaluate(async () => { const U = window.Ultima; await U.store.clear(); await U.store.addQueue({ nid: 'memo', data: 'sample' }); });
  await a.locator('#signin').click();
  await a.getByRole('button', { name: 'Settings', exact: true }).click();
  await a.getByRole('button', { name: 'Log out', exact: true }).click();
  await a.getByText('Waiting to sync: 0 edit(s) and 1 recording(s).', { exact: false }).waitFor();
  await a.getByRole('button', { name: 'Stay logged in' }).click();
  assert.equal(await a.evaluate(async () => (await window.Ultima.store.logoutState()).recordings), 1);
  await a.locator('#signin').click();
  await a.getByRole('button', { name: 'Settings', exact: true }).click();
  await a.getByRole('button', { name: 'Log out', exact: true }).click();
  await a.getByRole('button', { name: 'Log out anyway' }).click();
  await a.getByRole('button', { name: 'Sign in, not connected' }).waitFor();
  assert.equal(await a.evaluate(async () => (await window.Ultima.store.logoutState()).recordings), 0);
  await ctx.close();
  console.log('Data safety passed: cross-tab node/tag updates, first-upload deletion, atomic logout recheck and recording warning.');
} finally { await browser.close(); }
