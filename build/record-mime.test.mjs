import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

/* B17: a non-WebM recording (Safari records audio/mp4, not WebM/Opus) must be
   stored and played back with its actual type and extension, not ".webm".
   Synthetic fakes only: a Safari-shaped MediaRecorder (the WebM mimeType is
   refused, the default recorder reports audio/mp4), an in-memory queue and
   one fake cloud store. B18 error cleanup is covered by record.test.mjs. */

const storeSource = readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');
const audioSource = readFileSync(new URL('../js/audio.js', import.meta.url), 'utf8');
const recordSource = readFileSync(new URL('../js/record.js', import.meta.url), 'utf8');
const zipSource = readFileSync(new URL('../js/zip.js', import.meta.url), 'utf8');
const formatSource = readFileSync(new URL('../js/format.js', import.meta.url), 'utf8');
const backupSource = readFileSync(new URL('../js/backup.js', import.meta.url), 'utf8');

function makeApp(opts = {}) {
  const state = {
    now: 1_000_000,
    queue: [],            /* waiting recordings: { id, nid, data } */
    nextQueueId: 1,
    oldFiles: opts.oldFiles || [],   /* legacy /records/ files in the device file store */
    removedPaths: [],
    cloud: new Map(Object.entries(opts.cloud || {})),   /* path -> data URL the fake store holds */
    cloud2: new Map(Object.entries(opts.cloud2 || {})), /* optional second store */
    cloudMeta: new Map(Object.entries(opts.cloudMeta || {})),   /* path -> modified ISO time */
    cloud2Meta: new Map(Object.entries(opts.cloud2Meta || {})),
    uploads: [],          /* every upload path, in order */
    downloads: [],        /* every download path, in order */
    removes: [],          /* every remove path, in order */
    metas: [],            /* every metadata (discovery) path, in order */
    playedBlobs: [],      /* blobs handed to URL.createObjectURL */
    tracks: [],
  };

  const makeApi = (cloud, metaMap) => ({
    upload: async (path, data) => {
      state.uploads.push(path);
      if (cloud.has(path)) { const e = new Error('conflict'); e.kind = 'conflict'; throw e; }
      cloud.set(path, data);
      metaMap.set(path, new Date(state.now).toISOString());
      return { rev: 'r1' };            /* no hash: audio.js reads back to check */
    },
    meta: async path => {
      state.metas.push(path);
      if (opts.metaError) { const e = new Error('no connection'); e.kind = opts.metaError; throw e; }
      return cloud.has(path) ? { rev: 'r1', modified: metaMap.get(path) } : null;
    },
    download: async path => {
      state.downloads.push(path);
      if (!cloud.has(path)) { const e = new Error('not found'); e.kind = 'notfound'; throw e; }
      return { text: cloud.get(path), rev: 'r1', modified: metaMap.get(path) };
    },
    remove: async path => {
      state.removes.push(path);
      if (opts.removeError) { const e = new Error('no connection'); e.kind = opts.removeError; throw e; }
      if (!cloud.has(path)) { const e = new Error('not found'); e.kind = 'notfound'; throw e; }
      cloud.delete(path);
      metaMap.delete(path);
    },
  });
  const api = makeApi(state.cloud, state.cloudMeta);

  const Ultima = {};
  const sandbox = {
    window: { Ultima },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          const track = { stopped: 0, stop() { this.stopped++; } };
          state.tracks.push(track);
          return { getTracks: () => [track] };
        },
      },
    },
    /* Safari-shaped by default: asking for WebM/Opus throws; the default
       recorder is MP4. opts can shape the recorder/chunk types instead. */
    MediaRecorder: class {
      constructor(stream, options) {
        if (options && /webm/.test(options.mimeType || '') && !opts.acceptWebm) throw new Error('NotSupportedError');
        this.stream = stream;
        this.mimeType = options && options.mimeType ? options.mimeType
          : ('recorderMime' in opts ? opts.recorderMime : 'audio/mp4');
        this.state = 'inactive';
      }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        const types = opts.chunkTypes || [this.mimeType || 'audio/mp4'];
        for (const type of types) {
          if (this.ondataavailable) this.ondataavailable({ data: new Blob(['chunk-bytes'], { type }) });
        }
        if (this.onstop) this.onstop();
      }
    },
    FileReader: class {
      readAsDataURL(blob) {
        blob.arrayBuffer().then(buf => {
          this.result = 'data:' + (blob.type || 'application/octet-stream') + ';base64,' +
            Buffer.from(buf).toString('base64');
          if (this.onload) this.onload();
        });
      }
    },
    Blob,
    URL: {
      createObjectURL: blob => { state.playedBlobs.push(blob); return 'blob:fake-' + state.playedBlobs.length; },
      revokeObjectURL: () => {},
    },
    Audio: class { play() { return Promise.resolve(); } pause() {} },
    Date: class extends Date { static now() { return state.now; } },
    setInterval: () => 1,
    clearInterval: () => {},
    atob, btoa,
    TextEncoder, TextDecoder,
    console,
  };
  runInNewContext(storeSource, sandbox);          /* real U.blob helpers */
  Ultima.store = {
    queueAll: async () => state.queue.slice(),
    addQueue: async item => { state.queue.push({ id: state.nextQueueId++, ...item }); },
    queueRemove: async id => { state.queue = state.queue.filter(x => x.id !== id); },
    list: async () => state.oldFiles.slice(),
    remove: async path => {
      state.removedPaths.push(path);
      state.oldFiles = state.oldFiles.filter(x => x.path !== path);
    },
  };
  Ultima.session = {
    changing: false,
    signedIn: () => true,
    active: () => opts.cloud2
      ? [{ id: 'fake', api }, { id: 'fake2', api: makeApi(state.cloud2, state.cloud2Meta) }]
      : [{ id: 'fake', api }],
  };
  /* opts.typedPaths simulates the later release with the writer gate flipped. */
  runInNewContext(opts.typedPaths
    ? audioSource.replace('var WRITE_TYPED_PATHS = false;', 'var WRITE_TYPED_PATHS = true;')
    : audioSource, sandbox);
  runInNewContext(recordSource, sandbox);
  Ultima.el = () => { throw new Error('no DOM in this test'); };
  runInNewContext(zipSource, sandbox);
  runInNewContext(formatSource, sandbox);
  runInNewContext(backupSource, sandbox);
  return { U: Ultima, state };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

/* Real container headers, so type sniffing has something true to read. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A ', 'latin1'), Buffer.from([0, 0, 0, 0])]);
const ADTS = Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x02, 0xdf, 0xfc, 1, 2, 3]);
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x88]);
const dataUrl = (mime, bytes) => 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64');

/* The live (pre-B17, C07) reader, replicated from main dfdd9ed: cloud audio is
   only ever looked for at /records/<id>.webm and played as audio/webm, and an
   archive is only importable when queue/recordings entries end in .webm.
   Rollback means candidate-written data still satisfies exactly this. */
function liveCloudRead(cloud, id) {
  const path = '/records/' + id + '.webm';
  if (!cloud.has(path)) return null;
  return { path, type: 'audio/webm', data: cloud.get(path) };
}
function liveArchiveAccepts(manifest) {
  const raw = manifest.kind === 'full' ? manifest.raw : manifest;
  const prefix = manifest.kind === 'full' ? 'raw/' : '';
  for (const q of raw.queue) {
    if (q.entry.indexOf(prefix + 'queue/') !== 0 || !/\.webm$/i.test(q.entry)) return false;
  }
  for (const r of manifest.recordings || []) {
    if (r.entry !== 'recordings/' + r.id + '.webm') return false;
  }
  for (const f of raw.files) {
    if (!((/\.json$/i.test(f.path) && !/^\/cloud files(?:\/|$)/i.test(f.path)) ||
          /^\/records\/[\w-]+\.webm$/i.test(f.path))) return false;
  }
  return true;
}

/* An archive as the old version wrote it: AAC/MP4 bytes under a .webm entry
   name, no type stored anywhere (node carries only {dur}). */
function oldArchive(U, queueBytes, recordingBytes) {
  const node = JSON.stringify({ v: 1, id: 'line1', parent: null, title: 'Voice', a: { dur: 2 } });
  const enc = new TextEncoder();
  const crc = b => (U.zip.crc32(b) >>> 0).toString(16).padStart(8, '0');
  const manifest = {
    app: 'ultima', kind: 'full', format: 1, v: 1,
    raw: {
      files: [{ path: '/nodes/line1.json', entry: 'raw/files/nodes/line1.json', size: enc.encode(node).length, crc32: crc(enc.encode(node)) }],
      queue: [{ nid: 'line1', entry: 'raw/queue/line1.webm', size: queueBytes.length, crc32: crc(queueBytes) }],
      counts: {},
    },
    recordings: recordingBytes ? [{ id: 'line2', entry: 'recordings/line2.webm', bytes: recordingBytes.length }] : [],
    markdown: { counts: {} }, notes: [],
  };
  const entries = [
    { name: 'ultima-export.json', data: enc.encode(JSON.stringify(manifest)) },
    { name: 'raw/files/nodes/line1.json', data: enc.encode(node) },
    { name: 'raw/queue/line1.webm', data: queueBytes },
  ];
  if (recordingBytes) entries.push({ name: 'recordings/line2.webm', data: recordingBytes });
  return U.zip.write(entries, new Date(2026, 11, 19));
}

test('B17 reader-first: Safari audio/mp4 recording keeps its type, writes the legacy .webm cloud path the live version reads, and plays as audio/mp4', async () => {
  const { U, state } = makeApp();
  const log = [];
  let doneArg = null;

  U.record.start({ id: 'line1' }, {
    redraw: () => log.push('redraw'),
    done: a => { doneArg = a; log.push('done'); },
    fail: () => log.push('fail'),
  });
  await flush();
  state.now += 2000;
  U.record.stop();
  await flush(); await flush();
  await U.audio.idle();

  assert.deepEqual(log, ['redraw', 'done'], 'recording saved, no failure');
  assert.equal(doneArg.dur, 2);
  assert.equal(doneArg.mime, 'audio/mp4', 'the actual recorded MIME type is reported for the line');
  /* Reader-first gate: until the reader version is live, the writer keeps the
     legacy .webm path so the live version can still find the file on rollback;
     the type travels on the line and in the data URL, never by renaming bytes. */
  assert.deepEqual(state.uploads, ['/records/line1.webm'], 'written to the path the live version reads');
  assert.match(state.cloud.get('/records/line1.webm'), /^data:audio\/mp4;base64,/,
    'stored copy carries the audio/mp4 type');
  assert.equal(state.queue.length, 0, 'waiting copy removed after the checked upload');
  const live = liveCloudRead(state.cloud, 'line1');
  assert.ok(live, 'rollback: the live reader still finds the candidate-written recording');
  assert.equal(live.data, state.cloud.get('/records/line1.webm'), 'rollback: same bytes, nothing renamed');

  /* Reopen: nothing waiting on this device, playback fetches from the cloud. */
  const url = await U.audio.url('line1', doneArg.mime);
  assert.ok(url, 'recording reopens from the cloud');
  assert.equal(state.playedBlobs.at(-1).type, 'audio/mp4', 'playback blob is typed audio/mp4, not audio/webm');

  /* Deleting removes the cloud file (typed and legacy names alike), with a
     DELETE only for the file that actually exists — never a blind try of
     every supported extension. */
  state.metas.length = 0;
  assert.equal(await U.audio.remove('line1', doneArg.mime), true);
  assert.equal(state.cloud.size, 0, 'cloud copy deleted');
  assert.deepEqual(state.removes, ['/records/line1.webm'],
    'exactly one DELETE, for the existing legacy-named file');
  assert.deepEqual(state.metas, ['/records/line1.m4a', '/records/line1.webm'],
    'discovery checks only the known typed + legacy names when one exists');
});

test('B17: type/extension mapping covers the recorder formats and defaults legacy to webm', () => {
  const { U } = makeApp();
  assert.equal(U.blob.extForMime('audio/webm;codecs=opus'), 'webm');
  assert.equal(U.blob.extForMime('audio/mp4'), 'm4a');
  assert.equal(U.blob.extForMime('audio/ogg;codecs=opus'), 'ogg');
  assert.equal(U.blob.extForMime('audio/wav'), 'wav');
  assert.equal(U.blob.extForMime(''), 'webm', 'unknown/legacy recordings keep the old .webm name');
  assert.equal(U.blob.mimeForExt('m4a'), 'audio/mp4');
  assert.equal(U.blob.mimeForExt('webm'), 'audio/webm');
  assert.equal(U.blob.mimeForPath('/records/line1.m4a'), 'audio/mp4');
  assert.equal(U.blob.mimeOf('data:audio/mp4;base64,AA=='), 'audio/mp4');
});

test('B17 reader-first: backup keeps audio/mp4 type in the manifest, entry names stay live-importable, import restores audio/mp4', () => {
  const { U } = makeApp();
  const mp4 = dataUrl('audio/mp4', MP4);
  const snapshot = {
    files: [{ path: '/nodes/line1.json', content: JSON.stringify(
      { v: 1, id: 'line1', parent: null, title: 'Voice', a: { dur: 2, mime: 'audio/mp4' } }) }],
    queue: [{ nid: 'line1', data: mp4 }],
  };
  const built = U.backup.build('full', snapshot, new Date(2026, 11, 19),
    { recordings: [{ id: 'line2', bytes: new Uint8Array(MP4), mime: 'audio/mp4' }] });
  assert.deepEqual([...built.manifest.raw.queue.map(q => q.entry)], ['raw/queue/line1.webm'],
    'waiting recording keeps the entry name the live importer accepts');
  assert.deepEqual([...built.manifest.raw.queue.map(q => q.mime)], ['audio/mp4'],
    'its actual type is stored in the manifest instead');
  assert.deepEqual([...built.manifest.recordings.map(r => r.entry)], ['recordings/line2.webm']);
  assert.deepEqual([...built.manifest.recordings.map(r => r.mime)], ['audio/mp4']);
  assert.ok(liveArchiveAccepts(built.manifest), 'rollback: the live importer accepts the candidate archive');
  const imported = U.backup.parseImport(built.bytes);
  assert.deepEqual([...imported.queue.map(q => q.data)], [mp4, mp4],
    'import restores both recordings with their audio/mp4 type intact');
});

test('B17 upgrade: an old archive holding AAC/MP4 bytes with no stored type imports as audio/mp4 / audio/aac, never WebM', () => {
  const { U } = makeApp();
  const imported = U.backup.parseImport(oldArchive(U, new Uint8Array(MP4), new Uint8Array(ADTS)));
  assert.deepEqual([...imported.queue.map(q => q.data)],
    [dataUrl('audio/mp4', MP4), dataUrl('audio/aac', ADTS)],
    'type is derived from the bytes themselves when the old archive stored none');
});

test('B17 upgrade: legacy cloud .webm holding MP4 bytes (no type on the line) plays as audio/mp4', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.webm': dataUrl('audio/webm', MP4) } });
  const url = await U.audio.url('line1', undefined);
  assert.ok(url, 'legacy recording reopens');
  assert.equal(state.playedBlobs.at(-1).type, 'audio/mp4',
    'bytes win over the legacy .webm label when no type was stored');
});

test('B17 reader: a new .m4a cloud file plays with and without a type on the line', async () => {
  const withMime = makeApp({ cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) } });
  assert.ok(await withMime.U.audio.url('line1', 'audio/mp4'));
  assert.equal(withMime.state.playedBlobs.at(-1).type, 'audio/mp4');
  const noMime = makeApp({ cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) } });
  assert.ok(await noMime.U.audio.url('line1', undefined), 'recovery finds the typed file by supported extension');
  assert.equal(noMime.state.playedBlobs.at(-1).type, 'audio/mp4');
});

test('B17: first supported type from recorder/chunks wins', async () => {
  /* Recorder reports no type; the chunks carry audio/mp4. */
  const a = makeApp({ recorderMime: '', chunkTypes: ['audio/mp4'] });
  let doneA = null;
  a.U.record.start({ id: 'line1' }, { redraw() {}, done: x => { doneA = x; }, fail() {} });
  await flush(); a.state.now += 2000; a.U.record.stop();
  await flush(); await flush(); await a.U.audio.idle();
  assert.equal(doneA && doneA.mime, 'audio/mp4', 'chunk type used when the recorder reports none');
  assert.match(a.state.cloud.get('/records/line1.webm') || '', /^data:audio\/mp4;base64,/);

  /* An unsupported first chunk type is skipped for the first supported one. */
  const b = makeApp({ recorderMime: 'audio/x-unknown', chunkTypes: ['audio/x-unknown', 'audio/ogg;codecs=opus'] });
  let doneB = null;
  b.U.record.start({ id: 'line1' }, { redraw() {}, done: x => { doneB = x; }, fail() {} });
  await flush(); b.state.now += 2000; b.U.record.stop();
  await flush(); await flush(); await b.U.audio.idle();
  assert.equal(doneB && doneB.mime, 'audio/ogg', 'first supported chunk type wins');
});

test('B17 migration: valid pending/local data URLs survive moveOld unchanged; unsupported files are left alone', async () => {
  const valid = dataUrl('audio/mp4', MP4);
  const { U, state } = makeApp({
    oldFiles: [
      { path: '/records/line1.webm', content: valid },
      { path: '/records/line2.webm', content: dataUrl('application/octet-stream', MP4) },
      { path: '/records/line3.exe', content: valid },
    ],
  });
  await U.audio.flush();
  await U.audio.idle();
  assert.equal(state.cloud.get('/records/line1.webm'), valid,
    'a valid audio/mp4 data URL is preserved byte for byte, not relabeled by the .webm name');
  assert.equal(state.cloud.get('/records/line2.webm'), dataUrl('audio/mp4', MP4),
    'an untyped copy is typed from its bytes');
  assert.deepEqual(state.removedPaths.sort(), ['/records/line1.webm', '/records/line2.webm'],
    'only supported audio files migrate; the .exe is not touched');
  assert.equal(state.queue.length, 0, 'migrated copies uploaded and cleared');
});

test('B17 recovery: archive recovery paths are limited to supported audio formats', () => {
  const { U } = makeApp();
  const enc = new TextEncoder();
  const crc = b => (U.zip.crc32(b) >>> 0).toString(16).padStart(8, '0');
  function archiveWith(queueEntry, filePath) {
    const manifest = {
      app: 'ultima', kind: 'raw', format: 1, v: 1,
      files: filePath ? [{ path: filePath, entry: 'files' + filePath, size: 4, crc32: crc(enc.encode('junk')) }] : [],
      queue: queueEntry ? [{ nid: 'line1', entry: queueEntry, size: 4, crc32: crc(enc.encode('junk')) }] : [],
      counts: {},
    };
    const entries = [{ name: 'ultima-export.json', data: enc.encode(JSON.stringify(manifest)) }];
    if (queueEntry) entries.push({ name: queueEntry, data: enc.encode('junk') });
    if (filePath) entries.push({ name: 'files' + filePath, data: enc.encode('junk') });
    return U.zip.write(entries, new Date(2026, 11, 19));
  }
  assert.throws(() => U.backup.parseImport(archiveWith('queue/line1.exe')), /will not restore/);
  assert.throws(() => U.backup.parseImport(archiveWith('queue/line1.html')), /will not restore/);
  assert.throws(() => U.backup.parseImport(archiveWith(null, '/records/line1.exe')), /will not restore/);
  assert.throws(() => U.backup.parseImport(archiveWith(null, '/records/line1.json.exe')), /will not restore/);
  const ok = U.backup.parseImport(archiveWith('queue/line1.m4a'));
  assert.equal(ok.queue[0].data, dataUrl('audio/mp4', Buffer.from('junk')),
    'a supported .m4a queue entry still imports (future typed archives)');
});

test('B17: sniffing and supported-type mapping', () => {
  const { U } = makeApp();
  assert.equal(U.blob.sniffMime(new Uint8Array(MP4)), 'audio/mp4');
  assert.equal(U.blob.sniffMime(new Uint8Array(ADTS)), 'audio/aac');
  assert.equal(U.blob.sniffMime(new Uint8Array(WEBM)), 'audio/webm');
  assert.equal(U.blob.sniffMime(new Uint8Array([1, 2, 3])), '');
  assert.equal(U.blob.supportedMime('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(U.blob.supportedMime('audio/x-m4a'), 'audio/mp4');
  assert.equal(U.blob.supportedMime('audio/x-unknown'), '');
  assert.equal(U.blob.supportedMime('video/mp4'), '');
  assert.equal(U.blob.extForMime('audio/x-unknown'), 'webm', 'no invented extension for unsupported types');
  assert.equal(U.blob.firstSupportedMime(['', 'audio/x-unknown', 'audio/ogg;codecs=opus', 'audio/mp4']), 'audio/ogg');
});

/* B17 rework #4: playback/export copy choice only. When both the typed
   (.m4a) and legacy (.webm) copies exist, the newest store `modified`
   time is authoritative; unorderable differing copies surface a conflict.
   Reading never deletes, uploads, or touches the waiting list, and writing
   no longer cleans up the other name — the stale copy stays until the
   user resolves it. */
const NEW_MP4 = Buffer.concat([MP4, Buffer.from('new-recording')]);
const OLD_T = '2026-01-01T00:00:00.000Z';
const NEW_T = '2026-01-02T00:00:00.000Z';
const played = async state =>
  Buffer.from(await state.playedBlobs.at(-1).arrayBuffer()).toString('latin1');

test('B17 playback/export: newer legacy .webm copy wins over stale typed .m4a; nothing deleted', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4), '/records/line1.webm': fresh },
    cloudMeta: { '/records/line1.m4a': OLD_T, '/records/line1.webm': NEW_T },
  });
  assert.ok(await U.audio.url('line1', 'audio/mp4'), 'recording reopens');
  assert.equal(await played(state), NEW_MP4.toString('latin1'),
    'the newer legacy-named write plays, not the stale typed copy');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh, 'export returns the same authoritative copy');
  assert.deepEqual(state.removes, [], 'no deletion issued during playback/export');
  assert.deepEqual(state.uploads, [], 'no upload issued during playback/export');
  assert.equal(state.cloud.size, 2, 'the stale typed copy remains for the user to resolve');
});

test('B17 playback/export: newer typed .m4a copy wins over stale legacy .webm; nothing deleted', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': fresh, '/records/line1.webm': dataUrl('audio/mp4', MP4) },
    cloudMeta: { '/records/line1.m4a': NEW_T, '/records/line1.webm': OLD_T },
  });
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(await played(state), NEW_MP4.toString('latin1'), 'the newer typed copy plays');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh);
  assert.deepEqual(state.removes, [], 'no deletion issued during playback/export');
  assert.equal(state.cloud.size, 2, 'the stale legacy copy remains');
});

test('B17 playback/export: newest copy wins across stores, whichever name/store holds it', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const a = makeApp({
    cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) },
    cloudMeta: { '/records/line1.webm': OLD_T },
    cloud2: { '/records/line1.m4a': fresh },
    cloud2Meta: { '/records/line1.m4a': NEW_T },
  });
  assert.ok(await a.U.audio.url('line1', 'audio/mp4'));
  assert.equal(await played(a.state), NEW_MP4.toString('latin1'), 'typed copy in second store is newer and wins');
  assert.equal(await a.U.audio.fetchData('line1', 'audio/mp4'), fresh);
  assert.deepEqual(a.state.removes, []);

  const b = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) },
    cloudMeta: { '/records/line1.m4a': OLD_T },
    cloud2: { '/records/line1.webm': fresh },
    cloud2Meta: { '/records/line1.webm': NEW_T },
  });
  assert.ok(await b.U.audio.url('line1', 'audio/mp4'));
  assert.equal(await played(b.state), NEW_MP4.toString('latin1'),
    'legacy copy in second store is newer: modified time beats name/store order');
  assert.equal(await b.U.audio.fetchData('line1', 'audio/mp4'), fresh);
  assert.deepEqual(b.state.removes, []);
});

test('B17 playback/export: equal modified times with different bytes surface a conflict, delete nothing', async () => {
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4), '/records/line1.webm': dataUrl('audio/mp4', NEW_MP4) },
    cloudMeta: { '/records/line1.m4a': NEW_T, '/records/line1.webm': NEW_T },
  });
  assert.equal(await U.audio.url('line1', 'audio/mp4'), null, 'neither copy is silently played');
  assert.match(U.audio.note('line1'), /Two different copies/, 'conflict is surfaced to the user');
  assert.equal(state.playedBlobs.length, 0);
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), null, 'neither copy is silently exported');
  assert.match(U.audio.note('line1'), /Two different copies/);
  assert.deepEqual(state.removes, [], 'no deletion issued to resolve the conflict');
  assert.equal(state.cloud.size, 2, 'both copies remain');
});

test('B17 playback/export: missing modified times with different bytes surface a conflict', async () => {
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4), '/records/line1.webm': dataUrl('audio/mp4', NEW_MP4) },
  });
  assert.equal(await U.audio.url('line1', 'audio/mp4'), null);
  assert.match(U.audio.note('line1'), /Two different copies/);
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), null);
  assert.deepEqual(state.removes, []);
  assert.equal(state.cloud.size, 2);
});

test('B17 playback/export: identical bytes under both names are not a conflict', async () => {
  const sameCopy = dataUrl('audio/mp4', MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': sameCopy, '/records/line1.webm': sameCopy },
    cloudMeta: { '/records/line1.m4a': NEW_T, '/records/line1.webm': NEW_T },
  });
  assert.ok(await U.audio.url('line1', 'audio/mp4'), 'identical copies play');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), sameCopy);
  assert.equal(U.audio.note('line1'), '', 'no conflict note');
  assert.deepEqual(state.removes, []);
  assert.equal(state.cloud.size, 2);
});

test('B17 playback/export: line lost its type — newer of .m4a/.webm pair still wins, typed as MP4', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4), '/records/line1.webm': fresh },
    cloudMeta: { '/records/line1.m4a': OLD_T, '/records/line1.webm': NEW_T },
  });
  assert.ok(await U.audio.url('line1', undefined));
  assert.equal(await played(state), NEW_MP4.toString('latin1'));
  assert.equal(state.playedBlobs.at(-1).type, 'audio/mp4', 'never relabeled WebM');
  assert.equal(await U.audio.fetchData('line1', undefined), fresh);
  assert.deepEqual(state.removes, []);
});

test('B17 playback/export: newest waiting copy wins; reads leave the queue untouched', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) },
    cloudMeta: { '/records/line1.webm': NEW_T },
  });
  state.queue.push(
    { id: 1, nid: 'line1', data: dataUrl('audio/mp4', MP4) },
    { id: 2, nid: 'line1', data: fresh },
  );
  state.nextQueueId = 3;
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(await played(state), NEW_MP4.toString('latin1'), 'playback uses the newest waiting copy');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh, 'export uses the newest waiting copy');
  assert.equal(state.queue.length, 2, 'reads do not drop or cancel waiting copies');
  assert.deepEqual(state.removes, []);
  assert.deepEqual(state.uploads, []);
});

test('B17 scope: a verified write deletes nothing; the new copy wins playback/export by modified time', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) },
    cloudMeta: { '/records/line1.m4a': OLD_T },
  });
  state.now = Date.parse('2026-01-03T00:00:00.000Z');
  await U.audio.save('line1', fresh);
  await U.audio.idle();
  assert.equal(state.cloud.get('/records/line1.webm'), fresh,
    'new write lands on the legacy name the live version reads (gate still off)');
  assert.equal(state.cloud.has('/records/line1.m4a'), true,
    'write does not delete the other-name copy (no write-time cleanup)');
  assert.deepEqual(state.removes, [], 'no cleanup DELETE');
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(await played(state), NEW_MP4.toString('latin1'),
    'playback still returns the new recording: it is the newest copy');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh);
  assert.deepEqual(state.removes, [], 'playback/export delete nothing either');
});

test('B17 scope: with the writer gate flipped, a typed write also deletes nothing', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    typedPaths: true,
    cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) },
    cloudMeta: { '/records/line1.webm': OLD_T },
  });
  state.now = Date.parse('2026-01-03T00:00:00.000Z');
  await U.audio.save('line1', fresh);
  await U.audio.idle();
  assert.equal(state.cloud.get('/records/line1.m4a'), fresh, 'typed write lands on the typed name');
  assert.equal(state.cloud.has('/records/line1.webm'), true, 'stale legacy copy is left in place');
  assert.deepEqual(state.removes, [], 'no cleanup DELETE');
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(await played(state), NEW_MP4.toString('latin1'), 'newest copy plays');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh);
});

/* B17 rework #2 (restored in #4): deletion is separated from discovery. A DELETE is issued
   only for a file metadata says exists — never one blind DELETE per
   supported extension (that was 11 DELETEs to delete one recording). */
test('B17 delete: typed .m4a file — exactly 1 DELETE, discovery reads counted', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) } });
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), true);
  assert.deepEqual(state.removes, ['/records/line1.m4a'], 'exactly one DELETE, for the existing typed file');
  assert.deepEqual(state.metas, ['/records/line1.m4a', '/records/line1.webm'],
    'only the known typed + legacy names are checked');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: legacy .webm file — exactly 1 DELETE, 1 discovery read', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.webm': dataUrl('audio/webm', WEBM) } });
  assert.equal(await U.audio.remove('line1', undefined), true);
  assert.deepEqual(state.removes, ['/records/line1.webm'], 'exactly one DELETE');
  assert.deepEqual(state.metas, ['/records/line1.webm'], 'legacy name is the only known name');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: nonexistent recording — 0 DELETEs, discovery reads counted', async () => {
  const typed = makeApp();
  assert.equal(await typed.U.audio.remove('line1', 'audio/mp4'), true, 'already gone is success');
  assert.deepEqual(typed.state.removes, [], 'zero DELETEs for a recording that does not exist');
  assert.equal(typed.state.metas.length, 11,
    'known names miss, so the remaining supported extensions are checked by metadata only');
  assert.equal(new Set(typed.state.metas).size, 11, 'each supported extension checked once');

  const legacy = makeApp();
  assert.equal(await legacy.U.audio.remove('line1', undefined), true);
  assert.deepEqual(legacy.state.removes, [], 'zero DELETEs');
  assert.equal(legacy.state.metas.length, 11, 'full metadata discovery, still no DELETE');
});

test('B17 delete: typed file whose line lost its type is still found and deleted once', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) } });
  assert.equal(await U.audio.remove('line1', undefined), true);
  assert.deepEqual(state.removes, ['/records/line1.m4a'],
    'discovery finds the orphan typed file; exactly one DELETE');
  assert.equal(state.metas.length, 11, 'known legacy name missed, so all extensions were checked by metadata');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: typed and legacy copies both present — DELETE only those two', async () => {
  const { U, state } = makeApp({ cloud: {
    '/records/line1.m4a': dataUrl('audio/mp4', MP4),
    '/records/line1.webm': dataUrl('audio/mp4', MP4),
  } });
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), true);
  assert.deepEqual(state.removes, ['/records/line1.m4a', '/records/line1.webm'],
    'one DELETE per existing copy, none for absent extensions');
  assert.equal(state.metas.length, 2, 'no wider discovery once known copies exist');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: discovery failure issues no DELETE and reports failure', async () => {
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) },
    metaError: 'network',
  });
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), false,
    'cannot prove what exists, so deletion does not claim success');
  assert.deepEqual(state.removes, [], 'zero DELETEs when discovery fails');
  assert.equal(state.cloud.size, 1, 'the recording is left in place');
});
