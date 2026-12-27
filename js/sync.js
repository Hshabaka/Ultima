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
   9. Offline is normal: edits stay on the device (dirty) and go when the connection is back.
   10. Each store is bound to the account it first synced with (guard.js). A different account signing in,
       an app folder that comes back empty while known files exist, or a pull that would delete a large
       share of known files at once pauses that store with a warning instead of applying anything:
       no deletions are read into this device and none propagate to the other store. Switching account,
       accepting the deletions, or re-uploading the missing files is always an explicit user choice.
   11. Resolving a conflict either way keeps the losing copy on this device for 5 days, reachable and
       restorable from Settings > Delete > Recovered.
   12. Never downgrade (FORMAT.md): a file written by a newer Ultima (v above format.js FMT) is
       read-only here. Pull, push and export carry it exactly as stored, but the data API refuses
       any edit, delete or older restore that would rewrite it at this build's version. */
(function () {
  'use strict';
  var U = window.Ultima, store = U.store;

  /* ============ Part 6: status, in one place ============ */
  var S = U.sync = {
    status: { phase: 'idle', lastOk: null, deviceHeld: false, kind: null, error: null, store: null, waiting: 0, conflicts: 0, progress: null, guards: [], audioWaiting: 0, providerErrors: [], fileErrors: [] },
    listeners: [], timer: null, running: null, asked: {}, askedGuard: {}
  };

  S.onChange = function (fn) { S.listeners.push(fn); };

  function setStatus(patch) {
    for (var k in patch) S.status[k] = patch[k];
    S.listeners.forEach(function (f) { try { f(S.status); } catch (e) { /* a listener must not break sync */ } });
  }

  S.weeklyStatus=function (message) {setStatus({weeklyHold:message});};

  /* Paused stores (guard.js decisions, persisted per store in meta): [{ id, name, kind, ... }].
     A paused store is not pulled, pushed, or written to by audio until the user decides. */
  async function loadGuards() {
    var out = [], rs = U.session.active();
    for (var i = 0; i < rs.length; i++) {
      var g = await store.getMeta('guard.' + rs[i].id);
      if (g && g.state !== 'approved') out.push(Object.assign({ id: rs[i].id, name: rs[i].name }, g));
    }
    return out;
  }
  S.isPaused = function (id) {
    return S.status.guards.some(function (g) { return g.id === id; });
  };

  S.guardText = U.syncPresentation.guardText;

  var audioCountVersion = 0;
  S.recountAudio = async function () {
    if (!store.queueCount) return;
    var version = ++audioCountVersion;
    var waiting;
    try { waiting = await store.queueCount(); } catch (e) { waiting = null; }
    if (version === audioCountVersion && !U.session.changing && S.status.audioWaiting !== waiting) {
      setStatus({ audioWaiting: waiting });
    }
  };
  async function recount() {
    var work = await Promise.all([store.counts(), loadGuards(), S.recountAudio().catch(function () {})]);
    var counts = work[0]; counts.guards = work[1];
    counts.dropboxReview = (await S.listDropboxReview()).length;
    setStatus(counts);
  }
  S.recount = recount;

  function providerWide(kind) {
    return kind === 'auth' || kind === 'network' || kind === 'limit' || kind === 'scope';
  }
  /* Keep one problem per provider. A provider-wide outage outranks a file error. */
  function rememberProvider(problems, provider, e) {
    var kind = e && e.kind || 'unknown', prior = problems.find(function (p) { return p.id === provider.id; });
    if (!prior) problems.push({ id: provider.id, name: provider.name, kind: kind });
    else if (!providerWide(prior.kind) && providerWide(kind)) prior.kind = kind;
  }
  S.providerHasError = function (name, kind) {
    return S.status.providerErrors.some(function (p) { return p.name === name && p.kind === kind; }) ||
      (S.status.kind === kind && S.status.store === name);
  };
  S.presentStatus = function (status) { return U.syncPresentation.present(status || S.status); };
  S.text = function () { return U.syncPresentation.details(S.status); };

  /* ============ Records: what each store knows ============ */
  function synced(rec, id) { return !!rec.sv && rec.sv[id] === rec.v; }

  /* Provenance is only ever the provider's own acknowledgement of a create-only
     request this device made, for the exact stored path under the adapter root, the
     bound stable account, the same session, and that one acknowledged revision.
     It never extends to a later revision, a pulled copy, an import or a conflict. */
  function firstRemoteCreate(rec, id, ack, session, bound) {
    var now = currentIdentity(U.session.get(id));
    return id === 'dbx' && !!rec && !rec.deleted && !rec.dropboxReviewOnly && !rec.pulled &&
      !Object.keys(rec.revs || {}).length && !hasDetached(rec) &&
      !!ack && typeof ack.rev === 'string' && !!ack.rev && ack.pathExact === true &&
      !!session && session === currentSignIn(id) &&
      !!bound && !!now && typeof now.id === 'string' && now.id === bound;
  }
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

  function hasDetached(rec) { return !!(rec.detached && rec.detached.length); }

  /* An older open tab only retains a clean tombstone when uploading is set.
     Reserve a non-provider marker: no store can treat it as an upload. */
  var DETACHED_HOLD = 'detached-hold-v1';
  function finishRecord(rec) {
    if (rec.deleted && hasDetached(rec)) {
      if (!rec.uploading) rec.uploading = DETACHED_HOLD;
    } else if (rec.uploading === DETACHED_HOLD) delete rec.uploading;
    /* A record this device created is a local original only until OneDrive has it. */
    if (rec.localOrigin && rec.revs && rec.revs.od) delete rec.localOrigin;
    if (rec.reviewLocalAttempt && rec.revs.od) delete rec.reviewLocalAttempt;
    settle(rec);
    return rec.deleted && !rec.dirty && !rec.uploading && !hasDetached(rec) && !rec.reviewOneDrive?.rev ? null : rec;
  }

  /* The connected stores that still hold this file. */
  function holders(rec) {
    var act = activeIds();
    return Object.keys(rec.revs || {}).filter(function (id) { return rec.revs[id] && act.indexOf(id) >= 0; });
  }

  /* A store no longer has this file and this device has no edits for it: the delete wins, and goes on to the other stores. */
  function dropHere(id, rec) {
    delete rec.revs[id];
    if (!holders(rec).length && !rec.uploading && !hasDetached(rec) && !rec.reviewOneDrive?.rev) return null;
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

  /* Disconnect resets current provider metadata without forgetting what the
     former account still held. Only that same, verified identity may resume it. */
  S.forget = async function (id) {
    var bound = await store.getMeta('account.' + id) || null;
    var all = await store.list('');
    for (var i = 0; i < all.length; i++) {
      await store.mutateFile(all[i].path, function (r) {
        if (!r) return;
        if (r.revs[id] || r.uploading === id) {
          var refs = r.detached || [];
          refs = refs.filter(function (x) {
            return x.provider !== id || !(U.guard.compareIdentity(x.account, bound) === 'ok' || (!x.account && !bound));
          });
          var link = id === 'od' && r.reviewOneDrive?.rev && bound?.id === r.reviewOneDrive.od ? r.reviewOneDrive : null;
          var old = {provider:id,account:bound,rev:r.revs[id] || null,sv:r.sv[id],uploading:r.uploading === id};
          if (link) { old.reviewAttempt = link.attempt; old.reviewRoot = link.root; }
          refs.push(old);
          r.detached = refs;
        }
        if (id === 'dbx' && !r.deleted && !r.localOrigin && r.revs.dbx && !r.revs.od) r.dropboxReviewOnly = true;
        delete r.revs[id]; delete r.sv[id]; dropConflict(r, id);
        if (r.uploading === id) delete r.uploading;
        return finishRecord(r);
      });
    }
    await store.setMeta('cursor.' + id, null);
    delete pullProof[id];
    var rotation = await store.getMeta(SNAP_ROTATION);
    if (rotation && Array.isArray(rotation.targets) && rotation.targets.some(function (r) { return r.provider === id; })) {
      await cancelSnapshotCleanup(rotation); // a new target set needs a new snapshot
    }
    await store.setMeta('sig.' + id, null);
    await store.setMeta('account.' + id, null);
    await store.setMeta('guard.' + id, null);
    S.asked = {};
    await recount();
  };

  S.pendingFor = async function (id) {
    var files = (await store.list('')).filter(function (r) { return !synced(r, id); });
    var deletes = files.filter(function (r) { return r.deleted && (r.revs[id] || r.uploading === id); }).length;
    var waiting = files.filter(function (r) { return !r.deleted || r.revs[id] || r.uploading === id; });
    var key = waiting.map(function (r) { return [r.path, r.v, !!r.deleted, r.revs[id], r.uploading]; });
    key.sort(function (a, b) { return a[0].localeCompare(b[0]); });
    return { edits: waiting.length - deletes, deletes: deletes, key: JSON.stringify(key) };
  };

  async function attachFormerStore(id, identity, all) {
    if (!U.guard.knownIdentity(identity)) return;
    function matching(x) { return x.provider === id && U.guard.compareIdentity(x.account, identity) === 'ok'; }
    for (var i = 0; i < all.length; i++) {
      if (!hasDetached(all[i]) || !all[i].detached.some(matching)) continue;
      var updated = await store.mutateFile(all[i].path, function (r) {
        if (!r || !hasDetached(r) || id === 'od' && (r.reviewBackupRemoval || r.reviewOneDrive)) return;
        var match = r.detached.find(matching);
        if (!match) return;
        if (!r.revs[id]) {
          if (match.rev) r.revs[id] = match.rev;
          if (match.sv !== undefined) r.sv[id] = match.sv;
          else delete r.sv[id];
          if (!r.revs[id] && match.uploading && (!r.uploading || r.uploading === DETACHED_HOLD)) r.uploading = id;
        }
        r.detached = r.detached.filter(function (x) { return x !== match; });
        if (!r.detached.length) delete r.detached;
        return finishRecord(r);
      });
      if (updated === null) all.splice(i--, 1);
      else if (updated) all[i] = updated;
    }
  }

  /* ============ Data API: what views use to read and write content ============ */
  /* Paths are relative to the app folder, one folder per page, one small JSON file per item:
     "/nodes/<id>.json". Views never talk to a store; they call these and sync does the rest. */
  function isSynced(path) { return /\.json$/i.test(path); }

  /* What a raw export may bring back (backup.js): synced .json files, plus the legacy
     /records/<id>.webm files older versions kept in the file store. Never the user's
     cloud-files folder: that is not app data and no export contains it. */
  function isRestorable(path) {
    return (isSynced(path) && !/^\/cloud files(?:\/|$)/i.test(path)) || /^\/records\/[\w-]+\.webm$/i.test(path);
  }

  function editedFile(path, r, next) {
    if (next === undefined || (next === null && (!r || r.deleted))) return;
    /* Never downgrade, checked against the freshest record in this transaction:
       a newer-format file refuses edits, deletes and older restores alike. */
    U.format.assertWritable(path, r && !r.deleted ? r.content : null, next);
    if (next === null && !r.backupRotation && !r.uploading && !Object.values(r.revs).some(Boolean) && !hasDetached(r)) return null;
    r = r || { path: path, revs: {}, sv: {}, pulled: null, v: 0 };
    r.deleted = next === null;
    if (next !== null) r.content = next;
    r.v = (r.v || 0) + 1;
    return finishRecord(r);
  }

  function createdInGeneration(row,kind) {
    if(row&&U.generationRuntime?.selected()) {
      if(kind==='node')row.generationBirth=crypto.randomUUID().replace(/-/g,'');
      else if(kind)row.generationNew=kind;
    }
    return row;
  }

  async function changeFile(path, edit, raw, allow, blockTagsPath, addedMedia, outlineDraft, linkedPath, born) {
    if (raw ? !isRestorable(path) : !isSynced(path)) throw new Error('only .json files are synced');
    var result = await store.mutateFile(path, function (r, related, linked) {
      if (allow && !allow(r)) return;
      if (!U.session.signedIn()) throw new Error('Sign in before editing');
      var next = edit(r && !r.deleted ? r.content : null, r, related, linked);
      var edits=editedFile(path,r,next);
      return r?edits:createdInGeneration(edits,born===true?'node':born);
    }, blockTagsPath, addedMedia, outlineDraft, linkedPath);
    if (result !== undefined) { S.soon(); scheduleCounts(); }
    return result;
  }

  async function splitLine(first, second, build, stillHere) {
    if (first === second || !/^\/nodes\/[\w-]+\.json$/i.test(first) || !/^\/nodes\/[\w-]+\.json$/i.test(second)) throw new Error('Invalid line');
    await store.splitLine(first, second, function (r) {
      if (U.session.changing || !U.session.signedIn() || !stillHere()) throw new Error('Open the line again after signing in.');
      if (!r || r.deleted) throw new Error('Open the changed line again before splitting.');
      var next = build(r.content);
      U.format.assertWritable(first, r.content, next[0]);
      U.format.assertWritable(second, null, next[1]);
      r.content = next[0]; r.v = (r.v || 0) + 1;
      return [finishRecord(r), createdInGeneration(finishRecord({ path: second, content: next[1], revs: {}, sv: {}, pulled: null, v: 1, deleted: false }),'node')];
    });
    S.soon(); scheduleCounts();
  }

  async function createTaggedPair(tagPath, build) {
    if (!/^\/tags\/[\w-]+\.json$/i.test(tagPath)) throw new Error('Choose an existing tag.');
    await store.createTaggedPair(tagPath, function (def, siblings) {
      if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before editing');
      var pair = build(def, siblings);
      var id = pair.length === 2 && /^\/nodes\/([\w-]+)\.json$/.exec(pair[0].path);
      if (!id || pair[1].path !== '/tagdata/' + id[1] + '.json') throw new Error('Invalid new tagged item.');
      return pair.map(function (f,i) {
        U.format.assertWritable(f.path, null, f.text);
        return createdInGeneration(finishRecord({ path: f.path, content: f.text, revs: {}, sv: {}, pulled: null, v: 1, deleted: false }),i?'tagdata':'node');
      });
    });
    S.soon(); scheduleCounts();
  }

  async function addLineTag(id, tagId, edit, existing) {
    if (!/^[\w-]+$/.test(id) || !/^[\w-]+$/.test(tagId)) throw new Error('Invalid tag or line');
    var nodePath = U.tree.path(id), dataPath = U.tags.tpath(id), defPath = U.tags.path(tagId);
    function write(path, rec, text) {
      if (text === undefined) return;
      U.format.assertWritable(path, rec && !rec.deleted ? rec.content : null, text);
      var created=!rec;
      rec = rec || { path: path, revs: {}, sv: {}, pulled: null, v: 0 };
      rec.content = text; rec.deleted = false; rec.v = (rec.v || 0) + 1;
      return created?createdInGeneration(finishRecord(rec),path===dataPath?'tagdata':'tag'):finishRecord(rec);
    }
    await store.addLineTag(nodePath, dataPath, existing ? defPath : null, function (node, tagData, definition) {
      if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before editing');
      var result = edit(node, tagData, definition);
      return [write(nodePath, node, result.node), write(dataPath, tagData, result.tags), existing ? undefined : write(defPath, null, result.def)];
    });
    S.soon(); scheduleCounts();
  }

  async function tagSelection(ids, tagId, inspect) {
    if (!/^[\w-]+$/.test(tagId) || !ids.length || new Set(ids).size !== ids.length || ids.some(function (id) { return !/^[\w-]+$/.test(id); })) {
      throw new Error('Select existing lines and a tag.');
    }
    var dataPaths = ids.map(U.tags.tpath), writes = 0;
    await store.tagSelection(ids.map(U.tree.path), dataPaths, U.tags.path(tagId), function (definition, nodes, data) {
      if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before editing');
      var edited = inspect(definition, nodes, data);
      return edited.reduce(function (out, text, i) {
        if (text === undefined) return out;
        var path = dataPaths[i], record = data[i], previous = record && !record.deleted ? record.content : null;
        U.format.assertWritable(path, previous, text);
        record = record || { path: path, revs: {}, sv: {}, pulled: null, v: 0 };
        record.content = text; record.deleted = false; record.v = (record.v || 0) + 1;
        out.push(records[i]?finishRecord(record):createdInGeneration(finishRecord(record),'tagdata')); writes++;
        return out;
      }, []);
    });
    if (writes) { S.soon(); scheduleCounts(); }
  }

  var countTimer;
  function scheduleCounts() {
    clearTimeout(countTimer);
    countTimer = setTimeout(function () { recount().catch(function () {}); }, 100);
  }

  async function applyReviewedTagEdit(tagPath, stillHere, review) {
    if (!/^\/tags\/[\w-]+\.json$/i.test(tagPath)) throw new Error('Invalid tag');
    var count = await withSyncLock(function () {
      return store.reviewTagBatch(tagPath, function (records) {
        if (!U.session.signedIn() || U.session.changing || !stillHere()) throw new Error('Sign in again before changing this tag.');
        var edits = review(records), current = new Map(), seen = new Set();
        records.forEach(function (r) { current.set(r.path.toLowerCase(), r); });
        return edits.map(function (edit) {
          var key = edit.path.toLowerCase(), r = current.get(key);
          if ((key !== tagPath.toLowerCase() && !/^\/tagdata\/[\w-]+\.json$/i.test(key)) ||
              !r || r.deleted || seen.has(key) || (r.conflict && Object.keys(r.conflict).length)) {
            throw new Error('The reviewed files changed or have a sync conflict. Nothing was removed.');
          }
          seen.add(key);
          U.format.assertWritable(edit.path, r.content, edit.text);
          r.content = edit.text; r.v = (r.v || 0) + 1;
          return finishRecord(r);
        });
      });
    });
    if (count) { S.soon(); scheduleCounts(); }
    return count;
  }

  function replaceScope(snapshot) {
    return snapshot.files.filter(function (r) { return isRestorable(r.path) && !/^\/(?:backups|records)\//i.test(r.path); })
      .sort(function (a, b) { return a.path.localeCompare(b.path); });
  }

  function replaceSession() {
    function state() {
      return U.session.active().map(function (r) { return [r.id, currentSignIn(r.id), currentIdentity(r)]; });
    }
    var initial = JSON.stringify(state());
    return function () { return JSON.stringify(state()) === initial; };
  }

  function sameReplaceReview(expected, current) {
    var a = replaceScope(expected), b = replaceScope(current);
    return a.length === b.length && a.every(function (x, i) {
      var y = b[i];
      return x.path === y.path && x.v === y.v && !!x.deleted === !!y.deleted && x.content === y.content &&
        JSON.stringify([x.revs, x.sv, x.conflict, x.uploading, x.detached]) === JSON.stringify([y.revs, y.sv, y.conflict, y.uploading, y.detached]);
    }) && expected.queue.length === current.queue.length && expected.queue.every(function (q, i) {
      var y = current.queue[i];
      return q.id === y.id && q.nid === y.nid && q.data === y.data;
    });
  }

  async function replaceImport(imported, reviewed, recovery) {
    if (!reviewed || !recovery || !recovery.bytes || !recovery.bytes.length) throw new Error('Review the import and prepare a recovery point first.');
    if (!navigator.locks || !navigator.locks.request) throw new Error('This browser cannot pause sync during Replace. No data was changed. Use Merge or try a browser that supports it.');
    var report = await withSyncLock(function () {
      return store.commitImport(function (current) {
        if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before importing');
        if ((reviewed.session && !reviewed.session()) || !sameReplaceReview(reviewed, current)) {
          var stale = new Error('This device changed after your import preview. No files were imported by Replace.');
          stale.kind = 'replace-stale';
          throw stale;
        }
        var byKey = new Map(), incoming = new Set(), writes = [];
        replaceScope(current).forEach(function (r) { byKey.set(r.path.toLowerCase(), r); });
        var result = { added: 0, same: 0, kept: 0, replaced: 0, removed: 0, queueAdded: 0, queueSame: 0 };
        function write(path, text, r) {
          if (r && r.conflict && Object.keys(r.conflict).length) throw new Error('Resolve the sync conflict for ' + path + ' before Replace. No data was changed.');
          U.format.assertWritable(path, r && !r.deleted ? r.content : null, text);
          if (text === null && !r.uploading && !Object.values(r.revs).some(Boolean) && !hasDetached(r)) {
            writes.push({ path: path, record: null });
            return;
          }
          r = r || { path: path, revs: {}, sv: {}, pulled: null, v: 0 };
          r.deleted = text === null;
          if (text !== null) r.content = text;
          r.v = (r.v || 0) + 1;
          writes.push({ path: path, record: finishRecord(r) });
        }
        imported.files.forEach(function (f) {
          var key = U.format.importKey(f.path);
          if (!isRestorable(f.path) || /^\/(?:backups|records)\//i.test(f.path)) throw new Error('This export includes files that Replace cannot restore.');
          var r = byKey.get(key);
          if (incoming.has(key)) throw new Error('This export contains a duplicate file.');
          incoming.add(key);
          if (r && !r.deleted && r.content === f.content) { result.same++; return; }
          result[r && !r.deleted ? 'replaced' : 'added']++;
          write(f.path, f.content, r);
        });
        byKey.forEach(function (r, key) {
          if (!r.deleted && !incoming.has(key)) { write(r.path, null, r); result.removed++; }
        });
        return { files: writes, audio: imported.queue, recovery: recovery, result: result };
      });
    });
    S.soon(); scheduleCounts();
    return report;
  }

  /* Merge must not expose a partial batch to another tab or a scheduled push.
     The transaction also preserves existing separately stored recording copies. */
  async function mergeImport(imported, reviewedTombstones, reviewedSession) {
    var stillHere = reviewedSession || replaceSession();
    var report = await withSyncLock(function () {
      return store.commitImport(function (current) {
        if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before importing');
        if (!stillHere()) throw new Error('The account changed after your import preview. Reopen it before importing.');
        var byKey = new Map(), seen = new Set(), writes = [];
        current.files.forEach(function (r) { byKey.set(r.path.toLowerCase(), r); });
        var result = { added: 0, same: 0, kept: 0, replaced: 0, removed: 0, pendingDelete: 0, queueAdded: 0, queueSame: 0 };
        imported.files.forEach(function (f) {
          var key = U.format.importKey(f.path);
          if (!isRestorable(f.path) || typeof f.content !== 'string') throw new Error('This export includes a file that Merge cannot restore.');
          var record = byKey.get(key);
          if (seen.has(key)) throw new Error('This export contains a duplicate file.');
          seen.add(key);
          if (reviewedTombstones.has(key) || (record && record.deleted)) result.pendingDelete++;
          else if (record) result[record.content === f.content ? 'same' : 'kept']++;
          else {
            writes.push({ path: f.path, record: finishRecord({ path: f.path, content: f.content, revs: {}, sv: {}, pulled: null, v: 1, deleted: false }) });
            result.added++;
          }
        });
        return { files: writes, audio: imported.queue, result: result };
      });
    });
    S.soon(); scheduleCounts();
    return report;
  }

  /* Keyboard and drag moves depend on the source position, the displayed
     anchors and an unbroken destination chain. Validate them before writing. */
  async function moveOneOutlineNode(id, previous, parent, order, anchors, stillHere, requireUnplaced) {
    var ids = anchors.map(function (n) { return n.id; });
    if (![id].concat(ids, parent ? [parent] : []).every(function (key) { return typeof key === 'string' && /^[\w-]+$/.test(key); }) || !Number.isFinite(order)) {
      throw new Error('The line position could not be checked. No move was saved.');
    }
    var path = U.tree.path(id), dest = parent ? U.tree.path(parent) : null;
    function node(rec) {
      if (!rec || rec.deleted) return null;
      var n = U.tree.parse(rec).node;
      return n && n.fmt <= U.format.FMT && U.tree.path(n.id).toLowerCase() === rec.path.toLowerCase() ? n : null;
    }
    function parentPath(rec) {
      if (!rec || rec.deleted) return false;
      var n = node(rec);
      if (!n) return undefined;
      if (n.deleted) return false;
      if (!n.parent) return null;
      return /^[\w-]+$/.test(n.parent) ? U.tree.path(n.parent) : undefined;
    }
    function matches(n, p) { return n && !n.deleted && n.parent === p.parent && n.order === p.order && n.tab === p.tab; }
    var result = await store.moveOneOutlineNode(path, ids.map(U.tree.path), dest, parentPath, function (rows, reachable, unplaced) {
      var rec = rows.get(path.toLowerCase()), current = node(rec);
      if (!U.session.signedIn() || U.session.changing || !stillHere() || !reachable || (requireUnplaced && !unplaced) || !matches(current, previous) || !anchors.every(function (a) {
        return matches(node(rows.get(U.tree.path(a.id).toLowerCase())), a);
      })) return { applied: false, current: current };
      if (current.parent === parent && current.order === order) return { applied: true, current: current };
      var before = rec.content, raw = JSON.parse(before);
      raw.parent = parent; raw.order = order;
      var text = U.format.encode(raw);
      U.format.assertWritable(path, before, text);
      rec.content = text; rec.v = (rec.v || 0) + 1;
      return { applied: true, current: current, record: finishRecord(rec) };
    }, requireUnplaced);
    if (result.record) { S.soon(); scheduleCounts(); }
    return result;
  }

  /* The Outline and Tasks pickers commit a batch for a page, Home or a Home tab.
     Read current titles and unrelated fields without overwriting them. */
  async function moveSelectedNodes(expected, dest, stillHere, targetTab, taskMove) {
    function changed() {
      var error = new Error('The selected lines or destination changed. Open Move again. No selected lines moved.');
      error.kind = 'move-stale'; throw error;
    }
    if ((dest !== null && !/^[\w-]+$/.test(dest)) || !expected.length || expected.some(function (n) { return !/^[\w-]+$/.test(n.id); })) changed();
    if (targetTab && (dest !== null || !targetTab.id)) changed();
    var tab = targetTab && targetTab.id !== 'nd' ? targetTab.id : '';
    var selection = new Set(expected.map(function (n) { return n.id; }));
    if (selection.size !== expected.length || selection.has(dest)) changed();
    var moves = await withSyncLock(function () {
      return store.moveOutlineNodes(function (current, tabs) {
        if (!U.session.signedIn() || U.session.changing || !stillHere()) changed();
        if (targetTab) {
          var tabText = tabs && !tabs.deleted ? tabs.content : null;
          if (tabs && tabs.conflict && Object.keys(tabs.conflict).length) changed();
          if (tabText !== null) {
            var data;
            try { data = JSON.parse(tabText); } catch (e) { changed(); }
            if (!data || typeof data !== 'object' || Array.isArray(data) || U.format.isNewer(tabText)) changed();
          }
          var matching = U.home.decode(tabText).tabs.filter(function (t) { return t.id === targetTab.id; });
          if (matching.length !== 1 || matching[0].name !== targetTab.name) changed();
        }
        var nodes = new Map();
        current.forEach(function (r) {
          if (r.deleted) return;
          var n = U.tree.parse(r).node;
          if (n && r.path.toLowerCase() === U.tree.path(n.id).toLowerCase()) nodes.set(n.id, { n: n, r: r });
        });
        function available(entry) { return entry && !entry.n.deleted; }
        function conflicted(entry) { return entry.r.conflict && Object.keys(entry.r.conflict).length; }
        function verifyChain(id, blockSelection) {
          var chain = new Set();
          for (var next = id; next;) {
            if (chain.has(next) || chain.size >= 1000 || (blockSelection && selection.has(next))) changed();
            var entry = nodes.get(next);
            if (!available(entry)) changed();
            chain.add(next); next = entry.n.parent;
          }
        }
        if (dest) {
          var to = nodes.get(dest);
          verifyChain(dest, true);
          if (conflicted(to) || to.n.fmt > U.format.FMT || !U.outline.isRealPage(to.n)) changed();
        }
        var last = null;
        nodes.forEach(function (entry, id) {
          if ((taskMove || !selection.has(id)) && available(entry) && entry.n.parent === dest &&
              (dest || !(targetTab || taskMove) || entry.n.tab === tab)) {
            last = last === null ? entry.n.order : Math.max(last, entry.n.order);
          }
        });
        var result = [], records = [];
        expected.forEach(function (e) {
          var entry = nodes.get(e.id);
          if (!available(entry) || conflicted(entry) || (entry.n.parent || null) !== e.parent || entry.n.order !== e.order || entry.n.tab !== e.tab) changed();
          verifyChain(entry.n.parent, true);
          var nextOrder = last === null ? 0 : last + 1;
          if (!Number.isFinite(nextOrder) || (last !== null && nextOrder <= last)) changed();
          last = nextOrder;
          var old = entry.r.content, raw = JSON.parse(old);
          raw.parent = dest; raw.order = nextOrder;
          if (targetTab || taskMove) { if (tab) raw.tab = tab; else delete raw.tab; }
          /* Captures need a checkbox if they leave the Tasks root. Keep one set in another tab. */
          if (taskMove && e.capture && (dest || tab !== 'tasks') && !entry.n.cb) raw.cb = 1;
          var text = U.format.encode(raw);
          U.format.assertWritable(entry.r.path, old, text);
          entry.r.content = text; entry.r.v = (entry.r.v || 0) + 1;
          records.push(finishRecord(entry.r));
          result.push({ id: e.id, parent: dest, order: nextOrder, tab: targetTab || taskMove ? tab : entry.n.tab });
        });
        return { records: records, moves: result };
      }, targetTab && U.home.TPATH);
    });
    if (moves.length) { S.soon(); scheduleCounts(); }
    return moves;
  }

  /* Delete the reviewed Home tab and move its current root lines together.
     A line added before the transaction belongs to the tab and moves too. */
  async function deleteHomeTab(source, destination, check) {
    function changed() {
      var error = new Error('Home tabs changed. Reopen Delete to review the destination. No lines moved.');
      error.kind = 'move-stale'; throw error;
    }
    var path = U.home.TPATH;
    await withSyncLock(function () {
      return store.moveOutlineNodes(function (records, current) {
        if (!U.session.signedIn() || U.session.changing || !check()) changed();
        if (!current || current.deleted || (current.conflict && Object.keys(current.conflict).length)) changed();
        var before = current.content, rawTabs;
        try { rawTabs = JSON.parse(before); } catch (e) { changed(); }
        if (!rawTabs || !Array.isArray(rawTabs.tabs)) changed();
        var data = U.home.decode(before), tabs = data.tabs;
        var shown = tabs.filter(function (t) { return t.id === source.id; });
        var replacement = tabs.find(function (t) { return t.id !== source.id; });
        if (shown.length !== 1 || shown[0].name !== source.name || shown[0].icon !== source.icon || shown[0].tint !== source.tint ||
            !replacement || replacement.id !== destination.id || replacement.name !== destination.name ||
            tabs.filter(function (t) { return t.id === replacement.id; }).length !== 1) changed();
        data.tabs = tabs.filter(function (t) { return t.id !== source.id; });
        data.tabs.forEach(function (t, i) { t.order = i; });
        var next = U.home.encodeTabs(data);
        U.format.assertWritable(path, before, next);
        var from = source.id === 'nd' ? '' : source.id, to = destination.id === 'nd' ? '' : destination.id;
        var writes = [];
        records.forEach(function (record) {
          if (record.deleted) return;
          var n = U.tree.parse(record).node;
          if (!n || n.deleted || n.parent || n.tab !== from) return;
          if (U.tree.path(n.id).toLowerCase() !== record.path.toLowerCase() || (record.conflict && Object.keys(record.conflict).length)) changed();
          var old = record.content, raw = JSON.parse(old);
          if (to) raw.tab = to; else delete raw.tab;
          var text = U.format.encode(raw);
          U.format.assertWritable(record.path, old, text);
          record.content = text; record.v = (record.v || 0) + 1;
          writes.push(finishRecord(record));
        });
        current.content = next; current.v = (current.v || 0) + 1;
        writes.push(finishRecord(current));
        return { records: writes };
      }, path, 'No lines moved and no tab was deleted.');
    });
    S.soon(); scheduleCounts();
  }

  /* A drag-free Tasks reorder is a patch to ranks, not a replay of whole notes. */
  async function rankTasks(plan, stillHere) {
    function changed() {
      var error = new Error('Tasks changed in another tab. Their order was not changed.');
      error.kind = 'rank-stale'; throw error;
    }
    var count = await withSyncLock(function () {
      return store.rankTasks([U.tree.DIR, U.tags.DIR, U.tags.TDIR], U.home.TPATH, function (snapshot, tabs) {
        if (!U.session.signedIn() || U.session.changing || !stillHere()) changed();
        var updates = plan(snapshot, tabs && !tabs.deleted ? tabs.content : null);
        if (!updates) changed();
        var nodes = new Map(snapshot[0].map(function (r) { return [r.path.toLowerCase(), r]; }));
        return updates.map(function (update) {
          var path = U.tree.path(update.id), record = nodes.get(path.toLowerCase());
          var n = record && !record.deleted && U.tree.parse(record).node;
          if (!n || n.id !== update.id || n.deleted || (record.conflict && Object.keys(record.conflict).length)) changed();
          var before = record.content, raw = JSON.parse(before);
          raw.tk = update.tk;
          var text = U.format.encode(raw);
          U.format.assertWritable(path, before, text);
          record.content = text; record.v = (record.v || 0) + 1;
          return finishRecord(record);
        });
      });
    });
    if (count) { S.soon(); scheduleCounts(); }
  }

  /* Soft delete only the reviewed active trees. Keep all other note bytes, tags
     and media. A scheduled sync can see either the old trees or all tombstones. */
  function reviewedTrash(groups, stillHere, links, deviceRows) {
    function changed() {
      var e = new Error('The selection or its child lines changed. Open Delete again. No selected lines moved to the Bin.');
      e.kind = 'trash-stale'; throw e;
    }
    var linkedRoots = new Map(), savedPaths = new Map(), blankTags = new Map();
    groups.forEach(function (group) {
      group.forEach(function (entry) { if (entry.blank) blankTags.set(entry.id, U.tags.tpath(entry.id).toLowerCase()); });
    });
    (deviceRows || []).forEach(function (r) { linkedRoots.set(r.id, r.item); });
    (links || []).forEach(function (e) {
      if (!/^\/cloud-links\/(od|dbx)-[a-f0-9]{64}\.json$/.test(e.path) || linkedRoots.has(e.id)) changed();
      linkedRoots.set(e.id, e.item);
      savedPaths.set(e.path, e);  /* like saving in selection order, the last reference writes the shared link */
    });
    return { paths: Array.from(savedPaths.keys()).concat(Array.from(blankTags.values())), plan: function (current) {
      if (!U.session.signedIn() || U.session.changing || !stillHere()) changed();
      var moved = [], entries = new Map(), children = new Map(), occupied = new Set(), visited = new Set(), writes = [], tags = new Map();
      current.forEach(function (r) {
        var path = r.path.toLowerCase();
        occupied.add(path);
        if (!r.deleted && path.indexOf(U.tags.TDIR) === 0) tags.set(path, r);
        if (r.deleted || !/^\/nodes\//i.test(r.path)) return;
        var n = U.tree.parse(r).node;
        if (!n || n.deleted || r.path.toLowerCase() !== U.tree.path(n.id).toLowerCase()) return;
        entries.set(n.id, { n: n, r: r });
        if (n.parent) {
          if (!children.has(n.parent)) children.set(n.parent, []);
          children.get(n.parent).push(n.id);
        }
      });
      groups.forEach(function (group) {
        var byId = new Map(), root = group[0];
        if (!root) changed();
        if (group.length > U.tree.removeLimit) {
          var tooMany = new Error(U.tree.removeLimitMessage()); tooMany.kind = 'soft-delete-limit'; throw tooMany;
        }
        group.forEach(function (e) {
          if (!/^[\w-]+$/.test(e.id) || visited.has(e.id)) changed();
          visited.add(e.id); byId.set(e.id, e);
          var entry = entries.get(e.id);
          if (e.draft) {
            if (occupied.has(U.tree.path(e.id).toLowerCase()) || children.has(e.id)) changed();
          } else if (!entry || entry.n.parent !== e.parent || entry.n.t !== e.type ||
              (e.content !== undefined && entry.r.content !== e.content) || (e.title !== undefined && entry.n.title !== e.title) ||
              (e.snapshot !== undefined && U.tree.encode(entry.n) !== e.snapshot) ||
              entry.r.conflict && Object.keys(entry.r.conflict).length) changed();
          if (e.blank && entry) {
            var n = entry.n, tagRecord = tags.get(blankTags.get(e.id));
            var data = tagRecord && U.tags.parseData(tagRecord);
            if (n.title !== '' || n.cb || n.t || n.a || n.fl.length || n.ref || n.img || n.cloud || n.url || n.lk ||
                n.order !== e.order || n.tab !== e.tab || children.has(e.id) ||
                (data && (data._bad || data.fmt > U.format.FMT || data.tags.length || Object.keys(data.values).length))) changed();
          }
        });
        var up = root.parent, chain = new Set([root.id]);
        while (up) {
          var parent = entries.get(up);
          if (!parent || chain.has(up) || chain.size >= 1000) changed();
          chain.add(up); up = parent.n.parent;
        }
        var rootEntry = entries.get(root.id);
        var item = rootEntry && rootEntry.n.t === 'cloud' && U.cloudUI && U.cloudUI.valid(rootEntry.n.cloud);
        var linked = linkedRoots.get(root.id);
        if (linked) {
          if (!item || Object.keys(linked).some(function (k) { return item[k] !== linked[k]; }) || group.length !== 1) changed();
        } else if (item) changed();
        var trash = U.tree.trashPatch();
        group.forEach(function (e, index) {
          if ((index && !byId.has(e.parent)) || (children.get(e.id) || []).some(function (id) { return !byId.has(id); })) changed();
          if (!e.draft) {
            var entry = entries.get(e.id), old = entry.r.content, raw = JSON.parse(old);
            raw.deleted = true; raw.dt = trash.dt; raw.trashGroup = trash.trashGroup;
            var text = U.format.encode(raw);
            U.format.assertWritable(entry.r.path, old, text);
            entry.r.content = text; entry.r.v = (entry.r.v || 0) + 1;
            writes.push(finishRecord(entry.r));
          }
          moved.push(e.id);
        });
      });
      if (Array.from(linkedRoots.keys()).some(function (id) { return !visited.has(id); })) changed();
      var prior = new Map(current.filter(function (r) { return savedPaths.has(r.path.toLowerCase()); }).map(function (r) { return [r.path.toLowerCase(), r]; }));
      savedPaths.forEach(function (e, path) {
        var r = prior.get(path);
        if (r && r.conflict && Object.keys(r.conflict).length) changed();
        var old = r && !r.deleted ? r.content : null, text = e.text(old);
        U.format.assertWritable(path, old, text);
        r = r || { path: path, revs: {}, sv: {}, pulled: null, v: 0 };
        r.deleted = false; r.content = text; r.v = (r.v || 0) + 1;
        writes.push(finishRecord(r));
      });
      return { writes: writes, moved: moved };
    } };
  }

  function needDeleteLock() {
    if (!navigator.locks || !navigator.locks.request) throw new Error('This browser cannot pause sync during this deletion. No selected lines moved to the Bin.');
  }

  async function applyReviewedTrash(review, device) {
    var moved = [];
    try {
      await store.softDeleteNodes(function (current) {
        var planned = review.plan(current); moved = planned.moved; return planned.writes;
      }, review.paths, device);
    } catch (e) {
      if (e && ['trash-stale', 'soft-delete-limit', 'format'].indexOf(e.kind) >= 0) throw e;
      throw new Error('Could not save the deletion. No selected lines moved to the Bin.');
    }
    return moved;
  }

  async function softDeleteSelected(groups, stillHere, links) {
    needDeleteLock();
    var review = reviewedTrash(groups, stillHere, links);
    var moved = await withSyncLock(function () { return applyReviewedTrash(review); });
    if (moved.length) { S.soon(); scheduleCounts(); }
    return moved;
  }

  /* Keep sync outside both the checked device-copy operation and its final local
     transaction. Cache writes are separately serialized by the caller, in this
     lock order (also used by logout): sync first, device cache second. */
  async function deviceDeleteSelected(groups, entries, stillHere, run) {
    needDeleteLock();
    var review = reviewedTrash(groups, stillHere, null, entries);
    var moved = [];
    var result = await withSyncLock(function () {
      return run(function () { return applyReviewedTrash(review, { checkOnly: true }); }, async function (receipt) {
        moved = await applyReviewedTrash(review, { receipt: receipt });
        return moved;
      });
    });
    if (moved.length) { S.soon(); scheduleCounts(); }
    return result;
  }

  /* Record a confirmed original removal without creating a restorable broken
     link, even if cleanup is interrupted before Bin purge stages its job. */
  async function markCloudCleanup(entry, checkAccount) {
    return withSyncLock(function () {
      return store.softDeleteNodes(function (records) {
        checkAccount();
        var path = U.tree.path(entry.id), record = records.find(function (r) { return r.path.toLowerCase() === path.toLowerCase(); });
        if (!record || record.deleted) return [];
        var node = U.tree.parse(record).node, item = node && node.cloud;
        if (!node || node.t !== 'cloud' || node.parent !== entry.parent || !item || item.id !== entry.item.id || item.provider !== entry.item.provider ||
            (record.conflict && Object.keys(record.conflict).length) || (node.deleted && node._x.cloudDeletePending !== entry.marker) || records.some(function (r) {
              var child = !r.deleted && U.tree.parse(r).node;
              return child && !child.deleted && child.parent === entry.id;
            })) throw new Error('The line changed. Its data was left unchanged.');
        if (node.deleted) return [];
        var old = record.content, raw = JSON.parse(old);
        raw.deleted = true; raw.dt = entry.time; raw.trashGroup = entry.marker; raw.cloudDeletePending = entry.marker;
        var text = U.format.encode(raw);
        U.format.assertWritable(record.path, old, text);
        record.content = text; record.v = (record.v || 0) + 1;
        return [finishRecord(record)];
      });
    });
  }

  U.data = {
    markCloudCleanup: markCloudCleanup,
    moveSelectedNodes: moveSelectedNodes,
    deleteHomeTab: deleteHomeTab,
    rankTasks: rankTasks,
    moveOneOutlineNode: moveOneOutlineNode,
    softDeleteSelected: softDeleteSelected,
    deviceDeleteSelected: deviceDeleteSelected,
    mergeImport: mergeImport,
    replaceScope: replaceScope,
    replaceSession: replaceSession,
    replaceImport: replaceImport,
    replaceRecovery: function () { return store.getMeta('replace.recovery'); },
    read: function (path) { return store.get(path).then(function (r) { return r && !r.deleted ? r.content : null; }); },
    list: function (prefix) { return store.list(prefix).then(function (a) { return a.filter(function (r) { return !r.deleted; }); }); },
    change: changeFile,
    changeTagField: function (path, tagPath, edit, media) {
      if (!/^\/tagdata\/[\w-]+\.json$/i.test(path) || !/^\/tags\/[\w-]+\.json$/i.test(tagPath) || media && !/^\/media\/[\w-]+\.json$/i.test(media.path)) throw new Error('Invalid tag field');
      var local;
      if (media) {
        U.format.assertWritable(media.path, null, media.content);
        local = createdInGeneration(finishRecord({ path: media.path, content: media.content, revs: {}, sv: {}, pulled: null, v: 1, deleted: false }),'field-media');
      }
      return changeFile(path, function (text, record, related, definition) {
        return edit(text, definition);
      }, false, null, null, local, null, tagPath,'tagdata');
    },
    changeNewBlock: function (path, editor, media, homePath) {
      if (!/^\/nodes\/[\w-]+\.json$/.test(path) || !/^\/media\/[\w-]+\.json$/.test(media.path)) throw new Error('Invalid new attachment');
      var file = createdInGeneration(finishRecord({ path: media.path, content: media.content, revs: {}, sv: {}, pulled: null, v: 1, deleted: false }),'inline-media');
      return changeFile(path, editor, false, null, null, file, null, homePath,true);
    },
    changeEmptyBlock: function (id, editor, media) {
      if (!/^[\w-]+$/.test(id) || media && !/^\/media\/[\w-]+\.json$/.test(media.path)) throw new Error('Invalid block');
      if (media) {
        U.format.assertWritable(media.path, null, media.content);
        media = createdInGeneration(finishRecord({ path: media.path, content: media.content, revs: {}, sv: {}, pulled: null, v: 1, deleted: false }),'inline-media');
      }
      return changeFile(U.tree.path(id), editor, false, null, U.tags.tpath(id), media);
    },
    createTaggedPair: createTaggedPair,
    addLineTag: addLineTag,
    tagSelection: tagSelection,
    splitLine: splitLine,
    applyReviewedTagEdit: applyReviewedTagEdit,
    save: function (path, text) { return changeFile(path, function () { return text; }); },
    restoreReviewedTrash: async function (root, ids, dt, parent, expected, stillHere) {
      await store.restoreTrash(expected.map(function (f) { return f.path; }), function (current) {
        function changed() { throw new Error('Deleted page data changed. Review it again. No pages were restored.'); }
        if (!U.session.signedIn() || U.session.changing || !stillHere()) changed();
        var byPath = new Map(), names = new Set(ids);
        current.forEach(function (r) {
          byPath.set(r.path.toLowerCase(), r);
          if (!r.deleted && r.path.indexOf(U.tree.DIR) === 0) {
            var n = U.tree.parse(r).node;
            if (n && n.deleted && n.dt === dt && names.has(n.parent) && !names.has(n.id)) changed();
          }
        });
        expected.forEach(function (f) {
          var r = byPath.get(f.path.toLowerCase());
          if ((r && (r.v || 0)) !== f.version || (r && !r.deleted ? r.content : null) !== f.content || r && r.conflict && Object.keys(r.conflict).length) changed();
        });
        return ids.map(function (id) {
          var path = U.tree.path(id), r = byPath.get(path.toLowerCase());
          var n = r && U.tree.parse(r).node;
          if (!n || !n.deleted || n.dt !== dt) changed();
          n.deleted = false; n.dt = 0; delete n._x.trashGroup;
          if (id === root) {
            var up = parent && byPath.get(U.tree.path(parent).toLowerCase());
            var active = up && !up.deleted && U.tree.parse(up).node;
            n.parent = active && !active.deleted ? parent : null;
          }
          var text = U.tree.encode(n);
          U.format.assertWritable(path, r.content, text);
          r.content = text; r.v = (r.v || 0) + 1;
          return finishRecord(r);
        });
      });
      S.soon(); scheduleCounts();
    },
    remove: async function (path) { await changeFile(path, function () { return null; }); },
    removeReviewed: async function (path, version) {
      await changeFile(path, function (text, r) {
        if (text === null) return;   // already absent or waiting for remote deletion
        if ((r.v || 0) !== version || (r.conflict && Object.keys(r.conflict).length)) {
          throw new Error('A file changed during permanent deletion. Nothing more was removed.');
        }
        return null;
      });
    },
    /* Everything on this device, as stored: every file record (pending deletions flagged
       deleted) and the voice-audio waiting list. Read-only and sign-in-free, so export and
       the signed-out read-only view work when a provider sign-in is down (backup.js).
       Sync metadata (revs, cursors, tokens) is not content and never leaves through here
       as anything but record fields the exporter deliberately drops. */
    snapshot: async function () {
      return { files: await store.list(''), queue: await store.queueAll() };
    },
    /* Bring one exported file back. mode 'merge' never overwrites a different local file
       ('kept'); 'replace' overwrites it ('replaced'). text null removes the local file
       (replace mode's local-only files). The decision is made inside the store
       transaction against the freshest record, so an edit landing mid-import is seen.
       Restored files are ordinary edits: dirty until every connected store receives them,
       conditional on the revs already known, conflicts stay the user's choice. */
    restore: async function (path, text, mode) {
      var outcome = 'absent';
      await changeFile(path, function (current, record) {
        // Check the freshest record inside the transaction: a pending delete can land after preview.
        if (mode === 'merge' && record && record.deleted) { outcome = 'pendingDelete'; return; }
        if (text === null) {
          if (current === null) return;
          outcome = 'removed';
          return null;
        }
        if (current === text) { outcome = 'same'; return; }
        if (current !== null && mode !== 'replace') { outcome = 'kept'; return; }
        outcome = current === null ? 'added' : 'replaced';
        return text;
      }, true);
      return outcome;
    },
    /* Archive audio is a separate local copy, never a queued replacement. */
    keepImportedAudio: async function (items) {
      if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before importing');
      return items.length ? store.keepImportedAudio(items) : { added: 0, same: 0 };
    },
    importedAudio: function () { return store.getMeta('imported.audio').then(function (items) { return items || []; }); }
  };

  // A successful pull is per tab and per exact current sign-in, never persisted with a token.
  var pullProof = {};
  function currentSignIn(id) {
    try { return localStorage.getItem('ultima.' + id + '.token'); } catch (e) { return null; }
  }
  function targetsStillSignedIn(expected) {
    var active = U.session.active();
    return !U.session.changing && expected.length === active.length && expected.every(function (target) {
      var current = active.find(function (R) { return R.id === target.provider; });
      var proof = current && pullProof[current.id];
      return proof && currentSignIn(current.id) === proof.session && current.auth.fresh && current.auth.fresh() && U.guard.compareIdentity(target.account, currentIdentity(current)) === 'ok';
    });
  }

  async function snapshotTargets(now) {
    var active = U.session.active(), targets = [];
    if (!active.length || U.session.changing || (await loadGuards()).length) return null;
    for (var R of active) {
      var proof = pullProof[R.id], account = currentIdentity(R);
      if (!proof || !Number.isFinite(proof.at) || now < proof.at || now - proof.at > 5 * 60 * 1000 ||
          U.guard.compareIdentity(proof.account, account) !== 'ok') return null;
      targets.push({ provider: R.id, account: account });
    }
    return targetsStillSignedIn(targets) ? targets : null;
  }

  var SNAP_ROTATION = 'backup.rotation', SNAP_LAST = 'backup.confirmed', SNAP_ERROR = 'backup.error';
  function currentBackupAccounts() {
    if (U.session.changing) return [];
    return U.session.active().map(function (r) { return { provider: r.id, account: currentIdentity(r) }; });
  }
  function sameBackupAccounts(expected) {
    var active = currentBackupAccounts();
    return active.length && Array.isArray(expected) && active.length === expected.length && expected.every(function (target) {
      return active.some(function (r) { return r.provider === target.provider && U.guard.compareIdentity(r.account, target.account) === 'ok'; });
    });
  }
  function backupFailure(stage, e) {
    return { stage: stage, kind: e && (e.name === 'QuotaExceededError' ? 'quota' : e.kind) || 'storage' };
  }
  var snapshotErrorOverride;
  S.noteSnapshotFailure = async function (stage, e) {
    var targets = currentBackupAccounts();
    if (!targets.length) return;
    var error = backupFailure(stage, e);
    var entry = { targets: targets, error: error };
    snapshotErrorOverride = entry;
    try {
      await withSyncLock(async function () {
        if (sameBackupAccounts(targets)) await store.setMeta(SNAP_ERROR, entry);
      });
    } catch (writeError) { /* Still visible on this device while its storage is unavailable. */ }
  };
  function backupConflict(r) { return r && r.conflict && Object.keys(r.conflict).length; }
  function snapshotSyncIssue(waiting, paths, stage) {
    var file = S.status.fileErrors.find(function (f) { return paths.indexOf(f.path) >= 0; });
    // If the pull itself failed, no upload/delete could be attempted on that store.
    var problem = !file && S.status.providerErrors.find(function (p) {
      return !pullProof[p.id] && waiting.targets.some(function (t) { return t.provider === p.id; });
    });
    if (file || problem) {
      var provider = file && U.session.get(file.provider);
      return { stage: stage, kind: (file || problem).kind, store: provider ? provider.name : problem && problem.name };
    }
  }
  function snapshotConfirmed(row, targets) {
    return row && !row.deleted && !row.dirty && !backupConflict(row) && targets.every(function (target) {
      return row.revs[target.provider] && synced(row, target.provider);
    });
  }
  S.knownSnapshot = async function (rows, createdAt) {
    var targets = await snapshotTargets(Date.now()), best = null;
    if (!targets) return false;
    rows.forEach(function (row) {
      if (!snapshotConfirmed(row, targets)) return;
      var created = createdAt(row.content);
      if (Number.isFinite(created) && (!best || created > best.created)) best = { path: row.path, created: created, targets: targets };
    });
    return best;
  };
  S.snapshotStatus = async function (known) {
    var data = await Promise.all([store.getMeta(SNAP_LAST), store.getMeta(SNAP_ROTATION), store.getMeta(SNAP_ERROR)]);
    var last = data[0], waiting = data[1], error = snapshotErrorOverride || data[2];
    if (last && !sameBackupAccounts(last.targets)) last = null;
    if (known && (!error || known.path !== error.lost) && sameBackupAccounts(known.targets) && (!last || known.created > last.created)) last = known;
    if (waiting && !sameBackupAccounts(waiting.targets)) waiting = null;
    if (error && !sameBackupAccounts(error.targets)) error = null;
    return { last: last || null, lost: error && error.lost, pending: !!waiting, cleaning: !!(waiting && waiting.removing),
      error: waiting && waiting.error || (error && (!waiting || error.error.stage === 'cleanup') ? error.error : null) };
  };

  S.captureBackup = function (path, makeBody) {
    if (!navigator.locks || !navigator.locks.request) {
      var noLocks = new Error('Snapshot requires Web Locks.'); noLocks.kind = 'locks';
      return Promise.reject(noLocks);
    }
    return withSyncLock(async function () {
      var targets = await snapshotTargets(Date.now());
      if (!targets) return null;
      var saved = await store.captureBackup(SNAP_ROTATION, function (snapshot) {
        if (!targetsStillSignedIn(targets) || snapshot.files.some(function (r) { return r.path.toLowerCase() === path.toLowerCase(); })) return null;
        var content = makeBody(snapshot, function (row) { return snapshotConfirmed(row, targets); });
        if (!content) return null;
        return { record: finishRecord({ path: path, content: content, v: 1, revs: {}, sv: {}, deleted: false }), marker: { path: path, targets: targets } };
      });
      if (saved) { S.soon(); scheduleCounts(); }
      return saved;
    });
  };

  async function cancelSnapshotCleanup(waiting) {
    for (var path of waiting.removing || []) {
      await store.mutateFile(path, function (row) {
        if (!row || row.backupRotation !== waiting.path) return;
        delete row.backupRotation;
        if (row.deleted) { row.deleted = false; row.v++; }
        return finishRecord(row);
      });
    }
    await store.setMeta(SNAP_ROTATION, null);
  }
  async function snapshotCleanupFence() {
    var waiting = await store.getMeta(SNAP_ROTATION);
    if (!waiting || !await snapshotTargets(Date.now()) || !targetsStillSignedIn(waiting.targets)) return null;
    var row = await store.get(waiting.path);
    if (!waiting.removing && row && !row.deleted) return null;
    if (snapshotConfirmed(row, waiting.targets) && waiting.targets.every(function (t) {
      return waiting.proof && waiting.proof[t.provider] === row.revs[t.provider];
    })) return waiting.path;
    var last = await store.getMeta(SNAP_LAST);
    if (last && last.path === waiting.path) await store.setMeta(SNAP_LAST, null);
    await store.setMeta(SNAP_ERROR, { targets: waiting.targets, lost: waiting.path, error: { stage: waiting.removing ? 'cleanup' : 'upload', kind: 'missing' } });
    snapshotErrorOverride = null;
    await cancelSnapshotCleanup(waiting);
    return null;
  }

  // Only a replacement acknowledged by every current store authorizes oldest-first pruning.
  S.rotateBackups = function (enabled, chooseOld, createdAt) {
    if (!navigator.locks || !navigator.locks.request) return Promise.resolve(false);
    return withSyncLock(async function () {
      var waiting = await store.getMeta(SNAP_ROTATION);
      if (!waiting || !sameBackupAccounts(waiting.targets)) return false;
      async function note(issue) {
        if (JSON.stringify(issue || null) === JSON.stringify(waiting.error || null)) return;
        waiting.error = issue || null;
        await store.setMeta(SNAP_ROTATION, waiting);
      }
      function confirmed(r) { return snapshotConfirmed(r, waiting.targets); }
      var replacement = await store.get(waiting.path);
      if (!confirmed(replacement)) {
        var uploadIssue = snapshotSyncIssue(waiting, [waiting.path], 'upload');
        if (!replacement || replacement.deleted || backupConflict(replacement)) {
          uploadIssue = { stage: 'upload', kind: backupConflict(replacement) ? 'conflict' : 'missing' };
        }
        if (uploadIssue) await note(uploadIssue);
        return false;
      }
      var targets = await snapshotTargets(Date.now());
      if (!targets || !targetsStillSignedIn(waiting.targets)) {
        var stage = waiting.removing ? 'cleanup' : 'upload';
        var problem = snapshotSyncIssue(waiting, waiting.removing || [waiting.path], stage);
        if (problem) await note(problem);
        return false;
      }
      var last = await store.getMeta(SNAP_LAST), created = createdAt(replacement.content);
      if (!Number.isFinite(created)) { await note({ kind: 'newest' }); return false; }
      if (!last || !sameBackupAccounts(last.targets) || last.path !== waiting.path) {
        if (!targetsStillSignedIn(waiting.targets)) return false;
        await store.setMeta(SNAP_LAST, { path: waiting.path, created: created, targets: waiting.targets });
      }
      snapshotErrorOverride = null;
      if (await store.getMeta(SNAP_ERROR)) await store.setMeta(SNAP_ERROR, null);
      if (waiting.removing) {
        var cleanupIssue = snapshotSyncIssue(waiting, waiting.removing, 'cleanup');
        for (var path of waiting.removing) {
          var removed = await store.get(path);
          if (backupConflict(removed)) { await note({ stage: 'cleanup', kind: 'conflict' }); return false; }
          if (removed && removed.deleted && waiting.targets.some(function (t) {
            return removed.revs[t.provider] || !synced(removed, t.provider);
          })) { await note(cleanupIssue); return false; }
        }
      }
      if (!enabled()) { await note(null); return false; }
      var old = chooseOld(await store.list('/backups/'), waiting.path);
      if (!old) { await note({ stage: 'cleanup', kind: 'protected' }); return false; }
      if (!old.length) { await store.setMeta(SNAP_ROTATION, null); return true; }
      if (!targetsStillSignedIn(waiting.targets)) return false;
      // Keep the marker until cloud cleanup finishes.
      waiting.removing = old.map(function (r) { return r.path; }); waiting.proof = replacement.revs; waiting.error = null;
      await store.setMeta(SNAP_ROTATION, waiting);
      for (var r of old) {
        if (!enabled() || !targetsStillSignedIn(waiting.targets)) return false;
        var changed = await changeFile(r.path, function (current, latest, related, witness) {
          if (enabled() && current === r.content && latest.v === r.v && !latest.uploading && !backupConflict(latest) &&
              confirmed(witness) && witness.content === replacement.content && waiting.targets.every(function (t) {
                return latest.revs[t.provider] === r.revs[t.provider] && witness.revs[t.provider] === replacement.revs[t.provider];
              }) && targetsStillSignedIn(waiting.targets)) { latest.backupRotation = waiting.path; return null; }
        }, false, null, null, null, null, waiting.path);
        if (changed === undefined) { await note({ stage: 'cleanup', kind: 'protected' }); return false; }
      }
      return true;
    });
  };

  /* ============ Cycle ============ */
  S.run = function (manual) {
    if (S.running) return S.running;
    S.running = Promise.resolve().then(function () { return run1(manual); }).catch(function (e) {
      setStatus({ phase: 'error', kind: e && e.kind, error: e && e.message, progress: null });
    }).finally(function () { S.running = null; });
    return S.running;
  };

  /* One tab syncs at a time: a Web Lock serializes the cycle across tabs, so two open tabs never push
     the same files in parallel (the loser's cycle then runs right after and finds nothing to do).
     Without Web Locks the tab just runs its own cycle, as before. */
  function run1(manual) {
    var body = function () { return runBody(manual); };
    if (navigator.locks && navigator.locks.request) return navigator.locks.request('ultima.sync', body);
    return body();
  }

  function runBody(manual) {
    return (async function () {
      if (U.session.changing || !U.session.signedIn()) return;
      U.devices.resetNote();
      var enrollment;
      verifiedUploadRoot = null;
      setStatus({phase:'syncing',deviceHeld:false,kind:null,error:null,generationCollision:null,providerErrors:[],fileErrors:[]});
      try {
        var od = U.session.get && U.session.get('od');
        // Preserve the existing unidentified-login warning, without listing or writing any provider files.
        if (od && od.auth.signedIn() && od.auth.identityUnverified && od.auth.identityUnverified()) await checkIdentity(od);
        if (od?.auth.signedIn()&&U.generationRuntime.usesGeneration()) {
          var workspace = await U.generationRuntime.open();
          if (workspace.state !== 'legacy' || U.generationRuntime.selected()) {
            if (workspace.state !== 'ready' || !U.generationRuntime.mounted(workspace))
              throw U.remoteTransport.fail('device-hold','This is an old untrusted version of the workspace. Uploads are paused.');
            await U.generationSync.run(workspace);
            redraw();
            await recount();
            setStatus({phase:'idle',deviceHeld:false,lastOk:Date.now(),progress:null,store:null});
            return;
          }
        }
        if(U.generationRuntime.selected())throw U.remoteTransport.fail('device-hold','Verify the selected OneDrive workspace before syncing.');
        enrollment = await U.devices.ensure() || {};
      }
      catch (e) {
        /* A held write is not itself proof of a rejected sign-in. Ask the provider, and report the
           sign-in state only when it actually refused the token or cannot produce one at all; a
           network failure keeps the hold's own message. */
        var rejected = false;
        if (e && e.kind === 'device-hold') {
          var held = U.session.get && U.session.get('od');
          try {
            if (held?.auth?.signedIn?.() && !held.auth.identity?.()?.id && !held.auth.identityUnverified?.()) {
              var token = await held.auth.token();
              rejected = !token || !held.auth.identity?.()?.id;
            }
          } catch (x) { rejected = !!x && x.kind === 'auth'; }
        }
        /* A held cycle leaves every cloud copy unverified, whether the fence could not verify the
           workspace or the sign-in behind it: still show those Dropbox copies, read-only. */
        if (e && (e.kind === 'device-hold' || e.kind === 'auth')) await S.recordHeldDropboxReview();
        setStatus({ phase: 'error', deviceHeld: true, kind: rejected || e.kind === 'auth' ? 'auth' : 'device-hold', store: e.deviceStore || null,
          error: rejected ? 'Sign in to OneDrive again to finish setting up this device. Unsynced changes stay on this device until you do.' : e.kind === 'device-hold' ? e.message : 'Device verification is unavailable. Cloud changes were held.',
          providerErrors: rejected ? [{ id: 'od', name: 'OneDrive', kind: 'auth' }] : [],
          generationCollision:e.generationCollision||null,progress:null });
        return;
      }
      if (enrollment.firstDownloaded) {
        // Never mix the first authoritative download with normal Dropbox reads or payload pushes.
        await U.devices.success(Date.now());
        redraw();
        await recount();
        setStatus({ phase:'idle', lastOk:enrollment.lastOk || null, progress:null });
        return;
      }
      try { if(enrollment.returningRestores)await U.devices.applyReturningRestores(); }
      catch (e) {
        setStatus({phase:'error',deviceHeld:true,kind:'device-hold',store:'OneDrive',
          error:e.kind==='device-hold'?e.message:'Could not confirm the selected restore. It remains pending.',progress:null});
        return;
      }
      var err = null, failed = {}, problems = [], fileErrors = [];
      try {
        S.changed = S.pushed = false;
        await S.activeSet();
        var rs = U.session.active(), dropboxReview = {scope:await verifiedReviewScope()}, finishDropbox;
        /* Signed in as an account this device is not bound to: no review decision is
           possible, so inbound Dropbox work waits instead of failing the provider. */
        if (!dropboxReview.scope) dropboxReview.blocked = await reviewBlocked();
        function notePullFailure(R,e) {
          delete pullProof[R.id];
          failed[R.id] = 1;                       /* a paused store is not pushed either */
          if (e.kind !== 'guard') {
            rememberProvider(problems, R, e);
            err = err || { e: e, store: R.name };
          }
        }
        function notePullProof(R,before,session) {
          var after = currentIdentity(R);
          if (session && session === currentSignIn(R.id) && U.guard.compareIdentity(before,after) === 'ok') {
            pullProof[R.id] = {at:Date.now(),account:after,session:session};
          }
        }
        for (var R of rs) {
          try {
            var beforePull = currentIdentity(R), session = currentSignIn(R.id);
            delete pullProof[R.id];
            var finish = await pull(R,dropboxReview);
            if (finish) finishDropbox = {R:R,run:finish,before:beforePull,session:session};
            else if (R.id !== 'od' || !dropboxReview.replayOneDrive) notePullProof(R,beforePull,session);
          } catch (e) { notePullFailure(R,e); }
        }
        if (finishDropbox) {
          dropboxReview.oneDrivePullFailed = !!failed.od;
          try {
            await finishDropbox.run();
            notePullProof(finishDropbox.R,finishDropbox.before,finishDropbox.session);
          } catch (e) { notePullFailure(finishDropbox.R,e); }
        }
        if (dropboxReview.scope && !failed.dbx && !failed.od) {
          await reconcileDropboxReview(dropboxReview).catch(function (e) { err = err || {e:e,store:'Dropbox'}; });
        }
        var backupFence = await snapshotCleanupFence().catch(function (e) { err = err || { e: e, store: null }; return null; });
        err = (await push(rs, failed, problems, fileErrors, backupFence, dropboxReview)) || err;
      } catch (e) {
        err = err || { e: e, store: null };
      }
      if (S.changed) redraw();
      await recount();
      if (err) setStatus({ phase: err.e.kind === 'network' ? 'offline' : 'error', error: err.e.message, kind: err.e.kind, store: err.store, progress: null, providerErrors: problems, fileErrors: fileErrors });
      else {
        var at = Date.now(), complete = !Object.keys(failed).length && !S.status.waiting && !S.status.conflicts && !S.status.guards.length && !S.status.dropboxReview && S.status.audioWaiting === 0;
        var advance = complete && (manual === true || S.changed || S.pushed || !enrollment.lastOk || enrollment.needsStamp || (U.devices.audioChanged && U.devices.audioChanged()));
        if (advance) await U.devices.success(at);
        setStatus({ phase: 'idle', lastOk: advance ? at : enrollment.lastOk || S.status.lastOk, error: null, kind: null, store: null });
      }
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
    audioCountVersion++;
    pullProof = {};
    U.devices.reset();
    S.asked = {};
    S.askedGuard = {};
    setStatus({ phase: 'idle', lastOk: null, error: null, kind: null, store: null, waiting: 0, conflicts: 0, guards: [], audioWaiting: 0, dropboxReview: 0, providerErrors: [], fileErrors: [] });
  };

  /* A store no longer has this file. expectedRev is the rev the pull saw when it decided:
     if a download in the same pull already moved the file to a newer rev (deleted and
     recreated), the stale deletion must not take the new copy with it. */
  async function reviewContentHash(content) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content))),
      function (b) { return b.toString(16).padStart(2,'0'); }).join('');
  }
  function acknowledgedBackupRemoval(row, rev) {
    return row && !isLocalDeletion(row) && !row.revs.od && row.revs.dbx === rev &&
      row.localOrigin === rev && synced(row,'dbx') && !row.dropboxReviewOnly &&
      !row.reviewOneDrive && !hasDetached(row) && !Object.keys(row.conflict || {}).length;
  }
  function assertStoredReviewScope(scope, od, dbx, guard) {
    assertReviewScope(scope);
    if (od?.id !== scope.od || dbx?.id !== scope.dbx || guard) {
      throw U.remoteTransport.fail('device-hold','Dropbox review could not verify the bound accounts.');
    }
  }
  function holdOneDriveReplay(cycle,key) {
    (cycle.heldOneDrive ||= new Set()).add(key);
    cycle.replayOneDrive = true;
  }
  // A confirmed explicit copy remains linked to the OneDrive folder that received
  // it. A different app root is not a new authority for any revision of this row.
  function reviewDetachment(ref,link) {
    return ref.provider === 'od' && ref.account?.id === link.od && ref.rev && ref.reviewAttempt === link.attempt && ref.reviewRoot === link.root;
  }
  function restoreReviewedReference(row) {
    var link = row.reviewOneDrive, refs = row.detached, i = refs?.findIndex(function (ref) { return reviewDetachment(ref,link); });
    if (!(i >= 0)) return;
    var former = refs[i];
    if (row.revs.od && row.revs.od !== former.rev) return;
    if (!row.revs.od) {
      row.revs.od = former.rev;
      if (former.sv !== undefined) row.sv.od = former.sv;
      else delete row.sv.od;
    }
    refs.splice(i,1);
    if (!refs.length) delete row.detached;
  }
  function linkedOneDrive(R,row) {
    var link = row?.reviewOneDrive;
    if (R.id !== 'od' || !link?.rev) return null;
    var session = currentSignIn('od'), key = reviewKey(link,row.path);
    function held() { return U.remoteTransport.fail('device-hold','OneDrive did not verify the folder for this reviewed copy.'); }
    function scope() {
      if (!session || U.session.changing || !store.workspaceCurrent() || !R.auth.signedIn() || R.auth.identityUnverified?.() ||
          currentSignIn('od') !== session || currentIdentity(R)?.id !== link.od || !link.root || link.path !== row.path) throw held();
    }
    async function checkRoot(currentRoot) {
      scope();
      var root;
      try { root = await (currentRoot || R.api.reviewRoot()); } catch (e) { throw held(); }
      if (root !== link.root) throw held();
      scope();
    }
    function mutate(decide,exact) {
      return store.mutateDropboxReview(row.path,key,function (fresh,hold,od,dbx,paused) {
        scope();
        if (od?.id !== link.od || (paused && paused.state !== 'approved') || !fresh || fresh.path !== link.path ||
            fresh.reviewOneDrive?.attempt !== link.attempt || fresh.reviewOneDrive.rev !== link.rev ||
            fresh.reviewOneDrive.root !== link.root || fresh.revs.od !== row.revs.od ||
            (exact && (fresh.v !== row.v || fresh.content !== row.content || fresh.deleted !== row.deleted))) throw held();
        return decide?.(fresh);
      });
    }
    async function dispatch() { await checkRoot(); await mutate(null,true); scope(); }
    return {root:link.root,held:held,checkRoot:checkRoot,mutate:mutate,dispatch:dispatch};
  }
  async function confirmLinkedWrite(R,link,row,result) {
    await link.checkRoot();
    if (result?.scope === 'exact' && result.rev) return result;
    var meta = await R.api.meta(row.path,link.root);
    if (!meta?.rev || result?.rev && result.rev !== meta.rev) throw link.held();
    var d = await R.api.download(row.path,meta,link.root);
    await link.checkRoot();
    if (d.rev !== meta.rev || d.text !== row.content) throw link.held();
    return d;
  }
  async function remoteDeleted(R, rec, expectedRev, cycle) {
    var id = R.id, scope = cycle.scope;
    var before = id === 'dbx' ? await store.get(rec.path) : null;
    if (before && !before.deleted && before.revs.dbx===expectedRev && !before.revs.od) {
      // Do not push this path from a stale decision if recording the deletion fails.
      (cycle.blockedRemovals ||= new Set()).add(before.key);
      if (scope) {
        await verifyReviewBindings(scope);
        var key = reviewKey(scope,rec.path), existing = await store.getMeta(key);
        var root = null;
        if (!existing && acknowledgedBackupRemoval(before,expectedRev)) {
          try { root = await U.session.get('od').api.reviewRoot(); } catch (e) { /* Keep this deletion in review without stopping other Dropbox work. */ }
        }
        if (typeof root === 'string' && root.trim()) {
          var hash = await reviewContentHash(before.content);
          var released = await store.mutateDropboxReview(rec.path,key,function (fresh,hold,od,dbx,guard) {
            assertStoredReviewScope(scope,od,dbx,guard);
            if (hold || !acknowledgedBackupRemoval(fresh,expectedRev) || fresh.v !== before.v || fresh.content !== before.content) {
              throw U.remoteTransport.fail('device-hold','Dropbox backup changed during review. Sync will check it again.');
            }
            // The Dropbox-site removal is already settled for this version; it
            // is not an app deletion. A later edit resumes ordinary backups.
            delete fresh.revs.dbx; fresh.sv.dbx = fresh.v;
            fresh.reviewBackupRemoval = {od:scope.od,dbx:scope.dbx,root:root,path:fresh.path,version:fresh.v,rev:expectedRev,hash:hash,attempt:crypto.randomUUID()};
            delete fresh.localOrigin;
            return finishRecord(fresh);
          });
          if (released) cycle.blockedRemovals.delete(before.key);
          return;
        }
        if (!existing) {
          var review = {od:scope.od,dbx:scope.dbx,path:rec.path,rev:expectedRev,reason:'device-only'};
          await store.setCloudDeleteJob(key,review,function () { assertReviewScope(scope); });
        }
      }
    }
    var linked = linkedOneDrive(R,rec);
    function applyDeletion(cur) {
      if (!cur || !cur.revs[id] || cur.revs[id] !== expectedRev) return;
      if (id === 'dbx' && !cur.deleted) {
        // Preserve historical provenance in the same write that drops the last
        // Dropbox revision. A later disconnect cannot turn it into a new file.
        if (!cur.revs.od) {
          if (scope) assertReviewScope(scope);
          cur.dropboxReviewOnly = true;
        }
        // A deletion made on the Dropbox website only removes that backup.
        delete cur.revs.dbx; cur.sv.dbx = cur.v; dropConflict(cur,'dbx');
        return finishRecord(cur);
      }
      if (cur.deleted) { delete cur.revs[id]; cur.sv[id] = cur.v; dropConflict(cur, id); return finishRecord(cur); }
      if (!synced(cur, id)) { delete cur.revs[id]; setConflict(cur, id, { deleted: true }); return finishRecord(cur); }
      return dropHere(id, cur);
    }
    if (!linked) await store.mutateFile(rec.path,applyDeletion);
    else {
      try {
        await linked.checkRoot();
        if (await R.api.meta(rec.path,linked.root)) throw linked.held();
        await linked.checkRoot();
        await linked.mutate(applyDeletion);
      } catch (e) { holdOneDriveReplay(cycle,rec.key); }
    }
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
  async function applyRemote(R, e, review, recovery) {
    var id = R.id, d, prior = await store.get(e.path);
    if (id === 'od' && prior?.reviewOneDrive && !prior.reviewOneDrive.rev && !prior.revs.od) {
      if (!await settleReviewedOneDrive(review.scope,R,prior.reviewOneDrive,e) && prior.reviewOneDrive.ackRev) holdOneDriveReplay(review,prior.key);
      return;
    }
    if (id === 'od' && prior?.reviewBackupRemoval) {
      if (!await settleBackupRemoval(review.scope,R,prior.reviewBackupRemoval,e)) holdOneDriveReplay(review,prior.key);
      return;
    }
    if (id === 'dbx' && !recovery && await holdDropbox(review,e.path,e.rev,prior,true)) return;
    var linked = linkedOneDrive(R,prior);
    try {
      if (linked) {
        if (e.path !== prior.path) throw linked.held();
        await linked.checkRoot();
      }
      d = await R.api.download(e.path, { rev: e.rev, modified: e.modified }, linked?.root);
      if (linked) await linked.checkRoot();
    } catch (x) {
      if (linked) { holdOneDriveReplay(review,prior.key); return; }
      if (x.kind === 'notfound') return;
      throw x;
    }
    if (recovery) {
      if (d.rev!==recovery.rev || (await R.api.meta(e.path))?.rev!==recovery.rev) return;
      var again = await oneDriveReviewPath(review,review.scope,e.path);
      if (again.state!=='paired' || again.rev!==recovery.basis.rev || again.root!==recovery.basis.root) return;
    } else if (id === 'dbx' && await holdDropbox(review,e.path,d.rev,await store.get(e.path),true,d.text)) return;
    function applyFile(rec) {
      if (id === 'dbx' && review.scope && (recovery || !prior?.revs?.od)) assertReviewScope(review.scope);
      if (recovery && (!rec || rec.deleted || rec.revs.od!==recovery.basis.rev ||
          (recovery.requireSameBytes && (!synced(rec,'od') || rec.content!==d.text)))) return;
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
        if (d.text !== rec.content) {
          rec.content = d.text; rec.v = (rec.v || 0) + 1;
          delete rec.localOrigin;                 /* these bytes came from the provider */
        }
        if (rec.localOrigin && rec.localOrigin !== d.rev) delete rec.localOrigin;
        rec.revs[id] = d.rev; rec.pulled = d.modified; rec.sv[id] = rec.v; dropConflict(rec, id);
        if (rec.uploading === id) delete rec.uploading;
        if (recovery) delete rec.dropboxReviewOnly;
      } else setConflict(rec, id, { rev: d.rev, modified: d.modified });
      return finishRecord(rec);
    }
    var result;
    try {
      result = linked ? await linked.mutate(function (row) {
        restoreReviewedReference(row);
        return applyFile(row);
      }) : await store.mutateFile(e.path,applyFile);
    }
    catch (x) { if (!linked) throw x; holdOneDriveReplay(review,prior.key); }
    if (recovery && result) S.changed = true;
    return !!result;
  }

  /* ============ Account binding and the mass-delete circuit breaker (guard.js) ============ */
  function currentIdentity(R) {
    return R.auth.identity ? R.auth.identity() : R.auth.account();
  }

  /* Stop this store, persist why, and unwind the cycle for it: nothing from this pull is
     applied and push skips the store, so nothing propagates to the other store either. */
  async function pauseGuard(R, guard) {
    guard.state = 'paused';
    guard.ts = Date.now();
    await store.setMeta('guard.' + R.id, guard);
    await recount();
    var e = new Error(S.guardText(Object.assign({ name: R.name }, guard)));
    e.kind = 'guard';
    e.guard = guard;
    throw e;
  }

  /* Verify the signed-in account against the binding before listing anything.
     A mismatch (or a bound store whose sign-in cannot be identified) pauses the store.
     Unbound with no identifiable sign-in proceeds unbound: the empty-folder and
     mass-delete guards below still protect the data, and binding happens on a later
     pull once the provider identity is known. */
  async function checkIdentity(R) {
    var bound = await store.getMeta('account.' + R.id) || null;
    var current = currentIdentity(R);
    var state = U.guard.compareIdentity(bound, current);
    if (state === 'mismatch') await pauseGuard(R, { kind: 'account', bound: bound, current: current });
    if (state === 'unknown' || (R.auth.identityUnverified && R.auth.identityUnverified())) {
      await pauseGuard(R, { kind: 'unknown', bound: bound, current: current });
    }
    return { bound: bound, current: current, state: state };
  }

  /* Dropbox is a backup, not a source for a path that has no OneDrive basis.
     Save only path/revision/reason before advancing the Dropbox cursor. */
  var dropboxReviewPrefix = 'dropbox.review-v1.';
  function reviewScope() {
    if (U.session.changing || !store.workspaceCurrent()) return null;
    var scope = {};
    for (var id of ['od','dbx']) {
      var R = U.session.get(id), who = R && R.auth.signedIn() && currentIdentity(R);
      if (!who || typeof who.id !== 'string' || !who.id || R.auth.identityUnverified?.()) return null;
      scope[id] = who.id;
      scope[id+'Session'] = currentSignIn(id);
      if (!scope[id+'Session']) return null;
    }
    return scope;
  }
  function assertReviewScope(scope) {
    var now = reviewScope();
    if (!scope || !now || Object.keys(scope).some(function (key) { return scope[key] !== now[key]; })) {
      throw U.remoteTransport.fail('device-hold','Dropbox review could not verify the current accounts.');
    }
  }
  /* Review work needs the accounts this device is bound to, not just some identity:
     a paused or switched OneDrive account must leave ordinary Dropbox sync alone. */
  async function verifiedReviewScope() {
    var scope = reviewScope();
    if (!scope) return null;
    try { await verifyReviewBindings(scope); } catch (e) { return null; }
    return scope;
  }
  /* True only for a different account, never for an account this device has not
     recorded yet: a first sync must still be able to read its backup. */
  async function reviewBlocked() {
    var scope = reviewScope();
    if (!scope) return false;
    var bound = await Promise.all([store.getMeta('account.od'),store.getMeta('account.dbx')]);
    if ((bound[0] && bound[0].id !== scope.od) || (bound[1] && bound[1].id !== scope.dbx)) return true;
    var guard = await store.getMeta('guard.od');
    return !!(guard && guard.state === 'paused' && guard.kind === 'account');
  }
  function reviewPair(scope) { return JSON.stringify([scope.od,scope.dbx]); }
  function reviewKey(scope, path) { return dropboxReviewPrefix + reviewPair(scope) + '.' + path.toLowerCase(); }
  async function verifyReviewBindings(scope) {
    assertReviewScope(scope);
    var bound = await Promise.all([store.getMeta('account.od'),store.getMeta('account.dbx')]);
    assertReviewScope(scope);
    if (bound[0]?.id !== scope.od || bound[1]?.id !== scope.dbx) throw U.remoteTransport.fail('device-hold','Dropbox review could not verify the bound accounts.');
  }
  S.listDropboxReview = async function () {
    var scope = reviewScope();
    if (!scope) return [];
    var rows = await store.listMeta(dropboxReviewPrefix + reviewPair(scope) + '.');
    try { await verifyReviewBindings(scope); } catch (e) { return []; }
    return rows.filter(function (row) { return row && row.od === scope.od && row.dbx === scope.dbx && typeof row.path === 'string'; });
  };
  /* A held sync still shows the user which Dropbox copies cannot be verified. This scan is strictly
     read-only towards every provider: it records review rows as unverified and performs no resolve,
     delete or upload. A failure here changes nothing. */
  S.recordHeldDropboxReview = async function () {
    try {
      var scope = reviewScope();
      if (!scope) return false;
      await verifyReviewBindings(scope);
      /* Record first from what the device already holds, then from the Dropbox folder itself. Both
         are reads; the only write is the review row, and it is always "unverified". */
      var seen = new Set();
      async function record(path, rev) {
        if (!path || seen.has(path) || !rev) return;
        seen.add(path);
        var local = await store.get(path);
        if (local && (local.deleted || local.revs?.od || hasDetached(local))) return;
        var key = reviewKey(scope, path);
        var old = await store.getMeta(key);
        if (old && old.rev === rev) return;
        await store.setCloudDeleteJob(key, { od: scope.od, dbx: scope.dbx, path: path, rev: rev, reason: 'unverified', held: true }, function () {});
      }
      var rows = await store.list('/nodes/');
      for (var rec of rows || []) {
        if (!rec || rec.deleted || !rec.path || hasDetached(rec)) continue;
        if (!rec.revs || !rec.revs.dbx || rec.revs.od) continue;
        await record(rec.path, rec.revs.dbx);
      }
      /* A partial or failed Dropbox listing records nothing more and removes nothing. */
      var R = U.session.get('dbx');
      var listing = await R.api.list(null);
      if (listing && listing.full === true && Array.isArray(listing.entries)) {
        for (var entry of listing.entries) {
          if (!entry || entry.tag !== 'file' || typeof entry.path !== 'string' || !entry.rev) continue;
          await record(entry.path, entry.rev);
        }
      }
      return true;
    } catch (e) { return false; }
  };
  function reviewCopyEligible(row) {
    return row && isSynced(row.path) && !/^\/(?:backups|cloud files)(?:\/|$)/i.test(row.path) &&
      !isLocalDeletion(row) && !hasDetached(row) && !row.revs.od && !row.conflict?.od &&
      !row.reviewOneDrive?.rev && (row.localOrigin || row.reviewLocalAttempt || row.reviewBackupRemoval ||
        (!row.pulled && !row.revs.dbx && row.uploading === 'dbx') || (row.revs.dbx && !synced(row,'dbx')));
  }
  S.reviewDropboxCopies = async function () {
    var rows = await S.listDropboxReview();
    var currentRoot;
    return Promise.all(rows.map(async function (review) {
      /* A row recorded while the fence held can never offer a resolve action. */
      var row = await store.get(review.path), eligible = !review.held && reviewCopyEligible(row);
      var saved = row?.reviewOneDrive?.od === review.od && row.reviewOneDrive.dbx === review.dbx &&
        !!row.reviewOneDrive.rev && !!row.revs.od && !isLocalDeletion(row) && !row.conflict?.od &&
        !row.detached?.some(function (ref) { return reviewDetachment(ref,row.reviewOneDrive); });
      if (saved) {
        currentRoot ||= U.session.get('od').api.reviewRoot().catch(function () { return null; });
        var root = await currentRoot, scope = reviewScope();
        saved = root === row.reviewOneDrive.root && scope?.od === review.od && scope.dbx === review.dbx;
      }
      var intent = row?.reviewOneDrive, current = intent?.od === review.od && intent.dbx === review.dbx && !intent.rev;
      var terminal = current && intent.refused ? intent.refusal || 'protocol' : null;
      var pending = current && !terminal && !!(intent.dispatched || intent.ackRev);
      return {review:review,version:eligible ? row.v : null,
        copy:eligible && !pending && !terminal ? {version:row.v,hash:await reviewContentHash(row.content),previous:intent?.attempt || null} : null,
        check:eligible && pending ? {attempt:intent.attempt,root:intent.root} : null,
        title:row && /^\/nodes\//i.test(row.path) ? U.tree.parse(row).node?.title : null,
        pending:!!pending,terminal:terminal,saved:!!saved};
    }));
  };
  function recordReviewedAck(path,key,field,attempt,result) {
    if (typeof result?.rev !== 'string' || !result.rev.trim()) return;
    // This is only a record of the reply, not permission to bind it. If the
    // account or root moved after dispatch, keep the evidence on this exact attempt.
    return store.mutateDropboxReview(path,key,function (row) {
      var intent = row?.[field];
      if (!intent || intent.path !== path || intent.attempt !== attempt || intent.refused) return;
      if (intent.ackRev && intent.ackRev !== result.rev) throw U.remoteTransport.fail('device-hold','OneDrive returned a different revision for this attempt.');
      intent.ackRev = result.rev;
      return row;
    });
  }
  /* Without the exact app root, revision and bytes, even a successful download
     is not confirmation of a scoped, earlier conditional OneDrive write. */
  async function readReviewedOneDrive(scope,R,intent,event) {
    if (!intent.dispatched || intent.refused || scope?.od !== intent.od || scope.dbx !== intent.dbx ||
        (event && event.path !== intent.path) || await R.api.reviewRoot() !== intent.root) return null;
    await verifyReviewBindings(scope);
    var meta = await R.api.meta(intent.path,intent.root);
    if (!meta?.rev || intent.ackRev && meta.rev !== intent.ackRev) return null;
    if (event && event.rev !== meta.rev) throw U.remoteTransport.fail('device-hold','OneDrive changed during review. Sync will check it again.');
    var d = await R.api.download(intent.path,meta,intent.root), hash = await reviewContentHash(d.text);
    if (d.rev !== meta.rev || d.rev !== (await R.api.meta(intent.path,intent.root))?.rev || await R.api.reviewRoot() !== intent.root) {
      throw U.remoteTransport.fail('device-hold','OneDrive changed during review. Sync will check it again.');
    }
    return hash === intent.hash ? d : null;
  }
  function sameBackupRemoval(row,hold,origin) {
    var pending = row?.reviewBackupRemoval;
    return row && !hold && !row.revs.od && !row.revs.dbx && row.v === origin.version && row.sv.dbx === origin.version &&
      row.path === origin.path && origin.attempt && pending?.attempt === origin.attempt && pending.rev === origin.rev &&
      pending.hash === origin.hash && pending.root === origin.root && !row.reviewOneDrive && !row.dropboxReviewOnly &&
      !isLocalDeletion(row) && !hasDetached(row) && !Object.keys(row.conflict || {}).length;
  }
  function bindBackupRemoval(row,origin,result) {
    row.revs.od = result.rev; row.sv.od = origin.version; row.pulled = result.modified;
    delete row.reviewBackupRemoval;
    if (row.uploading === 'od') delete row.uploading;
    return finishRecord(row);
  }
  async function settleBackupRemoval(scope,R,origin,event) {
    var d = await readReviewedOneDrive(scope,R,origin,event);
    if (!d) return false;
    var bound = await store.mutateDropboxReview(origin.path,reviewKey(scope,origin.path),function (row,hold,od,dbx,paused) {
      assertStoredReviewScope(scope,od,dbx,paused);
      if (!sameBackupRemoval(row,hold,origin) || row.content !== d.text || !row.reviewBackupRemoval.dispatched || row.reviewBackupRemoval.refused ||
          (row.reviewBackupRemoval.ackRev && row.reviewBackupRemoval.ackRev !== d.rev)) return;
      return bindBackupRemoval(row,origin,d);
    });
    return !!bound;
  }
  async function settleReviewedOneDrive(scope,R,intent,event) {
    var d = await readReviewedOneDrive(scope,R,intent,event);
    if (!d) return false;
    var path = intent.path, key = reviewKey(scope,path), root = intent.root;
    var bound = await store.mutateDropboxReview(path,key,function (row,hold,od,dbx,paused) {
      assertStoredReviewScope(scope,od,dbx,paused);
      if (!row || row.path !== path || row.revs.od || row.conflict?.od || !row.dropboxReviewOnly || isLocalDeletion(row) || hasDetached(row) ||
          row.reviewOneDrive?.attempt !== intent.attempt || !row.reviewOneDrive.dispatched || row.reviewOneDrive.refused ||
          row.reviewOneDrive.hash !== intent.hash || row.reviewOneDrive.root !== root || row.v < intent.version ||
          (row.reviewOneDrive.ackRev && row.reviewOneDrive.ackRev !== d.rev) ||
          (row.v === intent.version && row.content !== d.text) ||
          hold?.path !== path || hold.rev !== intent.holdRev || hold.reason !== intent.holdReason || hold.od !== scope.od || hold.dbx !== scope.dbx) return;
      row.reviewOneDrive = Object.assign({},row.reviewOneDrive,{rev:d.rev});
      row.revs.od = d.rev; row.sv.od = intent.version; row.pulled = d.modified;
      delete row.reviewBackupRemoval;
      if (row.uploading === 'od') delete row.uploading;
      return finishRecord(row);
    });
    if (bound) S.changed = true;
    return !!bound;
  }
  function reviewActionChanged(kind) {
    var error = U.remoteTransport.fail('device-hold','This item changed. Review it again.');
    error.reviewChanged = kind;
    return error;
  }
  function reviewActionPending(reason) {
    var error = U.remoteTransport.fail('device-hold','The previous OneDrive save is still unconfirmed.');
    error.reviewPending = reason;
    return error;
  }
  /* The button that checks an existing attempt never calls the create operation. */
  S.checkDropboxReviewCopyInOneDrive = function (shown,check) {
    if (!navigator.locks?.request) return Promise.reject(Error('This browser cannot safely check the copy.'));
    return withSyncLock(async function () {
      var scope = reviewScope(), path = shown.path, intent;
      if (!check?.attempt || !scope || scope.od !== shown.od || scope.dbx !== shown.dbx) throw reviewActionChanged('attempt');
      await store.mutateDropboxReview(path,reviewKey(scope,path),function (row,hold,od,dbx,paused) {
        assertStoredReviewScope(scope,od,dbx,paused);
        intent = row?.reviewOneDrive;
        if (intent?.attempt !== check.attempt || intent.root !== check.root || intent.path !== path ||
            intent.od !== scope.od || intent.dbx !== scope.dbx || intent.refused || intent.rev ||
            !(intent.dispatched || intent.ackRev) || !reviewCopyEligible(row) ||
            hold?.path !== path || hold.rev !== shown.rev || hold.reason !== shown.reason || hold.od !== scope.od || hold.dbx !== scope.dbx) {
          throw reviewActionChanged('attempt');
        }
      });
      var R = U.session.get('od');
      if (await R.api.reviewRoot() !== intent.root) throw reviewActionPending('folder');
      if (!await settleReviewedOneDrive(scope,R,intent)) throw reviewActionPending('reply');
      await recount();
    });
  };
  S.putDropboxReviewCopyInOneDrive = function (shown, copy) {
    if (!navigator.locks?.request) return Promise.reject(Error('This browser cannot safely send the local copy.'));
    return withSyncLock(async function () {
      var version = copy?.version, scope = reviewScope();
      if (!copy?.hash || !scope || scope.od !== shown.od || scope.dbx !== shown.dbx) throw changed();
      var path = shown.path, key = reviewKey(scope,path), R = U.session.get('od');
      var device = U.devices.dispatchGuard();
      var root = await R.api.reviewRoot();
      if (typeof root !== 'string' || !root.trim()) throw Error('OneDrive did not confirm the app folder.');
      function changed() { return reviewActionChanged('copy'); }
      function firstPut(intent) {
        if ((intent?.attempt || null) !== copy.previous || intent && (intent.dispatched || intent.ackRev || intent.refused || intent.rev)) {
          throw reviewActionChanged('attempt');
        }
        if (intent && (intent.root !== root || intent.od !== scope.od || intent.dbx !== scope.dbx)) throw reviewActionPending('folder');
      }
      function guard(row, hold, od, dbx, paused) {
        assertStoredReviewScope(scope,od,dbx,paused);
        device.assertScope();
        if (!reviewCopyEligible(row) || row.path !== path || row.v !== version ||
            hold?.path !== shown.path || hold.rev !== shown.rev || hold.reason !== shown.reason ||
            hold.od !== scope.od || hold.dbx !== scope.dbx) throw changed();
      }
      await device();
      var before = await store.get(path);
      if (!reviewCopyEligible(before) || before.v !== version || await reviewContentHash(before.content) !== copy.hash) throw changed();
      firstPut(before.reviewOneDrive);
      var intent = {od:scope.od,dbx:scope.dbx,root:root,path:path,version:version,assertedAt:Date.now(),attempt:crypto.randomUUID(),
        holdRev:shown.rev,holdReason:shown.reason,hash:copy.hash};
      var reviewed = await store.mutateDropboxReview(path,key,function (row,hold,od,dbx,paused) {
        guard(row,hold,od,dbx,paused);
        if (row.content !== before.content) throw changed();
        firstPut(row.reviewOneDrive);
        row.dropboxReviewOnly = true;
        row.reviewOneDrive = intent;
        return row;
      });
      function exact(row) {
        if (row.content !== reviewed.content || row.reviewOneDrive?.attempt !== intent.attempt ||
            row.reviewOneDrive?.root !== root) throw changed();
      }
      var result;
      try {
        result = await R.api.upload(path,reviewed.content,null,async function (stage) {
          if (await R.api.reviewRoot() !== root) throw changed();
          await store.mutateDropboxReview(path,key,function (row,hold,od,dbx,paused) {
            guard(row,hold,od,dbx,paused); exact(row);
            if (stage === 'payload' && !row.reviewOneDrive.dispatched) { row.reviewOneDrive.dispatched = true; return row; }
          });
          device.assertScope(); assertReviewScope(scope);
        },root);
      } catch (e) {
        if (e.kind === 'conflict' || e.kind === 'protocol') await store.mutateDropboxReview(path,key,function (row,hold,od,dbx,paused) {
          assertStoredReviewScope(scope,od,dbx,paused);
          if (row?.reviewOneDrive?.attempt !== intent.attempt) return;
          row.reviewOneDrive.refused = true;
          row.reviewOneDrive.refusal = e.kind;
          return row;
        });
        throw e;
      }
      await recordReviewedAck(path,key,'reviewOneDrive',intent.attempt,result);
      if (result?.scope !== 'exact' || typeof result.rev !== 'string' || !result.rev.trim()) {
        var attempt = (await store.get(path))?.reviewOneDrive;
        if (attempt?.attempt === intent.attempt && await settleReviewedOneDrive(scope,R,attempt,result?.rev ? {path:path,rev:result.rev} : null)) {
          await recount(); return;
        }
        throw Error('OneDrive did not confirm the new copy.');
      }
      if (await R.api.reviewRoot() !== root) throw changed();
      await store.mutateDropboxReview(path,key,function (row,hold,od,dbx,paused) {
        guard(row,hold,od,dbx,paused); exact(row);
        if (row.reviewOneDrive.ackRev !== result.rev) throw changed();
        row.reviewOneDrive = Object.assign({},row.reviewOneDrive,{rev:result.rev});
        row.revs.od = result.rev; row.sv.od = version;
        delete row.reviewBackupRemoval;
        if (row.uploading === 'od') delete row.uploading;
        return finishRecord(row);
      });
      await recount();
    });
  };
  async function oneDriveReviewPath(cycle, scope, path) {
    var R = U.session.get('od'), basis;
    try {
      await verifyReviewBindings(scope);
      if (!cycle.inventory) cycle.inventory = (async function () {
        var root = await R.api.reviewRoot(), listing = await R.api.enrollmentList();
        if (root !== await R.api.reviewRoot() || listing.full !== true || !Array.isArray(listing.entries)) throw Error('Incomplete OneDrive listing');
        var files = new Map();
        for (var row of listing.entries) {
          var key = row.path.toLowerCase();
          if (!row.rev || row.tag !== 'file' || files.has(key)) throw Error('Ambiguous OneDrive listing');
          files.set(key,row);
        }
        return {root:root,files:files,complete:true};
      })();
      var inventory = await cycle.inventory, prior = inventory.files.get(path.toLowerCase());
      assertReviewScope(scope);
      if (inventory.root !== await R.api.reviewRoot()) return {state:'unverified'};
      if (prior?.path===path) basis = {rev:prior.rev,root:inventory.root};
      var current = await R.api.meta(path);
      if (inventory.root !== await R.api.reviewRoot()) return {state:'unverified'};
      await verifyReviewBindings(scope);
      /* Absence is a claim only when this cycle proved the app folder readable and its listing
         complete. An unreadable folder or a partial listing is unverified, never an absence. */
      if (!prior && current === null) {
        if (inventory.complete !== true) return {state:'unverified'};
        if (inventory.root !== await R.api.reviewRoot()) return {state:'unverified'};
        return {state:'dropbox-only'};
      }
      if (basis && current && basis.rev === current.rev) return {state:'paired',rev:basis.rev,root:basis.root};
    } catch (e) { /* Unreadable is not absent. */ }
    return {state:'unverified',basis:basis};
  }
  async function holdDropbox(cycle, path, rev, local, pulling, text) {
    var scope = cycle.scope;
    if (local?.reviewOneDrive) return true;
    /* The row still holds exactly the bytes this device created and the provider
       acknowledged, and the revision in hand is that same acknowledged one. Any
       other revision is a different file and is decided as usual, before its bytes
       can replace what this device wrote. */
    if (local?.localOrigin && local.localOrigin === rev && !local?.revs?.od &&
        (text === undefined || text === local.content)) return false;
    /* Without a decision there is no permission to write an unproven Dropbox copy,
       and no reason to stop an ordinary paired row from reaching its provider. */
    if (cycle.blocked) return !local?.revs?.od;
    // Verified ordinary paired state and genuine local originals otherwise use the existing engine.
    if (!pulling && !local?.revs?.dbx && !scope) return false;
    if (!scope) {
      if (local?.revs?.od) return false;
      throw U.remoteTransport.fail('device-hold','Dropbox review could not verify the current accounts.');
    }
    var key = reviewKey(scope,path), old = await store.getMeta(key);
    if (old && (!pulling || old.rev === rev)) return true;
    if (local?.revs?.od || (!pulling && !local?.revs?.dbx)) return false;
    assertReviewScope(scope);
    await verifyReviewBindings(scope);
    var verdict = cycle.oneDrivePullFailed || local?.reviewBackupRemoval ? {state:'unverified'} : await oneDriveReviewPath(cycle,scope,path);
    assertReviewScope(scope);
    if (verdict.state === 'paired') return false;
    var row = {od:scope.od,dbx:scope.dbx,path:path,rev:rev,reason:verdict.state};
    if (verdict.basis) row.basis = verdict.basis;
    if (typeof rev !== 'string' || !rev) throw U.remoteTransport.fail('device-hold','Dropbox did not confirm the file revision.');
    await store.setCloudDeleteJob(key,row,function () { assertReviewScope(scope); });
    if (local?.revs?.dbx && !local.revs.od) await store.mutateFile(path,function (fresh) {
      assertReviewScope(scope);
      if (!fresh || fresh.deleted || fresh.revs.od || fresh.revs.dbx!==local.revs.dbx) return;
      fresh.dropboxReviewOnly = true;
      return fresh;
    });
    return true;
  }

  async function reconcileDropboxReview(cycle) {
    var scope = cycle.scope, R = U.session.get('dbx'), rows = await S.listDropboxReview();
    if (!rows.length) { S.reviewOffset = 0; return; }
    // Recheck even if the Dropbox cursor did not report another edit. Bound the work
    // each cycle and rotate so a file under review cannot starve another one.
    var start = (S.reviewOffset || 0) % rows.length, count = Math.min(rows.length,8);
    S.reviewOffset = (start + count) % rows.length;
    for (var i = 0; i < count; i++) {
      var item = rows[(start+i)%rows.length], key = reviewKey(scope,item.path), current;
      if (item.reason === 'device-only') continue;
      try { current = await R.api.meta(item.path); } catch (e) { continue; }
      await verifyReviewBindings(scope);
      var local = await store.get(item.path);
      if (local?.reviewOneDrive) continue;
      /* A row recorded while the fence held is re-verified here, on a cycle whose fence verified.
         The hold is dropped so the row is actionable again, and a copy this cycle can prove (present
         in OneDrive at the same revision, or proven absent from a complete listing) is imported
         instead of waiting for a manual resolve. Nothing is imported on an unverified verdict. */
      if (item.held) {
        var heldVerdict = await oneDriveReviewPath(cycle,scope,item.path);
        assertReviewScope(scope);
        /* The hold is over: the row keeps the reason this cycle could prove and offers its actions
           again. A copy proven identical to OneDrive at the same revision is ordinary paired state,
           so it is imported here; anything else stays a row the user decides. */
        if (heldVerdict.state === 'paired' && current && current.rev === item.rev) {
          await store.setCloudDeleteJob(key,null,function () { assertReviewScope(scope); });
          await applyRemote(R,{path:item.path,rev:item.rev,modified:current.modified},cycle);
          continue;
        }
        await store.setCloudDeleteJob(key,Object.assign({},item,{held:false,reason:heldVerdict.state==='paired'?'unverified':heldVerdict.state,basis:heldVerdict.basis||null}),
          function () { assertReviewScope(scope); });
        continue;
      }
      if (current === null) {
        // A file 404 alone does not establish a readable Dropbox app folder.
        if (!cycle.backupInventory) cycle.backupInventory = R.api.enrollmentList().then(function (listing) {
          if (listing.full !== true || !Array.isArray(listing.entries) || !listing.cursor) return null;
          return new Set(listing.entries.map(function (row) { return row.path.toLowerCase(); }));
        }).catch(function () { return null; });
        var listed = await cycle.backupInventory;
        if (!listed || listed.has(item.path.toLowerCase())) continue;
        try { if (await R.api.meta(item.path) !== null) continue; } catch (e) { continue; }
        await verifyReviewBindings(scope);
        // Moving an unpaired cached row back into normal sync could recreate the
        // old file. Retain its bytes, edit state and local-only exclusion instead.
        local = await store.get(item.path);
        var stillCached = local && !local.deleted && !local.revs.od;
        if (stillCached) await store.mutateFile(item.path,function (fresh) {
          assertReviewScope(scope);
          if (!fresh || fresh.deleted || fresh.revs.od) return;
          fresh.dropboxReviewOnly = true;
          return fresh;
        });
        var keep = stillCached ? Object.assign({},item,{reason:'device-only'}) : null;
        await store.setCloudDeleteJob(key,keep,function () { assertReviewScope(scope); });
      } else if (current && current.rev!==item.rev && local?.revs?.dbx===current.rev && local.revs.od) {
        var paired = await oneDriveReviewPath(cycle,scope,item.path);
        if (paired.state==='paired' && paired.rev===local.revs.od) {
          await store.setCloudDeleteJob(key,null,function () { assertReviewScope(scope); });
        }
      } else if (current && item.reason==='unverified' && item.rev===current.rev && !local?.deleted && local?.revs?.od) {
        var verified = await oneDriveReviewPath(cycle,scope,item.path);
        if (verified.state!=='paired' || verified.rev!==local.revs.od) continue;
        var sameAuthority = item.basis && verified.rev===item.basis.rev && verified.root===item.basis.root;
        // A previously observed identical incarnation can resume the original
        // conflict rules. If there was no such proof, only bind matching bytes
        // already present in OneDrive; no older backup body may replace them.
        var recovery = Object.assign({},item,{basis:{rev:verified.rev,root:verified.root},requireSameBytes:!sameAuthority});
        if (!await applyRemote(R,{path:item.path,rev:item.rev,modified:current.modified},cycle,recovery)) continue;
        await verifyReviewBindings(scope);
        await store.setCloudDeleteJob(key,null,function () { assertReviewScope(scope); });
      }
    }
  }

  /* Dropbox returns an ordered stream across continuation pages. The last
     event per path wins, including a later parent deletion that covers a file. */
  function orderedDropboxEntries(entries) {
    var latest = new Map(), subtreeDeletes = new Map();
    entries.forEach(function (e, i) {
      var path = e.path.toLowerCase();
      latest.delete(path);
      latest.set(path, { event: e, pos: i });
      if (e.tag === 'file' || e.tag === 'shadow' || (e.tag === 'deleted' && e.folder)) subtreeDeletes.set(path, i);
    });
    var final = Array.from(latest.values()).filter(function (x) {
      if (x.event.tag === 'shadow') return false;
      return x.event.tag === 'deleted' || !ancestorEvent(x.event.path.toLowerCase(), subtreeDeletes, x.pos);
    }).map(function (x) { return x.event; });
    return { entries: final, subtreeDeletes: subtreeDeletes };
  }
  function ancestorEvent(path, ordered, after) {
    var next;
    while ((next = path.lastIndexOf('/')) > 0) {
      path = path.slice(0, next);
      if (ordered.get(path) > after) return true;
    }
    return false;
  }

  async function pull(R, review) {
    var id = R.id, ck = 'cursor.' + id;
    var ident = await checkIdentity(R);
    var guard = await store.getMeta('guard.' + id) || null;
    if (guard && (guard.kind === 'account' || guard.kind === 'unknown')) {
      await store.setMeta('guard.' + id, null);            /* the bound account is back: the pause resolved itself */
      guard = null;
      await recount();
    }
    var local = await store.list(''), byKey = {};
    await attachFormerStore(id, ident.current, local);
    local.forEach(function (r) { byKey[r.key] = r; });
    var known = local.filter(function (r) { return !r.deleted && r.revs[id]; });
    /* A full listing is forced when deletions were approved (so exactly the approved set is
       re-checked) and on the first pull after binding existed nowhere yet while known files
       exist (migration: prove this account's folder overlaps what this device knows). */
    var approved = guard && guard.state === 'approved' ? guard.paths || [] : [];
    var forceFull = approved.length > 0 || (ident.state === 'unbound' && known.length > 0);
    var migration = id === 'dbx' && review.scope ? 'dropbox.review-scan-v1.' + reviewPair(review.scope) : null;
    if (migration && !await store.getMeta(migration)) forceFull = true;
    var cursor = forceFull ? null : await store.getMeta(ck);
    if (cursor === undefined && id === 'dbx') cursor = await store.getMeta('cursor');   /* the first version kept it under one name */
    var res;
    try { res = await R.api.list(cursor); }
    catch (e) {
      if (e.kind !== 'reset') throw e;
      await store.setMeta(ck, null);                        /* the store lost our place: start from a full listing */
      res = await R.api.list(null);
    }
    if (id === 'od') {
      var pullRoot;
      for (var row of local) {
        var link = linkedOneDrive(R,row);
        if (!link) continue;
        pullRoot ||= Promise.resolve().then(function () { return R.api.reviewRoot(); });
        try { await link.checkRoot(pullRoot); }
        catch (e) { holdOneDriveReplay(review,row.key); }
      }
    }
    /* Pre-scan only: work out downloads and deletions before applying any of them, so a
       guard pause leaves this device exactly as it was. */
    var dbxOrder = id === 'dbx' ? orderedDropboxEntries(res.entries) : null;
    var entries = dbxOrder ? dbxOrder.entries : res.entries;
    var seen = {}, need = [], knownDropboxOnly = [], listed = 0, candidates = {};
    entries.forEach(function (e) {
      if (e.tag !== 'deleted') { seen[e.path.toLowerCase()] = 1; listed++; }
    });
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], rec = byKey[e.path.toLowerCase()];
      if (id === 'od' && rec && review.heldOneDrive?.has(rec.key)) continue;
      if (e.tag === 'deleted') {
        if (e.folder && !dbxOrder) {                           /* a folder went away: every file under it did */
          var prefix = e.path.toLowerCase() + '/';
          local.forEach(function (r) {
            if (r.key.indexOf(prefix) === 0 && r.revs[id] && !seen[r.key]) candidates[r.key] = r;
          });
        }
        if (rec && rec.revs[id] && !seen[rec.key]) candidates[rec.key] = rec;
        continue;
      }
      if (rec && rec.revs[id] === e.rev) {
        if (id === 'dbx' && !rec.deleted && !rec.revs.od) knownDropboxOnly.push(e);
        continue;
      }          /* nothing new */
      need.push(e);
    }
    if (dbxOrder || res.full) {
      local.forEach(function (r) {
        if (!seen[r.key] && r.revs[id] && (res.full || ancestorEvent(r.key, dbxOrder.subtreeDeletes, -1))) candidates[r.key] = r;
      });
    }
    if (id === 'od') for (var key of Object.keys(candidates)) {
      if (review.heldOneDrive?.has(key)) delete candidates[key];
    }
    var deletingPaths = Object.keys(candidates).filter(function (k) {
      var r = candidates[k];
      return !r.deleted && synced(r, id);                   /* only these would actually be deleted; edited files become a choice, tombstones just clean up */
    }).map(function (k) { return candidates[k].path; });
    var unboundDisjoint = ident.state === 'unbound' && res.full && known.length > 0 && listed > 0 &&
      !known.some(function (r) { return seen[r.key]; });
    var verdict = U.guard.assessPull({
      full: !!res.full, listed: listed, known: known.length, deletingPaths: deletingPaths,
      approvedPaths: approved, unboundDisjoint: unboundDisjoint
    });
    if (verdict.action !== 'ok') {
      await pauseGuard(R, {
        kind: verdict.action, known: verdict.known, deleting: verdict.deleting,
        paths: deletingPaths, bound: ident.bound, current: ident.current
      });
    }
    if (unboundDisjoint) {
      /* First binding, known files exist, and this folder shares none of them: this is
         another account's folder (or a replaced one), not a sync partner yet. */
      await pauseGuard(R, { kind: 'account', bound: null, current: ident.current, known: known.length });
    }
    /* The pull may proceed: record (or upgrade) the account binding for this store. */
    if (U.guard.knownIdentity(ident.current)) {
      var merged = U.guard.mergeIdentity(ident.bound, ident.current);
      if (JSON.stringify(merged) !== JSON.stringify(ident.bound)) await store.setMeta('account.' + id, merged);
    }
    /* A store that lists everything each time sends a signature: same signature, nothing changed. */
    if (res.sig && res.sig === await store.getMeta('sig.' + id) && !need.length && !Object.keys(candidates).length) {
      if (guard) { await store.setMeta('guard.' + id, null); await recount(); }
      return;
    }
    var deferred = [];
    if (id === 'dbx' && review.blocked && (need.length || Object.keys(candidates).length)) {
      /* These paths cannot be proven paired or safe to remove yet. Nothing is read
         or written, and the previous cursor is kept so this same delta replays
         once the account question is answered. Healthy work elsewhere continues. */
      return;
    }
    if (id === 'dbx' && review.scope) {
      deferred = need.filter(function (entry) { return !byKey[entry.path.toLowerCase()]?.revs?.od; });
      need = need.filter(function (entry) { return byKey[entry.path.toLowerCase()]?.revs?.od; });
    }
    if (need.length || deferred.length || Object.keys(candidates).length) S.changed = true;
    async function downloadBatch(rows) {
      // A big pull is parallel requests, not one long line.
      var done = 0;
      if (rows.length) setStatus({progress:{done:0,total:rows.length}});
      for (var j = 0; j < rows.length; j += BATCH) {
        var settled = await Promise.allSettled(rows.slice(j,j+BATCH).map(function (entry) {
          return applyRemote(R,entry,review).then(function () {
            setStatus({progress:{done:++done,total:rows.length}});
          });
        }));
        var problem = settled.find(function (outcome) { return outcome.status === 'rejected'; });
        if (problem) throw problem.reason;
      }
      if (rows.length) setStatus({progress:null});
    }
    await downloadBatch(need);
    async function complete() {
      for (var entry of knownDropboxOnly) await holdDropbox(review,entry.path,entry.rev,await store.get(entry.path),true);
      await downloadBatch(deferred);
      /* Deletions last, each checked against the rev the pre-scan saw. */
      for (var key of Object.keys(candidates)) {
        var cand = candidates[key];
        await remoteDeleted(R,cand,cand.revs[id],review);
      }
      if (guard) { await store.setMeta('guard.' + id,null); await recount(); }
      if (res.cursor && !(id === 'od' && review.replayOneDrive)) {
        if (migration) {
          await verifyReviewBindings(review.scope);
          await store.setCloudDeleteJob(ck,res.cursor,function () { assertReviewScope(review.scope); });
          if (res.full) await store.setCloudDeleteJob(migration,true,function () { assertReviewScope(review.scope); });
        } else await store.setMeta(ck,res.cursor);
        if (id === 'dbx' && !cursor && U.onDropboxCursorReady) U.onDropboxCursorReady();
      }
      if (res.sig && !(id === 'od' && review.replayOneDrive)) await store.setMeta('sig.' + id,res.sig);
    }
    // The ordinary OneDrive pull can prove this is a paired file from another
    // device. Do it before deciding new Dropbox paths, not before paired edits.
    if (id === 'dbx' && review.scope && (deferred.length || knownDropboxOnly.length)) return complete;
    await complete();
  }

  /* Send what each connected store is missing. One store at a time; inside a store, up to 4 files at once.
     Every file still carries its own version check. An isolated file failure stays waiting;
     only a provider-wide error stops queuing more work there. */
  var PARALLEL = 4;
  async function push(rs, failed, problems, fileErrors, backupFence, review) {
    var recs = (await store.dirty()).filter(function (r) { return r.dirty; });
    rs = rs.slice().sort(function (a,b) { return Number(b.id === 'od') - Number(a.id === 'od'); });
    var err = null, stopped = null;
    for (var j = 0; j < rs.length; j++) {
      var R = rs[j], next = 0;
      if (failed[R.id]) continue;
      var worker = async function () {
        while (!failed[R.id] && next < recs.length) {
          var rec = recs[next++];
          if (review.blockedRemovals?.has(rec.key) || (R.id === 'od' && review.heldOneDrive?.has(rec.key))) continue;
          try { await pushOne(R, rec.path, backupFence, review.scope || (rec.revs?.dbx && !rec.revs.od) ? review : null); }
          catch (e) {
            var kind = e && e.kind || 'unknown';
            var issue = { e: e && e.message ? e : new Error('A file could not be synced.'), store: R.name };
            fileErrors.push({ provider: R.id, path: rec.path, kind: kind });
            rememberProvider(problems, R, e);
            if (providerWide(kind)) { failed[R.id] = 1; stopped = stopped || issue; }
            err = err || issue;
          }
        }
      };
      var ws = [];
      for (var k = 0; k < Math.min(PARALLEL, recs.length); k++) ws.push(worker());
      await Promise.all(ws);
    }
    return stopped || err;
  }

  function isLocalDeletion(rec) {
    if (rec.deleted) return true;
    if (!/^\/nodes\/[^/]+\.json$/i.test(rec.path)) return false;
    try { return JSON.parse(rec.content)?.deleted === true; }
    catch (e) { return false; }
  }
  function checkDeletionAuthority(R, reviewed) {
    if (R.id !== 'dbx' || !isLocalDeletion(reviewed)) return undefined;
    return async function () {
      var od = U.session.get('od'), cur = await store.get(reviewed.path);
      function paused() { return U.remoteTransport.fail('device-hold', 'Deletion is waiting for confirmation on OneDrive. Dropbox was not changed.'); }
      if (!od?.auth.signedIn() || !cur || cur.v !== reviewed.v || !isLocalDeletion(cur) || !synced(cur,'od') || cur.conflict?.od) throw paused();
      var found = await od.api.meta(cur.path);
      if (cur.deleted ? found : !found || !cur.revs.od || cur.revs.od !== found.rev) throw paused();
      var after = await store.get(cur.path);
      if (!after || after.v !== cur.v || !synced(after,'od') || after.conflict?.od || after.revs.od !== cur.revs.od) throw paused();
    };
  }
  /* Every OneDrive upload states the app folder this run verified, so a reply that names a
     different file or folder is still rejected instead of being compared against undefined. */
  var verifiedUploadRoot = null;
  async function expectedUploadRoot(R, linked) {
    if (linked?.root) return linked.root;
    if (!R || R.id !== 'od') return undefined;
    if (verifiedUploadRoot) return verifiedUploadRoot;
    var pending = (async function () {
      var root = await R.api.reviewRoot();
      if (!root) throw U.remoteTransport.fail('device-hold', 'The OneDrive app folder could not be verified. Uploads are paused.');
      return root;
    })();
    verifiedUploadRoot = pending;
    try { return await pending; } catch (e) { verifiedUploadRoot = null; throw e; }
  }
  async function pushOne(R, path, backupFence, review) {
    var id = R.id, r, candidate;
    if (review) {
      candidate = await store.get(path);
      if (candidate && !candidate.deleted && !(id === 'od' && candidate.revs?.od) && await holdDropbox(review,path,candidate.revs?.dbx,candidate,false)) return;
    }
    // Do not change a Dropbox backup for a pending local deletion until the
    // same local version is confirmed against its OneDrive revision.
    var od = U.session.get('od');
    var pending = candidate, released = pending?.reviewBackupRemoval;
    if (released && !pending.revs.od && !pending.deleted &&
        (released.refused || pending.v !== released.version || await reviewContentHash(pending.content) !== released.hash)) {
      // This is no longer the version released by the website-deletion proof.
      // Keep it local and make the explicit action available instead of silently
      // uploading it or leaving it outside the review list.
      var scope = review?.scope;
      if (scope?.od === released.od && scope.dbx === released.dbx) {
        var key = reviewKey(scope,path);
        await verifyReviewBindings(scope);
        if (!await store.getMeta(key)) await store.setCloudDeleteJob(key,
          {od:scope.od,dbx:scope.dbx,path:path,rev:released.rev,reason:'device-only'},
          function () { assertReviewScope(scope); });
        await store.mutateFile(path,function (cur) {
          assertReviewScope(scope);
          if (cur?.reviewBackupRemoval?.attempt !== released.attempt || cur.revs.od || cur.deleted) return;
          cur.dropboxReviewOnly = true;
          return cur;
        });
      }
      return;
    }
    await store.mutateFile(path, function (cur) {
      /* A conflict stays unresolved for its own provider. Other healthy
         providers can receive this version with their own revision guard. */
      if (!cur || (cur.dropboxReviewOnly && !(id === 'od' && cur.reviewOneDrive?.rev && cur.revs.od &&
          currentIdentity(R)?.id === cur.reviewOneDrive.od)) || (cur.conflict && cur.conflict[id]) || synced(cur, id) ||
          (id === 'dbx' && isLocalDeletion(cur) && (!od?.auth.signedIn() || !synced(cur,'od') || cur.conflict?.od)) ||
          (cur.deleted && cur.backupRotation && cur.backupRotation !== backupFence)) return;
      r = cur;
      if (!cur.deleted && !cur.revs[id]) {
        if (id === 'dbx' && !cur.pulled && !cur.revs.od && !hasDetached(cur)) cur.reviewLocalAttempt = true;
        cur.uploading = id; return cur;
      }
    });
    if (!r) return;
    var v0 = r.v, rev = r.revs[id] || null, authority = checkDeletionAuthority(R,r);
    var session = currentSignIn(id), bound = (await store.getMeta('account.' + id) || {}).id || null;
    var linked = linkedOneDrive(R,r), confirmReleased, refuseReleased;
    if (linked) authority = linked.dispatch;
    if (r.reviewBackupRemoval && (r.revs.od || !r.deleted)) {
      if (r.revs.od || id === 'dbx') return;
      var admitted = U.devices.dispatchGuard(), origin = r.reviewBackupRemoval, statedScope = review?.scope;
      function held() { return U.remoteTransport.fail('device-hold','Sync needs to verify this local copy again.'); }
      if (statedScope?.od !== origin.od || statedScope.dbx !== origin.dbx ||
          await reviewContentHash(r.content) !== origin.hash) throw held();
      var releasedKey = reviewKey(statedScope,path);
      if (!origin.root || await R.api.reviewRoot() !== origin.root) throw held();
      if (origin.dispatched) {
        if (await settleBackupRemoval(statedScope,R,origin)) return;
        if (origin.ackRev || await R.api.meta(path,origin.root)) throw held();
      }
      confirmReleased = async function (m,stage) {
        if (await R.api.reviewRoot() !== origin.root) throw held();
        await store.mutateDropboxReview(path,releasedKey,function (current,hold,od,dbx,paused) {
          assertStoredReviewScope(statedScope,od,dbx,paused);
          admitted.assertScope();
          if (!sameBackupRemoval(current,hold,origin) || current.content !== r.content || current.reviewBackupRemoval.refused) throw held();
          if (m) {
            if (typeof m.rev !== 'string' || !m.rev.trim() || current.reviewBackupRemoval.ackRev !== m.rev) throw held();
            return bindBackupRemoval(current,origin,m);
          }
          if (stage === 'payload' && !current.reviewBackupRemoval.dispatched) {
            current.reviewBackupRemoval.dispatched = true;
            return current;
          }
        });
        admitted.assertScope(); assertReviewScope(statedScope);
      };
      authority = function (stage) { return confirmReleased(null,stage); };
      refuseReleased = function () {
        return store.mutateDropboxReview(path,releasedKey,function (current,hold,od,dbx,paused) {
          assertStoredReviewScope(statedScope,od,dbx,paused);
          if (current?.reviewBackupRemoval?.attempt !== origin.attempt) return;
          current.reviewBackupRemoval.refused = true;
          return current;
        });
      };
    }
    await store.setMeta('sig.' + id, null);
    try {
      if (r.deleted) {
        if (rev) { await R.api.remove(r.path, rev, authority); S.pushed = true; }
        else if (r.uploading === id) {
          var existing = await R.api.meta(r.path);
          if (existing) { var changed = new Error('File changed during upload'); changed.kind = 'conflict'; throw changed; }
        }
        if (linked) await linked.checkRoot();
        function markDeleted(cur) {
          if (!cur || (cur.revs[id] || null) !== rev) return;
          delete cur.revs[id];
          if (cur.uploading === id) delete cur.uploading;
          if (cur.v === v0) cur.sv[id] = v0;
          return finishRecord(cur);
        }
        if (linked) await linked.mutate(markDeleted);
        else await store.mutateFile(path,markDeleted);
      } else {
        var m = await R.api.upload(r.path, r.content, rev, authority, confirmReleased ? r.reviewBackupRemoval.root : await expectedUploadRoot(R, linked));
        if (m && m.pathExact === false) {
          throw U.remoteTransport.fail('protocol', R.name + ' stored a different file than the one this device sent.');
        }
        S.pushed = true;
        if (confirmReleased) {
          await recordReviewedAck(path,reviewKey(review.scope,path),'reviewBackupRemoval',r.reviewBackupRemoval.attempt,m);
          if (m?.scope !== 'exact' || !m.rev) {
            var pendingProof = (await store.get(path))?.reviewBackupRemoval;
            if (pendingProof?.attempt === r.reviewBackupRemoval.attempt && await settleBackupRemoval(review?.scope,R,pendingProof,m?.rev ? {path:path,rev:m.rev} : null)) return;
            throw U.remoteTransport.fail('device-hold','OneDrive did not confirm the local copy. Sync will check it again.');
          }
          await confirmReleased(m); return;
        }
        if (linked) m = await confirmLinkedWrite(R,linked,r,m);
        function markUploaded(cur) {
          if (!cur || (cur.revs[id] || null) !== rev) return;
          /* The credit names the one revision the provider acknowledged for these bytes. */
          if (rev === null && firstRemoteCreate(cur, id, m, session, bound)) cur.localOrigin = m.rev;
          cur.revs[id] = m.rev; cur.pulled = m.modified;
          if (cur.uploading === id) delete cur.uploading;
          if (cur.v === v0) cur.sv[id] = v0;
          return finishRecord(cur);
        }
        if (linked) await linked.mutate(markUploaded);
        else await store.mutateFile(path,markUploaded);
      }
    } catch (e) {
      if (confirmReleased) { if (e.kind === 'conflict' || e.kind === 'protocol') await refuseReleased(); throw e; }
      if (e.kind !== 'conflict' && e.kind !== 'notfound' && !(r.deleted && e.kind === 'api')) throw e;
      if (linked) await linked.checkRoot();
      var remote = await R.api.meta(r.path,linked?.root), d = null;
      if (remote && r.deleted && remote.rev === rev) throw e;
      if (remote && !r.deleted) {
        try { d = await R.api.download(r.path,undefined,linked?.root); } catch (x) { if (x.kind !== 'notfound') throw x; }
      }
      if (linked) await linked.checkRoot();
      function noteConflict(cur) {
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
      }
      if (linked) await linked.mutate(noteConflict);
      else await store.mutateFile(path,noteConflict);
    }
  }

  /* ============ Paused-store decisions ============ */
  function withSyncLock(fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.sync', fn) : fn();
  }
  function who(a) {
    var identity = a && (a.email || a.name);
    return identity ? U.el('bdi', identity, 'account-identity') : 'the previous account';
  }
  function accountNotice(...parts) {
    var detail = document.createDocumentFragment();
    detail.append(...parts);
    return detail;
  }
  function guardKey(g) {
    return g.id + '|' + g.kind + '|' + U.guard.fingerprint(g.paths || [g.current && (g.current.id || g.current.email) || '']);
  }

  /* Apply one decision to a still-paused store, under the sync lock, after re-checking that
     the pause on disk is still the one the user was shown. -> true when applied. */
  async function applyGuardDecision(R, shown, answer) {
    return withSyncLock(async function () {
      var g = await store.getMeta('guard.' + R.id);
      if (!g || g.state === 'approved' || guardKey(Object.assign({ id: R.id }, g)) !== guardKey(shown)) return false;
      if (answer === 'switch') {
        /* Explicit switch: forget what the old account knew, bind the new one, and let the
           next cycle pull its folder (differences become conflicts) and push local files up.
           The previous account's folder is not touched. */
        var current = g.current || currentIdentity(R);
        await S.forget(R.id);
        if (U.guard.knownIdentity(current)) await store.setMeta('account.' + R.id, U.guard.mergeIdentity(null, current));
      } else if (answer === 'accept') {
        /* Exactly these deletions, re-checked against a full listing on the next pull. */
        g.state = 'approved';
        await store.setMeta('guard.' + R.id, g);
      } else if (answer === 'restore') {
        /* The missing files are this device's to re-upload: drop the store's rev for each,
           so they read as never sent there and push re-adds them. Nothing else changes. */
        var paths = g.paths || [];
        for (var i = 0; i < paths.length; i++) {
          await store.mutateFile(paths[i], function (r) {
            if (!r) return;
            delete r.revs[R.id]; delete r.sv[R.id]; dropConflict(r, R.id);
            return finishRecord(r);
          });
        }
        await store.setMeta('guard.' + R.id, null);
        var cur = g.current || currentIdentity(R);
        if (U.guard.knownIdentity(cur)) {
          var bound = await store.getMeta('account.' + R.id) || null;
          await store.setMeta('account.' + R.id, U.guard.mergeIdentity(bound, cur));
        }
      } else return false;
      await recount();
      return true;
    });
  }

  /* Ask about paused stores, one at a time. Called after a sync cycle (never inside it, so
     the dialog never holds the sync lock) and from Settings. force = ask again even when
     this app open already asked and the user chose to keep the store paused. */
  var reviewingGuard = false;
  S.reviewGuards = async function (force) {
    if (reviewingGuard || U.session.changing || U.modal.isOpen()) return 0;
    reviewingGuard = true;
    try {
      var guards = await loadGuards(), shown = 0;
      for (var i = 0; i < guards.length; i++) {
        var g = guards[i], R = U.session.get(g.id);
        if (!R || !R.auth.signedIn() || U.session.changing || U.modal.isOpen()) continue;
        var key = guardKey(g);
        if (!force && S.askedGuard[key]) continue;
        S.askedGuard[key] = 1;
        shown++;
        var title = R.name + ' sync paused', text, buttons;
        if (g.kind === 'account') {
          text = accountNotice(
            g.bound ? accountNotice(
              'This device syncs ' + R.name + ' with ', who(g.bound), ', but ', who(g.current), ' is signed in now.\n\n'
            ) : accountNotice(
              'The ' + R.name + ' folder for ', who(g.current), ' shares none of the ' + (g.known || 0) + ' files this device knows from ' + R.name + '.\n\n'
            ),
            'Nothing was downloaded, deleted, or sent to the other store. ' + R.name + ' sync stays paused until you decide.\n\n',
            'Switch to this account: this device binds to ', who(g.current), '. Your files here upload to that account, files already there come down, and differences ask you to choose. The previous account is not touched.\n',
            'Sign in with the previous account: go back to ', who(g.bound), ' and sync resumes as before.\n',
            'Keep paused: nothing changes.'
          );
          buttons = [
            { label: 'Switch to this account', value: 'switch' },
            { label: 'Sign in with the previous account', value: 'signin' },
            { label: 'Keep paused', value: 'later', primary: true }
          ];
        } else if (g.kind === 'unknown') {
          text = accountNotice(
            g.bound ? accountNotice(
              'This device syncs ' + R.name + ' with ', who(g.bound), ', but the current sign-in could not be verified as that account.\n\n'
            ) : 'The current ' + R.name + ' sign-in could not be verified.\n\n',
            'This sign-in was not used to download, upload, or delete any files.\n\n',
            'Sign in again: sign in to ' + R.name + ' so the account can be verified.\nKeep paused: nothing changes.'
          );
          buttons = [
            { label: 'Sign in again', value: 'signin' },
            { label: 'Keep paused', value: 'later', primary: true }
          ];
        } else if (R.id === 'dbx' && (g.kind === 'empty' || g.kind === 'mass-delete')) {
          text = (g.kind === 'empty' ? 'The Dropbox backup folder came back empty.' :
            'Dropbox reports that ' + g.deleting + ' of the ' + g.known + ' files this device knows from it are gone at once.') +
            '\n\nOneDrive and the files on this device will not be deleted. You can leave those backups missing or explicitly copy the current files back to Dropbox.';
          buttons = [
            { label: 'Restore the missing backups', value: 'restore' },
            { label: 'Leave the backups missing', value: 'accept' },
            { label: 'Keep paused', value: 'later', primary: true }
          ];
        } else if (g.kind === 'empty') {
          text = 'The ' + R.name + ' app folder came back empty, while this device knows ' + g.known + (g.known === 1 ? ' file' : ' files') + ' from it. ' +
            'That usually means a different account, or the folder was emptied or renamed outside the app.\n\n' +
            'Nothing was deleted here or sent to the other store.\n\n' +
            'Re-upload my files: send this device\u2019s copies back to ' + R.name + '.\n' +
            'Accept the empty folder: delete those files here too, and the deletion goes on to the other store. Files you edited here still ask you to choose.\n' +
            'Keep paused: nothing changes.';
          buttons = [
            { label: 'Re-upload my files', value: 'restore' },
            { label: 'Accept the empty folder', value: 'accept' },
            { label: 'Keep paused', value: 'later', primary: true }
          ];
        } else {
          text = R.name + ' reports that ' + g.deleting + ' of the ' + g.known + ' files this device knows from it are gone at once. ' +
            'That can be a real bulk deletion from another device, or a folder problem outside the app.\n\n' +
            'Nothing was deleted here or sent to the other store.\n\n' +
            'Restore the missing files: send this device\u2019s copies back to ' + R.name + '.\n' +
            'Accept the deletions: delete those files here too, and the deletion goes on to the other store. Files you edited here still ask you to choose.\n' +
            'Keep paused: nothing changes.';
          buttons = [
            { label: 'Restore the missing files', value: 'restore' },
            { label: 'Accept the deletions', value: 'accept' },
            { label: 'Keep paused', value: 'later', primary: true }
          ];
        }
        var answer = await U.modal.ask(title, text, buttons, 'later');
        if (answer === 'later') continue;
        if (answer === 'signin') {
          if (U.record && U.record.isBusy && U.record.isBusy()) {
            await U.modal.ask('Finish saving first', 'Finish any recording before signing in.', [{ label: 'OK', value: true }], true);
            continue;
          }
          if (U.outline && U.outline.flushAndCheck && !await U.outline.flushAndCheck()) {
            await U.modal.ask('Finish saving first', 'Retry any unsaved changes before signing in.', [{ label: 'OK', value: true }], true);
            continue;
          }
          await U.session.login(R.id);
          return shown;
        }
        var applied = await applyGuardDecision(R, g, answer);
        if (applied && U.runSync) await U.runSync(true);
      }
      return shown;
    } finally { reviewingGuard = false; }
  };

  /* ============ Conflict choices ============ */
  /* The losing copy of a resolved conflict, kept on this device for 5 days and listed in
     Settings > Delete > Recovered. kept says whose copy lost: 'mine' (Use-store won),
     'theirs' (Use-mine won), or 'replaced' (a restore overwrote the then-current copy).
     A losing deletion is kept as a deleted marker, so restoring it deletes again. */
  function backupEntry(entry, now) {
    entry.id = now.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    entry.ts = now;
    return entry;
  }
  function backupQuota(e) {
    if (!e || e.name !== 'QuotaExceededError') throw e;
    var full = new Error('Not enough browser storage to keep both versions. Free space, then review the conflict again.');
    full.kind = 'quota-backup'; throw full;
  }
  async function keepBackup(entry) {
    try {
      return await store.editBackups(null, function (current) {
        var now = Date.now(), list = U.guard.pruneBackups(current, now);
        list.push(backupEntry(entry, now));
        return { backups: list, result: entry };
      });
    } catch (e) { backupQuota(e); }
  }
  S.backups = function () {
    return store.getMeta('backups').then(function (b) { return U.guard.pruneBackups(b || [], Date.now()); });
  };
  function sameBackup(a, b) {
    return a && b && (a.id && b.id ? a.id === b.id : a.path === b.path && a.ts === b.ts);
  }
  S.deleteBackup = function (entry) {
    return store.editBackups(null, function (current) {
      var list = U.guard.pruneBackups(current, Date.now());
      return { backups: list.filter(function (b) { return !sameBackup(b, entry); }) };
    });
  };
  /* Preserve the exact current record and consume the selected kept copy together.
     A concurrent edit is either in the copy we preserve or is saved after the restore. */
  S.restoreBackup = async function (entry) {
    if (!entry || typeof entry.path !== 'string' || !isSynced(entry.path)) throw new Error('Only stored JSON files can be restored here.');
    var applied;
    try {
      applied = await store.editBackups(entry.path, function (current, file) {
        if (!U.session.signedIn() || U.session.changing) throw new Error('Sign in before restoring.');
        var now = Date.now(), list = U.guard.pruneBackups(current, now);
        var i = list.findIndex(function (b) { return sameBackup(b, entry) && b.path === entry.path; });
        if (i < 0) return;
        var kept = list.splice(i, 1)[0];
        if (file) list.push(backupEntry({ path: file.path, content: file.deleted ? null : file.content, deleted: !!file.deleted, kept: 'replaced', store: null, storeName: '' }, now));
        return { backups: list, file: editedFile(kept.path, file, kept.deleted ? null : kept.content), result: true };
      });
    } catch (e) { backupQuota(e); }
    if (applied) { S.soon(); scheduleCounts(); await recount(); }
    return applied === true;
  };

  function sameChoice(cur, rec, id) {
    var a = cur && cur.conflict && cur.conflict[id], b = rec.conflict[id];
    return !!a && cur.v === rec.v && !!a.deleted === !!b.deleted && a.rev === b.rev;
  }

  async function useStore(R, rec) {
    var id = R.id, c = rec.conflict[id], d, linked = linkedOneDrive(R,rec);
    if (linked) await linked.checkRoot();
    if (!c.deleted) {
      d = await R.api.download(rec.path,undefined,linked?.root);
      if (d.rev !== c.rev) { var e = new Error('Remote version changed'); e.kind = 'conflict'; throw e; }
    } else if (await R.api.meta(rec.path,linked?.root)) {
      var changed = new Error('Remote file returned'); changed.kind = 'conflict'; throw changed;
    }
    await keepBackup({ path: rec.path, content: rec.deleted ? null : rec.content, deleted: !!rec.deleted, kept: 'mine', store: id, storeName: R.name });
    if (linked) await linked.checkRoot();
    function chooseStore(cur) {
      if (!sameChoice(cur, rec, id)) return;
      dropConflict(cur, id);
      if (c.deleted) {
        if (id !== 'dbx') return dropHere(id, cur);
        delete cur.revs.dbx; cur.sv.dbx = cur.v; return finishRecord(cur);
      }
      cur.content = d.text; cur.revs[id] = d.rev; cur.pulled = d.modified; cur.deleted = false;
      cur.v = (cur.v || 0) + 1; cur.sv[id] = cur.v;
      return finishRecord(cur);
    }
    return (linked ? await linked.mutate(chooseStore) : await store.mutateFile(rec.path,chooseStore)) !== undefined;
  }

  async function useMine(R, rec) {
    var id = R.id, c = rec.conflict[id], m, linked = linkedOneDrive(R,rec);
    if (linked) await linked.checkRoot();
    await store.setMeta('sig.' + id, null);
    if (!sameChoice(await store.get(rec.path), rec, id)) return false;
    if (rec.deleted && !c.rev) return false;
    /* Keep the store's losing copy before overwriting or removing it, exactly as
       useStore keeps mine: either choice can be undone from Recovered for 5 days. */
    if (c.deleted) {
      await keepBackup({ path: rec.path, content: null, deleted: true, kept: 'theirs', store: id, storeName: R.name });
    } else {
      var d = await R.api.download(rec.path,undefined,linked?.root);
      if (linked) await linked.checkRoot();
      if (c.rev && d.rev !== c.rev) { var e = new Error('Remote version changed'); e.kind = 'conflict'; throw e; }
      /* Never downgrade: "use mine" may not overwrite or delete a newer-format
         store copy with this build's older one. "Use store version" still works. */
      U.format.assertWritable(rec.path, d.text, rec.deleted ? null : rec.content);
      await keepBackup({ path: rec.path, content: d.text, deleted: false, kept: 'theirs', store: id, storeName: R.name });
    }
    var authority = linked ? linked.dispatch : checkDeletionAuthority(R,rec);
    if (rec.deleted) await R.api.remove(rec.path, c.rev, authority);
    else m = await R.api.upload(rec.path, rec.content, c.deleted ? null : c.rev, authority, await expectedUploadRoot(R, linked));
    if (linked) {
      if (m) m = await confirmLinkedWrite(R,linked,rec,m);
      else await linked.checkRoot();
    }
    function chooseMine(cur) {
      if (!cur || !cur.conflict || !cur.conflict[id] || cur.conflict[id].rev !== c.rev || !!cur.conflict[id].deleted !== !!c.deleted) return;
      if (m) { cur.revs[id] = m.rev; cur.pulled = m.modified; }
      else delete cur.revs[id];
      if (cur.uploading === id) delete cur.uploading;
      dropConflict(cur, id);
      if (cur.v === rec.v) cur.sv[id] = cur.v;
      return finishRecord(cur);
    }
    return (linked ? await linked.mutate(chooseMine) : await store.mutateFile(rec.path,chooseMine)) !== undefined;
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
        /* A paused store's conflicts wait too: resolving one would write to that account. */
        if (U.session.get(id) && !S.isPaused(id) && (force || !S.asked[r.key + '|' + id])) items.push({ path: r.path, id: id });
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
      var what = document.createDocumentFragment(), pathLabel = U.el('bdi', name, 'sync-review-path');
      if (rec.conflict[R.id].deleted) what.append('"', pathLabel, '" was deleted on ' + nm + ', but you changed it here.');
      else if (rec.deleted) what.append('"', pathLabel, '" changed on ' + nm + ' after you deleted it here.');
      else what.append('A newer version of "', pathLabel, '" exists on ' + nm + '.');
      what.append('\n\nUse ' + nm + ' version: ' + nm + '\'s replaces yours here.\n' +
        'Use my version: yours replaces the one on ' + nm + '.\n' +
        'Either way, the losing copy is kept for 5 days in Settings > Delete > Recovered, where it can be viewed and restored.\n' +
        'Decide later: nothing changes.');
      var answer = await U.modal.ask('Newer version on ' + nm + count, what,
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
        } else if (e.kind === 'quota-backup') {
          setStatus({ phase: 'error', kind: e.kind, error: e.message, store: R.name });
          await U.modal.ask('Not enough browser storage',
            'Neither version was replaced. ' + e.message,
            [{ label: 'OK', value: true, primary: true }], true);
          break;   /* Do not ask about more conflicts while their losing copies cannot be kept. */
        } else if (e.kind === 'format') {
          /* The choice stays open (asked stays set, so it is not re-asked this open);
             say plainly why "use mine" was refused. */
          await U.modal.ask('Newer format', e.message + ' Choosing "Use ' + R.name + ' version" next time keeps the newer copy.', [{ label: 'OK', value: true, primary: true }], true);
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
      if (S.isPaused(R.id)) { o.error = 'sync is paused, review it in Settings first'; out.push(o); continue; }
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
