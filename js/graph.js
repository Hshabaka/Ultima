/* Ultima Graph: a map of how things connect. Read only, nothing is written.
   Dots:  the root (Home), its tabs, all pages and any line that is tagged or linked, plus every tag.
   Lines between dots:
     Parent    an arrow from a parent (Home, a tab or a page) to each of its children
     Reference  an arrow back from the referenced page to the page containing the field or block
     Tag       a tagged line and its tag
   Slash blocks without children, tags or links are left out.
   Big trees: only optional dots can be trimmed. The layout stops by itself when it settles
   (and when the page is left or hidden), so it does not drain the battery.
   Tap a dot: opens that tab, page or tag. Drag a dot to move it, drag the background to pan, pinch or wheel to zoom. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var MAX = 300;
  /* Which tasks the map shows: all (default), none, or only the ones not done yet. Kept on this device. */
  var TKEY = 'ultima.graph.tasks', TMODES = ['all', 'none', 'open'];
  function taskMode() { try { var v = localStorage.getItem(TKEY); return TMODES.indexOf(v) >= 0 ? v : 'all'; } catch (e) { return 'all'; } }
  function setTaskMode(v) { try { localStorage.setItem(TKEY, v); } catch (e) { /* storage blocked */ } }

  /* One of each for the whole app: a render replaces them, so revisiting the page never stacks them up. */
  var liveWake = null, ro = null;
  var RKEY = 'ultima.graph.relations';
  function relationMode() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(RKEY)); } catch (e) { /* storage blocked */ }
    return { parent: saved?.parent !== false, link: saved?.link !== false, tag: saved?.tag !== false };
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && liveWake) liveWake(); });

  async function build(mode) {
    var tree = await U.tree.load(), defs = await U.tags.list(), byTag = {};
    defs.forEach(function (d) { byTag[d.id] = d; });
    var recs = await U.data.list(U.tags.TDIR), tdata = {};
    recs.forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    var live = {}, kids = {}, hide = {};
    Object.keys(tree.nodes).forEach(function (id) {
      var n = tree.nodes[id];
      if (n.deleted || n._recovered) return;
      var ok = true, p = n, g = 0;
      while (p && p.parent && g++ < 1000) { p = tree.nodes[p.parent]; if (!p || p.deleted) { ok = false; break; } }
      if (!ok) return;
      live[id] = n;
    });
    /* Home tabs are the first level under Home: top-level pages hang on their tab (no tab field = Not defined). */
    var tabs = U.home && U.home.load ? await U.home.load() : [];
    /* Task lines are the same ones the Tasks page lists. A hidden task drops out; its other children stay as dots but get no Parent line, since nothing in the data connects them to anyone else. */
    if (mode !== 'all' && U.tasksHub && U.tasksHub.buildFrom) {
      U.tasksHub.buildFrom(tree, defs, tdata, tabs).forEach(function (t) {
        if (live[t.id] && (mode === 'none' || t.done)) hide[t.id] = 1;
      });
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
      if (kids[id] || U.outline.isRealPage(n)) need[id] = 1;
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
      add({ key: 'n' + id, id: id, kind: 'page', required: U.outline.isRealPage(n), label: n.title || 'Untitled', link: 'p/' + id });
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
    if (nodes.length > MAX) {
      var keep = [], optional = [];
      nodes.forEach(function (n) { (n.required || n.kind === 'root' || n.kind === 'tab' ? keep : optional).push(n); });
      optional.sort(function (a, b) { return b.deg - a.deg; });
      nodes = keep.concat(optional.slice(0, Math.max(0, MAX - keep.length)));
    }
    /* rebuild index and edges (works for capped and uncapped) */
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
    return { nodes: nodes, edges: E, current: null };
  }

  function css(name, fb) { var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fb; }

  async function render(box) {
    var wrap = el('div', null, 'gwrap');
    var bar = el('div', null, 'gbar');
    var show = relationMode(), chips = {};
    [['parent', 'Parent'], ['link', 'Reference'], ['tag', 'Tags']].forEach(function (p) {
      var b = el('button', p[1], 'gchip' + (show[p[0]] ? ' on' : '')); b.type = 'button'; b.disabled = true; chips[p[0]] = b;
      b.setAttribute('aria-pressed', String(show[p[0]]));
      b.addEventListener('click', function () {
        show[p[0]] = !show[p[0]];
        try { localStorage.setItem(RKEY, JSON.stringify(show)); } catch (e) { /* storage blocked */ }
        b.classList.toggle('on', show[p[0]]); b.setAttribute('aria-pressed', String(show[p[0]])); draw();
      });
      bar.appendChild(b);
    });
    /* One icon, same round look as the other icons: opens a small list for which tasks the map shows. The choice is kept on this device. */
    var mode = taskMode(), NS = 'http://www.w3.org/2000/svg';
    var tb = el('button', null, 'rbtn gtask'); tb.type = 'button'; tb.setAttribute('aria-haspopup', 'menu'); tb.setAttribute('aria-expanded', 'false');
    tb.setAttribute('aria-label', 'Tasks in the graph'); tb.title = 'Tasks in the graph';
    var sv = document.createElementNS(NS, 'svg');
    ['viewBox', '0 0 24 24', 'fill', 'none', 'stroke', 'currentColor', 'stroke-width', '1.8', 'stroke-linecap', 'round', 'stroke-linejoin', 'round', 'aria-hidden', 'true'].forEach(function (v, i, a) { if (i % 2 === 0) sv.setAttribute(v, a[i + 1]); });
    ['M4 6.5l1.6 1.6L8.5 5', 'M4 14.5l1.6 1.6 2.9-3.1', 'M12 6.5h8', 'M12 14.5h8', 'M4 20h16'].forEach(function (d) { var pa = document.createElementNS(NS, 'path'); pa.setAttribute('d', d); sv.appendChild(pa); });
    tb.appendChild(sv);
    var dot = el('span', null, 'gtdot'); tb.appendChild(dot);
    var menu = el('div', null, 'gtmenu'); menu.hidden = true; menu.setAttribute('role', 'menu');
    var opts = {};
    [['all', 'All tasks'], ['none', 'Hide tasks'], ['open', 'Remaining only']].forEach(function (p) {
      var o = el('button', p[1], 'gtopt'); o.type = 'button'; o.setAttribute('role', 'menuitemradio'); opts[p[0]] = o;
      o.addEventListener('click', function () {
        closeMenu();
        if (p[0] === mode) return;
        setTaskMode(p[0]);
        U.refresh();                      /* draw the page again, the same way a visit does */
      });
      menu.appendChild(o);
    });
    function mark() {
      Object.keys(opts).forEach(function (k) { opts[k].classList.toggle('on', k === mode); opts[k].setAttribute('aria-checked', String(k === mode)); });
      dot.hidden = mode === 'all';
      tb.title = 'Tasks in the graph: ' + (mode === 'all' ? 'all' : mode === 'none' ? 'hidden' : 'remaining only');
    }
    function closeMenu() { menu.hidden = true; tb.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); }
    function away(ev) { if (!menu.contains(ev.target) && !tb.contains(ev.target)) closeMenu(); }
    function esc(ev) { if (ev.key === 'Escape') closeMenu(); }
    tb.addEventListener('click', function () {
      if (!menu.hidden) { closeMenu(); return; }
      menu.hidden = false; tb.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true);
    });
    mark();
    bar.appendChild(tb); bar.appendChild(menu);
    var cv = el('canvas', null, 'gcv');
    var cap = el('p', 'Loading\u2026', 'gcap');
    wrap.appendChild(bar); wrap.appendChild(cv); wrap.appendChild(cap);
    box.appendChild(wrap);
    var G = await build(mode);
    var N = G.nodes, E = G.edges;
    var structural = new Set(E.filter(function (e) { return e.type === 'parent'; }).map(function (e) {
      return Math.min(e.a, e.b) + ':' + Math.max(e.a, e.b);
    }));
    if (!N.length) { cap.textContent = 'Nothing to connect yet.'; cv.hidden = true; return; }
    cap.hidden = true;                                       /* no count strip: the map takes the space */

    /* start positions: spread on a ring, repeatable */
    N.forEach(function (n, i) { var a = i * 2.399963, r = 14 * Math.sqrt(i + 1); n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; n.vx = 0; n.vy = 0; n.r = n.kind === 'root' ? 10 : n.kind === 'tab' ? 8 : n.kind === 'tag' ? 6 : 4 + Math.min(7, Math.sqrt(n.deg) * 2); });
    var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = Math.min(2, window.devicePixelRatio || 1);
    var view = { x: 0, y: 0, k: 1 }, alpha = 1, running = false, drag = null, moved = 0;
    var pts = {}, pinch = null, sel = null, touched = false;

    function size() {
      var r = cv.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    /* where the whole map sits centered: the zoom and the map point that belongs at the middle of the canvas */
    /* the canvas runs to the bottom of the screen, under the floating icons: the map centers in the safe area above them */
    function padBottom() {
      var bb = document.getElementById('bbar');
      if (!bb || !bb.offsetHeight) return 16;
      return Math.max(16, cv.getBoundingClientRect().bottom - bb.getBoundingClientRect().top + 24);
    }
    function fitTarget() {
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, pad = padBottom();
      N.forEach(function (n) { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
      var w = Math.max(60, x1 - x0), h = Math.max(60, y1 - y0);
      return { k: Math.max(0.1, Math.min(2.2, Math.min((W - 150) / w, (H - pad - 16) / h))), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, px: W / 2, py: (H - pad) / 2 };
    }
    function fit() {
      var t = fitTarget();
      view.k = t.k; view.x = t.px - t.cx * view.k; view.y = t.py - t.cy * view.k;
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
        for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) repel(N[i], N[j]);
      } else {
        /* Forces beyond 300 px are zero. Compare only points in neighboring grid cells. */
        var cells = new Map();
        N.forEach(function (p) {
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
        a = N[e.a]; b = N[e.b]; dx = b.x - a.x; dy = b.y - a.y; d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        /* Tighten only the stretched springs attached to the dot being dragged. */
        f = (d - (e.type === 'tag' ? 70 : 50)) * 0.03;
        if (f > 0 && drag && drag.tx != null && (a === drag.node || b === drag.node)) f *= 1.15;
        dx = dx / d * f; dy = dy / d * f;
        a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy;
      });
      var e2 = 0;
      N.forEach(function (p) {
        p.vx -= p.x * 0.004; p.vy -= p.y * 0.004;
        if (p === (drag && drag.node)) { p.vx = 0; p.vy = 0; return; }
        p.vx *= 0.8; p.vy *= 0.8;
        if (p.vx > 6) p.vx = 6; else if (p.vx < -6) p.vx = -6; if (p.vy > 6) p.vy = 6; else if (p.vy < -6) p.vy = -6;
        p.x += p.vx * alpha; p.y += p.vy * alpha; e2 += p.vx * p.vx + p.vy * p.vy;
      });
      return e2 / N.length;
    }
    /* dots grow with the zoom only up to 1.5x, so zooming in does not turn them into huge discs */
    function rr(n) { return view.k > 1.5 ? n.r * 1.5 / view.k : n.r; }
    function draw() {
      var fg = css('--fg', '#1b1c1e'), mu = css('--muted', '#5a5d62'), tl = css('--teal', '#0b625b'), bg = css('--bg', '#f3f3f1');
      var tabFill = 'color-mix(in srgb, ' + tl + ' 76%, ' + bg + ')';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.translate(view.x, view.y); ctx.scale(view.k, view.k);
      E.forEach(function (e) {
        if (!show[e.type]) return;
        var a = N[e.a], b = N[e.b];
        ctx.lineWidth = (e.type === 'parent' ? 1.7 : e.type === 'link' ? 1.5 : 1.1) / view.k;
        ctx.strokeStyle = mu; ctx.globalAlpha = e.type === 'parent' ? 0.84 : 0.34;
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
          ctx.globalAlpha = e.type === 'link' ? 0.48 : 0.8; ctx.fillStyle = mu; ctx.beginPath(); ctx.moveTo(tx, ty);
          ctx.lineTo(tx - ux * L + uy * L * 0.45, ty - uy * L - ux * L * 0.45); ctx.lineTo(tx - ux * L - uy * L * 0.45, ty - uy * L + ux * L * 0.45); ctx.closePath(); ctx.fill();
        }
      });
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      N.forEach(function (n) {
        ctx.beginPath(); ctx.arc(n.x, n.y, rr(n), 0, 6.2832);
        ctx.fillStyle = n.kind === 'tag' ? n.color : n.kind === 'root' || n.kind === 'tab' ? tl : fg;
        if (n.kind === 'tab') ctx.fillStyle = tabFill;  /* shade of Home, opaque so lines do not show through */
        ctx.fill();
        if (n === sel || (G.current && n.kind === 'page' && G.current === n.id)) { ctx.lineWidth = 2 / view.k; ctx.strokeStyle = tl; ctx.beginPath(); ctx.arc(n.x, n.y, rr(n) + 3, 0, 6.2832); ctx.stroke(); }
      });
      if (view.k > 0.7 || N.length < 40) {
        ctx.font = (11 / Math.max(view.k, 0.9)) + 'px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        N.forEach(function (n) {
          var t = n.label.length > 22 ? n.label.slice(0, 21) + '\u2026' : n.label;
          ctx.lineWidth = 3 / view.k; ctx.strokeStyle = bg; ctx.strokeText(t, n.x, n.y + rr(n) + 2);
          ctx.fillStyle = n.kind === 'tag' ? n.color : fg; ctx.fillText(t, n.x, n.y + rr(n) + 2);
        });
      }
    }
    var frames = 0;
    var vel = { x: 0, y: 0 }, zt = null;
    /* One animation loop at the screen's own rate. It draws once per frame, eases everything (dragged dot, pan, zoom)
       and stops by itself when the map is still, the page is left or the app is hidden. Any touch wakes it again. */
    function frame() {
      if (!cv.isConnected || document.hidden) { running = false; return; }
      step(); var busy = !!drag || !!pinch;
      alpha = Math.max(0.02, alpha * 0.99);
      frames++;
      if (drag && drag.node && drag.tx != null) {                    /* the dragged dot follows the finger smoothly */
        var dn = drag.node; dn.x += (drag.tx - dn.x) * 0.3; dn.y += (drag.ty - dn.y) * 0.3;
      }
      if (!drag && (Math.abs(vel.x) > 0.15 || Math.abs(vel.y) > 0.15)) {   /* the pan keeps gliding a little after release */
        view.x += vel.x; view.y += vel.y; vel.x *= 0.92; vel.y *= 0.92; busy = true;
      } else if (!drag) { vel.x = 0; vel.y = 0; }
      if (zt) {
        view.k += (zt.k - view.k) * 0.28; view.x = zt.px - zt.wx * view.k; view.y = zt.py - zt.wy * view.k;
        if (Math.abs(zt.k - view.k) < 0.002) zt = null; else busy = true;
      }
      draw();
      if (!busy && alpha < 0.05 && frames > 10) { running = false; return; }
      requestAnimationFrame(frame);
    }
    function wake() { if (!running && cv.isConnected) { running = true; requestAnimationFrame(frame); } }
    liveWake = wake;

    size(); fit();
    if (window.ResizeObserver) {
      if (ro) ro.disconnect();
      ro = new ResizeObserver(function () { if (!cv.isConnected) return; size(); if (!touched) fit(); draw(); });
      ro.observe(cv);
    }
    setTimeout(function () { size(); if (!touched) fit(); draw(); }, 60);
    /* settle without animation first for small maps, so there is something steady to look at at once */
    for (var s = 0, warm = N.length > MAX ? 4 : 220; s < warm; s++) { step(); alpha = Math.max(0.05, alpha * 0.985); }
    fit(); alpha = 0.05; draw();
    Object.keys(chips).forEach(function (key) { chips[key].disabled = false; });
    wake();

    function pos(ev) { var r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    function world(p) { return { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k }; }
    function hit(p) {
      var w = world(p), best = null, bd = 1e9;
      N.forEach(function (n) { var dx = n.x - w.x, dy = n.y - w.y, d = Math.sqrt(dx * dx + dy * dy); if (d < rr(n) + 16 / view.k && d < bd) { bd = d; best = n; } });
      return best;
    }
    cv.addEventListener('pointerdown', function (ev) {
      touched = true; cv.setPointerCapture(ev.pointerId); pts[ev.pointerId] = pos(ev);
      var ids = Object.keys(pts);
      if (ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]]; var pd = Math.hypot(a.x - b.x, a.y - b.y); pinch = pd > 0 ? { d: pd, k: view.k } : null; drag = null; return; } /* d=0 would divide by zero below */
      var p = pos(ev), n = hit(p); moved = 0;
      vel.x = 0; vel.y = 0; zt = null;
      drag = { node: n, x: p.x, y: p.y, vx: view.x, vy: view.y, lx: p.x, ly: p.y, tx: null, ty: null };
      wake();
    });
    cv.addEventListener('pointermove', function (ev) {
      if (!pts[ev.pointerId]) return;
      pts[ev.pointerId] = pos(ev);
      if (pinch && Object.keys(pts).length === 2) {
        var ids = Object.keys(pts), a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        if (!d || !pinch.d) return; /* both fingers on one point: no scale, and NaN would stick in view.k */
        var k = Math.max(0.15, Math.min(3, pinch.k * d / pinch.d)), w = world({ x: cx, y: cy });
        view.k = k; view.x = cx - w.x * k; view.y = cy - w.y * k; wake(); return;
      }
      if (!drag) return;
      var p = pos(ev); moved = Math.max(moved, Math.abs(p.x - drag.x) + Math.abs(p.y - drag.y));
      if (drag.node && moved > 4) { var w2 = world(p); drag.tx = w2.x; drag.ty = w2.y; alpha = Math.max(alpha, 0.35); wake(); }
      else if (!drag.node) {
        view.x = drag.vx + p.x - drag.x; view.y = drag.vy + p.y - drag.y;
        vel.x = 0.6 * vel.x + 0.4 * (p.x - drag.lx); vel.y = 0.6 * vel.y + 0.4 * (p.y - drag.ly); drag.lx = p.x; drag.ly = p.y; wake();
      }
    });
    var lastTap = 0;
    function up(ev) {
      var was = drag; delete pts[ev.pointerId];
      if (Object.keys(pts).length < 2) pinch = null;
      if (was && was.node && moved <= 4) { sel = was.node; draw(); U.go(was.node.link); }
      if (was && !was.node && moved <= 4) {
        vel.x = 0; vel.y = 0;
        /* a second tap on empty space soon after the first glides the whole map back to the middle */
        var now = Date.now();
        if (lastTap && now - lastTap < 350) { var t = fitTarget(); zt = { k: t.k, px: t.px, py: t.py, wx: t.cx, wy: t.cy }; lastTap = 0; }
        else lastTap = now;
      }
      drag = null; wake();
    }
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', function (ev) {
      ev.preventDefault(); touched = true;
      var p = pos(ev), w = world(p), k0 = zt ? zt.k : view.k, k = Math.max(0.15, Math.min(3, k0 * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
      zt = { k: k, px: p.x, py: p.y, wx: w.x, wy: w.y }; wake();
    }, { passive: false });
  }

  U.register({ id: 'graph', title: 'Graph', parent: 'home', render: render });
})();
