/* Global Home tab switcher; restores the real tab order on every open. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var trigger = el('button', null, 'rbtn hts-trigger');
  trigger.appendChild(U.fields.svg('tiles'));
  trigger.type = 'button';
  trigger.setAttribute('aria-label', 'Switch Home tabs');
  trigger.setAttribute('aria-expanded', 'false');
  dial.id = 'home-tab-dial';
  trigger.setAttribute('aria-controls', dial.id);
  dial.setAttribute('aria-label', 'Home tabs');
  dial.hidden = wash.hidden = true;
  document.body.append(wash, dial, trigger);
  var root = document.documentElement;
  function fitBar() {
    var z = Number(root.style.zoom) || 1;
    var fit = Math.min(1, (window.innerWidth - 32) / (348 * z));
    var unit = String(fit), inverse = String(1 / z);
    if (root.style.getPropertyValue('--hts-unit') !== unit) root.style.setProperty('--hts-unit', unit);
    if (root.style.getPropertyValue('--hts-inverse') !== inverse) root.style.setProperty('--hts-inverse', inverse);
  }
  new MutationObserver(fitBar).observe(root, { attributes: true, attributeFilter: ['style'] });
  fitBar();

  async function destinations() { return U.home.destinations(await U.home.load()); }
  function destinationButton(entry) {
    var b = el('button', null, 'hts-choice');
    b.type = 'button';
    b.append(U.home.ticon(entry.tab), el('bdi', entry.tab.name));
    b.setAttribute('aria-label', entry.tab.name);
    return b;
  }
  var holdTimer = 0, edgeTimer = 0, hoverTimer = 0, closeTimer = 0;
  var pointer = null, allTabs = [], picks = [], highlight = null, page = 0, prev, next, origin;
  var mouse = false, generation = 0;
  var S = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var s = document.createElementNS(S, tag);
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    return s;
  }
  function line(svgNode, x1, y1, x2, y2, cls) {
    svgNode.appendChild(svg('line', { x1:x1, y1:y1, x2:x2, y2:y2, class:cls }));
  }
  var perPage = 5;
  function layout() {
    highlight = null; picks = []; prev = next = null;
    var allPages = Math.ceil(allTabs.length / perPage);
    var part = allTabs.slice(page * perPage, (page + 1) * perPage);
    var w = Math.min(480, window.innerWidth - (mouse ? 16 : 0)), mid = w / 2;
    var rx = Math.max(40, mid - 55), ry = Math.max(68, Math.min(142, rx * .96));
    var h = Math.ceil(ry + 109), end = h - 53;
    function point(angle, inset) { return [mid + (rx - inset) * Math.cos(angle), end - (ry - inset) * Math.sin(angle)]; }
    function arc(inset) { return 'M' + (mid - rx + inset) + ' ' + end + ' A' + (rx-inset) + ' ' + (ry-inset) + ' 0 0 1 ' + (mid+rx-inset) + ' ' + end; }
    var face = svg('svg', { viewBox:'0 0 ' + w + ' ' + h, class:'hts-face', 'aria-hidden':'true' });
    face.appendChild(svg('path',{d:arc(0),class:'hts-track'}));
    face.appendChild(svg('path',{d:arc(19),class:'hts-track-inner'}));
    for (var i = 0; i <= 24; i++) {
      var a = Math.PI * i / 24, o = point(a, 5), f = point(a, i % 4 === 0 ? 13 : 9);
      line(face, o[0], o[1], f[0], f[1], i % 4 === 0 ? 'hts-tick major' : 'hts-tick');
    }
    dial.style.width = w + 'px'; dial.style.height = h + 'px';
    dial.replaceChildren(face);
    var info = el('div', null, 'hts-legend');
    info.append(el('div', 'Home tabs', 'hts-legend-title'), el('div', mouse ? 'Hover over a tab to open it' : 'Slide to a tab · release to open', 'hts-hint'));
    dial.appendChild(info);
    part.forEach(function (d, j) {
      var angle = part.length === 1 ? Math.PI / 2 : Math.PI * (.985 - .97 * j / (part.length - 1));
      var p = point(angle, 0);
      var b = destinationButton(d);
      b.style.left = p[0] + 'px'; b.style.top = p[1] + 'px';
      if (U.current === d.route) b.setAttribute('aria-current', 'true');
      dial.appendChild(b); picks.push({button:b, route:d.route});
      if (mouse) {
        b.addEventListener('pointerenter', function (ev) {
          if (ev.pointerType !== 'mouse') return;
          b.classList.add('hot');
          clearTimeout(hoverTimer);
          hoverTimer = setTimeout(function () {
            if (!mouse || dial.hidden || !b.matches(':hover')) return;
            clearDial(); U.go(d.route);
          }, 225);
        });
        b.addEventListener('pointerleave', function () {
          b.classList.remove('hot'); clearTimeout(hoverTimer);
        });
      }
    });
    if (allPages > 1) {
      info.appendChild(el('div', (page+1) + ' / ' + allPages, 'hts-page'));
      if (page > 0) { prev = el('span', '‹', 'hts-edge prev'); dial.appendChild(prev); }
      if (page + 1 < allPages) { next = el('span', '›', 'hts-edge next'); dial.appendChild(next); }
      if (mouse) {
        bindMouseEdge(prev, -1);
        bindMouseEdge(next, 1);
      }
    }
  }
  function bindMouseEdge(edge, direction) {
    if (!edge) return;
    edge.addEventListener('pointerenter', function (ev) {
      if (ev.pointerType !== 'mouse') return;
      clearTimeout(edgeTimer);
      edgeTimer = setTimeout(function () {
        edgeTimer = 0;
        if (mouse && edge.matches(':hover')) { page += direction; layout(); }
      }, 430);
    });
    edge.addEventListener('pointerleave', function () { clearTimeout(edgeTimer); edgeTimer = 0; });
  }
  function showDial(options, byMouse) {
    if (!U.session.signedIn() || document.body.classList.contains('kbopen')) return;
    mouse = byMouse;
    dial.classList.toggle('hts-mouse', mouse);
    allTabs = options; page = 0; layout();
    wash.hidden = dial.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  }
  function clearDial() {
    generation++;
    clearTimeout(holdTimer); clearTimeout(edgeTimer); clearTimeout(hoverTimer); clearTimeout(closeTimer);
    edgeTimer = 0; pointer = null; mouse = false;
    dial.hidden = wash.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  function pickAt(x, y) {
    var best = null, distance = Infinity;
    picks.forEach(function (p) {
      var r = p.button.getBoundingClientRect();
      if (x < r.left - 12 || x > r.right + 12 || y < r.top - 14 || y > r.bottom + 14) return;
      var dist = Math.hypot(x - (r.left+r.width/2), y - (r.top+r.height/2));
      if (dist < distance) { best = p; distance = dist; }
    });
    return best;
  }
  function inside(node, x, y) {
    if (!node) return false;
    var r = node.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function update(x, y) {
    if (dial.hidden) return;
    var direction = inside(prev,x,y) ? -1 : inside(next,x,y) ? 1 : 0;
    if (direction && !edgeTimer) edgeTimer = setTimeout(function () { edgeTimer = 0; page += direction; layout(); update(x,y); }, 430);
    if (!direction && edgeTimer) { clearTimeout(edgeTimer); edgeTimer = 0; }
    var p = pickAt(x, y);
    if (highlight !== p) {
      if (highlight) highlight.button.classList.remove('hot');
      if (p) p.button.classList.add('hot');
      highlight = p;
    }
  }
  /* Track actual card entry, not the touch hit slop. The short hover dwell also
     lets the pointer cross a card on its way to another one without opening it. */
  trigger.addEventListener('pointerenter', async function (ev) {
    if (ev.pointerType !== 'mouse' || pointer !== null || !dial.hidden || !U.session.signedIn()) return;
    var pending = ++generation, options;
    try { options = await destinations(); } catch (_) { return; }
    if (pending === generation && trigger.matches(':hover')) showDial(options, true);
  });
  function leaveMouseDial() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(clearDial, 360);
  }
  window.addEventListener('pointermove', function (ev) {
    if (!mouse || ev.pointerType !== 'mouse') return;
    if (inside(trigger, ev.clientX, ev.clientY) || inside(dial, ev.clientX, ev.clientY)) {
      clearTimeout(closeTimer); closeTimer = 0;
    } else if (!closeTimer) leaveMouseDial();
  });
  window.addEventListener('pointerout', function (ev) {
    if (mouse && ev.pointerType === 'mouse' && !ev.relatedTarget) leaveMouseDial();
  });
  wash.addEventListener('click', function () { if (mouse) clearDial(); });
  trigger.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  trigger.addEventListener('pointerdown', function (ev) {
    if (ev.pointerType === 'mouse' || !U.session.signedIn() || ev.button !== 0 || pointer !== null) return;
    clearDial();
    ev.preventDefault();
    var id = ev.pointerId;
    trigger.setPointerCapture(id);
    var started = generation;
    pointer = id; origin = [ev.clientX,ev.clientY];
    var pending = destinations();
    pending.catch(function () {});
    holdTimer = setTimeout(async function () {
      var options;
      try { options = await pending; } catch (_) { return; }
      if (pointer !== id || started !== generation) return;
      showDial(options, false);
    }, 290);
  });
  trigger.addEventListener('pointermove', function (ev) {
    if (ev.pointerId !== pointer) return;
    if (dial.hidden && Math.hypot(ev.clientX-origin[0],ev.clientY-origin[1]) > 16) { clearDial(); return; }
    update(ev.clientX,ev.clientY);
  });
  trigger.addEventListener('pointerup', function (ev) {
    if (ev.pointerId !== pointer) return;
    var chosen = !dial.hidden && pickAt(ev.clientX,ev.clientY);
    clearDial();
    if (chosen) U.go(chosen.route);
  });
  trigger.addEventListener('pointercancel', clearDial);
  trigger.addEventListener('lostpointercapture', clearDial);
  window.addEventListener('hashchange', clearDial);
  window.addEventListener('resize', function () { clearDial(); fitBar(); });
  window.addEventListener('blur', clearDial);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') clearDial(); });
})();
