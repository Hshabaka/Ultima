/* Ultima home: the landing when signed in.
   The new Home is a quiet page: an add bar slightly above the middle with a round arrow at its end,
   and the Home tabs under it. Typing files the line into the chosen tab ("Not defined" by default);
   the arrow picks where new lines go; tapping a tab opens it as a full page (Home > tab) with the
   usual add bar at the bottom. The tab list lives in /home-tabs.json and syncs like everything else.
   A root line carries an optional "tab" field; lines without it belong to "Not defined", so every
   line written before tabs existed lands there untouched. */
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

  var cache = null;   /* parsed tabs for this session; re-read after every save */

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
  async function load() {
    cache = decode(await U.data.read(TPATH)).tabs;
    return cache;
  }
  /* Serialize the tab list, v stamped and unknown keys (top level and per tab) kept. */
  function encodeTabs(data) { return U.format.encode(data); }
  function editTabs(doEdit) {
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
      if (doEdit(data.tabs) === false) return;
      data.tabs.forEach(function (t, i) { t.order = i; });
      return encodeTabs(data);
    });
  }
  function editTab(id, patch) {
    return editTabs(function (tabs) {
      var t = tabs.find(function (item) { return item.id === id; });
      if (!t) return false;
      Object.assign(t, patch);
    });
  }
  function effectiveTab(tabs, id) {
    return tabs.find(function (t) { return t.id === (id || 'nd'); }) || tabs[0];
  }

  /* Where new lines typed on Home go. "Not defined" until the arrow picks another tab; a session choice. */
  var target = ND;

  function targetId(t) { return t.id === 'nd' ? ND : t.id; }

  function ticon(t, cls) {
    var s = U.fields.svg(t.icon, cls || '');
    if (TINTS[t.tint]) s.style.color = TINTS[t.tint];
    return s;
  }

  /* Render Home and both global switchers from the same ordered destination list. */
  function destinations(tabs) {
    return tabs.map(function (t) { return { tab: t, route: 'h/' + t.id }; }).concat([
      { tab: { name: 'Tasks', icon: 'checkbox' }, route: 'tasks' }
    ]);
  }

  /* ---------- the landing (#/home): empty body, bar above the middle, tabs below ---------- */
  async function render(box) {
    var tabs = await load();
    var selected = effectiveTab(tabs, target);
    target = targetId(selected);
    var wrap = el('div', null, 'home');
    wrap.style.display = 'none';                 /* the body stays empty; the outline only backs the add bar */
    box.appendChild(wrap);
    var o = await U.outline.mount(wrap, null, { tab: target, homeTabs: tabs });

    var h6 = el('div', null, 'h6wrap');
    box.appendChild(h6);
    U.outline.addbar.park(h6);

    var go = el('button', null, 'abgo');
    go.type = 'button';
    var label = el('bdi', null, 'abtarget');
    var arrow = el('span', null, 'abarrow');
    arrow.appendChild(U.fields.svg('chevd'));
    go.appendChild(label);
    go.appendChild(arrow);
    function showTarget(t) {
      label.textContent = t.name;
      go.title = 'Choose where the line goes (current tab: ' + t.name + ')';
      go.setAttribute('aria-label', go.title);
    }
    showTarget(selected);
    U.outline.addbar.el.appendChild(go);

    var pick = null;
    function closePick() { if (pick) { pick.remove(); pick = null; } }
    go.addEventListener('click', function () {
      if (pick) { closePick(); return; }
      pick = el('div', null, 'abpick');
      tabs.forEach(function (t) {
        var r = el('button', null, 'abp-row' + (targetId(t) === target ? ' on' : '')); r.type = 'button';
        r.appendChild(el('span', null, 'abp-dot'));
        r.appendChild(el('span', t.name, 'abp-lab'));
        if (t.id === 'nd') r.appendChild(el('span', 'default', 'abp-tag'));
        r.addEventListener('click', function () {
          target = targetId(t);
          o.opts = { tab: target, homeTabs: tabs };
          showTarget(t);
          closePick();
        });
        pick.appendChild(r);
      });
      U.outline.addbar.el.after(pick);
    });

    var hts = el('div', null, 'htabs');
    var badges = {};
    destinations(tabs).forEach(function (d) {
      var b = el('button', null, 'htab');
      b.type = 'button';
      var disc = el('span', null, 'htico');
      disc.appendChild(ticon(d.tab));
      b.appendChild(disc);
      b.appendChild(el('bdi', d.tab.name, 'htname'));
      var badge = el('span', '', 'htcount'); badge.hidden = true;
      b.appendChild(badge);
      badges[d.route] = badge;
      b.addEventListener('click', function () { U.go(d.route); });
      hts.appendChild(b);
    });
    h6.appendChild(hts);
    /* Live counts on the cards: root lines per tab (from the tab list itself, so a
       rename or a new tab needs no code change) and open tasks on the Tasks card.
       Best-effort only: a failed read leaves the cards exactly as they were. */
    (async function () {
      try {
        var tree = await U.tree.load(), counts = {};
        Object.keys(tree.nodes).forEach(function (id) {
          var n = tree.nodes[id];
          if (n.deleted || n.parent) return;
          var k = n.tab || 'nd';
          counts[k] = (counts[k] || 0) + 1;
        });
        tabs.forEach(function (t) {
          var badge = badges['h/' + t.id], c = counts[t.id === 'nd' ? 'nd' : t.id] || 0;
          if (badge && c) { badge.textContent = String(c); badge.hidden = false; }
        });
        if (U.tasksHub && badges.tasks) {
          var built = await U.tasksHub.build();
          var open = built.items.filter(function (it) { return !it.done; }).length;
          if (open) { badges.tasks.textContent = String(open); badges.tasks.hidden = false; }
        }
      } catch (e) { /* counts are decoration; the cards still work */ }
    })();
  }

  /* ---------- a tab as a full page (#/h/<id>): the usual list, add bar at the bottom ---------- */
  async function renderTab(box, args) {
    var tabs = await load();
    var t = effectiveTab(tabs, args.id);
    var wrap = el('div', null, 'home');
    box.appendChild(wrap);
    await U.outline.mount(wrap, null, { tab: targetId(t), homeTabs: tabs });
  }

  /* ---------- Settings > View: the "Home tabs" section ---------- */
  function settingsBuild(box, done) {
    var sec = el('div', null, 'stsec');
    sec.appendChild(el('div', 'Home tabs', 'stsechead'));

    async function saved(fn) {
      try { await fn(); await load(); done(); }
      catch (e) { await U.modal.ask('Could not save Home tabs', e && e.kind === 'format' ? e.message : 'Try the change again.', [{ label: 'OK', value: true }], true); done(); }
    }

    (cache || []).forEach(function (t, i) {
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
            saved(function () { return editTab(t.id, { icon: name, tint: pickedTint }); });
          });
          cells.push({ b: c, sv: sv, name: name });
          grid.appendChild(c);
        });
        tintCells();
        body.appendChild(cols);
        body.appendChild(grid);
        U.modal.open('Icon for ' + t.name, body, { cls: 'pick' });
      });
      row.appendChild(ib);

      var inp = el('input', null, 'sttabin');
      inp.type = 'text';
      inp.value = t.name;
      inp.setAttribute('aria-label', 'Tab name');
      inp.addEventListener('change', function () {
        var name = inp.value.trim() || t.name;
        if (name !== t.name) saved(function () { return editTab(t.id, { name: name }); });
      });
      row.appendChild(inp);

      [['up', 'chevu', -1], ['down', 'chevd', 1]].forEach(function (m) {
        var b = el('button', null, 'stmv');
        b.type = 'button';
        b.title = 'Move ' + m[0];
        b.setAttribute('aria-label', 'Move ' + t.name + ' ' + m[0]);
        b.appendChild(U.fields.svg(m[1]));
        b.disabled = (m[2] < 0 && i === 0) || (m[2] > 0 && i === cache.length - 1);
        b.addEventListener('click', function () {
          var neighbor = cache[i + m[2]];
          if (!neighbor) return;
          saved(function () { return editTabs(function (tabs) {
            var at = tabs.findIndex(function (x) { return x.id === t.id; });
            var to = tabs.findIndex(function (x) { return x.id === neighbor.id; });
            if (at < 0 || to < 0 || (to - at) * m[2] <= 0) return false;
            var moved = tabs.splice(at, 1)[0];
            tabs.splice(to, 0, moved);
          }); });
        });
        row.appendChild(b);
      });

      var del = el('button', null, 'stmv');
      del.type = 'button';
      del.title = 'Delete tab';
      del.setAttribute('aria-label', 'Delete ' + t.name);
      del.appendChild(U.fields.svg('trash'));
      del.disabled = cache.length <= 1;   /* the last tab cannot be deleted */
      del.addEventListener('click', async function () {
        var home0 = cache.find(function (x) { return x.id !== t.id; });
        if (!home0) return;
        var v = await U.modal.ask('Delete tab', 'Delete "' + t.name + '"? Its lines move to ' + home0.name + '.',
          [{ label: 'Cancel', value: 'no' }, { label: 'Delete', value: 'yes', primary: true }], 'no');
        if (v !== 'yes') { done(); return; }
        saved(async function () {
          /* Refuse before moving any lines if the tab list itself is read-only here. */
          var rawTabs = await U.data.read(TPATH);
          if (U.format.isNewer(rawTabs)) throw U.format.refusal(TPATH, U.format.version(rawTabs));
          var latest = await load();
          var replacement = latest.find(function (x) { return x.id !== t.id; });
          if (!replacement || replacement.id !== home0.id) throw new Error('Home tabs changed');
          var tree = await U.tree.load(), from = targetId(t), to = targetId(home0);
          var ids = Object.keys(tree.nodes).filter(function (id) {
            var n = tree.nodes[id];
            return !n.parent && !n.deleted && (n.tab || '') === from;
          });
          for (var k = 0; k < ids.length; k++) await U.tree.change(ids[k], function (n) {
            if (!n.parent && !n.deleted && (n.tab || '') === from) return { tab: to };
          });
          await editTabs(function (tabs) {
            var next = tabs.find(function (x) { return x.id !== t.id; });
            if (!next || next.id !== home0.id) throw new Error('Home tabs changed');
            var at = tabs.findIndex(function (x) { return x.id === t.id; });
            if (at < 0) return false;
            tabs.splice(at, 1);
          });
          if (target === from) target = to;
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
    box.appendChild(sec);
  }

  U.home = { destinations: destinations, effectiveTab: effectiveTab, ticon: ticon, render: render, renderTab: renderTab, settingsBuild: settingsBuild, load: load, decode: decode, encodeTabs: encodeTabs, editTabs: editTabs, TPATH: TPATH };
})();
