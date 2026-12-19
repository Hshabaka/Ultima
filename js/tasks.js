/* Ultima Tasks hub (#/tasks): every task in the app, in one place.
   A line is a task when any of these is true, wherever it lives (any Home tab, any page):
   - it carries a checkbox (cb 1 open, cb 2 done), or
   - it is a root line filed under the built-in "tasks" tab (where new captures land), or
   - it carries a task tag (a tag definition with task: true, e.g. #Task), or
   - one of its tag Dates has Reminder on or a Repeat.
   It reads through the same data API as Search (tree, Home tabs, tag definitions, tag data).
   The shared selection bar works on these source lines. Up/Down changes only their
   Tasks ranking (tk); Move, tag and delete affect the source. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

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

  /* The due date to show: the earliest Reminder/Repeat date across the item's tags,
     else the first filled Date (so a plain dated task still sorts and filters by it). */
  function dueOf(defs, td) {
    var best = null, plain = null;
    defs.forEach(function (d) {
      var vals = (td && td.values && td.values[d.id]) || {};
      (d.fields || []).forEach(function (f) {
        if (f.type !== 'date') return;
        var v = vals[f.id], day = U.fields.dpart(v);
        if (!day) return;
        var rep = vals[U.fields.repKey(f)] || '', rem = vals[U.fields.remKey(f)] === 'at';
        var p = { eff: U.fields.nextDay(day, rep), time: U.fields.tpart(v), rem: rem, rep: rep, tag: d, tagId: d.id, fieldId: f.id, value: v, day: day };
        if (rem || rep) { if (!best || p.eff < best.eff) best = p; }
        else if (!plain || p.eff < plain.eff) plain = p;
      });
    });
    return { due: best || plain, reminded: !!best };
  }

  function fieldValues(tags, td, due, tree) {
    var out = [];
    tags.forEach(function (tag) {
      var vals = td && td.values && td.values[tag.id] || {};
      (tag.fields || []).forEach(function (field) {
        if (due && due.tagId === tag.id && due.fieldId === field.id) return;
        var value = vals[field.id], target = field.type === 'node' && tree.nodes[value];
        var text = U.fields.text(field, value, target && !target.deleted ? target.title || 'Untitled' : '');
        if (text !== '') out.push({ name: field.name, tag: tag.name, text: text });
      });
    });
    return out;
  }

  /* Build the task list from what is on the device. Pure: the caller reads, this only classifies. */
  function buildFrom(tree, defs, tdata, tabs) {
    var byTag = {}, t0 = U.fields.today();
    defs.forEach(function (d) { byTag[d.id] = d; });
    var byTab = new Map(tabs.map(function (t) { return [t.id, t]; }));
    function sourceTab(path) {
      var top = tree.nodes[path[0]], k = top && top.tab ? top.tab : 'nd';
      if (k === 'tasks') return byTab.get(k) || { id: k, name: 'Tasks' };
      return byTab.get(k) || byTab.get('nd') || null;
    }
    var out = [];
    Object.keys(tree.nodes).forEach(function (id) {
      var n = tree.nodes[id];
      if (!visible(tree, id)) return;
      var td = tdata[id], tags = [];
      if (td) td.tags.forEach(function (tid) { if (byTag[tid]) tags.push(byTag[tid]); });
      var d = dueOf(tags, td);
      var isTask = n.cb === 1 || n.cb === 2 || (!n.parent && n.tab === 'tasks') ||
        tags.some(function (t) { return t.task; }) || d.reminded;
      if (!isTask) return;
      var done = n.cb === 2 || tags.some(function (t) {
        return U.fields.isDone(t, (td && td.values && td.values[t.id]) || {}, n);
      });
      var path = tree.path(id), tab = sourceTab(path);
      out.push({
        id: id, title: n.title || '', cb: n.cb || 0, done: done, tags: tags, due: d.due, parent: n.parent || null,
        values: fieldValues(tags, td, d.due, tree),
        captureOnly: !n.parent && n.tab === 'tasks' && !n.cb && !tags.some(function (t) { return t.task; }) && !d.reminded,
        state: d.due ? (d.due.eff < t0 ? 'overdue' : d.due.eff === t0 ? 'today' : 'later') : 'nodate',
        tab: tab ? tab.name : '', tabId: tab ? tab.id : '',
        path: path.slice(0, -1).map(function (x) { return (tree.nodes[x] && tree.nodes[x].title) || 'Untitled'; }),
        order: n.order || 0, tk: n.tk != null && isFinite(+n.tk) ? +n.tk : null
      });
    });
    var rank = { overdue: 0, today: 1, later: 2, nodate: 3 };
    out.sort(function (a, b) {
      var da = a.due ? a.due.eff + a.due.time : '', db = b.due ? b.due.eff + b.due.time : '';
      return (a.done - b.done) || (rank[a.state] - rank[b.state]) || hubCmp(a, b) ||
        (da < db ? -1 : da > db ? 1 : 0) || (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return out;
  }

  async function build() {
    var parts = await Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR),
      U.home && U.home.load ? U.home.load() : []]);
    var tree = parts[0], defs = parts[1], tdata = {}, tabs = parts[3];
    parts[2].forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    return { items: buildFrom(tree, defs, tdata, tabs), defs: defs, tree: tree, tabs: tabs };
  }

  /* Hub order comparison: a moved task (tk set) keeps its place ahead of never-moved ones
     in the same group; two moved tasks compare by tk. */
  function hubCmp(a, b) {
    if (a.tk != null && b.tk != null) return a.tk - b.tk;
    if (a.tk != null) return -1;
    if (b.tk != null) return 1;
    return 0;
  }

  /* Group only real, directly related tasks. A filtered or non-task parent does not
     hide a matching descendant, or make some other task into its parent. */
  function groupsOf(rows) {
    var seen = new Set(rows.map(function (r) { return r.id; })), groups = new Map();
    rows.forEach(function (r) {
      var key = seen.has(r.parent) ? r.parent : null;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });
    groups.forEach(function (g) { g.sort(hubCmp); });
    return groups;
  }

  function bucketOf(it) { return it.done ? 'done' : it.state; }

  /* B27 neutral heading: the tree, manual order and hierarchy stay exactly as
     they are; only the section heading stops claiming one date bucket when a
     shown tree's open dated tasks span more than one (an overdue child under
     an upcoming parent, say). Such a run is headed "Scheduled" with a
     "mixed dates" hint; a run whose trees are all pure keeps its accurate
     heading. An undated open subtask does not by itself make a dated heading
     false, but a dated descendant under a "No date" root does, and open work
     under a completed root is not "Completed". Completed descendants never
     make an open tree mixed. The count is every shown task in the section,
     nested ones included. An open overdue task also rolls an "N overdue
     inside" count up to each shown ancestor that is not itself open-overdue,
     so the Overdue counter is explained in place even when the parent is
     folded; a parent the filters removed leaves the child alone, exactly as
     the Overdue filter shows it today. Display only. */
  function sectionPlan(rows) {
    var groups = groupsOf(rows), byId = new Map(rows.map(function (r) { return [r.id, r]; }));
    var labels = { overdue: 'Overdue', today: 'Today', later: 'Upcoming', nodate: 'No date',
      done: 'Completed', scheduled: 'Scheduled' };
    function treeOf(root) {
      var out = [], seen = new Set(), stack = [root];
      while (stack.length) {
        var it = stack.pop();
        if (seen.has(it.id)) continue;
        seen.add(it.id); out.push(it);
        (groups.get(it.id) || []).forEach(function (c) { stack.push(c); });
      }
      return out;
    }
    function mixed(root, nodes) {
      var dated = new Set(), open = false;
      nodes.forEach(function (n) {
        if (n.done) return;
        open = true;
        if (n.state !== 'nodate') dated.add(n.state);
      });
      if (root.done) return open;
      if (dated.size > 1) return true;
      return root.state === 'nodate' && dated.size > 0;
    }
    var sections = [], run = null;
    (groups.get(null) || []).forEach(function (root) {
      var bucket = bucketOf(root), nodes = treeOf(root);
      if (!run || run.bucket !== bucket) {
        run = { bucket: bucket, mixed: false, count: 0, roots: [] };
        sections.push(run);
      }
      if (mixed(root, nodes)) run.mixed = true;
      run.count += nodes.length;
      run.roots.push(root);
    });
    var merged = [];
    sections.forEach(function (s) {
      var key = s.mixed ? 'scheduled' : s.bucket, last = merged[merged.length - 1];
      if (last && last.key === key) { last.count += s.count; last.roots = last.roots.concat(s.roots); }
      else merged.push({ key: key, label: labels[key], mixed: key === 'scheduled', count: s.count, roots: s.roots });
    });
    var badge = new Map();
    rows.forEach(function (r) {
      if (r.done || r.state !== 'overdue') return;
      var seen = new Set(), p = r.parent ? byId.get(r.parent) : null;
      while (p && !seen.has(p.id)) {
        seen.add(p.id);
        if (p.done || p.state !== 'overdue') badge.set(p.id, (badge.get(p.id) || 0) + 1);
        p = p.parent ? byId.get(p.parent) : null;
      }
    });
    return { sections: merged, badge: badge };
  }

  /* Move each selected item across one unselected sibling, keeping group order. */
  function rankStep(group, selected, dir) {
    var rows = group.slice(), set = new Set(selected), changed = false;
    for (var i = dir < 0 ? 1 : rows.length - 2; i >= 0 && i < rows.length; i -= dir) {
      var j = i + dir;
      if (j < 0 || j >= rows.length || !set.has(rows[i].id) || set.has(rows[j].id)) continue;
      var other = rows[j]; rows[j] = rows[i]; rows[i] = other; changed = true;
    }
    if (!changed) return [];
    return rows.map(function (r, k) { return { id: r.id, tk: k }; }).filter(function (p, k) { return rows[k].tk !== p.tk; });
  }

  /* Which filter drop list a tap leaves open: tapping the open one closes it. */
  function menuToggle(open, key) { return open === key ? null : key; }

  /* Filter choices survive leaving and returning, and across sessions on this
     device. Completed hidden by default. */
  var filter = { status: 'open', due: 'all', source: 'all' };
  var FILTER_KEY = 'ultima.tasks.filter.v2';
  try {
    var savedFilter = JSON.parse(localStorage.getItem(FILTER_KEY) || localStorage.getItem('ultima.tasks.filter') || 'null');
    if (savedFilter && savedFilter.status && savedFilter.due && savedFilter.source) filter = savedFilter;
  } catch (e) { /* storage blocked */ }
  function saveFilter() {
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(filter)); } catch (e) { /* storage blocked */ }
  }

  function tagChip(d) {
    var c = el('span', '# ' + d.name, 'chip');
    c.style.setProperty('--c', d.color);
    c.style.setProperty('--cb', d.color + '22');
    return c;
  }

  function taskDate(it) {
    return U.fields.dateText(it.due.eff) + (it.due.time ? ', ' + U.fields.timeText(it.due.time) : '');
  }

  var renderAbort = null, connectorObserver = null, headObserver = null;
  function leave() {
    if (renderAbort) renderAbort.abort();
    if (headObserver) headObserver.disconnect();
    if (connectorObserver) connectorObserver.disconnect();
    renderAbort = headObserver = connectorObserver = null;
  }
  async function render(box) {
    leave();
    var seq = U._renderSeq;
    var wrap = el('div', null, 'srch tkwrap');
    var head = el('div', null, 'tkhead');
    var counts = el('div', null, 'tkcounts');
    var presetSlot = el('div', null, 'tkcounts-inline');
    var miniSlot = el('div', null, 'tkcounts-mini tkcounts-narrow');
    var bar = el('div', null, 'tkbar');
    var menuSlot = el('div', null, 'tkmenuslot');
    var note = el('p', '', 'srchnote');
    var list = el('div', null, 'srchres tklist');
    var row = el('div', null, 'tkrow');
    row.appendChild(bar);
    counts.appendChild(presetSlot); counts.appendChild(miniSlot);
    var hbarEl = document.getElementById('hbar'), hr = document.getElementById('hright');
    var inlineFilters = matchMedia('(min-width: 600px) and (min-height: 500px), (min-width: 900px) and (pointer: fine)');
    if (hbarEl) {
      var previous = hbarEl.querySelector('.tkcounts');
      if (previous) previous.remove();
      var oldBar = hbarEl.querySelector('.tkbar');
      if (oldBar) oldBar.remove();
      hbarEl.insertBefore(counts, hr);
    }
    head.appendChild(row); head.appendChild(menuSlot);
    wrap.appendChild(head); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    /* The filter strip is fixed below the top bar: a sticky strip visibly lagged a few
       pixels behind a fling on the phone. Keep the same room free at the top of the list.
       While a drop list is open the strip grows over the list instead of pushing it. */
    function syncHeadSpace() {
      if (openMenu || !head.isConnected) return;
      wrap.style.paddingTop = head.offsetHeight + 'px';
    }
    function placeBar() {
      // Desktop and tablet share the slot before the bell. A short phone in landscape keeps its own row.
      var wide = !!(inlineFilters.matches && hbarEl && hr);
      if (wide && bar.parentNode !== hbarEl) hbarEl.insertBefore(bar, hr);
      if (!wide && bar.parentNode !== row) row.appendChild(bar);
    }
    var data = await build(), items = data.items, defs = data.defs, tree = data.tree;
    if (seq !== U._renderSeq) return;
    if (window.ResizeObserver) { headObserver = new ResizeObserver(syncHeadSpace); headObserver.observe(row); }
    var openMenu = null;    /* which filter drop list is open: 'status' | 'due' | 'source' */
    var releaseMenuLayer = null;   /* B22: Escape stack entry while a filter list is open */
    var folded = new Set();
    var byId, visibleGroups, plan, ctx;
    var shownCount = 100;   /* rows drawn at once; Show more adds another page (search caps at 100 too) */

    async function reload() {
      data = await build(); items = data.items; defs = data.defs; tree = data.tree;
      draw();
    }
    function sources() {
      var seen = new Set(), out = [];
      function add(key, label) { if (!seen.has(key)) { seen.add(key); out.push({ key: key, label: label }); } }
      data.tabs.forEach(function (t) { add('home:' + t.id, t.name); });
      add('home:tasks', 'Tasks');
      data.defs.forEach(function (t) { if (!t.deleted) add('tag:' + t.id, '# ' + t.name); });
      return out;
    }
    function shown(it) {
      if (filter.status === 'open' && it.done) return false;
      if (filter.status === 'done' && !it.done) return false;
      if (filter.due !== 'all' && it.state !== filter.due) return false;
      if (filter.source !== 'all') {
        var tab = filter.source.indexOf('home:') === 0;
        var want = filter.source.slice(tab ? 5 : 4);
        if (tab ? it.tabId !== want : !it.tags.some(function (t) { return t.id === want; })) return false;
      }
      return true;
    }
    function groups() {
      return [
        { key: 'status', label: 'Show', icon: 'checkbox', opts: [
          { key: 'open', label: 'Open' }, { key: 'all', label: 'All' }, { key: 'done', label: 'Completed' } ] },
        { key: 'due', label: 'Due', icon: 'date', opts: [
          { key: 'all', label: 'Any date' }, { key: 'overdue', label: 'Overdue' },
          { key: 'today', label: 'Today' }, { key: 'later', label: 'Upcoming' }, { key: 'nodate', label: 'No date' } ] },
        { key: 'source', label: 'From', icon: 'filter', opts: [{ key: 'all', label: 'Everywhere' }].concat(sources()) }
      ];
    }
    /* Three icon buttons; each opens its drop list under the bar. The button carries the
       current choice as a small label, and lights up when the choice is not the default. */
    /* Saved views: one tap sets the three filters. Inbox = captures with no
       date yet, the review queue; counts ride on the label. */
    var PRESETS = [
      { key: 'today', label: 'Today', f: { status: 'open', due: 'today', source: 'all' } },
      { key: 'overdue', label: 'Overdue', f: { status: 'open', due: 'overdue', source: 'all' } },
      { key: 'inbox', label: 'Inbox', f: { status: 'open', due: 'nodate', source: 'home:tasks' } },
      { key: 'all', label: 'All open', f: { status: 'open', due: 'all', source: 'all' } }
    ];
    function presetOn(pr) { return filter.status === pr.f.status && filter.due === pr.f.due && filter.source === pr.f.source; }
    function applyPreset(pr) {
      filter = { status: pr.f.status, due: pr.f.due, source: pr.f.source };
      openMenu = null; shownCount = 100; saveFilter(); draw();
    }
    function drawPresets() {
      var tally = PRESETS.map(function (pr) {
        return items.filter(function (it) {
          if (pr.f.status === 'open' && it.done) return false;
          if (pr.f.due !== 'all' && it.state !== pr.f.due) return false;
          if (pr.f.source !== 'all' && it.tabId !== pr.f.source.slice(5)) return false;
          return true;
        }).length;
      });
      presetSlot.textContent = '';
      PRESETS.forEach(function (pr, i) {
        var b = el('button', pr.label + ' ' + tally[i], 'tkpreset' + (presetOn(pr) ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', presetOn(pr) ? 'true' : 'false');
        b.addEventListener('click', function () { applyPreset(pr); });
        presetSlot.appendChild(b);
      });
      presetSlot.appendChild(el('span', items.length + ' total', 'tktotal'));
      /* Narrow header: the same four presets and the total as small stacked text,
         word above its number, tappable in place - no icon button. */
      miniSlot.textContent = '';
      PRESETS.forEach(function (pr, i) {
        var b = el('button', null, 'tkmini' + (presetOn(pr) ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', presetOn(pr) ? 'true' : 'false');
        b.setAttribute('aria-label', pr.label + ' ' + tally[i]);
        b.appendChild(el('span', pr.label, 'tkmini-lab'));
        b.appendChild(el('span', String(tally[i]), 'tkmini-num'));
        b.addEventListener('click', function () { applyPreset(pr); });
        miniSlot.appendChild(b);
      });
      var tot = el('span', null, 'tkmini tkmini-total');
      tot.appendChild(el('span', 'Total', 'tkmini-lab'));
      tot.appendChild(el('span', String(items.length), 'tkmini-num'));
      miniSlot.appendChild(tot);
    }

    function drawBar() {
      if (openMenu && !releaseMenuLayer) {
        releaseMenuLayer = U.layers.push(function () { openMenu = null; draw(); },
          { isOpen: function () { return !!openMenu && wrap.isConnected; } });
      } else if (!openMenu && releaseMenuLayer) { releaseMenuLayer(); releaseMenuLayer = null; }
      drawPresets();
      bar.textContent = '';
      var activeAnchor = null;
      groups().forEach(function (g) {
        var cur = g.opts.filter(function (o) { return o.key === filter[g.key]; })[0] || g.opts[0];
        var b = el('button', null, 'tkfbtn' + (filter[g.key] !== g.opts[0].key ? ' on' : ''));
        b.type = 'button';
        b.title = g.label + ': ' + cur.label;
        b.setAttribute('aria-label', b.title);
        b.setAttribute('aria-haspopup', 'listbox');
        b.setAttribute('aria-expanded', openMenu === g.key ? 'true' : 'false');
        b.appendChild(U.fields.svg(g.icon));
        b.appendChild(el('span', cur.label, 'tkflab'));
        b.appendChild(U.fields.svg('chevd', 'tkfchev'));
        b.addEventListener('click', function (e) {
          /* draw() rebuilds this button, detaching the tap target; without stopping the tap
             here it reaches the document handler as an outside tap and closes the list */
          e.stopPropagation();
          openMenu = menuToggle(openMenu, g.key);
          draw();
        });
        var anchor = el('div', null, 'tool-anchor');
        anchor.appendChild(b); bar.appendChild(anchor);
        if (openMenu === g.key) activeAnchor = anchor;
      });
      menuSlot.textContent = '';
      var g = groups().filter(function (x) { return x.key === openMenu; })[0];
      if (!g) return;
      var menu = el('div', null, 'abpick tkmenu');
      menu.style.display = 'block';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', g.label);
      g.opts.forEach(function (o) {
        var r = el('div', null, 'abp-row' + (filter[g.key] === o.key ? ' on' : ''));
        r.setAttribute('role', 'option');
        r.setAttribute('aria-selected', filter[g.key] === o.key ? 'true' : 'false');
        r.appendChild(el('span', null, 'abp-dot'));
        r.appendChild(el('span', o.label, 'abp-lab'));
        r.appendChild(el('span', g.label, 'abp-tag'));
        r.addEventListener('click', function (e) { e.stopPropagation(); filter[g.key] = o.key; openMenu = null; shownCount = 100; saveFilter(); draw(); });
        menu.appendChild(r);
      });
      (bar.parentNode === hbarEl && activeAnchor ? activeAnchor : menuSlot).appendChild(menu);
    }
    async function patchSource(fresh, it, patch) {
      var prev = fresh.get(it.id);
      if (it.captureOnly && (patch.parent || patch.tab !== 'tasks')) patch.cb = 1;
      await U.tree.change(it.id, function (live) {
        if (live.deleted || live.parent !== prev.parent || live.tab !== prev.tab || live.order !== prev.order) {
          throw new Error('The line changed. Open Tasks again and retry.');
        }
        if (patch.cb && live.cb) delete patch.cb;
        return patch;
      });
    }
    function rankUpdates(ids, dir) {
      var updates = [];
      visibleGroups.forEach(function (rows) { updates = updates.concat(rankStep(rows, ids, dir)); });
      return updates;
    }
    ctx = {
      hub: true, host: list,
      kids: function (id) { return tree.children(id); },
      draw: reload,
      removeLine: function (id) { return U.tree.remove(id); },
      addTag: function (id, def) { return U.tags.tag(id, def.id); },
      moveTo: async function (ids, pick) {
        var fresh = await U.tree.load(), dest = pick === '__home' || pick.indexOf('__tab:') === 0 ? null : pick;
        var tab = !dest && pick.indexOf('__tab:') === 0 ? pick.slice(6) : '';
        if (tab === 'nd') tab = '';
        if (dest && (!fresh.visible(dest) || fresh.path(dest).some(function (id) { return ids.indexOf(id) >= 0; }))) {
          throw new Error('That destination is no longer available.');
        }
        var rows = fresh.children(dest).filter(function (r) { return dest || (r.tab || '') === tab; });
        var order = rows.length ? rows[rows.length - 1].order + 1 : 0;
        for (var i = 0; i < ids.length; i++) {
          var it = byId.get(ids[i]);
          if (!it || !fresh.visible(it.id)) continue;
          await patchSource(fresh, it, { parent: dest, tab: tab, order: order++ });
        }
        await reload();
      },
      arrow: async function (name, ids) {
        if (name !== 'up' && name !== 'down') return;
        var updates = rankUpdates(ids, name === 'up' ? -1 : 1);
        for (var i = 0; i < updates.length; i++) {
          var p = updates[i];
          await U.tree.change(p.id, function (n) { return !n.deleted ? { tk: p.tk } : null; });
        }
        await reload();
      },
      refreshButtons: function (toolbar, ids) {
        toolbar.querySelector('#sel_up').disabled = !rankUpdates(ids, -1).length;
        toolbar.querySelector('#sel_down').disabled = !rankUpdates(ids, 1).length;
      }
    };
    list.taskSelection = ctx;
    if (window.ResizeObserver) {
      connectorObserver = new ResizeObserver(function () { U.outline.connectRows(list); });
      connectorObserver.observe(list);
    }

    function renderRow(it, host, state, nested) {
      if (state.count >= shownCount) return;
      state.count++;
      /* B27: a nested row keeps its path (parent name included) visible. */
      var item = el('div', null, 'oitem tkitem' + (nested ? ' tk-nested' : '')); item.dataset.id = it.id;
      var row = el('div', null, 'oline');
      var kids = visibleGroups.get(it.id) || [], shut = folded.has(it.id);
      var arrow = el('button', null, 'arrowbtn' + (kids.length ? '' : ' none'));
      arrow.type = 'button'; arrow.disabled = !kids.length;
      arrow.setAttribute('aria-label', shut ? 'Show sub pages' : 'Hide sub pages');
      arrow.setAttribute('aria-expanded', shut ? 'false' : 'true');
      arrow.appendChild(U.fields.svg(shut ? 'chevr' : 'chevd'));
      arrow.addEventListener('click', function (e) {
        e.stopPropagation();
        if (shut) folded.delete(it.id); else folded.add(it.id);
        draw();
      });
      row.appendChild(arrow);
      var bul = el('button', null, 'bul'); bul.type = 'button'; bul.setAttribute('aria-label', 'Open page');
      var col = it.tags[0] && it.tags[0].color || '#9aa0a6';
      bul.style.setProperty('--c', col); bul.style.setProperty('--cs', col + '2e');
      function open() { U.go('p/' + it.id); }
      bul.addEventListener('click', open); row.appendChild(bul);
      var main = el('div', null, 'tkmain');
      var heading = el('div', null, 'tkheading');
      var title = el('button', it.title || 'Untitled', 'tktitle' + (it.done ? ' tkdone' : ''));
      title.type = 'button'; title.setAttribute('dir', 'auto'); title.addEventListener('click', open);
      heading.appendChild(title);
      it.tags.forEach(function (t) { heading.appendChild(tagChip(t)); });
      main.appendChild(heading);
      var meta = el('div', null, 'tvals tkmeta'); meta.dir = 'ltr';
      var textLine = el('span', null, 'tktextline');
      var path = el('span', null, 'tkpath');
      [it.tab].concat(it.path).filter(Boolean).forEach(function (segment, i) {
        if (i) path.appendChild(document.createTextNode(' › '));
        var text = el('bdi', segment); path.appendChild(text);
      });
      textLine.appendChild(path);
      if (it.due) {
        var shade = U.fields.outlineDateState(it.due.day, it.due.rem, it.due.rep, it.done);
        var due = el('span', taskDate(it), 'tv tkdate' + (shade ? ' d-' + shade : ''));
        if (it.due.tag) due.title = it.due.tag.name;
        textLine.appendChild(due);
      }
      it.values.forEach(function (value) {
        var text = el('bdi', value.text, 'tkvalue');
        text.title = [value.tag, value.name].filter(Boolean).join(' / ');
        textLine.appendChild(text);
      });
      meta.appendChild(textLine);
      if (it.due) {
        meta.style.setProperty('--c', col);
        var icons = el('span', null, 'tvicons');
        [['clock', it.due.time], ['bell', it.due.rem], ['repeat', it.due.rep]].forEach(function (state) {
          icons.appendChild(U.fields.svg(state[0], 'tvi' + (state[1] ? ' on' : '')));
        });
        meta.appendChild(icons);
      }
      main.appendChild(meta);
      var overdueInside = plan.badge.get(it.id);
      if (overdueInside) main.appendChild(el('span', overdueInside + ' overdue inside', 'tkbadge'));
      row.appendChild(main); row.appendChild(U.select.dot(it.id));
      item.appendChild(row); host.appendChild(item);
      if (kids.length && !shut) {
        var nest = el('div', null, 'ochildren tknest'); item.appendChild(nest);
        kids.forEach(function (child) { renderRow(child, nest, state, true); });
      }
    }
    function draw() {
      var available = sources();
      if (filter.source.indexOf('tab:') === 0) {
        var oldName = filter.source.slice(4);
        var matches = available.filter(function (s) { return s.key.indexOf('home:') === 0 && s.label === oldName; });
        filter.source = matches.length === 1 ? matches[0].key : 'all';
        saveFilter();
      } else if (filter.source !== 'all' && !available.some(function (s) { return s.key === filter.source; })) {
        filter.source = 'all'; saveFilter();
      }
      drawBar();
      var rows = items.filter(shown);
      byId = new Map(items.map(function (it) { return [it.id, it]; }));
      visibleGroups = groupsOf(rows);
      plan = sectionPlan(rows);
      ctx.tree = tree; ctx.nodes = tree.nodes; ctx.defList = defs;
      note.hidden = rows.length > 0;
      note.textContent = rows.length ? '' : items.length ? 'Nothing matches these filters.'
        : 'No tasks yet. Lines with a checkbox, a task tag or a reminder date gather here.';
      list.textContent = '';
      var state = { count: 0 };
      /* B27: label runs in the existing order; never reshuffle manual ranks
         or separate a child from its parent. A mixed-date run is headed
         "Scheduled" instead of claiming one bucket. */
      plan.sections.forEach(function (s) {
        if (state.count >= shownCount) return;
        var section = el('h2', null, 'tk-section');
        section.dataset.state = s.key;
        section.appendChild(el('span', s.label));
        section.appendChild(el('span', String(s.count), 'tk-section-count'));
        if (s.mixed) section.appendChild(el('span', 'mixed dates', 'tk-section-hint'));
        list.appendChild(section);
        s.roots.forEach(function (it) { renderRow(it, list, state); });
      });
      if (state.count === shownCount && rows.length > shownCount) {
        var more = el('button', 'Show more', 'rbtn sm tkmore'); more.type = 'button';
        more.addEventListener('click', function () { shownCount += 100; draw(); }); list.appendChild(more);
      }
      syncHeadSpace();
      U.select.place();
    }
    /* Close the filters on an outside tap; Escape goes through the layer stack (B22). */
    renderAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var sig = renderAbort ? { signal: renderAbort.signal } : undefined;
    document.addEventListener('click', function (e) {
      if (!wrap.isConnected) return;
      var t = e.target;
      if (!openMenu) return;
      if (t && !t.isConnected) return;   /* a redraw detached it: the tap was inside, not outside */
      if (t && t.closest && t.closest('.tkbar, .tkmenu, .selbar, .seldot')) return;
      openMenu = null; draw();
    }, sig);
    window.addEventListener('resize', syncHeadSpace, sig);
    inlineFilters.addEventListener('change', function () {
      if (!wrap.isConnected) return;
      placeBar(); draw();
    }, sig);
    placeBar(); draw();
  }

  U.tasksHub = { build: build, buildFrom: buildFrom, leave: leave, groupsOf: groupsOf, sectionPlan: sectionPlan, rankStep: rankStep, menuToggle: menuToggle };
  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: render });
})();
