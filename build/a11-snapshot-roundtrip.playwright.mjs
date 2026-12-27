/* Real Chromium, synthetic providers/accounts and normal saved-snapshot UI. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8982/');
const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.sync','0');});
 const both=await ctx.newPage();await both.goto(base.href);await both.waitForFunction(()=>window.Ultima?.data);
  const snapshot = await both.evaluate(async () => {
    const U = window.Ultima;
    if (U.loadBackup) await U.loadBackup(false);
    localStorage.setItem('ultima.autobackup', 'off');
    await U.store.clear(); U.runSync=()=>Promise.resolve();
    for (const id of ['od', 'dbx']) {
      const owner = { id: 'synthetic-' + id, email: id + '@example.test' };
      localStorage.setItem('ultima.' + id + '.account', JSON.stringify(owner));
      localStorage.setItem('ultima.' + id + '.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      await U.store.setMeta('account.' + id, owner);
      const api = U.session.get(id).api;
      api.list = async () => ({ entries: [], cursor: 'synthetic', full: false });
      api.upload = async path => {
        if (id === 'dbx' && window.failSnapshotUpload) throw Object.assign(new Error('Synthetic unavailable'), { kind: 'network' });
        return { rev: 'saved-' + path };
      };
    }
    const put = (path, value) => U.store.put({ path, content: JSON.stringify(value), v: 1, revs: { od: 'known', dbx: 'known' }, sv: { od: 1, dbx: 1 } });
    for (let i = 1; i <= 5; i++) await put('/backups/ultima-2022010' + i + '-0900.json', { app: 'ultima', kind: 'snapshot', v: 1, created: new Date(Date.UTC(2022, 0, i)).toISOString(), files: {}, queue: [] });
    await put('/nodes/a11-root.json', { v: 1, id: 'a11-root', title: 'Archived parent' });
    await put('/nodes/a11-child.json', { v: 1, id: 'a11-child', title: 'Archived child', parent: 'a11-root', img: 'a11-media' });
    await put('/tagdata/a11-child.json', { v: 1, id: 'a11-child', tags: ['demo'], values: { demo: { sample: 'sample field data' } } });
    await put('/media/a11-media.json', { v: 1, id: 'a11-media', name: 'Sample local attachment', mime: 'text/plain', data: 'data:text/plain;base64,SGVsbG8=' });
    localStorage.setItem('ultima.autobackup', 'daily');
    const noPull = await U.backup.snapshotNow(new Date(), true);
    if (noPull) return { noPull }; // baseline saves without a prior pull
    await U.sync.run();
    const originalToken = localStorage.getItem('ultima.od.token');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() - 2000 }));
    const expired = await U.backup.snapshotNow(new Date(), true);
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic-new-session', exp: Date.now()+3600000 }));
    const changedSignIn = await U.backup.snapshotNow(new Date(), true);
    localStorage.setItem('ultima.od.token', originalToken);
    await U.store.setMeta('guard.dbx', { kind: 'unknown', state: 'paused' });
    const paused = await U.backup.snapshotNow(new Date(), true);
    await U.store.setMeta('guard.dbx', null);
    const nativePut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (entry, ...rest) {
      if (this.name === 'meta' && entry.k === 'backup.rotation' && entry.v) throw new Error('Synthetic marker write failure');
      return nativePut.call(this, entry, ...rest);
    };
    let markerFailure;
    try { await U.backup.snapshotNow(new Date(), true); }
    catch (e) { markerFailure = e.message; }
    finally { IDBObjectStore.prototype.put = nativePut; }
    const countAborted = (await U.data.list('/backups/')).length;
    window.failSnapshotUpload = true;
    const path = await U.backup.snapshotNow(new Date(), true);
    await U.sync.run();
    const early = await U.backup.confirmSnapshotRotation();
    const countBefore = (await U.data.list('/backups/')).length;
    window.failSnapshotUpload = false;
    await U.sync.run();
    localStorage.setItem('ultima.autobackup', 'off');
    const disabled = await U.backup.confirmSnapshotRotation();
    const countDisabled = (await U.data.list('/backups/')).length;
    localStorage.setItem('ultima.autobackup', 'daily');
    const after = await U.backup.confirmSnapshotRotation();
    const countAfter = (await U.data.list('/backups/')).length;
    return { noPull, expired, changedSignIn, paused, markerFailure, countAborted, path, early, countBefore, disabled, countDisabled, after, countAfter, contents: await U.data.read(path) };
  });
  if (process.env.BASELINE) { assert.ok(snapshot.noPull); console.log('Prior public app captured a synthetic snapshot without any successful pull'); process.exitCode=0; } else {
  assert.equal(snapshot.noPull, null); assert.equal(snapshot.expired, null); assert.equal(snapshot.changedSignIn, null); assert.equal(snapshot.paused, null);
  assert.equal(snapshot.markerFailure, 'Synthetic marker write failure'); assert.equal(snapshot.countAborted, 5);
  assert.equal(snapshot.early, false); assert.equal(snapshot.countBefore, 6);
  assert.equal(snapshot.disabled, false); assert.equal(snapshot.countDisabled, 6);
  assert.equal(snapshot.after, true); assert.equal(snapshot.countAfter, 5);
  const isolated = await browser.newContext({ serviceWorkers: 'block' });
  await isolated.route('**/*', r => new URL(r.request().url()).origin === new URL(base).origin ? r.continue() : r.abort());
  await isolated.addInitScript(() => {
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.sync', '0');
  });
  const restore = await isolated.newPage(); await restore.goto(base.href); await restore.locator('#signin.on').waitFor();
  await restore.evaluate(({ path, contents }) => window.Ultima.data.save(path, contents), snapshot);
  await restore.locator('#signin').click();
  await restore.getByRole('button', { name: 'Settings', exact: true }).click();
  await restore.getByRole('button', { name: 'Backup', exact: true }).click();
  await restore.getByRole('button', { name: 'Restore snapshot', exact: true }).click();
  await restore.getByText('Cloud attachment files and uploaded audio are not included.', { exact: false }).waitFor();
  if (process.env.A11_SHOTS) await restore.screenshot({ path: process.env.A11_SHOTS + '/ultima-a11-snapshot-restore.png' });
  await restore.getByRole('button', { name: 'Merge (safe)' }).click();
  await restore.getByRole('heading', { name: 'Import done' }).waitFor();
  const inventory = await restore.evaluate(async () => {
    const U = window.Ultima, tree = await U.tree.load();
    const child = tree.children('a11-root')[0];
    const tags = JSON.parse(await U.data.read('/tagdata/a11-child.json'));
    const media = JSON.parse(await U.data.read('/media/' + child.img + '.json'));
    return [tree.get('a11-root').title, child.title, tags.values.demo.sample, media.name, atob(media.data.split(',')[1])];
  });
  assert.deepEqual(inventory, ['Archived parent', 'Archived child', 'sample field data', 'Sample local attachment', 'Hello']);
  console.log('A11 local: no snapshot with no pull, expired/changed sign-in or pause. Marker failure aborts the new snapshot; a partial upload or disabled rotation keeps old backups. Both acknowledgments allow rotation; Settings restores notes, hierarchy, field and media in a fresh profile.');
  await isolated.close();
  }
} finally { await browser.close(); }
