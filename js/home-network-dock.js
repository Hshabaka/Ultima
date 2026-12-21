/* Native Home network and its two-stage radial shortcuts. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dial = el('div', null, 'hts-dial');
  var wash = el('div', null, 'hts-wash');
  var trigger = document.getElementById('homebtn'), fallback = trigger.querySelector('.home-fallback');
  trigger.setAttribute('aria-keyshortcuts', 'ArrowUp');
  trigger.setAttribute('aria-description', 'Press Up Arrow for Home shortcuts.');
  trigger.setAttribute('aria-expanded', 'false');
  dial.id = 'home-tab-dial';
  trigger.setAttribute('aria-controls', dial.id);
  dial.setAttribute('role', 'group');
  dial.setAttribute('aria-label', 'Home shortcuts');
  dial.hidden = wash.hidden = true;
  document.body.append(wash, dial);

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
  fitBar();

  var S = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var s = document.createElementNS(S, tag);
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    return s;
  }
  var dockGraph, dockKey, lastEntries;
  /* The existing Home glyph keeps its exact geometry and first-five-tab limit. */
  function restingEntries(entries) {
    var count = 0;
    return entries.filter(function (d) { return d.route.indexOf('h/') !== 0 || count++ < 5; });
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
    var visible = restingEntries(entries);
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
  U.home.onTabsLoaded = function (entries) {
    /* A read that lands after sign-out must not repaint the real tabs. */
    if (!U.session.signedIn()) return;
    lastEntries = entries;
    setRestingGraph(entries);
    if (!dial.hidden && !pendingReveal && tabKey(entries) !== tabKey(menuEntries)) {
      menuEntries = entries;
      page = Math.min(page, lastPage());
      renderOverlay();
      if (keyboard) focusChoice();
    }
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
      clearDial();
      setRestingGraph(defaultEntries());
    }
  }).observe(document.getElementById('signin'), { attributes:true, attributeFilter:['class'] });
  function geometryAngle(i, tabCount, n) {
    return -Math.PI / 2 + (i - (tabCount - 1) / 2) * 2 * Math.PI / n;
  }

  var menuEntries = [], mode = '', page = 0, keyboard = false, mouse = false;
  var generation = 0, hoverSequence = 0, releaseLayer = null, pendingReveal = null, fadeTimer = 0;
  var pointer = null, held = false, origin, finger, blockTouchClick = false, waitForMouseExit = false;
  var holdTimer = 0, hoverTimer = 0, branchTimer = 0, arcOpenedAt = 0;
  var picks = [], highlight = null, anchor, hubTapAt = 0;
  var shortcutSpecs = [
    { route:'search', name:'Search', hint:'Find anything', tone:'blue', slot:2, label:'above', ray:[-27,-11,-48,-32,-76,-102] },
    { route:'tabs', name:'Tabs', hint:'Open tabs', tone:'sky', slot:4, label:'above', ray:[-20,-12,-12,-44,0,-104] },
    { route:'tasks', name:'Tasks', hint:'To-dos', tone:'teal', slot:1, label:'above', ray:[-30,-8,-65,-19,-104,-75] },
    { route:'graph', name:'Graph', hint:'Connections', tone:'violet', slot:0, ray:[-31,-7,-74,9,-115,-24] },
    { route:'tags', name:'Tags', tone:'indigo', slot:3, label:'above', ray:[-23,-11,-38,-32,-39,-105] }
  ];
  var tabsSpec = shortcutSpecs[1];
  var tabTones = ['indigo','teal','violet','sky','teal','violet','indigo'];
  function tabs() { return menuEntries.filter(function (entry) { return entry.route.indexOf('h/') === 0; }); }
  function lastPage() { return Math.max(0, Math.ceil(tabs().length / anchor.perPage) - 1); }
  function tabKey(entries) {
    return JSON.stringify(entries.filter(function (d) { return d.route.indexOf('h/') === 0; }).map(function (d) {
      return [d.route, d.name, d.tab.icon, d.tab.tint];
    }));
  }
  function locationFor(spec) {
    return {x:anchor.x + spec.x * anchor.mainX, y:anchor.y + spec.y * anchor.fitY};
  }
  /* The placement guide is an invisible rising arc, not another line.
     Sample screen-space length so the five centers stay equally spread. */
  function shortcutArc() {
    var samples = [], total = 0, previous;
    for (var i=0;i<=72;i++) {
      var t = (12+70*i/72)*Math.PI/180;
      var point = locationFor({x:23-236*Math.cos(t),y:6-180*Math.sin(t)});
      if (previous) total += Math.hypot(point.x-previous.x,point.y-previous.y);
      samples.push({point:point,distance:total}); previous = point;
    }
    return [0,1,2,3,4].map(function (slot) {
      if (slot===0 || slot===4) return samples[slot===0 ? 0 : samples.length-1].point;
      var target = total*slot/4;
      var j = samples.findIndex(function (s) { return s.distance>=target; });
      var left = samples[j-1], right = samples[j];
      var k = (target-left.distance)/(right.distance-left.distance);
      return {x:left.point.x+(right.point.x-left.point.x)*k,y:left.point.y+(right.point.y-left.point.y)*k};
    });
  }
  function filament(face, from, to, tone, bend) {
    var g = face.appendChild(svg('g', {class:'hts-filament', 'data-tone':tone}));
    var dx = to.x - from.x, dy = to.y - from.y;
    var length = Math.hypot(dx, dy) || 1, nx = -dy / length, ny = dx / length;
    function shape(shift) {
      if (Array.isArray(bend)) {
        var a = bend;
        return 'M' + (anchor.x+a[0]*anchor.mainX) + ' ' + (anchor.y+a[1]*anchor.fitY) + 'C' +
          (anchor.x+a[2]*anchor.mainX+shift) + ' ' + (anchor.y+a[3]*anchor.fitY) + ' ' +
          (anchor.x+a[4]*anchor.mainX+shift) + ' ' + (anchor.y+a[5]*anchor.fitY) + ' ' + to.x + ' ' + to.y;
      }
      if (bend === 'fan') return 'M' + from.x + ' ' + from.y + 'C' + (from.x+dx*.40) + ' ' + (from.y+dy*.06+shift*.42) + ' ' + (to.x-dx*.19) + ' ' + (to.y-dy*.07+shift) + ' ' + to.x + ' ' + to.y;
      var c1x = from.x + dx * .17 + nx * (bend + shift), c1y = from.y + dy * .53 + ny * (bend + shift);
      var c2x = from.x + dx * .76 - nx * (bend * .48 + shift), c2y = from.y + dy * .65 - ny * (bend * .48 + shift);
      return 'M' + from.x + ' ' + from.y + 'C' + c1x + ' ' + c1y + ' ' + c2x + ' ' + c2y + ' ' + to.x + ' ' + to.y;
    }
    g.appendChild(svg('path', {class:'hts-filament-halo',d:shape(0)}));
    [-7,0,6].forEach(function (shift) { g.appendChild(svg('path', {
      class:shift ? 'hts-filament-thread' : 'hts-filament-core', d:shape(shift)
    })); });
    if (length > 52) [0.34,0.56,0.72,0.82].forEach(function (t, i) {
      var center = g.querySelector('.hts-filament-core');
      var dot = center.getPointAtLength(center.getTotalLength() * t);
      g.appendChild(svg('circle', {class:'hts-spark',cx:dot.x + nx * (i % 2 ? 5 : -4),cy:dot.y + ny * (i % 2 ? 5 : -4),r:i % 2 ? .72 : 1}));
    });
    return g;
  }
  function iconFor(spec) {
    if (spec.route === 'tabs') {
      var mark = svg('svg', {viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.65,'aria-hidden':'true'});
      [4,13].forEach(function (x) { mark.appendChild(svg('rect', {x:x,y:5,width:7,height:14,rx:1.7})); });
      return mark;
    }
    var entry = menuEntries.find(function (d) { return d.route === spec.route; });
    return U.home.shortcutIcon(entry);
  }
  function bindTap(button, action) {
    button.addEventListener('click', action);
    /* Android can omit the synthetic click on the first tap after a captured drag. */
    button.addEventListener('pointerup', function (ev) {
      if (ev.pointerType === 'mouse' || !ev.isPrimary || ev.button !== 0) return;
      if (inside(button,ev.clientX,ev.clientY) ||
          (button.lastElementChild && inside(button.lastElementChild,ev.clientX,ev.clientY))) action();
    });
  }
  function node(spec, point, strand, kind) {
    var b = el('button', null, 'hts-node ' + kind);
    b.type = 'button';
    b.setAttribute('aria-label', spec.name);
    if (spec.route === U.current) b.setAttribute('aria-current', 'page');
    if (spec.route === 'tabs') b.setAttribute('aria-expanded', String(mode === 'tabs'));
    b.dataset.route = spec.route;
    b.dataset.tone = spec.tone;
    if (spec.label) b.classList.add('hts-label-' + spec.label);
    if (spec.route === 'tabs' && mode === 'tabs') b.setAttribute('aria-description', 'Press to return to Home shortcuts.');
    b.style.left = point.x + 'px'; b.style.top = point.y + 'px';
    var icon = el('span', null, 'hts-tool-icon');
    if (kind === 'hts-more') icon.textContent = spec.route === 'next' ? '›' : '‹';
    else icon.appendChild(iconFor(spec));
    var label = el('span', null, 'hts-node-label');
    label.appendChild(el('bdi', spec.name));
    if (spec.hint) label.appendChild(el('small', spec.hint));
    b.append(icon, label);
    dial.appendChild(b);
    var pick = {button:b,route:spec.route,strand:strand,x:point.x,y:point.y};
    picks.push(pick);
    if (spec.route === 'tabs') {
      var selectHub = function () {
        if (!b.isConnected || pendingReveal) return;
        if (mode === 'tabs') { mode = 'shortcuts'; renderOverlay(); if (keyboard) focusChoice(); }
        else choose(pick);
      };
      b.addEventListener('click', function (ev) {
        if (ev.pointerType === 'touch' && Date.now()-hubTapAt<360) return;
        selectHub();
      });
      b.addEventListener('pointerup', function (ev) {
        if (ev.pointerType === 'mouse' || !ev.isPrimary || ev.button !== 0 ||
            (!inside(b,ev.clientX,ev.clientY) && !inside(label,ev.clientX,ev.clientY))) return;
        hubTapAt = Date.now(); selectHub();
      });
    } else bindTap(b, function () { choose(pick); });
    b.addEventListener('pointerenter', function (ev) {
      if (!mouse || keyboard || ev.pointerType !== 'mouse' || ev.buttons || pendingReveal) return;
      clearTimeout(hoverTimer);
      var delay = spec.route === 'tabs' ? 125 : kind === 'hts-more' ? 430 : 250;
      /* Once open, passing through the Tabs hub never collapses its children. */
      if (spec.route === 'tabs' && mode === 'tabs') return;
      hoverTimer = setTimeout(function () {
        if (b.isConnected && b.matches(':hover')) choose(pick);
      }, delay);
    });
    b.addEventListener('pointerleave', function () { clearTimeout(hoverTimer); });
  }
  /* The flow curves point at each destination, but end outside its ring.
     A single mask also keeps neighboring paths and highlights out of labels. */
  function clearNodeSpace(face, lines) {
    var bounds = face.getBoundingClientRect();
    var defs = face.insertBefore(svg('defs', {}), lines);
    var mask = defs.appendChild(svg('mask', {id:'hts-line-space',maskUnits:'userSpaceOnUse',
      x:0,y:0,width:bounds.width,height:bounds.height}));
    mask.appendChild(svg('rect', {x:0,y:0,width:bounds.width,height:bounds.height,fill:'white'}));
    picks.forEach(function (pick) {
      var icon = pick.button.firstElementChild.getBoundingClientRect();
      var label = pick.button.lastElementChild.getBoundingClientRect();
      mask.appendChild(svg('circle', {cx:pick.x,cy:pick.y,r:icon.width / 2 + 8,fill:'black'}));
      mask.appendChild(svg('rect', {x:label.left-bounds.left-4,y:label.top-bounds.top-3,
        width:label.width+8,height:label.height+6,rx:4,fill:'black'}));
    });
    lines.setAttribute('mask','url(#hts-line-space)');
  }
  function renderOverlay() {
    clearTimeout(hoverTimer);
    clearTimeout(branchTimer);
    highlight = null; picks = [];
    var r = trigger.getBoundingClientRect();
    var x = (r.left+r.right)/2, y = (r.top+r.bottom)/2;
    var ceiling = document.getElementById('hbar').getBoundingClientRect().bottom;
    var fanSpace = y-ceiling-30;
    anchor = {x:x,y:y,mainX:Math.max(.58,Math.min(1,(x-49)/209)),
      fitX:Math.max(.50,Math.min(1,(x-125)/182)),fitY:Math.max(.62,Math.min(1,(y-ceiling-53)/204)),
      perPage:Math.max(1,Math.min(7,1+Math.floor((fanSpace-103)/42)))};
    var base = {x:r.left-5,y:y-8};
    var face = svg('svg', {class:'hts-face','aria-hidden':'true'});
    var lines = face.appendChild(svg('g', {class:'hts-lines'}));
    dial.replaceChildren(face);
    if (mode === 'shortcuts') {
      var arc = shortcutArc();
      shortcutSpecs.forEach(function (spec) {
        var point = arc[spec.slot];
        node(spec, point, filament(lines, base, point, spec.tone, spec.ray), 'hts-tool');
      });
    } else {
      var hub = locationFor({x:-40,y:-72});
      var junction = {x:hub.x-31,y:hub.y-5};
      filament(lines, base, junction, 'sky', -12);
      node(Object.assign({},tabsSpec,{label:'above'}), hub, filament(lines, junction, hub, 'sky', 0), 'hts-tool');
      var entries = tabs().slice(page * anchor.perPage, (page + 1) * anchor.perPage);
      // Keep both the hub and the low end of the fan fixed as the list grows.
      entries.forEach(function (d, i) {
        var theta = (entries.length === 1 ? .36 : i/(entries.length-1)) * Math.PI/2;
        var spec = {route:d.route,name:d.name,tone:tabTones[i],label:'left'};
        var point = {x:x-(86+96*Math.sin(theta))*anchor.fitX, y:y-103-(entries.length-1-i)*42};
        node(spec, point, filament(lines, junction, point, spec.tone, 'fan'), 'hts-choice');
      });
      face.appendChild(svg('circle', {class:'hts-junction',cx:junction.x,cy:junction.y,r:3}));
      if (page > 0) node({route:'prev',name:'Previous tabs',tone:'sky'}, locationFor({x:-167,y:-20}), null, 'hts-more');
      if (page < lastPage()) node({route:'next',name:'More tabs',tone:'sky'}, locationFor({x:-104,y:-18}), null, 'hts-more');
    }
    clearNodeSpace(face, lines);
  }
  function available() {
    return U.session.signedIn() && !document.body.classList.contains('kbopen') &&
      document.getElementById('sets').hidden && document.getElementById('pop').hidden && !document.getElementById('alp');
  }
  function focusChoice() {
    var index = mode === 'tabs' && picks.length > 1 ? 1 : 0;
    if (picks[index]) picks[index].button.focus({preventScroll:true});
  }
  function showDial(entries, byMouse, byKeyboard) {
    if (!available()) return;
    menuEntries = entries;
    mouse = byMouse; keyboard = !!byKeyboard; page = 0; mode = 'shortcuts';
    if (!byMouse) arcOpenedAt = Date.now();
    wash.style.top = document.getElementById('hbar').getBoundingClientRect().bottom + 'px';
    wash.hidden = dial.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    renderOverlay();
    releaseLayer = U.layers.push(clearDial, {
      isOpen: function () { return !dial.hidden; },
      canDismiss: function () { return !pendingReveal; }
    });
    if (keyboard) focusChoice();
    syncRestMotion();
  }
  function clearDial() {
    if (pendingReveal) return;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    generation++; hoverSequence++;
    var restoreFocus = keyboard && (dial.contains(document.activeElement) || document.activeElement === document.body);
    if (held) blockTouchClick = true;
    clearTimeout(holdTimer); clearTimeout(hoverTimer); clearTimeout(branchTimer);
    pointer = null; held = false; mouse = keyboard = false;
    mode = ''; picks = []; highlight = null;
    dial.hidden = wash.hidden = true;
    dial.replaceChildren();
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({preventScroll:true});
    syncRestMotion();
  }
  function finishDial() {
    pendingReveal = null;
    clearTimeout(fadeTimer);
    clearDial();
    dial.inert = false;
    wash.classList.remove('hts-reveal');
    dial.classList.remove('hts-reveal');
  }
  function openFromDial(route, choice) {
    if (dial.hidden || pendingReveal) return;
    var token = {};
    pendingReveal = token;
    pointer = null;
    clearTimeout(hoverTimer); clearTimeout(branchTimer);
    dial.inert = true;
    if (choice) choice.classList.add('hts-chosen');
    var graphOrigin = route === 'graph' && /^#\/(?:p|h|t)\/[\w-]+$/.test(location.hash) ? location.hash.slice(2) : null;
    U.go(route, function () {
      if (token !== pendingReveal) return;
      if (networkMotion.matches) { finishDial(); return; }
      wash.classList.add('hts-reveal');
      dial.classList.add('hts-reveal');
      fadeTimer = setTimeout(finishDial, 140);
    }, { graphOrigin:graphOrigin });
  }
  function choose(pick) {
    if (pendingReveal || dial.hidden) return;
    var route = pick.route;
    if (route === 'tabs' || route === 'prev' || route === 'next') {
      if (route === 'tabs') {
        if (mode === 'tabs') return;
        mode = 'tabs'; page = 0;
      } else page = Math.max(0, Math.min(lastPage(), page + (route === 'next' ? 1 : -1)));
      renderOverlay();
      if (keyboard) focusChoice();
    } else openFromDial(route, pick.button);
  }
  function inside(node, x, y) {
    var r = node.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  /* The actual target, its label, and a small inward corridor all work while dragging. */
  function touchPick(x, y) {
    if (dial.hidden || Math.hypot(x-origin.x,y-origin.y) < 18 || inside(trigger,x,y)) return null;
    var best = 34, closest = null;
    picks.forEach(function (p) {
      var dist = Math.hypot(x-p.x,y-p.y);
      if (inside(p.button,x,y) || (p.button.lastElementChild && inside(p.button.lastElementChild,x,y))) dist *= .4;
      if (dist < best) { best = dist; closest = p; }
    });
    if (closest) return closest;
    /* A thumb can release short of a bubble by sliding towards it from Home. */
    best = 1;
    picks.forEach(function (p) {
      if (!p.strand) return;
      var dx = p.x-anchor.x, dy = p.y-anchor.y, length = Math.hypot(dx,dy);
      var px = x-anchor.x, py = y-anchor.y;
      var along = (px*dx+py*dy)/(length*length), offset = Math.abs(px*dy-py*dx)/length;
      if (along < .53 || along > 1 || offset > 16) return;
      var score = offset/32 + (1-along)*.75;
      if (score < best) { best = score; closest = p; }
    });
    return closest;
  }
  function paintPick(pick) {
    if (pick === highlight) return;
    clearTimeout(branchTimer);
    if (highlight) {
      highlight.button.classList.remove('hot');
      if (highlight.strand) highlight.strand.classList.remove('hot');
    }
    highlight = pick;
    if (!pick) return;
    pick.button.classList.add('hot');
    if (pick.strand) pick.strand.classList.add('hot');
    if (!mouse && Date.now() - arcOpenedAt > 150) buzz(3);
    if (mode === 'shortcuts' && pick.route === 'tabs') branchTimer = setTimeout(function () {
      if (pointer !== null && highlight === pick) choose(pick);
    }, 145);
  }
  wash.addEventListener('click', clearDial);
  document.getElementById('hbar').addEventListener('pointerdown', clearDial);
  trigger.addEventListener('pointerenter', async function (ev) {
    if (ev.pointerType !== 'mouse' || ev.buttons || waitForMouseExit || !dial.hidden || !available()) return;
    var started = generation, hover = ++hoverSequence, entries;
    try { entries = await U.home.shortcuts(); } catch (_) { return; }
    if (started === generation && hover === hoverSequence && trigger.matches(':hover') && dial.hidden) showDial(entries, true);
  });
  trigger.addEventListener('pointerleave', function (ev) { if (ev.pointerType === 'mouse') hoverSequence++; });
  window.addEventListener('pointermove', function (ev) {
    if (waitForMouseExit && ev.pointerType === 'mouse' && !inside(trigger,ev.clientX,ev.clientY)) waitForMouseExit = false;
  }, {passive:true});
  trigger.addEventListener('keydown', async function (ev) {
    if (ev.key !== 'ArrowUp' || ev.repeat || !available() || pendingReveal) return;
    ev.preventDefault();
    if (!dial.hidden) clearDial();
    var started = generation, entries;
    try { entries = await U.home.shortcuts(); } catch (_) { return; }
    if (started === generation && document.activeElement === trigger) showDial(entries, false, true);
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
  trigger.addEventListener('click', function (ev) {
    if (ev.pointerType === 'mouse') waitForMouseExit = true;
    if (blockTouchClick && ev.detail > 0) {
      blockTouchClick = false;
      ev.preventDefault(); ev.stopImmediatePropagation();
      return;
    }
    if (pendingReveal) finishDial();
    else if (!dial.hidden) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      openFromDial('home');
      return;
    } else clearDial();
    /* A plain click still uses the existing listener for Home. */
  }, true);
  trigger.addEventListener('contextmenu', function (ev) {
    if (pointer !== null || blockTouchClick) ev.preventDefault();
  });
  trigger.addEventListener('pointerdown', function (ev) {
    if (ev.pointerType === 'mouse') { blockTouchClick = false; return; }
    if (ev.button !== 0 || pointer !== null || pendingReveal) return;
    blockTouchClick = false;
    clearDial();
    if (!available()) return;
    var id = ev.pointerId, started = generation;
    trigger.setPointerCapture(id);
    pointer = id; origin = finger = {x:ev.clientX,y:ev.clientY};
    holdTimer = setTimeout(async function () {
      held = true;
      buzz(6);
      var options;
      try { options = await U.home.shortcuts(); } catch (_) { return; }
      if (pointer !== id || started !== generation) return;
      showDial(options, false);
      paintPick(touchPick(finger.x,finger.y));
    }, 290);
  });
  trigger.addEventListener('pointermove', function (ev) {
    if (ev.pointerId !== pointer) return;
    if (!held && Math.hypot(ev.clientX-origin.x,ev.clientY-origin.y) > 16) {
      blockTouchClick = true;
      clearDial();
      return;
    }
    finger = {x:ev.clientX,y:ev.clientY};
    paintPick(touchPick(finger.x,finger.y));
  });
  trigger.addEventListener('pointerup', function (ev) {
    if (ev.pointerId !== pointer) return;
    var chosen = touchPick(ev.clientX,ev.clientY);
    var tap = !held && inside(trigger,ev.clientX,ev.clientY);
    var onHub = mode === 'tabs' && picks.length && inside(picks[0].button,ev.clientX,ev.clientY);
    blockTouchClick = held || tap;
    pointer = null;
    clearTimeout(holdTimer); clearTimeout(branchTimer);
    held = false;
    if (chosen) { buzz(5); choose(chosen); }
    else if (!onHub) {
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
