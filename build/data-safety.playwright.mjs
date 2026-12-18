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
    await U.data.save('/nodes/a06-child.json', JSON.stringify({ v: 1, id: 'a06-child', parent: 'a06-parent', title: 'Has parent reference', a: { dur: 3, tx: 'Old transcript' } }));
  });
  const early = await a.evaluate(async () => (await window.Ultima.tree.load()).get('a06-child').parent);
  assert.equal(early, null); // the current view cannot yet place the child
  assert.equal(await b.evaluate(async () => JSON.parse(await window.Ultima.data.read('/nodes/a06-child.json')).parent), 'a06-parent');
  await b.evaluate(async () => {
    const U = window.Ultima;
    await U.tree.patch('a06-parent', { title: 'Later parent' });
    await U.data.change('/nodes/a06-child.json', text => JSON.stringify({ ...JSON.parse(text), title: 'Other tab edit' }));
  });
  const gated = await a.evaluate(async () => {
    const U = window.Ultima, path = '/nodes/a06-child.json';
    await U.store.mutateFile(path, r => { r.conflict = { od: { rev: 'synthetic-conflict' } }; return r; });
    await U.tree.cleanLegacyAudio();
    const conflictUntouched = JSON.parse(await U.data.read(path)).a.tx;
    await U.store.mutateFile(path, r => { r.conflict = null; return r; });
    const original = localStorage.getItem('ultima.od.token');
    U.session.changing = true;
    try { await U.tree.cleanLegacyAudio(); } finally { U.session.changing = false; }
    const signOutUntouched = JSON.parse(await U.data.read(path)).a.tx;
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic-next', exp: Date.now()+3600000 }));
    await U.tree.cleanLegacyAudio();
    const discoveredForOldSignIn = JSON.parse(await U.data.read(path)).a.tx;
    localStorage.setItem('ultima.od.token', original);
    await U.tree.load();
    return { conflictUntouched, signOutUntouched, discoveredForOldSignIn };
  });
  assert.deepEqual(gated, { conflictUntouched: 'Old transcript', signOutUntouched: 'Old transcript', discoveredForOldSignIn: 'Old transcript' });
  const placed = await a.evaluate(async () => {
    const U = window.Ultima;
    await U.tree.cleanLegacyAudio();
    const child = (await U.tree.load()).children('a06-parent')[0];
    return { id: child.id, title: child.title, audio: child.a, stored: JSON.parse(await U.data.read('/nodes/a06-child.json')) };
  });
  assert.deepEqual(placed, { id: 'a06-child', title: 'Other tab edit', audio: { dur: 3 }, stored: { v: 1, id: 'a06-child', parent: 'a06-parent', title: 'Other tab edit', a: { dur: 3 } } });
  console.log('A06 local: child placed automatically when its parent arrives; cleanup preserves the other tab edit.');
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
