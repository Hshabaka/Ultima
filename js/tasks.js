/* Ultima Tasks hub (#/tasks): every task in the app, in one place.
   A line is a task when any of these is true, wherever it lives (any Home tab, any page):
   - it carries a checkbox (cb 1 open, cb 2 done), or
   - it is a root line filed under the built-in "tasks" tab (where new captures land), or
   - it carries a task tag (a tag definition with task: true, e.g. #Task), or
   - one of its tag Dates has Reminder on or a Repeat.
   It reads through the same data API as Search (tree, Home tabs, tag definitions, tag data).
   Filters are three icon buttons with drop lists. The circle at the right of a task (the outline
   select dot) opens an action bar under it: tag or untag, move up or down, mark done or open.
   Moving writes a hub order (node field tk) so the row visibly swaps with its neighbour in this
   page, and also swaps sibling order at home. Completed tasks are hidden by default. */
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
        state: d.due ? (d.due.eff < t0 ? 'overdue' : d.due.eff === t0 ? 'today' : 'later') : 'nodate',
        tab: tabName(path),
        path: path.slice(0, -1).map(function (x) { return (tree.nodes[x] && tree.nodes[x].title) || 'Untitled'; }),
        order: n.order || 0, tk: n.tk != null && isFinite(+n.tk) ? +n.tk : null
      });
    });
    var rank = { overdue: 0, today: 1, later: 2, nodate: 3 };
    out.sort(function (a, b) {
      return (a.done - b.done) || (rank[a.state] - rank[b.state]) || hubCmp(a, b) ||
        ((a.due ? a.due.eff + a.due.time : '') < (b.due ? b.due.eff + b.due.time : '') ? -1 : 1) ||
        (a.order - b.order);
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

  /* The order value that moves id one step dir (-1 up, 1 down) among sorted siblings,
     or null at the end. Midpoint between the new neighbours, like outline orderAfter. */
  function moveOrder(sibs, id, dir) {
    var i = sibs.findIndex(function (s) { return s.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= sibs.length) return null;
    var rest = sibs.filter(function (s) { return s.id !== id; });
    var at = dir < 0 ? j : j;   /* insert position in rest: before j going up, after j going down */
    var a = at > 0 ? rest[at - 1].order : null;
    var b = at < rest.length ? rest[at].order : null;
    if (a == null && b == null) return 0;
    if (a == null) return b - 1;
    if (b == null) return a + 1;
    if (b - a < 1e-7) return null;   /* too tight: caller renumbers the siblings first */
    return (a + b) / 2;
  }

  /* Hub order comparison: a moved task (tk set) keeps its place ahead of never-moved ones
     in the same group; two moved tasks compare by tk. */
  function hubCmp(a, b) {
    if (a.tk != null && b.tk != null) return a.tk - b.tk;
    if (a.tk != null) return -1;
    if (b.tk != null) return 1;
    return 0;
  }

  /* The tk assignments that swap id with its visible neighbour one step dir, or null at the
     visible ends. When every visible row already carries a strictly rising tk, only the two
     swapped rows change; otherwise the visible rows first get sequential tk in their current
     order, so the swap is exactly the two neighbours trading places. */
  function hubSwap(rows, id, dir) {
    var i = rows.findIndex(function (r) { return r.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= rows.length) return null;
    var rising = rows.every(function (r, k) { return r.tk != null && (k === 0 || r.tk > rows[k - 1].tk); });
    if (rising) return [{ id: rows[i].id, tk: rows[j].tk }, { id: rows[j].id, tk: rows[i].tk }];
    return rows.map(function (r, k) {
      return { id: r.id, tk: k === i ? j : k === j ? i : k };
    });
  }

  /* Which filter drop list a tap leaves open: tapping the open one closes it. */
  function menuToggle(open, key) { return open === key ? null : key; }

  /* The stored date after completing a repeating task: the occurrence after
     the one currently shown, keeping its time. Pure, for tests. */
  function advanceRepeat(due) {
    if (!due || !due.rep) return null;
    var next = U.fields.nextDay(U.fields.addDays(due.eff, 1), due.rep);
    /* nextDay only moves forward from a past anchor; anchor the new stored day
       at the shown occurrence plus one step instead. */
    var step = { day: 1, week: 7 };
    var m = /^(\d{1,3}):(day|week|month|year)$/.exec(due.rep);
    var n = m ? Math.max(1, +m[1]) : 1, unit = m ? m[2] : due.rep;
    if (unit === 'day' || unit === 'week') next = U.fields.addDays(due.eff, n * step[unit]);
    else {
      var y = +due.eff.slice(0, 4), mo = +due.eff.slice(5, 7) - 1, d = +due.eff.slice(8, 10);
      var ty = unit === 'month' ? y + Math.floor((mo + n) / 12) : y + n;
      var tm = unit === 'month' ? (mo + n) % 12 : mo;
      var x = new Date(ty, tm, Math.min(d, new Date(ty, tm + 1, 0).getDate()));
      next = x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
    }
    return next + (due.time ? 'T' + due.time : '');
  }
  /* Snooze: tomorrow from the later of today and the shown day, keeping time. */
  function snoozeValue(due, today) {
    var base = due && due.eff > today ? due.eff : today;
    return U.fields.addDays(base, 1) + (due && due.time ? 'T' + due.time : '');
  }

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

  function dueText(it) {
    if (!it.due) return '';
    var when = it.state === 'overdue' ? 'Overdue \u00b7 ' + U.fields.dateText(it.due.eff)
      : it.state === 'today' ? 'Today' : U.fields.dateText(it.due.eff);
    if (it.due.time) when += ' \u00b7 ' + U.fields.timeText(it.due.time);
    if (it.due.rep) when += ' \u00b7 repeats';
    return when;
  }

  var renderAbort = null;
  async function render(box) {
    var wrap = el('div', null, 'srch tkwrap');
    var presetSlot = el('div', null, 'tkpresets');
    var bar = el('div', null, 'tkbar');
    var menuSlot = el('div', null, 'tkmenuslot');
    var note = el('p', '', 'srchnote');
    var list = el('div', null, 'srchres');
    wrap.appendChild(presetSlot); wrap.appendChild(bar); wrap.appendChild(menuSlot); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    var data = await build(), items = data.items, defs = data.defs, tree = data.tree;
    var openMenu = null;    /* which filter drop list is open: 'status' | 'due' | 'source' */
    var selId = null;       /* the task whose action bar is open */
    var tagOpen = false;    /* the tag picker inside the action bar */
    var shownCount = 100;   /* rows drawn at once; Show more adds another page (search caps at 100 too) */

    async function reload() {
      data = await build(); items = data.items; defs = data.defs; tree = data.tree;
      if (selId && !items.some(function (it) { return it.id === selId; })) { selId = null; tagOpen = false; }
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
    function actBtn(icon, label, fn, disabled) {
      var b = el('button', null, 'rbtn sm tkactb');
      b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
      if (disabled) b.disabled = true;
      b.appendChild(U.select && U.select.ICONS && U.select.ICONS[icon] ? U.select.icon(icon) : U.fields.svg(icon));
      b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
      return b;
    }
    async function toggleDone(it) {
      if (!it.done && it.due && it.due.rep) {
        /* Completing a repeating task advances it to its next occurrence and
           keeps it open, instead of checking it off for good. */
        await U.tags.setValue(it.id, it.due.tagId, it.due.fieldId, advanceRepeat(it.due));
        if (it.cb === 2) await U.tree.change(it.id, function (n) { if (!n.deleted) return { cb: 1 }; });
      } else if (it.done) {
        /* Reopen: clear the line checkbox and any tag Checkbox field that
           marked it done, so it truly comes back. */
        await U.tree.change(it.id, function (n) { if (!n.deleted) return { cb: 1 }; });
        for (var i = 0; i < it.tags.length; i++) {
          var fields = it.tags[i].fields || [];
          for (var j = 0; j < fields.length; j++) {
            if (fields[j].type === 'checkbox') await U.tags.setValue(it.id, it.tags[i].id, fields[j].id, false);
          }
        }
      } else {
        await U.tree.change(it.id, function (n) { if (!n.deleted) return { cb: 2 }; });
      }
      if (U.alerts) U.alerts.refresh();
      await reload();
    }
    async function snooze(it) {
      if (!it.due) return;
      await U.tags.setValue(it.id, it.due.tagId, it.due.fieldId, snoozeValue(it.due, U.fields.today()));
      if (U.alerts) U.alerts.refresh();
      await reload();
    }
    async function moveSibling(it, dir) {
      var node = tree.get(it.id);
      if (!node) return;
      var sibs = siblings(tree, node);
      var order = moveOrder(sibs, it.id, dir);
      if (order == null) {
        var i = sibs.findIndex(function (s) { return s.id === it.id; });
        if (i + dir < 0 || i + dir >= sibs.length) return;
        for (var k = 0; k < sibs.length; k++) {
          if (sibs[k].order !== k) await U.tree.change(sibs[k].id, (function (v) {
            return function (n) { if (!n.deleted) return { order: v }; };
          })(k));
        }
        var fresh = await build(); tree = fresh.tree;
        node = tree.get(it.id); sibs = siblings(tree, node);
        order = moveOrder(sibs, it.id, dir);
        if (order == null) return;
      }
      await U.tree.change(it.id, function (n) { if (!n.deleted) return { order: order }; });
    }
    /* Move visibly in this page: swap hub order with the adjacent visible row, keep the
       sibling order at home in step, then reload once. */
    async function move(it, dir) {
      var rows = items.filter(shown);
      var assign = hubSwap(rows, it.id, dir);
      if (!assign) return;
      for (var k = 0; k < assign.length; k++) {
        await U.tree.change(assign[k].id, (function (v) {
          return function (n) { if (!n.deleted) return { tk: v }; };
        })(assign[k].tk));
      }
      await moveSibling(it, dir);
      await reload();
    }
    function tagPicker(it) {
      var pick = el('div', null, 'picklist tgl tktags');
      if (!defs.length) {
        pick.appendChild(el('p', 'There are no tags yet. Make one on the Tags page.', 'srchnote'));
        return pick;
      }
      defs.forEach(function (d) {
        var on = it.tags.some(function (t) { return t.id === d.id; });
        var b = el('button', null, 'pkrow tgrow' + (on ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.setAttribute('aria-label', (on ? 'Remove tag ' : 'Add tag ') + d.name);
        var col = /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : '#9aa0a6';
        b.style.setProperty('--c', col); b.style.setProperty('--cs', col + '2e'); b.style.setProperty('--cb', col + '22');
        b.appendChild(el('span', null, 'tgdot'));
        b.appendChild(el('span', '# ' + d.name, 'chip tgchip'));
        if (on) b.appendChild(U.fields.svg('check', 'tktagck'));
        b.addEventListener('click', async function (e) {
          e.stopPropagation();
          if (on) await U.tags.untag(it.id, d.id); else await U.tags.tag(it.id, d.id);
          if (U.alerts) U.alerts.refresh();
          await reload();
        });
        pick.appendChild(b);
      });
      return pick;
    }
    /* The bar under the selected task: tag, move up, move down, done/open. */
    function actionBar(it, rows) {
      var box2 = el('div', null, 'tkact');
      var i = rows.findIndex(function (r) { return r.id === it.id; });
      box2.appendChild(actBtn('tag', 'Tag', function () { tagOpen = !tagOpen; draw(); }));
      box2.appendChild(actBtn('up', 'Move up', function () { move(it, -1); }, i <= 0));
      box2.appendChild(actBtn('down', 'Move down', function () { move(it, 1); }, i < 0 || i >= rows.length - 1));
      box2.appendChild(actBtn('date', 'Snooze to tomorrow', function () { snooze(it); }, !it.due || it.done));
      var doneB = actBtn('check', it.done ? 'Mark open' : (it.due && it.due.rep ? 'Done, next occurrence' : 'Mark done'), function () { toggleDone(it); });
      if (it.done) doneB.classList.add('on');
      box2.appendChild(doneB);
      var wrap2 = el('div', null, 'tkactwrap');
      wrap2.appendChild(box2);
      if (tagOpen) wrap2.appendChild(tagPicker(it));
      return wrap2;
    }
    function draw() {
      drawBar();
      var rows = items.filter(shown);
      var open = items.filter(function (it) { return !it.done; }).length;
      note.textContent = rows.length ? open + ' open \u00b7 ' + items.length + ' tasks in all'
        : items.length ? 'Nothing matches these filters.' : 'No tasks yet. Lines with a checkbox, a task tag or a reminder date gather here.';
      list.textContent = '';
      rows.slice(0, shownCount).forEach(function (it) {
        var row = el('div', null, 'srow tkitem' + (selId === it.id ? ' sel' : ''));
        var cb = el('button', null, 'cbx' + (it.done ? ' on' : ''));
        cb.type = 'button';
        cb.setAttribute('role', 'checkbox');
        cb.setAttribute('aria-checked', it.done ? 'true' : 'false');
        cb.setAttribute('aria-label', 'Done');
        cb.appendChild(U.fields.svg('check'));
        cb.addEventListener('click', function () { toggleDone(it); });
        var main = el('span', null, 'smain');
        var title = el('span', it.title || 'Untitled', 'stitle' + (it.done ? ' tkdone' : ''));
        title.setAttribute('dir', 'auto');
        main.appendChild(title);
        var sub = ['Home'].concat(it.tab ? [it.tab] : [], it.path).join(' > ');
        var due = dueText(it);
        main.appendChild(el('span', due ? sub + ' \u00b7 ' + due : sub, 'spath' + (it.state === 'overdue' && !it.done ? ' tkover' : '')));
        if (it.tags.length) {
          var tr = el('span', null, 'stags');
          it.tags.forEach(function (t) { tr.appendChild(tagChip(t)); });
          main.appendChild(tr);
        }
        main.addEventListener('click', function () { U.go('p/' + it.id); });
        /* the outline select circle, at the far right: opens the action bar under this task */
        var dot = el('button', null, 'seldot' + (selId === it.id ? ' on' : ''));
        dot.type = 'button'; dot.dataset.id = it.id;
        dot.setAttribute('aria-label', 'Task actions');
        dot.setAttribute('aria-pressed', selId === it.id ? 'true' : 'false');
        dot.addEventListener('click', function (e) {
          e.stopPropagation();
          if (selId === it.id) { selId = null; tagOpen = false; }
          else { selId = it.id; tagOpen = false; }
          draw();
        });
        row.appendChild(cb); row.appendChild(main); row.appendChild(dot);
        list.appendChild(row);
        if (selId === it.id) list.appendChild(actionBar(it, rows));
      });
      if (rows.length > shownCount) {
        var more = el('button', 'Show more (' + (rows.length - shownCount) + ' more)', 'rbtn sm tkmore');
        more.type = 'button';
        more.addEventListener('click', function () { shownCount += 100; draw(); });
        list.appendChild(more);
      }
    }
    /* tap outside the bar, menu or selected task closes them; Escape does the same */
    if (renderAbort) renderAbort.abort();
    renderAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var sig = renderAbort ? { signal: renderAbort.signal } : undefined;
    document.addEventListener('click', function (e) {
      if (!wrap.isConnected || (!openMenu && !selId)) return;
      var t = e.target;
      if (t && !t.isConnected) return;   /* a redraw detached it: the tap was inside, not outside */
      if (t && t.closest && t.closest('.tkbar, .tkmenu, .tkactwrap, .seldot')) return;
      openMenu = null; selId = null; tagOpen = false; draw();
    }, sig);
    document.addEventListener('keydown', function (e) {
      if (!wrap.isConnected || e.key !== 'Escape' || (!openMenu && !selId)) return;
      openMenu = null; selId = null; tagOpen = false; draw();
    }, sig);
    draw();
  }

  U.tasksHub = { build: build, buildFrom: buildFrom, siblings: siblings, moveOrder: moveOrder, hubSwap: hubSwap, menuToggle: menuToggle, advanceRepeat: advanceRepeat, snoozeValue: snoozeValue };
  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: render });
})();
