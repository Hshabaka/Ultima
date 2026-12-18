/* Global search of Ultima's on-device workspace, without writing data or contacting a provider. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var PAGE = 50;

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

  async function build() {
    var parts = await Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR), U.home.load()]);
    var tree = parts[0], defs = parts[1], homeTabs = parts[3].slice(), tabs = homeTabs.slice(), items = [];
    var byTag = new Map(defs.map(function (d) { return [d.id, d]; }));
    var tdata = new Map(), ids = Object.keys(tree.nodes).filter(function (id) { return visible(tree, id); });
    parts[2].forEach(function (r) { if (!r.deleted) { var d = U.tags.parseData(r); tdata.set(d.id, d); } });
    function namesFor(f, v) {
      var target = f.type === 'node' && typeof v === 'string' && tree.nodes[v] && visible(tree, v) ? tree.nodes[v] : null;
      if (f.type === 'file') return '';
      if (f.type === 'options' && Array.isArray(v)) {
        return v.map(function (x) { return U.fields.text(f, x); }).filter(Boolean).join(' ');
      }
      if (f.type === 'checkbox' && v === false) return 'Unchecked';
      if (v && typeof v === 'object' && f.type !== 'od' && f.type !== 'dbx') return '';
      var display = U.fields.text(f, v, target && (target.title || 'Untitled'));
      return f.type === 'date' && typeof v === 'string' && v !== display ? display + ' ' + v : display;
    }
    function eachField(td, fn) {
      if (!td) return;
      td.tags.forEach(function (tid) {
        var d = byTag.get(tid);
        if (!d) return;
        var vals = td.values[tid] || {};
        d.fields.forEach(function (f) { fn(f, vals[f.id]); });
      });
    }
    var tasks = { id: 'tasks', name: 'Tasks', route: 'tasks' };
    tabs.push(tasks);
    ids.forEach(function (id) {
      var n = tree.nodes[id], td = tdata.get(id), tags = [], extra = [];
      if (td) td.tags.forEach(function (tid) { if (byTag.has(tid)) tags.push(byTag.get(tid)); });
      var ref = n.ref && tree.nodes[n.ref] && visible(tree, n.ref) ? tree.nodes[n.ref].title : '';
      var filename = n.cloud && typeof n.cloud.name === 'string' ? n.cloud.name : '';
      var mediaIds = n.img ? [n.img] : [];
      if (n.url) extra.push(n.url);
      if (filename) extra.push(filename);
      if (ref) extra.push(ref);
      function include(f, v) {
        if (f.name) extra.push(f.name);
        if (f.type === 'file' && typeof v === 'string' && v) mediaIds.push(v);
        var text = namesFor(f, v);
        if (text) extra.push(text);
      }
      (n.fl || []).forEach(function (f) { include(f, f.value); });
      eachField(td, include);
      var path = tree.path(id), top = tree.nodes[path[0]];
      var tab = top && top.tab === 'tasks' ? tasks : U.home.effectiveTab(parts[3], top && top.tab);
      var parents = path.slice(0, -1).map(function (x) { return tree.nodes[x].title || 'Untitled'; });
      var title = n.title || ref || filename || n.url || extra[0] || 'Untitled';
      var showLine = !U.outline.isRealPage(n) && (!!n.parent || tab !== tasks);
      var done = n.cb === 2;
      /* Same task definition as the Tasks hub: checkbox, Tasks-tab root,
         task tag, or a date with Reminder/Repeat on. */
      var isTask = n.cb === 1 || n.cb === 2 || (!n.parent && n.tab === 'tasks') ||
        tags.some(function (d) { return d.task; });
      if (!isTask && td) td.tags.forEach(function (tid) {
        var d = byTag.get(tid), vals = td.values[tid] || {};
        if (d) d.fields.forEach(function (f) {
          if (f.type === 'date' && vals[f.id] && (vals[f.id + '~r'] === 'at' || vals[f.id + '~p'])) isTask = true;
        });
      });
      if (!done && td) td.tags.forEach(function (tid) {
        var d = byTag.get(tid), vals = td.values[tid] || {};
        if (d) d.fields.forEach(function (f) { if (f.type === 'checkbox' && vals[f.id]) done = true; });
      });
      items.push({
        id: id, title: title, tags: tags, extra: extra, mediaIds: mediaIds,
        hay: norm(title), hayTags: norm(tags.map(function (d) { return d.name; }).join(' ')),
        hayX: norm(extra.concat(tab.name, parents, tags.map(function (d) { return d.name; })).join(' ')),
        tab: tab.name, tabId: tab.id, done: done, isTask: isTask, order: n.order || 0, path: parents, line: showLine,
        route: !showLine ? 'p/' + id : n.parent ? 'p/' + n.parent : 'h/' + tab.id
      });
    });
    return { items: items, defs: defs, tabs: tabs, homeTabs: homeTabs };
  }

  /* Index attached filenames in the background after ordinary results are usable. The local
     format keeps names with bytes, so read each record once and bound concurrent reads. */
  async function addMedia(idx, current) {
    var rows = new Map();
    idx.items.forEach(function (it) {
      it.mediaIds.forEach(function (id) {
        if (!rows.has(id)) rows.set(id, new Set());
        rows.get(id).add(it);
      });
    });
    var ids = Array.from(rows.keys()), next = 0;
    async function read() {
      while (next < ids.length && current()) {
        var id = ids[next++], record;
        try { record = JSON.parse(await U.data.read('/media/' + id + '.json')); }
        catch (e) { continue; }
        if (!record || typeof record.name !== 'string' || !record.name) continue;
        rows.get(id).forEach(function (it) {
          it.extra.push(record.name);
          it.hayX += ' ' + norm(record.name);
          if (it.title === 'Untitled') { it.title = record.name; it.hay = norm(record.name); }
        });
      }
    }
    await Promise.all(Array.from({ length: Math.min(ids.length, 4) }, read));
  }

  function words(q) { return norm(q).replace(/#\s+(?=\S)/g, '#').split(/\s+/).filter(function (x) { return x && x !== '#'; }); }

  /* One-typo tolerance: a word of 4+ letters matches a token one edit away
     (missing, extra, substituted or swapped letter). Short words stay exact
     so results do not flood. */
  function oneEdit(a, b) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, edits = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (la === lb) {
        if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; }  /* swapped pair */
        else { i++; j++; }
      } else if (la > lb) i++; else j++;
    }
    return edits + (la - i) + (lb - j) <= 1;
  }
  function typoIn(hay, x) {
    if (x.length < 4) return false;
    var toks = hay.split(/[^\p{L}\p{N}#]+/u);
    for (var i = 0; i < toks.length; i++) if (toks[i] && oneEdit(x, toks[i])) return true;
    return false;
  }
  /* Per-word score: exact title > title prefix > title substring > tag > extra;
     a typo match scores below every exact match. */
  function wordScore(it, x) {
    if (x[0] === '#') {
      var tag = x.slice(1);
      if ((it.hayTags || '').split(' ').includes(tag)) return 45;
      if ((it.hayTags || '').includes(tag)) return 40;
      return typoIn(it.hayTags || '', tag) ? 8 : 0;
    }
    if (it.hay === x) return 100;
    if (it.hay.startsWith(x)) return 80;
    if (it.hay.split(/[^\p{L}\p{N}]+/u).some(function (t) { return t.startsWith(x); })) return 65;
    if (it.hay.includes(x)) return 55;
    if ((it.hayTags || '').includes(x)) return 40;
    if (it.hayX.includes(x)) return 20;
    if (typoIn(it.hay, x)) return 12;
    if (typoIn(it.hayTags || '', x) || typoIn(it.hayX, x)) return 6;
    return 0;
  }


  /* Scope drop list, built from the Home tabs as they exist right now:
     All, the fixed Tasks page, then every Home tab under its current name.
     Renaming a tab on Home renames it here on the next visit - nothing is
     stored or hardcoded. */
  function scopeOptions(homeTabs) {
    var opts = [
      { key: 'all', label: 'All', hint: 'Everywhere' },
      { key: 'tasks', label: 'Tasks', hint: 'Tasks page' }
    ];
    (homeTabs || []).forEach(function (t) {
      if (t && t.id && t.id !== 'tasks') opts.push({ key: t.id, label: t.name || 'Untitled', hint: 'Home tab' });
    });
    return opts;
  }

  /* Group ranked results by each item's first tag; untagged last.
     Rank order is preserved inside a group, groups are ordered by their
     best result. Tag/tab pseudo-results never reach here (run() suppresses
     them while grouping). */
  function groupResults(res) {
    var groups = [], byKey = new Map();
    res.forEach(function (r) {
      var tag = r.kind === 'item' && r.it.tags && r.it.tags.length ? r.it.tags[0] : null;
      var key = tag ? 'tag:' + tag.id : 'untagged';
      var g = byKey.get(key);
      if (!g) {
        g = { key: key, label: tag ? '# ' + tag.name : 'No tag', color: tag ? tag.color : '', rows: [] };
        byKey.set(key, g); groups.push(g);
      }
      g.rows.push(r);
    });
    return groups.sort(function (a, b) {
      if ((a.key === 'untagged') !== (b.key === 'untagged')) return a.key === 'untagged' ? 1 : -1;
      return 0; /* stable: first-appearance order = best-result order */
    });
  }

  function run(idx, q, opts) {
    opts = opts || {};
    var scope = opts.scope || (opts.tabId ? opts.tabId : 'all');
    var hideCompleted = !!(opts.hideCompleted || opts.openOnly);
    var w = words(q), out = [];
    if (!w.length) return out;
    var plain = w.map(function (x) { return x.replace(/^#/, ''); }).join(' ');
    if (scope === 'all' && !opts.group) {
      idx.defs.forEach(function (d) {
        var title = norm(d.name);
        var fields = (d.fields || []).flatMap(function (f) { return [f.name].concat((f.options || []).map(function (o) { return o.label; })); });
        var all = norm([d.name].concat(fields).join(' '));
        if (w.every(function (x) { return (x[0] === '#' ? title : all).includes(x.replace(/^#/, '')); })) {
          out.push({ kind: 'tag', def: d, score: title === plain ? 95 : w.every(function (x) { return title.includes(x.replace(/^#/, '')); }) ? 70 : 25, done: false, ord: 0, key: 'tag:' + d.id });
        }
      });
      idx.tabs.forEach(function (t) {
        var h = norm(t.name);
        if (w.every(function (x) { return h.includes(x); })) out.push({ kind: 'tab', tab: t, score: h === plain ? 95 : 70, done: false, ord: 0, key: 'tab:' + t.id });
      });
    }
    idx.items.forEach(function (it) {
      if (hideCompleted && it.done) return;
      if (scope === 'tasks' && !it.isTask) return;
      if (scope !== 'all' && scope !== 'tasks' && it.tabId !== scope) return;
      var score = 0, ok = true;
      for (var i = 0; i < w.length; i++) {
        var s = wordScore(it, w[i]);
        if (!s) { ok = false; break; }
        score += s;
      }
      if (!ok) return;
      if (it.hay === plain) score += 50;
      else if (w.length > 1 && it.hay.startsWith(plain)) score += 30;
      /* Mild recency: capture order values are epoch seconds; sibling orders are
         small. Only the epoch-like ones count, capped so it never outranks a
         better textual match. */
      if (it.order > 1e9) score += Math.min(5, Math.max(0, (it.order - 1.7e9) / 1e8));
      out.push({ kind: 'item', it: it, score: score, done: !!it.done, ord: it.order || 0, key: 'item:' + it.id });
    });
    /* Done items sink below open ones; then score; then deterministic ties. */
    return out.sort(function (a, b) {
      return (a.done - b.done) || (b.score - a.score) || (b.ord - a.ord) ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    });
  }

  /* A slash-made line has no page of its own. Open its containing outline and show that line,
     rather than opening an empty page for a link, file, reference or field-only line. */
  function openItem(it) {
    if (!it.line) { U.go(it.route); return; }
    var view = document.getElementById('view');
    var expected = '#/' + it.route, watch, timer;
    function done() { watch.disconnect(); clearTimeout(timer); removeEventListener('hashchange', leave); }
    function find() {
      if (location.hash !== expected || U.current !== it.route) return;
      var row = view.querySelector('.oitem[data-id="' + CSS.escape(it.id) + '"] > .oline');
      if (!row) return;
      done();
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center' });
    }
    function leave() { if (location.hash !== expected) done(); }
    watch = new MutationObserver(find);
    watch.observe(view, { childList: true, subtree: true });
    addEventListener('hashchange', leave);
    timer = setTimeout(done, 4000);
    U.go(it.route);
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

  var RKEY = 'ultima.searchRecent';
  function recents() {
    try { var r = JSON.parse(localStorage.getItem(RKEY) || '[]'); return Array.isArray(r) ? r.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 8) : []; }
    catch (e) { return []; }
  }
  function remember(q) {
    q = String(q || '').trim();
    if (q.length < 2) return;
    var r = recents().filter(function (x) { return norm(x) !== norm(q); });
    r.unshift(q);
    try { localStorage.setItem(RKEY, JSON.stringify(r.slice(0, 8))); } catch (e) { /* storage blocked */ }
  }

  /* The global listeners of one render (document click/Escape, the shared
     search input, and the address watch below) are registered under an
     AbortController, as in Tasks, and dropped together when the view is
     left or re-rendered, instead of stacking up a pair per visit. The
     router only calls leave() for Tasks, so search watches the address
     itself: leaving #/search retires the render's listeners. */
  var renderAbort = null;
  function leave() {
    if (renderAbort) renderAbort.abort();
    renderAbort = null;
  }

  async function render(box) {
    leave(); /* a re-render (refresh) replaces the previous render's listeners */
    renderAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var sig = renderAbort ? { signal: renderAbort.signal } : undefined;
    var mine = renderAbort;
    function retire() {
      if (mine) mine.abort();
      if (renderAbort === mine) renderAbort = null;
    }
    if (mine) window.addEventListener('hashchange', function () {
      if (location.hash !== '#/search') retire();
    }, sig);
    var seq = U._renderSeq;
    var wrap = el('div', null, 'srch');
    var inp = U.searchInput || el('input');
    inp.value = (history.state && history.state.searchQuery) || '';
    var list = el('div', null, 'srchres');
    var note = el('p', null, 'srchnote');
    note.hidden = true;
    var filters = el('div', null, 'srchfilters');
    var menuSlot = el('div', null, 'srchmenuslot');
    wrap.appendChild(menuSlot); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    /* The filter chips ride in the top bar, next to the search box, like the
       Tasks counts; the path bar drops them again once the view changes. */
    var hbarEl = document.getElementById('hbar'), hright = document.getElementById('hright');
    if (hbarEl && hright) {
      var oldFilters = hbarEl.querySelector('.srchfilters');
      if (oldFilters) oldFilters.remove();
      hbarEl.insertBefore(filters, hright);
    } else {
      wrap.insertBefore(filters, menuSlot);
    }
    var idx = await build(), t = 0;
    /* The router swaps the detached host in only after render resolves. Use its generation,
       not DOM attachment, to tell whether a later navigation replaced this render. */
    if (seq !== U._renderSeq) return;
    var more = el('button', 'Show more results', 'ubtn');
    more.type = 'button'; more.hidden = true;
    wrap.appendChild(more);
    var limit = PAGE, loadingFiles = idx.items.some(function (it) { return it.mediaIds.length; });
    /* Professional filter bar: three drop lists in the Tasks-page style.
       Scope options are read from the live Home tabs, so a renamed tab
       renames itself here. */
    var scope = 'all', group = 'none', completed = 'show', openMenu = null;
    /* Chip names stay short (All, Group, Done); the drop list keeps the full wording. */
    function filterGroups() {
      return [
        { key: 'scope', label: 'Search in', icon: 'home', value: scope, opts: scopeOptions(idx.homeTabs) },
        { key: 'group', label: 'Group', short: 'Group', icon: 'hash', value: group, toggle: true, opts: [
          { key: 'none', label: 'No grouping', hint: 'Ranked' },
          { key: 'tag', label: 'Group by tag', hint: 'Group' } ] },
        { key: 'completed', label: 'Completed', short: 'Done', icon: 'checkbox', value: completed, toggle: true, opts: [
          { key: 'show', label: 'Show completed', hint: 'Completed' },
          { key: 'hide', label: 'Hide completed', hint: 'Completed' } ] }
      ];
    }
    function setFilter(key, value) {
      if (key === 'scope') scope = value;
      else if (key === 'group') group = value;
      else completed = value;
    }
    function drawFilters() {
      filters.textContent = '';
      filterGroups().forEach(function (g) {
        var cur = g.opts.filter(function (o) { return o.key === g.value; })[0] || g.opts[0];
        var b = el('button', null, 'tkfbtn' + (g.value !== g.opts[0].key ? ' on' : ''));
        b.type = 'button';
        b.title = g.label + ': ' + cur.label;
        b.setAttribute('aria-label', b.title);
        if (U.fields && U.fields.svg) b.appendChild(U.fields.svg(g.icon));
        b.appendChild(el('span', g.short || cur.label, 'tkflab'));
        if (g.toggle) {
          /* Two-option filters tap on and off in place, like the Graph relation chips:
             no drop list. The first option is the default (plain, not lit). */
          b.setAttribute('aria-pressed', g.value !== g.opts[0].key ? 'true' : 'false');
          b.addEventListener('click', function (e) {
            e.stopPropagation();
            openMenu = null;
            setFilter(g.key, g.value === g.opts[0].key ? g.opts[1].key : g.opts[0].key);
            limit = PAGE;
            drawFilters(); draw();
          });
        } else {
          b.setAttribute('aria-haspopup', 'listbox');
          b.setAttribute('aria-expanded', openMenu === g.key ? 'true' : 'false');
          if (U.fields && U.fields.svg) b.appendChild(U.fields.svg('chevd', 'tkfchev'));
          b.addEventListener('click', function (e) {
            e.stopPropagation();
            openMenu = openMenu === g.key ? null : g.key;
            drawFilters();
          });
        }
        if (g.toggle) filters.appendChild(b);
        else {
          var anchor = el('div', null, 'tool-anchor');
          anchor.appendChild(b);
          if (hbarEl && hright) anchor.appendChild(menuSlot);
          filters.appendChild(anchor);
        }
      });
      menuSlot.textContent = '';
      var g = filterGroups().filter(function (x) { return x.key === openMenu; })[0];
      if (!g) return;
      var menu = el('div', null, 'abpick srchmenu');
      menu.style.display = 'block';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', g.label);
      g.opts.forEach(function (o) {
        var r = el('div', null, 'abp-row' + (g.value === o.key ? ' on' : ''));
        r.setAttribute('role', 'option');
        r.setAttribute('aria-selected', g.value === o.key ? 'true' : 'false');
        r.appendChild(el('span', null, 'abp-dot'));
        var lab = el('span', o.label, 'abp-lab'); lab.dir = 'auto';
        r.appendChild(lab);
        r.appendChild(el('span', o.hint, 'abp-tag'));
        r.addEventListener('click', function (e) {
          e.stopPropagation();
          setFilter(g.key, o.key); openMenu = null; limit = PAGE;
          drawFilters(); draw();
        });
        menu.appendChild(r);
      });
      menuSlot.appendChild(menu);
    }
    document.addEventListener('click', function (e) {
      /* Left without an address change (e.g. sign-out): retire on first use. */
      if (seq !== U._renderSeq) { retire(); return; }
      if (!openMenu) return;
      if (e.target && e.target.closest && e.target.closest('.srchfilters, .srchmenu')) return;
      openMenu = null; drawFilters();
    }, sig);
    document.addEventListener('keydown', function (e) {
      if (seq !== U._renderSeq) { retire(); return; }
      if (e.key !== 'Escape' || !openMenu) return;
      openMenu = null; drawFilters();
      var scopeButton = filters.querySelector('[aria-haspopup]');
      if (scopeButton) scopeButton.focus();
    }, sig);
    drawFilters();
    function draw() {
      if (seq !== U._renderSeq) return;
      more.hidden = true;
      list.textContent = '';
      var q = inp.value, w = words(q);
      if (!w.length) {
        note.hidden = true;
        recents().forEach(function (r) {
          var row = el('button', null, 'srow srecent');
          row.type = 'button';
          row.appendChild(el('span', '↺', 'srecent-ico'));
          var main = el('span', null, 'smain');
          main.appendChild(el('span', r, 'stitle'));
          row.appendChild(main);
          row.addEventListener('click', function () { inp.value = r; limit = PAGE; saveQuery(); draw(); });
          list.appendChild(row);
        });
        return;
      }
      var res = run(idx, q, { scope: scope, hideCompleted: completed === 'hide', group: group === 'tag' });
      note.hidden = res.length > 0;
      if (!res.length) { note.textContent = loadingFiles ? 'Checking attachment names…' : 'No results.'; return; }
      var shown = res.slice(0, limit);
      var blocks = group === 'tag' ? groupResults(shown)
        : [{ key: 'all', label: '', color: '', rows: shown }];
      blocks.forEach(function (blk) {
        if (blk.label) {
          var head = el('div', null, 'sgroup');
          var hd = el('span', null, 'sgroup-dot');
          if (blk.color) hd.style.setProperty('--c', blk.color);
          head.appendChild(hd);
          var hl = el('span', blk.label, 'sgroup-lab'); hl.dir = 'auto';
          head.appendChild(hl);
          head.appendChild(el('span', String(blk.rows.length), 'sgroup-count'));
          list.appendChild(head);
        }
        blk.rows.forEach(function (r) {
        var row = el('button', null, 'srow' + (r.done ? ' sdone' : ''));
        row.type = 'button';
        var dot = el('span', null, 'sdot');
        var main = el('span', null, 'smain');
        var title = el('span', null, 'stitle');
        if (r.kind === 'tag') {
          dot.style.setProperty('--c', r.def.color);
          title.appendChild(mark('#' + r.def.name, w.map(function (x) { return x.replace(/^#/, ''); })));
          main.appendChild(title); main.appendChild(el('span', 'Tag', 'spath'));
          row.addEventListener('click', function () { remember(q); U.go('t/' + r.def.id); });
        } else if (r.kind === 'tab') {
          title.appendChild(mark(r.tab.name, w));
          main.appendChild(title); main.appendChild(el('span', 'Home tab', 'spath'));
          row.addEventListener('click', function () { remember(q); U.go(r.tab.route || 'h/' + r.tab.id); });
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
          row.addEventListener('click', function () { remember(q); openItem(it); });
        }
        title.dir = 'auto';
        row.appendChild(dot); row.appendChild(main);
        list.appendChild(row);
        });
      });
      more.hidden = limit >= res.length;
    }
    more.addEventListener('click', function () { limit += PAGE; draw(); });
    function saveQuery() { history.replaceState(Object.assign({}, history.state, { searchQuery: inp.value }), ''); }
    /* The input outlives the view (the path bar keeps it), so its handlers
       retire with the render too; without AbortController they stay
       property assignments, overwritten by the next render as before. */
    function onInput() { limit = PAGE; saveQuery(); clearTimeout(t); t = setTimeout(draw, 100); }
    function onKeydown(e) { if (e.key === 'Enter') remember(inp.value); if (e.key === 'Escape') { inp.value = ''; limit = PAGE; saveQuery(); clearTimeout(t); draw(); } }
    if (mine) {
      inp.addEventListener('input', onInput, sig);
      inp.addEventListener('keydown', onKeydown, sig);
    } else {
      inp.oninput = onInput;
      inp.onkeydown = onKeydown;
    }
    saveQuery(); draw();
    if (loadingFiles) addMedia(idx, function () { return seq === U._renderSeq; }).then(function () {
      loadingFiles = false;
      if (inp.value) draw();
    });
    /* no auto focus: the keyboard opens only when the path bar is tapped */
  }

  U.searchCore = { norm: norm, words: words, run: run, scopeOptions: scopeOptions, groupResults: groupResults };
  U.register({ id: 'search', title: 'Search', parent: 'home', render: render });
})();
