/* Global Home tab switcher; restores the real tab order on every open. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var trigger = document.getElementById('homebtn'), fallback = trigger.querySelector('.home-fallback');
  var startMarker = el('div', null, 'hts-start');
  startMarker.setAttribute('aria-hidden', 'true');
  var startBadge = startMarker.appendChild(el('span', null, 'hts-start-dot'));
  trigger.setAttribute('aria-keyshortcuts', 'ArrowUp');
  trigger.setAttribute('aria-description', 'Press Up Arrow for Home shortcuts.');
  trigger.setAttribute('aria-expanded', 'false');
  dial.id = 'home-tab-dial';
  trigger.setAttribute('aria-controls', dial.id);
  dial.setAttribute('aria-label', 'Home tabs');
  dial.hidden = wash.hidden = startMarker.hidden = true;
  var releaseDialLayer = null;   /* B22: Escape stack entry while the dial is open */
  document.body.append(wash, dial, startMarker);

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
    var barWidth = U.session.signedIn() ? 50 : Number(getComputedStyle(root).getPropertyValue('--hts-bar-width')) || 248;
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

  function destinationButton(entry) {
    var b = el('button', null, entry.tab ? 'hts-choice' : 'hts-tool');
    b.type = 'button';
    b.setAttribute('aria-label', entry.name);
    var icon = el('span', null, 'hts-tool-icon');
    icon.appendChild(U.home.shortcutIcon(entry));
    b.append(icon, el('bdi', entry.name));
    return b;
  }
  var holdTimer = 0, edgeTimer = 0, destinationTimer = 0, hoverSequence = 0;
  var pointer = null, allTabs = [], picks = [], highlight = null, page = 0, prev, next, origin;
  var touchX = 0, touchY = 0, edgeDirection = 0, pageLock = false;
  var mouse = false, keyboard = false, waitForMouseExit = false, generation = 0, blockTouchClick = false, held = false;
  var S = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var s = document.createElementNS(S, tag);
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    return s;
  }
  var dockGraph, dockKey, openGraph, openKey, lastEntries;
  var tabsPerPage = 5;
  function pageEntries(entries, pageIndex) {
    // Keep the built-in tools reachable on every page, at their configured position relative to the tabs.
    var visibleTabs = new Set(entries.filter(function (d) { return d.tab; })
      .slice(pageIndex * tabsPerPage, (pageIndex + 1) * tabsPerPage));
    return entries.filter(function (d) { return !d.tab || visibleTabs.has(d); });
  }
  function graphGlyph(entries) {
    var n = entries.length, tabCount = entries.filter(function (d) { return d.tab; }).length;
    var icon = svg('svg', { viewBox:'0 0 32 32', class:'geo-home', 'aria-hidden':'true', 'data-corners':n });
    var lattice = svg('g', { class:'geo-home-lattice' });
    var points = [];
    for (var j = 0; j < n; j++) {
      var angle = geometryAngle(j, tabCount, n);
      points.push([16 + 12.4 * Math.cos(angle), 16 + 12.4 * Math.sin(angle)]);
    }
    lattice.appendChild(svg('polygon', { points:points.map(function (p) { return p.join(','); }).join(' '), class:'geo-home-edge' }));
    points.forEach(function (p, i) {
      var branch = svg('g', { 'data-route':entries[i].route });
      line(branch, 16, 16, p[0], p[1], 'geo-home-spoke');
      branch.appendChild(svg('circle', { cx:p[0], cy:p[1], r:1.62, class:'geo-home-node' }));
      lattice.appendChild(branch);
    });
    icon.appendChild(lattice);
    icon.appendChild(svg('circle', { cx:16, cy:16, r:3.08, class:'geo-home-core' }));
    return icon;
  }
  var networkMotion = matchMedia('(prefers-reduced-motion: reduce)'), restMotion;
  function makeNetwork(entries) {
    var routes = entries.map(function (d) { return d.route; });
    var count = routes.length, tabCount = entries.filter(function (d) { return d.tab; }).length;
    var graph = svg('svg', {viewBox:'0 0 32 32',class:'geo-home geo-network','aria-hidden':'true','data-corners':count});
    var lines = graph.appendChild(svg('g', {class:'geo-network-edges'}));
    var nodes = graph.appendChild(svg('g', {class:'geo-network-nodes'}));
    var markerLayer = nodes.appendChild(svg('g', {class:'geo-network-front'}));
    var points = routes.concat('home').map(function (route, i) {
      var branch = markerLayer.appendChild(svg('g', {'data-route':route}));
      return {i:i, branch:branch, node:branch.appendChild(svg('circle', {class:'geo-network-node'})),
        angle:geometryAngle(i,tabCount,count), isHome:i===count};
    });
    var edges = [];
    points.forEach(function (_,a) {
      for (var b=a+1; b<points.length; b++) {
        edges.push({a:a,b:b,key:a+'-'+b,from:0,to:0,alpha:0,
          line:svg('line', {class:'geo-network-edge','data-edge':a+'-'+b})});
      }
    });
    // Independent local motion around loose tab anchors, with camera perspective.
    function place(t) {
      points.forEach(function (p,i) {
        var a=p.angle, phase=i*1.91, f=.71+i*.127;
        var bx=p.isHome?0:10.15*Math.cos(a), by=p.isHome?0:10.15*Math.sin(a);
        var x=bx+(p.isHome?3.05:4.25)*Math.sin(f*t+phase)+.63*Math.sin(t*1.99+i);
        var y=by+(p.isHome?2.25:3.46)*Math.cos((f*.82+.19)*t-phase)+.64*Math.cos(t*1.48-i);
        var z=11.6*Math.sin((f*.65+.48)*t+phase*.87)+2.6*Math.cos(t*1.38-i*2.17);
        var depth=47/(47-z), r=Math.hypot(x,y)*depth;
        var scale=depth*Math.min(1,r===0?1:13.55/r);
        p.x=x; p.y=y; p.z=z; p.px=16+x*scale; p.py=16+y*scale;
        p.size=(p.isHome?2.42:1.78)*depth;
      });
    }
    var next=0, changed=0, epoch=0, lastSort='', lastTick=-100, origin=performance.now();
    function tie(index, beat) {
      var x=Math.sin((index+1)*12.9898+(beat+1)*78.233)*43758.5453;
      return x-Math.floor(x);
    }
    function reroute(t) {
      epoch++;
      var groups=points.map(function (p) { return p.i; });
      var order=edges.map(function (e,i) {
        var a=points[e.a],b=points[e.b];
        return {edge:e,cost:Math.hypot(a.x-b.x,a.y-b.y,(a.z-b.z)*.53)+13*tie(i,epoch)};
      }).sort(function (a,b) { return a.cost-b.cost; });
      var chosen=new Set(), extras=[];
      order.forEach(function (choice) {
        var e=choice.edge, ga=groups[e.a], gb=groups[e.b];
        if (ga===gb) { extras.push(e); return; }
        groups=groups.map(function (g) { return g===gb?ga:g; });
        chosen.add(e);
      });
      extras.slice(0,2+(epoch%3===0?1:0)).forEach(function (e) { chosen.add(e); });
      edges.forEach(function (e) { e.from=e.alpha;e.to=chosen.has(e)?1:0; });
      changed=t; next=t+.62+.45*tie(7,epoch);
    }
    function paint(t,still) {
      place(t);
      if (t>=next) reroute(t);
      graph.setAttribute('data-network-beat',String(epoch));
      var blend=still?1:Math.min(1,(t-changed)/.19);
      edges.forEach(function (e) {
        e.alpha=e.from+(e.to-e.from)*blend;
        if (e.alpha<.016) { e.line.remove(); return; }
        var a=points[e.a],b=points[e.b];
        if (!e.line.parentNode) lines.appendChild(e.line);
        e.line.setAttribute('x1',a.px.toFixed(2));e.line.setAttribute('y1',a.py.toFixed(2));
        e.line.setAttribute('x2',b.px.toFixed(2));e.line.setAttribute('y2',b.py.toFixed(2));
        var closeness=(a.z+b.z+29)/58;
        e.line.setAttribute('stroke-width',(.60+.46*closeness).toFixed(2));
        e.line.setAttribute('opacity',(e.alpha*(.41+.42*closeness)).toFixed(2));
      });
      var ordered=points.slice().sort(function(a,b) {return a.z-b.z;});
      var key=ordered.map(function (p) {return p.i;}).join(',');
      if (key!==lastSort) {lastSort=key;ordered.forEach(function (p) {markerLayer.appendChild(p.branch);});}
      points.forEach(function (p) {
        p.node.setAttribute('cx',p.px.toFixed(2));p.node.setAttribute('cy',p.py.toFixed(2));
        p.node.setAttribute('r',p.size.toFixed(2));
      });
    }
    /* C15: the loop runs only while Home is actually on show — signed in,
       tab visible, window focused, no keyboard (body.kbopen hides the bar),
       no dialog (#sets), account popover (#pop) or Alerts panel (#alp,
       opened from the bell) over it, dial closed.
       Every other state cancels the frame instead of spinning rAF doing
       nothing; the observers below wake it again when the state clears.
       Pausing freezes the phase (origin shifts by the paused span on
       resume) so motion continues smoothly instead of jumping ahead.
       The static first paint and reduced-motion stillness are unchanged. */
    var raf=0, pausedAt=0;
    function visible() {
      var sets=document.getElementById('sets'), pop=document.getElementById('pop'),
        bell=document.getElementById('bellbtn');
      return graph.isConnected && !networkMotion.matches && !document.hidden &&
        (!document.hasFocus || document.hasFocus()) && U.session.signedIn() &&
        !document.body.classList.contains('kbopen') &&
        !(sets && !sets.hidden) && !(pop && !pop.hidden) &&
        !document.getElementById('alp') &&
        !(bell && bell.getAttribute('aria-expanded')==='true') &&
        trigger.getAttribute('aria-expanded')!=='true';
    }
    function pause() {
      cancelAnimationFrame(raf); raf=0;
      if (!pausedAt) pausedAt=performance.now();
    }
    function resume() {
      if (!visible()) { pause(); return; }
      if (pausedAt) { origin+=performance.now()-pausedAt; pausedAt=0; }
      if (!raf) raf=requestAnimationFrame(tick);
    }
    function tick(now) {
      raf=0;
      if (!visible()) { pause(); return; }
      if (now-lastTick>=30) {
        lastTick=now;paint((now-origin)/1000,false);
      }
      resume();
    }
    function reset() {
      pause();next=0;epoch=0;origin=performance.now();lastTick=-100;pausedAt=0;
      paint(0,true);
      resume();
    }
    restMotion={ pause:pause, resume:resume, reset:reset };
    reset();
    return graph;
  }
  function syncRestMotion() { if (restMotion) restMotion.resume(); }
  networkMotion.addEventListener('change',function () { if (restMotion) restMotion.reset(); });
  document.addEventListener('visibilitychange',syncRestMotion);
  window.addEventListener('pageshow',syncRestMotion);
  window.addEventListener('focus',syncRestMotion);
  /* C15 wake-ups: keyboard and dialog/popover state flip a class or the
     hidden attribute; Alerts flips the bell's aria-expanded on both its
     real open and close (the #alp panel itself is appended/removed);
     tick() is the backstop that stops within a frame, these observers
     are what restart the loop when the state clears. */
  new MutationObserver(syncRestMotion).observe(document.body, { attributes:true, attributeFilter:['class'] });
  [['sets','hidden'],['pop','hidden'],['bellbtn','aria-expanded']].forEach(function (pair) {
    var node=document.getElementById(pair[0]);
    if (node) new MutationObserver(syncRestMotion).observe(node, { attributes:true, attributeFilter:[pair[1]] });
  });
  function activateNode(graph, route) {
    if (!graph) return;
    graph.querySelectorAll('[data-route]').forEach(function (branch) {
      branch.classList.toggle('geo-home-hot', branch.getAttribute('data-route') === route);
    });
  }
  function setRestingGraph(entries) {
    var visible = pageEntries(entries, 0);
    var key = visible.map(function (entry) { return entry.route; }).join('|');
    if (key !== dockKey) {
      dockKey = key;
      if (restMotion) restMotion.pause();
      var nextGraph = makeNetwork(visible);
      trigger.replaceChildren(nextGraph);
      dockGraph = nextGraph;
    }
    /* C15: sync even when the graph key is unchanged — sign-out can land
       on the same routes, and the loop must still stop. */
    syncRestMotion();
    activateNode(dockGraph, U.current);
  }
  function drawOpenGraph(entries) {
    var key = entries.map(function (entry) { return entry.route; }).join('|');
    if (key === openKey) { activateNode(openGraph, null); return; }
    openKey = key;
    openGraph = graphGlyph(entries);
    startBadge.replaceChildren(openGraph);
  }
  function liftGraph() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var from = trigger.getBoundingClientRect(), to = startMarker.getBoundingClientRect();
    var dx = (from.left + from.right - to.left - to.right) / 2;
    var dy = (from.top + from.bottom - to.top - to.bottom) / 2;
    startBadge.getAnimations().forEach(function (a) { a.cancel(); });
    startBadge.animate([
      { transform:'translate(' + dx + 'px,' + dy + 'px) scale(.69)', opacity:.35 },
      { transform:'translate(0,0) scale(1)', opacity:1 }
    ], { duration:245, easing:'cubic-bezier(.2,.75,.26,1)' });
  }
  U.home.onTabsLoaded = function (entries) {
    /* A read that lands after sign-out must not repaint the real tabs. */
    if (!U.session.signedIn()) return;
    lastEntries = entries;
    setRestingGraph(lastEntries);
  };
  function updateGraph() { if (lastEntries) setRestingGraph(lastEntries); }
  window.addEventListener('hashchange', function () { requestAnimationFrame(updateGraph); });
  function defaultEntries() { return U.home.shortcutEntries(U.home.decode(null)); }
  /* B09: signed in, never paint the default network while the real tabs are
     still being read. Basic navigation stays usable and onTabsLoaded paints
     the real network only when the actual tabs arrive.
     Signed out, the default shape is the correct one and paints at once.
     B10: the sign-in button's other classes (sync wave, OneDrive warnings)
     only refit the bar; tabs reload solely on a signed-in transition.
     Adding or reordering tabs still arrives through the explicit loads in
     Settings, Home and the dial, which all end in onTabsLoaded above. */
  var signedInShown = U.session.signedIn();
  function loadRealTabs() {
    U.home.load().catch(function () {
      /* Keep basic navigation on a failed read, never a guessed network. */
    });
  }
  if (signedInShown) loadRealTabs();
  else setRestingGraph(defaultEntries());
  new MutationObserver(function () {
    fitBar();
    var on = document.getElementById('signin').classList.contains('on');
    if (on === signedInShown) return;
    signedInShown = on;
    if (on) {
      /* Do not show the signed-out default shape for this account while its
         real tabs load; clearing dockKey forces a fresh graph even when the
         real routes happen to match the default ones. */
      lastEntries = null; dockKey = null; dockGraph = null;
      if (restMotion) restMotion.pause();
      if (fallback) trigger.replaceChildren(fallback); else trigger.replaceChildren();
      loadRealTabs();
    } else {
      lastEntries = null;
      setRestingGraph(defaultEntries());
    }
  }).observe(document.getElementById('signin'), { attributes:true, attributeFilter:['class'] });
  function line(svgNode, x1, y1, x2, y2, cls) {
    return svgNode.appendChild(svg('line', { x1:x1, y1:y1, x2:x2, y2:y2, class:cls }));
  }
  function geometryAngle(i, tabCount, n) {
    return -Math.PI / 2 + (i - (tabCount - 1) / 2) * 2 * Math.PI / n;
  }
  var compactGeo = null;
  function layout() {
    highlight = null; picks = []; prev = next = null;
    var r = trigger.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    var width = Math.min(440, window.innerWidth), mid = width / 2;
    /* Keep every destination reachable when the resting trigger sits at screen right. */
    var left = Math.max(0, Math.min(cx - mid, window.innerWidth - width)), hubX = left + mid;
    var ceiling = document.getElementById('hbar').getBoundingClientRect().bottom;
    var radius = Math.max(50, Math.min(127, mid - 49, (cy - ceiling - 132) / 2));
    var h = radius * 2 + 70, y0 = radius + 26, top = Math.max(ceiling + 23, cy - h - 12);
    var part = pageEntries(allTabs, page);
    var tabCount = part.filter(function (d) { return d.tab; }).length;
    compactGeo = {x:hubX,y:top+y0,r:radius};
    drawOpenGraph(part);
    var face = svg('svg', { viewBox:'0 0 ' + width + ' ' + h, class:'hts-face', 'aria-hidden':'true' });
    dial.style.width = width + 'px'; dial.style.height = h + 'px';
    dial.style.left = left + 'px'; dial.style.top = top + 'px';
    dial.style.setProperty('--hts-card-max', (width < 360 ? 73 : 85) + 'px');
    startMarker.style.left = hubX + 'px'; startMarker.style.top = (top + y0) + 'px';
    dial.replaceChildren(face);
    var polygon = svg('polygon', {class:'hts-geo-perimeter'});
    face.appendChild(polygon);
    var points = [];
    part.forEach(function (entry, i) {
      var route = entry.route;
      var ang = geometryAngle(i, tabCount, part.length), ux = Math.cos(ang), uy = Math.sin(ang);
      var x = mid + radius * ux, y = y0 + radius * uy;
      points.push([x,y]);
      var button = destinationButton(entry);
      button.classList.add('hts-geo-vertex');
      button.style.left = x + 'px'; button.style.top = y + 'px';
      bindDestination(button, route);
      if (route === U.current) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
      dial.appendChild(button);
      picks.push({button:button,route:route,angle:ang,guide:line(face,mid+20*ux,y0+20*uy,x-17*ux,y-17*uy,'hts-compact-guide')});
    });
    polygon.setAttribute('points',points.map(function (p) { return p.join(','); }).join(' '));
    var center = el('button', null, 'hts-geo-center');
    center.type = 'button';
    center.style.left = mid + 'px'; center.style.top = y0 + 'px';
    center.appendChild(el('span','Home','hts-geo-center-label'));
    center.addEventListener('click',function () { openFromDial('home', center); });
    dial.appendChild(center);
    picks.push({button:center,route:'home'});
    var info = el('div', null, 'hts-legend');
    info.append(el('div', 'Home shortcuts', 'hts-legend-title'), el('div', keyboard ? 'Tab to choose, Enter to open' : mouse ? 'Hover or click to open' : 'Slide, then release to open', 'hts-hint'));
    dial.appendChild(info);
    var pages = Math.ceil(allTabs.filter(function (d) { return d.tab; }).length / tabsPerPage);
    if (pages > 1) {
      info.appendChild(el('div', (page+1) + ' / ' + pages + (mouse ? ' · Hover at an arrow for more' : ' · Hold at an arrow for more'), 'hts-page'));
      if (page > 0) prev = pageArrow(-1);
      if (page + 1 < pages) next = pageArrow(1);
    }
  }
  function bindDestination(button, route) {
    button.addEventListener('pointerenter', function (ev) {
      if (!mouse || keyboard || ev.pointerType !== 'mouse' || ev.buttons) return;
      clearTimeout(destinationTimer);
      destinationTimer = setTimeout(function () {
        if (button.isConnected && button.matches(':hover')) openFromDial(route, button);
      }, 250);
    });
    button.addEventListener('pointerleave', function () { clearTimeout(destinationTimer); });
    button.addEventListener('click', function () { openFromDial(route, button); });
  }
  function pageArrow(direction) {
    var edge = el('button', direction < 0 ? '‹' : '›', 'hts-edge ' + (direction < 0 ? 'prev' : 'next'));
    edge.type = 'button';
    edge.setAttribute('aria-label', direction < 0 ? 'Previous tabs' : 'More tabs');
    function turn() { page += direction; layout(); if (keyboard) focusChoice(); }
    if (mouse) {
      edge.addEventListener('pointerenter', function (ev) {
        if (keyboard || ev.pointerType !== 'mouse' || pendingReveal) return;
        clearTimeout(edgeTimer);
        edgeTimer = setTimeout(function () {
          edgeTimer = 0;
          if (mouse && edge.matches(':hover')) turn();
        }, 430);
      });
      edge.addEventListener('pointerleave', function () { clearTimeout(edgeTimer); edgeTimer = 0; });
      edge.addEventListener('click', turn);
    }
    dial.appendChild(edge);
    return edge;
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
    var origin = route === 'graph' && /^#\/(?:p|h|t)\/[\w-]+$/.test(location.hash) ? location.hash.slice(2) : null;
    U.go(route, function () {
      if (token !== pendingReveal) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { finishDial(); return; }
      wash.classList.add('hts-reveal');
      dial.classList.add('hts-reveal');
      startMarker.classList.add('hts-reveal');
      fadeTimer = setTimeout(finishDial, 140);
    }, { graphOrigin: origin });
  }
  function finishDial() {
    pendingReveal = null;
    clearTimeout(fadeTimer);
    clearDial();
    wash.classList.remove('hts-reveal');
    dial.classList.remove('hts-reveal');
    startMarker.classList.remove('hts-reveal');
    dial.inert = false;
  }
  function focusChoice() { if (picks.length) picks[0].button.focus({preventScroll:true}); }
  function showDial(options, byMouse, byKeyboard) {
    if (!U.session.signedIn() || document.body.classList.contains('kbopen')) return;
    mouse = byMouse; keyboard = !!byKeyboard;
    if (!byMouse) arcOpenedAt = Date.now();
    dial.classList.toggle('hts-mouse', mouse);
    allTabs = options; page = 0; pageLock = false; edgeDirection = 0; layout();
    wash.style.top = document.getElementById('hbar').getBoundingClientRect().bottom + 'px';
    wash.hidden = dial.hidden = startMarker.hidden = false;
    if (!releaseDialLayer) releaseDialLayer = U.layers.push(clearDial, {
      isOpen: function () { return !dial.hidden; },
      canDismiss: function () { return !pendingReveal; }
    });
    liftGraph();
    trigger.setAttribute('aria-expanded', 'true');
    if (keyboard) focusChoice();
    syncRestMotion();
  }
  function clearDial() {
    if (pendingReveal) return;
    if (releaseDialLayer) { releaseDialLayer(); releaseDialLayer = null; }
    generation++;
    var restoreFocus = keyboard && (dial.contains(document.activeElement) || document.activeElement === document.body);
    keyboard = false;
    if (pointer !== null && held) blockTouchClick = true;
    clearTimeout(holdTimer); clearTimeout(edgeTimer); clearTimeout(destinationTimer); hoverSequence++;
    edgeTimer = 0; pointer = null; mouse = false; held = false;
    dial.hidden = startMarker.hidden = true;
    wash.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({preventScroll:true});
    syncRestMotion();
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
    activateNode(openGraph, pick && pick.route);
    if (pick && pick.guide) pick.guide.classList.add('hot');
  }
  function inside(node, x, y) {
    if (!node) return false;
    var r = node.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function update(x, y) {
    if (dial.hidden) return;
    var dx = x - origin[0], dy = y - origin[1];
    var fromHub = x - compactGeo.x;
    /* The edge shortcut stays relative to the dial, even when the trigger is beside the edge. */
    var nearPager = Math.abs(fromHub) > dial.offsetWidth * .40 && Math.abs(dx) > 8 && dy >= -24;
    var direction = inside(prev,x,y) || (prev && nearPager && fromHub < 0) ? -1 :
      inside(next,x,y) || (next && nearPager && fromHub > 0) ? 1 : 0;
    if (!direction) pageLock = false;
    if (prev) prev.classList.toggle('hts-edge-hot', direction === -1);
    if (next) next.classList.toggle('hts-edge-hot', direction === 1);
    if (direction !== edgeDirection) {
      clearTimeout(edgeTimer); edgeTimer = 0; edgeDirection = direction;
      if (direction && !pageLock) edgeTimer = setTimeout(function () {
        edgeTimer = 0; pageLock = true; page += direction; layout();
      }, 430);
    }
    var pick = null;
    if (!direction && !pageLock && Math.hypot(dx,dy) >= 18) {
      pick = picks.find(function (p) {
        return inside(p.button,x,y) || inside(p.button.lastElementChild,x,y);
      });
      if (!pick) {
        var vx=x-compactGeo.x, vy=y-compactGeo.y, d=Math.hypot(vx,vy);
        if (d > compactGeo.r*.45 && d < compactGeo.r+30) {
          var angle=Math.atan2(vy,vx), best=Infinity;
          picks.forEach(function (p) {
            if (typeof p.angle!=='number') return;
            var delta=Math.abs(Math.atan2(Math.sin(angle-p.angle),Math.cos(angle-p.angle)));
            if (delta<best) { best=delta; pick=p; }
          });
        }
      }
    }
    paintSelection(pick);
  }
  // Desktop Home opens the dial on mouse entry without a dwell timer.
  wash.addEventListener('click', function () { if (mouse) clearDial(); });
  trigger.addEventListener('pointerenter', async function (ev) {
    if (ev.pointerType !== 'mouse' || ev.buttons || waitForMouseExit || !dial.hidden || !U.session.signedIn()) return;
    var started = generation, hover = ++hoverSequence, options;
    try { options = await U.home.shortcuts(); } catch (_) { return; }
    if (started === generation && hover === hoverSequence && trigger.matches(':hover')) showDial(options, true);
  });
  trigger.addEventListener('keydown', async function (ev) {
    if (ev.key !== 'ArrowUp' || ev.repeat || !U.session.signedIn() || pendingReveal) return;
    ev.preventDefault();
    if (!dial.hidden) clearDial();
    var started = generation, options;
    try { options = await U.home.shortcuts(); } catch (_) { return; }
    if (started === generation && document.activeElement === trigger) showDial(options, true, true);
  });
  dial.addEventListener('keydown', function (ev) {
    if (!keyboard || ev.key !== 'Tab') return;
    var choices = dial.querySelectorAll('button');
    if ((ev.shiftKey && document.activeElement === choices[0]) ||
        (!ev.shiftKey && document.activeElement === choices[choices.length-1])) {
      ev.preventDefault();
      choices[ev.shiftKey ? choices.length-1 : 0].focus({preventScroll:true});
    }
  });
  trigger.addEventListener('pointerleave', function (ev) {
    if (ev.pointerType === 'mouse') hoverSequence++;
  });
  // Closing the overlay can dispatch a new pointerenter under a still cursor.
  // Rearm hover only after the mouse physically moves out of the Home target.
  window.addEventListener('pointermove', function (ev) {
    if (waitForMouseExit && ev.pointerType === 'mouse' && !inside(trigger, ev.clientX, ev.clientY)) waitForMouseExit = false;
  }, { passive:true });
  trigger.addEventListener('click', function (ev) {
    if (ev.pointerType === 'mouse') waitForMouseExit = true;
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
      try { options = await U.home.shortcuts(); } catch (_) { return; }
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
    var tap = !held && inside(trigger, ev.clientX, ev.clientY);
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
})();
