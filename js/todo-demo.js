/* Ultima TEST BUILD: Microsoft To Do bridge.
   Talks to Microsoft To Do through Microsoft Graph, using the app's existing OneDrive
   sign-in (same app registration; the only added permission is Tasks.ReadWrite, which
   Microsoft lists as "Create, read, update, and delete your tasks and task lists" and
   does not need admin consent). Nothing is signed in or consented by the app itself -
   the connection happens only when the owner taps sign-in.
     - slash menu "To Do" turns a line into a task in the default Microsoft To Do list;
     - the Tasks home tab aggregates slash-linked tasks, Microsoft-pulled tasks and local
       task-tagged lines, each kind visibly marked;
     - references into notes use the app's own reference lines, which carry a live checkbox;
     - title, checkbox and reminder sync both ways through a hidden task id (last write wins). */
(function () {
  'use strict';
  var U = window.Ultima = window.Ultima || {};
  var el = U.el;

  var LINKS = '/todo-links.json';           // nodeId -> { taskId, m } ; lives with the app data, syncs like everything else
  var GRAPH = 'https://graph.microsoft.com/v1.0';

  /* ---------- real Microsoft To Do provider (Graph) ---------- */
  function authError() { var e = new Error('Microsoft sign-in needed'); e.kind = 'auth'; return e; }
  async function graph(path, method, body) {
    if (!U.odAuth || !U.odAuth.signedIn()) throw authError();
    var tok = await U.odAuth.token();
    if (!tok) throw authError();
    var r;
    try {
      r = await fetch(GRAPH + path, {
        method: method || 'GET',
        headers: Object.assign({ Authorization: 'Bearer ' + tok }, body ? { 'Content-Type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (x) { var n = new Error('No connection'); n.kind = 'network'; throw n; }
    if (r.status === 401 || r.status === 403) throw authError();
    if (!r.ok) throw new Error('graph ' + r.status);
    if (r.status === 204) return null;
    return r.json();
  }
  /* Graph task -> flat shape used by the UI: { id: 'listId/taskId', title, status, reminderOn,
     reminderDateTime, dueDateTime, body, createdDateTime, m } */
  function fromGraph(listId, t) {
    return {
      id: listId + '/' + t.id,
      title: t.title || '',
      status: t.status === 'completed' ? 'completed' : 'notStarted',
      reminderOn: !!t.isReminderOn,
      reminderDateTime: t.reminderDateTime && t.reminderDateTime.dateTime ? String(t.reminderDateTime.dateTime).slice(0, 19) : null,
      dueDateTime: t.dueDateTime && t.dueDateTime.dateTime ? String(t.dueDateTime.dateTime).slice(0, 19) : null,
      body: t.body && t.body.content ? t.body.content : '',
      createdDateTime: t.createdDateTime || null,
      m: t.lastModifiedDateTime ? Date.parse(t.lastModifiedDateTime) : 0
    };
  }
  /* Local wall time ('YYYY-MM-DDTHH:mm[:ss]') with his real timezone - never bare UTC,
     so a 9:00 reminder in Ultima is 9:00 on his phone. */
  function wall(x) { var s = String(x).replace(/Z$/, ''); return s.length === 16 ? s + ':00' : s; }
  function toGraph(patch) {
    var b = {};
    if (patch.title !== undefined) b.title = patch.title;
    if (patch.status !== undefined) b.status = patch.status === 'completed' ? 'completed' : 'notStarted';
    if (patch.reminderOn !== undefined) b.isReminderOn = !!patch.reminderOn;
    if (patch.reminderDateTime !== undefined) b.reminderDateTime = patch.reminderDateTime ? { dateTime: wall(patch.reminderDateTime), timeZone: 'Asia/Riyadh' } : null;
    if (patch.dueDateTime !== undefined) b.dueDateTime = patch.dueDateTime ? { dateTime: wall(patch.dueDateTime), timeZone: 'Asia/Riyadh' } : null;
    return b;
  }
  var provider = {
    _cache: null,
    _defaultList: null,
    _bg: null,
    _fetchAll: async function () {
      var lists = (await graph('/me/todo/lists?$top=50')).value || [];
      var all = [];
      for (var i = 0; i < lists.length; i++) {
        if (lists[i].wellknownListName === 'defaultList') this._defaultList = lists[i].id;
        var tasks = (await graph('/me/todo/lists/' + encodeURIComponent(lists[i].id) + '/tasks?$top=100')).value || [];
        for (var j = 0; j < tasks.length; j++) all.push(fromGraph(lists[i].id, tasks[j]));
      }
      if (!this._defaultList && lists.length) this._defaultList = lists[0].id;
      this._cache = all;
      return all;
    },
    /* Cache-first: the UI never waits on Graph. A fresh value triggers a background refetch. */
    list: async function (fresh) {
      if (this._cache) {
        if (fresh && !this._bg) {
          var p = this;
          this._bg = this._fetchAll().catch(function () {}).then(function () { p._bg = null; });
        }
        return this._cache;
      }
      return this._fetchAll();
    },
    get: async function (id) {
      var t = await this.list();
      return t.filter(function (x) { return x.id === id; })[0] || null;
    },
    create: async function (title, reminderOn, reminderDateTime, dueDateTime) {
      var listId = this._defaultList;
      if (!listId) { await this.list(true); listId = this._defaultList; }
      var body = { title: String(title || ''), isReminderOn: !!reminderOn };
      if (reminderOn && reminderDateTime) body.reminderDateTime = { dateTime: wall(reminderDateTime), timeZone: 'Asia/Riyadh' };
      if (dueDateTime) body.dueDateTime = { dateTime: wall(dueDateTime), timeZone: 'Asia/Riyadh' };
      var t = await graph('/me/todo/lists/' + encodeURIComponent(listId) + '/tasks', 'POST', body);
      var task = fromGraph(listId, t);
      if (this._cache) this._cache.push(task);
      return task;
    },
    /* Optimistic: the cache updates instantly; the Graph write runs behind it. */
    update: async function (id, patch) {
      var parts = String(id).split('/'), listId = parts[0], taskId = parts.slice(1).join('/');
      if (this._cache) {
        for (var i = 0; i < this._cache.length; i++) {
          var t = this._cache[i];
          if (t.id !== id) continue;
          if (patch.title !== undefined) t.title = patch.title;
          if (patch.status !== undefined) t.status = patch.status;
          if (patch.reminderOn !== undefined) t.reminderOn = !!patch.reminderOn;
          if (patch.reminderDateTime !== undefined) t.reminderDateTime = patch.reminderDateTime;
          if (patch.dueDateTime !== undefined) t.dueDateTime = patch.dueDateTime;
          t.m = Date.now();
        }
      }
      var body = toGraph(patch);
      try {
        var remote = await graph('/me/todo/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId), 'PATCH', body);
        var task = fromGraph(listId, remote);
        if (this._cache) {
          for (var j = 0; j < this._cache.length; j++) if (this._cache[j].id === id) this._cache[j] = task;
        }
        return task;
      } catch (e) {
        this._bg = this._fetchAll().catch(function () {}).then(function () { provider._bg = null; });
        throw e;
      }
    },
    delete: async function (id) {
      var parts = String(id).split('/'), listId = parts[0], taskId = parts.slice(1).join('/');
      if (!listId || !taskId) throw new Error('Missing task identity');
      if (this._bg) await this._bg;
      await graph('/me/todo/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId), 'DELETE');
      if (this._cache) this._cache = this._cache.filter(function (x) { return x.id !== id; });
    }
  };

  /* ---------- link map: tree node <-> provider task ---------- */
  var links = null;
  async function loadLinks() {
    var txt = await U.data.read(LINKS);
    var d = null;
    try { d = JSON.parse(txt || 'null'); } catch (e) { d = null; }
    links = (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
    return links;
  }
  async function saveLinks() {
    await U.data.change(LINKS, function () { return JSON.stringify(links); });
  }

  /* ---------- two-way sync between a linked line and its task ----------
     The task is the reference for title/status/reminder/due. The line keeps its own
     children, tags and fields locally - those never reach the provider. */
  var pushing = false, deleting = false;
  async function pushNodeToTask(nodeId) {
    if (pushing || deleting || !links || !links[nodeId]) return;
    pushing = true;
    try {
      var t = await U.tree.load(), n = t.get(nodeId);
      if (!n || n.deleted) return;
      var task = await provider.get(links[nodeId].taskId);
      if (!task) return;
      var patch = { title: n.title, status: n.cb === 2 ? 'completed' : 'notStarted' };
      if (task.title !== patch.title || task.status !== patch.status) await provider.update(task.id, patch);
      links[nodeId].m = Date.now();
      await saveLinks();
    } finally { pushing = false; }
  }
  var syncPromise = null;
  function syncDown() {
    if (syncPromise) return syncPromise;
    if (pushing || deleting) return Promise.resolve(0);
    syncPromise = reconcileLinks().finally(function () { syncPromise = null; });
    return syncPromise;
  }
  async function reconcileLinks() {
    if (!links) await loadLinks();
    var changes = 0, tree = await U.tree.load();
    var tasks = await provider.list(true), active = Object.create(null);
    /* Keep exact old node IDs in the registry while references can still name them.
       Missing from a cached or paginated task list is not proof that a task was deleted. */
    for (var nodeId in links) {
      var n = tree.get(nodeId), link = links[nodeId];
      if (!n || n.deleted || !link || !link.taskId) continue;
      active[link.taskId] = nodeId;
      var task = tasks.find(function (x) { return x.id === link.taskId; });
      if (task && task.m > (link.m || 0) && (task.title !== n.title || (task.status === 'completed') !== (n.cb === 2))) {
        await origPatch(nodeId, { title: task.title, cb: task.status === 'completed' ? 2 : 1 });
        link.m = task.m;
        await saveLinks();
        changes++;
      }
    }
    for (var i = 0; i < tasks.length; i++) {
      var item = tasks[i];
      if (active[item.id]) continue;
      var homeId = await msHome();
      var line = await U.tree.create({ parent: homeId, title: item.title, cb: item.status === 'completed' ? 2 : 1 });
      links[line.id] = { taskId: item.id, m: item.m || Date.now() };
      active[item.id] = line.id;
      await saveLinks();
      changes++;
    }
    for (var rid in tree.nodes) {
      var ref = tree.get(rid), target = ref && tree.get(ref.ref);
      if (!ref || ref.deleted || ref.t !== 'ref' || (target && !target.deleted)) continue;
      var oldId = ref.ref, previous = links[oldId], newHome = previous && active[previous.taskId];
      if (!newHome || newHome === oldId) continue;
      await U.tree.change(rid, function (live) {
        if (!live.deleted && live.t === 'ref' && live.ref === oldId) return { ref: newHome };
      });
      changes++;
    }
    return changes;
  }

  /* Wrap tree writes: a linked line edited in the outline pushes title/status to the task. */
  var origPatch = U.tree.patch;
  U.tree.patch = function (id, patch) {
    var r = origPatch.call(this, id, patch);
    if (links && links[id] && patch && (patch.title !== undefined || patch.cb !== undefined)) {
      Promise.resolve(r).then(function () { pushNodeToTask(id); });
    }
    return r;
  };

  /* ---------- helpers used by the outline patches ---------- */
  /* Slash menu "To Do": link this line to a new task in the fictional Microsoft list.
     The title comes from the caller: a just-created line is not in the device store yet. */
  U.todoDemoLink = async function (nodeId, title) {
    if (!links) await loadLinks();
    if (links[nodeId]) return;
    var task = await provider.create(title || 'New task', false, null, null);
    links[nodeId] = { taskId: task.id, m: Date.now() };
    await saveLinks();
  };

  /* Linked lines: a To Do checkmark inline after the line's dot, before the title
     (same placement as the OneDrive cloud icon on file rows). */
  U.todoDemoDot = function (n) {
    if (!links || !links[n.id]) return null;
    var s = el('span', null, 'tdico-inline');
    s.title = 'Linked to Microsoft To Do. The checkbox toggles the task there too.';
    s.appendChild(U.fields.svg('check'));
    return s;
  };

  /* The graph marks linked task nodes with the same icon. */
  U.todoDemoLinkedIds = function () { return links || {}; };

  /* Never infer identity from a title. Old targets qualify only while an exact
     Graph list/task ID is still recorded for that node. */
  function deletionTargets(tree, taskId, selected, permanent) {
    var homes = new Set(permanent ? Object.keys(links).filter(function (id) { return links[id] && links[id].taskId === taskId; }) : selected);
    var refs = permanent ? Object.keys(tree.nodes).filter(function (id) {
      var n = tree.get(id);
      return !n.deleted && n.t === 'ref' && homes.has(n.ref);
    }) : [];
    var rows = Array.from(homes).filter(function (id) {
      var n = tree.get(id);
      return n && !n.deleted && n.t !== 'ref';
    });
    return { refs: refs, rows: rows };
  }

  function notice(title, text) {
    return U.modal.ask(title, text, [{ label: 'OK', value: 'ok', primary: true }], 'ok');
  }

  U.todoDemoDeleteChoice = async function (ids) {
    if (deleting) return 'cancel';
    if (!links) await loadLinks();
    var tree = await U.tree.load();
    var picked = ids.filter(function (id) {
      var line = tree.get(id);
      return line && !line.deleted && line.t !== 'ref' && links[id] && links[id].taskId;
    });
    if (!picked.length) return null;
    if (deleting) return 'cancel';
    var tasks = new Map();
    picked.forEach(function (id) {
      var taskId = links[id].taskId;
      if (!tasks.has(taskId)) tasks.set(taskId, []);
      tasks.get(taskId).push(id);
    });
    deleting = true;
    try {
      if (picked.length !== ids.length) {
        await notice('Select tasks separately', 'Delete Microsoft To Do tasks separately from other lines and references. Nothing was deleted.');
        return 'cancel';
      }
      var onTasks = U.current === 'tasks', n = tasks.size, v = 'perm';
      if (!onTasks) {
        v = await U.modal.ask(n === 1 ? 'Delete linked task' : 'Delete ' + n + ' linked tasks',
          'Removing from the page keeps the task in Microsoft To Do.',
          [{ label: 'Cancel', value: 'cancel', primary: true }, { label: 'Remove from page only', value: 'page' }, { label: 'Delete permanently', value: 'perm' }], 'cancel');
        if (v !== 'perm' && v !== 'page') return 'cancel';
      }
      if (v === 'perm') {
        var sure = await U.modal.ask('Delete from Microsoft To Do?',
          (n === 1 ? 'This task will be' : 'These ' + n + ' tasks will be') + ' deleted from Microsoft To Do. Linked task lines and verified references will be removed from Ultima. Their containing pages will stay.',
          [{ label: 'Cancel', value: 'cancel', primary: true }, { label: 'Delete everywhere', value: 'perm' }], 'cancel');
        if (sure !== 'perm') return 'cancel';
      }
      if (syncPromise) await syncPromise;
      if (!await U.outline.flushAndCheck()) {
        await notice('Finish saving first', 'Nothing was deleted. Retry after your open edits have saved.');
        return 'cancel';
      }
      await loadLinks();
      var remoteFailed = 0, blocked = 0, localFailed = 0;
      for (var entry of tasks) {
        var taskId = entry[0], selected = entry[1];
        var current = await U.tree.load(), permanent = v === 'perm';
        if (!selected.every(function (id) {
          var node = current.get(id);
          return node && !node.deleted && node.t !== 'ref' && links[id] && links[id].taskId === taskId;
        })) { blocked++; continue; }
        var hit = deletionTargets(current, taskId, selected, permanent);
        var safeIds = hit.refs.concat(hit.rows);
        /* Do not recursively delete or hide child pages. Move them elsewhere first. */
        if (safeIds.some(function (id) { return current.children(id).length; })) { blocked++; continue; }
        if (permanent) {
          try { await provider.delete(taskId); }
          catch (e) { remoteFailed++; continue; }
        }
        try {
          for (var lineId of safeIds) {
            var expected = current.get(lineId);
            var updated = false;
            await U.tree.change(lineId, function (node) {
              if (!node.deleted && node.t === expected.t && node.ref === expected.ref && node.parent === expected.parent) {
                updated = true;
                return { deleted: true, dt: Date.now() };
              }
            });
            if (!updated) throw new Error('Line changed during deletion');
          }
          if (permanent) {
            Object.keys(links).forEach(function (id) { if (links[id].taskId === taskId) delete links[id]; });
            await saveLinks();
          }
        } catch (e) { localFailed++; }
      }
      if (blocked || remoteFailed || localFailed) {
        var details = [];
        if (blocked) details.push(blocked + ' skipped because the selected line changed or contains child pages. Move child pages out first.');
        if (remoteFailed) details.push(remoteFailed + ' could not be deleted in Microsoft To Do. Their Ultima lines were kept.');
        if (localFailed) details.push(localFailed + ' could not finish removing lines in Ultima. If you confirmed permanent deletion, those tasks were already deleted in Microsoft To Do.');
        await notice('Not everything was deleted', details.join(' '));
      }
    } finally {
      deleting = false;
      U.refresh();
    }
    return 'done';
  };

  /* The note-side reference flow: link a pulled Microsoft task under its home line, then point
     a reference at it from the given page. The Tasks tab no longer offers this; notes do. */
  U.todoDemoAdoptRef = async function (taskId, pickId) {
    if (!links) await loadLinks();
    var task = await provider.get(taskId);
    if (!task) return null;
    var home = null;
    var tree = await U.tree.load();
    for (var k in links) {
      var node = tree.get(k);
      if (node && !node.deleted && links[k].taskId === taskId) { home = node; break; }
    }
    if (!home) {
      var homeId = await msHome();
      home = await U.tree.create({ parent: homeId, title: task.title, cb: task.status === 'completed' ? 2 : 1 });
      links[home.id] = { taskId: task.id, m: Date.now() };
      await saveLinks();
    }
    var t2 = await U.tree.load();
    var sibs = t2.children(pickId);
    await U.tree.create({ parent: pickId, title: '', t: 'ref', ref: home.id, order: sibs.length ? sibs[sibs.length - 1].order + 1 : 0 });
    return home.id;
  };

  /* Reference line to a linked task: a full row with live checkbox, title and reminder,
     laid out like the task rows in the Tasks tab. Returns null for ordinary references. */
  U.todoDemoRefRow = function (refId, redraw) {
    if (!links || !links[refId]) return null;
    var link = links[refId];
    var task = provider._cache && provider._cache.filter(function (x) { return x.id === link.taskId; })[0];
    var done = !!task && task.status === 'completed';
    var row = el('div', null, 'tdrefrow' + (done ? ' done' : ''));
    var cb = el('button', null, 'cbx' + (done ? ' on' : ''));
    cb.type = 'button';
    cb.setAttribute('role', 'checkbox');
    cb.setAttribute('aria-checked', done ? 'true' : 'false');
    cb.setAttribute('aria-label', 'Done');
    cb.appendChild(U.fields.svg('check'));
    cb.addEventListener('click', async function (e) {
      e.stopPropagation();
      var t = await provider.get(link.taskId);
      if (!t) return;
      await provider.update(t.id, { status: t.status === 'completed' ? 'notStarted' : 'completed' });
      await syncDown();
      redraw();
    });
    row.appendChild(cb);
    var mid = el('div', null, 'tdmid');
    var tline = el('div', null, 'tdtitle');
    var tdot = el('span', null, 'tdico tdico-inline');
    tdot.title = 'Linked to Microsoft To Do';
    tdot.appendChild(U.fields.svg('check'));
    tline.appendChild(tdot);
    tline.appendChild(el('span', task ? task.title : 'Task'));
    mid.appendChild(tline);
    var bits = [];
    if (task && task.reminderOn && task.reminderDateTime) bits.push('Reminder ' + fmtDT(task.reminderDateTime));
    if (task && task.dueDateTime) bits.push('Due ' + fmtDT(task.dueDateTime));
    if (!bits.length) bits.push('No reminder set');
    mid.appendChild(el('div', bits.join('  |  '), 'tdmeta'));
    row.appendChild(mid);
    var open = el('button', 'Open', 'tdedit');
    open.type = 'button';
    open.addEventListener('click', function (e) { e.stopPropagation(); U.go('p/' + refId); });
    row.appendChild(open);
    return row;
  };

  /* ---------- Tasks tab ---------- */
  function fmtDT(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(d);
    var time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
    return day + ', ' + time;
  }

  function circleBtn(done, onToggle) {
    var cb = el('button', null, 'cbx' + (done ? ' on' : ''));
    cb.type = 'button';
    cb.setAttribute('role', 'checkbox');
    cb.setAttribute('aria-checked', done ? 'true' : 'false');
    cb.setAttribute('aria-label', 'Done');
    cb.appendChild(U.fields.svg('check'));
    cb.addEventListener('click', onToggle);
    return cb;
  }
  function metaLine(task, extra) {
    var bits = [];
    if (task.reminderOn && task.reminderDateTime) bits.push('Reminder ' + fmtDT(task.reminderDateTime));
    if (task.dueDateTime) bits.push('Due ' + fmtDT(task.dueDateTime));
    if (task.status === 'completed') bits.push('Completed - tap the circle to reopen');
    if (extra) bits.push(extra);
    if (!bits.length) bits.push('No reminder set');
    return el('div', bits.join('  |  '), 'tdmeta');
  }
  function kindTag(text, cls) { return el('span', text, 'tdkind ' + cls); }

  function taskRow(opts) {
    var done = opts.done;
    var row = el('div', null, 'tdrow' + (done ? ' done' : ''));
    row.appendChild(circleBtn(done, opts.onToggle));
    var mid = el('div', null, 'tdmid');
    var t = el('div', null, 'tdtitle');
    t.appendChild(el('span', opts.title));
    t.appendChild(kindTag(opts.kind, opts.kindCls));
    mid.appendChild(t);
    mid.appendChild(metaLine(opts.task, opts.metaExtra));
    row.appendChild(mid);
    (opts.actions || []).forEach(function (a) {
      var b = el('button', null, 'tdedit tdaction tdaction-' + a.icon);
      b.type = 'button';
      b.title = a.label;
      b.setAttribute('aria-label', a.label);
      b.appendChild(el('span', a.label, 'tdaction-label'));
      b.appendChild(U.fields.svg(a.icon, 'tdaction-icon'));
      b.addEventListener('click', a.fn);
      row.appendChild(b);
    });
    if (opts.selId && U.select) row.appendChild(U.select.dot(opts.selId));
    return row;
  }

  var editId = null;

  /* Where a task line lives: its page trail, or the Microsoft To Do page for pulled tasks. */
  function trailOf(tree, id) {
    var parts = [], n = tree.get(id), g = 0;
    n = n && n.parent ? tree.get(n.parent) : null;
    while (n && g++ < 50) { parts.unshift(n.title || 'Untitled'); n = n.parent ? tree.get(n.parent) : null; }
    return parts.join(' \u203a ') || 'Home';
  }

  var groupMode = 'flat', filterTag = '', showDone = true;

  function renderTasks(box) {
    return (async function () {
      if (!links) await loadLinks();
      var tasks = [];
      try {
        await syncDown();
        tasks = await provider.list();
      } catch (e) {
        if (e && e.kind === 'auth') {
          box.appendChild(el('div', 'Microsoft To Do is not connected on this device. Sign in with the Microsoft account you use for To Do (one consent: read and write your tasks) and your real tasks appear here.', 'tdnotice'));
          var b = el('button', 'Connect Microsoft To Do', 'tdcreate');
          b.type = 'button';
          b.addEventListener('click', function () { if (U.odAuth) U.odAuth.login(); });
          box.appendChild(b);
          return;
        }
        throw e;
      }
      var tree = await U.tree.load();
      var defs = await U.tags.list();
      var byId = {};
      tasks.forEach(function (x) { byId[x.id] = x; });

      /* controls: group by location, filter by tag, show or hide completed */
      var ctl = el('div', null, 'tdchips');
      var gChip = el('button', 'Group by location', 'gchip' + (groupMode === 'loc' ? ' on' : ''));
      gChip.type = 'button';
      gChip.addEventListener('click', function () { groupMode = groupMode === 'loc' ? 'flat' : 'loc'; U.refresh(); });
      var fName = filterTag ? '#' + ((defs.filter(function (x) { return x.id === filterTag; })[0] || {}).name || '') : 'All tags';
      var fChip = el('button', 'Filter: ' + fName, 'gchip' + (filterTag ? ' on' : ''));
      fChip.type = 'button';
      fChip.addEventListener('click', async function () {
        var opts = [{ label: 'All tags', value: '' }];
        defs.forEach(function (d) { if (!d.deleted) opts.push({ label: '#' + d.name, value: d.id }); });
        var v = await U.modal.ask('Filter tasks by tag', '', opts, filterTag);
        if (v !== undefined) { filterTag = v; U.refresh(); }
      });
      var cChip = el('button', 'Completed', 'gchip' + (showDone ? ' on' : ''));
      cChip.type = 'button';
      cChip.setAttribute('aria-pressed', showDone ? 'true' : 'false');
      cChip.addEventListener('click', function () { showDone = !showDone; U.refresh(); });
      ctl.appendChild(gChip); ctl.appendChild(fChip); ctl.appendChild(cChip);
      box.appendChild(ctl);

      /* rows: every Microsoft task owns a line (in a note, or under Microsoft To Do); plus local task-tagged lines */
      var rows = [];
      for (var nodeId in links) {
        var n = tree.get(nodeId), task = byId[links[nodeId].taskId];
        if (!n || n.deleted || !task) continue;
        rows.push({ nodeId: nodeId, title: n.title, kind: 'To Do', kindCls: 'tdk-todo', task: task, loc: trailOf(tree, nodeId), tagIds: null });
      }
      var localTasks = await findLocalTasks(tree);
      for (var li = 0; li < localTasks.length; li++) {
        var ln = localTasks[li], rec = await U.tags.dataOf(ln.id), remText = 'Local only - does not sync';
        for (var dI = 0; dI < rec.tags.length; dI++) {
          var d = defs.filter(function (x) { return x.id === rec.tags[dI]; })[0];
          if (!d || !U.fields.dateField(d)) continue;
          var p = U.fields.pickDate(d, (rec.values && rec.values[d.id]) || {}, ln);
          if (p && p.eff) { remText = (p.time ? 'Reminder ' : 'Due ') + p.eff + (p.time ? ', ' + p.time : ''); break; }
        }
        rows.push({ nodeId: ln.id, title: ln.title, kind: 'Local', kindCls: 'tdk-local', task: { reminderOn: false, reminderDateTime: null, dueDateTime: null, status: ln.cb === 2 ? 'completed' : 'notStarted' }, metaExtra: remText, loc: trailOf(tree, ln.id), tagIds: rec.tags || [] });
      }
      if (filterTag) rows = rows.filter(function (r) { return r.tagIds && r.tagIds.indexOf(filterTag) >= 0; });
      if (!showDone) rows = rows.filter(function (r) { return r.task.status !== 'completed'; });

      function drawRow(r) {
        box.appendChild(taskRow({
          title: r.title, kind: r.kind, kindCls: r.kindCls, task: r.task, done: r.task.status === 'completed',
          metaExtra: r.metaExtra,
          onToggle: function () {
            if (r.kind === 'Local') { U.tree.patch(r.nodeId, { cb: r.task.status === 'completed' ? 1 : 2 }).then(function () { U.refresh(); }); return; }
            var ns = r.task.status === 'completed' ? 'notStarted' : 'completed';
            r.task.status = ns;
            provider.update(r.task.id, { status: ns }).catch(function () {});
            U.tree.patch(r.nodeId, { cb: ns === 'completed' ? 2 : 1 }).then(function () { U.refresh(); });
          },
          selId: r.nodeId,
          actions: (r.kind === 'Local' ? [] : [{ label: 'Edit', icon: 'pencil', fn: function () { editId = r.task.id; U.go('todo-edit'); } }]).concat([{ label: 'Open line', icon: 'chevr', fn: function () { U.go('p/' + r.nodeId); } }])
        }));
      }
      if (groupMode === 'loc') {
        var groups = {}, order = [];
        rows.forEach(function (r) { if (!groups[r.loc]) { groups[r.loc] = []; order.push(r.loc); } groups[r.loc].push(r); });
        order.forEach(function (loc) { box.appendChild(el('div', loc, 'tdhdr')); groups[loc].forEach(drawRow); });
      } else rows.forEach(drawRow);
      if (!rows.length) box.appendChild(el('div', 'No tasks here yet. Type / and pick To Do in any note.', 'tdmeta'));
    })();
  }

  var msHomeId = null;
  async function msHome() {
    if (msHomeId) return msHomeId;
    var t = await U.tree.load();
    var tops = t.children(null);
    var home = tops.filter(function (n) { return n.title === 'Microsoft To Do'; })[0];
    if (!home) home = await U.tree.create({ parent: null, title: 'Microsoft To Do', tab: '' });
    msHomeId = home.id;
    return msHomeId;
  }

  async function findLocalTasks(tree) {
    /* Nodes tagged with a task-type tag that are NOT linked to Microsoft. */
    var recs = await U.data.list('/tagdata/');
    var out = [];
    for (var i = 0; i < recs.length; i++) {
      var d = null;
      try { d = JSON.parse(recs[i].content || 'null'); } catch (e) { d = null; }
      if (!d || !d.tags || !d.tags.length) continue;
      var nodeId = d.id;
      if (links && links[nodeId]) continue;
      var n = tree.get(nodeId);
      if (!n || n.deleted || n.cb === 0) continue;
      out.push(n);
    }
    return out;
  }

  function renderEdit(box) {
    return (async function () {
      var task = await provider.get(editId);
      if (!task) { box.appendChild(el('p', 'Task not found.', 'gate')); return; }
      box.appendChild(el('h1', 'Edit task', 'ptitle'));
      box.appendChild(el('div', 'Changes here write to Microsoft To Do, and to any linked note line.', 'tdnotice'));
      var f1 = el('div', null, 'tdfield');
      f1.appendChild(el('label', 'Task', 'tdlbl'));
      var titleIn = el('input', null, 'tdinput');
      titleIn.type = 'text'; titleIn.value = task.title;
      f1.appendChild(titleIn); box.appendChild(f1);

      var st = { d: (task.reminderDateTime || '').slice(0, 10), t: (task.reminderDateTime || '').slice(11, 16) || '09:00', rem: !!task.reminderOn, rep: '' };
      var f2 = el('div', null, 'tdfield');
      f2.appendChild(el('label', 'Reminder - phone alert from Microsoft To Do (works while Ultima is closed)', 'tdlbl'));
      var remBtn = el('button', null, 'tdinput tddtbtn');
      remBtn.type = 'button';
      function drawRem() { remBtn.textContent = st.rem && st.d ? fmtDT(st.d + 'T' + (st.t || '09:00')) : 'No reminder'; }
      drawRem();
      remBtn.addEventListener('click', function () {
        U.datepick.open(remBtn, st, function (v) { st = v; drawRem(); }, null);
      });
      f2.appendChild(remBtn); box.appendChild(f2);

      var row = el('div', null, 'tdbtnrow');
      var save = el('button', 'Save changes', 'tdcreate');
      save.type = 'button';
      save.addEventListener('click', async function () {
        await provider.update(task.id, {
          title: titleIn.value.trim() || task.title,
          reminderOn: st.rem && !!st.d,
          reminderDateTime: st.rem && st.d ? (st.d + 'T' + (st.t || '09:00')) : null
        }).catch(function () {});
        await syncDown();
        U.go('tasks');
      });
      var doneBtn = el('button', task.status === 'completed' ? 'Reopen' : 'Mark done', 'tdedit');
      doneBtn.type = 'button';
      doneBtn.addEventListener('click', async function () {
        await provider.update(task.id, { status: task.status === 'completed' ? 'notStarted' : 'completed' });
        await syncDown();
        U.go('tasks');
      });
      row.appendChild(save); row.appendChild(doneBtn);
      box.appendChild(row);
    })();
  }

  /* Refresh is instant; Graph work syncs in the background and repaints ONLY when it
     actually changed something, so navigating back to Home never visibly refreshes. */
  var origRefresh = U.refresh;
  U.refresh = function () {
    origRefresh();
    if (deleting) return;
    Promise.resolve().then(function () { return provider.list(true); }).then(function () { return syncDown(); }).then(function (changes) { if (changes) origRefresh(); }).catch(function () { /* offline or not signed in: the tab handles it on open */ });
  };

  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: function (box) { return renderTasks(box); } });
  U.register({ id: 'todo-edit', title: 'Edit task', parent: 'tasks', render: function (box) { return renderEdit(box); } });
})();
