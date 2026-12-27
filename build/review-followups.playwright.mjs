/* Uses synthetic data and intercepted requests only. No Dropbox or OneDrive account is contacted. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE || 'http://localhost:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const shots = process.env.FOLLOWUP_SHOTS;
// Optional loopback subgroups only for runners with a shorter per-process limit than CI.
const selected = process.env.FOLLOWUP_GROUPS?.split(',').map(Number);
if (selected) assert.ok(selected.length && selected.every(n => Number.isInteger(n) && n >= 1 && n <= 12));
const runGroup = n => !selected || selected.includes(n);
const openSettings = async (page, tab) => {
  await page.locator('#signin').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: tab, exact: true }).click();
};
const makeContext = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 820 }, serviceWorkers: 'block' });
  await installPostEnrollmentFixture(ctx);
  await installLegacyGenerationStub(ctx);
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.od.account', JSON.stringify({ name: 'Synthetic', email: 'owner@example.test' }));
  });
  return ctx;
};
const read = (page, path) => page.evaluate(path => window.Ultima.data.read(path).then(JSON.parse), path);
const noErrors = [];
const boot = async (ctx, path = '') => {
  const page = await ctx.newPage();
  page.on('pageerror', e => noErrors.push(e.message));
  await page.goto(new URL(path, base).href);
  await page.locator('#signin.on').waitFor();
  return page;
};

try {
  /* Mixed inline and tagged fields retain their own identities. */
  if (runGroup(1)) {
    const ctx=await makeContext(), pg=await boot(ctx);
    const tag=await pg.evaluate(async()=>{
      const U=window.Ultima;
      const a=await U.tags.create({name:'Demo tag'}), b=await U.tags.create({name:'Other demo tag'});
      for(const [d,name] of [[a,'Tag memo'],[b,'Second tag memo']]) await U.tags.update(d.id,{fields:[{id:'same',name,type:'text'},{id:'empty',name:'Unused tag value',type:'text'}]});
      await U.tree.createFromDraft('b01-note',{title:'Mixed test note',fl:[{id:'same',name:'Name inline',type:'text',value:''},{id:'full',name:'Quantity inline',type:'number',value:3}]});
      await U.tags.tag('b01-note',a.id); await U.tags.tag('b01-note',b.id);
      await U.tags.setValue('b01-note',a.id,'same','Tag note'); await U.tags.setValue('b01-note',b.id,'same','Separate value');
      return a.id;
    });
    await pg.goto(new URL('#/h/nd',base).href);
    const row=pg.locator('.oitem[data-id="b01-note"]');
    await row.getByRole('textbox',{name:'Line',exact:true}).waitFor();
    assert.deepEqual(await row.getByRole('textbox',{name:'Field name',exact:true}).evaluateAll(inputs=>inputs.map(x=>x.value)),['Name inline','Quantity inline']);
    const inline=row.locator('[data-inline-field="same"]');
    await inline.getByRole('textbox',{name:'Field value'}).fill('Inline value');
    await inline.getByRole('textbox',{name:'Field value'}).press('Tab');
    const number=row.locator('[data-inline-field="full"]').getByRole('spinbutton',{name:'Field value'});
    await number.fill('4'); await number.press('Tab');
    await row.getByRole('button',{name:'Edit Tag memo',exact:true}).focus();
    await row.getByRole('button',{name:'Edit Tag memo',exact:true}).press('Enter');
    const tagBox=row.locator('.ofrow[data-tag-id="'+tag+'"]').getByRole('textbox',{name:'Tag memo',exact:true});
    await tagBox.fill('Revised tag note'); await tagBox.press('Tab');
    await row.getByRole('button',{name:'Edit Tag memo',exact:true}).click();
    await row.getByText('Revised tag note',{exact:true}).waitFor();
    await row.getByText('Separate value',{exact:true}).waitFor();
    await row.getByRole('button',{name:'Fields and sub pages shown'}).click();
    await inline.waitFor({state:'detached'});
    await row.getByRole('button',{name:'Only sub pages shown'}).click();
    assert.equal(await inline.getByRole('textbox',{name:'Field value'}).inputValue(),'Inline value');
    assert.equal(await number.inputValue(),'4');
    await pg.reload();
    await row.getByText('Revised tag note',{exact:true}).waitFor();
    assert.equal(await inline.getByRole('textbox',{name:'Field value'}).inputValue(),'Inline value');
    if (shots) await pg.screenshot({path:shots+'/ultima-b01-mixed-fields.png'});
    console.log('B01: mixed tag and inline fields keep independent values after editing and reload.');
    await ctx.close();
  }
  /* Two stale Home settings panels cannot write over each other. Missing tabs still surface their lines. */
  if (runGroup(2)) {
    const ctx = await makeContext(), first = await boot(ctx), second = await boot(ctx);
    await first.evaluate(async () => {
      const U = window.Ultima;
      await U.data.save('/home-tabs.json', JSON.stringify({ v: 1, extra: 'preserve', tabs: [
        { id: 'a', name: 'First', icon: 'list', tint: 'gray', order: 0, other: 'preserve' },
        { id: 'b', name: 'Second', icon: 'star', tint: 'blue', order: 1 },
      ] }));
      await U.tree.createFromDraft('old-tab-note', { tab: 'removed', title: 'Recover this line' });
    });
    await Promise.all([openSettings(first, 'View'), openSettings(second, 'View')]);
    const name1 = first.getByRole('textbox', { name: 'Tab name' }).first();
    await name1.fill('Renamed first'); await name1.press('Tab');
    await first.waitForFunction(async () => JSON.parse(await window.Ultima.data.read('/home-tabs.json')).tabs[0].name === 'Renamed first');
    const name2 = second.getByRole('textbox', { name: 'Tab name' }).nth(1);
    await name2.fill('Renamed second'); await name2.press('Tab');
    await second.waitForFunction(async () => JSON.parse(await window.Ultima.data.read('/home-tabs.json')).tabs[1].name === 'Renamed second');
    const data = await read(second, '/home-tabs.json');
    assert.equal(data.extra, 'preserve');
    assert.equal(data.tabs[0].other, 'preserve');
    assert.deepEqual(data.tabs.map(t => [t.name, t.icon, t.tint]), [['Renamed first', 'list', 'gray'], ['Renamed second', 'star', 'blue']]);
    await first.goto(new URL('#/h/a', base).href);
    await first.locator('.oitem[data-id="old-tab-note"]').waitFor();
    await ctx.close();
  }
  /* Reordering an older outline snapshot must preserve a title saved by another tab.
     A real pending edit still has to save when its own line is moved. */
  if (runGroup(3)) {
    const ctx = await makeContext(), writer = await boot(ctx);
    await writer.evaluate(async () => {
      const tree = window.Ultima.tree;
      await tree.createFromDraft('a01-anchor', { title: 'Anchor', order: 0 });
      await tree.createFromDraft('a01-note', { title: 'Original title', order: 1 });
    });
    const mover = await boot(ctx, '#/h/nd');
    await writer.goto(new URL('#/h/nd', base).href);
    const titleIn = page => page.locator('textarea.ltxt[data-id="a01-note"]');
    await titleIn(mover).waitFor();
    assert.equal(await titleIn(mover).inputValue(), 'Original title');
    await titleIn(writer).fill('Newer title from the other tab');
    await titleIn(writer).press('Escape');
    assert.equal(await writer.evaluate(() => window.Ultima.outline.flushAndCheck()), true);
    const path = '/nodes/a01-note.json';
    assert.equal((await read(writer, path)).title, 'Newer title from the other tab');

    assert.equal(await titleIn(mover).inputValue(), 'Original title');
    await titleIn(mover).press('Alt+ArrowUp');
    assert.equal(await mover.evaluate(() => window.Ultima.outline.flushAndCheck()), true);
    let moved = await read(writer, path);
    assert.equal(moved.title, 'Newer title from the other tab', 'moving a stale outline may not rewrite the title');
    assert.ok(moved.order < (await read(writer, '/nodes/a01-anchor.json')).order);

    await mover.reload();
    await titleIn(mover).waitFor();
    assert.equal(await titleIn(mover).inputValue(), 'Newer title from the other tab');
    await titleIn(mover).press('Alt+ArrowDown');
    assert.equal(await mover.evaluate(() => window.Ultima.outline.flushAndCheck()), true);
    const pending = await titleIn(mover).evaluate(input => {
      input.focus();
      input.value = 'Intentional edit while moving';
      input.setSelectionRange(11, 11);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const outline = window.Ultima.outline.current;
      const queued = Boolean(outline.timers['a01-note']);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      const active = document.activeElement;
      return { queued, id: active.dataset.id, caret: active.selectionStart, text: active.value };
    });
    assert.deepEqual(pending, { queued: true, id: 'a01-note', caret: 11, text: 'Intentional edit while moving' });
    assert.equal(await mover.evaluate(() => window.Ultima.outline.flushAndCheck()), true);
    moved = await read(writer, path);
    assert.equal(moved.parent, 'a01-anchor');
    assert.equal(moved.title, 'Intentional edit while moving');
    await writer.reload();
    await writer.locator('.oitem[data-id="a01-anchor"] .oitem[data-id="a01-note"]').waitFor();
    assert.equal(await titleIn(writer).inputValue(), 'Intentional edit while moving');
    if (shots) await writer.screenshot({ path: shots + '/ultima-a01-title-and-move.png' });
    console.log('A01 local: stale-tab reorder preserves newer title; pending title and caret survive keyboard indent.');
    await ctx.close();
  }
  /* Replace must preserve a newer write even when the preview counts stay the same. */
  if (runGroup(4)) {
    const ctx = await makeContext(), preview = await boot(ctx), editor = await boot(ctx);
    const exported = await preview.evaluate(async () => {
      const U = window.Ultima;
      await U.tree.createFromDraft('a02-note', { title: 'Title from export' });
      if (U.loadBackup) await U.loadBackup(true);
      const archive = U.backup.build('raw', await U.data.snapshot());
      await U.tree.patch('a02-note', { title: 'Title when preview opened' });
      return Array.from(archive.bytes);
    });
    const notes = '/nodes/a02-note.json';
    const backup = async () => openSettings(preview, 'Backup');
    const choose = async () => {
      await preview.locator('input[aria-label="Choose an Ultima export zip"]').setInputFiles({
        name: 'synthetic-ultima-export.zip', mimeType: 'application/zip', buffer: Buffer.from(exported)
      });
      await preview.getByRole('button', { name: 'Replace…' }).click({noWaitAfter:true});
      await preview.getByRole('heading', { name: 'Replace this device\'s copy?' }).waitFor();
    };
    await backup(); await choose();
    await editor.evaluate(() => window.Ultima.tree.patch('a02-note', { title: 'Newer edit after preview' }));
    await preview.getByRole('button', { name: 'Replace', exact: true }).click({noWaitAfter:true});
    const stale = preview.getByRole('heading', { name: 'Preview out of date' });
    await stale.or(preview.getByRole('heading', { name: 'Import done' })).waitFor();
    assert.equal((await read(editor, notes)).title, 'Newer edit after preview', 'a stale confirmation cannot overwrite a newer edit');
    await stale.waitFor();
    assert.equal(await preview.evaluate(() => window.Ultima.data.replaceRecovery()), undefined);
    if (shots) await preview.screenshot({ path: shots + '/ultima-a02-stale-preview.png' });
    await preview.getByRole('button', { name: 'Review updated preview' }).click();
    await preview.getByRole('button', { name: 'Replace…' }).click({noWaitAfter:true});

    // Hold the same cross-tab lock a sync cycle uses. Meanwhile change the set of notes.
    await editor.evaluate(() => new Promise(resolve => {
      navigator.locks.request('ultima.sync', () => new Promise(release => {
        window.releaseSync = release;
        resolve();
      }));
    }));
    await preview.getByRole('button', { name: 'Replace', exact: true }).click({noWaitAfter:true});
    await editor.waitForFunction(async () => (await navigator.locks.query()).pending.some(x => x.name === 'ultima.sync'));
    await editor.evaluate(async () => {
      await window.Ultima.tree.createFromDraft('a02-fresh', { title: 'Note added while sync was busy' });
      window.releaseSync();
    });
    await stale.waitFor();
    assert.equal((await read(editor, '/nodes/a02-fresh.json')).title, 'Note added while sync was busy');
    assert.equal((await read(editor, notes)).title, 'Newer edit after preview');
    assert.equal(await preview.evaluate(() => window.Ultima.data.replaceRecovery()), undefined);
    await preview.getByRole('button', { name: 'Review updated preview' }).click();
    await preview.getByRole('button', { name: 'Replace…' }).click({noWaitAfter:true});

    // A simulated storage failure after the recovery write is queued must abort everything.
    await preview.evaluate(() => {
      const original = IDBObjectStore.prototype.put;
      window.restorePut = () => { IDBObjectStore.prototype.put = original; };
      IDBObjectStore.prototype.put = function (value, ...args) {
        if (this.name === 'files' && value.path === '/nodes/a02-note.json') throw Error('Synthetic IndexedDB write failure');
        return original.call(this, value, ...args);
      };
    });
    await preview.getByRole('button', { name: 'Replace', exact: true }).click({noWaitAfter:true});
    await preview.getByRole('heading', { name: 'Replace stopped' }).waitFor();
    assert.equal((await read(editor, notes)).title, 'Newer edit after preview');
    assert.equal(await preview.evaluate(() => window.Ultima.data.replaceRecovery()), undefined);
    await preview.evaluate(() => window.restorePut());
    await preview.getByRole('button', { name: 'OK', exact: true }).click({noWaitAfter:true});
    await choose();
    await preview.getByRole('button', { name: 'Replace', exact: true }).click({noWaitAfter:true});
    await preview.getByRole('heading', { name: 'Import done' }).waitFor();
    assert.equal((await read(editor, notes)).title, 'Title from export');
    assert.equal(await read(editor, '/nodes/a02-fresh.json'), null);
    await preview.getByRole('button', { name: 'OK', exact: true }).click({noWaitAfter:true});
    const download = preview.waitForEvent('download');
    await preview.getByRole('button', { name: 'Download pre-Replace export' }).click();
    const data = await download;
    const { readFile } = await import('node:fs/promises');
    const saved = Array.from(await readFile(await data.path()));
    const recovered = await preview.evaluate(buf => window.Ultima.backup.parseImport(new Uint8Array(buf)).files, saved);
    const copy = recovered.find(r => r.path === notes);
    assert.equal(JSON.parse(copy.content).title, 'Newer edit after preview');
    assert.equal(JSON.parse(recovered.find(r => r.path === '/nodes/a02-fresh.json').content).title, 'Note added while sync was busy');
    if (shots) await preview.screenshot({ path: shots + '/ultima-a02-recovery-export.png' });
    console.log('A02 local: stale title and file-set changes refused (including while sync lock held), transaction failure rolled back, new explicit confirmation passed, recovery ZIP reopened.');
    await ctx.close();
  }
  /* Archive audio can be recovered independently, never published over the live recording. */
  if (runGroup(5)) {
    const ctx = await makeContext(), page = await boot(ctx);
    const archive = await page.evaluate(async () => {
      const U = window.Ultima, old = 'data:audio/webm;base64,AQID', newer = 'data:audio/webm;base64,BAUG';
      localStorage.setItem('ultima.dbx.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      localStorage.setItem('ultima.dbx.account', JSON.stringify({ email: 'dropbox@example.test' }));
      await U.tree.createFromDraft('a05-note', { title: 'Live note', a: { dur: 3 } });
      await U.store.addQueue({ nid: 'a05-note', data: newer });
      await U.data.save('/nodes/a05-existing.json', '{"v":1,"id":"a05-existing","title":"Other live note","order":1}');
      window.audioStates = { od: 'data:audio/webm;base64,BgcI', dbx: 'data:audio/webm;base64,BgcI' };
      window.audioWrites = [];
      window.interruptDropbox = true;
      for (const id of ['od', 'dbx']) {
        const api = U.session.get(id).api;
        api.meta = async () => ({ rev: 'seen' });
        api.download = async () => ({ text: window.audioStates[id] });
        api.upload = async (path, data, rev) => {
          if (id === 'dbx' && window.interruptDropbox) throw Object.assign(new Error('Synthetic offline'), { kind: 'network' });
          if (!rev) throw Object.assign(new Error('Already exists'), { kind: 'conflict' });
          window.audioWrites.push([id, path, data]); window.audioStates[id] = data; return { rev: 'new' };
        };
      }
      if (U.loadBackup) await U.loadBackup(true);
      const raw = U.backup.build('raw', {
        files: [{ path: '/nodes/a05-archive.json', content: '{"v":1,"id":"a05-archive","title":"Archived text","order":2}' }],
        queue: [{ nid: 'a05-note', data: old }]
      }, new Date(), { recordings: [{ id: 'a05-note', bytes: new Uint8Array([2, 3, 4]) }] });
      const corrupt = U.zip.read(raw.bytes).map(({ name, data }) => ({ name, data }));
      corrupt.find(x => x.name === 'recordings/a05-note.webm').data = new Uint8Array([1, 1]);
      return { ok: [...raw.bytes], bad: [...U.zip.write(corrupt)] };
    });
    const setZip = bytes => page.locator('input[aria-label="Choose an Ultima export zip"]').setInputFiles({
      name: 'synthetic-recordings.zip', mimeType: 'application/zip', buffer: Buffer.from(bytes)
    });
    await openSettings(page, 'Backup');
    await setZip(archive.bad);
    if (await page.evaluate(() => Boolean(window.Ultima.data.importedAudio))) {
      await page.getByRole('heading', { name: 'Import stopped' }).waitFor();
      assert.equal(await read(page, '/nodes/a05-archive.json'), null);
      assert.deepEqual(await page.evaluate(() => window.Ultima.data.importedAudio()), []);
      await page.getByRole('button', { name: 'OK', exact: true }).click();
      await setZip(archive.ok);
    } // the baseline accepts bad legacy metadata; exercise its upload behavior below
    await page.getByRole('button', { name: 'Merge (safe)' }).click();
    await page.getByRole('heading', { name: 'Import done' }).waitFor();
    const audio = await page.evaluate(async () => {
      const U = window.Ultima;
      await U.audio.idle(); await U.audio.flush();
      const pending = (await U.store.queueAll()).map(x => x.data);
      window.interruptDropbox = false;
      await U.audio.flush();
      return { pending, cloud: window.audioStates, writes: window.audioWrites };
    });
    const newest = 'data:audio/webm;base64,BAUG';
    assert.deepEqual(audio.cloud, { od: newest, dbx: newest }, 'old backup audio cannot overwrite the live recording, including after retry');
    assert.deepEqual(audio.pending, [newest]);
    assert.ok(audio.writes.every(([, , data]) => data === newest));
    assert.equal((await read(page, '/nodes/a05-archive.json')).title, 'Archived text');
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    const reopen = await boot(ctx);
    await openSettings(reopen, 'Backup');
    const local = await reopen.evaluate(() => window.Ultima.data.importedAudio());
    assert.deepEqual(local.map(x => x.data).sort(), ['data:audio/webm;base64,AQID', 'data:audio/webm;base64,AgME']);
    const download = reopen.waitForEvent('download');
    await reopen.getByRole('button', { name: 'Download imported recordings' }).click();
    const data = await download;
    const { readFile } = await import('node:fs/promises');
    const bytes = Array.from(await readFile(await data.path()));
    const downloaded = await reopen.evaluate(buf => window.Ultima.backup.parseImport(new Uint8Array(buf)).queue, bytes);
    assert.deepEqual(downloaded.map(x => x.data).sort(), local.map(x => x.data).sort());
    if (shots) await reopen.screenshot({ path: shots + '/ultima-a05-separate-recordings.png' });
    console.log('A05 local: corrupt archive refused before writes; both mock clouds keep the newest recording through interruption and retry; two older copies separately downloaded after reopening.');
    await ctx.close();
  }
  /* Permanent deletion has an interruption record and must not offer partial restore. */
  if (runGroup(6)) {
    const ctx = await makeContext(), first = await boot(ctx);
    const root = '/nodes/a03-root.json', child = '/nodes/a03-child.json', tag = '/tagdata/a03-root.json', media = '/media/a03-photo.json';
    const markers = new Map();
    await ctx.exposeBinding('a03Marker', (_, action, path, text) => {
      assert.match(path, /^\/ultima-trash-[0-9a-f]{64}\.marker$/);
      if (action === 'put') {
        if (markers.has(path)) return false;
        markers.set(path, text); return true;
      }
      return markers.get(path) || null;
    });
    const mockMarkers = page => page.evaluate(() => {
      const api = Ultima.session.get('od').api;
      api.meta = async path => (await window.a03Marker('get', path)) ? { rev: 'm1' } : null;
      api.download = async path => ({ text: await window.a03Marker('get', path), rev: 'm1' });
      api.upload = async (path, text, rev) => {
        if (rev || !(await window.a03Marker('put', path, text))) throw Object.assign(new Error('Marker already exists'), { kind: 'conflict' });
        return { rev: 'm1' };
      };
    });
    await mockMarkers(first);

    await first.evaluate(async ([root, child, tag, media]) => {
      const U = window.Ultima;
      await U.store.setMeta('account.od', { email: 'owner@example.test' });
      await U.tree.createFromDraft('a03-root', { title: 'Group to delete', deleted: true, dt: 18, img: 'a03-photo', a: { dur: 2 } });
      await U.tree.createFromDraft('a03-child', { title: 'Child note', parent: 'a03-root', deleted: true, dt: 18 });
      await U.data.save(tag, '{"v":1,"fields":{"summary":"tag content"}}');
      await U.data.save(media, '{"v":1,"name":"synthetic picture"}');
      for (const path of [root, child, tag, media]) await U.store.mutateFile(path, r => {
        r.revs.od = 'base'; r.sv.od = r.v; r.dirty = false; return r;
      });
      const addMeta = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (row, ...args) {
        if (this.name === 'meta' && row.k === 'purge.a03-root') throw new Error('Synthetic interruption before the journal saves');
        return addMeta.call(this, row, ...args);
      };
      const savedRemove = U.data.remove;
      const savedReviewed = U.data.removeReviewed;
      const stopMedia = (old, path, ...args) => path === media
        ? Promise.reject(new Error('Synthetic interruption at image removal')) : old(path, ...args);
      U.data.remove = (path, ...args) => stopMedia(savedRemove, path, ...args);
      if (savedReviewed) U.data.removeReviewed = (path, ...args) => stopMedia(savedReviewed, path, ...args);
      window.clearMetaError = () => { IDBObjectStore.prototype.add = addMeta; };
      window.a03AudioOkay = !savedReviewed;
      U.audio.reviewPurge = async id => ({ id });
      U.audio.removeReviewedPurge = async () => { if (!window.a03AudioOkay) throw new Error('A recording deletion is still waiting for cloud confirmation.'); };
    }, [root, child, tag, media]);
    const journalCapable = await first.evaluate(() => Boolean(window.Ultima.store.listMeta));
    if (journalCapable) {
      await assert.rejects(first.evaluate(() => window.Ultima.bin.purge('a03-root')), /before the journal saves/);
      assert.ok(await read(first, tag), 'no files are removed if the journal could not be stored');
      await first.evaluate(() => window.clearMetaError());
      await assert.rejects(first.evaluate(() => window.Ultima.bin.purge('a03-root')), /recording deletion is still waiting/);
      assert.ok(await read(first, tag), 'metadata stays intact while recording deletion is not confirmed');
      await first.evaluate(() => { window.a03AudioOkay = true; });
    }
    await assert.rejects(first.evaluate(() => window.Ultima.bin.purge('a03-root')), /interruption at image removal/);
    assert.equal(await read(first, tag), null);
    assert.equal((await read(first, root)).deleted, true);
    await first.close();
    const fresh = await boot(ctx);
    await mockMarkers(fresh);
    await assert.rejects(fresh.evaluate(() => window.Ultima.bin.restore('a03-root')), /deletion is still in progress/);
    await assert.rejects(fresh.evaluate(() => window.Ultima.bin.restore('a03-child')), /deletion is still in progress/);
    assert.equal((await read(fresh, child)).deleted, true);
    await openSettings(fresh, 'Delete');
    await fresh.getByText('Permanent deletion pending. Restore is unavailable.').waitFor();
    assert.equal(await fresh.getByRole('button', { name: 'Restore', exact: true }).count(), 0);
    if (shots) await fresh.screenshot({ path: shots + '/ultima-a03-pending-purge.png' });
    await fresh.evaluate(() => {
      const U = window.Ultima, api = U.session.get('od').api;
      window.a03Deletes = [];
      window.a03Ack = false;
      api.list = async () => ({ entries: [], full: false, cursor: 'synthetic' });
      api.remove = async (path, rev) => {
        if (!window.a03Ack) throw Object.assign(new Error('Synthetic connection interruption'), { kind: 'network' });
        window.a03Deletes.push([path, rev]);
      };
    });
    await fresh.getByRole('button', { name: 'Retry deletion' }).click();
    await fresh.getByText('Some components are still waiting for cloud confirmation.').waitFor();
    assert.ok(await fresh.evaluate(() => window.Ultima.store.getMeta('purge.a03-root')));
    await fresh.evaluate(() => { window.a03Ack = true; });
    await fresh.getByRole('button', { name: 'Retry deletion' }).click();
    await fresh.getByText('Permanent deletion confirmed.').waitFor();
    await fresh.getByRole('button', { name: 'Retry deletion' }).waitFor({ state: 'detached' });
    assert.equal(await fresh.evaluate(() => window.Ultima.store.getMeta('purge.a03-root')), undefined);
    const deletions = await fresh.evaluate(() => window.a03Deletes);
    assert.deepEqual(deletions.map(x => x[0]).sort(), [root, child, tag, media].sort());
    assert.ok(deletions.every(x => x[1] === 'base'));
    console.log('A03 local: journal-write failure leaves data intact; interrupted purge blocks restore after reopening; confirmation waits for simulated provider acknowledgments.');
    await ctx.close();
  }
  /* Delete all applies only to the exact bin shown in the confirmation. */
  if (runGroup(7)) {
    const ctx = await makeContext(), first = await boot(ctx);
    const second = await ctx.newPage();
    second.on('pageerror', e => noErrors.push(e.message));
    if (process.env.A04_PREVIOUS_BUILD) {
      const { resolve, relative, isAbsolute } = await import('node:path');
      const root = resolve(process.env.A04_PREVIOUS_BUILD);
      await second.route('**/*', async route => {
        const u = new URL(route.request().url());
        if (u.origin !== base.origin || route.request().method() !== 'GET') return route.abort();
        const path = resolve(root, '.' + (u.pathname === '/' ? '/index.html' : u.pathname));
        const local = relative(root, path);
        if (!local || isAbsolute(local) || local.startsWith('..')) return route.abort();
        return route.fulfill({ path });
      });
    }
    await second.goto(base.href);await second.locator('#signin.on').waitFor();
    await first.evaluate(async () => {
      const {tree} = window.Ultima;
      await tree.createFromDraft('a04-original', { title: 'Original trash group', deleted: true, dt: 40 });
      await tree.createFromDraft('a04-child', { title: 'Original trash child', parent: 'a04-original', deleted: true, dt: 40 });
      await tree.createFromDraft('a04-live', { title: 'Not in trash' });
    });
    const begin = async () => {
      await openSettings(first, 'Delete');
      await first.getByRole('button', { name: 'Delete all', exact: true }).click();
      await first.getByRole('heading', { name: 'Delete all', exact: true }).waitFor();
    };
    const confirm = () => first.getByRole('dialog', { name: 'Delete all' }).getByRole('button', { name: 'Delete all', exact: true }).click();
    const oldPreview = first.getByRole('heading', { name: 'Review Deleted pages' });
    await begin();
    await second.evaluate(() => {
      const U = window.Ultima, id = 'a04-added';
      return U.data.save(U.tree.path(id), U.format.encode({ id, title: 'Trash after preview', deleted: true, dt: 41 }));
    });
    await confirm();
    await oldPreview.or(first.getByText('Nothing here.', { exact: true })).waitFor();
    assert.equal((await read(second, '/nodes/a04-added.json'))?.deleted, true, 'a new trash entry needs separate confirmation');
    assert.equal((await read(second, '/nodes/a04-original.json'))?.deleted, true);
    if (shots) await first.screenshot({ path: shots + '/ultima-a04-new-confirmation.png' });
    await first.getByRole('button', { name: 'OK', exact: true }).click();
    await first.getByRole('button', { name: 'Delete all', exact: true }).click();
    await first.getByRole('heading', { name: 'Delete all', exact: true }).waitFor();
    await second.evaluate(() => window.Ultima.tree.patch('a04-child', { title: 'Trash child revised while confirming' }));
    await confirm();
    await oldPreview.waitFor();
    assert.equal((await read(second, '/nodes/a04-child.json')).title, 'Trash child revised while confirming');
    await first.getByRole('button', { name: 'OK', exact: true }).click();
    await first.getByRole('button', { name: 'Delete all', exact: true }).click();
    await first.getByRole('heading', { name: 'Delete all', exact: true }).waitFor();
    await first.getByRole('dialog', { name: 'Delete all' }).getByText('Original trash group', { exact: false }).waitFor();
    await second.evaluate(() => new Promise(resolve => {
      navigator.locks.request('ultima.sync', () => new Promise(release => { window.a04Unlock = release; resolve(); }));
    }));
    await confirm();
    await first.waitForFunction(async () => (await navigator.locks.query()).pending.some(x => x.name === 'ultima.sync'));
    await second.evaluate(async () => {
      const U = window.Ultima, id = 'a04-late';
      await U.data.save(U.tree.path(id), U.format.encode({ id, title: 'Trash arrived while confirm waited', deleted: true, dt: 43 }));
      window.a04Unlock();
    });
    await oldPreview.waitFor();
    assert.equal((await read(second, '/nodes/a04-late.json')).deleted, true);
    await first.getByRole('button', { name: 'OK', exact: true }).click();
    await first.getByRole('button', { name: 'Delete all', exact: true }).click();
    await first.getByRole('heading', { name: 'Delete all', exact: true }).waitFor();
    await first.evaluate(() => {
      var original = IDBObjectStore.prototype.add;
      window.restoreA04Put = () => { IDBObjectStore.prototype.add = original; };
      window.a04StageWrites = 0;
      IDBObjectStore.prototype.add = function (data,...args) {
        if (this.name === 'meta' && data.k.startsWith('purge.') && ++window.a04StageWrites === 2) throw Error('Synthetic failure while staging the second reviewed group');
        return original.call(this,data,...args);
      };
    });
    await confirm();
    await oldPreview.waitFor();
    assert.deepEqual(await first.evaluate(() => Ultima.store.listMeta('purge.')), []);
    for (const id of ['original', 'child', 'added', 'late']) assert.equal((await read(second, '/nodes/a04-' + id + '.json')).deleted, true);
    await first.evaluate(() => restoreA04Put());
    await first.getByRole('button', { name: 'OK', exact: true }).click();
    await first.getByRole('button', { name: 'Delete all', exact: true }).click();
    await first.getByRole('heading', { name: 'Delete all', exact: true }).waitFor();
    await confirm();
    await first.getByText('Nothing here.', { exact: true }).waitFor();
    for (const id of ['original', 'child', 'added', 'late']) assert.equal(await read(second, '/nodes/a04-' + id + '.json'), null);
    assert.equal((await read(second, '/nodes/a04-live.json')).title, 'Not in trash');
    console.log('A04 local: later trash, changed descendant and an arrival while the sync lock was held were preserved; staging failure rolled back every intention; explicit fresh confirmation kept the unrelated active note.');
    await ctx.close();
  }
  /* A waiting recording arriving after confirmation cannot be put into the approved job. */
  if (runGroup(8)) {
    const ctx = await makeContext(), one = await boot(ctx), two = await boot(ctx);
    await one.evaluate(async () => {
      const U=Ultima;
      await U.store.setMeta('account.od',{email:'owner@example.test'});
      await U.tree.createFromDraft('a04-audio',{title:'Audio awaiting review',a:{dur:1},deleted:true,dt:52});
      U.audio.reviewPurge=async id=>({id,queue:[]});
      window.a04CloudWrites=0;
      U.session.get('od').api.upload=async()=>{window.a04CloudWrites++;throw Error('unexpected marker request');};
    });
    await openSettings(one,'Delete');
    await one.getByRole('button',{name:'Delete all',exact:true}).click();
    const prompt=one.getByRole('dialog',{name:'Delete all'});
    await prompt.waitFor();
    await two.evaluate(()=>Ultima.store.addQueue({nid:'a04-audio',data:'data:audio/webm;base64,AQID'}));
    await prompt.getByRole('button',{name:'Delete all',exact:true}).click();
    await one.getByRole('heading',{name:'Review Deleted pages'}).waitFor();
    assert.deepEqual(await two.evaluate(()=>Ultima.store.listMeta('purge.')),[]);
    assert.equal(await one.evaluate(()=>window.a04CloudWrites),0);
    assert.equal((await read(two,'/nodes/a04-audio.json')).deleted,true);
    assert.equal(await two.evaluate(async()=> (await Ultima.store.queueAll()).filter(x=>x.nid==='a04-audio').length),1);
    console.log('A04 local: recording that reached the queue after review was preserved, with no journal, marker write or file deletion.');
    await ctx.close();
  }
  /* Two definition editors use field identities. A stale outline editor preserves another field. */
  if (runGroup(9)) {
    const ctx = await makeContext(), first = await boot(ctx);
    const tid = await first.evaluate(async () => {
      const U = window.Ultima;
      const d = await U.tags.create({ name: 'Work' });
      await U.tags.update(d.id, { fields: [{ id: 'f1', name: 'First field', type: 'text' }, { id: 'f2', name: 'Other field', type: 'text' }] });
      await U.tree.createFromDraft('tag-note', { title: 'Note' });
      await U.tags.tag('tag-note', d.id);
      await U.tags.setValue('tag-note', d.id, 'f1', 'Start');
      return d.id;
    });
    const second = await boot(ctx, '#/t/' + tid);
    await first.goto(new URL('#/t/' + tid, base).href);
    await Promise.all([first, second].map(async p => p.getByRole('button', { name: 'Tag settings', exact: true }).click()));
    const field = first.getByRole('textbox', { name: 'Field name' }).first();
    await field.fill('Renamed first'); await field.press('Tab');
    await second.getByRole('button', { name: '+ Add field', exact: true }).click();
    await second.waitForFunction(async id => (await window.Ultima.tags.get(id)).fields.length === 3, tid);
    assert.equal((await read(second, '/tags/' + tid + '.json')).fields[0].name, 'Renamed first');
    await first.goto(new URL('#/h/nd', base).href);
    await first.locator('.oitem[data-id="tag-note"]').waitFor();
    await second.evaluate(id => window.Ultima.tags.setValue('tag-note', id, 'f2', 'Changed elsewhere'), tid);
    await first.evaluate(id => {
      const U = window.Ultima, o = U.outline.current, n = o.nodes['tag-note'];
      const def = o.defs[id].fields[0];
      const row = o.tagEditor(n, { tag: id, value: 'Start', def, type: 'text', name: def.name });
      const input = row.querySelector('textarea');
      input.value = 'Outline change'; input.dispatchEvent(new Event('change'));
      return U.outline.flushAndCheck();
    }, tid);
    const values = (await read(first, '/tagdata/tag-note.json')).values[tid];
    assert.deepEqual(values, { f1: 'Outline change', f2: 'Changed elsewhere' });
    await ctx.close();
  }
  /* Later unrelated success cannot hide uncommitted work; same-record retry preserves order. */
  if (runGroup(10)) {
    const ctx = await makeContext(), page = await boot(ctx, '#/h/nd');
    await page.locator('#dock-composer').waitFor();
    await page.locator('.addbar input[aria-label="Add a line to this tab"]:enabled').waitFor();
    await page.evaluate(async () => {
      const U = window.Ultima, outline = U.outline.current;
      const create = U.tree.createFromDraft;
      window.allowWrite = false;
      U.tree.createFromDraft = (id, fields) => id === 'failed' && !window.allowWrite ? Promise.reject(new Error('Synthetic write failure')) : create(id, fields);
      outline.bg(() => U.tree.createFromDraft('failed', { title: 'First attempt' }), 'failed');
      outline.bg(() => U.tree.patch('failed', { title: 'Newest title' }), 'failed');
      outline.bg(() => U.tree.createFromDraft('okay', { title: 'Saved elsewhere' }), 'okay');
      await U.outline.flushAndCheck();
    });
    assert.equal((await read(page, '/nodes/okay.json')).title, 'Saved elsewhere');
    assert.equal(await read(page, '/nodes/failed.json'), null);
    await page.getByText('2 changes not saved.', { exact: true }).waitFor();
    if (shots) await page.screenshot({ path: shots + '/ultima-unsaved.png' });
    await openSettings(page, 'Login');
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await page.getByRole('heading', { name: 'Changes are not saved' }).waitFor();
    await page.getByRole('button', { name: 'Stay logged in' }).click();
    await page.evaluate(() => { window.allowWrite = true; });
    await page.locator('#savemsg').getByRole('button', { name: 'Retry' }).click();
    await page.locator('#savemsg').waitFor({ state: 'detached' });
    assert.equal((await read(page, '/nodes/failed.json')).title, 'Newest title');
    await ctx.close();
  }
  /* Review hands off the Settings dialog, returns to it, and makes no transfer for Decide later. */
  if (runGroup(11)) {
    const ctx = await makeContext(), page = await boot(ctx);
    await page.evaluate(async () => {
      const U = window.Ultima, R = U.session.get('od');
      window.syncCalls = 0; R.api.list = async () => { window.syncCalls++; return { entries: [], full: false }; };
      await U.data.save('/temporary.json', 'local');
      await U.store.mutateFile('/temporary.json', r => { r.conflict = { od: { rev: 'other' } }; return r; });
      await U.sync.recount();
    });
    await openSettings(page, 'Sync');
    assert.equal(await page.getByRole('checkbox', { name: 'Auto sync' }).isChecked(), false);
    if (shots) await page.screenshot({ path: shots + '/ultima-auto-sync.png' });
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    await page.getByRole('heading', { name: 'Newer version on OneDrive' }).waitFor();
    if (shots) await page.screenshot({ path: shots + '/ultima-review-conflict.png' });
    await page.getByRole('button', { name: 'Decide later' }).click();
    await page.getByRole('button', { name: 'Sync now' }).waitFor();
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => window.syncCalls), 0);
    await page.getByRole('button', { name: 'Sync now' }).click();
    await page.waitForFunction(() => window.syncCalls === 1);
    await ctx.close();
  }

  // B02: skip invalid tag definition members without rewriting source data.
  if (runGroup(12)) {
    const ctx=await browser.newContext({serviceWorkers:'block'});
    await installPostEnrollmentFixture(ctx);
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
    await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
    const p=await ctx.newPage(), errors=[];
    p.on('pageerror',e=>errors.push(e.message)); p.setDefaultTimeout(8000);
    await p.goto(base.href);
    const raw=JSON.stringify({v:1,id:'b02-tag',name:'Orchard Demo Tag',task:true,_future:'retain',
      fields:[null,[],'legacy',{id:'state',name:'Progress',type:'options',options:[null,false,{id:'open',label:'Ready'}],later:'keep'}],
      views:[null,false,[],{id:'list',name:'My list',type:'list'}]});
    const read=await p.evaluate(async content=>{
      const U=window.Ultima;
      await U.data.save('/tags/b02-tag.json',content);
      await U.tree.createFromDraft('b02-note',{title:'Orchard Demo Note',cb:1});
      await U.tags.saveData({id:'b02-note',tags:['b02-tag'],values:{'b02-tag':{state:'open'}}});
      const d=await U.tags.get('b02-tag');
      return {fields:d.fields.map(f=>[f.id,f.options.map(o=>o.id),f._x.later]),views:d.views.map(v=>v.id),future:d._x._future};
    },raw);
    assert.deepEqual(read,{fields:[['state',['open'],'keep']],views:['list'],future:'retain'});
    await p.goto(new URL('#/h/nd',base).href);
    await p.locator('.oitem[data-id="b02-note"]').waitFor();
    await p.getByText('Ready',{exact:true}).waitFor();
    await p.goto(new URL('#/search',base).href);
    await p.getByRole('textbox',{name:'Search',exact:true}).fill('Orchard Demo Note');
    await p.locator('.srow .stitle').filter({hasText:'Orchard Demo Note'}).waitFor();
    await p.goto(new URL('#/tasks',base).href);
    await p.locator('.tkbar').waitFor();
    assert.equal(await p.evaluate(()=>window.Ultima.data.read('/tags/b02-tag.json')),raw,'reading does not rewrite the original data');
    assert.deepEqual(errors,[]);
    console.log('B02: null and invalid members in fields/options/views are skipped, valid members and stored bytes survive, Home/Search/Tasks work.');
    await ctx.close();
  }
  assert.deepEqual(noErrors, []);
  console.log('Ultima follow-ups passed: cross-tab tag and tab edits, retry ordering, conflict review, and auto/manual sync.');
} finally { await browser.close(); }
