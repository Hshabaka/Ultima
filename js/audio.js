/* Voice audio lives in the cloud only (Dropbox or OneDrive), never in the app's own storage.
   save    on stop: upload to every connected store and check the copy (by the store's hash, else a read-back). Not connected or the upload fails:
           the audio waits on this device (the 'queue' store) and is uploaded later by flush; it is only removed after the check passes.
   url     play: the audio is fetched into memory as a blob URL (the caller revokes it); nothing is kept.
   remove  delete from the stores and from the waiting list.
   flush   upload what waits; first moves audio saved by older versions (/records/ in the file store) into the waiting list. */
(function () {
  'use strict';
  var U = window.Ultima, store = U.store;
  var errs = {}, pend = {}, busy = null, again = false;

  /* Reader-first rollout (FORMAT.md, D09): readers here accept every
     supported extension and recover the real format from the line, the data
     URL, or the bytes. Writers still use the legacy .webm path — the only
     name the live version looks for — so a rollback or a mixed-version
     device keeps finding every recording; the actual type travels on the
     line (a.mime) and in the data URL, never by renaming existing bytes.
     Flip WRITE_TYPED_PATHS only in a later release, once this reader is the
     live version everywhere the data may be opened. */
  var WRITE_TYPED_PATHS = false;
  function path(id, mime) { return '/records/' + id + '.' + U.blob.extForMime(mime); }
  function writePath(id, mime) { return WRITE_TYPED_PATHS ? path(id, mime) : '/records/' + id + '.webm'; }
  /* The names a recording is known by: its typed name, then the legacy
     .webm name (one name when they coincide). */
  function knownPaths(id, mime) {
    var out = [], seen = {};
    [U.blob.extForMime(mime), 'webm'].forEach(function (ext) {
      if (!seen[ext]) { seen[ext] = 1; out.push('/records/' + id + '.' + ext); }
    });
    return out;
  }
  /* Where a recording may live, for reading: its known names first, then the
     remaining supported extensions (a typed file whose line lost its type
     is still found). Recovery never tries an unsupported extension.
     Deletion does not use this list blindly — see remove(). */
  function paths(id, mime) {
    var out = knownPaths(id, mime), seen = {};
    out.forEach(function (p) { seen[p] = 1; });
    U.blob.supportedExts.forEach(function (ext) {
      var p = '/records/' + id + '.' + ext;
      if (!seen[p]) { seen[p] = 1; out.push(p); }
    });
    return out;
  }
  function same(a, b) {
    var x = U.blob.toBytes(a), y = U.blob.toBytes(b);
    if (x.length !== y.length) return false;
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }

  /* The upload answer can prove the stored copy itself: Dropbox's content_hash (SHA-256 over the SHA-256 of
     each 4 MB piece, one piece for a memo) and OneDrive's sha256Hex. -> true/false, or null when no hash
     came back and the copy still needs the read-back check. */
  async function hashMatch(R, m, data) {
    if (!m || !m.hash || !window.crypto || !crypto.subtle) return null;
    var bytes = U.blob.toBytes(data), h;
    if (R.id === 'dbx') {
      var BS = 4 * 1024 * 1024, n = Math.max(1, Math.ceil(bytes.length / BS)), cat = new Uint8Array(32 * n);
      for (var i = 0; i < n; i++) cat.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice(i * BS, (i + 1) * BS))), i * 32);
      h = hex(await crypto.subtle.digest('SHA-256', cat));
    } else {
      h = hex(await crypto.subtle.digest('SHA-256', bytes));
    }
    return h === String(m.hash).toLowerCase();
  }

  /* Write to one store and check the copy: by hash when the upload answer carries one (no download), else by reading it back. */
  async function put(R, id, data) {
    var p = writePath(id, U.blob.mimeOf(data)), m;   /* gated: legacy name until the reader is live */
    try { m = await R.api.upload(p, data, null); }
    catch (e) {
      if (e.kind !== 'conflict') throw e;                    /* already there: replace it */
      var mm = await R.api.meta(p);
      m = await R.api.upload(p, data, mm && mm.rev);
    }
    var hm = await hashMatch(R, m, data);
    if (hm === true) return;
    if (hm === false) throw new Error('Upload check failed');
    var back = await R.api.download(p);
    if (!same(back.text, data)) throw new Error('Upload check failed');
  }

  function waiting() { return store.queueAll().then(function (a) { return a.filter(function (x) { return x.nid; }); }); }
  /* The newest waiting copy of a recording (queue order is arrival order):
     an older duplicate must never be played or exported over a re-record.
     Read-side only — nothing here drops or uploads a waiting copy. */
  function newestWaiting(id) {
    return waiting().then(function (a) {
      var hit = null;
      a.forEach(function (x) { if (x.nid === id) hit = x; });
      return hit;
    });
  }

  var CONFLICT = 'Two different copies of this recording exist in your cloud and neither is newer, so neither was played or exported. Nothing was deleted.';

  /* The two names one recording can be under at once: its typed name, then
     the legacy .webm name (one name when they coincide). A line that lost
     its type still pairs the legacy name with .m4a, the typed name a Safari
     recording gets; other extensions remain recovery-only (paths()). */
  function pairPaths(id, mime) {
    var typed = U.blob.supportedMime(mime) ? U.blob.extForMime(mime) : 'm4a';
    var out = [], seen = {};
    [typed, 'webm'].forEach(function (ext) {
      if (!seen[ext]) { seen[ext] = 1; out.push('/records/' + id + '.' + ext); }
    });
    return out;
  }

  /* Playback/export copy choice, read-only: this never deletes, uploads, or
     touches the waiting list. A waiting copy is the newest by definition.
     In the cloud, when both the typed and the legacy name exist (in one
     store or across stores), the copy with the newest store `modified`
     time is authoritative — a stale typed copy cannot shadow a newer
     legacy-named write, nor the reverse. When the copies cannot be ordered
     (equal or missing modified times) and their bytes differ, that is a
     conflict: surface it instead of silently playing/exporting either one;
     identical bytes are not a conflict. The other copy is left in place
     for the user to resolve. Only when neither pair name exists does
     recovery scan the remaining supported extensions, as before.
     -> { data } | { conflict: true } | { why } */
  async function readCopy(id, mime) {
    var w = await newestWaiting(id);
    if (w && w.data) return { data: w.data };
    var rs = liveStores();
    if (!rs.length) return { why: 'Connect Dropbox or OneDrive to play it.' };
    var pair = pairPaths(id, mime), found = [], offline = false, failed = false;
    for (var i = 0; i < rs.length; i++) {
      for (var j = 0; j < pair.length; j++) {
        try {
          var m = await rs[i].api.meta(pair[j]);
          if (m) found.push({ api: rs[i].api, path: pair[j], rank: j, store: i, modified: Date.parse(m.modified || '') });
        } catch (e) {
          if (e.kind === 'network') offline = true;
          else if (e.kind !== 'notfound') failed = true;
        }
      }
    }
    if (found.length) {
      var timed = found.filter(function (f) { return isFinite(f.modified); }), pool;
      if (timed.length === found.length) {
        var newest = Math.max.apply(null, found.map(function (f) { return f.modified; }));
        pool = found.filter(function (f) { return f.modified === newest; });
      } else {
        pool = found;   /* an untimed copy could be the newest: compare bytes */
      }
      pool.sort(function (a, b) { return a.rank - b.rank || a.store - b.store; });
      var datas = [];
      for (var k = 0; k < pool.length; k++) {
        try { datas.push((await pool[k].api.download(pool[k].path)).text); }
        catch (e) {
          /* The authoritative copy is unreadable: say so, never fall back
             silently to a copy already known to be older or unorderable. */
          return { why: e.kind === 'network' ? 'No connection. The audio is in your cloud.' : 'Could not load the audio.' };
        }
      }
      for (var d = 1; d < datas.length; d++) if (!same(datas[0], datas[d])) return { conflict: true };
      return { data: datas[0] };
    }
    var rest = paths(id, mime).filter(function (p) { return pair.indexOf(p) < 0; });
    for (var n = 0; n < rest.length; n++) {
      for (var s = 0; s < rs.length; s++) {
        try { return { data: (await rs[s].api.download(rest[n])).text }; }
        catch (e) {
          if (e.kind === 'network') offline = true;
          else if (e.kind !== 'notfound') failed = true;
        }
      }
    }
    return { why: offline ? 'No connection. The audio is in your cloud.'
      : failed ? 'Could not load the audio.' : 'The audio is not in your cloud.' };
  }

  async function moveOld() {
    /* Only supported audio extensions migrate; anything else is left alone. */
    var old = (await store.list('/records/')).filter(function (r) { return U.blob.mimeForPath(r.path) && !r.deleted && r.content; });
    for (var i = 0; i < old.length; i++) {
      var id = old[i].path.replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, '');
      /* A valid data URL is preserved exactly as stored — the legacy .webm
         name must not relabel MP4 bytes. Only a copy with no usable type is
         typed, from its bytes first, then its extension. */
      var data = String(old[i].content), best = U.blob.typeOf(data);
      if (best && best !== U.blob.supportedMime(U.blob.mimeOf(data))) data = U.blob.retype(data, best);
      else if (!best) data = U.blob.retype(data, U.blob.mimeForPath(old[i].path));
      await store.addQueue({ nid: id, data: data });   /* kept in the waiting list first, then dropped from the file store */
      await store.remove(old[i].path);
    }
    return old.length;
  }

  /* Update the notes already on screen (no redraw of the page): the text changes, and it goes away when the audio is in the cloud. */
  function paint() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-an]'), function (e) {
      var t = A.note(e.getAttribute('data-an'));
      if (t) e.textContent = t; else e.remove();
    });
  }

  /* Stores sync has paused (different account, empty folder, mass deletion) get no audio
     writes or reads either, until the user decides in Settings. */
  function liveStores() {
    return U.session.active().filter(function (r) { return !(U.sync && U.sync.isPaused(r.id)); });
  }
  function anyPaused() {
    return U.session.active().some(function (r) { return U.sync && U.sync.isPaused(r.id); });
  }

  /* One round: move old audio into the waiting list, upload everything that waits.  */
  async function round() {
    await moveOld();
    var items = await waiting(), rs = liveStores();
    items.forEach(function (x) { pend[x.nid] = 1; });
    for (var i = 0; i < items.length; i++) {
      var it = items[i], ok = rs.length > 0 && !anyPaused();
      errs[it.nid] = rs.length ? '' : 'Not in the cloud. Connect Dropbox or OneDrive in Settings.';
      for (var j = 0; j < rs.length; j++) {
        try { await put(rs[j], it.nid, it.data); }
        catch (e) { ok = false; errs[it.nid] = 'Not uploaded yet: ' + (e.kind === 'network' ? 'no connection' : e.message) + '. Kept on this phone.'; }
      }
      if (ok) { await store.queueRemove(it.id); delete errs[it.nid]; delete pend[it.nid]; }
    }
  }

  var A = U.audio = {
    /* Keep the audio on the device and return at once; the upload and check run in the background. */
    save: async function (id, data) {
      await store.addQueue({ nid: id, data: data });
      pend[id] = 1;
      A.flush();
    },

    fail: function (id, msg) { errs[id] = msg; },

    /* The recording as a data URL (waiting copy first, else the cloud), or null.
       Used by Backup's include-recordings export; never deletes anything. */
    fetchData: async function (id, mime) {
      var r = await readCopy(id, mime);
      if (r.conflict) { errs[id] = CONFLICT; return null; }   /* export counts it missed; neither copy is exported or deleted */
      var data = r.data;
      if (!data) return null;
      if (errs[id] === CONFLICT) delete errs[id];
      /* Report the real type (line, then bytes/declared) so an export never
         inherits a legacy .webm label for MP4 bytes; a copy already typed
         correctly is returned exactly as stored. */
      var best = U.blob.supportedMime(mime) || U.blob.typeOf(data);
      return best && best !== U.blob.supportedMime(U.blob.mimeOf(data)) ? U.blob.retype(data, best) : data;
    },

    /* The one-line message for audio that is not in the cloud yet ('' when there is nothing to say). */
    note: function (id) {
      return errs[id] || (pend[id] ? 'Uploading' : '');
    },

    idle: function () { return busy || Promise.resolve(); },

    flush: function () {
      if (U.session.changing || !U.session.signedIn()) return Promise.resolve();
      if (busy) { again = true; return busy; }          /* audio added while one round runs is taken by another round */
      busy = (async function () {
        do {
          again = false;
          try { await round(); } catch (e) { /* the audio stays where it is; the next flush tries again */ }
          paint();
        } while (again && !U.session.changing);
        busy = null;
      })();
      return busy;
    },

    /* A blob URL of the audio, or null with a reason in note(id). */
    url: async function (id, mime) {
      var r = await readCopy(id, mime);
      if (r.conflict) { errs[id] = CONFLICT; return null; }
      var data = r.data;
      if (!data) { errs[id] = r.why; return null; }
      delete errs[id];
      /* Play as what it was recorded as: the line's supported type wins, then
         the bytes/declared type of the fetched copy (correcting a legacy
         .webm label on MP4 bytes), never an unsupported declared type. */
      var type = U.blob.supportedMime(mime) || U.blob.typeOf(data) || 'audio/webm';
      return URL.createObjectURL(new Blob([U.blob.toBytes(data)], { type: type }));
    },

    /* Delete from the cloud and the waiting list (the caller already hides it on screen and runs this in the background).
       Resolves false when a store could not be reached: a copy that was still waiting on this device is put back, so nothing is lost. */
    remove: async function (id, mime) {
      if (busy) await busy;                                /* let a running upload finish first, so it cannot bring the file back */
      var q = (await waiting()).filter(function (x) { return x.nid === id; });
      for (var i = 0; i < q.length; i++) await store.queueRemove(q[i].id);
      var rs = liveStores(), ok = !anyPaused();
      for (var j = 0; j < rs.length; j++) {
        /* Discovery is separated from deletion: metadata first, and a DELETE
           is issued only for a file that is actually there — never one blind
           DELETE per supported extension. The known names (typed + legacy
           .webm) are checked first; only when neither exists are the
           remaining supported extensions checked, so a typed file whose
           line lost its type is still found and removed. A discovery
           failure means existence is unproven: no DELETE for that name and
           the removal reports failure, so nothing is silently left behind
           or claimed deleted. */
        var found = [], checked = {}, api = rs[j].api;
        var check = async function (list) {
          for (var k = 0; k < list.length; k++) {
            if (checked[list[k]]) continue;
            checked[list[k]] = 1;
            try { if (await api.meta(list[k])) found.push(list[k]); }
            catch (e) { if (e.kind !== 'notfound') ok = false; }
          }
        };
        await check(knownPaths(id, mime));
        if (!found.length) await check(paths(id, mime));
        for (var k = 0; k < found.length; k++) {
          try { await api.remove(found[k], null); }
          catch (e) { if (e.kind !== 'notfound') ok = false; }   /* notfound: already gone between check and delete */
        }
      }
      if (!ok) {
        for (var k = 0; k < q.length; k++) await store.addQueue({ nid: id, data: q[k].data });
        if (q.length) pend[id] = 1;
      } else { delete errs[id]; delete pend[id]; }
      return ok;
    }
  };
})();
