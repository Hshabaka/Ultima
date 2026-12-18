/* Global Home tab switcher; restores the real tab order on every open. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var trigger = document.getElementById('homebtn');
  U.compactDock = matchMedia('(max-width:620px) and (pointer:coarse)');
  var tools = el('div', null, 'hts-tools');
  var shortcuts = ['tags', 'graph', 'search'].map(function (route) {
    var source = document.getElementById(route + 'btn'), name = source.getAttribute('aria-label');
    var choice = el('div', null, 'hts-tool');
    var icon = el('span', null, 'hts-tool-icon');
    icon.appendChild(source.querySelector('svg').cloneNode(true));
    choice.append(icon, el('span', name));
    tools.appendChild(choice);
    return { button:choice, route:route };
  });
  var marker = el('div', null, 'hts-origin');
  marker.appendChild(trigger.querySelector('svg').cloneNode(true));
  marker.setAttribute('aria-hidden', 'true');
  var startMarker = el('div', null, 'hts-start');
  startMarker.setAttribute('aria-hidden', 'true');
  startMarker.append(el('span', null, 'hts-start-dot'), el('span', 'Finger start', 'hts-start-label'));
  trigger.setAttribute('aria-expanded', 'false');
  dial.id = 'home-tab-dial';
  trigger.setAttribute('aria-controls', dial.id);
  dial.setAttribute('aria-label', 'Home tabs');
  dial.hidden = wash.hidden = marker.hidden = startMarker.hidden = true;
  document.body.append(wash, dial, marker, startMarker);

  /* Touch haptics for the arc. navigator.vibrate needs sticky user
     activation in Chrome and is silently ignored without it, so buzz()
     is called synchronously from the hold timer and pointer handlers,
     never after an await. Pulses are long enough for a phone motor to
     spin up: the earlier 18/9ms ones were imperceptible on Samsung. */
  var arcOpenedAt = 0;
  function buzz(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }
  var root = document.documentElement;
  function fitBar() {
    var z = Number(root.style.zoom) || 1;
    var barWidth = U.compactDock.matches && U.session.signedIn() ? 50 : Number(getComputedStyle(root).getPropertyValue('--hts-bar-width')) || 248;
    var fit = Math.min(1, (window.innerWidth - 32) / (barWidth * z));
    var unit = String(fit), inverse = String(1 / z);
    if (root.style.getPropertyValue('--hts-unit') !== unit) root.style.setProperty('--hts-unit', unit);
    if (root.style.getPropertyValue('--hts-inverse') !== inverse) root.style.setProperty('--hts-inverse', inverse);
  }
  var lastZoom = root.style.zoom;
  new MutationObserver(function () {
    if (lastZoom === root.style.zoom) return;
    lastZoom = root.style.zoom; clearDial(); fitBar();
  }).observe(root, { attributes: true, attributeFilter: ['style'] });
  new MutationObserver(clearDial).observe(trigger.parentNode, { childList: true });
  new MutationObserver(fitBar).observe(document.getElementById('signin'), { attributes:true, attributeFilter:['class'] });
  fitBar();

  async function destinations() { return U.home.destinations(await U.home.load()); }
  function destinationButton(entry) {
    var b = el('button', null, 'hts-choice');
    b.type = 'button';
    b.append(U.home.ticon(entry.tab), el('bdi', entry.tab.name));
    b.setAttribute('aria-label', entry.tab.name);
    return b;
  }
  var holdTimer = 0, edgeTimer = 0, destinationTimer = 0, hoverSequence = 0;
  var pointer = null, allTabs = [], picks = [], highlight = null, page = 0, prev, next, origin, landing, selectionPreview, ray;
  var touchX = 0, touchY = 0, edgeDirection = 0, pageLock = false, homeRadius = 20;
  var bandGeo = null, dot = null;
  var mouse = false, compact = false, generation = 0, blockTouchClick = false, held = false;
  var S = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var s = document.createElementNS(S, tag);
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    return s;
  }
  function line(svgNode, x1, y1, x2, y2, cls) {
    return svgNode.appendChild(svg('line', { x1:x1, y1:y1, x2:x2, y2:y2, class:cls }));
  }
  /* The held drawing moves up, but the captured finger cannot teleport with it.
     Read motion from pointerdown, reserving a short stroke for the lower row. */
  function layoutCompact() {
    var r = trigger.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    var width = Math.min(440, window.innerWidth), left = cx - width / 2, mid = width / 2;
    var ceiling = document.getElementById('hbar').getBoundingClientRect().bottom;
    var rowY = Math.min(cy, window.innerHeight - 36);
    var drop = 48, startY = rowY - drop;
    var rise = Math.max(55, Math.min(146, width * .38, startY - ceiling - 90));
    var top = startY - rise, rx = width / 2 - 27;
    var h = rise + drop, slots = 5;
    var part = allTabs.slice(page * slots, (page + 1) * slots);
    var leftCount = Math.floor(part.length / 2);
    var face = svg('svg', { viewBox:'0 0 ' + width + ' ' + h, class:'hts-face', 'aria-hidden':'true' });
    function outline(inset) {
      return 'M' + (mid - rx + inset) + ' ' + rise + ' A' + (rx - inset) + ' ' + (rise - inset) +
        ' 0 0 1 ' + (mid + rx - inset) + ' ' + rise;
    }
    face.appendChild(svg('path', { d:outline(0) + ' v' + (drop - 15) + ' q0 15 -15 15 h' + (30 - 2 * rx) + ' q-15 0 -15 -15 Z', class:'hts-compact-panel' }));
    face.appendChild(svg('path', { d:outline(9), class:'hts-compact-rim' }));
    for (var t = 0; t <= 16; t++) {
      var a = Math.PI * t / 16, len = t % 4 === 0 ? 11 : 7;
      line(face, mid + (rx - 3) * Math.cos(a), rise - (rise - 3) * Math.sin(a),
        mid + (rx - len) * Math.cos(a), rise - (rise - len) * Math.sin(a), t % 4 === 0 ? 'hts-tick major' : 'hts-tick');
    }
    dial.style.width = width + 'px'; dial.style.height = h + 'px';
    dial.style.left = left + 'px'; dial.style.top = top + 'px';
    dial.style.setProperty('--hts-card-max', Math.min(108, width * .27) + 'px');
    startMarker.style.left = cx + 'px'; startMarker.style.top = startY + 'px';
    dial.replaceChildren(face);
    var info = el('div', null, 'hts-legend');
    info.append(el('div', 'Home shortcuts', 'hts-legend-title'), el('div', 'Slide, then release to open', 'hts-hint'));
    dial.appendChild(info);
    tools.style.top = (h - 22) + 'px'; tools.style.left = mid + 'px';
    dial.appendChild(tools);
    function guide(pick, x, y, clearance) {
      var dx = x - mid, dy = y - rise, distance = Math.hypot(dx, dy);
      var ux = dx / distance, uy = dy / distance;
      var sx = mid + 20 * ux, sy = rise + 20 * uy;
      var ex = x - clearance * ux, ey = y - clearance * uy;
      var bx = ex - ux * 5, by = ey - uy * 5;
      pick.guide = svg('path', { d:'M' + sx + ' ' + sy + ' L' + ex + ' ' + ey + ' M' +
        (bx + uy * 3) + ' ' + (by - ux * 3) + ' L' + ex + ' ' + ey + ' L' + (bx - uy * 3) + ' ' + (by + ux * 3), class:'hts-compact-guide' });
      face.appendChild(pick.guide);
    }
    function place(pick, x, y, clearance) {
      pick.button.style.left = x + 'px'; pick.button.style.top = y + 'px';
      // Angles reflect physical movement from the resting button, not the virtual marker.
      pick.angle = Math.atan2(Math.max(0, cy - top - y), x - mid);
      dial.appendChild(pick.button);
      picks.push(pick);
      guide(pick, x, y, clearance);
    }
    var home = el('div', null, 'hts-home-choice'), icon = el('span', null, 'hts-tool-icon');
    icon.appendChild(trigger.querySelector('svg').cloneNode(true));
    home.append(icon, el('span', 'Home', 'hts-home-label'));
    place({ button:home, route:'home' }, mid, 0, 45);
    part.forEach(function (entry, j) {
      var onLeft = j < leftCount, count = onLeft ? leftCount : part.length - leftCount;
      var offset = onLeft ? leftCount - j - 1 : j - leftCount;
      var steps = count === 1 ? [1.12] : count === 2 ? [.72, 1.26] : [.58, .99, 1.36];
      var ang = steps[offset], b = destinationButton(entry);
      if (U.current === entry.route) b.setAttribute('aria-current', 'true');
      var x = mid + (onLeft ? -1 : 1) * rx * Math.sin(ang);
      // Clamp the pill inside the viewport, including long or wrapped tab names.
      var pad = Math.min(108, width * .27) / 2 + 5;
      x = Math.max(pad, Math.min(width - pad, x));
      place({ button:b, route:entry.route }, x, rise * (1 - Math.cos(ang)), 33);
    });
    shortcuts.forEach(function (pick, i) {
      pick.button.classList.toggle('current', pick.route === U.current);
      guide(pick, mid + (i - 1) * (57 + Math.max(8, Math.min(24, window.innerWidth * .05))), h, 26);
    });
    var pages = Math.ceil(allTabs.length / slots);
    if (pages > 1) {
      info.appendChild(el('div', (page+1) + ' / ' + pages + ' · Hold at an arrow for more', 'hts-page'));
      if (page > 0) { prev = el('span', '‹', 'hts-edge prev'); dial.appendChild(prev); }
      if (page + 1 < pages) { next = el('span', '›', 'hts-edge next'); dial.appendChild(next); }
    }
  }
  function layout() {
    var perPage = mouse && window.innerWidth >= 520 ? 6 : 5;
    highlight = null; picks = []; prev = next = null;
    shortcuts.forEach(function (s) { s.button.classList.remove('hot', 'hts-chosen'); });
    if (compact) { layoutCompact(); return; }
    var allPages = Math.ceil(allTabs.length / perPage);
    var part = allTabs.slice(page * perPage, (page + 1) * perPage);
    var r = trigger.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    homeRadius = Math.max(20, r.width / 2);
    var viewportW = window.innerWidth;
    var w = Math.min(480, viewportW), left = Math.max(0, Math.min(cx - w/2, viewportW - w));
    var xmin = 53, xmax = w - xmin, wing = (xmax - xmin) * .39;
    var mid = Math.max(xmin + wing, Math.min(cx - left, xmax - wing));
    var rxL = mid - xmin, rxR = xmax - mid;
    var topRoom = Math.max(44, cy - 102);
    var ry = Math.min(142, (xmax - xmin) * .64, topRoom);
    var h = Math.ceil(ry + 109), end = h - 53;
    function point(angle, inset) {
      var c = Math.cos(angle), rx = c < 0 ? rxL : rxR;
      return [mid + (rx - inset) * c, end - (ry - inset) * Math.sin(angle)];
    }
    function arc(inset) {
      var y = end - ry + inset, l = rxL - inset, right = rxR - inset, v = ry - inset;
      return 'M' + (mid - l) + ' ' + end + ' A' + l + ' ' + v + ' 0 0 1 ' + mid + ' ' + y +
        ' A' + right + ' ' + v + ' 0 0 1 ' + (mid + right) + ' ' + end;
    }
    var face = svg('svg', { viewBox:'0 0 ' + w + ' ' + h, class:'hts-face', 'aria-hidden':'true' });
    face.appendChild(svg('path',{d:arc(0),class:'hts-track'}));
    face.appendChild(svg('path',{d:arc(19),class:'hts-track-inner'}));
    for (var i = 0; i <= 24; i++) {
      var a = Math.PI * i / 24, o = point(a, 5), f = point(a, i % 4 === 0 ? 13 : 9);
      line(face, o[0], o[1], f[0], f[1], i % 4 === 0 ? 'hts-tick major' : 'hts-tick');
    }
    dial.style.width = w + 'px'; dial.style.height = h + 'px';
    dial.style.setProperty('--hts-card-max', Math.min(95, w * .24) + 'px');
    dial.style.left = left + 'px'; dial.style.top = (cy + 17 - h) + 'px';
    marker.style.left = r.left + 'px'; marker.style.top = r.top + 'px';
    marker.style.width = r.width + 'px'; marker.style.height = r.height + 'px';
    dial.replaceChildren(face);
    landing = [cx, cy];
    ray = line(face, cx - left, h - 17, cx - left, h - 17, 'hts-ray');
    bandGeo = null; dot = null;
    if (!mouse) {
      var hx = cx - left, hy = h - 17;
      var bl = Math.max(40, Math.min(.55 * (hx - xmin), hx - 8));
      var br = Math.max(40, Math.min(.55 * (xmax - hx), w - 8 - hx));
      var bry = Math.max(56, .55 * (ry + 36));
      bandGeo = { hx: hx, hy: hy, bl: bl, br: br, bry: bry, w: w, h: h };
      face.appendChild(svg('path', { d: 'M' + (hx - bl) + ' ' + hy + ' A' + bl + ' ' + bry + ' 0 0 1 ' + hx + ' ' + (hy - bry) + ' A' + br + ' ' + bry + ' 0 0 1 ' + (hx + br) + ' ' + hy, class: 'hts-band' }));
    }
    selectionPreview = el('div', null, 'hts-choice hot hts-touch-preview');
    selectionPreview.setAttribute('aria-hidden', 'true');
    selectionPreview.hidden = true;

    var info = el('div', null, 'hts-legend');
    info.style.left = mid + 'px';
    info.append(el('div', 'Home tabs', 'hts-legend-title'), el('div', mouse ? 'Hover over a tab to open it' : 'Slide along the arc · release to open', 'hts-hint'));
    dial.appendChild(info);
    part.forEach(function (d, j) {
      var angle = part.length === 1 ? Math.PI / 2 : Math.PI * (.985 - .97 * j / (part.length - 1));
      var p = point(angle, 0);
      var b = destinationButton(d);
      b.style.left = p[0] + 'px'; b.style.top = p[1] + 'px';
      if (U.current === d.route) b.setAttribute('aria-current', 'true');
      dial.appendChild(b); picks.push({ button:b, route:d.route, angle:mouse ? angle : Math.atan2(h - 17 - p[1], p[0] - (cx - left)), x:p[0], y:p[1] });
      if (mouse) {
        b.addEventListener('pointerenter', function (ev) {
          if (ev.pointerType !== 'mouse' || ev.buttons) return;
          clearTimeout(destinationTimer);
          destinationTimer = setTimeout(function () {
            if (b.isConnected && b.matches(':hover')) openFromDial(d.route, b);
          }, 250);
        });
        b.addEventListener('pointerleave', function () { clearTimeout(destinationTimer); });
        b.addEventListener('click', function () { openFromDial(d.route, b); });
      }
    });
    if (allPages > 1) {
      info.appendChild(el('div', (page+1) + ' / ' + allPages, 'hts-page'));
      if (page > 0) { prev = el('span', '‹', 'hts-edge prev'); dial.appendChild(prev); }
      if (page + 1 < allPages) { next = el('span', '›', 'hts-edge next'); dial.appendChild(next); }
      if (mouse) {
        bindMouseEdge(prev, -1);
        bindMouseEdge(next, 1);
      } else {
        if (prev) prev.setAttribute('aria-label', 'Previous tabs');
        if (next) next.setAttribute('aria-label', 'More tabs');
        info.appendChild(el('div', 'Hold ↙ / ↘ for more', 'hts-page'));
      }
    }
    if (bandGeo) {
      for (var ti = 0; ti < picks.length; ti++) {
        var th = picks[ti].angle, rr = bandRadius(th);
        line(face, bandGeo.hx + Math.cos(th) * (rr - 8), bandGeo.hy - Math.sin(th) * (rr - 8),
          bandGeo.hx + Math.cos(th) * (rr + 8), bandGeo.hy - Math.sin(th) * (rr + 8), 'hts-btick');
      }
      dot = svg('circle', { r: 7, class: 'hts-dot', cx: bandGeo.hx, cy: bandGeo.hy - bandGeo.bry });
      face.appendChild(dot);
    }
    dial.appendChild(selectionPreview);
  }
  function bindMouseEdge(edge, direction) {
    if (!edge) return;
    edge.addEventListener('pointerenter', function (ev) {
      if (ev.pointerType !== 'mouse' || pendingReveal) return;
      clearTimeout(edgeTimer);
      edgeTimer = setTimeout(function () {
        edgeTimer = 0;
        if (mouse && edge.matches(':hover')) { page += direction; layout(); }
      }, 430);
    });
    edge.addEventListener('pointerleave', function () { clearTimeout(edgeTimer); edgeTimer = 0; });
  }
  var pendingReveal = null, fadeTimer = 0;
  function openFromDial(route, choice) {
    if (dial.hidden || (pendingReveal && (choice || pendingReveal.route === route))) return;
    var token = { route: route };
    pendingReveal = token;
    pointer = null; // A committed gesture must not be cancelled by release of pointer capture.
    clearTimeout(edgeTimer); clearTimeout(destinationTimer);
    dial.inert = true;
    var chosen = dial.querySelector('.hts-chosen');
    if (chosen) chosen.classList.remove('hts-chosen');
    if (choice) choice.classList.add('hts-chosen');
    // Keep the dial painted while the outgoing view is still mounted. The router
    // swaps the content before calling back, so the fade can only reveal the new view.
    U.go(route, function () {
      if (token !== pendingReveal) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { finishDial(); return; }
      wash.classList.add('hts-reveal');
      dial.classList.add('hts-reveal');
      marker.classList.add('hts-reveal');
      startMarker.classList.add('hts-reveal');
      fadeTimer = setTimeout(finishDial, 140);
    });
  }
  function finishDial() {
    pendingReveal = null;
    clearTimeout(fadeTimer);
    clearDial();
    wash.classList.remove('hts-reveal');
    dial.classList.remove('hts-reveal');
    marker.classList.remove('hts-reveal');
    startMarker.classList.remove('hts-reveal');
    dial.inert = false;
  }
  function showDial(options, byMouse) {
    if (!U.session.signedIn() || document.body.classList.contains('kbopen')) return;
    mouse = byMouse;
    if (!byMouse) arcOpenedAt = Date.now();
    compact = !mouse && U.compactDock.matches;
    dial.classList.toggle('hts-mouse', mouse);
    dial.classList.toggle('hts-compact', compact);
    allTabs = options; page = 0; pageLock = false; edgeDirection = 0; layout();
    wash.style.top = compact ? document.getElementById('hbar').getBoundingClientRect().bottom + 'px' : '';
    wash.hidden = dial.hidden = false;
    marker.hidden = compact; startMarker.hidden = !compact;
    trigger.setAttribute('aria-expanded', 'true');
  }
  function clearDial() {
    if (pendingReveal) return;
    generation++;
    if (pointer !== null && held) blockTouchClick = true;
    clearTimeout(holdTimer); clearTimeout(edgeTimer); clearTimeout(destinationTimer); hoverSequence++;
    edgeTimer = 0; pointer = null; mouse = false; held = false;
    dial.hidden = marker.hidden = startMarker.hidden = true;
    wash.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  function directionalPick(dx, dy) {
    var distance = Math.hypot(dx, dy);
    if (compact ? (dy > 1 || distance < 18) : (distance < (highlight ? homeRadius : homeRadius + 6) || dy > Math.max(7, Math.abs(dx) * .7))) return null;
    var angle = Math.atan2(Math.max(0, -dy), dx);
    var best = picks.reduce(function (selected, pick) {
      return !selected || Math.abs(pick.angle - angle) < Math.abs(selected.angle - angle) ? pick : selected;
    }, null);
    // Hold the current sector through tiny changes near a boundary.
    if (best && highlight && typeof highlight.angle === 'number' && Math.abs(highlight.angle - angle) < Math.abs(best.angle - angle) + (compact ? .035 : .09)) return highlight;
    return best;
  }
  function paintSelection(pick) {
    if (highlight === pick) return;
    if (highlight) {
      highlight.button.classList.remove('hot');
      if (highlight.guide) highlight.guide.classList.remove('hot');
    }
    highlight = pick;
    /* A small tick as the highlight lands on each new tab while sliding;
       the opening pulse covers the first pick, so skip that one. */
    if (pick && !mouse && Date.now() - arcOpenedAt > 150) buzz(3);
    if (pick) pick.button.classList.add('hot');
    if (compact) {
      if (pick) pick.guide.classList.add('hot');
      return;
    }
    var tab = pick && picks.indexOf(pick) >= 0;
    selectionPreview.hidden = !tab;
    ray.classList.toggle('on', !!tab);
    if (!tab) return;
    ray.setAttribute('x2', pick.x); ray.setAttribute('y2', pick.y);
    selectionPreview.replaceChildren.apply(selectionPreview, Array.from(pick.button.childNodes, function (node) { return node.cloneNode(true); }));
    var x = +ray.getAttribute('x1'), y = +ray.getAttribute('y1');
    var half = selectionPreview.getBoundingClientRect().width / 2 + 5;
    x = Math.max(half, Math.min(x, dial.getBoundingClientRect().width - half));
    selectionPreview.style.left = x + 'px'; selectionPreview.style.top = y + 'px';
    if (selectionPreview.getAnimations) selectionPreview.getAnimations().forEach(function (a) { a.cancel(); });
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      selectionPreview.animate([
        { transform:'translate(-50%,-50%) translate(' + (pick.x-x)*.69 + 'px,' + (pick.y-y)*.69 + 'px) scale(.8)', opacity:0 },
        { transform:'translate(-50%,-50%)', opacity:1 }
      ], { duration:145, easing:'cubic-bezier(.22,.8,.28,1)' });
    }
  }
  function inside(node, x, y) {
    if (!node) return false;
    var r = node.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function bandRadius(th) {
    var a = Math.cos(th) < 0 ? bandGeo.bl : bandGeo.br, b = bandGeo.bry;
    var c = Math.cos(th), sn = Math.sin(th);
    return a * b / Math.sqrt(b * b * c * c + a * a * sn * sn);
  }
  function update(x, y) {
    if (dial.hidden) return;
    var start = compact ? origin : landing;
    var dx = x - start[0], dy = y - start[1];
    var shortcut = null;
    if (compact && dy >= 9) {
      // Accept a modest downward component even for the diagonals, so the
      // gesture need not enter the system's navigation strip.
      shortcut = shortcuts[dx < -24 ? 0 : dx > 24 ? 2 : 1];
    }
    var nearPager = compact ? (Math.abs(dx) > dial.offsetWidth * .40 && dy >= -24) :
      (Math.hypot(dx, dy) >= homeRadius && dy >= 8 && Math.abs(dx) >= 12 && dy >= Math.abs(dx) * .30);
    var direction = inside(prev,x,y) || (prev && nearPager && dx < 0) ? -1 :
      inside(next,x,y) || (next && nearPager && dx > 0) ? 1 : 0;
    if (!direction) pageLock = false;
    if (prev) prev.classList.toggle('hts-edge-hot', direction === -1);
    if (next) next.classList.toggle('hts-edge-hot', direction === 1);
    if (direction !== edgeDirection) {
      clearTimeout(edgeTimer); edgeTimer = 0; edgeDirection = direction;
      if (direction && !pageLock) edgeTimer = setTimeout(function () {
        edgeTimer = 0; pageLock = true; page += direction; layout();
      }, 430);
    }
    var exact = compact && dy <= -18 && picks.find(function (p) { return inside(p.button, x, y); });
    paintSelection(direction || pageLock ? null : (shortcut || exact || directionalPick(dx, dy)));
    if (dot && bandGeo) {
      var rect = dial.getBoundingClientRect();
      var fx = (x - rect.left) * bandGeo.w / rect.width, fy = (y - rect.top) * bandGeo.h / rect.height;
      var fdx = fx - bandGeo.hx, fdy = bandGeo.hy - fy;
      var shown = !!highlight && !shortcut;
      dot.classList.toggle('on', shown);
      if (shown) {
        var th = Math.atan2(fdy, fdx);
        if (th < 0) th = fdx < 0 ? Math.PI : 0;
        var rr2 = bandRadius(th);
        dot.setAttribute('cx', bandGeo.hx + Math.cos(th) * rr2);
        dot.setAttribute('cy', bandGeo.hy - Math.sin(th) * rr2);
      }
    }
  }
  // Desktop Home opens the dial on mouse entry without a dwell timer.
  wash.addEventListener('click', function () { if (mouse) clearDial(); });
  trigger.addEventListener('pointerenter', async function (ev) {
    if (ev.pointerType !== 'mouse' || ev.buttons || !dial.hidden || !U.session.signedIn()) return;
    var started = generation, hover = ++hoverSequence, options;
    try { options = await destinations(); } catch (_) { return; }
    if (started === generation && hover === hoverSequence && trigger.matches(':hover')) showDial(options, true);
  });
  trigger.addEventListener('pointerleave', function (ev) {
    if (ev.pointerType === 'mouse') hoverSequence++;
  });
  trigger.addEventListener('click', function (ev) {
    var skip = blockTouchClick && ev.detail > 0;
    blockTouchClick = false;
    if (mouse && !dial.hidden) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (!wash.classList.contains('hts-reveal')) openFromDial('home');
      else { finishDial(); U.go('home'); }
      return;
    }
    clearDial();
    if (skip) { ev.preventDefault(); ev.stopImmediatePropagation(); }
  }, true);
  trigger.addEventListener('contextmenu', function (ev) {
    if (pointer !== null || blockTouchClick) ev.preventDefault();
  });
  trigger.addEventListener('pointerdown', function (ev) {
    if (ev.pointerType === 'mouse') { blockTouchClick = false; return; }
    if (ev.button !== 0 || pointer !== null || pendingReveal) return;
    blockTouchClick = false;
    clearDial();
    if (!U.session.signedIn()) return;
    var id = ev.pointerId;
    trigger.setPointerCapture(id);
    var started = generation;
    pointer = id; origin = [ev.clientX,ev.clientY];
    touchX = ev.clientX; touchY = ev.clientY;
    holdTimer = setTimeout(async function () {
      held = true;
      buzz(6);
      var options;
      try { options = await destinations(); } catch (_) { return; }
      if (pointer !== id || started !== generation) return;
      showDial(options, false);
      update(touchX, touchY);
    }, 290);
  });
  trigger.addEventListener('pointermove', function (ev) {
    if (ev.pointerId !== pointer) return;
    if (!held && Math.hypot(ev.clientX-origin[0],ev.clientY-origin[1]) > 16) {
      blockTouchClick = true;
      clearDial();
      return;
    }
    touchX = ev.clientX; touchY = ev.clientY;
    update(touchX, touchY);
  });
  function compactTrigger(ev) {
    return U.compactDock.matches && inside(trigger, ev.clientX, ev.clientY);
  }
  trigger.addEventListener('pointerup', function (ev) {
    if (ev.pointerId !== pointer) return;
    update(ev.clientX, ev.clientY);
    var chosen = !dial.hidden && highlight;
    var tap = !held && compactTrigger(ev);
    blockTouchClick = held || tap;
    if (chosen) { buzz(5); openFromDial(chosen.route, chosen.button); }
    else {
      clearDial();
      if (tap) U.go('home');
    }
  });
  function cancelTouch(ev) {
    if (ev.pointerId !== pointer) return;
    blockTouchClick = true;
    clearDial();
  }
  trigger.addEventListener('pointercancel', cancelTouch);
  trigger.addEventListener('lostpointercapture', cancelTouch);
  window.addEventListener('hashchange', clearDial);
  window.addEventListener('resize', function () { clearDial(); fitBar(); });
  window.addEventListener('blur', clearDial);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') clearDial(); });
})();
