/* Stored tabs, independent dock shortcut order, and saved tab pages. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var TPATH = '/home-tabs.json';
  var ND = '';   /* the stored tab value of "Not defined": no field, like the lines before tabs */

  /* The icons the tab picker offers, in the two approved variants (dark and gray). */
  var ICONS = ['home', 'user', 'list', 'cards', 'tiles', 'hash', 'pencil', 'clock', 'bell', 'repeat', 'attach', 'head', 'call', 'olist', 'bull', 'at',
    'briefcase', 'star', 'heart', 'book', 'bookmark', 'cart', 'bag', 'wallet', 'flag', 'tag', 'folder', 'gift', 'camera', 'music', 'plane', 'car',
    'bulb', 'key', 'lock', 'phone', 'mail', 'chat', 'pin', 'compass', 'coffee', 'leaf', 'cloud', 'bolt', 'target', 'trophy', 'wrench', 'chart',
    'pie', 'cap', 'shield', 'smile', 'dumbbell', 'bed', 'laptop', 'eye', 'date', 'sun', 'moon', 'url', 'img', 'checkbox', 'mic', 'text'];
  /* The colors a tab icon can take. 'dark' and 'gray' are the two the first version stored; the rest are new. */
  var TINTS = { dark: '', gray: 'var(--muted)', blue: '#3b82f6', teal: '#14b8a6', green: '#22c55e', yellow: '#eab308', orange: '#f97316', red: '#ef4444', pink: '#ec4899', purple: '#8b5cf6' };

  var cache = null, newestRead = 0, publishedRead = 0;   /* parsed settings, re-read after every save */

  function norm(t, i) {
    return {
      id: t && t.id != null && String(t.id) !== '' ? String(t.id) : 'nd' + i,
      name: t && t.name != null ? String(t.name) : 'Tab',
      icon: t && ICONS.indexOf(t.icon) >= 0 ? t.icon : 'hash',
      tint: t && Object.prototype.hasOwnProperty.call(TINTS, t.tint) ? t.tint : 'gray',
      order: isFinite(+((t || {}).order)) ? +t.order : i
    };
  }
  function decode(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { /* use the default */ }
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = { v: U.format.FMT };
    var raw = Array.isArray(data.tabs) ? data.tabs : [];
    data.tabs = raw.map(function (t, i) { return Object.assign({}, t, norm(t, i)); });
    if (!data.tabs.length) data.tabs = [{ id: 'nd', name: 'Not defined', icon: 'hash', tint: 'gray', order: 0 }];
    data.tabs.sort(function (a, b) { return a.order - b.order; });
    return data;
  }
  function checkComposerTab(record, value, reviewedName) {
    var data = null, text = record && !record.deleted ? record.content : null;
    if (text !== null) {
      try { data = JSON.parse(text); } catch (e) { /* unavailable below */ }
    }
    var id = value || 'nd';
    var unreadable = text !== null && (!data || typeof data !== 'object' || Array.isArray(data));
    var ambiguous = unreadable || (record && record.conflict && Object.keys(record.conflict).length);
    var matches = ambiguous ? [] : decode(text).tabs.filter(function (t) { return t.id === id; });
    if (matches.length === 1 && (reviewedName === undefined || matches[0].name === reviewedName)) return;
    var error = new Error(ambiguous ? 'The current Home tabs could not be checked.' : matches.length ?
      'The selected Home tab changed again.' : 'This Home tab was deleted in another tab.');
    error.kind = 'home-composer-stale'; throw error;
  }
  async function load() { return (await readTabs()).tabs; }
  /* Serialize the tab list, v stamped and unknown keys (top level and per tab) kept. */
  function encodeTabs(data) { return U.format.encode(data); }
  function editTabs(doEdit, keepTabRanks) {
    return U.data.change(TPATH, function (text) {
      /* A corrupt home-tabs file reads as the default tab but is never overwritten
         by an edit; a newer-format one is refused by the data API. */
      if (text != null) {
        var raw = null;
        try { raw = JSON.parse(text); } catch (e) { /* refused below */ }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new Error('"home-tabs.json" is unreadable, so it was not overwritten. Nothing was changed.');
        }
      }
      var data = decode(text);
      if (doEdit(data.tabs, data) === false) return;
      if (!keepTabRanks) data.tabs.forEach(function (t, i) { t.order = i; });
      return encodeTabs(data);
    });
  }
  function staleAppearance() {
    var error = new Error('This Home tab appearance changed in another tab. Open the icon picker again.');
    error.kind = 'home-appearance-stale'; throw error;
  }
  function editTabAppearance(shown, icon, tint, check) {
    return editTabs(function (tabs) {
      check();
      var match = tabs.filter(function (item) { return item.id === shown.id; });
      if (match.length !== 1) staleAppearance();
      var t = match[0], changed = false;
      [['icon', icon], ['tint', tint]].forEach(function (setting) {
        var key = setting[0], desired = setting[1];
        if (desired === shown[key] || desired === t[key]) return;
        if (t[key] !== shown[key]) staleAppearance();
        t[key] = desired; changed = true;
      });
      return changed;
    });
  }
  function effectiveTab(tabs, id) {
    return tabs.find(function (t) { return t.id === (id || 'nd'); }) || tabs[0];
  }

  function targetId(t) { return t.id === 'nd' ? ND : t.id; }

  function ticon(t, cls) {
    var s = U.fields.svg(t.icon, cls || '');
    if (TINTS[t.tint]) s.style.color = TINTS[t.tint];
    return s;
  }

  /* Preserve the existing animated Home glyph inputs, including older stored order. */
  function destinations(tabs) {
    return tabs.map(function (t) { return { tab: t, route: 'h/' + t.id }; }).concat([
      { tab: { name: 'Tasks', icon: 'checkbox' }, route: 'tasks' }
    ]);
  }

  var tools = [
    { route: 'search', name: 'Search' }, { route: 'graph', name: 'Graph' }, { route: 'tags', name: 'Tags' }
  ];
  function shortcutEntries(data) {
    var entries = destinations(data.tabs).map(function (d) {
      return { route: d.route, name: d.tab.name, tab: d.tab };
    }).concat(tools);
    var byRoute = new Map(entries.map(function (d) { return [d.route, d]; }));
    var ordered = [];
    if (Array.isArray(data.shortcutOrder)) data.shortcutOrder.forEach(function (route) {
      if (!byRoute.has(route)) return;
      ordered.push(byRoute.get(route));
      byRoute.delete(route);
    });
    return ordered.concat(Array.from(byRoute.values()));
  }
  var dockDefaults = [{route:'tabs',name:'Tabs'}, {route:'tags',name:'Tags'}, {route:'search',name:'Search'},
    {route:'tasks',name:'Tasks'}, {route:'graph',name:'Graph'}];
  function dockEntries(data) {
    var byRoute = new Map(dockDefaults.map(function (d) { return [d.route,d]; })), order = [];
    var orderSource = Array.isArray(data.dockOrder) ? data.dockOrder : Array.isArray(data.shortcutOrder) ?
      data.shortcutOrder.map(function (r) { return typeof r === 'string' && r.indexOf('h/') === 0 ? 'tabs' : r; }) : [];
    orderSource.forEach(function (r) {
      if (!byRoute.has(r)) return;
      order.push(byRoute.get(r)); byRoute.delete(r);
    });
    return order.concat(Array.from(byRoute.values()));
  }
  async function readTabs() {
    var seq = ++newestRead;
    var binding = U.outline && U.session.signedIn() ? U.outline.recoveryContext() : null;
    var data = decode(await U.data.read(TPATH));
    if (binding) U.outline.checkRecoveryAccount(binding);
    if (seq > publishedRead) {
      publishedRead = seq;
      cache = data;
      if (U.home.onTabsLoaded) U.home.onTabsLoaded(shortcutEntries(data), data.tabs, dockEntries(data));
    }
    return data;
  }
  function shortcutIcon(d) {
    return U.fields.svg(({tabs:'tiles',tags:'hash',search:'search',tasks:'checkbox',graph:'graph'})[d.route] || 'list');
  }
  function moveShortcut(route, neighbor, step, check) {
    return editTabs(function (_tabs, data) {
      check();
      var entries = dockEntries(data).map(function (d) { return d.route; });
      var at = entries.indexOf(route), to = entries.indexOf(neighbor);
      if (at >= 0 && to >= 0 && to - at === -step) return false;
      if (at < 0 || to < 0 || to - at !== step) {
        var error = new Error('The shortcuts changed in another tab. No shortcut moved. Review the current order and try again.');
        error.kind = 'home-shortcut-stale'; throw error;
      }
      entries.splice(to, 0, entries.splice(at, 1)[0]);
      data.dockOrder = entries;
    }, true);
  }

  function render(box) {
    box.appendChild(el('section', null, 'home-overview'));
  }

  /* ---------- a tab as a full page (#/h/<id>): the usual list, add bar at the bottom ---------- */
  async function renderTab(box, args) {
    var tabs = await load();
    if (args.seq !== U._renderSeq) return;
    var t = tabs.find(function (entry) { return entry.id === args.id; });
    if (!t) { box.appendChild(el('p', 'This tab is no longer available.', 'gate')); return; }
    var wrap = el('div', null, 'home');
    box.appendChild(wrap);
    await U.outline.mount(wrap, null, { tab: targetId(t), homeTabs: tabs }, args.seq);
  }

  /* ---------- Settings > View: the "Home tabs" section ---------- */
  function settingsBuild(box, done, previous) {
    var sec = el('div', null, 'stsec home-tab-settings'), binding = U.outline.recoveryContext();
    sec.appendChild(el('div', 'Home tabs', 'stsechead'));

    async function saved(fn) {
      try { await fn(); await load(); done(); }
      catch (e) {
        await U.modal.ask('Could not save Home tabs', e && (e.kind === 'format' || e.kind === 'move-stale' || e.kind === 'home-delete' || e.kind === 'home-appearance-stale') ? e.message : 'Try the change again.', [{ label: 'OK', value: true }], true);
        if (e && e.kind === 'home-appearance-stale') {
          try { await load(); } catch (readError) { return; }
        }
        done();
      }
    }

    cache.tabs.forEach(function (t, index) {
      var row = el('div', null, 'sttabrow');

      var ib = el('button', null, 'stico');
      ib.type = 'button';
      ib.title = 'Pick another icon or color';
      ib.setAttribute('aria-label', 'Pick an icon for ' + t.name);
      ib.appendChild(ticon(t));
      ib.addEventListener('click', function () {
        var body = el('div'), pickedTint = t.tint, cols = el('div', null, 'icocols'), grid = el('div', null, 'icogrid'), cells = [];
        function tintCells() {
          cells.forEach(function (c) { c.sv.style.color = TINTS[pickedTint] || ''; c.b.classList.toggle('on', t.icon === c.name && t.tint === pickedTint); });
          Array.prototype.forEach.call(cols.children, function (b) { b.classList.toggle('on', b.dataset.tint === pickedTint); });
        }
        Object.keys(TINTS).forEach(function (tint) {
          var sw = el('button', null, 'icocol');
          sw.type = 'button';
          sw.dataset.tint = tint;
          sw.setAttribute('aria-label', 'Color ' + tint);
          var dot = el('i');
          dot.style.background = TINTS[tint] || 'var(--fg)';
          sw.appendChild(dot);
          sw.addEventListener('click', function () { pickedTint = tint; tintCells(); });
          cols.appendChild(sw);
        });
        ICONS.forEach(function (name) {
          var c = el('button', null, 'icocell');
          c.type = 'button';
          c.setAttribute('aria-label', name);
          var sv = U.fields.svg(name);
          c.appendChild(sv);
          c.addEventListener('click', function () {
            U.modal.close();
            saved(function () { return editTabAppearance(t, name, pickedTint, function () { U.outline.checkRecoveryAccount(binding); }); });
          });
          cells.push({ b: c, sv: sv, name: name });
          grid.appendChild(c);
        });
        tintCells();
        body.appendChild(cols);
        body.appendChild(grid);
        U.modal.open('Icon for ', body, { cls: 'pick', subject: t.name });
      });
      row.appendChild(ib);

      var inp = el('input', null, 'sttabin');
      inp.type = 'text';
      inp.value = t.name;
      inp.setAttribute('aria-label', 'Tab name'); inp.dir = 'auto';
      inp.addEventListener('change', function () {
        var name = inp.value.trim() || t.name;
        if (name === t.name) return;
        inp.disabled = true;
        saved(function () {
          return U.outline.saveReviewedName(binding, t.name, name, async function () {
            var latest = (await load()).find(function (item) { return item.id === t.id; });
            return latest && latest.name;
          }, function (check) {
            return editTabs(function (tabs) {
              var latest = tabs.find(function (item) { return item.id === t.id; });
              check(latest && latest.name);
              latest.name = name;
            });
          });
        });
      });
      row.appendChild(inp);
      [-1, 1].forEach(function (step) {
        var other = cache.tabs[index + step], move = el('button', null, 'stmv');
        move.type = 'button';
        move.title = 'Move tab ' + t.name + (step < 0 ? ' up' : ' down');
        move.setAttribute('aria-label', move.title);
        move.appendChild(U.fields.svg(step < 0 ? 'chevu' : 'chevd'));
        move.disabled = !other;
        move.onclick = function () {
          saved(function () { return editTabs(function (tabs) {
            U.outline.checkRecoveryAccount(binding);
            var at = tabs.findIndex(function (entry) { return entry.id === t.id; });
            var to = tabs.findIndex(function (entry) { return entry.id === other.id; });
            if (at >= 0 && to >= 0 && to - at === -step) return false;
            if (at < 0 || to < 0 || to - at !== step) {
              var error = new Error('The tabs changed in another window. No tab moved. Review the order and try again.');
              error.kind = 'move-stale'; throw error;
            }
            tabs.splice(to, 0, tabs.splice(at, 1)[0]);
          }); });
        };
        row.appendChild(move);
      });

      var del = el('button', null, 'stmv');
      del.type = 'button';
      del.title = 'Delete tab';
      del.setAttribute('aria-label', 'Delete ' + t.name);
      del.appendChild(U.fields.svg('trash'));
      del.disabled = cache.tabs.length <= 1;   /* the last tab cannot be deleted */
      del.addEventListener('click', async function () {
        var view = U._renderSeq, home0 = cache.tabs.find(function (x) { return x.id !== t.id; });
        if (!home0) return;
        var details = document.createDocumentFragment();
        details.append(document.createTextNode('Delete '), el('bdi', t.name), document.createTextNode('? Its lines move to '), el('bdi', home0.name), document.createTextNode('.'));
        var v = await U.modal.ask('Delete tab', details,
          [{ label: 'Cancel', value: 'no' }, { label: 'Delete', value: 'yes', primary: true }], 'no');
        if (v !== 'yes') { done(); return; }
        saved(async function () {
          await U.data.deleteHomeTab(t, home0, function () {
            if (view !== U._renderSeq) return false;
            U.outline.checkRecoveryAccount(binding);
            return true;
          });
        });
      });
      row.appendChild(del);

      sec.appendChild(row);
    });

    var add = el('button', '+ Add a tab', 'stadd');
    add.type = 'button';
    add.addEventListener('click', function () {
      var id = 'tab' + U.tree.rid();
      saved(function () { return editTabs(function (tabs) {
        tabs.push({ id: id, name: 'New tab', icon: 'list', tint: 'gray', order: tabs.length });
      }); });
    });
    sec.appendChild(add);
    sec.appendChild(el('div', 'Tap the round icon to pick another icon and color. The last tab cannot be deleted.', 'note'));
    if (previous) previous.replaceWith(sec);
    else box.appendChild(sec);
  }

  function shortcutSettings(box, done, previous, warning) {
    var sec = el('div', null, 'stsec shortcut-order'), binding = U.outline.recoveryContext();
    sec.appendChild(el('div', 'Home shortcut order', 'stsechead'));
    var note = el('p', warning || 'Reorders the text shortcuts around Home. Home stays centered. Use Home tabs above to order the Tabs list.', 'note');
    note.setAttribute('role', warning ? 'alert' : 'status');
    sec.appendChild(note);
    var entries = dockEntries(cache);
    var busy = false;
    entries.forEach(function (d, i) {
      var row = el('div', null, 'sttabrow');
      row.dataset.route = d.route;
      var emblem = el('span', null, 'stico shortcut-icon');
      emblem.appendChild(shortcutIcon(d));
      row.append(emblem, el('bdi', d.name, 'shortcut-label'));
      [-1, 1].forEach(function (step) {
        var b = el('button', null, 'stmv');
        b.type = 'button';
        var label = 'Move ' + d.name + (step < 0 ? ' up' : ' down');
        b.title = label;
        b.setAttribute('aria-label', label);
        b.appendChild(U.fields.svg(step < 0 ? 'chevu' : 'chevd'));
        var neighbor = entries[i + step];
        b.disabled = !neighbor;
        b.addEventListener('click', async function () {
          if (busy) return;
          busy = true;
          var warning;
          try { await moveShortcut(d.route, neighbor.route, step, function () { U.outline.checkRecoveryAccount(binding); }); }
          catch (e) {
            if (e && e.kind === 'home-shortcut-stale') warning = e.message;
            else {
              note.textContent = e && e.kind === 'format' ? e.message : 'Could not save shortcut order. Try the change again.';
              busy = false; return;
            }
          }
          try { await load(); }
          catch (e) { note.textContent = 'Could not read the current shortcut order. Reopen Settings to check it.'; busy = false; return; }
          if (!sec.isConnected) return;
          settingsBuild(box, done, box.querySelector('.home-tab-settings'));
          shortcutSettings(box, done, sec, warning);
          var current = Array.from(box.querySelectorAll('.shortcut-order .sttabrow')).find(function (r) { return r.dataset.route === d.route; });
          if (!current) return;
          var arrows = current.querySelectorAll('button');
          var focused = arrows[step < 0 ? 0 : 1];
          (focused.disabled ? arrows[step < 0 ? 1 : 0] : focused).focus({ preventScroll: true });
        });
        row.appendChild(b);
      });
      sec.appendChild(row);
    });
    if (previous) previous.replaceWith(sec);
    else box.appendChild(sec);
  }

  U.home = { checkComposerTab: checkComposerTab, shortcutEntries: shortcutEntries, dockEntries: dockEntries, shortcutIcon: shortcutIcon, shortcutSettings: shortcutSettings, effectiveTab: effectiveTab, ticon: ticon, render: render, renderTab: renderTab, settingsBuild: settingsBuild, load: load, decode: decode, encodeTabs: encodeTabs, editTabs: editTabs, TPATH: TPATH };
})();
