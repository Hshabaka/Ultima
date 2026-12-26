/* OneDrive is the device register. Dropbox holds an optional, verified copy. */
(function () {
  'use strict';
  var U = window.Ultima, key = 'ultima.device-card', pauseKey = 'ultima.device-paused';
  var file = /^\/ultima-device-([a-f0-9]{32})\.device$/;
  var loaded = document.currentScript.dataset.deviceRelease;
  var admitted = null, restoring, problem = '', backup = '', audioChanged = false;
  var returningReview = null, reviewNeeded = false;
  function scope(r) {
    if (!r || !r.auth.signedIn() || U.session.changing || (r.auth.identityUnverified && r.auth.identityUnverified())) return '';
    var who = r.auth.identity();
    return who && typeof who.id === 'string' && who.id || '';
  }
  function context() {
    var stores = U.session.active().sort(function (a, b) { return a.id.localeCompare(b.id); });
    if (U.session.changing || !stores.some(function (r) { return r.id === 'od'; })) return null;
    var ids = stores.map(function (r) { return [r.id, scope(r)]; });
    if (ids.some(function (pair) { return !pair[1]; })) return null;
    return { stores: stores, ids: ids, key: JSON.stringify(ids) };
  }
  function hold(message) { throw U.remoteTransport.fail('device-hold', message); }
  function stable(c) {
    if (!U.store.workspaceCurrent()) hold('This tab is from the previous workspace. Reopen Ultima before syncing.');
    var now = context();
    if (!now || now.key !== c.key || localStorage.getItem(key) !== c.device || !navigator.onLine) hold('Sign-in or connection changed. Try again.');
  }
  function parse(text, id) {
    if (typeof text !== 'string' || text.length > 1024) throw Error('Invalid device card');
    var card = JSON.parse(text);
    var legacy = card && card.schema === 1 && Object.keys(card).length === 4;
    var v2 = card && card.schema === 2 && Object.keys(card).length === 5 && Array.isArray(card.appliedDeletions) &&
      card.appliedDeletions.length <= 12 && new Set(card.appliedDeletions).size === card.appliedDeletions.length &&
      card.appliedDeletions.every(function (digest) { return typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest); });
    if ((!legacy && !v2) || card.id !== id || !['Phone', 'Computer', 'Tablet', 'Device'].includes(card.label) ||
        !(card.lastOk === null || Number.isSafeInteger(card.lastOk) && card.lastOk > 0 && card.lastOk <= 8640000000000000)) throw Error('Invalid device card');
    return card;
  }
  async function list() {
    var r = U.session.get('od'), identity = scope(r);
    if (!identity) return null;
    try {
      if(U.generationRuntime.selected())return await U.generationRuntime.activeCards();
      if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
      var entries = await r.api.deviceEntries(), cards = [], seen = new Set();
      if (entries.length > 100 || scope(r) !== identity) return null;
      for (var e of entries) {
        var match = file.exec(e.path);
        if (!match || !e.rev || !Number.isInteger(e.size) || e.size < 1 || e.size > 1024 || seen.has(match[1])) return null;
        seen.add(match[1]);
        var found = await r.api.download(e.path, e);
        if (!found || found.rev !== e.rev || new TextEncoder().encode(found.text).length !== e.size || scope(r) !== identity) return null;
        var card = parse(found.text, match[1]);
        cards.push({ id: card.id, label: card.label, lastOk: card.lastOk, joined: typeof e.created === 'string' && Number.isFinite(Date.parse(e.created)) ? Date.parse(e.created) : null, rev: found.rev, thisDevice: card.id === localStorage.getItem(key) });
      }
      return cards.sort(function (a, b) { return Number(b.thisDevice) - Number(a.thisDevice) || b.lastOk - a.lastOk || a.id.localeCompare(b.id); });
    } catch (e) { return null; }
  }
  async function latest(c, action) {
    action = action || 'register this device';
    stable(c);
    if (U.record && U.record.isBusy()) hold('Wait for the recording to finish saving before changing device registration.');
    if (document.hidden || !/^[a-f0-9]{64}$/.test(loaded)) hold('Open the current web release to ' + action + '.');
    // A per-request query cannot match a previously precached same-origin resource.
    var res = await fetch('files.json?device-check=' + crypto.randomUUID(), { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
    var manifest = res.ok && await res.json();
    stable(c);
    if (document.hidden || !manifest || manifest.deviceRelease !== loaded) hold('Update and reopen Ultima to ' + action + '.');
  }
  async function cloudFiles(r, c) {
    var listed = await r.api.enrollmentList(), entries = new Map(), data = new Map();
    stable(c);
    if (!listed.full || !Array.isArray(listed.entries)) hold('Cloud files could not be fully checked.');
    for (var e of listed.entries) {
      if (e.tag !== 'file') continue;
      var lower = e.path.toLowerCase();
      if (!e.rev || entries.has(lower)) hold('Cloud files could not be fully checked.');
      entries.set(lower, e);
    }
    var keys = Array.from(entries.keys()).sort();
    for (var i = 0; i < keys.length; i += 4) {
      await Promise.all(keys.slice(i, i + 4).map(async function (k) {
        var e = entries.get(k), found = await r.api.download(e.path, e);
        if (!found || found.rev !== e.rev || typeof found.text !== 'string') hold('Cloud files changed during the check. Try again.');
        data.set(k, found.text);
      }));
      stable(c);
    }
    return { keys: keys, data: data, entries: entries };
  }
  async function current(c, device, known) {
    device = device || c.device;
    var od = U.session.get('od'), path = pathFor(device), meta = await od.api.meta(path);
    stable(c);
    if (!meta) return null;
    if (!meta.rev) hold('Could not verify the device record on OneDrive.');
    if (known && known.rev === meta.rev) return known;
    var entry = await od.api.download(path, meta);
    stable(c);
    if (!entry || entry.rev !== meta.rev) hold('Could not verify the device record on OneDrive.');
    return { card: parse(entry.text, device), text: entry.text, rev: entry.rev };
  }
  async function update(c, card, previous, check) {
    var od = U.session.get('od');
    var text = JSON.stringify(card);
    var sent = await od.api.writeDevice(c.path, text, previous && previous.rev, async function () { stable(c); if (check) await check(); stable(c); });
    var read = await current(c);
    if (!sent.rev || !read || read.rev !== sent.rev || read.text !== text) hold('OneDrive did not confirm the device record.');
    return read;
  }
  function label() {
    var ua = navigator.userAgent;
    return /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 ? 'Tablet' :
      /iPhone|Android.*Mobile|Windows Phone/i.test(ua) ? 'Phone' : /Win|Mac|Linux|X11|CrOS/i.test(ua) ? 'Computer' : 'Device';
  }
  function receipt(c) { return 'device.enrolled.' + c.device; }
  async function enrolled(c) {
    var stored = await U.store.getMeta(receipt(c));
    c.returningRestores=false;
    if (stored === c.key) return true;
    try {
      var previous = JSON.parse(stored), oldOD = previous?.find(function (r) { return r[0] === 'od'; });
      var matches=!!oldOD && oldOD[1] === scope(U.session.get('od'));
      c.returningRestores=matches&&previous.some(function (entry) {return entry[0]==='returning-restore'&&entry[1]===1;});
      return matches;
    } catch (e) { return false; }
  }
  async function verifyOneDriveToken() {
    var od = U.session.get('od');
    if (!od || !od.auth.signedIn() || U.session.changing) return;
    try {
      if (!await od.auth.token()) throw U.remoteTransport.fail('auth', 'OneDrive sign-in expired');
    } catch (e) { e.deviceStore = od.name; throw e; }
  }
  function pathFor(device) { return '/ultima-device-' + device + '.device'; }
  function pauseFor(account) { return pauseKey + '.' + encodeURIComponent(account); }
  function paused() {
    var od = scope(U.session.get('od'));
    return od ? localStorage.getItem(pauseFor(od)) : null;
  }
  function pausedMessage() { return 'This device is deactivated for sync. Its files and recordings stayed here.'; }
  function scopePause(c, former) {
    stable(c);
    var od = c.ids.find(function (entry) { return entry[0] === 'od'; })[1];
    localStorage.setItem(pauseFor(od), paused() || former || c.device);
    admitted = null;
  }
  function checkPause() { if (paused()) hold(pausedMessage()); }
  function cached(c) { return admitted && admitted.key === c.key && admitted.device === c.device && admitted; }
  function bind(c, present) {
    c.verified = present;
    c.lastOk = present && present.card.lastOk;
    admitted = c;
    return c;
  }
  async function restore(c) {
    stable(c);
    checkPause();
    if (restoring && restoring.scope === c.key && restoring.device === c.device) return restoring.result;
    var task = { scope: c.key, device: c.device };
    restoring = task;
    task.result = (async function () {
      if (!await enrolled(c)) return null;
      var prior = cached(c), present = await current(c, c.device, prior && prior.verified);
      if (!present) { await strictAbsent(c,c.device); scopePause(c); hold(pausedMessage()); }
      stable(c);
      checkPause();
      if(prior)prior.returningRestores=c.returningRestores;
      return bind(prior || c, present);
    })().catch(function (e) {
      admitted = null;
      throw e;
    }).finally(function () { if (restoring === task) restoring = null; });
    return task.result;
  }
  async function requireAdmission() {
    checkPause();
    var c = context();
    if (!c) hold('Connect and verify OneDrive before sending cloud changes.');
    c.device = localStorage.getItem(key);
    if (!/^[a-f0-9]{32}$/.test(c.device)) hold('This device must be registered before cloud changes can be sent.');
    c.path = pathFor(c.device);
    if(U.generationRuntime.usesGeneration()) {await U.generationRuntime.requireLegacy();stable(c);}
    if (await U.store.cloudFirstIntent()) hold('Finish the first OneDrive download before sending files.');
    var ready;
    try { ready = await restore(c); }
    catch (e) { checkPause(); hold('Could not verify this device on OneDrive. Cloud changes were held.'); }
    if (!ready) hold('This device must be registered before cloud changes can be sent.');
    permit();
    return ready;
  }
  // Bind an operation once, then verify its scope and card before every newly dispatched cloud write.
  function dispatchGuard() {
    checkPause();
    var frozen = context();
    if (!frozen) hold('Connect and verify OneDrive before sending cloud changes.');
    frozen.device = localStorage.getItem(key);
    if (!/^[a-f0-9]{32}$/.test(frozen.device)) hold('This device must be registered before cloud changes can be sent.');
    function assertScope() { checkPause(); stable(frozen); }
    async function check() { assertScope(); await requireAdmission(); assertScope(); permit(); }
    check.assertScope = assertScope;
    return check;
  }
  async function ensure() {
    var c = context();
    if (!c) {
      admitted = null;
      await verifyOneDriveToken();
      hold('Connect and verify OneDrive to register this device before syncing.');
    }
    if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
    c.device = localStorage.getItem(key);
    if (!navigator.locks || !navigator.locks.request) hold('This browser cannot safely register a device.');
    if (!/^[a-f0-9]{32}$/.test(c.device)) {
      c.device = crypto.randomUUID().replace(/-/g,'');
      localStorage.setItem(key,c.device);
    }
    stable(c); c.path = pathFor(c.device);
    await recoverCompletedPause(c);
    if (!paused()) {
      var restored=await restore(c);
      if (restored) { restored.firstDownloaded=false; return restored; }
    }
    var pending=await recoveryIntent(c);
    if (pending) return downloadFirst(c,pending,false);
    checkPause();
    admitted = null;
    if (await current(c)) hold('This OneDrive record is not linked to the current account setup. Nothing was moved.');
    return startCloudFirst(c,false);
  }
  function permit() {
    checkPause();
    if (!admitted) hold('This device must be registered before cloud changes can be sent.');
    stable(admitted);
  }
  async function mirror(c, prior, verified) {
    var db = U.session.get('dbx');
    if (!c.stores.includes(db)) return;
    var backupKey = receipt(c) + ".backup", known = await U.store.getMeta(backupKey);
    var meta = await db.api.meta(c.path), present = meta && await db.api.download(c.path, meta);
    stable(c);
    if (meta && (!present || present.rev !== meta.rev)) hold('Dropbox backup changed.');
    if (present && present.text === verified.text) {
      await U.store.setMeta(backupKey, { scope: c.key, rev: present.rev, text: present.text });
      return;
    }
    if (present && present.text !== prior.text && (!known || known.scope !== c.key || known.rev !== present.rev || known.text !== present.text)) hold('Unrecognized Dropbox device backup.');
    async function currentAuthority() {
      permit();
      var authoritative = await current(c, c.device, verified);
      if (!authoritative || authoritative.rev !== verified.rev) hold('The OneDrive device record changed.');
      stable(c); permit();
    }
    // Dropbox can retry a write after a failed response; every dispatch needs fresh OneDrive authority.
    var saved = await db.api.writeDevice(c.path, verified.text, meta && meta.rev, currentAuthority);
    var read = await db.api.download(c.path);
    await currentAuthority();
    if (!saved.rev || read.rev !== saved.rev || read.text !== verified.text) hold('Could not confirm Dropbox backup.');
    await U.store.setMeta(backupKey, { scope: c.key, rev: read.rev, text: read.text });
  }
  async function success(at) {
    try {
      permit();
      var c = admitted, previous = await current(c);
      if (!previous) { scopePause(c); hold(pausedMessage()); }
      // A preparatory or rollback build must not rewrite any v2 card or mirror stale evidence.
      if (previous.card.schema !== 1) { bind(c, previous); c.needsStamp = false; audioChanged = false; return; }
      var verified = previous;
      if (!previous.card.lastOk || at > previous.card.lastOk) verified = await update(c, Object.assign({}, previous.card, { lastOk: at }), previous, permit);
      bind(c, verified);
      c.needsStamp = false;
      audioChanged = false;
      try { await mirror(c, previous, verified); backup = ''; }
      catch (e) { backup = 'Dropbox device backup could not be verified. OneDrive is still the register.'; }
    } catch (e) {
      if (admitted) admitted.needsStamp = true;
      problem = 'Could not save the last sync time to OneDrive.';
    }
  }
  function withSyncLock(job) {
    if (!navigator.locks || !navigator.locks.request) hold('This browser cannot safely change device registration.');
    return navigator.locks.request('ultima.sync', job);
  }
  function withWorkspaceCapturePaused(job) {
    return navigator.locks.request('ultima.workspace.capture',{ifAvailable:true},function (lock) {
      if (!lock || U.record && U.record.isBusy()) hold('Finish recording in all tabs before starting this device again. Nothing was moved.');
      return job();
    });
  }
  function activeContext() {
    var c = context();
    if (!c) hold('Connect and verify OneDrive before changing device registration.');
    c.device = localStorage.getItem(key);
    if (!/^[a-f0-9]{32}$/.test(c.device)) hold('Check this device before changing its registration.');
    c.path = pathFor(c.device);
    stable(c);
    return c;
  }
  async function strictCard(c, id) {
    // A failed item or folder read is not evidence of a missing record.
    var od = U.session.get('od'), entries = await od.api.deviceEntries(), seen = new Map();
    stable(c);
    if (!Array.isArray(entries) || entries.some(function (e) {
      if (!file.test(e.path) || !e.rev || seen.has(e.path)) return true;
      seen.set(e.path,e.rev); return false;
    })) hold('Could not fully verify device records on OneDrive.');
    var found = await current(c, id), listed = seen.get(pathFor(id));
    if (!found && listed) hold('Could not verify whether the device record was removed.');
    stable(c);
    return found;
  }
  async function strictAbsent(c, former) {
    if (await strictCard(c,former)) hold('The earlier device record is still on OneDrive. Setup remains paused.');
  }
  async function currentBound(c) {
    var od = U.session.get('od'), bound = await U.store.getMeta('account.od');
    if (bound && U.guard.compareIdentity(bound, od.auth.identity()) !== 'ok') hold('Reconnect the OneDrive account used on this device.');
    stable(c);
  }
  function hasPreservedWork(snapshot) {
    return snapshot.files.length || snapshot.queue.length || snapshot.meta.some(function (r) {
      return /^(?:outline\.recovery\.|purge\.|cloudDelete\.|deviceDelete\.)/.test(r.k) || r.k === 'imported.audio' && r.v?.length ||
        r.k === 'backups' && r.v?.length || r.k === 'replace.recovery' && r.v;
    });
  }
  async function validateCloudInventory(c, inventory) {
    var od = U.session.get('od'), latestListing = await od.api.enrollmentList();
    var files = latestListing && latestListing.full && latestListing.entries;
    var seen = new Set();
    if (!Array.isArray(files) || files.length !== inventory.entries.size || files.some(function (e) {
      var p = e.path.toLowerCase(), old = inventory.entries.get(p);
      if (e.tag !== 'file' || !old || old.rev !== e.rev || seen.has(p)) return true;
      seen.add(p); return false;
    })) hold('OneDrive files changed during the first download. Upload is still paused.');
    stable(c);
  }
  function cloudRecords(inventory) {
    return inventory.keys.map(function (p) {
      var e=inventory.entries.get(p);
      return {key:p,path:e.path,content:inventory.data.get(p),revs:{od:e.rev},sv:{od:1},pulled:e.modified,dirty:false,deleted:false,v:1};
    });
  }
  function inventoryKey(records) { return records.map(function (r) { return [r.key,r.revs.od]; }); }
  // Stable only for retries of the same setup and exact local snapshot. The
  // separate store still compares every row before letting the workspace move.
  async function archiveID(intent, exactSnapshot) {
    var bytes=new TextEncoder().encode(intent.id+'\n'+exactSnapshot);
    var hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash).slice(0,16),function (n) { return n.toString(16).padStart(2,'0'); }).join('');
  }
  async function knownLegacyInstall(c,intent,inventory,work) {
    if (c.device!==intent.id || !await enrolled(c) || work.queue.length || work.files.length!==inventory.keys.length) return false;
    // Old logout deliberately removes the original fence. Only adopt a clean
    // legacy workspace that independently proves the same current OneDrive bytes.
    if (work.meta.some(function (r) {
      return /^(?:guard\.|purge\.|cloudDelete\.|deviceDelete\.|outline\.recovery\.|backup\.)/.test(r.k) && r.v != null ||
        r.k==='imported.audio' && r.v?.length || r.k==='backups' && r.v?.length || r.k==='replace.recovery' && r.v;
    }) || work.files.some(function (r) {
      return r.dirty || r.deleted || r.conflict || r.uploading || r.detached?.length || !r.revs?.od || r.sv?.od!==r.v ||
        inventory.entries.get(r.key)?.rev!==r.revs.od || inventory.data.get(r.key)!==r.content;
    })) return false;
    var card=await current(c);
    return card?.card.schema===1 && card.card.id===intent.id && card.card.label===intent.card.label;
  }
  async function prepareInstalled(c,intent,inventory,work,keepWork) {
    var od=U.session.get('od'), records=cloudRecords(inventory), owner=scope(od);
    var updated=Object.assign({},intent,{scope:c.key,inventory:inventoryKey(records)});
    var expected=JSON.stringify(work);
    var box=keepWork ? {id:await archiveID(intent,expected),at:Date.now()} : null;
    if (box) updated.preparedArchive=box.id;
    function guard() {
      stable(c);
      if (paused()!==intent.former || scope(od)!==owner || U.record && U.record.isBusy()) hold('Device activity changed. Nothing else moved.');
    }
    await withWorkspaceCapturePaused(async function () {
      U.store.rotateWorkspace();
      await U.store.prepareCloudFirst(updated,work,box,guard);
      // The archive is already durably separate and verified. Keep active data
      // unchanged if the cloud inventory or former membership changed during copying.
      await strictAbsent(c,intent.former);
      await validateCloudInventory(c,inventory);
      if (intent.reviewRoot && await od.api.reviewRoot()!==intent.reviewRoot) hold('The OneDrive folder changed. Nothing was moved. Check again.');
      if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy(intent.reviewRoot);
      guard();
      await U.store.installCloudFirst(updated,expected,records,od.auth.identity(),guard);
    });
    return updated;
  }
  async function downloadFirst(c,intent,reviewed,review) {
    var od=U.session.get('od');
    if (intent.owner!==scope(od) || c.device!==intent.former && c.device!==intent.id)
      hold('Return to the OneDrive account used to start this device. Upload is still paused.');
    stable(c);
    var previous=paused();
    if (previous && previous!==intent.former) hold('This device setup is linked to another registration. Nothing was changed.');
    if (!previous) scopePause(c,intent.former);
    function stillHere() {
      stable(c);
      if (paused()!==intent.former || U.record && U.record.isBusy()) hold('Device activity changed. Upload is still paused.');
    }
    async function oldIsAbsent() { stillHere(); await strictAbsent(c,intent.former); stillHere(); }
    await latest(c,'finish device setup');
    await currentBound(c);
    await oldIsAbsent();
    var inventory=await cloudFiles(od,c), work=await U.store.cloudStartSnapshot();
    await validateCloudInventory(c,inventory);
    if (review && (await od.api.reviewRoot()!==review.root ||
        JSON.stringify(work)!==JSON.stringify(review.original) || JSON.stringify(inventoryKey(cloudRecords(inventory)))!==JSON.stringify(review.revisions)))
      hold('Cloud or device files changed. Nothing was moved. Check again.');
    if (intent.reviewRoot && (await od.api.reviewRoot()!==intent.reviewRoot ||
        JSON.stringify(inventoryKey(cloudRecords(inventory)))!==JSON.stringify(intent.reviewRevisions)))
      hold('The OneDrive files changed. Nothing was moved. Check again.');
    var localIntent=await U.store.cloudFirstIntent(), known=localIntent?.id===intent.id && U.store.knownInstalled(work,localIntent);
    var installed=JSON.stringify(inventoryKey(cloudRecords(inventory)));
    function sameBytes(snapshot) {
      return snapshot.files.every(function (r) { return inventory.data.get(r.key)===r.content; });
    }
    if (known && installed===JSON.stringify(localIntent.inventory) && !sameBytes(work)) known=false;
    var legacy=!localIntent && !known && await knownLegacyInstall(c,intent,inventory,work);
    var keep=!known && !legacy && !!hasPreservedWork(work);
    if (keep && !reviewed) hold('Files changed during setup. In Devices, check and rejoin to keep them in the local Recycle Bin before continuing.');
    var planChanged=review && localIntent && JSON.stringify(returningIntent({root:localIntent.reviewRoot,revisions:localIntent.reviewRevisions,
      plan:localIntent.reviewDecisions,staged:localIntent.restorePlan}))!==JSON.stringify(returningIntent(review));
    if (!known || planChanged || localIntent.scope!==c.key || installed!==JSON.stringify(localIntent.inventory)) {
      intent=await prepareInstalled(c,intent,inventory,work,keep);
    } else intent=localIntent;
    stillHere();
    // The new ID cannot lead an older build into a half-downloaded workspace:
    // at this point the snapshot and a legacy-recognized tombstone are durable.
    if (c.device===intent.former) localStorage.setItem(key,intent.id);
    c.device=intent.id; c.path=pathFor(c.device);
    var present=await current(c);
    async function beforeDispatch() {
      await latest(c,'finish device setup');
      await oldIsAbsent();
      await validateCloudInventory(c,inventory);
      if (intent.reviewRoot && await od.api.reviewRoot()!==intent.reviewRoot) hold('The OneDrive folder changed. Upload is still paused.');
      var currentWork=await U.store.cloudStartSnapshot();
      if (!U.store.knownInstalled(currentWork,intent) || !sameBytes(currentWork)) hold('Local files changed during setup. Nothing was uploaded.');
      stillHere();
      return JSON.stringify(currentWork);
    }
    await beforeDispatch();
    if (present && (present.card.schema!==1 || present.card.id!==intent.id || present.card.label!==intent.card.label))
      hold('The pending OneDrive record differs. Upload is still paused.');
    if (!present) present=await update(c,intent.card,null,beforeDispatch);
    var readyBytes=await beforeDispatch();
    var verified=await current(c);
    if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy(intent.reviewRoot);
    if (!verified || verified.rev!==present.rev || verified.text!==present.text) hold('The new OneDrive record changed. Upload is still paused.');
    await withWorkspaceCapturePaused(function () {
      U.store.rotateWorkspace();
      return U.store.completeCloudFirst(intent,readyBytes,stillHere);
    });
    stillHere();
    localStorage.removeItem(pauseFor(scope(od)));
    var ready=bind(c,verified);
    ready.firstDownloaded=true;
    await U.store.finishCloudFirstJournal(intent).catch(function () { /* The durable active receipt wins over a leftover recovery pointer. */ });
    return ready;
  }
  async function recoverCompletedPause(c) {
    var former=paused();
    if (!former || former===c.device) return;
    var done=await U.store.getMeta('device.cloudFirstComplete.'+c.device);
    if (done?.scope!==c.key || done.former!==former || !await current(c)) return;
    await strictAbsent(c,former);
    stable(c);
    if (paused()===former) localStorage.removeItem(pauseFor(scope(U.session.get('od'))));
  }
  async function startCloudFirst(c,reviewed,review) {
    await latest(c,'start as a new device');
    await currentBound(c);
    await strictAbsent(c,c.device);
    var work=await U.store.cloudStartSnapshot();
    if (!reviewed && hasPreservedWork(work)) {
      scopePause(c);
      hold('This device needs first setup. In Devices, choose Check and rejoin to keep its old files in the local Recycle Bin.');
    }
    var former=c.device, fresh=crypto.randomUUID().replace(/-/g,''), od=U.session.get('od');
    var intent={former:former,id:fresh,owner:scope(od),at:Date.now(),card:{schema:1,id:fresh,label:label(),lastOk:null}};
    if (review) Object.assign(intent,returningIntent(review));
    scopePause(c,former);
    return downloadFirst(c,intent,reviewed,review);
  }
  async function recoveryIntent(c) {
    var installed=await U.store.cloudFirstIntent();
    if (installed) return installed;
    var saved=await U.store.cloudFirstJournal();
    if (!saved || c.device!==saved.id && c.device!==saved.former) return;
    var done=await U.store.getMeta('device.cloudFirstComplete.'+saved.id);
    if (done && done.former===saved.former && await enrolled(c)) {
      await U.store.finishCloudFirstJournal(saved).catch(function () {});
      return;
    }
    return saved;
  }
  async function checkNewDevice() {
    return withSyncLock(async function () {
      if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
      var c=activeContext(), pending=await recoveryIntent(c), former=pending?.former || paused() || c.device;
      await latest(c,'check this device');
      await currentBound(c);
      await strictAbsent(c,former);
      var work=await U.store.cloudStartSnapshot();
      var active=await U.store.cloudFirstIntent();
      var changed=!active || !U.store.knownInstalled(work,active);
      stable(c);
      return {files:work.files.length,recordings:work.queue.length,hasOld:changed && !!hasPreservedWork(work),pending:!!pending};
    });
  }
  // A pull-only preview uses the same strict OneDrive inventory as enrollment.
  // It does not install a workspace, save a decision, create a card or write to either provider.
  function returningNotes(work,inventory) {
    var records = new Map(work.files.map(function (r) { return [r.key, r]; }));
    var rows = [], options = [];
    function simple(n,path) {
      return n && /^[A-Za-z0-9_-]{12}$/.test(n.id) && path===U.tree.path?.(n.id) && n.fmt===U.tree.FMT &&
        !n.deleted && !n.dt && !n.parent && !n.img && !n.a && !n.ref && !n.url && !n.cloud && !n.t &&
        !n.fl?.length && !Object.keys(n._x || {}).length;
    }
    for (var file of work.files) {
      if (!/^\/nodes\//i.test(file.key)) continue;
      var parsed = U.tree.parse(file), note = parsed && parsed.node;
      var cloudBytes = inventory.data.get(file.key), entry = inventory.entries.get(file.key);
      var cloud = entry && U.tree.parse({ path:entry.path, content:cloudBytes }).node;
      var paths = note && [U.tags.tpath(note.id)].concat(Array.from(new Set([note.img,cloud?.img].filter(Boolean))).map(function (id) {return '/media/'+id+'.json';}));
      var matches = paths && paths.every(function (path) {
        var p = path.toLowerCase(), local = records.get(p), remote = inventory.data.get(p);
        return local ? !local.deleted && !local.conflict && !local.uploading && !local.detached?.length && remote === local.content : remote === undefined;
      });
      var unknown = !note || entry && !cloud || file.uploading || file.conflict || file.detached?.length || note.a;
      if (!unknown && matches && !note.deleted && !file.deleted && cloudBytes === file.content) continue;
      var state=unknown || note?.deleted || file.deleted || cloud?.deleted ? 'held' : entry ? 'different' : 'local';
      var detail=state==='different' && note.title===cloud.title ? (!matches ? 'Tags or attachments differ.' : 'Other note details differ.') : '';
      // An existing live OneDrive revision can be replaced conditionally after
      // explicit selection. A missing counterpart does not establish provenance.
      var restorable=state==='different' && matches && simple(note,file.path) && simple(cloud,entry.path) &&
        typeof file.content==='string' && file.content.length<=64000 && cloudBytes.length<=64000 &&
        JSON.stringify(Object.assign({},note,{title:''}))===JSON.stringify(Object.assign({},cloud,{title:''}));
      var canCopy=state==='local' && simple(note,file.path) && matches && typeof file.content==='string' && file.content.length<=64000 &&
        !work.files.some(function (r) {
          if (r.key===file.key || !/^\/nodes\//i.test(r.key)) return false;
          var other=U.tree.parse(r).node;
          return !other || other.parent===note.id || other.ref===note.id;
        });
      if (restorable) options.push({kind:'replace',key:file.key,path:file.path,baseRev:entry.rev,baseText:cloudBytes,text:file.content});
      if (canCopy) options.push({kind:'new',key:file.key,path:file.path,text:file.content});
      rows.push({key:file.key,title:note?.title || 'Untitled item',cloudTitle:cloud?.title || null,state:state,detail:detail,
        choices:restorable ? ['delete-local','restore'] : canCopy ? ['delete-local','restore-new'] : ['delete-local']});
    }
    return {rows:rows,options:options};
  }
  async function compareReturning(c, former) {
    if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
    var od = U.session.get('od');
    await latest(c, 'review this device');
    await currentBound(c);
    await strictAbsent(c, former);
    var root = await od.api.reviewRoot();
    stable(c);
    if (!root) hold('Could not verify the OneDrive folder. Sync is still paused.');
    var inventory = await cloudFiles(od, c), work = await U.store.cloudStartSnapshot();
    var result=returningNotes(work,inventory);
    await validateCloudInventory(c, inventory);
    var stillWork = await U.store.cloudStartSnapshot();
    await strictAbsent(c, former);
    if (await od.api.reviewRoot() !== root || JSON.stringify(work) !== JSON.stringify(stillWork))
      hold('Cloud or device files changed during review. Nothing was moved. Check again.');
    stable(c);
    return Object.assign(result,{files:work.files.length,recordings:work.queue.length,scope:c.key,root:root,
      revisions:inventoryKey(cloudRecords(inventory)),original:work});
  }
  async function compareGeneration(recover) {
    var selected=localStorage.getItem(U.workspaceChoice)!==null;
    if(selected&&!U.generationActivation?.enabled)hold('The returning workspace is held. No local data was moved.');
    var pausedSource=selected?await U.generationRuntime.pausedSource(recover):null;
    var origin=U.legacyStore, od=U.session.get('od'), work=pausedSource?.snapshot||await origin.cloudStartSnapshot();
    if(!pausedSource) {
      var binding=await origin.getMeta('account.od');
      if(binding&&U.guard.compareIdentity(binding,od.auth.identity())!=='ok')hold('Reconnect the original OneDrive account before checking this device.');
    }
    var result, cloud=await U.generationCloud.review(function (contents) {
      result=returningNotes(work,{data:new Map(contents.map(function (r) {return [r.key,r.content];})),entries:new Map(contents.map(function (r) {
        return [r.key,{path:r.path,rev:r.revs.od}];
      }))});
    });
    if((pausedSource?JSON.stringify(pausedSource)!==JSON.stringify(await U.generationRuntime.pausedSource(false))||pausedSource.coordinator.rev!==cloud.coordinator.rev:
      JSON.stringify(work)!==JSON.stringify(await origin.cloudStartSnapshot()))||U.session.get('od')!==od||od.auth.identity()?.id!==cloud.source.account)
      hold('Cloud or device files changed during review. Nothing was moved. Check again.');
    return Object.assign(result,{generation:cloud,files:work.files.length,recordings:work.queue.length,original:work,
      revisions:cloud.inventory.map(function (r) {return [r[0].toLowerCase(),r[1]];}),...(pausedSource?{pausedSource:Object.assign({},pausedSource,{snapshot:undefined})}:{})});
  }
  async function joinGeneration(review,validated) {
    var result=validated.result, cloud=result.generation, origin=U.legacyStore, work=result.original, expected=JSON.stringify(work);
    var restores=allocateNewCopies(result,validated.staged), deviceArchive=hasPreservedWork(work);
    if(result.pausedSource)return withWorkspaceCapturePaused(function () {
      return U.generationRuntime.startReturn(Object.assign({},result.pausedSource,{snapshot:work}),cloud,restores,function () {
        return returningReview?.id===review&&localStorage.getItem(U.workspaceChoice)===result.pausedSource.selection&&!U.record?.isBusy();
      });
    });
    // Stable across a repeated review of the same source and decisions.
    var intent={id:cloud.source.epoch,owner:cloud.source.account};
    var archive=deviceArchive?{id:await archiveID(intent,expected),at:Date.now()}:null;
    function guard() {
      if(localStorage.getItem(U.workspaceChoice)!==null||origin.archiveOwner()!==intent.owner||!origin.workspaceCurrent()||U.record?.isBusy())
        hold('Device activity changed. Nothing else moved.');
    }
    return withWorkspaceCapturePaused(async function () {
      async function sameLocal() {
        guard();if(!returningReview||returningReview.id!==review||JSON.stringify(await origin.cloudStartSnapshot())!==expected)
          hold('This device changed. The original files were kept. Check again.');
        guard();return true;
      }
      await sameLocal();
      if(archive)await origin.prepareCloudFirst(intent,work,archive,guard,cloud.source.epoch);
      await sameLocal();
      var joined=await U.generationRuntime.rejoin(cloud,{archive:archive?.id||null,restore:restores},sameLocal);
      localStorage.setItem(U.workspaceChoice,joined.selection);
      if(localStorage.getItem(U.workspaceChoice)!==joined.selection)hold('The new workspace was not selected. No note was uploaded.');
      return {reload:true};
    });
  }
  function returningIntent(review) {
    return {reviewRoot:review.root,reviewRevisions:review.revisions,reviewDecisions:review.plan,restorePlan:review.staged};
  }
  function reviewReturning() {
    return withSyncLock(async function () {
      returningReview = null;
      var generation=await U.generationRuntime.hasAuthority(), c=generation?null:activeContext(), former=c&&(paused() || c.device);
      var result=await (generation?compareGeneration(true):compareReturning(c,former)), id=crypto.randomUUID();
      returningReview={id:id,device:c?.device,former:former,result:result};
      return {id:id,rows:result.rows.map(function (r) {return Object.assign({},r,{choices:r.choices.slice()});}),files:result.files,recordings:result.recordings};
    });
  }
  // No selection grants upload authority. Unsupported local restores are kept
  // in the local archive; an absent OneDrive note does not prove local birth.
  async function validateReturning(c, id, choices, mode) {
      mode=mode || 'notes';
      var review=returningReview;
      if (!review || review.id!==id || (!review.result.generation&&(review.device!==c?.device||review.former!==(paused()||c?.device))) ||
          !['notes','cloud'].includes(mode) || !Array.isArray(choices) || (mode==='cloud' ? choices.length!==0 : choices.length!==review.result.rows.length))
        hold('Review the latest results and choose for each note. Nothing was moved.');
      var decisions=new Map();
      if (choices.some(function (r) {
        if (!Array.isArray(r) || r.length!==2 || decisions.has(r[0])) return true;
        decisions.set(r[0],r[1]); return false;
      }) || mode==='notes' && review.result.rows.some(function (r) {return !r.choices.includes(decisions.get(r.key));}))
        hold('A note choice could not be verified. Nothing was moved.');
      try {
        var fresh=await (review.result.generation?compareGeneration():compareReturning(c,review.former));
        if (JSON.stringify(fresh)!==JSON.stringify(review.result)) hold('Cloud or device files changed. Nothing was moved. Check again.');
      } catch (e) { returningReview=null; throw e; }
      var confirmed={id:id,mode:mode,files:review.result.files,recordings:review.result.recordings,
        choices:mode==='cloud'?[]:review.result.rows.map(function (r) {return {key:r.key,title:r.title,action:decisions.get(r.key)};})};
      return {result:review.result,plan:confirmed,staged:review.result.options.filter(function (r) {return decisions.get(r.key)===(r.kind==='new'?'restore-new':'restore');})};
  }
  function confirmReturning(id, choices, mode) {
    return withSyncLock(async function () { return (await validateReturning(returningReview?.result.generation?null:activeContext(),id,choices,mode)).plan; });
  }
  function allocateNewCopies(review, selections) {
    var names=new Set(review.revisions.map(function (r) {return r[0];}).concat(review.original.files.map(function (r) {return r.key;})));
    return selections.map(function (r) {
      if (r.kind!=='new') return r;
      var source=U.tree.parse({path:r.path,content:r.text}).node, path, id;
      if (!source || U.tree.path(source.id)!==r.path) hold('The source note could not be copied. Nothing was moved.');
      for (var i=0;i<8;i++) {
        id=U.tree.rid();path=U.tree.path(id);
        if (/^[A-Za-z0-9_-]{12}$/.test(id) && !names.has(path.toLowerCase())) break;
        path=null;
      }
      if (!path) hold('A fresh note could not be prepared. Nothing was moved.');
      names.add(path.toLowerCase());
      var data=U.tree.encode(Object.assign({},source,{id:id}));
      U.format.assertWritable(path,null,data);
      return {kind:'new',sourceKey:r.key,key:path.toLowerCase(),path:path,baseRev:null,baseText:null,text:data};
    });
  }
  function rejoinReturning(id, choices, mode) {
    return withSyncLock(async function () {
      var c=returningReview?.result.generation?null:activeContext();
      var validated=await validateReturning(c,id,choices,mode);
      if(validated.result.generation)return joinGeneration(id,validated);
      var pending=await recoveryIntent(c);
      var plan={mode:validated.plan.mode,notes:validated.plan.choices.map(function (r) {return [r.key,r.action];})};
      var exact=Object.assign({},validated.result,{plan:plan,staged:allocateNewCopies(validated.result,validated.staged)});
      var ready=pending ? await downloadFirst(c,Object.assign({},pending,returningIntent(exact)),true,exact) : await startCloudFirst(c,true,exact);
      returningReview=null;
      return ready;
    });
  }
  // Called only inside regular sync after admission. Rejoin records choices
  // locally; it never dispatches a restored note. A failed or moved target
  // remains pending instead of falling through to generic sync.
  async function applyReturningRestores() {
    var id=localStorage.getItem(key);
    if (!/^[a-f0-9]{32}$/.test(id)) return;
    var jobs=await U.store.listMeta('rejoin.restore.'+id+'.');
    if (!jobs.length) return;
    var c=await requireAdmission(), od=U.session.get('od');
    if (id!==c.device) hold('The restore belongs to another device registration. It was kept pending.');
    var problem;
    for (var item of jobs) {
      try { await applyReturningRestore(c,od,item); }
      catch (e) { problem=problem || e; }
    }
    if (problem) throw problem;
  }
  async function applyReturningRestore(c,od,item) {
    var fresh=item.kind==='new';
    function stableLocal() { stable(c); permit(); }
    async function check() {
      stableLocal();
      if (item.device!==c.device || item.scope!==c.key || !item.root || await od.api.reviewRoot()!==item.root ||
          !/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(item.path) || item.key!==item.path.toLowerCase() ||
          item.pendingKey!=='rejoin.restore.'+c.device+'.'+item.key ||
          (fresh ? item.baseRev!==null || item.baseText!==null || item.sourceKey===item.key || !/^\/nodes\/[a-z0-9_-]{12}\.json$/.test(item.sourceKey) : typeof item.baseRev!=='string' || !item.baseRev) ||
          JSON.stringify(await U.store.getMeta(item.pendingKey))!==JSON.stringify(item)) hold('The selected restore could not be verified. It was kept.');
      var local=await U.store.get(item.path);
      if (fresh ? !!local : local?.path!==item.path || local.deleted || local.dirty || local.uploading || local.conflict || local.detached?.length ||
          local.content!==item.baseText || local.revs?.od!==item.baseRev) hold('The device copy changed. The restore was kept pending.');
      U.format.assertWritable(item.path,item.baseText,item.text);
      stableLocal();
    }
    async function remote() {
      var meta=await od.api.meta(item.path,item.root);
      if (!meta && fresh) return null;
      if (!meta?.rev) hold('The OneDrive note is missing. The restore was kept pending.');
      return od.api.download(item.path,meta,item.root);
    }
    await check();
    var live=await remote(), accepted;
    if (fresh && live && !item.attempted) hold('The new OneDrive path is no longer free. The restore was kept pending.');
    if (live?.text!==item.text) {
      if (fresh ? live!==null : live?.rev!==item.baseRev || live.text!==item.baseText) hold('The OneDrive note changed. The restore was kept pending.');
      if (fresh && !item.attempted) {
        item=await U.store.markReturningRestoreAttempt(item,stableLocal);
        await check();
      }
      accepted=await od.api.upload(item.path,item.text,item.baseRev,async function () {
        await check();
        var now=await remote();
        if (fresh ? now!==null : now?.rev!==item.baseRev || now.text!==item.baseText) hold('The OneDrive note changed. The restore was kept pending.');
        await check();
      },item.root);
      live=await remote();
    }
    await check();
    if (!live?.rev || live.text!==item.text || accepted && accepted.rev!==live.rev) hold('OneDrive did not confirm the restore. It was kept pending.');
    await U.store.completeReturningRestore(item,live,stableLocal);
  }
  function recoverGenerationReturn() {
    return withSyncLock(function () {return withWorkspaceCapturePaused(U.generationRuntime.finishReturn);});
  }
  function deactivateGeneration(review) {
    return withSyncLock(function () {return withWorkspaceCapturePaused(function () {return U.generationRuntime.deactivate(review);});});
  }
  function deactivate(id, rev) {
    if (!/^[a-f0-9]{32}$/.test(id) || typeof rev !== 'string' || !rev) hold('The selected device was not verified. Refresh and try again.');
    return withSyncLock(async function () {
      if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
      var c = activeContext(), own = id === c.device, od = U.session.get('od'), db = U.session.get('dbx');
      if (U.record && U.record.isBusy()) hold('Stop the recording and wait for it to save before changing device registration.');
      if (!await enrolled(c)) hold('Register this device before changing device registration.');
      if (!own || !paused()) await requireAdmission();
      else if (paused() !== id) hold(pausedMessage());
      var target = await current(c, id);
      if (!target || target.rev !== rev) hold('The device record changed. Check the list and try again.');
      var path = pathFor(id);
      await latest(c, 'deactivate a device');
      var verifyActor = own ? function () { stable(c); } : dispatchGuard();
      if (own) scopePause(c);
      // Keep the local pause if the answer is uncertain. Rejoin requires a verified absent record.
      await od.api.removeDevice(path, target.rev, verifyActor);
      if (await strictCard(c,id)) hold('OneDrive did not confirm deactivation. Review the device list.');
      var backupUncertain = false, backupRemoved = false;
      if (c.stores.includes(db)) {
        try {
          var meta = await db.api.meta(path), replica = meta && await db.api.download(path, meta);
          stable(c);
          if (meta && (!replica || !meta.rev || replica.rev !== meta.rev || replica.text !== target.text)) hold('Dropbox has a different record.');
          if (replica) {
            await db.api.removeDevice(path, replica.rev, async function () {
              await verifyActor();
              if (await strictCard(c,id)) hold('The OneDrive device record returned. Dropbox was kept.');
              stable(c);
            });
            if (await db.api.meta(path)) hold('Dropbox did not confirm removal.');
            backupRemoved = true;
          }
          stable(c);
        } catch (e) { backupUncertain = true; }
      }
      // The providers do not commit together. An uncached authoritative read after backup handling is mandatory.
      var finalCard;
      try { finalCard = await strictCard(c,id); }
      catch (e) { hold('Could not confirm deactivation on OneDrive. The Dropbox backup may have changed.'); }
      var returned = 'The OneDrive device record returned. It is still active.' + (backupRemoved ? ' Its Dropbox backup was removed.' : '');
      if (finalCard) hold(returned);
      return { id: id, returned: returned,
        verifyScope: function () { try { stable(c); return true; } catch (e) { return false; } },
        message: backupUncertain ? 'Device deactivated on OneDrive. Its Dropbox backup could not be safely removed.' :
          'Device deactivated. Local files and recordings were kept.' };

    });
  }
  function rejoin() {
    return withSyncLock(async function () {
      if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
      var c = activeContext(), pending = await recoveryIntent(c);
      if (pending) return downloadFirst(c,pending,true);
      await recoverCompletedPause(c);
      if (!paused() && await restore(c)) return;
      return startCloudFirst(c,true);
    });
  }
  async function inspectMembership() {
    if (paused() || !context()) return;
    try {
      await withSyncLock(async function () {
        if (paused() || !context()) return;
        if(U.generationRuntime.usesGeneration())await U.generationRuntime.requireLegacy();
        if (!/^[a-f0-9]{32}$/.test(localStorage.getItem(key))) {
          if (!hasPreservedWork(await U.store.cloudStartSnapshot()) || !context()) return;
          localStorage.setItem(key,crypto.randomUUID().replace(/-/g,''));
        }
        var c=activeContext(), found=await strictCard(c,c.device);
        reviewNeeded=false;
        if (!found) scopePause(c);
      });
    } catch (e) { reviewNeeded=true; /* Unavailable is not absent. Recheck without writing. */ }
  }
  U.devices = { list: list, ensure: ensure, requireAdmission: requireAdmission, permit: permit, dispatchGuard: dispatchGuard, success: success,
    applyReturningRestores: applyReturningRestores, deactivate: deactivate, deactivateGeneration:deactivateGeneration,recoverGenerationReturn:recoverGenerationReturn, rejoin: rejoin, checkNewDevice: checkNewDevice, reviewReturning: reviewReturning, confirmReturning: confirmReturning, rejoinReturning: rejoinReturning, inspectMembership: inspectMembership, needsReview: function () { return reviewNeeded; }, paused: function () { return !!paused(); },
    pauseMatchesCard: function () { return paused() === localStorage.getItem(key); },
    note: function () { return [problem, backup].filter(Boolean).join(' '); },
    markAudio: function () { audioChanged = true; },
    audioChanged: function () { return audioChanged; },
    resetNote: function () { problem = ''; },
    reset: function () { admitted = null; returningReview = null; reviewNeeded = false; problem = ''; backup = ''; audioChanged = false; }
  };
})();
