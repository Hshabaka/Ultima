/* Ultima sync engine, data API for views, and status.

   Approved strategy:
   1. The stores (Dropbox, OneDrive) are the source. Every file remembers, per store, the "rev" it was last based on.
      We compare revs, never times and never the device clock.
   2. A cycle is: pull from every connected store, then push to every connected store. It never runs twice at once and never throws.
      A store that fails (offline, signed out) never stops the other one.
   3. Pull never overwrites a file that has changes the store has not received.
   4. Push is conditional on the rev: the store refuses instead of overwriting (see dropbox.js, onedrive.js).
   5. A change that reaches one store is sent on to the other, so the stores act as one.
   6. If a store has a newer version of a file the user edited, the user chooses:
        Use <store> version  (theirs replaces mine here; mine is kept on this device for 5 days)
        Use my version       (mine replaces theirs in that store; checked against the version they saw)
        Decide later         (nothing changes; that file waits; asked again next time the app opens)
      A store that holds the same text as this device is not a conflict.
   7. Deletes are never silent: a delete that meets a changed file, or an edit that meets a deleted file, is a choice too.
   8. Files are independent: a problem with one file never blocks the others.
   9. Offline is normal: edits stay on the device (dirty) and go when the connection is back. */
(function () {
  'use strict';
  var U = window.Ultima, store = U.store;

  /* ============ Part 6: status, in one place ============ */
  var S = U.sync = {
    status: { phase: 'idle', lastOk: null, kind: null, error: null, store: null, waiting: 0, conflicts: 0, progress: null },
    listeners: [], timer: null, running: null, asked: {}
  };

  S.onChange = function (fn) { S.listeners.push(fn); };

  function setStatus(patch) {
    for (var k in patch) S.status[k] = patch[k];
    S.listeners.forEach(function (f) { try { f(S.status); } catch (e) { /* a listener must not break sync */ } });
  }

  async function recount() {
    setStatus(await store.counts());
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
      var nm = s.store || 'Dropbox';
      var m = {
        network: 'No connection. Your edits stay on this device and sync later.',
        auth: nm + ' sign-in expired. Log out and sign in again.',
        scope: 'The ' + nm + ' app has no permission for files.' + (nm === 'Dropbox' ? ' Check its permissions in the Dropbox console.' : ''),
        limit: nm + ' asked to slow down. Trying again soon.'
      }[s.kind] || 'Sync failed. Trying again soon.';
      return m + extra;
    }
    if (s.lastOk) return 'Synced ' + new Date(s.lastOk).toLocaleTimeString() + extra;
    return extra ? extra.slice(3) : '';
  };

  /* ============ Records: what each store knows ============ */
  function synced(rec, id) { return !!rec.sv && rec.sv[id] === rec.v; }
  function setConflict(rec, id, c) { rec.conflict = rec.conflict || {}; rec.conflict[id] = c; }
  function dropConflict(rec, id) { if (rec.conflict) delete rec.conflict[id]; }
  function activeIds() { return U.session.active().map(function (r) { return r.id; }); }

  /* Recompute dirty (some connected store is behind) and conflict (only for connected stores). */
  function settle(rec) {
    var act = activeIds();
    rec.dirty = act.some(function (id) { return !synced(rec, id); });
    if (rec.conflict) {
      var any = false;
      for (var k in rec.conflict) { if (act.indexOf(k) < 0) delete rec.conflict[k]; else any = true; }
      if (!any) rec.conflict = null;
    }
    return rec;
  }

  function finishRecord(rec) {
    settle(rec);
    return rec.deleted && !rec.dirty && !rec.uploading ? null : rec;
  }

  /* The connected stores that still hold this file. */
  function holders(rec) {
    var act = activeIds();
    return Object.keys(rec.revs || {}).filter(function (id) { return rec.revs[id] && act.indexOf(id) >= 0; });
  }

  /* A store no longer has this file and this device has no edits for it: the delete wins, and goes on to the other stores. */
  function dropHere(id, rec) {
    delete rec.revs[id];
    if (!holders(rec).length && !rec.uploading) return null;
    rec.deleted = true; rec.v = (rec.v || 0) + 1; rec.sv[id] = rec.v;
    return finishRecord(rec);
  }

  /* A store connected or disconnected: every file is checked again for what each connected store still needs. */
  S.activeSet = async function () {
    var now = activeIds().sort().join(','), was = await store.getMeta('active');
    if (was === now) return;
    var all = await store.list('');
    for (var i = 0; i < all.length; i++) {
      await store.mutateFile(all[i].path, function (r) { if (r) return finishRecord(r); });
    }
    await store.setMeta('active', now);
    await recount();
  };

  /* One store was disconnected on this device: forget what it knew about every file. */
  S.forget = async function (id) {
    var all = await store.list('');
    for (var i = 0; i < all.length; i++) {
      await store.mutateFile(all[i].path, function (r) {
        if (!r) return;
        delete r.revs[id]; delete r.sv[id]; dropConflict(r, id);
        if (r.uploading === id) delete r.uploading;
        return finishRecord(r);
      });
    }
    await store.setMeta('cursor.' + id, null);
    await store.setMeta('sig.' + id, null);
    S.asked = {};
  };

  /* ============ Data API: what views use to read and write content ============ */
  /* Paths are relative to the app folder, one folder per page, one small JSON file per item:
     "/nodes/<id>.json". Views never talk to a store; they call these and sync does the rest. */
  function isSynced(path) { return /\.json$/i.test(path); }

  async function changeFile(path, edit) {
    if (!isSynced(path)) throw new Error('only .json files are synced');
    var result = await store.mutateFile(path, function (r) {
      if (!U.session.signedIn()) throw new Error('Sign in before editing');
      var next = edit(r && !r.deleted ? r.content : null);
      if (next === undefined || (next === null && (!r || r.deleted))) return;
      if (next === null && !r.uploading && !Object.values(r.revs).some(Boolean)) return null;
      r = r || { path: path, revs: {}, sv: {}, pulled: null, v: 0 };
      r.deleted = next === null;
      if (next !== null) r.content = next;
      r.v = (r.v || 0) + 1;
      return finishRecord(r);
    });
    if (result !== undefined) { S.soon(); scheduleCounts(); }
    return result;
  }

  var countTimer;
  function scheduleCounts() {
    clearTimeout(countTimer);
    countTimer = setTimeout(function () { recount().catch(function () {}); }, 100);
  }

  U.data = {
    read: function (path) { return store.get(path).then(function (r) { return r && !r.deleted ? r.content : null; }); },
    list: function (prefix) { return store.list(prefix).then(function (a) { return a.filter(function (r) { return !r.deleted; }); }); },
    change: changeFile,
    save: function (path, text) { return changeFile(path, function () { return text; }); },
    remove: async function (path) { await changeFile(path, function () { return null; }); }
  };

  /* ============ Cycle ============ */
  S.run = function () {
    if (S.running) return S.running;
    S.running = Promise.resolve().then(run1).catch(function (e) {
      setStatus({ phase: 'error', kind: e && e.kind, error: e && e.message, progress: null });
    }).finally(function () { S.running = null; });
    return S.running;
  };

  /* One tab syncs at a time: a Web Lock serializes the cycle across tabs, so two open tabs never push
     the same files in parallel (the loser's cycle then runs right after and finds nothing to do).
     Without Web Locks the tab just runs its own cycle, as before. */
  function run1() {
    var body = function () { return runBody(); };
    if (navigator.locks && navigator.locks.request) return navigator.locks.request('ultima.sync', body);
    return body();
  }

  function runBody() {
    return (async function () {
      if (U.session.changing || !U.session.signedIn()) return;
      setStatus({ phase: 'syncing' });
      var err = null, failed = {};
      try {
        S.changed = false;
        await S.activeSet();
        var rs = U.session.active();
        for (var i = 0; i < rs.length; i++) {
          try { await pull(rs[i]); }
          catch (e) { failed[rs[i].id] = 1; err = err || { e: e, store: rs[i].name }; }
        }
        err = (await push(rs, failed)) || err;
      } catch (e) {
        err = err || { e: e, store: null };
      }
      if (S.changed) redraw();
      if (err) setStatus({ phase: err.e.kind === 'network' ? 'offline' : 'error', error: err.e.message, kind: err.e.kind, store: err.store, progress: null });
      else setStatus({ phase: 'idle', lastOk: Date.now(), error: null, kind: null, store: null });
      await recount();
    })();
  }

  /* Sync soon after an edit: wait 1 s after the last edit so typing is one push, not many. */
  S.soon = function () {
    clearTimeout(S.timer);
    S.timer = setTimeout(function () { if (U.runSync) U.runSync(); }, 1000);
  };

  /* Forget sync state (log out of everything). */
  S.stop = function () {
    clearTimeout(S.timer);
    clearTimeout(countTimer);
    S.asked = {};
    setStatus({ phase: 'idle', lastOk: null, error: null, kind: null, store: null, waiting: 0, conflicts: 0 });
  };

  /* A store no longer has this file. */
  async function remoteDeleted(R, rec) {
    var id = R.id;
    await store.mutateFile(rec.path, function (cur) {
      if (!cur || !cur.revs[id]) return;
      if (cur.deleted) { delete cur.revs[id]; cur.sv[id] = cur.v; dropConflict(cur, id); return finishRecord(cur); }
      if (!synced(cur, id)) { delete cur.revs[id]; setConflict(cur, id, { deleted: true }); return finishRecord(cur); }
      return dropHere(id, cur);
    });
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
  async function applyRemote(R, e) {
    var id = R.id, d;
    try { d = await R.api.download(e.path, { rev: e.rev, modified: e.modified }); }
    catch (x) { if (x.kind === 'notfound') return; throw x; }
    await store.mutateFile(e.path, function (rec) {
      if (!rec) {
        var sv = {}; sv[id] = 1;
        var revs = {}; revs[id] = d.rev;
        return finishRecord({ path: e.path, content: d.text, revs: revs, sv: sv, pulled: d.modified, v: 1 });
      }
      if (rec.deleted) {
        if (rec.uploading === id && rec.content === d.text) {
          /* A first upload may have succeeded just before a restart. Keep the tombstone and bind it to that revision. */
          rec.revs[id] = d.rev; delete rec.uploading;
        } else setConflict(rec, id, { rev: d.rev, modified: d.modified });
      } else if (d.text === rec.content || synced(rec, id)) {
        if (d.text !== rec.content) { rec.content = d.text; rec.v = (rec.v || 0) + 1; }
        rec.revs[id] = d.rev; rec.pulled = d.modified; rec.sv[id] = rec.v; dropConflict(rec, id);
        if (rec.uploading === id) delete rec.uploading;
      } else setConflict(rec, id, { rev: d.rev, modified: d.modified });
      return finishRecord(rec);
    });
  }

  async function pull(R) {
    var id = R.id, ck = 'cursor.' + id;
    var cursor = await store.getMeta(ck);
    if (cursor === undefined && id === 'dbx') cursor = await store.getMeta('cursor');   /* the first version kept it under one name */
    var res;
    try { res = await R.api.list(cursor); }
    catch (e) {
      if (e.kind !== 'reset') throw e;
      await store.setMeta(ck, null);                        /* the store lost our place: start from a full listing */
      res = await R.api.list(null);
    }
    /* A store that lists everything each time sends a signature: same signature, nothing changed. */
    if (res.sig && res.sig === await store.getMeta('sig.' + id)) return;
    var seen = {}, need = [];
    for (var i = 0; i < res.entries.length; i++) {
      var e = res.entries[i], rec = await store.get(e.path);
      if (e.tag === 'deleted') {
        if (e.folder) {                                     /* a folder went away: every file under it did */
          var under = await store.list(e.path + '/');
          for (var k = 0; k < under.length; k++) if (under[k].revs[id]) { S.changed = true; await remoteDeleted(R, under[k]); }
        } else if (rec && rec.revs[id]) { S.changed = true; await remoteDeleted(R, rec); }
        continue;
      }
      seen[e.path.toLowerCase()] = 1;
      if (rec && rec.revs[id] === e.rev) continue;          /* nothing new */
      need.push(e); S.changed = true;
    }
    /* Download in batches: a big first pull is parallel requests, not one long line.
       Progress goes through the status, so Settings can show "Syncing 12 of 340". */
    var done = 0;
    if (need.length) setStatus({ progress: { done: 0, total: need.length } });
    for (var j = 0; j < need.length; j += BATCH) {
      var settled = await Promise.allSettled(need.slice(j, j + BATCH).map(function (e) {
        return applyRemote(R, e).then(function () {
          done++;
          setStatus({ progress: { done: done, total: need.length } });
        });
      }));
      var failed = settled.find(function (result) { return result.status === 'rejected'; });
      if (failed) throw failed.reason;
    }
    if (need.length) setStatus({ progress: null });
    if (res.full && res.cursor) {                           /* after a full listing, files the store did not list are gone */
      var local = await store.list('');
      for (var m = 0; m < local.length; m++) {
        var l = local[m];
        if (seen[l.key] || !l.revs[id]) continue;
        S.changed = true;
        await remoteDeleted(R, l);
      }
    }
    if (res.cursor) {
      await store.setMeta(ck, res.cursor);
      if (id === 'dbx' && !cursor && U.onDropboxCursorReady) U.onDropboxCursorReady();
    }
    if (res.sig) await store.setMeta('sig.' + id, res.sig);
  }

  /* Send what each connected store is missing. One store at a time; inside a store, up to 4 files at once.
     Every file still carries its own version check. A store that fails stops getting new files. Returns the first error, or null. */
  var PARALLEL = 4;
  async function push(rs, failed) {
    var recs = (await store.dirty()).filter(function (r) { return r.dirty && !r.conflict; });   /* a file in conflict waits; the others go on */
    var err = null;
    for (var j = 0; j < rs.length; j++) {
      var R = rs[j], next = 0;
      if (failed[R.id]) continue;
      var worker = async function () {
        while (!failed[R.id] && next < recs.length) {
          var rec = recs[next++];
          try { await pushOne(R, rec.path); }
          catch (e) { failed[R.id] = 1; err = err || { e: e, store: R.name }; }
        }
      };
      var ws = [];
      for (var k = 0; k < Math.min(PARALLEL, recs.length); k++) ws.push(worker());
      await Promise.all(ws);
    }
    return err;
  }

  async function pushOne(R, path) {
    var id = R.id, r;
    await store.mutateFile(path, function (cur) {
      if (!cur || cur.conflict || synced(cur, id)) return;
      r = cur;
      if (!cur.deleted && !cur.revs[id]) { cur.uploading = id; return cur; }
    });
    if (!r) return;
    var v0 = r.v, rev = r.revs[id] || null;
    await store.setMeta('sig.' + id, null);
    try {
      if (r.deleted) {
        if (rev) await R.api.remove(r.path, rev);
        else if (r.uploading === id) {
          var existing = await R.api.meta(r.path);
          if (existing) { var changed = new Error('File changed during upload'); changed.kind = 'conflict'; throw changed; }
        }
        await store.mutateFile(path, function (cur) {
          if (!cur || (cur.revs[id] || null) !== rev) return;
          delete cur.revs[id];
          if (cur.uploading === id) delete cur.uploading;
          if (cur.v === v0) cur.sv[id] = v0;
          return finishRecord(cur);
        });
      } else {
        var m = await R.api.upload(r.path, r.content, rev);
        await store.mutateFile(path, function (cur) {
          if (!cur || (cur.revs[id] || null) !== rev) return;
          cur.revs[id] = m.rev; cur.pulled = m.modified;
          if (cur.uploading === id) delete cur.uploading;
          if (cur.v === v0) cur.sv[id] = v0;
          return finishRecord(cur);
        });
      }
    } catch (e) {
      if (e.kind !== 'conflict' && e.kind !== 'notfound' && !(r.deleted && e.kind === 'api')) throw e;
      var remote = await R.api.meta(r.path), d = null;
      if (remote && r.deleted && remote.rev === rev) throw e;
      if (remote && !r.deleted) {
        try { d = await R.api.download(r.path); } catch (x) { if (x.kind !== 'notfound') throw x; }
      }
      await store.mutateFile(path, function (cur) {
        if (!cur || (cur.revs[id] || null) !== rev) return;
        if (cur.uploading === id) delete cur.uploading;
        if (!remote) {
          delete cur.revs[id];
          if (cur.deleted) { if (cur.v === v0) cur.sv[id] = cur.v; }
          else if (rev) setConflict(cur, id, { deleted: true });
        } else if (d && d.text === cur.content) {
          cur.revs[id] = d.rev; cur.pulled = d.modified;
          if (!cur.deleted) cur.sv[id] = cur.v;
        } else setConflict(cur, id, { rev: remote.rev, modified: remote.modified });
        return finishRecord(cur);
      });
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

  function sameChoice(cur, rec, id) {
    var a = cur && cur.conflict && cur.conflict[id], b = rec.conflict[id];
    return !!a && cur.v === rec.v && !!a.deleted === !!b.deleted && a.rev === b.rev;
  }

  async function useStore(R, rec) {
    var id = R.id, c = rec.conflict[id], d;
    if (!c.deleted) {
      d = await R.api.download(rec.path);
      if (d.rev !== c.rev) { var e = new Error('Remote version changed'); e.kind = 'conflict'; throw e; }
    } else if (await R.api.meta(rec.path)) {
      var changed = new Error('Remote file returned'); changed.kind = 'conflict'; throw changed;
    }
    await keepBackup(rec);
    return (await store.mutateFile(rec.path, function (cur) {
      if (!sameChoice(cur, rec, id)) return;
      dropConflict(cur, id);
      if (c.deleted) return dropHere(id, cur);
      cur.content = d.text; cur.revs[id] = d.rev; cur.pulled = d.modified; cur.deleted = false;
      cur.v = (cur.v || 0) + 1; cur.sv[id] = cur.v;
      return finishRecord(cur);
    })) !== undefined;
  }

  async function useMine(R, rec) {
    var id = R.id, c = rec.conflict[id], m;
    await store.setMeta('sig.' + id, null);
    if (!sameChoice(await store.get(rec.path), rec, id)) return false;
    if (rec.deleted) {
      if (!c.rev) return false;
      await R.api.remove(rec.path, c.rev);
    } else m = await R.api.upload(rec.path, rec.content, c.deleted ? null : c.rev);
    return (await store.mutateFile(rec.path, function (cur) {
      if (!cur || !cur.conflict || !cur.conflict[id] || cur.conflict[id].rev !== c.rev || !!cur.conflict[id].deleted !== !!c.deleted) return;
      if (m) { cur.revs[id] = m.rev; cur.pulled = m.modified; }
      else delete cur.revs[id];
      if (cur.uploading === id) delete cur.uploading;
      dropConflict(cur, id);
      if (cur.v === rec.v) cur.sv[id] = cur.v;
      return finishRecord(cur);
    })) !== undefined;
  }

  /* Ask about files in conflict, one at a time. force = also ask again about files marked "Decide later". */
  var reviewing = false;
  S.review = async function (force) {
    if (reviewing || U.session.changing || U.modal.isOpen()) return;
    reviewing = true;
    try { return await reviewFiles(force); } finally { reviewing = false; }
  };
  async function reviewFiles(force) {                           /* never cover another window; asked next time */
    var items = [];
    (await store.dirty()).forEach(function (r) {
      if (!r.conflict) return;
      Object.keys(r.conflict).forEach(function (id) {
        if (U.session.get(id) && (force || !S.asked[r.key + '|' + id])) items.push({ path: r.path, id: id });
      });
    });
    var shown = 0, resolved = false;
    for (var i = 0; i < items.length; i++) {
      var R = U.session.get(items[i].id), rec = await store.get(items[i].path);
      if (U.session.changing || U.modal.isOpen()) return;
      if (!R || !R.auth.signedIn() || !rec || !rec.conflict || !rec.conflict[R.id]) continue;
      shown++;
      S.asked[rec.key + '|' + R.id] = 1;
      var nm = R.name, name = rec.path.replace(/^\//, ''), count = items.length > 1 ? ' (' + (i + 1) + ' of ' + items.length + ')' : '';
      var what = rec.conflict[R.id].deleted ? '"' + name + '" was deleted on ' + nm + ', but you changed it here.'
        : rec.deleted ? '"' + name + '" changed on ' + nm + ' after you deleted it here.'
        : 'A newer version of "' + name + '" exists on ' + nm + '.';
      var answer = await U.modal.ask('Newer version on ' + nm + count,
        what + '\n\nUse ' + nm + ' version: ' + nm + '\'s replaces yours here. Yours is kept on this device for 5 days.\n' +
        'Use my version: yours replaces the one on ' + nm + '.\nDecide later: nothing changes.',
        [{ label: 'Use ' + nm + ' version', value: 'store' }, { label: 'Use my version', value: 'mine' }, { label: 'Decide later', value: 'later', primary: true }],
        'later');
      if (answer === 'later') continue;
      try {
        if (U.session.changing) break;
        var act = async function () {
          if (U.session.changing || !R.auth.signedIn() || !sameChoice(await store.get(rec.path), rec, R.id)) return false;
          return answer === 'store' ? useStore(R, rec) : useMine(R, rec);
        };
        var applied = await (navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.sync', act) : act());
        if (!applied) delete S.asked[rec.key + '|' + R.id];
        else resolved = true;
      } catch (e) {
        if (e.kind === 'conflict' || e.kind === 'notfound') {
          delete S.asked[rec.key + '|' + R.id];
          try {
            var now = await R.api.meta(rec.path);
            await store.mutateFile(rec.path, function (cur) {
              if (!sameChoice(cur, rec, R.id)) return;
              setConflict(cur, R.id, now ? { rev: now.rev, modified: now.modified } : { deleted: true });
              return finishRecord(cur);
            });
          } catch (x) { setStatus({ phase: 'error', error: x.message, kind: x.kind, store: R.name }); }
        } else setStatus({ phase: e.kind === 'network' ? 'offline' : 'error', error: e.message, kind: e.kind, store: R.name });
      }
    }
    await recount();
    if (resolved && U.runSync) U.runSync(force === true);
    return shown;
  }

  /* ============ Check: does each store hold exactly what this device holds? (read only) ============ */
  /* -> [{ name, total, ok, waiting, missing, differ, extra, error }] one per connected store.
     Files with changes still waiting to go are counted as "waiting", not as a difference. */
  S.verify = async function () {
    var recs = (await store.list('')).filter(function (r) { return !r.deleted; }), out = [], rs = U.session.active();
    for (var i = 0; i < rs.length; i++) {
      var R = rs[i], o = { name: R.name, total: recs.length, ok: 0, waiting: 0, missing: 0, differ: 0, extra: 0, error: null };
      try {
        var l = await R.api.list(null), have = {}, keys = {};
        l.entries.forEach(function (e) { if (e.tag === 'file') have[e.path.toLowerCase()] = e; });
        var todo = [];
        recs.forEach(function (r) {
          keys[r.key] = 1;
          if (r.dirty || r.conflict) o.waiting++;
          else if (!have[r.key]) o.missing++;
          else todo.push(r);
        });
        Object.keys(have).forEach(function (k) { if (!keys[k]) o.extra++; });
        for (var j = 0; j < todo.length; j += BATCH) {
          await Promise.all(todo.slice(j, j + BATCH).map(async function (r) {
            var d = await R.api.download(have[r.key].path);
            if (d.text === r.content) o.ok++; else o.differ++;
          }));
        }
      } catch (e) { o.error = e.message; }
      out.push(o);
    }
    return out;
  };
})();
