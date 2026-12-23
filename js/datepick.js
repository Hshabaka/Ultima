/* Ultima date picker: the panel a Date field opens. A month calendar, then three toggles: Time, Reminder, Repeat.
   U.datepick.open(anchor, st, onChange, onClose)
     st = { d: 'YYYY-MM-DD' or '', t: 'HH:MM' or '' (empty = no time), rem: boolean, rep: '' | 'day' | 'week' | 'month' | 'year' }
   onChange(st) runs after every change (the caller saves it). onClose() runs when the panel closes. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var cur = null;
  var releaseLayer = null;   /* B22: Escape stack entry while the panel is open */

  function pad(n) { return ('0' + n).slice(-2); }
  function iso(y, m, d) { var x = new Date(y, m, d); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); }

  function close() {
    if (!cur) return;
    var c = cur; cur = null;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    document.removeEventListener('mousedown', c.away, true);
    window.removeEventListener('hashchange', c.nav);
    window.removeEventListener('popstate', c.nav);
    window.removeEventListener('resize', c.place);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', c.place);
      window.visualViewport.removeEventListener('scroll', c.place);
    }
    var hadFocus = c.box.contains(document.activeElement);
    c.box.remove();
    if (c.back) c.back.remove();
    if (c.onClose) c.onClose();
    /* Never leave focus inside the removed panel: hand it back to the anchor when that
       anchor is still on the page (after navigation it usually is not, and focus then
       simply rests on the body of the new page). */
    if (hadFocus && c.anchor && c.anchor.isConnected && typeof c.anchor.focus === 'function') {
      try { c.anchor.focus({ preventScroll: true }); } catch (e) { c.anchor.focus(); }
    }
  }

  function open(anchor, st, onChange, onClose) {
    close();
    var box = el('div', null, 'dpanel');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Date');
    var mob = window.innerWidth < 600;
    if (mob) box.classList.add('dmob');
    var T0 = U.fields.today(), base = /^\d{4}-\d{2}-\d{2}$/.test(st.d) ? st.d : T0;
    var vy = +base.slice(0, 4), vm = +base.slice(5, 7) - 1;

    /* A change from a panel that is already closed (or replaced by a newer one) must
       never save: a late clock callback or a second synthetic click ends here. */
    function changed() {
      if (!cur || cur.box !== box) return;
      onChange({ d: st.d, t: st.t, rem: st.rem, rep: st.rep });
    }
    function toggle(name, icon, on, fn) {
      var b = el('button', null, 'dtg' + (on ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.appendChild(U.fields.svg(icon));
      b.appendChild(el('span', name));
      b.addEventListener('click', fn);
      return b;
    }
    function row(icon, content) {
      var r = el('div', null, 'drow');
      r.appendChild(U.fields.svg(icon));
      r.appendChild(content);
      return r;
    }

    function draw() {
      box.textContent = '';
      var hd = el('div', null, 'dmh');
      var pv = el('button', '\u2039', 'dnav'); pv.type = 'button'; pv.setAttribute('aria-label', 'Previous month');
      var nx = el('button', '\u203a', 'dnav'); nx.type = 'button'; nx.setAttribute('aria-label', 'Next month');
      pv.addEventListener('click', function () { vm--; if (vm < 0) { vm = 11; vy--; } draw(); });
      nx.addEventListener('click', function () { vm++; if (vm > 11) { vm = 0; vy++; } draw(); });
      hd.appendChild(pv); hd.appendChild(el('span', U.fields.ltr(U.fields.MONTHS[vm] + ' ' + String(vy).slice(2)))); hd.appendChild(nx);
      box.appendChild(hd);
      var wk = el('div', null, 'dwk');
      ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(function (x) { wk.appendChild(el('div', x)); });
      box.appendChild(wk);
      var gr = el('div', null, 'dgr');
      var lead = (new Date(vy, vm, 1).getDay() + 6) % 7, days = new Date(vy, vm + 1, 0).getDate();
      var cells = Math.ceil((lead + days) / 7) * 7;
      for (var c = 0; c < cells; c++) {
        (function (c) {
          var key = iso(vy, vm, 1 - lead + c), dn = +key.slice(8, 10), inM = key.slice(0, 7) === vy + '-' + pad(vm + 1);
          var b = el('button', String(dn), 'dday' + (inM ? '' : ' dout') + (key === T0 ? ' dtoday' : '') + (key === st.d ? ' dsel' : ''));
          b.type = 'button';
          b.setAttribute('aria-label', key);
          b.addEventListener('click', function () { st.d = key; vy = +key.slice(0, 4); vm = +key.slice(5, 7) - 1; changed(); draw(); });
          gr.appendChild(b);
        })(c);
      }
      box.appendChild(gr);

      var strip = el('div', null, 'dstrip');
      strip.appendChild(toggle('Time', 'clock', !!st.t, function () { st.t = st.t ? '' : '09:00'; changed(); draw(); }));
      strip.appendChild(toggle('Reminder', 'bell', st.rem, function () {
        st.rem = !st.rem;
        if (st.rem && 'Notification' in window && Notification.permission === 'default') {
          try { Notification.requestPermission().then(function () { if (cur) draw(); }); } catch (e) { /* older browsers */ }
        }
        changed(); draw();
      }));
      strip.appendChild(toggle('Repeat', 'repeat', !!st.rep, function () { st.rep = st.rep ? '' : '1:week'; changed(); draw(); }));
      box.appendChild(strip);

      if (st.t) {
        var ti;
        if (mob) {                                           /* phones keep their own time input */
          ti = el('input', null, 'dbx'); ti.type = 'time'; ti.value = st.t;
          ti.addEventListener('change', function () {
            /* Reject anything that is not a real HH:MM (e.g. 25:99): keep the old time. */
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(ti.value)) { ti.value = st.t; return; }
            st.t = ti.value; changed();
          });
        } else {                                             /* desktop: the big clock */
          ti = el('button', U.fields.timeText(st.t), 'dbx dtime'); ti.type = 'button';
          ti.addEventListener('click', function () {
            U.clock.open(box, st.t, function (v) {
              if (!cur || cur.box !== box) return;          /* panel closed meanwhile: no save, no redraw */
              box.classList.remove('tclk');
              if (v) { st.t = v; changed(); }
              draw();
            });
            place();                                         /* the clock is taller: fit it in the viewport too */
          });
        }
        ti.setAttribute('aria-label', 'Time');
        box.appendChild(row('clock', ti));
      }
      if (st.rem) {
        var perm = 'Notification' in window ? Notification.permission : 'denied';
        box.appendChild(el('div', !st.t ? 'Set a time to get a notification.'
          : perm === 'granted' ? 'Notifies while the web app is running.'
          : perm === 'denied' ? 'Notifications are blocked in this browser. The alerts list still works.'
          : 'Allow notifications in the browser prompt to get a notification.', 'dnote'));
      }
      if (st.rep) {
        /* Repeat is one thing: Every [N] [unit]. Older saved values like 'week' read as every 1 week. */
        var m0 = /^(\d+):(day|week|month|year)$/.exec(st.rep) || [0, '1', st.rep];
        var cr = el('div', null, 'dcus');
        var ni = el('input', null, 'dnum'); ni.type = 'number'; ni.min = '1'; ni.max = '999'; ni.value = m0[1]; ni.setAttribute('aria-label', 'Number');
        var us = el('select', null, 'dunit'); us.setAttribute('aria-label', 'Unit');
        [['day', 'days'], ['week', 'weeks'], ['month', 'months'], ['year', 'years']].forEach(function (u) { var o = el('option', u[1]); o.value = u[0]; us.appendChild(o); });
        us.value = m0[2];
        var setRep = function () { st.rep = Math.max(1, Math.min(999, parseInt(ni.value, 10) || 1)) + ':' + us.value; changed(); };
        ni.addEventListener('change', setRep);
        us.addEventListener('change', setRep);
        var lab = el('span', 'Every');
        cr.appendChild(lab); cr.appendChild(ni); cr.appendChild(us);
        box.appendChild(row('repeat', cr));
      }
      var foot = el('div', null, 'dfoot');
      var clr = el('button', 'Clear date', 'dclear'); clr.type = 'button';
      clr.addEventListener('click', function () {
        if (!cur || cur.box !== box) return;                 /* double-confirm saves/closes once */
        st.d = ''; st.t = ''; st.rem = false; st.rep = ''; changed(); close();
      });
      var done = el('button', 'Done', 'ddone'); done.type = 'button';
      done.addEventListener('click', function () { if (cur && cur.box === box) close(); });
      foot.appendChild(clr); foot.appendChild(done);
      box.appendChild(foot);
      place();
    }

    /* Fit the whole panel inside the part of the screen that is actually visible
       (visualViewport: browser zoom, enlarged text and an on-screen keyboard all
       shrink it), in layout pixels, so the app zoom on <html> is divided back out.
       Below the anchor when it fits, above it when that fits, otherwise clamped to
       the visible area; taller than the screen means the panel scrolls with its
       Done footer stuck to the bottom (see .dfoot), so Done is always reachable. */
    function place() {
      var Z = parseFloat(document.documentElement.style.zoom) || 1;
      var vv = window.visualViewport;
      var vl = (vv ? vv.offsetLeft : 0) / Z, vt = (vv ? vv.offsetTop : 0) / Z;
      var vw = (vv ? vv.width : window.innerWidth) / Z, vh = (vv ? vv.height : window.innerHeight) / Z;
      var m = 10, w = Math.min(mob ? 340 : 360, Math.max(160, vw - 2 * m));
      box.style.transform = 'none';
      box.style.width = w + 'px';
      box.style.maxHeight = 'none';
      box.style.left = vl + m + 'px';
      box.style.top = vt + m + 'px';
      var h = Math.min(box.getBoundingClientRect().height / Z, Math.max(120, vh - 2 * m));
      box.style.maxHeight = h + 'px';
      var left, top;
      if (mob) {
        left = vl + Math.max(m, (vw - w) / 2);
        top = vt + Math.max(m, (vh - h) / 2);
      } else {
        var r = anchor.getBoundingClientRect();
        left = Math.max(vl + m, Math.min(r.left / Z, vl + vw - w - m));
        var below = r.bottom / Z + 6, above = r.top / Z - 6 - h;
        if (below + h <= vt + vh - m) top = below;
        else if (above >= vt + m) top = above;
        else top = Math.max(vt + m, Math.min(below, vt + vh - m - h));
      }
      box.style.left = left + 'px';
      box.style.top = top + 'px';
    }

    var back = null;
    if (mob) { back = el('div', null, 'dback'); document.body.appendChild(back); }
    document.body.appendChild(box);
    cur = {
      back: back, box: box, anchor: anchor, onClose: onClose, place: place,
      away: function (e) { if (!box.contains(e.target) && (mob || !anchor.contains(e.target))) close(); },
      nav: function () { close(); }                          /* page change or Back: never float over the next screen */
    };
    document.addEventListener('mousedown', cur.away, true);
    releaseLayer = U.layers.push(close, { isOpen: function () { return !!cur; } });
    window.addEventListener('hashchange', cur.nav);
    window.addEventListener('popstate', cur.nav);
    window.addEventListener('resize', place);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', place);
      window.visualViewport.addEventListener('scroll', place);
    }
    draw();
  }

  U.datepick = { open: open, close: close, isOpen: function () { return !!cur; } };
})();
