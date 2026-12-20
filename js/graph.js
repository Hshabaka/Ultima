/* Ultima Graph: a map of how things connect. Read only, nothing is written.
   Dots:  the root (Home), its tabs, all pages and any line that is tagged or linked, plus every tag.
   Lines between dots:
     Parent    an arrow from a parent (Home, a tab or a page) to each of its children
     Reference  an arrow back from the referenced page to the page containing the field or block
     Tag       a tagged line and its tag
   Slash blocks without children, tags or links are left out.
   Big trees: only optional dots can be trimmed. The layout stops by itself when it settles
   (and when the page is left or hidden), so it does not drain the battery.
   Tap a dot: opens that tab, page or tag. Drag a dot to move it, drag the background to pan, pinch or wheel to zoom.
   Drag a dot up into the glowing strip under the header to isolate it: the dot, its line up to
   Home and everything under it stay, the rest hides. Double-click or double-tap nearby empty space to show all and recenter.
   Motion is time-based (fixed-step physics), dragging is elastic, and hovering or pressing a dot
   highlights its neighbours while the rest fades, Obsidian-style.
   Reduced motion: the layout is settled in one step and nothing moves on its own - no springs,
   coasting, pan inertia or animated zoom - while dragging, panning and zooming still follow the
   pointer (or keys) directly. Keyboard: Tab to the canvas, arrow keys move between dots,
   [ and ] cycle through all of them, Enter opens the selected dot, +/- zoom, 0 recenters,
   I isolates the selected dot and Escape clears isolation/selection. The selected dot is
   announced in a polite live region. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var MAX = 300, STEP_MS = 1000 / 60;
  /* Which tasks the map shows: all (default), none, or only the ones not done yet. Kept on this device. */
  var TKEY = 'ultima.graph.tasks', TMODES = ['all', 'none', 'open'];
  function taskMode() { try { var v = localStorage.getItem(TKEY); return TMODES.indexOf(v) >= 0 ? v : 'all'; } catch (e) { return 'all'; } }
  function setTaskMode(v) { try { localStorage.setItem(TKEY, v); } catch (e) { /* storage blocked */ } }
  /* The system reduced-motion setting, read live so changing it takes effect at once. */
  var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reducedMotion() { return !!(motionQuery && motionQuery.matches); }
  /* Keyboard travel: the best dot in direction (dx, dy) from `from`, favouring dots that lie
     straight ahead over nearer diagonal ones. `ok(i)` filters hidden dots. -1 when none. */
  function spatialNext(nodes, from, dx, dy, ok) {
    var a = nodes[from], best = -1, bestScore = Infinity;
    nodes.forEach(function (n, i) {
      if (i === from || (ok && !ok(i))) return;
      var vx = n.x - a.x, vy = n.y - a.y;
      var along = vx * dx + vy * dy;
      if (along <= 1) return;
      var perp = Math.abs(vx * dy - vy * dx);
      var score = perp * perp / along + along * 0.25;
      if (score < bestScore) { bestScore = score; best = i; }
    });
    return best;
  }

  /* One of each for the whole app: a render replaces them, so revisiting the page never stacks them up. */
  var liveWake = null, stopView = null;
  var ZONE_H = 56;
  /* The dots isolation keeps for `key`: the dot itself, its parent chain up to Home, and all its
     descendants, plus the tags of kept pages and the far end of the seed's own reference links
     (with their chain to Home), so no kept line dangles. A tag seed keeps every page carrying it
     the same way. Parent edges run child -> parent. Pure: nodes/edges in, kept keys/edges out. */
  function isolationSet(nodes, edges, key) {
    var idx = {}, parentOf = {}, children = {};
    nodes.forEach(function (n, i) { idx[n.key] = i; });
    if (idx[key] == null) return { keys: [], edges: [] };
    edges.forEach(function (e) {
      if (e.type !== 'parent') return;
      parentOf[e.a] = e.b;
      (children[e.b] = children[e.b] || []).push(e.a);
    });
    var keep = new Set(), seed = idx[key], seeds = [seed];
    if (nodes[seed].kind === 'tag') {
      seeds = [];
      edges.forEach(function (e) { if (e.type === 'tag' && e.b === seed) seeds.push(e.a); });
      keep.add(seed);
    }
    function chain(i) { var g = 0; while (i != null && g++ < 10000) { keep.add(i); i = parentOf[i]; } }
    function subtree(i) {
      var stack = [i], seen = new Set();
      while (stack.length) {
        var cur = stack.pop();
        if (seen.has(cur)) continue;
        seen.add(cur); keep.add(cur);
        (children[cur] || []).forEach(function (c) { stack.push(c); });
      }
    }
    seeds.forEach(function (i) { chain(i); subtree(i); });
    /* The seed's own reference links keep their far end and its chain to Home. */
    edges.forEach(function (e) {
      if (e.type !== 'link') return;
      if (seeds.indexOf(e.a) >= 0) chain(e.b);
      if (seeds.indexOf(e.b) >= 0) chain(e.a);
    });
    /* Tags carried by kept pages stay, so their tag lines remain whole. */
    edges.forEach(function (e) { if (e.type === 'tag' && keep.has(e.a)) keep.add(e.b); });
    return {
      keys: nodes.filter(function (n, i) { return keep.has(i); }).map(function (n) { return n.key; }),
      edges: edges.map(function (e, i) { return keep.has(e.a) && keep.has(e.b) ? i : -1; }).filter(function (i) { return i >= 0; })
    };
  }
  var RKEY = 'ultima.graph.relations';
  function relationMode() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(RKEY)); } catch (e) { /* storage blocked */ }
    return { parent: saved?.parent !== false, link: saved?.link !== false, tag: saved?.tag !== false };
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && liveWake) liveWake(); });

  async function build(mode, origin) {
    var [tree, defs, recs, tabs] = await Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR),
      U.home && U.home.load ? U.home.load() : []]);
    var byTag = {}, tdata = {};
    defs.forEach(function (d) { byTag[d.id] = d; });
    recs.forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    var live = {}, kids = {}, hide = {};
    Object.keys(tree.nodes).forEach(function (id) {
      if (tree.visible(id)) live[id] = tree.nodes[id];
    });
    /* Task lines are the same ones the Tasks page lists. A hidden task drops out; its other children stay as dots but get no Parent line, since nothing in the data connects them to anyone else. */
    if (mode !== 'all' && U.tasksHub && U.tasksHub.buildFrom) {
      U.tasksHub.buildFrom(tree, defs, tdata, tabs).forEach(function (t) {
        if (live[t.id] && (mode === 'none' || t.done)) hide[t.id] = 1;
      });
    }
    /* A contextual jump keeps its source branch addressable even if the saved Tasks
       filter would hide that line or a parent. Recenter restores the saved filter. */
    var pathPinned = false, sourcePath = new Set();
    if (origin && origin.startsWith('p/')) {
      for (var id = origin.slice(2); live[id] && !sourcePath.has(id); id = live[id].parent) {
        sourcePath.add(id);
        if (hide[id]) { delete hide[id]; pathPinned = true; }
      }
    }
    /* The real parent, or null when the line is top level or its parent is hidden (no Parent line is drawn then). */
    function par(id) { var p = live[id].parent; return p && !hide[p] ? p : null; }
    function orphan(id) { var p = live[id].parent; return !!p && !!hide[p]; }
    Object.keys(live).forEach(function (id) {
      if (hide[id]) return;
      var p = par(id);
      if (p) kids[p] = (kids[p] || 0) + 1;
    });
    function topKey(n) {
      if (!tabs.length) return 'root';
      var k = n.tab ? n.tab : 'nd';
      return 'h/' + (tabs.some(function (t) { return t.id === k; }) ? k : tabs[0].id);
    }
    var need = {}, links = [], tagEdges = [], seen = new Set();
    function refEdge(from, to) {
      if (hide[to] || (from.charAt(0) === 'n' && hide[from.slice(1)])) return;
      var key = JSON.stringify([from, to]);
      if (from === 'n' + to || seen.has(key)) return;
      seen.add(key);
      links.push([from, 'n' + to]);
      need[to] = 1;
    }
    Object.keys(live).forEach(function (id) {
      if (hide[id]) return;
      var n = live[id], pid = par(id);
      if (sourcePath.has(id) || kids[id] || U.outline.isRealPage(n)) need[id] = 1;
      if (n.t === 'ref' && n.ref && live[n.ref]) {
        if (pid) { refEdge('n' + pid, n.ref); need[pid] = 1; }
        else if (!orphan(id)) refEdge(topKey(n), n.ref);
      }
      var td = tdata[id];
      if (td) td.tags.forEach(function (t) {
        var def = byTag[t];
        if (!def) return;
        tagEdges.push([id, t]); need[id] = 1;
        var vals = td.values[t] || {};
        def.fields.forEach(function (f) {
          var target = vals[f.id];
          if (f.type === 'node' && typeof target === 'string' && live[target]) refEdge('n' + id, target);
        });
      });
    });
    var nodes = [], idx = {};
    function add(o) { idx[o.key] = nodes.length; o.deg = 0; nodes.push(o); }
    add({ key: 'root', id: 'home', kind: 'root', label: 'Home', link: 'home' });   /* the root is always there */
    tabs.forEach(function (t) { add({ key: 'h/' + t.id, id: t.id, kind: 'tab', label: t.name, link: 'h/' + t.id }); });
    Object.keys(need).forEach(function (id) {
      var n = live[id];
      add({ key: 'n' + id, id: id, kind: 'page', required: sourcePath.has(id) || U.outline.isRealPage(n), label: n.title || 'Untitled', link: 'p/' + id });
    });
    defs.forEach(function (d) { add({ key: 't' + d.id, id: d.id, kind: 'tag', label: '#' + d.name, color: d.color, link: 't/' + d.id }); });
    var edges = [];
    Object.keys(need).forEach(function (id) {
      var p = par(id);
      if (p && need[p]) edges.push({ a: idx['n' + id], b: idx['n' + p], type: 'parent' });
      else if (!p && !orphan(id)) edges.push({ a: idx['n' + id], b: idx[topKey(live[id])], type: 'parent' });
    });
    tabs.forEach(function (t) { edges.push({ a: idx['h/' + t.id], b: idx['root'], type: 'parent' }); });
    links.forEach(function (l) { edges.push({ a: idx[l[0]], b: idx[l[1]], type: 'link' }); });
    tagEdges.forEach(function (e) { edges.push({ a: idx['n' + e[0]], b: idx['t' + e[1]], type: 'tag' }); });
    edges.forEach(function (e) { nodes[e.a].deg++; nodes[e.b].deg++; });
    if (nodes.length <= MAX) return { nodes: nodes, edges: edges, pathPinned: pathPinned };
    var keep = [], optional = [];
    nodes.forEach(function (n) { (n.required || n.kind === 'root' || n.kind === 'tab' ? keep : optional).push(n); });
    optional.sort(function (a, b) { return b.deg - a.deg; });
    nodes = keep.concat(optional.slice(0, Math.max(0, MAX - keep.length)));
    /* Rebuild index and edges only for the capped graph. */
    var map = {}; nodes.forEach(function (n, i) { map[n.key] = i; });
    var E = [];
    Object.keys(need).forEach(function (id) {
      var p = par(id);
      if (p && map['n' + id] != null && map['n' + p] != null) E.push({ a: map['n' + id], b: map['n' + p], type: 'parent' });
      else if (!p && !orphan(id) && map['n' + id] != null && map[topKey(live[id])] != null) E.push({ a: map['n' + id], b: map[topKey(live[id])], type: 'parent' });
    });
    tabs.forEach(function (t) { if (map['h/' + t.id] != null) E.push({ a: map['h/' + t.id], b: map['root'], type: 'parent' }); });
    links.forEach(function (l) { if (map[l[0]] != null && map[l[1]] != null) E.push({ a: map[l[0]], b: map[l[1]], type: 'link' }); });
    tagEdges.forEach(function (e) { if (map['n' + e[0]] != null && map['t' + e[1]] != null) E.push({ a: map['n' + e[0]], b: map['t' + e[1]], type: 'tag' }); });
    nodes.forEach(function (n) { n.deg = 0; });
    E.forEach(function (e) { nodes[e.a].deg++; nodes[e.b].deg++; });
    return { nodes: nodes, edges: E, pathPinned: pathPinned };
  }

  var restoreTaskFocus = false;
  function render(box, visit) {
    var refocusTasks = restoreTaskFocus; restoreTaskFocus = false;
    var wrap = el('div', null, 'gwrap');
    var bar = el('div', null, 'gbar');
    var show = relationMode(), chips = {}, repaint;
    /* Relation chips reuse the Tasks filter style but still toggle without opening a menu. */
    [['parent', 'Parent'], ['link', 'Reference'], ['tag', 'Tags']].forEach(function (p) {
      var b = el('button', null, 'tkfbtn gchip' + (show[p[0]] ? ' on' : '')); b.type = 'button'; b.disabled = true; chips[p[0]] = b;
      b.appendChild(el('span', p[1], 'tkflab'));
      b.setAttribute('aria-label', p[1]); b.title = p[1];
      b.setAttribute('aria-pressed', String(show[p[0]]));
      b.addEventListener('click', function () {
        show[p[0]] = !show[p[0]];
        try { localStorage.setItem(RKEY, JSON.stringify(show)); } catch (e) { /* storage blocked */ }
        b.classList.toggle('on', show[p[0]]); b.setAttribute('aria-pressed', String(show[p[0]])); repaint();
      });
      bar.appendChild(b);
    });
    /* The tasks filter is a chip like its siblings: it opens a small list for which tasks the
       map shows, and lights up like any non-default filter. The choice is kept on this device. */
    var mode = taskMode();
    var tb = el('button', null, 'tkfbtn gchip gtask'); tb.type = 'button'; tb.disabled = true; tb.setAttribute('aria-haspopup', 'menu'); tb.setAttribute('aria-expanded', 'false');
    tb.setAttribute('aria-label', 'Tasks in the graph'); tb.title = 'Tasks in the graph';
    tb.appendChild(el('span', 'Tasks', 'tkflab'));
    if (U.fields && U.fields.svg) tb.appendChild(U.fields.svg('chevd', 'tkfchev'));
    /* The drop list is the shared pick list (plain rows, the current choice dotted), like the
       Search and Tasks filter lists. */
    var menu = el('div', null, 'abpick gtmenu'); menu.hidden = true; menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Tasks in the graph');
    var opts = {};
    [['all', 'All tasks'], ['none', 'Hide tasks'], ['open', 'Remaining only']].forEach(function (p) {
      var o = el('button', null, 'abp-row gtopt'); o.type = 'button'; o.tabIndex = -1; o.setAttribute('role', 'menuitemradio'); opts[p[0]] = o;
      o.appendChild(el('span', null, 'abp-dot'));
      o.appendChild(el('span', p[1], 'abp-lab'));
      o.addEventListener('click', function () {
        closeMenu(true);
        if (p[0] === mode) return;
        restoreTaskFocus = document.activeElement === tb;
        setTaskMode(p[0]);
        U.refresh();                      /* draw the page again, the same way a visit does */
      });
      menu.appendChild(o);
    });
    function mark() {
      Object.keys(opts).forEach(function (k) { opts[k].classList.toggle('on', k === mode); opts[k].setAttribute('aria-checked', String(k === mode)); });
      tb.classList.toggle('on', mode !== 'all');
      tb.title = 'Tasks in the graph: ' + (mode === 'all' ? 'all' : mode === 'none' ? 'hidden' : 'remaining only');
    }
    var releaseMenuLayer = null;   /* B22 */
    function closeMenu(returnFocus) {
      if (menu.hidden) return;
      menu.hidden = true; tb.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', away, true);
      if (releaseMenuLayer) { releaseMenuLayer(); releaseMenuLayer = null; }
      if (returnFocus && tb.isConnected) tb.focus({ preventScroll: true });
    }
    function away(ev) { if (!menu.contains(ev.target) && !tb.contains(ev.target)) closeMenu(false); }
    function openMenu(key) {
      menu.hidden = false; tb.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', away, true);
      releaseMenuLayer = U.layers.push(function () { closeMenu(true); }, { isOpen: function () { return !menu.hidden && menu.isConnected; } });
      opts[key || mode].focus({ preventScroll: true });
    }
    tb.addEventListener('click', function () { if (!menu.hidden) closeMenu(true); else openMenu(); });
    tb.addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      ev.preventDefault();
      if (menu.hidden) openMenu(TMODES[ev.key === 'ArrowUp' ? TMODES.length - 1 : 0]);
    });
    menu.addEventListener('keydown', function (ev) {
      var at = TMODES.findIndex(function (key) { return opts[key] === ev.target; }), next;
      if (at < 0) return;
      if (ev.key === 'ArrowDown') next = (at + 1) % TMODES.length;
      else if (ev.key === 'ArrowUp') next = (at + TMODES.length - 1) % TMODES.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = TMODES.length - 1;
      else return;
      ev.preventDefault(); opts[TMODES[next]].focus({ preventScroll: true });
    });
    menu.addEventListener('focusout', function (ev) { if (ev.relatedTarget && !menu.contains(ev.relatedTarget)) closeMenu(false); });
    mark();
    var taskAnchor = el('div', null, 'tool-anchor');
    taskAnchor.appendChild(tb); taskAnchor.appendChild(menu); bar.appendChild(taskAnchor);
    var source = el('div', null, 'graph-source');
    source.hidden = true; source.setAttribute('aria-label', 'Filtered graph path');
    var cv = el('canvas', null, 'gcv');
    cv.tabIndex = 0;
    cv.setAttribute('role', 'application');
    cv.setAttribute('aria-roledescription', 'interactive graph');
    cv.setAttribute('aria-label', 'Graph. Double-click or double-tap empty space to recenter. Arrow keys move between nodes, bracket keys cycle through all nodes, Enter opens the selected node, plus and minus zoom, 0 recenters.');
    cv.textContent = 'Graph of connected pages, tabs and tags. Use the arrow keys to move between nodes and Enter to open one.';
    /* Announces the keyboard-selected dot to screen readers. */
    var live = el('div', null, 'glive');
    live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    /* The isolate drop zone: a glowing strip at the top of the graph, under the header.
       It never takes pointer events, so the header controls stay usable. */
    var zone = el('div', null, 'gzone'); zone.setAttribute('aria-hidden', 'true');
    zone.appendChild(el('span', 'Isolate', 'gzone-lab'));
    var cap = el('p', 'Loading\u2026', 'gcap');
    /* The relation chips and the tasks menu ride in the top bar beside the path,
       like the Search filters; the path bar drops them again once the view changes. */
    var hbarEl = document.getElementById('hbar'), hright = document.getElementById('hright');
    if (hbarEl && hright) {
      var oldBar = hbarEl.querySelector('.gbar');
      if (oldBar) oldBar.remove();
      hbarEl.insertBefore(bar, hright);
    } else {
      wrap.appendChild(bar);
    }
    wrap.append(source, cv, zone, cap, live);
    box.appendChild(wrap);
    /* Give the route a paint before reading the local graph, including on large stores. */
    requestAnimationFrame(function () {
      if (!cv.isConnected) return;
      if (stopView) stopView();
      setTimeout(async function () {
        if (!cv.isConnected) return;
        try {
          var G = await build(mode, visit.origin);
          await new Promise(function (ready) { requestAnimationFrame(ready); });
          if (!cv.isConnected) return;
          cap.hidden = true;
          if (!visit.initialized) {
            visit.initialized = true;
            var seed = G.nodes.find(function (n) { return n.link === visit.origin; });
            visit.isolation = seed ? seed.key : null;
          }
          repaint = mount(cv, G, show, closeMenu, zone, live, source, visit);
          Object.keys(chips).forEach(function (key) { chips[key].disabled = false; });
          tb.disabled = false;
          if (refocusTasks && document.activeElement === document.body) tb.focus({ preventScroll: true });
        } catch (e) {
          if (!cv.isConnected) return;
          cv.hidden = true; cap.hidden = false; cap.textContent = 'Graph could not read its data. ';
          cap.setAttribute('role', 'status');
          var retry = el('button', 'Try Graph again'); retry.type = 'button';
          retry.onclick = function () { U.refresh(); }; cap.appendChild(retry);
        }
      }, 0);
    });
  }

  function mount(cv, G, show, closeMenu, zone, live, source, visit) {
    var N = G.nodes, E = G.edges;
    var structural = new Set(E.filter(function (e) { return e.type === 'parent'; }).map(function (e) {
      return Math.min(e.a, e.b) + ':' + Math.max(e.a, e.b);
    }));
    var adj = N.map(function () { return []; });
    E.forEach(function (e) { adj[e.a].push(e); adj[e.b].push(e); });
    function setFocus(n) {
      if (focus === n) return;
      focus = n;
      if (!n) { focusSet = null; wake(); return; }
      var i = N.indexOf(n); focusSet = new Set([i]);
      adj[i].forEach(function (e) { var o = e.a === i ? e.b : e.a; if (show[e.type] && visible(o)) focusSet.add(o); });
      wake();
    }

    var directionProbe = el('bdi'); directionProbe.dir = 'auto';
    var hasDirSelector = window.CSS && CSS.supports && CSS.supports('selector(:dir(rtl))');
    /* Deterministic starting positions are useful immediately. Settle them across paints, not while routing. */
    N.forEach(function (n, i) {
      var a = i * 2.399963, r = 14 * Math.sqrt(i + 1);
      n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; n.vx = 0; n.vy = 0;
      n.r = n.kind === 'root' ? 10 : n.kind === 'tab' ? 8 : n.kind === 'tag' ? 6 : 4 + Math.min(7, Math.sqrt(n.deg) * 2);
      n.text = n.label.length > 22 ? n.label.slice(0, 21) + '\u2026' : n.label;
      directionProbe.textContent = n.label;
      n.direction = hasDirSelector && directionProbe.matches(':dir(rtl)') ? 'rtl' : 'ltr';
    });
    var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
    var view = { x: 0, y: 0, k: 1 }, alpha = 0.72, raf = 0, drag = null;
    var pts = new Map(), pinch = null, touched = false, ro = null;
    /* Fixed-step clock: physics advances in 1/60s slices fed by real elapsed time, so the
       motion is identical at 60Hz and 120Hz and a dropped frame is caught up, not a stutter. */
    var STEP = 1000 / 60, acc = 0, lastFrame = 0;
    /* Neighbour highlight: focus is the hovered/pressed dot, focusAmt eases the fade in/out. */
    var focus = null, focusSet = null, focusAmt = 0;
    function ease(dt, tau) { return 1 - Math.exp(-dt / tau); }
    var vel = { x: 0, y: 0 }, zt = null, coast = null;
    /* Isolated dot indices, or null for the whole map. Hidden dots are not drawn, hit or moved. */
    var iso = null;
    function visible(i) { return !iso || iso.has(i); }
    function labelCanvas() {
      cv.setAttribute('aria-label', 'Graph, ' + (iso ? iso.size : N.length) + ' nodes. Double-click or double-tap empty space to recenter. Arrow keys move between nodes, bracket keys cycle through all nodes, Enter opens the selected node, plus and minus zoom, 0 recenters.');
    }
    labelCanvas();
    var parents = new Map(E.filter(function (e) { return e.type === 'parent'; }).map(function (e) { return [e.a, e.b]; }));
    function showPath(seed) {
      source.replaceChildren();
      source.hidden = seed === undefined;
      if (source.hidden) return;
      var path = [], seen = new Set();
      for (var i = seed; i !== undefined && !seen.has(i); i = parents.get(i)) {
        seen.add(i); path.unshift(N[i].label);
      }
      if (N[seed].kind === 'tag') path.unshift('Home', 'Tags');
      source.appendChild(el('span', 'Filtered:', 'graph-source-caption'));
      path.forEach(function (segment, index) {
        if (index) source.appendChild(el('span', '›', 'graph-source-sep'));
        source.appendChild(el('bdi', segment, 'graph-source-segment'));
      });
    }
    /* Keyboard selection: index into N, or -1. Highlight reuses the hover focus. */
    var kb = -1, cvFocused = false;
    function firstVisible() { for (var i = 0; i < N.length; i++) if (visible(i)) return i; return -1; }
    function announce() {
      if (!live) return;
      if (kb < 0 || !visible(kb)) { live.textContent = ''; return; }
      var pos = 0, total = 0;
      N.forEach(function (n, i) { if (visible(i)) { total++; if (i <= kb) pos = total; } });
      var label = el('bdi', N[kb].label); label.dir = 'auto';
      live.replaceChildren(label, ', ' + (N[kb].kind === 'root' ? 'home' : N[kb].kind) + ', ' +
        pos + ' of ' + total + '. Press Enter to open.');
    }
    function viewTo(k, px, py, wx, wy) {
      if (reducedMotion()) { view.k = k; view.x = px - wx * k; view.y = py - wy * k; zt = null; }
      else zt = { k: k, px: px, py: py, wx: wx, wy: wy };
      wake();
    }
    function ensureVisible(n) {
      if (!W || !H) return;
      var sx = n.x * view.k + view.x, sy = n.y * view.k + view.y, m = 56;
      if (sx < m || sx > W - m || sy < m || sy > H - m) viewTo(view.k, W / 2, H / 2, n.x, n.y);
    }
    function selectKb(i) {
      if (i < 0 || i >= N.length || !visible(i)) return;
      kb = i; setFocus(N[i]); ensureVisible(N[i]); announce(); wake();
    }
    function fitView() { var t = fitTarget(); viewTo(t.k, t.px, t.py, t.cx, t.cy); }
    function applyIsolation(key, animate) {
      var set = isolationSet(N, E, key);
      if (!set.keys.length) { iso = null; visit.isolation = null; return; }
      var byKey = {}; N.forEach(function (n, i) { byKey[n.key] = i; });
      iso = new Set(set.keys.map(function (k) { return byKey[k]; }));
      visit.isolation = key;
      showPath(byKey[key]); labelCanvas();
      if (kb >= 0 && !visible(kb)) kb = byKey[key];
      setFocus(null); alpha = Math.max(alpha, 0.35);
      if (reducedMotion()) settle();
      if (cvFocused && kb >= 0) { setFocus(N[kb]); announce(); }
      if (animate) { size(); fitView(); }
      wake();
    }
    function clearIsolation() {
      iso = null; visit.isolation = null; visit.origin = null;
      if (G.pathPinned) { U.refresh(); return; }
      showPath(); labelCanvas(); size();
      setFocus(null); alpha = Math.max(alpha, 0.35);
      if (reducedMotion()) settle();
      if (cvFocused && kb >= 0) { setFocus(N[kb]); announce(); }
      fitView(); wake();
    }
    function recenter() {
      vel.x = 0; vel.y = 0; coast = null;
      if (iso) clearIsolation(); else fitView();
    }
    if (visit.isolation) applyIsolation(visit.isolation, false);

    function size() {
      var r = cv.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
      if (W === w && H === h) return;
      var first = !W;
      if (!first && touched) { view.x += (w - W) / 2; view.y += (h - H) / 2; zt = null; }
      W = w; H = h;
      if (zone) zone.style.top = cv.offsetTop + 'px';
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      if (first || !touched) fit();
    }
    /* Fit within the canvas, which ends above the navigation row. */
    function fitTarget() {
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      N.forEach(function (n, i) { if (!visible(i)) return; x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
      if (x0 > x1) { x0 = x1 = y0 = y1 = 0; }
      var w = Math.max(60, x1 - x0), h = Math.max(60, y1 - y0);
      return { k: Math.max(0.1, Math.min(2.2, Math.min((W - 150) / w, (H - 62) / h))), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, px: W / 2, py: H / 2 };
    }
    function fit(amount) {
      var t = fitTarget(), a = amount == null ? 1 : amount;
      view.k += (t.k - view.k) * a;
      view.x += (t.px - t.cx * t.k - view.x) * a; view.y += (t.py - t.cy * t.k - view.y) * a;
    }
    function step() {
      var i, j, a, b, dx, dy, d, f, n = N.length;
      function repel(a, b) {
        var dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy + 0.01;
        if (d2 > 90000) return;
        var f = 1400 / (d2 * Math.sqrt(d2)); dx *= f; dy *= f;
        a.vx -= dx; a.vy -= dy; b.vx += dx; b.vy += dy;
      }
      if (n <= MAX) {
        for (i = 0; i < n; i++) { if (!visible(i)) continue; for (j = i + 1; j < n; j++) if (visible(j)) repel(N[i], N[j]); }
      } else {
        /* Forces beyond 300 px are zero. Compare only points in neighboring grid cells. */
        var cells = new Map();
        N.forEach(function (p, pi) {
          if (!visible(pi)) return;
          var x = Math.floor(p.x / 300), y = Math.floor(p.y / 300);
          for (var ox = -1; ox <= 1; ox++) for (var oy = -1; oy <= 1; oy++) {
            var near = cells.get((x + ox) + ':' + (y + oy));
            if (near) near.forEach(function (q) { repel(q, p); });
          }
          var key = x + ':' + y, cell = cells.get(key);
          if (cell) cell.push(p); else cells.set(key, [p]);
        });
      }
      E.forEach(function (e) {
        if (!visible(e.a) || !visible(e.b)) return;
        a = N[e.a]; b = N[e.b]; dx = b.x - a.x; dy = b.y - a.y; d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        /* Tighten only the stretched springs attached to the dot being dragged. */
        f = (d - (e.type === 'tag' ? 70 : 50)) * 0.03;
        if (f > 0 && drag && drag.moved && (a === drag.node || b === drag.node)) f *= 1.15;
        dx = dx / d * f; dy = dy / d * f;
        a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy;
      });
      N.forEach(function (p, pi) {
        if (!visible(pi) || (drag && p === drag.node)) { p.vx = 0; p.vy = 0; return; }
        /* The speed cap bounds spring movement; pointer momentum is handled separately. */
        p.vx = Math.max(-6, Math.min(6, (p.vx - p.x * 0.004) * 0.8));
        p.vy = Math.max(-6, Math.min(6, (p.vy - p.y * 0.004) * 0.8));
        p.x += p.vx * alpha; p.y += p.vy * alpha;
      });
    }
    /* Reduced motion: run the layout to rest in one go, so the map opens settled
       instead of animating, and no spring motion is left running. */
    function settle() {
      var guard = 0;
      while (alpha > 0.025 && guard++ < 400) { step(); alpha *= 0.965; }
      alpha = 0;
      N.forEach(function (n) { n.vx = 0; n.vy = 0; });
    }
    /* dots grow with the zoom only up to 1.5x, so zooming in does not turn them into huge discs */
    function rr(n) { return view.k > 1.5 ? n.r * 1.5 / view.k : n.r; }
    /* Theme colors are read once per mount and on every theme switch, not on every frame. */
    var pal = null;
    function palette() {
      if (pal) return pal;
      var style = getComputedStyle(document.documentElement);
      function css(name, fb) { return style.getPropertyValue(name).trim() || fb; }
      var tl = css('--teal', '#0b625b'), bg = css('--bg', '#f3f3f1');
      pal = { fg: css('--fg', '#1b1c1e'), mu: css('--muted', '#5a5d62'), tl: tl, bg: bg,
        glow: Number(css('--graph-node-glow', '0')),
        tabFill: 'color-mix(in srgb, ' + tl + ' 76%, ' + bg + ')' };
      return pal;
    }
    var themeWatch = new MutationObserver(function () { pal = null; wake(); });
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    function draw() {
      var c = palette(), fg = c.fg, mu = c.mu, tl = c.tl, bg = c.bg, tabFill = c.tabFill;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      var k = view.k, x0 = -view.x / k, x1 = (W - view.x) / k, y0 = -view.y / k, y1 = (H - view.y) / k, margin = 24 / k + 18;
      ctx.translate(view.x, view.y); ctx.scale(k, k);
      E.forEach(function (e) {
        if (!show[e.type] || !visible(e.a) || !visible(e.b)) return;
        var a = N[e.a], b = N[e.b];
        if (Math.max(a.x, b.x) < x0 - margin || Math.min(a.x, b.x) > x1 + margin ||
            Math.max(a.y, b.y) < y0 - margin || Math.min(a.y, b.y) > y1 + margin) return;
        ctx.lineWidth = (e.type === 'parent' ? 1.7 : e.type === 'link' ? 1.5 : 1.1) / view.k;
        ctx.strokeStyle = mu;
        var lit = !focusSet || (focusSet.has(e.a) && focusSet.has(e.b) && (N[e.a] === focus || N[e.b] === focus));
        ctx.globalAlpha = (e.type === 'parent' ? 0.84 : 0.34) * (lit ? 1 : 1 - 0.88 * focusAmt);
        ctx.setLineDash(e.type === 'link' ? [6 / view.k, 4 / view.k] : []);
        var curve = e.type === 'link' && structural.has(Math.min(e.a, e.b) + ':' + Math.max(e.a, e.b));
        var kx = (a.x + b.x) / 2, ky = (a.y + b.y) / 2;
        if (curve) {
          var ed = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          kx -= (b.y - a.y) * 18 / ed; ky += (b.x - a.x) * 18 / ed;
        }
        ctx.beginPath(); ctx.moveTo(a.x, a.y);
        if (curve) ctx.quadraticCurveTo(kx, ky, b.x, b.y); else ctx.lineTo(b.x, b.y);
        ctx.stroke();
        if (e.type !== 'tag') {
          var from = b, to = a;
          var dx = to.x - (curve ? kx : from.x), dy = to.y - (curve ? ky : from.y), d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, tx = to.x - ux * (rr(to) + 1), ty = to.y - uy * (rr(to) + 1), L = 8 / Math.max(view.k, 0.6);
          ctx.globalAlpha = (e.type === 'link' ? 0.48 : 0.8) * (lit ? 1 : 1 - 0.88 * focusAmt); ctx.fillStyle = mu; ctx.beginPath(); ctx.moveTo(tx, ty);
          ctx.lineTo(tx - ux * L + uy * L * 0.45, ty - uy * L - ux * L * 0.45); ctx.lineTo(tx - ux * L - uy * L * 0.45, ty - uy * L + ux * L * 0.45); ctx.closePath(); ctx.fill();
        }
      });
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      N.forEach(function (n, i) {
        if (!visible(i) || n.x < x0 - margin || n.x > x1 + margin || n.y < y0 - margin || n.y > y1 + margin) return;
        ctx.globalAlpha = !focusSet || focusSet.has(i) ? 1 : 1 - 0.85 * focusAmt;
        var r = rr(n), fill = n.kind === 'tag' ? n.color : n.kind === 'root' ? tl : n.kind === 'tab' ? tabFill : fg;
        if (c.glow > 0) {
          var halo = r + 8 / view.k, gradient = ctx.createRadialGradient(n.x, n.y, r, n.x, n.y, halo);
          gradient.addColorStop(0, fill);
          gradient.addColorStop(1, 'transparent');
          var nodeAlpha = ctx.globalAlpha;
          ctx.globalAlpha = nodeAlpha * c.glow;
          ctx.fillStyle = gradient;
          ctx.fillRect(n.x - halo, n.y - halo, 2 * halo, 2 * halo);
          ctx.globalAlpha = nodeAlpha;
        }
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 6.2832);
        ctx.fillStyle = fill;
        ctx.fill();
        if (n === focus && focusAmt > 0.02) {
          ctx.globalAlpha = focusAmt; ctx.lineWidth = 1.6 / view.k; ctx.strokeStyle = tl;
          ctx.beginPath(); ctx.arc(n.x, n.y, rr(n) + 4 / view.k, 0, 6.2832); ctx.stroke();
        }
        if (i === kb && cvFocused) {
          ctx.globalAlpha = 1; ctx.lineWidth = 2.4 / view.k; ctx.strokeStyle = tl;
          ctx.beginPath(); ctx.arc(n.x, n.y, rr(n) + 7 / view.k, 0, 6.2832); ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;
      /* 11px at and above 1.5x zoom; below that the label shrinks with the dots, whose screen size
         follows the same curve (steady past 1.5x, linear under it). */
      var labelScale = Math.min(1, k / 1.5), labelOpacity = N.length < 40 ? 1 : Math.min(1, Math.max(0, (k - 0.36) / 0.20));
      if (labelOpacity > 0) {
        ctx.font = (11 * labelScale / k) + 'px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.lineWidth = 3 * labelScale / k; ctx.strokeStyle = bg; ctx.globalAlpha = labelOpacity;
        N.forEach(function (n, i) {
          if (!visible(i) || n.x < x0 - 145 / k || n.x > x1 + 145 / k || n.y < y0 - margin || n.y > y1) return;
          ctx.globalAlpha = labelOpacity * (!focusSet || focusSet.has(i) ? 1 : 1 - 0.9 * focusAmt);
          var y = n.y + rr(n) + 2;
          ctx.direction = n.direction;
          ctx.strokeText(n.text, n.x, y);
          ctx.fillStyle = n.kind === 'tag' ? n.color : fg; ctx.fillText(n.text, n.x, y);
        });
        ctx.direction = 'inherit'; ctx.globalAlpha = 1;
      }
    }
    /* One paint at most per frame; never do a long pre-settle loop on the Home-to-Graph path. */
    function frame(now) {
      raf = 0;
      if (!cv.isConnected) { stop(); return; }
      if (document.hidden) { lastFrame = 0; return; }
      var dt = lastFrame ? Math.min(100, Math.max(0, now - lastFrame)) : STEP;
      lastFrame = now;
      var rm = reducedMotion();
      if (rm) coast = null;
      else if (coast) {
        var cdt = Math.min(32, Math.max(0, now - coast.t));
        coast.t = now;
        var decay = Math.exp(-cdt / 65), dist = 65 * (1 - decay) / view.k;
        coast.node.x += coast.x * dist; coast.node.y += coast.y * dist;
        coast.x *= decay; coast.y *= decay;
        if (Math.hypot(coast.x, coast.y) < 0.016) coast = null;
      }
      /* Elastic drag: the dot springs after the pointer instead of teleporting to it,
         so its neighbours are pulled along smoothly. */
      if (drag && drag.node && drag.moved) {
        /* Reduced motion: the dot follows the pointer directly, no elastic lag. */
        var dn = drag.node, pull = rm ? 1 : ease(dt, 45);
        dn.x += (drag.tx - dn.x) * pull; dn.y += (drag.ty - dn.y) * pull;
        if (!rm) alpha = Math.max(alpha, 0.23);
      }
      if (rm) { alpha = 0; acc = 0; }
      else if (alpha > 0.025) {
        acc += dt;
        var until = performance.now() + 3, sub = touched || N.length > MAX ? 1 : 3, ran = false;
        while (acc >= STEP) {
          for (var q = 0; q < sub; q++) { step(); alpha *= touched ? 0.945 : 0.965; }
          acc -= STEP; ran = true;
          if (performance.now() >= until) { acc = 0; break; }  /* budget guard: drop the backlog, never spiral */
        }
        if (ran && !touched) fit(ease(dt, 95));
      } else acc = 0;
      var focusTarget = focus ? 1 : 0;
      if (rm) focusAmt = focusTarget;
      else if (focusAmt !== focusTarget) {
        focusAmt += (focusTarget - focusAmt) * ease(dt, 110);
        if (Math.abs(focusTarget - focusAmt) < 0.01) focusAmt = focusTarget;
      }
      if (rm) { vel.x = 0; vel.y = 0; }
      else if (!drag && !pinch && (Math.abs(vel.x) > 0.15 || Math.abs(vel.y) > 0.15)) {
        var vf = dt / STEP;
        view.x += vel.x * vf; view.y += vel.y * vf;
        var vd = Math.pow(0.92, vf); vel.x *= vd; vel.y *= vd;
      } else if (!drag) { vel.x = 0; vel.y = 0; }
      if (zt && rm) {
        view.k = zt.k; view.x = zt.px - zt.wx * zt.k; view.y = zt.py - zt.wy * zt.k; zt = null;
      } else if (zt) {
        var done = Math.abs(zt.k - view.k) < 0.002 && Math.abs(zt.px - zt.wx * zt.k - view.x) < 0.25 && Math.abs(zt.py - zt.wy * zt.k - view.y) < 0.25;
        var zf = done ? 1 : 1 - Math.pow(1 - 0.28, dt / STEP);
        view.k += (zt.k - view.k) * zf;
        view.x += (zt.px - zt.wx * view.k - view.x) * zf;
        view.y += (zt.py - zt.wy * view.k - view.y) * zf;
        if (done) zt = null;
      }
      updateZone();
      draw();
      if (alpha > 0.025 || coast || zt || focusAmt !== focusTarget ||
          (drag && drag.node && drag.moved && !rm) ||
          (!drag && (Math.abs(vel.x) > 0.15 || Math.abs(vel.y) > 0.15))) wake();
    }
    function wake() { if (!raf && cv.isConnected && !document.hidden) raf = requestAnimationFrame(frame); }
    function leaving() { if (location.hash !== '#/graph') stop(); }
    function onMotion() {
      if (reducedMotion()) {
        coast = null; vel.x = 0; vel.y = 0;
        if (zt) { view.k = zt.k; view.x = zt.px - zt.wx * zt.k; view.y = zt.py - zt.wy * zt.k; zt = null; }
        alpha = Math.max(alpha, 0.35); settle();
      }
      wake();
    }
    if (motionQuery && motionQuery.addEventListener) motionQuery.addEventListener('change', onMotion);
    function stop() {
      if (motionQuery && motionQuery.removeEventListener) motionQuery.removeEventListener('change', onMotion);
      if (raf) cancelAnimationFrame(raf);
      raf = 0; if (ro) ro.disconnect(); themeWatch.disconnect(); closeMenu(); window.removeEventListener('hashchange', leaving);
      if (zone) zone.className = 'gzone';
      if (stopView === stop) { stopView = null; liveWake = null; }
    }
    stopView = stop; liveWake = wake;
    window.addEventListener('hashchange', leaving);
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { if (cv.isConnected) { size(); wake(); } else stop(); });
      ro.observe(cv);
    }
    if (reducedMotion()) settle();
    size(); draw(); wake();

    function pos(ev) { var r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    function world(p) { return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k }; }
    function hit(p) {
      var w = world(p), best = null, bd = 1e9;
      N.forEach(function (n, i) { if (!visible(i)) return; var dx = n.x - w.x, dy = n.y - w.y, d = Math.sqrt(dx * dx + dy * dy); if (d < rr(n) + 16 / view.k && d < bd) { bd = d; best = n; } });
      return best;
    }
    function clamp(k) { return Math.max(0.1, Math.min(3, k)); }
    /* The strip glows while a dot is being dragged and burns brighter once the pointer
       or the dot itself is inside it; releasing there isolates, anywhere else is a plain drag. */
    function inZone() {
      if (!drag || !drag.node || !drag.moved) return false;
      return drag.py <= ZONE_H || drag.node.y * view.k + view.y <= ZONE_H;
    }
    var zoneCls = 'gzone';
    function updateZone() {
      if (!zone) return;
      var cls = 'gzone' + (drag && drag.node && drag.moved ? ' on' + (inZone() ? ' hot' : '') : '');
      if (cls !== zoneCls) { zoneCls = cls; zone.className = cls; }
    }
    function releaseNode(stamp, glide) {
      if (drag && drag.node && drag.moved) {
        drag.node.vx = 0; drag.node.vy = 0;
        /* Coasting tracks a recent flick, not a finger that paused before lifting. */
        var age = stamp - drag.lastMove, factor = Math.min(1, Math.max(0, (110 - age) / 55));
        if (glide && !reducedMotion() && factor * Math.hypot(drag.sx, drag.sy) >= 0.016) {
          coast = { node: drag.node, x: drag.sx * factor, y: drag.sy * factor, t: performance.now() };
        }
        alpha = reducedMotion() ? 0 : Math.max(alpha, 0.20);
      }
    }
    cv.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 || pts.size >= 2) return;
      if (!W) size();
      if (!touched) alpha = Math.min(alpha, 0.22);
      touched = true;
      var p = pos(ev);
      cv.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, p);
      vel.x = 0; vel.y = 0; zt = null; coast = null;
      if (pts.size === 2) {
        var [a, b] = pts.values(), d = Math.hypot(a.x - b.x, a.y - b.y);
        pinch = { d: d, k: view.k, anchor: world({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) };
        releaseNode(ev.timeStamp, false); drag = null; lastTap = null; mousePair = false; setFocus(null); wake(); return;
      }
      var n = hit(p), w = world(p);
      if (n) kb = N.indexOf(n);
      setFocus(n);
      drag = { pointer: ev.pointerId, node: n, x: p.x, y: p.y, vx: view.x, vy: view.y, lx: p.x, ly: p.y,
        threshold: n ? (ev.pointerType === 'mouse' ? 1 : 4) : (ev.pointerType === 'mouse' ? 4 : 10),
        sx: 0, sy: 0, sample: ev.timeStamp,
        lastMove: -Infinity, moved: false, px: p.x, py: p.y, ox: n ? n.x - w.x : 0, oy: n ? n.y - w.y : 0,
        tx: n ? n.x : 0, ty: n ? n.y : 0 };
      wake();   /* answer the grab at once, even if the loop had gone to sleep */
    });
    function moveDrag(p, stamp, isRelease) {
      drag.px = p.x; drag.py = p.y;
      var dx0 = p.x - drag.x, dy0 = p.y - drag.y;
      if (!drag.moved && (drag.node ? Math.abs(dx0) + Math.abs(dy0) : Math.hypot(dx0, dy0)) <= drag.threshold) return;
      drag.moved = true;
      if (drag.node) {
        var w = world(p);
        /* Preserve the grab point as the spring target; frame() eases the dot after it. */
        if (!isRelease) {
          var dt = Math.max(8, stamp - drag.sample), dx = (p.x - drag.lx) / dt, dy = (p.y - drag.ly) / dt;
          var scale = Math.max(1, Math.hypot(dx, dy) / 0.38);
          drag.sx = dx / scale; drag.sy = dy / scale;
          drag.lx = p.x; drag.ly = p.y; drag.sample = drag.lastMove = stamp;
        }
        drag.tx = w.x + drag.ox; drag.ty = w.y + drag.oy;
        alpha = Math.max(alpha, 0.23);
      } else {
        view.x = drag.vx + p.x - drag.x; view.y = drag.vy + p.y - drag.y;
        if (!isRelease) {
          vel.x = 0.6 * vel.x + 0.4 * (p.x - drag.lx); vel.y = 0.6 * vel.y + 0.4 * (p.y - drag.ly);
          drag.lx = p.x; drag.ly = p.y; drag.lastMove = stamp;
        }
      }
      wake();
    }
    cv.addEventListener('pointermove', function (ev) {
      if (!pts.has(ev.pointerId)) {
        if (ev.pointerType === 'mouse' && !ev.buttons) {
          var hn = hit(pos(ev)); setFocus(hn);
          cv.style.cursor = hn ? 'pointer' : '';
        }
        return;
      }
      var p = pos(ev); pts.set(ev.pointerId, p);
      if (pinch && pts.size === 2) {
        var [a, b] = pts.values(), d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        if (!d) return;
        if (!pinch.d) { pinch.d = d; pinch.anchor = world({ x: cx, y: cy }); }
        var k = clamp(pinch.k * d / pinch.d);
        view.k = k; view.x = cx - pinch.anchor.x * k; view.y = cy - pinch.anchor.y * k; wake(); return;
      }
      if (drag && drag.pointer === ev.pointerId) moveDrag(p, ev.timeStamp, false);
    });
    var lastTap = null, mousePair = false;
    function up(ev) {
      if (!pts.delete(ev.pointerId)) return;
      if (pts.size < 2) pinch = null;
      if (!drag || drag.pointer !== ev.pointerId) return;
      var canceled = ev.type !== 'pointerup';
      if (!canceled) moveDrag(pos(ev), ev.timeStamp, true);
      var was = drag, drop = !canceled && inZone();
      if (drop) {
        drag = null; updateZone();
        if (ev.pointerType !== 'mouse') setFocus(cvFocused && kb >= 0 ? N[kb] : null);
        vel.x = 0; vel.y = 0; lastTap = null; mousePair = false;
        applyIsolation(was.node.key, true);
        return;
      }
      releaseNode(ev.timeStamp, !canceled); drag = null; updateZone();
      if (ev.pointerType !== 'mouse') setFocus(cvFocused && kb >= 0 ? N[kb] : null);
      if (canceled || ev.timeStamp - was.lastMove > 80) { vel.x = 0; vel.y = 0; }
      mousePair = false;
      if (canceled || was.moved) lastTap = null;
      else if (was.node) { lastTap = null; U.go(was.node.link); return; }
      else {
        var p = pos(ev), prev = lastTap;
        var near = prev && prev.type === ev.pointerType && Math.hypot(p.x - prev.x, p.y - prev.y) <= 28;
        lastTap = { x: p.x, y: p.y, time: ev.timeStamp, type: ev.pointerType };
        if (ev.pointerType === 'mouse') mousePair = !!near;
        else if (near && ev.timeStamp - prev.time <= 420) { lastTap = null; recenter(); }
      }
      wake();
    }
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('lostpointercapture', up);
    /* Let the desktop browser honor its native double-click interval. Touch's
       compatibility dblclick must not recenter twice. Both taps must be empty. */
    cv.addEventListener('dblclick', function () {
      if (!mousePair || pts.size) return;
      mousePair = false; lastTap = null; recenter();
    });
    cv.addEventListener('pointerleave', function () {
      if (!drag) { setFocus(cvFocused && kb >= 0 ? N[kb] : null); cv.style.cursor = ''; }
    });
    cv.addEventListener('focus', function () {
      cvFocused = true;
      if (kb < 0 || !visible(kb)) selectKb(firstVisible());
      else { setFocus(N[kb]); announce(); }
      wake();
    });
    cv.addEventListener('blur', function () { cvFocused = false; wake(); });
    cv.addEventListener('keydown', function (ev) {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      var k = ev.key, handled = true;
      var dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (dirs[k]) {
        if (kb < 0 || !visible(kb)) selectKb(firstVisible());
        else {
          var nx = spatialNext(N, kb, dirs[k][0], dirs[k][1], visible);
          if (nx >= 0) selectKb(nx); else announce();
        }
      } else if (k === ']' || k === '[') {
        var vis = [];
        N.forEach(function (n, i) { if (visible(i)) vis.push(i); });
        if (vis.length) {
          var at = vis.indexOf(kb);
          selectKb(vis[(at + (k === ']' ? 1 : -1) + vis.length) % vis.length]);
        }
      } else if (k === 'Home') selectKb(firstVisible());
      else if (k === 'End') { var last = firstVisible(); N.forEach(function (n, i) { if (visible(i)) last = i; }); selectKb(last); }
      else if (k === 'Enter' || k === ' ') {
        if (kb >= 0 && visible(kb)) U.go(N[kb].link); else handled = false;
      } else if (k === '+' || k === '=' || k === '-' || k === '_') {
        var f = (k === '+' || k === '=') ? 1.25 : 1 / 1.25;
        viewTo(clamp((zt ? zt.k : view.k) * f), W / 2, H / 2, (W / 2 - view.x) / view.k, (H / 2 - view.y) / view.k);
      } else if (k === '0') recenter();
      else if (k === 'i' || k === 'I') { if (kb >= 0 && visible(kb)) applyIsolation(N[kb].key, true); else handled = false; }
      else if (k === 'Escape' && !ev.repeat) {
        if (iso) clearIsolation();
        else if (kb >= 0) { kb = -1; setFocus(null); announce(); wake(); }
        else handled = false;
      } else handled = false;
      if (handled) { ev.preventDefault(); ev.stopPropagation(); }
    });
    cv.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      if (pts.size) return;
      if (!W) size();
      if (!touched) alpha = Math.min(alpha, 0.22);
      touched = true; vel.x = 0; vel.y = 0;
      var p = pos(ev), w = world(p), k0 = zt ? zt.k : view.k, k = clamp(k0 * (ev.deltaY < 0 ? 1.12 : 1 / 1.12));
      zt = { k: k, px: p.x, py: p.y, wx: w.x, wy: w.y }; wake();
    }, { passive: false });
    return function () { if (focus) { var n = focus; focus = null; setFocus(n); } wake(); };
  }

  U.graphMotion = { stepMs: STEP_MS, ease: function (dt, tau) { return 1 - Math.exp(-dt / tau); },
    reduced: reducedMotion, next: spatialNext };
  U.graphIsolation = { set: isolationSet, zoneHeight: ZONE_H };
  U.graphRender = render;
})();
