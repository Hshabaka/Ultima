/* Ultima app: the header, the menu, the Settings panel, the sync timer and the wave ring.
   This is the visible shell. It uses:
     U.session  the connected stores and their sign-in (remotes.js, auth.js)
     U.sync     sync engine and status (sync.js)
     U.store    device store (store.js)
     U.modal    the one overlay window (modal.js)
     U.refresh  draw the current view (registry.js)
   Nothing here talks to a store directly. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  var SY = 'ultima.sync', SS = 'ultima.sync.s';
  function syncPrefOn() { return localStorage.getItem(SY) !== '0'; }
  function secs() {
    var n = Math.round(+localStorage.getItem(SS));
    /* One floor: 10 seconds, so a sync cycle cannot hammer the stores. */
    return !isFinite(n) || n < 10 ? 10 : n;
  }

  var btn = document.getElementById('signin');
  var pop = document.getElementById('pop');

  /* ============ Theme ============ */
  var root = document.documentElement;
  var tms = document.querySelectorAll('meta[name=theme-color]');
  function theme(t, keep) {
    if (t === 'dark') root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
    Array.prototype.forEach.call(tms, function (m) { m.setAttribute('content', t === 'dark' ? '#111418' : '#ffffff'); });
    if (!keep) try { localStorage.setItem('ultima.theme', t); } catch (e) { /* storage blocked */ }
  }
  theme(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', true);

  /* ============ Wave ring (shown while a sync runs, at least 1.4 s) ============ */
  var wv = document.getElementById('wv'), raf = 0, w0 = 0, waveSince = 0, waveTimer = 0;
  function wdraw(t) {
    var cyc = (t % 1333) / 1333, len = 70 + 130 * (0.5 - 0.5 * Math.cos(cyc * 2 * Math.PI));
    var st = t * 360 / 1568, ph = t * 0.011, d = '', n = Math.max(2, Math.round(len / 2));
    for (var i = 0; i <= n; i++) {
      var a = (st + len * i / n) * Math.PI / 180, r = 21 + 1.6 * Math.sin(10 * a - ph);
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

  /* ============ Sign-in button state ============ */
  function paint() {
    var on = U.session.signedIn();
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-label', on ? 'Account, connected' : 'Sign in, not connected');
    btn.title = on ? 'Connected' : 'Not connected';
  }

  /* ============ Settings panel ============ */
  /* Add a new setting by adding one entry here. build(box) fills its section. */
  var stEl = null, reviewRow = null;
  var SETTINGS = [{
    id: 'sync', title: 'Sync', build: function (box) {
      var r1 = el('label', null, 'row');
      r1.appendChild(el('span', 'Sync'));
      var cb = el('input');
      cb.type = 'checkbox';
      cb.checked = syncPrefOn();
      r1.appendChild(cb);
      box.appendChild(r1);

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

      stEl = el('div', U.sync.text(), 'note');
      box.appendChild(stEl);

      /* Files waiting for the user's choice. Only visible when there are any. */
      reviewRow = el('div', null, 'row');
      reviewRow.appendChild(el('span', 'Files waiting for your choice'));
      var rb = el('button', 'Review');
      rb.type = 'button';
      rb.onclick = function () { U.sync.review(true); };
      reviewRow.appendChild(rb);
      reviewRow.hidden = !U.sync.status.conflicts;
      box.appendChild(reviewRow);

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
    }
  }, {
    id: 'stores', title: 'Stores', build: function (box) {
      U.remotes.forEach(function (r) {
        var on = r.auth.signedIn(), a = on ? r.auth.account() : null;
        var expired = on && U.sync.status.kind === 'auth' && U.sync.status.store === r.name;
        var row = el('div', null, 'row');
        var left = el('div');
        left.appendChild(el('span', r.name));
        left.appendChild(el('div', expired ? 'Sign-in expired' : on ? (a && a.email ? a.email : 'Connected') : 'Not connected', 'note'));
        row.appendChild(left);
        var b = el('button', expired ? 'Sign in again' : on ? 'Disconnect' : 'Connect');
        b.type = 'button';
        b.onclick = function () {
          if (on && !expired) { disconnect(r); return; }
          b.disabled = true;
          U.session.login(r.id);
        };
        row.appendChild(b);
        box.appendChild(row);
      });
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
    id: 'ai', title: 'AI', build: function (box) {
      var M = U.record.model, row = el('div', null, 'row'), tl = el('div', null, 'tl'), cb = el('input'), armed = 0, timer = 0;
      var nm = el('b', 'Transcription'), sm = el('small'), bar = el('div', null, 'dlbar'), fill = el('i');
      cb.type = 'checkbox';
      bar.appendChild(fill);
      tl.appendChild(nm); tl.appendChild(sm); tl.appendChild(bar);
      row.appendChild(tl); row.appendChild(cb);
      box.appendChild(row);
      function draw() {
        var m = M.state(), mb = Math.round(M.size / 1048576) + ' MB';
        cb.checked = m.phase !== 'none';
        cb.disabled = m.phase === 'down';
        bar.hidden = m.phase !== 'down';
        fill.style.width = m.pct + '%';
        sm.className = m.err && m.phase === 'none' ? 'err' : '';
        sm.textContent = m.phase === 'down' ? 'Downloading ' + m.pct + '%' :
          m.phase === 'ready' ? (armed ? 'Untick again to delete it' : 'Ready, ' + mb + '. Works offline.') :
          m.err || 'Not downloaded. Tick to download (' + mb + ').';
      }
      cb.onchange = function () {
        var m = M.state();
        if (cb.checked) { M.download(); return; }
        if (m.phase !== 'ready') { draw(); return; }
        if (armed) { armed = 0; clearTimeout(timer); M.remove(); return; }
        armed = 1;
        timer = setTimeout(function () { armed = 0; draw(); }, 4000);
        draw();
      };
      M.watch(draw);
      draw();
      M.check();
    }
  }, {
    id: 'bin', title: 'Recycle Bin', build: function (box) { U.bin.build(box); }
  }];

  function openSettings() {
    stEl = null;
    reviewRow = null;
    var body = el('div');
    SETTINGS.forEach(function (st) {
      var sec = el('div', null, 'sec');
      sec.appendChild(el('h3', st.title));
      st.build(sec);
      body.appendChild(sec);
    });
    U.modal.open('Settings', body);
  }

  /* ============ Menu ============ */
  var ICO = {
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>'
  };
  function mitem(ico, txt) {
    var b = el('button', null, 'mi');
    b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ico + '</svg>';
    b.appendChild(el('span', txt));
    return b;
  }

  /* The Theme row of the Settings menu: Light | Dark. */
  function themeRow() {
    var r = el('div', null, 'mi trow');
    r.appendChild(U.fields.svg(root.getAttribute('data-theme') === 'dark' ? 'moon' : 'sun'));
    r.appendChild(el('span', 'Theme'));
    var sw = el('div', null, 'tsw'); sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Theme');
    [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']].forEach(function (o) {
      var b = el('button', null, 'tsb'); b.type = 'button';
      var on = (root.getAttribute('data-theme') === 'dark') === (o[0] === 'dark');
      if (on) b.classList.add('on');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.appendChild(U.fields.svg(o[2]));
      b.appendChild(el('span', o[1]));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        theme(o[0]);
        Array.prototype.forEach.call(sw.children, function (c, i) { c.classList.toggle('on', c === b); c.setAttribute('aria-pressed', c === b ? 'true' : 'false'); });
        r.firstChild.replaceWith(U.fields.svg(o[0] === 'dark' ? 'moon' : 'sun'));
      });
      sw.appendChild(b);
    });
    r.appendChild(sw);
    return r;
  }

  function openPop(err) {
    pop.textContent = '';
    var act = U.session.active();
    if (act.length) {
      U.remotes.forEach(function (r) {
        var on = r.auth.signedIn();
        var h = el('div', null, 'mh'), av = el('div', null, 'av' + (on ? '' : ' off'));
        av.appendChild(U.fields.svg(r.id === 'od' ? 'onedrive' : 'dropbox'));
        h.appendChild(av);
        var ht = el('div');
        ht.appendChild(el('b', r.name));
        h.appendChild(ht);
        var c = U.fields.dot(on ? '#34a46c' : '#d6455b', 'stc');
        c.setAttribute('role', 'img');
        c.setAttribute('aria-label', r.name + (on ? ': connected' : ': not connected'));
        h.appendChild(c);
        pop.appendChild(h);
      });
      pop.appendChild(document.createElement('hr'));
      var m1 = mitem(ICO.gear, 'Settings');
      m1.onclick = function () { pop.hidden = true; openSettings(); };
      pop.appendChild(m1);
      pop.appendChild(themeRow());
      pop.appendChild(document.createElement('hr'));
      var m2 = mitem(ICO.out, 'Log out');
      m2.onclick = logout;
      pop.appendChild(m2);
    } else {
      pop.appendChild(themeRow());
      if (err) {
        var m = el('span', err);
        m.id = 'msg';
        pop.appendChild(m);
      }
      U.remotes.forEach(function (r) {
        var c = el('button', 'Continue with ' + r.name);
        c.type = 'button';
        c.onclick = function () { c.disabled = true; U.session.login(r.id); };
        pop.appendChild(c);
      });
    }
    pop.hidden = false;
  }

  /* ============ Log out (warns when edits have not reached a store) ============ */
  async function doLogout() {
    pop.hidden = true;
    await U.store.clear();          /* the device copy goes; the stores keep everything that synced */
    U.sync.stop();
    await U.session.logout();
    paint();
    schedule();
    U.refresh();
  }

  /* Disconnect one store. The data stays on this device and keeps syncing with the other store.
     The last store goes through the normal log out (it clears this device after a warning). */
  async function disconnect(r) {
    if (U.session.active().length <= 1) { U.modal.close(); logout(); return; }
    await U.session.logout(r.id);
    await U.sync.forget(r.id);
    paint();
    U.sync.recount();
    openSettings();
  }

  async function logout() {
    var n = 0;
    try { n = await U.store.dirtyCount(); } catch (e) { /* store broken: still allow log out */ }
    if (!n) { doLogout(); return; }
    pop.hidden = true;
    var answer = await U.modal.ask('Log out',
      n + (n === 1 ? ' edit has' : ' edits have') + ' not synced yet. ' +
      'Logging out removes the copy on this device, so ' + (n === 1 ? 'that edit is' : 'those edits are') + ' lost.',
      [{ label: 'Stay logged in', value: 'stay', primary: true }, { label: 'Log out anyway', value: 'out' }],
      'stay');
    if (answer === 'out') doLogout();
  }

  /* ============ Sync timer ============ */
  var timer = null;
  function syncOn() { return syncPrefOn() && U.session.signedIn(); }

  /* The one entry point used by the timer, by edits, and by the conflict dialog. */
  U.runSync = function () {
    if (document.hidden || !navigator.onLine) return Promise.resolve();
    return U.sync.run();
  };

  function tick() { if (syncOn()) U.runSync(); }

  function schedule() {
    if (timer) { clearInterval(timer); timer = null; }
    if (syncOn()) { timer = setInterval(tick, secs() * 1000); tick(); }
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  addEventListener('online', tick);

  /* Status changes drive the wave ring, the Settings note and the Review row. */
  U.sync.onChange(function (s) {
    if (s.phase === 'syncing') waveStart(); else waveStop();
    if (stEl) stEl.textContent = U.sync.text();
    if (reviewRow) reviewRow.hidden = !s.conflicts;
  });

  /* ============ Menu events ============ */
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (pop.hidden) openPop(); else pop.hidden = true;
  });
  document.addEventListener('click', function (e) { if (!pop.contains(e.target)) pop.hidden = true; });
  document.getElementById('tagsbtn').addEventListener('click', function () { U.go('tags'); });
  document.getElementById('homebtn').addEventListener('click', function () { U.go('home'); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') pop.hidden = true; });

  /* ============ Start ============ */
  async function init() {
    localStorage.removeItem('ultima.dbx.cursor');   /* old version kept it in localStorage; sync now keeps it in the store */
    var fin = await U.session.finishLogin();
    if (fin === 'failed') { openPop('Sign-in did not finish. Try again.'); paint(); U.refresh(); return; }
    paint();
    schedule();
    U.refresh();
    if (U.session.signedIn()) {
      U.store.persist();                            /* ask the browser not to clear our data */
      try { await U.session.loadAccount(); paint(); } catch (e) { /* offline is fine */ }
      U.sync.review(false);                         /* files marked "Decide later" are asked again at each open */
    }
  }
  init();
})();
