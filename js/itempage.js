/* Ultima item page: the screen a bullet opens (#/p/<id>).
   A page is a tree node. Top: the title with a small round back button on its right, then the tags
   as chips. Then every field of its tags (filled or empty, all editable) and the fields typed on its line.
   Under ITEMS: the lines inside the page, the same outline as Home (outline.js).
   Field editors by type: text, number, url (clickable), date, options, checkbox, link to a page.
   "Attach file" has no editor here: it stays out of the field list on purpose. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  function icon(n, cls) { return U.fields.svg(n, cls); }
  function setColor(node, color) {
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--c', c);
    node.style.setProperty('--cb', c + '22');
    node.style.setProperty('--tintc', c);
  }

  /* One editor. onSet(value) saves it; redraw = call after a change that changes how the page looks. */
  function editor(f, value, nodeId, onSet, redraw, ctx) {
    var ctl, v = value;
    if (f.type === 'options') {
      ctl = el('select', null, 'vctl');
      var ph = el('option', 'Not set');
      ph.value = '';
      ctl.appendChild(ph);
      (f.options || []).forEach(function (o) { var op = el('option', o.label); op.value = o.id; ctl.appendChild(op); });
      ctl.value = v || '';
      ctl.addEventListener('change', function () { Promise.resolve(onSet(ctl.value || null)).then(redraw); });
      return ctl;
    }
    if (f.type === 'checkbox') {
      ctl = el('input', null, 'vctl vcheck');
      ctl.type = 'checkbox';
      ctl.checked = !!v;
      ctl.addEventListener('change', function () {
        var p = Promise.resolve(onSet(ctl.checked));
        if (ctx && ctx.hasDate) p.then(redraw);               /* a done page loses its overdue color at once */
      });
      return ctl;
    }
    if (f.type === 'date') {
      var vals0 = (ctx && ctx.vals) || {}, F = U.fields;
      var stt = { d: F.dpart(v), t: F.tpart(v), rem: vals0[F.remKey(f)] === 'at', rep: vals0[F.repKey(f)] || '' };
      var btn = el('button', null, 'vctl vdate');
      btn.type = 'button';
      btn.setAttribute('aria-label', f.name || 'Date');
      var chain = Promise.resolve();
      function paint() {
        btn.textContent = '';
        var nxt = stt.rep && stt.d ? F.nextDay(stt.d, stt.rep) : stt.d;
        var sh = ctx && stt.rem && !stt.rep ? F.dateState(nxt, ctx.done) : '';
        btn.className = 'vctl vdate' + (sh ? ' d-' + sh : '');
        btn.appendChild(el('span', stt.d ? F.dateTimeText(stt.d + (stt.t ? 'T' + stt.t : '')) : 'Empty', stt.d ? 'vtxt' : 'vtxt dim'));
        var ic = el('span', null, 'vicons');
        [['clock', !!stt.t], ['bell', stt.rem], ['repeat', !!stt.rep]].forEach(function (x) {
          if (stt.d) ic.appendChild(F.svg(x[0], 'vi' + (x[1] ? ' on' : '')));
        });
        btn.appendChild(ic);
      }
      paint();
      var dirty = false;
      btn.addEventListener('click', function () {
        if (U.datepick.isOpen()) { U.datepick.close(); return; }
        U.datepick.open(btn, stt, function (n) {
          stt = n; dirty = true; paint();
          chain = chain.then(function () {
            var out = onSet(stt.d ? stt.d + (stt.t ? 'T' + stt.t : '') : null);
            if (ctx && ctx.set) {
              return Promise.resolve(out).then(function () { return ctx.set(F.remKey(f), stt.d && stt.rem ? 'at' : null); })
                .then(function () { return ctx.set(F.repKey(f), stt.d && stt.rep ? stt.rep : null); });
            }
            return out;
          });
        }, function () { if (dirty) chain.then(redraw).then(function () { if (U.alerts) U.alerts.refresh(); }); });
      });
      return btn;
    }
    if (f.type === 'number') {
      ctl = el('input', null, 'vctl');
      ctl.type = 'number';
      ctl.placeholder = 'Empty';
      ctl.value = v == null ? '' : String(v);
      ctl.addEventListener('change', function () { onSet(ctl.value === '' ? null : +ctl.value); });
      return ctl;
    }
    if (f.type === 'url') {
      var wrap = el('div', null, 'vctl vurl');
      var showLink = function () {
        wrap.textContent = '';
        if (v) {
          wrap.appendChild(U.fields.link(v));
          var pb = el('button', null, 'gbtn pen');
          pb.type = 'button';
          pb.setAttribute('aria-label', 'Edit link');
          pb.appendChild(icon('pencil'));
          pb.addEventListener('click', showInput);
          wrap.appendChild(pb);
        } else showInput(true);
      };
      var showInput = function (quiet) {
        wrap.textContent = '';
        var i = el('input', null, 'vin');
        i.type = 'text';
        i.placeholder = 'Add link';
        i.value = v || '';
        i.setAttribute('aria-label', f.name || 'Link');
        wrap.appendChild(i);
        if (quiet !== true) i.focus();
        i.addEventListener('change', function () { v = i.value.trim(); onSet(v); });
        i.addEventListener('blur', function () { v = i.value.trim(); if (v) showLink(); });
        i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
      };
      showLink();
      return wrap;
    }
    if (f.type === 'node') {
      ctl = el('button', null, 'vctl nodelink');
      ctl.type = 'button';
      ctl.appendChild(icon('node', 'ic'));
      ctl.appendChild(el('span', v ? '' : 'Choose page', 'nlt'));
      if (v) {
        U.tree.load().then(function (t) {
          var n = t.get(v);
          ctl.querySelector('.nlt').textContent = n && !n.deleted ? n.title || 'Untitled' : 'Missing page';
        });
      }
      ctl.addEventListener('click', async function () {
        if (v) { U.go('p/' + v); return; }
        var t = await U.tree.load();
        var pick = await U.outline.pickPage(t, nodeId);
        if (pick) { Promise.resolve(onSet(pick)).then(redraw); }
      });
      var nw = el('span', null, 'nlwrap');
      nw.appendChild(ctl);
      if (v) {
        var nx = el('button', null, 'gbtn delb nlx');
        nx.type = 'button';
        nx.setAttribute('aria-label', 'Remove link');
        nx.appendChild(icon('x'));
        nx.addEventListener('click', function () { Promise.resolve(onSet('')).then(redraw); });
        nw.appendChild(nx);
      }
      return nw;
    }
    if (f.type === 'file') return null;
    /* Text: a box that grows with its content, every line visible, no cropping (same as the outline's text fields). */
    ctl = el('textarea', null, 'vctl vtxtarea');
    ctl.rows = 1;
    ctl.placeholder = 'Add text';
    ctl.value = v == null ? '' : v;
    ctl.setAttribute('aria-label', f.name || 'Text');
    var growT = function () { ctl.style.height = 'auto'; ctl.style.height = ctl.scrollHeight + 'px'; };
    ctl.addEventListener('input', growT);
    ctl.addEventListener('change', function () { onSet(ctl.value); });
    setTimeout(growT, 0);
    return ctl;
  }

  function frow(f, ctl, extra) {
    var row = el('div', null, 'pfrow');
    var nm = el('span', null, 'pfname');
    nm.appendChild(icon(f.type, 'ic'));
    nm.appendChild(el('span', f.name || 'Field'));
    row.appendChild(nm);
    var val = el('span', null, 'pfval');
    val.appendChild(ctl);
    row.appendChild(val);
    if (extra) row.appendChild(extra);
    return row;
  }

  async function render(box, ctx) {
    var tree = await U.tree.load();
    var node = tree.get(ctx.id);
    if (!node || node.deleted) {
      box.appendChild(el('p', 'This page does not exist.', 'gate'));
      return;
    }
    var data = await U.tags.dataOf(node.id);
    var defs = [];
    for (var i = 0; i < data.tags.length; i++) {
      var d0 = await U.tags.get(data.tags[i]);
      if (d0) defs.push(d0);
    }
    var redraw = function () { U.refresh(); };
    /* Title band with the soft tint of the first tag (gray with no tag) */
    var band = el('div', null, 'tintband');
    setColor(band, defs.length ? defs[0].color : '#9aa0a6');
    var tin = el('div', null, 'tintin');
    var trow = el('div', null, 'ititlerow');
    var title = el('textarea', null, 'ptitle');
    title.rows = 1;
    title.value = node.title;
    title.placeholder = 'Untitled';
    title.setAttribute('aria-label', 'Page title');
    var grow = el('div', null, 'agrow titlegrow');
    grow.setAttribute('data-v', node.title + ' ');
    if (defs.some(function (d) { return d.task; })) {
      /* a Task page: the checkbox sits in front of the title */
      var cbx = el('button', null, 'cbx' + (node.cb === 2 ? ' on' : ''));
      cbx.type = 'button';
      cbx.setAttribute('role', 'checkbox');
      cbx.setAttribute('aria-checked', node.cb === 2 ? 'true' : 'false');
      cbx.setAttribute('aria-label', 'Done');
      cbx.appendChild(icon('check'));
      cbx.addEventListener('click', function () {
        node.cb = node.cb === 2 ? 1 : 2;
        U.tree.patch(node.id, { cb: node.cb }).then(function () { if (U.alerts) U.alerts.refresh(); redraw(); });
      });
      trow.appendChild(cbx);
    }
    title.addEventListener('input', function () { grow.setAttribute('data-v', title.value + ' '); });
    title.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
    title.addEventListener('change', function () {
      var v = title.value.replace(/\n/g, ' ').trim();
      if (v !== node.title) U.tree.patch(node.id, { title: v });
    });
    grow.appendChild(title);
    trow.appendChild(grow);
    if (node.a || (U.record && U.record.recording() === node.id)) {
      /* the page's own voice record: in the title row, next to the title */
      var timer = null;
      var rec = U.outline.recRow({
        save: function () { return U.tree.patch(node.id, { a: node.a, plain: node.plain }); },
        draw: function () { if (!timer) timer = setTimeout(function () { timer = null; redraw(); }, 250); },
        removeLine: function () { del.click(); }   /* "whole line" on a page = the page's own delete flow */
      }, node);
      rec.classList.add('phrec');
      trow.appendChild(rec);
    }
    var back = el('button', null, 'backbtn');
    back.type = 'button';
    back.title = 'Back';
    back.setAttribute('aria-label', 'Back');
    back.appendChild(icon('chevl'));
    back.addEventListener('click', function () {
      if (history.length > 1) history.back(); else U.go(node.parent ? 'p/' + node.parent : 'home');
    });
    trow.appendChild(back);
    var del = el('button', null, 'backbtn delpage');
    del.type = 'button';
    del.title = 'Delete page';
    del.setAttribute('aria-label', 'Delete page');
    del.appendChild(icon('trash'));
    del.addEventListener('click', async function () {
      var n = await U.tree.count(node.id);
      var answer = await U.modal.ask('Delete page',
        n > 1 ? 'This page and ' + (n - 1) + ' under it will be deleted.' : 'This page will be deleted.',
        [{ label: 'Cancel', value: 'cancel', primary: true }, { label: 'Delete', value: 'del' }], 'cancel');
      if (answer !== 'del') return;
      await U.tree.remove(node.id);          /* soft delete: everything stays stored in the Recycle Bin */
      U.go(node.parent ? 'p/' + node.parent : 'home');
    });
    trow.appendChild(del);
    tin.appendChild(trow);
    var fwrap = el('div', null, 'fsec');
    tin.appendChild(fwrap);

    /* Tag chips */
    var chips = el('div', null, 'pchiprow');
    defs.forEach(function (d) {
      var c = el('span', null, 'chip');
      setColor(c, d.color);
      var x = el('button', '\u00d7', 'cx');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove tag from item');
      x.addEventListener('click', function (e) { e.stopPropagation(); U.tags.untag(node.id, d.id).then(redraw); });
      c.appendChild(el('span', 'Remove tag from item', 'tip')); c.appendChild(x);
      var nm = el('button', '# ' + d.name, 'cname');
      nm.type = 'button';
      nm.addEventListener('click', function (e) { e.stopPropagation(); U.go('t/' + d.id); });
      c.appendChild(nm);
      c.addEventListener('click', function () { c.classList.toggle('open'); });
      chips.appendChild(c);
    });
    var allTags = await U.tags.list();
    var missing = allTags.filter(function (d) { return data.tags.indexOf(d.id) < 0; });
    if (missing.length) {
      var at = el('button', null, 'addtag');
      at.type = 'button';
      at.setAttribute('aria-label', 'Add tag');
      at.appendChild(icon('plus'));
      at.appendChild(el('span', 'Tag'));
      at.addEventListener('click', function () {
        var body = el('div');
        missing.forEach(function (d) {
          var b = el('button', null, 'ubtn tagpick');
          b.type = 'button';
          b.appendChild(U.fields.dot(d.color, 'dotsvg'));
          b.appendChild(el('span', d.name));
          b.addEventListener('click', function () { U.modal.close(); U.tags.tag(node.id, d.id).then(redraw); });
          body.appendChild(b);
        });
        U.modal.open('Add tag', body);
      });
      chips.appendChild(at);
    }
    tin.appendChild(chips);
    band.appendChild(tin);
    box.appendChild(band);

    var wrap = el('div', null, 'ipbody');
    var fields = el('div', null, 'fields');

    /* Every field of every tag: filled or empty */
    defs.forEach(function (d) {
      var vals = data.values[d.id] || {};
      var cx = { done: U.fields.isDone(d, vals, node), hasDate: d.fields.some(function (g) { return g.type === 'date'; }), vals: vals, set: function (k, val) { return U.tags.setValue(node.id, d.id, k, val); } };
      d.fields.forEach(function (f) {
        var ctl = editor(f, vals[f.id], node.id, function (val) { return U.tags.setValue(node.id, d.id, f.id, val); }, redraw, cx);
        if (ctl) fields.appendChild(frow(f, ctl));
      });
    });
    /* Fields typed on the line itself */
    (node.fl || []).forEach(function (f) {
      var ctl;
      if (f.type === 'text') {
        /* Line Text fields hold multiple lines: a growing box like the outline's, never a single-line input
           (an <input> cannot keep line breaks; editing there would silently drop them). */
        ctl = el('textarea', null, 'vctl vtxtarea');
        ctl.rows = 1;
        ctl.value = f.value == null ? '' : f.value;
        ctl.placeholder = 'Add text';
        ctl.setAttribute('aria-label', f.name || 'Text');
        var grow2 = function () { ctl.style.height = 'auto'; ctl.style.height = ctl.scrollHeight + 'px'; };
        ctl.addEventListener('input', grow2);
        ctl.addEventListener('change', function () { f.value = ctl.value; U.tree.patch(node.id, { fl: node.fl }); });
        setTimeout(grow2, 0);
      } else {
        ctl = editor({ type: f.type, name: f.name }, f.value, node.id, function (val) {
          f.value = val == null ? '' : val;
          return U.tree.patch(node.id, { fl: node.fl });
        }, redraw);
      }
      var rm = el('button', null, 'gbtn delb');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Remove field');
      rm.appendChild(icon('x'));
      rm.addEventListener('click', async function () {
        var c = await U.outline.askRemove();
        if (c === 'cancel') return;
        if (c === 'line') { del.click(); return; }   /* "whole line" on a page = the page's own delete flow */
        node.fl = node.fl.filter(function (y) { return y.id !== f.id; });
        if (!node.fl.length) node.plain = false;   /* last field gone: the dot opens the line's page again */
        U.tree.patch(node.id, { fl: node.fl, plain: node.plain }).then(redraw);
      });
      fields.appendChild(frow(f, ctl, rm));
    });
    if (fields.firstChild) {
      /* Fields hide behind a small handle under the title: tap or drag down opens them like a shade, a tap outside closes. */
      var open = U.page._open === node.id;
      var handle = el('button', null, 'fhandle');
      handle.type = 'button';
      handle.setAttribute('aria-label', 'Fields');
      handle.setAttribute('aria-expanded', open ? 'true' : 'false');
      handle.appendChild(el('span', null, 'fpill'));
      var shade = el('div', null, 'fshade' + (open ? ' open' : ''));
      var sin = el('div', null, 'fsin');
      sin.appendChild(fields);
      var grip = el('button', null, 'fhandle fup');
      grip.type = 'button';
      grip.setAttribute('aria-label', 'Close fields');
      grip.appendChild(el('span', null, 'fpill'));
      sin.appendChild(grip);
      shade.appendChild(sin);
      /* the fields are a normal section of the page: opening pushes everything below it down, and it can stay open */
      var setOpen = function (v) {
        open = v;
        U.page._open = v ? node.id : null;
        shade.classList.toggle('open', v);
        handle.setAttribute('aria-expanded', v ? 'true' : 'false');
        /* Text fields grow to fit their text; while the shade was closed their height measured 0, so re-fit them once it is open. */
        if (v) [100, 260].forEach(function (ms) {
          setTimeout(function () {
            shade.querySelectorAll('textarea.vtxtarea').forEach(function (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
          }, ms);
        });
      };
      var y0 = null, dragged = false;
      handle.addEventListener('pointerdown', function (e) { y0 = e.clientY; dragged = false; });
      handle.addEventListener('pointermove', function (e) {
        if (y0 == null) return;
        if (e.clientY - y0 > 14 && !open) { dragged = true; setOpen(true); }
      });
      handle.addEventListener('pointerup', function () { y0 = null; });
      handle.addEventListener('pointercancel', function () { y0 = null; });
      handle.addEventListener('click', function () { if (dragged) { dragged = false; return; } setOpen(!open); });
      var yu = null;
      grip.addEventListener('pointerdown', function (e) { yu = e.clientY; });
      grip.addEventListener('pointermove', function (e) { if (yu != null && yu - e.clientY > 14) { yu = null; setOpen(false); } });
      grip.addEventListener('pointerup', function () { yu = null; });
      grip.addEventListener('click', function () { setOpen(false); });
      fwrap.appendChild(handle);
      fwrap.appendChild(shade);
      fwrap.classList.add('has');
    }

    wrap.appendChild(el('div', 'Sub Pages', 'plabel'));
    var olbox = el('div', null, 'pitems');
    wrap.appendChild(olbox);
    box.appendChild(wrap);
    await U.outline.mount(olbox, node.id);
  }

  U.page = { render: render, editor: editor };
})();
