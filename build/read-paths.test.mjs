import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const json = value => new Response(JSON.stringify(value));
const graphRoot = 'https://graph.microsoft.com/v1.0/me/drive/special/approot';

function drive(fetch) {
  const Ultima = { odAuth: { token: async () => 'synthetic' } };
  runInNewContext(script('remotes'), { window: { Ultima }, setTimeout });
  runInNewContext(script('file-size-policy'), { window: { Ultima } });
  runInNewContext(script('onedrive'), { window: { Ultima }, URL, fetch });
  return Ultima.od;
}

test('OneDrive consumes all delta pages and uses the last event for each item', async () => {
  const seen = [];
  const api = drive(async url => {
    seen.push(url);
    if (url.endsWith('/delta')) return json({ value: [{ id: 'a', name: 'note.json', file: {}, eTag: 'one' }], '@odata.nextLink': graphRoot + '/delta?next=1' });
    return json({ value: [{ id: 'a', name: 'note.json', file: {}, eTag: 'two' }], '@odata.deltaLink': graphRoot + '/delta?done=1' });
  });
  const out = await api.list(null);
  assert.equal(seen.length, 2);
  assert.equal(out.entries.length, 1);
  assert.equal(out.entries[0].rev, 'two');
});

test('OneDrive falls back to a complete list when delta has no completion marker', async () => {
  const api = drive(async url => url.endsWith('/delta') ? json({ value: [{ id: 'ignored', name: 'partial.json', file: {} }] }) : json({ value: [{ name: 'complete.json', file: {}, eTag: 'new' }] }));
  const out = await api.list(null);
  assert.equal(out.entries.length, 1);
  assert.equal(out.entries[0].path, '/complete.json');
  assert.equal(out.full, true);
});

test('OneDrive refuses bytes whose revision changed during an ordinary read', async () => {
  const api = drive(async url => url.endsWith('/content') ? new Response('ordinary note') : json({ eTag: 'new' }));
  await assert.rejects(api.download('/note.json', { rev: 'old' }), e => e.kind === 'conflict');
});

test('tree keeps valid siblings and fields when one optional field is absent', async () => {
  const Ultima = { store: { list: async () => [
    { path: '/nodes/a.json', content: JSON.stringify({ id: 'a', fl: [null, { id: 'safe', type: 'text', value: 'kept' }] }) },
    { path: '/nodes/b.json', content: JSON.stringify({ id: 'b', title: 'Sibling' }) },
  ] } };
  runInNewContext(script('format'), { window: { Ultima } });
  runInNewContext(script('tree'), { window: { Ultima } });
  const tree = await Ultima.tree.load();
  assert.equal(tree.get('a').fl.length, 1);
  assert.equal(tree.get('a').fl[0].value, 'kept');
  assert.equal(tree.get('b').title, 'Sibling');
});

test('when switching recordings, only the newest completion gets a player', async () => {
  const pending = new Map(), revoked = [], players = [];
  class Audio {
    constructor(url) { this.url = url; players.push(this); }
    play() { return Promise.resolve(); }
    pause() {}
  }
  const Ultima = { audio: { url(id) { return new Promise(r => pending.set(id, r)); } } };
  runInNewContext(script('record'), { window: { Ultima, addEventListener() {} }, document: { addEventListener() {} }, URL: { revokeObjectURL: u => revoked.push(u) }, Audio });
  const hooks = { redraw() {} };
  Ultima.record.play({ id: 'old' }, hooks);
  Ultima.record.play({ id: 'new' }, hooks);
  pending.get('new')('blob:new');
  await Promise.resolve();
  pending.get('old')('blob:old');
  await Promise.resolve();
  assert.equal(Ultima.record.playing(), 'new');
  assert.deepEqual(revoked, ['blob:old']);
  assert.equal(players.length, 1);
});

test('a failed OneDrive listing page is not treated as an authoritative empty drive', async () => {
  const api = drive(async url => {
    if (url.endsWith('/delta')) return json({ value: [] });
    if (url.includes('/children?')) return json({ value: [], '@odata.nextLink': graphRoot + '/next' });
    return new Response(null, { status: 404 });
  });
  await assert.rejects(api.list(null), e => e.kind === 'notfound');
});

test('late parents and old recording metadata can be read without rewriting the file', async () => {
  for (const parentFirst of [false, true]) {
    const files = new Map(), parent = '/nodes/parent.json', child = '/nodes/child.json';
    const put = (path, fields) => files.set(path, { path, content: JSON.stringify(fields) });
    if (parentFirst) put(parent, { v: 1, id: 'parent', title: 'Parent' });
    const audio = { dur: 4, tx: 'old', hide: true, extra: 'keep' };
    put(child, { v: 1, id: 'child', parent: 'parent', title: 'Child', a: audio });
    const U = { store: { list: async () => [...files.values()].map(r => ({ ...r })) } };
    for (const name of ['format', 'tree']) runInNewContext(script(name), { window: { Ultima: U } });
    let view = await U.tree.load();
    assert.equal(view.get('child').parent, parentFirst ? 'parent' : null);
    assert.deepEqual(JSON.parse(files.get(child).content).a, audio);
    if (!parentFirst) put(parent, { v: 1, id: 'parent', title: 'Parent arrived later' });
    const revised = { ...JSON.parse(files.get(child).content), title: 'Newer title', future: ['keep'] };
    put(child, revised);
    view = await U.tree.load();
    const n = view.children('parent')[0];
    assert.equal(n.title, 'Newer title');
    assert.deepEqual(JSON.parse(JSON.stringify(n.a)), { dur: 4, extra: 'keep' });
    assert.deepEqual(JSON.parse(files.get(child).content), revised, 'reading preserves all saved metadata');
  }
});

test('Dropbox preserves ordering across pages and refuses a truncated continuation', async () => {
  const requested = [];
  const Ultima = { dbxAuth: { token: async () => 'synthetic' } };
  const same = '/nodes/note.json', recreated = '/nodes/again.json';
  let failNext = true;
  runInNewContext(script('remotes'), { window: { Ultima }, setTimeout });
  runInNewContext(script('dropbox'), { window: { Ultima }, URL, fetch: async (_url, opts) => {
    const { cursor } = JSON.parse(opts.body); requested.push(cursor);
    if (cursor === 'start') return json({ cursor: 'next', has_more: true, entries: [
      { '.tag': 'file', path_lower: same, rev: 'new' }, { '.tag': 'deleted', path_lower: recreated }
    ] });
    if (failNext) return new Response('temporary', { status: 500 });
    return json({ cursor: 'done', has_more: false, entries: [
      { '.tag': 'deleted', path_lower: same }, { '.tag': 'file', path_lower: recreated, rev: 'reborn' }
    ] });
  } });
  await assert.rejects(Ultima.dbx.list('start'), /Dropbox error 500/);
  failNext = false;
  const out = await Ultima.dbx.list('start');
  assert.deepEqual(requested, ['start', 'next', 'start', 'next']);
  assert.equal(out.cursor, 'done');
  assert.deepEqual(Array.from(out.entries, e => [e.tag, e.path]), [['file', same], ['deleted', recreated], ['deleted', same], ['file', recreated]]);
});
