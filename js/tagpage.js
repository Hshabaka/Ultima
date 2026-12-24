/* Ultima tag page (supertags, part C): the approved builder screen.
   One screen per tag: title row, view tabs (List / Calendar), the item list in groups,
   and one side panel with two modes (tag settings via "...", filter and group via the filter icon).
   All state is data: the tag definition (name, color, fields, views with their filters) lives in
   /tags/ through U.tags, so it syncs by the approved rules. Only which panel is open and which
   groups are collapsed stay on this device.
   Route: #/t/<tagId> (wired in registry.js). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  var model = makeReadModel(), fieldById = model.fieldById;

  /* Tag Details read model. Use the same pinned lazy asset so the split adds no
     network step. This unit has no DOM, screen state, or write access. */
  function makeReadModel() {
    function fieldById(def0, fid) {
      for (var i = 0; i < def0.fields.length; i++) if (def0.fields[i].id === fid) return def0.fields[i];
      return null;
    }

    /* tagdata for every item, read once per render. */
    async function allData() {
      var recs = await U.data.list(U.tags.TDIR), map = Object.create(null);
      recs.forEach(function (r) {
        var data = U.tags.parseData(r);
        map[data.id] = data;
      });
      return map;
    }

    async function readItems(def0, view) {
      var dmap = await allData();
      var tree = await U.tree.load();
      var items = [];
      Object.keys(dmap).filter(function (nid) {
        return dmap[nid].tags.indexOf(def0.id) >= 0;
      }).forEach(function (nid) {
        var node = tree.get(nid);
        if (!node || node.deleted) return;
        items.push({ node: node, vals: (dmap[nid] && dmap[nid].values[def0.id]) || {} });
      });
      items.sort(function (a, b) {
        var x = (a.node.title || '').toLowerCase(), y = (b.node.title || '').toLowerCase();
        return x < y ? -1 : x > y ? 1 : a.node.id < b.node.id ? -1 : 1;
      });
      return items.filter(function (it) {
        return view.filters.every(function (flt) {
          var f = fieldById(def0, flt.field);
          return f ? U.fields.match(f, flt, it.vals[flt.field]) : true;
        });
      });
    }

    function groupName(f, val) {
      if (val == null || val === '') return 'No ' + (f ? f.name.toLowerCase() : 'value');
      if (f.type === 'options') {
        var os = f.options || [];
        for (var i = 0; i < os.length; i++) if (os[i].id === val) return os[i].label;
        return 'No ' + f.name.toLowerCase();
      }
      if (f.type === 'checkbox') return val ? 'Checked' : 'Not checked';
      if (f.type === 'date') return U.fields.dateText(U.fields.dpart(val));
      return String(val);
    }


    function list(def0, view, items) {
      var gf = view.groupBy ? fieldById(def0, view.groupBy) : null;
      var groups = [];
      if (gf && gf.type === 'options') {
        (gf.options || []).forEach(function (o) { groups.push({ key: o.id, name: o.label, color: o.color, items: [] }); });
        groups.push({ key: '', name: 'No ' + gf.name.toLowerCase(), color: '#9aa0a6', items: [] });
      } else if (gf) {
        var seen = {};
        items.forEach(function (it) {
          var v = it.vals[gf.id], k = v == null || v === '' ? '' : gf.type === 'date' ? U.fields.dpart(v) : String(v);
          if (!(k in seen)) { seen[k] = groups.length; groups.push({ key: k, name: groupName(gf, v), color: '#9aa0a6', items: [] }); }
          groups[seen[k]].items.push(it);
        });
        groups.sort(function (a, b) { return a.key === '' ? -1 : b.key === '' ? 1 : a.name < b.name ? -1 : 1; });
      } else {
        groups.push({ key: '', name: null, color: null, items: items });
      }
      if (gf && gf.type === 'options') {
        var byKey = {};
        groups.forEach(function (g) { byKey[g.key] = g; });
        items.forEach(function (it) {
          var v = it.vals[gf.id], k = v == null ? '' : String(v);
          if (byKey[k]) byKey[k].items.push(it); else byKey[''].items.push(it);
        });
      }
      return groups;
    }

    function pad2(n) { return ('0' + n).slice(-2); }
    function isoOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
    function parseIso(s) { return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
    function monday(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

    function shiftCalendar(anchor, range, dir) {
      var d = parseIso(anchor);
      if (range === 'month') d.setMonth(d.getMonth() + dir, 1); else d.setDate(d.getDate() + 7 * dir);
      return isoOf(d);
    }

    function calendar(df, range, anchor, today, items) {
      var ad = parseIso(anchor), byDate = {};
      items.forEach(function (it) {
        var d = U.fields.dpart(it.vals[df.id]);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
        var k = U.fields.nextDay(d, it.vals[U.fields.repKey(df)]);
        (byDate[k] = byDate[k] || []).push(it);
      });
      if (range === 'agenda') {
        var keys = Object.keys(byDate).sort();
        var up = keys.filter(function (k) { return k >= today; });
        var old = keys.filter(function (k) { return k < today; });
        return { label: 'Upcoming', days: up.concat(old).map(function (k, idx) {
          return { today: k === today, earlier: idx === up.length && old.length > 0,
            label: U.fields.dayName(k) + ', ' + U.fields.dateText(k), items: byDate[k] };
        }) };
      }
      var start, count, label;
      if (range === 'week') {
        start = monday(ad); count = 7;
        var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        label = U.fields.dateText(isoOf(start)) + ' - ' + U.fields.dateText(isoOf(end));
      } else {
        var first = new Date(ad.getFullYear(), ad.getMonth(), 1), lead = (first.getDay() + 6) % 7;
        start = new Date(first.getFullYear(), first.getMonth(), 1 - lead);
        count = Math.ceil((lead + new Date(ad.getFullYear(), ad.getMonth() + 1, 0).getDate()) / 7) * 7;
        if (range === 'month') label = U.fields.ltr(U.fields.MONTHS[ad.getMonth()] + ' ' + String(ad.getFullYear()).slice(2));
        else label = 'Upcoming';
      }
      var days = [];
      for (var c = 0; c < count; c++) {
        var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + c), iso = isoOf(d);
        days.push({ today: iso === today, outside: range === 'month' && d.getMonth() !== ad.getMonth(),
          label: String(d.getDate()), items: byDate[iso] || [] });
      }
      return { label: label, days: days };
    }

    function dateMeta(def0, it) {
      var p = U.fields.pickDate(def0, it.vals, it.node);
      if (!p) return null;
      return { fieldId: p.f.id, state: p.state,
        text: U.fields.dateTimeText(p.rep ? p.eff + (p.time ? 'T' + p.time : '') : p.v) };
    }

    function filledLines(def0, it) {
      var out = [];
      def0.fields.forEach(function (f) {
        var t = U.fields.text(f, it.vals[f.id]);
        if (t) out.push({ f: f, t: t, value: it.vals[f.id] });
      });
      return out;
    }

    function filterValueText(f, flt) {
      if (f.type === 'options') {
        var os = f.options || [];
        for (var i = 0; i < os.length; i++) if (os[i].id === flt.value) return os[i].label;
        return '?';
      }
      if (f.type === 'date' && flt.op === 'within') return 'next ' + flt.value + ' days';
      if (f.type === 'checkbox') return flt.value === 'checked' ? 'checked' : 'not checked';
      return String(flt.value);
    }

    function hasViewSettings(def0, view) {
      return view.filters.some(function (f) { return !!fieldById(def0, f.field); }) || !!fieldById(def0, view.groupBy);
    }

    // Preserve original filter positions so deleting duplicates still targets the right entry.
    function viewSettings(def0, view) {
      var filters = [];
      view.filters.forEach(function (flt, idx) {
        var f = fieldById(def0, flt.field);
        if (!f) return;
        var op = (U.fields.OPS[f.type] || []).find(function (o) { return o.id === flt.op; });
        filters.push({ filter: flt, index: idx, field: f, label: op ? op.label : flt.op, value: filterValueText(f, flt) });
      });
      return { filters: filters,
        groupables: def0.fields.filter(function (f) { return f.type !== 'file' && f.type !== 'node'; }) };
    }

    return { fieldById: fieldById, readItems: readItems, list: list, calendar: calendar,
      shiftCalendar: shiftCalendar, dateMeta: dateMeta, filledLines: filledLines,
      hasViewSettings: hasViewSettings, viewSettings: viewSettings };
  }

  /* Screen state kept on this device only. */
  var st = { tagId: null, viewId: null, panel: null, collapsed: {}, cal: {} };

  function icon(n, cls) { return U.fields.svg(n, cls); }
  function btn(iconName, cls, label) {
    var b = el('button', null, cls);
    b.type = 'button';
    b.appendChild(icon(iconName));
    if (label) b.setAttribute('aria-label', label);
    return b;
  }

  /* Color picker: a round swatch that opens a window with a palette (5 rows of 8) and a custom color (box + hex). */
  var PALETTE = [
    '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6',
    '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899',
    '#b91c1c', '#c2410c', '#b45309', '#a16207', '#4d7c0f', '#15803d', '#047857', '#0f766e',
    '#0e7490', '#0369a1', '#1d4ed8', '#4338ca', '#6d28d9', '#7e22ce', '#a21caf', '#be185d',
    '#64748b', '#475569', '#334155', '#1e293b', '#9aa0a6', '#78716c', '#57534e', '#292524'
  ];
  function paint(node, color) {
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--sw', c);
  }
  function colorModal(current, onPick) {
    var body = el('div', null, 'cpmod');
    var head = el('div', null, 'cphead');
    var prev = el('span', null, 'cpprev');
    paint(prev, current);
    var hex = el('input', null, 'cphex');
    hex.type = 'text';
    hex.value = current;
    hex.maxLength = 7;
    hex.setAttribute('aria-label', 'Color code');
    head.appendChild(prev);
    head.appendChild(hex);
    var nat = el('label', null, 'cpnat');
    nat.appendChild(el('span', 'Custom'));
    var ni = el('input');
    ni.type = 'color';
    ni.value = /^#[0-9a-f]{6}$/i.test(current || '') ? current : '#34a46c';
    nat.appendChild(ni);
    head.appendChild(nat);
    body.appendChild(head);
    var grid = el('div', null, 'cpgrid');
    function apply(c) { U.modal.close(); onPick(c.toLowerCase()); }
    PALETTE.forEach(function (c) {
      var s = el('button', null, 'cpsw' + (c.toLowerCase() === String(current).toLowerCase() ? ' sel' : ''));
      s.type = 'button';
      s.setAttribute('aria-label', c);
      paint(s, c);
      s.addEventListener('click', function () { apply(c); });
      grid.appendChild(s);
    });
    body.appendChild(grid);
    hex.addEventListener('input', function () {
      var v = hex.value.trim();
      if (v && v[0] !== '#') v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) paint(prev, v);
    });
    hex.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var v = hex.value.trim();
      if (v && v[0] !== '#') v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) apply(v);
    });
    ni.addEventListener('input', function () { paint(prev, ni.value); hex.value = ni.value; });
    ni.addEventListener('change', function () { apply(ni.value); });
    U.modal.open('Color', body);
  }
  function colorBtn(current, onPick, small) {
    var b = el('button', null, 'cpbtn' + (small ? ' small' : ''));
    b.type = 'button';
    b.setAttribute('aria-label', 'Choose color');
    b.title = 'Choose color';
    paint(b, current);
    b.addEventListener('click', function () { colorModal(current, onPick); });
    return b;
  }



  /* The date text for a row or tile, with the overdue / today class. */
  function dateSpan(def0, item, cls) {
    var date = model.dateMeta(def0, item);
    if (!date) return null;
    return el('span', date.text, cls + ' tag-date-meta' + (date.state ? ' d-' + date.state : ''));
  }

  /* ============ The list ============ */
  /* item = { node, vals } */
  function glow(node, color) {
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--c', c);
    node.style.setProperty('--cs', c + '2e');
  }

  function itemRow(def0, view, item, expandedIds) {
    var row = el('div', null, 'irow');
    glow(row, def0.color);
    var arrow = btn(expandedIds[item.node.id] ? 'chevd' : 'chevr', 'gbtn arrow', 'Expand');
    arrow.setAttribute('aria-expanded', expandedIds[item.node.id] ? 'true' : 'false');
    arrow.addEventListener('click', function () {
      expandedIds[item.node.id] = !expandedIds[item.node.id];
      var on = !!expandedIds[item.node.id];
      arrow.setAttribute('aria-expanded', on ? 'true' : 'false');
      arrow.replaceChildren(icon(on ? 'chevd' : 'chevr'));
      drawRow();
    });
    row.appendChild(arrow);
    var go = el('button', null, 'bul');
    go.type = 'button';
    go.setAttribute('aria-label', 'Open page');
    glow(go, def0.color);
    go.addEventListener('click', function () { U.go('p/' + item.node.id); });
    row.appendChild(go);
    var it = el('span', U.pageLabel.title(item.node), 'ititle' + (item.node.title ? '' : ' dim')); it.dir = 'auto'; row.appendChild(it);
    var dsp = dateSpan(def0, item, 'rdate');
    if (dsp) row.appendChild(dsp);

    var wrap = el('div', null, 'iwrap');
    wrap.appendChild(row);
    var sub = el('div', null, 'isub');
    function drawRow() {
      sub.textContent = '';
      if (!expandedIds[item.node.id]) { sub.remove(); return; }
      model.filledLines(def0, item).forEach(function (line) {
        var detail = el('div', null, 'iline');
        detail.append(el('bdi', line.f.name), ' \u00b7 ', el('bdi', line.t)); sub.appendChild(detail);
      });
      if (!sub.firstChild) sub.appendChild(el('div', 'No details yet', 'iline dim'));
      if (!sub.parentNode) wrap.appendChild(sub);
    }
    drawRow();
    return wrap;
  }

  /* "+ New item" inline creator. */
  function newItemRow(onCreate) {
    var b = el('button', '+ New item', 'newitem');
    b.type = 'button';
    b.addEventListener('click', function () {
      var inp = el('input');
      inp.type = 'text';
      inp.className = 'newitemin';
      inp.placeholder = 'Item name'; inp.dir = 'auto';
      b.replaceWith(inp);
      inp.focus();
      var done = false, note = el('span', '', 'note'), binding = U.outline.recoveryContext();
      note.setAttribute('role', 'status'); inp.after(note);
      async function commit() {
        if (done) return;
        done = true;
        var t = inp.value.trim();
        if (!t) { U.refresh(); return; }
        inp.disabled = true;
        var result = await onCreate(t, binding, inp);
        if (result === true) return;
        if (inp.isConnected) {
          note.textContent = result && result.message || 'No page or tag was saved. Press Enter to retry.';
          inp.disabled = false; done = false; inp.focus();
        }
      }
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape' && !e.repeat) { done = true; U.refresh(); }
      });
      inp.addEventListener('blur', commit);
    });
    return b;
  }

  function renderList(host, def0, view, groups) {
    var expandedIds = st.expanded[view.id] || (st.expanded[view.id] = {});
    groups.forEach(function (g) {
      var box = el('div', null, 'grp');
      if (g.name != null) {
        var ckey = view.id + ':' + g.key;
        var collapsed = !!st.collapsed[ckey];
        var gh = el('button', null, 'ghead2');
        gh.type = 'button';
        gh.appendChild(icon(collapsed ? 'chevr' : 'chevd', 'garrow'));
        var gd = el('span', null, 'gdotw');
        gd.appendChild(U.fields.dot(g.color, 'dotsvg'));
        gh.appendChild(gd);
        gh.appendChild(el('bdi', g.name, 'gname'));
        gh.appendChild(el('span', '(' + g.items.length + ')', 'gcount'));
        gh.addEventListener('click', function () { st.collapsed[ckey] = !collapsed; U.refresh(); });
        box.appendChild(gh);
        if (!collapsed) {
          g.items.forEach(function (it) { box.appendChild(itemRow(def0, view, it, expandedIds)); });
          box.appendChild(newItemRow(function (title, binding, input) { return createItem(def0, view, g.key, title, binding, input); }));
        }
      } else {
        g.items.forEach(function (it) { box.appendChild(itemRow(def0, view, it, expandedIds)); });
        box.appendChild(newItemRow(function (title, binding, input) { return createItem(def0, view, undefined, title, binding, input); }));
      }
      host.appendChild(box);
    });
    if (!groups.length) host.appendChild(newItemRow(function (title, binding, input) { return createItem(def0, view, undefined, title, binding, input); }));
  }

  async function writeRecoverableItem(opts, binding, input) {
    function check() { U.outline.checkRecoveryAccount(binding); }
    try {
      check();
      return await U.tags.createItem(Object.assign({}, opts, { check: check }));
    } catch (e) {
      await U.outline.keepItemCopyAfterQuota(binding, {
        label: 'New Item name', text: opts.title,
        visible: function () { return input.isConnected; },
        redact: function (accountChanged) {
          if (accountChanged || input.value.trim() === opts.title) input.value = '';
        }
      }, e);
      throw e;
    }
  }
  async function createItem(def0, view, groupKey, title, binding, input) {
    var preset = null, reviewGroup;
    if (groupKey !== undefined && view.groupBy) {
      var gf = fieldById(def0, view.groupBy);
      if (gf) {
        var option = groupKey && gf.type === 'options' && (gf.options || []).find(function (o) { return o.id === groupKey; });
        reviewGroup = { view: view.id, field: gf.id, name: gf.name, type: gf.type, key: groupKey, label: option && option.label };
        if (groupKey) { preset = {}; preset[gf.id] = gf.type === 'checkbox' ? groupKey === 'true' : groupKey; }
      }
    }
    try {
      await writeRecoverableItem({ tagId: def0.id, title: title, preset: preset, reviewGroup: reviewGroup }, binding, input);
      U.refresh();
      return true;
    } catch (e) {
      return e.kind === 'tag-create-stale' ? { message: e.message } : false;
    }
  }

  function promptNewItem(def0) {
    var form = el('form', null, 'tag-new-draft');
    var field = el('input', null, 'newitemin'), bar = el('div', null, 'bar'), note = el('p', '', 'ptext');
    field.type = 'text';
    field.placeholder = 'Item name'; field.dir = 'auto';
    field.setAttribute('aria-label', 'Item name');
    note.setAttribute('role', 'status');
    var cancel = el('button', 'Cancel', 'ubtn'), save = el('button', 'Create item', 'ubtn pri');
    cancel.type = 'button'; save.type = 'submit'; save.disabled = true;
    cancel.onclick = function () { U.modal.close(); };
    field.addEventListener('input', function () { save.disabled = !field.value.trim(); });
    bar.append(cancel, save); form.append(field, note, bar);
    var route = location.hash, closed = false, binding = U.outline.recoveryContext();
    var leave = function () { if (location.hash !== route) U.modal.close(); };
    U.modal.open('Create item', form, { onClose: function () { closed = true; removeEventListener('hashchange', leave); } });
    addEventListener('hashchange', leave);
    field.focus();
    var saving = false;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var title = field.value.trim();
      if (closed || saving || !title) return;
      saving = true; field.disabled = save.disabled = cancel.disabled = true;
      try {
        var node = await writeRecoverableItem({ tagId: def0.id, title: title }, binding, field);
        if (!closed) { U.modal.close(); U.go('p/' + node.id); }
      } catch (e) {
        note.textContent = e.kind === 'tag-create-stale' ? e.message : 'No page or tag was saved. Try again.';
      } finally {
        saving = false; field.disabled = cancel.disabled = false; save.disabled = !field.value.trim();
        if (!closed) field.focus();
      }
    });
  }

  /* ============ Calendar (Agenda default, Week, Month) ============ */
  function calItem(def0, it) {
    var date = model.dateMeta(def0, it), state = date ? date.state : '';
    var chip = el('button', null, 'calchip' + (state ? ' d-' + state : ''));
    chip.type = 'button';
    glow(chip, def0.color);
    chip.appendChild(el('span', null, 'cdotg'));
    var title = el('span', U.pageLabel.title(it.node)); title.dir = 'auto'; chip.appendChild(title);
    chip.addEventListener('click', function () { U.go('p/' + it.node.id); });
    return chip;
  }

  function renderCalendar(host, def0, view, items) {
    var df = U.fields.dateField(def0);
    if (!df) {
      host.appendChild(el('p', 'Add a Date field to see items here.', 'calnone'));
      return;
    }
    var range = view.range || 'agenda';
    var anchor = st.cal[view.id] || (st.cal[view.id] = U.fields.today());
    var cal = model.calendar(df, range, anchor, U.fields.today(), items);
    var head = el('div', null, 'calhead');
    var seg = el('div', null, 'seg');
    [['agenda', 'Agenda'], ['week', 'Week'], ['month', 'Month']].forEach(function (r) {
      var b = el('button', r[1], 'segb' + (r[0] === range ? ' sel' : ''));
      b.type = 'button';
      b.addEventListener('click', function () {
        editView(def0, view, function (w) {
          if (w.range !== view.range && w.range !== r[0]) tagSettingsChanged();
          w.range = r[0];
        });
      });
      seg.appendChild(b);
    });
    function shift(dir) { st.cal[view.id] = model.shiftCalendar(anchor, range, dir); U.refresh(); }
    if (range !== 'agenda') {
      var prev = btn('chevl', 'gbtn', 'Previous');
      prev.addEventListener('click', function () { shift(-1); });
      head.appendChild(prev);
      head.appendChild(el('span', cal.label, 'calmonth'));
      var next = btn('chevr', 'gbtn', 'Next');
      next.addEventListener('click', function () { shift(1); });
      head.appendChild(next);
    } else head.appendChild(el('span', cal.label, 'calmonth left'));
    head.appendChild(seg);
    host.appendChild(head);

    if (range === 'agenda') {
      if (!cal.days.length) host.appendChild(el('p', 'No dated items.', 'calnone'));
      cal.days.forEach(function (day) {
        if (day.earlier) host.appendChild(el('div', 'Earlier', 'agsep'));
        var g = el('div', null, 'agday' + (day.today ? ' today' : ''));
        g.appendChild(el('div', day.label, 'aghead'));
        day.items.forEach(function (it) { g.appendChild(calItem(def0, it)); });
        host.appendChild(g);
      });
      return;
    }
    var grid = el('div', null, 'calgrid' + (range === 'week' ? ' weekgrid' : ''));
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach(function (d) { grid.appendChild(el('span', d, 'caldow')); });
    cal.days.forEach(function (day) {
      var cell = el('div', null, 'calcell' + (day.today ? ' today' : '') + (day.outside ? ' off' : ''));
      cell.appendChild(el('span', day.label, 'calnum'));
      day.items.forEach(function (it) { cell.appendChild(calItem(def0, it)); });
      grid.appendChild(cell);
    });
    host.appendChild(grid);
  }

  /* ============ Cards and Tiles ============ */
  function renderCards(host, def0, view, items, tiles) {
    var grid = el('div', null, tiles ? 'tilegrid' : 'cardgrid');
    items.forEach(function (it) {
      var c = el('div', null, tiles ? 'tile' : 'card2');
      glow(c, def0.color);
      c.tabIndex = 0;
      c.setAttribute('role', 'link');
      var top = el('div', null, 'ctop');
      top.appendChild(el('span', null, 'bul'));
      var title = el('span', U.pageLabel.title(it.node), 'ctitle' + (it.node.title ? '' : ' dim')); title.dir = 'auto'; top.appendChild(title);
      c.appendChild(top);
      if (tiles) {
        var dsp = dateSpan(def0, it, 'cline');
        if (dsp) { var dd = el('div', dsp.textContent, dsp.className); c.appendChild(dd); }
      } else {
        var date;
        model.filledLines(def0, it).forEach(function (l) {
          var r = el('div', null, 'cline');
          var label = el('span', l.f.name, 'cl1'); label.dir = 'auto'; r.appendChild(label);
          if (l.f.type === 'url') r.appendChild(U.fields.link(l.value));
          else {
            if (l.f.type === 'date' && date === undefined) date = model.dateMeta(def0, it);
            var st2 = date && date.fieldId === l.f.id ? date.state : '';
            var val = el('span', l.t, 'cl2' + (l.f.type === 'date' ? ' tag-date-meta' : '') + (st2 ? ' d-' + st2 : '')); val.dir = 'auto'; r.appendChild(val);
          }
          c.appendChild(r);
        });
      }
      c.addEventListener('click', function (e) { if (!e.target.closest('a')) U.go('p/' + it.node.id); });
      c.addEventListener('keydown', function (e) { if (e.key === 'Enter') U.go('p/' + it.node.id); });
      grid.appendChild(c);
    });
    host.appendChild(grid);
    host.appendChild(newItemRow(function (title, binding, input) { return createItem(def0, view, undefined, title, binding, input); }));
  }

  /* ============ Panels ============ */
  function panelHead(title, iconName) {
    var h = el('div', null, 'ph');
    h.appendChild(icon(iconName));
    h.appendChild(el('span', title));
    [['filter', 'filter', 'Filter and group'], ['settings', 'gear', 'Tag settings']].forEach(function (o) {
      var s = btn(o[1], 'gbtn tgico' + (st.panel === o[0] ? ' on' : ''), o[2]);
      s.addEventListener('click', function () { st.panel = o[0]; U.refresh(); });
      h.appendChild(s);
    });
    var x = el('button', '\u00d7', 'x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close panel');
    x.addEventListener('click', function () { st.panel = null; U.refresh(); });
    h.appendChild(x);
    return h;
  }

  function tagSettingsChanged() {
    var error = new Error('A view, field or option changed in another tab. Open the settings again before changing it.');
    error.kind = 'tag-settings-stale'; throw error;
  }
  function editTag(id, fn) {
    var seq = U._renderSeq, binding = U.outline.recoveryContext(), refused;
    return U.outline.saveTask('tag:' + id, async function () {
      try {
        await U.tags.editDef(id, function (d) { U.outline.checkRecoveryAccount(binding); return fn(d); });
      } catch (e) { if (e.kind !== 'tag-settings-stale') throw e; refused = e; }
    }).then(async function (saved) {
      if (!saved || seq !== U._renderSeq) return;
      if (refused) await U.modal.ask('Tag settings changed', refused.message, [{ label: 'OK', value: true, primary: true }], true);
      if (seq === U._renderSeq) U.refresh();
    });
  }
  function editField(def0, field, fn) {
    return editTag(def0.id, function (d) {
      var latest = d.fields.find(function (f) { return f.id === field.id; });
      if (!latest) tagSettingsChanged();
      return fn(latest);
    });
  }
  function editOption(def0, field, option, fn) {
    return editField(def0, field, function (f) {
      if (f.type !== 'options') tagSettingsChanged();
      var latest = (f.options || []).find(function (o) { return o.id === option.id; });
      if (!latest) tagSettingsChanged();
      return fn(latest, f);
    });
  }
  function editView(def0, view, fn) {
    return editTag(def0.id, function (d) {
      var latest = d.views.find(function (w) { return w.id === view.id; });
      if (!latest) tagSettingsChanged();
      return fn(latest, d);
    });
  }

  function editLabel(def0, input, initial, select, property) {
    var binding = U.outline.recoveryContext();
    input.addEventListener('change', async function () {
      var pending = input.value.trim();
      if (!pending || pending === initial) return;
      input.disabled = true;
      try {
        await U.outline.saveReviewedName(binding, initial, pending, async function () {
          var d = await U.tags.get(def0.id), chosen = d && !d.deleted && select(d);
          return chosen ? chosen[property] : null;
        }, function (check) {
          return U.tags.editDef(def0.id, function (d) {
            var chosen = select(d);
            check(chosen ? chosen[property] : null);
            chosen[property] = pending;
          });
        });
      } catch (e) {
        if (input.isConnected) await U.modal.ask('Could not save name', e && e.kind === 'format' ? e.message : 'The name was not changed.', [{ label: 'OK', value: true }], true);
      } finally { if (input.isConnected) U.refresh(); }
    });
  }

  function renderSettings(host, def0) {
    host.appendChild(panelHead('Tag settings', 'gear'));
    var name = el('input');
    name.className = 'nameinput';
    name.value = def0.name;
    name.setAttribute('aria-label', 'Tag name');
    name.dir = 'auto';
    editLabel(def0, name, def0.name, function (d) { return d; }, 'name');
    host.appendChild(name);

    var cols = el('div', null, 'colorrow');
    cols.appendChild(el('span', 'Color'));
    cols.appendChild(colorBtn(def0.color, function (c) {
      editTag(def0.id, function (d) {
        if (d.color === c) return false;
        if (d.color !== def0.color) tagSettingsChanged();
        d.color = c;
      });
    }));
    host.appendChild(cols);

    var tk = el('label', null, 'taskrow');
    tk.appendChild(el('span', 'Task'));
    var tkc = el('input');
    tkc.type = 'checkbox';
    tkc.checked = !!def0.task;
    tkc.setAttribute('aria-label', 'Task tag');
    tkc.addEventListener('change', function () { var checked = tkc.checked; editTag(def0.id, function (d) { d.task = checked; }); });
    tk.appendChild(tkc);
    host.appendChild(tk);

    var sec = el('div', null, 'sec2');
    sec.appendChild(el('h3', 'Content template'));
    host.appendChild(sec);
    if (def0.fields.length) {
      var tpl = el('div', null, 'tpl2');
      def0.fields.forEach(function (f) { tpl.appendChild(fieldRow(def0, f)); });
      host.appendChild(tpl);
    }

    var addf = el('button', '+ Add field', 'addline');
    addf.type = 'button';
    addf.addEventListener('click', function () {
      var id = U.tags.rid();
      editTag(def0.id, function (d) { d.fields.push({ id: id, name: 'Field ' + (d.fields.length + 1), type: 'text' }); });
    });
    host.appendChild(addf);

    U.tags.used(def0.id).then(function (n) {
      var u = el('div', 'Used ' + n + (n === 1 ? ' time' : ' times'), 'usedline');
      if (del.parentNode === host) host.insertBefore(u, del);   /* the panel may have been redrawn while this was loading */
    });
    var del = el('button', null, 'dangerbtn');
    del.type = 'button';
    del.appendChild(icon('trash'));
    del.appendChild(el('span', 'Delete tag'));
    del.addEventListener('click', async function () {
      if (await U.tags.confirmRemoval(def0.id)) U.go('home');
    });
    host.appendChild(del);
  }

  function fieldRow(def0, f) {
    var row = el('div', null, 'frow2');
    row.appendChild(icon(f.type, 'ic'));
    var nm = el('input');
    nm.className = 'fname';
    nm.value = f.name;
    nm.dir = 'auto';
    nm.setAttribute('aria-label', 'Field name');
    editLabel(def0, nm, f.name, function (d) { return fieldById(d, f.id); }, 'name');
    row.appendChild(nm);
    var ts = U.modal.fieldPicker('typesel', 'Field type', U.fields.TYPES, f.type, function (id) {
      editField(def0, f, function (latest) {
        if (latest.type === id) return false;
        if (latest.type !== f.type || JSON.stringify(latest.options) !== JSON.stringify(f.options)) tagSettingsChanged();
        latest.type = id;
        if (id === 'options') latest.options = latest.options || []; else delete latest.options;
      });
    }, { columns: true });
    row.appendChild(ts);
    var del = btn('trash', 'gbtn delb', 'Delete field');
    del.addEventListener('click', function () {
      editTag(def0.id, function (d) {
        var latest = fieldById(d, f.id);
        if (!latest) return false;
        if (JSON.stringify(latest) !== JSON.stringify(f)) tagSettingsChanged();
        d.fields = d.fields.filter(function (x) { return x.id !== f.id; });
      });
    });
    row.appendChild(del);
    var wrap = el('div', null, 'fwrap');
    wrap.appendChild(row);
    if (f.type === 'options') {
      var oe = el('div', null, 'opted');
      (f.options || []).forEach(function (o) {
        var orow = el('div', null, 'orow');
        var olab = colorBtn(o.color, function (c) {
          editOption(def0, f, o, function (latest) {
            if (latest.color === c) return false;
            if (latest.color !== o.color) tagSettingsChanged();
            latest.color = c;
          });
        }, true);
        orow.appendChild(olab);
        var ol = el('input');
        ol.className = 'oname';
        ol.value = o.label;
        ol.dir = 'auto';
        ol.setAttribute('aria-label', 'Option name');
        editLabel(def0, ol, o.label, function (d) {
          var latest = fieldById(d, f.id);
          return latest && latest.type === 'options' && (latest.options || []).find(function (item) { return item.id === o.id; });
        }, 'label');
        orow.appendChild(ol);
        var od = btn('trash', 'gbtn delb', 'Delete option');
        od.addEventListener('click', function () {
          editOption(def0, f, o, function (latest, field) {
            if (JSON.stringify(latest) !== JSON.stringify(o)) tagSettingsChanged();
            field.options = field.options.filter(function (x) { return x.id !== latest.id; });
          });
        });
        orow.appendChild(od);
        oe.appendChild(orow);
      });
      var ao = el('button', '+ Add option', 'addline2');
      ao.type = 'button';
      ao.addEventListener('click', function () {
        var palette = ['#9aa0a6', '#5b8def', '#34a46c', '#d6455b', '#e0a526', '#a35bdc'];
        var id = U.tags.rid();
        editField(def0, f, function (latest) {
          if (latest.type !== 'options') tagSettingsChanged();
          var opts = latest.options || (latest.options = []);
          opts.push({ id: id, label: 'Option ' + (opts.length + 1), color: palette[opts.length % palette.length] });
        });
      });
      oe.appendChild(ao);
      wrap.appendChild(oe);
    }
    return wrap;
  }

  /* ============ Filter panel ============ */
  function renderFilter(host, def0, view) {
    var settings = model.viewSettings(def0, view);
    host.appendChild(panelHead('Filter and group', 'filter'));
    host.appendChild(el('h3', 'Filter', 'ph2'));
    if (view.filters.length) {
      var listBox = el('div', null, 'tpl2');
      settings.filters.forEach(function (entry) {
        var flt = entry.filter, idx = entry.index, f = entry.field;
        var row = el('div', null, 'frow2');
        row.appendChild(icon(f.type, 'ic'));
        var label = el('span', f.name, 'flname'); label.dir = 'auto'; row.appendChild(label);
        var value = el('span', entry.label + ' \u00b7 ', 'flval'); value.appendChild(el('bdi', entry.value)); row.appendChild(value);
        var x = btn('x', 'gbtn delb', 'Remove filter');
        x.addEventListener('click', function () {
          var key = JSON.stringify(flt);
          var before = view.filters.slice(0, idx).filter(function (f) { return JSON.stringify(f) === key; }).length;
          editView(def0, view, function (w) {
            var remaining = before;
            var index = w.filters.findIndex(function (f) { return JSON.stringify(f) === key && remaining-- === 0; });
            if (index < 0) return false;
            w.filters.splice(index, 1);
          });
        });
        row.appendChild(x);
        listBox.appendChild(row);
      });
      host.appendChild(listBox);
    }

    var add = el('button', '+ Add filter', 'addline');
    add.type = 'button';
    add.addEventListener('click', function () { host.appendChild(filterEditor(def0, view)); add.remove(); });
    host.appendChild(add);

    host.appendChild(el('h3', 'Group by', 'ph2'));
    var gb = el('div', null, 'tpl2');
    settings.groupables.forEach(function (f) {
      gb.appendChild(groupRow(def0, view, f.id, f.name, f.type));
    });
    gb.appendChild(groupRow(def0, view, null, 'None', null));
    host.appendChild(gb);
  }

  function groupRow(def0, view, fid, label, type) {
    var row = el('button', null, 'growb');
    row.type = 'button';
    if (type) row.appendChild(icon(type, 'ic'));
    var name = el('span', label, 'flname'); name.dir = 'auto'; row.appendChild(name);
    var cur = (view.groupBy || null) === fid;
    if (cur) row.appendChild(icon('check', 'gcheck'));
    row.addEventListener('click', function () {
      editView(def0, view, function (w, d) {
        var latest = fid && fieldById(d, fid), current = w.groupBy || null;
        if ((fid && (!latest || latest.type !== type)) || (current !== (view.groupBy || null) && current !== fid)) tagSettingsChanged();
        w.groupBy = fid;
      });
    });
    return row;
  }

  /* The editor that appears under "+ Add filter": field, then operator, then value.
     Choosing the value saves the filter. */
  function phOpt(t) { var o = el('option', t); o.value = ''; return o; }

  function filterEditor(def0, view) {
    var box = el('div', null, 'feditor');
    var fsel = el('select');
    fsel.setAttribute('aria-label', 'Filter field');
    fsel.appendChild(phOpt('Choose field'));
    var usable = def0.fields.filter(function (f) { return (U.fields.OPS[f.type] || []).length; });
    usable.forEach(function (f) { var o = el('option', f.name); o.dir = 'auto'; o.value = f.id; fsel.appendChild(o); });
    box.appendChild(fsel);
    fsel.addEventListener('change', function () {
      var f = fieldById(def0, fsel.value);
      if (!f) return;
      box.textContent = '';
      var label = el('span', f.name, 'flname'); label.dir = 'auto'; box.appendChild(label);
      var osel = el('select');
      osel.setAttribute('aria-label', 'Filter operator');
      (U.fields.OPS[f.type] || []).forEach(function (op) { var o = el('option', op.label); o.value = op.id; osel.appendChild(o); });
      box.appendChild(osel);
      var ctl;
      function nameValue(control) {
        control.setAttribute('aria-label', 'Filter value');
        return control;
      }
      function commit(value) {
        var filter = { field: f.id, op: osel.value, value: value };
        editView(def0, view, function (w, d) {
          var latest = fieldById(d, f.id);
          if (!latest || latest.type !== f.type || !(U.fields.OPS[latest.type] || []).some(function (o) { return o.id === filter.op; }) ||
              (latest.type === 'options' && !(latest.options || []).some(function (o) { return o.id === filter.value; }))) tagSettingsChanged();
          w.filters.push(filter);
        });
      }
      if (f.type === 'options') {
        ctl = el('select');
        ctl.appendChild(phOpt('Choose option'));
        (f.options || []).forEach(function (o) { var op = el('option', o.label); op.dir = 'auto'; op.value = o.id; ctl.appendChild(op); });
        ctl.addEventListener('change', function () { if (ctl.value) commit(ctl.value); });
      } else if (f.type === 'date') {
        function dateCtl() {
          var i = el('input');
          i.type = 'date';
          i.addEventListener('change', function () { if (i.value) commit(i.value); });
          return i;
        }
        function withinCtl() {
          var s = el('select');
          s.appendChild(phOpt('Choose range'));
          [['7', 'next 7 days'], ['30', 'next 30 days']].forEach(function (p) { var o = el('option', p[1]); o.value = p[0]; s.appendChild(o); });
          s.addEventListener('change', function () { if (s.value) commit(s.value); });
          return s;
        }
        ctl = osel.value === 'within' ? withinCtl() : dateCtl();
        osel.addEventListener('change', function () {
          var n = nameValue(osel.value === 'within' ? withinCtl() : dateCtl());
          ctl.replaceWith(n);
          ctl = n;
        });
      } else if (f.type === 'checkbox') {
        ctl = el('select');
        ctl.appendChild(phOpt('Choose value'));
        [['checked', 'checked'], ['unchecked', 'not checked']].forEach(function (p) { var o = el('option', p[1]); o.value = p[0]; ctl.appendChild(o); });
        ctl.addEventListener('change', function () { if (ctl.value) commit(ctl.value); });
      } else {
        ctl = el('input');
        ctl.type = f.type === 'number' ? 'number' : 'text';
        if (ctl.type === 'text') ctl.dir = 'auto';
        ctl.addEventListener('change', function () { if (ctl.value !== '') commit(ctl.value); });
      }
      box.appendChild(nameValue(ctl));
    });
    return box;
  }

  var VN = { list: 'List', calendar: 'Calendar', cards: 'Cards', tiles: 'Tiles' };
  /* ============ Add view ============ */
  async function addView(def0) {
    var answer = await U.modal.ask('Add view', 'What kind of view?',
      [{ label: 'List', value: 'list', primary: true }, { label: 'Calendar', value: 'calendar' }, { label: 'Cards', value: 'cards' }, { label: 'Tiles', value: 'tiles' }], null);
    if (!answer) return;
    var w = { id: U.tags.rid(), type: answer, name: VN[answer], range: 'agenda', groupBy: null, filters: [] };
    st.viewId = w.id;
    if (st.panel === 'filter') st.panel = null;
    editTag(def0.id, function (d) { d.views.push(w); });
  }

  function bindViewOrder(tabs, def0) {
    if (def0.views.length < 2) return;
    var order = def0.views.map(function (v) { return v.id; }), drag, saving = false, ignoreClick = false;
    var seq = U._renderSeq;
    function reorder(from, to) {
      if (from === to || from < 0 || to < 0 || to >= order.length || saving) return;
      var id = order[from];
      saving = true;
      editTag(def0.id, function (d) {
        /* Reorder the latest objects instead of replacing filters/grouping from this screen. */
        if (d.views.length !== order.length || d.views.some(function (v, i) { return v.id !== order[i]; })) tagSettingsChanged();
        d.views.splice(to, 0, d.views.splice(from, 1)[0]);
      }).then(function () {
        if (seq !== U._renderSeq && U.current === 't/' + def0.id) {
          var watch = new MutationObserver(function () {
            var t = document.querySelector('.vtabs [data-view-id="' + CSS.escape(id) + '"] > .vtab');
            if (t && U.current === 't/' + def0.id) { watch.disconnect(); t.focus({ preventScroll: true }); }
          });
          watch.observe(document.getElementById('view'), { childList: true, subtree: true });
          setTimeout(function () { watch.disconnect(); }, 1700);
        }
      }).finally(function () { saving = false; });
    }
    function rowOf(target) { return target && target.closest && target.closest('[data-view-id]'); }
    function clear() {
      if (!drag) return;
      drag.row.classList.remove('view-dragging');
      if (drag.over) drag.over.classList.remove('view-drop-left', 'view-drop-right');
      drag = null;
    }
    tabs.addEventListener('keydown', function (e) {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !e.target.matches('.vtab')) return;
      var row = rowOf(e.target);
      if (!row) return;
      var at = order.indexOf(row.dataset.viewId);
      e.preventDefault(); reorder(at, at + (e.key === 'ArrowLeft' ? -1 : 1));
    });
    tabs.addEventListener('pointerdown', function (e) {
      ignoreClick = false;
      var row = rowOf(e.target);
      if (e.button !== 0 || !e.isPrimary || !row || !e.target.closest('.vtab') || saving) return;
      drag = { pointer: e.pointerId, row: row, x:e.clientX, y:e.clientY, over:null, active:false };
    });
    tabs.addEventListener('pointermove', function (e) {
      if (!drag || drag.pointer !== e.pointerId) return;
      if (!drag.active) {
        if (!e.buttons && e.pointerType === 'mouse') { clear(); return; }
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
        tabs.setPointerCapture(e.pointerId); drag.active = true; drag.row.classList.add('view-dragging');
      }
      var over = rowOf(document.elementFromPoint(e.clientX, e.clientY));
      if (!over || over === drag.row || !tabs.contains(over)) over = null;
      if (drag.over && drag.over !== over) drag.over.classList.remove('view-drop-left', 'view-drop-right');
      drag.over = over;
      if (over) over.classList.add(order.indexOf(over.dataset.viewId) < order.indexOf(drag.row.dataset.viewId) ? 'view-drop-left' : 'view-drop-right');
    });
    tabs.addEventListener('pointerup', function (e) {
      if (!drag || drag.pointer !== e.pointerId) return;
      if (drag.active) {
        ignoreClick = true;
        if (drag.over) reorder(order.indexOf(drag.row.dataset.viewId), order.indexOf(drag.over.dataset.viewId));
      }
      clear();
    });
    tabs.addEventListener('pointercancel', clear);
    tabs.addEventListener('lostpointercapture', function (e) { if (e.target === tabs) clear(); });
    tabs.addEventListener('click', function (e) {
      if (ignoreClick && e.detail) { e.preventDefault(); e.stopPropagation(); ignoreClick = false; }
    }, true);
  }

  /* ============ The screen ============ */
  async function render(box, ctx) {
    var def0 = await U.tags.get(ctx.id);
    if (!def0) {
      box.appendChild(el('p', 'This tag does not exist.', 'gate'));
      return;
    }
    if (st.tagId !== def0.id) { st = { tagId: def0.id, viewId: null, panel: st.panel, collapsed: {}, cal: {}, expanded: {} }; }
    var view = null;
    def0.views.forEach(function (w) { if (w.id === st.viewId) view = w; });
    if (!view) view = def0.views[0];
    if (!view) {
      var fallback = { id: U.tags.rid(), type: 'list', name: 'List', range: 'agenda', groupBy: null, filters: [] };
      def0 = await U.tags.editDef(def0.id, function (d) { if (d.views.length) return false; d.views.push(fallback); });
      view = def0.views[0];
    }
    st.viewId = view.id;

    var split = el('div', null, 'tsplit');
    var left = el('div', null, 'tleft');

    /* Title row */
    var tr = el('div', null, 'ttitle');
    var hash = el('span', null, 'thash');
    hash.appendChild(U.fields.tagMark(def0.color));
    hash.appendChild(icon('hash', 'thashico'));
    tr.appendChild(hash);
    var tt = el('div', null, 'ttext');
    var tn = el('div', def0.name, 'tname'); tn.dir = 'auto'; tt.appendChild(tn);
    tt.appendChild(el('div', 'Tag definition', 'tsub'));
    tr.appendChild(tt);
    var cr = el('button', null, 'crnew');
    cr.type = 'button';
    cr.appendChild(icon('plus'));
    cr.appendChild(el('span', 'Create new'));
    cr.addEventListener('click', function () { promptNewItem(def0); });
    tr.appendChild(cr);
    left.appendChild(tr);

    /* Tabs row */
    var tabs = el('div', null, 'vtabs');
    def0.views.forEach(function (w) {
      var t = el('button', null, 'vtab' + (w.id === view.id ? ' sel' : ''));
      t.type = 'button';
      t.setAttribute('aria-label', w.name);
      var tw = el('div', null, 'vtabwrap' + (w.id === view.id ? ' sel' : ''));
      tw.dataset.viewId = w.id;
      t.setAttribute('aria-pressed', String(w.id === view.id));
      if (def0.views.length > 1) t.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
      tw.appendChild(t);
      t.appendChild(icon({ calendar: 'date', cards: 'cards', tiles: 'tiles' }[w.type] || 'list'));
      var vl = el('span', w.name, 'lbl'); vl.dir = 'auto'; t.appendChild(vl);
      t.addEventListener('click', function () {
        if (st.viewId !== w.id && st.panel === 'filter') st.panel = null;
        st.viewId = w.id; U.refresh();
      });
      if (w.id === view.id && def0.views.length > 1) {
        t.classList.add('hasx');
        var xv = el('button', '\u00d7', 'vx');
        xv.type = 'button';
        xv.title = 'Delete view';
        xv.setAttribute('aria-label', 'Delete view');
        xv.addEventListener('click', async function () {
          var seq = U._renderSeq, account = U.data.replaceSession(), detail = document.createDocumentFragment();
          detail.append(document.createTextNode('Delete the view '), el('bdi', w.name), document.createTextNode('? Items are not deleted.'));
          var ans = await U.modal.ask('Delete view', detail,
            [{ label: 'Cancel', value: 'cancel', primary: true }, { label: 'Delete view', value: 'del' }], 'cancel');
          if (ans !== 'del' || seq !== U._renderSeq || !account()) return;
          editView(def0, w, function (latest, d) {
            if (d.views.length <= 1 || JSON.stringify(latest) !== JSON.stringify(w)) tagSettingsChanged();
            d.views = d.views.filter(function (x) { return x.id !== w.id; });
          });
        });
        tw.appendChild(xv);
      }
      tabs.appendChild(tw);
    });
    bindViewOrder(tabs, def0);
    var av = el('button', null, 'vtab add');
    av.type = 'button';
    av.setAttribute('aria-label', 'Add view');
    av.appendChild(icon('plus'));
    av.appendChild(el('span', 'Add view', 'lbl keep'));
    av.addEventListener('click', function () { addView(def0); });
    tabs.appendChild(av);
    var sp = el('span', null, 'tabspace');
    tabs.appendChild(sp);
    var filtering = model.hasViewSettings(def0, view);
    var fb = btn('filter', 'gbtn tgico' + (filtering ? ' filter-active' : ''), 'Filter and group');
    fb.title = filtering ? 'Filter and group (active)' : 'Filter and group';
    fb.setAttribute('aria-expanded', String(st.panel === 'filter'));
    fb.addEventListener('click', function () { st.panel = st.panel === 'filter' ? null : 'filter'; U.refresh(); });
    tabs.appendChild(fb);
    var db = btn('dots', 'gbtn tgico' + (st.panel === 'settings' ? ' on' : ''), 'Tag settings');
    db.addEventListener('click', function () { st.panel = st.panel === 'settings' ? null : 'settings'; U.refresh(); });
    tabs.appendChild(db);
    left.appendChild(tabs);

    /* Items */
    var filtered = await model.readItems(def0, view);

    var body = el('div', null, 'tbody');
    if (view.type === 'calendar') renderCalendar(body, def0, view, filtered);
    else if (view.type === 'cards' || view.type === 'tiles') renderCards(body, def0, view, filtered, view.type === 'tiles');
    else renderList(body, def0, view, model.list(def0, view, filtered));
    left.appendChild(body);
    split.appendChild(left);

    if (st.panel) {
      var right = el('div', null, 'tright');
      var pw = +localStorage.getItem('ultima.panelw') || 320;
      split.style.setProperty('--pw', Math.max(260, Math.min(640, pw)) + 'px');
      var rz = el('div', null, 'rsz');
      rz.setAttribute('role', 'separator');
      rz.setAttribute('aria-label', 'Resize panel');
      rz.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        rz.setPointerCapture(e.pointerId);
        var x0 = e.clientX, w0 = right.getBoundingClientRect().width;
        function mv(ev) {
          var w = Math.max(260, Math.min(640, w0 + (x0 - ev.clientX)));
          split.style.setProperty('--pw', w + 'px');
        }
        function up() {
          rz.removeEventListener('pointermove', mv);
          rz.removeEventListener('pointerup', up);
          rz.removeEventListener('pointercancel', up);
          try { localStorage.setItem('ultima.panelw', String(Math.round(right.getBoundingClientRect().width))); } catch (er) { /* storage blocked */ }
        }
        rz.addEventListener('pointermove', mv);
        rz.addEventListener('pointerup', up);
        rz.addEventListener('pointercancel', up);
      });
      right.appendChild(rz);
      if (st.panel === 'settings') renderSettings(right, def0);
      else renderFilter(right, def0, view);
      split.appendChild(right);
    }
    box.appendChild(split);
  }

  U.tagpage = { render: render };
})();
