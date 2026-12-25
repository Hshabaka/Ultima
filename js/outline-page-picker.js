/* Shared Move, Reference, and composer page picker. */
window.Ultima.makeOutlinePagePicker = function (isRealPage, icon, drawThreads) {
  'use strict';
  var U = window.Ultima, el = U.el;

  /* Choose one page from a list (search box on top). Resolves with the node id, or null. */
  async function pickPage(tree, excludeId, opts) {
    opts = opts || {};
    var tagged = new Set();
    if (opts.pagesOnly) {
      var binding = U.data.replaceSession();
      var parts = await Promise.all([U.tags.list(), U.data.list(U.tags.TDIR)]);
      if (!binding() || opts.stillHere && !opts.stillHere()) return null;
      var tags = new Set(parts[0].map(function (d) { return d.id; }));
      parts[1].forEach(function (rec) {
        var data = U.tags.parseData(rec);
        if (data.tags.some(function (id) { return tags.has(id); })) tagged.add(data.id);
      });
    }
    return new Promise(function (resolve) {
      var body = el('div'), done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      var q = el('input');
      q.type = 'text';
      q.className = 'pickq';
      q.placeholder = 'Search pages';
      q.setAttribute('aria-label', 'Search pages');
      var list = el('div', null, 'picklist');
      /* Move and Reference share the same Home tabs on desktop and mobile. */
      var tabbed = opts.home && opts.tabs && opts.tabs.length;
      var tabIds = tabbed ? new Set(opts.tabs.map(function (t) { return t.id; })) : null;
      var activeTab = tabbed ? (tabIds.has(opts.initialTab) ? opts.initialTab : opts.tabs[0].id) : null;
      var tabsBar, moveRoot, moveLabel;
      function choose(id) { finish(id); U.modal.close(); }
      body.appendChild(q);
      if (tabbed) {
        tabsBar = el('div', null, 'picktabs');
        tabsBar.setAttribute('role', 'tablist');
        tabsBar.setAttribute('aria-label', 'Home tabs');
        list.id = 'pick-pages';
        list.setAttribute('role', 'tabpanel');
        list.tabIndex = 0;
        body.appendChild(tabsBar);
        if (opts.move) {
          moveRoot = el('button', null, 'pickroot');
          moveRoot.type = 'button';
          moveLabel = el('span');
          moveRoot.appendChild(moveLabel);
          moveRoot.addEventListener('click', function () { choose('__tab:' + activeTab); });
          body.appendChild(moveRoot);
        }
      }
      body.appendChild(list);
      var all = [];
      if (opts.home && !tabbed && !opts.groupsOnly) all.push({ id: '__home', title: 'Home', trail: '', label: 'Home' });
      (function walk(parent, trail, tabId) {
        tree.children(parent).forEach(function (n) {
          if (opts.block && opts.block.indexOf(n.id) >= 0) return;   /* a blocked page hides with everything under it */
          if (opts.pagesOnly && (!isRealPage(n, tagged.has(n.id)) || n._new)) return;               /* slash-made lines are not pages */
          var t = U.pageLabel.title(n);
          var group = parent === null && tabbed ? tabKey(n) : tabId;
          if (n.id !== excludeId) all.push({ id: n.id, title: t, trail: trail, label: trail + ' ' + t, tab: group });
          walk(n.id, trail ? trail + ' \u203a ' + t : t, group);
        });
      })(null, '');
      /* With nothing typed the list is the real page tree: indent per level, chevrons to open and close.
         Blocked pages and the page being moved (with everything under them) are not shown. */
      var openIds = {}, total = 0, pickerObserver, treeRoot, treeRows;
      function kidsOf(parent, tabId) {
        return tree.children(parent).filter(function (n) {
          return !(opts.block && opts.block.indexOf(n.id) >= 0) && (opts.groupsOnly || n.id !== excludeId) &&
            !(opts.pagesOnly && (!isRealPage(n, tagged.has(n.id)) || n._new));
        }).filter(function (n) { return tabId == null || tabKey(n) === tabId; });
      }
      /* which Home tab a top-level page belongs to: its tab field ('' = Not defined), or the first tab if that tab is gone */
      function tabKey(n) {
        var k = n.tab ? n.tab : 'nd';
        return tabIds.has(k) ? k : opts.tabs[0].id;
      }
      (function count(parent) { kidsOf(parent).forEach(function (n) { total++; count(n.id); }); })(null);
      (function expand(parent, depth) {
        kidsOf(parent).forEach(function (n) { if (total <= 60 || depth < 1) openIds[n.id] = true; expand(n.id, depth + 1); });
      })(null, 0);
      function treeRow(id, title, depth, isHome, hasKids) {
        var b = el('div', null, 'pkrow pktree');
        var canPick = id !== excludeId && (!opts.groupsOnly || !isHome);
        if (canPick) { b.setAttribute('role', 'button'); b.tabIndex = 0; }
        b.dataset.depth = String(depth);
        b.style.setProperty('--pkdepth', String(Math.min(depth, 8)));
        b.classList.toggle('pkchild', depth > (tabbed || !opts.home ? 0 : 1));
        var ch = el('button', null, 'pkchev' + (hasKids ? '' : ' none'));
        ch.type = 'button';
        ch.setAttribute('aria-label', hasKids ? (openIds[id] ? 'Collapse' : 'Expand') : '');
        if (hasKids) {
          ch.appendChild(icon(openIds[id] ? 'chevd' : 'chevr'));
          ch.addEventListener('click', function (e) { e.stopPropagation(); openIds[id] = !openIds[id]; draw(); });
        } else ch.disabled = true;
        b.appendChild(ch);
        if (isHome) b.appendChild(icon('home', 'pkhome'));
        else b.appendChild(el('span', null, 'pkdot'));
        b.appendChild(el('span', title, 'pkt'));
        if (canPick) {
          var go = function () { choose(id); };
          b.addEventListener('click', go);
          b.addEventListener('keydown', function (e) { if (e.target === b && e.key === 'Enter') { e.preventDefault(); go(); } });
        } else if (hasKids) {
          b.addEventListener('click', function () { ch.click(); });
        }
        return b;
      }
      function addPages(parent, depth, tabId) {
        kidsOf(parent, tabId).forEach(function (n) {
          var kids = kidsOf(n.id);
          if (n.id === excludeId && !kids.length) return;
          var row = treeRow(n.id, U.pageLabel.title(n), depth, false, kids.length > 0);
          if (!treeRows.has(parent)) treeRows.set(parent, []);
          treeRows.get(parent).push(row);
          row.pageId = n.id;
          treeRoot.appendChild(row);
          if (kids.length && openIds[n.id]) addPages(n.id, depth + 1);
        });
      }
      function drawTree() {
        treeRoot = el('div', null, 'picktree-root'); treeRows = new Map();
        if (tabbed) addPages(null, 0, activeTab);
        else {
          if (opts.home) treeRoot.appendChild(treeRow('__home', 'Home', 0, true, false));
          addPages(null, opts.home ? 1 : 0);
        }
        if (!treeRoot.firstChild) {
          list.appendChild(el('p', tabbed ? 'No pages in this tab.' : 'No pages found.', 'ptext'));
          return;
        }
        list.appendChild(treeRoot);
        var current = treeRoot, rows = treeRows;
        function drawLines() {
          drawThreads(current, {
            rows: current.querySelectorAll('.pktree'), roots: rows.get(null) || [],
            dot: function (row) { return row.querySelector('.pkdot'); },
            children: function (row) { return rows.get(row.pageId) || []; },
            rootSpine: true
          });
        }
        if (window.ResizeObserver) { pickerObserver = new ResizeObserver(drawLines); pickerObserver.observe(current); }
        else requestAnimationFrame(drawLines);
      }
      function draw() {
        if (pickerObserver) { pickerObserver.disconnect(); pickerObserver = null; }
        list.textContent = '';
        var t = q.value.trim().toLowerCase(), n = 0;
        if (!t) { list.classList.add('tree'); drawTree(); return; }
        list.classList.remove('tree');
        all.forEach(function (p) {
          if (tabbed && p.tab !== activeTab) return;
          if (p.label.toLowerCase().indexOf(t) < 0) return;
          if (++n > 60) return;
          var b = el('button', null, 'pkrow');
          b.type = 'button';
          b.appendChild(el('span', p.title, 'pkt'));
          if (p.trail) b.appendChild(el('span', p.trail, 'pkp'));
          b.addEventListener('click', function () { choose(p.id); });
          list.appendChild(b);
        });
        if (!n) list.appendChild(el('p', 'No pages found.', 'ptext'));
      }
      if (tabbed) {
        var buttons = opts.tabs.map(function (t, i) {
          var b = el('button', null, 'picktab');
          b.type = 'button';
          b.id = 'pick-tab-' + i;
          b.setAttribute('role', 'tab');
          b.setAttribute('aria-controls', list.id);
          b.appendChild(el('bdi', t.name));
          b.addEventListener('click', function () { selectTab(i); });
          tabsBar.appendChild(b);
          return b;
        });
        function selectTab(i) {
          var tab = opts.tabs[i];
          activeTab = tab.id;
          if (moveRoot) moveLabel.replaceChildren('Move to ', el('bdi', tab.name));
          buttons.forEach(function (b, k) {
            b.setAttribute('aria-selected', String(i === k));
            b.tabIndex = i === k ? 0 : -1;
          });
          list.setAttribute('aria-labelledby', buttons[i].id);
          list.scrollTop = 0;
          draw();
        }
        tabsBar.addEventListener('keydown', function (e) {
          var i = buttons.indexOf(e.target), key = e.key;
          if (i < 0) return;
          if (key === 'ArrowLeft') i = (i + buttons.length - 1) % buttons.length;
          else if (key === 'ArrowRight') i = (i + 1) % buttons.length;
          else if (key === 'Home') i = 0;
          else if (key === 'End') i = buttons.length - 1;
          else return;
          e.preventDefault();
          selectTab(i);
          buttons[i].focus();
        });
        selectTab(opts.tabs.findIndex(function (t) { return t.id === activeTab; }));
      } else draw();
      q.addEventListener('input', function () { list.scrollTop = 0; draw(); });
      U.modal.open(moveRoot ? 'Move to' : 'Choose a page', body, { cls: opts.selectPick ? 'pick selectpick movepick' : 'pick', onClose: function () { if (pickerObserver) pickerObserver.disconnect(); finish(null); } });
      if (!opts.nofocus && !matchMedia('(pointer: coarse)').matches) q.focus();
    });
  }

  return pickPage;
};
