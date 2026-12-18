/* Global Home tab switcher; restores the real tab order on every open. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var trigger = document.getElementById('homebtn');
  U.compactDock = matchMedia('(max-width:620px) and (pointer:coarse)');
  var shortcuts = ['tags', 'graph', 'search'].map(function (route) {
    var source = document.getElementById(route + 'btn'), name = source.getAttribute('aria-label');
    var choice = el('div', null, 'hts-tool');
    var icon = el('span', null, 'hts-tool-icon');
    icon.appendChild(source.querySelector('svg').cloneNode(true));
    choice.append(icon, el('span', name));
    return { button:choice, route:route };
  });
  var marker = el('div', null, 'hts-origin');
  var house = trigger.querySelector('svg');
  marker.setAttribute('aria-hidden', 'true');
  var startMarker = el('div', null, 'hts-start');
  startMarker.setAttribute('aria-hidden', 'true');
  var startBadge = startMarker.appendChild(el('span', null, 'hts-start-dot'));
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
  var dockGraph, dockKey, openGraph, openKey, lastEntries;
  var restingPages = 5;
  function graphGlyph(entries) {
    var routes = entries.map(function (entry) { return entry.route; });
    var all = geometryRoutes(routes);
    var n = all.length;
    var icon = svg('svg', { viewBox:'0 0 32 32', class:'geo-home', 'aria-hidden':'true', 'data-corners':n });
    var lattice = svg('g', { class:'geo-home-lattice' });
    var points = [];
    for (var j = 0; j < n; j++) {
      var angle = geometryAngle(j, routes.length, n);
      points.push([16 + 12.4 * Math.cos(angle), 16 + 12.4 * Math.sin(angle)]);
    }
    lattice.appendChild(svg('polygon', { points:points.map(function (p) { return p.join(','); }).join(' '), class:'geo-home-edge' }));
    points.forEach(function (p, i) {
      var branch = svg('g', { 'data-route':all[i] });
      line(branch, 16, 16, p[0], p[1], 'geo-home-spoke');
      branch.appendChild(svg('circle', { cx:p[0], cy:p[1], r:1.62, class:'geo-home-node' }));
      lattice.appendChild(branch);
    });
    icon.appendChild(lattice);
    icon.appendChild(svg('circle', { cx:16, cy:16, r:3.08, class:'geo-home-core' }));
    return icon;
  }
  var networkMotion = matchMedia('(prefers-reduced-motion: reduce)'), refreshNetwork = null;
  function makeNetwork(entries) {
    var tabRoutes = entries.map(function (entry) { return entry.route; });
    var routes = geometryRoutes(tabRoutes), count = routes.length;
    var graph = svg('svg', {viewBox:'0 0 32 32',class:'geo-home geo-network','aria-hidden':'true','data-corners':count});
    var lines = graph.appendChild(svg('g', {class:'geo-network-edges'}));
    var nodes = graph.appendChild(svg('g', {class:'geo-network-nodes'}));
    var markerLayer = nodes.appendChild(svg('g', {class:'geo-network-front'}));
    var points = routes.concat('home').map(function (route, i) {
      var branch = markerLayer.appendChild(svg('g', {'data-route':route}));
      return {i:i, branch:branch, node:branch.appendChild(svg('circle', {class:'geo-network-node'})),
        angle:geometryAngle(i,tabRoutes.length,count), isHome:i===count};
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
    var raf=0;
    function tick(now) {
      raf=0;
      if (!graph.isConnected || networkMotion.matches) return;
      if (now-lastTick>=30 && trigger.getAttribute('aria-expanded')!=='true' && !document.body.classList.contains('kbopen')) {
        lastTick=now;paint((now-origin)/1000,false);
      }
      raf=requestAnimationFrame(tick);
    }
    refreshNetwork=function () {
      next=0;epoch=0;origin=performance.now();lastTick=-100;
      cancelAnimationFrame(raf);
      paint(0,true);
      if (!networkMotion.matches) raf=requestAnimationFrame(tick);
    };
    refreshNetwork();
    return graph;
  }
  networkMotion.addEventListener('change',function () { if (refreshNetwork) refreshNetwork(); });
  function activateNode(graph, route) {
    if (!graph) return;
    graph.querySelectorAll('[data-route]').forEach(function (branch) {
      branch.classList.toggle('geo-home-hot', branch.getAttribute('data-route') === route);
    });
  }
  function setRestingGraph(entries) {
    var visible = entries.slice(0, restingPages);
    var key = visible.map(function (entry) { return entry.route; }).join('|');
    if (key !== dockKey) {
      dockKey = key;
      var nextGraph = makeNetwork(visible);
      (dockGraph || house).replaceWith(nextGraph);
      dockGraph = nextGraph;
      marker.replaceChildren(graphGlyph(visible));
    }
    activateNode(dockGraph, U.current);
    activateNode(marker.firstChild, U.current);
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
  U.home.onTabsLoaded = function (tabs) {
    lastEntries = U.home.destinations(tabs);
    setRestingGraph(lastEntries);
  };
  function updateGraph() { if (lastEntries) setRestingGraph(lastEntries); }
  window.addEventListener('hashchange', function () { requestAnimationFrame(updateGraph); });
  setRestingGraph([{ route:'h/nd' }, { route:'tasks' }]);
  if (U.session.signedIn()) U.home.load().catch(function () {});
  new MutationObserver(function () {
    if (U.session.signedIn()) U.home.load().catch(function () {});
  }).observe(document.getElementById('signin'), { attributes:true, attributeFilter:['class'] });
  function line(svgNode, x1, y1, x2, y2, cls) {
    return svgNode.appendChild(svg('line', { x1:x1, y1:y1, x2:x2, y2:y2, class:cls }));
  }
  function geometryRoutes(tabRoutes) { return tabRoutes.concat(['search', 'graph', 'tags']); }
  function geometryAngle(i, tabCount, n) {
    return -Math.PI / 2 + (i - (tabCount - 1) / 2) * 2 * Math.PI / n;
  }
  var compactGeo = null;
  function layoutCompact() {
    var r = trigger.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    var width = Math.min(440, window.innerWidth), mid = width / 2;
    var ceiling = document.getElementById('hbar').getBoundingClientRect().bottom;
    var radius = Math.max(50, Math.min(127, mid - 49, (cy - ceiling - 132) / 2));
    var h = radius * 2 + 70, y0 = radius + 26, top = Math.max(ceiling + 23, cy - h - 12);
    var part = allTabs.slice(page * restingPages, (page + 1) * restingPages);
    var routes = geometryRoutes(part.map(function (entry) { return entry.route; }));
    compactGeo = {x:cx,y:top+y0,r:radius};
    drawOpenGraph(part);
    var face = svg('svg', { viewBox:'0 0 ' + width + ' ' + h, class:'hts-face', 'aria-hidden':'true' });
    dial.style.width = width + 'px'; dial.style.height = h + 'px';
    dial.style.left = (cx - mid) + 'px'; dial.style.top = top + 'px';
    dial.style.setProperty('--hts-card-max', (width < 360 ? 73 : 85) + 'px');
    startMarker.style.left = cx + 'px'; startMarker.style.top = (top + y0) + 'px';
    dial.replaceChildren(face);
    var polygon = svg('polygon', {class:'hts-geo-perimeter'});
    face.appendChild(polygon);
    var points = [];
    routes.forEach(function (route, i) {
      var ang = geometryAngle(i, part.length, routes.length), ux = Math.cos(ang), uy = Math.sin(ang);
      var x = mid + radius * ux, y = y0 + radius * uy;
      points.push([x,y]);
      var entry = part[i], button = entry ? destinationButton(entry) :
        shortcuts.find(function (tool) { return tool.route === route; }).button;
      if (entry) {
        var tabIcon = button.firstChild;
        var iconWell = el('span', null, 'hts-tool-icon');
        button.prepend(iconWell);
        iconWell.appendChild(tabIcon);
      }
      button.classList.add('hts-geo-vertex');
      button.style.left = x + 'px'; button.style.top = y + 'px';
      if (button.tagName === 'BUTTON' && !button.dataset.usesGeoClick) {
        button.dataset.usesGeoClick = 'true';
        button.addEventListener('click',function () { openFromDial(route, button); });
      }
      button.classList.toggle('current',route === U.current);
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
    info.append(el('div', 'Home shortcuts', 'hts-legend-title'), el('div', 'Slide, then release to open', 'hts-hint'));
    dial.appendChild(info);
    var pages = Math.ceil(allTabs.length / restingPages);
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
    if (compact) liftGraph();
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
    if (distance < (highlight ? homeRadius : homeRadius + 6) || dy > Math.max(7, Math.abs(dx) * .7)) return null;
    var angle = Math.atan2(Math.max(0, -dy), dx);
    var best = picks.reduce(function (selected, pick) {
      return !selected || Math.abs(pick.angle - angle) < Math.abs(selected.angle - angle) ? pick : selected;
    }, null);
    // Hold the current sector through tiny changes near a boundary.
    if (best && highlight && typeof highlight.angle === 'number' && Math.abs(highlight.angle - angle) < Math.abs(best.angle - angle) + .09) return highlight;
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
      activateNode(openGraph, pick && pick.route);
      if (pick && pick.guide) pick.guide.classList.add('hot');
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
    var pick = null;
    if (!direction && !pageLock) {
      if (compact && Math.hypot(dx,dy) >= 18) {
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
      } else if (!compact) pick=directionalPick(dx,dy);
    }
    paintSelection(pick);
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
