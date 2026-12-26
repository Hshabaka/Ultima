/* OneDrive is the device register. Dropbox holds an optional, verified copy. */
(function () {
  'use strict';
  var U = window.Ultima, key = 'ultima.device-card', pauseKey = 'ultima.device-paused';
  var file = /^\/ultima-device-([a-f0-9]{32})\.device$/;
  var loaded = document.currentScript.dataset.deviceRelease;
  var admitted = null, restoring, problem = '', backup = '', audioChanged = false;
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
    if (stored === c.key) return true;
    try {
      var previous = JSON.parse(stored), oldOD = previous?.find(function (r) { return r[0] === 'od'; });
      return !!oldOD && oldOD[1] === scope(U.session.get('od'));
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
      guard();
      await U.store.installCloudFirst(updated,expected,records,od.auth.identity(),guard);
    });
    return updated;
  }
  async function downloadFirst(c,intent,reviewed) {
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
    var localIntent=await U.store.cloudFirstIntent(), known=localIntent?.id===intent.id && U.store.knownInstalled(work,localIntent);
    var installed=JSON.stringify(inventoryKey(cloudRecords(inventory)));
    function sameBytes(snapshot) {
      return snapshot.files.every(function (r) { return inventory.data.get(r.key)===r.content; });
    }
    if (known && installed===JSON.stringify(localIntent.inventory) && !sameBytes(work)) known=false;
    var legacy=!localIntent && !known && await knownLegacyInstall(c,intent,inventory,work);
    var keep=!known && !legacy && !!hasPreservedWork(work);
    if (keep && !reviewed) hold('Files changed during setup. In Devices, check and rejoin to keep them in the local Recycle Bin before continuing.');
    if (!known || localIntent.scope!==c.key || installed!==JSON.stringify(localIntent.inventory)) {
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
  async function startCloudFirst(c,reviewed) {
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
    scopePause(c,former);
    return downloadFirst(c,intent,reviewed);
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
  function deactivate(id, rev) {
    if (!/^[a-f0-9]{32}$/.test(id) || typeof rev !== 'string' || !rev) hold('The selected device was not verified. Refresh and try again.');
    return withSyncLock(async function () {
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
      var c = activeContext();
      await strictAbsent(c,c.device);
      scopePause(c);
    } catch (e) { /* Unavailable is not absent. */ }
  }
  U.devices = { list: list, ensure: ensure, requireAdmission: requireAdmission, permit: permit, dispatchGuard: dispatchGuard, success: success,
    deactivate: deactivate, rejoin: rejoin, checkNewDevice: checkNewDevice, inspectMembership: inspectMembership, paused: function () { return !!paused(); },
    pauseMatchesCard: function () { return paused() === localStorage.getItem(key); },
    note: function () { return [problem, backup].filter(Boolean).join(' '); },
    markAudio: function () { audioChanged = true; },
    audioChanged: function () { return audioChanged; },
    resetNote: function () { problem = ''; },
    reset: function () { admitted = null; problem = ''; backup = ''; audioChanged = false; }
  };
})();
