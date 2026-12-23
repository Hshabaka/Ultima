/* Compare exact previous and candidate Ultima builds on one browser origin and DB.
   No provider access: only synthetic stored sessions, and all non-fixture requests intercepted.
   In CI, different storage/auth semantics need a change-specific case in addition to this gate. */
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { isAbsolute, resolve, relative } from 'node:path';
import { chromium } from 'playwright';

const PREVIOUS = process.env.PREVIOUS_TREE;
const CANDIDATE = process.env.CANDIDATE_TREE;
assert(PREVIOUS && CANDIDATE && isAbsolute(PREVIOUS) && isAbsolute(CANDIDATE), 'pass absolute paths to the exact two builds');
const origin = 'http://127.0.0.1:9117';
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  let root = resolve(PREVIOUS);
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
    const requested = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    const location = relative(root, requested);
    if (!location || location.startsWith('..') || isAbsolute(location)) return route.abort();
    if (!(await stat(requested).catch(() => null))?.isFile()) return route.fulfill({ status: 404, body: 'Not in fixture' });
    return route.fulfill({ path: requested });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  async function load(dir) {
    root = resolve(dir);
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.Ultima?.store && window.Ultima?.session && window.Ultima?.data));
    await page.evaluate(() => { window.Ultima.runSync = () => Promise.resolve(); });
  }
  async function state() {
    return page.evaluate(async () => {
      const U = window.Ultima;
      const doc = await U.store.get('/nodes/gate-note.json');
      const removed = await U.store.get('/nodes/gate-removed.json');
      return {
        doc: JSON.parse(doc.content), revs: doc.revs, conflict: doc.conflict, dirty: doc.dirty,
        deleted: removed.deleted, cursor: await U.store.getMeta('compat-fixture-cursor'),
        queue: (await U.store.queueAll()).map(({nid,data}) => ({nid,data})),
        accounts: U.session.active().map(({id,auth}) => [id,auth.account()?.email]).sort(),
      };
    });
  }
  await load(PREVIOUS);
  await page.evaluate(async () => {
    const U = window.Ultima;
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    for (const id of ['dbx','od']) {
      localStorage.setItem('ultima.' + id + '.token', JSON.stringify({ access: 'fixture-' + id, exp: Date.now() + 3600000 }));
      localStorage.setItem('ultima.' + id + '.account', JSON.stringify({ name: 'Fixture', email: id + '@fixture.invalid' }));
    }
    await U.store.put({path:'/nodes/gate-note.json',content:JSON.stringify({ v:1,id:'gate-note',parent:null,order:0,deleted:false,title:'Saved on previous', futureTenantField:{keep:true} }), dirty:true,deleted:false,v:1,revs:{od:'od-r1',dbx:'dbx-r1'},sv:{},conflict:{od:{rev:'od-r2'}}});
    await U.store.put({path:'/nodes/gate-removed.json',content:'',dirty:true,deleted:true,v:1,revs:{od:'od-removed'},sv:{},conflict:null});
    await U.store.setMeta('compat-fixture-cursor', { stage:'previous', token:'opaque-cursor-v1' });
    await U.store.addQueue({nid:'gate-recording',data:'data:audio/webm;base64,YXRl'});
  });
  const expected = {
    doc:{ v:1,id:'gate-note',parent:null,order:0,deleted:false,title:'Saved on previous',futureTenantField:{keep:true} },
    revs:{od:'od-r1',dbx:'dbx-r1'}, conflict:{od:{rev:'od-r2'}}, dirty:true, deleted:true,
    cursor:{stage:'previous',token:'opaque-cursor-v1'}, queue:[{nid:'gate-recording',data:'data:audio/webm;base64,YXRl'}],
    accounts:[['dbx','dbx@fixture.invalid'],['od','od@fixture.invalid']],
  };
  await load(CANDIDATE);
  assert.deepEqual(await state(), expected, 'candidate opens stored state from previous app');
  await page.evaluate(async () => {
    const U = window.Ultima;
    await U.tree.patch('gate-note', {title:'Written on candidate', fl:[{
      id:'reminder-fixture', name:'Reminder fixture', type:'date', value:'2026-12-23T16:00', reminder:'at', repeat:'2:week'
    }]});
    await U.store.setMeta('compat-fixture-cursor', {stage:'candidate',token:'opaque-cursor-v2'});
  });
  await load(PREVIOUS);
  expected.doc.title = 'Written on candidate';
  expected.cursor = {stage:'candidate',token:'opaque-cursor-v2'};
  expected.doc.fl = [{id:'reminder-fixture',name:'Reminder fixture',type:'date',value:'2026-12-23T16:00',reminder:'at',repeat:'2:week'}];
  assert.deepEqual(await state(), expected, 'rollback opens candidate write, both stored sessions, and preserved markers');
  await page.evaluate(() => Ultima.tree.patch('gate-note', {title:'Written on rollback'}));
  await load(CANDIDATE);
  expected.doc.title = 'Written on rollback';
  assert.deepEqual(await state(), expected, 'editing in the older app preserves the reminder settings');
  assert.deepEqual(errors, []);
  console.log('D09: actual previous -> candidate -> previous; same origin/IndexedDB, two stored simulated sessions, pending edit, conflict, tombstone, queued recording, cursor and unknown field retained');
} finally { await browser.close(); }
