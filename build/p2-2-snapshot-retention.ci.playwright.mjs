/* Item 2: real Settings UI and IndexedDB, with disposable providers and a small byte cap. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8982/');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
async function openBackup(syncBeforeOpen = true) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1, timezoneId: 'Asia/Riyadh' });
  await installPostEnrollmentFixture(ctx);
  await installLegacyGenerationStub(ctx);
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    if (localStorage.getItem('ultima.sync') === null) localStorage.setItem('ultima.sync', '0');
    if (localStorage.getItem('ultima.autobackup') === null) localStorage.setItem('ultima.autobackup', 'off');
  });
  const page = await ctx.newPage();
  await page.goto(base.href);
  await page.waitForFunction(() => window.Ultima?.data && window.Ultima?.loadBackup);
  await page.evaluate(async () => {
    const U = window.Ultima;
    await U.loadBackup(false);
    await U.store.clear(); U.runSync = () => Promise.resolve();
    for (const id of ['od', 'dbx']) {
      const owner = { id: 'synthetic-' + id, email: id + '@example.test' };
      localStorage.setItem('ultima.' + id + '.account', JSON.stringify(owner));
      localStorage.setItem('ultima.' + id + '.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      await U.store.setMeta('account.' + id, owner);
    }
    const put = async (path, value) => {
      await U.store.put({ path, content: JSON.stringify(value), v: 1, revs: { od: 'known', dbx: 'known' }, sv: { od: 1, dbx: 1 } });
    };
    window.seed = [];
    for (let i = 1; i <= 3; i++) {
      const path = '/backups/ultima-2022010' + i + '-0900.json';
      window.seed.push(path);
      await put(path, { app: 'ultima', kind: 'snapshot', v: 1, created: new Date(Date.UTC(2022, 0, i, 6)).toISOString(),
        files: { '/nodes/before.json': JSON.stringify({ title: 'é'.repeat(100) }) }, queue: [] });
    }
    await put('/nodes/live.json', { id: 'live', v: 1, title: 'ع'.repeat(175) });
    await put('/backups/manual-export.json', { v: 1, marker: 'not automatic' });
    localStorage.setItem('ultima.autobackup', 'daily');
  });
  await page.reload();
  await page.locator('#signin.on').waitFor();
  // Seed the app storage before signing in to the isolated browser UI, then mock the
  // synthetic accounts before the first deliberate sync. Requests stay on loopback.
  await page.evaluate(async preSync => {
    const U = window.Ultima;
    await U.loadBackup(false);
    U.runSync = () => Promise.resolve();
    window.seed = [1, 2, 3].map(i => '/backups/ultima-2022010' + i + '-0900.json');
    window.removed = [];
    const original = await U.data.list('');
    const revisions = Object.fromEntries(['od', 'dbx'].map(id => [id, new Map(original.map(row => [row.path, row.revs?.[id]]))]));
    const paths = original.map(row => row.path);
    window.remote = { od: new Set(paths), dbx: new Set(paths) };
    window.metadataReads = [];
    for (const id of ['od', 'dbx']) {
      const api = U.session.get(id).api;
      api.list = async () => ({ entries: [], cursor: 'synthetic', full: false });
      api.upload = async path => {
        if (id === 'dbx' && window.failUpload && path.startsWith('/backups/')) throw Object.assign(new Error('Synthetic upload error'), { kind: 'network' });
        const rev = 'saved-' + path;
        window.remote[id].add(path); revisions[id].set(path, rev); return { rev };
      };
      api.meta = async path => {
        const exists = window.remote[id].has(path);
        window.metadataReads.push([id, path, exists]);
        return exists ? { rev: revisions[id].get(path) || 'existing-' + path } : null;
      };
      api.remove = async (path, rev, check) => {
        if (id === 'dbx' && typeof check !== 'function') throw new Error('Dropbox cleanup needs a live OneDrive check');
        if (check) await check();
        if (id === 'dbx' && window.failRemoval) throw Object.assign(new Error('Synthetic cleanup error'), { kind: 'network' });
        if (id === 'dbx') {
          const last = window.metadataReads.filter(([, seen]) => seen === path).at(-1);
          if (last?.[0] !== 'od' || last[2] !== false) throw new Error('OneDrive absence was not checked before Dropbox cleanup');
        }
        window.remote[id].delete(path); revisions[id].delete(path); window.removed.push([id, path]);
      };
    }
    if (preSync) await U.sync.run();
  }, syncBeforeOpen);
  await page.locator('#signin').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Backup', exact: true }).click();
  return { ctx, page };
}

try {
  const { ctx, page } = await openBackup();
  const lastBefore = page.getByText('Last successful snapshot: ultima-20220103-0900.json', { exact: false });
  await lastBefore.waitFor();
  assert.equal(await page.getByLabel('Automatic snapshot schedule').inputValue(), 'daily');
  const oversized = await page.evaluate(async () => {
    const U = window.Ultima;
    U.fileSizePolicy = { ...U.fileSizePolicy, autoSnapshotTotalBytes: 128 };
    return { success: await U.backup.maybeAutoSnapshot(), saved: (await U.data.list('/backups/')).length, drops: window.removed.length };
  });
  assert.deepEqual(oversized, { success: false, saved: 4, drops: 0 });
  await page.getByRole('status').filter({ hasText: 'No older snapshots were removed. Use Export everything' }).waitFor();
  const quota = await page.evaluate(async () => {
    const U = window.Ultima;
    U.fileSizePolicy = { ...U.fileSizePolicy, autoSnapshotTotalBytes: 900 };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (record, ...rest) {
      if (this.name === 'meta' && record.k === 'backup.rotation' && record.v) throw new DOMException('Synthetic quota error', 'QuotaExceededError');
      return put.call(this, record, ...rest);
    };
    try { return { success: await U.backup.maybeAutoSnapshot(), saved: (await U.data.list('/backups/')).length }; }
    finally { IDBObjectStore.prototype.put = put; }
  });
  assert.deepEqual(quota, { success: false, saved: 4 });
  await page.getByRole('status').filter({ hasText: 'Automatic snapshot failed: storage is full.' }).waitFor();
  const pending = await page.evaluate(async () => {
    const U = window.Ultima;
    const started = await U.backup.maybeAutoSnapshot();
    window.failUpload = true; await U.sync.run(); await U.backup.confirmSnapshotRotation();
    return { started, count: (await U.data.list('/backups/')).length, drops: window.removed.length, status: await U.sync.snapshotStatus() };
  });
  assert.equal(pending.started, true); assert.equal(pending.count, 5); assert.equal(pending.drops, 0);
  assert.equal(pending.status.last, null); assert.equal(pending.status.error.stage, 'upload');
  const failure = page.getByRole('status').filter({ hasText: 'Snapshot upload failed on Dropbox: connection interrupted.' });
  await failure.waitFor();
  assert.ok(await lastBefore.isVisible(), 'partially uploaded copy does not replace last success');
  if (process.env.ITEM2_SHOTS) {
    await failure.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.ITEM2_SHOTS + '/item2-upload-failure.png' });
  }
  const cleanup = await page.evaluate(async () => {
    const U = window.Ultima;
    window.failUpload = false; window.failRemoval = true;
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const status = await U.sync.snapshotStatus();
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const failure = await U.sync.snapshotStatus();
    return { status, failure, removed: window.removed, retained: (await U.data.list('/backups/')).map(r => r.path) };
  });
  assert.ok(cleanup.status.last.path); assert.ok(Number.isFinite(cleanup.status.last.created));
  assert.equal(cleanup.status.pending, true); assert.equal(cleanup.status.cleaning, true);
  assert.equal(cleanup.failure.error.stage, 'cleanup');
  assert.deepEqual(cleanup.removed, [['od', '/backups/ultima-20220101-0900.json'], ['od', '/backups/ultima-20220102-0900.json']]);
  assert.ok(cleanup.retained.includes('/backups/ultima-20220103-0900.json'));
  assert.ok(cleanup.retained.includes('/backups/manual-export.json'));
  const lastLine = page.getByText('Last successful snapshot: ' + cleanup.status.last.path.split('/').at(-1), { exact: false });
  await lastLine.waitFor();
  await page.getByRole('status').filter({ hasText: 'Old snapshot cleanup failed on Dropbox: connection interrupted.' }).waitFor();
  const done = await page.evaluate(async () => {
    const U = window.Ultima;
    window.failRemoval = false;
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const rows = (await U.data.list('/backups/')).filter(r => /ultima-\d/.test(r.path));
    return { status: await U.sync.snapshotStatus(), bytes: rows.reduce((sum, r) => sum + new TextEncoder().encode(r.content).length, 0),
      paths: rows.map(r => r.path), remote: Object.values(window.remote).map(paths => Array.from(paths).sort()) };
  });
  assert.equal(done.status.pending, false); assert.equal(done.status.error, null); assert.ok(done.bytes <= 900);
  assert.equal(done.paths.length, 2);
  assert.deepEqual(await page.getByLabel('Saved snapshots').locator('option').evaluateAll(opts => opts.map(o => o.value).sort()), [...done.paths].sort());
  for (const remotePaths of done.remote) {
    assert.deepEqual(remotePaths.filter(path => /ultima-\d/.test(path)), [...done.paths].sort());
    assert.ok(remotePaths.includes('/nodes/live.json') && remotePaths.includes('/backups/manual-export.json'));
  }
  if (process.env.ITEM2_SHOTS) {
    await lastLine.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.ITEM2_SHOTS + '/item2-last-confirmed.png' });
  }
  await page.reload(); await page.locator('#signin.on').waitFor(); await page.locator('#signin').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Backup', exact: true }).click();
  await lastLine.waitFor();
  if (process.env.ITEM2_ROLLBACK_BASE) {
    const rollback = new URL(process.env.ITEM2_ROLLBACK_BASE);
    assert.equal(rollback.origin, base.origin, 'rollback must keep the same IndexedDB and local settings');
    const before = await page.evaluate(async path => window.Ultima.data.read(path), done.status.last.path);
    await page.goto(rollback.href); await page.locator('#signin.on').waitFor(); await page.locator('#signin').click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Backup', exact: true }).click();
    const list = page.getByLabel('Saved snapshots');
    await list.getByRole('option', { name: done.status.last.path.split('/').at(-1).replace(/\.json$/, '') }).waitFor({ state: 'attached' });
    await list.selectOption(done.status.last.path);
    const after = await page.evaluate(async path => window.Ultima.data.read(path), done.status.last.path);
    assert.equal(after, before, 'previous build reads the exact candidate snapshot bytes');
    await page.getByRole('button', { name: 'Restore snapshot', exact: true }).click();
    await page.getByText('Cloud attachment files and uploaded audio are not included.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Merge (safe)' }).click();
    await page.getByRole('heading', { name: 'Import done' }).waitFor();
    assert.equal(await page.evaluate(async () => JSON.parse(await window.Ultima.data.read('/nodes/live.json')).title), 'ع'.repeat(175));
    assert.equal(await page.evaluate(async () => JSON.parse(await window.Ultima.data.read('/backups/manual-export.json')).marker), 'not automatic');
    console.log('Rollback: previous build reopened the same profile, read the new snapshot byte-for-byte and restored the synthetic note without changing the unrelated file.');
  }
  console.log(`Item 2: 4 automatic copies became 2 (${done.bytes}/900 UTF-8 bytes) on both mock stores; oldest two only. Oversize and quota kept every old copy; pending upload did not claim success; upload and cleanup errors appeared in Settings; last confirmation survived a reload.`);
  await ctx.close();

  const startup = await openBackup(false);
  await startup.page.getByText('No cloud-confirmed snapshot recorded yet.').waitFor();
  await startup.page.getByLabel('Saved snapshots').locator('option').nth(2).waitFor({ state: 'attached' });
  await startup.page.evaluate(() => window.Ultima.sync.run());
  await startup.page.getByText('Last successful snapshot: ultima-20220103-0900.json', { exact: false }).waitFor();
  await startup.ctx.close();

  const loss = await openBackup();
  await loss.page.getByText('Last successful snapshot: ultima-20220103-0900.json', { exact: false }).waitFor();
  const result = await loss.page.evaluate(async () => {
    const U = window.Ultima;
    U.fileSizePolicy = { ...U.fileSizePolicy, autoSnapshotTotalBytes: 900 };
    const replacement = await U.backup.snapshotNow(new Date(), true);
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const staged = await U.sync.snapshotStatus();
    const list = U.session.get('od').api.list;
    U.session.get('od').api.list = async () => { throw Object.assign(new Error('Synthetic pull failure'), { kind: 'network' }); };
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const during = window.removed.slice();
    window.remote.od.delete(replacement);
    U.session.get('od').api.list = async () => ({ entries: [{ path: replacement, tag: 'deleted' }], cursor: 'after-delete', full: false });
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    U.session.get('od').api.list = list;
    const state = await U.sync.snapshotStatus();
    return { replacement, staged, during, state, landed: window.removed.filter(([, path]) => path !== replacement),
      historical: window.seed.every(path => Object.values(window.remote).every(set => set.has(path))),
      saved: (await U.data.list('/backups/')).map(r => r.path) };
  });
  assert.equal(result.staged.last.path, result.replacement);
  assert.equal(result.staged.cleaning, true);
  assert.deepEqual(result.during, [], 'failed pull cannot authorize any older Snapshot deletion');
  assert.equal(result.state.last, null);
  assert.equal(result.state.lost, result.replacement);
  assert.equal(result.state.pending, false);
  assert.equal(result.state.error.kind, 'missing');
  assert.deepEqual(result.landed, []);
  assert.ok(result.historical);
  assert.equal(result.saved.filter(path => /ultima-2022010/.test(path)).length, 3);
  await loss.page.getByRole('status').filter({ hasText: 'the replacement could not be verified. Ultima stopped cleanup.' }).waitFor();
  await loss.page.getByText('Last successful snapshot: ultima-20220103-0900.json', { exact: false }).waitFor();
  assert.equal(await loss.page.getByLabel('Saved snapshots').locator('option').count(), 3);
  if (process.env.ITEM2_SHOTS) await loss.page.screenshot({ path: process.env.ITEM2_SHOTS + '/item2-replacement-lost.png' });
  await loss.ctx.close();

  const partial = await openBackup();
  const preAck = await partial.page.evaluate(async () => {
    const U = window.Ultima;
    U.fileSizePolicy = { ...U.fileSizePolicy, autoSnapshotTotalBytes: 900 };
    const replacement = await U.backup.snapshotNow(new Date(), true);
    window.failUpload = true;
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const partialOnOne = window.remote.od.has(replacement) && !window.remote.dbx.has(replacement);
    const pending = await U.sync.snapshotStatus();
    const api = U.session.get('od').api, list = api.list;
    window.remote.od.delete(replacement);
    window.failUpload = false;
    api.list = async () => ({ entries: [{ path: replacement, tag: 'deleted' }], cursor: 'after-delete', full: false });
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    api.list = list;
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    return { replacement, partialOnOne, pending, after: await U.sync.snapshotStatus(),
      lostLocal: !(await U.store.get(replacement)), removed: window.removed.slice(),
      absenceChecks: window.metadataReads.filter(([, path]) => path === replacement),
      kept: window.seed.every(path => Object.values(window.remote).every(store => store.has(path))),
      next: await U.backup.snapshotNow(new Date(Date.now() + 8 * 86400000), true) };
  });
  assert.ok(preAck.partialOnOne);
  assert.equal(preAck.pending.pending, true);
  assert.equal(preAck.pending.cleaning, false);
  assert.equal(preAck.after.pending, false);
  assert.deepEqual(preAck.after.error, { stage: 'upload', kind: 'missing' });
  assert.equal(preAck.after.lost, preAck.replacement);
  assert.ok(preAck.lostLocal && preAck.kept && preAck.next);
  assert.deepEqual(preAck.absenceChecks, [['dbx', preAck.replacement, false]]);
  assert.deepEqual(preAck.removed, []);
  await partial.page.getByRole('status').filter({ hasText: 'Snapshot upload failed: the replacement could not be verified.' }).waitFor();
  await partial.ctx.close();

  const external = await openBackup();
  const externalPrior = external.page.getByText('Last successful snapshot: ultima-20220103-0900.json', { exact: false });
  await externalPrior.waitFor();
  const externalPath = '/backups/ultima-20230104-0900.json';
  await external.page.evaluate(async path => {
    const U = window.Ultima;
    const text = JSON.stringify({ app: 'ultima', kind: 'snapshot', v: 1, created: '2023-01-04T06:00:00Z', files: {}, queue: [] });
    for (const id of ['od', 'dbx']) {
      const api = U.session.get(id).api, rev = id + '-other-device-copy';
      window.remote[id].add(path);
      api.list = async () => ({ entries: [{ path, rev, tag: 'file' }], cursor: 'other-device', full: false });
      api.download = async () => ({ rev, text });
    }
    await U.sync.run();
  }, externalPath);
  await external.page.getByText('Last successful snapshot: ultima-20230104-0900.json', { exact: false }).waitFor();
  assert.equal(await external.page.getByLabel('Saved snapshots').locator('option').evaluateAll((opts, path) => opts.filter(o => o.value === path).length, externalPath), 1);
  assert.ok(!(await externalPrior.isVisible()));
  if (process.env.ITEM2_SHOTS) await external.page.screenshot({ path: process.env.ITEM2_SHOTS + '/item2-external-confirmed.png' });
  await external.ctx.close();

  const ordinary = await openBackup();
  const rotated = await ordinary.page.evaluate(async () => {
    const U = window.Ultima;
    U.fileSizePolicy = { ...U.fileSizePolicy, autoSnapshotTotalBytes: 900 };
    const old = await U.store.get(window.seed[0]);
    delete old.revs.dbx;
    window.remote.dbx.delete(old.path);
    await U.store.put(old);
    const replacement = await U.backup.snapshotNow(new Date(), true);
    const keptBeforeAck = window.remote.od.has(old.path);
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    const after = (await U.data.list('/backups/')).filter(r => /ultima-\d/.test(r.path));
    return { old: old.path, replacement, keptBeforeAck, removed: window.removed, after: after.map(r => r.path),
      bytes: after.reduce((sum, r) => sum + new TextEncoder().encode(r.content).length, 0),
      last: (await U.sync.snapshotStatus()).last };
  });
  assert.ok(rotated.replacement && rotated.keptBeforeAck);
  assert.ok(rotated.removed.some(([id, path]) => id === 'od' && path === rotated.old));
  assert.ok(!rotated.after.includes(rotated.old) && rotated.after.includes(rotated.replacement));
  assert.ok(rotated.after.length <= 5 && rotated.bytes <= 900);
  assert.equal(rotated.last.path, rotated.replacement);
  await ordinary.ctx.close();

  const protectedOld = await openBackup();
  const protectedResult = await protectedOld.page.evaluate(async () => {
    const U = window.Ultima;
    U.fileSizePolicy = { ...U.fileSizePolicy, autoSnapshotTotalBytes: 900 };
    const old = await U.store.get(window.seed[0]);
    await U.store.put({ ...old, content: JSON.stringify({ ...JSON.parse(old.content), v: 999 }) });
    const created = [];
    for (let i = 0; i < 6; i++) {
      localStorage.removeItem('ultima.autobackup.last');
      created.push(await U.backup.maybeAutoSnapshot());
      await U.sync.run(); await U.backup.confirmSnapshotRotation();
    }
    const counts = Object.values(window.remote).map(set => [...set].filter(path => /ultima-\d/.test(path)).length);
    const kept = window.seed.every(path => Object.values(window.remote).every(set => set.has(path)));
    return { created, counts, kept, removed: window.removed.slice(), status: await U.sync.snapshotStatus(), old };
  });
  assert.deepEqual(protectedResult.created, Array(6).fill(false));
  assert.deepEqual(protectedResult.counts, [3, 3]);
  assert.ok(protectedResult.kept);
  assert.deepEqual(protectedResult.removed, []);
  assert.equal(protectedResult.status.pending, false);
  assert.equal(protectedResult.status.error.kind, 'protected');
  await protectedOld.page.getByRole('status').filter({ hasText: 'Automatic snapshots paused: a protected copy blocks cleanup. Use Export everything.' }).waitFor();
  if (process.env.ITEM2_SHOTS) await protectedOld.page.screenshot({ path: process.env.ITEM2_SHOTS + '/item2-protected-pause.png' });
  assert.ok(await protectedOld.page.evaluate(async old => {
    const U = window.Ultima;
    await U.store.put(old); // Simulate restoration of a readable copy on a healthy store.
    await U.sync.run();
    const resumed = await U.backup.maybeAutoSnapshot();
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    await U.sync.run(); await U.backup.confirmSnapshotRotation();
    return resumed && !(await U.sync.snapshotStatus()).error;
  }, protectedResult.old));
  await protectedOld.ctx.close();

  const newest = await openBackup();
  const unverified = await newest.page.evaluate(async () => {
    const U = window.Ultima;
    const saved = await U.store.get(window.seed.at(-1));
    const row = { ...saved, revs: { od: 'known' } };
    window.remote.dbx.delete(row.path);
    await U.store.put(row);
    return { saved, paused: !(await U.backup.maybeAutoSnapshot()), state: await U.sync.snapshotStatus(),
      remoteCounts: Object.values(window.remote).map(set => [...set].filter(path => /ultima-\d/.test(path)).length),
      removed: window.removed.slice() };
  });
  assert.ok(unverified.paused);
  assert.equal(unverified.state.error.kind, 'newest');
  assert.deepEqual(unverified.remoteCounts, [3, 2]);
  assert.deepEqual(unverified.removed, []);
  await newest.page.getByRole('status').filter({ hasText: 'Automatic snapshots paused: the newest copy is not verified. Use Export everything.' }).waitFor();
  assert.ok(await newest.page.evaluate(async row => {
    const U = window.Ultima;
    // The provider acknowledges the older pending upload; the next due check resumes normally.
    window.remote.dbx.add(row.path);
    await U.store.put(row);
    await U.sync.run();
    return U.backup.maybeAutoSnapshot();
  }, unverified.saved));
  await newest.ctx.close();
  console.log('Amended policy: ordinary unverified older copy rotates out; six due tries keep all future-format copies without exceeding caps; unverified newest pauses and automatic capture resumes when safe.');
  console.log('Review regressions: Backup refreshes after first sync; missing replacement or failed pull cancels or withholds older-copy deletion; pre-ack loss cannot block a later capture; Backup updates after another device saves a new copy.');
} finally { await browser.close(); }
