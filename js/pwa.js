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

  /* Ask the worker to look for a newer version. */
  function ask() {
    navigator.serviceWorker.ready.then(function (r) {
      if (r.active) r.active.postMessage('check');
    }).catch(function () { /* no worker yet */ });
  }

  function notice() {
    if (shown) return;
    shown = true;
    var bar = el('div', null, 'upd');
    bar.setAttribute('role', 'status');
    bar.appendChild(el('span', 'Update ready'));
    var go = el('button', 'Refresh');
    go.type = 'button';
    go.onclick = function () { location.reload(); };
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
