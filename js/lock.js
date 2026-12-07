/* Ultima lock: the lock icon in the bottom bar (next to the hash icon).
   Every page has its own flag, stored in its own node file (/nodes/<id>.json, field lk), so it syncs like
   any other field. Home has no node: its flag is one small file, /prefs/home.json.
   Locked = no editing of the content of that page (text, new lines, moves, tags, fields, delete).
   Opening pages, folding and navigation still work. A line is governed by the flag of the page it sits in,
   so the page's own flag wins for its own content, on Home and on the page alike. Default: open. */
(function () {
  'use strict';
  var U = window.Ultima;
  var HOME = '/prefs/home.json';
  var btn = document.getElementById('lockbtn');

  var lock = {
    home: false,
    loadHome: async function () {
      var t = await U.data.read(HOME), v = false;
      try { v = !!(t && JSON.parse(t).lk); } catch (e) { v = false; }
      lock.home = v;
      return v;
    },
    setHome: function (v) {
      lock.home = !!v;
      return U.data.save(HOME, JSON.stringify({ v: 1, lk: !!v }));
    },
    /* Show the state of the view that is open; hide the button where there is nothing to lock. */
    sync: async function () {
      if (!btn) return;
      var page = (location.hash.match(/^#\/p\/([\w-]+)$/) || [])[1];
      var isHome = !page && !/^#\/./.test(location.hash);
      if (!U.session.signedIn() || (!page && !isHome)) { btn.classList.add('na'); btn.classList.remove('locked'); btn.setAttribute('aria-disabled', 'true'); btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-label', 'Lock (not for this view)'); btn.title = 'Lock (not for this view)'; return; }
      var on;
      if (page) { var rec = await U.tree.load(); var n = rec.get(page); on = !!(n && n.lk); }
      else on = await lock.loadHome();
      btn.classList.remove('na');
      btn.removeAttribute('aria-disabled');
      btn.classList.toggle('locked', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? 'Unlock this page' : 'Lock this page');
      btn.title = on ? 'Unlock this page' : 'Lock this page';
    },
    toggle: async function () {
      var page = (location.hash.match(/^#\/p\/([\w-]+)$/) || [])[1];
      if (page) {
        var t = await U.tree.load(), n = t.get(page);
        if (!n) return;
        await U.tree.patch(page, { lk: !n.lk });
      } else await lock.setHome(!(await lock.loadHome()));
      U.refresh();
    }
  };
  U.lock = lock;

  if (btn) btn.addEventListener('click', function () { if (btn.classList.contains('na')) return; lock.toggle(); });
  var r0 = U.refresh;
  U.refresh = function () { r0(); lock.sync(); };
})();
