/* Local Chromium only. Synthetic data, no real accounts or provider requests.
   Run with a local static server and Playwright installed: node build/data-safety.playwright.mjs */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base = process.env.BASE || 'http://localhost:8901';
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
let returnControl = false;
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await installPostEnrollmentFixture(ctx);
  await installLegacyGenerationStub(ctx);
  await ctx.route('**/*', r => new URL(r.request().url()).origin === new URL(base).origin ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('a07-initialized')) return;
    sessionStorage.setItem('a07-initialized', '1');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
  });
  const both = await ctx.newPage();
  await both.goto(base);
  await both.locator('#signin.on').waitFor();
  await both.evaluate(async () => {
    const U = window.Ultima;
    const owner = { id: 'synthetic-dropbox', email: 'test@example.test' };
    localStorage.setItem('ultima.dbx.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    localStorage.setItem('ultima.dbx.account', JSON.stringify(owner));
    await U.store.setMeta('account.dbx', owner);
    await U.tree.createFromDraft('a07-edit', { title: 'Pending edit' });
    await U.tree.createFromDraft('a07-delete', { title: 'Pending delete' });
    await U.store.mutateFile('/nodes/a07-delete.json', r => { r.revs.dbx = 'old'; r.sv.dbx = r.v; return r; });
    await U.data.remove('/nodes/a07-delete.json');
    await U.store.mutateFile('/nodes/a07-delete.json', r => { r.sv.od = r.v; return r; });
  });
  await both.reload(); await both.locator('#signin.on').waitFor();
  await both.locator('#signin').click();
  await both.getByRole('button', { name: 'Settings', exact: true }).click();
  const disconnect = both.locator('.provider-row').filter({ hasText: 'Dropbox' }).getByRole('button', { name: 'Disconnect', exact: true });
  await disconnect.click();
  if (process.env.BASELINE) {
    await both.locator('.provider-row').filter({ hasText: 'Dropbox' }).getByRole('button', { name: 'Connect', exact: true }).waitFor({timeout:5000});
    assert.equal(await both.evaluate(async () => (await window.Ultima.store.get('/nodes/a07-delete.json'))?.detached),undefined);
    console.log('A07 public control: no pending-count confirmation or saved identity-bound reference.');
    returnControl = true;
  } else {
  await both.getByText('1 edit(s) and 1 permanent deletion(s) have not reached Dropbox.', { exact: false }).waitFor();
  if (process.env.A07_SHOTS) await both.screenshot({ path: process.env.A07_SHOTS + '/ultima-a07-disconnect-warning.png' });
  await both.getByRole('button', { name: 'Stay connected' }).click();
  await disconnect.click();
  await both.getByRole('dialog', { name: 'Disconnect Dropbox?' }).getByRole('button', { name: 'Disconnect', exact: true }).click();
  await both.locator('.provider-row').filter({ hasText: 'Dropbox' }).getByRole('button', { name: 'Connect', exact: true }).waitFor();
  assert.equal(await both.evaluate(async () => (await window.Ultima.store.get('/nodes/a07-delete.json')).deleted), true);
  if (process.env.A07_SHOTS) await both.screenshot({ path: process.env.A07_SHOTS + '/ultima-a07-disconnected.png' });
  console.log('A07 local: correct Dropbox pending counts; Cancel leaves connected; confirmed disconnect retains the tombstone.');
  }
  if (!returnControl && process.env.OLD_BASE) {
    const old = await ctx.newPage(), source = new URL(process.env.OLD_BASE);
    await old.route('**/*', async r => {
      const target = new URL(r.request().url());
      if (target.origin !== new URL(base).origin) return r.abort();
      return r.fulfill({response:await r.fetch({url:new URL(target.pathname,source).href})});
    });
    const priorBinding = await both.evaluate(async ()=>{
      const U=Ultima,path='/nodes/a07-delete.json';
      const saved = await U.store.get(path);
      await U.store.setMeta('active','dbx,od'); // the old tab next sees the provider set change
      return saved.detached?.[0]?.account?.id;
    });
    assert.equal(priorBinding,'synthetic-dropbox');
    await old.goto(base);await old.locator('#signin.on').waitFor();
    const afterOld=await old.evaluate(async()=>{await Ultima.sync.activeSet();return await Ultima.store.get('/nodes/a07-delete.json');});
    console.log(JSON.stringify({priorBinding,afterOld}));
    assert.ok(afterOld?.detached?.length,'an older open tab must not erase the detached permanent delete');
    await old.close();
  }
  if (!returnControl) {
    const owner = {id:'synthetic-dropbox',email:'test@example.test'};
    const stranger = {id:'unrelated-dropbox',email:owner.email};
    const state = await both.evaluate(async ({owner,stranger})=>{
      const U=Ultima,path='/nodes/a07-delete.json',dbx=U.session.get('dbx'),od=U.session.get('od');
      const events=[];
      function signIn(account){localStorage.setItem('ultima.dbx.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));localStorage.setItem('ultima.dbx.account',JSON.stringify(account));}
      function signOut(){localStorage.removeItem('ultima.dbx.token');localStorage.removeItem('ultima.dbx.account');}
      od.api.list=async()=>({entries:[],full:false});od.api.upload=async()=>({rev:'ok-od'});
      dbx.api.list=async()=>({entries:dbx.auth.identity().id===owner.id?[{path,tag:'file',rev:'old'}]:[],full:false});
      dbx.api.upload=async()=>({rev:'ok-dbx'});
      dbx.api.download=async path=>{events.push({download:path});throw new Error('unexpected Dropbox download');};
      dbx.api.remove=async (path,rev)=>{events.push({account:dbx.auth.identity().id,path,rev});};
      const afterDisconnect=await U.store.get(path);
      signIn(stranger);await U.sync.run();
      const afterStranger=await U.store.get(path),beforeReconnect=events.slice();
      signOut();await U.sync.forget('dbx');
      signIn(owner);await U.sync.run();
      return {detached:afterDisconnect.detached?.[0],remains:afterStranger?.deleted,beforeReconnect,events,cleaned:!(await U.store.get(path))};
    },{owner,stranger});
    assert.equal(state.detached?.account?.id,owner.id);assert.equal(state.remains,true);assert.deepEqual(state.beforeReconnect,[]);
    assert.deepEqual(state.events,[{account:owner.id,path:'/nodes/a07-delete.json',rev:'old'}]);assert.equal(state.cleaned,true);
    console.log('A07 IndexedDB + browser: only the same mock account resumed the pending delete at its expected revision; no stale download.');
  }
  await ctx.close();
} finally { await browser.close(); }
