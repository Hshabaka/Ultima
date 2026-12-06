/* Ultima item page (supertags, part D): the screen a bullet dot opens (#/p/<id>).
   A page is a tree node. This screen edits its title, shows the tags it carries with their
   field values (editable, saved through U.tags so the sync rules apply), lists its children,
   and can delete the page (with its children) after a confirm.
   Field editors by type: text/url/number/date inputs, an options select, a checkbox,
   a page picker for "Link to node". "Attach file" is listed in the builder but has no editor
   yet: real files need a sync-engine change (the engine only moves .json), so it is left out
   on purpose instead of pretending to work. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  function icon(n, cls) { return U.fields.svg(n, cls); }

  /* Editor for one field value. Saves on change. */
  function valueEditor(nodeId, tagId, f, value) {
    var ctl;
    if (f.type === 'options') {
      ctl = el('select');
      var ph = el('option', 'Not set');
      ph.value = '';
      ctl.appendChild(ph);
      (f.options || []).forEach(function (o) {
        var op = el('option', o.label);
        op.value = o.id;
        ctl.appendChild(op);
      });
      ctl.value = value || '';
      ctl.addEventListener('change', function () {
        U.tags.setValue(nodeId, tagId, f.id, ctl.value || null).then(function () { U.refresh(); });
      });
    } else if (f.type === 'checkbox') {
      ctl = el('input');
      ctl.type = 'checkbox';
      ctl.checked = !!value;
      ctl.addEventListener('change', function () {
        U.tags.setValue(nodeId, tagId, f.id, ctl.checked).then(function () { U.refresh(); });
      });
    } else if (f.type === 'date') {
      ctl = el('input');
      ctl.type = 'date';
      ctl.value = value || '';
      ctl.addEventListener('change', function () {
        U.tags.setValue(nodeId, tagId, f.id, ctl.value || null).then(function () { U.refresh(); });
      });
    } else if (f.type === 'number') {
      ctl = el('input');
      ctl.type = 'number';
      ctl.value = value == null ? '' : String(value);
      ctl.addEventListener('change', function () {
        var v = ctl.value === '' ? null : +ctl.value;
        U.tags.setValue(nodeId, tagId, f.id, v).then(function () { U.refresh(); });
      });
    } else if (f.type === 'node') {
      ctl = el('button', null, 'nodelink');
      ctl.type = 'button';
      ctl.appendChild(icon('node', 'ic'));
      ctl.appendChild(el('span', value ? '' : 'Choose page', 'nlt'));
      if (value) {
        U.tree.load().then(function (t) {
          var n = t.get(value);
          ctl.querySelector('.nlt').textContent = n ? n.title || 'Untitled' : 'Missing page';
        });
      }
      ctl.addEventListener('click', async function () {
        if (value) { U.go('p/' + value); return; }
        var t = await U.tree.load();
        var all = [];
        (function walk(parent) {
          t.children(parent).forEach(function (n) {
            if (n.id !== nodeId) { all.push(n); walk(n.id); }
          });
        })(null);
        var body = el('div');
        if (!all.length) body.appendChild(el('p', 'No other pages yet.', 'ptext'));
        all.forEach(function (n) {
          var b = el('button', n.title || 'Untitled', 'ubtn');
          b.type = 'button';
          b.addEventListener('click', function () {
            U.modal.close();
            U.tags.setValue(nodeId, tagId, f.id, n.id).then(function () { U.refresh(); });
          });
          body.appendChild(b);
        });
        U.modal.open('Link to page', body);
      });
    } else if (f.type === 'file') {
      return null; /* no editor yet: the sync engine only moves .json files */
    } else {
      ctl = el('input');
      ctl.type = 'text';
      ctl.value = value || '';
      ctl.addEventListener('change', function () {
        U.tags.setValue(nodeId, tagId, f.id, ctl.value).then(function () { U.refresh(); });
      });
    }
    if (ctl) ctl.classList.add('vctl');
    return ctl;
  }

  async function render(box, ctx) {
    var tree = await U.tree.load();
    var node = tree.get(ctx.id);
    if (!node || node.deleted) {
      box.appendChild(el('p', 'This page does not exist.', 'gate'));
      return;
    }

    /* Back + delete row */
    var top = el('div', null, 'ptop');
    var back = el('button', null, 'gbtn pback');
    back.type = 'button';
    back.appendChild(icon('chevl'));
    back.appendChild(el('span', 'Back'));
    back.addEventListener('click', function () { history.back(); });
    top.appendChild(back);
    var del = el('button', null, 'gbtn pdel');
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete page');
    del.appendChild(icon('trash'));
    del.addEventListener('click', async function () {
      var n = await U.tree.count(node.id);
      var answer = await U.modal.ask('Delete page',
        n > 1 ? 'This page and ' + (n - 1) + ' under it will be deleted.' : 'This page will be deleted.',
        [{ label: 'Cancel', value: 'cancel', primary: true }, { label: 'Delete', value: 'del' }], 'cancel');
      if (answer !== 'del') return;
      await U.tree.remove(node.id);
      await U.data.remove(U.tags.TDIR + node.id + '.json');
      U.go('home');
    });
    top.appendChild(del);
    box.appendChild(top);

    /* Title */
    var title = el('input');
    title.className = 'ptitle';
    title.value = node.title;
    title.placeholder = 'Untitled';
    title.setAttribute('aria-label', 'Page title');
    title.addEventListener('change', function () {
      var v = title.value.trim();
      if (v !== node.title) U.tree.update(node.id, { title: v }).then(function () { U.refresh(); });
    });
    box.appendChild(title);

    /* Tags and their fields */
    var data = await U.tags.dataOf(node.id);
    var tagBox = el('div', null, 'ptags');
    for (var i = 0; i < data.tags.length; i++) {
      var def0 = await U.tags.get(data.tags[i]);
      if (!def0) continue;
      var vals = data.values[def0.id] || {};
      var sec = el('div', null, 'ptagsec');
      var head = el('div', null, 'ptaghead');
      var dw = el('span', null, 'gdotw');
      dw.appendChild(U.fields.dot(def0.color, 'dotsvg'));
      head.appendChild(dw);
      head.appendChild(el('span', def0.name, 'ptagname'));
      var un = el('button', null, 'gbtn delb');
      un.type = 'button';
      un.setAttribute('aria-label', 'Remove tag');
      un.appendChild(icon('x'));
      (function (tid) {
        un.addEventListener('click', function () { U.tags.untag(node.id, tid).then(function () { U.refresh(); }); });
      })(def0.id);
      head.appendChild(un);
      sec.appendChild(head);
      def0.fields.forEach(function (f) {
        var ctl = valueEditor(node.id, def0.id, f, vals[f.id]);
        if (!ctl) return;
        var row = el('div', null, 'pvrow');
        row.appendChild(icon(f.type, 'ic'));
        row.appendChild(el('span', f.name, 'pvname'));
        row.appendChild(ctl);
        sec.appendChild(row);
      });
      tagBox.appendChild(sec);
    }
    box.appendChild(tagBox);

    /* Add tag */
    var allTags = await U.tags.list();
    var missing = allTags.filter(function (d) { return data.tags.indexOf(d.id) < 0; });
    if (missing.length) {
      var at = el('button', '+ Add tag', 'addline pindent');
      at.type = 'button';
      at.addEventListener('click', function () {
        var body = el('div');
        missing.forEach(function (d) {
          var b = el('button', null, 'ubtn tagpick');
          b.type = 'button';
          b.appendChild(U.fields.dot(d.color, 'dotsvg'));
          b.appendChild(el('span', d.name));
          b.addEventListener('click', function () {
            U.modal.close();
            U.tags.tag(node.id, d.id).then(function () { U.refresh(); });
          });
          body.appendChild(b);
        });
        U.modal.open('Add tag', body);
      });
      box.appendChild(at);
    }

    /* Children */
    var kids = tree.children(node.id);
    var ch = el('div', null, 'pchildren');
    ch.appendChild(el('h3', 'Items', 'ph2'));
    kids.forEach(function (k) {
      var row = el('button', null, 'krow');
      row.type = 'button';
      var kw = el('span', null, 'gdotw');
      kw.appendChild(U.fields.dot('#9aa0a6', 'dotsvg'));
      row.appendChild(kw);
      row.appendChild(el('span', k.title || 'Untitled', 'ititle'));
      row.addEventListener('click', function () { U.go('p/' + k.id); });
      ch.appendChild(row);
    });
    var ni = el('button', '+ New item', 'newitem pindent');
    ni.type = 'button';
    ni.addEventListener('click', function () {
      var inp = el('input');
      inp.type = 'text';
      inp.className = 'newitemin';
      inp.placeholder = 'Item name';
      ni.replaceWith(inp);
      inp.focus();
      var done = false;
      function commit() {
        if (done) return;
        done = true;
        var t = inp.value.trim();
        if (t) U.tree.create({ title: t, parent: node.id }).then(function () { U.refresh(); });
        else U.refresh();
      }
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { done = true; U.refresh(); }
      });
      inp.addEventListener('blur', commit);
    });
    ch.appendChild(ni);
    box.appendChild(ch);
  }

  U.page = { render: render };
})();
