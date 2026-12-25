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
        cards.push({ id: card.id, label: card.label, lastOk: card.lastOk, rev: found.rev, thisDevice: card.id === localStorage.getItem(key) });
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
  function same(a, b) { return a.length === b.length && a.every(function (k, i) { return k === b[i]; }); }
  async function clean(c, local) {
    var files = local.files;
    var discrepancy = 'This device has changes or older copies that need review. Files and recordings stayed on this device.';
    if (local.pending || files.some(function (f) { return f.deleted || f.dirty || f.conflict || f.uploading || (f.detached && f.detached.length); })) hold(discrepancy);
    var paths = files.map(function (f) { return f.key; }).sort(), prior, readings = [];
    for (var r of c.stores) {
      var bound = await U.store.getMeta('account.' + r.id);
      if (bound && U.guard.compareIdentity(bound, r.auth.identity()) !== 'ok') hold('The signed-in account needs review before this device can register.');
      var checked = await cloudFiles(r, c);
      if (paths.length && (!same(paths, checked.keys) || files.some(function (f) { return checked.data.get(f.key) !== f.content; }))) hold(discrepancy);
      if (prior && (!same(prior.keys, checked.keys) || checked.keys.some(function (k) { return checked.data.get(k) !== prior.data.get(k); }))) hold('Cloud stores have different copies. This device was not registered.');
      prior = checked;
      readings.push({ remote: r, checked: checked });
    }
    for (var item of readings) {
      var checked = item.checked;
      // Recheck the full listing to catch a revision change or a file added during the reads.
      var after = await item.remote.api.enrollmentList(), appended = after.full && after.entries.filter(function (e) { return e.tag === 'file'; });
      var seen = new Set();
      if (!appended || appended.length !== checked.keys.length || appended.some(function (e) {
        var k = e.path.toLowerCase(), original = checked.entries.get(k), duplicate = seen.has(k);
        seen.add(k);
        return duplicate || !original || original.rev !== e.rev;
      })) hold('Cloud files changed during the check. Try again.');
    }
    stable(c);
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
  function scopePause(c) {
    stable(c);
    var od = c.ids.find(function (entry) { return entry[0] === 'od'; })[1];
    localStorage.setItem(pauseFor(od), paused() || c.device);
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
      if (await U.store.getMeta(receipt(c)) !== c.key) return null;
      var prior = cached(c), present = await current(c, c.device, prior && prior.verified);
      if (!present) { scopePause(c); hold(pausedMessage()); }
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
  async function ensure(rejoining) {
    if (rejoining !== true) checkPause();
    var c = context();
    if (!c) {
      admitted = null;
      await verifyOneDriveToken();
      hold('Connect and verify OneDrive to register this device before syncing.');
    }
    c.device = localStorage.getItem(key);
    if (!navigator.locks || !navigator.locks.request) hold('This browser cannot safely register a device.');
    if (!/^[a-f0-9]{32}$/.test(c.device)) {
      c.device = crypto.randomUUID().replace(/-/g, '');
      localStorage.setItem(key, c.device);
    }
    stable(c);
    c.path = pathFor(c.device);
    var priorPause = paused(), oldReceipt = await U.store.getMeta(receipt(c));
    function registrationStable() { if (paused() !== priorPause || rejoining !== true && paused()) hold(pausedMessage()); }
    async function confirmRegistration() {
      registrationStable();
      if (rejoining === true) {
        var former;
        try { former = await current(c, priorPause); }
        catch (e) { hold('Could not verify the old OneDrive device record. Sync is still paused. Review the device list.'); }
        if (former) hold('The old OneDrive device record returned. Sync is still paused. Review the device list.');
      }
      registrationStable(); stable(c);
    }
    var restored = rejoining === true ? null : await restore(c), present;
    if (restored) return restored;
    admitted = null;
    if (oldReceipt && rejoining !== true) {
      if (!await current(c)) {
        if (oldReceipt !== c.key) hold('This device was registered with a different cloud account setup. Reconnect it before syncing.');
        scopePause(c); hold(pausedMessage());
      }
    }
    await latest(c);
    var local = await U.store.enrollmentSnapshot();
    await clean(c, local);
    var captured = JSON.stringify(local);
    function sameLocal(latestLocal) { if (JSON.stringify(latestLocal) !== captured) hold('Device files changed during registration. Try again.'); }
    present = await current(c);
    await latest(c);
    sameLocal(await U.store.enrollmentSnapshot());
    await confirmRegistration();
    if (!present) present = await update(c, { schema: 1, id: c.device, label: label(), lastOk: null }, null, confirmRegistration);
    sameLocal(await U.store.enrollmentSnapshot());
    await confirmRegistration();
    await U.store.setMeta(receipt(c), c.key);
    await confirmRegistration();
    if (rejoining === true) localStorage.removeItem(pauseFor(c.ids.find(function (entry) { return entry[0] === 'od'; })[1]));
    return bind(c, present);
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
  function activeContext() {
    var c = context();
    if (!c) hold('Connect and verify OneDrive before changing device registration.');
    c.device = localStorage.getItem(key);
    if (!/^[a-f0-9]{32}$/.test(c.device)) hold('Register this device before changing device registration.');
    c.path = pathFor(c.device);
    stable(c);
    return c;
  }
  function deactivate(id, rev) {
    if (!/^[a-f0-9]{32}$/.test(id) || typeof rev !== 'string' || !rev) hold('The selected device was not verified. Refresh and try again.');
    return withSyncLock(async function () {
      var c = activeContext(), own = id === c.device, od = U.session.get('od'), db = U.session.get('dbx');
      if (U.record && U.record.isBusy()) hold('Stop the recording and wait for it to save before changing device registration.');
      if (await U.store.getMeta(receipt(c)) !== c.key) hold('Register this device before changing device registration.');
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
      if (await current(c, id)) hold('OneDrive did not confirm deactivation. Review the device list.');
      var backupUncertain = false, backupRemoved = false;
      if (c.stores.includes(db)) {
        try {
          var meta = await db.api.meta(path), replica = meta && await db.api.download(path, meta);
          stable(c);
          if (meta && (!replica || !meta.rev || replica.rev !== meta.rev || replica.text !== target.text)) hold('Dropbox has a different record.');
          if (replica) {
            await db.api.removeDevice(path, replica.rev, async function () {
              await verifyActor();
              if (await current(c, id)) hold('The OneDrive device record returned. Dropbox was kept.');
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
      try { finalCard = await current(c, id); }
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
      var old = paused(), c = activeContext();
      if (!/^[a-f0-9]{32}$/.test(old)) hold('This device is not waiting to rejoin.');
      if (await current(c, old)) hold('The old device record is still on OneDrive. Check the list before rejoining.');
      if (U.record && U.record.isBusy()) hold('Wait for the recording to finish saving before rejoining.');
      stable(c);
      if (paused() !== old) hold('Device registration changed. Try again.');
      if (c.device === old) localStorage.setItem(key, crypto.randomUUID().replace(/-/g, ''));
      return ensure(true);
    });
  }
  U.devices = { list: list, ensure: function () { return ensure(false); }, requireAdmission: requireAdmission, permit: permit, dispatchGuard: dispatchGuard, success: success,
    deactivate: deactivate, rejoin: rejoin, paused: function () { return !!paused(); },
    note: function () { return [problem, backup].filter(Boolean).join(' '); },
    markAudio: function () { audioChanged = true; },
    audioChanged: function () { return audioChanged; },
    resetNote: function () { problem = ''; },
    reset: function () { admitted = null; problem = ''; backup = ''; audioChanged = false; }
  };
})();
