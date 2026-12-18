import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

/* B18: an injected MediaRecorder error must go through one cleanup path —
   tracks released, timer cleared, pending state dropped, a retryable failure
   shown, and the partial recording never saved as a success. A new recording
   afterwards must start, stop and save exactly once. Synthetic fakes only. */

const source = readFileSync(new URL('../js/record.js', import.meta.url), 'utf8');

function makeRecorder() {
  const state = {
    now: 1_000_000,
    recorders: [],       /* every fake MediaRecorder created */
    tracks: [],          /* every fake mic track handed out */
    timers: new Map(),   /* id -> callback, so a leaked timer is visible */
    saves: [],           /* U.audio.save calls: [id, dataUrl] */
    nextTimer: 1,
  };

  class FakeMediaRecorder {
    constructor(stream) {
      this.stream = stream;
      this.mimeType = 'audio/webm;codecs=opus';
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onstop = null;
      this.onerror = null;
      this.stopCalls = 0;
      state.recorders.push(this);
    }
    start() { this.state = 'recording'; }
    stop() {
      this.stopCalls++;
      if (this.state === 'inactive') throw new Error('InvalidStateError');
      this.state = 'inactive';
      if (this.ondataavailable) this.ondataavailable({ data: new Blob(['chunk']) });
      if (this.onstop) this.onstop();
    }
    /* A mid-recording failure: the error event fires, no stop event follows
       on its own (the browser may still deliver one late — tests fire the
       captured handler themselves to prove it cannot save the partial). */
    injectError() {
      this.state = 'inactive';
      if (this.onerror) this.onerror({ error: new Error('synthetic recorder failure') });
    }
    emitData(text) {
      if (this.ondataavailable) this.ondataavailable({ data: new Blob([text]) });
    }
  }

  const Ultima = {
    session: { changing: false },
    blob: { fromBlob: async blob => 'data:audio/webm;base64,' + blob.size },
    audio: {
      save: async (id, dataUrl) => { state.saves.push([id, dataUrl]); },
      url: async () => null,
      fail: () => {},
    },
  };

  const sandbox = {
    window: { Ultima },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          const track = { stopped: 0, stop() { this.stopped++; } };
          state.tracks.push(track);
          return { getTracks: () => [track] };
        },
      },
    },
    MediaRecorder: FakeMediaRecorder,
    document: { getElementById: () => null, querySelector: () => null },
    Blob,
    URL,
    Audio: class {},
    Date: { now: () => state.now },
    setInterval: fn => { const id = state.nextTimer++; state.timers.set(id, fn); return id; },
    clearInterval: id => { state.timers.delete(id); },
  };
  runInNewContext(source, sandbox);
  return { record: Ultima.record, state };
}

const hooks = log => ({
  redraw: () => log.push('redraw'),
  done: a => log.push('done:' + a.dur),
  fail: () => log.push('fail'),
});
const flush = () => new Promise(resolve => setImmediate(resolve));

test('B18: recorder error releases mic/timer/state, fails retryably, saves no partial; new recording saves once', async () => {
  const { record, state } = makeRecorder();
  const log = [];

  record.start({ id: 'line1' }, hooks(log));
  await flush();
  assert.equal(record.recording(), 'line1');
  assert.equal(record.isBusy(), true);
  assert.equal(state.timers.size, 1, 'timer running while recording');

  const mr = state.recorders[0];
  const lateOnStop = mr.onstop;      /* a stop event delivered after the error */
  const staleOnError = mr.onerror;   /* a duplicate/stale error delivery */
  state.now += 3000;
  mr.emitData('partial-audio');
  mr.injectError();
  await flush();

  assert.deepEqual(log, ['redraw', 'fail'], 'exactly one retryable failure, no done');
  assert.equal(state.tracks[0].stopped, 1, 'mic track released');
  assert.equal(state.timers.size, 0, 'timer cleared');
  assert.equal(record.recording(), null, 'pending recording state cleared');
  assert.equal(record.isBusy(), false, 'not busy: a retry can start');
  assert.deepEqual(state.saves, [], 'partial recording was not saved');

  /* Late/duplicate events from the dead recorder must not save or re-fail. */
  if (lateOnStop) lateOnStop();
  if (staleOnError) staleOnError({ error: new Error('duplicate') });
  record.stop();                     /* user tapping stop after the error is a no-op */
  await flush();
  assert.deepEqual(log, ['redraw', 'fail'], 'no second failure, no done from late events');
  assert.deepEqual(state.saves, [], 'late stop event did not save the partial');

  /* A brand-new recording starts, stops and saves exactly once. */
  record.start({ id: 'line1' }, hooks(log));
  await flush();
  assert.equal(record.recording(), 'line1', 'new recording started after the error');
  assert.equal(state.recorders.length, 2);
  state.now += 2000;
  record.stop();
  await flush();
  assert.deepEqual(log, ['redraw', 'fail', 'redraw', 'done:2']);
  assert.equal(state.saves.length, 1, 'exactly one successful save overall');
  assert.equal(state.saves[0][0], 'line1');
  assert.equal(state.tracks[1].stopped, 1, 'second mic track released on stop');
  assert.equal(state.timers.size, 0, 'no timer left behind');
  assert.equal(record.isBusy(), false);
});

test('B18: error while a stop is already in flight still fails once and saves nothing', async () => {
  const { record, state } = makeRecorder();
  const log = [];
  record.start({ id: 'line2' }, hooks(log));
  await flush();
  const mr = state.recorders[0];
  const pendingOnStop = mr.onstop;
  mr.stop = function () { this.stopCalls++; this.state = 'inactive'; };  /* stop event deferred */
  state.now += 2000;
  mr.emitData('audio');
  record.stop();
  mr.injectError();
  if (pendingOnStop) pendingOnStop();   /* the deferred stop event arrives after the error */
  await flush();
  assert.deepEqual(log, ['redraw', 'fail']);
  assert.deepEqual(state.saves, [], 'partial not saved as success');
  assert.equal(state.tracks[0].stopped, 1);
  assert.equal(state.timers.size, 0);
  assert.equal(record.isBusy(), false);
});
