/* Whisper engine worker: holds the model and transcribes 16 kHz mono PCM chunks off the main thread. */
'use strict';
var instance = 0, lastLine = '', allText = [];
var ready = false, queue = [];
var Module = {
  print: function (t) { lastLine = t; },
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

Module.print = function (t) {
  /* engine prints one line per segment: "[00:00:00.000 --> 00:00:05.000]   text" */
  var m = /^\[[0-9:.]+ --> [0-9:.]+\]\s*(.*)$/.exec(t);
  if (m) allText.push(m[1]);
};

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
      self.postMessage({ type: 'ready' });
    } else if (m.type === 'pcm') {
      if (!instance) throw new Error('no model');
      allText = [];
      Module.full_default(instance, new Float32Array(m.buf), m.lang || 'auto', 1, false);
      self.postMessage({ type: 'text', text: allText.join(' ').trim() });
    }
  } catch (err) {
    self.postMessage({ type: 'error', error: String(err && err.message || err) });
  }
};

