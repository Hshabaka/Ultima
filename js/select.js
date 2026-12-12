/* Ultima multi-select: a small dot at the right of every line selects it.
   While one or more lines are selected, the five round buttons of the bottom bar are replaced by three
   actions (Move, Delete, Tag) and the line actions bar shows above them, without the keyboard.
   This file holds the selection and the bar swap. The actions are added step by step (see ACTIONS).
   It never changes data by itself; leaving the page or deselecting the last dot restores the normal bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var sel = {}, bar = el('nav', null, 'selbar');
  bar.id = 'selbar'; bar.setAttribute('aria-label', 'Selected lines');
  document.body.appendChild(bar);
  var NS = 'http://www.w3.org/2000/svg';

  /* The three icons, one place, easy to swap. Each is the inside of a 24x24 stroke icon. */
  var ICONS = {
    move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1.2 13h9.6L18 7M10 11v6M14 11v6"/>',
    left: '<path d="M12.5 6l-6 6 6 6M19 6l-6 6 6 6"/>',
    right: '<path d="M11.5 6l6 6-6 6M5 6l6 6-6 6"/>',
    up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
    tag: '<path d="M3 12.5V4h8.5L21 13.5 13.5 21 3 12.5z"/><circle cx="7.6" cy="8.6" r="1.3"/>'
  };
  function icon(name) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name];
    return s;
  }

  /* Actions: order on the bar is Move, Delete, Tag. Each gets the list of selected line ids. */
  var ACTIONS = [
    { id: 'sel_out', icon: 'left', cls: 'sm', label: 'Outdent', run: function () { act('out'); } },
    { id: 'sel_in', icon: 'right', cls: 'sm', label: 'Indent', run: function () { act('in'); } },
    { id: 'selmove', icon: 'move', label: 'Move selected lines', run: function (ids) { doMove(ids); } },
    { id: 'seldel', icon: 'trash', label: 'Delete selected lines', run: function (ids) { doDelete(ids); } },
    { id: 'seltag', icon: 'tag', label: 'Tag selected lines', run: function (ids) { doTag(ids); } },
    { id: 'sel_up', icon: 'up', cls: 'sm', label: 'Move up', run: function () { act('up'); } },
    { id: 'sel_down', icon: 'down', cls: 'sm', label: 'Move down', run: function () { act('down'); } }
  ];

  ACTIONS.forEach(function (a) {
    var b = el('button', null, 'rbtn selb' + (a.cls ? ' ' + a.cls : ''));
    b.type = 'button'; b.id = a.id; b.setAttribute('aria-label', a.label); b.title = a.label;
    b.appendChild(icon(a.icon));
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function () { a.run(ids()); });
    bar.appendChild(b);
  });


  /* ---- helpers on the page's outline ---- */
  /* The outline instance owns the whole tree, so selection actions work from any view
     (e.g. the Tasks tab) even when its page is not the one on screen. */
  function cur() { var o = U.outline && U.outline.current; return o || null; }
  /* selected lines in page order; a line whose parent is also selected is left out (it travels with it) */
  function chosen(o) {
    var order = o.host.querySelectorAll('.oitem'), out = [], seen = {};
    var set = {}; ids().forEach(function (x) { set[x] = 1; });
    Array.prototype.forEach.call(order, function (it) {
      var id = it.dataset.id; if (!set[id] || !o.nodes[id]) return;
      var up = false, n = o.nodes[id], g = 0;
      while (n && n.parent && g++ < 1000) { if (set[n.parent]) { up = true; break; } n = o.nodes[n.parent]; }
      if (up) return;
      seen[id] = 1;
      out.push(id);
    });
    /* Selected lines that live on other pages (picked from the Tasks tab) still count. */
    ids().forEach(function (id) { if (!seen[id] && o.nodes && o.nodes[id]) out.push(id); });
    return { ids: out };
  }
  function note(title, text) { return U.modal.ask(title, text, [{ label: 'OK', value: 1, primary: true }], 1); }

  async function doDelete() {
    var o = cur();
    var c = U.current === 'tasks' ? { ids: ids() } : o ? chosen(o) : { ids: [] };
    if (!c.ids.length) return;
    /* Lines linked to Microsoft To Do get their own choice first (remove here vs delete everywhere). */
    if (U.todoDemoDeleteChoice) {
      var handled = await U.todoDemoDeleteChoice(c.ids);
      if (handled === 'cancel') return;
      if (handled === 'done') { sel = {}; paint(); return; }
    }
    if (!o) return;
    /* Cloud file lines in the selection: Delete first asks what happens to their files. */
    var cloudIds = U.cloudUI ? c.ids.filter(function (id) { return o.nodes[id].t === 'cloud' && U.cloudUI.valid(o.nodes[id].cloud); }) : [];
    if (cloudIds.length) return doDeleteCloud(o, c, cloudIds);
    var n = c.ids.length;
    var kids = 0; c.ids.forEach(function (id) { (function w(x) { o.kids(x).forEach(function (k) { kids++; w(k.id); }); })(id); });
    var txt = n === 1 ? 'Delete this line' : 'Delete these ' + n + ' lines';
    txt += kids ? ' and the ' + kids + ' line' + (kids === 1 ? '' : 's') + ' under ' + (n === 1 ? 'it' : 'them') + '?' : '?';
    txt += ' They go to the Bin in Settings, where you can restore them.';
    var v = await U.modal.ask('Delete lines', txt, [{ label: 'Cancel', value: 'no' }, { label: 'Delete', value: 'yes', primary: true }], 'no');
    if (v !== 'yes') return;
    c.ids.forEach(function (id) { o.removeLine(id); });
    sel = {}; paint();
  }

  /* The selection holds cloud file lines: pick a scope (line only / this device / the cloud), then delete.
     Only "from the cloud" is final: the file is gone, so the line does not go to Deleted pages - it is removed for good. */
  async function doDeleteCloud(o, c, cloudIds) {
    var plainIds = c.ids.filter(function (id) { return cloudIds.indexOf(id) < 0; });
    var i;
    for (i = 0; i < cloudIds.length; i++) {
      if (o.kids(cloudIds[i]).length) { note('Not yet', 'Move the child pages out of the file line first.'); return; }
    }
    function placeOf(id) {
      var n = o.nodes[id];
      var p = ['Home'].concat(o.tree.path(n.parent || '').map(function (x) { return (o.nodes[x] && o.nodes[x].title) || 'Untitled'; })).join(' › ');
      if (!n.parent && n.tab && o.opts && o.opts.tabName) p += ' › ' + o.opts.tabName;
      return p;
    }
    var entries = cloudIds.map(function (id) { return { id: id, item: U.cloudUI.valid(o.nodes[id].cloud), place: placeOf(id) }; });
    var pick;
    try { pick = await U.cloudUI.deleteScope(entries, plainIds.length); }
    catch (e) { note('Could not delete', (e && e.message) || 'Try again.'); return; }
    if (!pick) return;
    var fresh = {};
    if (pick.scope === 'cloud') entries.forEach(function (e, idx) { fresh[e.item.id] = (pick.items || [])[idx] || null; });
    for (i = 0; i < entries.length; i++) {
      var e2 = entries[i];
      try {
        if (pick.scope === 'line') await U.cloudUI.remember(e2.item, e2.place);
        else if (pick.scope === 'device') await U.cloudUI.delLocal(e2.item);
        else if (pick.scope === 'cloud') {
          if (fresh[e2.item.id]) await U.cloudFiles.remove(fresh[e2.item.id]);   /* null: already gone from the cloud */
          await U.cloudUI.delLocal(e2.item);
          await U.cloudUI.forget(e2.item);
        }
      } catch (x) { note('Could not delete', (x && x.message) || 'Some files were not deleted. Try again.'); return; }
    }
    plainIds.forEach(function (id) { o.removeLine(id); });
    if (pick.scope === 'cloud') {
      for (i = 0; i < cloudIds.length; i++) {
        var id = cloudIds[i], n2 = o.nodes[id];
        try { await U.tree.patch(id, { deleted: true, dt: Date.now() }); await U.bin.purge(id); } catch (x2) { /* stays restorable in Deleted pages */ }
        if (n2) { n2.deleted = true; if (o.tdata && o.tdata[id]) delete o.tdata[id]; }
      }
      o.draw();
    } else cloudIds.forEach(function (id) { o.removeLine(id); });
    sel = {}; paint();
  }

  async function doMove() {
    var o = cur(); if (!o) return;
    var c = chosen(o); if (!c.ids.length) return;
    /* a page cannot go into itself or anything under it: those pages are not offered */
    var tabs = U.home && U.home.load ? await U.home.load() : [];
    var pick = await U.outline.pickPage(o.tree, null, { block: c.ids, home: true, tabs: tabs, pagesOnly: true, nofocus: true });
    if (!pick) return;
    if (pick.indexOf('__tab:') === 0) { moveToTab(o, c.ids, pick.slice(6) === 'nd' ? '' : pick.slice(6)); return; }
    var dest = pick === '__home' ? null : pick;
    if (c.ids.some(function (id) { return dest && o.inSubtree(dest, id); })) { note('Not possible', 'A page cannot move into itself or into a page under it.'); return; }
    c.ids.forEach(function (id) {
      var n = o.nodes[id], last = o.kids(dest).filter(function (k) { return k.id !== id; }).pop();
      o.flush(id);
      n.order = o.orderAfter(dest, last ? last.id : null, id);
      n.parent = dest;
      o.save(id, ['parent', 'order']);
    });
    sel = {}; o.draw(); paint();
  }

  /* A Home tab as the destination: the lines become root lines of that tab ('' = Not defined), at its end. */
  function moveToTab(o, ids, tab) {
    var last = -Infinity;
    for (var k in o.nodes) { var x = o.nodes[k]; if (!x.parent && !x.deleted && (x.tab || '') === tab && ids.indexOf(x.id) < 0 && x.order > last) last = x.order; }
    ids.forEach(function (id) {
      var n = o.nodes[id];
      o.flush(id);
      last = last === -Infinity ? 0 : last + 1;
      n.order = last; n.parent = null; n.tab = tab;
      o.save(id, ['parent', 'order', 'tab']);
    });
    sel = {}; o.draw(); paint();
  }

  async function doTag() {
    var o = cur(); if (!o) return;
    var c = chosen(o); if (!c.ids.length) return;
    var defs = o.defList || [];
    if (!defs.length) { note('No tags', 'There are no tags yet. Make one on the Tags page.'); return; }
    var pick = await new Promise(function (resolve) {
      var body = el('div'), list = el('div', null, 'picklist tgl'), done = false;
      function fin(v) { if (!done) { done = true; resolve(v); } }
      defs.forEach(function (d) {
        var b = el('button', null, 'pkrow tgrow'); b.type = 'button';
        var col = /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : '#9aa0a6';
        b.style.setProperty('--c', col); b.style.setProperty('--cs', col + '2e'); b.style.setProperty('--cb', col + '22');
        b.appendChild(el('span', null, 'tgdot'));
        b.appendChild(el('span', '# ' + d.name, 'chip tgchip'));
        b.addEventListener('click', function () { fin(d); U.modal.close(); });
        list.appendChild(b);
      });
      body.appendChild(list);
      U.modal.open('Tag', body, { cls: 'pick', onClose: function () { fin(null); } });
    });
    if (!pick) return;
    c.ids.forEach(function (id) { o.addTag(id, pick); });
    sel = {};
    if (U.alerts) U.alerts.refresh();
    o.draw(); paint();
  }

  /* the line actions bar, applied to every selected line */
  function act(name) {
    var o = cur(); if (!o) return;
    if (name === 'hash') { doTag(); return; }
    if (name === 'slash' || name === 'at' || name === 'attach') return;   /* these work on one line */
    var c = chosen(o), list = c.ids.slice();
    if (!list.length) return;
    if (name === 'chk') {
      /* lines without a checkbox get one first; when all have one, done is toggled for the whole group */
      var plain = list.filter(function (id) { return !o.hasCheckbox(o.nodes[id]); });
      if (plain.length) plain.forEach(function (id) { o.nodes[id].cb = 1; o.save(id, ['cb']); });
      else {
        var allDone = list.every(function (id) { return o.nodes[id].cb === 2; });
        list.forEach(function (id) { o.nodes[id].cb = allDone ? 1 : 2; o.save(id, ['cb']); });
      }
      if (U.alerts) U.alerts.refresh();
      o.draw(); paint();
      return;
    }
    if (name === 'down' || name === 'out') list.reverse();   /* keeps the group in its order */
    list.forEach(function (id) { o.sel = id; o.move(id, name); });
    o.sel = null;
    paint();
  }
  function ids() { return Object.keys(sel); }
  function count() { return ids().length; }

  /* The dots in view follow the selection without redrawing the page. */
  function paint() {
    Array.prototype.forEach.call(document.querySelectorAll('.seldot'), function (d) {
      var on = !!sel[d.dataset.id];
      d.classList.toggle('on', on);
      d.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var n = count();
    document.body.classList.toggle('selmode', n > 0);
    /* leaving select mode also lifts the "current line" marker: the gray wash is part of picking, not of the line */
    if (!n) { var co = cur(); if (co && co.sel) { var cr = co.rowOf(co.sel); if (cr) cr.classList.remove('sel'); co.sel = null; } }
    if (U.outline && U.outline.addbar) { U.outline.addbar.sync(); setTimeout(U.outline.addbar.sync, 0); }   /* the add bar is placed in the same frame, then once more after the redraw */
  }

  /* the keyboard never opens in select mode: a text box that has focus is released when a line is selected */
  function release() { var a = document.activeElement; if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName)) a.blur(); }
  function toggle(id) { if (sel[id]) delete sel[id]; else { sel[id] = 1; release(); } paint(); }
  function clear() { if (!count()) return; sel = {}; paint(); }

  U.select = {
    has: function (id) { return !!sel[id]; },
    on: function () { return count() > 0; },
    ids: ids, count: count, act: act, toggle: toggle, clear: clear, paint: paint, icon: icon, ICONS: ICONS,
    /* the dot a line carries; outline.js calls this for every line */
    dot: function (id) {
      var d = el('button', null, 'seldot' + (sel[id] ? ' on' : ''));
      d.type = 'button'; d.dataset.id = id;
      d.setAttribute('aria-label', 'Select line'); d.setAttribute('aria-pressed', sel[id] ? 'true' : 'false');
      d.addEventListener('click', function (e) { e.stopPropagation(); toggle(id); });
      return d;
    }
  };

  addEventListener('hashchange', clear);
  document.addEventListener('click', function (e) {
    if (!count()) return;
    var t = e.target;
    if (t && t.closest && t.closest('.oitem, .tdrow, .seldot, #selbar, #bbar, #hbar, #sets, #pop, button, a, input, textarea, select, [contenteditable=true]')) return;
    clear();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && count() && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')) clear(); });
})();
