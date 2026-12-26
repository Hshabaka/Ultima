/* App shell: header, Settings, sync timer and wave ring. Provider work goes through Session and Sync. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var network = el('span', 'Offline', 'net-badge');
  network.setAttribute('role', 'status');
  document.getElementById('hright').prepend(network);
  function paintNetwork() { network.hidden = navigator.onLine; }
  addEventListener('online', paintNetwork);
  addEventListener('offline', paintNetwork);
  paintNetwork();

  var SY = 'ultima.sync', SS = 'ultima.sync.s';
  function syncPrefOn() { return localStorage.getItem(SY) !== '0'; }
  function secs() {
    var raw = localStorage.getItem(SS);
    /* Default to five minutes, without changing the saved interval on this device. */
    if (raw === null) return 300;
    var n = Math.round(+raw);
    return !isFinite(n) || n < 10 ? 10 : n;
  }

  /* One Dropbox long poll; the timer handles OneDrive, missing cursors and long-poll failures. */
  var lpGen = 0, longpoll = null;
  function stopWatcher() {
    ++lpGen;
    if (longpoll) { longpoll.abort(); longpoll = null; }
  }
  function sleep2(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function watchDbx() {
    stopWatcher();
    if(U.generationRuntime.selected())return;
    var g = lpGen;
    for (;;) {
      await sleep2(1500);
      if (g !== lpGen || !syncOn() || document.hidden || !navigator.onLine) return;
      var st = U.session.active().filter(function (r) { return r.id === 'dbx'; })[0];
      if (!st) return;
      var c1;
      try { c1 = await U.store.getMeta('cursor.dbx'); } catch (e) { return; }
      if (!c1) return;                          /* no cursor yet: the timer's cycle makes one, schedule() restarts us */
      try {
        var request = new AbortController();
        longpoll = request;
        var r;
        try { r = await st.api.longpoll(c1, 120, request.signal); }
        finally { if (longpoll === request) longpoll = null; }
        if (g !== lpGen) return;
        if (r && r.changes) {
          await U.runSync();                     /* lands the change and advances the cursor */
          var c2 = await U.store.getMeta('cursor.dbx');
          if (c2 === c1) { if (g === lpGen) stopWatcher(); return; }    /* the cycle could not move the cursor: leave it to the timer */
        }
        if (r && r.backoff) await sleep2(r.backoff * 1000);
      } catch (e) { return; }
    }
  }
  U.onDropboxCursorReady = watchDbx;

  var btn = document.getElementById('signin');
  var pop = document.getElementById('pop');
  var releasePopLayer = null;   /* B22: Escape stack entry while the popover is open */
  function closePop() {
    if (releasePopLayer) { releasePopLayer(); releasePopLayer = null; }
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  /* Theme */
  var root = document.documentElement;

  /* Wave ring (shown while a sync runs, at least 1.4 s) */
  var wv = document.getElementById('wv'), raf = 0, w0 = 0, waveSince = 0, waveTimer = 0;
  function wdraw(t) {
    var cyc = (t % 1333) / 1333, len = 130 + 140 * (0.5 - 0.5 * Math.cos(cyc * 2 * Math.PI));
    var st = t * 360 / 1100, ph = t * 0.011, d = '', n = Math.max(2, Math.round(len / 2));
    for (var i = 0; i <= n; i++) {
      var a = (st + len * i / n) * Math.PI / 180, r = 21 + 2.6 * Math.sin(10 * a - ph);
      d += (i ? 'L' : 'M') + (22 + r * Math.cos(a)).toFixed(2) + ' ' + (22 + r * Math.sin(a)).toFixed(2);
    }
    wv.setAttribute('d', d);
  }
  function wstart() {
    if (raf) return;
    w0 = performance.now();
    var f = function (n) { wdraw(n - w0); raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
  }
  function wstop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  function waveStart() {
    clearTimeout(waveTimer);
    waveSince = Date.now();
    btn.classList.add('sync');
    wstart();
  }
  function waveStop() {
    var left = 1400 - (Date.now() - waveSince);
    if (left > 0) { waveTimer = setTimeout(waveStop, left); return; }
    btn.classList.remove('sync');
    wstop();
  }

  /* OneDrive sign-in estimate (this browser only) */
  var odArc = document.querySelector('#od-clock-ring .remaining');
  var odClock = 0, odNote, odNoteText, odSignIn, odBadge, odRenewMessage = '';
  var MINUTE = 60000, OD_WARNING = 5 * MINUTE;
  var odDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  var odTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

  function updateOneDrive() {
    clearTimeout(odClock);
    var signedIn = U.odAuth.signedIn(), guess = signedIn ? U.odAuth.renewalEstimate() : null;
    var denied = signedIn && U.sync.providerHasError('OneDrive', 'auth');
    var left = guess ? guess.end - Date.now() : Infinity;
    /* If the local clock jumped backwards, don't show a countdown from a future sign-in. */
    if (guess && left > guess.end - guess.start) { guess = null; left = Infinity; }
    var due = !denied && left <= 0, soon = !denied && left > 0 && left <= OD_WARNING;
    var warning = denied || due || soon;
    btn.classList.toggle('od-timed', !!guess || denied);
    btn.classList.toggle('od-warning', warning);
    btn.classList.toggle('od-soon', soon);
    if (guess && !warning) {
      odArc.setAttribute('stroke-dasharray', (left * 100 / (guess.end - guess.start)).toFixed(3) + ' 100');
    }
    var label = denied ? 'OneDrive needs sign-in' : due ? 'Estimated OneDrive renewal time reached' : soon ? 'OneDrive renewal estimated within 5 minutes' : '';
    /* Include the sync status in the account tooltip. */
    var syncText = U.sync && U.sync.text ? U.sync.text() : '';
    btn.setAttribute('aria-label', label ? 'Account: ' + label : btn.classList.contains('on') ? 'Account, connected' : 'Sign in, not connected');
    btn.title = label || syncText || (btn.classList.contains('on') ? 'Connected' : 'Not connected');

    if (odBadge && odBadge.isConnected) {
      odBadge.classList.toggle('needs-signin', denied);
      odBadge.title = 'OneDrive: ' + (denied ? 'needs sign-in' : signedIn ? 'connected' : 'not connected');
      odBadge.setAttribute('aria-label', odBadge.title);
    }
    if (odNote && odNote.isConnected) {
      var msg = '';
      if (denied) msg = 'OneDrive needs sign-in again.';
      else if (guess) {
        var when = odDate.format(guess.end) + ', ' + odTime.format(guess.end);
        if (due) msg = 'OneDrive: you may need to sign in again. Estimated renewal time was ' + when + '.';
        else msg = 'OneDrive: you may need to sign in again around ' + when + ' (' + leftText(left) + ').';
      } else if (signedIn) msg = 'No OneDrive estimate yet. It starts after your next OneDrive sign-in here.';
      odNote.hidden = !msg;
      odNote.classList.toggle('od-warning', warning);
      var text = odRenewMessage || msg;
      if (odNoteText.textContent !== text) odNoteText.textContent = text;
      odSignIn.hidden = !signedIn || (!!guess && !warning);
    }
    if (signedIn && !document.hidden && left > 0 && Number.isFinite(left)) {
      /* Wake on the next displayed minute or state boundary, independently of sync. */
      odClock = setTimeout(updateOneDrive, left % MINUTE || MINUTE);
    }
  }
  function leftText(ms) {
    var minutes = Math.ceil(ms / MINUTE), h = Math.floor(minutes / 60), m = minutes % 60;
    return (h ? h + 'h' + (m ? ' ' : '') : '') + (m ? m + 'm' : '') + ' left';
  }
  function makeOdNote() {
    odRenewMessage = '';
    odNote = el('div', null, 'od-renewal');
    odNoteText = el('span');
    odSignIn = el('button', 'Sign in to OneDrive again');
    odSignIn.type = 'button';
    odSignIn.onclick = async function () {
      var b = this;
      odRenewMessage = '';
      if (U.session.changing) return;
      b.disabled = true;
      try {
        if (U.record.isBusy()) { odRenewMessage = 'Stop the recording and wait for it to save before signing in again.'; return; }
        var a = document.activeElement;
        if (a && a !== b && a.blur) a.blur();
        if (!await U.outline.flushAndCheck(true)) { odRenewMessage = 'An edit is still not saved. Retry the edit before signing in again.'; return; }
        if (U.record.isBusy()) { odRenewMessage = 'Stop the recording and wait for it to save before signing in again.'; return; }
        if (!U.session.changing) await U.session.login('od');
      } catch (e) {
        odRenewMessage = 'Could not start OneDrive sign-in. Try again.';
      } finally {
        if (b.isConnected) { b.disabled = false; updateOneDrive(); }
      }
    };
    odNote.append(odNoteText, odSignIn);
    return odNote;
  }

  /* Sign-in button state */
  function paint() {
    U.outline.syncRecovery();
    var on = U.session.signedIn();
    btn.classList.toggle('on', on);
    btn.removeAttribute('data-starting');
    updateOneDrive();
  }

  /* Zoom (View tab) */
  function getZoom() { var z = parseInt(localStorage.getItem('ultima.zoom'), 10); return z >= 50 && z <= 150 ? z : 100; }
  function setZoom(z) {
    z = Math.max(50, Math.min(150, Math.round(z / 10) * 10));
    root.style.zoom = z === 100 ? '' : String(z / 100);
    try { localStorage.setItem('ultima.zoom', String(z)); } catch (e) { /* storage blocked */ }
    /* the layout moved: redraw the tree connectors and re-place the bars */
    setTimeout(function () {
      var o = U.outline && U.outline.current;
      if (o && o.connect) o.connect();
      if (U.outline && U.outline.addbar && U.outline.addbar.el) U.outline.addbar.sync();
    }, 60);
    return z;
  }
  /* A - value + control. onStep runs after each press. */
  function zoomCtl(onStep) {
    var node = el('span', null, 'zctl');
    var minus = el('button', '\u2212', 'zbtn'), val = el('span', getZoom() + '%', 'zval'), plus = el('button', '+', 'zbtn');
    minus.type = plus.type = 'button';
    minus.setAttribute('aria-label', 'Zoom out');
    plus.setAttribute('aria-label', 'Zoom in');
    function step(d) { return function (e) { e.stopPropagation(); val.textContent = setZoom(getZoom() + d) + '%'; if (onStep) onStep(); }; }
    minus.onclick = step(-10);
    plus.onclick = step(10);
    node.appendChild(minus); node.appendChild(val); node.appendChild(plus);
    return { node: node };
  }
  /* The settings list fades away; only the zoom control stays over the live page. A tap on an empty spot closes the control and stays on the page. */
  var zlayer = null;
  function exitZoom() {
    if (zlayer) { zlayer.remove(); zlayer = null; }
    document.getElementById('sets').classList.remove('zfade');
  }
  function enterZoom() {
    var sets = document.getElementById('sets');
    if (zlayer || !sets) return;
    sets.classList.add('zfade');
    zlayer = el('div', null, 'zlayer');
    var c = zoomCtl(function () { fix(); });
    c.node.classList.add('zfloat');
    function fix() { c.node.style.zoom = String(100 / getZoom()); }
    fix();
    zlayer.appendChild(c.node);
    zlayer.addEventListener('click', function (e) {
      if (c.node.contains(e.target)) return;
      U.modal.close();   /* Settings onClose removes the zoom layer for every exit path. */
    });
    document.body.appendChild(zlayer);
  }

  /* Settings panel */
  /* Stable destinations. Ordinary web releases must not replace these downloads. */
  var HTML_DOWNLOAD = 'https://raw.githubusercontent.com/Hshabaka/Ultima/standalone-download/build/Ultima.html';
  var ANDROID_DOWNLOAD = 'https://github.com/Hshabaka/Ultima/releases/download/android-download/Ultima.apk';

  function buildDownloads(box) {
    var android = el('div', null, 'row download-row');
    android.appendChild(el('span', 'Android APK'));
    if (ANDROID_DOWNLOAD) {
      var apk = el('a', 'Download', 'download-link');
      apk.href = ANDROID_DOWNLOAD;
      apk.target = '_blank';
      apk.rel = 'noopener noreferrer';
      apk.setAttribute('aria-label', 'Download Android APK');
      android.appendChild(apk);
    } else {
      android.appendChild(el('span', 'Not available yet', 'download-unavailable'));
    }

    var html = el('div', null, 'row download-row');
    html.appendChild(el('span', 'Standalone HTML'));
    var save = el('button', 'Download');
    save.type = 'button';
    save.setAttribute('aria-label', 'Download standalone HTML');
    html.appendChild(save);
    var status = el('div', '', 'note');
    status.setAttribute('role', 'status');
    save.onclick = async function () {
      save.disabled = true;
      status.textContent = 'Getting Ultima.html…';
      try {
        /* Raw GitHub serves text inline. Save the bytes without navigating to or running the HTML. */
        var response = await fetch(HTML_DOWNLOAD, {
          credentials: 'omit', redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(20000)
        });
        if (!response.ok) throw new Error('HTML download unavailable');
        var bytes = await response.arrayBuffer();
        if (!bytes.byteLength) throw new Error('HTML download empty');
        var url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        var a = el('a');
        a.href = url;
        a.download = 'Ultima.html';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
        status.textContent = '';
      } catch (e) {
        status.textContent = 'Could not download Ultima.html. Check your internet connection and try again.';
      } finally {
        save.disabled = false;
      }
    };
    box.appendChild(android);
    box.appendChild(html);
    box.appendChild(status);
  }

  /* Add a new setting by adding one entry here. build(box) fills its section. */
  var activationBusy=false, stEl = null, refreshDevicePanel = null, refreshDropboxReview = null, reviewRow = null, guardRow = null;

  /* Review replaces Settings, then restores it unless sign-in started. */
  async function reviewGuardsFromSettings(tab) {
    U.modal.close();
    try { await U.sync.reviewGuards(true); }
    catch (e) {
      if (!U.modal.isOpen()) await U.modal.ask('Could not review the paused store', 'Try again from Settings.', [{ label: 'Back to Settings', value: true, primary: true }], true);
    } finally { if (!U.modal.isOpen() && U.session.signedIn() && !U.session.changing) openSettings(tab); }
  }
  var SETTINGS = [{
    id: 'login', title: 'Login', build: function (box) {
      U.remotes.forEach(function (r) {
        var on = r.auth.signedIn(), a = on ? r.auth.account() : null;
        var expired = on && U.sync.providerHasError(r.name, 'auth');
        var guard = U.sync.status.guards.filter(function (g) { return g.id === r.id; })[0];
        var row = el('div', null, 'row provider-row');
        var mark = el('span', null, 'provider-mark');
        mark.appendChild(U.cloudUI.icon(r.id));
        var left = el('div', null, 'provider-info');
        left.appendChild(el('span', r.name));
        var email = !expired && a && a.email;
        var accountNote = el('div', expired ? 'Sign-in expired' : on ? 'Connected' : 'Not connected', 'note');
        if (email) accountNote.replaceChildren(el('bdi', email));
        left.appendChild(accountNote);
        if (guard) left.appendChild(el('div', U.sync.guardText(guard), 'note guardwarn'));
        row.appendChild(mark);
        row.appendChild(left);
        if (guard) {
          var gb = el('button', 'Review');
          gb.type = 'button';
          gb.onclick = function () { reviewGuardsFromSettings('login'); };
          row.appendChild(gb);
        }
        var b = el('button', expired ? 'Sign in again' : on ? 'Disconnect' : 'Connect');
        b.type = 'button';
        b.onclick = async function () {
          if (on && !expired) { disconnect(r); return; }
          b.disabled = true;
          try {
            var a = document.activeElement;
            if (a && a !== b && a.blur) a.blur();
            if (U.record.isBusy() || !await U.outline.flushAndCheck() || U.record.isBusy()) {
              await U.modal.ask('Finish saving first', 'Retry any unsaved changes and finish any recording before signing in.', [{ label: 'OK', value: true }], true);
              openSettings('login'); return;
            }
            await U.session.login(r.id);
          } catch (e) {
            await U.modal.ask('Could not start sign-in', 'Try signing in again.', [{ label: 'OK', value: true }], true);
            openSettings('login');
          } finally { b.disabled = false; }
        };
        row.appendChild(b);
        box.appendChild(row);
      });
      var lo = el('button', 'Log out', 'ubtn lout');
      lo.type = 'button';
      lo.onclick = function () { U.modal.close(); logout(); };
      box.appendChild(lo);
    }
  }, {
    id: 'sync', title: 'Sync', build: function (box) {
      var r1 = el('label', null, 'row');
      r1.appendChild(el('span', 'Auto sync'));
      var cb = el('input');
      cb.type = 'checkbox';
      cb.checked = syncPrefOn();
      r1.appendChild(cb);
      box.appendChild(r1);
      box.appendChild(el('div', 'Off pauses automatic sync. Pull down to refresh or choose Sync now to sync manually. On a registered device, new recordings still upload when you stop.', 'note'));

      var r2 = el('label', null, 'row');
      r2.appendChild(el('span', 'Every'));
      var both = el('span', null, 'ival');
      var num = el('input');
      num.type = 'number';
      num.min = '1';
      num.setAttribute('inputmode', 'numeric');
      num.setAttribute('aria-label', 'Sync interval');
      var unit = el('select');
      unit.setAttribute('aria-label', 'Seconds or minutes');
      [['1', 'seconds'], ['60', 'minutes']].forEach(function (u) {
        var o = el('option', u[1]);
        o.value = u[0];
        unit.appendChild(o);
      });
      /* The saved value is seconds; whole minutes show as minutes. */
      var cur = secs();
      if (cur % 60 === 0) { num.value = String(cur / 60); unit.value = '60'; }
      else { num.value = String(cur); unit.value = '1'; }
      num.disabled = unit.disabled = !cb.checked;
      both.appendChild(num);
      both.appendChild(unit);
      r2.appendChild(both);
      box.appendChild(r2);

      stEl = el('div', U.sync.presentStatus().settings, 'note sync-status');
      stEl.setAttribute('aria-live', 'polite');
      var syncNote = stEl;
      var manual = el('button', 'Sync now', 'ubtn');
      manual.type = 'button';
      manual.onclick = async function () {
        manual.disabled = true;
        try {
          if (!await U.outline.flushAndCheck()) { syncNote.textContent = 'Retry unsaved changes before syncing.'; return; }
          if (!navigator.onLine) { syncNote.textContent = 'You are offline. Try again when connected.'; return; }
          await U.runSync(true);
        } catch (e) { if (manual.isConnected) syncNote.textContent = 'Could not sync. Try again.'; }
        finally { manual.disabled = false; }
      };
      var manualRow = el('div', null, 'row sync-manual');
      manualRow.appendChild(stEl);
      manualRow.appendChild(manual);
      box.appendChild(manualRow);
      var weeklyNote=el('div',null,'note');weeklyNote.setAttribute('role','status');weeklyNote.hidden=true;
      var reviewWeekly=actionButton('Check weekly retirement',async function () {
        try {
          var r=await U.generationRuntime.open();
          if(!U.generationRuntime.mounted(r))throw Error('Workspace not verified');
          var row=await r.coordinator.read(), w=row.state.weekly?.pending;
          if(!w) {
            if(await r.workspace.store.getMeta('generation.coordinator.pending'))await r.coordinator.recover();
            else await r.coordinator.recoverConfirmedWeeklyGuard();
            U.sync.weeklyStatus(row.state.weekly?.refused?'OneDrive refused a marker removal and the original was verified intact. Normal Sync can continue. Weekly retirement is paused for review.':null);return;
          }
          var retirement=row.state.retirement;
          var exposed=retirement?.frontierDigest!==undefined&&(!retirement.shared||retirement.done!==0||retirement.inFlight!==null)||row.state.lastRetired?.claim===w.id;
          if(exposed) {
            if(!retirement?.shared&&!row.state.weekly.recent?.shared) {
              U.sync.weeklyStatus('Weekly retirement needs an exact removal check. Sync is held. No removal was retried.');return;
            }
            var recover=await U.modal.ask('Check and recover the weekly pass?','This checks previously attempted removals without resending them. It can finish unattempted copies of the same reviewed marker group. Other groups will be kept.',
              [{label:'Cancel',value:false},{label:'Check and recover',value:true}],true);
            if(!recover||!U.generationRuntime.mounted(r))return;
            var result=await U.generationWeekly.recover(r,{claim:w.id,rev:row.rev});
            if(result.refused){U.sync.weeklyStatus('OneDrive refused a marker removal. Normal Sync can continue. Weekly retirement is paused for review.');return;}
          } else {
            var yes=await U.modal.ask('Release the weekly pass?','No marker removal can have started. Releasing the pass lets Sync continue.',[{label:'Keep held',value:false},{label:'Release pass',value:true}],true);
            if(!yes||!U.generationRuntime.mounted(r))return;
            await r.requireAdmission();
            if(await r.workspace.store.getMeta('generation.coordinator.pending'))await r.coordinator.recover();
            else await r.coordinator.recoverConfirmedWeeklyGuard();
            await r.coordinator.releaseUnexposedWeekly(r.device,{claim:w.id,rev:row.rev});
          }
          U.sync.weeklyStatus(null);
        } catch(e) {U.sync.weeklyStatus('Could not confirm the weekly pass. No additional marker removal was allowed.');}
      });
      function updateWeekly() {
        var message=U.generationWeekly.enabled&&U.generationRuntime.selected()&&U.sync.status.weeklyHold;
        weeklyNote.hidden=!message;reviewWeekly.hidden=!U.generationWeekly.enabled||!U.generationRuntime.selected();weeklyNote.textContent=message||'';
      }
      updateWeekly();
      if(U.generationWeekly.enabled)box.append(weeklyNote,reviewWeekly);
      var collisionButton=actionButton('Review notes with the same ID',async function () {
        var path=U.sync.status.generationCollision;
        if(!path||collisionButton.disabled)return;
        collisionButton.disabled=true;
        var modal=el('dialog',null,'sync-rejoin-dialog'), heading=el('h2','Two notes share an ID'), status=el('div','Checking both copies…','note');
        heading.id='ultima-collision-heading';modal.setAttribute('aria-labelledby',heading.id);status.setAttribute('role','status');
        var working=false, close=actionButton('Cancel',function () {modal.close();});
        function current() {return modal.open&&modal.isConnected&&U.store.workspaceCurrent();}
        modal.addEventListener('cancel',function (e) {if(working)e.preventDefault();});
        modal.addEventListener('close',function () {modal.remove();collisionButton.disabled=false;if(collisionButton.isConnected)collisionButton.focus();},{once:true});
        modal.append(heading,status,close);document.body.append(modal);modal.showModal();
        function paused(e) {if(current())status.textContent=e.kind==='device-hold'?e.message:'Could not finish checking both notes. Neither copy was removed.';}
        try {
          if(!await U.outline.flushAndCheck()) {status.textContent='Retry unsaved changes first. Both copies were kept.';return;}
          var reviewed=await U.generationSync.reviewCollision(path,null,current);
          if(!current())return;
          var keep=actionButton('Keep both notes',async function () {
            working=true;keep.disabled=true;close.disabled=true;
            try {
              if(!await U.outline.flushAndCheck())throw Error('Unsaved changes');
              await U.generationSync.reviewCollision(path,reviewed.proof,current);
              history.replaceState(null,'',location.pathname+location.search+'#/home');location.reload();
            } catch(e) {paused(e);} finally {working=false;close.disabled=false;}
          });
          keep.classList.add('sync-rejoin-primary');
          status.textContent='OneDrive keeps its note. This device’s note gets a new ID and can upload on the next Sync.';
          close.before(el('p','OneDrive: '+(reviewed.oneDrive||'Untitled')),el('p','This device: '+(reviewed.device||'Untitled')),keep);
        } catch(e) {paused(e);}
      });
      function updateCollision() {collisionButton.hidden=!U.generationActivation?.enabled||!U.sync.status.generationCollision;}
      updateCollision();box.appendChild(collisionButton);
      var dbxReview = el('section', null, 'stsec sync-devices');
      dbxReview.hidden = true;
      var dbxHeader = el('div', null, 'sync-device-title');
      var dbxLabel = el('div', '', 'note');
      dbxLabel.setAttribute('aria-live','polite');
      var dbxShow = el('button', 'Review items', 'ubtn');
      var dbxItems = el('div', null, 'note');
      dbxShow.type = 'button';
      dbxShow.setAttribute('aria-expanded', 'false');
      dbxItems.hidden = true;
      dbxShow.onclick = function () {
        dbxItems.hidden = !dbxItems.hidden;
        dbxShow.setAttribute('aria-expanded', String(!dbxItems.hidden));
        dbxShow.textContent = dbxItems.hidden ? 'Review items' : 'Hide items';
      };
      dbxHeader.append(el('h3', 'Dropbox review', 'stsechead'), dbxShow);
      dbxReview.append(dbxHeader, dbxLabel, dbxItems);
      box.appendChild(dbxReview);
      var dbxRequest = 0;
      refreshDropboxReview = async function () {
        var seq = ++dbxRequest;
        dbxReview.hidden = true;
        var rows = await U.sync.reviewDropboxCopies().catch(function () { return []; });
        if (seq !== dbxRequest || !dbxReview.isConnected) return;
        dbxItems.replaceChildren();
        if (!rows.length) return;
        dbxLabel.textContent = rows.some(function (item) { return item.saved; }) ?
          'Dropbox copies are still held for review. Nothing was imported or deleted.' :
          rows.length + (rows.length === 1 ? ' item' : ' items') + ' waiting. Nothing imported or deleted.';
        rows.sort(function (a,b) { return a.review.path.localeCompare(b.review.path); }).forEach(function (item) {
          var row = item.review, entry = el('div', null, 'sync-review-entry');
          var line = el('div', null, 'row sync-review-file');
          var status = item.saved ? 'Local copy in OneDrive' : item.terminal === 'conflict' ? 'OneDrive refused the save' :
            item.terminal === 'protocol' ? 'OneDrive reply not verified' :
            item.pending ? 'OneDrive copy not confirmed' : row.reason === 'dropbox-only' ? 'Dropbox only' :
            row.reason === 'device-only' ? 'Kept on this device' : 'OneDrive not verified';
          line.append(el('span', row.path), el('span', status, 'note'));
          entry.append(line);
          if (item.title && (item.version !== null || item.saved)) entry.append(el('div','Local copy: ' + item.title,'note sync-review-copy'));
          if (!item.saved && (item.copy || item.check)) {
            var send = el('button',item.check ? 'Check OneDrive copy' : 'Put my copy in OneDrive','ubtn');
            send.type = 'button';
            send.onclick = async function () {
              send.disabled = true;
              try {
                if (item.check) await U.sync.checkDropboxReviewCopyInOneDrive(row,item.check);
                else {
                  if (!await U.outline.flushAndCheck()) throw Error('Save your edits first.');
                  await U.sync.putDropboxReviewCopyInOneDrive(row,item.copy);
                }
                await refreshDropboxReview();
              } catch (e) {
                await refreshDropboxReview();
                if (e.reviewChanged || e.reviewPending) {
                  dbxLabel.textContent = e.reviewChanged === 'copy' ? 'The local copy changed. Review it again before sending.' :
                    e.reviewChanged === 'attempt' ? 'This OneDrive attempt changed. Nothing was sent.' :
                    e.reviewPending === 'folder' ? 'The OneDrive app folder changed. The original save is still unconfirmed.' :
                    'The previous OneDrive save is still unconfirmed. Nothing was sent again.';
                } else {
                  dbxLabel.textContent = e.kind === 'conflict' ? 'OneDrive refused the save. Nothing was overwritten.' :
                    e.kind === 'protocol' ? 'OneDrive returned an unexpected file. The save was not confirmed.' :
                    'Could not confirm the copy in OneDrive. Check Sync and try again.';
                }
              } finally { send.disabled = false; }
            };
            entry.append(send);
          }
          dbxItems.appendChild(entry);
        });
        dbxReview.hidden = false;
      };
      refreshDropboxReview();
      var devices = el('section', null, 'stsec sync-devices');
      devices.appendChild(el('h3', 'Devices', 'stsechead'));
      var list = el('div', 'Checking devices…', 'note'), deviceNote = el('div', '', 'note');
      var archives = el('div', null, 'sync-device-actions');
      var actions = el('div', null, 'sync-device-actions'), actionNote = el('div', '', 'note');
      deviceNote.hidden = true;
      list.setAttribute('aria-live', 'polite');
      actionNote.setAttribute('role', 'status');
      devices.append(list, actions, deviceNote, actionNote, archives);
      box.appendChild(devices);
      var oldDrive = el('section',null,'stsec sync-devices');oldDrive.hidden=true;
      var compareOld = el('button','Compare old OneDrive','ubtn');compareOld.type='button';
      oldDrive.append(el('h3','Old OneDrive','stsechead'),el('div','Read only. Nothing here is imported or changed.','note'),compareOld);
      box.append(oldDrive);
      function refreshOldDrive(waiting) {
        U.generationRuntime.hasAuthority().catch(function () {return false;}).then(function (active) {
          if(waiting===request&&oldDrive.isConnected)oldDrive.hidden=!active;
        });
      }
      if(U.generationActivation.enabled)oldDrive.after(actionButton('Set up verified OneDrive',async function () {
        if(activationBusy)return;
        activationBusy=true;
        var route=location.href, session=U.data.replaceSession();
        function current() {return location.href===route&&session()&&!document.hidden&&!U.session.changing;}
        async function work(title,fn) {
          var marker=el('p','Close to stop unsent requests.','ptext');
          U.modal.open(title,marker);
          try {return await fn(function () {return current()&&marker.isConnected;});}
          finally {if(marker.isConnected)U.modal.close();}
        }
        try {
          if(await U.generationRuntime.hasAuthority()) {
            await U.generationActivation.recoverCurrent();
            openPop('OneDrive is active. Choose Check device.');return;
          }
          var seed=U.generationSeed, review=await seed.review();
          var confirm=[{label:'Cancel',value:false},{label:'Stage copy',value:true,primary:true}];
          if(!box.isConnected||!current()||!await U.modal.ask('Set up OneDrive','Stage '+review.rows.length+' files? Old OneDrive stays readable.',confirm,false))return;
          var staged, bootstrap=await work('Staging OneDrive',async function (guard) {
            function approved(s) {return guard()&&s.review===review.commit&&s.epoch===review.epoch;}
            staged=await seed.stage(review,approved);return seed.stageCoordinator(review,staged,approved);
          });
          var action=await U.generationActivation.open(bootstrap);
          confirm[1].label='Activate';
          if(!current()||!await U.modal.ask('Use the verified copy','Use this copy for Sync? Later old edits are not imported.',confirm,false))return;
          await work('Activating OneDrive',async function (guard) {
            try {return await action.activate(review,staged,function (p) {
              return guard()&&p.proposal.commit===review.commit&&p.coordinator.id===bootstrap.coordinator.id&&p.frontier.digest===bootstrap.frontier.digest;
            });} catch(e) {if(!guard())throw e;return action.recover();}
          });
          openPop('OneDrive is active. Choose Check device.');
        } catch(e) {if(current())openPop(e.message);} finally {activationBusy=false;}
      }));
      compareOld.onclick=function () {
        var modal=el('dialog',null,'sync-rejoin-dialog sync-old-dialog'), top=el('div',null,'sync-rejoin-dialog-top');
        var title=el('h2','Compare old OneDrive'), close=actionButton('×',function () {modal.close();});
        title.id='ultima-old-onedrive-heading';close.setAttribute('aria-label','Close');modal.setAttribute('aria-labelledby',title.id);
        top.append(title,close);
        var status=el('div','Checking old OneDrive and the saved baseline…','note');status.setAttribute('role','status');
        modal.append(top,el('p','Compare old OneDrive with the copy saved when the new workspace was set up. Nothing is imported, restored or changed.','note'),status);
        document.body.append(modal);modal.showModal();
        modal.addEventListener('close',function () {modal.remove();if(compareOld.isConnected)compareOld.focus();},{once:true});
        U.generationLegacyReview.review().then(function (result) {
          if(!modal.isConnected)return;
          status.textContent=result.changes.length?result.changes.length+(result.changes.length===1?' file differs':' files differ')+' from the saved baseline.':'No differences from the saved baseline.';
          var baseline=new Map(result.baseline.map(function (row) {return [row.path.toLowerCase(),row.path];}));
          var saved=el('details'), more=el('summary','Other saved baseline files');saved.append(more);
          function entry(path,description,legacy,prior,host) {
            var section=el('div',null,'sync-review-entry'), line=el('div',null,'row sync-review-file');
            line.append(el('strong',path,'sync-old-path'),el('span',description,'note'));section.append(line);host.append(section);
            function copy(label,selected,kind) {
              var readout=el('div','','note');readout.setAttribute('aria-live','polite');
              var button=actionButton(label,async function () {
                button.disabled=true;readout.replaceChildren();readout.textContent='Checking copy…';
                try {
                  var bytes=await U.generationLegacyReview.readSelected(result,selected,kind);
                  if(!modal.isConnected)return;
                  if(/\.webm$/i.test(selected)) {
                    var href=URL.createObjectURL(new Blob([bytes],{type:'audio/webm'})), link=el('a','Download recording');
                    link.href=href;link.download=selected.split('/').pop();readout.replaceChildren(link);
                    modal.addEventListener('close',function () {URL.revokeObjectURL(href);},{once:true});
                  } else {
                    var text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
                    readout.replaceChildren(el('pre',text,'sync-old-copy'));
                  }
                }catch(e) {readout.textContent='Could not verify this copy. Close and check again.';}
                finally {button.disabled=false;}
              });
              section.append(button,readout);
            }
            if(legacy)copy('View old OneDrive copy',path,'legacy');
            if(prior)copy('View saved baseline',prior,'baseline');
          }
          result.changes.forEach(function (row) {
            var k=row.path.toLowerCase();
            entry(row.path,row.kind==='legacy-edited'?'Changed in old OneDrive':row.kind==='legacy-added'?'Added in old OneDrive':'Missing from old OneDrive',
              row.kind!=='legacy-missing',baseline.get(k),modal);baseline.delete(k);
          });
          baseline.forEach(function (path) {entry(path,'Saved at cutover',false,path,saved);});
          if(baseline.size)modal.append(saved);
        }).catch(function () {status.textContent='Could not verify the old OneDrive copies. Close and check again.';});
      };
      var request = 0, selected = null, busy = false, deactivationReport = null, joinReview = null;
      var returning=null, selection=new Map(), chosen=null, checkFailed=false, generationPaused=false, pendingReturn=false;
      function actionButton(text, fn) {
        var button = el('button', text, 'ubtn');
        button.type = 'button'; button.onclick = fn;
        return button;
      }
      async function deviceAction(fn, confirmed) {
        if (busy) return;
        busy = true;
        deactivationReport = null;
        actionNote.textContent = '';
        drawActions();
        try {
          if (!generationPaused&&!await U.outline.flushAndCheck()) { actionNote.textContent = 'Retry unsaved changes before changing device registration.'; return; }
          var result = await fn();
          selected = null;
          if (result?.reload||result?.self) {location.reload();return;}
          if(result?.generation) {actionNote.textContent='Device deactivated. Its files and sign-in stayed on that device.';return;}
          if (confirmed) { joinReview = null; actionNote.textContent = confirmed; U.record.stopPlay(); U.refresh(); }
          else { deactivationReport = result; actionNote.textContent = 'Checking devices on OneDrive…'; }
        } catch (e) {
          selected = null; joinReview = null;
          actionNote.textContent = e.kind === 'device-hold' ? e.message : e.kind === 'conflict' ?
            'The device record changed. Check the list and try again.' : 'Could not confirm the device change on OneDrive. Check the list before retrying.';
        } finally { busy = false; refreshDevices(); }
      }
      function localCount(files, recordings) {
        return files + (files === 1 ? ' file' : ' files') + ', ' + recordings + (recordings === 1 ? ' queued recording' : ' queued recordings');
      }
      function cardTime(card) {
        var at = card.lastOk && new Date(card.lastOk);
        return at ? 'Last sync: ' + odDate.format(at) + ', ' + odTime.format(at) : 'No successful sync yet.';
      }
      function chooseStep() {
        var step=chosen ? 3 : returning ? 2 : 1;
        var steps=el('div',null,'sync-rejoin-steps');
        ['Check','Compare','Rejoin'].forEach(function (label,i) {
          var n=i+1, tile=el('span',n+' '+label,'sync-rejoin-step'+(step===n?' current':n<step?' done':''));
          if(step===n) tile.setAttribute('aria-current','step');
          steps.append(tile);
        });
        actions.append(steps);
        function heading(text) { actions.append(el('h4',text,'sync-rejoin-heading')); }
        function primary(text,fn) { var b=actionButton(text,fn); b.classList.add('sync-rejoin-primary'); actions.append(b); return b; }
        async function runCheck() {
          busy=true; checkFailed=false; returning=null; chosen=null; selection.clear(); drawActions();
          try {
            if (!generationPaused&&!await U.outline.flushAndCheck()) throw Error('Unsaved notes');
            returning=await U.devices.reviewReturning();
            if (!returning.rows.length && !returning.files && !returning.recordings) chosen=await U.devices.confirmReturning(returning.id,[],'notes');
          } catch(e) {
            try {
              var earlier=await U.devices.checkNewDevice();
              if (earlier.pending) joinReview=earlier;
              else checkFailed=true;
            } catch (ignored) { checkFailed=true; }
          } finally { busy=false; drawActions(); }
        }
        if (step===1) {
          heading('Old, untrusted device');
          actions.append(el('div',checkFailed?'Check failed. Download only.':'Download only. Uploads blocked.',checkFailed?'note sync-rejoin-error':'note'));
          primary(checkFailed?'Check again':'Check device',runCheck);
          return;
        }
        if (step===3) {
          heading('Ready to rejoin');
          var restored=chosen.choices.filter(function (r) {return r.action==='restore' || r.action==='restore-new';}).length;
          var deleted=chosen.choices.length-restored;
          if (chosen.mode==='cloud') {
            actions.append(el('div','Replace all local app data with OneDrive.','note'));
            actions.append(el('div',localCount(chosen.files,chosen.recordings)+' go to this device’s Recycle Bin.','note'));
          } else {
            actions.append(el('div',deleted+' to delete locally · '+restored+' to restore','note'));
            chosen.choices.forEach(function (r) {
              var entry=el('div',null,'sync-review-entry'), row=el('div',null,'row sync-review-file');
              row.append(el('strong',r.title),el('span',r.action==='restore'?'Restore':r.action==='restore-new'?'Restore as new note':'Delete Local','note'));
              entry.append(row);actions.append(entry);
            });
            if (restored) actions.append(el('div','Restores upload on the first sync.','note'));
          }
          primary('Rejoin device',function () {
            var id=returning.id, mode=chosen.mode, plan=mode==='cloud'?[]:Array.from(selection);
            returning=null; chosen=null; selection.clear();
            deviceAction(function () {return U.devices.rejoinReturning(id,plan,mode);},'The first OneDrive download is complete.');
          });
          actions.append(actionButton('Back',function () {chosen=null;drawActions();}));
          return;
        }
        heading('Compare');
        var modes=el('div',null,'sync-rejoin-modes');
        var wipe=actionButton('Delete all local and use cloud version',function () {confirmMode('cloud');});
        wipe.classList.add('sync-rejoin-wipe'); modes.append(wipe);
        var compare=actionButton('Compare Data',showCompare);
        compare.classList.add('sync-rejoin-primary');modes.append(compare);actions.append(modes);
        async function confirmMode(mode) {
          busy=true;drawActions();
          try { chosen=await U.devices.confirmReturning(returning.id,mode==='cloud'?[]:Array.from(selection),mode); }
          catch (e) { returning=null;chosen=null;selection.clear();checkFailed=true; }
          finally {busy=false;drawActions();}
        }
        function showCompare() {
          var modal=el('dialog',null,'sync-rejoin-dialog'), top=el('div',null,'sync-rejoin-dialog-top');
          var title=el('h2','Compare Data'), close=actionButton('×',function () {modal.close();});
          title.id='ultima-compare-data-heading';modal.setAttribute('aria-labelledby',title.id);close.setAttribute('aria-label','Close');
          top.append(title,close);modal.append(top);
          modal.append(el('div',returning.rows.length+(returning.rows.length===1?' note needs a choice.':' notes need a choice.'),'note'));
          var done=actionButton('Done',function () {modal.close();confirmMode('notes');});done.classList.add('sync-rejoin-primary');
          returning.rows.forEach(function (r) {
            var entry=el('div',null,'sync-review-entry'), line=el('div',null,'row sync-review-file');
            var status=r.state==='different'?'Different':r.state==='held'?'Could not verify':'Device only';
            line.append(el('strong',r.title),el('span',status,'note'));entry.append(line);
            if(r.state==='different') {
              entry.append(el('div','Device: '+r.title,'note'),el('div','OneDrive: '+r.cloudTitle,'note'));
              if(r.detail)entry.append(el('div',r.detail,'note'));
            }
            var buttons=el('div',null,'sync-rejoin-choices');
            var restore=r.state==='local'?['restore-new','Restore as new note']:['restore','Restore'];
            [['delete-local','Delete Local'],restore].forEach(function (choice) {
              var b=actionButton(choice[1],function () {
                selection.set(r.key,choice[0]);
                buttons.querySelectorAll('button').forEach(function (btn) {btn.setAttribute('aria-pressed',String(btn===b));});
                done.disabled=selection.size!==returning.rows.length;
              });
              b.disabled=!r.choices.includes(choice[0]);b.setAttribute('aria-pressed',String(selection.get(r.key)===choice[0]));
              buttons.append(b);
            });
            entry.append(buttons);
            if (!r.choices.includes(restore[0])) entry.append(el('div','Restore could not be verified.','note'));
            modal.append(entry);
          });
          done.disabled=selection.size!==returning.rows.length;
          modal.append(done);document.body.append(modal);
          modal.addEventListener('close',function () {modal.remove();if(compare.isConnected)compare.focus();},{once:true});
          modal.showModal();
        }
      }
      function drawActions() {
        actions.replaceChildren();
        if (busy) { actions.appendChild(el('div', 'Checking device registration…', 'note')); return; }
        if(U.generationRuntime.selected()&&!U.generationActivation?.enabled)return;
        if(generationPaused) {
          if(pendingReturn) {
            actions.append(el('div','The checked workspace and note choices are saved on this device.','note'),actionButton('Finish pending Rejoin',function () {deviceAction(U.devices.recoverGenerationReturn); }));
          } else chooseStep();
          return;
        }
        if (selected) {
          var target = selected;
          actions.appendChild(el('div', target.thisDevice ? 'Deactivate this device?' : 'Deactivate this ' + target.label.toLowerCase() + '?', 'sync-device-question'));
          if (!target.thisDevice) actions.appendChild(el('div', cardTime(target), 'note'));
          actions.appendChild(el('div',target.generation?'Verified OneDrive Sync will stop on that device. Its files and sign-in stay. It must check and rejoin before uploading again.':'Its sync record will be removed. Files and sign-in stay on the device. Older app versions may still sync.', 'note'));
          var confirm = actionButton('Deactivate device', function () { deviceAction(async function () {
            if(!target.generation)return U.devices.deactivate(target.id,target.rev);
            return Object.assign({generation:true},await U.devices.deactivateGeneration(target));
          }); });
          var cancel = actionButton('Cancel', function () { selected = null; drawActions(); refreshDevices(); });
          actions.append(confirm, cancel);
        } else if(U.generationRuntime.selected())return;
        else if (joinReview) {
          actions.appendChild(el('div', 'Start again from OneDrive?', 'sync-device-question'));
          actions.appendChild(el('div', joinReview.hasOld ?
            'This will move your previous workspace (' + localCount(joinReview.files,joinReview.recordings) + ', and any saved drafts) to a Recycle Bin on this device. It will not be synced or backed up.' :
            joinReview.pending ? 'Finish the first OneDrive download. Upload is still paused.' :
            'OneDrive will supply the first download. No existing device files will be uploaded.', 'note'));
          actions.append(actionButton('Start from OneDrive', function () {
            deviceAction(function () { return U.devices.rejoin(); }, 'The first OneDrive download is complete. Choose Sync now to resume normal sync.');
          }), actionButton('Cancel', function () { joinReview = null; drawActions(); }));
        } else if (U.devices.paused() || U.devices.needsReview()) chooseStep();
      }
      function refreshDevices() {
        updateCollision();updateWeekly();
        var waiting = ++request;
        refreshOldDrive(waiting);
        drawActions();
        var opened=localStorage.getItem(U.workspaceChoice)!==null;
        if(!opened)U.devices.inspectMembership().then(function () { if (waiting === request && actions.isConnected) drawActions(); });
        var preserved=U.legacyStore.localArchives().then(function (rows) {return rows.map(function (row) {return {row:row,read:U.legacyStore.localArchive};});});
        var generationArchives=opened?U.generationRuntime.archives().then(function (rows) {return rows.map(function (row) {return {row:row,read:U.generationRuntime.archives};});}):Promise.resolve([]);
        Promise.all([preserved,generationArchives.catch(function () {return null;})]).then(function (lists) {
          var rows=lists.filter(Boolean).flat(), partial=!lists[1];
          if (waiting !== request || !archives.isConnected) return;
          archives.replaceChildren();
          if (!rows.length&&!partial) return;
          archives.append(el('strong', 'Device-only Recycle Bin'), el('div', 'Old workspaces are kept in this browser, separate from sync and ordinary backups. Sign in to the original OneDrive account to open them.', 'note'));
          if(partial)archives.append(el('div','Could not read the selected OneDrive workspace’s device-only copies.','note'));
          rows.sort(function (a,b) { return b.row.created-a.row.created; }).forEach(function (entry) {
            var row=entry.row;
            archives.append(el('div', odDate.format(new Date(row.created)) + ': ' + localCount(row.counts.files,row.counts.queue), 'note'));
            archives.append(actionButton('Download local copy', async function () {
              try {
                var data = await entry.read(row.id);
                if (!data.length) throw Error('Local archive could not be read.');
                var href = URL.createObjectURL(new Blob([JSON.stringify({format:'ultima-device-local-archive',version:1,entries:data})], {type:'application/json'}));
                var link = el('a'); link.href = href; link.download = 'Ultima-local-archive-' + row.id + '.json';
                link.click(); setTimeout(function () { URL.revokeObjectURL(href); }, 5000);
              } catch (e) { actionNote.textContent = 'Could not download the local copy. Nothing was removed.'; }
            }));
          });
        }).catch(function () { if (waiting === request && archives.isConnected) archives.textContent = 'Could not read the device-only Recycle Bin.'; });
        deviceNote.textContent = U.devices.note();
        deviceNote.hidden = !deviceNote.textContent;
        if(opened&&U.generationActivation?.enabled)U.generationRuntime.open().then(async function (r) {
          if(waiting!==request||!actions.isConnected)return;
          generationPaused=r.state==='paused';
          pendingReturn=generationPaused&&await U.generationRuntime.returnPending().catch(function () {return false;});
          if(waiting!==request||!actions.isConnected)return;
          if(generationPaused) {
            list.textContent='This device is deactivated. Its local files and recordings were kept.';
            deviceNote.hidden=true;
          } else if(!U.store.workspaceCurrent())list.textContent='Reload to verify the new workspace.';
          drawActions();
        }).catch(function () {if(waiting===request&&list.isConnected&&!U.store.workspaceCurrent())list.textContent='Reload to verify the new workspace.';});
        if(opened&&!U.store.workspaceCurrent()) {list.textContent=U.generationActivation?.enabled?'Checking the verified OneDrive workspace…':'Reload to verify the new workspace.';return;}
        U.devices.list().then(function (cards) {
          if (!list.isConnected || waiting !== request || box.dataset.tab !== 'sync') return;
          list.textContent = cards === null ? 'Could not verify devices on OneDrive.' : cards.length ? '' : 'No active devices.';
          if (deactivationReport) {
            if (!cards || !deactivationReport.verifyScope()) actionNote.textContent = 'Could not confirm deactivation in the current OneDrive device list.';
            else actionNote.textContent = cards.some(function (card) { return card.id === deactivationReport.id; }) ?
              deactivationReport.returned : deactivationReport.message;
          }
          if (!cards) return;
          var canManage = cards.some(function (card) { return card.thisDevice; });
          cards.forEach(function (card) {
            var row = el('div', null, 'sync-device');
            var heading = el('div', null, 'sync-device-title');
            heading.appendChild(el('strong', card.label));
            if (card.thisDevice) heading.appendChild(el('span', 'This device', 'sync-device-own'));
            if (canManage && (card.generation?U.generationActivation?.enabled:!U.devices.paused() || card.thisDevice && U.devices.pauseMatchesCard())) {
              var deactivate = actionButton('Deactivate', function () {
                if (busy) return;
                selected = card;
                deactivationReport = null;
                actionNote.textContent = '';
                drawActions();
                actions.querySelector('button').focus();
              });
              deactivate.setAttribute('aria-label', card.thisDevice ? 'Deactivate this device' : 'Deactivate ' + card.label.toLowerCase() + ', ' + cardTime(card));
              heading.appendChild(deactivate);
            }
            row.appendChild(heading);
            if (card.joined !== null) row.appendChild(el('div', 'Joined: ' + odDate.format(new Date(card.joined)), 'note'));
            row.appendChild(el('div', cardTime(card), 'note'));
            list.appendChild(row);
          });
        });
      }
      refreshDevicePanel = refreshDevices;
      refreshDevices();

      /* Files waiting for the user's choice. Only visible when there are any. */
      reviewRow = el('div', null, 'row');
      reviewRow.appendChild(el('span', 'Files waiting for your choice'));
      var rb = el('button', 'Review');
      rb.type = 'button';
      rb.onclick = async function () {
        U.modal.close();
        try {
          var reviewed = await U.sync.review(true);
          if (reviewed === 0 && !U.modal.isOpen()) await U.modal.ask('No conflicts to review',
            'No connected files currently need a choice.', [{ label: 'Back to Sync', value: true, primary: true }], true);
        } catch (e) {
          if (!U.modal.isOpen()) await U.modal.ask('Could not review conflicts', 'Try again from Sync settings.', [{ label: 'Back to Sync', value: true, primary: true }], true);
        } finally { if (!U.modal.isOpen() && U.session.signedIn() && !U.session.changing) openSettings('sync'); }
      };
      reviewRow.appendChild(rb);
      reviewRow.hidden = !U.sync.status.conflicts;
      box.appendChild(reviewRow);

      /* A paused store (different account, empty folder, mass deletion) waits for a decision. */
      guardRow = el('div', null, 'row');
      guardRow.appendChild(el('span', 'Paused store needs your decision'));
      var grb = el('button', 'Review');
      grb.type = 'button';
      grb.onclick = function () { reviewGuardsFromSettings('sync'); };
      guardRow.appendChild(grb);
      guardRow.hidden = !U.sync.status.guards.length;
      box.appendChild(guardRow);

      cb.onchange = function () {
        localStorage.setItem(SY, cb.checked ? '1' : '0');
        num.disabled = unit.disabled = !cb.checked;
        schedule();
      };
      function apply() {
        var v = Math.round((+num.value || 0) * (+unit.value));
        if (!isFinite(v) || v < 10) v = 10;
        localStorage.setItem(SS, String(v));
        if (v % 60 === 0) { num.value = String(v / 60); unit.value = '60'; }
        else { num.value = String(v); unit.value = '1'; }
        schedule();
      }
      num.onchange = apply;
      unit.onchange = apply;
      if (U.session.active().length > 1) {
        var vr = el('div', null, 'row'), vl = el('div'), vn = el('div', 'Check that both stores match this device', 'note');
        vl.appendChild(el('span', 'Check copy'));
        vl.appendChild(vn);
        vr.appendChild(vl);
        var vb = el('button', 'Check');
        vb.type = 'button';
        vb.onclick = async function () {
          vb.disabled = true;
          vn.textContent = 'Checking';
          var res = await U.sync.verify();
          vn.textContent = res.map(function (o) {
            if (o.error) return o.name + ': could not check (' + o.error + ')';
            var bad = o.missing + o.differ;
            return o.name + ': ' + o.ok + ' of ' + o.total + ' match' + (bad ? ', ' + o.missing + ' missing, ' + o.differ + ' different' : '') +
              (o.waiting ? ', ' + o.waiting + ' waiting' : '') + (o.extra ? ', ' + o.extra + ' only there' : '');
          }).join('. ');
          vb.disabled = false;
        };
        vr.appendChild(vb);
        box.appendChild(vr);
      }
    }
  }, {
    id: 'view', title: 'View', build: function (box) {
      var row = el('div', null, 'row');
      row.appendChild(el('span', 'Zoom'));
      var ctl = zoomCtl(function () { enterZoom(); });
      row.appendChild(ctl.node);
      box.appendChild(row);
      box.appendChild(el('div', 'Saved on this device only, with the theme. Tap + or - to see the page behind; tap an empty spot to go back.', 'note'));
      /* Home tabs and the shortcut dial share the cloud-backed Home settings. */
      if (U.home) U.home.load().then(function () {
        if (box.firstChild !== row) return;
        function redraw() { openSettings('view'); }
        U.home.settingsBuild(box, redraw);
        U.home.shortcutSettings(box, redraw);
      }, function () {});
    }
  }, {
    id: 'backup', title: 'Backup', build: function (box) {
      var storage = el('div', 'Persistent storage: checking…', 'note');
      box.appendChild(storage);
      U.store.persistenceStatus().then(function (granted) {
        var label = granted === true ? 'on. Manual clearing still removes local data.'
          : granted === false ? 'off.' : 'status unavailable.';
        storage.textContent = 'Persistent storage: ' + label;
      });
      if (U.backup) { U.backup.settingsBuild(box, function () { openSettings('backup'); }); return; }
      var status = el('div', 'Loading Backup…', 'note'); status.setAttribute('role', 'status'); box.appendChild(status);
      U.loadBackup(false).then(function (backup) {
        if (!status.isConnected) return;
        status.remove(); backup.settingsBuild(box, function () { openSettings('backup'); });
      }).catch(function () {
        if (!status.isConnected) return;
        status.textContent = 'Backup could not load. ';
        var retry = el('button', 'Try Backup again'); retry.type = 'button';
        retry.onclick = function () { openSettings('backup'); }; status.appendChild(retry);
      });
    }
  }, {
    id: 'bin', title: 'Delete', build: function (box) { U.bin.build(box, function () { openSettings('bin'); }); }
  }, {
    id: 'download', title: 'Download', build: buildDownloads
  }];

  var lastTab = 'login';
  function openSettings(tab) {
    var body = el('div', null, 'stbody'), tabs = el('div', null, 'stabs'), pane = el('div', null, 'spane');
    function show(st) {
      lastTab = st.id;
      stEl = null;
      refreshDropboxReview = null;
      refreshDevicePanel = null;
      reviewRow = null;
      guardRow = null;
      Array.prototype.forEach.call(tabs.children, function (b) {
        var on = b.getAttribute('data-tab') === st.id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      pane.dataset.tab = st.id;
      pane.textContent = '';
      st.build(pane);
    }
    SETTINGS.forEach(function (st) {
      var b = el('button', null, 'stab');
      var symbol = { login: 'user', sync: 'sync', view: 'sliders', backup: 'backup', bin: 'trash', download: 'download' };
      b.append(U.fields.svg(symbol[st.id]), el('span', st.title));
      b.type = 'button';
      b.setAttribute('data-tab', st.id);
      b.onclick = function () { show(st); };
      tabs.appendChild(b);
    });
    body.appendChild(tabs);
    body.appendChild(pane);
    U.modal.open('Settings', body, { cls: 'st', onClose: exitZoom });
    show(SETTINGS.filter(function (st) { return st.id === (tab || lastTab); })[0] || SETTINGS[0]);
  }

  /* Menu */
  function ibtn(label, node) {
    var b = el('button', null, 'ib');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.appendChild(node);
    return b;
  }

  /* Menu footer: last sync on the left; Theme and Settings on the right. */
  function menuBar(withSettings) {
    var bar = el('div', null, 'mbar');
    if (withSettings) {
      bar.appendChild(el('span', U.sync.presentStatus().compact, 'mlast'));
    }
    var themes = window.UltimaTheme, tb = ibtn('Theme', U.fields.svg(themes.current().icon));
    function describeTheme() {
      tb.title = 'Theme: ' + themes.current().name;
      tb.setAttribute('aria-description', 'Current theme: ' + themes.current().name);
    }
    describeTheme();
    tb.onclick = function (e) {
      e.stopPropagation();
      tb.replaceChildren(U.fields.svg(themes.next().icon));
      describeTheme();
    };
    tb.classList.add('first');
    bar.appendChild(tb);
    if (withSettings) {
      var gb = ibtn('Settings', U.fields.svg('gear'));
      gb.onclick = function () { closePop(); openSettings(); };
      bar.appendChild(gb);
    }
    return bar;
  }

  function openPop(err) {
    pop.textContent = '';
    var act = U.session.active();
    if (err) {
      var m = el('span', err);
      m.id = 'msg';
      m.setAttribute('role', 'alert');
      pop.appendChild(m);
    }
    if (act.length) {
      var cl = el('div', null, 'mclouds');
      U.remotes.forEach(function (r) {
        var on = r.auth.signedIn(), av = el('div', null, 'av' + (on ? '' : ' off'));
        av.appendChild(U.fields.svg(r.id === 'od' ? 'onedrive' : 'dropbox'));
        av.setAttribute('role', 'img');
        av.setAttribute('aria-label', r.name + (on ? ': connected' : ': not connected'));
        av.title = av.getAttribute('aria-label');
        if (r.id === 'od') odBadge = av;
        cl.appendChild(av);
      });
      pop.appendChild(cl);
      if (U.odAuth.signedIn()) pop.appendChild(makeOdNote());
      pop.appendChild(menuBar(true));
    } else {
      pop.appendChild(menuBar(false));
      U.remotes.forEach(function (r) {
        var c = el('button', 'Continue with ' + r.name);
        c.type = 'button';
        c.onclick = function () { c.disabled = true; U.session.login(r.id); };
        pop.appendChild(c);
      });
    }
    if (pop.hidden) releasePopLayer = U.layers.push(closePop, { isOpen: function () { return !pop.hidden; } });
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    updateOneDrive();
  }

  /* Log out (warns when edits have not reached a store) */
  function withSyncLock(fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.sync', fn) : fn();
  }

  /* Disconnect a provider without clearing device data or racing a sync acknowledgement. */
  async function disconnect(r) {
    if (U.session.active().length <= 1) { U.modal.close(); logout(); return; }
    if (U.session.changing) return;
    if(localStorage.getItem(U.workspaceChoice)!==null) {
      await U.modal.ask('Cloud account kept connected','This workspace cannot safely change accounts yet. Nothing was changed.',[{label:'OK',value:true}],true);return;
    }
    U.session.changing = true;
    stopWatcher();
    var originalIdentity = JSON.stringify(r.auth.identity());
    try {
      await U.sync.running;
      await U.audio.idle();
      for (;;) {
        var reviewed = await U.sync.pendingFor(r.id);
        if (reviewed.edits || reviewed.deletes) {
          U.modal.close();
          var choice = await U.modal.ask('Disconnect ' + r.name + '?',
            reviewed.edits + ' edit(s) and ' + reviewed.deletes + ' permanent deletion(s) have not reached ' + r.name + '. ' +
            'Local edits stay here. Pending deletions can retry when this same account reconnects.',
            [{ label: 'Stay connected', value: false, primary: true }, { label: 'Disconnect', value: true }], false);
          if (!choice) { openSettings('login'); return; }
        }
        var done = await withSyncLock(async function () {
          if (!r.auth.signedIn() || JSON.stringify(r.auth.identity()) !== originalIdentity) throw new Error('The connected account changed.');
          var current = await U.sync.pendingFor(r.id);
          if (current.key !== reviewed.key) return false;
          await U.cloudUI.clear(r.id).catch(function () {});
          await U.session.logout(r.id);
          await U.sync.forget(r.id);
          return true;
        });
        if (done) break;
      }
      paint(); openSettings();
    } catch (e) {
      paint(); U.refresh();
      await U.modal.ask('Could not finish disconnecting', 'Check which accounts are connected in Settings.', [{ label: 'OK', value: true }], true);
    } finally { U.session.changing = false; schedule(); }
  }

  async function logout() {
    if (U.session.changing) return;
    if(localStorage.getItem(U.workspaceChoice)!==null) {
      await U.modal.ask('Cloud account kept connected','This workspace cannot safely change accounts yet. Nothing was changed.',[{label:'OK',value:true}],true);return;
    }
    U.session.changing = true;
    stopWatcher();
    closePop();
    try {
      var rootView = document.getElementById('view');
      var active = document.activeElement;
      if (active && active.blur) active.blur();
      if (rootView) rootView.inert = true;
      if (!await U.outline.flushAndCheck()) {
        await U.modal.ask('Changes are not saved', 'Retry the unsaved changes before logging out.', [{ label: 'Stay logged in', value: true, primary: true }], true);
        return;
      }
      if (U.record.isBusy()) {
        await U.modal.ask('Finish your recording first', 'Stop the recording before you log out.', [{ label: 'OK', value: true }], true);
        return;
      }
      await U.sync.running;
      await U.audio.idle();
      var state = await U.store.logoutState();
      for (;;) {
        if (state.imported) {
          var backupChoice = await U.modal.ask('Download imported recordings before logging out?',
            state.imported + (state.imported === 1 ? ' imported recording copy is' : ' imported recording copies are') +
              ' only on this device. Logging out removes these copies. Download keeps you signed in so you can check the ZIP first.',
            [{ label: 'Stay logged in', value: 'stay' }, { label: 'Download and stay logged in', value: 'download', primary: true },
             { label: 'Log out without downloading copies', value: 'out' }], 'stay');
          if (backupChoice === 'download') {
            try { await (await U.loadBackup(true)).downloadImportedAudio(); }
            catch (e) {
              await U.modal.ask('Download failed', String(e && e.message || e) + ' You are still signed in.',
                [{ label: 'OK', value: true, primary: true }], true);
            }
            return;
          }
          if (backupChoice !== 'out') return;
        }
        if (state.edits || state.recordings || state.drafts) {
          var waiting = 'Waiting to sync: ' + state.edits + ' edit(s) and ' + state.recordings + ' recording(s).';
          var recovery = state.drafts ? ' Unsaved recovery copies will also be removed.' : '';
          var answer = await U.modal.ask('Log out',
            waiting + ' Logging out removes the local copies.' + recovery,
            [{ label: 'Stay logged in', value: 'stay', primary: true }, { label: 'Log out anyway', value: 'out' }], 'stay');
          if (answer !== 'out') return;
        }
        state = await withSyncLock(async function () {
          var result = await U.store.logoutState(state.key);
          if (result.cleared) {
            U.sync.stop(); U.record.stopPlay();
            U.tasksHub.clearAccountSource();
            U.searchCore.clearHistory();
            await U.session.logout();
            await U.outline.finishRecoveryLogout();
            await U.cloudUI.clear();
          }
          return result;
        });
        if (state.cleared) { paint(); U.refresh(); return; }
      }
    } catch (e) {
      paint(); U.refresh();
      await U.modal.ask('Could not finish logging out', 'Check your sign-in and try again. Ultima cannot confirm that local storage was cleared.', [{ label: 'OK', value: true }], true);
    } finally {
      if (rootView) rootView.inert = false;
      U.session.changing = false;
      U.outline.syncRecovery(true);
      schedule();
    }
  }

  /* Sync timer */
  var timer = null;
  function syncOn() { return !U.session.changing && syncPrefOn() && U.session.signedIn(); }

  /* The one entry point used by the timer, by edits, and by the conflict dialog. */
  U.runSync = function (manual) {
    if (!U.store.workspaceCurrent() || U.session.changing || !U.session.signedIn() || document.hidden || !navigator.onLine || (manual !== true && !syncPrefOn())) return Promise.resolve();
    if(U.generationRuntime.selected())return U.sync.run(manual);
    return U.sync.run(manual).then(function () {
      if (U.sync.status.deviceHeld) return;
      /* A store paused by this cycle asks for its decision now, outside the sync lock.
         It is asked once per app open; Settings keeps the Review button after that. */
      return U.sync.reviewGuards(false);
    }).then(function () {
      if (!U.sync.status.deviceHeld && (manual === true || syncPrefOn())) return U.audio.flush();
    }).then(function () {
      if (U.sync.status.deviceHeld) return;
      if (U.backup) return U.backup.confirmSnapshotRotation();
      return U.store.getMeta('backup.rotation').then(function (pending) {
        if (pending) return U.loadBackup(false).then(function (backup) { return backup.confirmSnapshotRotation(); });
      });
    }).catch(function (e) { console.error(e); });
  };

  function tick() { if (syncOn()) U.runSync(); }

  function schedule() {
    if (timer) { clearInterval(timer); timer = null; }
    stopWatcher();
    if (syncOn()) { timer = setInterval(tick, secs() * 1000); tick(); watchDbx(); }
  }

  document.addEventListener('visibilitychange', function () { if (document.hidden) stopWatcher(); else { tick(); watchDbx(); } });
  addEventListener('offline', stopWatcher);
  addEventListener('online', function () { tick(); watchDbx(); });
  document.addEventListener('visibilitychange', updateOneDrive);
  addEventListener('pageshow', paint);
  addEventListener('storage', function (e) {
    if (e.storageArea !== localStorage) return;
    if ((e.key === U.store.workspaceKey || e.key === U.workspaceChoice) && !U.store.workspaceCurrent()) {
      clearTimeout(timer);
      stopWatcher();
      U.record.stopPlay();
      if (!document.getElementById('workspace-outdated')) {
        var notice = el('div',null,'upd'), reload = el('button','Reload Ultima');
        notice.id='workspace-outdated'; notice.setAttribute('role','alert');
        notice.append(el('span','This tab shows the previous workspace and can no longer save or sync. Copy any unsaved text you want to keep before reloading.'),reload);
        reload.type='button'; reload.onclick=function () { location.reload(); };
        document.body.appendChild(notice);
      }
      return;
    }
    if (e.key === SY || e.key === SS) { schedule(); return; }
    if (U.searchCore.isHistoryReset(e.key)) {
      U.searchCore.clearQueryHere(); U.tasksHub.reloadFilter(); U.refresh(); return;
    }
    if (e.key && e.key !== 'ultima.dbx.token' && e.key !== 'ultima.od.token') return;
    if (refreshDevicePanel && stEl && stEl.isConnected) refreshDevicePanel();
    if (refreshDropboxReview) refreshDropboxReview();
    paint();
    if (!pop.hidden && (!e.key || !e.oldValue || !e.newValue)) openPop();
    if (!e.newValue) { schedule(); U.refresh(); }
  });

  /* Status changes drive the wave ring, the Settings note and the Review row. */
  U.sync.onChange(function (s) {
    var summary = U.sync.presentStatus(s);
    if (summary.syncing) waveStart(); else waveStop();
    updateOneDrive();
    if (stEl) stEl.textContent = summary.settings;
    if (refreshDropboxReview && !summary.syncing) refreshDropboxReview();
    if (refreshDevicePanel && stEl && stEl.isConnected && !summary.syncing && (s.phase === 'idle' || s.kind === 'device-hold')) refreshDevicePanel();
    if (reviewRow) reviewRow.hidden = !summary.needsReview;
    if (guardRow) guardRow.hidden = !summary.hasPausedStores;
  });

  /* Menu events */
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (pop.hidden) openPop(); else closePop();
  });
  document.addEventListener('click', function (e) { if (!pop.contains(e.target)) closePop(); });
  document.getElementById('tagsbtn').addEventListener('click', function () { U.go('tags'); });
  document.getElementById('homebtn').addEventListener('click', function () { U.go('home'); });
  document.getElementById('tasksbtn').addEventListener('click', function () { U.go('tasks'); });
  document.getElementById('graphbtn').addEventListener('click', function () {
    var current = location.hash, from = /^#\/(?:p|h|t)\/[\w-]+$/.test(current) ? current.slice(2) : null;
    U.go('graph', {graphOrigin:from});
  });
  document.getElementById('searchbtn').addEventListener('click', function () { U.go('search'); });

  /* Touch pull at the top of the main scroller saves, syncs and redraws. It never reloads the page. */
  (function () {
    var view = document.getElementById('view');
    if (!view || !('ontouchstart' in window)) return;
    /* Only Home and the tag pages refresh this way (his call, Dec 9); Graph, Search, Bin and item pages do not. */
    function allowed() { var c = U.current || 'home'; return c === 'home' || c === 'tags' || c.slice(0, 2) === 't/'; }
    var THRESH = 70, MAXY = 64;
    var bar = el('div', null, ''); bar.id = 'ptr';
    bar.setAttribute('aria-live', 'polite');
    var circ = el('span', null, 'ptrc');
    circ.appendChild(U.fields.svg('down'));
    circ.appendChild(el('span', null, 'ptrspin'));
    bar.appendChild(circ);
    document.body.appendChild(bar);
    var tracking = false, startY = 0, dy = 0, firing = false;
    function show(y) { bar.style.transform = 'translate(-50%,' + (y - 52) + 'px)'; }
    function hide() { bar.style.transform = ''; bar.classList.remove('ready'); }
    view.addEventListener('touchstart', function (e) {
      if (firing || !allowed() || e.touches.length !== 1 || view.scrollTop > 0) return;
      tracking = true; startY = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    view.addEventListener('touchmove', function (e) {
      if (!tracking || firing) return;
      dy = e.touches[0].clientY - startY;
      if (view.scrollTop > 0 || dy <= 0) { tracking = false; dy = 0; hide(); return; }
      show(8 + Math.min(dy * 0.6, MAXY));
      bar.classList.toggle('ready', dy >= THRESH);
    }, { passive: true });
    function end() {
      if (!tracking) return;
      tracking = false;
      var go = dy >= THRESH; dy = 0;
      if (go) fire(); else hide();
    }
    view.addEventListener('touchend', end, { passive: true });
    view.addEventListener('touchcancel', function () { tracking = false; dy = 0; if (!firing) hide(); }, { passive: true });
    async function fire() {
      firing = true;
      bar.classList.remove('ready'); bar.classList.add('busy');
      show(58);
      try {
        var a = document.activeElement;
        if (a && a !== document.body && a.blur) a.blur();          /* blur flushes the open edit */
        if (await U.outline.flushAndCheck()) await U.runSync(true);                          /* push my edits, pull theirs */
      } catch (e) { /* a sync problem must never break the redraw */ }
      U.refresh();
      bar.classList.remove('busy');
      firing = false;
      hide();
    }
  })();

  async function showCloudDeletionNotice() {
    if (!U.cloudUI || !U.cloudUI.pendingDeletes) return;
    var pending = await U.cloudUI.pendingDeletes();
    var cloud = pending.some(function (job) {
      return job.entries.some(function (entry) { return entry.state === 'checking' || entry.state === 'removed'; });
    });
    var device = (await U.cloudUI.pendingDeviceDeletes()).some(function (job) { return !job.finished; });
    if (!U.session.signedIn() || !cloud && !device) return;
    var bar = el('div', null, 'upd cl-delete-notice');
    bar.setAttribute('role', 'status');
    bar.appendChild(el('span', cloud ? 'Cloud deletion needs a status check.' : 'Device deletion needs a status check.'));
    var check = el('button', 'Check status'), dismiss = el('button', '×', 'x');
    check.type = dismiss.type = 'button';
    dismiss.setAttribute('aria-label', cloud ? 'Hide cloud deletion notice' : 'Hide device deletion notice');
    check.onclick = function () { bar.remove(); U.bin.selectData(); openSettings('bin'); };
    dismiss.onclick = function () { bar.remove(); };
    bar.append(check, dismiss); document.body.appendChild(bar);
  }

  /* Start */
  async function init() {
    var bar = document.getElementById('bbar'), fin = 'none', generation=false;
    try {
      /* A chosen generation has no fallback to the old workspace. */
      if(U.store.workspaceCurrent()) {paint();bar.hidden=false;U.refresh();}
      /* Transcription was removed: drop what it left on the device. */
      if (window.caches) caches.keys().then(function (ks) { ks.forEach(function (k) { if (/^whisper/.test(k)) caches.delete(k); }); }).catch(function () {});
      localStorage.removeItem('ultima-txq'); localStorage.removeItem('ultima-txlog');
      localStorage.removeItem('ultima.dbx.cursor');   /* old version kept it in localStorage; sync now keeps it in the store */
      fin = await U.session.finishLogin();
      generation=await U.generationRuntime.attach();
      if(generation===true)U.refresh();
    } catch (e) {
      fin = 'failed';
      if(!U.generationRuntime.selected())console.error(e);
    } finally {
      bar.hidden = false;
      paint();
      if (fin !== 'none'&&generation!=='paused') U.refresh();
    }
    if(generation==='paused') {openPop('This device is deactivated for OneDrive. Open Settings and choose Sync to check it.');return;}
    if(!U.store.workspaceCurrent()) {openPop('This OneDrive workspace could not be reopened. Reload to check again.');return;}
    if (fin === 'failed') openPop('Sign-in did not finish. Try again.');
    schedule();
    if (U.session.signedIn()) {
      U.store.persist();                            /* ask the browser not to clear our data */
      showCloudDeletionNotice().catch(function () {});
      try { await U.session.loadAccount(); paint(); } catch (e) { /* offline is fine */ }
      await U.sync.recount().catch(function () {});
      if(generation) {
        if(U.generationActivation.enabled&&U.generationWeekly.enabled) {
          function weekly() {
            if(document.hidden||!navigator.onLine)return;
            U.generationRuntime.open().then(U.generationWeekly.run).then(function () {U.sync.weeklyStatus(null);})
              .catch(function () {U.sync.weeklyStatus('Weekly retirement is held. Check its status before trying again. No additional marker removal was allowed.');});
          }
          weekly();setInterval(weekly,3600000);
        }
        return;
      }
      /* A paused store is asked first, even with auto sync off; then conflict choices. */
      function backgroundBackup() {
        if (!U.session.signedIn()) return;
        try {
          var mode = localStorage.getItem('ultima.autobackup');
          if (mode === 'off') return;
          var last = +localStorage.getItem('ultima.autobackup.last') || 0;
          if (Date.now() - last < (mode === 'daily' ? 86400000 : 7 * 86400000)) return;
        } catch (e) { /* defer to Backup when preferences are unavailable */ }
        U.devices.requireAdmission().then(function () { return U.loadBackup(false); })
          .then(function (backup) { return backup.maybeAutoSnapshot(); }).catch(function () {});
      }
      setTimeout(backgroundBackup, 15000);
      setInterval(backgroundBackup, 3600000);
      U.sync.reviewGuards(false).then(function () {
        if (syncPrefOn()) return U.sync.review(false);                         /* files marked "Decide later" are asked again at each open */
      }).catch(function (e) { console.error(e); });
    }
  }
  init();
})();
