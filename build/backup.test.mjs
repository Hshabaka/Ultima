import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const clone = v => v === undefined ? undefined : structuredClone(v);
const dataUrl = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
const J = o => JSON.stringify(o);

/* One app instance (zip + guard + sync + backup) over a fake device store, the same
   wiring index.html uses, so the round-trip runs through the real data API. */
function makeApp({ records = [], queue = [], signedIn = true, testImportLimit, testZipLimit } = {}) {
  const files = new Map(records.map(r => [r.key, clone(r)]));
  const downloads = [];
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
      mutateFile: async (path, update) => {
        const key = path.toLowerCase();
        const next = update(clone(files.get(key)));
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
    session: { active: () => [], signedIn: () => signedIn, changing: false },
    modal: { isOpen: () => false, ask: async () => 'cancel' }
  };
  const ctx = {
    window: { Ultima }, navigator: { locks: { request: async (_name, fn) => fn() } }, console, TextEncoder, TextDecoder, atob, btoa,
    document: { activeElement: null, addEventListener() {} },
    setTimeout: () => 0, clearTimeout: () => {}
  };
  runInNewContext(script('file-size-policy'), ctx);
  if (testImportLimit !== undefined) Ultima.fileSizePolicy = { ...Ultima.fileSizePolicy, importPayloadBytes: testImportLimit };
  if (testZipLimit !== undefined) {
    ctx.Blob = Blob;
    let selected;
    ctx.URL = {
      createObjectURL: blob => { selected = blob; return 'blob:test-export'; },
      revokeObjectURL() {}
    };
    ctx.document.body = { appendChild() {} };
    ctx.document.createElement = tag => {
      assert.equal(tag, 'a');
      return { click() { downloads.push({ filename: this.download, blob: selected }); }, remove() {} };
    };
  }
  for (const name of ['zip', 'format', 'guard', 'sync-presentation', 'sync', 'backup']) {
    let source = script(name);
    if (name === 'zip' && testZipLimit !== undefined) {
      const limit = /\bvar MAX_ENTRIES = 0xffff;/;
      assert.match(source, limit);
      source = source.replace(limit, `var MAX_ENTRIES = ${testZipLimit};`);
    }
    if (name === 'backup') {
      const registration = '  U.backup = {';
      assert.ok(source.includes(registration));
      source = source.replace(registration, '  U.testUnpackSavedSnapshot = unpackSavedSnapshot;\n' + registration);
    }
    runInNewContext(source, ctx);
  }
  return { U: Ultima, files, waiting, downloads };
}

const rec = (path, content, extra = {}) => ({
  key: path.toLowerCase(), path, content, revs: { dbx: 'r1' }, sv: { dbx: 1 },
  v: 1, dirty: false, deleted: false, conflict: null, ...extra
});
const node = (id, extra = {}) => rec(`/nodes/${id}.json`,
  J({ v: 1, id, parent: null, title: id, order: 0, deleted: false, ...extra }));

function fixture() {
  const records = [
    rec('/home-tabs.json', J({ v: 1, tabs: [
      { id: 'nd', name: 'Not defined', icon: 'hash', tint: 'gray', order: 0 },
      { id: 'work', name: 'Work', icon: 'briefcase', tint: 'gray', order: 1 }] })),
    node('root1', { title: 'Work page', tab: 'work' }),
    node('task1', { parent: 'root1', title: 'Call Mahmoud', cb: 1, order: 0 }),
    node('done1', { parent: 'root1', title: 'Done thing', cb: 2, order: 1 }),
    node('head1', { parent: 'root1', title: 'Section', t: 'h', order: 2 }),
    node('link1', { parent: 'root1', title: 'Example', t: 'link', url: 'https://example.test/', order: 3 }),
    node('ref1', { parent: 'root1', title: '', t: 'ref', ref: 'task1', order: 4 }),
    node('img1', { parent: 'root1', title: 'photo.jpg', t: 'img', img: 'media1', order: 5 }),
    node('reccloud', { parent: 'root1', title: 'Cloud voice', a: { dur: 75 }, order: 6 }),
    node('recqueue', { parent: 'root1', title: 'Waiting voice', a: { dur: 12 }, order: 7 }),
    node('legacy1', { parent: 'root1', title: 'Legacy voice', a: { dur: 5 }, order: 8 }),
    node('del1', { title: 'Deleted page', deleted: true, dt: 1765000000000 }),
    node('del2', { parent: 'del1', title: 'Deleted child', deleted: true, dt: 1765000000000 }),
    node('orphan1', { parent: 'missing', title: 'Orphan page' }),
    rec('/nodes/bad1.json', 'not json{'),
    rec('/tags/tag1.json', J({ v: 1, id: 'tag1', name: 'Task', color: '#34a46c', task: true, order: 0, deleted: false,
      fields: [
        { id: 'due', name: 'Due', type: 'date' },
        { id: 'status', name: 'Status', type: 'options', options: [{ id: 'open', label: 'Open', color: '#34a46c' }] },
        { id: 'att', name: 'Attach', type: 'file' }],
      views: [{ id: 'v1', type: 'list', name: 'List', groupBy: null, filters: [] }] })),
    rec('/tagdata/task1.json', J({ v: 1, id: 'task1', tags: ['tag1'],
      values: { tag1: { due: '2027-01-06T09:00', 'due~r': 'at', 'due~p': 'year', status: 'open', att: 'att1' } } })),
    rec('/media/media1.json', J({ v: 1, id: 'media1', name: 'photo.jpg', mime: 'image/jpeg', data: dataUrl('image/jpeg', [1, 2, 3]) })),
    rec('/media/att1.json', J({ v: 1, id: 'att1', name: 'doc.pdf', mime: 'application/pdf', data: dataUrl('application/pdf', [4, 5]) })),
    rec('/cloud-links/od-abc.json', J({ item: { provider: 'od', id: 'x1', name: 'Report.pdf' }, place: 'Home' })),
    rec('/records/legacy1.webm', dataUrl('audio/webm', [7, 7, 7])),
    rec('/future/thing.json', J({ v: 9, hello: 1 })),
    node('gone1', { title: 'Pending delete' }, ),
  ];
  records[records.length - 1].deleted = true;      /* a deletion waiting to sync */
  const queue = [{ nid: 'recqueue', data: dataUrl('audio/webm', [9, 9]) }];
  return { records, queue };
}

const liveMap = files => Object.fromEntries(
  [...files.values()].filter(r => !r.deleted).map(r => [r.path, r.content]).sort());

test('zip: crc32 known value, unicode round-trip, foreign bytes refused', () => {
  const { U } = makeApp();
  assert.equal(U.zip.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const bytes = U.zip.write([{ name: 'a/é.md', data: new TextEncoder().encode('héllo') }], new Date(2026, 11, 12));
  const back = U.zip.read(bytes);
  assert.equal(back.length, 1);
  assert.equal(back[0].name, 'a/é.md');
  assert.equal(new TextDecoder().decode(back[0].data), 'héllo');
  assert.throws(() => U.zip.read(new TextEncoder().encode('not a zip at all, really')), /not a zip/);
  const evil = U.zip.write([{ name: '../evil.json', data: new Uint8Array([1]) }]);
  assert.throws(() => U.zip.read(evil), /unsafe file name/);
});

test('D02: preflight preserves full-export compatibility and reads only the manifest before oversized refusal', () => {
  const { U } = makeApp();
  const nodeFile = node('d02', { title: 'A normal test page' });
  const source = { files: [nodeFile], queue: [{ nid: 'd02', data: dataUrl('audio/webm', [1, 2, 3]) }] };
  const extra = { recordings: [{ id: 'd02-second', mime: 'audio/webm', bytes: new Uint8Array([7, 8, 9, 10]) }] };
  const pack = U.backup.build('full', source, new Date(2026, 11, 19), extra);
  const restorable = pack.manifest.raw.files[0].size + pack.manifest.raw.queue[0].size + pack.manifest.recordings[0].size;
  const all = Array.from(U.zip.inspect(pack.bytes).entries);
  assert.ok(all.some(e => e.name.startsWith('markdown/')));
  assert.ok(all.reduce((sum, e) => sum + e.size, 0) > restorable);
  for (const limit of [restorable - 1, restorable]) {
    const { U: A } = makeApp({ testImportLimit: limit });
    const inspect = A.zip.inspect, accessed = [];
    A.zip.inspect = input => {
      const archive = inspect(input), data = archive.data;
      archive.data = e => { accessed.push(e.name); return data(e); };
      return archive;
    };
    if (limit < restorable) {
      assert.throws(() => A.backup.parseImport(pack.bytes), /too large to import safely.*Nothing was imported/);
      assert.deepEqual(accessed, ['ultima-export.json']);
    } else {
      const got = A.backup.parseImport(pack.bytes);
      assert.equal(got.files[0].content, nodeFile.content);
      assert.deepEqual(Array.from(got.queue, q => q.nid), ['d02','d02-second']);
      assert.ok(accessed.some(e => e.startsWith('markdown/')), 'ignored Markdown still has its ZIP checksum checked');
    }
  }
});

test('raw backup: 65,534 and 65,535 archive entries round-trip; 65,536 cannot report a download', async () => {
  const { U } = makeApp({ signedIn: false });
  const files = Array.from({length: 65535}, (_, i) => node('limit-' + i));
  for (const count of [65534, 65535]) {
    const source = { files: files.slice(0, count - 1), queue: [] }; // one slot for manifest.json
    const built = U.backup.build('raw', source);
    const unpacked = U.backup.parseImport(built.bytes);
    assert.equal(unpacked.files.length, count - 1);
    assert.ok(unpacked.files.some(f => f.path === '/nodes/limit-65532.json'));
    assert.equal(U.zip.read(built.bytes).length, count);
  }
  const oversized = { files, queue: [] };
  assert.throws(() => U.backup.build('raw', oversized), /Too many files for one export zip/);
  U.data.snapshot = async () => oversized;
  const status = {};
  assert.equal(await U.backup.exportNow('raw', status), false);
  assert.match(status.textContent, /^Export failed: Too many files for one export zip/);
});

test('item 9: over a small ZIP entry cap, backup explains the refusal and never downloads a partial archive', async () => {
  const { U, downloads } = makeApp({ signedIn: false, testZipLimit: 3 });
  const files = ['alpha', 'bravo', 'charlie'].map(id => node(id));
  const status = {};
  U.data.snapshot = async () => ({ files, queue: [] }); // three files plus the manifest
  assert.equal(await U.backup.exportNow('raw', status), false);
  assert.equal(status.textContent, 'Export failed: Too many files for one export zip.');
  assert.equal(downloads.length, 0);

  U.data.snapshot = async () => ({ files: files.slice(0, 1), queue: [] });
  assert.equal(await U.backup.exportNow('raw', status), true);
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].filename, /^ultima-raw-.*\.zip$/);
  const archive = new Uint8Array(await downloads[0].blob.arrayBuffer());
  assert.equal(U.zip.read(archive).length, 2);
  assert.equal(U.backup.parseImport(archive).files[0].path, '/nodes/alpha.json');
});

test('item 11: ZIP and saved snapshot paths use the same case-insensitive identity', async () => {
  const device = node('example');
  const { U } = makeApp({ records: [device] });
  const current = await U.data.snapshot();
  const upper = '/Nodes/EXAMPLE.JSON';
  const record = { ...device, path: upper };
  const snapshot = files => J({ app: 'ultima', kind: 'snapshot', v: 1, files, queue: [] });
  const unpack = files => U.backup.parseImport(U.backup.build('raw', { files, queue: [] }).bytes);
  for (const parsed of [unpack([record]), U.testUnpackSavedSnapshot(snapshot({ [upper]: device.content }))]) {
    assert.equal(parsed.files[0].path, upper, 'do not rewrite the archive or display spelling');
    const plan = U.backup.planImport(parsed, current);
    assert.deepEqual([...plan.same], [upper]);
    assert.equal(plan.add.length, 0);
    assert.equal((await U.backup.applyImport(parsed, 'merge', U.data, plan)).same, 1);
  }
  assert.throws(() => unpack([record, device]), /twice.*Nothing was imported/);
  assert.throws(() => U.testUnpackSavedSnapshot(snapshot({ [upper]: device.content, [device.path]: device.content })), /twice.*Nothing was imported/);
});

test('item 11: invalid import paths are explained before writing a file', async () => {
  const { U, files } = makeApp();
  const good = node('valid');
  const bad = { ...good, path: 'nodes/missing-root.json' };
  const reason = /expected a path starting with \/.*Nothing was imported/;
  const zip = U.backup.build('raw', { files: [good, bad], queue: [] });
  assert.throws(() => U.backup.parseImport(zip.bytes), reason);
  assert.throws(() => U.testUnpackSavedSnapshot(J({ app: 'ultima', kind: 'snapshot', v: 1,
    files: { [good.path]: good.content, [bad.path]: bad.content }, queue: [] })), reason);
  await assert.rejects(U.data.mergeImport({ files: [good, bad], queue: [] }, new Set()), reason);
  assert.equal(files.size, 0);
});

test('restore round-trip: raw export restores library files and preserves audio separately', async () => {
  const fx = fixture();
  const a = makeApp(fx);
  const built = a.U.backup.build('raw', await a.U.data.snapshot(), new Date(2026, 11, 12, 21, 0));
  assert.match(built.filename, /^ultima-raw-\d{8}-\d{4}\.zip$/);
  assert.equal(built.manifest.counts.pendingDeletes, 1);

  const imported = a.U.backup.parseImport(built.bytes);
  assert.ok(imported.warnings.some(w => /not readable JSON/.test(w)), 'unreadable node is warned, not refused');

  const b = makeApp();                              /* wiped / new device, signed in */
  const plan = b.U.backup.planImport(imported, await b.U.data.snapshot());
  assert.equal(plan.add.length, imported.files.length);
  const report = await b.U.backup.applyImport(imported, 'merge', b.U.data, plan);
  assert.equal(report.added, imported.files.length);
  assert.equal(report.queueAdded, 2);
  const expected = liveMap(a.files); delete expected['/records/legacy1.webm'];
  assert.deepEqual(liveMap(b.files), expected, 'library files identical after restore');
  assert.deepEqual(b.waiting, [], 'no archive audio enters the upload queue');
  assert.deepEqual((await b.U.data.importedAudio()).map(q => q.nid).sort(), ['legacy1', 'recqueue']);
  assert.ok(![...b.files.keys()].includes('/nodes/gone1.json'), 'pending deletion stays deleted');

  /* importing the same export again is a no-op merge */
  const again = await b.U.backup.applyImport(imported, 'merge', b.U.data,
    b.U.backup.planImport(imported, await b.U.data.snapshot()));
  assert.equal(again.same, imported.files.length);
  assert.equal(again.queueSame, 2);
});

test('full export: one zip carries raw + markdown and imports from the raw half', async () => {
  const a = makeApp(fixture());
  const built = a.U.backup.build('full', await a.U.data.snapshot(), new Date(2026, 11, 12));
  const names = a.U.zip.read(built.bytes).map(e => e.name);
  assert.ok(names.includes('raw/files/nodes/task1.json'));
  assert.ok(names.includes('raw/queue/recqueue.webm'));
  assert.ok(names.includes('markdown/index.md'));
  const imported = a.U.backup.parseImport(built.bytes);
  const b = makeApp();
  await b.U.backup.applyImport(imported, 'merge', b.U.data, b.U.backup.planImport(imported, await b.U.data.snapshot()));
  const expected = liveMap(a.files); delete expected['/records/legacy1.webm'];
  assert.deepEqual(liveMap(b.files), expected);
});

test('markdown export: tree, checkboxes, tags, dates, media and recordings as files, cloud audio named not faked', async () => {
  const a = makeApp(fixture());
  const built = a.U.backup.build('markdown', await a.U.data.snapshot(), new Date(2026, 11, 12));
  const entries = Object.fromEntries(a.U.zip.read(built.bytes).map(e => [e.name, e.data]));
  const index = new TextDecoder().decode(entries['index.md']);
  assert.match(index, /## Work/);
  assert.match(index, /- Work page/);
  assert.match(index, / {2}- \[ \] Call Mahmoud/);
  assert.match(index, /- \[x\] Done thing/);
  assert.match(index, /#Task \(Due: 2027-01-06 09:00, reminder, repeats year; Status: Open; Attach: doc\.pdf\)/);
  assert.match(index, /\[Example\]\(https:\/\/example\.test\/\)/);
  assert.match(index, /!\[photo\.jpg\]\(media\/media1-photo\.jpg\)/);
  assert.deepEqual([...entries['media/media1-photo.jpg']], [1, 2, 3]);
  assert.deepEqual([...entries['media/att1-doc.pdf']], [4, 5]);
  assert.match(index, /\[recording 0:12\]\(records\/recqueue\.webm\)/);
  assert.deepEqual([...entries['records/recqueue.webm']], [9, 9]);
  assert.deepEqual([...entries['records/legacy1.webm']], [7, 7, 7]);
  assert.match(index, /recording 1:15 — audio is in your cloud at records\/reccloud\.webm, not in this export/);
  assert.ok(!('records/reccloud.webm' in entries), 'cloud-only audio is not fabricated');
  assert.match(index, /## Recovered \/ unplaced/);
  assert.match(index, /Orphan page/);
  assert.match(index, /unreadable file \/nodes\/bad1\.json/);
  assert.ok(!index.includes('- Deleted page'), 'deleted pages stay out of the main tree');
  const deleted = new TextDecoder().decode(entries['deleted.md']);
  assert.match(deleted, /Deleted page/);
  assert.match(deleted, /Deleted child/);
  const tags = new TextDecoder().decode(entries['tags.md']);
  assert.match(tags, /## Task \(task tag\)/);
  assert.match(tags, /- Due — date/);
  assert.throws(() => a.U.backup.parseImport(built.bytes), /readable Markdown export; it cannot be imported/);
});

test('import refuses foreign, corrupt and newer exports before touching anything', async () => {
  const a = makeApp(fixture());
  const built = a.U.backup.build('raw', await a.U.data.snapshot(), new Date(2026, 11, 12));

  const foreign = a.U.zip.write([{ name: 'hello.txt', data: new TextEncoder().encode('hi') }]);
  assert.throws(() => a.U.backup.parseImport(foreign), /not an Ultima export/);

  const corrupt = Uint8Array.from(built.bytes);
  const at = new TextDecoder().decode(corrupt).indexOf('Call Mahmoud');
  corrupt[at] ^= 1;
  assert.throws(() => a.U.backup.parseImport(corrupt), /checksum mismatch/);

  const entries = a.U.zip.read(built.bytes).map(e => ({ name: e.name, data: e.data }));
  const man = JSON.parse(new TextDecoder().decode(entries[0].data));
  man.format = 99;
  entries[0] = { name: entries[0].name, data: new TextEncoder().encode(JSON.stringify(man)) };
  assert.throws(() => a.U.backup.parseImport(a.U.zip.write(entries)), /newer Ultima \(format 99\)/);

  /* a manifest that lists a path Ultima must never restore */
  const man2 = JSON.parse(new TextDecoder().decode(a.U.zip.read(built.bytes)[0].data));
  man2.files.push({ path: '/cloud files/evil.json', entry: 'files/cloud files/evil.json', size: 2, crc32: '00000000' });
  const entries2 = a.U.zip.read(built.bytes).map(e => ({ name: e.name, data: e.data }));
  entries2[0] = { name: entries2[0].name, data: new TextEncoder().encode(JSON.stringify(man2)) };
  assert.throws(() => a.U.backup.parseImport(a.U.zip.write(entries2)), /will not restore/);
});

test('merge keeps different local files; replace overwrites and deletes local-only files', async () => {
  const a = makeApp(fixture());
  const imported = a.U.backup.parseImport(
    a.U.backup.build('raw', await a.U.data.snapshot(), new Date(2026, 11, 12)).bytes);

  const local = makeApp({ records: [
    node('task1', { parent: 'root1', title: 'Edited here since', cb: 1 }),
    node('only1', { title: 'Only on this device' })
  ] });
  let plan = local.U.backup.planImport(imported, await local.U.data.snapshot());
  assert.deepEqual([...plan.differ], ['/nodes/task1.json']);
  assert.deepEqual([...plan.localOnly], ['/nodes/only1.json']);
  let report = await local.U.backup.applyImport(imported, 'merge', local.U.data, plan);
  assert.equal(report.kept, 1);
  assert.match(local.files.get('/nodes/task1.json').content, /Edited here since/);
  assert.ok(local.files.has('/nodes/only1.json'), 'merge never deletes');

  plan = local.U.backup.planImport(imported, await local.U.data.snapshot());
  report = await local.U.backup.applyImport(imported, 'replace', local.U.data, plan);
  assert.equal(report.replaced, 1);
  assert.equal(report.removed, 1);
  assert.match(local.files.get('/nodes/task1.json').content, /Call Mahmoud/);
  const only = local.files.get('/nodes/only1.json');
  assert.ok(!only || only.deleted, 'replace deletes the local-only file (tombstone syncs the deletion)');
});

test('Merge keeps a reviewed tombstone even after it is acknowledged; Replace stays explicit', async () => {
  const sourceRecord = node('gone', { title: 'Old export' });
  const erased = { ...sourceRecord, deleted: true, dirty: true, revs: { od: 'old' } };
  const app = makeApp({ records: [erased] });
  const imported = { files: [{path: sourceRecord.path, content: sourceRecord.content}], queue: [] };
  const plan = app.U.backup.planImport(imported, await app.U.data.snapshot());
  assert.deepEqual([...plan.pendingDeletes], [sourceRecord.path]);
  assert.deepEqual([...plan.add], []);
  app.files.delete(sourceRecord.path); // provider confirms an already-reviewed pending deletion
  assert.equal((await app.U.backup.applyImport(imported, 'merge', app.U.data, plan)).pendingDelete, 1);
  assert.equal(app.files.has(sourceRecord.path), false);
  app.files.set(sourceRecord.path, erased);
  assert.equal(await app.U.data.restore(sourceRecord.path, sourceRecord.content, 'merge'), 'pendingDelete');
  assert.equal(app.files.get(sourceRecord.path).deleted, true);
  assert.equal((await app.U.backup.applyImport(imported, 'replace', app.U.data, plan)).added, 1);
  assert.equal(app.files.get(sourceRecord.path).deleted, false);
});

test('signed out: snapshot (read/export) works, restore (import/edit) refuses', async () => {
  const fx = fixture();
  const out = makeApp({ ...fx, signedIn: false });
  const snapshot = await out.U.data.snapshot();
  assert.ok(snapshot.files.length > 0);
  const built = out.U.backup.build('full', snapshot, new Date(2026, 11, 12));
  assert.ok(built.bytes.length > 0);
  await assert.rejects(() => out.U.data.restore('/nodes/task1.json', '{}', 'merge'), /Sign in before editing/);
  await assert.rejects(() => out.U.data.keepImportedAudio([{ nid: 'x', data: 'data:audio/webm;base64,AA==' }]), /Sign in before importing/);
});

test('auto snapshots: retention keeps newest five, exports never nest snapshots', async () => {
  const fx = fixture();
  const app = makeApp(fx);
  const paths = Array.from({ length: 8 }, (_, i) => `/backups/ultima-2026120${i + 1}-0900.json`);
  const rows = paths.map((path, i) => ({ path, content: J({ app: 'ultima', kind: 'snapshot', v: 1,
    created: new Date(Date.UTC(2026, 11, i + 1)).toISOString(), files: {}, queue: [] }) }));
  const choose = (cap, input = rows) => app.U.backup.pruneSnapshots(input, 5, cap, paths.at(-1));
  assert.deepEqual(Array.from(choose(Infinity), r => r.path), paths.slice(0, 3));
  const bytes = Buffer.byteLength(rows[0].content);
  assert.deepEqual(Array.from(choose(bytes * 2), r => r.path), paths.slice(0, -2));
  assert.equal(choose(bytes * 2, [{...rows[0], dirty:true, revs:{}}, ...rows.slice(1)])[0].path, paths[0]);
  assert.equal(choose(bytes * 2, [{...rows[0], content: rows[0].content.replace('"v":1', '"v":9')}, ...rows.slice(1)]), null);
  assert.equal(choose(bytes - 1), null, 'never delete the replacement or the final saved copy');
  assert.equal(choose(bytes * 2, [{...rows[0], content:'unknown'}, ...rows.slice(1)]), null);
  const unicode = 'abc é ø عربي 🎤 \uD800';
  assert.equal(app.U.backup.snapshotBytes(unicode), Buffer.byteLength(unicode));
  const name = await app.U.backup.snapshotNow(new Date(2026, 11, 12, 9, 30));
  assert.equal(name, '/backups/ultima-20261212-0930.json');
  const snap = JSON.parse(app.files.get(name.toLowerCase()).content);
  assert.equal(snap.kind, 'snapshot');
  assert.ok(snap.files['/nodes/task1.json'], 'snapshot holds live files');
  assert.ok(!Object.keys(snap.files).some(p => p.startsWith('/backups/')), 'no nested snapshots');
  assert.ok(!JSON.stringify(snap).includes('token'), 'no tokens in snapshot');
  const built = app.U.backup.build('raw', await app.U.data.snapshot(), new Date(2026, 11, 12));
  const imported = app.U.backup.parseImport(built.bytes);
  assert.ok(!imported.files.some(f => f.path.startsWith('/backups/')), 'export excludes snapshots');
});

test('export with fetched cloud recordings carries them under recordings/', async () => {
  const fx = fixture();
  const app = makeApp(fx);
  const built = app.U.backup.build('full', await app.U.data.snapshot(), new Date(2026, 11, 12),
    { recordings: [{ id: 'reccloud', bytes: new Uint8Array([1, 2, 3, 4]) }] });
  assert.deepEqual([...built.manifest.recordings.map(r => r.entry)], ['recordings/reccloud.webm']);
  const imported = app.U.backup.parseImport(built.bytes);
  assert.ok(imported.files.length > 0, 'full export still imports from its raw half');
});

test('recording manifest binds size and checksum; legacy ZIP integrity still accepted', () => {
  const { U } = makeApp();
  const pack = U.backup.build('raw', { files: [], queue: [] }, new Date(2026, 11, 18),
    { recordings: [{ id: 'demo', bytes: new Uint8Array([1, 2, 3]) }] });
  const detail = pack.manifest.recordings[0];
  assert.equal(detail.size, 3);
  assert.match(detail.crc32, /^[a-f0-9]{8}$/);
  const entries = U.zip.read(pack.bytes).map(({ name, data }) => ({ name, data }));
  const manifest = entries.find(e => e.name === 'ultima-export.json');
  const recording = entries.find(e => e.name === detail.entry);
  recording.data = new Uint8Array([9, 2, 3]); // new valid ZIP CRC, different audio from manifest
  assert.throws(() => U.backup.parseImport(U.zip.write(entries)), /corrupt or incomplete.*recording/);
  recording.data = new Uint8Array([1, 2]);
  assert.throws(() => U.backup.parseImport(U.zip.write(entries)), /corrupt or incomplete.*recording/);
  recording.data = new Uint8Array([1, 2, 3]);
  delete detail.size; delete detail.crc32;
  manifest.data = new TextEncoder().encode(J(pack.manifest));
  assert.equal(U.backup.parseImport(U.zip.write(entries)).queue.length, 1);
});

test('B17 step 1: reader accepts real m4a, export stays importable by published #310', () => {
  const { U } = makeApp();
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.from([1, 2, 3])]);
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 9, 9]);
  /* Simulated published-#310 reader (f028a7d js/backup.js parseImport): queue entries
     must end .webm, recordings entries must be exactly recordings/<id>.webm, raw file
     paths must be .json or /records/<id>.webm, and any entry the manifest does not
     list (outside markdown/ in a full export) rejects the whole archive. */
  function strict310(bytes) {
    const entries = U.zip.read(bytes), byName = Object.fromEntries(entries.map(e => [e.name, e]));
    const man = JSON.parse(new TextDecoder().decode(byName['ultima-export.json'].data));
    assert.equal(man.app, 'ultima'); assert.equal(man.format, 1);
    assert.ok(man.kind === 'raw' || man.kind === 'full', 'restorable kind');
    const raw = man.kind === 'full' ? man.raw : man, prefix = man.kind === 'full' ? 'raw/' : '';
    const used = new Set(['ultima-export.json']), queue = [];
    for (const f of raw.files) {
      if (!((/\.json$/i.test(f.path) && !/^\/cloud files(?:\/|$)/i.test(f.path)) ||
            /^\/records\/[\w-]+\.webm$/i.test(f.path)) || f.path[0] !== '/' || f.path.includes('..'))
        throw new Error('will not restore: ' + f.path);
      if (f.entry !== prefix + 'files' + f.path || !byName[f.entry]) throw new Error('manifest mismatch: ' + f.path);
      used.add(f.entry);
    }
    for (const q of raw.queue) {
      if (!/^[\w-]+$/.test(q.nid || '') || !q.entry.startsWith(prefix + 'queue/') || !/\.webm$/i.test(q.entry))
        throw new Error('waiting recording will not restore');
      if (!byName[q.entry]) throw new Error('corrupt waiting recording');
      used.add(q.entry); queue.push({ nid: q.nid, data: 'data:audio/webm;base64,' + Buffer.from(byName[q.entry].data).toString('base64') });
    }
    for (const r of man.recordings || []) {
      if (!/^[\w-]+$/.test(r.id || '') || r.entry !== 'recordings/' + r.id + '.webm')
        throw new Error('recording will not restore');
      if (!byName[r.entry]) throw new Error('corrupt recording');
      used.add(r.entry); queue.push({ nid: r.id, data: 'data:audio/webm;base64,' + Buffer.from(byName[r.entry].data).toString('base64') });
    }
    for (const e of entries) {
      if (used.has(e.name)) continue;
      if (man.kind === 'full' && e.name.startsWith('markdown/')) continue;
      throw new Error('unlisted file: ' + e.name);
    }
    return queue;
  }
  const rename = (built, from, to) => {
    const entries = U.zip.read(built.bytes).map(e => ({ name: e.name.replace(from, to), data: e.data }));
    const man = JSON.parse(new TextDecoder().decode(entries[0].data));
    man.raw.queue.forEach(q => { q.entry = q.entry.replace(from, to); });
    (man.recordings || []).forEach(r => { r.entry = r.entry.replace(from, to); });
    entries[0] = { name: entries[0].name, data: new TextEncoder().encode(J(man)) };
    return U.zip.write(entries);
  };

  /* cloud recordings + waiting queue (declared mp4, mislabelled webm, true webm) */
  const built = U.backup.build('full',
    { files: [{ path: '/nodes/n1.json', content: J({ v: 1, id: 'n1', parent: null, title: 'n1', a: { dur: 3 } }) }],
      queue: [{ nid: 'waitm4a', data: dataUrl('audio/mp4', mp4) },
              { nid: 'waitmis', data: dataUrl('audio/webm', mp4) },
              { nid: 'waitwebm', data: dataUrl('audio/webm', webm) }] },
    new Date(2026, 11, 19),
    { recordings: [{ id: 'cloudm4a', bytes: new Uint8Array(mp4) }, { id: 'cloudwebm', bytes: new Uint8Array(webm) }] });

  /* Step 1 export naming is gated to the legacy .webm names #310 accepts, everywhere. */
  const names = U.zip.read(built.bytes).map(e => e.name);
  for (const name of ['recordings/cloudm4a.webm', 'recordings/cloudwebm.webm',
      'raw/queue/waitm4a.webm', 'raw/queue/waitmis.webm', 'raw/queue/waitwebm.webm',
      'markdown/records/waitm4a.webm']) assert.ok(names.includes(name), name);
  assert.ok(!names.some(n => /\.(m4a|ogg|wav|mp3|aac)$/i.test(n)), 'no entry #310 rejects: ' + names.join(','));
  assert.deepEqual([...built.manifest.recordings.map(r => r.entry)],
    ['recordings/cloudm4a.webm', 'recordings/cloudwebm.webm']);
  /* Rollback: the candidate archive imports under the #310-strict reader, no whole-archive rejection. */
  assert.equal(strict310(built.bytes).length, 5);
  /* Raw-only export (incl. the recovery/imported-audio builds) is likewise #310-safe. */
  const rawBuilt = U.backup.build('raw',
    { files: [], queue: [{ nid: 'waitm4a', data: dataUrl('audio/mp4', mp4) }] }, new Date(2026, 11, 19));
  assert.equal(strict310(rawBuilt.bytes).length, 1);

  /* Candidate import of its own (legacy-named) export registers the real type from bytes. */
  const byId = Object.fromEntries(U.backup.parseImport(built.bytes).queue.map(q => [q.nid, q.data]));
  for (const id of ['cloudm4a', 'waitm4a', 'waitmis']) assert.ok(byId[id].startsWith('data:audio/mp4;'), id);
  for (const id of ['cloudwebm', 'waitwebm']) assert.ok(byId[id].startsWith('data:audio/webm;'), id);
  assert.deepEqual(Buffer.from(byId.cloudm4a.split(',')[1], 'base64'), mp4, 'bytes unchanged');

  /* A real-.m4a archive (what rework #6 emitted / step 2 will emit): candidate imports
     it as audio/mp4; the #310 reader rejects it whole — exactly why export stays gated. */
  const m4aArchive = rename(built, /\.webm$/, '.m4a');
  const m4aById = Object.fromEntries(U.backup.parseImport(m4aArchive).queue.map(q => [q.nid, q.data]));
  for (const id of ['cloudm4a', 'waitm4a', 'waitmis']) assert.ok(m4aById[id].startsWith('data:audio/mp4;'), id);
  assert.throws(() => strict310(m4aArchive), /will not restore/, 'simulation reproduces the #310 rejection');

  /* Legacy /records/<id>.webm file content mislabelled the same way, and a typed
     /records/<id>.m4a file, both import typed by their bytes. */
  const old = U.backup.build('raw',
    { files: [{ path: '/records/leg1.webm', content: dataUrl('audio/webm', mp4) }], queue: [] }, new Date(2026, 11, 19));
  assert.ok(U.backup.parseImport(old.bytes).queue[0].data.startsWith('data:audio/mp4;'));
  const typed = U.backup.build('raw',
    { files: [{ path: '/records/leg2.m4a', content: dataUrl('audio/mp4', mp4) }], queue: [] }, new Date(2026, 11, 19));
  assert.ok(U.backup.parseImport(typed.bytes).queue[0].data.startsWith('data:audio/mp4;'));
});

test('B17 rework #8: pre-existing raw .m4a entry cannot poison the export for published #310/#313', async () => {
  const { U } = makeApp();
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.from([4, 5, 6])]);
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 7, 7]);
  /* Simulated published reader (f028a7d #310, same rules in #313 5fc3ef3): raw file
     paths must be .json or /records/<id>.webm, queue entries .webm, recordings
     exactly recordings/<id>.webm, unlisted entries reject the whole archive;
     a legacy /records file imports as a waiting recording with its content
     data URL verbatim, queue/recordings entries as audio/webm. */
  function strictPublished(bytes) {
    const entries = U.zip.read(bytes), byName = Object.fromEntries(entries.map(e => [e.name, e]));
    const man = JSON.parse(new TextDecoder().decode(byName['ultima-export.json'].data));
    const raw = man.kind === 'full' ? man.raw : man, prefix = man.kind === 'full' ? 'raw/' : '';
    const used = new Set(['ultima-export.json']), files = [], queue = [];
    for (const f of raw.files) {
      if (!((/\.json$/i.test(f.path) && !/^\/cloud files(?:\/|$)/i.test(f.path)) ||
            /^\/records\/[\w-]+\.webm$/i.test(f.path)) || f.path[0] !== '/' || f.path.includes('..'))
        throw new Error('will not restore: ' + f.path);
      if (f.entry !== prefix + 'files' + f.path || !byName[f.entry]) throw new Error('manifest mismatch: ' + f.path);
      used.add(f.entry);
      const content = new TextDecoder().decode(byName[f.entry].data);
      const legacy = /^\/records\/([\w-]+)\.webm$/i.exec(f.path);
      if (legacy) queue.push({ nid: legacy[1], data: content }); else files.push({ path: f.path, content });
    }
    for (const q of raw.queue) {
      if (!/^[\w-]+$/.test(q.nid || '') || !q.entry.startsWith(prefix + 'queue/') || !/\.webm$/i.test(q.entry))
        throw new Error('waiting recording will not restore');
      used.add(q.entry);
      queue.push({ nid: q.nid, data: 'data:audio/webm;base64,' + Buffer.from(byName[q.entry].data).toString('base64') });
    }
    for (const r of man.recordings || []) {
      if (!/^[\w-]+$/.test(r.id || '') || r.entry !== 'recordings/' + r.id + '.webm')
        throw new Error('recording will not restore');
      used.add(r.entry);
      queue.push({ nid: r.id, data: 'data:audio/webm;base64,' + Buffer.from(byName[r.entry].data).toString('base64') });
    }
    for (const e of entries) {
      if (used.has(e.name) || (man.kind === 'full' && e.name.startsWith('markdown/'))) continue;
      throw new Error('unlisted file: ' + e.name);
    }
    return { files, queue };
  }
  const note = { path: '/nodes/note1.json', content: J({ v: 1, id: 'note1', parent: null, title: 'ordinary note' }) };
  const stored = { files: [note,
      { path: '/records/old1.m4a', content: dataUrl('audio/mp4', mp4) },
      { path: '/records/old2.ogg', content: dataUrl('audio/ogg', [1, 2, 3]) }],
    queue: [{ nid: 'wait1', data: dataUrl('audio/mp4', mp4) }] };

  for (const kind of ['full', 'raw']) {
    const built = U.backup.build(kind, stored, new Date(2026, 11, 19));
    const names = U.zip.read(built.bytes).map(e => e.name);
    assert.ok(!names.some(n => /\.(m4a|ogg|wav|mp3|aac)$/i.test(n)), kind + ': no entry published rejects: ' + names.join(','));
    const raw = kind === 'full' ? built.manifest.raw : built.manifest;
    const renamed = raw.files.find(f => f.origPath === '/records/old1.m4a');
    assert.equal(renamed.path, '/records/old1.webm', kind + ': stored .m4a exported under the legacy name');
    assert.equal(renamed.entry, (kind === 'full' ? 'raw/' : '') + 'files/records/old1.webm');
    /* Rollback: published reader imports the whole archive, note and recording alike,
       and the legacy content data URL keeps the real declared type there too. */
    const pub = strictPublished(built.bytes);
    assert.ok(pub.files.some(f => f.path === '/nodes/note1.json'), kind + ': ordinary note imports on published');
    assert.equal(pub.queue.find(q => q.nid === 'old1').data, dataUrl('audio/mp4', mp4),
      kind + ': stored content carried byte-for-byte');
    /* Candidate reader recovers the real types and exact bytes. */
    const cand = U.backup.parseImport(built.bytes);
    assert.ok(cand.files.some(f => f.path === '/nodes/note1.json'), kind + ': note imports on candidate');
    const byId = Object.fromEntries(cand.queue.map(q => [q.nid, q.data]));
    assert.ok(byId.old1.startsWith('data:audio/mp4;'), kind + ': old1 real MIME');
    assert.deepEqual(Buffer.from(byId.old1.split(',')[1], 'base64'), mp4, kind + ': old1 bytes exact');
    assert.ok(byId.old2.startsWith('data:audio/ogg;'), kind + ': old2 declared type kept');
    assert.ok(byId.wait1.startsWith('data:audio/mp4;'), kind + ': waiting recording real MIME');
  }

  /* Before: the pre-fix export carried /records/old1.m4a as-is; published rejects
     the whole archive, ordinary note included, while the candidate accepts it. */
  const before = U.backup.build('raw', stored, new Date(2026, 11, 19));
  const entries = U.zip.read(before.bytes).map(e => ({ name: e.name.replace('old1.webm', 'old1.m4a'), data: e.data }));
  const man = JSON.parse(new TextDecoder().decode(entries[0].data));
  man.files.forEach(f => { f.path = f.path.replace('old1.webm', 'old1.m4a'); f.entry = f.entry.replace('old1.webm', 'old1.m4a'); delete f.origPath; });
  entries[0] = { name: entries[0].name, data: new TextEncoder().encode(J(man)) };
  const beforeBytes = U.zip.write(entries);
  assert.throws(() => strictPublished(beforeBytes), /will not restore: \/records\/old1\.m4a/,
    'pre-fix archive rejected whole by published reader');
  assert.ok(U.backup.parseImport(beforeBytes).queue.some(q => q.nid === 'old1' && q.data.startsWith('data:audio/mp4;')),
    'candidate reader already accepted the typed entry');

  /* Collision: /records/dup.webm and /records/dup-2.webm already stored beside
     /records/dup.m4a — the renamed entry must not duplicate a path, and the
     candidate must still attribute it to dup with the real type. */
  const clash = U.backup.build('raw', { files: [note,
      { path: '/records/dup.webm', content: dataUrl('audio/webm', webm) },
      { path: '/records/dup-2.webm', content: dataUrl('audio/webm', webm) },
      { path: '/records/dup.m4a', content: dataUrl('audio/mp4', mp4) }], queue: [] }, new Date(2026, 11, 19));
  const paths = clash.manifest.files.map(f => f.path);
  assert.equal(new Set(paths.map(p => p.toLowerCase())).size, paths.length, 'no duplicate exported path: ' + paths.join(','));
  assert.equal(strictPublished(clash.bytes).queue.length, 3, 'published imports all three recordings');
  const dupQueue = U.backup.parseImport(clash.bytes).queue;
  assert.deepEqual([...dupQueue.filter(q => q.nid === 'dup').map(q => q.data.slice(5, q.data.indexOf(';')))].sort(),
    ['audio/mp4', 'audio/webm'], 'candidate attributes both dup recordings to dup, typed by bytes');

  /* Saved snapshots are backups too: the stored .m4a key must not make a snapshot
     unrestorable on the published reader after rollback. */
  const app = makeApp({ records: [node('note1', { title: 'ordinary note' }),
    rec('/records/old1.m4a', dataUrl('audio/mp4', mp4))], queue: [] });
  const snapName = await app.U.backup.snapshotNow(new Date(2026, 11, 19, 13, 0));
  const snap = JSON.parse(app.files.get(snapName.toLowerCase()).content);
  assert.ok(!Object.keys(snap.files).some(p => /\.m4a$/i.test(p)), 'snapshot holds no .m4a key');
  assert.equal(snap.files['/records/old1.webm'], dataUrl('audio/mp4', mp4), 'snapshot content byte-for-byte');
  assert.equal(snap.renamed['/records/old1.webm'], '/records/old1.m4a', 'snapshot records the original path');
});

test('B17 rework #9: typed copy beside a stored .webm binds to its own note on published readers, not a -2 note', async () => {
  const { U } = makeApp();
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.from([8, 8, 8])]);
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 5, 5]);
  /* Simulated published reader (#310/#313/#317 js/backup.js parseImport): raw
     /records/<id>.webm files bind to the id in the name with content verbatim,
     queue/recordings entries bind to the manifest nid/id as audio/webm, typed
     names and unlisted entries reject the whole archive. Extra manifest fields
     (origPath, mime) are ignored, as there. */
  function strictPublished(bytes) {
    const entries = U.zip.read(bytes), byName = Object.fromEntries(entries.map(e => [e.name, e]));
    const man = JSON.parse(new TextDecoder().decode(byName['ultima-export.json'].data));
    const raw = man.kind === 'full' ? man.raw : man, prefix = man.kind === 'full' ? 'raw/' : '';
    const used = new Set(['ultima-export.json']), files = [], queue = [];
    for (const f of raw.files) {
      if (!((/\.json$/i.test(f.path) && !/^\/cloud files(?:\/|$)/i.test(f.path)) ||
            /^\/records\/[\w-]+\.webm$/i.test(f.path)) || f.path[0] !== '/' || f.path.includes('..'))
        throw new Error('will not restore: ' + f.path);
      if (f.entry !== prefix + 'files' + f.path || !byName[f.entry]) throw new Error('manifest mismatch: ' + f.path);
      used.add(f.entry);
      const content = new TextDecoder().decode(byName[f.entry].data);
      const legacy = /^\/records\/([\w-]+)\.webm$/i.exec(f.path);
      if (legacy) queue.push({ nid: legacy[1], data: content }); else files.push({ path: f.path, content });
    }
    for (const q of raw.queue) {
      if (!/^[\w-]+$/.test(q.nid || '') || !q.entry.startsWith(prefix + 'queue/') || !/\.webm$/i.test(q.entry))
        throw new Error('waiting recording will not restore');
      if (!byName[q.entry]) throw new Error('corrupt waiting recording');
      used.add(q.entry);
      queue.push({ nid: q.nid, data: 'data:audio/webm;base64,' + Buffer.from(byName[q.entry].data).toString('base64') });
    }
    for (const r of man.recordings || []) {
      if (!/^[\w-]+$/.test(r.id || '') || r.entry !== 'recordings/' + r.id + '.webm')
        throw new Error('recording will not restore');
      used.add(r.entry);
      queue.push({ nid: r.id, data: 'data:audio/webm;base64,' + Buffer.from(byName[r.entry].data).toString('base64') });
    }
    for (const e of entries) {
      if (used.has(e.name) || (man.kind === 'full' && e.name.startsWith('markdown/'))) continue;
      throw new Error('unlisted file: ' + e.name);
    }
    return { files, queue };
  }
  const bytesOf = d => Buffer.from(d.split(',')[1], 'base64');
  /* The returned scenario: both copies of n1's recording, plus a separate
     note whose id is exactly the old fallback name. */
  const stored = { files: [
      { path: '/nodes/n1.json', content: J({ v: 1, id: 'n1', parent: null, title: 'n1', a: { dur: 3 } }) },
      { path: '/nodes/n1-2.json', content: J({ v: 1, id: 'n1-2', parent: null, title: 'separate note' }) },
      { path: '/records/n1.webm', content: dataUrl('audio/webm', webm) },
      { path: '/records/n1.m4a', content: dataUrl('audio/mp4', mp4) }],
    queue: [] };

  for (const kind of ['raw', 'full']) {
    const built = U.backup.build(kind, stored, new Date(2026, 11, 19));
    const raw = kind === 'full' ? built.manifest.raw : built.manifest;
    assert.ok(!raw.files.some(f => f.path === '/records/n1-2.webm'),
      kind + ': no fallback /records name a published reader reads as note n1-2');
    const carried = raw.queue.find(q => q.origPath === '/records/n1.m4a');
    assert.ok(carried, kind + ': AAC copy travels in the queue section');
    assert.equal(carried.nid, 'n1', kind + ': queue manifest carries the real id');
    assert.equal(carried.mime, 'audio/mp4', kind + ': queue manifest carries the real type');
    assert.match(carried.entry, /queue\/n1(?:-\d+)?\.webm$/, kind + ': entry name published readers accept');
    /* Rollback: published reader binds both copies to n1, none to n1-2. */
    const pub = strictPublished(built.bytes);
    assert.ok(pub.files.some(f => f.path === '/nodes/n1-2.json'), kind + ': separate note imports');
    assert.deepEqual(pub.queue.map(q => q.nid).sort(), ['n1', 'n1'], kind + ': published binds both copies to n1');
    assert.ok(pub.queue.some(q => bytesOf(q.data).equals(mp4)), kind + ': AAC bytes exact on published');
    assert.ok(pub.queue.some(q => bytesOf(q.data).equals(webm)), kind + ': WebM bytes exact on published');
    /* Candidate: same binding, with the real MIME recovered. */
    const cand = U.backup.parseImport(built.bytes);
    assert.deepEqual([...cand.queue.map(q => q.nid)].sort(), ['n1', 'n1'], kind + ': candidate binds both copies to n1');
    const aac = cand.queue.find(q => bytesOf(q.data).equals(mp4));
    assert.ok(aac.data.startsWith('data:audio/mp4;'), kind + ': candidate keeps real MIME');
    assert.ok(cand.queue.some(q => q.data.startsWith('data:audio/webm;') && bytesOf(q.data).equals(webm)),
      kind + ': candidate keeps the WebM copy typed');
    if (kind === 'full') {
      const names = U.zip.read(built.bytes).map(e => e.name);
      assert.ok(!names.includes('markdown/records/n1-2.webm'), 'markdown copy is not named like note n1-2');
      assert.ok(names.some(n => /^markdown\/records\/n1\.(?:m4a|webm)-2\.webm$/.test(n)), 'markdown second copy visibly belongs to n1: ' + names.join(','));
    }
  }

  /* Before: the pre-fix fallback archive (/records/n1-2.webm + origPath) is
     exactly what published readers misbind to the separate note. */
  const before = U.backup.build('raw', stored, new Date(2026, 11, 19));
  const entries = U.zip.read(before.bytes).filter(e => !e.name.startsWith('queue/'))
    .map(e => ({ name: e.name, data: e.data }));
  const man = JSON.parse(new TextDecoder().decode(entries[0].data));
  const aacMeta = man.queue.find(q => q.origPath === '/records/n1.m4a');
  man.queue = man.queue.filter(q => q !== aacMeta);
  man.files.push({ path: '/records/n1-2.webm', entry: 'files/records/n1-2.webm',
    size: Buffer.byteLength(dataUrl('audio/mp4', mp4)),
    crc32: U.zip.crc32(new TextEncoder().encode(dataUrl('audio/mp4', mp4))).toString(16).padStart(8, '0'),
    origPath: '/records/n1.m4a' });
  entries[0] = { name: entries[0].name, data: new TextEncoder().encode(J(man)) };
  entries.push({ name: 'files/records/n1-2.webm', data: new TextEncoder().encode(dataUrl('audio/mp4', mp4)) });
  const beforeBytes = U.zip.write(entries);
  assert.equal(strictPublished(beforeBytes).queue.find(q => bytesOf(q.data).equals(mp4)).nid, 'n1-2',
    'pre-fix fallback name misbinds the AAC copy to note n1-2 on published readers');
  assert.equal(U.backup.parseImport(beforeBytes).queue.find(q => bytesOf(q.data).equals(mp4)).nid, 'n1',
    'candidate already recovered n1 from origPath in that archive');

  /* A declared type the bytes do not announce survives the queue carriage. */
  const ogg = U.backup.build('raw', { files: [
      { path: '/records/dup.webm', content: dataUrl('audio/webm', webm) },
      { path: '/records/dup.ogg', content: dataUrl('audio/ogg', [1, 2, 3]) }], queue: [] }, new Date(2026, 11, 19));
  assert.deepEqual(strictPublished(ogg.bytes).queue.map(q => q.nid).sort(), ['dup', 'dup']);
  assert.ok(U.backup.parseImport(ogg.bytes).queue.some(q => q.nid === 'dup' && q.data === dataUrl('audio/ogg', [1, 2, 3])),
    'candidate keeps declared ogg type and exact bytes');

  /* Two typed copies and no stored .webm: the first takes the legacy name,
     the second the queue; neither invents a -2 note. */
  const twoTyped = U.backup.build('raw', { files: [
      { path: '/records/t1.m4a', content: dataUrl('audio/mp4', mp4) },
      { path: '/records/t1.ogg', content: dataUrl('audio/ogg', [4, 5]) }], queue: [] }, new Date(2026, 11, 19));
  assert.deepEqual(strictPublished(twoTyped.bytes).queue.map(q => q.nid).sort(), ['t1', 't1']);
  assert.deepEqual([...U.backup.parseImport(twoTyped.bytes).queue.map(q => q.data.slice(5, q.data.indexOf(';')))].sort(),
    ['audio/mp4', 'audio/ogg']);

  /* Saved snapshots: the colliding copy goes in the snapshot queue by nid,
     never under a -2 file key; a lone typed copy still renames as before. */
  const app = makeApp({ records: [node('n1', { title: 'n1', a: { dur: 3 } }), node('n1-2', { title: 'separate' }),
    rec('/records/n1.webm', dataUrl('audio/webm', webm)),
    rec('/records/n1.m4a', dataUrl('audio/mp4', mp4))], queue: [] });
  const snapName = await app.U.backup.snapshotNow(new Date(2026, 11, 19, 14, 0));
  const snap = JSON.parse(app.files.get(snapName.toLowerCase()).content);
  assert.ok(!('/records/n1-2.webm' in snap.files), 'snapshot holds no fallback file key');
  assert.equal(snap.files['/records/n1.webm'], dataUrl('audio/webm', webm), 'stored .webm key unchanged');
  assert.deepEqual(snap.queue, [{ nid: 'n1', data: dataUrl('audio/mp4', mp4) }],
    'snapshot queue carries the AAC copy under its real id and type');
});
