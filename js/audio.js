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
  // An older open app can offer a queue entry without clearing its tag.
  // Trust fresh provenance only within this foreground offline period.
  var localProofs = new Map(), offlineEpoch = 0;
  function clearLocalProofs() { offlineEpoch++; localProofs.clear(); }
  window.addEventListener('online', clearLocalProofs);
  window.addEventListener('pagehide', clearLocalProofs);
  document.addEventListener('freeze', clearLocalProofs);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') clearLocalProofs();
  });
  function canProveLocal() { return navigator.onLine === false && document.visibilityState === 'visible'; }


  function path(id) { return '/records/' + id + '.webm'; }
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
    var p = path(id), m;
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

  function recountWaiting() {
    return U.sync && U.sync.recountAudio ? U.sync.recountAudio().catch(function () {}) : Promise.resolve();
  }

  function waiting() { return store.queueAll().then(function (a) { return a.filter(function (x) { return x.nid; }); }); }

  function withRecording(id, fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.audio.' + id, fn) : fn();
  }
  async function purgeWaiting(id) {
    var jobs = await store.listMeta('purge.');
    return jobs.some(function (job) { return job.ids.indexOf(id) >= 0; });
  }


  async function moveOld() {
    var old = (await store.list('/records/')).filter(function (r) { return /\.webm$/i.test(r.path) && !r.deleted && r.content; });
    for (var i = 0; i < old.length; i++) {
      var id = old[i].path.replace(/^.*\//, '').replace(/\.webm$/i, '');
      await store.addQueue({ nid: id, data: old[i].content });   /* kept in the waiting list first, then dropped from the file store */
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
    if (navigator.onLine === false) return;
    if (await moveOld()) await recountWaiting();
    var items = await waiting(), rs = liveStores();
    items.forEach(function (x) { pend[x.nid] = 1; });
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      await withRecording(item.nid, async function () {
        if (await purgeWaiting(item.nid)) return;
        // The same queue entry may have been finished in another browser tab.
        var it = await store.queueGet(item.id);
        if (!it || it.nid !== item.nid) return;
        if (rs.length && !await store.markRecordingOffered(it.id, it.nid)) return;
        var ok = rs.length > 0 && !anyPaused();
        errs[it.nid] = rs.length ? '' : 'Not in the cloud. Connect Dropbox or OneDrive in Settings.';
        for (var j = 0; j < rs.length; j++) {
          try { await put(rs[j], it.nid, it.data); }
          catch (e) { ok = false; errs[it.nid] = 'Not uploaded yet: ' + (e.kind === 'network' ? 'no connection' : e.message) + '. Kept on this phone.'; }
        }
        if (ok) { await store.queueRemove(it.id); delete errs[it.nid]; delete pend[it.nid]; }
      });
    }
  }

  var A = U.audio = {
    /* Keep the audio on the device and return at once; the upload and check run in the background. */
    save: async function (id, data, fresh) {
      await withRecording(id, async function () {
        var entry = { nid: id, data: data }, epoch = offlineEpoch;
        if (fresh && canProveLocal() && navigator.locks && navigator.locks.request &&
          !await store.get(U.tree.path(id)) && !await store.get(path(id)) && !(await waiting()).some(function (row) { return row.nid === id; })) entry.neverOffered = 1;
        var key = await store.addQueue(entry);
        if (entry.neverOffered && canProveLocal() && epoch === offlineEpoch) localProofs.set(id, key);
      });
      pend[id] = 1;
      await recountWaiting();
      A.flush();
    },

    // Only this foreground offline period can prove that older clients
    // did not offer the bytes; a persisted tag alone is never evidence.
    withRestoreProof: function (ids, action) {
      var ordered = ids.slice().sort();
      function next(index) {
        if (index !== ordered.length) return withRecording(ordered[index], function () { return next(index + 1); });
        return waiting().then(function (queue) {
          var proof = new Set();
          if (canProveLocal()) ordered.forEach(function (id) {
            var rows = queue.filter(function (row) { return row.nid === id; });
            if (rows.length === 1 && rows[0].neverOffered === 1 && rows[0].id === localProofs.get(id) && rows[0].data) proof.add(id);
          });
          var epoch = offlineEpoch;
          return action(proof, function () { return epoch === offlineEpoch && canProveLocal(); });
        });
      }
      return next(0);
    },

    fail: function (id, msg) { errs[id] = msg; },

    /* The recording as a data URL (waiting copy first, else the cloud), or null.
       Used by Backup's include-recordings export; never deletes anything. */
    fetchData: async function (id) {
      var w = (await waiting()).filter(function (x) { return x.nid === id; })[0];
      if (w && w.data) return w.data;
      var rs = liveStores();
      for (var i = 0; i < rs.length; i++) {
        try { return (await rs[i].api.download(path(id))).text; } catch (e) { /* try the next store */ }
      }
      return null;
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
          await recountWaiting();
          paint();
        } while (again && !U.session.changing);
        busy = null;
      })();
      return busy;
    },

    /* A blob URL of the audio, or null with a reason in note(id). */
    url: async function (id) {
      var w = (await waiting()).filter(function (x) { return x.nid === id; })[0];
      var data = w && w.data;
      if (!data) {
        var rs = liveStores(), why = rs.length ? 'Could not load the audio.' : 'Connect Dropbox or OneDrive to play it.';
        for (var i = 0; i < rs.length && !data; i++) {
          try { data = (await rs[i].api.download(path(id))).text; }
          catch (e) { why = e.kind === 'network' ? 'No connection. The audio is in your cloud.' : e.kind === 'notfound' ? 'The audio is not in your cloud.' : 'Could not load the audio.'; }
        }
        if (!data) { errs[id] = why; return null; }
      }
      delete errs[id];
      return URL.createObjectURL(new Blob([U.blob.toBytes(data)], { type: 'audio/webm' }));
    },

    /* A03 only: bind permanent deletion to the reviewed cloud revisions and
       waiting copies. The ordinary recording removal and upload paths stay as-is. */
    reviewPurge: async function (id, providers, verifyAccounts) {
      return withRecording(id, async function () {
        if (await store.get(path(id))) throw new Error('This recording is still in older on-device storage. Migrate it before permanent deletion.');
        var expected = [];
        for (var provider of providers) {
          await verifyAccounts();
          var R = U.session.get(provider), m = await R.api.meta(path(id));
          if (m && !m.rev) throw new Error('Could not verify the recording version.');
          expected.push({ provider: provider, rev: m ? m.rev : null });
        }
        await verifyAccounts();
        var queue = (await waiting()).filter(function (row) { return row.nid === id; }).map(function (row) { return row.id; }).sort();
        return { id: id, stores: expected, queue: queue };
      });
    },
    removeReviewedPurge: function (review, verifyAccounts) {
      return withRecording(review.id, async function () {
        var queue = (await waiting()).filter(function (row) { return row.nid === review.id; }).map(function (row) { return row.id; }).sort();
        if (JSON.stringify(queue) !== JSON.stringify(review.queue) && queue.length) throw new Error('The waiting recording changed. It was kept on this device.');
        var active = [];
        for (var expected of review.stores) {
          await verifyAccounts();
          var R = U.session.get(expected.provider), m = await R.api.meta(path(review.id));
          if (!m) continue;  // idempotent retry: an already absent copy is not a deletion request
          if (!expected.rev || m.rev !== expected.rev) throw new Error('A newer recording was kept. Review the cloud copy before continuing.');
          active.push({ store: R, rev: expected.rev });
        }
        for (var item of active) {
          await verifyAccounts();
          try { await item.store.api.remove(path(review.id), item.rev); }
          catch (e) { if (e.kind !== 'notfound') throw e; }
          if (await item.store.api.meta(path(review.id))) throw new Error('The recording deletion is not confirmed.');
        }
        await verifyAccounts();
        await store.removeReviewedQueue(review.id, queue);
        delete errs[review.id]; delete pend[review.id];
        await recountWaiting();
      });
    },

    /* Delete from the cloud and the waiting list (the caller already hides it on screen and runs this in the background).
       Resolves false when a store could not be reached: a copy that was still waiting on this device is put back, so nothing is lost. */
    remove: async function (id) {
      if (busy) await busy;                                /* let a running upload finish first, so it cannot bring the file back */
      var q = (await waiting()).filter(function (x) { return x.nid === id; });
      for (var i = 0; i < q.length; i++) await store.queueRemove(q[i].id);
      var rs = liveStores(), ok = !anyPaused();
      for (var j = 0; j < rs.length; j++) {
        try { await rs[j].api.remove(path(id), null); }
        catch (e) { if (e.kind !== 'notfound') ok = false; }
      }
      if (!ok) {
        for (var k = 0; k < q.length; k++) await store.addQueue({ nid: id, data: q[k].data });
        if (q.length) pend[id] = 1;
      } else { delete errs[id]; delete pend[id]; }
      await recountWaiting();
      return ok;
    }
  };
})();
