/* Ultima Tasks hub (#/tasks): every task in the app, in one place.
   A line is a task when any of these is true, wherever it lives (any Home tab, any page):
   - it carries a checkbox (cb 1 open, cb 2 done), or
   - it is a root line filed under the built-in "tasks" tab (where new captures land), or
   - it carries a task tag (a tag definition with task: true, e.g. #Task), or
   - one of its tag Dates has Reminder on or a Repeat.
   It reads through the same data API as Search (tree, Home tabs, tag definitions, tag data).
   The shared selection bar works on these source lines. Up/Down changes only their
   Tasks ranking (tk); Move, indent/outdent, tag and delete affect the source. */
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
  function dueOf(defs, td, node) {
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
    function tabName(path) {
      var top = tree.nodes[path[0]];
      if (top && top.tab === 'tasks') return 'Tasks';
      if (!tabs.length) return '';
      var k = top && top.tab ? top.tab : 'nd';
      var t = tabs.filter(function (x) { return x.id === k; })[0] || tabs[0];
      return t.name;
    }
    var out = [];
    Object.keys(tree.nodes).forEach(function (id) {
      var n = tree.nodes[id];
      if (!visible(tree, id)) return;
      var td = tdata[id], tags = [];
      if (td) td.tags.forEach(function (tid) { if (byTag[tid]) tags.push(byTag[tid]); });
      var d = dueOf(tags, td, n);
      var isTask = n.cb === 1 || n.cb === 2 || (!n.parent && n.tab === 'tasks') ||
        tags.some(function (t) { return t.task; }) || d.reminded;
      if (!isTask) return;
      var done = n.cb === 2 || tags.some(function (t) {
        return U.fields.isDone(t, (td && td.values && td.values[t.id]) || {}, n);
      });
      var path = tree.path(id);
      out.push({
        id: id, title: n.title || '', cb: n.cb || 0, done: done, tags: tags, due: d.due, parent: n.parent || null,
        values: fieldValues(tags, td, d.due, tree),
        captureOnly: !n.parent && n.tab === 'tasks' && !n.cb && !tags.some(function (t) { return t.task; }) && !d.reminded,
        state: d.due ? (d.due.eff < t0 ? 'overdue' : d.due.eff === t0 ? 'today' : 'later') : 'nodate',
        tab: tabName(path),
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
    return { items: buildFrom(tree, defs, tdata, tabs), defs: defs, tree: tree };
  }

  /* Siblings a task moves among: same parent, and at the top level the same Home tab
     (root lines of other tabs are not its neighbours). Sorted like the tree sorts them. */
  function siblings(tree, node) {
    return tree.children(node.parent || null).filter(function (s) {
      return node.parent || (s.tab || '') === (node.tab || '');
    });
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
  try {
    var savedFilter = JSON.parse(localStorage.getItem('ultima.tasks.filter') || 'null');
    if (savedFilter && savedFilter.status && savedFilter.due && savedFilter.source) filter = savedFilter;
  } catch (e) { /* storage blocked */ }
  function saveFilter() {
    try { localStorage.setItem('ultima.tasks.filter', JSON.stringify(filter)); } catch (e) { /* storage blocked */ }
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

  var renderAbort = null, connectorObserver = null;
  async function render(box) {
    var wrap = el('div', null, 'srch tkwrap');
    var presetSlot = el('div', null, 'tkpresets');
    var bar = el('div', null, 'tkbar');
    var menuSlot = el('div', null, 'tkmenuslot');
    var note = el('p', '', 'srchnote');
    var list = el('div', null, 'srchres tklist');
    wrap.appendChild(bar); wrap.appendChild(presetSlot); wrap.appendChild(menuSlot); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    var data = await build(), items = data.items, defs = data.defs, tree = data.tree;
    var openMenu = null;    /* which filter drop list is open: 'status' | 'due' | 'source' */
    var folded = new Set();
    var byId, visibleGroups, ctx;
    var shownCount = 100;   /* rows drawn at once; Show more adds another page (search caps at 100 too) */

    async function reload() {
      data = await build(); items = data.items; defs = data.defs; tree = data.tree;
      draw();
    }
    function sources() {
      var seen = {}, out = [];
      items.forEach(function (it) {
        if (it.tab && !seen['tab:' + it.tab]) { seen['tab:' + it.tab] = 1; out.push({ key: 'tab:' + it.tab, label: it.tab }); }
        it.tags.forEach(function (t) {
          if (!seen['tag:' + t.id]) { seen['tag:' + t.id] = 1; out.push({ key: 'tag:' + t.id, label: '# ' + t.name }); }
        });
      });
      return out;
    }
    function shown(it) {
      if (filter.status === 'open' && it.done) return false;
      if (filter.status === 'done' && !it.done) return false;
      if (filter.due !== 'all' && it.state !== filter.due) return false;
      if (filter.source !== 'all') {
        var tab = filter.source.indexOf('tab:') === 0;
        var want = filter.source.slice(4);
        if (tab ? it.tab !== want : !it.tags.some(function (t) { return t.id === want; })) return false;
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
      { key: 'inbox', label: 'Inbox', f: { status: 'open', due: 'nodate', source: 'tab:Tasks' } },
      { key: 'all', label: 'All open', f: { status: 'open', due: 'all', source: 'all' } }
    ];
    function drawPresets() {
      presetSlot.textContent = '';
      PRESETS.forEach(function (pr) {
        var on = filter.status === pr.f.status && filter.due === pr.f.due && filter.source === pr.f.source;
        var count = items.filter(function (it) {
          if (pr.f.status === 'open' && it.done) return false;
          if (pr.f.due !== 'all' && it.state !== pr.f.due) return false;
          if (pr.f.source !== 'all' && it.tab !== pr.f.source.slice(4)) return false;
          return true;
        }).length;
        var b = el('button', pr.label + ' ' + count, 'tkpreset' + (on ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.addEventListener('click', function () {
          filter = { status: pr.f.status, due: pr.f.due, source: pr.f.source };
          openMenu = null; shownCount = 100; saveFilter(); draw();
        });
        presetSlot.appendChild(b);
      });
    }
    function drawBar() {
      drawPresets();
      bar.textContent = '';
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
        bar.appendChild(b);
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
      menuSlot.appendChild(menu);
    }
    function orderAfter(tree0, parent, tab, after) {
      var rows = tree0.children(parent).filter(function (r) { return parent || (r.tab || '') === tab; });
      var i = after ? rows.findIndex(function (r) { return r.id === after; }) : rows.length - 1;
      if (i < 0) return 0;
      if (i === rows.length - 1) return rows[i].order + 1;
      /* Reuse the source order unless inserting between two adjacent source lines. */
      return (rows[i].order + rows[i + 1].order) / 2;
    }
    function structural(tree0, it, name) {
      var n = it && tree0.get(it.id);
      if (!n || !tree0.visible(n.id)) return null;
      if (name === 'in') {
        var sibs = siblings(tree0, n), idx = sibs.findIndex(function (r) { return r.id === n.id; });
        var above = idx > 0 && sibs[idx - 1];
        if (!above || !byId.has(above.id) || !U.outline.isRealPage(above)) return null;
        return { parent: above.id, order: orderAfter(tree0, above.id, '', null) };
      }
      var parent = n.parent && tree0.get(n.parent);
      if (!parent || !byId.has(parent.id)) return null;
      var tab = parent.tab || '';
      return { parent: parent.parent, tab: tab, order: orderAfter(tree0, parent.parent, tab, parent.id) };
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
        var order = orderAfter(fresh, dest, tab, null);
        for (var i = 0; i < ids.length; i++) {
          var it = byId.get(ids[i]);
          if (!it || !fresh.visible(it.id)) continue;
          await patchSource(fresh, it, { parent: dest, tab: tab, order: order++ });
        }
        await reload();
      },
      arrow: async function (name, ids) {
        if (name === 'up' || name === 'down') {
          var updates = rankUpdates(ids, name === 'up' ? -1 : 1);
          for (var i = 0; i < updates.length; i++) {
            var p = updates[i];
            await U.tree.change(p.id, function (n) { return !n.deleted ? { tk: p.tk } : null; });
          }
        } else if (name === 'in' || name === 'out') {
          /* The first selected sibling uses the immediately preceding unselected source task;
             a selected preceding sibling moves with it, so resolve the group from the snapshot. */
          var fresh = await U.tree.load(), writes = [];
          ids.forEach(function (id) {
            var it = byId.get(id), n = fresh.get(id);
            if (!it || !n) return;
            var patch = structural(fresh, it, name);
            if (name === 'in') {
              var sibs = siblings(fresh, n), idx = sibs.findIndex(function (r) { return r.id === id; });
              while (idx > 0 && ids.indexOf(sibs[idx - 1].id) >= 0) idx--;
              var above = idx > 0 && sibs[idx - 1];
              patch = above && byId.has(above.id) && U.outline.isRealPage(above)
                ? { parent: above.id, order: orderAfter(fresh, above.id, '', null) } : null;
            }
            if (patch) writes.push({ it: it, patch: patch });
          });
          /* For multiple children outdenting after one parent, share the same insertion
             interval and keep their source order (not the hub ranking). */
          var groups = new Map();
          writes.forEach(function (w) {
            var source = fresh.get(w.it.id), key = name === 'in' ? w.patch.parent : source.parent;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(w);
          });
          for (var group of groups.values()) {
            group.sort(function (a, b) { return fresh.get(a.it.id).order - fresh.get(b.it.id).order; });
            var base = group[0].patch.order;
            var room = name === 'in' ? group.length : base - fresh.get(group[0].it.parent).order;
            for (var j = 0; j < group.length; j++) {
              group[j].patch.order = name === 'in' ? base + j : base - room + room * (j + 1) / group.length;
              await patchSource(fresh, group[j].it, group[j].patch);
            }
          }
        } else return;
        await reload();
      },
      refreshButtons: function (toolbar, ids) {
        toolbar.querySelector('#sel_up').disabled = !rankUpdates(ids, -1).length;
        toolbar.querySelector('#sel_down').disabled = !rankUpdates(ids, 1).length;
        toolbar.querySelector('#sel_out').disabled = !ids.some(function (id) { return structural(tree, byId.get(id), 'out'); });
        toolbar.querySelector('#sel_in').disabled = !ids.some(function (id) {
          var n = tree.get(id), sibs = n ? siblings(tree, n) : [];
          var idx = sibs.findIndex(function (r) { return r.id === id; });
          while (idx > 0 && ids.indexOf(sibs[idx - 1].id) >= 0) idx--;
          var above = idx > 0 && sibs[idx - 1];
          return above && byId.has(above.id) && U.outline.isRealPage(above);
        });
      }
    };
    list.taskSelection = ctx;
    if (connectorObserver) connectorObserver.disconnect();
    if (window.ResizeObserver) {
      connectorObserver = new ResizeObserver(function () { U.outline.connectRows(list); });
      connectorObserver.observe(list);
    }

    function renderRow(it, host, state) {
      if (state.count >= shownCount) return;
      state.count++;
      var item = el('div', null, 'oitem tkitem'); item.dataset.id = it.id;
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
      var meta = el('div', null, 'tkmeta'); meta.dir = 'ltr';
      var path = el('span', null, 'tkpath');
      [it.tab].concat(it.path).filter(Boolean).forEach(function (segment, i) {
        if (i) path.appendChild(document.createTextNode(' › '));
        var text = el('bdi', segment); path.appendChild(text);
      });
      meta.appendChild(path);
      if (it.due) {
        var due = el('span', taskDate(it), 'tkdate' + (it.state === 'overdue' && !it.done ? ' tkover' : ''));
        if (it.due.tag) due.title = it.due.tag.name;
        meta.appendChild(due);
      }
      it.values.forEach(function (value) {
        var text = el('bdi', value.text, 'tkvalue');
        text.title = [value.tag, value.name].filter(Boolean).join(' / ');
        meta.appendChild(text);
      });
      main.appendChild(meta); row.appendChild(main); row.appendChild(U.select.dot(it.id));
      item.appendChild(row); host.appendChild(item);
      if (kids.length && !shut) {
        var nest = el('div', null, 'ochildren tknest'); item.appendChild(nest);
        kids.forEach(function (child) { renderRow(child, nest, state); });
      }
    }
    function draw() {
      drawBar();
      var rows = items.filter(shown), open = items.filter(function (it) { return !it.done; }).length;
      byId = new Map(items.map(function (it) { return [it.id, it]; }));
      visibleGroups = groupsOf(rows);
      ctx.tree = tree; ctx.nodes = tree.nodes; ctx.defList = defs;
      note.textContent = rows.length ? open + ' open · ' + items.length + ' tasks in all'
        : items.length ? 'Nothing matches these filters.' : 'No tasks yet. Lines with a checkbox, a task tag or a reminder date gather here.';
      list.textContent = '';
      var state = { count: 0 };
      (visibleGroups.get(null) || []).forEach(function (it) { renderRow(it, list, state); });
      if (state.count === shownCount && rows.length > shownCount) {
        var more = el('button', 'Show more', 'rbtn sm tkmore'); more.type = 'button';
        more.addEventListener('click', function () { shownCount += 100; draw(); }); list.appendChild(more);
      }
      U.select.place();
    }
    /* Close the filters on an outside tap or Escape. Shared selection handles the action bar. */
    if (renderAbort) renderAbort.abort();
    renderAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var sig = renderAbort ? { signal: renderAbort.signal } : undefined;
    document.addEventListener('click', function (e) {
      if (!wrap.isConnected || !openMenu) return;
      var t = e.target;
      if (t && !t.isConnected) return;   /* a redraw detached it: the tap was inside, not outside */
      if (t && t.closest && t.closest('.tkbar, .tkmenu, .selbar, .seldot')) return;
      openMenu = null; draw();
    }, sig);
    document.addEventListener('keydown', function (e) {
      if (!wrap.isConnected || e.key !== 'Escape' || !openMenu) return;
      openMenu = null; draw();
    }, sig);
    draw();
  }

  U.tasksHub = { build: build, buildFrom: buildFrom, siblings: siblings, groupsOf: groupsOf, rankStep: rankStep, menuToggle: menuToggle };
  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: render });
})();
