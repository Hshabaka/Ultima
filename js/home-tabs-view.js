/* Stored tabs, independent dock shortcut order, and saved tab pages. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var TPATH = '/home-tabs.json';
  var ND = '';   /* the stored tab value of "Not defined": no field, like the lines before tabs */

  /* Legacy saved glyphs still shown in the Move and Reference tab picker. */
  var ICONS = ['home', 'user', 'list', 'cards', 'tiles', 'hash', 'pencil', 'clock', 'bell', 'repeat', 'attach', 'head', 'call', 'olist', 'bull', 'at',
    'briefcase', 'star', 'heart', 'book', 'bookmark', 'cart', 'bag', 'wallet', 'flag', 'tag', 'folder', 'gift', 'camera', 'music', 'plane', 'car',
    'bulb', 'key', 'lock', 'phone', 'mail', 'chat', 'pin', 'compass', 'coffee', 'leaf', 'cloud', 'bolt', 'target', 'trophy', 'wrench', 'chart',
    'pie', 'cap', 'shield', 'smile', 'dumbbell', 'bed', 'laptop', 'eye', 'date', 'sun', 'moon', 'url', 'img', 'checkbox', 'mic', 'text'];
  /* Legacy saved glyph colors shown in the same picker. */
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
  /* Keep the default by ID so changing its visible name does not change where new lines go. */
  async function composerDefault(check) {
    var data = await readTabs();
    check();
    function byId(tabs, id) {
      var matches = tabs.filter(function (t) { return t.id === id; });
      return matches.length === 1 && matches[0].name.trim() ? matches[0] : null;
    }
    var current = byId(data.tabs, data.composerDefaultTab);
    if (current) return current;
    return editTabs(function (tabs, latest) {
      check();
      current = byId(tabs, latest.composerDefaultTab);
      if (current) return false;
      function named(name) {
        var choices = tabs.filter(function (t) { return t.name.trim().toLowerCase() === name; });
        return choices.length === 1 ? byId(tabs, choices[0].id) : null;
      }
      current = (!latest.composerDefaultTab && named('dump')) || named('default');
      if (!current) {
        current = { id: U.tree.rid(), name: 'Default', icon: 'hash', tint: 'gray',
          order: tabs.length ? tabs[tabs.length - 1].order + 1 : 0 };
        tabs.push(current);
      }
      latest.composerDefaultTab = current.id;
    }, true).then(async function () { await load(); check(); return current; });
  }

  function targetId(t) { return t.id === 'nd' ? ND : t.id; }

  /* The tabs share one definition, but not every surface has the same job.
     Settings uses the name alone; the dock and quick composer use dots;
     the page picker still displays the saved legacy icon and tint. */
  function tabMarker(t, surface) {
    if (surface === 'pagePicker') {
      var glyph = U.fields.svg(t.icon, '');
      if (TINTS[t.tint]) glyph.style.color = TINTS[t.tint];
      return glyph;
    }
    if (surface === 'dock' || surface === 'composer') {
      var dot = el('span', null, surface === 'dock' ? 'dock-tab-dot' : 'abp-dot');
      if (surface === 'dock') dot.setAttribute('aria-hidden', 'true');
      return dot;
    }
    return null;
  }

  /* Use only routes this surface knows. Preserve saved order for those routes,
     then add new/missing defaults in order. Branch and dock still have different
     routes and stored preferences; Home itself is fixed in the dock. */
  function orderRoutes(entries, savedOrder) {
    var byRoute = new Map(entries.map(function (d) { return [d.route, d]; }));
    var ordered = [];
    if (Array.isArray(savedOrder)) savedOrder.forEach(function (route) {
      if (!byRoute.has(route)) return;
      ordered.push(byRoute.get(route));
      byRoute.delete(route);
    });
    return ordered.concat(Array.from(byRoute.values()));
  }
  function shortcutEntries(data) {
    return orderRoutes(data.tabs.map(function (t) { return { route: 'h/' + t.id, tab: true }; }).concat([
      { route: 'tasks', tab: true }, { route: 'search' }, { route: 'graph' }, { route: 'tags' }
    ]), data.shortcutOrder);
  }
  var dockDefaults = [{route:'search',name:'Search'}, {route:'tasks',name:'Tasks'},
    {route:'graph',name:'Graph'}, {route:'tags',name:'Tags'}];
  function dockEntries(data) {
    return orderRoutes(dockDefaults, Array.isArray(data.dockOrder) ? data.dockOrder : data.shortcutOrder);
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
    await U.outline.mount(wrap, null, { tab: targetId(t), tabName: t.name, homeTabs: tabs }, args.seq);
  }

  /* ---------- Settings > View: the "Home tabs" section ---------- */
  function settingsBuild(box, done, previous) {
    var sec = el('div', null, 'stsec home-tab-settings'), binding = U.outline.recoveryContext();
    sec.appendChild(el('div', 'Home tabs', 'stsechead'));

    async function saved(fn) {
      try { await fn(); await load(); done(); }
      catch (e) {
        await U.modal.ask('Could not save Home tabs', e && (e.kind === 'format' || e.kind === 'move-stale' || e.kind === 'home-delete') ? e.message : 'Try the change again.', [{ label: 'OK', value: true }], true);
        done();
      }
    }

    cache.tabs.forEach(function (t, index) {
      var row = el('div', null, 'sttabrow');

      var inp = U.fields.nameInput({ cls: 'sttabin', label: 'Tab name', value: t.name, dir: 'auto' });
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
    sec.appendChild(el('div', 'The last tab cannot be deleted.', 'note'));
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
      row.appendChild(el('bdi', d.name, 'shortcut-label'));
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

  U.home = { composerDefault: composerDefault, checkComposerTab: checkComposerTab, shortcutEntries: shortcutEntries, dockEntries: dockEntries, shortcutSettings: shortcutSettings, tabMarker: tabMarker, render: render, renderTab: renderTab, settingsBuild: settingsBuild, load: load, decode: decode, encodeTabs: encodeTabs, editTabs: editTabs, TPATH: TPATH };
})();
