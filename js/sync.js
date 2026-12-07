/* Ultima sync engine (part 3), data API for views, and status (part 6).

   Approved strategy:
   1. Dropbox is the source. Every file remembers the Dropbox "rev" it was last based on.
      We compare revs, never times and never the device clock.
   2. A cycle is: pull, then push. It never runs twice at once and never throws.
   3. Pull never overwrites a file that has unsynced edits.
   4. Push is conditional on the rev: Dropbox refuses instead of overwriting (see dropbox.js upload).
   5. If Dropbox has a newer version of a file the user edited, the user chooses:
        Use Dropbox version  (theirs replaces mine here; mine is kept on this device for 5 days)
        Use my version       (mine replaces theirs on Dropbox; checked against the version they saw)
        Decide later         (nothing changes; that file waits; asked again next time the app opens)
   6. Deletes are never silent: a delete that meets a changed file, or an edit that meets a deleted file, is a choice too.
   7. Files are independent: a problem with one file never blocks the others.
   8. Offline is normal: edits stay on the device (dirty) and go when the connection is back. */
(function () {
  'use strict';
  var U = window.Ultima, store = U.store, dbx = U.dbx;

  /* ============ Part 6: status, in one place ============ */
  var S = U.sync = {
    status: { phase: 'idle', lastOk: null, kind: null, error: null, waiting: 0, conflicts: 0, progress: null },
    listeners: [], timer: null, running: null, asked: {}
  };

  S.onChange = function (fn) { S.listeners.push(fn); };

  function setStatus(patch) {
    for (var k in patch) S.status[k] = patch[k];
    S.listeners.forEach(function (f) { try { f(S.status); } catch (e) { /* a listener must not break sync */ } });
  }

  async function recount() {
    var all = await store.list('');
    setStatus({
      waiting: all.filter(function (r) { return r.dirty; }).length,
      conflicts: all.filter(function (r) { return r.conflict; }).length
    });
  }
  S.recount = recount;

  /* The one sentence shown in Settings. */
  S.text = function () {
    var s = S.status, n;
    if (s.phase === 'syncing') return s.progress && s.progress.total ? 'Syncing ' + s.progress.done + ' of ' + s.progress.total : 'Syncing';
    var extra = '';
    if (s.waiting) { n = s.waiting; extra += ' \u00b7 ' + n + (n === 1 ? ' edit' : ' edits') + ' waiting'; }
    if (s.conflicts) { n = s.conflicts; extra += ' \u00b7 ' + n + (n === 1 ? ' file needs' : ' files need') + ' your choice'; }
    if (s.phase === 'error' || s.phase === 'offline') {
      var m = {
        network: 'No connection. Your edits stay on this device and sync later.',
        auth: 'Dropbox sign-in expired. Log out and sign in again.',
        scope: 'The Dropbox app has no permission for files. Check its permissions in the Dropbox console.',
        limit: 'Dropbox asked to slow down. Trying again soon.'
      }[s.kind] || 'Sync failed. Trying again soon.';
      return m + extra;
    }
    if (s.lastOk) return 'Synced ' + new Date(s.lastOk).toLocaleTimeString() + extra;
    return extra ? extra.slice(3) : '';
  };

  /* ============ Data API: what views use to read and write content ============ */
  /* Paths are relative to the app folder, one folder per page, one small JSON file per item:
     "/lists/groceries.json". Views never talk to Dropbox; they call these and sync does the rest. */
  U.data = {
    read: function (path) { return store.get(path).then(function (r) { return r && !r.deleted ? r.content : null; }); },
    list: function (prefix) { return store.list(prefix).then(function (a) { return a.filter(function (r) { return !r.deleted; }); }); },
    save: async function (path, text) {
      if (!dbx.isSynced(path)) throw new Error('only .json files are synced');
      var r = (await store.get(path)) || { path: path, rev: null, pulled: null, v: 0 };
      r.content = text; r.dirty = true; r.deleted = false; r.v = (r.v || 0) + 1;
      await store.put(r);
      await recount();
      S.soon();
      return r;
    },
    remove: async function (path) {
      var r = await store.get(path);
      if (!r) return;
      if (!r.rev) await store.remove(path);                 /* never reached Dropbox: just forget it */
      else { r.deleted = true; r.dirty = true; r.v = (r.v || 0) + 1; await store.put(r); }
      await recount();
      S.soon();
    }
  };

  /* ============ Cycle ============ */
  S.run = function () {
    if (S.running) return S.running;
    S.running = (async function () {
      setStatus({ phase: 'syncing' });
      try {
        S.changed = false;
        await pull();
        await push();
        if (S.changed) redraw();
        setStatus({ phase: 'idle', lastOk: Date.now(), error: null, kind: null });
      } catch (e) {
        setStatus({ phase: e.kind === 'network' ? 'offline' : 'error', error: e.message, kind: e.kind });
      }
      await recount();
      S.running = null;
    })();
    return S.running;
  };

  /* Sync soon after an edit: wait 2 s after the last edit so typing is one push, not many. */
  S.soon = function () {
    clearTimeout(S.timer);
    S.timer = setTimeout(function () { if (U.runSync) U.runSync(); }, 2000);
  };

  /* Forget sync state (log out). */
  S.stop = function () {
    clearTimeout(S.timer);
    S.asked = {};
    setStatus({ phase: 'idle', lastOk: null, error: null, kind: null, waiting: 0, conflicts: 0 });
  };

  /* A file Dropbox no longer has (or a folder that was deleted). */
  async function remoteDeleted(rec) {
    if (!rec.dirty || rec.deleted) await store.remove(rec.path);   /* untouched here, or deleted on both sides */
    else { rec.conflict = { deleted: true }; await store.put(rec); }  /* I edited it, Dropbox deleted it */
  }

  /* Files changed by another device: draw the open screen again. Not while a field is being typed in:
     then it waits until the cursor leaves the field. */
  function typing() {
    var a = document.activeElement;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
  }
  function redraw() {
    if (!U.refresh) return;
    if (!typing()) { U.refresh(); return; }
    if (S.waitingRedraw) return;
    S.waitingRedraw = true;
    document.addEventListener('focusout', function f() {
      document.removeEventListener('focusout', f, true);
      setTimeout(function () { S.waitingRedraw = false; if (typing()) redraw(); else U.refresh(); }, 400);
    }, true);
  }

  /* How many files are downloaded at once during a pull. */
  var BATCH = 6;

  /* Take one remote file: download it, then decide against the freshest local record
     (re-read after the download: the user may have edited while it was in flight). */
  async function applyRemote(e) {
    var d;
    try { d = await dbx.download(e.path); }
    catch (x) { if (x.kind === 'notfound') return; throw x; }
    var rec = await store.get(e.path);
    if (rec && rec.deleted) {                             /* I deleted it, Dropbox has a newer version */
      rec.conflict = { rev: e.rev, modified: e.modified };
      await store.put(rec);
      return;
    }
    if (!rec || !rec.dirty) {                             /* no edits here: take Dropbox's */
      await store.put({ path: e.path, content: d.text, rev: d.rev, pulled: d.modified, dirty: false, v: rec ? rec.v : 0 });
    } else if (d.text === rec.content) {                  /* both sides made the same edit */
      rec.rev = d.rev; rec.pulled = d.modified; rec.dirty = false; rec.conflict = null;
      await store.put(rec);
    } else {                                              /* both sides changed it: the user chooses */
      rec.conflict = { rev: d.rev, modified: d.modified };
      await store.put(rec);
    }
  }

  async function pull() {
    var cursor = await store.getMeta('cursor'), res;
    try { res = await dbx.list(cursor); }
    catch (e) {
      if (e.kind !== 'reset') throw e;
      await store.setMeta('cursor', null);                  /* Dropbox lost our place: start from a full listing */
      res = await dbx.list(null);
    }
    var seen = {}, need = [];
    for (var i = 0; i < res.entries.length; i++) {
      var e = res.entries[i], rec = await store.get(e.path);
      if (e.tag === 'deleted') {
        S.changed = true;
        if (e.folder) {                                     /* a folder went away: every file under it did */
          var under = await store.list(e.path + '/');
          for (var k = 0; k < under.length; k++) await remoteDeleted(under[k]);
        } else if (rec) await remoteDeleted(rec);
        continue;
      }
      seen[e.path.toLowerCase()] = 1;
      if (rec && rec.rev === e.rev) continue;               /* nothing new */
      need.push(e); S.changed = true;
    }
    /* Download in batches: a big first pull is parallel requests, not one long line.
       Progress goes through the status, so Settings can show "Syncing 12 of 340". */
    var done = 0;
    if (need.length) setStatus({ progress: { done: 0, total: need.length } });
    for (var j = 0; j < need.length; j += BATCH) {
      await Promise.all(need.slice(j, j + BATCH).map(function (e) {
        return applyRemote(e).then(function () {
          done++;
          setStatus({ progress: { done: done, total: need.length } });
        });
      }));
    }
    if (need.length) setStatus({ progress: null });
    if (res.full && res.cursor) {                           /* after a full listing, files Dropbox did not list are gone */
      var local = await store.list('');
      for (var m = 0; m < local.length; m++) {
        var l = local[m];
        if (seen[l.key] || !l.rev) continue;
        if (!l.dirty || l.deleted) await store.remove(l.path);
        else if (!l.conflict) { l.conflict = { deleted: true }; await store.put(l); }
      }
    }
    if (res.cursor) await store.setMeta('cursor', res.cursor);
  }

  async function push() {
    var recs = await store.list('');
    for (var i = 0; i < recs.length; i++) {
      if (recs[i].dirty && !recs[i].conflict) await pushOne(recs[i]);   /* a file in conflict waits; the others go on */
    }
  }

  async function pushOne(r) {
    var v0 = r.v;
    try {
      if (r.deleted) {
        await dbx.remove(r.path, r.rev);
        var c0 = await store.get(r.path);
        if (c0 && c0.v === v0) await store.remove(r.path);
      } else {
        var m = await dbx.upload(r.path, r.content, r.rev);
        var cur = await store.get(r.path);
        cur.rev = m.rev; cur.pulled = m.modified;
        if (cur.v === v0) cur.dirty = false;                /* edited again during the upload: stays dirty */
        await store.put(cur);
      }
    } catch (e) {
      if (e.kind !== 'conflict' && e.kind !== 'notfound' && !(r.deleted && e.kind === 'api')) throw e;
      /* Dropbox refused: look at what is there now. */
      var remote = await dbx.meta(r.path), cur2 = await store.get(r.path);
      if (!remote) {
        if (r.deleted) { await store.remove(r.path); return; }   /* already gone: the delete is done */
        cur2.conflict = { deleted: true };                       /* Dropbox deleted it, I edited it */
      } else if (r.deleted && remote.rev === r.rev) {
        throw e;                                                 /* nothing changed there, so this is another problem */
      } else {
        cur2.conflict = { rev: remote.rev, modified: remote.modified };
      }
      await store.put(cur2);
    }
  }

  /* ============ Conflict choices ============ */
  async function keepBackup(rec) {
    var list = (await store.getMeta('backups')) || [], now = Date.now();
    list.push({ path: rec.path, content: rec.content, deleted: !!rec.deleted, ts: now });
    list = list.filter(function (x) { return now - x.ts < 5 * 864e5; }).slice(-20);
    await store.setMeta('backups', list);
  }
  S.backups = function () { return store.getMeta('backups').then(function (b) { return b || []; }); };

  async function useDropbox(rec) {
    await keepBackup(rec);                                  /* my version stays on this device for 5 days */
    if (rec.conflict.deleted) { await store.remove(rec.path); return; }
    var d = await dbx.download(rec.path);
    await store.put({ path: rec.path, content: d.text, rev: d.rev, pulled: d.modified, dirty: false, v: (rec.v || 0) + 1 });
  }

  async function useMine(rec) {
    var c = rec.conflict;
    if (rec.deleted) { await dbx.remove(rec.path, c.rev); await store.remove(rec.path); return; }
    var m = await dbx.upload(rec.path, rec.content, c.deleted ? null : c.rev);   /* checked against the version the user saw */
    var cur = await store.get(rec.path);
    cur.rev = m.rev; cur.pulled = m.modified; cur.dirty = false; cur.conflict = null;
    await store.put(cur);
  }

  /* Ask about files in conflict, one at a time. force = also ask again about files marked "Decide later". */
  S.review = async function (force) {
    if (U.modal.isOpen()) return;                           /* never cover another window; asked next time */
    var all = (await store.list('')).filter(function (r) { return r.conflict && (force || !S.asked[r.key]); });
    for (var i = 0; i < all.length; i++) {
      var rec = await store.get(all[i].path);
      if (!rec || !rec.conflict) continue;
      S.asked[rec.key] = 1;
      var name = rec.path.replace(/^\//, ''), count = all.length > 1 ? ' (' + (i + 1) + ' of ' + all.length + ')' : '';
      var what = rec.conflict.deleted ? '"' + name + '" was deleted on Dropbox, but you changed it here.'
        : rec.deleted ? '"' + name + '" changed on Dropbox after you deleted it here.'
        : 'A newer version of "' + name + '" exists on Dropbox.';
      var answer = await U.modal.ask('Newer version on Dropbox' + count,
        what + '\n\nUse Dropbox version: Dropbox\'s replaces yours here. Yours is kept on this device for 5 days.\n' +
        'Use my version: yours replaces the one on Dropbox.\nDecide later: nothing changes.',
        [{ label: 'Use Dropbox version', value: 'dbx' }, { label: 'Use my version', value: 'mine' }, { label: 'Decide later', value: 'later', primary: true }],
        'later');
      if (answer === 'later') continue;
      try {
        if (answer === 'dbx') await useDropbox(rec); else await useMine(rec);
      } catch (e) {
        if (e.kind === 'conflict') {                        /* Dropbox changed again while the user was choosing: ask again */
          delete S.asked[rec.key];
          var now = await dbx.meta(rec.path).catch(function () { return null; }), cur = await store.get(rec.path);
          if (cur) { cur.conflict = now ? { rev: now.rev, modified: now.modified } : { deleted: true }; await store.put(cur); }
        } else setStatus({ phase: e.kind === 'network' ? 'offline' : 'error', error: e.message, kind: e.kind });
      }
    }
    await recount();
    if (all.length && U.runSync) U.runSync();
  };
})();
