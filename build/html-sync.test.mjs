import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
const script = n => readFileSync(new URL(`../js/${n}.js`, import.meta.url), 'utf8');
const J = o => JSON.stringify(o);
function make(fetchImpl, protocol='file:') {
  const Ultima = {}; const store = new Map();
  const ls = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k) };
  const ctx = { window:{Ultima,__ULTIMA_SINGLE_FILE__:true}, localStorage:ls, sessionStorage:ls,
    location:{protocol,origin:'null',pathname:'/C:/Ultima.html',search:''}, history:{replaceState(){}},
    crypto:webcrypto, TextEncoder, URLSearchParams, URL, atob, btoa, fetch:fetchImpl, console };
  ctx.window.crypto = webcrypto;
  runInNewContext(script('onedrive-auth'), ctx);
  return {U:Ultima, ls};
}
const idt = () => { const b=o=>Buffer.from(J(o)).toString('base64url'); return b({alg:'none'})+'.'+b({oid:'oid1',tid:'tid1',name:'H',email:'h@example.test'})+'.x'; };
test('file auth: pasted address parsing is tolerant, state still gates', () => {
  const {U}=make(async()=>{throw new Error('no')});
  const p=U.odAuth._test.parsePasted;
  const full={code:'abc123',state:'xyz'};
  assert.deepEqual({...p('http://localhost/ultima-auth?code=abc123&state=xyz')},full);
  assert.deepEqual({...p('localhost/ultima-auth?code=abc123&state=xyz')},full,'no scheme');
  assert.deepEqual({...p('?code=abc123&state=xyz')},full,'bare query');
  assert.deepEqual({...p('code=abc123&state=xyz')},full,'fragment');
  assert.deepEqual({...p('  http://localhost/ultima-auth?code=abc\n123&state=xyz ')},full,'wrapped/whitespace');
  assert.deepEqual({...p('A'.repeat(300)+'&state=xyz')},{code:'A'.repeat(300),state:'xyz'},'code label lost, full-length code with state');
  assert.equal(p('').bad,'empty');
  assert.equal(p('hello world').bad,'no-code');
  /* Hossam's screenshot shape: mid-code fragment + state, far shorter than a real code. */
  assert.equal(p('O5*z62c71OoFd!Y21AmGFOM*mTkbjrkhjbLnV6KIqnNP3XHJtI8MG*65Yq7p8Dz5or3a1YW5!k40TCpKIbBLHfJpG6mlcefKSI3jOoEas81ics6gLK6Xa*3JV5B*de4mBA0HGT*TglK3aECjv&state=q1PrftrE4ty9QCRsU4T6eQ').bad,'truncated');
  assert.deepEqual({...p('http://localhost/ultima-auth?error=access_denied')},{error:'access_denied'});
  assert.equal(U.odAuth._test.FILE_REDIRECT,'http://localhost/ultima-auth');
});
test('file auth: manual code exchange stores token in browser storage only, state checked', async () => {
  let body=null;
  const {U,ls}=make(async(url,opt)=>{ body=new URLSearchParams(opt.body);
    return {ok:true,json:async()=>({access_token:'acc',refresh_token:'ref',expires_in:3600,id_token:idt()})}; });
  U.odAuth._test.setPending('verifier-1','state-1');
  await assert.rejects(()=>U.odAuth._test.completeManual('http://localhost/ultima-auth?code=c1&state=wrong'),e=>e.kind==='state-mismatch'&&/STATE-MISMATCH/.test(e.message));
  await U.odAuth._test.completeManual('http://localhost/ultima-auth?code=c1&state=state-1');
  assert.equal(body.get('grant_type'),'authorization_code');
  assert.equal(body.get('redirect_uri'),'http://localhost/ultima-auth');
  assert.equal(body.get('code_verifier'),'verifier-1');
  assert.equal(U.odAuth.signedIn(),true);
  assert.equal(U.odAuth.identity().email,'h@example.test');
  assert.equal(U.odAuth.renewalEstimate(),null,'file refresh token is not on SPA 24h clock');
  await U.odAuth.logout();
  assert.equal(U.odAuth.signedIn(),false);
  assert.equal(ls.getItem('ultima.od.token'),null);
});
test('file auth: pending paste state survives reload, expires when stale, clears on complete', async () => {
  const shared = new Map();
  const ss = { getItem:k=>shared.has(k)?shared.get(k):null, setItem:(k,v)=>shared.set(k,String(v)), removeItem:k=>shared.delete(k) };
  const mk = fetchImpl => {
    const Ultima = {}; const store = new Map();
    const ls = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k) };
    const ctx = { window:{Ultima,__ULTIMA_SINGLE_FILE__:true}, localStorage:ss, sessionStorage:ss,
      location:{protocol:'file:',origin:'null',pathname:'/C:/Ultima.html',search:''}, history:{replaceState(){}},
      crypto:webcrypto, TextEncoder, URLSearchParams, URL, atob, btoa, fetch:fetchImpl, console };
    ctx.window.crypto = webcrypto;
    runInNewContext(script('onedrive-auth'), ctx);
    return Ultima;
  };
  const U1 = mk(async()=>{throw new Error('no')});
  U1.odAuth._test.setPending('verifier-2','state-2','https://login.example.test/auth?x=1');
  assert.ok(ss.getItem(U1.odAuth._test.pendingKey), 'pending persisted to browser storage');
  /* Reload: fresh script context, same sessionStorage. */
  const U2 = mk(async()=>({ok:true,json:async()=>({access_token:'acc',refresh_token:'ref',expires_in:3600,id_token:idt()})}));
  const restored = U2.odAuth._test.loadPending();
  assert.equal(restored.verifier,'verifier-2');
  assert.equal(restored.state,'state-2');
  await U2.odAuth._test.completeManual('http://localhost/ultima-auth?code=c2&state=state-2');
  assert.equal(ss.getItem(U2.odAuth._test.pendingKey),null,'pending cleared after complete');
  /* Stale pending is dropped, not offered. */
  const stale = {verifier:'v',state:'s',url:'https://login.example.test/',at:Date.now()-U2.odAuth._test.PENDING_TTL-1};
  ss.setItem(U2.odAuth._test.pendingKey, J(stale));
  const U3 = mk(async()=>{throw new Error('no')});
  assert.equal(U3.odAuth._test.loadPending(),null);
  assert.equal(ss.getItem(U3.odAuth._test.pendingKey),null);
});
test('file auth: Settings paste API completes same pending attempt; no-pending paste is Arabic and harmless', async () => {
  const {U}=make(async()=>({ok:true,json:async()=>({access_token:'acc',refresh_token:'ref',expires_in:3600,id_token:idt()})}));
  assert.equal(U.odAuth.manualMode(),true);
  assert.equal(U.odAuth.hasPendingManual(),false);
  await assert.rejects(()=>U.odAuth.completeManualPaste('http://localhost/ultima-auth?code=x&state=y'),
    e=>e.kind==='no-pending' && /Connect/.test(e.message));
  assert.equal(U.odAuth.signedIn(),false,'no-pending paste signs nobody in');
  U.odAuth._test.setPending('verifier-3','state-3');
  assert.equal(U.odAuth.hasPendingManual(),true);
  await U.odAuth.completeManualPaste('http://localhost/ultima-auth?code=c3&state=state-3');
  assert.equal(U.odAuth.signedIn(),true);
  assert.equal(U.odAuth.hasPendingManual(),false);
});

test('local auth: content:// (Android Files/WhatsApp) is manual mode too, hosted https is not', () => {
  const noFetch = async()=>{throw new Error('no')};
  assert.equal(make(noFetch,'content:').U.odAuth.manualMode(),true,'content:// shows Settings paste box');
  assert.equal(make(noFetch,'file:').U.odAuth.manualMode(),true);
  assert.equal(make(noFetch,'https:').U.odAuth.manualMode(),false,'hosted web keeps SPA redirect');
  assert.equal(make(noFetch,'http:').U.odAuth.manualMode(),false);
});

test('file auth: precise Arabic diagnostics per failure stage, code never resent', async () => {
  const msErr = (oauth,aad) => async()=>({ok:false,status:400,json:async()=>({error:oauth,error_description:aad+': detail with ids'})});
  const cases = [
    ['invalid_grant','AADSTS54005','code-used'],
    ['invalid_grant','AADSTS50148','verifier-mismatch'],
    ['invalid_grant','AADSTS70008','code-expired'],
    ['invalid_request','AADSTS7000218','ms-config'],
  ];
  for (const [oauth,aad,kind] of cases) {
    const {U}=make(msErr(oauth,aad));
    U.odAuth._test.setPending('verifier-x','state-x');
    await assert.rejects(()=>U.odAuth._test.completeManual('code=CODE1&state=state-x'),
      e=>e.kind===kind && e.message.includes(aad) && !/detail with ids/.test(e.message), aad);
    /* Same code again: precise local answer, no second network call. */
    await assert.rejects(()=>U.odAuth._test.completeManual('code=CODE1&state=state-x'),
      e=>e.kind==='code-used' && /CODE-USED/.test(e.message), aad+' reuse');
    assert.ok(U.odAuth.hasPendingManual(),'attempt survives so a fresh code can be pasted');
  }
  const {U}=make(async()=>{throw new Error('no network call expected')});
  U.odAuth._test.setPending('verifier-y','state-y');
  await assert.rejects(()=>U.odAuth._test.completeManual(''),e=>e.kind==='paste-empty');
  await assert.rejects(()=>U.odAuth._test.completeManual('O5*z62c71OoFd!Y21AmGFOM*mTkbjrkhjbLnV6KIqnNP&state=state-y'),e=>e.kind==='paste-truncated'&&/PASTE-TRUNCATED/.test(e.message));
  await assert.rejects(()=>U.odAuth._test.completeManual('http://localhost/ultima-auth?error=access_denied'),e=>e.kind==='ms-denied');
});

test('file auth: pending attempt lives in localStorage, survives session loss', async () => {
  const local = new Map(), session = new Map();
  const wrap = m => ({ getItem:k=>m.has(k)?m.get(k):null, setItem:(k,v)=>m.set(k,String(v)), removeItem:k=>m.delete(k) });
  const mk = () => {
    const Ultima = {};
    const ctx = { window:{Ultima,__ULTIMA_SINGLE_FILE__:true}, localStorage:wrap(local), sessionStorage:wrap(session),
      location:{protocol:'content:',origin:'null',pathname:'/file/1',search:''}, history:{replaceState(){}},
      crypto:webcrypto, TextEncoder, URLSearchParams, URL, atob, btoa,
      fetch:async()=>({ok:true,json:async()=>({access_token:'acc',refresh_token:'ref',expires_in:3600,id_token:idt()})}), console };
    ctx.window.crypto = webcrypto;
    runInNewContext(script('onedrive-auth'), ctx);
    return Ultima;
  };
  const U1 = mk();
  U1.odAuth._test.setPending('verifier-ls','state-ls','https://login.example.test/auth');
  assert.ok(local.has(U1.odAuth._test.pendingKey),'pending in localStorage');
  session.clear(); /* Android drops the content:// tab session */
  const U2 = mk();
  assert.equal(U2.odAuth._test.loadPending().state,'state-ls');
  assert.equal(U2.odAuth.pendingManualUrl(),'https://login.example.test/auth');
  await U2.odAuth.completeManualPaste('localhost/ultima-auth?code=cl&state=state-ls');
  assert.equal(U2.odAuth.signedIn(),true);
  assert.equal(local.has(U2.odAuth._test.pendingKey),false,'pending cleared from localStorage');
});

/* ---- reopen sync: fast-forward stale-but-clean, conflict only when truly dirty ---- */
function makeSync({ records = [], meta = {}, cloud = {}, singleFile = null } = {}) {
  const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  const files = new Map(records.map(r => [r.key, clone(r)]));
  const metas = new Map(Object.entries(meta).map(([k, v]) => [k, clone(v)]));
  const calls = { upload: [], download: [] };
  const R = { id: 'od', name: 'OneDrive',
    auth: { signedIn: () => true, identity: () => ({ id: 'tid:oid', email: 'h@example.test' }),
      account: () => ({ id: 'tid:oid', email: 'h@example.test' }) },
    api: {
      list: async () => ({ full: true, cursor: 'c2', entries: Object.entries(cloud).map(([p, c]) =>
        ({ path: p, tag: 'file', rev: c.rev, modified: '2026-12-17T00:00:00Z' })) }),
      download: async p => { calls.download.push(p); return { text: cloud[p].text, rev: cloud[p].rev, modified: '2026-12-17T00:00:00Z' }; },
      upload: async (path, text, rev) => { calls.upload.push({ path, text, rev }); return { rev: 'up-' + path, modified: '2026-12-17T00:00:00Z' }; },
      remove: async () => {}, meta: async p => cloud[p] ? { rev: cloud[p].rev, modified: '2026-12-17T00:00:00Z' } : null
    } };
  const Ultima = {
    store: {
      get: async p => clone(files.get(p.toLowerCase())),
      list: async prefix => [...files.values()].filter(r => r.key.startsWith((prefix || '').toLowerCase())).map(clone),
      mutateFile: async (path, update) => {
        const key = path.toLowerCase();
        const next = update(clone(files.get(key)));
        if (next === null) files.delete(key);
        else if (next !== undefined) { next.key = key; files.set(key, clone(next)); }
        return next;
      },
      dirty: async () => [...files.values()].filter(r => r.dirty).map(clone),
      counts: async () => { const d = [...files.values()].filter(r => r.dirty);
        return { waiting: d.length, conflicts: d.filter(r => r.conflict).length }; },
      getMeta: async k => clone(metas.get(k)), setMeta: async (k, v) => { metas.set(k, clone(v)); },
      queueAll: async () => [], addQueue: async () => {}
    },
    session: { active: () => [R], get: id => id === 'od' ? R : null, signedIn: () => true, changing: false },
    modal: { isOpen: () => false, ask: async () => 'later' },
    format: { assertWritable() {} }
  };
  if (singleFile) Ultima.singleFile = singleFile(files);
  const ctx = { window: { Ultima }, navigator: {}, console, TextEncoder, TextDecoder, atob, btoa,
    document: { activeElement: null, addEventListener() {} }, setTimeout, clearTimeout };
  for (const name of ['guard', 'sync']) runInNewContext(script(name), ctx);
  return { U: Ultima, files, calls };
}
const srec = (path, content, extra = {}) => ({ key: path.toLowerCase(), path, content,
  revs: {}, sv: {}, v: 1, dirty: true, deleted: false, conflict: null, pulled: null, ...extra });

test('reopen: stale local copy unchanged since last sync fast-forwards silently, no conflict', async () => {
  const { U, files } = makeSync({
    records: [srec('/nodes/a.json', '{"v":1,"id":"a","title":"Old"}',
      { revs: { od: 'rev-old' }, sv: { od: 3 }, v: 3, dirty: false })],
    meta: { active: 'od', 'account.od': { id: 'tid:oid', email: 'h@example.test' } },
    cloud: { '/nodes/a.json': { text: '{"v":1,"id":"a","title":"New from phone"}', rev: 'rev-new' } }
  });
  await U.sync.run();
  const a = files.get('/nodes/a.json');
  assert.match(a.content, /New from phone/, 'latest landed without asking');
  assert.equal(a.conflict, null, 'no replace/conflict dialog for a clean stale copy');
  assert.equal(a.dirty, false);
  assert.equal(a.revs.od, 'rev-new');
});

test('reopen: locally edited since last sync + cloud changed is a true conflict', async () => {
  const { U, files, calls } = makeSync({
    records: [srec('/nodes/a.json', '{"v":1,"id":"a","title":"Edited here offline"}',
      { revs: { od: 'rev-old' }, sv: { od: 3 }, v: 4, dirty: true })],
    meta: { active: 'od', 'account.od': { id: 'tid:oid', email: 'h@example.test' } },
    cloud: { '/nodes/a.json': { text: '{"v":1,"id":"a","title":"Edited on phone"}', rev: 'rev-new' } }
  });
  await U.sync.run();
  const a = files.get('/nodes/a.json');
  assert.match(a.content, /Edited here offline/, 'local edit not overwritten');
  assert.ok(a.conflict && a.conflict.od, 'conflict dialog still appears');
  assert.equal(calls.upload.length, 0, 'conflicted file not pushed over cloud');
});

test('reopen unsaved seed: untouched welcome files drop before pull, cloud copy wins silently', async () => {
  let dropped = 0;
  const { U, files } = makeSync({
    records: [srec('/home-tabs.json', '{"v":1,"tabs":[{"id":"nd","name":"Not defined"}]}')],
    cloud: { '/home-tabs.json': { text: '{"v":1,"tabs":[{"id":"work","name":"Work"}]}', rev: 'rev-tabs' } },
    singleFile: filesMap => ({ dropUntouchedSeed: () => { dropped++; filesMap.delete('/home-tabs.json'); return 1; } })
  });
  await U.sync.run();
  assert.equal(dropped, 1, 'seed dropped before pull on every linked cycle');
  const t = files.get('/home-tabs.json');
  assert.match(t.content, /Work/, 'real cloud tabs landed');
  assert.ok(!t.conflict, 'no replace decision for untouched seed');
});
