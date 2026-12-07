/* Ultima alerts: the bell in the bar, its count badge, the Alerts list, and notifications for Dates that have Reminder on.
   The list shows pages whose Date is overdue or due today, and hides pages that are done.
   Notifications are sent while the app is open or was used recently (timers live in the page, nothing runs on a server). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var btn = document.getElementById('bellbtn'), badge = document.getElementById('bellbadge');
  var panel = null, rows = [], timers = [], busy = false, again = false, dirtyT = 0;
  var KEY = 'ultima.notified', DKEY = 'ultima.dismissed';

  /* Dismissed = seen on this device. Kept per device, per page + field + the exact date and time shown:
     moving the date or the time brings the alert back, and a repeat comes back on its next day. */
  function dkey(r) { return r.id + '|' + r.p.f.id + '|' + r.p.eff + 'T' + (r.p.time || ''); }
  /* A task that was checked is handled: dismissals against it are spent. Uncheck it later and a still-due alert comes back. */
  async function spendDone(ds) {
    var ids = {};
    Object.keys(ds).forEach(function (k) { ids[k.split('|')[0]] = 1; });
    ids = Object.keys(ids);
    if (!ids.length) return;
    var tree = await U.tree.load(), defs = await U.tags.list(), ch = false;
    function purge(id) { Object.keys(ds).forEach(function (k) { if (k.split('|')[0] === id) { delete ds[k]; ch = true; } }); }
    for (var i = 0; i < ids.length; i++) {
      var node = tree.get(ids[i]);
      if (!node || node.deleted) continue;
      if (node.cb === 2) { purge(ids[i]); continue; }
      var data = await U.tags.dataOf(ids[i]);
      for (var j = 0; j < defs.length; j++) {
        if (defs[j].deleted || !U.fields.dateField(defs[j])) continue;
        var vals = data.values[defs[j].id];
        if (vals && U.fields.isDone(defs[j], vals, node)) { purge(ids[i]); break; }
      }
    }
    if (ch) dsave(ds);
  }
  function dset() { try { return JSON.parse(localStorage.getItem(DKEY) || '{}'); } catch (e) { return {}; } }
  function dsave(s) {
    var cut = Date.now() - 60 * 86400000, n = {};
    Object.keys(s).forEach(function (k) { if (s[k] > cut) n[k] = s[k]; });
    try { localStorage.setItem(DKEY, JSON.stringify(n)); } catch (e) { /* storage blocked */ }
  }
  /* Dismiss taps made on the system notification are saved by the service worker in its own cache: bring them in. */
  async function pullDismissed() {
    try {
      if (!window.caches) return;
      var c = await caches.open('dismiss-v1'), ks = await c.keys(), s = dset(), ch = false;
      for (var i = 0; i < ks.length; i++) {
        var k = decodeURIComponent(ks[i].url.split('__dismiss/')[1] || '');
        if (k && !s[k]) { s[k] = Date.now(); ch = true; }
        await c.delete(ks[i]);
      }
      if (ch) dsave(s);
    } catch (e) { /* no cache access */ }
  }
  async function closeSystem(keep) {
    try {
      var reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (!reg || !reg.getNotifications) return;
      (await reg.getNotifications()).forEach(function (n) { if (!keep[n.tag]) n.close(); });
    } catch (e) { /* none open */ }
  }
  function dismiss(r) {
    var s = dset(); s[dkey(r)] = Date.now(); dsave(s);
    refresh();
  }

  function days(a, b) {
    function t(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
    return Math.round((t(b) - t(a)) / 86400000);
  }

  /* Every Date that is not done and is overdue or due today, or has a reminder. */
  async function collect() {
    var out = [];
    if (!U.session.signedIn()) return out;
    var defs = await U.tags.list(), tree = await U.tree.load(), t0 = U.fields.today();
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      if (d.deleted || !U.fields.dateField(d)) continue;
      var ids = await U.tags.items(d.id);
      for (var j = 0; j < ids.length; j++) {
        var node = tree.get(ids[j]);
        if (!node || node.deleted) continue;
        var vals = ((await U.tags.dataOf(ids[j])).values[d.id]) || {};
        var p = U.fields.pickDate(d, vals, node);
        if (!p || U.fields.isDone(d, vals, node)) continue;
        out.push({ id: ids[j], title: node.title || 'Untitled', tag: d, p: p, late: Math.max(0, days(p.eff, t0)), state: p.state });
      }
    }
    return out;
  }

  function fireTime(r) {
    var t = r.p.time || '09:00';
    return new Date(+r.p.eff.slice(0, 4), +r.p.eff.slice(5, 7) - 1, +r.p.eff.slice(8, 10), +t.slice(0, 2), +t.slice(3, 5)).getTime();
  }
  function seen() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function mark(k) {
    var s = seen(), cut = Date.now() - 14 * 86400000, n = {};
    Object.keys(s).forEach(function (x) { if (s[x] > cut) n[x] = s[x]; });
    n[k] = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch (e) { /* storage blocked */ }
  }
  async function notify(r) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var key = r.id + '|' + r.p.f.id + '|' + r.p.eff + 'T' + (r.p.time || '09:00');
    if (seen()[key]) return;
    mark(key);
    var body = r.tag.name + ' \u00b7 ' + (r.p.time ? 'Due ' + U.fields.timeText(r.p.time) : 'Due today');
    var o = { body: body, tag: dkey(r), data: { url: '#/p/' + r.id, key: dkey(r) }, actions: [{ action: 'dismiss', title: 'Dismiss' }] };
    try {
      var reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg && reg.showNotification) await reg.showNotification(r.title, o); else new Notification(r.title, o);
    } catch (e) { /* the list still shows it */ }
  }
  function schedule(list) {
    timers.forEach(clearTimeout); timers = [];
    var now = Date.now(), sod = new Date(); sod.setHours(0, 0, 0, 0);
    list.forEach(function (r) {
      if (!r.p.rem && !r.p.rep) return;
      var at = fireTime(r);
      if (at < sod.getTime()) return;
      if (at <= now) { notify(r); return; }
      if (at - now > 86400000) return;
      timers.push(setTimeout(function () { refresh(); }, at - now + 500));
    });
  }

  function draw() {
    var n = rows.filter(function (r) { return r.state; }).length;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = !n;
    btn.setAttribute('aria-label', n ? 'Alerts, ' + n : 'Alerts');
    if (panel) fill();
  }

  function group(box, name, cls, list) {
    if (!list.length) return;
    box.appendChild(el('div', name + ' (' + list.length + ')', 'alg ' + cls));
    list.forEach(function (r) {
      var b = el('div', null, 'alr');
      var dot = U.fields.dot ? U.fields.dot(r.tag.color) : null;
      if (dot) b.appendChild(dot);
      var tx = el('span', null, 'alt');
      tx.appendChild(el('b', r.title));
      tx.appendChild(el('i', r.tag.name + ' \u00b7 ' + (r.state === 'overdue' ? r.late + (r.late === 1 ? ' day late' : ' days late') : 'Due today' + (r.p.time ? ', ' + U.fields.timeText(r.p.time) : ''))));
      b.appendChild(tx);
      var go = el('button', null, 'alo'); go.type = 'button'; go.setAttribute('aria-label', 'Open ' + r.title);
      go.appendChild(U.fields.svg('chevr', 'alc'));
      go.addEventListener('click', function () { close(); U.go('p/' + r.id); });
      tx.addEventListener('click', function () { close(); U.go('p/' + r.id); });
      b.appendChild(go);
      if (r.p.rem) {
        var dm = el('button', null, 'ald'); dm.type = 'button'; dm.setAttribute('aria-label', 'Dismiss');
        dm.appendChild(U.fields.svg('x', 'aldx'));
        dm.addEventListener('click', function () { dismiss(r); });
        b.appendChild(dm);
      }
      box.appendChild(b);
    });
  }
  function fill() {
    panel.textContent = '';
    var hd = el('div', null, 'alh');
    hd.appendChild(el('b', 'Alerts'));
    var x = el('button', null, 'alx'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.appendChild(U.fields.svg('x'));
    x.addEventListener('click', close);
    hd.appendChild(x);
    panel.appendChild(hd);
    var late = rows.filter(function (r) { return r.state === 'overdue'; }).sort(function (a, b) { return b.late - a.late; });
    var td = rows.filter(function (r) { return r.state === 'today'; });
    if (!late.length && !td.length) {
      var em = el('div', null, 'ale');
      em.appendChild(U.fields.svg('bell'));
      em.appendChild(el('span', 'Nothing is due. You are all caught up.'));
      panel.appendChild(em);
    } else {
      var bx = el('div', null, 'alb');
      group(bx, 'OVERDUE', 'red', late);
      group(bx, 'DUE TODAY', 'blue', td);
      panel.appendChild(bx);
      panel.appendChild(el('div', 'Tap an alert to open the page. Done items are not shown.', 'alf'));
    }
    if (rows.some(function (r) { return r.p.rem || r.p.rep; }) && (!('Notification' in window) || Notification.permission !== 'granted')) {
      var al = el('button', 'Allow notifications', 'alallow'); al.type = 'button';
      al.addEventListener('click', function () {
        /* Every tap ends with a visible answer: granted, blocked, unsupported, or no answer from the browser. */
        function perm() { try { return Notification.permission; } catch (e) { return 'denied'; } }
        if (!('Notification' in window)) { al.textContent = 'This browser does not support notifications'; return; }
        if (perm() === 'denied') { al.textContent = 'Notifications are blocked. Allow them in the app or browser site settings.'; return; }
        al.textContent = 'Asking\u2026';
        function note(x) { try { localStorage.setItem('ultima.notifask', x); } catch (e) { /* private mode */ } }
        var done = false, timer = setTimeout(function () { note('no answer'); finish(false); }, 6000);
        function finish(granted) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (granted || perm() === 'granted') {
            note('granted');
            /* Prove the whole path with one real notification through the service worker. */
            try { navigator.serviceWorker.ready.then(function (reg) { reg.showNotification('Ultima', { body: 'Notifications are on', tag: 'welcome' }); }); } catch (e) { /* the next reminder shows it */ }
            refresh();
          } else if (/SamsungBrowser/.test(navigator.userAgent)) {
            al.textContent = 'Samsung Internet stays silent here. Open Ultima in Chrome and tap again, or allow this site in the browser notification settings.';
          } else al.textContent = 'No answer from the browser. Allow notifications for this app in its site settings.';
        }
        try {
          var p = Notification.requestPermission(function (r) { finish(r === 'granted'); });
          if (p && p.then) p.then(function (r) { finish(r === 'granted'); }, function () { finish(false); });
        } catch (e) { /* the push path below still runs */ }
        /* A second prompt path: subscribing to push asks the same notification permission on Chromium browsers,
           and can surface the prompt where a suppressed requestPermission stays silent. The subscription is never used. */
        setTimeout(function () {
          if (done) return;
          try {
            navigator.serviceWorker.ready.then(function (reg) {
              if (done || !reg.pushManager) return;
              reg.pushManager.subscribe({ userVisibleOnly: true }).then(function () { finish(true); }, function () { /* the first path or the timer answers */ });
            });
          } catch (e) { /* no push support: the timer answers */ }
        }, 1500);
      });
      panel.appendChild(al);
    }
  }
  /* Returning from the browser settings should show the new state at once. */
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && panel && !panel.hidden) refresh();
  });

  function open() {
    if (panel) return;
    panel = el('div', null, 'alp');
    panel.id = 'alp';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Alerts');
    document.body.appendChild(panel);
    btn.setAttribute('aria-expanded', 'true');
    fill();
    refresh();
  }
  function close() {
    if (!panel) return;
    panel.remove(); panel = null;
    btn.setAttribute('aria-expanded', 'false');
  }

  async function refresh() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      await pullDismissed();
      var ds = dset(), keep = {};
      await spendDone(ds);
      rows = (await collect()).filter(function (r) {
        /* Keys saved before the exact-time change hold only the day: they still dismiss that day at any time. */
        var k = dkey(r);
        return (r.state || r.p.rem || r.p.rep) && !ds[k] && !ds[k.slice(0, k.lastIndexOf('T'))];
      });
      rows.forEach(function (r) { keep[dkey(r)] = 1; });
      closeSystem(keep);
      schedule(rows);
      draw();
    } catch (e) { /* storage not ready; try again on the next refresh */ }
    busy = false;
    if (again) { again = false; refresh(); }
  }
  function later() { clearTimeout(dirtyT); dirtyT = setTimeout(refresh, 400); }

  btn.addEventListener('click', function () { if (panel) close(); else open(); });
  document.addEventListener('mousedown', function (e) { if (panel && !panel.contains(e.target) && !btn.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('hashchange', function () { close(); later(); });
  var r0 = U.refresh;
  U.refresh = function () { r0(); later(); };
  setInterval(refresh, 60000);
  setTimeout(refresh, 800);

  U.alerts = { refresh: refresh };
})();
