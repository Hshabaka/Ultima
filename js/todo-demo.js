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
      reminderDateTime: t.reminderDateTime && t.reminderDateTime.dateTime ? t.reminderDateTime.dateTime : null,
      dueDateTime: t.dueDateTime && t.dueDateTime.dateTime ? t.dueDateTime.dateTime : null,
      body: t.body && t.body.content ? t.body.content : '',
      createdDateTime: t.createdDateTime || null,
      m: t.lastModifiedDateTime ? Date.parse(t.lastModifiedDateTime) : 0
    };
  }
  function toGraph(patch) {
    var b = {};
    if (patch.title !== undefined) b.title = patch.title;
    if (patch.status !== undefined) b.status = patch.status === 'completed' ? 'completed' : 'notStarted';
    if (patch.reminderOn !== undefined) b.isReminderOn = !!patch.reminderOn;
    if (patch.reminderDateTime !== undefined) b.reminderDateTime = patch.reminderDateTime ? { dateTime: patch.reminderDateTime, timeZone: 'UTC' } : null;
    if (patch.dueDateTime !== undefined) b.dueDateTime = patch.dueDateTime ? { dateTime: patch.dueDateTime, timeZone: 'UTC' } : null;
    return b;
  }
  var provider = {
    _cache: null,
    _defaultList: null,
    list: async function (fresh) {
      if (this._cache && !fresh) return this._cache;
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
    get: async function (id) {
      var t = await this.list();
      return t.filter(function (x) { return x.id === id; })[0] || null;
    },
    create: async function (title, reminderOn, reminderDateTime, dueDateTime) {
      var listId = this._defaultList;
      if (!listId) { await this.list(true); listId = this._defaultList; }
      var body = { title: String(title || ''), isReminderOn: !!reminderOn };
      if (reminderOn && reminderDateTime) body.reminderDateTime = { dateTime: reminderDateTime, timeZone: 'UTC' };
      if (dueDateTime) body.dueDateTime = { dateTime: dueDateTime, timeZone: 'UTC' };
      var t = await graph('/me/todo/lists/' + encodeURIComponent(listId) + '/tasks', 'POST', body);
      var task = fromGraph(listId, t);
      this._cache = null;
      return task;
    },
    update: async function (id, patch) {
      var parts = String(id).split('/'), listId = parts[0], taskId = parts.slice(1).join('/');
      var t = await graph('/me/todo/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId), 'PATCH', toGraph(patch));
      var task = fromGraph(listId, t);
      this._cache = null;
      return task;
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
  var pushing = false;
  async function pushNodeToTask(nodeId) {
    if (pushing || !links || !links[nodeId]) return;
    pushing = true;
    try {
      var t = await U.tree.load(), n = t.get(nodeId);
      if (!n || n.deleted) { delete links[nodeId]; await saveLinks(); return; }
      var task = await provider.get(links[nodeId].taskId);
      if (!task) { delete links[nodeId]; await saveLinks(); return; }
      var patch = { title: n.title, status: n.cb === 2 ? 'completed' : 'notStarted' };
      if (task.title !== patch.title || task.status !== patch.status) await provider.update(task.id, patch);
      links[nodeId].m = Date.now();
      await saveLinks();
    } finally { pushing = false; }
  }
  async function syncDown() {
    if (pushing) return;
    if (!links) await loadLinks();
    var t = await U.tree.load();
    var tasks = await provider.list(true);
    var byId = {};
    tasks.forEach(function (x) { byId[x.id] = x; });
    for (var nodeId in links) {
      var task = byId[links[nodeId].taskId];
      var n = t.get(nodeId);
      if (!task || !n || n.deleted) continue;
      if (task.m > (links[nodeId].m || 0) && (task.title !== n.title || (task.status === 'completed') !== (n.cb === 2))) {
        pushing = true;
        try {
          await U.tree.patch(nodeId, { title: task.title, cb: task.status === 'completed' ? 2 : 1 });
          links[nodeId].m = task.m;
          await saveLinks();
        } finally { pushing = false; }
      }
    }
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

  /* The note-side reference flow: link a pulled Microsoft task under its home line, then point
     a reference at it from the given page. The Tasks tab no longer offers this; notes do. */
  U.todoDemoAdoptRef = async function (taskId, pickId) {
    if (!links) await loadLinks();
    var task = await provider.get(taskId);
    if (!task) return null;
    var homeId = await msHome();
    var home = await U.tree.create({ parent: homeId, title: task.title, cb: task.status === 'completed' ? 2 : 1 });
    links[home.id] = { taskId: task.id, m: Date.now() };
    await saveLinks();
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
  function toLocalInput(iso) {
    if (!iso) return '';
    var d = new Date(iso), p = function (x) { return String(x).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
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

  /* Selection circles on the right of every row, same look as the outline's select dots
     (faint grey ring, solid when on). Demo-local state; the real build hooks this into the
     app's multi-select so tasks can be arranged here. */
  var tdsel = {};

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
      var b = el('button', a.label, 'tdedit');
      b.type = 'button';
      b.addEventListener('click', a.fn);
      row.appendChild(b);
    });
    if (opts.selId) {
      var sd = el('button', null, 'seldot' + (tdsel[opts.selId] ? ' on' : ''));
      sd.type = 'button';
      sd.setAttribute('aria-label', 'Select task');
      sd.setAttribute('aria-pressed', tdsel[opts.selId] ? 'true' : 'false');
      sd.addEventListener('click', function (e) {
        e.stopPropagation();
        tdsel[opts.selId] = !tdsel[opts.selId];
        sd.classList.toggle('on', !!tdsel[opts.selId]);
        sd.setAttribute('aria-pressed', tdsel[opts.selId] ? 'true' : 'false');
      });
      row.appendChild(sd);
    }
    return row;
  }

  var editId = null;

  function renderTasks(box) {
    return (async function () {
      if (!links) await loadLinks();
      var tasks = [];
      try {
        await syncDown();
        tasks = await provider.list(true);
      } catch (e) {
        if (e && e.kind === 'auth') {
          box.appendChild(el('h1', 'Tasks', 'ptitle'));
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
      var linkedIds = {};
      for (var k in links) linkedIds[links[k].taskId] = k;

      box.appendChild(el('h1', 'Tasks', 'ptitle'));
      box.appendChild(el('div', 'Synced with Microsoft To Do. Checking off a task here or in Microsoft To Do updates both.', 'tdnotice'));

      /* Group 1: tasks linked to Microsoft (created by slash in any note). */
      box.appendChild(el('div', 'To Do - linked from your notes', 'tdhdr'));
      var linkedNodes = Object.keys(links).filter(function (id) { var n = tree.get(id); return n && !n.deleted; });
      if (!linkedNodes.length) box.appendChild(el('div', 'No linked tasks yet. In any note, type / and pick To Do.', 'tdmeta'));
      linkedNodes.forEach(function (nodeId) {
        var n = tree.get(nodeId), task = tasks.filter(function (x) { return x.id === links[nodeId].taskId; })[0];
        if (!task) return;
        box.appendChild(taskRow({
          title: n.title, kind: 'To Do', kindCls: 'tdk-todo', task: task, done: task.status === 'completed',
          onToggle: async function () {
            await provider.update(task.id, { status: task.status === 'completed' ? 'notStarted' : 'completed' });
            await syncDown(); U.refresh();
          },
          selId: 'l:' + nodeId,
          actions: [
            { label: 'Edit', fn: function () { editId = task.id; U.go('todo-edit'); } },
            { label: 'Open line', fn: function () { U.go('p/' + nodeId); } }
          ]
        }));
      });

      /* Group 2: pulled from Microsoft, not linked anywhere yet. */
      box.appendChild(el('div', 'From Microsoft To Do', 'tdhdr'));
      var pulled = tasks.filter(function (x) { return !linkedIds[x.id]; });
      if (!pulled.length) box.appendChild(el('div', 'Nothing waiting in Microsoft To Do.', 'tdmeta'));
      pulled.forEach(function (task) {
        box.appendChild(taskRow({
          title: task.title, kind: 'Microsoft', kindCls: 'tdk-ms', task: task, done: task.status === 'completed',
          onToggle: async function () {
            await provider.update(task.id, { status: task.status === 'completed' ? 'notStarted' : 'completed' });
            U.refresh();
          },
          selId: 't:' + task.id,
          actions: [
            { label: 'Edit', fn: function () { editId = task.id; U.go('todo-edit'); } }
          ]
        }));
      });

      /* Group 3: local lines tagged as Task (the existing super tag, no Microsoft link). */
      box.appendChild(el('div', 'Local tasks (tagged #task)', 'tdhdr'));
      var localTasks = await findLocalTasks(tree);
      if (!localTasks.length) box.appendChild(el('div', 'No local task lines. Tag any line with #task to see it here.', 'tdmeta'));
      localTasks.forEach(function (n) {
        var fakeTask = { reminderOn: false, reminderDateTime: null, dueDateTime: null, status: n.cb === 2 ? 'completed' : 'notStarted' };
        box.appendChild(taskRow({
          title: n.title, kind: 'Local', kindCls: 'tdk-local', task: fakeTask, done: n.cb === 2,
          metaExtra: 'Local only - does not sync',
          selId: 'n:' + n.id,
          onToggle: async function () {
            await U.tree.patch(n.id, { cb: n.cb === 2 ? 1 : 2 });
            U.refresh();
          },
          actions: [{ label: 'Open line', fn: function () { U.go('p/' + n.id); } }]
        }));
      });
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

      var f2 = el('div', null, 'tdfield');
      f2.appendChild(el('label', 'Reminder - phone alert from Microsoft To Do (works while Ultima is closed)', 'tdlbl'));
      var remIn = el('input', null, 'tdinput tddt');
      remIn.type = 'datetime-local'; remIn.value = toLocalInput(task.reminderOn ? task.reminderDateTime : null);
      f2.appendChild(remIn);
      var remClear = el('button', 'No reminder', 'tdedit');
      remClear.type = 'button';
      remClear.addEventListener('click', function () { remIn.value = ''; });
      f2.appendChild(remClear); box.appendChild(f2);

      var f3 = el('div', null, 'tdfield');
      f3.appendChild(el('label', 'Due date - optional; shown as the deadline, does not notify by itself', 'tdlbl'));
      var dueIn = el('input', null, 'tdinput tddt');
      dueIn.type = 'datetime-local'; dueIn.value = toLocalInput(task.dueDateTime);
      f3.appendChild(dueIn);
      var dueClear = el('button', 'No due date', 'tdedit');
      dueClear.type = 'button';
      dueClear.addEventListener('click', function () { dueIn.value = ''; });
      f3.appendChild(dueClear); box.appendChild(f3);

      var row = el('div', null, 'tdbtnrow');
      var save = el('button', 'Save changes', 'tdcreate');
      save.type = 'button';
      save.addEventListener('click', async function () {
        await provider.update(task.id, {
          title: titleIn.value.trim() || task.title,
          reminderOn: !!remIn.value,
          reminderDateTime: remIn.value ? new Date(remIn.value).toISOString() : null,
          dueDateTime: dueIn.value ? new Date(dueIn.value).toISOString() : null
        });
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

  /* ---------- demo boot: seed a sample note only when the Tasks tab is first opened
     on an empty tree (a fresh trial). Real data present: never touch it. ---------- */
  var seeded = false;
  async function seed() {
    if (seeded) return;
    seeded = true;
    var t = await U.tree.load();
    if (t.children(null).length) return;      // real data present: never touch it
    var work = await U.tree.create({ parent: null, title: 'Work', tab: '' });
    var meet = await U.tree.create({ parent: work.id, title: 'Site Meeting - Tower B' });
    await U.tree.create({ parent: meet.id, title: 'Contractor to send the revised rebar schedule by Tuesday' });
    await U.tree.create({ parent: meet.id, title: 'Level 3 slab pour date still open - confirm with the consultant' });
    await U.tree.create({ parent: meet.id, title: 'Safety walk moved to 7:00 AM' });
    /* A local task-tagged line for the third Tasks group. */
    var def = U.tags.build({ name: 'task', color: '#34a46c', fields: [], views: [], order: 0 }, []);
    await U.tags.saveDef(def);
    var local = await U.tree.create({ parent: meet.id, title: 'Buy safety helmets for the site team', cb: 1 });
    await U.tags.tag(local.id, def.id);
    var personal = await U.tree.create({ parent: null, title: 'Personal', tab: '' });
    await U.tree.create({ parent: personal.id, title: 'Family errands' });
  }

  var origRefresh = U.refresh;
  U.refresh = function () {
    var p = loadLinks().catch(function () {});
    return p.then(function () { return provider.list(true); }).then(function () { return syncDown(); }).catch(function () { /* offline or not signed in: the tab handles it on open */ }).then(function () { origRefresh(); });
  };

  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: function (box) { return seed().then(function () { return renderTasks(box); }); } });
  U.register({ id: 'todo-edit', title: 'Edit task', parent: 'tasks', render: function (box) { return renderEdit(box); } });
})();
