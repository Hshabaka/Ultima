/* Timed reminders from any Date field, whether on a tag or directly on a line.
   The page schedules delivery while running; a service worker handles system notification taps.
   A closed web app has no timer and cannot guarantee background delivery. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var btn = document.getElementById('bellbtn'), badge = document.getElementById('bellbadge');
  var panel = null, list = null, permissionButton = null, permissionNote = null, listKey = null;
  var releaseLayer = null;   /* B22: Escape stack entry while the panel is open */
  var asking = false, rows = [], timers = [], busy = false, again = false, dirtyT = 0;
  var sending = {}, retries = {}, retryT = 0;   /* B12: in-flight displays, and bounded retries after a failed one */
  var KEY = 'ultima.notified', DKEY = 'ultima.dismissed', INLINE = '@inline';

  /* Dismissed = seen on this device. Kept per device, per page + field + the exact date and time shown:
     moving the date or the time brings the alert back, and a repeat comes back on its next day. */
  function dkey(r) { return [r.id, r.tag ? r.tag.id : INLINE, r.p.f.id, r.p.eff + 'T' + r.p.time].join('|'); }
  /* A task that was checked is handled: dismissals against it are spent. Uncheck it later and a still-due alert comes back. */
  function alertInputs() {
    var tabs = U.home ? U.data.read(U.home.TPATH).then(function (raw) { return U.home.decode(raw).tabs; }).catch(function () { return []; }) : [];
    return Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR), tabs]);
  }
  function spendDone(ds, parts) {
    var ids = {};
    Object.keys(ds).forEach(function (k) { ids[k.split('|')[0]] = 1; });
    ids = Object.keys(ids);
    if (!ids.length) return;
    var tree = parts[0], defs = parts[1], ch = false, tdata = {};
    parts[2].forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    function purge(id) { Object.keys(ds).forEach(function (k) { if (k.split('|')[0] === id) { delete ds[k]; ch = true; } }); }
    for (var i = 0; i < ids.length; i++) {
      var node = tree.get(ids[i]);
      if (!node || node.deleted) continue;
      if (node.cb === 2) { purge(ids[i]); continue; }
      var data = tdata[ids[i]] || { values: {} };
      for (var j = 0; j < defs.length; j++) {
        var def = defs[j], vals = data.values[def.id];
        if (def.deleted || !vals || !U.fields.isDone(def, vals, node)) continue;
        if (def.task) purge(node.id);
        Object.keys(ds).forEach(function (k) {
          var parts = k.split('|');
          if (parts[0] === node.id && (parts[1] === def.id || (parts.length === 3 && def.fields.some(function (f) { return f.id === parts[1]; })))) { delete ds[k]; ch = true; }
        });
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
      /* The welcome (B13) is not an alert row: never close it here, or granting
         permission would dismiss it before it can be read. */
      (await reg.getNotifications()).forEach(function (n) { if (!keep[n.tag] && n.tag !== 'welcome') n.close(); });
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

  function itemRoute(id) { return 'p/' + id; }
  function openItem(r) { U.go(itemRoute(r.id)); }

  /* Only an explicit reminder and a real local date/time can schedule an alert.
     Repeat still advances the date, but cannot send a reminder on its own. */
  function timedDate(value, reminder) {
    if (reminder !== 'at' || typeof value !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d$/.exec(value);
    if (!m || +m[1] < 100) return null;
    var stamp = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (stamp.getUTCMonth() !== +m[2] - 1 || stamp.getUTCDate() !== +m[3]) return null;
    return { day: U.fields.dpart(value), time: U.fields.tpart(value) };
  }
  function itemPlace(tree, tabs, node) {
    var parts = tree.path(node.id).map(function (id) { return tree.get(id); });
    var tabId = parts[0] && parts[0].tab || 'nd';
    var tab = tabs.get(tabId) || (tabId === 'tasks' ? 'Tasks' : tabs.get('nd') || 'Not defined');
    return ['Home', tab].concat(parts.slice(0, -1).map(function (n) { return n.title.trim() || 'Untitled'; })).join(' › ');
  }
  function collect(parts) {
    var out = [];
    if (!parts || !U.session.signedIn()) return out;
    var tree = parts[0], t0 = U.fields.today(), byTag = new Map(), fieldsByItem = new Map();
    var tabs = new Map(parts[3].map(function (t) { return [t.id, t.name]; }));
    parts[1].forEach(function (d) { if (!d.deleted) byTag.set(d.id, d); });
    parts[2].forEach(function (r) { var d = U.tags.parseData(r); fieldsByItem.set(d.id, d); });
    Object.keys(tree.nodes).forEach(function (id) {
      var node = tree.get(id), td = fieldsByItem.get(id), place;
      if (!tree.visible(id) || node.cb === 2 || !/^[\w-]+$/.test(id)) return;
      if (td && td.tags.some(function (tid) {
        var d = byTag.get(tid);
        return d && d.task && U.fields.isDone(d, td.values[tid], node);
      })) return;
      function add(f, value, reminder, repeat, tag) {
        var stamp = timedDate(value, reminder);
        if (!stamp) return;
        var eff = U.fields.nextDay(stamp.day, repeat), state = U.fields.dateState(eff, false);
        if (!place) place = itemPlace(tree, tabs, node);
        var p = { f: f, eff: eff, time: stamp.time, rep: repeat };
        out.push({ id: id, title: node.title.trim() || f.name.trim() || 'Untitled', place: place, tag: tag, p: p,
          late: Math.max(0, days(eff, t0)), state: state });
      }
      node.fl.forEach(function (f) { if (f.type === 'date') add(f, f.value, f.reminder, f.repeat, null); });
      if (td) td.tags.forEach(function (tid) {
        var d = byTag.get(tid), vals = td.values[tid] || {};
        if (!d || U.fields.isDone(d, vals, node)) return;
        d.fields.forEach(function (f) {
          if (f.type === 'date') add(f, vals[f.id], vals[U.fields.remKey(f)], vals[U.fields.repKey(f)], d);
        });
      });
    });
    return out;
  }

  function fireTime(r) {
    var t = r.p.time;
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
    var key = dkey(r);
    var prior = seen(), legacy = r.id + '|' + r.p.f.id + '|' + r.p.eff + 'T' + r.p.time;
    if (prior[key] || prior[legacy] || sending[key]) return;
    sending[key] = 1;
    var body = r.place + ' · ' + (r.p.f.name || 'Date') + ' · ' + U.fields.timeText(r.p.time);
    var o = { body: body, tag: key, data: { url: '#/' + itemRoute(r.id), key: key }, actions: [{ action: 'dismiss', title: 'Dismiss' }] };
    try {
      var reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg && reg.showNotification) await reg.showNotification(r.title, o);
      else {
        var notification = new Notification(r.title, { body: o.body, tag: o.tag });
        notification.onclick = function () { notification.close(); window.focus(); openItem(r); };
      }
      /* B12: record as shown only after the display actually succeeded, so a
         failure stays unmarked and a later refresh (or the retry below) shows it.
         sending[] above keeps overlapping refreshes from showing it twice meanwhile. */
      mark(key);
      delete retries[key];
    } catch (e) {
      /* Not marked: retry on a timer (bounded, so a permanently failing display
         does not loop forever), and any later refresh retries it too. */
      if ((retries[key] || 0) < 3) {
        retries[key] = (retries[key] || 0) + 1;
        clearTimeout(retryT);
        retryT = setTimeout(refresh, 60000);
      }
    } finally {
      delete sending[key];
    }
  }
  function schedule(list) {
    timers.forEach(clearTimeout); timers = [];
    var now = Date.now(), sod = new Date(); sod.setHours(0, 0, 0, 0);
    var checkNextDay = false;
    list.forEach(function (r) {
      var at = fireTime(r);
      if (r.p.rep || at > now) checkNextDay = true;
      if (at < sod.getTime()) return;
      if (at <= now) { notify(r); return; }
      if (at - now > 86400000) return;
      timers.push(setTimeout(function () { refresh(); }, at - now + 500));
    });
    // A page left open must recheck distant reminders when their local day
    // arrives. One midnight timer is enough, including 23- and 25-hour days.
    if (checkNextDay) {
      var midnight = new Date(sod); midnight.setHours(24, 0, 0, 0);
      timers.push(setTimeout(refresh, Math.max(500, midnight.getTime() - now + 500)));
    }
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
      var dot = r.tag && U.fields.dot ? U.fields.dot(r.tag.color) : null;
      if (dot) b.appendChild(dot);
      var tx = el('span', null, 'alt');
      var title = el('b', r.title);
      title.dir = 'auto';
      tx.appendChild(title);
      var detail = el('i');
      detail.appendChild(el('bdi', r.place));
      detail.appendChild(document.createTextNode(' · '));
      detail.appendChild(el('bdi', r.p.f.name || 'Date'));
      detail.appendChild(document.createTextNode(' · ' + (r.state === 'overdue' ? r.late + (r.late === 1 ? ' day late' : ' days late') : 'Due today, ' + U.fields.timeText(r.p.time))));
      tx.appendChild(detail);
      b.appendChild(tx);
      var go = el('button', null, 'alo'); go.type = 'button'; go.setAttribute('aria-label', 'Open ' + r.title);
      go.appendChild(U.fields.svg('chevr', 'alc'));
      go.addEventListener('click', function () { close(); openItem(r); });
      tx.addEventListener('click', function () { close(); openItem(r); });
      b.appendChild(go);
      var dm = el('button', null, 'ald'); dm.type = 'button'; dm.setAttribute('aria-label', 'Dismiss ' + (r.p.f.name || 'reminder'));
      dm.appendChild(U.fields.svg('x', 'aldx'));
      dm.addEventListener('click', function () { dismiss(r); });
      b.appendChild(dm);
      box.appendChild(b);
    });
  }
  function permission() {
    if (!window.Notification || !Notification.requestPermission) return 'unsupported';
    return Notification.permission;
  }
  function updatePermission() {
    if (!permissionButton) return;
    var state = permission();
    var label = state === 'granted' ? 'Device notifications are on' : state === 'denied'
      ? 'Device notifications are blocked' : state === 'unsupported'
        ? 'Device notifications are unavailable' : 'Enable device notifications';
    permissionButton.classList.toggle('on', state === 'granted');
    permissionButton.setAttribute('aria-label', label);
    permissionButton.title = label;
    if (state === 'granted') permissionNote.textContent = '';
  }
  function requestPermission() {
    var state = permission();
    if (state === 'granted' || asking) return;
    if (state === 'unsupported' || state === 'denied') {
      permissionNote.textContent = state === 'unsupported' ? 'This browser does not support device notifications.'
        : 'Notifications are blocked. Allow them in the browser or app site settings.';
      return;
    }
    asking = true;
    permissionNote.textContent = 'Waiting for browser permission…';
    var note = permissionNote;
    var settled = false, timer = setTimeout(function () {
      asking = false;
      if (permissionNote === note) note.textContent = 'No answer from the browser. Check its site settings.';
    }, 6000);
    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      asking = false;
      updatePermission();
      if (result === 'granted') {
        /* B13: say what will arrive, and keep it up until the user dismisses it
           (requireInteraction; closeSystem also exempts the welcome tag). */
        var welcome = {
          body: 'Notifications are on. Ultima can show timed reminders while the web app is running.',
          tag: 'welcome', requireInteraction: true
        };
        if (navigator.serviceWorker) navigator.serviceWorker.ready.then(function (reg) {
          return reg.showNotification('Ultima', welcome);
        }).catch(function () { /* the next reminder can still show */ });
        else try { new Notification('Ultima', welcome); } catch (e) { /* the next reminder can still show */ }
        refresh();
      } else if (permissionNote === note) {
        note.textContent = result === 'denied' ? 'Notifications are blocked. Allow them in the browser or app site settings.'
          : 'Notifications are still off. Check the browser’s site settings.';
      }
    }
    try {
      var p = Notification.requestPermission(finish);
      if (p && p.then) p.then(finish, function () { finish(); });
    } catch (e) { finish(); }
  }
  function fill() {
    updatePermission();
    var late = rows.filter(function (r) { return r.state === 'overdue'; }).sort(function (a, b) { return b.late - a.late; });
    var td = rows.filter(function (r) { return r.state === 'today'; });
    /* Opening and focusing the app refreshes data. Do not swap out a tapped button
       while that refresh is in flight if the visible alerts have not changed. */
    var key = JSON.stringify(late.concat(td).map(function (r) {
      return [dkey(r), r.title, r.place, r.p.f.name, r.state, r.late, r.tag && r.tag.color];
    }));
    if (key === listKey) return;
    listKey = key;
    list.textContent = '';
    if (!late.length && !td.length) {
      var em = el('div', null, 'ale');
      em.appendChild(U.fields.svg('bell'));
      em.appendChild(el('span', 'Nothing is due. You are all caught up.'));
      list.appendChild(em);
    } else {
      group(list, 'OVERDUE', 'red', late);
      group(list, 'DUE TODAY', 'blue', td);
    }
  }
  function open() {
    if (panel) return;
    panel = el('div', null, 'alp');
    panel.id = 'alp';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Alerts');
    var hd = el('div', null, 'alh');
    hd.appendChild(el('b', 'Alerts'));
    var actions = el('div', null, 'alactions');
    permissionButton = el('button', null, 'alx alperm');
    permissionButton.type = 'button';
    permissionButton.appendChild(U.fields.svg('bell'));
    permissionButton.addEventListener('click', requestPermission);
    actions.appendChild(permissionButton);
    var x = el('button', null, 'alx'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.appendChild(U.fields.svg('x'));
    x.addEventListener('click', close);
    actions.appendChild(x);
    hd.appendChild(actions);
    panel.appendChild(hd);
    permissionNote = el('div', null, 'alnote');
    permissionNote.setAttribute('role', 'status');
    panel.appendChild(permissionNote);
    list = el('div', null, 'alb');
    panel.appendChild(list);
    document.body.appendChild(panel);
    releaseLayer = U.layers.push(close, { isOpen: function () { return !!panel; } });
    btn.setAttribute('aria-expanded', 'true');
    fill();
    refresh();
  }
  function close() {
    if (!panel) return;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    panel.remove(); panel = list = permissionButton = permissionNote = listKey = null;
    btn.setAttribute('aria-expanded', 'false');
  }

  async function refresh() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      await pullDismissed();
      var ds = dset(), keep = {};
      /* Read both views from one snapshot. This avoids listing node, tag and
         tagdata files twice when there are remembered dismissals. A later
         edit still schedules another refresh, as before. */
      var parts = U.session.signedIn() || Object.keys(ds).length ? await alertInputs() : null;
      if (parts) spendDone(ds, parts);
      rows = collect(parts).filter(function (r) {
        /* Keys saved before the exact-time change hold only the day: they still dismiss that day at any time. */
        var k = dkey(r), legacy = r.id + '|' + r.p.f.id + '|' + r.p.eff;
        return !ds[k] && !ds[legacy] && !ds[legacy + 'T' + r.p.time];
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
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('focus', function () { updatePermission(); if (!document.hidden) refresh(); });
  window.addEventListener('hashchange', function () { close(); later(); });
  /* Recompute on data changes: every sync redraw and edit save routes through U.refresh or U.alerts.refresh,
     and schedule() sets a timer at each reminder's own fire time. No minute poll. */
  U.onRefresh(later);
  setTimeout(refresh, 800);

  U.alerts = { refresh: refresh };
})();
