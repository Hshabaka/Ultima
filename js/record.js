/* Voice records: a line carries a recording ({ t: 'rec', a: { dur, tx } }); the audio lives at /records/<line id>.webm
   and syncs like every other file. Recording is Opus in WebM (mono, 24 kbps). Transcription runs on the device:
   a quantized Whisper model (~167 MB, Egyptian Arabic small) is fetched once, checked, and kept in the 'whisper-v2' cache (outside the app
   files, so app updates never re-download it); the engine is a Web Worker so the page stays alive while it runs. */
(function () {
  'use strict';
  var U = window.Ultima;

  var MODEL = {
    url: 'https://huggingface.co/AshrafMMahdy/futo-egyptian-arabic-models/resolve/main/small_egy_acft_q5_0.bin',
    size: 175209680,
    sha256: '1b43329c3a6059da9bfd4643bb64d96688f71589c9a9eca199c695e5611928db',
    cache: 'whisper-v2',
    key: 'whisper-egy-small-q5_0',
    old: 'whisper-v1'   /* the first model (general small): removed so it does not sit on the phone */
  };
  var modelOverride = new URLSearchParams(location.search).get('model');
  if (modelOverride) MODEL.url = modelOverride;

  /* ============ Recording ============ */
  var rec = null;   /* { id, mr, stream, chunks, t0, hooks, timer } */

  function fmt(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  function tick() {
    if (!rec) return;
    var s = document.getElementById('rectime-' + rec.id);
    if (s) s.textContent = fmt((Date.now() - rec.t0) / 1000);
  }

  function cleanup() {
    if (rec && rec.stream) rec.stream.getTracks().forEach(function (t) { t.stop(); });
    clearInterval(rec && rec.timer);
    rec = null;
  }

  /* Start recording into line node. hooks: { redraw, done(a), fail() } */
  function start(node, hooks) {
    if (rec) return hooks.fail();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return hooks.fail();
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } }).then(function (stream) {
      var mr;
      try {
        mr = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24000 });
      } catch (e) {
        try { mr = new MediaRecorder(stream); } catch (e2) { stream.getTracks().forEach(function (t) { t.stop(); }); return hooks.fail(); }
      }
      rec = { id: node.id, mr: mr, stream: stream, chunks: [], t0: Date.now(), hooks: hooks };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) rec.chunks.push(e.data); };
      mr.onstop = finish;
      mr.start(1000);
      rec.timer = setInterval(tick, 500);
      hooks.redraw();
    }, function () { hooks.fail(); });
  }

  function finish() {
    var r = rec;
    if (!r) return;
    var blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
    var dur = Math.round((Date.now() - r.t0) / 1000);
    var hooks = r.hooks, id = r.id;
    cleanup();
    if (!blob.size || dur < 1) return hooks.fail();
    U.blob.fromBlob(blob).then(function (dataUrl) {
      return U.data.save('/records/' + id + '.webm', dataUrl).then(function () { hooks.done({ dur: dur, tx: '' }); });
    }, function () { hooks.fail(); });
  }

  function stop() { if (rec) { try { rec.mr.stop(); } catch (e) { cleanup(); rec && rec.hooks.fail(); } } }

  /* ============ Playback ============ */
  var play = null;  /* { id, audio, hooks } */

  function stopPlay() {
    if (play) { play.audio.pause(); var h = play.hooks; play = null; h.redraw(); }
  }

  /* Move the progress bar and clock of the playing record without redrawing the page. */
  function paint(id, cur, dur) {
    var b = document.querySelector('[data-rb="' + id + '"] i'), t = document.querySelector('[data-rt="' + id + '"]');
    if (b) b.style.width = (dur ? Math.min(100, 100 * cur / dur) : 0) + '%';
    if (t) t.textContent = fmt(cur) + ' / ' + fmt(dur);
  }

  /* Play the record (from 'at' seconds when given); tapping it again stops. */
  function playRec(node, hooks, at) {
    if (play && play.id === node.id && at == null) { stopPlay(); return; }
    stopPlay();
    U.data.read('/records/' + node.id + '.webm').then(function (dataUrl) {
      if (!dataUrl) return;
      var a = new Audio(dataUrl), dur = node.a ? node.a.dur : 0;
      play = { id: node.id, audio: a, hooks: hooks };
      a.onended = function () { stopPlay(); };
      a.onerror = function () { stopPlay(); };
      a.ontimeupdate = function () { paint(node.id, a.currentTime, dur); };
      if (at) a.currentTime = at;
      a.play().catch(function () { stopPlay(); });
      hooks.redraw();
    });
  }

  function seek(id, sec) { if (play && play.id === id) play.audio.currentTime = sec; }
  function position(id) { return play && play.id === id ? play.audio.currentTime : 0; }

  /* ============ Transcription ============ */
  var tx = null;    /* { id, phase, pct, cur, tot, hooks } */
  var worker = null, workerReady = false, pendingPcm = null;

  function txState(id) { return tx && tx.id === id ? tx : null; }

  function redraw() { if (tx) tx.hooks.redraw(); }

  /* short readable reason for an error */
  function why(e) {
    var n = e && e.name && e.name !== 'Error' ? e.name : '', m = e && e.message ? e.message : '';
    return ((n && m.indexOf(n) < 0 ? n + ' ' : '') + m).trim().slice(0, 90) || 'unknown';
  }

  /* One line for the spinner: what the engine is doing now and for how long, so it never looks stuck. */
  var LIMIT = { engine: 120000, audio: 60000, run: 360000 };   /* ms with no answer before giving up */
  function txLabel(t) {
    var sec = Math.round((Date.now() - t.t0) / 1000);
    if (t.phase === 'download') return 'Downloading ' + t.pct + '%';
    if (t.phase === 'engine') return 'Starting engine ' + sec + ' s';
    if (t.phase === 'audio') return 'Reading audio ' + sec + ' s';
    return 'Transcribing ' + (t.cur + 1) + '/' + t.tot + ', ' + sec + ' s';
  }
  function setPhase(p) { if (!tx) return; tx.phase = p; tx.t0 = Date.now(); redraw(); }
  function endTx() { clearInterval(tx.timer); var h = tx.hooks; tx = null; return h; }

  /* What the last run did, kept so the page can show it: audio length, engine window, time, segments, memory. */
  var info = null;
  function setInfo(id, s) { info = { id: id, s: s }; try { localStorage.setItem('ultima-txlog', JSON.stringify(info)); } catch (e) { } }
  function lastInfo(id) {
    if (!info) { try { info = JSON.parse(localStorage.getItem('ultima-txlog')); } catch (e) { } }
    return info && info.id === id ? info.s : '';
  }

  function failTx(msg) {
    if (!tx) return;
    var id = tx.id, sec = Math.round((Date.now() - tx.t0) / 1000);
    setInfo(id, msg + ' (after ' + sec + ' s in this step)');
    endTx().fail(msg);
  }

  function ensureWorker(buf) {
    if (workerReady) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      worker = new Worker('js/recoworker.js');
      worker.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === 'ready') { workerReady = true; resolve(); }
        else if (m.type === 'text') { onChunkText(m.text, m.info); }
        else if (m.type === 'error') { worker.terminate(); worker = null; reject(new Error(m.error || 'engine')); }
      };
      worker.onerror = function (ev) { if (worker) worker.terminate(); worker = null; reject(new Error((ev && ev.message) || 'engine stopped')); };
      worker.postMessage({ type: 'model', buf: buf }, [buf]);
    });
  }

  /* Download the model once into the whisper-v1 cache; afterwards it is read from there (offline).
     The download resumes where it stopped (Range) and retries on stalls, so a dropped
     connection does not lose the progress already made. */
  var DL = { tries: 6, stall: 20000, wait: 1500 };

  /* Model state for Settings: phase is 'none' | 'down' | 'ready'; one download at a time, shared with Transcribe. */
  var mdl = { phase: 'none', pct: 0, err: '', on: null }, dlP = null;
  function notify() { if (mdl.on) mdl.on(); }
  function progress(p) {
    if (tx && tx.phase === 'download') { tx.pct = p; redraw(); }
    if (mdl.phase === 'down') { mdl.pct = p; notify(); }
  }
  function getModel() {
    if (dlP) return dlP;
    if (mdl.phase !== 'ready') { mdl.phase = 'down'; mdl.pct = 0; mdl.err = ''; notify(); }
    dlP = ensureModel().then(function (b) { dlP = null; mdl.phase = 'ready'; notify(); return b; }, function (e) {
      dlP = null; mdl.phase = 'none'; mdl.err = 'Failed, download: ' + why(e) + '. Tap to retry'; notify(); throw e;
    });
    return dlP;
  }
  function modelCheck() {
    return caches.delete(MODEL.old).then(function () { return caches.open(MODEL.cache); }).then(function (c) { return c.match(MODEL.key); }).then(function (hit) {
      return hit ? hit.blob() : null;
    }).then(function (b) {
      if (!dlP) { mdl.phase = b && b.size === MODEL.size ? 'ready' : 'none'; notify(); }
    }, function () { });
  }
  function modelRemove() {
    return caches.delete(MODEL.cache).then(function () {
      if (worker) { worker.terminate(); worker = null; workerReady = false; }
      mdl.phase = 'none'; mdl.err = ''; notify();
    });
  }

  function ensureModel() {
    return caches.delete(MODEL.old).then(function () { return caches.open(MODEL.cache); }).then(function (c) {
      return c.match(MODEL.key).then(function (hit) {
        if (!hit) return dlModel(c);
        return hit.arrayBuffer().then(function (b) {
          if (MODEL.size && b.byteLength !== MODEL.size) {
            return c.delete(MODEL.key).then(function () { return dlModel(c); });
          }
          return b;
        });
      });
    });
  }

  /* After a refused fetch: which of the two hosts in the chain can this device reach at all? */
  var cspHit = '';
  document.addEventListener('securitypolicyviolation', function (e) { cspHit = e.effectiveDirective + ' ' + e.blockedURI; });
  function reach(u) {
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, 8000);
    return fetch(u, { mode: 'no-cors', signal: c.signal }).then(function () { clearTimeout(t); return 1; }, function () { clearTimeout(t); return 0; });
  }
  function probe() {
    return Promise.all([reach('https://huggingface.co/favicon.ico'), reach('https://us.aws.cdn.hf.co/')]).then(function (r) {
      if (cspHit) return 'blocked by app rule: ' + cspHit.slice(0, 60);
      return r[0] ? (r[1] ? 'both hosts reachable, file refused' : 'no route to hf.co file host') : 'no route to huggingface.co';
    });
  }

  function dlModel(c) {
    var all = new Uint8Array(MODEL.size), got = 0, tries = 0, last = '';
    function attempt() {
      tries++;
      var ctrl = new AbortController();
      var opt = { signal: ctrl.signal };
      if (got) opt.headers = { Range: 'bytes=' + got + '-' };
      return fetch(MODEL.url, opt).then(function (r) {
        if (got && r.status === 200) got = 0;   /* the server ignored Range: start over */
        if (!((r.status >= 200 && r.status < 300) || r.status === 206) || !r.body) throw new Error('http ' + r.status);
        var reader = r.body.getReader(), lastT = Date.now();
        var watch = setInterval(function () { if (Date.now() - lastT > DL.stall) ctrl.abort(); }, 1000);
        function pump() {
          return reader.read().then(function (m) {
            if (m.done) return;
            var v = m.value;
            if (got + v.length > all.length) {
              var bigger = new Uint8Array(Math.max(all.length * 2, got + v.length));
              bigger.set(all.subarray(0, got));
              all = bigger;
            }
            all.set(v, got); got += v.length; lastT = Date.now();
            progress(MODEL.size ? Math.min(99, Math.round(100 * got / MODEL.size)) : 0);
            return pump();
          });
        }
        return pump().then(function () { clearInterval(watch); }, function (e) { clearInterval(watch); throw e; });
      }).then(function () {
        if (MODEL.size && got !== MODEL.size) throw new Error('short');
      }).catch(function (e) {
        last = why(e);
        if (tries >= DL.tries) {
          if (!(e && e.name === 'TypeError')) throw new Error(last);
          return probe().then(function (d) { throw new Error(last + ' (' + d + ')'); });
        }
        return new Promise(function (r) { setTimeout(r, DL.wait); }).then(attempt);
      });
    }
    return attempt().then(function () {
      var full = all.subarray(0, got);
      return window.crypto.subtle.digest('SHA-256', full).then(function (hash) {
        var hex = Array.prototype.map.call(new Uint8Array(hash), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        if (MODEL.sha256 && hex !== MODEL.sha256) {
          c.delete(MODEL.key);
          throw new Error('file check failed');
        }
        /* keeping a copy for next time is a bonus: if the phone refuses it, transcribe with what we have */
        return c.put(MODEL.key, new Response(full)).then(function () { return full.buffer; }, function () { return full.buffer; });
      });
    });
  }

  /* data URL -> 16 kHz mono Float32Array */
  function decodePcm(dataUrl) {
    var bytes = U.blob.toBytes(dataUrl);
    srcBytes = bytes.length;
    var AC = window.AudioContext || window.webkitAudioContext;
    var ac = new AC();
    return ac.decodeAudioData(bytes.buffer.slice(0)).then(function (buf) {
      var ch = buf.getChannelData(0), sr = buf.sampleRate;
      srcRate = sr;
      if (sr === 16000) { ac.close(); return ch; }
      var len = Math.round(ch.length * 16000 / sr);
      var off = new OfflineAudioContext(1, len, 16000);
      var b2 = off.createBuffer(1, ch.length, sr);
      b2.copyToChannel(ch, 0);
      var src = off.createBufferSource();
      src.buffer = b2;
      src.connect(off.destination);
      src.start();
      return off.startRendering().then(function (rb) { ac.close(); return rb.getChannelData(0); });
    });
  }

  /* The audio as passed to the engine: size, source rate, peak and RMS level (so a silent or broken decode is visible). */
  var aud = '', lastPcm = null, srcRate = 0, srcBytes = 0;
  function audioStats(p) {
    var pk = 0, sq = 0, bad = 0, i, v;
    for (i = 0; i < p.length; i++) { v = p[i]; if (v !== v) { bad++; continue; } if (Math.abs(v) > pk) pk = Math.abs(v); sq += v * v; }
    return 'read ' + srcBytes + ' bytes from storage, decoded ' + p.length + ' samples, from ' + srcRate + ' Hz, peak ' + pk.toFixed(3) + ', rms ' + Math.sqrt(sq / Math.max(1, p.length)).toFixed(4) + (bad ? ', ' + bad + ' bad' : '');
  }
  /* 16 kHz mono WAV of the last audio sent to the engine, saved as a file so it can be tested elsewhere. */
  function saveWav() {
    if (!lastPcm) return false;
    var n = lastPcm.length, b = new ArrayBuffer(44 + n * 2), d = new DataView(b), i, s;
    function str(o, t) { for (var k = 0; k < t.length; k++) d.setUint8(o + k, t.charCodeAt(k)); }
    str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, 16000, true); d.setUint32(28, 32000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * 2, true);
    for (i = 0; i < n; i++) { s = Math.max(-1, Math.min(1, lastPcm[i])); d.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true); }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
    a.download = 'ultima-audio-sample.wav';
    document.body.appendChild(a); a.click(); a.remove();
    return true;
  }

  var CHUNK = 115;   /* seconds per engine pass (the engine caps at 120 s) */
  var chunksLeft = 0, textSoFar = '';

  function sendNext() {
    if (!pendingPcm || !pendingPcm.length) return;
    var pcm = pendingPcm[0];
    worker.postMessage({ type: 'pcm', buf: pcm.buffer, lang: 'ar' }, [pcm.buffer]);
  }

  function onChunkText(text, i) {

    if (!tx) return;
    pendingPcm.shift();
    if (i) setInfo(tx.id, 'Chunk ' + (tx.tot - pendingPcm.length) + '/' + tx.tot + ': ' + i.secs + ' s audio, window ' + i.ctx + ', ' + Math.round(i.ms / 1000) + ' s, ' + i.segs + ' segments, ' + i.seglines + ' timed lines of ' + i.lines + ', ' + i.mb + ' MB. Audio: ' + aud + '. Engine said: ' + (i.raw || 'nothing'));
    textSoFar += (textSoFar && text ? '\n' : '') + text;
    tx.cur = tx.tot - pendingPcm.length;
    tx.t0 = Date.now();
    redraw();
    if (pendingPcm.length) { sendNext(); return; }
    var done = textSoFar;
    endTx().done(done);
  }

  /* Transcribe the record on node. hooks: { redraw, done(text), fail(msg) } */
  function transcribe(node, hooks) {
    if (tx) return hooks.fail('busy');
    tx = { id: node.id, phase: 'download', pct: 0, cur: 0, tot: 0, hooks: hooks, t0: Date.now() };
    tx.timer = setInterval(function () {
      var lim = LIMIT[tx.phase];
      if (lim && Date.now() - tx.t0 > lim) {
        var ph = tx.phase;
        if (worker) { worker.terminate(); worker = null; workerReady = false; }
        failTx(ph + ': no answer after ' + Math.round(lim / 60000) + ' min, the device may be out of memory');
      } else redraw();
    }, 1000);
    var stage = 'download';
    hooks.redraw();
    getModel().then(function (buf) {
      if (!tx) return;
      stage = 'engine'; setPhase('engine');
      return ensureWorker(buf).then(function () {
        if (!tx) return;
        stage = 'audio'; setPhase('audio');
        return U.data.read('/records/' + node.id + '.webm');
      });
    }).then(function (dataUrl) {
      if (!tx) return;
      if (!dataUrl) throw new Error('no audio');
      return decodePcm(dataUrl);
    }).then(function (pcm) {
      if (!tx) return;
      aud = audioStats(pcm);
      lastPcm = pcm.slice();
      var per = CHUNK * 16000, parts = [];
      for (var off = 0; off < pcm.length; off += per) parts.push(pcm.slice(off, Math.min(off + per, pcm.length)));
      if (!parts.length) throw new Error('no audio');
      pendingPcm = parts;
      textSoFar = '';
      tx.tot = parts.length;
      tx.cur = 0;
      setPhase('run');
      sendNext();
    }).catch(function (e) {

      failTx(stage + ': ' + why(e));
    });
  }

  U.record = {
    recording: function () { return rec ? rec.id : null; },
    start: start,
    stop: stop,
    playing: function () { return play ? play.id : null; },
    play: playRec,
    seek: seek,
    position: position,
    stopPlay: stopPlay,
    transcribe: transcribe,
    txState: txState,
    txLabel: txLabel,
    lastInfo: lastInfo,
    saveWav: saveWav,
    hasWav: function () { return !!lastPcm; },
    model: {
      size: MODEL.size,
      state: function () { return mdl; },
      watch: function (fn) { mdl.on = fn; },
      check: modelCheck,
      download: function () { getModel().catch(function () { }); },
      remove: modelRemove
    },
    fmt: fmt
  };
})();
