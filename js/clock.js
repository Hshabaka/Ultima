/* Ultima clock: the desktop time picker. It draws into a panel: a big clock face, hour first, then minutes on the same face.
   U.clock.open(box, 'HH:MM', done) runs done('HH:MM') on OK and done(null) on Cancel. Phones keep their own time input. */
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
    var m0 = /^(\d{2}):(\d{2})$/.exec(t0 || '') || [0, '09', '00'];
    var h24 = +m0[1], s = { h: h24 % 12 || 12, m: +m0[2], pm: h24 >= 12, mode: 'h' };
    box.textContent = '';
    box.classList.add('tclk');

    var head = el('div', null, 'tc-head'), read = el('div', null, 'tc-read');
    var hb = el('button', null, 'tc-h'), mb = el('button', null, 'tc-m');
    hb.type = mb.type = 'button';
    hb.setAttribute('aria-label', 'Hour');
    mb.setAttribute('aria-label', 'Minutes');
    hb.onclick = function () { s.mode = 'h'; paint(); };
    mb.onclick = function () { s.mode = 'm'; paint(); };
    read.appendChild(hb); read.appendChild(el('span', ':')); read.appendChild(mb);
    var ap = el('div', null, 'tc-ap'), am = el('button', 'AM'), pm = el('button', 'PM');
    am.type = pm.type = 'button';
    am.onclick = function () { s.pm = false; paint(); };
    pm.onclick = function () { s.pm = true; paint(); };
    ap.appendChild(am); ap.appendChild(pm);
    head.appendChild(read); head.appendChild(ap);
    box.appendChild(head);

    var face = svg('svg', { viewBox: '0 0 300 300', 'class': 'tc-face', role: 'img' });
    box.appendChild(face);

    var foot = el('div', null, 'tc-foot');
    var cancel = el('button', 'Cancel', 'dclear'), ok = el('button', 'OK', 'ddone');
    cancel.type = ok.type = 'button';
    cancel.onclick = function () { done(null); };
    ok.onclick = function () { done(pad(s.h % 12 + (s.pm ? 12 : 0)) + ':' + pad(s.m)); };
    foot.appendChild(cancel); foot.appendChild(ok);
    box.appendChild(foot);

    function pos(deg, r) {
      var a = deg * Math.PI / 180;
      return [150 + r * Math.sin(a), 150 - r * Math.cos(a)];
    }

    function paint() {
      hb.textContent = String(s.h);
      mb.textContent = pad(s.m);
      hb.classList.toggle('on', s.mode === 'h');
      mb.classList.toggle('on', s.mode === 'm');
      am.classList.toggle('on', !s.pm);
      pm.classList.toggle('on', s.pm);
      am.setAttribute('aria-pressed', s.pm ? 'false' : 'true');
      pm.setAttribute('aria-pressed', s.pm ? 'true' : 'false');
      face.textContent = '';
      face.appendChild(svg('circle', { cx: 150, cy: 150, r: 148, 'class': 'tc-bg' }));
      var deg = s.mode === 'h' ? (s.h % 12) * 30 : s.m * 6, i, p, q;
      if (s.mode === 'm') {
        for (i = 0; i < 60; i++) {
          p = pos(i * 6, i % 5 ? 140 : 132);
          q = pos(i * 6, 146);
          face.appendChild(svg('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], 'class': i % 5 ? 'tc-tk' : 'tc-tk five' }));
        }
      }
      var hp = pos(deg, 104);
      face.appendChild(svg('line', { x1: 150, y1: 150, x2: hp[0], y2: hp[1], 'class': 'tc-hand' }));
      face.appendChild(svg('circle', { cx: 150, cy: 150, r: 5, 'class': 'tc-dot' }));
      face.appendChild(svg('circle', { cx: hp[0], cy: hp[1], r: 21, 'class': 'tc-knob' }));
      for (i = 0; i < 12; i++) {
        p = pos(i * 30, 104);
        face.appendChild(svg('text', {
          x: p[0], y: p[1], 'class': 'tc-n' + ((s.mode === 'h' ? (i || 12) === s.h : i * 5 === s.m) ? ' sel' : '')
        }, s.mode === 'h' ? String(i || 12) : pad(i * 5)));
      }
    }

    /* Click or drag on the face: hour snaps to the nearest hour (then the face turns to minutes), minutes to the nearest minute. */
    var down = false;
    function pick(e, last) {
      var r = face.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      var deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
      if (s.mode === 'h') {
        s.h = Math.round(deg / 30) % 12 || 12;
        if (last) s.mode = 'm';
      } else {
        s.m = Math.round(deg / 6) % 60;
      }
      paint();
    }
    face.addEventListener('pointerdown', function (e) {
      down = true;
      try { face.setPointerCapture(e.pointerId); } catch (x) { /* not capturable */ }
      pick(e, false);
    });
    face.addEventListener('pointermove', function (e) { if (down) pick(e, false); });
    face.addEventListener('pointerup', function (e) {
      if (!down) return;
      down = false;
      pick(e, true);
    });
    face.addEventListener('pointercancel', function () { down = false; });
    paint();
  }

  U.clock = { open: open };
})();
