/* Main navigation: unchanged animated Home glyph, four shortcuts and a Tabs branch. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var dock = document.getElementById('bbar'), trigger = document.getElementById('homebtn');
  var fallback = trigger.querySelector('.home-fallback');
  var left = dock.querySelector('.dock-start'), right = dock.querySelector('.dock-end');
  var branch = document.getElementById('dock-tabs'), shield = document.getElementById('dock-tab-shield');
  var sets = document.getElementById('sets'), pop = document.getElementById('pop'), bell = document.getElementById('bellbtn');
  var dockItems = new Map(Array.from(dock.querySelectorAll('[data-dock-route]')).map(function (b) {
    return [b.dataset.dockRoute, b];
  }));
  var currentTabs = [], tabsKey;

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
    return !networkMotion.matches && !document.hidden && (!document.hasFocus || document.hasFocus()) &&
      dockReady() && !document.getElementById('alp');
  }
  function syncRestMotion() { if (restMotion) restMotion.resume(); }
  function syncDockState() { syncRestMotion(); if ((press || mode) && !available()) dismiss(); }
  networkMotion.addEventListener('change',function () {
    if (restMotion) restMotion.reset();
  });
  document.addEventListener('visibilitychange',syncRestMotion);
  window.addEventListener('pageshow',syncRestMotion);
  window.addEventListener('focus',syncRestMotion);
  /* C15: resume the dock clock when the keyboard or an app layer closes. */
  new MutationObserver(syncDockState).observe(document.body, { attributes:true, attributeFilter:['class'] });
  new MutationObserver(syncDockState).observe(dock, { attributes:true, attributeFilter:['hidden','inert'] });
  [[sets,'hidden'],[pop,'hidden'],[bell,'aria-expanded']].forEach(([node,attr]) =>
    new MutationObserver(syncDockState).observe(node, {attributes:true, attributeFilter:[attr]}));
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
  }
  let mode, request = 0, releaseLayer, leaveTimer, press, suppressUntil = 0;
  function dockReady() {
    return U.session.signedIn() && !dock.inert && !dock.hidden && !document.body.classList.contains('kbopen') &&
      sets.hidden && pop.hidden && bell.getAttribute('aria-expanded') !== 'true';
  }
  const available = () => dockReady() && !U.session.changing;

  function highlight(button) {
    const old = branch.querySelector('.is-target');
    if (old !== button) {
      old?.classList.remove('is-target');
      button?.classList.add('is-target');
    }
  }
  function stopLeaving() { clearTimeout(leaveTimer); leaveTimer = 0; }
  function closeBranch(restore) {
    request++;
    mode = null;
    stopLeaving();
    if (branch.hidden) return;
    branch.hidden = shield.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    delete branch.dataset.mode;
    releaseLayer?.();
    releaseLayer = null;
    if (restore && available()) trigger.focus();
  }
  function choose(button) {
    closeBranch(false);
    U.go(button.dataset.route);
  }

  // Mirror column widths while preserving Settings order in the DOM.
  function tracksFor(sizes, limit) {
    const tracks = [sizes[0]];
    for (let i = 1; i < sizes.length; i += 2) {
      const w = Math.max(sizes[i], sizes[i + 1] || 0);
      tracks.unshift(w);
      tracks.push(w);
    }
    for (let inset = 0; inset <= 12; inset++) {
      const fit = tracks.map(w => Math.max(44, w - inset));
      if (fit.reduce((a,b) => a + b, 0) <= limit) return fit;
    }
  }
  function renderBranch() {
    const focus = branch.contains(document.activeElement) && document.activeElement.dataset.route;
    const measure = el('div', null, 'dock-tab-measure'), scroll = branch.scrollTop;
    const buttons = currentTabs.map(tab => {
      const b = el('button', null, 'dock-tab');
      b.type = 'button'; b.dataset.route = 'h/' + tab.id;
      if (U.current === b.dataset.route) b.setAttribute('aria-current', 'page');
      b.appendChild(el('bdi', tab.name));
      return b;
    });
    measure.append(...buttons);
    branch.replaceChildren(measure);
    const width = branch.clientWidth, sizes = buttons.map(b => Math.min(b.offsetWidth, width));
    const rows = document.createDocumentFragment();
    for (let first = 0; first < sizes.length;) {
      let last = first + 1, tracks = [sizes[first]];
      while (last < sizes.length && last - first < 6) {
        const next = tracksFor(sizes.slice(first, last + 1), width);
        if (!next) break;
        tracks = next;
        last++;
      }
      const row = el('div', null, 'dock-tab-row'), center = (tracks.length + 1) / 2;
      row.style.gridTemplateColumns = tracks.map(w => w + 'px').join(' ');
      buttons.slice(first, last).forEach((b,i) => {
        b.style.gridColumn = center + (i % 2 ? (i + 1) / 2 : -i / 2);
        row.appendChild(b);
      });
      row.children[2 * Math.floor((last - first - 1) / 2)].classList.add('first-visual-tab');
      rows.appendChild(row);
      first = last;
    }
    branch.replaceChildren(rows);
    branch.scrollTop = scroll;
    if (focus) buttons.find(b => b.dataset.route === focus)?.focus({preventScroll:true});
  }
  async function openBranch(input) {
    if (mode === input || !available()) return;
    closeBranch(false);
    const seq = request, route = U.current;
    mode = input;
    try { await U.home.load(); } catch (e) {
      if (seq === request) closeBranch(false);
      return;
    }
    if (seq !== request) return;
    if (route !== U.current || !available()) return closeBranch(false);
    branch.dataset.mode = input;
    branch.hidden = false;
    shield.hidden = input !== 'touch';
    renderBranch();
    trigger.setAttribute('aria-expanded', 'true');
    releaseLayer = U.layers.push(() => closeBranch(true), {isOpen:() => !branch.hidden});
    if (input === 'keyboard') branch.querySelector('button').focus();
    if (input === 'touch') {
      const buzzed = vibrate();
      if (press) {
        press.retryHaptic = !buzzed;
        highlight(tabAt(press.lastX, press.lastY));
      }
    }
  }
  function vibrate() {
    try { return navigator.vibrate?.(12); } catch (e) { return false; }
  }
  function tabAt(x,y) {
    return document.elementFromPoint(x,y)?.closest('.dock-tabs .dock-tab');
  }
  function clearPress() { clearTimeout(press?.timer); press = null; }
  function dismiss() { clearPress(); closeBranch(false); }
  const onHome = (kind, fn) => trigger.addEventListener(kind, fn);
  onHome('pointerdown', e => {
    suppressUntil = 0;
    if (!e.isPrimary || e.button !== 0 || e.pointerType === 'mouse' || !available()) return;
    clearPress();
    press = {id:e.pointerId, x:e.clientX, y:e.clientY, lastX:e.clientX, lastY:e.clientY};
    trigger.setPointerCapture(e.pointerId);
    press.timer = setTimeout(() => { press.held = true; openBranch('touch'); }, 450);
  });
  onHome('pointermove', e => {
    if (e.pointerId !== press?.id) return;
    if (!press.held && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 11) {
      press.moved = true;
      clearTimeout(press.timer);
    }
    press.lastX = e.clientX; press.lastY = e.clientY;
    if (press.held && mode === 'touch') highlight(tabAt(e.clientX, e.clientY));
  });
  onHome('pointerup', e => {
    if (e.pointerId !== press?.id) return;
    // Some browsers grant the first touch activation only at release.
    if (press.retryHaptic) vibrate();
    const button = press.held && mode === 'touch' && tabAt(e.clientX, e.clientY);
    if (press.held || press.moved) suppressUntil = performance.now() + 800;
    clearPress();
    highlight(null);
    if (button) choose(button);
  });
  ['pointercancel','lostpointercapture'].forEach(type => onHome(type, e => {
    if (e.pointerId === press?.id) dismiss();
  }));
  onHome('contextmenu', e => { if (press || mode === 'touch') e.preventDefault(); });
  trigger.addEventListener('click', e => {
    if (e.detail && performance.now() < suppressUntil) {
      suppressUntil = 0;
      e.stopImmediatePropagation();
    } else closeBranch(false);
  }, true);
  onHome('pointerenter', e => { if (e.pointerType === 'mouse' && !mode) openBranch('mouse'); });
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || mode !== 'mouse') return;
    const r = branch.getBoundingClientRect();
    // Cross the composer without intercepting its clicks.
    if (trigger.contains(e.target) || branch.contains(e.target) ||
        (!branch.hidden && e.clientX >= r.left && e.clientX <= r.right &&
         e.clientY >= r.bottom && e.clientY <= trigger.getBoundingClientRect().bottom)) return stopLeaving();
    if (!leaveTimer) leaveTimer = setTimeout(closeBranch, 260);
  }, {passive:true});
  document.documentElement.addEventListener('pointerleave', () => {
    if (mode === 'mouse') closeBranch(false);
  });
  onHome('keydown', e => {
    if (e.key === 'ArrowUp' && available()) { e.preventDefault(); openBranch('keyboard'); }
  });
  branch.addEventListener('click', e => {
    const button = e.target.closest('.dock-tab');
    if (button) choose(button);
  });
  const centerX = b => { const r = b.getBoundingClientRect(); return r.x + r.width / 2; };
  branch.addEventListener('keydown', e => {
    const button = e.target.closest('.dock-tab');
    if (!button) return;
    const row = button.parentElement, right = e.key === 'ArrowRight', up = e.key === 'ArrowUp';
    let next;
    if (right || e.key === 'ArrowLeft') {
      const items = [...row.children].sort((a,b) => a.style.gridColumn - b.style.gridColumn);
      next = items[(items.indexOf(button) + (right ? 1 : -1) + items.length) % items.length];
    } else if (up || e.key === 'ArrowDown') {
      const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
      if (neighbor) {
        const x = centerX(button);
        next = [...neighbor.children].reduce((a,b) => Math.abs(centerX(b) - x) < Math.abs(centerX(a) - x) ? b : a);
      }
    }
    if (next) { e.preventDefault(); next.focus(); }
  });
  shield.addEventListener('click', () => closeBranch(false));
  ['pointerdown','focusin'].forEach(type => document.addEventListener(type, e => {
    if (mode && e.target !== shield && !branch.contains(e.target) && !trigger.contains(e.target)) closeBranch(false);
  }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) dismiss(); });
  window.addEventListener('blur', dismiss);
  window.addEventListener('hashchange', () => { dismiss(); requestAnimationFrame(showCurrent); });
  window.addEventListener('resize', () => press?.held ? dismiss() : !branch.hidden && renderBranch());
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
    var key = JSON.stringify(tabs.map(function (tab) { return [tab.id, tab.name]; }));
    if (key === tabsKey) return;
    tabsKey = key;
    // Never swap the tab under a held finger.
    if (press && press.held && !branch.hidden) closeBranch(false);
    else if (!branch.hidden) renderBranch();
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
    dismiss();
    currentTabs = []; tabsKey = null; lastEntries = null;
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
