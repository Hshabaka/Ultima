/* Ultima multi-select: a small dot at the right of every line selects it.
   While one or more lines are selected, the action bar (Move, Delete, Tag and the four arrows)
   appears inline under the last-tapped line, pushing the content below it down - the same
   placement as the Tasks page action bar. The bottom icon bar never changes or hides.
   This file holds the selection and the inline bar. The actions are added step by step (see ACTIONS).
   It never changes data by itself; leaving the page or deselecting the last dot removes the bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var sel = Object.create(null), taskView = null, busy = false, anchor = null;   /* anchor: the line the bar sits under (the last one tapped) */
  var releaseLayer = null;   /* B22: Escape stack entry while lines are selected */
  var bar = el('div', null, 'selbar');
  bar.id = 'selbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Selected lines');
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
    { id: 'sel_out', icon: 'left', cls: 'sm', label: 'Outdent', run: function () { return act('out'); } },
    { id: 'sel_in', icon: 'right', cls: 'sm', label: 'Indent', run: function () { return act('in'); } },
    { id: 'selmove', icon: 'move', label: 'Move selected lines', run: function (ids) { return doMove(ids); } },
    { id: 'seldel', icon: 'trash', label: 'Delete selected lines', run: function (ids) { return doDelete(ids); } },
    { id: 'seltag', icon: 'tag', label: 'Tag selected lines', run: function (ids) { return doTag(ids); } },
    { id: 'sel_up', icon: 'up', cls: 'sm', label: 'Move up', run: function () { return act('up'); } },
    { id: 'sel_down', icon: 'down', cls: 'sm', label: 'Move down', run: function () { return act('down'); } }
  ];

  var hierarchy = [];
  ACTIONS.forEach(function (a) {
    var b = el('button', null, 'rbtn selb' + (a.cls ? ' ' + a.cls : ''));
    b.type = 'button'; b.id = a.id; b.setAttribute('aria-label', a.label); b.title = a.label;
    b.appendChild(icon(a.icon));
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', async function () {
      if (busy) return;
      busy = true;
      try { await a.run(ids()); }
      catch (e) { note('Could not finish', (e && e.message) || 'Try again.'); }
      finally { busy = false; }
    });
    if (a.id === 'sel_out' || a.id === 'sel_in') hierarchy.push(b);
    bar.appendChild(b);
  });


  /* ---- helpers on the page's outline ---- */
  function cur() {
    var o = U.current === 'tasks' ? taskView : U.outline && U.outline.current;
    return o && o.host.isConnected ? o : null;
  }
  /* selected lines in page order; a line whose parent is also selected is left out (it travels with it) */
  function chosen(o, includeChildren) {
    var order = o.host.querySelectorAll('.oitem'), out = [];
    var set = Object.create(null); ids().forEach(function (x) { set[x] = 1; });
    Array.prototype.forEach.call(order, function (it) {
      var id = it.dataset.id; if (!set[id] || !o.nodes[id]) return;
      var up = false, n = o.nodes[id], g = 0;
      while (n && n.parent && g++ < 1000) { if (set[n.parent]) { up = true; break; } n = o.nodes[n.parent]; }
      if (up && !includeChildren) return;
      out.push(id);
    });
    return { ids: out };
  }
  function note(title, text) { return U.modal.ask(title, text, [{ label: 'OK', value: 1, primary: true }], 1); }

  function reviewTrashGroups(o, ids) {
    var seen = new Set(), byParent = new Map();
    Object.keys(o.nodes).forEach(function (id) {
      var row = o.nodes[id];
      if (!row.parent || row.deleted || row._recovered) return;
      if (!byParent.has(row.parent)) byParent.set(row.parent, []);
      byParent.get(row.parent).push(id);
    });
    return ids.map(function (id) {
      var group = [], stack = [id];
      while (stack.length) {
        var key = stack.pop(), row = o.nodes[key];
        if (!row || row.deleted || seen.has(key)) throw new Error('The selected lines changed. Open Delete again. No selected lines moved to the Bin.');
        seen.add(key); group.push({ id: key, parent: row.parent || null, type: row.t || '', draft: !!row._new });
        var children = byParent.get(key) || [];
        for (var i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      return group;
    });
  }
  async function saveTrashGroups(o, groups, stillHere, links) {
    await showTrashGroups(o, await U.data.softDeleteSelected(groups, stillHere, links), stillHere);
  }
  async function showTrashGroups(o, removed, stillHere) {
    if (!stillHere()) return;
    if (!o.hub) removed.forEach(function (id) {
      if (o.nodes[id]) o.nodes[id].deleted = true;
      if (o.tdata && o.tdata[id]) delete o.tdata[id];
      if (o.timers) delete o.timers[id];
      if (o.sel === id) o.sel = null;
    });
    await o.draw();
  }
  async function doDelete() {
    var o = cur(); if (!o) return;
    var c = chosen(o); if (!c.ids.length) return;
    /* Cloud file lines in the selection: Delete first asks what happens to their files. */
    var cloudIds = U.cloudUI ? c.ids.filter(function (id) { return o.nodes[id].t === 'cloud' && U.cloudUI.valid(o.nodes[id].cloud); }) : [];
    if (cloudIds.length) return doDeleteCloud(o, c, cloudIds);
    var sameSession = U.data.replaceSession();
    function stillHere() { return cur() === o && sameSession(); }
    var n = c.ids.length;
    /* Keep the current single-line behavior; a branch with children still spans files. */
    var bulk = n > 1 || o.kids(c.ids[0]).length > 0;
    if (bulk && !o.hub && !await U.outline.flushAndCheck()) throw new Error('Save pending edits and open Delete again. No selected lines moved to the Bin.');
    if (!stillHere()) return;
    var groups = bulk ? reviewTrashGroups(o, c.ids) : [], kids = groups.reduce(function (total, group) { return total + group.length - 1; }, 0);
    var txt = n === 1 ? 'Delete this line' : 'Delete these ' + n + ' lines';
    txt += kids ? ' and the ' + kids + ' line' + (kids === 1 ? '' : 's') + ' under ' + (n === 1 ? 'it' : 'them') + '?' : '?';
    txt += ' They go to the Bin in Settings, where you can restore them.';
    var v = await U.modal.ask('Delete lines', txt, [{ label: 'Cancel', value: 'no' }, { label: 'Delete', value: 'yes', primary: true }], 'no', o.hub ? 'selectpick' : '');
    if (v !== 'yes' || !stillHere()) return;
    if (bulk) await saveTrashGroups(o, groups, stillHere);
    else { await o.removeLine(c.ids[0]); if (o.hub) await o.draw(); }
    sel = Object.create(null); paint();
  }

  /* The selection holds cloud file lines: pick a scope (line only / this device / the cloud), then delete.
     Only "from the cloud" is final: the file is gone, so the line does not go to Deleted pages - it is removed for good. */
  async function doDeleteCloud(o, c, cloudIds) {
    var plainIds = c.ids.filter(function (id) { return cloudIds.indexOf(id) < 0; });
    var bulk = c.ids.length > 1, sameSession = U.data.replaceSession(), groups = [];
    function stillHere() { return cur() === o && sameSession() && !U.session.changing; }
    function assertHere() { if (!stillHere()) throw new Error('The selection or cloud account changed. Open Delete again.'); }
    if (bulk && plainIds.length) {
      if (!o.hub && !await U.outline.flushAndCheck()) throw new Error('Save pending edits and open Delete again.');
      assertHere(); groups = reviewTrashGroups(o, plainIds);
    }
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
    var entries = cloudIds.map(function (id) { return { id: id, parent: o.nodes[id].parent || null, item: U.cloudUI.valid(o.nodes[id].cloud), place: placeOf(id) }; });
    var lineGroups = groups.concat(reviewTrashGroups(o, cloudIds)), device = U.cloudUI.deviceReview(entries);
    var lineOnly = bulk && U.cloudUI.lineOnlyReview(entries);
    function lineReviewCurrent() {
      return stillHere() && JSON.stringify(chosen(o).ids) === JSON.stringify(c.ids);
    }
    var pick;
    try { pick = await U.cloudUI.deleteScope(entries, plainIds.length, o.hub ? 'selectpick' : '', bulk ? assertHere : null); }
    catch (e) { note('Could not delete', (e && e.message) || 'Try again.'); return; }
    if (!pick) return;
    if (bulk && pick.scope === 'line') {
      if (!lineReviewCurrent() || !o.hub && !await U.outline.flushAndCheck()) {
        throw new Error('The selection changed or edits could not be saved. Open Delete again. No selected lines moved to the Bin.');
      }
      await lineOnly(function (links, validReview) { return saveTrashGroups(o, lineGroups, validReview, links); }, lineReviewCurrent);
      if (stillHere()) { sel = Object.create(null); paint(); }
      return;
    }
    if (pick.scope === 'device') {
      if (!lineReviewCurrent() || !o.hub && !await U.outline.flushAndCheck()) {
        throw new Error('The selection changed or edits could not be saved. Open Delete again. No selected lines moved to the Bin.');
      }
      var deviceResult = await U.cloudUI.bulkDeviceDelete(entries, lineGroups, device, pick.copies, lineReviewCurrent);
      if (!stillHere()) return;
      if (deviceResult.complete) {
        await showTrashGroups(o, deviceResult.moved, stillHere);
        sel = Object.create(null); paint();
      } else {
        var detail = deviceResult.results.map(function (row) { return row.name + ': ' + row.label; }).join('\n');
        await note('Device deletion paused', (detail ? detail + '\n' : '') + 'No selected lines moved to the Bin. Check the report in Settings, Delete, then Data. Checking status does not remove downloads.');
        U.refresh();
      }
      return;
    }
    if (bulk && pick.scope === 'cloud') {
      var result = await U.cloudUI.bulkDelete(entries, pick.items || [], stillHere, sameSession);
      if (!stillHere()) return;
      sel = Object.create(null); paint();
      if (!result.complete) {
        var detail = result.results.map(function (row) { return row.name + ': ' + row.label; }).join('\n');
        await note('Cloud deletion paused', detail + (plainIds.length ? '\nOther selected lines were not moved to the Bin.' : '') + '\nCheck this deletion in Settings, Delete, then Data. Checking status will not retry deleting originals.');
      } else if (groups.length) {
        try { await saveTrashGroups(o, groups, stillHere); }
        catch (e) { await note('Cloud files removed', 'The other selected lines were not moved to the Bin. Open Delete again to review them.'); }
      }
      U.refresh(); return;
    }
    var fresh = {};
    if (pick.scope === 'cloud') entries.forEach(function (e, idx) { fresh[e.item.id] = (pick.items || [])[idx] || null; });
    for (i = 0; i < entries.length; i++) {
      var e2 = entries[i];
      try {
        if (pick.scope === 'line') await U.cloudUI.remember(e2.item, e2.place);
        else if (pick.scope === 'cloud') {
          if (fresh[e2.item.id]) await U.cloudFiles.remove(fresh[e2.item.id]);   /* null: already gone from the cloud */
          await U.cloudUI.delLocal(e2.item);
          await U.cloudUI.forget(e2.item);
        }
      } catch (x) { note('Could not delete', (x && x.message) || 'Some files were not deleted. Try again.'); return; }
    }
    for (i = 0; i < plainIds.length; i++) await o.removeLine(plainIds[i]);
    if (pick.scope === 'cloud') {
      for (i = 0; i < cloudIds.length; i++) {
        var id = cloudIds[i], n2 = o.nodes[id];
        try { await U.tree.patch(id, U.tree.trashPatch()); await U.bin.purge(id); } catch (x2) { /* stays restorable in Deleted pages */ }
        if (n2) { n2.deleted = true; if (o.tdata && o.tdata[id]) delete o.tdata[id]; }
      }
      await o.draw();
    } else {
      for (i = 0; i < cloudIds.length; i++) await o.removeLine(cloudIds[i]);
      if (o.hub) await o.draw();
    }
    sel = Object.create(null); paint();
  }

  async function doMove() {
    var o = cur(); if (!o) return;
    var c = chosen(o); if (!c.ids.length) return;
    var sameSession = U.data.replaceSession();
    var expected = c.ids.map(function (id) {
      var n = o.nodes[id]; return { id: id, parent: n.parent || null, order: n.order, tab: n.tab || '' };
    });
    /* a page cannot go into itself or anything under it: those pages are not offered */
    var tabs = U.home && U.home.load ? await U.home.load() : [];
    var pick = await U.outline.pickPage(o.tree, null, { block: c.ids, home: true, tabs: tabs, pagesOnly: true, nofocus: true, move: true, selectPick: o.hub });
    if (!pick) return;
    var tabId = pick.indexOf('__tab:') === 0 ? pick.slice(6) : null;
    var tab = tabId && tabs.find(function (t) { return t.id === tabId; });
    var dest = pick === '__home' || tabId ? null : pick;
    function stillHere() { return cur() === o && sameSession(); }
    if (o.hub) {
      if ((tabId && !tab) || !stillHere()) throw new Error('The selected tasks or destination changed. Open Move again. No selected lines moved.');
      await o.moveTo(expected, dest, tab, stillHere);
      if (stillHere()) clear();
      return;
    }
    if (c.ids.some(function (id) { return dest && o.inSubtree(dest, id); })) { note('Not possible', 'A page cannot move into itself or into a page under it.'); return; }
    if ((tabId && !tab) || !stillHere() || !await U.outline.flushAndCheck()) throw new Error('Save pending edits and open Move again. No selected lines moved.');
    var moved = await U.data.moveSelectedNodes(expected, dest, stillHere, tab);
    if (!stillHere()) return;
    moved.forEach(function (m) {
      var n = o.nodes[m.id]; if (n) { n.parent = m.parent; n.order = m.order; n.tab = m.tab; }
    });
    sel = Object.create(null); o.draw(); paint();
  }

  async function doTag() {
    var o = cur(); if (!o) return;
    var c = chosen(o, true); if (!c.ids.length) return;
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
      U.modal.open('Tag', body, { cls: o.hub ? 'pick selectpick' : 'pick', onClose: function () { fin(null); } });
    });
    if (!pick) return;
    for (var i = 0; i < c.ids.length; i++) await o.addTag(c.ids[i], pick);
    sel = Object.create(null);
    if (U.alerts) U.alerts.refresh();
    await o.draw(); paint();
  }

  /* the line actions bar, applied to every selected line */
  function act(name) {
    var o = cur(); if (!o) return;
    if (name === 'hash') return doTag();
    if (o.hub) return o.arrow(name, chosen(o).ids);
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

  /* Put the bar under the anchor line of the current outline (or take it away).
     Called by paint() and by the outline after every draw/redrawRow, because a
     redraw rebuilds the rows and detaches the bar. */
  function place() {
    if (!count()) {
      if (bar.parentNode) bar.remove();
      document.body.classList.remove('selmode');
      if (U.current === 'tasks' && taskView) U.outline.connectRows(taskView.host);
      return;
    }
    document.body.classList.add('selmode');
    var o = cur();
    if (!o) { if (bar.parentNode) bar.remove(); return; }
    /* the anchor first, then any selected line that is on this page */
    var cand = anchor && sel[anchor] ? [anchor].concat(ids()) : ids();
    var item = null;
    var rows = o.host.querySelectorAll('.oitem[data-id]');
    for (var i = 0; i < cand.length; i++) {
      var it = Array.prototype.find.call(rows, function (row) { return row.dataset.id === cand[i]; });
      if (it) { item = it; break; }
    }
    if (!item) { if (bar.parentNode) bar.remove(); return; }
    var line = item.querySelector(':scope > .oline');
    if (!line) { if (bar.parentNode) bar.remove(); return; }
    if (bar.parentNode !== item || bar.previousSibling !== line) line.insertAdjacentElement('afterend', bar);
    if (o.hub) {
      hierarchy.forEach(function (b) { b.remove(); });
      o.refreshButtons(bar, chosen(o).ids);
      U.outline.connectRows(o.host);
    } else {
      if (!hierarchy[0].parentNode) bar.prepend(hierarchy[0], hierarchy[1]);
      Array.prototype.forEach.call(bar.querySelectorAll('button:disabled'), function (b) { b.disabled = false; });
    }
  }

  /* The dots in view follow the selection without redrawing the page. */
  function paint() {
    if (count() && !releaseLayer) {
      releaseLayer = U.layers.push(clear, {
        isOpen: function () { return count() > 0; },
        canDismiss: function () { return !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || ''); }
      });
    } else if (!count() && releaseLayer) { releaseLayer(); releaseLayer = null; }
    Array.prototype.forEach.call(document.querySelectorAll('.oline > .seldot'), function (d) {
      var on = !!sel[d.dataset.id];
      d.classList.toggle('on', on);
      d.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var n = count();
    /* leaving select mode also lifts the "current line" marker: the gray wash is part of picking, not of the line */
    if (!n) { var co = cur(); if (co && !co.hub && co.sel) { var cr = co.rowOf(co.sel); if (cr) cr.classList.remove('sel'); co.sel = null; } }
    place();
    if (U.outline && U.outline.addbar) { U.outline.addbar.sync(); setTimeout(U.outline.addbar.sync, 0); }   /* the add bar is placed in the same frame, then once more after the redraw */
  }

  /* the keyboard never opens in select mode: a text box that has focus is released when a line is selected */
  function release() { var a = document.activeElement; if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName)) a.blur(); }
  function toggle(id) {
    if (sel[id]) {
      delete sel[id];
      if (anchor === id) { var rest = ids(); anchor = rest.length ? rest[rest.length - 1] : null; }
    } else { sel[id] = 1; anchor = id; release(); }
    paint();
  }
  function clear() { if (!count()) return; sel = Object.create(null); anchor = null; paint(); }

  U.select = {
    has: function (id) { return !!sel[id]; },
    on: function () { return count() > 0; },
    setTaskView: function (view) { taskView = view; },
    ids: ids, count: count, act: act, toggle: toggle, clear: clear, paint: paint, place: place, icon: icon, ICONS: ICONS,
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
    if (t && t.closest && t.closest('.oitem, .seldot, .selbar, #bbar, #hbar, #sets, #pop, button, a, input, textarea, select, [contenteditable=true]')) return;
    clear();
  });
})();
