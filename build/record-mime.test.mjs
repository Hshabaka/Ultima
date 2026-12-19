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
    uploads: [],          /* every upload path, in order */
    downloads: [],        /* every download path, in order */
    removes: [],          /* every remove path, in order */
    metas: [],            /* every metadata (discovery) path, in order */
    playedBlobs: [],      /* blobs handed to URL.createObjectURL */
    tracks: [],
  };

  const makeApi = cloud => ({
    upload: async (path, data) => {
      state.uploads.push(path);
      if (cloud.has(path)) { const e = new Error('conflict'); e.kind = 'conflict'; throw e; }
      cloud.set(path, data);
      return { rev: 'r1' };            /* no hash: audio.js reads back to check */
    },
    meta: async path => {
      state.metas.push(path);
      if (opts.metaError) { const e = new Error('no connection'); e.kind = opts.metaError; throw e; }
      return cloud.has(path) ? { rev: 'r1' } : null;
    },
    download: async path => {
      state.downloads.push(path);
      if (!cloud.has(path)) { const e = new Error('not found'); e.kind = 'notfound'; throw e; }
      return { text: cloud.get(path), rev: 'r1' };
    },
    remove: async path => {
      state.removes.push(path);
      if (opts.removeError) { const e = new Error('no connection'); e.kind = opts.removeError; throw e; }
      if (!cloud.has(path)) { const e = new Error('not found'); e.kind = 'notfound'; throw e; }
      cloud.delete(path);
    },
  });
  const api = makeApi(state.cloud);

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
      ? [{ id: 'fake', api }, { id: 'fake2', api: makeApi(state.cloud2) }]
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

  /* Deleting a recording whose type is known costs exactly one request:
     a direct DELETE of the writer's name, no discovery round. */
  state.metas.length = 0;
  state.removes.length = 0;
  assert.equal(await U.audio.remove('line1', doneArg.mime), true);
  assert.equal(state.cloud.size, 0, 'cloud copy deleted');
  assert.deepEqual(state.removes, ['/records/line1.webm'],
    'exactly one DELETE, for the existing legacy-named file');
  assert.deepEqual(state.metas, [], 'no metadata discovery when the type is known');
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

/* B17 rework #3: a stale copy must not shadow the new write, and deleting a
   recording of known type costs one request. Request counts below are
   DELETE attempts (state.removes) + metadata checks (state.metas).
   Before: typed delete 2 meta + 1 DELETE, legacy 1 meta + 1 DELETE,
   absent (typed or legacy) 11 meta, and a stale typed copy was read over a
   new legacy-named write. */
const NEW_MP4 = Buffer.concat([MP4, Buffer.from('new-recording')]);

test('B17 stale: old typed .m4a copy does not shadow the new write; new wins and stale is cleaned', async () => {
  const stale = dataUrl('audio/mp4', MP4);
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({ cloud: { '/records/line1.m4a': stale } });
  await U.audio.save('line1', fresh);
  await U.audio.idle();
  assert.equal(state.cloud.get('/records/line1.webm'), fresh,
    'new write lands on the legacy name the live version reads (gate still off)');
  assert.equal(state.cloud.has('/records/line1.m4a'), false,
    'stale typed copy deleted after the verified write, so it cannot be read over the new one');
  assert.deepEqual(state.removes, ['/records/line1.m4a'], 'one cleanup DELETE for the stale copy');
  const url = await U.audio.url('line1', 'audio/mp4');
  assert.ok(url, 'recording reopens');
  assert.equal(Buffer.from(await state.playedBlobs.at(-1).arrayBuffer()).toString('latin1'),
    NEW_MP4.toString('latin1'), 'playback is the new recording, not the stale copy');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh, 'export fetch also returns the new recording');
});

test('B17 stale: with the writer gate flipped, new typed .m4a wins over stale legacy .webm and cleans it', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    typedPaths: true,
    cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) },
  });
  await U.audio.save('line1', fresh);
  await U.audio.idle();
  assert.deepEqual([...state.cloud.keys()], ['/records/line1.m4a'],
    'only the new typed copy remains; the stale legacy copy is cleaned');
  assert.equal(state.cloud.get('/records/line1.m4a'), fresh);
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(Buffer.from(await state.playedBlobs.at(-1).arrayBuffer()).toString('latin1'),
    NEW_MP4.toString('latin1'), 'playback is the new typed recording');
  /* And deleting it is one request. */
  state.removes.length = 0; state.metas.length = 0;
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), true);
  assert.deepEqual(state.removes, ['/records/line1.m4a'], 'typed delete: exactly 1 request');
  assert.deepEqual(state.metas, [], 'no discovery checks');
  assert.equal(state.cloud.size, 0);
});

test('B17 stale: typed copy in a second store wins over stale legacy copy in the first', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) },
    cloud2: { '/records/line1.m4a': fresh },
  });
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(Buffer.from(await state.playedBlobs.at(-1).arrayBuffer()).toString('latin1'),
    NEW_MP4.toString('latin1'), 'name precedence beats store order');
  assert.equal(await U.audio.fetchData('line1', 'audio/mp4'), fresh);
});

test('B17 stale: newest waiting copy wins; older duplicates never upload over it', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp();
  state.queue.push(
    { id: 1, nid: 'line1', data: dataUrl('audio/mp4', MP4) },
    { id: 2, nid: 'line1', data: fresh },
  );
  state.nextQueueId = 3;
  assert.ok(await U.audio.url('line1', 'audio/mp4'));
  assert.equal(Buffer.from(await state.playedBlobs.at(-1).arrayBuffer()).toString('latin1'),
    NEW_MP4.toString('latin1'), 'playback uses the newest waiting copy');
  await U.audio.flush();
  await U.audio.idle();
  assert.deepEqual(state.uploads, ['/records/line1.webm'], 'only the newest copy uploads, once');
  assert.equal(state.cloud.get('/records/line1.webm'), fresh, 'cloud holds the new recording');
  assert.equal(state.queue.length, 0, 'older duplicate dropped after the verified upload');
});

test('B17 stale: legacy device-store leftover does not overwrite a newer waiting copy', async () => {
  const fresh = dataUrl('audio/mp4', NEW_MP4);
  const { U, state } = makeApp({
    oldFiles: [{ path: '/records/line1.webm', content: dataUrl('audio/mp4', MP4) }],
  });
  state.queue.push({ id: 1, nid: 'line1', data: fresh });
  state.nextQueueId = 2;
  await U.audio.flush();
  await U.audio.idle();
  assert.equal(state.cloud.get('/records/line1.webm'), fresh,
    'the waiting new recording wins; the migrated leftover never uploads over it');
  assert.deepEqual(state.uploads, ['/records/line1.webm'], 'one upload');
  assert.deepEqual(state.removedPaths, ['/records/line1.webm'], 'leftover dropped, not migrated');
  assert.equal(state.queue.length, 0);
});

test('B17 delete: known type, normal case — exactly 1 request, 0 checks', async () => {
  /* Written by the current writer: MP4 bytes on the legacy name. */
  const { U, state } = makeApp({ cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) } });
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), true);
  assert.deepEqual(state.removes, ['/records/line1.webm'], 'one direct DELETE');
  assert.deepEqual(state.metas, [], 'zero metadata checks');
  assert.equal(state.cloud.size, 0);

  const webm = makeApp({ cloud: { '/records/line1.webm': dataUrl('audio/webm', WEBM) } });
  assert.equal(await webm.U.audio.remove('line1', 'audio/webm'), true);
  assert.deepEqual(webm.state.removes, ['/records/line1.webm'], 'known WebM: one direct DELETE');
  assert.deepEqual(webm.state.metas, []);
});

test('B17 delete: legacy line (no type) — exactly 1 request', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.webm': dataUrl('audio/webm', WEBM) } });
  assert.equal(await U.audio.remove('line1', undefined), true);
  assert.deepEqual(state.removes, ['/records/line1.webm'], 'one direct DELETE');
  assert.deepEqual(state.metas, [], 'zero metadata checks');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: absent recording with known type — at most 2 requests, no scan', async () => {
  const typed = makeApp();
  assert.equal(await typed.U.audio.remove('line1', 'audio/mp4'), true, 'already gone is success');
  assert.deepEqual(typed.state.removes, ['/records/line1.webm', '/records/line1.m4a'],
    'writer name, then the other known name only on notfound');
  assert.deepEqual(typed.state.metas, [], 'zero metadata checks (was 11)');

  const webm = makeApp();
  assert.equal(await webm.U.audio.remove('line1', 'audio/webm'), true);
  assert.deepEqual(webm.state.removes, ['/records/line1.webm'], 'known WebM absent: 1 request');
  assert.deepEqual(webm.state.metas, []);
});

test('B17 delete: copy under the other known name (across the gate flip) is still removed', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) } });
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), true);
  assert.deepEqual(state.removes, ['/records/line1.webm', '/records/line1.m4a'],
    'notfound on the writer name falls through to the typed name');
  assert.deepEqual(state.metas, [], 'still no discovery checks');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: typed file whose line lost its type is still found (discovery only then)', async () => {
  const { U, state } = makeApp({ cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) } });
  assert.equal(await U.audio.remove('line1', undefined), true);
  assert.deepEqual(state.removes, ['/records/line1.webm', '/records/line1.m4a'],
    'legacy DELETE misses, discovery finds the orphan, one DELETE removes it');
  assert.equal(state.metas.length, 10, 'metadata checks only in the lost-type case');
  assert.equal(state.cloud.size, 0);
});

test('B17 delete: absent recording with lost type — bounded discovery, no blind DELETEs', async () => {
  const { U, state } = makeApp();
  assert.equal(await U.audio.remove('line1', undefined), true, 'already gone is success');
  assert.deepEqual(state.removes, ['/records/line1.webm'], 'only the legacy DELETE is attempted');
  assert.equal(state.metas.length, 10,
    'the other supported extensions are checked by metadata only (no listing API exists)');
});

test('B17 delete: DELETE failure reports failure and keeps the recording', async () => {
  const { U, state } = makeApp({
    cloud: { '/records/line1.webm': dataUrl('audio/mp4', MP4) },
    removeError: 'network',
  });
  assert.equal(await U.audio.remove('line1', 'audio/mp4'), false,
    'a failed DELETE does not claim success');
  assert.deepEqual(state.removes, ['/records/line1.webm'], 'one attempt, no discovery fallback');
  assert.deepEqual(state.metas, []);
  assert.equal(state.cloud.size, 1, 'the recording is left in place');
});

test('B17 delete: discovery failure (lost type) reports failure, orphan kept', async () => {
  const { U, state } = makeApp({
    cloud: { '/records/line1.m4a': dataUrl('audio/mp4', MP4) },
    metaError: 'network',
  });
  assert.equal(await U.audio.remove('line1', undefined), false,
    'cannot prove what exists, so deletion does not claim success');
  assert.deepEqual(state.removes, ['/records/line1.webm'], 'no DELETE for unproven names');
  assert.equal(state.cloud.size, 1, 'the orphan is left in place');
});
