/* Ultima path bar: the box at the top left of the header, e.g. Home > Work > Weekly plan.
   It only reads (the page tree, tag names, the view registry) and draws; it never changes data.
   - The page names are links; the last one identifies the current page.
   - A path with more than three parts is folded to Home > ... > Last. Tap the "..." to unfold it.
   - It is redrawn each time the page is drawn (U.refresh), so a renamed page shows its new name. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var box = document.getElementById('pathbox');
  if (!box) return;
  var open = false, shownKey = '', item = null;
  var header = document.getElementById('hbar'), right = document.getElementById('hright');
  U.itemHeader = function (next) {
    if (!item && !next) return;
    if (item) { item.tools.remove(); item.title.remove(); }
    item = next;
    if (next) header.insertBefore(next.tools, right);
    if (next && /^#[0-9a-f]{6}$/i.test(next.tint || '')) {
      document.body.style.setProperty('--item-tint', next.tint);
    } else document.body.style.removeProperty('--item-tint');
    document.body.classList.toggle('item-open', !!next);
    update();
  };
  /* On the Search page the path is the search box alone - no Home part before it.
     It is one input kept for the whole session, so a redraw of the path never loses what was typed. */
  var sin = el('input', null, 'pseg pcur psearch');
  sin.type = 'text'; sin.placeholder = 'search'; sin.autocomplete = 'off'; sin.spellcheck = false;
  sin.setAttribute('dir', 'auto'); sin.setAttribute('enterkeyhint', 'search'); sin.setAttribute('aria-label', 'Search');
  U.searchInput = sin;

  function chev() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'pchev'); s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M9 6l6 6-6 6'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
    s.appendChild(p);
    return s;
  }

  /* The parts of the path for the current address: [{ t: text, go: view or page address or null }]. */
  async function parts() {
    var h = location.hash, page = (h.match(/^#\/p\/([\w-]+)$/) || [])[1], tag = (h.match(/^#\/t\/([\w-]+)$/) || [])[1], htab = (h.match(/^#\/h\/([\w-]+)$/) || [])[1];
    var out = [{ t: 'Home', go: 'home' }];
    if (!U.session.signedIn()) return out;
    /* Search, Graph and Tags stand alone in the bar: the view name is the whole path. */
    if (U.current === 'search' || U.current === 'graph' || U.current === 'tags') return [{ t: U.views[U.current].title, go: U.current }];
    if (htab) {
      var tname = 'Not defined';
      if (U.home && U.home.load) {
        var tabs = await U.home.load();
        var td = tabs.filter(function (t) { return t.id === htab; })[0];
        if (td) tname = td.name;
      }
      out.push({ t: tname, go: 'h/' + htab });
    } else if (page) {
      var tree = await U.tree.load(), ids = tree.path(page);
      if (!ids.length) { out.push({ t: 'Missing page', go: null }); return out; }
      ids.forEach(function (id) { var n = tree.nodes[id]; out.push({ t: (n && n.title) || 'Untitled', go: 'p/' + id }); });
    } else if (tag) {
      var def = null;
      try { def = await U.tags.get(tag); } catch (e) { /* unknown tag */ }
      /* A tag page belongs to the standalone Tags view: Tags > Name, no Home part. */
      return [{ t: 'Tags', go: 'tags' }, { t: (def && def.name) || 'Tag', go: 't/' + tag }];
    } else if (U.current && U.current !== 'home' && U.views[U.current]) {
      U.path(U.current).slice(1).forEach(function (id) { out.push({ t: U.views[id].title, go: id }); });
    }
    return out;
  }

  function draw(list) {
    if (U.current === 'search' && sin.parentNode === box) return;   /* keep the focused box as it is */
    if (item && item.route === U.current && document.activeElement === item.title && item.title.parentNode === box) return;
    box.textContent = '';
    var folded = list.length > 3 && !open;
    box.classList.toggle('open', list.length > 3 && open);
    var shown = folded ? [list[0], { t: '\u2026', fold: true }, list[list.length - 1]] : list;
    shown.forEach(function (p, i) {
      if (i) box.appendChild(chev());
      var b, current = i === shown.length - 1;
      if (p.fold) {
        b = el('button', '\u2026', 'pseg pfold');
        b.title = 'Show the whole path';
        b.setAttribute('aria-label', 'Show the whole path');
        b.addEventListener('click', function () { open = true; draw(list); box.scrollLeft = box.scrollWidth; });
      } else if (current && U.current === 'search') {
        b = sin;
      } else if (current && item && item.route === U.current) {
        b = item.title;
      } else {
        b = el(p.go ? 'a' : 'span', p.t, current ? 'pseg pcur' : 'pseg');
        b.dir = 'auto';
        if (p.go) {
          b.href = p.go === 'home' ? location.pathname + location.search : '#/' + p.go;
          b.addEventListener('click', function (e) {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            U.go(p.go);
          });
        }
        if (current) b.setAttribute('aria-current', 'page');
      }
      box.appendChild(b);
    });
    box.title = list.map(function (p) { return p.t; }).join(' > ');
  }

  var seq = 0;
  async function update() {
    var my = ++seq, list;
    try { list = await parts(); } catch (e) { list = [{ t: 'Home', go: 'home' }]; }
    if (my !== seq) return;
    var key = location.hash;
    if (key !== shownKey) { open = false; shownKey = key; }
    draw(list);
    var counts = document.querySelector('#hbar .tkcounts');
    if (U.current !== 'tasks' || !U.session.signedIn()) {
      if (counts) counts.remove();
      var taskBar = document.querySelector('#hbar .tkbar');
      if (taskBar) taskBar.remove();
    }
    var sfilters = document.querySelector('#hbar .srchfilters');
    if (sfilters && (U.current !== 'search' || !U.session.signedIn())) sfilters.remove();
    var gbar = document.querySelector('#hbar .gbar');
    if (gbar && (U.current !== 'graph' || !U.session.signedIn())) gbar.remove();
    var cur = U.current === 'home' ? 'homebtn' : U.current === 'tags' || /^t\//.test(U.current) ? 'tagsbtn' : U.current === 'graph' ? 'graphbtn' : U.current === 'search' ? 'searchbtn' : '';
    ['homebtn', 'tagsbtn', 'graphbtn', 'searchbtn'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) { b.classList.toggle('cur', id === cur); if (id === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    });
  }

  var base = U.refresh;
  U.refresh = function () { var r = base.apply(this, arguments); update(); return r; };
  update();
})();
