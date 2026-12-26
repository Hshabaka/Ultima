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
    if (U.session.signedIn()) {
      try { await U.devices.requireAdmission(); }
      catch (e) {
        (await waiting()).forEach(function (item) { pend[item.nid] = 1; errs[item.nid] = e.message + ' Kept on this device.'; });
        return;
      }
    }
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
        if (ok) { await store.queueRemove(it.id); U.devices.markAudio(); delete errs[it.nid]; delete pend[it.nid]; }
      });
    }
  }

  /* ---- Playback/export copy choice (read-only) ----
     Nothing below writes, deletes, uploads, or touches the waiting list;
     save/put/round/remove above and below are exactly as published.
     A waiting copy is this device's newest recording of the line (queue
     order is arrival order, so the last waiting copy wins over an older
     duplicate and over the cloud). Otherwise every live store's copy is
     read: identical copies are interchangeable, differing copies are
     ordered by the store's modified time and the newest is authoritative.
     Differing copies that cannot be ordered (equal or missing modified
     times) are a conflict: neither is played or exported, the conflict is
     surfaced in note(id), and both copies are left exactly where they are. */
  var CONFLICT = 'Two different copies of this recording exist and neither is newer, so neither was played or exported. Nothing was deleted.';

  /* The real type from the bytes: a recording made where MediaRecorder
     gives MP4/AAC (Safari) is stored under the live .webm name and read
     back labelled WebM, which some browsers then refuse to play. */
  function sniffMime(data) {
    var b;
    try { b = U.blob.toBytes(data); } catch (e) { return ''; }
    function tag(at, s) {
      if (b.length < at + s.length) return false;
      for (var i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
      return true;
    }
    if (tag(4, 'ftyp')) return 'audio/mp4';
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
    if (tag(0, 'OggS')) return 'audio/ogg';
    if (tag(0, 'RIFF') && tag(8, 'WAVE')) return 'audio/wav';
    if (tag(0, 'ID3') || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return 'audio/mpeg';
    return '';
  }
  function declaredMime(data) {
    var m = /^data:([^;,]*)/.exec(String(data || ''));
    return m && m[1] ? m[1].toLowerCase() : '';
  }
  /* The copy as a data URL typed by its bytes, so an export never inherits
     the .webm label for MP4 bytes; already-correct data is returned as-is. */
  function typedData(data) {
    var mime = sniffMime(data);
    if (!mime || mime === declaredMime(data)) return data;
    return 'data:' + mime + ';base64,' + String(data).slice(String(data).indexOf(',') + 1);
  }

  /* -> { data } | { conflict: true } | { why } */
  async function readCopy(id) {
    var w = (await waiting()).filter(function (x) { return x.nid === id && x.data; });
    if (w.length) return { data: w[w.length - 1].data };
    if(U.workspaceChoice&&localStorage.getItem(U.workspaceChoice)!==null) {
      var local=await store.get(path(id));
      return local&&!local.deleted?{data:local.content}:{why:'Could not verify the recording in this workspace.'};
    }
    var rs = liveStores();
    if (!rs.length) return { why: 'Connect Dropbox or OneDrive to play it.' };
    var found = [], offline = false, failed = false;
    for (var i = 0; i < rs.length; i++) {
      try {
        var d = await rs[i].api.download(path(id));
        if (d && d.text) found.push({ data: d.text, modified: Date.parse(d.modified || '') });
      } catch (e) {
        if (e.kind === 'network') offline = true;
        else if (e.kind !== 'notfound') failed = true;
      }
    }
    if (!found.length) {
      return { why: offline ? 'No connection. The audio is in your cloud.'
        : failed ? 'Could not load the audio.' : 'The audio is not in your cloud.' };
    }
    var differ = found.some(function (f) { return !same(f.data, found[0].data); });
    if (!differ) return { data: found[0].data };
    var timed = found.filter(function (f) { return isFinite(f.modified); });
    if (timed.length === found.length) {
      var newest = Math.max.apply(null, found.map(function (f) { return f.modified; }));
      var top = found.filter(function (f) { return f.modified === newest; });
      if (top.every(function (f) { return same(f.data, top[0].data); })) return { data: top[0].data };
    }
    return { conflict: true };
  }

  var A = U.audio = {
    /* Keep the audio on the device and return at once; the upload and check run in the background. */
    save: async function (id, data, fresh) {
      if(U.generationRuntime?.selected()) {
        await withRecording(id,function () {return store.queueGenerationRecording(id,data,fresh);});
        pend[id]=1;await recountWaiting();return;
      }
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
    syncApplied:function (ids) {ids.forEach(function (id) {delete pend[id];delete errs[id];});paint();},

    /* The recording as a data URL (authoritative copy, typed by its bytes), or null.
       Used by Backup's include-recordings export; never deletes anything.
       A conflict returns null (the export counts it missed) and says why in note(id). */
    fetchData: async function (id) {
      var r = await readCopy(id);
      if (r.conflict) { errs[id] = CONFLICT; return null; }
      if (!r.data) return null;
      if (errs[id] === CONFLICT) delete errs[id];
      return typedData(r.data);
    },

    /* The one-line message for audio that is not in the cloud yet ('' when there is nothing to say). */
    note: function (id) {
      if (pend[id] && U.generationRuntime?.selected()) return 'Waiting for OneDrive Sync. Kept on this device.';
      if (pend[id] && navigator.onLine === false) return 'Waiting to upload. Kept on this device.';
      return errs[id] || (pend[id] ? 'Uploading' : '');
    },

    idle: function () { return busy || Promise.resolve(); },

    flush: function () {
      if (U.session.changing || !U.session.signedIn() || U.generationRuntime?.selected()) return Promise.resolve();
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

    /* A blob URL of the authoritative copy, typed by its bytes, or null
       with a reason (including a copy conflict) in note(id). */
    url: async function (id) {
      var r = await readCopy(id);
      if (r.conflict) { errs[id] = CONFLICT; return null; }
      if (!r.data) { errs[id] = r.why; return null; }
      delete errs[id];
      return URL.createObjectURL(new Blob([U.blob.toBytes(r.data)],
        { type: sniffMime(r.data) || declaredMime(r.data) || 'audio/webm' }));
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
        var active = [], target = path(review.id);
        var one = review.stores.find(function (entry) { return entry.provider === 'od'; });
        if (!one && review.stores.some(function (entry) { return entry.provider === 'dbx'; })) {
          throw new Error('Verify the recording on OneDrive before changing its Dropbox backup.');
        }
        for (var expected of review.stores) {
          await verifyAccounts();
          var R = U.session.get(expected.provider), m = await R.api.meta(target);
          if (!m) continue;  // idempotent retry: an already absent copy is not a deletion request
          if (!expected.rev || m.rev !== expected.rev) throw new Error('A newer recording was kept. Review the cloud copy before continuing.');
          active.push({ store: R, rev: expected.rev });
        }
        active.sort(function (a,b) { return Number(b.store.id === 'od') - Number(a.store.id === 'od'); });
        async function backupMayChange() {
          await verifyAccounts();
          var od = U.session.get('od');
          if (!od || await od.api.meta(target)) throw U.remoteTransport.fail('device-hold','Confirm the recording deletion on OneDrive before removing its Dropbox backup.');
          await verifyAccounts();
        }
        for (var item of active) {
          await verifyAccounts();
          var backup = item.store.id === 'dbx' ? backupMayChange : undefined;
          if (backup) await backup();
          try { await item.store.api.remove(target,item.rev,backup); }
          catch (e) { if (e.kind !== 'notfound') throw e; }
          if (await item.store.api.meta(target)) throw new Error('The recording deletion is not confirmed.');
        }
        await verifyAccounts();
        await store.removeReviewedQueue(review.id, queue);
        delete errs[review.id]; delete pend[review.id];
        await recountWaiting();
      });
    }
  };
})();
