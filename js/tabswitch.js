/* Global Home tab switcher; restores the real tab order on every open. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var mouseMode = matchMedia('(hover: hover) and (pointer: fine)');
  var home = document.getElementById('homebtn');
  var desk = el('div', null, 'hts-desktop');
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var mobile = el('button', null, 'rbtn hts-trigger');
  mobile.appendChild(U.fields.svg('tiles'));
  mobile.type = 'button';
  mobile.title = 'Hold to switch Home tabs';
  mobile.setAttribute('aria-label', mobile.title);
  mobile.setAttribute('aria-expanded', 'false');
  desk.id = 'home-tab-hover'; dial.id = 'home-tab-dial';
  mobile.setAttribute('aria-controls', dial.id);
  desk.setAttribute('aria-label', 'Home tabs');
  dial.setAttribute('aria-label', 'Home tabs');
  desk.hidden = dial.hidden = wash.hidden = true;
  document.body.append(desk, wash, dial, mobile);
  var root = document.documentElement;
  function fitBar() {
    if (mouseMode.matches) return;
    var z = Number(root.style.zoom) || 1;
    var fit = Math.min(1, (window.innerWidth - 32) / (348 * z));
    var unit = String(fit), inverse = String(1 / z);
    if (root.style.getPropertyValue('--hts-unit') !== unit) root.style.setProperty('--hts-unit', unit);
    if (root.style.getPropertyValue('--hts-inverse') !== inverse) root.style.setProperty('--hts-inverse', inverse);
  }
  new MutationObserver(fitBar).observe(root, { attributes: true, attributeFilter: ['style'] });
  fitBar();
  var hoverOn = false, overMenu = false, hoverTimer = 0, closeTimer = 0, desktopEpoch = 0;

  async function destinations() { return U.home.destinations(await U.home.load()); }
  function destinationButton(entry, css) {
    var b = el('button', null, css);
    b.type = 'button';
    b.append(U.home.ticon(entry.tab), el('bdi', entry.tab.name));
    b.title = entry.tab.name;
    return b;
  }
  function closeDesk() {
    desktopEpoch++;
    clearTimeout(hoverTimer); clearTimeout(closeTimer);
    desk.hidden = true; overMenu = false;
  }
  async function showDesk() {
    if (!mouseMode.matches || !hoverOn || !U.session.signedIn()) return;
    var my = ++desktopEpoch, all;
    try { all = await destinations(); } catch (_) { return; }
    if (my !== desktopEpoch || !hoverOn) return;
    desk.replaceChildren(el('div', 'Home tabs', 'hts-caption'));
    all.forEach(function (d) {
      var b = destinationButton(d, 'hts-item');
      if (U.current === d.route) {
        b.appendChild(U.fields.svg('check', 'hts-check'));
        b.setAttribute('aria-current', 'true');
      }
      b.onclick = function () { closeDesk(); U.go(d.route); };
      desk.appendChild(b);
    });
    var zoom = Number(document.documentElement.style.zoom) || 1;
    var rect = home.getBoundingClientRect();
    desk.style.left = Math.max(10, Math.min((rect.left + rect.width / 2) / zoom - 111, window.innerWidth / zoom - 232)) + 'px';
    desk.style.bottom = (window.innerHeight - rect.top) / zoom + 6 + 'px';
    desk.hidden = false;
  }
  function delayedClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(function () { if (!hoverOn && !overMenu) closeDesk(); }, 300);
  }
  home.addEventListener('pointerenter', function (ev) {
    if (ev.pointerType !== 'mouse' || !mouseMode.matches) return;
    hoverOn = true; clearTimeout(closeTimer);
    if (desk.hidden) hoverTimer = setTimeout(showDesk, 130);
  });
  home.addEventListener('pointerleave', function () { hoverOn = false; clearTimeout(hoverTimer); delayedClose(); });
  desk.addEventListener('pointerenter', function () { overMenu = true; clearTimeout(closeTimer); });
  desk.addEventListener('pointerleave', function () { overMenu = false; delayedClose(); });
  home.addEventListener('click', closeDesk);

  var holdTimer = 0, edgeTimer = 0, pointer = null, allTabs = [], picks = [], highlight = null, page = 0, prev, next, origin;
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
    var w = Math.min(480, window.innerWidth), mid = w / 2;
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
    info.append(el('div', 'Home tabs', 'hts-legend-title'), el('div', 'Slide to a tab · release to open', 'hts-hint'));
    dial.appendChild(info);
    part.forEach(function (d, j) {
      var angle = part.length === 1 ? Math.PI / 2 : Math.PI * (.985 - .97 * j / (part.length - 1));
      var p = point(angle, 0);
      var b = destinationButton(d, 'hts-choice');
      b.style.left = p[0] + 'px'; b.style.top = p[1] + 'px';
      if (U.current === d.route) b.setAttribute('aria-current', 'true');
      dial.appendChild(b); picks.push({button:b, route:d.route});
    });
    if (allPages > 1) {
      info.appendChild(el('div', (page+1) + ' / ' + allPages, 'hts-page'));
      if (page > 0) { prev = el('span', '‹', 'hts-edge prev'); dial.appendChild(prev); }
      if (page + 1 < allPages) { next = el('span', '›', 'hts-edge next'); dial.appendChild(next); }
    }
  }
  function clearDial() {
    clearTimeout(holdTimer); clearTimeout(edgeTimer); edgeTimer = 0; pointer = null;
    dial.hidden = wash.hidden = true;
    mobile.setAttribute('aria-expanded', 'false');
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
  mobile.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  mobile.addEventListener('pointerdown', function (ev) {
    if (mouseMode.matches || !U.session.signedIn() || ev.button !== 0 || pointer !== null) return;
    ev.preventDefault();
    var id = ev.pointerId;
    mobile.setPointerCapture(id);
    pointer = id; origin = [ev.clientX,ev.clientY];
    var pending = destinations();
    pending.catch(function () {});
    holdTimer = setTimeout(async function () {
      var options;
      try { options = await pending; } catch (_) { return; }
      if (pointer !== id) return;
      allTabs = options; page = 0;
      layout(); wash.hidden = dial.hidden = false;
      mobile.setAttribute('aria-expanded', 'true');
    }, 290);
  });
  mobile.addEventListener('pointermove', function (ev) {
    if (ev.pointerId !== pointer) return;
    if (dial.hidden && Math.hypot(ev.clientX-origin[0],ev.clientY-origin[1]) > 16) { clearDial(); return; }
    update(ev.clientX,ev.clientY);
  });
  mobile.addEventListener('pointerup', function (ev) {
    if (ev.pointerId !== pointer) return;
    var chosen = !dial.hidden && pickAt(ev.clientX,ev.clientY);
    clearDial();
    if (chosen) U.go(chosen.route);
  });
  mobile.addEventListener('pointercancel', clearDial);
  mobile.addEventListener('lostpointercapture', clearDial);
  window.addEventListener('hashchange', function () { clearDial(); closeDesk(); });
  window.addEventListener('resize', function () { clearDial(); closeDesk(); fitBar(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { clearDial(); closeDesk(); } });
})();
