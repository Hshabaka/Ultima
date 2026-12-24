/* Tasks data collection and order, with no screen state or DOM. Task State still owns the task rule. */
(function () {
  'use strict';
  var U = window.Ultima;

  function fieldValues(tags, td, due, tree) {
    var out = [];
    tags.forEach(function (tag) {
      var vals = td && td.values && td.values[tag.id] || {};
      (tag.fields || []).forEach(function (field) {
        if (due && due.tagId === tag.id && due.fieldId === field.id) return;
        var value = vals[field.id], target = field.type === 'node' && tree.nodes[value];
        var text = U.fields.text(field, value, U.pageLabel.reference(target, ''));
        if (text !== '') out.push({ name: field.name, tag: tag.name, text: text });
      });
    });
    return out;
  }

  /* Build the task list from what is on the device. The caller reads; this collects, classifies and sorts. */
  function buildFrom(tree, defs, tdata, tabs) {
    var byTag = {}, t0 = U.fields.today();
    defs.forEach(function (d) { byTag[d.id] = d; });
    var locations = U.tree.locationIndex(tabs);
    var out = [];
    Object.keys(tree.nodes).forEach(function (id) {
      var n = tree.nodes[id];
      if (!tree.visible(id)) return;
      var td = tdata[id], tags = [];
      if (td) td.tags.forEach(function (tid) { if (byTag[tid]) tags.push(byTag[tid]); });
      var status = U.taskState.classify(n, tags, td && td.values, true), due = status.due;
      if (!status.isTask) return;
      var loc = locations.forNode(tree, id), path = loc.path, tab = loc.source;
      out.push({
        id: id, title: n.title || '', cb: n.cb || 0, done: status.done, tags: tags, due: due, parent: n.parent || null,
        values: fieldValues(tags, td, due, tree),
        captureOnly: status.captureOnly,
        state: due ? (due.eff < t0 ? 'overdue' : due.eff === t0 ? 'today' : 'later') : 'nodate',
        tab: tab ? tab.name : '', tabId: tab ? tab.id : '',
        path: path.slice(0, -1).map(function (x) { return U.pageLabel.title(tree.nodes[x]); }),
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

  function matchesFilter(it, filter) {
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

  function rankGroupState(rows) {
    return JSON.stringify(rows.map(function (r) { return [r.id, r.parent, r.tabId, r.order, r.tk, r.done, r.state]; }));
  }

  function rankCurrentGroups(snapshot, tabs, filter) {
    var tree = U.tree.fromRecords(snapshot[0]), tagData = Object.create(null);
    var defs = snapshot[1].filter(function (r) { return !r.deleted; }).map(U.tags.parseDef).filter(function (d) { return d && !d.deleted; });
    defs.sort(function (a, b) { return a.order - b.order || (a.id < b.id ? -1 : 1); });
    snapshot[2].forEach(function (r) { if (!r.deleted) { var d = U.tags.parseData(r); tagData[d.id] = d; } });
    var rows = buildFrom(tree, defs, tagData, U.home.decode(tabs).tabs);
    return groupsOf(rows.filter(function (it) { return matchesFilter(it, filter); }));
  }

  /* Section headings do not affect order or folding. Mixed open dates, and a dateless root with dated descendants, use Scheduled. Done descendants do not make a group mixed. */
  function sectionState(it, groups) {
    var dated = new Set(), openBelow = false, stack = (groups.get(it.id) || []).slice();
    while (stack.length) {
      var child = stack.pop();
      if (!child.done) {
        openBelow = true;
        if (child.state !== 'nodate') dated.add(child.state);
      }
      (groups.get(child.id) || []).forEach(function (g) { stack.push(g); });
    }
    if (it.done) return openBelow ? 'scheduled' : 'done';
    if (it.state !== 'nodate') dated.add(it.state);
    if (dated.size > 1 || (it.state === 'nodate' && dated.size)) return 'scheduled';
    return it.state;
  }

  function rankPlan(visibleGroups, ids, dir) {
    var updates = [], expected = new Map();
    visibleGroups.forEach(function (rows, key) {
      var groupUpdates = rankStep(rows, ids, dir);
      if (!groupUpdates.length) return;
      expected.set(key, rankGroupState(rows));
      updates = updates.concat(groupUpdates);
    });
    return { updates: updates, expected: expected };
  }

  U.tasksModel = { build: build, buildFrom: buildFrom, groupsOf: groupsOf, rankStep: rankStep,
    matchesFilter: matchesFilter, rankGroupState: rankGroupState, rankCurrentGroups: rankCurrentGroups,
    rankPlan: rankPlan, sectionState: sectionState };
})();
