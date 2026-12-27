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

  var PURGE = 'purge.';
  function purgeLock(fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.purge', fn) : fn();
  }
  function pendingPurges() { return U.store.listMeta(PURGE); }
  function pendingError() {
    return new Error('Permanent deletion is still in progress. Retry from Deleted pages; this group cannot be restored meanwhile.');
  }

  /* Claim each deleted member, not only the root: another device can see a
     surviving child as a new Bin root after the original root disappears.
     Keys include the deletion date, so a later soft-delete has its own claim.
     Marker files have no .json extension and carry no titles or note contents. */
  async function markerPath(id, dt) {
    var bytes = new TextEncoder().encode(JSON.stringify([id, dt]));
    var hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return '/ultima-trash-' + Array.from(hash, function (n) { return n.toString(16).padStart(2, '0'); }).join('') + '.marker';
  }
  function unverifiedError() {
    return new Error('The cloud status of these deleted pages could not be verified. Reconnect the original accounts and retry. Nothing more was changed.');
  }
  function restoreClaimError() {
    var e = new Error('Restore was requested on another device. Finish Restore there, then review any new deletion. No additional files were deleted.');
    e.kind = 'remote-restore'; return e;
  }
  function foreignPurgeError() {
    var e = new Error('This group was marked for permanent deletion. Check the deletion status on the device that started it.');
    e.kind = 'remote-purge'; return e;
  }
  function decodeMarker(raw) {
    try {
      var m = JSON.parse(raw);
      if (m && m.v === 1 && (m.action === 'restore' && m.owner === '' || m.action === 'purge' && typeof m.owner === 'string' && /^[a-f0-9]{32}$/.test(m.owner))) return m;
    } catch (e) { /* malformed marker never means absent */ }
    throw unverifiedError();
  }
  async function readMarker(R, path) {
    var m = await R.api.meta(path);
    if (!m) return null;
    var found = await R.api.download(path, m);
    var mark = decodeMarker(found.text);
    if (!m.rev || !found.rev || m.rev !== found.rev) throw unverifiedError();
    return { action: mark.action, owner: mark.owner, rev: found.rev };
  }
  /* Both operations reserve the same key with create-if-absent. A read-only
     availability check would race with a delete starting on another device.
     Keep the claim after completion to protect stale replicas. Multiple
     restore attempts may share the restore claim, but purge retries must own it. */
  async function verifyClaims(bound, keys, action, owner, missing) {
    var body = JSON.stringify({ v: 1, action: action, owner: owner });
    for (var entry of bound) {
      var R = U.session.get(entry.provider);
      for (var key of keys) {
        await assertAccounts(bound);
        var current;
        try {
          current = missing && missing.has(entry.provider + key) ? null : await readMarker(R, key);
          if (!current) {
            try { await R.api.upload(key, body, null); }
            catch (e) { if (e.kind !== 'conflict' && e.kind !== 'network') throw e; }
            current = await readMarker(R, key);
            if (!current) throw unverifiedError();
          }
        } catch (e) { if (e && e.kind === 'device-hold') throw e; throw unverifiedError(); }
        await assertAccounts(bound);
        if (current.action !== action || current.owner !== owner) {
          if (current.action === 'purge') throw foreignPurgeError();
          throw restoreClaimError();
        }
      }
    }
  }
  /* This journal has never changed a component. When a Restore won, cancel
     only our unused claims with their exact revisions. Unknown or failed
     cancellation stays visible and cannot authorize deletion. */
  async function cancelOwnUnstartedClaims(job) {
    try {
      for (var a of job.accounts) {
        var R = U.session.get(a.provider);
        for (var key of job.keys) {
          await assertAccounts(job.accounts);
          var mark = await readMarker(R, key);
          if (!mark || mark.action !== 'purge' || mark.owner !== job.owner) continue;
          await R.api.remove(key, mark.rev);
          var after = await readMarker(R, key);
          if (after && after.action === 'purge' && after.owner === job.owner) return false;
        }
      }
      return true;
    } catch (e) { return false; }
  }
  function recordSnapshot(r) {
    return r ? JSON.stringify([r.v, r.deleted, r.revs, r.sv, r.conflict, r.detached, r.uploading]) : null;
  }
  function reviewedChanged() {
    return new Error('The deleted pages changed. Review them before continuing. Nothing was deleted.');
  }
  function pendingStamp(pending) {
    return JSON.stringify(pending.map(function (j) { return [j.id, j.owner, j.started, j.ids]; })
      .sort(function (a, b) { return a[0].localeCompare(b[0]); }));
  }
  async function stagePreparedJobs(jobs, reviews, bulk, stillHere) {
    var paths = new Set(), ids = jobs.flatMap(function (job) { return job.ids; });
    reviews.forEach(function (r) { r.files.forEach(function (file) { paths.add(file.path); }); });
    /* An already-deleted line cannot start a new capture. Check for ones
       that began earlier; the transaction still rechecks the deleted group. */
    await U.record.assertNoCapture(ids);
    return U.store.stageTrash(Array.from(paths), function (records, pending, queue) {
      if (!U.session.signedIn() || U.session.changing || !stillHere()) throw unverifiedError();
      if (bulk && bulk.pendingStamp !== pendingStamp(pending)) throw reviewedChanged();
      var protectedIds = new Set(pending.flatMap(function (j) { return j.ids; }));
      var byPath = new Map(), inReview = new Set(), reviewedDates = new Map(), byAudio = new Map();
      queue.forEach(function (row) {
        if (!byAudio.has(row[0])) byAudio.set(row[0], []);
        byAudio.get(row[0]).push(row[1]);
      });
      for (var j of jobs) j.ids.forEach(function (id) { inReview.add(id); reviewedDates.set(id, j.dt); });
      if (pending.some(function (j) { return j.ids.some(function (id) { return inReview.has(id); }); })) throw pendingError();
      for (var rec of records) {
        byPath.set(rec.path.toLowerCase(), rec);
        if (!rec.deleted && rec.path.indexOf(U.tree.DIR) === 0) {
          var node = U.tree.parse(rec).node;
          if (node && node.deleted && !inReview.has(node.id) && (bulk && !protectedIds.has(node.id) || reviewedDates.has(node.parent) && reviewedDates.get(node.parent) === node.dt)) throw reviewedChanged();
        }
      }
      for (var review of reviews) for (var file of review.files) {
        var stored = byPath.get(file.path.toLowerCase());
        if (recordSnapshot(stored) !== file.view || (stored && !stored.deleted ? stored.content : null) !== file.content || (stored && stored.conflict && Object.keys(stored.conflict).length)) throw reviewedChanged();
      }
      for (var job of jobs) {
        var reviewedClips = new Set(job.audio.map(function (clip) { return clip.id; }));
        if (job.ids.some(function (id) { return byAudio.has(id) && !reviewedClips.has(id); })) {
          throw new Error('A waiting recording is not linked to its line yet. The recording and pages were kept.');
        }
        for (var clip of job.audio) if (clip.queue && JSON.stringify((byAudio.get(clip.id) || []).sort()) !== JSON.stringify(clip.queue)) throw reviewedChanged();
      }
      return jobs;
    });
  }
  async function groupParts(t, ids, restoreProof) {
    var wanted = new Set(), audio = [], markerIds = new Map();
    for (var id of ids) {
      var n = t.get(id);
      wanted.add(U.tags.tpath(id));
      if (n.img) wanted.add('/media/' + n.img + '.json');
      if (n.a) audio.push(id);
      var group = n._x && n._x.trashGroup;
      var mark = typeof group === 'string' && /^[A-Za-z0-9_-]{12}$/.test(group) ? 'group:' + group : id;
      markerIds.set(JSON.stringify([mark, n.dt]), [mark, n.dt]);
    }
    ids.slice().reverse().forEach(function (id) { wanted.add(norm(id)); });
    var files = [], holders = new Set();
    await Promise.all(Array.from(wanted, async function (path) {
      var r = await U.store.get(path);
      if (r) {
        if (r.detached && r.detached.length) throw unverifiedError();
        Object.keys(r.revs || {}).forEach(function (provider) { if (r.revs[provider]) holders.add(provider); });
        if (r.uploading) holders.add(r.uploading);
      }
      return { path: path, version: r && (r.v || 0), content: r && !r.deleted ? r.content : null, view: recordSnapshot(r) };
    })).then(function (read) { files = read; });
    var audioNeedsVerification = audio.some(function (id) { return !restoreProof || !restoreProof.has(id); });
    var bound = holders.size || audioNeedsVerification ? accounts() : [];
    if ((audioNeedsVerification && !bound.length) || Array.from(holders).some(function (provider) { return !bound.some(function (a) { return a.provider === provider; }); })) throw unverifiedError();
    var keys = [];
    if (bound.length) for (var marker of markerIds.values()) keys.push(await markerPath(marker[0], marker[1]));
    return { files: files, keys: keys.sort(), accounts: bound, audio: audio };
  }
  function sortedIds(ids) { return ids.slice().sort().join('|'); }
  async function stillSameGroup(id, before, parts) {
    var t = await U.tree.load();
    if (sortedIds(t.group(id)) !== sortedIds(before)) throw new Error('Deleted pages changed. Review them again before continuing.');
    await Promise.all(parts.files.map(async function (f) {
      var now = await U.store.get(f.path);
      if ((now && (now.v || 0)) !== f.version || (now && !now.deleted ? now.content : null) !== f.content || now && now.conflict && Object.keys(now.conflict).length) {
        throw new Error('Deleted page data changed. Review it again before continuing.');
      }
    }));
  }
  function restore(id,reviewed) {
    if(U.generationRuntime.selected())return purgeLock(function () {
      if(!U.generationActivation?.enabled||!navigator.locks?.request||!reviewed?.current())throw unverifiedError();
      return navigator.locks.request('ultima.sync',async function () {
        return U.generationSync.run(await U.generationRuntime.open(),Object.assign({id:id},reviewed));
      });
    });
    return purgeLock(function () {
      if (!navigator.locks || !navigator.locks.request) throw unverifiedError();
      return navigator.locks.request('ultima.sync', async function () {
        var t = await U.tree.load(), ids = t.group(id), root = t.get(id);
        var pending = await pendingPurges();
        if (pending.some(function (job) { return job.ids.some(function (x) { return x === id || ids.indexOf(x) >= 0; }); })) throw pendingError();
        if (!root || !ids.length) return;
        if (ids.some(function (key) { return t.get(key)._x.cloudDeletePending; })) throw new Error('A removed cloud file cannot be restored. Check cloud deletion in the Data tab.');
        var mediaIds = ids.filter(function (x) { return t.get(x).a; });
        await U.audio.withRestoreProof(mediaIds, async function (proof, proofStillValid) {
          var parts = await groupParts(t, ids, proof);
          var sessionIsSame = U.data.replaceSession();
          await stillSameGroup(id, ids, parts);
          await verifyClaims(parts.accounts, parts.keys, 'restore', '');
          await stillSameGroup(id, ids, parts);
          var up = root.parent && t.get(root.parent);
          var parent = up && !up.deleted ? root.parent : null;
          await U.data.restoreReviewedTrash(id, ids, root.dt, parent, parts.files, function () {
            return sessionIsSame() && (parts.accounts.length || !mediaIds.length || proofStillValid());
          });
        });
      });
    });
  }

  function accounts() {
    return U.session.active().map(function (r) {
      var a = r.auth.identity();
      return { provider: r.id, identity: a && { id: a.id, email: a.email } };
    }).sort(function (a, b) { return a.provider.localeCompare(b.provider); });
  }

  async function assertAccounts(expected) {
    if (!expected.length) return;  // no component ever reached a provider
    await U.devices.requireAdmission();
    var live = accounts();
    if (!live.length || U.session.changing || live.length !== expected.length) throw new Error('Reconnect the original cloud accounts before retrying.');
    for (var i = 0; i < live.length; i++) {
      var a = live[i], before = expected[i];
      var bound = await U.store.getMeta('account.' + a.provider);
      var guard = await U.store.getMeta('guard.' + a.provider);
      if (a.provider !== before.provider || U.guard.compareIdentity(before.identity, a.identity) !== 'ok' ||
          U.guard.compareIdentity(bound, a.identity) !== 'ok' || U.sync.isPaused(a.provider) || guard && guard.state !== 'approved') {
        throw new Error('Verify and resume sync with the original cloud accounts before retrying.');
      }
    }
  }

  async function checkFileStates(job) {
    for (var i = 0; i < job.files.length; i++) {
      var f = job.files[i], r = await U.store.get(f.path);
      if (r && (r.conflict || (!r.deleted && (r.v || 0) !== f.version))) {
        throw new Error('A file changed during permanent deletion. Nothing more was removed.');
      }
    }
  }

  /* Discover foreign claims before reserving anything on any provider. A
     losing create-if-absent race does not enter the read-only retry path. */
  async function existingClaims(job, check) {
    var entries = [];
    try {
      for (var account of job.accounts) for (var key of job.keys) {
        await check();
        var R = U.session.get(account.provider);
        entries.push({ provider: account.provider, api: R.api, key: key, mark: await readMarker(R, key) });
      }
      await check();
    } catch (e) { throw unverifiedError(); }
    return entries;
  }
  /* Only preexisting claims from another device can prove its purge. The
     read-only retry requires each claim and reviewed component to be verified. */
  async function reconcileReplica(job, claims, check, stillHere) {
    var other = foreignPurgeError();
    if (job.started || !claims.length || job.cloudMarker || claims.some(function (r) {
      return !r.mark || r.mark.action !== 'purge' || r.mark.owner === job.owner;
    })) throw other;
    var snapshot = await Promise.all(job.files.map(function (f) { return U.store.get(f.path); }));
    var ids = new Set(job.ids), providers = job.accounts.map(function (a) { return a.provider; });
    try {
      for (var provider of providers) {
        await check();
        var R = U.session.get(provider);
        for (var i = 0; i < job.files.length; i += 4) {
          await check();
          var found = await Promise.all(job.files.slice(i, i + 4).map(function (f) { return R.api.meta(f.path); }));
          if (found.some(function (m) { return m !== null; })) throw other;
        }
      }
      for (var clip of job.audio) {
        var proof = await U.audio.reviewPurge(clip.id, providers, check);
        if (proof.queue.length || proof.stores.some(function (r) { return r.rev !== null; })) throw other;
      }
      for (var entry of claims) {
        await check();
        var current = await entry.api.meta(entry.key);
        if (!current || current.rev !== entry.mark.rev) throw other;
      }
    } catch (e) { throw e === other ? other : unverifiedError(); }
    await check();
    await U.record.assertNoCapture(job.ids);
    await U.store.finishReplicaTrash(PURGE + job.id, job, function (records) {
      if (!stillHere() || U.session.changing) throw unverifiedError();
      records.forEach(function (r, i) {
        if (!r) return;
        var f = job.files[i], path = f.path;
        if (!snapshot[i] || recordSnapshot(r) !== recordSnapshot(snapshot[i]) || r.content !== snapshot[i].content ||
            r.conflict || r.uploading || r.detached && r.detached.length || !r.deleted && r.v !== f.version) throw reviewedChanged();
        if (!r.deleted) {
          U.format.assertWritable(path, r.content, null);
          if (path.indexOf(U.tree.DIR) === 0) {
            var n = U.tree.parse(r).node;
            if (!n || !n.deleted || n.dt !== job.dt || !ids.has(n.id)) throw reviewedChanged();
          }
        }
      });
    });
  }

  async function reviewPurgeGroup(t, id, other) {
    var ids = t.group(id), root = t.get(id);
    if (!ids.length || !root) return null;
    if (other.some(function (job) { return job.ids.some(function (x) { return ids.indexOf(x) >= 0; }); })) throw pendingError();
    var parts = await groupParts(t, ids);
    await assertAccounts(parts.accounts);
    var nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    for (var file of parts.files) if (file.content !== null) U.format.assertWritable(file.path, file.content, null);
    var audio = [];
    function verifyOrigin() { return assertAccounts(parts.accounts); }
    for (var audioId of parts.audio) audio.push(await U.audio.reviewPurge(audioId, parts.accounts.map(function (entry) { return entry.provider; }), verifyOrigin));
    var job = { id: id, ids: ids, dt: root.dt, title: root.title || 'Untitled', keys: parts.keys, owner: nonce, accounts: parts.accounts, audio: audio,
      files: parts.files.map(function (f) { return { path: f.path, version: f.version }; }) };
    if (root._x.cloudDeletePending) job.cloudMarker = root._x.cloudDeletePending;
    return { job: job, parts: parts };
  }
  async function preparePurge(id) {
    var stillHere = U.data.replaceSession();
    var entry = await reviewPurgeGroup(await U.tree.load(), id, await pendingPurges());
    if (!entry) return null;
    await stagePreparedJobs([entry.job], [entry.parts], null, stillHere);
    return entry.job;
  }
  async function previewBulkPurge() {
    var stillHere = U.data.replaceSession();
    var t = await U.tree.load(), pending = await pendingPurges(), entries = [];
    var protectedIds = new Set(pending.flatMap(function (j) { return j.ids; }));
    for (var item of t.bin()) if (!protectedIds.has(item.id) && !t.get(item.id)._x.cloudDeletePending) {
      var entry = await reviewPurgeGroup(t, item.id, pending);
      if (entry) entries.push(entry);
    }
    return { entries: entries, stillHere: stillHere, pendingStamp: pendingStamp(pending) };
  }
  function stageBulkPurge(review) {
    if (!navigator.locks || !navigator.locks.request) throw unverifiedError();
    return purgeLock(function () {
      return navigator.locks.request('ultima.sync', async function () {
        for (var entry of review.entries) await assertAccounts(entry.job.accounts);
        await stagePreparedJobs(review.entries.map(function (r) { return r.job; }), review.entries.map(function (r) { return r.parts; }), review, review.stillHere);
      });
    });
  }

  function purge(id, reviewedOwner, cloudMarker, cloudGuard, singleReview, progress) {
    if(U.generationRuntime.selected())return Promise.reject(unverifiedError());
    if (!navigator.locks || !navigator.locks.request) return Promise.reject(new Error('Permanent deletion is unavailable in this browser.'));
    return purgeLock(async function () {
      var job, replicaDone = false, stillHere = U.data.replaceSession();
      await navigator.locks.request('ultima.sync', async function () {
        if (cloudGuard) cloudGuard();
        job = await U.store.getMeta(PURGE + id);
        if (singleReview) {
          var entry = singleReview.entry;
          if (job || entry.job.id !== id) throw reviewedChanged();
          await assertAccounts(entry.job.accounts);
          await stagePreparedJobs([entry.job], [entry.parts], null, singleReview.stillHere);
          job = entry.job;
        } else if (reviewedOwner) {
          if (!job || job.owner !== reviewedOwner) throw reviewedChanged();
        } else if (!job) {
          if (cloudMarker) {
            var line = (await U.tree.load()).get(id);
            if (!line) return;
            if (line._x.cloudDeletePending !== cloudMarker) throw reviewedChanged();
            if (cloudGuard) cloudGuard();
          }
          job = await preparePurge(id);
        }
        if (!job) return;
        if (progress) progress('verifying');
        if (cloudMarker && job.cloudMarker !== cloudMarker) throw reviewedChanged();
        if (cloudGuard) cloudGuard();
        await U.record.assertNoCapture(job.ids);
        await assertAccounts(job.accounts);
        await checkFileStates(job);
        if (!job.keys || !job.owner) throw unverifiedError();
        async function sameAccounts() {
          if (!stillHere() || U.session.changing || !U.session.signedIn()) throw unverifiedError();
          await assertAccounts(job.accounts);
          if (!stillHere()) throw unverifiedError();
        }
        var claims = await existingClaims(job, sameAccounts);
        if (claims.some(function (r) { return r.mark && r.mark.action === 'purge' && r.mark.owner !== job.owner; })) {
          await reconcileReplica(job, claims, sameAccounts, stillHere);
          replicaDone = true;
          return;
        }
        try {
          if (claims.some(function (r) { return r.mark && r.mark.action === 'restore'; })) throw restoreClaimError();
          var missing = new Set(claims.filter(function (r) { return !r.mark; }).map(function (r) { return r.provider + r.key; }));
          await verifyClaims(job.accounts, job.keys, 'purge', job.owner, missing);
        } catch (e) {
          if (!job.started && (e.kind === 'remote-restore' || e.kind === 'remote-purge')) {
            var canceled = await cancelOwnUnstartedClaims(job);
            if (e.kind === 'remote-restore' && canceled) await U.store.removeMeta(PURGE + id);
          }
          throw e;
        }
        await checkFileStates(job);
        if (cloudGuard) cloudGuard();
        if (!job.started) { job.started = true; await U.store.setMeta(PURGE + id, job); }
        while (job.audio.length) {
          await assertAccounts(job.accounts);
          await U.audio.removeReviewedPurge(job.audio[0], function () { return assertAccounts(job.accounts); });
          job.audio.shift();
          await U.store.setMeta(PURGE + id, job);
        }
        for (var i = 0; i < job.files.length; i++) {
          if (cloudGuard) cloudGuard();
          var f = job.files[i];
          await U.data.removeReviewed(f.path, f.version);
        }
      });
      if (!job || replicaDone) return;
      if (cloudGuard) cloudGuard();
      if (job.accounts.length) {
        if (progress) progress('local');
        await U.sync.running;
        await U.sync.run();
      }
      await assertAccounts(job.accounts);
      for (var f of job.files) {
        if (await U.store.get(f.path)) throw new Error('Some components are still waiting for cloud confirmation.');
      }
      await U.store.removeMeta(PURGE + id);
    });
  }

  /* A short Undo bar after a soft delete, so a mistaken delete is one tap back
     instead of a trip to Settings > Delete. The page stays in the Bin either way. */
  var undoBar = null, undoTimer = 0;
  function undoToast(id, title) {
    if (undoBar) undoBar.remove();
    clearTimeout(undoTimer);
    var bar = el('div', null, 'upd undobar');
    bar.setAttribute('role', 'status');
    var summary = el('span', 'Deleted');
    if (title) summary.append(document.createTextNode(' “'), el('bdi', title), document.createTextNode('”'));
    bar.appendChild(summary);
    var b = el('button', 'Undo');
    b.type = 'button';
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await restore(id); U.refresh(); } catch (e) { await U.modal.ask('Restore paused', e.message, [{ label: 'OK', value: true, primary: true }], true); }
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
  U.bin.selectData = function () { lastPane = 'data'; };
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
      tabs.classList.toggle('btabs-recovered', name === 'recovered');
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
      var result = el('div', null, 'note'); result.setAttribute('role', 'status');
      var top = el('div', null, 'btop'), list = el('div', null, 'binlist');
      pane.appendChild(el('div', 'Deleted pages', 'blab'));
      pane.appendChild(top);
      pane.appendChild(list);
      if(!U.generationRuntime.selected())pane.appendChild(el('div', 'Delete all permanently clears deleted pages.', 'note'));
      pane.appendChild(result);
      var restoring = new Set(), deleting = new Map(), drawGeneration = 0;
      async function receipt(r,controller,finished) {
        var state=await r.coordinator.read(), s=r.scope, providers=finished.claim.markers.slice().reverse().map(function (m) {return [m.provider,m.account,m.root];});
        await controller.acknowledge(await U.generationReceipt.publish(r,{account:s.account,root:s.root,epoch:s.epoch,providers:providers},
          {rev:state.rev,active:state.state.active},finished.claim));
      }
      async function draw() {
        var drawId = ++drawGeneration, data = await Promise.all([U.tree.load(), pendingPurges()]);
        if (drawId !== drawGeneration) return;
        var t = data[0], pending = data[1];
        var protectedIds = new Set(pending.flatMap(function (job) { return job.ids; }));
        var items = t.bin().filter(function (item) { return !protectedIds.has(item.id) && !t.get(item.id)._x.cloudDeletePending; });
        list.textContent = '';
        pending.forEach(function (job) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          var title = el('span', job.title, 'bt'); title.dir = 'auto'; txt.appendChild(title);
          var phase = deleting.get(job.id);
          var status = phase === 'local' ? 'Deleted on this device. Confirming cloud deletion…' : phase ?
            'Checking cloud status. Restore is unavailable.' : 'Permanent deletion pending. Restore is unavailable.';
          txt.appendChild(el('span', status, 'bs'));
          row.appendChild(txt);
          var retry = el('button', 'Retry deletion', 'ubtn'); retry.type = 'button';
          retry.disabled = !!phase;
          retry.addEventListener('click', function () { deleteGroup(job.id); });
          row.appendChild(retry); list.appendChild(row);
        });
        top.textContent = '';
        if(U.generationActivation?.enabled&&U.generationRuntime.selected()) {
          try {
            var r=await U.generationRuntime.open(), controller=U.generationPurge.open(r), intent=await controller.pending();
          } catch(e) {if(!result.textContent)result.textContent=e.message;}
          if(drawId!==drawGeneration)return;
          if(intent) {
            var check=el('button',intent.phase==='closing'?'Check pending deletion':'Continue pending deletion','ubtn');check.type='button';top.appendChild(check);
            check.onclick=async function () {
              check.disabled=true;
              var confirmed;
              try {confirmed=await controller.resume(intent.id);await receipt(r,controller,confirmed);result.textContent='Permanent deletion confirmed.';}
              catch(e) {result.textContent=confirmed?'Cloud deletion is confirmed. Check again to confirm this device.':e.message;}
              await draw();U.refresh();
            };
          }
        }
        if (!items.length) { if (!pending.length&&!intent) list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        if(!U.generationRuntime.selected())top.appendChild(delAllButton(async function (event) {
          var trigger = event.currentTarget;
          trigger.disabled = true;
          try {
            var review = await previewBulkPurge();
            var count = review.entries.reduce(function (sum, e) { return sum + e.job.ids.length; }, 0);
            if (!count) { await draw(); return; }
            var shown = document.createDocumentFragment();
            shown.append('Delete ' + count + (count === 1 ? ' page' : ' pages') + ' forever from these groups: ');
            review.entries.slice(0, 6).forEach(function (entry, i) {
              if (i) shown.append(', ');
              shown.appendChild(el('bdi', entry.job.title));
            });
            if (review.entries.length > 6) shown.append(' and ' + (review.entries.length - 6) + ' more groups');
            shown.append('? This cannot be undone.');
            var yes = await U.modal.ask('Delete all', shown,
              [{ label: 'Cancel', value: false }, { label: 'Delete all', value: true, primary: true }], false);
            if (!yes) { again(); return; }
            await stageBulkPurge(review);
            var completed = 0;
            for (var entry of review.entries) {
              try { await purge(entry.job.id, entry.job.owner); completed++; } catch (e) { /* failed staged groups remain visible */ }
            }
            if (completed !== review.entries.length) {
              await U.modal.ask('Deletion not fully confirmed', 'Some reviewed groups were not confirmed. See the remaining and pending groups in Deleted pages.',
                [{ label: 'OK', value: true, primary: true }], true);
            }
            U.refresh();
          } catch (e) {
            await U.modal.ask('Review Deleted pages', e.message, [{ label: 'OK', value: true, primary: true }], true);
          } finally { trigger.disabled = false; }
          again();
        }));
        items.forEach(function (it, index) {
          var row = el('div', null, 'brow bpage');
          var txt = el('div', null, 'btxt');
          var title = el('span', it.title || 'Untitled', 'bt');
          title.dir = 'auto';
          title.id = 'bin-page-title-' + index;
          txt.appendChild(title);
          if (it.count > 1) txt.appendChild(el('span', it.count - 1 + ' under it', 'bs'));
          row.appendChild(txt);
          var rb = el('button', null, 'bbtn bres');
          rb.type = 'button';
          rb.title = 'Restore';
          rb.setAttribute('aria-label', 'Restore');
          rb.setAttribute('aria-describedby', title.id);
          rb.appendChild(U.fields.svg('undo'));
          rb.disabled = restoring.has(it.id) || deleting.has(it.id);
          rb.addEventListener('click', async function () {
            if (restoring.has(it.id) || deleting.has(it.id)) return;
            restoring.add(it.id); rb.disabled = db.disabled = true;
            var status = el('span', 'Restoring…', 'bs'); txt.appendChild(status);
            result.textContent = 'Restoring page. If it is on another device, its status is checked first.';
            try {
              var generation=U.generationRuntime.selected();
              await restore(it.id,generation?{notes:t.group(it.id).slice().sort().map(function (id) {return U.tree.encode(t.get(id));}),current:function () {return rb.isConnected;}}:null);
              result.textContent=generation?(it.count>1?'Pages restored from OneDrive.':'Page restored from OneDrive.'):'Page restored on this device.';
            }
            catch (e) { result.textContent = e.message; }
            finally { restoring.delete(it.id); }
            await draw(); U.refresh();
          });
          row.appendChild(rb);
          var db = el('button', null, 'bbtn bdel');
          db.type = 'button';
          db.title = 'Delete forever';
          db.setAttribute('aria-label', 'Delete forever');
          db.setAttribute('aria-describedby', title.id);
          db.appendChild(U.fields.svg('trash'));
          var reviewed;
          db.disabled = rb.disabled;
          db.addEventListener('click', async function () {
            if (restoring.has(it.id) || deleting.has(it.id)) return;
            db.disabled = true;
            if(U.generationRuntime.selected()) {
              async function apply(r,controller,pending,proof,approve) {
                var finished;
                try {
                  finished=pending?await controller.resume(pending.id):await controller.start(proof,approve);
                  result.textContent='Cloud deletion confirmed. Checking this device…';
                  await receipt(r,controller,finished);
                  result.textContent='Permanent deletion confirmed.';
                } catch(e) {result.textContent=finished?'Cloud deletion is confirmed. This device has not confirmed it yet.':e.message;}
                await draw();U.refresh();
              }
              try {
                if(!U.generationActivation.enabled)throw unverifiedError();
                var r=await U.generationRuntime.open(), controller=U.generationPurge.open(r), pending=await controller.pending(), path=norm(it.id);
                if(pending&&pending.basis.node!==path)throw pendingError();
                if(pending||reviewed) {
                  await apply(r,controller,pending,reviewed,async function () {return db.isConnected;});return;
                }
                var file=await U.store.get(path), note=t.get(it.id), selection={note:it.id,revision:file?.revs?.od};
                var group=it.count>1||note.a||note.img||note.ref||note.t&&note.t!=='text'||note.fl?.length||await U.store.get(U.tags.tpath(it.id));
                if(!group) {
                  reviewed=await U.generationPurgePlan.review(r,selection);
                  if(!db.isConnected)return;
                  db.classList.add('sure');db.textContent='Sure?';db.disabled=false;return;
                }
                var compound=await U.generationPurgePlan.reviewGroup(r,selection), basis=compound.basis;
                async function sameGroup() {
                  var now=await U.tree.load();
                  return db.isConnected&&sortedIds(now.group(it.id).map(function (id) {return norm(id).toLowerCase();}))===sortedIds(basis.members);
                }
                if(!await sameGroup()||basis.members.length!==it.count)throw reviewedChanged();
                var text='Permanently delete '+basis.members.length+(basis.members.length===1?' page':' pages')+' and their verified copies?';
                if(basis.components.length>basis.members.length)text+=' Their exclusive files will also be deleted.';
                if(basis.retained.length)text+=' '+basis.retained.length+(basis.retained.length===1?' shared file stays.':' shared files stay.');
                var confirmation=el('section',null,'bconfirm'), description=el('p',text,'note');
                confirmation.setAttribute('aria-label','Review permanent deletion');
                description.id=title.id+'-permanent';
                var cancel=el('button','Cancel','ubtn pri'), yes=el('button','Delete','ubtn');
                cancel.type=yes.type='button';yes.setAttribute('aria-describedby',description.id);
                cancel.onclick=function () {confirmation.remove();rb.disabled=db.disabled=false;db.focus();};
                yes.onclick=async function () {
                  cancel.disabled=yes.disabled=true;
                  await apply(r,controller,null,compound,sameGroup);
                };
                confirmation.append(description,cancel,yes);rb.disabled=true;row.after(confirmation);cancel.focus();
              } catch(e) {result.textContent=e.message;await draw();U.refresh();}
              return;
            }
            if (!reviewed) {
              try {
                var sameSession = U.data.replaceSession();
                var entry = await reviewPurgeGroup(await U.tree.load(), it.id, await pendingPurges());
                if (!db.isConnected) return;
                if (!entry || entry.job.title !== (it.title || 'Untitled') || entry.job.ids.length !== it.count) throw reviewedChanged();
                reviewed = { entry: entry, stillHere: function () { return db.isConnected && sameSession(); } };
                db.classList.add('sure'); db.textContent = 'Sure?'; db.disabled = false;
              } catch (e) { result.textContent = e.message; await draw(); }
              return;
            }
            rb.disabled = true;
            deleteGroup(it.id, reviewed);
          });
          row.appendChild(db);
          list.appendChild(row);
        });
      }
      async function deleteGroup(id, reviewed) {
        if (deleting.has(id) || restoring.has(id)) return;
        deleting.set(id, 'starting'); result.textContent = 'Starting permanent deletion…';
        try {
          await purge(id, null, null, null, reviewed, function (phase) {
            deleting.set(id, phase);
            result.textContent = phase === 'local' ? 'Deleted on this device. Cloud sync is still running.' : 'Checking deletion with the original accounts…';
            draw();
            if (phase === 'local') U.refresh();
          });
          result.textContent = 'Permanent deletion confirmed.';
        } catch (e) { result.textContent = e.message; }
        finally { deleting.delete(id); await draw(); U.refresh(); }
      }
      draw();
    }

    /* Data: cloud files downloaded on this device. Removing one frees space only. */
    function dataPane(pane) {
      var top = el('div', null, 'btop'), list = el('div', null, 'binlist'), jobs = el('div'), deviceViews = new Map();
      pane.appendChild(jobs);
      pane.appendChild(el('div', 'Downloaded on this device', 'blab'));
      pane.appendChild(top);
      pane.appendChild(list);
      pane.appendChild(el('div', 'Frees space. Keeps links and cloud files.', 'note'));
      if (!U.cloudUI) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
      function resultRow(parent, file) {
        var entry = el('span', null, 'bs'), name = el('bdi');
        U.cloudUI.fileName(name, file.name);
        entry.append(name, ': ' + file.label); parent.appendChild(entry);
      }
      function deviceReport(job) {
        var row = el('div', null, 'brow'), body = el('div', null, 'btxt');
        row.appendChild(body); jobs.appendChild(row);
        if (!U.cloudUI.deviceAccountsMatch(job)) {
          deviceViews.delete(job.id);
          body.appendChild(el('span', 'Connect the original accounts to check a device deletion.', 'bs'));
          return;
        }
        var checks = deviceViews.get(job.id);
        (checks ? checks.results : U.cloudUI.deviceResult(job)).forEach(function (f) { resultRow(body, f); });
        body.appendChild(el('span', job.finished ? 'The reviewed lines moved to the Bin.' : 'Checking status does not remove any downloads.', 'bs'));
        if (checks && !checks.ready && !job.finished) body.appendChild(el('span', 'To try deleting again, dismiss this report and review Delete again.', 'bs'));
        var actions = el('div', null, 'btop device-delete-actions'); body.appendChild(actions);
        function action(label, run) {
          var btn = el('button', label, 'ubtn'); btn.type = 'button'; actions.appendChild(btn);
          btn.addEventListener('click', async function () {
            Array.from(actions.children).forEach(function (b) { b.disabled = true; });
            try { await run(); }
            catch (e) { await U.modal.ask('Device deletion status', e.message, [{ label: 'OK', value: true, primary: true }], true); again(); return; }
            await draw(); U.refresh();
          });
        }
        if (!job.finished) action('Check status', async function () { deviceViews.set(job.id, await U.cloudUI.checkDeviceDelete(job.id)); });
        if (!job.finished && checks && checks.ready) action('Move reviewed lines to Bin', async function () {
          await U.cloudUI.finishDeviceDelete(job.id); deviceViews.delete(job.id);
        });
        action('Dismiss report', async function () { await U.cloudUI.dismissDeviceDelete(job.id); deviceViews.delete(job.id); });
      }
      async function draw() {
        var pending = await U.cloudUI.pendingDeletes(), device = await U.cloudUI.pendingDeviceDeletes();
        jobs.textContent = '';
        if (pending.length) jobs.appendChild(el('div', 'Cloud deletion status', 'blab'));
        pending.forEach(function (job) {
          var row = el('div', null, 'brow'), text = el('div', null, 'btxt');
          row.appendChild(text);
          if (!U.cloudUI.deleteAccountsMatch(job.entries)) {
            text.appendChild(el('span', 'Connect the original accounts to check a cloud deletion.', 'bs'));
          } else {
            U.cloudUI.deleteResult(job).forEach(function (file) { resultRow(text, file); });
            var needsCheck = job.entries.some(function (entry) { return entry.state === 'checking' || entry.state === 'removed'; });
            var button = el('button', needsCheck ? 'Check status' : 'Dismiss report', 'ubtn');
            button.type = 'button'; row.appendChild(button);
            button.addEventListener('click', async function () {
              button.disabled = true;
              try {
                if (needsCheck) await U.cloudUI.checkDeletion(job.id);
                else await U.cloudUI.dismissDeletion(job.id);
              } catch (e) {
                await U.modal.ask('Cloud deletion status', e.message, [{ label: 'OK', value: true, primary: true }], true);
                again(); return;
              }
              await draw(); U.refresh();
            });
          }
          jobs.appendChild(row);
        });
        if (device.length) jobs.appendChild(el('div', 'Device deletion status', 'blab'));
        device.forEach(deviceReport);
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
          var name = el('span', it.name, 'bt'); name.dir = 'auto';
          if (U.cloudUI.fileName) U.cloudUI.fileName(name, it.name);
          txt.appendChild(name);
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
      function viewCopy(title, text, newerFile) {
        var body = el('div');
        body.appendChild(el('div', text, 'bview'));
        var bar = el('div', null, 'bar');
        var back = el('button', 'Back to Recovered', 'ubtn pri');
        back.type = 'button';
        back.addEventListener('click', function () { again(); });
        bar.appendChild(back);
        body.appendChild(bar);
        U.modal.open(title, body, { userTitle: true, cls: newerFile ? 'recovered-file-view' : '' });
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
          var title = el('span', U.guard.backupTitle(b) || 'Untitled', 'bt'); title.dir = 'auto'; txt.appendChild(title);
          txt.appendChild(el('span', keptLabel(b), 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View kept copy', 'bres', function () {
            viewCopy(U.guard.backupTitle(b) || 'Kept copy', backupText(b));
          }));
          row.appendChild(iconButton('undo', 'Restore kept copy', 'bres', async function () {
            try {
              if (!await U.sync.restoreBackup(b)) throw new Error('This kept copy no longer exists.');
            } catch (e) {
              await U.modal.ask('Kept copy not restored', e && e.kind === 'quota-backup' ?
                'There is not enough browser storage to preserve the current version. Free space and try again. Neither version was changed.' :
                'The copy is no longer available or could not be restored. Review Recovered before trying again.',
              [{ label: 'Back to Recovered', value: true, primary: true }], true);
              again(); return;
            }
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
          var title = el('span', (node && (node.title || node.url)) || o.id, 'bt'); title.dir = 'auto'; txt.appendChild(title);
          txt.appendChild(el('span', o.reason === 'unreadable' ? 'Unreadable file' :
            o.reason === 'loop' ? 'Parent chain loops' : 'Parent page is missing', 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View page file', 'bres', async function () {
            var raw = await U.data.read(norm(o.id));
            viewCopy((node && node.title) || o.id, raw == null ? 'The file is no longer on this device.' : backupText({ content: raw, deleted: false }));
          }));
          if (node && !node.deleted) {
            var expected = { parent: node.parent, order: node.order, tab: node.tab };
            var binding = U.outline.recoveryContext();
            row.appendChild(iconButton('undo', 'Restore to Home', 'bres', async function () {
              function stillHere() {
                try { U.outline.checkRecoveryAccount(binding); return row.isConnected; }
                catch (e) { return false; }
              }
              var result;
              try { result = await U.data.moveOneOutlineNode(o.id, expected, null, node.order, [], stillHere, true); }
              catch (e) { /* No unconditional recovery write after a failed check. */ }
              if (!stillHere()) return;
              if (!result || !result.applied) {
                await U.modal.ask('Page was not moved', result ? 'The saved page or its parent changed since this list opened. Nothing was changed.' : 'The page could not be moved. Nothing was changed.',
                  [{ label: 'Back to Recovered', value: true, primary: true }], true);
                if (U.session.signedIn()) again();
                return;
              }
              await draw();
              U.refresh();
            }));
          }
          list.appendChild(row);
        });
        newer.forEach(function (f) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          txt.appendChild(el('bdi', f.path.replace(/^\//, ''), 'bt recovered-file-path'));
          txt.appendChild(el('span', 'Newer format v' + f.v + ' \u2014 read-only, update Ultima to edit it', 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View newer-format file', 'bres', async function () {
            var raw = await U.data.read(f.path);
            viewCopy(f.path.replace(/^\//, ''), raw == null ? 'The file is no longer on this device.' : backupText({ content: raw, deleted: false }), true);
          }));
          list.appendChild(row);
        });
      }
      draw();
    }
  };
})();
