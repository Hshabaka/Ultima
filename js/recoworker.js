/* Whisper engine worker: holds the model and transcribes 16 kHz mono PCM chunks off the main thread. */
'use strict';
var instance = 0, allText = [], lines = 0, segLines = 0, raw = [];
var ready = false, queue = [];
var Module = {
  /* The runtime keeps the print hook it sees while loading, so the line collector must be defined here, not later.
     The engine prints one line per segment: "[00:00:00.000 --> 00:00:05.000]   text" */
  print: function (t) {
    var m = /^\[[0-9:.]+ --> [0-9:.]+\]\s*(.*)$/.exec(t);
    lines++;
    if (raw.length < 4) raw.push(String(t).slice(0, 60));
    if (m) { segLines++; if (m[1]) allText.push(m[1]); }
  },
  printErr: function () {},
  onRuntimeInitialized: function () {

    ready = true;
    for (var i = 0; i < queue.length; i++) handle(queue[i]);
    queue = [];
  },
  onAbort: function (what) {
    self.postMessage({ type: 'error', error: 'engine aborted: ' + what });
  }
};
importScripts('vendor/whisper.js');

/* The wasm runtime sets up HEAP8/FS asynchronously; messages that arrive before
   it is ready must wait, otherwise FS writes crash on an uninitialized heap.
   The hooks live in the Module literal above so the glue always sees them. */

self.onmessage = function (e) {
  if (!ready) { queue.push(e); return; }
  handle(e);
};

function handle(e) {
  var m = e.data || {};
  try {
    if (m.type === 'model') {
      Module.FS_createDataFile('/', 'whisper.bin', new Uint8Array(m.buf), true, true);
      instance = Module.init('whisper.bin');
      if (!instance) throw new Error('init');
      Module.FS_unlink('/whisper.bin');   /* the engine holds its own copy; drop the file copy to save memory */
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'pcm') {
      if (!instance) throw new Error('no model');
      allText = []; lines = 0; segLines = 0; raw = [];
      var t0 = Date.now(), pcm = new Float32Array(m.buf), secs = pcm.length / 16000;
      /* The model is trained for short windows: a clip under 29 s uses a window of its own length (50 steps per second, plus margin); longer audio uses the full 30 s window. */
      var ctx = secs < 29 ? Math.min(1500, Math.round(secs * 50) + 32) : 0;
      Module.full_default(instance, pcm, m.lang || 'auto', 1, false, ctx);
      self.postMessage({ type: 'text', text: allText.join(' ').trim(), info: { secs: Math.round(secs * 10) / 10, ctx: ctx, ms: Date.now() - t0, segs: allText.length, seglines: segLines, lines: lines, raw: raw.join(' / '), mb: Math.round(Module.HEAPU8.length / 1048576) } });
    }
  } catch (err) {
    self.postMessage({ type: 'error', error: String(err && err.message || err) });
  }
};

