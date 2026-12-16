import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const clone = v => v === undefined ? undefined : structuredClone(v);
const J = o => JSON.stringify(o);

/* ---- OneDrive auth in Android bridge mode ---- */
function makeOdAuth(bridge) {
  const Ultima = {};
  const store = new Map();
  const ls = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
  const ctx = {
    window: { Ultima, UltimaAndroid: bridge },
    localStorage: ls, sessionStorage: ls,
    location: { origin: 'file://', pathname: '/android_asset/Ultima.html', search: '' },
    history: { replaceState() {} },
    crypto: webcrypto, TextEncoder, URLSearchParams, URL, atob, btoa,
    fetch: async () => { throw new Error('no network in test'); },
    console
  };
  ctx.window.crypto = webcrypto;
  runInNewContext(script('onedrive-auth'), ctx);
  return { U: Ultima, ls, ctx };
}

test('android odAuth: login builds PKCE authorize URL with msauth redirect, tokens stay native', async () => {
  let loginArgs = null, signedIn = false;
  const bridge = {
    odLogin: (url, verifier, state, redirect) => { loginArgs = { url, verifier, state, redirect }; },
    odSignedIn: () => signedIn,
    odAccount: () => signedIn ? J({ id: 'tid:oid', name: 'H', email: 'h@example.test' }) : '',
    odAccessToken: force => force ? 'fresh-access' : 'access-1',
    odLogout: () => { signedIn = false; }
  };
  const { U, ls, ctx } = makeOdAuth(bridge);
  assert.equal(U.odAuth.signedIn(), false);
  const pending = U.odAuth.login();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(loginArgs, 'native login started');
  const u = new URL(loginArgs.url);
  assert.equal(u.origin + u.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(u.searchParams.get('code_challenge').length >= 40);
  assert.equal(u.searchParams.get('state'), loginArgs.state);
  assert.equal(u.searchParams.get('redirect_uri'),
    'msauth://com.hshabaka.ultima/%2FEUaIqnsj2Q%2FHh7aXytMRAW7qj0%3D');
  assert.match(u.searchParams.get('scope'), /Files\.ReadWrite\.AppFolder/);
  assert.match(u.searchParams.get('scope'), /offline_access/);
  /* verifier goes to the native side only, never to web storage */
  assert.equal(ls.getItem('ultima.od.pkce'), null);
  assert.equal(ls.getItem('ultima.od.token'), null);
  signedIn = true;
  ctx.window.__ultimaOdAuthDone(true, '');
  await pending;
  assert.equal(U.odAuth.signedIn(), true);
  assert.deepEqual(clone(U.odAuth.identity()), { id: 'tid:oid', email: 'h@example.test', name: 'H' });
  assert.equal(await U.odAuth.token(false), 'access-1');
  assert.equal(await U.odAuth.token(true), 'fresh-access');
  assert.equal(U.odAuth.renewalEstimate(), null);
  await U.odAuth.logout();
  assert.equal(U.odAuth.signedIn(), false);
});

test('android odAuth: redirect parsing accepts only our msauth return', () => {
  const { U } = makeOdAuth({ odLogin() {}, odSignedIn: () => false, odAccount: () => '', odAccessToken: () => '', odLogout() {} });
  const parse = U.odAuth._test.parseRedirect;
  assert.deepEqual(clone(parse('msauth://com.hshabaka.ultima/%2FEUaIqnsj2Q%2FHh7aXytMRAW7qj0%3D?code=abc&state=xyz')),
    { code: 'abc', state: 'xyz' });
  assert.deepEqual(clone(parse('msauth://com.hshabaka.ultima/x?error=access_denied')), { error: 'access_denied' });
  assert.equal(parse('https://evil.example/?code=abc'), null);
  assert.equal(parse('msauth://com.other.app/x?code=abc'), null);
  assert.equal(parse('not a url'), null);
});

/* ---- single-file store: sync state preservation ---- */
function makeSingleFile(savedData) {
  const Ultima = { session: { signedIn: () => false, active: () => [] } };
  let saved = null;
  const bridge = {
    loadData: () => savedData ? J(savedData) : '',
    saveData: json => { saved = JSON.parse(json); return true; },
    odLogin() {}
  };
  const block = { textContent: J({ format: 2, app: 'ultima-single', files: [], meta: {}, queue: [] }) };
  const ctx = {
    window: { Ultima, __ULTIMA_SINGLE_FILE__: true, UltimaAndroid: bridge },
    document: {
      getElementById: id => id === 'ultima-single-data' ? block : null,
      addEventListener() {}
    },
    addEventListener() {}, console, setTimeout, clearTimeout
  };
  runInNewContext(script('singlefile'), ctx);
  return { U: Ultima, getSaved: () => saved };
}

test('single-file store preserves per-file sync state, tombstones and meta; tokens stripped', async () => {
  const data = {
    format: 2, app: 'ultima-single', savedAt: null,
    files: [
      { path: '/nodes/a.json', content: '{"v":1,"id":"a"}',
        state: { revs: { od: 'rev-a' }, sv: { od: 3 }, v: 3, dirty: false, deleted: false, conflict: null, pulled: '2026-12-16T00:00:00Z' } },
      { path: '/nodes/b.json', content: '{"v":1,"id":"b"}',
        state: { revs: { od: 'rev-b' }, sv: { od: 1 }, v: 2, dirty: true, deleted: false,
          conflict: { od: { rev: 'rev-b2', modified: '2026-12-16T01:00:00Z' } }, pulled: null } },
      { path: '/nodes/c.json', content: '{"v":1,"id":"c"}',
        state: { revs: { od: 'rev-c' }, sv: { od: 1 }, v: 2, dirty: true, deleted: true, conflict: null, pulled: null } }
    ],
    meta: { 'cursor.od': 'delta-link', 'account.od': { id: 'tid:oid' }, 'ultima.od.token': 'SECRET' },
    queue: []
  };
  const { U } = makeSingleFile(data);
  const a = await U.store.get('/nodes/a.json');
  assert.equal(a.revs.od, 'rev-a');
  assert.equal(a.sv.od, 3);
  assert.deepEqual(clone(await U.store.counts()), { waiting: 2, conflicts: 1 });
  assert.equal((await U.store.dirty()).length, 2);
  await U.store.setMeta('sig.od', 'sig-1');
  const out = U.singleFile.serializeData();
  assert.equal(out.format, 2);
  const byPath = Object.fromEntries(out.files.map(f => [f.path, f]));
  assert.equal(byPath['/nodes/b.json'].state.conflict.od.rev, 'rev-b2');
  assert.equal(byPath['/nodes/c.json'].state.deleted, true, 'tombstone kept for sync');
  assert.equal(out.meta['cursor.od'], 'delta-link');
  assert.equal(out.meta['sig.od'], 'sig-1', 'meta changes persist');
  assert.ok(!J(out).includes('SECRET'), 'token-like meta never enters the data block');
  /* reopen: state survives the round trip */
  const again = makeSingleFile(out);
  assert.equal((await again.U.store.get('/nodes/a.json')).revs.od, 'rev-a');
  assert.deepEqual(clone(await again.U.store.counts()), { waiting: 2, conflicts: 1 });
});

test('dropUntouchedSeed removes only untouched welcome files', async () => {
  const { U } = makeSingleFile(null);   /* empty -> seeded */
  const before = (await U.store.list('')).length;
  assert.ok(before >= 5);
  /* user adds their own note; seed stays untouched */
  await U.store.put({ path: '/nodes/mine.json', content: '{"v":1,"id":"mine","title":"Mine"}',
    revs: {}, sv: {}, v: 1, dirty: true, deleted: false, conflict: null });
  const removed = U.singleFile.dropUntouchedSeed();
  assert.equal(removed, before);
  const left = await U.store.list('');
  assert.deepEqual(clone(left.map(r => r.path)), ['/nodes/mine.json']);
});

/* ---- initial merge + conflict against a mocked Graph remote ---- */
function makeSync({ records = [], meta = {}, api = {} } = {}) {
  const files = new Map(records.map(r => [r.key, clone(r)]));
  const metas = new Map(Object.entries(meta).map(([k, v]) => [k, clone(v)]));
  const calls = { upload: [], remove: [], download: [] };
  const R = {
    id: 'od', name: 'OneDrive',
    auth: { signedIn: () => true, identity: () => ({ id: 'tid:oid', email: 'h@example.test', name: 'H' }),
      account: () => ({ id: 'tid:oid', email: 'h@example.test', name: 'H' }) },
    api: {
      list: async cursor => api.list(cursor),
      download: async path => { calls.download.push(path); return api.download(path); },
      upload: async (path, text, rev) => { calls.upload.push({ path, text, rev }); return { rev: 'up-' + path, modified: '2026-12-16T02:00:00Z' }; },
      remove: async path => { calls.remove.push(path); },
      meta: async path => api.meta ? api.meta(path) : null
    }
  };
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
      counts: async () => {
        const d = [...files.values()].filter(r => r.dirty);
        return { waiting: d.length, conflicts: d.filter(r => r.conflict).length };
      },
      getMeta: async k => clone(metas.get(k)),
      setMeta: async (k, v) => { metas.set(k, clone(v)); },
      queueAll: async () => [], addQueue: async () => {}
    },
    session: { active: () => [R], get: id => id === 'od' ? R : null, signedIn: () => true, changing: false },
    modal: { isOpen: () => false, ask: async () => 'later' },
    format: { assertWritable() {} }
  };
  const ctx = { window: { Ultima }, navigator: {}, console, TextEncoder, TextDecoder, atob, btoa,
    document: { activeElement: null, addEventListener() {} }, setTimeout, clearTimeout };
  for (const name of ['guard', 'sync']) runInNewContext(script(name), ctx);
  return { U: Ultima, files, metas, calls };
}
const rec = (path, content, extra = {}) => ({
  key: path.toLowerCase(), path, content, revs: {}, sv: {}, v: 1,
  dirty: true, deleted: false, conflict: null, pulled: null, ...extra
});

test('first sync: cloud downloads, local-only uploads, nothing wiped', async () => {
  const cloud = { '/nodes/cloud.json': '{"v":1,"id":"cloud","title":"From web"}',
                  '/home-tabs.json': '{"v":1,"tabs":[]}' };
  const { U, files, calls } = makeSync({
    records: [rec('/nodes/mine.json', '{"v":1,"id":"mine","title":"From phone"}')],
    api: {
      list: async () => ({ full: true, cursor: 'c1', entries: Object.keys(cloud).map(p =>
        ({ path: p, tag: 'file', rev: 'rev-' + p, modified: '2026-12-16T00:00:00Z' })) }),
      download: async p => ({ text: cloud[p], rev: 'rev-' + p, modified: '2026-12-16T00:00:00Z' })
    }
  });
  await U.sync.run();
  assert.equal(files.get('/nodes/cloud.json').content, cloud['/nodes/cloud.json']);
  assert.equal(files.get('/nodes/cloud.json').dirty, false);
  assert.deepEqual(calls.upload.map(u => u.path), ['/nodes/mine.json']);
  assert.equal(files.get('/nodes/mine.json').dirty, false);
  assert.equal(U.sync.status.phase, 'idle');
});

test('first sync: same file edited both sides becomes a user choice, not an overwrite', async () => {
  const { U, files, calls } = makeSync({
    records: [rec('/nodes/x.json', '{"v":1,"id":"x","title":"Phone version"}')],
    api: {
      list: async () => ({ full: true, cursor: 'c1', entries: [
        { path: '/nodes/x.json', tag: 'file', rev: 'rev-x', modified: '2026-12-16T00:00:00Z' }] }),
      download: async () => ({ text: '{"v":1,"id":"x","title":"Web version"}', rev: 'rev-x', modified: '2026-12-16T00:00:00Z' }),
      meta: async () => ({ rev: 'rev-x', modified: '2026-12-16T00:00:00Z' })
    }
  });
  await U.sync.run();
  const x = files.get('/nodes/x.json');
  assert.match(x.content, /Phone version/, 'local copy not overwritten');
  assert.ok(x.conflict && x.conflict.od, 'conflict surfaced for user choice');
  assert.equal(calls.upload.length, 0, 'conflicted file is not pushed over the cloud copy');
});
