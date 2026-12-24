/* Read-only Graph model: visible nodes and typed edges, independent from canvas and motion. */
(function () {
  'use strict';
  var U = window.Ultima, MAX = 300;

  async function build(mode, origin) {
    var [tree, defs, recs, tabs] = await Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR),
      U.home && U.home.load ? U.home.load() : []]);
    var tdata = {};
    recs.forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    return buildFrom(tree, defs, tdata, tabs, mode, origin);
  }

  function buildFrom(tree, defs, tdata, tabs, mode, origin) {
    var byTag = {};
    defs.forEach(function (d) { byTag[d.id] = d; });
    var live = {}, kids = {}, hide = {};
    Object.keys(tree.nodes).forEach(function (id) {
      if (tree.visible(id)) live[id] = tree.nodes[id];
    });
    /* Task lines are the same ones the Tasks page lists. A hidden task drops out; its other children stay as dots but get no Parent line, since nothing in the data connects them to anyone else. */
    if (mode !== 'all') {
      U.tasksModel.buildFrom(tree, defs, tdata, tabs).forEach(function (t) {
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
    var locations = U.tree.locationIndex(tabs), tasksKey = U.tree.tasksSource.route;
    function topKey(n) { return locations.forTab(n.tab).route || 'root'; }
    var need = {}, links = [], tagEdges = [], seen = new Set();
    function page(id) {
      var td = tdata[id];
      return U.outline.isRealPage(live[id], td && td.tags.some(function (t) { return !!byTag[t]; }));
    }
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
      if (sourcePath.has(id) || kids[id] || page(id)) need[id] = 1;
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
    var sources = tabs.filter(function (t) { return t.id !== U.tree.tasksSource.id; }).map(function (t) {
      return locations.forTab(t.id);
    });
    if (Object.keys(need).some(function (id) { return !live[id].parent && topKey(live[id]) === tasksKey; }) ||
        links.some(function (l) { return l[0] === tasksKey; })) sources.push(U.tree.tasksSource);
    sources.forEach(function (t) { add({ key: t.route, id: t.id, kind: 'tab', label: t.name, link: t.route }); });
    Object.keys(need).forEach(function (id) {
      var n = live[id];
      add({ key: 'n' + id, id: id, kind: 'page', required: sourcePath.has(id) || page(id), label: U.pageLabel.title(n), link: 'p/' + id });
    });
    defs.forEach(function (d) { add({ key: 't' + d.id, id: d.id, kind: 'tag', label: '#' + d.name, color: d.color, link: 't/' + d.id }); });
    var edges = [];
    Object.keys(need).forEach(function (id) {
      var p = par(id);
      if (p && need[p]) edges.push({ a: idx['n' + id], b: idx['n' + p], type: 'parent' });
      else if (!p && !orphan(id)) edges.push({ a: idx['n' + id], b: idx[topKey(live[id])], type: 'parent' });
    });
    sources.forEach(function (t) { edges.push({ a: idx[t.route], b: idx['root'], type: 'parent' }); });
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
    sources.forEach(function (t) { if (map[t.route] != null) E.push({ a: map[t.route], b: map['root'], type: 'parent' }); });
    links.forEach(function (l) { if (map[l[0]] != null && map[l[1]] != null) E.push({ a: map[l[0]], b: map[l[1]], type: 'link' }); });
    tagEdges.forEach(function (e) { if (map['n' + e[0]] != null && map['t' + e[1]] != null) E.push({ a: map['n' + e[0]], b: map['t' + e[1]], type: 'tag' }); });
    nodes.forEach(function (n) { n.deg = 0; });
    E.forEach(function (e) { nodes[e.a].deg++; nodes[e.b].deg++; });
    return { nodes: nodes, edges: E, pathPinned: pathPinned };
  }

  U.graphModel = { build: build, buildFrom: buildFrom, max: MAX };
})();
