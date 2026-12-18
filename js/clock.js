/* Ultima clock: the desktop time picker. It draws into a panel: a big clock face, hour first, then minutes on the same face.
   U.clock.open(box, 'HH:MM', done) runs done('HH:MM') on OK and done(null) on Cancel. Phones keep their own time input.
   The face is built once per mode (background, ticks, numbers); while dragging, only the hand, the knob and the
   selection move, and the moves are drawn once per frame, so a drag never rebuilds the SVG. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el, NS = 'http://www.w3.org/2000/svg';

  function svg(name, attrs, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function pad(n) { return ('0' + n).slice(-2); }

  function open(box, t0, done) {
    /* Only a real HH:MM seeds the clock; 25:99 and friends fall back to 09:00
       instead of producing an invalid time on OK. */
    var m0 = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t0 || '') || [0, '09', '00'];
    var h24 = +m0[1], s = { h: h24 % 12 || 12, m: +m0[2], pm: h24 >= 12, mode: 'h' };
    var finished = false;
    function finish(v) { if (finished) return; finished = true; done(v); }   /* double OK/Cancel finishes once */
    box.textContent = '';
    box.classList.add('tclk');

    var head = el('div', null, 'tc-head'), read = el('div', null, 'tc-read');
    /* Hour and minutes are text inputs: type a value (hour 1-12, minutes 0-59)
       or use ArrowUp/ArrowDown. Invalid entries are marked and rejected, never saved. */
    var hb = el('input', null, 'tc-h'), mb = el('input', null, 'tc-m');
    hb.type = mb.type = 'text';
    hb.inputMode = mb.inputMode = 'numeric';
    hb.autocomplete = mb.autocomplete = 'off';
    hb.setAttribute('aria-label', 'Hour');
    mb.setAttribute('aria-label', 'Minutes');
    function commit(inp, kind) {
      var txt = inp.value.trim(), n = /^\d{1,2}$/.test(txt) ? +txt : NaN;
      var ok = kind === 'h' ? (n >= 1 && n <= 12) : (n >= 0 && n <= 59);
      inp.dataset.dirty = '';
      if (!ok) { inp.setAttribute('aria-invalid', 'true'); return false; }
      inp.removeAttribute('aria-invalid');
      if (kind === 'h') s.h = n; else s.m = n;
      paintDyn();
      return true;
    }
    function wire(inp, kind) {
      inp.addEventListener('focus', function () {
        if (s.mode !== kind) { s.mode = kind; paint(); }
        inp.select();
      });
      inp.addEventListener('input', function () { inp.dataset.dirty = '1'; inp.removeAttribute('aria-invalid'); });
      inp.addEventListener('change', function () { commit(inp, kind); });
      inp.addEventListener('blur', function () {
        /* A typed value is checked on the way out; an invalid one stays visible and
           marked (and blocks OK) until it is fixed, so it can never slip into a save. */
        if (inp.dataset.dirty) commit(inp, kind);
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (commit(inp, kind)) inp.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          var d = e.key === 'ArrowUp' ? 1 : -1;
          if (kind === 'h') s.h = ((s.h - 1 + d + 12) % 12) + 1;
          else s.m = (s.m + d + 60) % 60;
          inp.dataset.dirty = ''; inp.removeAttribute('aria-invalid');
          paintDyn(); inp.select();
        }
      });
    }
    wire(hb, 'h'); wire(mb, 'm');
    read.appendChild(hb); read.appendChild(el('span', ':')); read.appendChild(mb);
    var ap = el('div', null, 'tc-ap'), am = el('button', 'AM'), pm = el('button', 'PM');
    am.type = pm.type = 'button';
    am.onclick = function () { s.pm = false; paintDyn(); };
    pm.onclick = function () { s.pm = true; paintDyn(); };
    ap.appendChild(am); ap.appendChild(pm);
    head.appendChild(read); head.appendChild(ap);
    box.appendChild(head);

    var face = svg('svg', { viewBox: '0 0 300 300', 'class': 'tc-face', role: 'img' });
    var gStat = svg('g', {}), gDyn = svg('g', {}), gNum = svg('g', {});
    face.appendChild(gStat); face.appendChild(gDyn); face.appendChild(gNum);
    box.appendChild(face);

    var foot = el('div', null, 'tc-foot');
    var cancel = el('button', 'Cancel', 'dclear'), ok = el('button', 'OK', 'ddone');
    cancel.type = ok.type = 'button';
    cancel.onclick = function () { finish(null); };
    ok.onclick = function () {
      /* An uncommitted typed value is checked first; an invalid one (25, 99, ...)
         keeps the clock open and marked instead of saving an invalid time. */
      if (hb.dataset.dirty || hb.getAttribute('aria-invalid')) { if (!commit(hb, 'h')) { hb.focus(); hb.select(); return; } }
      if (mb.dataset.dirty || mb.getAttribute('aria-invalid')) { if (!commit(mb, 'm')) { mb.focus(); mb.select(); return; } }
      finish(pad(s.h % 12 + (s.pm ? 12 : 0)) + ':' + pad(s.m));
    };
    foot.appendChild(cancel); foot.appendChild(ok);
    box.appendChild(foot);

    function pos(deg, r) {
      var a = deg * Math.PI / 180;
      return [150 + r * Math.sin(a), 150 - r * Math.cos(a)];
    }

    /* Moving parts: the hand, the centre dot and the knob. Built once, repositioned per frame. */
    var hand = svg('line', { x1: 150, y1: 150, x2: 150, y2: 46, 'class': 'tc-hand' });
    var dot = svg('circle', { cx: 150, cy: 150, r: 5, 'class': 'tc-dot' });
    var knob = svg('circle', { cx: 150, cy: 46, r: 21, 'class': 'tc-knob' });
    gDyn.appendChild(hand); gDyn.appendChild(dot); gDyn.appendChild(knob);
    var nums = [];

    /* Still parts: the face, the minute ticks and the numbers. Rebuilt only when the mode changes. */
    function paintStat() {
      gStat.textContent = '';
      gNum.textContent = '';
      nums = [];
      gStat.appendChild(svg('circle', { cx: 150, cy: 150, r: 148, 'class': 'tc-bg' }));
      var i, p, q;
      if (s.mode === 'm') {
        for (i = 0; i < 60; i++) {
          p = pos(i * 6, i % 5 ? 140 : 132);
          q = pos(i * 6, 146);
          gStat.appendChild(svg('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], 'class': i % 5 ? 'tc-tk' : 'tc-tk five' }));
        }
      }
      for (i = 0; i < 12; i++) {
        p = pos(i * 30, 104);
        var t = svg('text', { x: p[0], y: p[1], 'class': 'tc-n' }, s.mode === 'h' ? String(i || 12) : pad(i * 5));
        gNum.appendChild(t);
        nums.push(t);
      }
    }

    /* Per-frame update: the header, the hand, the knob and the selected number. No nodes are added or removed. */
    function paintDyn() {
      if (!hb.dataset.dirty && !hb.getAttribute('aria-invalid')) hb.value = String(s.h);         /* never overwrite a value being typed */
      if (!mb.dataset.dirty && !mb.getAttribute('aria-invalid')) mb.value = pad(s.m);
      hb.classList.toggle('on', s.mode === 'h');
      mb.classList.toggle('on', s.mode === 'm');
      am.classList.toggle('on', !s.pm);
      pm.classList.toggle('on', s.pm);
      am.setAttribute('aria-pressed', s.pm ? 'false' : 'true');
      pm.setAttribute('aria-pressed', s.pm ? 'true' : 'false');
      var deg = s.mode === 'h' ? (s.h % 12) * 30 : s.m * 6;
      var hp = pos(deg, 104);
      hand.setAttribute('x2', hp[0]); hand.setAttribute('y2', hp[1]);
      knob.setAttribute('cx', hp[0]); knob.setAttribute('cy', hp[1]);
      for (var i = 0; i < 12; i++) {
        nums[i].setAttribute('class', 'tc-n' + ((s.mode === 'h' ? (i || 12) === s.h : i * 5 === s.m) ? ' sel' : ''));
      }
    }

    function paint() { paintStat(); paintDyn(); }

    /* Click or drag on the face: hour snaps to the nearest hour (then the face turns to minutes), minutes to the nearest minute.
       Moves are coalesced: at most one draw per frame, and the face box is measured once per drag. */
    var down = false, raf = 0, rect = null;
    function pick(e, last) {
      if (!rect) rect = face.getBoundingClientRect();
      var dx = e.clientX - (rect.left + rect.width / 2), dy = e.clientY - (rect.top + rect.height / 2);
      var deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
      if (s.mode === 'h') {
        s.h = Math.round(deg / 30) % 12 || 12;
      } else {
        s.m = Math.round(deg / 6) % 60;
      }
      if (last && s.mode === 'h') {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        s.mode = 'm';
        paint();
        return;
      }
      if (last) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        paintDyn();
      } else if (!raf) {
        raf = requestAnimationFrame(function () { raf = 0; paintDyn(); });
      }
    }
    face.addEventListener('pointerdown', function (e) {
      down = true;
      rect = face.getBoundingClientRect();
      try { face.setPointerCapture(e.pointerId); } catch (x) { /* not capturable */ }
      pick(e, false);
    });
    face.addEventListener('pointermove', function (e) { if (down) pick(e, false); });
    face.addEventListener('pointerup', function (e) {
      if (!down) return;
      down = false;
      pick(e, true);
      rect = null;
    });
    face.addEventListener('pointercancel', function () { down = false; rect = null; if (raf) { cancelAnimationFrame(raf); raf = 0; } });
    paint();
  }

  U.clock = { open: open };
})();
