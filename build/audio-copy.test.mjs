import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

/* B17 rework #5: playback/export copy choice only, built on the published
   write/delete/queue code with no change to it. When two differing copies
   of a recording exist, url()/fetchData() use the authoritative one (the
   newest waiting copy, else the cloud copy with the newest modified time);
   differing copies that cannot be ordered surface a conflict and neither
   is played or exported. Playback/export never upload or delete: the fake
   stores throw if either is attempted. Synthetic data only. */

const source = readFileSync(new URL('../js/audio.js', import.meta.url), 'utf8');
const du = (mime, text) => 'data:' + mime + ';base64,' + Buffer.from(text, 'binary').toString('base64');
const MP4 = '\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00M4A mp42AAC-BYTES';

function makeAudio() {
  const state = { queue: [], stores: [], blobs: [], writes: 0, listeners: [] };
  const Ultima = {
    store: { queueAll: async () => state.queue },
    session: { changing: false, signedIn: () => true, active: () => state.stores },
    sync: { isPaused: () => false, recountAudio: async () => {} },
    blob: {
      toBytes: dataUrl => new Uint8Array(Buffer.from(String(dataUrl).slice(String(dataUrl).indexOf(',') + 1), 'base64')),
    },
  };
  const sandbox = {
    /* Current main (#317) audio.js registers window/document listeners at load
       (online/pagehide/freeze/visibilitychange clear local proofs); the harness
       must provide them and verify the registration, not just stub silently. */
    window: { Ultima, addEventListener: (type, fn) => state.listeners.push(['window', type, typeof fn]) },
    document: { querySelectorAll: () => [], visibilityState: 'visible',
      addEventListener: (type, fn) => state.listeners.push(['document', type, typeof fn]) },
    navigator: { onLine: true },
    Blob,
    URL: { createObjectURL: blob => { state.blobs.push(blob); return 'blob:fake-' + state.blobs.length; } },
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    console,
  };
  sandbox.window.crypto = undefined;
  runInNewContext(source, sandbox);
  assert.deepEqual(state.listeners, [
    ['window', 'online', 'function'], ['window', 'pagehide', 'function'],
    ['document', 'freeze', 'function'], ['document', 'visibilitychange', 'function'],
  ], 'audio.js registers its load-time window/document listeners');
  const store = (id, copy) => ({
    id,
    api: {
      download: async () => {
        if (!copy) throw Object.assign(new Error('nf'), { kind: 'notfound' });
        if (copy.throwKind) throw Object.assign(new Error(copy.throwKind), { kind: copy.throwKind });
        return copy;
      },
      upload: async () => { state.writes++; throw new Error('playback/export must not upload'); },
      remove: async () => { state.writes++; throw new Error('playback/export must not delete'); },
    },
  });
  return { audio: Ultima.audio, state, store };
}

async function played(audio, state, id) {
  const url = await audio.url(id);
  if (!url) return null;
  const blob = state.blobs[state.blobs.length - 1];
  return { type: blob.type, text: Buffer.from(await blob.arrayBuffer()).toString('binary') };
}

test('B17: differing cloud copies play/export the newest by modified time, either store order', async () => {
  const { audio, state, store } = makeAudio();
  state.stores = [
    store('dbx', { text: du('audio/webm', 'OLD'), modified: '2026-12-19T01:00:00Z' }),
    store('od', { text: du('audio/webm', 'NEW'), modified: '2026-12-19T02:00:00Z' }),
  ];
  assert.equal((await played(audio, state, 'r1')).text, 'NEW');
  assert.equal(await audio.fetchData('r1'), du('audio/webm', 'NEW'));
  state.stores.reverse();
  assert.equal((await played(audio, state, 'r1')).text, 'NEW');
  assert.equal(state.writes, 0);
});

test('B17: differing copies with equal or missing modified times conflict; neither plays or exports', async () => {
  const { audio, state, store } = makeAudio();
  for (const copies of [
    [{ text: du('audio/webm', 'AAA'), modified: '2026-12-19T01:00:00Z' },
     { text: du('audio/webm', 'BBB'), modified: '2026-12-19T01:00:00Z' }],
    [{ text: du('audio/webm', 'AAA') },
     { text: du('audio/webm', 'BBB'), modified: '2026-12-19T01:00:00Z' }],
  ]) {
    state.stores = [store('dbx', copies[0]), store('od', copies[1])];
    assert.equal(await audio.url('r2'), null);
    assert.match(audio.note('r2'), /Two different copies/);
    assert.equal(await audio.fetchData('r2'), null);
    assert.match(audio.note('r2'), /Nothing was deleted/);
  }
  assert.equal(state.writes, 0, 'conflict deletes nothing');
});

test('B17: newest waiting copy wins over older duplicate and cloud; identical/single/missing copies unchanged', async () => {
  const { audio, state, store } = makeAudio();
  state.queue = [
    { id: 1, nid: 'r3', data: du('audio/webm', 'WAIT-OLD') },
    { id: 2, nid: 'r3', data: du('audio/webm', 'WAIT-NEW') },
  ];
  state.stores = [store('dbx', { text: du('audio/webm', 'CLOUD'), modified: '2026-12-19T03:00:00Z' })];
  assert.equal((await played(audio, state, 'r3')).text, 'WAIT-NEW');
  assert.equal(await audio.fetchData('r3'), du('audio/webm', 'WAIT-NEW'));

  state.queue = [];
  state.stores = [
    store('dbx', { text: du('audio/webm', 'SAME'), modified: '2026-12-19T01:00:00Z' }),
    store('od', { text: du('audio/webm', 'SAME'), modified: '2026-12-19T01:00:00Z' }),
  ];
  assert.equal((await played(audio, state, 'r4')).text, 'SAME');

  state.stores = [store('dbx', null), store('od', { text: du('audio/webm', 'ONLY'), modified: '2026-12-19T01:00:00Z' })];
  assert.equal((await played(audio, state, 'r5')).text, 'ONLY');

  state.stores = [store('dbx', null), store('od', null)];
  assert.equal(await audio.url('r6'), null);
  assert.equal(audio.note('r6'), 'The audio is not in your cloud.');
  assert.equal(await audio.fetchData('r6'), null);

  state.stores = [store('dbx', { throwKind: 'network' })];
  assert.equal(await audio.url('r7'), null);
  assert.equal(audio.note('r7'), 'No connection. The audio is in your cloud.');
  assert.equal(state.writes, 0);
});

test('B17: non-WebM (MP4/AAC) bytes under the live .webm name play and export as audio/mp4', async () => {
  const { audio, state, store } = makeAudio();
  state.stores = [store('dbx', { text: du('audio/webm', MP4), modified: '2026-12-19T01:00:00Z' })];
  const p = await played(audio, state, 'r8');
  assert.equal(p.type, 'audio/mp4');
  assert.equal(p.text, MP4);
  assert.equal(await audio.fetchData('r8'), du('audio/mp4', MP4));
  /* A waiting Safari copy already typed mp4 keeps its type and bytes. */
  state.queue = [{ id: 1, nid: 'r9', data: du('audio/mp4', MP4) }];
  assert.equal((await played(audio, state, 'r9')).type, 'audio/mp4');
  assert.equal(await audio.fetchData('r9'), du('audio/mp4', MP4));
  assert.equal(state.writes, 0);
});
