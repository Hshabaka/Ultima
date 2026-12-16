/* Tiddy Ultima: single-file edition runtime.
   Inert on the hosted web app. Active only when the generated Ultima.html sets
   window.__ULTIMA_SINGLE_FILE__ and embeds a data block:
     <script type="application/json" id="ultima-single-data">{...}</script>
   The block holds { format, app, savedAt, files: [{path, content}], meta, queue }
   with the same logical paths and file contents the sync layer uses, so data
   moves between web Ultima and the single file through the existing backup
   export/import unchanged.
   While active, U.store is an in-memory store seeded from the block; nothing
   talks to IndexedDB or the network. Saving regenerates this document with a
   fresh data block and writes it back over the same file (File System Access
   API) or downloads an updated copy where that API is unavailable. */
(function () {
  'use strict';
  var U = window.Ultima = window.Ultima || {};
  var block = document.getElementById('ultima-single-data');
  if (!window.__ULTIMA_SINGLE_FILE__ || !block) return;

  var FORMAT = 2;
  /* Android app shell: native bridge persists the data block in app-private
     storage, so edits survive closing the app with no manual save. */
  var bridge = window.UltimaAndroid || null;
  var data;
  try { data = JSON.parse(block.textContent || '{}'); } catch (e) { data = {}; }
  if (bridge && bridge.loadData) {
    try {
      var saved = JSON.parse(bridge.loadData() || '{}');
      if (saved && saved.app === 'ultima-single' && Array.isArray(saved.files) && saved.files.length) data = saved;
    } catch (e) { /* fall back to the embedded block */ }
  }
  if (!data || data.app !== 'ultima-single' || !Array.isArray(data.files)) {
    data = { format: FORMAT, app: 'ultima-single', savedAt: null, files: [], meta: {}, queue: [] };
  }

  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function keyOf(path) { return String(path).toLowerCase(); }

  /* First open of an empty file: a small welcome set, same shapes the app writes. */
  function seed() {
    var node = function (id, title, extra) {
      return { path: '/nodes/' + id + '.json', content: JSON.stringify(Object.assign(
        { v: 1, id: id, parent: null, title: title, order: 0, deleted: false }, extra || {})) };
    };
    return [
      { path: '/home-tabs.json', content: JSON.stringify({ v: 1, tabs: [
        { id: 'nd', name: 'Not defined', icon: 'hash', tint: 'gray', order: 0 },
        { id: 'work', name: 'Work', icon: 'briefcase', tint: 'teal', order: 1 },
        { id: 'personal', name: 'Personal', icon: 'user', tint: 'pink', order: 2 }] }) },
      node('tiddyWelcome', 'Welcome to Tiddy Ultima', { tab: 'personal', order: 0 }),
      node('tiddyHow', 'This whole app and its data live in this one HTML file. Edit anything, then press Save (Ctrl+S) to write it back into the file.', { parent: 'tiddyWelcome', order: 0 }),
      node('tiddyOffline', 'No account, no hosting, no internet needed. Keep the file in a OneDrive or Dropbox folder and it syncs as one file.', { parent: 'tiddyWelcome', order: 1 }),
      node('tiddyTask', 'Try me: check this task, then Save and reopen the file', { tab: 'tasks', cb: 1, order: 0 })
    ];
  }
  if (!data.files.length) data.files = seed();

  var files = new Map(), meta = new Map(), queue = clone(data.queue || []);
  data.files.forEach(function (f) {
    if (!f || !f.path || typeof f.content !== 'string') return;
    /* Format 2 keeps each file's sync state (revs/sv/dirty/conflict/tombstone)
       beside its content, so a reopened app resumes sync where it left off
       instead of treating everything as brand new. Format 1 files load with
       empty state, exactly as before. */
    var st = f.state || {};
    files.set(keyOf(f.path), { key: keyOf(f.path), path: f.path, content: f.content,
      revs: clone(st.revs || {}), sv: clone(st.sv || {}), v: st.v || 1,
      dirty: !!st.dirty, deleted: !!st.deleted, conflict: clone(st.conflict || null),
      pulled: st.pulled || null, uploading: st.uploading || undefined });
  });
  Object.keys(data.meta || {}).forEach(function (k) { meta.set(k, data.meta[k]); });

  var dirty = false, handle = null, backedUp = false, saveBtn = null, autosaveTimer = null;
  function markDirty() {
    dirty = true; paintSave();
    if (bridge && bridge.saveData) {
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(function () {
        try {
          if (bridge.saveData(JSON.stringify(serializeData()))) { dirty = false; paintSave(); }
        } catch (e) { /* Save button remains as manual retry */ }
      }, 400);
    }
  }
  function paintSave() {
    if (!saveBtn) return;
    /* Obvious but not nagging: synced-down changes live only in memory until Save,
       so the button says so in words and colour until they are written into the file. */
    saveBtn.textContent = dirty ? 'Save • unsaved' : 'Saved';
    saveBtn.style.background = dirty ? '#b45309' : '';
    saveBtn.style.color = dirty ? '#fff' : '';
    saveBtn.title = dirty ? 'Unsaved changes (including anything just synced down) — save into this file (Ctrl+S)' : 'All changes saved into this file';
  }

  U.store = {
    get: function (path) { return Promise.resolve(clone(files.get(keyOf(path)))); },
    put: function (rec) {
      if (!rec || !rec.path) return Promise.reject(new Error('path required'));
      rec.key = keyOf(rec.path); files.set(rec.key, clone(rec)); markDirty();
      return Promise.resolve();
    },
    remove: function (path) { files.delete(keyOf(path)); markDirty(); return Promise.resolve(); },
    list: function (prefix) {
      var k = keyOf(prefix || '');
      return Promise.resolve(Array.from(files.values()).filter(function (r) { return r.key.indexOf(k) === 0; }).map(clone));
    },
    mutateFile: function (path, update) {
      var key = keyOf(path), next;
      try {
        next = update(clone(files.get(key)));
        if (next === null) { files.delete(key); markDirty(); }
        else if (next !== undefined) { next.key = key; files.set(key, clone(next)); markDirty(); }
      } catch (e) { return Promise.reject(e); }
      return Promise.resolve(next);
    },
    dirty: function () { return Promise.resolve(Array.from(files.values()).filter(function (r) { return r.dirty; }).map(clone)); },
    counts: function () {
      var d = Array.from(files.values()).filter(function (r) { return r.dirty; });
      return Promise.resolve({ waiting: d.length, conflicts: d.filter(function (r) { return !!r.conflict; }).length });
    },
    dirtyCount: function () { return Promise.resolve(Array.from(files.values()).filter(function (r) { return r.dirty; }).length); },
    getMeta: function (k) { return Promise.resolve(clone(meta.get(k))); },
    setMeta: function (k, v) { meta.set(k, clone(v)); markDirty(); return Promise.resolve(); },
    addQueue: function (item) { queue.push(clone(item)); markDirty(); return Promise.resolve(queue.length); },
    queueAll: function () { return Promise.resolve(clone(queue)); },
    queueRemove: function (id) { queue = queue.filter(function (q) { return q.id !== id; }); markDirty(); return Promise.resolve(); },
    clear: function () { files.clear(); meta.clear(); queue = []; markDirty(); return Promise.resolve(); },
    logoutState: function () {
      /* Disconnecting a store never wipes the local copy here: the file/app is
         the user's own copy and stays fully usable signed out. */
      var edits = Array.from(files.values()).filter(function (r) { return r.dirty; }).length;
      return Promise.resolve({ edits: edits, recordings: queue.length, key: 'single', cleared: false });
    },
    persist: function () { return Promise.resolve(true); }
  };

  function serializeData() {
    var outMeta = {};
    meta.forEach(function (v, k) {
      /* Tokens never enter the data block: it is copied and shared. Sign-in
         state lives on the device only (native storage in the Android app). */
      if (/token|secret|password/i.test(k)) return;
      outMeta[k] = v;
    });
    return { format: FORMAT, app: 'ultima-single', savedAt: new Date().toISOString(),
      files: Array.from(files.values()).map(function (r) {
        return { path: r.path, content: r.content, state: {
          revs: clone(r.revs || {}), sv: clone(r.sv || {}), v: r.v || 1,
          dirty: !!r.dirty, deleted: !!r.deleted, conflict: clone(r.conflict || null),
          pulled: r.pulled || null, uploading: r.uploading || null } };
      }),
      meta: outMeta, queue: clone(queue) };
  }

  /* Before the first OneDrive sync, drop seed files the user never touched so
     the welcome set is not uploaded into their real account and the seed
     home-tabs do not fight the real ones. Anything edited or added stays and
     merges/conflicts through the normal sync rules. */
  function dropUntouchedSeed() {
    var removed = 0;
    seed().forEach(function (f) {
      var r = files.get(keyOf(f.path));
      if (r && !r.deleted && r.content === f.content && !Object.keys(r.revs || {}).length) {
        files.delete(keyOf(f.path)); removed++;
      }
    });
    if (removed) markDirty();
    return removed;
  }

  /* Regenerate this document with a fresh data block. The live DOM is cloned and
     reset to its just-opened state so saved view state never leaks into the file. */
  function buildHtml() {
    var root = document.documentElement.cloneNode(true);
    var b = root.querySelector('#ultima-single-data');
    if (!b) throw new Error('data block missing; refusing to save a file without its data');
    b.textContent = JSON.stringify(serializeData()).replace(/<\//g, '<\\/');
    ['#view', '#pathbox'].forEach(function (sel) {
      var n = root.querySelector(sel); if (n) n.innerHTML = '';
    });
    ['#pop', '#sets'].forEach(function (sel) {
      var n = root.querySelector(sel); if (n) { n.innerHTML = ''; n.hidden = true; }
    });
    var badge = root.querySelector('#bellbadge'); if (badge) { badge.hidden = true; badge.textContent = '0'; }
    var ui = root.querySelector('#ultima-single-ui'); if (ui) ui.remove();
    var t = root.querySelector('title'); if (t) t.textContent = 'Ultima (single file)';
    root.querySelectorAll('.upd,.ptr').forEach(function (n) { n.remove(); });
    return '<!doctype html>\n' + root.outerHTML + '\n';
  }

  function download(html, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  async function save() {
    if (U.outline && U.outline.flushAndCheck) await U.outline.flushAndCheck();
    if (bridge && bridge.saveData) {
      clearTimeout(autosaveTimer);
      if (!bridge.saveData(JSON.stringify(serializeData()))) throw new Error('Android storage write failed');
      dirty = false; paintSave();
      return true;
    }
    var html = buildHtml();
    if (!handle && window.showSaveFilePicker) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName: 'Ultima.html',
          types: [{ description: 'Ultima single file', accept: { 'text/html': ['.html'] } }] });
      } catch (e) { if (e && e.name === 'AbortError') return false; handle = null; }
    }
    if (handle) {
      /* One recoverable copy of the previous file content per session, before the
         first overwrite. createWritable itself writes to a swap file and only
         commits on close, so a crash mid-write leaves the original intact. */
      if (!backedUp) {
        try {
          var prev = await (await handle.getFile()).text();
          if (prev && prev.indexOf('ultima-single-data') >= 0) {
            download(prev, 'Ultima-backup-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.html');
          }
        } catch (e) { /* backup is best-effort; the swap-file write still guards the original */ }
        backedUp = true;
      }
      var w = await handle.createWritable();
      await w.write(html);
      await w.close();
    } else {
      download(html, 'Ultima.html');
    }
    dirty = false; paintSave();
    return true;
  }

  /* The file is the account: editing is allowed with no sign-in, and no remote
     is active, so the sync engine has nothing to talk to. */
  if (U.session) {
    var realSignedIn = U.session.signedIn;
    U.session.signedIn = function () { return true; };   /* editing never needs an account here */
    U.session.cloudSignedIn = realSignedIn;              /* a store is actually connected */
  }

  U.singleFile = { save: save, isDirty: function () { return dirty; },
    serializeData: serializeData, buildHtml: buildHtml, FORMAT: FORMAT,
    android: !!bridge, dropUntouchedSeed: dropUntouchedSeed };

  /* Save button in the header + Ctrl/Cmd+S + leave warning. */
  var hright = document.getElementById('hright');
  if (hright) {
    saveBtn = document.createElement('button');
    saveBtn.id = 'ultima-single-ui';
    saveBtn.type = 'button';
    saveBtn.className = 'rbtn';
    saveBtn.style.cssText = 'width:auto;padding:0 12px;font-size:14px';
    saveBtn.onclick = function () {
      saveBtn.disabled = true;
      save().catch(function (e) { alert('Save failed: ' + (e && e.message || e)); })
        .finally(function () { saveBtn.disabled = false; paintSave(); });
    };
    hright.insertBefore(saveBtn, hright.firstChild);
    paintSave();
  }
  addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(); }
  });
  addEventListener('beforeunload', function (e) {
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });
})();
