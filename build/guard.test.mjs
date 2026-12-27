import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { legacyRoute } from './fixtures/legacy-runtime.mjs';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function guardOnly() {
  const Ultima = {};
  runInNewContext(script('guard'), { window: { Ultima } });
  return Ultima.guard;
}

test('identity: ids decide, email is the fallback, unknown cannot verify a binding', () => {
  const g = guardOnly();
  assert.equal(g.compareIdentity(null, { id: 'a' }), 'unbound');
  assert.equal(g.compareIdentity({ id: 'a', email: 'x@example.test' }, { id: 'a', email: 'y@example.test' }), 'ok');
  assert.equal(g.compareIdentity({ id: 'a', email: 'x@example.test' }, { id: 'b', email: 'x@example.test' }), 'mismatch');
  /* a session saved before ids were recorded binds by email, then upgrades without a false mismatch */
  assert.equal(g.compareIdentity({ email: 'X@example.test' }, { id: 'a', email: 'x@example.test' }), 'ok');
  assert.equal(g.compareIdentity({ email: 'x@example.test' }, { id: 'a', email: 'y@example.test' }), 'mismatch');
  assert.equal(g.compareIdentity({ id: 'a' }, { email: 'x@example.test' }), 'unknown');
  assert.equal(g.compareIdentity({ id: 'a' }, null), 'unknown');
  assert.deepEqual(
    JSON.parse(JSON.stringify(g.mergeIdentity({ id: 'a', email: 'x@example.test' }, { email: 'x@example.test', name: 'X' }))),
    { id: 'a', email: 'x@example.test', name: 'X' });
});

test('assessPull: empty folder, mass-delete threshold boundaries, approved deletions', () => {
  const g = guardOnly();
  const paths = n => Array.from({ length: n }, (_, i) => `/nodes/${i}.json`);
  /* empty folder while known files exist stops even for one file; a new empty store does not */
  assert.equal(g.assessPull({ full: true, listed: 0, known: 1, deletingPaths: paths(1) }).action, 'empty');
  assert.equal(g.assessPull({ full: true, listed: 0, known: 0, deletingPaths: [] }).action, 'ok');
  assert.equal(g.assessPull({ full: false, listed: 0, known: 50, deletingPaths: [] }).action, 'ok');
  /* more than 10 and more than a fifth: both halves must trip */
  assert.equal(g.assessPull({ full: true, listed: 80, known: 100, deletingPaths: paths(20) }).action, 'ok');
  assert.equal(g.assessPull({ full: true, listed: 79, known: 100, deletingPaths: paths(21) }).action, 'mass-delete');
  assert.equal(g.assessPull({ full: true, listed: 40, known: 50, deletingPaths: paths(10) }).action, 'ok');
  assert.equal(g.assessPull({ full: true, listed: 39, known: 50, deletingPaths: paths(11) }).action, 'mass-delete');
  assert.equal(g.assessPull({ full: false, listed: 0, known: 1000, deletingPaths: paths(11) }).action, 'ok');
  /* exactly the approved set passes; one more deletion pauses again */
  assert.equal(g.assessPull({ full: true, listed: 0, known: 30, deletingPaths: paths(30), approvedPaths: paths(30) }).action, 'ok');
  assert.equal(g.assessPull({ full: true, listed: 0, known: 31, deletingPaths: paths(31), approvedPaths: paths(30) }).action, 'empty');
});

test('A18: small-library majority is strictly above half and requires at least two known removals', () => {
  const g = guardOnly();
  const assess = (known, deleting, extra = {}) => g.assessPull({
    full: false, listed: 0, known,
    deletingPaths: Array.from({length: deleting}, (_, i) => `/nodes/${i}.json`),
    ...extra
  });
  assert.equal(assess(0, 0).action, 'ok');
  assert.equal(assess(1, 1).action, 'ok', 'one-file delta does not get the new warning');
  assert.equal(assess(1, 1, {full: true}).action, 'empty', 'full empty folder still stops');
  assert.equal(assess(2, 1).action, 'ok');
  assert.equal(assess(2, 2).action, 'mass-delete');
  assert.equal(assess(3, 2).action, 'mass-delete');
  assert.equal(assess(4, 2).action, 'ok', 'exactly half');
  assert.equal(assess(4, 3).action, 'mass-delete', 'more than half');
  assert.equal(assess(4, 3, {unboundDisjoint: true}).action, 'ok', 'leave unverified folder to the account guard');
  assert.equal(assess(100, 12).action, 'ok', 'old rule is not OR');
  assert.equal(assess(100, 21).action, 'mass-delete', 'old AND still applies below half');
  assert.equal(assess(4, 3, {approvedPaths: ['/nodes/0.json','/nodes/1.json','/nodes/2.json']}).action, 'ok');
  assert.equal(assess(4, 3, {approvedPaths: ['/nodes/0.json','/nodes/1.json','/nodes/3.json']}).action, 'mass-delete');
});

test('backups: 5-day window with no count cap, titles from kept copies', () => {
  const g = guardOnly(), now = Date.now();
  const many = Array.from({ length: 25 }, (_, i) => ({ path: `/nodes/${i}.json`, ts: now - i * 1000 }));
  many.push({ path: '/nodes/old.json', ts: now - 6 * 864e5 });
  assert.equal(g.pruneBackups(many, now).length, 25);
  assert.equal(g.backupTitle({ path: '/nodes/a.json', content: JSON.stringify({ title: 'Kept page' }) }), 'Kept page');
  assert.equal(g.backupTitle({ path: '/nodes/a.json', content: null, deleted: true }), 'nodes/a.json');
});

/* ---- sync integration against a fake device store and one fake remote ---- */
const clone = v => v === undefined ? undefined : structuredClone(v);
const rec = (i, extra = {}) => ({
  key: `/nodes/${i}.json`, path: `/nodes/${i}.json`,
  content: JSON.stringify({ v: 1, id: String(i), title: 'Page ' + i }),
  revs: { dbx: 'r' + i }, sv: { dbx: 1 }, v: 1, dirty: false, deleted: false, conflict: null, ...extra
});

function makeSync({ records = [], meta = {}, identity = { id: 'acct-a', email: 'a@example.test', name: 'A' }, api = {}, answers = [], provider = 'dbx' } = {}) {
  const files = new Map(records.map(r => [r.key, clone(r)]));
  const metas = new Map(Object.entries(meta).map(([k, v]) => [k, clone(v)]));
  const calls = { list: 0, download: 0, upload: [], remove: [], removeRevs: [] };
  const prompts = [];
  const fragment = () => ({ nodes: [], append(...parts) { this.nodes.push(...parts.flatMap(part => part?.nodes ?? [part])); } });
  let online = true;
  const R = {
    id: provider, name: provider === 'od' ? 'OneDrive' : 'Dropbox',
    auth: { signedIn: () => online, identity: () => identity, account: () => identity },
    api: {
      list: async cursor => { calls.list++; return api.list ? api.list(cursor) : { entries: [], cursor: 'c1', full: false }; },
      download: async path => { calls.download++; return api.download(path); },
      upload: async (...args) => { calls.upload.push(args[0]); return api.upload ? api.upload(...args) : { rev: 'up-' + args[0] }; },
      remove: async (path, rev) => { calls.remove.push(path); calls.removeRevs.push([path, rev]); },
      meta: async () => null,
      /* Every OneDrive upload states the app folder this run verified. */
      reviewRoot: async () => 'fixture-approot'
    }
  };
  const Ultima = {
    generationRuntime:legacyRoute,
    // These tests isolate the existing merge and guard engine after device enrollment.
    devices: { ensure: async () => {}, success: async () => {}, reset() {}, resetNote() {} },
    store: {
      workspaceCurrent: () => true,
      get: async path => clone(files.get(path.toLowerCase())),
      list: async prefix => [...files.values()].filter(r => r.key.startsWith((prefix || '').toLowerCase())).map(clone),
      mutateFile: async (path, update) => {
        const key = path.toLowerCase();
        const next = update(clone(files.get(key)));
        if (next === null) files.delete(key);
        else if (next !== undefined) { next.key = key; files.set(key, clone(next)); }
        return next;
      },
      dirty: async () => [...files.values()].filter(r => r.dirty).map(clone),
      counts: async () => {
        const d = [...files.values()].filter(r => r.dirty);
        return { waiting: d.length, conflicts: d.filter(r => r.conflict).length };
      },
      editBackups: async (path, edit) => {
        const key = path && path.toLowerCase();
        const next=edit(clone(metas.get('backups')),key ? clone(files.get(key)) : undefined);
        if (!next) return;
        if (next.backups) metas.set('backups',clone(next.backups));
        if (key && next.file === null) files.delete(key);
        else if (key && next.file !== undefined) files.set(key,clone({...next.file,key}));
        return next.result;
      },
      getMeta: async k => clone(metas.get(k)),
      setMeta: async (k, v) => { metas.set(k, clone(v)); }
    },
    session: { active: () => online ? [R] : [], get: id => id === provider ? R : null, signedIn: () => true, changing: false },
    el: (tag, textContent) => ({tag, textContent}),
    modal: { isOpen: () => false, ask: async (title, detail, buttons) => {
      prompts.push({title, detail, buttons});
      return answers.length ? answers.shift() : 'later';
    } }
  };
  const ctx = {
    window: { Ultima }, navigator: {}, console,
    document: { activeElement: null, addEventListener() {}, createDocumentFragment: fragment },
    setTimeout: () => 0, clearTimeout: () => {}
  };
  runInNewContext(script('format'), ctx);
  runInNewContext(script('guard'), ctx);
  runInNewContext(script('sync-presentation'), ctx);
  runInNewContext(script('sync'), ctx);
  Ultima.runSync = async () => { await Ultima.sync.run(); };
  return { U: Ultima, files, metas, calls, prompts, R, connect: (value, principal = identity) => { online = value; identity = principal; } };
}

test('a different account pauses the store before listing; nothing is applied or pushed', async () => {
  const { U, files, calls } = makeSync({
    records: [rec(1), rec(2)],
    meta: { 'account.dbx': { id: 'acct-a', email: 'a@example.test' } },
    identity: { id: 'acct-b', email: 'b@example.test', name: 'B' },
    api: { list: async () => { throw new Error('must not list a different account'); } }
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards.length, 1);
  assert.equal(U.sync.status.guards[0].kind, 'account');
  assert.match(U.sync.text(), /Dropbox sync is paused: a different account/);
  assert.equal(files.size, 2);
  assert.equal(calls.upload.length, 0);
  assert.equal(U.sync.isPaused('dbx'), true);
});

test('a bound store whose sign-in cannot be identified pauses instead of guessing', async () => {
  const { U, calls } = makeSync({
    records: [rec(1)],
    meta: { 'account.dbx': { id: 'acct-a', email: 'a@example.test' } },
    identity: null
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards[0].kind, 'unknown');
  assert.equal(calls.list, 0);
});

test('empty app folder pauses; re-upload decision restores the files to the store', async () => {
  const { U, files, calls } = makeSync({
    records: [rec(1), rec(2), rec(3)],
    meta: { 'account.dbx': { id: 'acct-a', email: 'a@example.test' } },
    api: { list: async () => ({ entries: [], cursor: 'c-empty', full: true }) },
    answers: ['restore']
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards[0].kind, 'empty');
  assert.equal(files.size, 3);
  assert.equal(calls.upload.length, 0);
  await U.sync.reviewGuards(true);
  assert.equal(U.sync.status.guards.length, 0);
  assert.deepEqual(calls.upload.sort(), ['/nodes/1.json', '/nodes/2.json', '/nodes/3.json']);
  assert.equal(files.size, 3);
});

test('mass Dropbox website deletion pauses; accepting the backup removals leaves every local file intact', async () => {
  const records = Array.from({ length: 60 }, (_, i) => rec(i,{revs:{dbx:'r'+i,od:'od'+i},sv:{dbx:1,od:1}}));
  const entries = records.slice(0, 40).map(r => ({ path: r.path, tag: 'file', rev: r.revs.dbx }));
  const { U, files, calls } = makeSync({
    records,
    meta: { 'account.dbx': { id: 'acct-a', email: 'a@example.test' } },
    api: { list: async () => ({ entries, cursor: 'c2', full: true }) },
    answers: ['later', 'accept']
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards[0].kind, 'mass-delete');
  assert.equal(U.sync.status.guards[0].deleting, 20);
  assert.equal(files.size, 60);
  assert.equal(calls.upload.length, 0);
  await U.sync.reviewGuards(false);                 /* Keep paused */
  assert.equal(files.size, 60);
  assert.equal(await U.sync.reviewGuards(false), 0); /* not asked again this app open */
  await U.sync.reviewGuards(true);                   /* Accept the deletions */
  assert.equal(files.size, 60);
  assert.equal([...files.values()].filter(r=>!r.revs.dbx).length,20);
  assert.ok([...files.values()].every(r=>!r.deleted));
  assert.deepEqual(calls.remove,[]);
  assert.equal(U.sync.status.guards.length, 0);
});

test('A18: only known synced live removals count and a changed majority set pauses again', async () => {
  const records = [1,2,3,4].map(i => rec(i,{revs:{od:'r'+i},sv:{od:1}}));
  records.push(rec(5, {revs:{dbx:'only-dbx'},sv:{dbx:1}}));
  records.push(rec(6,{deleted:true,revs:{od:'r6'},sv:{od:1}}));
  const record = i => ({ path: `/nodes/${i}.json`, tag: 'file', rev: `r${i}` });
  const deleted = i => ({ path: `/nodes/${i}.json`, tag: 'deleted' });
  let entries = [deleted(1), deleted(2), deleted(3), deleted(5), deleted(6), deleted(99)], full = false;
  const {U,files,metas,calls} = makeSync({records, provider:'od',meta: {'account.od': {id:'acct-a'}, 'cursor.od':'old'},
    api: {list: async () => ({entries,full,cursor:'after'})}, answers: ['later','accept','accept']});
  await U.sync.run();
  assert.equal(U.sync.status.guards.length, 1);
  assert.equal(U.sync.status.guards[0].known,4);
  assert.equal(U.sync.status.guards[0].deleting,3);
  assert.deepEqual(metas.get('guard.od').paths.sort(), ['/nodes/1.json','/nodes/2.json','/nodes/3.json']);
  assert.equal(metas.get('cursor.od'),'old');
  assert.ok([1,2,3,4,5].every(i => files.has(`/nodes/${i}.json`)), 'all live files remain');
  assert.equal(await U.sync.reviewGuards(false),1);
  assert.equal(await U.sync.reviewGuards(false),0,'not shown twice automatically');
  assert.ok([1,2,3,4,5].every(i => files.has(`/nodes/${i}.json`)), 'all live files remain');
  full = true; entries = [record(3)]; /* changed set: the new path was not approved */
  await U.sync.reviewGuards(true);
  assert.ok([1,2,3,4,5].every(i => files.has(`/nodes/${i}.json`)), 'all live files remain');
  assert.deepEqual(metas.get('guard.od').paths.sort(), ['/nodes/1.json','/nodes/2.json','/nodes/4.json']);
  assert.equal(metas.get('guard.od').state,'paused');
  await U.sync.reviewGuards(true);
  assert.equal(await U.sync.reviewGuards(false),0);
  assert.ok(files.has('/nodes/3.json') && files.has('/nodes/5.json'));
  for (let i of [1,2,4]) assert.ok(!files.has(`/nodes/${i}.json`));
  assert.deepEqual(calls.remove,[],'incoming review does not issue deletes to the source provider');
});

test('first connection to an empty store binds the account and pushes local files', async () => {
  const local = [1, 2].map(i => rec(i, { revs: {}, sv: {}, dirty: true }));
  const { U, metas, calls } = makeSync({
    records: local,
    api: { list: async () => ({ entries: [], cursor: 'c3', full: true }) }
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards.length, 0);
  assert.equal(calls.upload.length, 2);
  assert.equal(metas.get('account.dbx').id, 'acct-a');
});

test('unbound store whose folder shares no known files pauses as another account', async () => {
  const { U, files, calls } = makeSync({
    records: [rec(1), rec(2)],
    api: {
      list: async () => ({ entries: [{ path: '/nodes/other.json', tag: 'file', rev: 'x1' }], cursor: 'c4', full: true }),
      download: async () => { throw new Error('must not download from an unverified folder'); }
    }
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards[0].kind, 'account');
  assert.equal(calls.download, 0);
  assert.equal(files.size, 2);
});

test('switching account is explicit: forgets the old binding and syncs with the new folder', async () => {
  const { U, files, metas, calls, prompts } = makeSync({
    records: [rec(1,{revs:{dbx:'r1',od:'confirmed-od'},sv:{dbx:1,od:1}})],
    meta: { 'account.dbx': { id: 'acct-a', email: 'a@example.test' }, 'cursor.dbx': 'old-cursor' },
    identity: { id: 'acct-b', email: 'b@example.test', name: 'B' },
    api: { list: async () => ({ entries: [], cursor: 'c5', full: true }) },
    answers: ['switch']
  });
  await U.sync.run();
  assert.equal(U.sync.status.guards[0].kind, 'account');
  await U.sync.reviewGuards(true);
  assert.deepEqual(prompts[0].detail.nodes.filter(part => typeof part !== 'string').map(part => [part.tag, part.textContent]), [
    ['bdi','a@example.test'], ['bdi','b@example.test'], ['bdi','b@example.test'], ['bdi','a@example.test']
  ]);
  assert.equal(U.sync.status.guards.length, 0);
  assert.equal(metas.get('account.dbx').id, 'acct-b');
  assert.deepEqual(calls.upload, ['/nodes/1.json']);   /* local file went up to the new account */
  assert.equal(files.size, 1);
});

function conflictSetup(answer) {
  const mine = JSON.stringify({ v: 1, id: '1', title: 'Mine' });
  const theirs = JSON.stringify({ v: 1, id: '1', title: 'Theirs' });
  const setup = makeSync({
    records: [rec(1, { content: mine, v: 2, dirty: true, conflict: { dbx: { rev: 'r2' } } })],
    meta: { 'account.dbx': { id: 'acct-a', email: 'a@example.test' } },
    api: { download: async () => ({ text: theirs, rev: 'r2' }) },
    answers: [answer]
  });
  return { ...setup, mine, theirs };
}

test('Use-store keeps my losing copy; Use-mine keeps theirs; restore is itself undoable', async () => {
  const a = conflictSetup('store');
  await a.U.sync.review(true);
  assert.equal(JSON.parse(a.files.get('/nodes/1.json').content).title, 'Theirs');
  let backups = await a.U.sync.backups();
  assert.equal(backups.length, 1);
  assert.equal(backups[0].kept, 'mine');
  assert.equal(backups[0].content, a.mine);

  const b = conflictSetup('mine');
  await b.U.sync.review(true);
  assert.equal(JSON.parse(b.files.get('/nodes/1.json').content).title, 'Mine');
  backups = await b.U.sync.backups();
  assert.equal(backups.length, 1);
  assert.equal(backups[0].kept, 'theirs');
  assert.equal(backups[0].content, b.theirs);

  assert.equal(await b.U.sync.restoreBackup(backups[0]), true);
  assert.equal(JSON.parse(b.files.get('/nodes/1.json').content).title, 'Theirs');
  backups = await b.U.sync.backups();
  assert.equal(backups.length, 1);
  assert.equal(backups[0].kept, 'replaced');
  assert.equal(backups[0].content, b.mine);
});

test('A14: a single failed upload does not strand five healthy files, and remains pending', async () => {
  let fail = true;
  const items = Array.from({length:6}, (_,i)=>rec(i+1,{v:2,dirty:true,revs:{dbx:'r'+(i+1),od:'od'+(i+1)},sv:{dbx:1,od:2}}));
  const bad = items[0].path;
  const {U, files, calls} = makeSync({records:items, api:{upload:async path=>{
    if (fail && path===bad) throw Object.assign(new Error('Synthetic first-file server error'),{kind:'server'});
    return {rev:'upload-' + path};
  }}});
  await U.sync.run();
  assert.equal(calls.upload[0],bad);
  assert.deepEqual(calls.upload.slice().sort(),items.map(x=>x.path).sort());
  assert.ok(files.get(bad).dirty);
  for (const x of items.slice(1)) assert.equal(files.get(x.path).dirty,false);
  assert.equal(U.sync.status.phase,'error');
  assert.equal(U.sync.status.waiting,1);
  assert.equal(U.sync.status.fileErrors[0].path,bad);
  assert.equal(U.sync.status.fileErrors[0].kind,'server');
  assert.equal(U.sync.status.fileErrors[0].provider,'dbx');
  fail = false;
  calls.upload.length = 0;
  await U.sync.run();
  assert.deepEqual(calls.upload,[bad]);
  assert.equal(U.sync.status.waiting,0);
  assert.equal(U.sync.status.fileErrors.length,0);
});

test('item 10: an empty OneDrive create is reported without stranding healthy uploads', async () => {
  const requests = [];
  const provider = { generationRuntime:legacyRoute, odAuth: { token: async () => 'fixture-token' }, devices: { requireAdmission: async () => {}, permit() {}, dispatchGuard() { return Object.assign(async () => {}, {assertScope() {}}); } } };
  const ctx = {
    window: { Ultima: provider }, TextEncoder, URL,
    async fetch(url, { method, headers, body }) {
      requests.push({ url, method, rev: headers['If-Match'], length: body.length });
      if (headers['If-Match'] === 'stale') return new Response('stale revision', { status: 412 });
      return new Response(JSON.stringify({ eTag: `uploaded-${headers['If-Match']}` }));
    }
  };
  for (const name of ['remotes', 'file-size-policy', 'onedrive']) runInNewContext(script(name), ctx);
  const empty = rec('empty', { content: '', revs: {}, sv: {}, dirty: true });
  const healthy = Array.from({ length: 5 }, (_, i) => rec(i, { revs: { od: `r${i}` }, sv: { od: 1 }, v: 2, dirty: true }));
  const { U, files, calls } = makeSync({
    records: [empty, ...healthy], provider: 'od', api: { upload: provider.od.upload }
  });
  await U.sync.run();
  assert.equal(calls.upload[0], empty.path);
  assert.equal(requests.length, healthy.length);
  assert.ok(requests.every(r => r.method === 'PUT' && r.length > 0 && r.rev && r.url.includes('/content?')));
  assert.equal(files.get(empty.path).dirty, true);
  assert.equal(files.get(empty.path).content, '');
  assert.ok(healthy.every(r => !files.get(r.path).dirty));
  assert.equal(U.sync.status.waiting, 1);
  assert.equal(U.sync.status.fileErrors[0].kind, 'empty-file');
  assert.equal(U.sync.status.fileErrors[0].path, empty.path);
  assert.match(U.sync.text(), /empty file.*waiting for OneDrive/i);

  // Existing empty updates still use the conditional path; a stale revision must lose.
  await assert.rejects(provider.od.upload('/nodes/existing.json', '', 'stale'), { kind: 'conflict' });
  assert.equal((await provider.od.upload('/nodes/existing.json', '', 'current')).rev, 'uploaded-current');
  assert.deepEqual(requests.slice(-2).map(r => [r.method, r.rev, r.length]), [['PUT', 'stale', 0], ['PUT', 'current', 0]]);
});

test('A14: auth, network and limit errors stop queuing uploads to that provider', async () => {
  for (const kind of ['auth','network','limit','scope']) {
    const items = Array.from({length:6},(_,i)=>rec(i+1,{v:2,dirty:true,revs:{dbx:'r'+(i+1),od:'od'+(i+1)},sv:{dbx:1,od:2}}));
    const {U,files,calls}=makeSync({records:items,api:{upload:async path=>{
      if (path===items[0].path) throw Object.assign(new Error('Synthetic provider outage'),{kind});
      return {rev:'upload-' + path};
    }}});
    await U.sync.run();
    assert.equal(calls.upload.length,4,kind + ' permits only started attempts');
    assert.ok(files.get(items[4].path).dirty);
    assert.ok(files.get(items[5].path).dirty);
    assert.equal(U.sync.status.kind,kind);
  }
});

test('A15: an unresolved OneDrive conflict does not prevent conditional upload to Dropbox', async () => {
  const item=rec('shared',{v:2,dirty:true,revs:{dbx:'dbx-old',od:'od-old'},sv:{dbx:1,od:1},conflict:{od:{rev:'od-newer'}}});
  const {U,R,files,calls}=makeSync({records:[item],api:{upload:async (path,text,rev)=>{
    assert.equal(rev,'dbx-old'); assert.equal(text,item.content); return {rev:'dbx-ack'};
  }}});
  const attempts=[];
  const od={id:'od',name:'OneDrive',auth:{signedIn:()=>true,identity:()=>({id:'one-drive-demo'})},api:{
    list:async()=>({entries:[],cursor:'od-delta',full:false}),
    upload:async(...x)=>{ attempts.push(x); return {rev:'wrong'}; }
  }};
  U.session.active=()=>[od,R];
  await U.sync.run();
  assert.deepEqual(calls.upload,[item.path]);
  assert.deepEqual(attempts,[]);
  assert.equal(files.get(item.path).sv.dbx,2);
  assert.equal(files.get(item.path).revs.dbx,'dbx-ack');
  assert.equal(files.get(item.path).sv.od,1);
  assert.equal(files.get(item.path).revs.od,'od-old');
  assert.deepEqual(files.get(item.path).conflict,{od:{rev:'od-newer'}});
  assert.ok(files.get(item.path).dirty);
  assert.equal(U.sync.status.conflicts,1);
  await U.sync.run();
  assert.deepEqual(calls.upload,[item.path],'the healthy acknowledgement is retained');
  assert.deepEqual(attempts,[],'no later automatic retry touches the conflicted provider');
});

test('Dropbox delta last event wins, respects subtree cuts, and replays after interrupted storage', async () => {
  const under = i => `/nodes/archive/${i}.json`;
  const rows = [1,2,3,4].map(i => rec(i,{revs:{dbx:'r'+i,od:'od'+i},sv:{dbx:1,od:1},...(i>2?{key:under(i),path:under(i)}:{})}));
  const p1 = rows[0].path, p2 = rows[1].path;
  const events = [
    { path: p1, tag: 'file', rev: 'changed-before-delete' },
    { path: p2, tag: 'deleted', folder: true },
    { path: under(3), tag: 'file', rev: 'changed-before-folder-delete' },
    { path: '/nodes/archive', tag: 'deleted', folder: true },
    { path: '/nodes/1.JSON', tag: 'deleted', folder: true },
    { path: under(4), tag: 'file', rev: 'recreated-child' },
    { path: p2, tag: 'file', rev: 'recreated-file' }
  ];
  const cursors = [], reads = [];
  const fx = makeSync({ records: rows, meta: { 'cursor.dbx': 'start', active: 'dbx', 'account.dbx': { id: 'acct-a' } }, api: {
    list: async c => { cursors.push(c); return { entries: events, cursor: 'done', full: false }; },
    download: async p => {
      reads.push(p); return { rev: events.findLast(e => e.path === p && e.rev).rev, text: JSON.stringify({ v: 1, title: `New ${p}` }) };
    }
  } });
  const { U, metas, files } = fx;
  const original = U.store.mutateFile;
  let interrupt = true;
  U.store.mutateFile = async (path, update) => {
    if (interrupt && path === p1) throw new Error('Synthetic store interruption');
    return original(path, update);
  };
  await U.sync.run();
  assert.equal(metas.get('cursor.dbx'), 'start', 'cursor stays put on unsuccessful local commit');
  interrupt = false;
  await U.sync.run();
  assert.deepEqual(cursors, ['start', 'start']);
  assert.equal(metas.get('cursor.dbx'), 'done');
  assert.ok([p1,under(3)].every(p=>files.has(p) && !files.get(p).deleted && !files.get(p).revs.dbx), 'later file and subtree deletions remove only the Dropbox versions');
  assert.deepEqual(reads.sort(), [p2, under(4)].sort(), 'only final live versions needed to download');
  assert.equal(files.get(p2).revs.dbx, 'recreated-file');
  assert.equal(files.get(under(4)).revs.dbx, 'recreated-child');
});

test('disconnect preserves pending deletes for the same account, including deletes while disconnected', async () => {
  const own = { id: 'acct-a', email: 'a@example.test' };
  const other = { id: 'acct-b', email: 'b@example.test' };
  let storeId = 'acct-a';
  const fx = makeSync({
    provider: 'od',
    records: [1,2,3].map(i=>rec(i,{revs:{od:'r'+i},sv:{od:1},...(i===1?{deleted:true,v:2,dirty:true}:i===3?{v:2,dirty:true}:{})})),
    meta: { 'account.od': own }, identity: own,
    api: { list: async () => ({ entries: storeId === 'acct-a' ?
      [{ path: '/nodes/1.json', rev: 'r1', tag: 'file' }, { path: '/nodes/2.json', rev: 'r2', tag: 'file' }] : [], cursor: 'after', full: false }) }
  });
  const { U, files, calls, connect } = fx;
  if (U.sync.pendingFor) {
    const count = await U.sync.pendingFor('od');
    assert.deepEqual([count.edits, count.deletes], [1, 1]);
  }
  connect(false);
  await U.sync.forget('od');
  assert.equal(files.get('/nodes/1.json')?.deleted, true, 'the pending deletion must survive disconnect even when no active provider tracks it');
  await U.data.remove('/nodes/2.json');
  assert.equal(files.get('/nodes/2.json')?.deleted, true, 'a prior holder still needs confirmation of later deletions');
  assert.equal(await U.data.read('/nodes/2.json'), null);
  storeId = 'acct-b'; connect(true, other);
  await U.sync.run();
  assert.deepEqual(calls.remove, [], 'never replay a deletion from another account');
  assert.ok(files.has('/nodes/1.json'));
  connect(false); await U.sync.forget('od');
  storeId = 'acct-a'; connect(true, own);
  await U.sync.run();
  assert.deepEqual(calls.removeRevs.map(x => x.join('|')).sort(), ['/nodes/1.json|r1', '/nodes/2.json|r2']);
  assert.ok(!files.has('/nodes/1.json') && !files.has('/nodes/2.json'), 'acknowledged tombstones are cleaned up');
  assert.equal(calls.download, 0, 'no stale deleted page was downloaded again');
});

test('A17: a new unidentified session pauses before listing or sending, even without a binding', async () => {
  const item=rec('demo',{v:2,dirty:true});
  const {U,R,files,calls}=makeSync({records:[item],identity:null});
  R.auth.identityUnverified=()=>true;
  await U.sync.run();
  assert.equal(calls.list,0);
  assert.equal(calls.upload.length,0);
  assert.equal(U.sync.status.guards[0].kind,'unknown');
  assert.match(U.sync.guardText(U.sync.status.guards[0]),/could not be verified/);
  assert.ok(files.get(item.path).dirty);
});

/* The app folder every upload states is the one this run verified, and Graph-shaped replies are
   checked against it: a matching reply is accepted, a foreign one is still refused. */
function uploadProvider(replyFor) {
  const provider = { generationRuntime:legacyRoute, odAuth: { token: async () => 'fixture-token' },
    devices: { requireAdmission: async () => {}, permit() {}, dispatchGuard() { return Object.assign(async () => {}, {assertScope() {}}); } } };
  const requests = [];
  const ctx = { window: { Ultima: provider }, TextEncoder, URL,
    async fetch(url, { method, headers, body }) {
      requests.push({ url, method, rev: headers['If-Match'] });
      if (method === 'PUT') return new Response(JSON.stringify(replyFor()), { status: 200 });
      return new Response(JSON.stringify({ id: 'fixture-approot', folder: {} }), { status: 200 });
    } };
  for (const name of ['remotes', 'file-size-policy', 'onedrive']) runInNewContext(script(name), ctx);
  return { provider, requests };
}

test('item 10: a brand-new note push states the verified app folder and accepts Graph\'s own reply', async () => {
  const seen = [];
  const items = [rec('new-note', { v: 1, dirty: true, revs: {}, sv: {}, content: 'fresh content' })];
  const { U, files } = makeSync({ records: items, provider: 'od', api: { upload: async (path, text, rev, guard, root) => {
    seen.push({ path, rev, root });
    return { rev: 'new-1', name: 'nodes~new-note.json', parentReference: { id: root }, scope: 'exact' };
  } } });
  await U.sync.run();
  assert.deepEqual(seen.map(x => [x.path, x.rev, x.root]), [['/nodes/new-note.json', null, 'fixture-approot']]);
  assert.equal(files.get('/nodes/new-note.json').dirty, false);
  assert.equal(U.sync.status.phase, 'idle');
});

test('item 10: an edit with no review link states the verified app folder and accepts Graph\'s own reply', async () => {
  const { provider } = uploadProvider(() => ({ eTag: 'edit-1', name: 'nodes~note.json', parentReference: { id: 'fixture-approot' } }));
  const result = await provider.od.upload('/nodes/note.json', 'edited content', 'old-1', async () => true, 'fixture-approot');
  assert.equal(result.rev, 'edit-1');
  assert.equal(result.scope, 'exact');
});

test('item 10: a genuinely foreign reply is still refused', async () => {
  const { provider } = uploadProvider(() => ({ eTag: 'foreign-1', name: 'nodes~note.json', parentReference: { id: 'another-root' } }));
  await assert.rejects(provider.od.upload('/nodes/note.json', 'edited content', 'old-1', async () => true, 'fixture-approot'), /different file or app folder/);
  const wrongName = uploadProvider(() => ({ eTag: 'foreign-2', name: 'other~note.json', parentReference: { id: 'fixture-approot' } }));
  await assert.rejects(wrongName.provider.od.upload('/nodes/note.json', 'edited content', 'old-1', async () => true, 'fixture-approot'), /different file or app folder/);
});

test('item 10: a plain push with no review link sends the verified app folder, never an empty one', async () => {
  const roots = [];
  const items = [rec('plain', { v: 2, dirty: true, revs: { od: 'od-1' }, sv: { od: 1 } })];
  const { U } = makeSync({ records: items, provider: 'od', api: { upload: async (path, text, rev, guard, root) => { roots.push(root); return { rev: 'ok-1', name: 'nodes~plain.json', parentReference: { id: root } }; } } });
  await U.sync.run();
  assert.deepEqual(roots, ['fixture-approot']);
  assert.equal(U.sync.status.phase, 'idle');
});
