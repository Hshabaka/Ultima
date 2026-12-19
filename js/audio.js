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

  /* Write to one store and check the copy: by hash when the upload answer carries one (no download), else by reading it back.
     Once the new copy is verified, any stale copy under the other known name
     (typed vs legacy .webm) is deleted in the same store: readers prefer the
     typed name, so a leftover typed copy would shadow a new legacy-named
     write (and a leftover legacy copy would outlive a typed write). This
     keeps the invariant remove() relies on — at most one known-name copy
     per store — so deletion needs no discovery round. A cleanup failure
     throws, keeping the waiting copy for a retry instead of silently
     leaving the stale copy in charge. */
  async function put(R, id, data) {
    var mime = U.blob.mimeOf(data), p = writePath(id, mime), m;   /* gated: legacy name until the reader is live */
    try { m = await R.api.upload(p, data, null); }
    catch (e) {
      if (e.kind !== 'conflict') throw e;                    /* already there: replace it */
      var mm = await R.api.meta(p);
      m = await R.api.upload(p, data, mm && mm.rev);
    }
    var hm = await hashMatch(R, m, data);
    if (hm === false) throw new Error('Upload check failed');
    if (hm !== true) {
      var back = await R.api.download(p);
      if (!same(back.text, data)) throw new Error('Upload check failed');
    }
    var known = knownPaths(id, mime);
    for (var i = 0; i < known.length; i++) {
      if (known[i] === p) continue;
      try { await R.api.remove(known[i], null); }
      catch (e) { if (e.kind !== 'notfound') throw e; }       /* notfound: no stale copy, the normal case */
    }
  }

  function waiting() { return store.queueAll().then(function (a) { return a.filter(function (x) { return x.nid; }); }); }
  /* The newest waiting copy of a recording (queue order is arrival order):
     an older duplicate must never be played or exported over a re-record. */
  function newestWaiting(id) {
    return waiting().then(function (a) {
      var hit = null;
      a.forEach(function (x) { if (x.nid === id) hit = x; });
      return hit;
    });
  }

  async function moveOld() {
    /* Only supported audio extensions migrate; anything else is left alone. */
    var old = (await store.list('/records/')).filter(function (r) { return U.blob.mimeForPath(r.path) && !r.deleted && r.content; });
    var queued = {};
    (await waiting()).forEach(function (x) { queued[x.nid] = 1; });
    for (var i = 0; i < old.length; i++) {
      var id = old[i].path.replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, '');
      /* A copy already waiting is newer than this leftover from an older
         version: migrating the leftover behind it would upload it last and
         overwrite the new recording. Drop the leftover instead. */
      if (queued[id]) { await store.remove(old[i].path); continue; }
      queued[id] = 1;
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
    /* One waiting copy per recording: when duplicates exist (a re-record, an
       import over a waiting copy), only the newest uploads — uploading an
       older duplicate after it would overwrite the new recording. Older
       duplicates are dropped once the newest is verified in the cloud. */
    var all = await waiting(), items = [], stale = {}, seen = {};
    for (var k = all.length - 1; k >= 0; k--) {
      if (seen[all[k].nid]) (stale[all[k].nid] = stale[all[k].nid] || []).push(all[k]);
      else { seen[all[k].nid] = 1; items.unshift(all[k]); }
    }
    var rs = liveStores();
    items.forEach(function (x) { pend[x.nid] = 1; });
    for (var i = 0; i < items.length; i++) {
      var it = items[i], ok = rs.length > 0 && !anyPaused();
      errs[it.nid] = rs.length ? '' : 'Not in the cloud. Connect Dropbox or OneDrive in Settings.';
      for (var j = 0; j < rs.length; j++) {
        try { await put(rs[j], it.nid, it.data); }
        catch (e) { ok = false; errs[it.nid] = 'Not uploaded yet: ' + (e.kind === 'network' ? 'no connection' : e.message) + '. Kept on this phone.'; }
      }
      if (ok) {
        await store.queueRemove(it.id);
        var dup = stale[it.nid] || [];
        for (var d = 0; d < dup.length; d++) await store.queueRemove(dup[d].id);
        delete errs[it.nid]; delete pend[it.nid];
      }
    }
  }

  var A = U.audio = {
    /* Keep the audio on the device and return at once; the upload and check run in the background. */
    save: async function (id, data) {
      /* A re-record supersedes any copy still waiting for the same line:
         add the new copy first, then drop the older waiting ones so they
         can never upload over it. */
      var old = (await waiting()).filter(function (x) { return x.nid === id; });
      await store.addQueue({ nid: id, data: data });
      for (var i = 0; i < old.length; i++) await store.queueRemove(old[i].id);
      pend[id] = 1;
      A.flush();
    },

    fail: function (id, msg) { errs[id] = msg; },

    /* The recording as a data URL (waiting copy first, else the cloud), or null.
       Used by Backup's include-recordings export; never deletes anything. */
    fetchData: async function (id, mime) {
      var w = await newestWaiting(id);
      var data = w && w.data;
      if (!data) {
        /* Name precedence beats store order: a typed copy in any store wins
           over a stale legacy copy in an earlier store. */
        var rs = liveStores(), ps = paths(id, mime);
        for (var j = 0; j < ps.length && !data; j++) {
          for (var i = 0; i < rs.length && !data; i++) {
            try { data = (await rs[i].api.download(ps[j])).text; } catch (e) { /* try the next store/name */ }
          }
        }
      }
      if (!data) return null;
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
      var w = await newestWaiting(id);
      var data = w && w.data;
      if (!data) {
        /* Name precedence beats store order, as in fetchData. */
        var rs = liveStores(), ps = paths(id, mime), why = rs.length ? 'Could not load the audio.' : 'Connect Dropbox or OneDrive to play it.', offline = false;
        for (var j = 0; j < ps.length && !data; j++) {
          for (var i = 0; i < rs.length && !data; i++) {
            try { data = (await rs[i].api.download(ps[j])).text; }
            catch (e) {
              if (e.kind === 'network') offline = true;
              why = e.kind === 'notfound' ? 'The audio is not in your cloud.' : 'Could not load the audio.';
            }
          }
        }
        if (!data) { errs[id] = offline ? 'No connection. The audio is in your cloud.' : why; return null; }
      }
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
        var api = rs[j].api;
        if (U.blob.supportedMime(mime)) {
          /* Type known from the line: no discovery round. put() keeps at
             most one known-name copy per store, and the current writer's
             name is where the normal case lives, so one direct DELETE is
             the whole cost; notfound there means the copy sits under the
             other known name (written across the gate flip) or is absent,
             and only then is that second name tried — absent is proven in
             at most 2 requests, never a scan of every extension. A real
             failure (network, server) reports failure with the waiting
             copy restored below, exactly as a discovery failure did. */
          var names = [writePath(id, mime)].concat(knownPaths(id, mime).filter(function (p) { return p !== writePath(id, mime); }));
          for (var k = 0; k < names.length; k++) {
            try { await api.remove(names[k], null); break; }   /* deleted: done in one request */
            catch (e) {
              if (e.kind === 'notfound') continue;             /* try the other known name, else already gone */
              ok = false; break;
            }
          }
        } else {
          /* Type lost from the line: the legacy name is deleted directly
             (one request, the legacy normal case). Only when it is absent
             could a typed orphan remain, and finding it among the other
             supported extensions is the one case that still needs metadata
             discovery — bounded to those extensions, DELETE only for a
             file metadata proves exists, and a discovery failure reports
             failure instead of claiming the recording is gone. */
          var legacyGone = false;
          try { await api.remove('/records/' + id + '.webm', null); }
          catch (e) {
            if (e.kind === 'notfound') legacyGone = true;
            else ok = false;
          }
          if (legacyGone) {
            var rest = paths(id, mime).filter(function (p) { return p !== '/records/' + id + '.webm'; });
            for (var m = 0; m < rest.length; m++) {
              var exists = false;
              try { exists = !!(await api.meta(rest[m])); }
              catch (e) { if (e.kind !== 'notfound') ok = false; }
              if (!exists) continue;
              try { await api.remove(rest[m], null); }
              catch (e) { if (e.kind !== 'notfound') ok = false; }
            }
          }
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
