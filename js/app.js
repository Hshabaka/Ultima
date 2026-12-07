/* Ultima app: the header, the menu, the Settings panel, the sync timer and the wave ring.
   This is the visible shell. It uses:
     U.session  the connected stores and their sign-in (remotes.js, auth.js)
     U.sync     sync engine and status (sync.js)
     U.store    device store (store.js)
     U.modal    the one overlay window (modal.js)
     U.refresh  draw the current view (registry.js)
   Nothing here talks to Dropbox directly. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  var SY = 'ultima.sync', SS = 'ultima.sync.s';
  function syncPrefOn() { return localStorage.getItem(SY) !== '0'; }
  function secs() {
    var n = +localStorage.getItem(SS);
    return [10, 20, 30, 40, 50, 60].indexOf(n) < 0 ? 10 : n;
  }

  var btn = document.getElementById('signin');
  var pop = document.getElementById('pop');

  /* ============ Theme ============ */
  var root = document.documentElement;
  var tb = document.getElementById('theme');
  var tm = document.querySelector('meta[name=theme-color]');
  function theme(t, keep) {
    if (t === 'dark') root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
    if (tm) tm.setAttribute('content', t === 'dark' ? '#111418' : '#ffffff');
    if (!keep) try { localStorage.setItem('ultima.theme', t); } catch (e) { /* storage blocked */ }
    tb.title = t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    tb.setAttribute('aria-label', tb.title);
  }
  tb.addEventListener('click', function () { theme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); });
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
      r1.appendChild(el('span', 'Sync with Dropbox'));
      var cb = el('input');
      cb.type = 'checkbox';
      cb.checked = syncPrefOn();
      r1.appendChild(cb);
      box.appendChild(r1);

      var r2 = el('label', null, 'row');
      r2.appendChild(el('span', 'Every'));
      var sel = el('select');
      sel.setAttribute('aria-label', 'Sync interval');
      [10, 20, 30, 40, 50, 60].forEach(function (n) {
        var o = el('option', n + ' seconds');
        o.value = n;
        sel.appendChild(o);
      });
      sel.value = secs();
      sel.disabled = !cb.checked;
      r2.appendChild(sel);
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
        sel.disabled = !cb.checked;
        schedule();
      };
      sel.onchange = function () {
        localStorage.setItem(SS, sel.value);
        schedule();
      };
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

  function openPop(err) {
    pop.textContent = '';
    var a = U.session.account();
    if (U.session.signedIn() && a) {
      var h = el('div', null, 'mh'), av = el('div', null, 'av');
      av.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';
      h.appendChild(av);
      var ht = el('div');
      ht.appendChild(el('b', a.name || 'Dropbox account'));
      ht.appendChild(el('span', a.email));
      h.appendChild(ht);
      pop.appendChild(h);
      var m1 = mitem(ICO.gear, 'Settings');
      m1.onclick = function () { pop.hidden = true; openSettings(); };
      pop.appendChild(m1);
      pop.appendChild(document.createElement('hr'));
      var m2 = mitem(ICO.out, 'Log out');
      m2.onclick = logout;
      pop.appendChild(m2);
    } else {
      if (err) {
        var m = el('span', err);
        m.id = 'msg';
        pop.appendChild(m);
      }
      var c = el('button', 'Continue with Dropbox');
      c.type = 'button';
      c.onclick = function () { c.disabled = true; U.session.login(); };
      pop.appendChild(c);
    }
    pop.hidden = false;
  }

  /* ============ Log out (warns when edits have not reached Dropbox) ============ */
  async function doLogout() {
    pop.hidden = true;
    await U.store.clear();          /* the device copy goes; Dropbox keeps everything that synced */
    U.sync.stop();
    await U.session.logout();
    paint();
    schedule();
    U.refresh();
  }

  async function logout() {
    var n = 0;
    try { n = await U.store.dirtyCount(); } catch (e) { /* store broken: still allow log out */ }
    if (!n) { doLogout(); return; }
    pop.hidden = true;
    var answer = await U.modal.ask('Log out',
      n + (n === 1 ? ' edit has' : ' edits have') + ' not synced to Dropbox yet. ' +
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
