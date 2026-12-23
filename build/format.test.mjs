import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

/* Format specification tests (FORMAT.md): golden fixtures of every file type,
   parse -> encode -> parse round-trips with unknown keys preserved, legacy
   (pre-v) files migrating on edit, and the never-downgrade rule on every
   edit path and on import. */

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8').trim();
const fixtureJson = name => JSON.parse(fixture(name));
const clone = v => v === undefined ? undefined : structuredClone(v);
const J = o => JSON.stringify(o);

/* One app instance over a fake device store, wired as index.html wires it. */
function makeApp({ records = [], queue = [] } = {}) {
  const files = new Map(records.map(r => [r.key, clone(r)]));
  const waiting = queue.map((q, i) => ({ id: i + 1, ...clone(q) }));
  const metas = new Map();
  function keepAudio(items) {
    const copies = metas.get('imported.audio') || [];
    let added = 0, same = 0;
    for (const item of items) {
      if ([...copies, ...waiting].some(x => x.nid === item.nid && x.data === item.data)) same++;
      else { copies.push(clone(item)); added++; }
    }
    metas.set('imported.audio', copies);
    return { added, same };
  }
  const Ultima = {
    el: () => { throw new Error('no DOM in this test'); },
    store: {
      get: async path => clone(files.get(path.toLowerCase())),
      list: async prefix => [...files.values()].filter(r => r.key.startsWith((prefix || '').toLowerCase())).map(clone),
      mutateFile: async (path, update, _blockTagsPath, _addedMedia, _draft, linkedPath) => {
        const key = path.toLowerCase();
        const linked = Array.isArray(linkedPath) ? linkedPath.map(p => clone(files.get(p.toLowerCase()))) : linkedPath && clone(files.get(linkedPath.toLowerCase()));
        const next = update(clone(files.get(key)), null, linked);
        if (next === null) files.delete(key);
        else if (next !== undefined) { next.key = key; files.set(key, clone(next)); }
        return next;
      },
      commitImport: async update => {
        const out = update({ files: [...files.values()].map(clone), queue: clone(waiting) });
        for (const {path, record} of out.files) {
          const key = path.toLowerCase();
          if (record === null) files.delete(key);
          else files.set(key, { ...clone(record), key });
        }
        if (out.recovery) metas.set('replace.recovery', clone(out.recovery));
        const sound = keepAudio(out.audio);
        return { ...out.result, queueAdded: sound.added, queueSame: sound.same };
      },
      keepImportedAudio: async items => keepAudio(items),
      dirty: async () => [...files.values()].filter(r => r.dirty).map(clone),
      counts: async () => ({ waiting: 0, conflicts: 0 }),
      getMeta: async k => clone(metas.get(k)),
      setMeta: async (k, v) => { metas.set(k, clone(v)); },
      queueAll: async () => clone(waiting),
      addQueue: async item => { waiting.push({ id: waiting.length + 1, ...clone(item) }); }
    },
    session: { active: () => [], signedIn: () => true, changing: false },
    modal: { isOpen: () => false, ask: async () => 'cancel' }
  };
  const ctx = {
    window: { Ultima }, navigator: { locks: { request: async (_name, fn) => fn() } }, console, TextEncoder, TextDecoder, atob, btoa,
    crypto: webcrypto, document: { activeElement: null, addEventListener() {} },
    setTimeout: () => 0, clearTimeout: () => {}
  };
  for (const name of ['format', 'zip', 'guard', 'sync-presentation', 'sync', 'tree', 'fields', 'file-size-policy', 'cloud-ui', 'tags', 'backup', 'home-tabs-view']) {
    runInNewContext(script(name), ctx);
  }
  return { U: Ultima, files, waiting };
}

const rec = (path, content) => ({
  key: path.toLowerCase(), path, content, revs: { dbx: 'r1' }, sv: { dbx: 1 },
  v: 1, dirty: false, deleted: false, conflict: null
});
const stored = (app, path) => app.files.get(path.toLowerCase())?.content;

test('version: v semantics, legacy and unreadable read as 0', () => {
  const { U } = makeApp();
  assert.equal(U.format.FMT, 1);
  assert.equal(U.format.version('{"v":1}'), 1);
  assert.equal(U.format.version('{"v":2}'), 2);
  assert.equal(U.format.version('{}'), 0);
  assert.equal(U.format.version('not json{'), 0);
  assert.equal(U.format.version('[1]'), 0);
  assert.equal(U.format.version(null), 0);
  assert.equal(U.format.isNewer('{"v":2}'), true);
  assert.equal(U.format.isNewer('{"v":1}'), false);
  assert.equal(U.format.encode({ id: 'x' }), '{"v":1,"id":"x"}');
});

test('assertWritable: only a downgrade is refused', () => {
  const { U } = makeApp();
  const v1 = '{"v":1,"id":"a"}', v2 = '{"v":2,"id":"a"}', v3 = '{"v":3,"id":"a"}';
  U.format.assertWritable('/nodes/a.json', null, v1);          // create
  U.format.assertWritable('/nodes/a.json', v1, v1);            // ordinary edit
  U.format.assertWritable('/nodes/a.json', '{}', v1);          // legacy migrates
  U.format.assertWritable('/nodes/a.json', v1, null);          // ordinary delete
  U.format.assertWritable('/nodes/a.json', null, v2);          // import brings newer in verbatim
  U.format.assertWritable('/nodes/a.json', v1, v2);            // restore upgrades verbatim
  U.format.assertWritable('/nodes/a.json', v2, v2);            // same newer copy back
  U.format.assertWritable('/nodes/a.json', v2, v3);            // even newer verbatim
  for (const next of [v1, '{}', null]) {
    assert.throws(() => U.format.assertWritable('/nodes/a.json', v2, next),
      e => e.kind === 'format' && /newer Ultima \(format v2/.test(e.message) && /Nothing was changed/.test(e.message));
  }
  assert.throws(() => U.format.assertWritable('/nodes/a.json', v3, v2), e => e.kind === 'format');
});

test('fixtures round-trip: parse -> encode -> parse identical, unknown keys preserved', () => {
  const { U } = makeApp();

  const nodeText = fixture('node-v1.json');
  const node = U.tree.parse({ path: '/nodes/nodeaaa1.json', content: nodeText }).node;
  assert.equal(node.fmt, 1);
  assert.deepEqual(JSON.parse(U.tree.encode(node)), fixtureJson('node-v1.json'));
  const node2 = U.tree.parse({ path: '/nodes/nodeaaa1.json', content: U.tree.encode(node) }).node;
  assert.deepEqual(JSON.parse(U.tree.encode(node2)), fixtureJson('node-v1.json'));

  const def = U.tags.parseDef({ path: '/tags/tagaaa1.json', content: fixture('tag-v1.json') });
  assert.equal(def.fmt, 1);
  assert.deepEqual(JSON.parse(U.tags.encodeDef(def)), fixtureJson('tag-v1.json'));

  const data = U.tags.parseData({ path: '/tagdata/nodeaaa1.json', content: fixture('tagdata-v1.json') });
  assert.equal(data.fmt, 1);
  assert.deepEqual(JSON.parse(U.tags.encodeData(data)), fixtureJson('tagdata-v1.json'));

  const tabs = U.home.decode(fixture('home-tabs-v1.json'));
  assert.deepEqual(JSON.parse(U.home.encodeTabs(tabs)), fixtureJson('home-tabs-v1.json'));

  /* media and cloud links are written as plain objects through format.encode */
  for (const name of ['media-v1.json', 'cloud-link-v1.json']) {
    assert.deepEqual(JSON.parse(U.format.encode(fixtureJson(name))), fixtureJson(name), name);
  }

  const manifest = fixtureJson('export-manifest-v1.json');
  assert.equal(manifest.v, 1);
  assert.equal(manifest.format, 1);

  const webm = Buffer.from(readFileSync(new URL('./fixtures/record.webm.b64', import.meta.url), 'utf8'), 'base64');
  assert.deepEqual([...webm.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);   // EBML magic; audio is opaque bytes, no v
});

test('legacy fixtures load with v1 rules and migrate to v:1 on encode', () => {
  const { U } = makeApp();
  const node = U.tree.parse({ path: '/nodes/legacy1.json', content: fixture('node-legacy-v0.json') }).node;
  assert.equal(node.fmt, 0);
  assert.equal(node.t, '');                 // old 'rec' line is a plain line with a record
  assert.equal(node.plain, true);
  assert.deepEqual(clone(node.a), { dur: 5 });   // tx/hide stripped, never written back
  const encoded = JSON.parse(U.tree.encode(node));
  assert.equal(encoded.v, 1);
  assert.equal(encoded.plain, true);
  assert.ok(!('t' in encoded));

  const tabs = U.home.decode(fixture('home-tabs-legacy.json'));
  assert.equal(JSON.parse(U.home.encodeTabs(tabs)).v, 1);
});

test('every writer stamps v', async () => {
  const app = makeApp();
  const { U } = app;
  const node = await U.tree.create({ title: 'New page' });
  assert.equal(JSON.parse(stored(app, `/nodes/${node.id}.json`)).v, 1);

  const tag = await U.tags.create({ name: 'Task', task: true });
  assert.equal(JSON.parse(stored(app, `/tags/${tag.id}.json`)).v, 1);
  await U.tags.tag(node.id, tag.id);
  assert.equal(JSON.parse(stored(app, `/tagdata/${node.id}.json`)).v, 1);

  await U.home.editTabs(tabs => { tabs.push({ id: 'work', name: 'Work', icon: 'briefcase', tint: 'gray', order: 1 }); });
  assert.equal(JSON.parse(stored(app, '/home-tabs.json')).v, 1);

  const item = { provider: 'od', id: 'item-1', name: 'Report.pdf', rev: 'r1', size: 123 };
  await U.cloudUI.remember(item, 'Home');
  const links = [...app.files.values()].filter(r => r.path.startsWith('/cloud-links/'));
  assert.equal(links.length, 1);
  assert.equal(JSON.parse(links[0].content).v, 1);

  const built = U.backup.build('raw', await U.data.snapshot(), new Date(2026, 11, 12));
  assert.equal(built.manifest.v, 1);
  assert.equal(built.manifest.format, 1);
});

test('legacy cloud link gains v and keeps unknown keys when remembered again', async () => {
  const app = makeApp();
  const { U } = app;
  const item = { provider: 'od', id: 'item-1', name: 'Report.pdf', rev: 'r1', size: 123 };
  await U.cloudUI.remember(item, 'Home');                       // creates the record at its hashed path
  const path = [...app.files.values()].find(r => r.path.startsWith('/cloud-links/')).path;
  app.files.get(path.toLowerCase()).content = fixture('cloud-link-legacy.json');
  await U.cloudUI.remember(item, 'Home');
  const after = JSON.parse(stored(app, path));
  assert.equal(after.v, 1);
  assert.equal(after.futureKey, 'kept');
  assert.equal(after.place, 'Home');
});

test('never downgrade: newer files refuse every edit path and stay byte-identical', async () => {
  const newerNode = fixture('node-v2.json');
  const app = makeApp({ records: [
    rec('/nodes/future1.json', newerNode),
    rec('/tags/futuretag.json', J({ v: 2, id: 'futuretag', name: 'Future', color: '#34a46c', fields: [], views: [], order: 0, task: false, deleted: false })),
    rec('/tagdata/future1.json', J({ v: 2, id: 'future1', tags: ['futuretag'], values: { futuretag: {} } })),
    rec('/home-tabs.json', J({ v: 2, tabs: [{ id: 'nd', name: 'Not defined', icon: 'hash', tint: 'gray', order: 0 }] })),
    rec('/media/futuremedia.json', J({ v: 2, id: 'futuremedia', name: 'x.jpg', mime: 'image/jpeg', data: 'data:image/jpeg;base64,AQID' })),
    rec('/future/thing.json', J({ v: 9, hello: 1 }))
  ] });
  const { U } = app;
  const before = new Map([...app.files.values()].map(r => [r.path, r.content]));

  const refusals = [
    () => U.tree.patch('future1', { title: 'Edited here' }),
    () => U.tree.remove('future1'),
    () => U.data.save('/nodes/future1.json', J({ v: 1, id: 'future1', title: 'x' })),
    () => U.data.remove('/media/futuremedia.json'),
    () => U.data.remove('/future/thing.json'),
    () => U.tags.update('futuretag', { name: 'Renamed' }),
    () => U.tags.setValue('future1', 'futuretag', 'due', '2027-01-06'),
    () => U.tags.untag('future1', 'futuretag', {}, () => {}),
    () => U.home.editTabs(tabs => { tabs[0].name = 'Renamed'; })
  ];
  for (const attempt of refusals) {
    await assert.rejects(attempt(), e => e.kind === 'format' && /read-only/.test(e.message));
  }
  for (const [path, content] of before) assert.equal(stored(app, path), content, path + ' unchanged');

  /* readable, in place, and listed for Recovered */
  const tree = await U.tree.load();
  assert.equal(tree.get('future1').title, 'From a newer Ultima');
  assert.equal(tree.children(null).some(n => n.id === 'future1'), true);
  assert.deepEqual(clone(tree.recovered()), [{ id: 'future1', reason: 'newer-format', v: 2 }]);
  assert.deepEqual(clone(U.format.newerIn((await U.data.snapshot()).files)), [
    { path: '/future/thing.json', v: 9 },
    { path: '/home-tabs.json', v: 2 },
    { path: '/media/futuremedia.json', v: 2 },
    { path: '/nodes/future1.json', v: 2 },
    { path: '/tagdata/future1.json', v: 2 },
    { path: '/tags/futuretag.json', v: 2 }
  ]);
  assert.equal(await U.data.read('/nodes/future1.json'), newerNode);
});

test('older files still load and migrate on edit', async () => {
  const app = makeApp({ records: [
    rec('/nodes/legacy1.json', fixture('node-legacy-v0.json')),
    rec('/home-tabs.json', fixture('home-tabs-legacy.json'))
  ] });
  const { U } = app;
  await U.tree.patch('legacy1', { title: 'Renamed' });
  const node = JSON.parse(stored(app, '/nodes/legacy1.json'));
  assert.equal(node.v, 1);
  assert.equal(node.title, 'Renamed');
  await U.home.editTabs(tabs => { tabs[0].name = 'Inbox'; });
  const tabs = JSON.parse(stored(app, '/home-tabs.json'));
  assert.equal(tabs.v, 1);
  assert.equal(tabs.tabs[0].name, 'Inbox');
});

test('corrupt tagdata and home-tabs read as empty but refuse to be overwritten', async () => {
  const app = makeApp({ records: [
    rec('/tags/tag1.json', J({ v: 1, id: 'tag1', name: 'Task', color: '#34a46c', fields: [], views: [], order: 0, task: true, deleted: false })),
    rec('/tagdata/node1.json', 'not json{'),
    rec('/home-tabs.json', 'also not json{')
  ] });
  const { U } = app;
  assert.deepEqual(clone((await U.tags.dataOf('node1')).tags), []);
  await assert.rejects(U.tags.tag('node1', 'tag1'), /unreadable.*not overwritten/);
  await assert.rejects(U.home.editTabs(tabs => { tabs[0].name = 'X'; }), /unreadable.*not overwritten/);
  assert.equal(stored(app, '/tagdata/node1.json'), 'not json{');
  assert.equal(stored(app, '/home-tabs.json'), 'also not json{');
});

test('import: newer files restore verbatim and stay read-only; replace cannot downgrade', async () => {
  const newerNode = fixture('node-v2.json');
  const source = makeApp({ records: [rec('/nodes/future1.json', newerNode)] });
  const built = source.U.backup.build('raw', await source.U.data.snapshot(), new Date(2026, 11, 12));
  const imported = source.U.backup.parseImport(built.bytes);
  assert.ok(imported.warnings.some(w => /newer Ultima.*read-only/.test(w)));

  const dest = makeApp();
  const plan = dest.U.backup.planImport(imported, await dest.U.data.snapshot());
  assert.deepEqual(clone(plan.add), ['/nodes/future1.json']);
  assert.deepEqual(clone(plan.blocked), []);
  await dest.U.backup.applyImport(imported, 'merge', dest.U.data, plan);
  assert.equal(stored(dest, '/nodes/future1.json'), newerNode);
  await assert.rejects(dest.U.tree.patch('future1', { title: 'x' }), e => e.kind === 'format');

  /* an older export replacing that newer local file is blocked in the plan,
     and the data API refuses it even if applyImport is called directly */
  const older = makeApp({ records: [rec('/nodes/future1.json', J({ v: 1, id: 'future1', parent: null, title: 'Old', order: 0, deleted: false }))] });
  const olderBuilt = older.U.backup.build('raw', await older.U.data.snapshot(), new Date(2026, 11, 12));
  const olderImported = older.U.backup.parseImport(olderBuilt.bytes);
  const replacePlan = dest.U.backup.planImport(olderImported, await dest.U.data.snapshot());
  assert.deepEqual(clone(replacePlan.blocked), ['/nodes/future1.json']);
  await assert.rejects(dest.U.backup.applyImport(olderImported, 'replace', dest.U.data, replacePlan),
    e => e.kind === 'format');
  assert.equal(stored(dest, '/nodes/future1.json'), newerNode);

  /* a manifest from a newer export format is refused before anything is touched */
  const entries = source.U.zip.read(built.bytes).map(e => ({ name: e.name, data: e.data }));
  const man = JSON.parse(new TextDecoder().decode(entries.find(e => e.name === 'ultima-export.json').data));
  man.v = 99;
  entries.find(e => e.name === 'ultima-export.json').data = new TextEncoder().encode(J(man));
  assert.throws(() => source.U.backup.parseImport(source.U.zip.write(entries)), /newer Ultima \(format 99\)/);
});
