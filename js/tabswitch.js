/* Global Home tab switcher; restores the real tab order on every open. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var trigger = document.getElementById('homebtn');
  var marker = el('div', null, 'hts-origin');
  marker.appendChild(trigger.querySelector('svg').cloneNode(true));
  marker.setAttribute('aria-hidden', 'true');
  trigger.setAttribute('aria-expanded', 'false');
  dial.id = 'home-tab-dial';
  trigger.setAttribute('aria-controls', dial.id);
  dial.setAttribute('aria-label', 'Home tabs');
  dial.hidden = wash.hidden = marker.hidden = true;
  document.body.append(wash, dial, marker);

  /* First-time coach mark for the long-press arc, plus touch haptics.
     The hint shows on coarse pointers only, until the arc is first opened
     by a long press; that success is remembered on this device only.
     It fades out after a while each session and returns next session
     until used, and it never intercepts a tap. */
  var HINT_KEY = 'ultima.tabArcHintSeen';
  var hint = el('div', 'اضغط مطولًا لاختيار تاب', 'hts-first-hint');
  hint.setAttribute('dir', 'rtl');
  hint.setAttribute('aria-hidden', 'true');
  hint.hidden = true;
  document.body.appendChild(hint);
  var hintDone = false, hintTimer = 0, hintFaded = false, arcOpenedAt = 0;
  try { hintDone = localStorage.getItem(HINT_KEY) === '1'; } catch (_) {}
  function buzz(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }
  function hintWanted() {
    return !hintDone && !hintFaded && dial.hidden && U.session.signedIn() &&
      !document.body.classList.contains('kbopen') &&
      window.matchMedia('(pointer: coarse)').matches;
  }
  function refreshHint() {
    if (!hintWanted()) {
      hint.hidden = true;
      trigger.classList.remove('hts-hinting');
      return;
    }
    var r = trigger.getBoundingClientRect();
    hint.hidden = false;
    var half = hint.getBoundingClientRect().width / 2;
    var cx = Math.max(half + 8, Math.min((r.left + r.right) / 2, window.innerWidth - half - 8));
    hint.style.left = cx + 'px';
    hint.style.bottom = (window.innerHeight - r.top + 12) + 'px';
    trigger.classList.add('hts-hinting');
    if (!hintTimer) hintTimer = setTimeout(function () {
      hintTimer = 0; hintFaded = true; refreshHint();
    }, 12000);
  }
  function retireHint() {
    hintDone = true;
    clearTimeout(hintTimer); hintTimer = 0;
    try { localStorage.setItem(HINT_KEY, '1'); } catch (_) {}
    refreshHint();
  }
  new MutationObserver(refreshHint).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  var signinEl = document.getElementById('signin');
  if (signinEl) new MutationObserver(refreshHint).observe(signinEl, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('hashchange', refreshHint);
  var root = document.documentElement;
  function fitBar() {
    var z = Number(root.style.zoom) || 1;
    var barWidth = Number(getComputedStyle(root).getPropertyValue('--hts-bar-width')) || 248;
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
  var mouse = false, generation = 0, blockTouchClick = false, held = false;
  var S = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var s = document.createElementNS(S, tag);
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    return s;
  }
  function line(svgNode, x1, y1, x2, y2, cls) {
    return svgNode.appendChild(svg('line', { x1:x1, y1:y1, x2:x2, y2:y2, class:cls }));
  }
  function layout() {
    var perPage = mouse && window.innerWidth >= 520 ? 6 : 5;
    highlight = null; picks = []; prev = next = null;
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
    dial.inert = false;
  }
  function showDial(options, byMouse) {
    if (!U.session.signedIn() || document.body.classList.contains('kbopen')) return;
    mouse = byMouse;
    if (!byMouse) { retireHint(); arcOpenedAt = Date.now(); buzz(18); }
    dial.classList.toggle('hts-mouse', mouse);
    allTabs = options; page = 0; pageLock = false; edgeDirection = 0; layout();
    wash.hidden = dial.hidden = marker.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  }
  function clearDial() {
    if (pendingReveal) return;
    generation++;
    if (pointer !== null && held) blockTouchClick = true;
    clearTimeout(holdTimer); clearTimeout(edgeTimer); clearTimeout(destinationTimer); hoverSequence++;
    edgeTimer = 0; pointer = null; mouse = false; held = false;
    dial.hidden = marker.hidden = true;
    wash.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    refreshHint();
  }
  function directionalPick(dx, dy) {
    var distance = Math.hypot(dx, dy);
    if (distance < (highlight ? homeRadius : homeRadius + 6) || dy > Math.max(7, Math.abs(dx) * .7)) return null;
    var angle = Math.atan2(Math.max(0, -dy), dx);
    var best = picks.reduce(function (selected, pick) {
      return !selected || Math.abs(pick.angle - angle) < Math.abs(selected.angle - angle) ? pick : selected;
    }, null);
    // Hold the current sector through tiny changes near a boundary.
    if (best && highlight && Math.abs(highlight.angle - angle) < Math.abs(best.angle - angle) + .09) return highlight;
    return best;
  }
  function paintSelection(pick) {
    if (highlight === pick) return;
    if (highlight) highlight.button.classList.remove('hot');
    highlight = pick;
    /* A small tick as the highlight lands on each new tab while sliding;
       the opening pulse covers the first pick, so skip that one. */
    if (pick && !mouse && Date.now() - arcOpenedAt > 150) buzz(9);
    selectionPreview.hidden = !pick;
    ray.classList.toggle('on', !!pick);
    if (!pick) return;
    pick.button.classList.add('hot');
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
    var dx = x - landing[0], dy = y - landing[1];
    var nearPager = Math.hypot(dx, dy) >= homeRadius && dy >= 8 && Math.abs(dx) >= 12 && dy >= Math.abs(dx) * .30;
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
    paintSelection(direction || pageLock ? null : directionalPick(dx, dy));
    if (dot && bandGeo) {
      var rect = dial.getBoundingClientRect();
      var fx = (x - rect.left) * bandGeo.w / rect.width, fy = (y - rect.top) * bandGeo.h / rect.height;
      var fdx = fx - bandGeo.hx, fdy = bandGeo.hy - fy;
      var shown = !!highlight;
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
  trigger.addEventListener('pointerup', function (ev) {
    if (ev.pointerId !== pointer) return;
    update(ev.clientX, ev.clientY);
    var chosen = !dial.hidden && highlight;
    blockTouchClick = held;
    if (chosen) openFromDial(chosen.route, chosen.button);
    else clearDial();
  });
  function cancelTouch(ev) {
    if (ev.pointerId !== pointer) return;
    blockTouchClick = true;
    clearDial();
  }
  trigger.addEventListener('pointercancel', cancelTouch);
  trigger.addEventListener('lostpointercapture', cancelTouch);
  window.addEventListener('hashchange', clearDial);
  window.addEventListener('resize', function () { clearDial(); fitBar(); refreshHint(); });
  window.addEventListener('blur', clearDial);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') clearDial(); });
  refreshHint();
})();
