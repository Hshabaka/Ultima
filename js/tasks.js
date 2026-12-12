/* Ultima Tasks hub (#/tasks): every task in the app, in one place.
   A line is a task when any of these is true, wherever it lives (any Home tab, any page):
   - it carries a checkbox (cb 1 open, cb 2 done), or
   - it is a root line filed under the built-in "tasks" tab (where new captures land), or
   - it carries a task tag (a tag definition with task: true, e.g. #Task), or
   - one of its tag Dates has Reminder on or a Repeat.
   It reads through the same data API as Search (tree, Home tabs, tag definitions, tag data)
   and writes only the checkbox, through U.tree.change. Completed tasks are hidden by default. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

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
        var p = { eff: U.fields.nextDay(day, rep), time: U.fields.tpart(v), rem: rem, rep: rep, tag: d };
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
      if (n.deleted || n._recovered) return;
      var ok = true, p = n, guard = 0;
      while (p && p.parent && guard++ < 1000) { p = tree.nodes[p.parent]; if (!p || p.deleted) { ok = false; break; } }
      if (!ok) return;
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
        id: id, title: n.title || '', cb: n.cb || 0, done: done, tags: tags, due: d.due,
        state: d.due ? (d.due.eff < t0 ? 'overdue' : d.due.eff === t0 ? 'today' : 'later') : 'nodate',
        tab: tabName(path),
        path: path.slice(0, -1).map(function (x) { return (tree.nodes[x] && tree.nodes[x].title) || 'Untitled'; }),
        order: n.order || 0
      });
    });
    var rank = { overdue: 0, today: 1, later: 2, nodate: 3 };
    out.sort(function (a, b) {
      return (a.done - b.done) || (rank[a.state] - rank[b.state]) ||
        ((a.due ? a.due.eff + a.due.time : '') < (b.due ? b.due.eff + b.due.time : '') ? -1 : 1) ||
        (a.order - b.order);
    });
    return out;
  }

  async function build() {
    var tree = await U.tree.load(), defs = await U.tags.list();
    var recs = await U.data.list(U.tags.TDIR), tdata = {};
    recs.forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    var tabs = U.home && U.home.load ? await U.home.load() : [];
    return buildFrom(tree, defs, tdata, tabs);
  }

  /* Filter choices survive leaving and returning within the session. Completed hidden by default. */
  var filter = { status: 'open', due: 'all', source: 'all' };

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

  async function render(box) {
    var wrap = el('div', null, 'srch tkwrap');
    var bar = el('div', null, 'tkbar');
    var note = el('p', '', 'srchnote');
    var list = el('div', null, 'srchres');
    wrap.appendChild(bar); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    var items = await build();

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
    function chipRow(label, key, opts) {
      var row = el('div', null, 'tkrow');
      row.appendChild(el('span', label, 'tklab'));
      opts.forEach(function (o) {
        var b = el('button', o.label, 'gchip' + (filter[key] === o.key ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', filter[key] === o.key ? 'true' : 'false');
        b.addEventListener('click', function () { filter[key] = o.key; draw(); });
        row.appendChild(b);
      });
      return row;
    }
    function draw() {
      bar.textContent = '';
      bar.appendChild(chipRow('Show', 'status', [
        { key: 'open', label: 'Open' }, { key: 'all', label: 'All' }, { key: 'done', label: 'Completed' }
      ]));
      bar.appendChild(chipRow('Due', 'due', [
        { key: 'all', label: 'Any date' }, { key: 'overdue', label: 'Overdue' },
        { key: 'today', label: 'Today' }, { key: 'later', label: 'Upcoming' }, { key: 'nodate', label: 'No date' }
      ]));
      var src = sources();
      if (src.length > 1) bar.appendChild(chipRow('From', 'source', [{ key: 'all', label: 'Everywhere' }].concat(src)));

      var rows = items.filter(shown);
      var open = items.filter(function (it) { return !it.done; }).length;
      note.textContent = rows.length ? open + ' open \u00b7 ' + items.length + ' tasks in all'
        : items.length ? 'Nothing matches these filters.' : 'No tasks yet. Lines with a checkbox, a task tag or a reminder date gather here.';
      list.textContent = '';
      rows.forEach(function (it) {
        var row = el('div', null, 'srow tkitem');
        var cb = el('button', null, 'cbx' + (it.done ? ' on' : ''));
        cb.type = 'button';
        cb.setAttribute('role', 'checkbox');
        cb.setAttribute('aria-checked', it.done ? 'true' : 'false');
        cb.setAttribute('aria-label', 'Done');
        cb.appendChild(U.fields.svg('check'));
        cb.addEventListener('click', async function () {
          var next = it.done ? 1 : 2;
          await U.tree.change(it.id, function (n) { if (!n.deleted) return { cb: next }; });
          it.cb = next; it.done = next === 2;
          if (U.alerts) U.alerts.refresh();
          draw();
        });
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
        row.appendChild(cb); row.appendChild(main);
        list.appendChild(row);
      });
    }
    draw();
  }

  U.tasksHub = { build: build, buildFrom: buildFrom };
  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: render });
})();
