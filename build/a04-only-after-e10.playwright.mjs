/* Uses synthetic data and intercepted requests only. No Dropbox or OneDrive account is contacted. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE || 'http://localhost:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const shots = process.env.FOLLOWUP_SHOTS;
const openSettings = async (page, tab) => {
  await page.locator('#signin').click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: tab, exact: true }).click();
};
const makeContext = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 820 }, serviceWorkers: 'block' });
  await installPostEnrollmentFixture(ctx);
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
  /* Delete all applies only to the exact bin shown in the confirmation. */
  {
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
  {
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
  assert.deepEqual(noErrors, []);
} finally { await browser.close(); }
