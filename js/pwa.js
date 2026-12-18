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
  function ask() {
    var now = Date.now();
    if (lastAsk !== null && now >= lastAsk && now - lastAsk < CHECK_EVERY_MS) return;
    if (navigator.onLine === false) return;
    lastAsk = now;
    navigator.serviceWorker.ready.then(function (r) {
      if (r.active) r.active.postMessage('check');
    }).catch(function () { /* no worker yet */ });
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
  addEventListener('online', ask);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) ask(); });
})();
