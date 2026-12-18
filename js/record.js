/* Voice records: a line carries a recording ({ a: { dur, mime } }). The audio is kept in the cloud only (audio.js).
   Recording asks for Opus in WebM (mono, 24 kbps); where that is refused (Safari)
   the browser's own format is recorded instead and its actual MIME type is kept
   on the line, so playback uses that type, not WebM (the cloud file name
   stays legacy .webm under the reader-first gate in audio.js). */
(function () {
  'use strict';
  var U = window.Ultima;

  /* ============ Recording ============ */
  var acquiring = false, writing = false;
  var rec = null;   /* { id, mr, stream, chunks, t0, hooks, timer, settled } */

  function fmt(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  function tick(r) {
    if (rec !== r) return;
    var s = document.getElementById('rectime-' + r.id);
    if (s) s.textContent = fmt((Date.now() - r.t0) / 1000);
  }

  /* The one teardown for a recording, however it ends: detach the recorder's
     handlers so a late data/stop/error event from it can do nothing, stop the
     recorder if it is still running, release the mic, clear the timer and
     drop the pending state. Only the recording it is given is torn down, so
     a stale event can never kill a newer recording. */
  function cleanup(r) {
    if (!r) return;
    if (rec === r) rec = null;
    clearInterval(r.timer);
    r.timer = null;
    r.mr.ondataavailable = null;
    r.mr.onstop = null;
    r.mr.onerror = null;
    if (r.mr.state && r.mr.state !== 'inactive') { try { r.mr.stop(); } catch (e) {} }
    if (r.stream) r.stream.getTracks().forEach(function (t) { t.stop(); });
    r.chunks = [];
  }

  /* A failed recording ends here, exactly once: cleaned up, partial audio
     discarded (never saved), and hooks.fail() shows the retryable failure. */
  function failRecording(r) {
    if (!r || r.settled) return;
    r.settled = true;
    var hooks = r.hooks;
    cleanup(r);
    hooks.fail();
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
      var r = { id: node.id, mr: mr, stream: stream, chunks: [], t0: Date.now(), hooks: hooks, timer: null, settled: false };
      rec = r;
      mr.ondataavailable = function (e) { if (rec === r && !r.settled && e.data && e.data.size) r.chunks.push(e.data); };
      mr.onstop = function () { finish(r); };
      mr.onerror = function () { failRecording(r); };
      try { mr.start(1000); } catch (e) { failRecording(r); return; }
      r.timer = setInterval(function () { tick(r); }, 500);
      hooks.redraw();
    }, function () { acquiring = false; hooks.fail(); });
  }

  function finish(r) {
    if (!r || r.settled) return;   /* an error already ended it: never save the partial */
    r.settled = true;
    /* The first supported type the recorder/chunks actually report: the
       recorder's own type can be empty or unsupported while the chunks carry
       the real format (and the reverse), so neither is assumed. */
    var candidates = [r.mr.mimeType].concat(r.chunks.map(function (c) { return c && c.type; }));
    var type = (U.blob.firstSupportedMime ? U.blob.firstSupportedMime(candidates) : '') || 'audio/webm';
    var blob = new Blob(r.chunks, { type: type });
    var dur = Math.round((Date.now() - r.t0) / 1000);
    var hooks = r.hooks, id = r.id;
    cleanup(r);
    if (!blob.size || dur < 1) return hooks.fail();
    writing = true;
    U.blob.fromBlob(blob).then(function (dataUrl) {
      return U.audio.save(id, dataUrl);
    }).then(function () { return hooks.done({ dur: dur, mime: type }); })
      .catch(function () { hooks.fail(); }).finally(function () { writing = false; });
  }

  function stop() { if (rec) { try { rec.mr.stop(); } catch (e) { failRecording(rec); } } }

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
    U.audio.url(node.id, node.a && node.a.mime).then(function (url) {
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
