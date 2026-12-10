/* Ultima Recycle Bin: a trash icon in Settings that opens the list. A deleted page stays stored, hidden, with everything that belongs to it
   (tags, fields, image, the pages under it). Restore brings it back whole. Delete here is the only permanent delete.
   The Delete tab has two panes: Pages (deleted pages, above) and Data (cloud files downloaded on this device; removing one
   frees space only - the line, the link and the cloud original stay). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  function norm(id) { return '/nodes/' + id + '.json'; }

  /* Bring a deleted page back with the pages that were deleted with it. */
  async function restore(id) {
    var t = await U.tree.load(), ids = t.group(id), root = t.get(id);
    if (!root) return;
    var up = root.parent && t.get(root.parent);
    var parent = up && !up.deleted ? root.parent : null;     /* its old place is gone or deleted too: it returns to Home */
    for (var i = 0; i < ids.length; i++) {
      var p = { deleted: false, dt: 0 };
      if (ids[i] === id) p.parent = parent;
      await U.tree.patch(ids[i], p);
    }
  }

  /* Delete for good: the pages, their tags and fields data, their images. */
  async function purge(id) {
    var t = await U.tree.load(), ids = t.group(id);
    for (var i = 0; i < ids.length; i++) {
      var n = t.get(ids[i]);
      await U.data.remove(U.tags.tpath(ids[i]));
      if (n && n.img) await U.data.remove('/media/' + n.img + '.json');
      if (n && n.a && !(await U.audio.remove(ids[i]))) throw new Error('audio not deleted');
      await U.data.remove(norm(ids[i]));
    }
  }

  U.bin = { purge: purge };

  var lastPane = 'pages';   /* remembered across the rebuild after a dialog */

  function fmtSize(b) {
    if (b >= 1048576) return Math.round(b / 1048576) + ' MB';
    if (b >= 1024) return Math.round(b / 1024) + ' KB';
    return b + ' B';
  }

  function delAllButton(onTap) {
    var all = el('button', 'Delete all', 'ubtn ball');
    all.type = 'button';
    all.addEventListener('click', onTap);
    return all;
  }

  /* The Delete tab: Pages and Data panes. again() reopens this tab after a dialog has replaced the window. */
  U.bin.build = function (box, again) {
    var h = box.querySelector('h3');
    if (h) h.remove();
    var tabs = el('div', null, 'btabs'), body = el('div', null, 'bbody');
    box.appendChild(tabs);
    box.appendChild(body);
    var panes = { pages: pagesPane, data: dataPane }, current = '';
    function show(name) {
      current = name;
      lastPane = name;
      Array.prototype.forEach.call(tabs.children, function (b) {
        var on = b.getAttribute('data-pane') === name;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      body.textContent = '';
      panes[name](body);
    }
    ['pages', 'data'].forEach(function (name) {
      var b = el('button', name === 'pages' ? 'Pages' : 'Data', 'btab');
      b.type = 'button';
      b.setAttribute('data-pane', name);
      b.addEventListener('click', function () { if (current !== name) show(name); });
      tabs.appendChild(b);
    });
    show(lastPane);

    /* Pages: every deleted page with Restore and the permanent delete, Delete all on top. */
    function pagesPane(pane) {
      var top = el('div', null, 'btop'), list = el('div', null, 'binlist');
      pane.appendChild(el('div', 'Deleted pages', 'blab'));
      pane.appendChild(top);
      pane.appendChild(list);
      pane.appendChild(el('div', 'Delete all permanently clears deleted pages.', 'note'));
      async function draw() {
        var t = await U.tree.load(), items = t.bin();
        list.textContent = '';
        top.textContent = '';
        if (!items.length) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        var total = 0;
        items.forEach(function (it) { total += it.count; });
        /* Delete all: asks first, with the real count, and the ask is the only way through. */
        top.appendChild(delAllButton(async function () {
          var yes = await U.modal.ask('Delete all',
            'Delete all ' + total + (total === 1 ? ' page' : ' pages') + ' forever? This cannot be undone.',
            [{ label: 'Cancel', value: false }, { label: 'Delete all', value: true, primary: true }], false);
          if (yes) {
            var t2 = await U.tree.load(), roots = t2.bin();
            for (var i = 0; i < roots.length; i++) {
              try { await purge(roots[i].id); } catch (e) { /* shown again by the list */ }
            }
            U.refresh();
          }
          again();
        }));
        items.forEach(function (it) {
          var row = el('div', null, 'brow');
          var txt = el('div', null, 'btxt');
          txt.appendChild(el('span', it.title || 'Untitled', 'bt'));
          if (it.count > 1) txt.appendChild(el('span', it.count - 1 + ' under it', 'bs'));
          row.appendChild(txt);
          var rb = el('button', null, 'bbtn bres');
          rb.type = 'button';
          rb.title = 'Restore';
          rb.setAttribute('aria-label', 'Restore');
          rb.appendChild(U.fields.svg('undo'));
          rb.addEventListener('click', async function () {
            rb.disabled = true;
            try { await restore(it.id); } catch (e) { /* shown again by the list */ }
            await draw();
            U.refresh();
          });
          row.appendChild(rb);
          var db = el('button', null, 'bbtn bdel');
          db.type = 'button';
          db.title = 'Delete forever';
          db.setAttribute('aria-label', 'Delete forever');
          db.appendChild(U.fields.svg('trash'));
          db.addEventListener('click', async function () {
            if (!db.classList.contains('sure')) {              /* first tap asks, second tap deletes */
              db.classList.add('sure');
              db.textContent = 'Sure?';
              return;
            }
            db.disabled = true;
            try { await purge(it.id); } catch (e) { /* shown again by the list */ }
            await draw();
          });
          row.appendChild(db);
          list.appendChild(row);
        });
      }
      draw();
    }

    /* Data: cloud files downloaded on this device. Removing one frees space only. */
    function dataPane(pane) {
      var top = el('div', null, 'btop'), list = el('div', null, 'binlist');
      pane.appendChild(el('div', 'Downloaded on this device', 'blab'));
      pane.appendChild(top);
      pane.appendChild(list);
      pane.appendChild(el('div', 'Frees space. Keeps links and cloud files.', 'note'));
      if (!U.cloudUI) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
      async function draw() {
        var items = await U.cloudUI.downloads();
        list.textContent = '';
        top.textContent = '';
        if (!items.length) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        var bytes = 0;
        items.forEach(function (it) { bytes += it.size; });
        /* Delete all: scoped to this device's downloads; links and cloud originals stay. */
        top.appendChild(delAllButton(async function () {
          var yes = await U.modal.ask('Delete all',
            'Delete all ' + items.length + (items.length === 1 ? ' download' : ' downloads') + ' (' + fmtSize(bytes) + ') from this device? Lines, links and cloud files stay.',
            [{ label: 'Cancel', value: false }, { label: 'Delete all', value: true, primary: true }], false);
          if (yes) {
            try { await U.cloudUI.clear(); } catch (e) { /* shown again by the list */ }
            U.refresh();
          }
          again();
        }));
        items.forEach(function (it) {
          var row = el('div', null, 'brow');
          var ico = el('span', null, 'bico');
          ico.appendChild(U.cloudUI.icon(it.provider));
          row.appendChild(ico);
          var txt = el('div', null, 'btxt');
          txt.appendChild(el('span', it.name, 'bt'));
          txt.appendChild(el('span', U.cloudUI.names[it.provider] + ' · ' + fmtSize(it.size), 'bs'));
          row.appendChild(txt);
          var db = el('button', null, 'bbtn bdel');
          db.type = 'button';
          db.title = 'Delete from this device';
          db.setAttribute('aria-label', 'Delete ' + it.name + ' from this device');
          db.appendChild(U.fields.svg('trash'));
          db.addEventListener('click', async function () {
            db.disabled = true;
            try { await U.cloudUI.delLocal(it); } catch (e) { /* shown again by the list */ }
            await draw();
            U.refresh();
          });
          row.appendChild(db);
          list.appendChild(row);
        });
      }
      draw();
    }
  };
})();
