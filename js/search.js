/* Ultima Search: one box that looks through everything at once.
   It reads only (page tree, Home tabs, tag definitions, tag data); it never writes.
   What it matches (every word you type must be found, any case):
   - Home tab names
   - page and line titles
   - text typed into the line's own fields and link addresses
   - tag names on a line ("task" or "#task") and the text, number and option values of its tag fields
   - tag definitions (the tag itself, opens its tag page)
   Results: titles first, then other matches. A tap opens the matching tab or page. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var MAX = 100;

  /* Arabic-aware folding: hamza/alef variants, taa marbuta, alef maksura,
     diacritics and tatweel, and Arabic-Indic digits all match their plain form,
     so "مدرسه" finds "مَدْرَسَة" and "احمد" finds "أحمد". */
  var FOLD = { '\u0622': '\u0627', '\u0623': '\u0627', '\u0625': '\u0627', '\u0671': '\u0627',
    '\u0624': '\u0648', '\u0626': '\u064a', '\u0629': '\u0647', '\u0649': '\u064a' };
  function foldChar(c) {
    var code = c.charCodeAt(0);
    if ((code >= 0x064b && code <= 0x0652) || code === 0x0670 || code === 0x0640) return '';
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return FOLD[c] || c;
  }
  function norm(s) {
    if (U.fields && U.fields.normText) return U.fields.normText(s);
    var t = String(s == null ? '' : s).toLowerCase(), out = '';
    for (var i = 0; i < t.length; i++) out += foldChar(t[i]);
    return out;
  }
  /* norm() plus, for each kept character, its index in the original string,
     so highlighting lands on the right letters even with diacritics removed. */
  function normMap(s) {
    var t = String(s == null ? '' : s), low = t.toLowerCase(), out = '', map = [];
    for (var i = 0; i < t.length; i++) {
      var f = foldChar(low[i] || t[i]);
      for (var j = 0; j < f.length; j++) { out += f[j]; map.push(i); }
    }
    return { text: out, map: map };
  }

  function visible(tree, id) {
    if (tree.visible) return tree.visible(id);
    var n = tree.nodes[id], guard = 0;
    while (n && guard++ < 1000) {
      if (n.deleted || n._recovered) return false;
      if (!n.parent) return true;
      n = tree.nodes[n.parent];
    }
    return false;
  }

  /* Build the search index from what is on the device. */
  async function build() {
    var parts = await Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR),
      U.home && U.home.load ? U.home.load() : []]);
    var tree = parts[0], defs = parts[1], byTag = {}, tdata = {}, items = [], tabs = parts[3];
    defs.forEach(function (d) { byTag[d.id] = d; });
    parts[2].forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    /* the Home tab a page sits under: the tab of its top-level page ('' = Not defined; a deleted tab falls back to the first) */
    function tabName(path) {
      if (!tabs.length) return '';
      var top = tree.nodes[path[0]];
      if (top && top.tab === 'tasks') return 'Tasks';
      var k = top && top.tab ? top.tab : 'nd';
      var t = tabs.filter(function (x) { return x.id === k; })[0] || tabs[0];
      return t.name;
    }
    Object.keys(tree.nodes).forEach(function (id) {
      var n = tree.nodes[id];
      if (!visible(tree, id)) return;   /* deleted, recovered, or inside a deleted page */
      var td = tdata[id], tags = [], vals = [];
      if (td) {
        td.tags.forEach(function (tid) {
          var d = byTag[tid];
          if (!d) return;
          tags.push(d);
          var v = td.values && td.values[tid];
          if (v && typeof v === 'object') {
            d.fields.forEach(function (f) {
              var x = v[f.id];
              if (x == null || x === '') return;
              if (f.options && f.options.length) {
                var ids = Array.isArray(x) ? x : [x];
                ids.forEach(function (oid) { f.options.forEach(function (o) { if (o.id === oid) vals.push(o.label); }); });
              } else if (typeof x === 'string' || typeof x === 'number') vals.push(String(x));
            });
          }
        });
      }
      var extra = [];
      (n.fl || []).forEach(function (f) { if (f.value !== '') extra.push(String(f.value)); });
      if (n.url) extra.push(n.url);
      extra = extra.concat(vals);
      var path = tree.path(id);
      items.push({
        id: id, title: n.title || '', tags: tags, extra: extra,
        hay: norm(n.title), hayX: norm(extra.join(' ') + ' ' + tags.map(function (d) { return d.name + ' #' + d.name; }).join(' ')),
        tab: tabName(path),
        path: path.slice(0, -1).map(function (x) { return (tree.nodes[x] && tree.nodes[x].title) || 'Untitled'; })
      });
    });
    return { items: items, defs: defs, tabs: tabs };
  }

  function words(q) { return norm(q).split(/\s+/).filter(Boolean); }

  function run(idx, q) {
    var w = words(q), out = [];
    if (!w.length) return out;
    idx.defs.forEach(function (d) {
      var h = norm(d.name);
      if (w.every(function (x) { return h.indexOf(x.replace(/^#/, '')) >= 0; })) out.push({ kind: 'tag', def: d, score: 1 });
    });
    idx.tabs.forEach(function (t) {
      var h = norm(t.name);
      if (w.every(function (x) { return h.indexOf(x) >= 0; })) out.push({ kind: 'tab', tab: t, score: 1 });
    });
    idx.items.forEach(function (it) {
      var inT = 0;
      var ok = w.every(function (x) {
        if (it.hay.indexOf(x) >= 0) { inT++; return true; }
        if (it.hayX.indexOf(x) >= 0) return true;
        return false;
      });
      if (!ok) return;
      out.push({ kind: 'item', it: it, score: inT === w.length ? (it.hay.indexOf(w[0]) === 0 ? 3 : 2) : 1 });
    });
    out.sort(function (a, b) { return b.score - a.score || (a.kind === 'tag' ? -1 : 0); });
    return out.slice(0, MAX);
  }

  function mark(text, w) {
    var box = document.createDocumentFragment(), nm = normMap(text), low = nm.text, i = 0, pos = 0;
    while (i < low.length) {
      var best = -1, bl = 0;
      w.forEach(function (x) { var p = low.indexOf(x, i); if (p >= 0 && (best < 0 || p < best)) { best = p; bl = x.length; } });
      if (best < 0) break;
      var start = nm.map[best], end = nm.map[best + bl - 1] + 1;
      if (start > pos) box.appendChild(document.createTextNode(text.slice(pos, start)));
      box.appendChild(el('mark', text.slice(start, end)));
      pos = end; i = best + bl;
    }
    if (pos < text.length) box.appendChild(document.createTextNode(text.slice(pos)));
    return box;
  }

  function tagChip(d) {
    var c = el('span', '# ' + d.name, 'chip');
    c.style.setProperty('--c', d.color);
    c.style.setProperty('--cb', d.color + '22');
    return c;
  }

  async function render(box) {
    var wrap = el('div', null, 'srch');
    var inp = U.searchInput || el('input');
    inp.value = (history.state && history.state.searchQuery) || '';
    var list = el('div', null, 'srchres');
    var note = el('p', 'Type to search titles, text, tags and Home tabs.', 'srchnote');
    wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    var idx = await build(), t = 0;
    if (!wrap.isConnected) return;   /* a newer screen replaced this render while loading */
    function draw() {
      list.textContent = '';
      var q = inp.value, w = words(q);
      if (!w.length) { note.textContent = 'Type to search titles, text, tags and Home tabs.'; note.hidden = false; return; }
      var res = run(idx, q);
      note.hidden = res.length > 0;
      if (!res.length) { note.textContent = 'No results.'; return; }
      res.forEach(function (r) {
        var row = el('button', null, 'srow');
        row.type = 'button';
        var dot = el('span', null, 'sdot');
        var main = el('span', null, 'smain');
        var title = el('span', null, 'stitle');
        if (r.kind === 'tag') {
          dot.style.setProperty('--c', r.def.color);
          title.appendChild(mark('#' + r.def.name, w.map(function (x) { return x.replace(/^#/, ''); })));
          main.appendChild(title); main.appendChild(el('span', 'Tag', 'spath'));
          row.addEventListener('click', function () { U.go('t/' + r.def.id); });
        } else if (r.kind === 'tab') {
          title.appendChild(mark(r.tab.name, w));
          main.appendChild(title); main.appendChild(el('span', 'Home tab', 'spath'));
          row.addEventListener('click', function () { U.go('h/' + r.tab.id); });
        } else {
          var it = r.it;
          dot.style.setProperty('--c', it.tags.length ? it.tags[0].color : '#9aa0a6');
          title.appendChild(it.title ? mark(it.title, w) : document.createTextNode('Untitled'));
          main.appendChild(title);
          var sub = el('span', null, 'spath');
          sub.textContent = ['Home'].concat(it.tab ? [it.tab] : [], it.path).join(' > ');
          main.appendChild(sub);
          var extraHit = it.extra.filter(function (x) { return w.some(function (y) { return norm(x).indexOf(y) >= 0; }) && !(it.hay.indexOf(w[0]) >= 0 && w.length === 1); })[0];
          if (extraHit) { var ex = el('span', null, 'sextra'); ex.appendChild(mark(extraHit.length > 90 ? extraHit.slice(0, 90) + '\u2026' : extraHit, w)); main.appendChild(ex); }
          if (it.tags.length) { var tr = el('span', null, 'stags'); it.tags.forEach(function (d) { tr.appendChild(tagChip(d)); }); main.appendChild(tr); }
          row.addEventListener('click', function () { U.go('p/' + it.id); });
        }
        row.appendChild(dot); row.appendChild(main);
        list.appendChild(row);
      });
    }
    function saveQuery() { history.replaceState(Object.assign({}, history.state, { searchQuery: inp.value }), ''); }
    inp.oninput = function () { saveQuery(); clearTimeout(t); t = setTimeout(draw, 100); };
    inp.onkeydown = function (e) { if (e.key === 'Escape') { inp.value = ''; saveQuery(); draw(); } };
    draw();
    /* no auto focus: the keyboard opens only when the path bar is tapped */
  }

  U.searchCore = { norm: norm, words: words, run: run };
  U.register({ id: 'search', title: 'Search', parent: 'home', render: render });
})();
