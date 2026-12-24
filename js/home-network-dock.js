/* Main navigation: unchanged animated Home glyph, four shortcuts and a Tabs branch. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dock = document.getElementById('bbar'), trigger = document.getElementById('homebtn');
  var fallback = trigger.querySelector('.home-fallback');
  var tabButton = document.getElementById('tabsbtn');
  var tabsControl = document.getElementById('tabs-control'), edge = document.getElementById('tabs-edge');
  var left = dock.querySelector('.dock-start'), right = dock.querySelector('.dock-end');
  var branch = document.getElementById('dock-tabs');
  var dockItems = new Map(Array.from(dock.querySelectorAll('[data-dock-route]')).map(function (b) {
    return [b.dataset.dockRoute, b];
  }));
  var currentTabs = [], releaseBranch;

  var S = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var s = document.createElementNS(S, tag);
    Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    return s;
  }
  var dockGraph, dockKey, lastEntries;
  function geometryAngle(i, tabCount, n) {
    return -Math.PI / 2 + (i - (tabCount - 1) / 2) * 2 * Math.PI / n;
  }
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
       opened from the bell) over it.
       Every other state cancels the frame instead of spinning rAF doing
       nothing; the observers below wake it again when the state clears.
       Pausing freezes the phase (origin shifts by the paused span on
       resume) so motion continues smoothly instead of jumping ahead.
       The static first paint and reduced-motion stillness are unchanged. */
    var raf=0, pausedAt=0;
    function visible() { return graph.isConnected && dockMotionVisible(); }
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
        var phase = (now-origin)/1000;
        lastTick=now;paint(phase,false);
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
  function dockMotionVisible() {
    var sets=document.getElementById('sets'), pop=document.getElementById('pop'), bell=document.getElementById('bellbtn');
    return !networkMotion.matches && !document.hidden && (!document.hasFocus || document.hasFocus()) &&
      U.session.signedIn() && !dock.hidden && !dock.inert && !document.body.classList.contains('kbopen') && !(sets && !sets.hidden) && !(pop && !pop.hidden) &&
      !document.getElementById('alp') && !(bell && bell.getAttribute('aria-expanded')==='true');
  }
  function syncRestMotion() { if (restMotion) restMotion.resume(); }
  networkMotion.addEventListener('change',function () {
    if (restMotion) restMotion.reset();
  });
  if (window.ResizeObserver) new ResizeObserver(function () {
    if (!tabButton.getClientRects().length) { ++branchRequest; closeBranch(false); }
  }).observe(tabButton);
  document.addEventListener('visibilitychange',syncRestMotion);
  window.addEventListener('pageshow',syncRestMotion);
  window.addEventListener('focus',syncRestMotion);
  /* C15 wake-ups: keyboard and dialog/popover state flip a class or the
     hidden attribute; Alerts flips the bell's aria-expanded on both its
     real open and close (the #alp panel itself is appended/removed);
     tick() is the backstop that stops within a frame, these observers
     are what restart the loop when the state clears. */
  new MutationObserver(syncRestMotion).observe(document.body, { attributes:true, attributeFilter:['class'] });
  new MutationObserver(syncRestMotion).observe(dock, { attributes:true, attributeFilter:['hidden','inert'] });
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
      trigger.firstElementChild.replaceWith(nextGraph);
      dockGraph = nextGraph;
    }
    /* C15: sync even when the graph key is unchanged — sign-out can land
       on the same routes, and the loop must still stop. */
    syncRestMotion();
    activateNode(dockGraph, U.current);
  }
  function showCurrent() {
    if (lastEntries) setRestingGraph(lastEntries);
    var route = U.current || 'home', tasks = dockItems.get('tasks');
    tasks.classList.toggle('cur', route === 'tasks');
    if (route === 'tasks') tasks.setAttribute('aria-current', 'page'); else tasks.removeAttribute('aria-current');
    if (route.indexOf('h/') === 0) tabButton.setAttribute('aria-current', 'page'); else tabButton.removeAttribute('aria-current');
  }
  var page = document.getElementById('view');
  function closeBranch(restore) {
    if (branch.hidden) return;
    branch.hidden = true;
    page.style.removeProperty('--tabs-graph-reserve');
    tabButton.setAttribute('aria-expanded', 'false');
    if (releaseBranch) { releaseBranch(); releaseBranch = null; }
    if (restore) tabButton.focus({preventScroll:true});
  }
  function renderBranch() {
    var focused = branch.contains(document.activeElement) && document.activeElement.dataset.route;
    var scrollTop = branch.scrollTop;
    var row = el('div', null, 'dock-tab-row');
    var buttons = currentTabs.map(function (t) {
      var route = 'h/' + t.id, b = el('button', null, 'dock-tab');
      b.type = 'button'; b.dataset.route = route;
      if (U.current === route) b.setAttribute('aria-current', 'page');
      b.appendChild(el('bdi', t.name));
      b.onclick = function () { closeBranch(false); U.go(route); };
      return b;
    });
    row.append.apply(row, buttons);
    branch.replaceChildren(row);
    // Measure real labels after fonts and page zoom, then wrap at the earlier of width or six.
    var width = row.getBoundingClientRect().width;
    var sizes = buttons.map(function (b) { return b.getBoundingClientRect().width; });
    var total = 0, n = 0;
    buttons.forEach(function (button, i) {
      if (n && (n === 6 || total + sizes[i] > width + 0.1)) {
        row = el('div', null, 'dock-tab-row');
        branch.appendChild(row);
        total = 0; n = 0;
      }
      row.appendChild(button);
      total += sizes[i]; n++;
    });
    branch.scrollTop = scrollTop;
    if (focused) {
      var next = buttons.find(function (b) { return b.dataset.route === focused; });
      if (next) next.focus({preventScroll:true});
    }
    // A transparent multirow chooser must not cover Graph labels. The canvas
    // uses its existing resize handler and reclaims the space on close.
    page.style.removeProperty('--tabs-graph-reserve');
    var canvas = page.querySelector('.gcv');
    if (canvas && branch.children.length > 1) {
      var inset = canvas.getBoundingClientRect().bottom - branch.getBoundingClientRect().top + 8;
      var scale = canvas.offsetWidth ? canvas.getBoundingClientRect().width / canvas.offsetWidth : 1;
      page.style.setProperty('--tabs-graph-reserve', Math.max(0, inset / scale) + 'px');
    }
  }
  window.addEventListener('resize', function () { if (!branch.hidden) renderBranch(); });
  var branchRequest = 0;
  /* Move the same control and its one ordered menu between the two actual surfaces. */
  U.home.placeTabsControl = function (composerSlot, onEdge) {
    var next = composerSlot || edge;
    if (tabsControl.parentElement !== next || edge.hidden === onEdge || tabsControl.hidden !== (!composerSlot && !onEdge)) {
      ++branchRequest; closeBranch(false);
      if (tabsControl.parentElement !== next) next.appendChild(tabsControl);
      edge.hidden = !onEdge;
      tabsControl.hidden = !composerSlot && !onEdge;
    }
  };
  tabButton.addEventListener('click', async function (e) {
    if (!branch.hidden) { ++branchRequest; closeBranch(true); return; }
    var request = ++branchRequest, seq = U._renderSeq, keyboard = !e.detail;
    if (!tabButton.getClientRects().length || !U.session.signedIn()) return;
    try { await U.home.load(); } catch (e) { return; }
    if (request !== branchRequest || seq !== U._renderSeq || !tabButton.getClientRects().length || !U.session.signedIn() || !currentTabs.length) return;
    branch.hidden = false;
    branch.scrollTop = 0;
    renderBranch();
    tabButton.setAttribute('aria-expanded', 'true');
    releaseBranch = U.layers.push(function () { closeBranch(true); }, {isOpen:function () { return !branch.hidden; }});
    if (keyboard) (branch.querySelector('[aria-current]') || branch.querySelector('button')).focus();
  });
  branch.addEventListener('keydown', function (e) {
    var button = document.activeElement, next;
    if (!branch.contains(button) || !button.matches('.dock-tab')) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      var dir = e.key === 'ArrowLeft' ? -1 : 1;
      var buttons = Array.from(branch.querySelectorAll('.dock-tab'));
      next = buttons[(buttons.indexOf(button) + dir + buttons.length) % buttons.length];
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      var row = button.parentElement;
      var neighbor = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
      if (neighbor) {
        function center(b) { var r = b.getBoundingClientRect(); return r.x + r.width / 2; }
        var x = center(button);
        next = Array.from(neighbor.children).reduce(function (a, b) {
          return Math.abs(center(b) - x) < Math.abs(center(a) - x) ? b : a;
        });
      }
    }
    if (next) { e.preventDefault(); next.focus(); }
  });
  document.addEventListener('pointerdown', function (e) {
    if (!branch.contains(e.target) && !tabButton.contains(e.target)) { ++branchRequest; closeBranch(false); }
  });
  document.addEventListener('focusin', function (e) {
    if (!branch.contains(e.target) && !tabButton.contains(e.target)) { ++branchRequest; closeBranch(false); }
  });
  window.addEventListener('hashchange', function () { ++branchRequest; closeBranch(false); requestAnimationFrame(showCurrent); });
  function placeShortcuts(order) {
    if (dock.dataset.order === order.map(function (d) { return d.route; }).join('|')) return;
    dock.dataset.order = order.map(function (d) { return d.route; }).join('|');
    order.forEach(function (d,i) { (i < 2 ? left : right).appendChild(dockItems.get(d.route)); });
  }
  U.home.onTabsLoaded = function (entries, tabs, order) {
    if (!U.session.signedIn()) return;
    lastEntries = entries;
    currentTabs = tabs;
    placeShortcuts(order);
    showCurrent();
    if (!branch.hidden) renderBranch();
  };
  function defaultEntries() { return U.home.shortcutEntries(U.home.decode(null)); }
  function loadRealTabs() { U.home.load().catch(function () {}); }
  U.onRefresh(function () { if (U.current === 'home' && U.session.signedIn()) loadRealTabs(); });
  var signedInShown = U.session.signedIn();
  if (signedInShown) loadRealTabs(); else setRestingGraph(defaultEntries());
  new MutationObserver(function () {
    var on = document.getElementById('signin').classList.contains('on');
    if (on === signedInShown) return;
    signedInShown = on;
    ++branchRequest; closeBranch(false);
    currentTabs = []; lastEntries = null;
    if (on) {
      /* Do not paint signed-out tabs for a real account while its data loads. */
      dockKey = null; dockGraph = null;
      if (restMotion) restMotion.pause();
      trigger.firstElementChild.replaceWith(fallback);
      loadRealTabs();
    } else {
      placeShortcuts(U.home.dockEntries(U.home.decode(null)));
      setRestingGraph(defaultEntries());
    }
  }).observe(document.getElementById('signin'), {attributes:true, attributeFilter:['class']});
  if (U.outline.addbar.el) U.outline.addbar.sync();
})();
