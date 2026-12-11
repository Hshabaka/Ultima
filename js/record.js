/* Voice records: a line carries a recording ({ a: { dur } }). The audio is kept in the cloud only (audio.js).
   Recording is Opus in WebM (mono, 24 kbps). */
(function () {
  'use strict';
  var U = window.Ultima;

  /* ============ Recording ============ */
  var acquiring = false, writing = false;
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
    if (rec || acquiring || U.session.changing) return hooks.fail();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return hooks.fail();
    acquiring = true;
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } }).then(function (stream) {
      acquiring = false;
      var mr;
      try {
        mr = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24000 });
      } catch (e) {
        try { mr = new MediaRecorder(stream); } catch (e2) { stream.getTracks().forEach(function (t) { t.stop(); }); return hooks.fail(); }
      }
      rec = { id: node.id, mr: mr, stream: stream, chunks: [], t0: Date.now(), hooks: hooks };
      mr.ondataavailable = function (e) { if (e.data && e.data.size) rec.chunks.push(e.data); };
      mr.onstop = finish;
      try { mr.start(1000); } catch (e) { cleanup(); hooks.fail(); return; }
      rec.timer = setInterval(tick, 500);
      hooks.redraw();
    }, function () { acquiring = false; hooks.fail(); });
  }

  function finish() {
    var r = rec;
    if (!r) return;
    var blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
    var dur = Math.round((Date.now() - r.t0) / 1000);
    var hooks = r.hooks, id = r.id;
    cleanup();
    if (!blob.size || dur < 1) return hooks.fail();
    writing = true;
    U.blob.fromBlob(blob).then(function (dataUrl) {
      return U.audio.save(id, dataUrl);
    }).then(function () { return hooks.done({ dur: dur }); })
      .catch(function () { hooks.fail(); }).finally(function () { writing = false; });
  }

  function stop() { if (rec) { try { rec.mr.stop(); } catch (e) { var h = rec.hooks; cleanup(); h.fail(); } } }

  /* ============ Playback ============ */
  var play = null;  /* { id, audio, url, hooks } */
  var loading = null, playGeneration = 0;

  function stopPlay() {
    ++playGeneration; loading = null;
    if (play) { play.audio.pause(); URL.revokeObjectURL(play.url); var h = play.hooks; play = null; h.redraw(); }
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
    if (loading === node.id) return;
    stopPlay();
    var generation = playGeneration;
    loading = node.id;
    U.audio.url(node.id).then(function (url) {
      if (generation !== playGeneration) { if (url) URL.revokeObjectURL(url); return; }
      loading = null;
      if (!url) { hooks.redraw(); return; }
      var a = new Audio(url), dur = node.a ? node.a.dur : 0;
      play = { id: node.id, audio: a, url: url, hooks: hooks };
      function stopIfCurrent() { if (play && play.audio === a) stopPlay(); }
      a.onended = stopIfCurrent;
      a.onerror = stopIfCurrent;
      a.ontimeupdate = function () { paint(node.id, a.currentTime, dur); };
      if (at) a.currentTime = at;
      a.play().catch(stopIfCurrent);
      hooks.redraw();
    }).catch(function () {
      if (generation !== playGeneration) return;
      stopPlay();
      U.audio.fail(node.id, 'Could not load the recording.');
      hooks.redraw();
    });
  }

  function seek(id, sec) { if (play && play.id === id) play.audio.currentTime = sec; }
  function position(id) { return play && play.id === id ? play.audio.currentTime : 0; }

  U.record = {
    isBusy: function () { return acquiring || !!rec || writing; },
    recording: function () { return rec ? rec.id : null; },
    start: start,
    stop: stop,
    playing: function () { return play ? play.id : null; },
    play: playRec,
    seek: seek,
    position: position,
    stopPlay: stopPlay,
    fmt: fmt
  };
})();
