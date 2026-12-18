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

function makeApp() {
  const state = {
    now: 1_000_000,
    queue: [],            /* waiting recordings: { id, nid, data } */
    nextQueueId: 1,
    cloud: new Map(),     /* path -> data URL the fake store holds */
    uploads: [],          /* every upload path, in order */
    downloads: [],        /* every download path, in order */
    removes: [],          /* every remove path, in order */
    playedBlobs: [],      /* blobs handed to URL.createObjectURL */
    tracks: [],
  };

  const api = {
    upload: async (path, data) => {
      state.uploads.push(path);
      if (state.cloud.has(path)) { const e = new Error('conflict'); e.kind = 'conflict'; throw e; }
      state.cloud.set(path, data);
      return { rev: 'r1' };            /* no hash: audio.js reads back to check */
    },
    meta: async path => (state.cloud.has(path) ? { rev: 'r1' } : null),
    download: async path => {
      state.downloads.push(path);
      if (!state.cloud.has(path)) { const e = new Error('not found'); e.kind = 'notfound'; throw e; }
      return { text: state.cloud.get(path), rev: 'r1' };
    },
    remove: async path => {
      state.removes.push(path);
      if (!state.cloud.has(path)) { const e = new Error('not found'); e.kind = 'notfound'; throw e; }
      state.cloud.delete(path);
    },
  };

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
    /* Safari-shaped: asking for WebM/Opus throws; the default recorder is MP4. */
    MediaRecorder: class {
      constructor(stream, options) {
        if (options && /webm/.test(options.mimeType || '')) throw new Error('NotSupportedError');
        this.stream = stream;
        this.mimeType = 'audio/mp4';
        this.state = 'inactive';
      }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        if (this.ondataavailable) this.ondataavailable({ data: new Blob(['mp4-bytes'], { type: 'audio/mp4' }) });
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
    list: async () => [],
  };
  Ultima.session = {
    changing: false,
    signedIn: () => true,
    active: () => [{ id: 'fake', api }],
  };
  runInNewContext(audioSource, sandbox);
  runInNewContext(recordSource, sandbox);
  Ultima.el = () => { throw new Error('no DOM in this test'); };
  runInNewContext(zipSource, sandbox);
  runInNewContext(formatSource, sandbox);
  runInNewContext(backupSource, sandbox);
  return { U: Ultima, state };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('B17: Safari-shaped audio/mp4 recording is stored as .m4a with its type and reopens/plays as audio/mp4', async () => {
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
  assert.deepEqual(state.uploads, ['/records/line1.m4a'], 'stored under the correct extension, not .webm');
  assert.match(state.cloud.get('/records/line1.m4a'), /^data:audio\/mp4;base64,/,
    'stored copy carries the audio/mp4 type');
  assert.equal(state.queue.length, 0, 'waiting copy removed after the checked upload');

  /* Reopen: nothing waiting on this device, playback fetches from the cloud. */
  const url = await U.audio.url('line1', doneArg.mime);
  assert.ok(url, 'recording reopens from the cloud');
  assert.equal(state.downloads.at(-1), '/records/line1.m4a', 'reopened from the .m4a path');
  assert.equal(state.playedBlobs.at(-1).type, 'audio/mp4', 'playback blob is typed audio/mp4, not audio/webm');

  /* Deleting removes the .m4a file (and tolerates the legacy .webm name). */
  assert.equal(await U.audio.remove('line1', doneArg.mime), true);
  assert.equal(state.cloud.size, 0, 'cloud copy deleted');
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

test('B17: backup export/import keeps an audio/mp4 recording as .m4a / audio/mp4', () => {
  const { U } = makeApp();
  const mp4 = 'data:audio/mp4;base64,' + Buffer.from('mp4-bytes').toString('base64');
  const snapshot = {
    files: [{ path: '/nodes/line1.json', content: JSON.stringify(
      { v: 1, id: 'line1', parent: null, title: 'Voice', a: { dur: 2, mime: 'audio/mp4' } }) }],
    queue: [{ nid: 'line1', data: mp4 }],
  };
  const built = U.backup.build('full', snapshot, new Date(2026, 11, 19),
    { recordings: [{ id: 'line2', bytes: new Uint8Array([1, 2, 3]), mime: 'audio/mp4' }] });
  assert.deepEqual([...built.manifest.raw.queue.map(q => q.entry)], ['raw/queue/line1.m4a'],
    'waiting recording exported under .m4a');
  assert.deepEqual([...built.manifest.recordings.map(r => r.entry)], ['recordings/line2.m4a'],
    'fetched cloud recording exported under .m4a');
  const imported = U.backup.parseImport(built.bytes);
  assert.deepEqual([...imported.queue.map(q => q.data)],
    [mp4, 'data:audio/mp4;base64,' + Buffer.from([1, 2, 3]).toString('base64')],
    'import restores both recordings with their audio/mp4 type intact');
});
