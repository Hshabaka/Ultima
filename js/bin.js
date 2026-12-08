/* Ultima Recycle Bin: a trash icon in Settings that opens the list. A deleted page stays stored, hidden, with everything that belongs to it
   (tags, fields, image, the pages under it). Restore brings it back whole. Delete here is the only permanent delete. */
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
      await U.tree.patch(ids[i], p, { by: 'cascade' });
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

  /* The Settings section: one trash icon row (with how many are in the bin). Tapping it opens the bin. */
  U.bin.build = function (box) {
    var h = box.querySelector('h3');
    if (h) h.remove();
    var b = el('button', null, 'binopen');
    b.type = 'button';
    b.setAttribute('aria-label', 'Recycle Bin');
    b.title = 'Recycle Bin';
    b.appendChild(U.fields.svg('trash'));
    b.appendChild(el('span', 'Recycle Bin'));
    var cnt = el('span', '', 'bcount');
    b.appendChild(cnt);
    b.addEventListener('click', openBin);
    box.appendChild(b);
    U.tree.load().then(function (t) { var n = t.bin().length; cnt.textContent = n ? String(n) : ''; });
  };

  /* The bin: every deleted page with Restore and the permanent delete. */
  function openBin() {
    var list = el('div', null, 'binlist');
    U.modal.open('Recycle Bin', list);
    async function draw() {
      var t = await U.tree.load(), items = t.bin();
      list.textContent = '';
      if (!items.length) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
      var total = 0;
      items.forEach(function (it) { total += it.count; });
      items.forEach(function (it) {
        var row = el('div', null, 'brow');
        var txt = el('div', null, 'btxt');
        txt.appendChild(el('span', it.title || 'Untitled', 'bt'));
        if (it.count > 1) txt.appendChild(el('span', it.count - 1 + ' under it', 'bs'));
        row.appendChild(txt);
        var rb = el('button', 'Restore', 'bbtn');
        rb.type = 'button';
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
            db.textContent = 'Delete forever';
            return;
          }
          db.disabled = true;
          try { await purge(it.id); } catch (e) { /* shown again by the list */ }
          await draw();
        });
        row.appendChild(db);
        list.appendChild(row);
      });
      /* Delete all: asks first, with the real count, and the ask is the only way through. */
      var all = el('button', 'Delete all', 'ubtn ball');
      all.type = 'button';
      all.addEventListener('click', async function () {
        var yes = await U.modal.ask('Delete all',
          'Delete all ' + total + (total === 1 ? ' page' : ' pages') + ' forever? This cannot be undone.',
          [{ label: 'Cancel', value: false }, { label: 'Delete all', value: true, primary: true }], false);
        if (!yes) { openBin(); return; }            /* back to the bin, nothing touched */
        var t = await U.tree.load(), roots = t.bin();
        for (var i = 0; i < roots.length; i++) {
          try { await purge(roots[i].id); } catch (e) { /* shown again by the list */ }
        }
        U.refresh();
        openBin();
      });
      list.appendChild(all);
    }
    draw();
  }
})();
