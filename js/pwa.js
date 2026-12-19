/* Ultima offline + updates (PWA).
   - sw.js stores every file of the app on the device, so the app opens without a connection.
   - files.json carries a version number. A new version downloads into a new cache; the worker then
     tells every open page { type: 'update-ready' } and this file shows a small notice.
   - The notice appears only when an update was downloaded while the app was open (a few seconds
     after open, after coming back online, or after returning to the screen). Never on first install
     and never when the app is already current. Refresh loads the new version; the x just hides it. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  var U = window.Ultima, el = U.el;
  var shown = false;

  /* Ask the worker to look for a newer version, at most once per interval:
     switching apps back and forth (or flapping online) must not fetch
     files.json every time. The first ask is never delayed, suppressed
     asks do not push the window out, and the first event after the
     interval asks again. While offline nothing is asked and the window
     is not consumed, so the 'online' event checks right away. */
  var CHECK_EVERY_MS = 15 * 60 * 1000;
  var lastAsk = null;
  function post(message) {
    navigator.serviceWorker.ready.then(function (r) {
      if (r.active) r.active.postMessage(message);
    }).catch(function () { /* no worker yet */ });
  }
  function ask() {
    var now = Date.now();
    if (lastAsk !== null && now >= lastAsk && now - lastAsk < CHECK_EVERY_MS) return false;
    if (navigator.onLine === false) return false;
    lastAsk = now;
    post('check');
    return true;
  }

  /* Reconnecting inside the full-check window still heals the offline
     copy: a bounded same-version repair ask (the worker restores only
     missing/damaged entries of the version already confirmed, never
     installs a newer version and never shows the update notice).
     Flapping must not turn that into a request burst, so reconnects
     are debounced until the connection stays up briefly, an 'offline'
     event cancels a pending ask, and repair asks are at most one per
     REPAIR_EVERY_MS per page (the worker coalesces across pages too).
     A full check does not consume the repair allowance: the first
     reconnect after it may still need to restore an entry. */
  var REPAIR_EVERY_MS = 30 * 1000;
  var REPAIR_DELAY_MS = 1000;
  var lastRepairAsk = null, repairTimer = null;
  function cancelRepair() {
    if (repairTimer !== null) { clearTimeout(repairTimer); repairTimer = null; }
  }
  function onOnline() {
    if (ask()) { cancelRepair(); return; }  /* full check covers repair too */
    if (navigator.onLine === false || repairTimer !== null) return;
    var now = Date.now();
    if (lastRepairAsk !== null && now >= lastRepairAsk && now - lastRepairAsk < REPAIR_EVERY_MS) return;
    repairTimer = setTimeout(function () {
      repairTimer = null;
      if (navigator.onLine === false) return;
      if (ask()) return;  /* the full-check window opened meanwhile */
      lastRepairAsk = Date.now();
      post('repair');
    }, REPAIR_DELAY_MS);
  }

  function notice() {
    if (shown) return;
    shown = true;
    var bar = el('div', null, 'upd');
    bar.setAttribute('role', 'status');
    var copy = el('div', null, 'upd-copy');
    var title = el('strong', 'Update ready');
    copy.append(title, el('small', 'Refresh when you finish editing.'));
    bar.appendChild(copy);
    var go = el('button', 'Refresh');
    go.type = 'button';
    go.onclick = async function () {
      go.disabled = true;
      var a = document.activeElement;
      if (a && a !== go && a.blur) a.blur();
      try {
        if (U.session.changing || U.record.isBusy() || !await U.outline.flushAndCheck() || U.session.changing || U.record.isBusy()) {
          title.textContent = 'Finish saving before refresh';
          return;
        }
        location.reload();
      } finally { go.disabled = false; }
    };
    var x = el('button', '×', 'x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Hide update notice');
    /* Just hidden, not answered forever: a later update shows the notice again. */
    x.onclick = function () { bar.remove(); shown = false; };
    bar.appendChild(go);
    bar.appendChild(x);
    document.body.appendChild(bar);
  }

  navigator.serviceWorker.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'update-ready') notice();
  });

  addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').then(ask).catch(function () { /* offline first run */ });
  });
  addEventListener('online', onOnline);
  addEventListener('offline', cancelRepair);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) ask(); });
})();
