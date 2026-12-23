/* Ultima item page: the screen a bullet opens (#/p/<id>).
   A page is a tree node. Its editable title, tags and actions live in the shared header.
   The body begins with the editable fields drawer, then its outline.
   Under ITEMS: the lines inside the page, the same outline as Home (outline.js).
   Field editors include page links and tag attachments. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  function icon(n, cls) { return U.fields.svg(n, cls); }
  function setColor(node, color) {
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--c', c);
    node.style.setProperty('--cb', c + '22');
  }

  function fileEditor(f, value, onSet, redraw, attachFile) {
    var w = el('span', null, 'pfile');
    var action = el('button', value ? 'Replace' : 'Choose file', 'pfilebtn');
    action.type = 'button';
    action.setAttribute('aria-label', (value ? 'Replace file in ' : 'Choose file for ') + (f.name || 'Attach file'));
    function showError(message) {
      return U.modal.ask('Attachment', message, [{ label: 'OK', value: 'ok', primary: true }], 'ok');
    }
    if (value) {
      var filename = el('span', 'Loading file…', 'pfilename');
      w.appendChild(filename);
      var remove = el('button', 'Remove', 'pfilebtn');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove file from ' + (f.name || 'Attach file'));
      remove.addEventListener('click', async function () {
        action.disabled = remove.disabled = true;
        try { if (await onSet(null) !== false) redraw(); }
        catch (e) { await showError('The attachment could not be removed.'); }
        finally { action.disabled = remove.disabled = false; }
      });
      w.appendChild(remove);
      U.outline.loadMedia(value).then(function (media) {
        if (!media) { filename.textContent = 'File not found'; return; }
        filename.replaceWith(U.outline.mediaLink(media, 'pfilename'));
      }).catch(function () { filename.textContent = 'File not found'; });
    }
    w.appendChild(action);
    var picker = el('input', null, 'filein');
    picker.type = 'file';
    picker.tabIndex = -1;
    picker.setAttribute('aria-label', f.name || 'Attach file');
    w.appendChild(picker);
    action.addEventListener('click', function () { picker.click(); });
    picker.addEventListener('change', async function () {
      var file = picker.files && picker.files[0];
      picker.value = '';
      if (!file) return;
      action.disabled = true;
      if (remove) remove.disabled = true;
      try {
        var m = await U.outline.readMedia(file);
        if (!w.isConnected) return;
        await attachFile(m);
        redraw();
      } catch (e) {
        if (!w.isConnected) return;
        await showError(e.name === 'QuotaExceededError' ? 'Not enough browser storage. The attachment was not changed. Keep the original file, free up space, then choose it again.' :
          e.code === 'MEDIA_TOO_BIG' || e.kind === 'inline-field-state' ? e.message : 'The file could not be attached. Nothing was changed.');
      } finally {
        action.disabled = false;
        if (remove) remove.disabled = false;
      }
    });
    return w;
  }

  /* OneDrive / Dropbox field: the value is the picked cloud item {provider, id, name, rev, size}.
     Choose and Replace open that provider's own file window (app folder, saved links, upload); Remove only clears the field. */
  function cloudEditor(f, value, onSet, redraw) {
    var provider = f.type, w = el('span', null, 'pfile pcl');
    var item = U.cloudUI && U.cloudUI.valid(value);
    function pick(btn) {
      if (!U.cloudUI) return;
      btn.disabled = true;
      U.cloudUI.choose(provider, function () { return btn.isConnected; }).then(function (picked) {
        btn.disabled = false;
        if (!picked) return;
        Promise.resolve(onSet(picked)).then(function (ok) { if (ok !== false) redraw(); });
      });
    }
    if (item) {
      var ico = el('span', null, 'pcl-ico');
      ico.appendChild(U.cloudUI.icon(provider));
      w.appendChild(ico);
      var label = el('span', item.name, 'pfilename'); label.dir = 'auto';
      if (U.cloudUI.fileName) U.cloudUI.fileName(label, item.name);
      w.appendChild(label);
      var remove = el('button', 'Remove', 'pfilebtn');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + item.name + ' from ' + (f.name || U.cloudUI.names[provider]));
      remove.addEventListener('click', async function () {
        remove.disabled = true;
        try { if (await onSet(null) !== false) redraw(); }
        catch (e) { /* Keep the previous field visible if its writer rejects. */ }
        finally { remove.disabled = false; }
      });
      w.appendChild(remove);
      var replace = el('button', 'Replace', 'pfilebtn');
      replace.type = 'button';
      replace.setAttribute('aria-label', 'Replace file in ' + (f.name || U.cloudUI.names[provider]));
      replace.addEventListener('click', function () { pick(replace); });
      w.appendChild(replace);
      return w;
    }
    var action = el('button', 'Choose file', 'pfilebtn');
    action.type = 'button';
    action.setAttribute('aria-label', 'Choose file for ' + (f.name || (U.cloudUI ? U.cloudUI.names[provider] : 'cloud file')));
    if (!U.cloudUI) action.disabled = true;
    action.addEventListener('click', function () { pick(action); });
    w.appendChild(action);
    return w;
  }

  /* One editor. onSet(value) saves it; redraw = call after a change that changes how the page looks. */
  function editor(f, value, nodeId, onSet, redraw, ctx) {
    var ctl, v = value;
    if (f.type === 'options') {
      var choices = [{ id: '', label: 'Not set' }].concat(f.options || []);
      return U.modal.fieldPicker('vctl', f.name || 'Options', choices, v || '', function (id) {
        Promise.resolve(onSet(id || null)).then(function (ok) { if (ok !== false) redraw(); });
      }, { userLabels: true });
    }
    if (f.type === 'checkbox') {
      ctl = el('input', null, 'vctl vcheck');
      ctl.type = 'checkbox';
      ctl.setAttribute('aria-label', f.name || 'Checkbox');
      ctl.checked = !!v;
      ctl.addEventListener('change', function () {
        var p = Promise.resolve(onSet(ctl.checked));
        if (ctx && ctx.hasDate) p.then(function (ok) { if (ok !== false) redraw(); });               /* a done page loses its overdue color at once */
      });
      return ctl;
    }
    if (f.type === 'date') {
      var vals0 = (ctx && ctx.vals) || {}, F = U.fields;
      var stt = { d: F.dpart(v), t: F.tpart(v), rem: vals0[F.remKey(f)] === 'at', rep: vals0[F.repKey(f)] || '' };
      var btn = el('button', null, 'vctl vdate');
      btn.type = 'button';
      btn.setAttribute('aria-label', f.name || 'Date');
      var chain = Promise.resolve(), saveError = false;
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
        if (saveError) {
          var msg = el('span', 'Date change not saved. Try again.', 'note');
          msg.setAttribute('role', 'status');
          btn.appendChild(msg);
        }
      }
      paint();
      var dirty = false;
      btn.addEventListener('click', function () {
        if (U.datepick.isOpen()) { U.datepick.close(); return; }
        U.datepick.open(btn, stt, function (n) {
          stt = n; dirty = true; paint();
          var edit = Object.assign({}, n);
          chain = chain.then(async function () {
            var value = edit.d ? edit.d + (edit.t ? 'T' + edit.t : '') : null;
            var reminder = edit.d && edit.rem ? 'at' : null, repeat = edit.d && edit.rep ? edit.rep : null;
            var good;
            if (ctx && ctx.setDate) good = (await ctx.setDate(value, reminder, repeat)) !== false;
            else {
              good = (await onSet(value)) !== false;
              if (ctx && ctx.set) {
                good = (await ctx.set(F.remKey(f), reminder)) !== false && good;
                good = (await ctx.set(F.repKey(f), repeat)) !== false && good;
              }
            }
            saveError = !good;
            paint();
            return good;
          }).catch(function () {
            saveError = true; paint(); return false;
          });
        }, function () {
          if (dirty) chain.then(function (ok) {
            if (!ok) return;
            redraw(); if (U.alerts) U.alerts.refresh();
          });
        });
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
      var referenceLabel = el('span', v ? '' : 'Choose page', 'nlt'); referenceLabel.dir = 'auto';
      ctl.appendChild(referenceLabel);
      if (v) {
        U.tree.load().then(function (t) {
          var n = t.get(v);
          var title = n && !n.deleted ? n.title || 'Untitled' : 'Missing page';
          ctl.querySelector('.nlt').textContent = title;
          ctl.title = title;
          ctl.disabled = !n || n.deleted;
        });
      }
      ctl.addEventListener('click', async function () {
        if (v) { U.go('p/' + v); return; }
        var t = await U.tree.load();
        var opts = ctx && ctx.pageFields ? { home: true, tabs: await U.home.load(), pagesOnly: true, groupsOnly: true, nofocus: true } : undefined;
        var pick = await U.outline.pickPage(t, nodeId, opts);
        if (pick) { Promise.resolve(onSet(pick)).then(function (ok) { if (ok !== false) redraw(); }); }
      });
      var nw = el('span', null, 'nlwrap');
      nw.appendChild(ctl);
      if (v) {
        var unlink = el('button', null, 'pfilebtn pfunlink');
        unlink.type = 'button';
        unlink.appendChild(icon('x', 'ic'));
        unlink.title = 'Remove reference';
        unlink.setAttribute('aria-label', 'Remove reference from ' + (f.name || 'Link to node'));
        unlink.addEventListener('click', async function () {
          unlink.disabled = true;
          var wasDisabled = ctl.disabled;
          ctl.disabled = true;
          try { if (await onSet(null) !== false) redraw(); }
          catch (e) {
            await U.modal.ask('Reference', 'The reference could not be removed.', [{ label: 'OK', value: 'ok', primary: true }], 'ok');
          } finally { ctl.disabled = wasDisabled; unlink.disabled = false; }
        });
        nw.appendChild(unlink);
      }
      return nw;
    }
    if (f.type === 'file') return ctx && ctx.attachFile ? fileEditor(f, v, onSet, redraw, ctx.attachFile) : null;
    if (f.type === 'od' || f.type === 'dbx') return cloudEditor(f, v, onSet, redraw);
    /* Text: a box that grows with its content, every line visible, no cropping (same as the outline's text fields). */
    ctl = el('textarea', null, 'vctl vtxtarea');
    ctl.rows = 1;
    ctl.placeholder = 'Add text';
    ctl.dir = 'auto';
    ctl.value = v == null ? '' : v;
    ctl.setAttribute('aria-label', f.name || 'Text');
    var growT = function () { ctl.style.height = 'auto'; ctl.style.height = ctl.scrollHeight + 'px'; };
    ctl.addEventListener('input', growT);
    ctl.addEventListener('change', function () { onSet(ctl.value); });
    setTimeout(growT, 0);
    return ctl;
  }

  function frow(f, ctl, extra, color) {
    var row = el('div', null, 'pfrow');
    var nm = el('span', null, 'pfname');
    if (/^#[0-9a-f]{6}$/i.test(color || '')) nm.style.setProperty('--field-tag', color);
    nm.appendChild(icon(f.type, 'ic'));
    var caption = el('span', f.name || 'Field'); caption.dir = 'auto';
    nm.appendChild(caption);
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
    if (!U.outline.isRealPage(node, defs.length)) {
      var parts = await Promise.all([U.home.load(), U.tags.list(), U.data.list(U.tags.TDIR)]);
      if (ctx.seq !== U._renderSeq) return;
      var liveTags = new Set(parts[1].map(function (d) { return d.id; })), tagged = new Set();
      parts[2].forEach(function (record) {
        if (record.deleted) return;
        var d = U.tags.parseData(record);
        if (d.tags.some(function (id) { return liveTags.has(id); })) tagged.add(d.id);
      });
      var path = tree.path(node.id), top = tree.get(path[0]);
      var container = path.slice(0, -1).reverse().find(function (id) { return U.outline.isRealPage(tree.get(id), tagged.has(id)); });
      var tab = U.home.effectiveTab(parts[0], top && top.tab);
      U.searchCore.showLine({ id: node.id, line: true, route: container ? 'p/' + container :
        top && top.tab === 'tasks' ? 'tasks' : 'h/' + tab.id }, true);
      return;
    }
    var redraw = function () { U.refresh(); }, recoveryContext = U.outline.recoveryContext();
    var lane = function (fn, retryPending) { return U.outline.saveTask(node.id, fn, retryPending); };
    function scalarText(value, type) {
      return type === 'checkbox' ? value ? 'Checked' : 'Unchecked' : value == null ? '' : String(value);
    }
    function compareItemText(latest, baseline, pending, type) {
      var current = scalarText(latest, type);
      if (current === baseline || current === pending) return;
      var error = new Error('The saved field changed. Reopen the Item before replacing it.');
      error.kind = 'inline-field-state';
      error.keepItemConflict = true;
      throw error;
    }
    function dateCopy(value, reminder, repeat) {
      return 'Date: ' + (value || 'none') + '\nReminder: ' + (reminder === 'at' ? 'on' : 'none') + '\nRepeat: ' + (repeat || 'none');
    }
    function saveCopyableDate(key, field, element, text, write) {
      return U.outline.saveCopyableItemField(recoveryContext, {
        lane: key, retry: true, label: field.name || 'Date field', text: text,
        visible: function () { return !!(element && element.isConnected); },
        redact: function (accountChanged) {
          if (accountChanged && element) { element.textContent = ''; element.disabled = true; }
        }
      }, write);
    }
    function saveCopyableText(key, field, element, value, saved, write, copyText) {
      var started = false, expected;
      return U.outline.saveCopyableItemField(recoveryContext, {
        lane: key, label: field.name || 'Text field', text: copyText === undefined ? value : copyText,
        visible: function () { return !!(element && element.isConnected); },
        redact: function (accountChanged) {
          if (!element) return;
          if (field.type === 'checkbox') {
            if (accountChanged || scalarText(element.checked, field.type) === value) element.checked = saved() === 'Checked';
          } else if (field.type === 'url' || field.type === 'options') {
            if (accountChanged) { element.textContent = ''; element.disabled = true; }
          } else if (accountChanged || element.value === value) element.value = saved();
        }
      }, function (check) {
        if (!started) { expected = saved(); started = true; }
        return write(check, expected);
      });
    }
    function patchPage(patch) { return lane(function () { return U.tree.change(node.id, function () { return patch; }); }); }
    /* The path owns the single editable title. Item actions are mounted with this route. */
    var header = el('div', null, 'item-tools');
    var actions = el('div', null, 'item-actions');
    var title = el('input', null, 'ptitle pseg pcur');
    title.type = 'text';
    title.value = node.title;
    title.placeholder = 'Untitled';
    title.setAttribute('aria-label', 'Page title');
    title.setAttribute('aria-current', 'page');
    title.dir = 'auto';
    var taskTags = defs.filter(function (d) { return d.task; }).map(function (d) { return d.id; });
    if (taskTags.length) {
      /* Only task pages have a completion control. */
      var cbx = el('button', null, 'cbx' + (node.cb === 2 ? ' on' : ''));
      cbx.type = 'button';
      cbx.setAttribute('role', 'checkbox');
      cbx.setAttribute('aria-checked', node.cb === 2 ? 'true' : 'false');
      cbx.setAttribute('aria-label', 'Done');
      cbx.appendChild(icon('check'));
      cbx.addEventListener('click', async function () {
        var before = node.cb, desired = before === 2 ? 1 : 2, current;
        cbx.disabled = true;
        var saved = await lane(async function () {
          current = await U.tags.setItemDone(node.id, taskTags, before, desired, function () { U.outline.checkRecoveryAccount(recoveryContext); });
        });
        if (!cbx.isConnected) return;
        cbx.disabled = false;
        if (!saved) return;
        if (!current) {
          await U.modal.ask('Task status changed', 'This item or its task tag changed in another tab. The checkbox was not updated.',
            [{ label: 'OK', value: true, primary: true }], true);
        } else if (U.alerts) U.alerts.refresh();
        if (cbx.isConnected) redraw();
      });
      actions.appendChild(cbx);
    }
    title.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
    var titleState = {};
    title.addEventListener('change', function () {
      var v = title.value.replace(/\n/g, ' ').trim();
      U.outline.saveDirectTitle(titleState, node.id, node.title, v, function (saved, pending) {
        node.title = saved;
        if (title.value.replace(/\n/g, ' ').trim() !== pending) return;
        title.value = saved;
      }, function () { return title.isConnected; }, {
        owner: recoveryContext.owner, session: recoveryContext.session, item: true,
        redact: function (pending, accountChanged) {
          if (!accountChanged && title.value.replace(/\n/g, ' ').trim() !== pending) return;
          title.value = node.title;
        }
      });
    });
    var recording = null;
    if (node.a || (U.record && U.record.recording() === node.id)) {
      /* Keep recording playback in the body; it is not a route action. */
      var timer = null;
      function redrawRecording() {
        if (!timer) timer = setTimeout(function () { timer = null; redraw(); }, 250);
      }
      var rec = U.outline.recRow({
        save: function () { return patchPage({ a: structuredClone(node.a) }); },
        draw: redrawRecording,
        redrawRow: redrawRecording
      }, node);
      rec.classList.add('phrec');
      recording = rec;
    }
    var back = el('button', null, 'backbtn');
    back.type = 'button';
    back.title = 'Back';
    back.setAttribute('aria-label', 'Back');
    back.appendChild(icon('chevl'));
    back.addEventListener('click', function () {
      /* back only within the app's own steps (registry marks them); anything else would leave the app */
      var st = history.state;
      if (st && st.u && st.n > 0) history.back(); else U.go(node.parent ? 'p/' + node.parent : 'home');
    });
    actions.appendChild(back);
    var del = el('button', null, 'backbtn delpage');
    del.type = 'button';
    del.title = 'Delete page';
    del.setAttribute('aria-label', 'Delete page');
    del.appendChild(icon('trash'));
    del.addEventListener('click', async function () {
      var sameSession = U.data.replaceSession();
      function stillHere() { return del.isConnected && sameSession(); }
      async function notice(message) {
        if (stillHere()) await U.modal.ask('Delete page', message, [{ label: 'OK', value: 'ok', primary: true }], 'ok');
      }
      try {
        if (!await U.outline.flushAndCheck()) { await notice('Save pending edits and open Delete again. Nothing moved to the Bin.'); return; }
        var review = await U.tree.reviewDeleteGroup(node.id);
        if (!stillHere()) return;
        if (!review) { await notice('This page is no longer available. Nothing moved to the Bin.'); return; }
        var details = document.createDocumentFragment(), kids = review.entries.length - 1;
        details.append(document.createTextNode('Delete '), el('bdi', review.root.title || 'Untitled'),
          document.createTextNode(kids ? ' and ' + kids + ' under it?' : '?'));
        var answer = await U.modal.ask('Delete page', details,
          [{ label: 'Cancel', value: 'cancel', primary: true }, { label: 'Delete', value: 'del' }], 'cancel');
        if (answer !== 'del' || !stillHere()) return;
        await U.data.softDeleteSelected([review.entries], stillHere);
        if (!stillHere()) return;
        U.go(review.root.parent ? 'p/' + review.root.parent : 'home');
        if (U.bin && U.bin.undoToast) U.bin.undoToast(review.root.id, review.root.title || '');
      } catch (e) {
        await notice(e.kind === 'soft-delete-limit' || e.kind === 'format' ? e.message :
          e.kind === 'trash-stale' ? 'This page or its child lines changed. Open Delete to review them again. Nothing moved to the Bin.' :
          'The page could not be moved to the Recycle Bin. Try again.');
        if (stillHere() && e.kind === 'trash-stale') redraw();
      }
    });
    actions.appendChild(del);

    /* Tag chips */
    var tagTools = el('div', null, 'item-tags');
    var chips = el('div', null, 'pchiprow');
    defs.forEach(function (d) {
      var c = el('span', null, 'chip');
      setColor(c, d.color);
      var x = el('button', '\u00d7', 'cx');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove tag from item');
      x.addEventListener('click', async function (e) {
        e.stopPropagation(); x.disabled = true;
        var shown = structuredClone(data.values[d.id] || {}), result;
        var saved = await lane(async function () {
          result = await U.tags.untag(node.id, d.id, shown, function () { U.outline.checkRecoveryAccount(recoveryContext); });
        });
        if (!x.isConnected) return;
        x.disabled = false;
        if (!saved) return;
        if (!result) await U.modal.ask('Tag changed', 'This item or its tagged values changed in another tab. The tag was not removed.',
          [{ label: 'OK', value: true, primary: true }], true);
        if (x.isConnected) redraw();
      });
      c.appendChild(el('span', 'Remove tag from item', 'tip')); c.appendChild(x);
      var nm = el('button', null, 'cname');
      nm.append(document.createTextNode('# '), el('bdi', d.name));
      nm.type = 'button';
      nm.addEventListener('click', function (e) { e.stopPropagation(); U.go('t/' + d.id); });
      c.appendChild(nm);
      c.addEventListener('click', function () { c.classList.toggle('open'); });
      chips.appendChild(c);
    });
    if (chips.firstChild) tagTools.appendChild(chips);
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
          b.appendChild(el('bdi', d.name));
          b.addEventListener('click', async function () {
            U.modal.close();
            var refused, saved = await lane(async function () {
              try { await U.tags.tag(node.id, d.id, function () { U.outline.checkRecoveryAccount(recoveryContext); }); }
              catch (e) { if (e.kind !== 'tag-choice-stale') throw e; refused = e.message; }
            });
            if (!saved || !at.isConnected) return;
            if (refused) await U.modal.ask('Tag not added', refused, [{ label: 'OK', value: true, primary: true }], true);
            if (at.isConnected) redraw();
          });
          body.appendChild(b);
        });
        U.modal.open('Add tag', body);
      });
      tagTools.appendChild(at);
    }
    if (tagTools.firstChild) header.appendChild(tagTools);
    header.appendChild(actions);

    var wrap = el('div', null, 'ipbody');
    var fields = el('div', null, 'fields');

    /* Every field of every tag: filled or empty */
    defs.forEach(function (d) {
      var vals = data.values[d.id] || (data.values[d.id] = {});
      var cx = { pageFields: true, done: U.fields.isDone(d, vals, node), hasDate: d.fields.some(function (g) { return g.type === 'date'; }), vals: vals };
      d.fields.forEach(function (f) {
        var fieldKey = JSON.stringify(['item-field', node.id, d.id, f.id]);
        var savedText = scalarText(vals[f.id], f.type);
        var dateCommitted = f.type === 'date' ? [vals[f.id], vals[U.fields.remKey(f)], vals[U.fields.repKey(f)]] : null;
        function saveTag(val) {
          var snapshot = structuredClone(val);
          if (['text', 'url', 'number', 'checkbox', 'options'].indexOf(f.type) < 0) {
            var refused = false;
            function comparable(value) { return JSON.stringify(value == null || value === '' ? null : value); }
            return U.outline.saveTask(fieldKey, async function () {
              await U.tags.setValue(node.id, d.id, f.id, snapshot, function (latest) {
                U.outline.checkRecoveryAccount(recoveryContext);
                var current = latest.values[d.id] && latest.values[d.id][f.id];
                if (latest.tags.indexOf(d.id) < 0 || (comparable(current) !== comparable(vals[f.id]) && comparable(current) !== comparable(snapshot))) {
                  refused = true; return false;
                }
                if (comparable(current) === comparable(snapshot)) return false;
              }, f);
            }).then(async function (saved) {
              if (!saved) return false;
              if (!refused) { vals[f.id] = snapshot; return true; }
              if (ctl && ctl.isConnected) {
                await U.modal.ask('Field changed', 'The saved file or reference changed in another tab. Your change was not saved.',
                  [{ label: 'OK', value: true, primary: true }], true);
                if (ctl.isConnected) redraw();
              }
              return false;
            });
          }
          var pending = scalarText(val, f.type), display;
          if (f.type === 'options') {
            var option = (f.options || []).find(function (o) { return o.id === pending; });
            display = option ? option.label : pending || 'Not set';
          }
          return saveCopyableText(fieldKey, f, ctl, pending, function () { return savedText; }, async function (check, before) {
            await U.tags.setValue(node.id, d.id, f.id, snapshot, function (latest) {
              check();
              compareItemText(latest.values[d.id] && latest.values[d.id][f.id], before, pending, f.type);
            }, f);
            savedText = pending; vals[f.id] = snapshot;
          }, display);
        }
        var fieldContext = Object.assign({}, cx, { attachFile: function (media) {
          return U.tags.attachFile(node.id, d.id, f.id, vals[f.id], media, function () {
            U.outline.checkRecoveryAccount(recoveryContext);
          });
        }, setDate: function (value, reminder, repeat) {
          var patch = Object.create(null);
          patch[f.id] = value; patch[U.fields.remKey(f)] = reminder; patch[U.fields.repKey(f)] = repeat;
          var attempt, expected;
          return saveCopyableDate(fieldKey, f, ctl, dateCopy(value, reminder, repeat), async function (check) {
            if (!attempt) { expected = dateCommitted; attempt = true; }
            await U.tags.setValues(node.id, d.id, patch, function (latest) {
              check();
              var current = latest.values[d.id] || {};
              compareItemText(current[f.id], expected[0] == null ? '' : String(expected[0]), value == null ? '' : String(value));
              compareItemText(current[U.fields.remKey(f)], expected[1] || '', reminder || '');
              compareItemText(current[U.fields.repKey(f)], expected[2] || '', repeat || '');
            }, f);
            dateCommitted = [value, reminder, repeat]; Object.assign(vals, patch);
          });
        } });
        var ctl = editor(f, vals[f.id], node.id, saveTag, redraw, fieldContext);
        /* lit date icons take the owning tag's color (the same color the field's label gets) */
        if (ctl) ctl.style.setProperty('--c', d.color);
        if (ctl) fields.appendChild(frow(f, ctl, null, d.color));
      });
    });
    /* Fields typed on the line itself */
    (node.fl || []).forEach(function (f) {
      var ctl, fieldKey = JSON.stringify(['item-inline', node.id, f.id]);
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
        var savedText = ctl.value;
        ctl.addEventListener('change', function () {
          var value = ctl.value;
          saveCopyableText(fieldKey, f, ctl, value, function () { return savedText; }, async function (check, before) {
            var saved = await U.tree.change(node.id, function (latest) {
              check();
              var current = latest.fl.find(function (x) { return x.id === f.id && x.type === 'text'; });
              if (latest.deleted || !current) throw new Error('This field is no longer available.');
              compareItemText(current.value, before, value);
              return { fl: latest.fl.map(function (x) { return x.id === f.id ? Object.assign({}, x, { value: value }) : x; }) };
            });
            if (!saved) throw new Error('This field is no longer available.');
            savedText = value;
          });
        });
        setTimeout(grow2, 0);
      } else if (f.type === 'date') {
        var F = U.fields, committedDate = F.inlineDate(f);
        var dateCtx = F.inlineDateContext(f, function (value, reminder, repeat) {
          var attempt, expected, pending = F.inlineDate({ value: value, reminder: reminder, repeat: repeat });
          return saveCopyableDate(fieldKey, f, ctl, dateCopy(pending.value, pending.reminder, pending.repeat), async function (check) {
            if (!attempt) { expected = committedDate; attempt = true; }
            var saved = await U.tree.change(node.id, function (latest) {
              check();
              var current = latest.fl.find(function (x) { return x.id === f.id && x.type === 'date'; });
              if (latest.deleted || !current) throw new Error('This date field is no longer available.');
              var before = F.inlineDate(current);
              Object.keys(pending).forEach(function (key) { compareItemText(before[key], expected[key], pending[key]); });
              return { fl: latest.fl.map(function (x) { return x === current ? Object.assign({}, x, pending) : x; }) };
            });
            if (!saved) throw new Error('This date field is no longer available.');
            committedDate = pending;
          });
        }, node.cb === 2);
        ctl = editor(f, f.value, node.id, null, redraw, dateCtx);
      } else {
        var scalarCommitted = scalarText(f.value, f.type);
        ctl = editor(f, f.value, node.id, function (val) {
          var pendingText = scalarText(val, f.type);
          return saveCopyableText(fieldKey, f, ctl, pendingText, function () { return scalarCommitted; }, async function (check, expected) {
            var saved = await U.tree.change(node.id, function (latest) {
              check();
              var current = latest.fl.find(function (x) { return x.id === f.id && x.type === f.type; });
              if (latest.deleted || !current) throw new Error('This field is no longer available.');
              compareItemText(current.value, expected, pendingText, f.type);
              return { fl: latest.fl.map(function (x) { return x === current ? Object.assign({}, x, { value: val == null ? '' : val }) : x; }) };
            });
            if (!saved) throw new Error('This field is no longer available.');
            scalarCommitted = pendingText;
          });
        }, redraw);
      }
      if (ctl) fields.appendChild(frow(f, ctl));
    });
    if (fields.firstChild) {
      /* The fields shade opens from a round arrow between Back and Delete (down = closed, up = open).
         Open by default. Closing it is remembered for that page on this device (key per page id), like the theme and the zoom. */
      var skey = 'ultima.fshade.' + node.id;
      var open = localStorage.getItem(skey) !== '0';
      var fbtn = el('button', null, 'backbtn');
      fbtn.type = 'button';
      fbtn.title = 'Fields';
      fbtn.setAttribute('aria-label', 'Fields');
      fbtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      var paintF = function () { fbtn.textContent = ''; fbtn.appendChild(icon(open ? 'chevu' : 'chevd')); };
      paintF();
      var shade = el('div', null, 'fshade' + (open ? ' open' : ''));
      var sin = el('div', null, 'fsin');
      sin.appendChild(fields);
      shade.appendChild(sin);
      /* the fields are a normal section of the page: opening pushes everything below it down, and it can stay open */
      var setOpen = function (v) {
        open = v;
        localStorage.setItem(skey, v ? '1' : '0');
        shade.classList.toggle('open', v);
        fbtn.setAttribute('aria-expanded', v ? 'true' : 'false');
        paintF();
        /* Text fields grow to fit their text; while the shade was closed their height measured 0, so re-fit them once it is open. */
        if (v) [100, 260].forEach(function (ms) {
          setTimeout(function () {
            shade.querySelectorAll('textarea.vtxtarea').forEach(function (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
          }, ms);
        });
      };
      fbtn.addEventListener('click', function () { setOpen(!open); });
      actions.insertBefore(fbtn, del);
      wrap.appendChild(shade);
    }

    if (node.t === 'img' && node.img) wrap.appendChild(U.outline.attachmentContent(node, function (before, name) {
      if (title.value === before) title.value = name;
    }));
    if (node.t === 'cloud' && node.cloud) wrap.appendChild(U.cloudUI.line(node.cloud, node.title, redraw));
    if (node.t === 'link') wrap.appendChild(U.fields.link(node.url));
    if (node.t === 'ref' && tree.visible(node.ref)) {
      var target = el('button', tree.get(node.ref).title || 'Untitled', 'refline');
      target.type = 'button'; target.dir = 'auto';
      target.addEventListener('click', function () { U.go('p/' + node.ref); });
      wrap.appendChild(target);
    }
    if (recording) wrap.appendChild(recording);
    wrap.appendChild(el('div', 'Sub Pages', 'plabel'));
    var olbox = el('div', null, 'pitems');
    wrap.appendChild(olbox);
    box.appendChild(wrap);
    await U.outline.mount(olbox, node.id, null, ctx.seq);
    ctx.setHeader({ route: 'p/' + node.id, title: title, tools: header, tint: defs.length ? defs[0].color : null });
  }

  U.page = { render: render, editor: editor };
})();
