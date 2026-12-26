/* Voice records: a line carries a recording ({ a: { dur } }). The audio is kept in the cloud only (audio.js).
   Recording is Opus in WebM (mono, 24 kbps). */
(function () {
  'use strict';
  var U = window.Ultima;

  /* ============ Recording ============ */
  var acquiring = false, writing = false;
  var rec = null;
  var LIMIT_MS = 60 * 60 * 1000, WARN_MS = LIMIT_MS - 5 * 60 * 1000;

  function fmt(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function elapsed(r) { return Math.max(0, performance.now() - r.mono, Date.now() - r.t0); }

  function showLimitNotice(r, message) {
    if (!r.notice) {
      r.notice = U.el('div', null, 'upd rec-limit-notice');
      r.notice.setAttribute('role', 'status');
      r.notice.appendChild(U.el('span'));
      document.body.appendChild(r.notice);
    }
    r.notice.firstChild.textContent = message;
  }
  function hideLimitNotice(r) { if (r.notice) { r.notice.remove(); r.notice = null; } }

  function tick(r) {
    if (rec !== r || r.stopping) return;
    var ms = elapsed(r), s = document.getElementById('rectime-' + r.id);
    if (s) s.textContent = fmt(Math.min(ms, LIMIT_MS) / 1000);
    if (ms >= LIMIT_MS) {
      stopRecording(r, true);
    } else if (ms >= WARN_MS && !r.warned) {
      r.warned = true;
      showLimitNotice(r, '5-minute warning: recording stops and saves at 60 minutes.');
    }
  }
  function resumeLimit() { if (rec) tick(rec); }
  window.addEventListener('pageshow', resumeLimit);
  window.addEventListener('focus', resumeLimit);
  document.addEventListener('visibilitychange', resumeLimit);

  /* The one teardown for a recording, however it ends: detach the recorder's
     handlers so a late data/stop/error event from it can do nothing, stop the
     recorder if it is still running, release the mic, clear the timer and
     drop the pending state. Only the recording it is given is torn down, so
     a stale event can never kill a newer recording. */
  function cleanup(r) {
    if (!r) return;
    if (rec === r) rec = null;
    clearInterval(r.timer);
    clearTimeout(r.warnTimer);
    clearTimeout(r.limitTimer);
    r.timer = r.warnTimer = r.limitTimer = null;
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
    hideLimitNotice(r);
    if (r.release) r.release();
    hooks.fail();
  }

  function captureLock(id) { return 'ultima.record.capture.' + id; }

  async function assertNoCapture(ids) {
    if (!navigator.locks || !navigator.locks.query) throw new Error('Could not check for recordings in other tabs. Nothing was deleted.');
    var names = new Set(ids.map(captureLock)), state = await navigator.locks.query();
    if ((state.held || []).concat(state.pending || []).some(function (lock) { return names.has(lock.name); })) {
      throw new Error('A recording is still running or saving on one of these lines. Finish it before deleting. Nothing was deleted.');
    }
  }

  /* Start recording into line node. hooks: { redraw, done(a), fail() } */
  function start(node, hooks) {
    if (rec || acquiring || writing || U.session.changing) return hooks.fail();
    if (U.store?.workspaceCurrent && !U.store.workspaceCurrent()) return hooks.fail('Reopen Ultima before recording in this tab.');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return hooks.fail();
    acquiring = true;
    function refused(reason, release) {
      if (release) release();
      acquiring = false;
      hooks.fail(reason);
    }
    async function acquire(release) {
      var stream, r;
      try {
        var reason = hooks.prepare && await hooks.prepare();
        if (reason) { refused(reason, release); return; }
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
        if (U.session.changing || hooks.stillHere && !hooks.stillHere()) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          refused('The recording location changed before the microphone opened.', release); return;
        }
        acquiring = false;
        var mr;
        try { mr = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24000 }); }
        catch (e) { mr = new MediaRecorder(stream); }
        r = { id: node.id, fresh: !!node._new, mr: mr, stream: stream, chunks: [], t0: Date.now(), mono: performance.now(), hooks: hooks, settled: false, release: release };
        rec = r;
        mr.ondataavailable = function (e) { if (rec === r && !r.settled && e.data && e.data.size) r.chunks.push(e.data); };
        mr.onstop = function () { finish(r); };
        mr.onerror = function () { failRecording(r); };
        mr.start(1000);
        r.timer = setInterval(function () { tick(r); }, 500);
        r.warnTimer = setTimeout(function () { tick(r); }, WARN_MS);
        r.limitTimer = setTimeout(function () { tick(r); }, LIMIT_MS);
        hooks.redraw();
      } catch (e) {
        if (r) { failRecording(r); return; }
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        refused(null, release);
      }
    }
    if (!navigator.locks || !navigator.locks.request) {
      if (!hooks.prepare || node._new) acquire();
      else refused('This browser cannot check for another tab recording on this line. Add a new line to record safely.');
      return;
    }
    navigator.locks.request('ultima.workspace.capture', {mode:'shared',ifAvailable:true},function (scope) {
      if (!scope || U.store?.workspaceCurrent && !U.store.workspaceCurrent()) {
        refused('Reopen Ultima before recording if this device was just set up.'); return;
      }
      if (!hooks.prepare) return new Promise(function (release) { acquire(release); });
      return navigator.locks.request(captureLock(node.id), { ifAvailable: true }, function (lock) {
        if (!lock) { refused('This line is recording in another tab. Nothing was recorded here.'); return; }
        // Both locks stay held through the local queue and line saves.
        return new Promise(function (release) { acquire(release); });
      });
    }).catch(function () { refused('Could not check recording in other tabs. Try again.'); });
  }

  function finish(r) {
    if (!r || r.settled) return;   /* an error already ended it: never save the partial */
    r.settled = true;
    var blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
    var dur = Math.round((r.stopElapsed == null ? elapsed(r) : r.stopElapsed) / 1000);
    var hooks = r.hooks, id = r.id;
    cleanup(r);
    if (!blob.size || dur < 1) { hideLimitNotice(r); if (r.release) r.release(); return hooks.fail(); }
    writing = true;
    U.blob.fromBlob(blob).then(function (dataUrl) {
      return U.audio.save(id, dataUrl, r.fresh);
    }).then(function () { return hooks.done({ dur: dur }); })
      .catch(function () { hooks.fail(); }).finally(function () {
        hideLimitNotice(r); writing = false; if (r.release) r.release();
        if(U.generationRuntime?.selected())U.runSync(true);
      });
  }

  function stopRecording(r, limit) {
    if (!r || rec !== r || r.stopping || r.settled) return;
    r.stopping = true;
    r.stopElapsed = elapsed(r);
    if (limit) showLimitNotice(r, 'Recording reached the 60-minute limit. Finishing the save…');
    else hideLimitNotice(r);
    if (r.mr.state !== 'inactive') { try { r.mr.stop(); } catch (e) { failRecording(r); } }
  }
  function stop() { stopRecording(rec, false); }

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
    assertNoCapture: assertNoCapture,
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
