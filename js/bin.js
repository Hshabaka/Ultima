/* Ultima Recycle Bin: a trash icon in Settings that opens the list. A deleted page stays stored, hidden, with everything that belongs to it
   (tags, fields, image, the pages under it). Restore brings it back whole. Delete here is the only permanent delete.
   The Delete tab has three panes: Pages (deleted pages, above), Data (cloud files downloaded on this device; removing one
   frees space only - the line, the link and the cloud original stay), and Recovered (the losing copies of resolved
   conflicts, kept 5 days either way, plus pages whose parent chain is broken; both viewable and restorable,
   plus files written by a newer Ultima: read-only here, viewable, never rewritten older). */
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

  /* Delete for good: the pages, their tags and fields data, their images.
     A newer-format file anywhere in the group refuses the whole purge up front,
     so nothing is half-deleted before the refusal. */
  async function purge(id) {
    var t = await U.tree.load(), ids = t.group(id);
    var newer = {};
    U.format.newerIn((await U.data.snapshot()).files).forEach(function (f) { newer[f.path.toLowerCase()] = f.v; });
    for (var j = 0; j < ids.length; j++) {
      var n0 = t.get(ids[j]);
      var paths = [norm(ids[j]), U.tags.tpath(ids[j])];
      if (n0 && n0.img) paths.push('/media/' + n0.img + '.json');
      for (var k = 0; k < paths.length; k++) {
        if (newer[paths[k].toLowerCase()]) throw U.format.refusal(paths[k], newer[paths[k].toLowerCase()]);
      }
    }
    for (var i = 0; i < ids.length; i++) {
      var n = t.get(ids[i]);
      await U.data.remove(U.tags.tpath(ids[i]));
      if (n && n.img) await U.data.remove('/media/' + n.img + '.json');
      if (n && n.a && !(await U.audio.remove(ids[i]))) throw new Error('audio not deleted');
      await U.data.remove(norm(ids[i]));
    }
  }

  /* A short Undo bar after a soft delete, so a mistaken delete is one tap back
     instead of a trip to Settings > Delete. The page stays in the Bin either way. */
  var undoBar = null, undoTimer = 0;
  function undoToast(id, title) {
    if (undoBar) undoBar.remove();
    clearTimeout(undoTimer);
    var bar = el('div', null, 'upd undobar');
    bar.setAttribute('role', 'status');
    bar.appendChild(el('span', 'Deleted' + (title ? ' “' + title + '”' : '')));
    var b = el('button', 'Undo');
    b.type = 'button';
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await restore(id); U.refresh(); } catch (e) { /* still in the Bin */ }
      bar.remove(); if (undoBar === bar) undoBar = null;
    });
    bar.appendChild(b);
    document.body.appendChild(bar);
    undoBar = bar;
    undoTimer = setTimeout(function () { bar.remove(); if (undoBar === bar) undoBar = null; }, 8000);
  }

  U.bin = { purge: purge, restore: restore, undoToast: undoToast };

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
    var panes = { pages: pagesPane, data: dataPane, recovered: recoveredPane }, current = '';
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
    ['pages', 'data', 'recovered'].forEach(function (name) {
      var b = el('button', name === 'pages' ? 'Pages' : name === 'data' ? 'Data' : 'Recovered', 'btab');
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
          /* Version shown so copies of one file can be told apart; a preserved
             differing copy (exact device key) is named as such. Only a copy
             distinguishable as uncertain-version (its size disagrees with
             its label) is marked version-unverified; a merely unmarked
             copy is not. Opening a copy never downloads from the cloud. */
          txt.appendChild(el('span', U.cloudUI.names[it.provider] + ' · ' + fmtSize(it.size) + ' · version ' + it.rev + (it.unverified ? ' · version unverified' : '') + (it.deviceKey ? ' · preserved copy' : ''), 'bs'));
          row.appendChild(txt);
          var ob = el('button', null, 'bbtn bres');
          ob.type = 'button';
          ob.title = 'Open this copy';
          ob.setAttribute('aria-label', 'Open ' + it.name + ' version ' + it.rev + ' from this device');
          ob.appendChild(U.fields.svg('eye'));
          ob.addEventListener('click', async function () {
            ob.disabled = true;
            try { await U.cloudUI.openDownload(it); }
            catch (e) {
              await U.modal.ask('Could not open file', (e && e.message) || 'This downloaded copy is not available.',
                [{ label: 'OK', value: true, primary: true }], false);
              await draw();
            }
            ob.disabled = false;
          });
          row.appendChild(ob);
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

    /* Recovered: conflict backups in both directions, and pages the tree could not place.
       Backups come from the sync data API; restoring one syncs like an edit and keeps the
       copy it replaces, so the restore itself can be undone here. */
    function recoveredPane(pane) {
      var list = el('div', null, 'binlist');
      pane.appendChild(el('div', 'Kept copies and unplaced pages', 'blab'));
      pane.appendChild(list);
      pane.appendChild(el('div', 'Conflict copies are kept on this device for 5 days, whichever version won. Restoring keeps the copy it replaces. Files from a newer Ultima are read-only here until the app is updated.', 'note'));

      function iconButton(icon, label, cls, onTap) {
        var b = el('button', null, 'bbtn ' + cls);
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        b.appendChild(U.fields.svg(icon));
        b.addEventListener('click', onTap);
        return b;
      }
      function viewCopy(title, text) {
        var body = el('div');
        body.appendChild(el('div', text, 'bview'));
        var bar = el('div', null, 'bar');
        var back = el('button', 'Back to Recovered', 'ubtn pri');
        back.type = 'button';
        back.addEventListener('click', function () { again(); });
        bar.appendChild(back);
        body.appendChild(bar);
        U.modal.open(title, body);
      }
      function backupText(b) {
        if (b.deleted) return 'This kept copy is a deletion: restoring it deletes the file again.';
        try {
          var n = JSON.parse(b.content);
          if (n && typeof n === 'object') {
            var lines = [];
            if (n.title) lines.push(String(n.title));
            if (n.url) lines.push(String(n.url));
            lines.push('', JSON.stringify(n, null, 1));
            return lines.join('\n');
          }
        } catch (e) { /* plain text below */ }
        return String(b.content || '');
      }
      function keptLabel(b) {
        var when = new Date(b.ts).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
        var whose = b.kept === 'theirs' ? (b.storeName || 'Store') + ' version' :
          b.kept === 'replaced' ? 'Replaced by a restore' : 'Your version';
        return whose + (b.deleted ? ' (deleted)' : '') + ' \u00b7 ' + when;
      }

      async function draw() {
        var backups = (await U.sync.backups()).slice().sort(function (a, b) { return b.ts - a.ts; });
        var t = await U.tree.load();
        /* Newer-format files of every kind, from the snapshot; the tree's own
           newer-format entries are the same nodes, so they are not listed twice. */
        var newer = U.format.newerIn((await U.data.snapshot()).files);
        var orphans = t.recovered().filter(function (o) { return o.reason !== 'newer-format'; });
        list.textContent = '';
        if (!backups.length && !orphans.length && !newer.length) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        backups.forEach(function (b) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          txt.appendChild(el('span', U.guard.backupTitle(b) || 'Untitled', 'bt'));
          txt.appendChild(el('span', keptLabel(b), 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View kept copy', 'bres', function () {
            viewCopy(U.guard.backupTitle(b) || 'Kept copy', backupText(b));
          }));
          row.appendChild(iconButton('undo', 'Restore kept copy', 'bres', async function () {
            try { await U.sync.restoreBackup(b); } catch (e) { /* shown again by the list */ }
            await draw();
            U.refresh();
          }));
          var db = iconButton('trash', 'Delete kept copy', 'bdel', async function () {
            if (!db.classList.contains('sure')) { db.classList.add('sure'); db.textContent = 'Sure?'; return; }
            db.disabled = true;
            try { await U.sync.deleteBackup(b); } catch (e) { /* shown again by the list */ }
            await draw();
          });
          row.appendChild(db);
          list.appendChild(row);
        });
        orphans.forEach(function (o) {
          var node = t.get(o.id), row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          txt.appendChild(el('span', (node && (node.title || node.url)) || o.id, 'bt'));
          txt.appendChild(el('span', o.reason === 'unreadable' ? 'Unreadable file' :
            o.reason === 'loop' ? 'Parent chain loops' : 'Parent page is missing', 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View page file', 'bres', async function () {
            var raw = await U.data.read(norm(o.id));
            viewCopy((node && node.title) || o.id, raw == null ? 'The file is no longer on this device.' : backupText({ content: raw, deleted: false }));
          }));
          if (node) {
            row.appendChild(iconButton('undo', 'Restore to Home', 'bres', async function () {
              try { await U.tree.patch(o.id, { parent: null, deleted: false, dt: 0 }); } catch (e) { /* shown again by the list */ }
              await draw();
              U.refresh();
            }));
          }
          list.appendChild(row);
        });
        newer.forEach(function (f) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          txt.appendChild(el('span', f.path.replace(/^\//, ''), 'bt'));
          txt.appendChild(el('span', 'Newer format v' + f.v + ' \u2014 read-only, update Ultima to edit it', 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View newer-format file', 'bres', async function () {
            var raw = await U.data.read(f.path);
            viewCopy(f.path.replace(/^\//, ''), raw == null ? 'The file is no longer on this device.' : backupText({ content: raw, deleted: false }));
          }));
          list.appendChild(row);
        });
      }
      draw();
    }
  };
})();
