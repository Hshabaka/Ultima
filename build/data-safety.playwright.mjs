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
    await U.tree.createFromDraft('a06-parent', { title: 'Later parent' });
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
    await U.tree.createFromDraft('demo', { title: 'Base' });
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
  await a.evaluate(async () => {
    const U = window.Ultima;
    await U.store.clear();
    for (const id of ['work','other']) await U.data.save('/tags/' + id + '.json', JSON.stringify({v:1,id,name:id==='work'?'Demo cleanup':'Other',fields:[],views:[],deleted:false}));
    for (const id of ['after','before']) {
      await U.tree.createFromDraft(id, {title:'Page ' + id});
      await U.tags.saveData({id,tags:['work','other'],values:{work:{f:id},other:{keep:id}},_x:{future:'kept'}});
    }
    window.a13Review = await U.tags.reviewRemoval('work');
  });
  const checkA13 = page => page.evaluate(async () => {
    const U = window.Ultima;
    const def = JSON.parse(await U.data.read('/tags/work.json'));
    const fields = await Promise.all(['after','before'].map(async id => {
      const d = await U.tags.dataOf(id);
      return [d.tags, d.values.work?.f ?? null, d.values.other.keep, d._x.future, !!await U.data.read('/nodes/' + id + '.json')];
    }));
    return [def.deleted, fields];
  });
  const liveA13 = (deleted, v0, v1) => [deleted, [[['work','other'], v0, 'after', 'kept', true], [['work','other'], v1, 'before', 'kept', true]]];
  const crossAccount = await a.evaluate(async()=>{
    const U=window.Ultima, token=localStorage.getItem('ultima.od.token');
    try {
      localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-different-session',exp:Date.now()+3600000}));
      return await U.tags.removeReviewed(window.a13Review).then(()=>'unexpected',e=>e.message);
    } finally { localStorage.setItem('ultima.od.token',token); }
  });
  assert.match(crossAccount,/Sign in again/);
  assert.deepEqual(await checkA13(a),liveA13(false,'after','before'));

  await b.evaluate(() => window.Ultima.tags.setValue('before','work','f','changed in second tab'));
  assert.match(await a.evaluate(() => window.Ultima.tags.removeReviewed(window.a13Review).then(()=>'unexpected', e=>e.message)), /changed after the preview/);
  assert.deepEqual(await checkA13(a), liveA13(false,'after','changed in second tab'));
  await a.evaluate(async () => { window.a13Review = await window.Ultima.tags.reviewRemoval('work'); });
  await b.evaluate(() => window.Ultima.tags.saveData({id:'late',tags:['work'],values:{work:{f:'added after preview'}}}));
  assert.match(await a.evaluate(() => window.Ultima.tags.removeReviewed(window.a13Review).then(()=>'unexpected', e=>e.message)), /changed after the preview/);
  assert.equal(await b.evaluate(async()=> (await window.Ultima.tags.dataOf('late')).values.work.f), 'added after preview');
  await b.evaluate(() => window.Ultima.data.remove('/tagdata/late.json'));
  const failedTag = await a.evaluate(async () => {
    const U = window.Ultima;
    const preview = await U.tags.reviewRemoval('work');
    const original = IDBObjectStore.prototype.put;
    let writes=0, error;
    IDBObjectStore.prototype.put = function (r, ...args) {
      if (this.name==='files' && ++writes===3) throw new Error('Synthetic tag cleanup interruption between pages');
      return original.call(this,r,...args);
    };
    try { await U.tags.removeReviewed(preview); }
    catch (e) { error=e.message; }
    finally { IDBObjectStore.prototype.put=original; }
    return {writes,error};
  });
  assert.deepEqual(failedTag,{writes:3,error:'Synthetic tag cleanup interruption between pages'});
  await a.reload();
  assert.deepEqual(await checkA13(a), liveA13(false,'after','changed in second tab'), 'abort restores the complete set even after reopen');
  // A previously deleted definition with leftover values still has a visible retry path.
  await b.evaluate(() => window.Ultima.data.change('/tags/work.json', s=>JSON.stringify({...JSON.parse(s),deleted:true})));
  await a.goto(new URL('#/tags',base).href);
  const finishTag = a.getByRole('button',{name:'Finish cleanup: Demo cleanup',exact:true});
  await finishTag.click();
  await a.getByText('"Demo cleanup": removes this tag from 2 pages and removes 2 stored field values. The pages, other tags, and their values stay.', {exact:true}).waitFor();
  if (process.env.SAFETY_SHOTS) await a.screenshot({ path: process.env.SAFETY_SHOTS + '/ultima-a13-confirmation.png' });
  await a.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await checkA13(a), liveA13(true,'after','changed in second tab'));
  await finishTag.click();
  await a.getByRole('button',{name:'Finish tag cleanup',exact:true}).click();
  await finishTag.waitFor({state:'detached'});
  assert.deepEqual(await checkA13(b), [true, [[['other'], null, 'after', 'kept', true], [['other'], null, 'before', 'kept', true]]]);
  await b.evaluate(async () => {
    const U = window.Ultima;
    await U.data.save('/tags/fresh.json', JSON.stringify({v:1,id:'fresh',name:'New active tag',fields:[],views:[],deleted:false}));
    await U.tags.saveData({id:'after',tags:['fresh','other'],values:{fresh:{f:'value'},other:{keep:'after'}},_x:{future:'kept'}});
  });
  await a.goto(new URL('#/t/fresh',base).href);
  await a.getByRole('button',{name:'Tag settings',exact:true}).click();
  await a.getByRole('button',{name:'Delete tag',exact:true}).click();
  await a.getByText('"New active tag": removes this tag from 1 page and removes 1 stored field value. The pages, other tags, and their values stay.', {exact:true}).waitFor();
  await a.getByRole('dialog').getByRole('button',{name:'Delete tag',exact:true}).click();
  await a.waitForFunction(async()=>JSON.parse(await window.Ultima.data.read('/tags/fresh.json')).deleted===true);
  assert.equal(await b.evaluate(async()=> (await window.Ultima.tags.dataOf('after')).values.other.keep),'after');
  console.log('A13 local: stale approval refused; second-page failure rolls back the whole cleanup; legacy retry shows truthful counts and preserves unrelated tag data.');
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

  const archived = await ctx.newPage();
  await archived.goto(base);
  await archived.locator('#signin.on').waitFor();
  await archived.evaluate(() => window.Ultima.data.keepImportedAudio([{ nid: 'a05-copy', data: 'data:audio/webm;base64,AQID' }]));
  const oldReview = await archived.evaluate(() => window.Ultima.store.logoutState());
  assert.equal(oldReview.imported, 1);
  await archived.evaluate(() => window.Ultima.data.keepImportedAudio([{ nid: 'a05-copy', data: 'data:audio/webm;base64,BAUG' }]));
  const checked = await archived.evaluate(key => window.Ultima.store.logoutState(key), oldReview.key);
  assert.equal(checked.cleared, false);
  assert.equal(checked.imported, 2);
  const logOut = async () => {
    await archived.locator('#signin').click();
    await archived.getByRole('button', { name: 'Settings', exact: true }).click();
    await archived.getByRole('button', { name: 'Log out', exact: true }).click();
    await archived.getByRole('heading', { name: 'Download imported recordings before logging out?' }).waitFor();
  };
  await logOut();
  if (process.env.A05_SHOTS) await archived.screenshot({ path: process.env.A05_SHOTS + '/ultima-a05-logout-warning.png' });
  await archived.getByRole('button', { name: 'Stay logged in', exact: true }).click();
  assert.equal((await archived.evaluate(() => window.Ultima.data.importedAudio())).length, 2);
  await logOut();
  const downloaded = archived.waitForEvent('download');
  await archived.getByRole('button', { name: 'Download and stay logged in' }).click();
  assert.match((await downloaded).suggestedFilename(), /^ultima-imported-recordings-/);
  await archived.locator('#signin.on').waitFor();
  assert.equal((await archived.evaluate(() => window.Ultima.data.importedAudio())).length, 2);
  await logOut();
  await archived.getByRole('button', { name: 'Log out without downloading copies' }).click();
  await archived.getByRole('button', { name: 'Sign in, not connected' }).waitFor();
  assert.deepEqual(await archived.evaluate(() => window.Ultima.data.importedAudio()), []);
  console.log('A05 sign-out: stale acknowledgment refused, Cancel and Download keep copies, explicit sign-out clears them.');
  await ctx.close();
  console.log('Data safety passed: cross-tab node/tag updates, first-upload deletion, atomic logout recheck and recording warning.');
} finally { await browser.close(); }
