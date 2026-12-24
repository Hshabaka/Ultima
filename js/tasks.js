/* Tasks reads shared Task State rules. Reorder changes Tasks rank only; Move, tag and delete act at the source. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  /* Which filter drop list a tap leaves open: tapping the open one closes it. */
  function menuToggle(open, key) { return open === key ? null : key; }

  /* B27: an open overdue task's own date is distinguished on its row even when
     the date is ordinary (no one-time reminder), reusing the existing overdue
     style. Other dates keep the existing reminder-only accent; done tasks get
     none. No signal is added to any ancestor row. */
  function dateShade(it) {
    if (!it.due || it.done) return '';
    if (it.state === 'overdue') return 'overdue';
    return U.fields.outlineDateState(it.due.day, it.due.rem, it.due.rep, it.done);
  }

  /* Filter choices survive leaving and returning, and across sessions on this
     device. Completed hidden by default. */
  var FILTER_KEY = 'ultima.tasks.filter.v2', LEGACY_FILTER_KEY = 'ultima.tasks.filter';
  function readFilter(key) {
    try {
      var saved = JSON.parse(localStorage.getItem(key) || 'null');
      return saved && saved.status && saved.due && typeof saved.source === 'string' && saved.source ? saved : null;
    } catch (e) { return null; }
  }
  function loadFilter() {
    return readFilter(FILTER_KEY) || readFilter(LEGACY_FILTER_KEY) || { status: 'open', due: 'all', source: 'all' };
  }
  var filter = loadFilter();
  function saveFilter() {
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(filter)); } catch (e) { /* storage blocked */ }
  }
  function clearAccountSource() {
    [FILTER_KEY, LEGACY_FILTER_KEY].forEach(function (key) {
      var saved = readFilter(key);
      if (!saved || saved.source === 'all' || saved.source === 'home:tasks') return;
      saved.source = 'all';
      localStorage.setItem(key, JSON.stringify(saved));
    });
    reloadFilter();
  }
  function reloadFilter() { filter = loadFilter(); }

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
    var seq = U._renderSeq, model = U.tasksModel || await U.loadTasksModel();
    if (seq !== U._renderSeq) return;
    leave();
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
    /* Keep space under the fixed filter strip while scrolling. */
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
    var data = await model.build(), items = data.items, defs = data.defs, tree = data.tree;
    if (seq !== U._renderSeq) return;
    if (window.ResizeObserver) { headObserver = new ResizeObserver(syncHeadSpace); headObserver.observe(row); }
    var openMenu = null;    /* which filter drop list is open: 'status' | 'due' | 'source' */
    var releaseMenuLayer = null;   /* B22: Escape stack entry while a filter list is open */
    var folded = new Set();
    var byId, visibleGroups, ctx;
    var shownCount = 100;   /* rows drawn at once; Show more adds another page (search caps at 100 too) */

    async function reload() {
      data = await model.build(); items = data.items; defs = data.defs; tree = data.tree;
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
    function shown(it) { return model.matchesFilter(it, filter); }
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
        var b = U.fields.filterChip({ active: filter[g.key] !== g.opts[0].key,
          label: g.label + ': ' + cur.label, text: cur.label, icon: g.icon, popup: 'listbox', expanded: openMenu === g.key });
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
        var r = U.fields.filterPickRow({ label: o.label, hint: g.label, selected: filter[g.key] === o.key });
        r.addEventListener('click', function (e) { e.stopPropagation(); filter[g.key] = o.key; openMenu = null; shownCount = 100; saveFilter(); draw(); });
        menu.appendChild(r);
      });
      (bar.parentNode === hbarEl && activeAnchor ? activeAnchor : menuSlot).appendChild(menu);
    }
    ctx = {
      hub: true, host: list,
      kids: function (id) { return tree.children(id); },
      draw: reload,
      removeLine: function (id) { return U.tree.remove(id); },
      moveTo: async function (expected, dest, tab, stillHere) {
        var batch = expected.map(function (e) {
          var it = byId.get(e.id);
          if (!it) throw new Error('The selected tasks changed. Open Move again. No selected lines moved.');
          return Object.assign({}, e, { capture: it.captureOnly });
        });
        await U.data.moveSelectedNodes(batch, dest, stillHere, tab, true);
        if (stillHere()) await reload();
      },
      arrow: async function (name, ids) {
        if (name !== 'up' && name !== 'down') return;
        var currentFilter = Object.assign({}, filter), plan = model.rankPlan(visibleGroups, ids, name === 'up' ? -1 : 1);
        if (!plan.updates.length) return;
        function stillHere() { return seq === U._renderSeq && list.isConnected; }
        var error;
        try {
          await U.data.rankTasks(function (snapshot, tabs) {
            var groups = model.rankCurrentGroups(snapshot, tabs, currentFilter);
            var unchanged = Array.from(plan.expected).every(function (pair) {
              return groups.has(pair[0]) && model.rankGroupState(groups.get(pair[0])) === pair[1];
            });
            return unchanged ? plan.updates : null;
          }, stillHere);
        } catch (e) { error = e; }
        if (!stillHere()) return;
        await reload();
        if (error && stillHere()) {
          var warning = el('p', error.message, 'split-status');
          warning.setAttribute('role', 'alert'); list.prepend(warning);
        }
      },
      refreshButtons: function (toolbar, ids) {
        toolbar.querySelector('#sel_up').disabled = !model.rankPlan(visibleGroups, ids, -1).updates.length;
        toolbar.querySelector('#sel_down').disabled = !model.rankPlan(visibleGroups, ids, 1).updates.length;
      }
    };
    list.taskSelection = ctx;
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
      var opens = U.outline.isRealPage(tree.nodes[it.id], it.tags.length);
      var bul = el(opens ? 'button' : 'span', null, 'bul' + (opens ? '' : ' noopen'));
      var col = it.tags[0] && it.tags[0].color || '#9aa0a6';
      bul.style.setProperty('--c', col); bul.style.setProperty('--cs', col + '2e');
      function open() { U.go('p/' + it.id); }
      if (opens) { bul.type = 'button'; bul.setAttribute('aria-label', 'Open page'); bul.addEventListener('click', open); }
      else bul.setAttribute('aria-hidden', 'true');
      row.tabIndex = -1; row.appendChild(bul);
      var main = el('div', null, 'tkmain');
      var heading = el('div', null, 'tkheading');
      var title = el(opens ? 'button' : 'span', U.pageLabel.text(it.title), 'tktitle' + (it.done ? ' tkdone' : ''));
      title.setAttribute('dir', 'auto');
      if (opens) { title.type = 'button'; title.addEventListener('click', open); }
      heading.appendChild(title);
      it.tags.forEach(function (t) { heading.appendChild(U.fields.tagChip(t)); });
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
        var shade = dateShade(it);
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
      main.appendChild(meta); row.appendChild(main); row.appendChild(U.select.dot(it.id));
      item.appendChild(row); host.appendChild(item);
      if (kids.length && !shut) {
        var nest = el('div', null, 'ochildren tknest'); item.appendChild(nest);
        kids.forEach(function (child) { renderRow(child, nest, state); });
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
      visibleGroups = model.groupsOf(rows);
      ctx.tree = tree; ctx.nodes = tree.nodes; ctx.defList = defs;
      note.hidden = rows.length > 0;
      note.textContent = rows.length ? '' : items.length ? 'Nothing matches these filters.'
        : 'No tasks yet. Lines with a checkbox, a task tag or a reminder date gather here.';
      list.textContent = '';
      var state = { count: 0 };
      /* Label runs in the existing order; never reshuffle manual ranks or separate a child from its parent. */
      var labels = { overdue: 'Overdue', today: 'Today', later: 'Upcoming', nodate: 'No date', done: 'Completed', scheduled: 'Scheduled' };
      var lastState = '';
      (visibleGroups.get(null) || []).forEach(function (it) {
        if (state.count >= shownCount) return;
        var currentState = model.sectionState(it, visibleGroups);
        if (currentState !== lastState) {
          lastState = currentState;
          var section = el('h2', labels[currentState], 'tk-section');
          section.dataset.state = currentState;
          list.appendChild(section);
        }
        renderRow(it, list, state);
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

  U.tasksHub = { leave: leave, menuToggle: menuToggle, dateShade: dateShade,
    clearAccountSource: clearAccountSource, reloadFilter: reloadFilter };
  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: render });
})();
