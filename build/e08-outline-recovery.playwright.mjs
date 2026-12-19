/* Real Outline UI, transactions and browser lifecycle; fake identities and quota faults. No provider traffic. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const engine = process.env.ENGINE || 'chromium';
const launch = { serviceWorkers:'block', viewport:{width:Number(process.env.WIDTH || 390), height:820} };
if (engine === 'chromium') launch.executablePath = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const disk = await mkdtemp(join(tmpdir(), 'ultima-e08-profile-'));
const a = { id:'fixture-a', email:'same-mail@fixture.invalid' };
const b = { id:'fixture-b', email:'same-mail@fixture.invalid' };
const token = (account, access) => JSON.stringify({ account, access, exp:Date.now()+3600000 });
let ctx, stage = 'boot';
const pageErrors = [];
try {
  async function start() {
    const c = await ({ chromium, firefox, webkit })[engine].launchPersistentContext(disk, launch);
    await c.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
    await c.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0'); localStorage.setItem('ultima.autobackup', 'off');
      const put = IDBObjectStore.prototype.put, add = IDBObjectStore.prototype.add;
      window.quota = { titles:[], journal:'', adds:0, requestSucceeded:0 };
      IDBObjectStore.prototype.put = function (r,...args) {
        if (this.name==='files' && r?.path?.startsWith('/nodes/e08-') && quota.titles.includes(JSON.parse(r.content).title)) {
          throw new DOMException('Synthetic file quota','QuotaExceededError');
        }
        return put.call(this,r,...args);
      };
      IDBObjectStore.prototype.add = function (r,...args) {
        if (this.name!=='meta' || !r?.k?.startsWith('outline.recovery.')) return add.call(this,r,...args);
        quota.adds++;
        if (quota.journal==='refuse') throw new DOMException('Synthetic journal quota','QuotaExceededError');
        const req = add.call(this,r,...args), tx = this.transaction;
        if (quota.journal==='abort') req.addEventListener('success', () => { quota.requestSucceeded++; tx.abort(); });
        return req;
      };
    });
    return c;
  }
  async function open(context, initial) {
    const p = await context.newPage(); p.setDefaultTimeout(12_000);
    p.on('pageerror', e => pageErrors.push(e.message));
    await p.goto(base.href);
    if (initial) { await p.evaluate(t => localStorage.setItem('ultima.od.token', t), initial); await p.reload(); }
    await p.locator('#signin.on').waitFor();
    return p;
  }
  const edit = (p, id) => p.locator(`textarea[data-id="${id}"][aria-label="Line"]`);
  const pageUrl = new URL('#/p/e08-root', base).href;
  async function onPage(p) { await p.goto(pageUrl); await edit(p,'e08-one').waitFor(); }
  const saved = (p, id) => p.evaluate(async id => JSON.parse(await Ultima.data.read('/nodes/'+id+'.json')).title, id);
  const stored = p => p.evaluate(async () => (await Ultima.store.readOutlineDrafts()).map(x => x.text).sort());
  async function until(check) {
    for (let attempt=0; attempt<200; attempt++) {
      if (await check()) return;
      await new Promise(r=>setTimeout(r,60));
    }
    assert.fail('Timed out waiting for committed state');
  }
  const entries = (p, n) => until(async () => (await stored(p)).length===n);
  const review = p => p.getByRole('button',{name:'Review text',exact:true});
  const chooser = p => p.getByRole('dialog',{name:'Review unsaved Outline text'});
  const preview = p => p.getByRole('dialog',{name:'Preview unsaved Outline text'});
  async function show(p, text) {
    await review(p).click(); await chooser(p).getByRole('button',{name:text,exact:true}).click();
    await preview(p).waitFor();
    assert.equal(await preview(p).getByRole('textbox',{name:'Unsaved Outline text'}).inputValue(),text);
    return preview(p);
  }
  async function reject(p,id,text) {
    await p.evaluate(t => quota.titles.push(t),text);
    await edit(p,id).click(); await edit(p,id).fill(text); await edit(p,id).blur();
  }
  async function closePreview(dialog) { await dialog.getByRole('button',{name:'Close preview unsaved Outline text'}).click(); }

  ctx = await start(); const first = await open(ctx, token(a,'A1'));
  await first.evaluate(async () => {
    for (const [id,parent,title,order] of [['e08-root',null,'Disposable root',0],['e08-one','e08-root','Original one',10],['e08-two','e08-root','Original two',20],['e08-three','e08-root','Original three',30]]) {
      await Ultima.data.save('/nodes/'+id+'.json',JSON.stringify({ id,v:1,title,parent,order }));
    }
  });
  await onPage(first);
  // Open a real stale tab before any recovery exists. It must pick up the committed changes without reloading.
  const old = await open(ctx); await onPage(old); await review(old).waitFor({state:'hidden'});
  stage = 'multiple rejects, never applied, old tab notification';
  await reject(first,'e08-one','Rejected one'); await entries(first,1);
  await reject(first,'e08-one','Rejected one revised');
  await reject(first,'e08-two','Rejected two'); await entries(first,3);
  await review(old).waitFor(); await entries(old,3);
  assert.deepEqual(await stored(old),['Rejected one','Rejected one revised','Rejected two']);
  assert.equal(await old.evaluate(async () => {
    const needle='Rejected one revised';
    return (await Ultima.store.list('')).some(x => x.content.includes(needle)) ||
      Object.values(localStorage).some(x=>x.includes(needle));
  }),false,'no draft text in syncable files or localStorage');
  assert.equal(await edit(old,'e08-one').inputValue(),'Original one');
  assert.equal(await edit(old,'e08-two').inputValue(),'Original two');
  let dialog = await show(old, 'Rejected one revised'); await closePreview(dialog);
  assert.equal(await saved(old,'e08-one'),'Original one');
  stage = 'actual renewal button allows only durably kept outstanding text';
  await first.evaluate(t => {
    Ultima.session.login = async id => { window.renewedVia = id; localStorage.setItem('ultima.od.token',t); };
  },token(a,'A1-renewal'));
  await first.locator('#signin').click();
  await first.getByRole('button',{name:'Sign in to OneDrive again'}).click();
  await first.waitForFunction(() => window.renewedVia==='od');
  await entries(first,3);
  stage = 'restart browser and renew same account';
  await ctx.close(); ctx = await start();
  const p = await open(ctx); await onPage(p); await review(p).waitFor();
  assert.equal(await saved(p,'e08-two'),'Original two');
  const renewalTab = await open(ctx);
  await renewalTab.evaluate(t => localStorage.setItem('ultima.od.token', t),token(a,'A2'));
  dialog = await show(p,'Rejected one revised');
  if(process.env.SHOTS) await p.screenshot({path:`${process.env.SHOTS}/e08-preview-${engine}-${launch.viewport.width}.png`,animations:'disabled'});
  await p.evaluate(() => quota.titles.push('Rejected one revised'));
  await dialog.getByRole('button',{name:'Restore text',exact:true}).click();
  await dialog.getByText('Not restored.',{exact:false}).waitFor();
  assert.equal(await saved(p,'e08-one'),'Original one'); await entries(p,3);
  await p.evaluate(() => { quota.titles = []; });
  await dialog.getByRole('button',{name:'Restore text',exact:true}).click();
  await until(async () => (await saved(p,'e08-one'))==='Rejected one revised');
  await entries(p,2);
  dialog = await show(p,'Rejected one');
  assert.equal(await dialog.getByRole('button',{name:'Restore text',exact:true}).count(),0);
  assert.match(await dialog.innerText(),/saved text has changed/); await closePreview(dialog);
  stage = 'stale preview cannot override a newer saved title';
  dialog = await show(p,'Rejected two');
  await renewalTab.evaluate(() => Ultima.tree.patch('e08-two',{title:'Newer saved text'}));
  await dialog.getByRole('button',{name:'Restore text',exact:true}).click();
  await dialog.getByText('Not restored.',{exact:false}).waitFor();
  assert.equal(await saved(p,'e08-two'),'Newer saved text'); await entries(p,2);
  await dialog.getByRole('button',{name:'Discard text',exact:true}).click(); await entries(p,1);
  assert.equal(await saved(p,'e08-two'),'Newer saved text');
  stage = 'local Retry commits and removes only its own draft';
  await reject(p,'e08-three','Retry this'); await entries(p,2);
  await p.evaluate(() => { quota.titles = []; });
  await p.getByRole('button',{name:'Retry',exact:true}).click();
  await entries(p,1); assert.equal(await saved(p,'e08-three'),'Retry this');
  assert.deepEqual(await stored(p),['Rejected one']);
  stage = 'account switch closes an open preview and purges old account';
  dialog = await show(p,'Rejected one');
  await renewalTab.evaluate(t => localStorage.setItem('ultima.od.token', t),token(b,'B1'));
  await dialog.waitFor({state:'detached'}); await review(p).waitFor({state:'hidden'}); await entries(p,0);
  assert.ok(!(await p.locator('body').innerText()).includes('Rejected one\n'));
  stage = 'logout warns about durable copies, closes stale preview and clears raw records';
  await p.reload(); await onPage(p);
  await reject(p,'e08-three','Private B draft'); await entries(p,1);
  await onPage(renewalTab); dialog = await show(renewalTab,'Private B draft');
  await p.close(); // Close the original editor; the existing logout guard is independently tested.
  const logoutTab = await open(ctx); await logoutTab.locator('#signin').click();
  await logoutTab.getByRole('button',{name:'Settings',exact:true}).click();
  await logoutTab.getByRole('button',{name:'Log out',exact:true}).click();
  const warning = logoutTab.getByRole('dialog',{name:'Log out',exact:true});
  await warning.getByText('Unsaved Outline recovery copies will also be removed.',{exact:false}).waitFor();
  await warning.getByRole('button',{name:'Log out anyway'}).click();
  await dialog.waitFor({state:'detached'}); await entries(logoutTab,0);
  await review(renewalTab).waitFor({state:'hidden'});
  await logoutTab.waitForFunction(() => !Ultima.session.signedIn());
  stage = 'total refusal and successful request followed by abort both require manual copy';
  await logoutTab.evaluate(t => localStorage.setItem('ultima.od.token',t),token(a,'A3')); await logoutTab.reload();
  await logoutTab.evaluate(async () => {
    for (const [id,title,parent] of [['e08-root','Fresh root',null],['e08-one','Fresh one','e08-root'],['e08-two','Fresh two','e08-root']]) {
      await Ultima.data.save('/nodes/'+id+'.json',JSON.stringify({ id,v:1,title,parent,order:0 }));
    }
    quota.journal='refuse'; Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});
  });
  await onPage(logoutTab);
  await reject(logoutTab,'e08-one','Rejected everywhere');
  await logoutTab.waitForFunction(() => quota.adds===1);
  dialog = await show(logoutTab,'Rejected everywhere');
  await dialog.getByText('No recovery copy is confirmed.',{exact:false}).waitFor();
  assert.deepEqual(await stored(logoutTab),[]);
  await dialog.getByRole('button',{name:'Retry saving',exact:true}).click();
  await dialog.getByText('Not restored.',{exact:false}).waitFor();
  await dialog.getByRole('button',{name:'Copy text',exact:true}).click();
  await dialog.getByText('Text selected.',{exact:false}).waitFor();
  assert.deepEqual(await dialog.getByRole('textbox').evaluate(x=>[x.selectionStart,x.selectionEnd]),[0,'Rejected everywhere'.length]);
  if(process.env.SHOTS) await logoutTab.screenshot({path:`${process.env.SHOTS}/e08-copy-out-${engine}-${launch.viewport.width}.png`,animations:'disabled'});
  await closePreview(dialog);
  await logoutTab.evaluate(() => { Ultima.session.login = async () => { window.loginIncorrectlyAllowed = true; }; });
  await logoutTab.locator('#signin').click();
  await logoutTab.getByRole('button',{name:'Sign in to OneDrive again'}).click();
  await logoutTab.getByText('An edit is still not saved. Retry the edit before signing in again.').waitFor();
  assert.equal(await logoutTab.evaluate(() => window.loginIncorrectlyAllowed),undefined);
  await logoutTab.locator('#signin').click();
  await logoutTab.evaluate(() => { quota.journal='abort'; });
  await reject(logoutTab,'e08-two','Request never committed');
  await logoutTab.waitForFunction(() => quota.requestSucceeded===1);
  dialog = await show(logoutTab,'Request never committed');
  await dialog.getByText('No recovery copy is confirmed.',{exact:false}).waitFor();
  assert.deepEqual(await stored(logoutTab),[]);
  assert.equal(await saved(logoutTab,'e08-one'),'Fresh one'); assert.equal(await saved(logoutTab,'e08-two'),'Fresh two');
  stage = 'synthetic Dropbox replacement cannot inherit the prior identity';
  // Intercept both Dropbox endpoints locally. Neither request leaves Playwright.
  let holdOld = false, waitingOld, waitingNew;
  await ctx.route('https://api.dropboxapi.com/oauth2/token', route => route.fulfill({json:{access_token:'DBX_NEW',expires_in:600}}));
  await ctx.route('https://api.dropboxapi.com/2/users/get_current_account', route => {
    const isNew = route.request().headers().authorization==='Bearer DBX_NEW';
    const finish = () => route.fulfill({json:{account_id:isNew?'dbx-b':'dbx-a',email:'dbx@fixture.invalid',name:{display_name:'Fixture'}}});
    if (isNew) { waitingNew = finish; return; }
    if (holdOld) { waitingOld = finish; return; }
    return finish();
  });
  await logoutTab.evaluate(() => {
    localStorage.removeItem('ultima.od.token');
    localStorage.setItem('ultima.dbx.token',JSON.stringify({access:'DBX_OLD',exp:Date.now()+3600000}));
    localStorage.setItem('ultima.dbx.account',JSON.stringify({id:'dbx-a',email:'dbx@fixture.invalid'}));
  });
  const dropboxEditor = await open(ctx); await onPage(dropboxEditor);
  await reject(dropboxEditor,'e08-one','Discard on Dropbox switch'); await entries(dropboxEditor,1);
  dialog = await show(dropboxEditor,'Discard on Dropbox switch');
  const loginTab = await open(ctx);
  holdOld = true;
  await dropboxEditor.evaluate(() => { Ultima.dbxAuth.loadAccount().then(() => window.delayedAccountReturned=true); });
  await until(() => !!waitingOld);
  await loginTab.evaluate(() => sessionStorage.setItem('ultima.dbx.pkce',JSON.stringify({s:'fixture-state',v:'unused-fixture-verifier'})));
  await loginTab.goto(new URL('?code=fixture-code&state=fixture-state',base).href);
  await until(() => !!waitingNew);
  await dialog.waitFor({state:'detached'});
  assert.equal(await dropboxEditor.evaluate(() => Ultima.dbxAuth.identity()),null);
  await review(dropboxEditor).waitFor({state:'hidden'});
  await waitingNew();
  await until(async () => (await loginTab.evaluate(() => Ultima.dbxAuth.identity()?.id))==='dbx-b');
  await waitingOld();
  await dropboxEditor.waitForFunction(() => window.delayedAccountReturned===true);
  assert.equal(await dropboxEditor.evaluate(() => Ultima.dbxAuth.identity()?.id),'dbx-b');
  await entries(loginTab,0); await review(loginTab).waitFor({state:'hidden'});
  assert.deepEqual(pageErrors,[]);
  console.log(`E08 ${engine} ${launch.viewport.width}: rejected edits and revisions, old-tab discovery, browser restart, same-account token renewal, stale preview refusal, Retry, Discard, Dropbox and OneDrive switches, logout, total quota/manual copy, and request-success/transaction-abort passed.`);
} catch (e) { console.error('E08 stage:',stage); throw e; }
finally { if(ctx) await ctx.close().catch(()=>{}); await rm(disk,{recursive:true,force:true}); }
