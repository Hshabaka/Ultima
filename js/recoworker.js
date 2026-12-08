/* Whisper engine worker: holds the model and transcribes 16 kHz mono PCM chunks off the main thread. */
'use strict';
var Module = {
  print: function (t) { lastLine = t; },
  printErr: function () {}
};
importScripts('vendor/whisper.js');

var instance = 0, lastLine = '', allText = [];

Module.print = function (t) {
  /* engine prints one line per segment: "[00:00:00.000 --> 00:00:05.000]   text" */
  var m = /^\[[0-9:.]+ --> [0-9:.]+\]\s*(.*)$/.exec(t);
  if (m) allText.push(m[1]);
};

self.onmessage = function (e) {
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
