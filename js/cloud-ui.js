/* Cloud attachment pickers, device downloads and small synced references. No public links are created. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el, CACHE = 'ult-device-cloudfiles-v1', SAVED = '/cloud-links/', epoch = 0, tail = Promise.resolve();
  var names = { od: 'OneDrive', dbx: 'Dropbox' };
  var icons = {
    od: '<path fill="#0364b8" d="M8 7a5.4 5.4 0 0 1 10.3 1.3l-5.2 6L8 7Z"/><path fill="#0078d4" d="M5.1 9.4a4.1 4.1 0 0 1 4.8-2.7l5.9 5 4-1.4A4.6 4.6 0 0 1 19.5 19H6z"/><path fill="#28a8ea" d="M4.8 8.9c2.3 0 4 1.1 5.3 2l4.2 3.2L7 19H5a5 5 0 1 1-.2-10.1Z"/><path fill="#50c9f5" d="M9.9 13.9 16.6 9a4.9 4.9 0 1 1 2.7 10H5z"/>',
    dbx: '<path class="cl-dbmark" fill="#0061ff" d="m6 3 6 3.8L6 10.6 0 6.8zm12 0 6 3.8-6 3.8-6-3.8zM6 10.6l6 3.8-6 3.8-6-3.8zm12 0 6 3.8-6 3.8-6-3.8zm-6 5 6 3.8-6 3.8-6-3.8z"/>',
    dl: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
    edit: '<path d="M4 16.5V20h3.5L18.6 8.9l-3.5-3.5L4 16.5z"/><path d="m13.8 6.7 3.5 3.5"/>',
    cloud: '<path d="M6.6 19a4.4 4.4 0 0 1-.9-8.7 6 6 0 0 1 11.6-1.5A3.8 3.8 0 0 1 17.8 19z"/>',
    pc: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M9 20.5h6m-3-4v4"/>'
  };
  function branded(name) {
    var w = el('span'), mark = name === 'od' || name === 'dbx';
    w.innerHTML = '<svg class="ic cl-icon' + (mark ? ' cl-mark' : '') + '" viewBox="0 0 24 24" fill="none"' + (mark ? '' : ' stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"') + ' aria-hidden="true">' + (icons[name] || '') + '</svg>';
    return w.firstElementChild;
  }
  function valid(item) {
    if (!item || (item.provider !== 'od' && item.provider !== 'dbx') || typeof item.id !== 'string' || !item.id || item.id.length > 256 || typeof item.rev !== 'string' || !item.rev || typeof item.name !== 'string' || !item.name || !Number.isSafeInteger(item.size) || item.size < 0) return null;
    return { provider: item.provider, id: item.id, name: item.name, rev: item.rev, size: item.size };
  }
  function button(label, cls) { var b = el('button', label || null, cls); b.type = 'button'; return b; }
  function ibtn(label, icon) {
    var b = button('', 'cl-ibtn'); b.title = label; b.setAttribute('aria-label', label); b.appendChild(icons[icon] ? branded(icon) : U.fields.svg(icon, 'ic cl-icon')); return b;
  }
  function fileName(label, name) {
    label.dir = 'auto';
    var ext = /\.[A-Za-z0-9]{1,12}$/.exec(name);
    if (!ext || !ext.index) { label.textContent = name; return; }
    var suffix = el('bdi', ext[0]); suffix.dir = 'ltr';
    var base = name.slice(0, ext.index), tail = /(\([A-Za-z][A-Za-z0-9 _+-]*\)|[A-Za-z0-9][A-Za-z0-9_+-]*)$/.exec(base);
    if (tail && /[\u0590-\u08ff]/.test(base.slice(0, tail.index))) {
      /* Keep a final Latin word and the extension together inside an RTL filename. */
      var latin = el('span', tail[0]); latin.dir = 'ltr';
      latin.appendChild(suffix); label.textContent = base.slice(0, tail.index); label.appendChild(latin);
    } else { label.textContent = base; label.appendChild(suffix); }
  }
  function words(label, sub) { var w = el('span', null, 'cl-words'), title = el('span', label, 'cl-label'); title.dir = 'auto'; w.appendChild(title); if (sub) w.appendChild(el('span', sub, 'cl-detail')); return w; }
  function option(label, sub, icon, fn, danger) {
    var b = button('', 'cl-action' + (danger ? ' cl-danger' : ''));
    b.appendChild(icons[icon] ? branded(icon) : U.fields.svg(icon, 'ic cl-icon'));
    b.appendChild(words(label, sub)); b.onclick = fn; return b;
  }
  function heading(title, provider, body, close, extra, cls) {
    U.modal.open(title, body, { cls: 'cloud-panel' + (cls ? ' ' + cls : ''), onClose: close });
    var top = document.querySelector('#sets .top');
    if (!top) return;
    if (provider) { var h = top.querySelector('h2'); if (h) h.prepend(branded(provider)); }
    if (extra) top.insertBefore(extra, top.lastElementChild);   /* sits beside the close X */
  }
  function reason(e, fallback) { return e && (e.kind || e.name === 'QuotaExceededError') ? (e.name === 'QuotaExceededError' ? 'Not enough space on this device.' : e.message) : fallback; }
  function warn(title, message) { return U.modal.ask(title, message, [{ label: 'OK', value: true, primary: true }], false); }
  function busy(b, task, title, fallback) {
    b.disabled = true;
    return Promise.resolve().then(task).catch(function (e) { return warn(title, reason(e, fallback)); }).finally(function () { b.disabled = false; });
  }
  function same(a, b) { return a && b && a.id === b.id && a.provider === b.provider; }
  function idPart(s) { return Array.from(new TextEncoder().encode(s)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
  async function linkPath(item) {
    var hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(item.id)));
    return SAVED + item.provider + '-' + Array.from(hash).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('') + '.json';
  }
  /* A saved link, /cloud-links/<provider>-<sha256 of item id>.json: { v, item, place }.
     Merged into any existing record so unknown keys survive; a newer-format record
     is refused by the data API instead of being rewritten older. */
  function savedLinkText(text, item, place) {
    var cur = null;
    try { cur = JSON.parse(text); } catch (e) { /* a corrupt saved link is a cache: replace it */ }
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) cur = {};
    cur.item = item;
    cur.place = String(place || 'Home').slice(0, 280);
    return U.format.encode(cur);
  }
  async function remember(item, place) {
    await U.data.change(await linkPath(item), function (text) { return savedLinkText(text, item, place); });
  }
  async function forgetReviewed(row, check) {
    if (row.path !== await linkPath(row.item)) return false;
    var removed = false;
    await U.data.change(row.path, function (text, record) {
      check();
      if (!record || record.v !== row.version || text !== row.text || record.conflict && Object.keys(record.conflict).length) return;
      removed = true;
      return null;
    });
    return removed;
  }
  async function saved(provider) {
    var records = await U.data.list(SAVED + provider + '-'), rows = [];
    records.forEach(function (r) {
      try {
        var j = JSON.parse(r.content), v = valid(j.item);
        if (v && v.provider === provider) rows.push({ item: v, place: String(j.place || 'Home'), path: r.path, version: r.v, text: r.content });
      } catch (e) { /* invalid record */ }
    });
    return rows;
  }
  function account(provider) {
    var r = U.session.get(provider), a = r && r.auth.signedIn() && r.auth.account();
    return a && typeof a.email === 'string' && a.email ? a.email.trim().toLowerCase() : '';
  }
  function cacheKey(item, email) { return new URL('./__device-files/' + item.provider + '/' + idPart(email) + '/' + idPart(item.id), location.href).href; }
  /* Device-copy header: the item plus `verified: 1` when these exact bytes
     were stored straight from a provider download by this version of the
     app. Copies stored before that marker existed have no marker. Some of
     those were mis-tagged by the old rename code: old bytes relabelled with
     the new cloud version. That is only partly detectable after the fact:
       - a size mismatch (header size, actual bytes and the link's size do
         not all agree) PROVES the label cannot be trusted;
       - same size and same version with no marker is UNVERIFIABLE: a
         mis-tagged copy and a correctly downloaded older copy look
         identical, and no hash of the true version was ever stored.
     Hossam's decision (B14 rework#4): opening a file never downloads from
     the provider, replaces the device copy, or moves an old copy. Old
     copies stay in place with the same bytes. Only a copy that can be
     DISTINGUISHED as uncertain-version is marked: its recorded size
     disagrees with the bytes held, or it claims the link's version at a
     different size. An unmarked copy whose size agrees cannot be told
     apart from a correct older download, so it is not marked. Comparing
     with the cloud is an optional user step, never a side effect of
     opening; offline, a distinguishably uncertain copy opens as held with
     a notice that its version is uncertain, never claimed as current.
     Nothing is deleted on suspicion alone.
     B14 rework#5 (Hossam's decision): that optional comparison is
     READ-ONLY. Pressing it is not consent to replace anything: when any
     copy of the file is already on this device -- the main copy, a
     preserved copy, or an entry at the main key that cannot be
     identified -- the cloud bytes are fetched only to report whether
     they are the same, different, or of uncertain version. No local
     copy is overwritten, moved, replaced or deleted, and no new copy is
     stored. Replacing an existing copy is out of scope entirely. The
     only storing path left is a genuine first download: no copy of the
     file on this device at all and the main key empty, rechecked after
     the fetch so a copy that appeared meanwhile is compared, never
     overwritten.
     B14 rework#6: that read-only intent is PINNED AT CLICK TIME. A
     request that starts as a comparison (a copy held when pressed, or
     the button already shown as compare) never writes -- not even if
     the held copy disappears while the cloud fetch is in flight and
     the main key is empty by the time the bytes arrive. It reports
     honestly that the copy vanished and nothing was stored; storing
     then takes a fresh, explicit Download press. Only a request that
     starts with no copy held at all may store, and only if the main
     key is still empty after the fetch. */
  function headerRecord(r) {
    try {
      var j = JSON.parse(decodeURIComponent(r.headers.get('X-Ultima-File'))), item = valid(j);
      return item ? { item: item, verified: !!(j && j.verified === 1) } : null;
    } catch (e) { return null; }
  }
  function encodeHeader(item, verified) {
    var j = { provider: item.provider, id: item.id, name: item.name, rev: item.rev, size: item.size };
    if (verified) j.verified = 1;
    return encodeURIComponent(JSON.stringify(j));
  }
  async function hashBlob(blob) {
    var digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    return Array.from(digest).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  /* Every copy of this file held for this account, plus whether the main
     key is occupied by anything at all (even an entry whose header cannot
     be read or names a different file: those bytes exist and must not be
     overwritten either). Read-only: this never puts or deletes. */
  async function deviceCopies(c, item, who) {
    var prefix = '/__device-files/' + item.provider + '/' + idPart(who) + '/', mainKey = cacheKey(item, who);
    var keys = await c.keys(), copies = [], mainOccupied = false;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].url === mainKey) mainOccupied = true;
      if (new URL(keys[i].url).pathname.indexOf(prefix) === -1) continue;
      var r = await c.match(keys[i]), rec = r && headerRecord(r);
      if (!rec || !same(rec.item, item)) continue;
      copies.push({ key: keys[i].url, item: rec.item, verified: rec.verified, response: r });   /* bytes read lazily: only compare needs them all */
    }
    copies.sort(function (a, b) { return (a.key === mainKey ? 0 : 1) - (b.key === mainKey ? 0 : 1) || a.key.localeCompare(b.key); });
    return { copies: copies, mainOccupied: mainOccupied, mainKey: mainKey };
  }
  /* Read-only comparison of the copies already held against freshly fetched
     cloud bytes. Reports, per copy, same bytes / different bytes / version
     uncertain (the stored label cannot be trusted, or identity of the
     bytes could not be proven). Touches nothing on this device. */
  async function compareCopies(held, cloud) {
    var lines = [], outcomes = [], cloudHash = null;
    for (var i = 0; i < held.copies.length; i++) {
      var copy = held.copies[i], outcome;
      copy.blob = await copy.response.blob();
      if (copy.blob.size !== cloud.blob.size) outcome = 'different';
      else {
        try {
          if (cloudHash === null) cloudHash = await hashBlob(cloud.blob);
          outcome = (await hashBlob(copy.blob)) === cloudHash ? 'same' : 'different';
        } catch (e) { outcome = 'uncertain'; }
      }
      /* Only a copy distinguishable as uncertain-version is called that:
         its recorded size disagrees with the bytes held, or it claims the
         cloud version at a different size. A merely unmarked copy whose
         size agrees is not branded uncertain. */
      var labelUncertain = copy.item.size !== copy.blob.size || (copy.item.rev === cloud.item.rev && copy.blob.size !== cloud.item.size);
      outcomes.push(outcome);
      lines.push(copy.item.name + ', version ' + copy.item.rev + ', ' + copy.blob.size + ' bytes: ' +
        (outcome === 'same' ? 'identical bytes to the cloud version' :
         outcome === 'different' ? 'different bytes from the cloud version' :
         'could not be proven the same as the cloud version, so its version is uncertain') +
        (labelUncertain && outcome !== 'uncertain' ? '; its stored label does not match the bytes held, so its version label is uncertain' : '') + '.');
    }
    if (!held.copies.length) {
      outcomes.push('uncertain');
      lines.push('An entry already occupies the main copy slot on this device but cannot be identified as this file, so its version is uncertain.');
    }
    var outcome = outcomes.indexOf('different') !== -1 ? 'different' : outcomes.indexOf('uncertain') !== -1 ? 'uncertain' : 'same';
    return {
      mode: 'compared', outcome: outcome,
      message: 'Compared with the cloud version (' + cloud.item.name + ', version ' + cloud.item.rev + ', ' + cloud.blob.size + ' bytes), read-only. ' +
        lines.join(' ') +
        ' Nothing on this device was overwritten, moved, replaced or deleted, and the cloud copy was not stored. ' +
        'Comparing is not a replacement: replacing an existing copy is not done here.'
    };
  }
  /* A preserved differing copy is listed with its exact device key. The key
     is honoured only inside this account's own download area. */
  function exactKey(item, who) {
    if (!item || typeof item.deviceKey !== 'string') return null;
    try {
      var prefix = '/__device-files/' + item.provider + '/' + idPart(who) + '/';
      if (new URL(item.deviceKey).pathname.indexOf(prefix) !== -1) return item.deviceKey;
    } catch (e) { /* not a usable key */ }
    return null;
  }
  async function lookup(item) {
    var who = account(item.provider);
    if (!who || !('caches' in window) || !(await caches.has(CACHE))) return null;
    return (await caches.open(CACHE)).match(exactKey(item, who) || cacheKey(item, who));
  }
  function serial(fn) {
    function run() { return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.device-copies', fn) : fn(); }
    var next = tail.then(run, run); tail = next.catch(function () {}); return next;
  }
  /* The optional cloud step. If any copy of this file is already on this
     device (or the main key is occupied by anything), this is a read-only
     comparison only: fetch the cloud bytes, report same / different /
     version uncertain, and store, move, replace and delete nothing.
     Pressing the button is never consent to replace an existing copy.
     The read-only intent is pinned at click time (readOnlyAtClick: the
     button was already shown as compare) and re-pinned here from the
     copies held BEFORE the fetch starts, so a copy that disappears
     while the cloud bytes are in flight can never turn this request
     into a write. Storing happens only for a genuine first download --
     no copy held when pressed and the main key empty -- rechecked
     inside the serial section after the fetch, so a copy that appeared
     while fetching is compared against, never overwritten. */
  async function cacheFile(item, readOnlyAtClick) {
    var started = epoch, who = account(item.provider);
    if (!('caches' in window)) throw new Error('No device cache');
    if (!who) { var e = new Error('Connect ' + names[item.provider] + ' to compare with or download this file.'); e.kind = 'auth'; throw e; }
    var readOnly = !!readOnlyAtClick;
    if (!readOnly && await caches.has(CACHE)) {
      var before = await deviceCopies(await caches.open(CACHE), item, who);
      readOnly = !!(before.copies.length || before.mainOccupied);
    }
    var d = await U.cloudFiles.download(item), encoded = encodeHeader(d.item, true);
    return serial(async function () {
      if (started !== epoch || account(item.provider) !== who) throw new Error('Account changed during download');
      var c = await caches.open(CACHE), held = await deviceCopies(c, item, who);
      if (held.copies.length || held.mainOccupied) return compareCopies(held, d);
      if (readOnly) return {
        mode: 'compared', outcome: 'uncertain',
        message: 'Compared with the cloud version (' + d.item.name + ', version ' + d.item.rev + ', ' + d.blob.size + ' bytes), read-only. ' +
          'The copy that was on this device when you pressed Compare is no longer on this device -- it disappeared while the cloud version was being fetched -- so there was nothing left to compare against and its version is uncertain. ' +
          'Nothing was stored, and nothing on this device was overwritten, moved, replaced or deleted. ' +
          'Press Download for offline use if you want to store the cloud copy now.'
      };
      await c.put(held.mainKey, new Response(d.blob, { headers: { 'X-Ultima-File': encoded, 'Content-Type': d.blob.type || 'application/octet-stream' } }));
      if (U.store && U.store.persist) U.store.persist();
      return { mode: 'downloaded', item: d.item };
    });
  }
  function delLocal(item, guard) {
    var who = account(item.provider);
    return serial(async function () {
      if (guard) guard();
      if (!who || !('caches' in window) || !(await caches.has(CACHE))) return false;
      /* Deleting a preserved row removes only that exact copy. */
      var key = exactKey(item, who) || cacheKey(item, who), cache = await caches.open(CACHE);
      if (guard) guard();
      return cache.delete(key);
    });
  }
  function clearDevice(provider) {
    epoch++;
    return serial(async function () {
      if (!('caches' in window) || !(await caches.has(CACHE))) return;
      if (!provider) { await caches.delete(CACHE); return; }
      var c = await caches.open(CACHE), keys = await c.keys();
      await Promise.all(keys.filter(function (k) { return new URL(k.url).pathname.indexOf('/__device-files/' + provider + '/') !== -1; }).map(function (k) { return c.delete(k); }));
    });
  }
  async function downloads() {
    var rows = [];
    if (!('caches' in window) || !(await caches.has(CACHE))) return rows;
    var c = await caches.open(CACHE), keys = await c.keys();
    for (var i = 0; i < keys.length; i++) {
      var r = await c.match(keys[i]), rec = headerRecord(r), item = rec && rec.item;
      if (!item) continue;
      var who = account(item.provider);
      if (!who) continue;
      var heldSize = (await r.blob()).size;
      /* Mark only the copy that can be distinguished as uncertain-version:
         a header size that disagrees with the bytes held proves the label
         cannot be trusted. A merely unmarked copy whose size agrees is
         indistinguishable from a correct older download and is not
         marked; every unmarked copy must not be branded unverified. */
      item.sizeMismatch = item.size !== heldSize;
      item.verified = rec.verified && !item.sizeMismatch;
      item.unverified = item.sizeMismatch;
      item.size = heldSize;   /* true bytes held, whatever an older header claimed */
      /* Canonical copies and preserved differing copies alike belong to this
         account's download area; a preserved copy keeps its old name and
         version in the list and carries its exact key for deletion. */
      var prefix = '/__device-files/' + item.provider + '/' + idPart(who) + '/';
      if (new URL(keys[i].url).pathname.indexOf(prefix) === -1) continue;
      if (cacheKey(item, who) !== keys[i].url) item.deviceKey = keys[i].url;
      rows.push(item);
    }
    return rows.sort(function (a, b) { return a.name.localeCompare(b.name) || a.rev.localeCompare(b.rev); });
  }
  /* Types a tab can show safely. Anything that could run script (HTML, SVG, ...) downloads instead. */
  var OPENABLE = /^(?:image\/(?!svg\+xml)[\w.+-]+|video\/[\w.+-]+|audio\/[\w.+-]+|application\/pdf|text\/plain)$/i;
  /* Dropbox always answers octet-stream, so the reported type alone cannot decide view vs download:
     a missing or generic type falls back to the file extension, keeping to the same safe families.
     That gives both providers the same behavior; an unknown extension still downloads. */
  var TYPE_BY_EXT = Object.assign(Object.create(null), {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon',
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
    pdf: 'application/pdf', txt: 'text/plain'
  });
  function fileType(name, reported) {
    if (reported && !/^application\/octet-stream$/i.test(reported)) return reported;
    var m = /\.([a-z0-9]{1,8})$/i.exec(name || '');
    return (m && TYPE_BY_EXT[m[1].toLowerCase()]) || reported || '';
  }
  /* Viewable types open in the app's own viewer page, which renders the blob at the full window size on
     every browser and is kept on the device by the service worker, so a downloaded copy also opens
     with no connection. Anything that could run script (HTML, SVG, ...) still downloads instead. */
  /* Open a downloaded copy exactly as held on this device: its own bytes,
     under its exact stored name and version. Never substitutes current
     cloud bytes, so a preserved differing copy opens as itself. */
  function openDownload(item) { return openFile(item, true); }
  async function openFile(item, localOnly) {
    /* Reserve the tab on the click, before the browser loses the user gesture during fetch. */
    var win = null;
    try { win = window.open('', '_blank'); } catch (e) { /* popup blocked */ }
    try {
      var r = await lookup(item), d = null, notice = null;
      if (r) {
        var rec = headerRecord(r), held = rec && rec.item, heldBlob = held ? await r.blob() : null;
        if (held && same(held, item)) {
          /* Normal open serves the device copy exactly as held: zero
             provider downloads, the main key's bytes are unchanged, and
             every old copy stays in place. No auto delete/replace/move,
             and no cloud comparison as a side effect of opening; that
             comparison is the optional Compare-button step, and that comparison is read-only. The copy is
             presented under its own stored name/version/size, never
             relabelled as the link's version. Only a distinguishably
             uncertain copy (size disagrees with its claimed version) or
             one whose version differs from the link gets a notice saying
             its version is uncertain / not proven current -- offline
             included, instead of claiming it is current. A merely
             unmarked copy whose size and version agree is
             indistinguishable from a correct download and is not marked. */
          d = { item: { provider: held.provider, id: held.id, name: held.name, rev: held.rev, size: heldBlob.size }, blob: heldBlob };
          var uncertain = held.size !== heldBlob.size || (held.rev === item.rev && heldBlob.size !== item.size);
          if (!localOnly && (uncertain || held.rev !== item.rev)) {
            var offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            notice = (offline ? 'You are offline, so no cloud check was done. ' : 'No cloud check was done. ') +
              'The copy on this device (' + held.name + ', version ' + held.rev + ', ' + heldBlob.size + ' bytes) ' +
              (uncertain ? 'does not match the size of the version it claims, so its version is uncertain' :
                'is not the version this link points to (' + item.rev + '), so its version is uncertain as the current version') +
              '. It was opened exactly as held and left in place unchanged; it is not claimed to be the current cloud version. ' +
              'Use the Compare with cloud (read-only) button when you choose to fetch and compare the current cloud version; comparing never replaces the copy on this device.';
          }
        } else if (localOnly) {
          var gone = new Error('This downloaded copy is no longer on this device.'); gone.kind = 'notfound'; throw gone;
        }
        /* An unreadable or different file's copy is left in place untouched;
           the download below does not write over it. */
      }
      if (!d) {
        if (localOnly) { var missing = new Error('This downloaded copy is no longer on this device.'); missing.kind = 'notfound'; throw missing; }
        /* No usable device copy: fetching is the only way to open at all.
           On failure the error propagates and nothing is presented -- in
           particular unverified bytes are never shown as current. The
           fetched bytes are opened but not stored over any existing copy. */
        d = await U.cloudFiles.download(item);
      }
      var type = fileType(d.item.name, d.blob.type), preview = OPENABLE.test(type);
      if (preview && (!win || win.closed)) {
        var e = new Error('Allow pop-ups for Ultima to open the file viewer.'); e.kind = 'viewer'; throw e;
      }
      var blob = preview && type !== d.blob.type ? d.blob.slice(0, d.blob.size, type) : d.blob;
      var url = URL.createObjectURL(blob);
      if (preview) {
        var view = new URL('viewer.html', location.href);
        view.search = new URLSearchParams({ src: url, name: d.item.name, type: type }).toString();
        win.location.replace(view.href);
        /* The temporary link lives as long as the preview does: a fixed timeout
           broke long previews (video seek, PDF paging) at 10 minutes while the
           viewer was still open. Instead watch the preview window this click
           opened and revoke exactly once when it truly ends -- the window is
           closed, or it navigates away from the viewer (a cross-origin
           navigation makes its location unreadable, which also ends it).
           Until the viewer URL is first seen, only closing counts, so a slow
           first load is never mistaken for leaving. A hash change on the
           viewer URL is still the same preview. If this app window itself
           goes away, the browser revokes its blob links with it, as before. */
        var seen = false, watch = setInterval(function () {
          var ended = false;
          try {
            if (win.closed) ended = true;
            else if (win.location.href.split('#')[0] === view.href) seen = true;
            else if (seen) ended = true;
          } catch (e) { ended = seen; }
          if (!ended) return;
          clearInterval(watch);
          URL.revokeObjectURL(url);
        }, 1000);
        if (notice) await warn('Version uncertain', notice);
        return;
      }
      if (win) win.close();
      /* Never navigate to a same-origin blob supplied by the cloud (e.g. HTML or SVG). */
      var a = el('a');
      a.href = url; a.download = d.item.name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
      if (notice) await warn('Version uncertain', notice);
    } catch (e) { if (win) win.close(); throw e; }
  }
  function choose(provider) {
    return new Promise(function (resolve) {
      var flow = 0, done = false, sameSession = U.data.replaceSession();
      function accountCurrent() {
        if (U.session.changing || !sameSession()) {
          var error = new Error('The cloud account changed. Open the file picker again.'); error.kind = 'picker-account'; throw error;
        }
      }
      function finish(item) { if (done) return; done = true; resolve(item || null); }
      function screen(title, body, onCancel, extra) { var f = ++flow; heading(title, provider, body, function () { if (flow === f) { if (onCancel) onCancel(); finish(); } }, extra); }
      function picked(item) { if (done) return; finish(item); ++flow; U.modal.close(); }
      function startUpload(file) {
        if (done || !file) return;
        try { accountCurrent(); }
        catch (e) { ++flow; U.modal.close(); finish(); warn('Upload not started', e.message); return; }
        var body = el('div'), meter = el('progress', null, 'cl-meter'), ctl = new AbortController();
        meter.max = 100; meter.value = 0; meter.setAttribute('aria-label', 'Upload progress');
        var filename = el('p', null, 'cl-current'); fileName(filename, file.name);
        body.appendChild(filename); body.appendChild(meter);
        var cancel = button('Cancel upload', 'ubtn'); cancel.onclick = function () { U.modal.close(); }; body.appendChild(cancel);
        screen('Uploading to ' + names[provider], body, function () { ctl.abort(); });
        U.cloudFiles.upload(provider, file, function (n, total) { meter.value = total ? 100 * n / total : 100; }, ctl.signal, accountCurrent)
          .then(function (item) {
            if (done) return;
            try { accountCurrent(); }
            catch (e) {
              ++flow; U.modal.close(); finish();
              warn('Uploaded file not linked', 'The cloud account changed. The file was uploaded to the original account, but it was not linked here.'); return;
            }
            picked(item);
          }).catch(function (e) {
            if (done) return;
            ++flow; U.modal.close(); finish();
            warn('Upload did not finish', e && e.kind === 'picker-account' ?
              'The cloud account changed. The file was not linked. Check the app folder in the original account before trying again.' :
              reason(e, 'The file was not linked. Check the app folder before trying again.'));
          });
      }
      /* The provider window: the app's cloud folder and the saved links, with Upload file beside the close X. */
      function browser(f) {
        var body = el('div'), tabs = el('div', null, 'cl-tabs'), list = el('div', null, 'picklist cl-list'), serialId = 0;
        var folder = button('App folder'), remembered = button('Saved links');
        tabs.appendChild(folder); tabs.appendChild(remembered); body.appendChild(tabs); body.appendChild(list);
        body.appendChild(f);
        var up = ibtn('Upload file', 'upload'); up.classList.add('cl-headbtn');
        up.onclick = function () { f.click(); };
        screen(names[provider], body, null, up);
        async function load(showSaved) {
          var id = ++serialId;
          folder.setAttribute('aria-pressed', showSaved ? 'false' : 'true'); remembered.setAttribute('aria-pressed', showSaved ? 'true' : 'false');
          list.replaceChildren(el('p', 'Loading files…', 'cl-current'));
          try {
            var rows = showSaved ? await saved(provider) : (await U.cloudFiles.list(provider)).map(function (item) { return { item: item }; });
            if (done || id !== serialId) return;
            rows.sort(function (a, b) { return a.item.name.localeCompare(b.item.name); });
            list.replaceChildren();
            if (!rows.length) list.appendChild(el('p', showSaved ? 'No saved links.' : 'No files in the Ultima Cloud files folder.', 'cl-current'));
            rows.forEach(function (r) {
              var link = option(r.item.name, showSaved ? 'Last linked in ' + r.place : 'Link file', provider, function () {
                function check() {
                  accountCurrent();
                  if (done || id !== serialId) throw new Error('The file picker was closed.');
                }
                if (!showSaved) {
                  try { check(); picked(r.item); }
                  catch (e) { list.replaceChildren(el('p', reason(e, 'Could not link this file.'), 'cl-error')); }
                  return;
                }
                link.disabled = true;
                (async function () {
                  try {
                    check(); var item = await U.cloudFiles.metadata(r.item, check); check(); picked(item);
                  } catch (e) {
                    if (done || id !== serialId) return;
                    var old = list.querySelector('.cl-error'); if (old) old.remove();
                    if (e && e.kind === 'notfound') {
                      var removed;
                      try { removed = await forgetReviewed(r, check); }
                      catch (err) { if (!done && id === serialId) list.appendChild(el('p', reason(err, 'Could not update the saved link. It was kept.'), 'cl-error')); return; }
                      if (done || id !== serialId) return;
                      if (removed) {
                        link.remove();
                        if (!list.querySelector('.cl-action')) list.appendChild(el('p', 'No saved links.', 'cl-current'));
                      }
                      list.appendChild(el('p', removed ? 'Cloud file not found. The saved link was removed.' : 'Cloud file not found. The saved link changed and was kept. Reopen Saved links to review it.', 'cl-error'));
                    } else list.appendChild(el('p', reason(e, 'Could not link this file.'), 'cl-error'));
                  } finally { link.disabled = false; }
                })();
              });
              fileName(link.querySelector('.cl-label'), r.item.name);
              if (showSaved) {
                var place = link.querySelector('.cl-detail');
                place.replaceChildren('Last linked in ', el('bdi', r.place));
              }
              link.appendChild(el('span', 'Link', 'cl-link-hint'));
              link.setAttribute('aria-label', r.item.name + ' ' + (showSaved ? 'Last linked in ' + r.place : 'Link file'));
              list.appendChild(link);
            });
          } catch (e) { if (!done && id === serialId) list.replaceChildren(el('p', reason(e, 'Could not list the files.'), 'cl-error')); }
        }
        folder.onclick = function () { load(false); }; remembered.onclick = function () { load(true); }; load(false);
      }
      var r = U.session.get(provider), f = document.createElement('input');
      if (!r || !r.auth.signedIn()) { var b0 = el('div'); b0.appendChild(el('p', 'Connect ' + names[provider] + ' in Settings first.', 'cl-current')); screen(names[provider], b0); return; }
      f.type = 'file'; f.className = 'filein'; f.tabIndex = -1; f.setAttribute('aria-label', 'File or photo to upload');
      f.onchange = function () { startUpload(f.files && f.files[0]); };
      browser(f);
    });
  }
  /* After a rename every stored copy of the reference (lines, tag fields, the saved link, this device's download) follows the new name and version. */
  async function relink(oldItem, newItem, check) {
    check();
    var jobs = [], t = await U.tree.load(), rows = await U.data.list('/tagdata/');
    check();
    Object.keys(t.nodes).forEach(function (id) {
      if (!same(t.nodes[id].cloud, oldItem)) return;
      jobs.push(U.tree.change(id, function (n) {
        check();
        if (same(n.cloud, oldItem)) return { cloud: newItem, title: n.title === n.cloud.name ? newItem.name : n.title };
      }));
    });
    function replaceLinks(j, apply) {
      var values = j.values || {}, hit = false;
      Object.keys(values).forEach(function (tg) {
        Object.keys(values[tg] || {}).forEach(function (f) {
          if (same(values[tg][f], oldItem)) { if (apply) values[tg][f] = newItem; hit = true; }
        });
      });
      return hit;
    }
    function parse(text) { try { return JSON.parse(text); } catch (e) { return null; } }
    rows.forEach(function (r) {
      var snapshot = parse(r.content);
      if (!snapshot || !replaceLinks(snapshot, false)) return;
      jobs.push(U.data.change(r.path, function (text) {
        check();
        var current = parse(text);
        if (current && replaceLinks(current, true)) return U.format.encode(current);
      }));
    });
    /* A newer-format line or tagdata file refuses its relink (never downgrade);
       the rest still follow the rename, and the refusal is reported, not hidden. */
    var settled = await Promise.allSettled(jobs);
    var refused = settled.filter(function (x) { return x.status === 'rejected'; });
    await U.data.change(await linkPath(oldItem), function (text) {
      check();
      var current = parse(text);
      if (current && same(current.item, oldItem)) { current.item = newItem; return U.format.encode(current); }
    }).catch(function (e) { refused.push({ status: 'rejected', reason: e }); });
    /* The device download follows even when a stored reference refused its
       relink: throwing first left the old-name copy stale (and any duplicate
       copy beside it) with no way to clean it up by retrying. Migrate first,
       then report the refusal; a retry redoes all of this idempotently.
       Differing copies are preserved by migrateDownload and reported to the
       dialog either way, so a refusal never hides them. */
    var localError = null, preserved = [];
    try { preserved = await migrateDownload(oldItem, newItem, check); } catch (e) { localError = e; }
    var failure = refused.length ? refused[0].reason : localError;
    if (failure) { failure.preservedCopies = preserved; throw failure; }
    return preserved;
  }
  /* Move this device's download to the renamed reference. Another copy of
     the same file held for this account is deleted ONLY when it is a proven
     duplicate of the kept copy: identical version (rev and recorded size)
     and identical bytes (same length and SHA-256). A differing copy may hold
     the newest contents, so it is preserved untouched -- key, old name,
     version and bytes -- and returned for a precise warning in the dialog;
     it stays listed under Downloaded on this device, where it can be
     deleted explicitly. This holds on relink refusal too: migrateDownload
     runs before the refusal is reported and never deletes a differing copy.
     Retry is idempotent: the canonical copy is rewritten in place, proven
     duplicates stay gone, differing copies stay preserved. */
  async function migrateDownload(oldItem, newItem, check) {
    check();
    var who = account(oldItem.provider);
    if (!who || !('caches' in window) || !(await caches.has(CACHE))) return [];
    return serial(async function () {
      var c = await caches.open(CACHE), target = cacheKey(newItem, who);
      var prefix = '/__device-files/' + oldItem.provider + '/' + idPart(who) + '/';
      var keys = await c.keys(), mine = [], kept = null;
      for (var i = 0; i < keys.length; i++) {
        if (new URL(keys[i].url).pathname.indexOf(prefix) === -1) continue;
        var r = await c.match(keys[i]), held = null;
        try { held = valid(JSON.parse(decodeURIComponent(r.headers.get('X-Ultima-File')))); } catch (e) { /* unreadable header: not provably this file, leave it */ }
        if (!held || !same(held, oldItem)) continue;
        var copy = { key: keys[i], held: held, response: r };
        mine.push(copy);
        if (keys[i].url === target) kept = copy;
        else if (!kept) kept = copy;
      }
      if (!mine.length) return [];
      var keptBlob = await kept.response.blob(), keptHash = null;
      async function hash(blob) {
        var digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
        return Array.from(digest).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      }
      /* Proven duplicate of the kept copy, or it stays. Any doubt -- version,
         recorded size, byte length, hash, or a hash that cannot be computed
         -- preserves the copy. */
      async function provenDuplicate(copy, blob) {
        if (copy.held.rev !== kept.held.rev || copy.held.size !== kept.held.size || blob.size !== keptBlob.size) return false;
        try {
          if (keptHash === null) keptHash = await hash(keptBlob);
          return (await hash(blob)) === keptHash;
        } catch (e) { return false; }
      }
      /* Honest local record: the name follows the rename, but the version
         and size stay the true ones of the bytes actually held. Relabelling
         old bytes with the new cloud version made the normal opener serve
         them as current. The opener refreshes a stale copy instead. */
      var keptItem = { provider: newItem.provider, id: newItem.id, name: newItem.name, rev: kept.held.rev, size: keptBlob.size };
      check();
      await c.put(target, new Response(keptBlob, { headers: { 'X-Ultima-File': encodeURIComponent(JSON.stringify(keptItem)), 'Content-Type': kept.response.headers.get('Content-Type') || 'application/octet-stream' } }));
      var preserved = [];
      preserved.kept = keptItem;
      for (var j = 0; j < mine.length; j++) {
        var other = mine[j];
        if (other === kept) {
          /* The kept copy moved to the canonical key: its original key now
             holds identical bytes already written above, so removing it
             loses nothing. */
          if (other.key.url !== target) { check(); await c.delete(other.key); }
          continue;
        }
        var blob = await other.response.blob();
        if (await provenDuplicate(other, blob)) { check(); await c.delete(other.key); }
        else preserved.push({ name: other.held.name, rev: other.held.rev, size: blob.size });
      }
      return preserved;
    });
  }
  /* Precise warning for preserved differing copies: which copies, which
     version, how many bytes, that they were NOT deleted, and where they
     stay. Never a vague "some copies remain". */
  function preservedWarning(preserved) {
    if (!preserved || !preserved.length) return '';
    var list = preserved.map(function (p) { return p.name + ', version ' + p.rev + ', ' + p.size + ' bytes'; }).join('; ');
    var one = preserved.length === 1;
    var keptNote = preserved.kept ? ' The copy kept on this device is ' + preserved.kept.name + ', version ' +
      preserved.kept.rev + ', ' + preserved.kept.size + ' bytes; it was not relabelled as the new cloud version,' +
      ' and opening it keeps the device copy in place. Compare with cloud is optional and read-only.' : '';
    return preserved.length + ' other downloaded ' + (one ? 'copy' : 'copies') + ' of this file on this device ' +
      (one ? 'differs' : 'differ') + ' from the copy that was kept (' + list + ') and ' + (one ? 'was' : 'were') +
      ' NOT deleted. ' + (one ? 'It may' : 'They may') + ' hold different or newer contents. ' +
      (one ? 'It stays' : 'They stay') + ' listed in Downloaded on this device under ' + (one ? 'its' : 'their') +
      ' old name and version; open ' + (one ? 'it' : 'them') + ' there to check ' + (one ? 'its' : 'their') +
      ' exact contents, and delete ' + (one ? 'it' : 'them') +
      ' yourself only if not needed. Renaming or retrying will not remove ' + (one ? 'it' : 'them') + '.' + keptNote;
  }
  /* Rename dialog: a wide field for the name and a narrow one beside it for the extension. The
     extension stays as it is unless it is edited on purpose. -> fresh reference or null */
  function renameAsk(item) {
    return new Promise(function (resolve) {
      var body = el('div'), done = false, pending = null, warned = false, reviewed = item, latest;
      var sameSession = U.data.replaceSession();
      function guard() {
        if (U.session.changing || !sameSession()) {
          var error = new Error('The cloud account changed. Open Rename again in the original account.');
          error.kind = 'rename-account'; throw error;
        }
      }
      function finish(v) { if (done) return; done = true; resolve(v || null); }
      body.appendChild(el('p', 'The file is renamed in ' + names[item.provider] + ' too, and every link to it follows. The extension stays unless you change it.', 'cl-current'));
      var parts = U.cloudFiles.splitName(item.name);
      var row = el('div', null, 'cl-renrow');
      var input = el('input', null, 'cl-rename');
      input.type = 'text'; input.value = parts.base; input.maxLength = 160; input.spellcheck = false;
      input.setAttribute('aria-label', 'File name'); input.dir = 'auto';
      var ext = el('input', null, 'cl-rename cl-renext');
      ext.type = 'text'; ext.value = parts.ext; ext.maxLength = 20; ext.spellcheck = false;
      ext.setAttribute('aria-label', 'File extension');
      row.appendChild(input); row.appendChild(ext); body.appendChild(row);
      var msg = el('p', null, 'cl-error'); msg.hidden = true; body.appendChild(msg);
      var bar = el('div', null, 'bar');
      var cancel = button('Cancel', 'ubtn'); cancel.onclick = function () { U.modal.close(); };
      var save = button('Rename', 'ubtn pri');
      save.onclick = function () {
        if (warned) { U.modal.close(); return; }   /* warning shown: this button is Close */
        if (latest) {
          reviewed = latest; latest = null; pending = null;
          var reviewedName = el('bdi'); fileName(reviewedName, reviewed.name);
          msg.replaceChildren('Current cloud name: ', reviewedName, '. Your typed name is still here.');
          save.textContent = 'Rename';
          input.focus(); return;
        }
        var base = input.value.trim(), suffix = ext.value.trim().replace(/^\.+/, '').replace(/\s+/g, '');
        if (!base) { msg.textContent = 'Enter a file name.'; msg.hidden = false; return; }
        var target = suffix ? base + '.' + suffix : base;
        save.disabled = true; cancel.disabled = true; msg.hidden = true;
        /* Once the cloud rename has landed, `pending` holds the fresh
           reference: a relink failure is then a partial failure, and Retry
           in this same dialog only redoes the relink (idempotent; proven
           duplicates stay cleaned, differing copies stay preserved) instead
           of renaming again from the stale reference. Editing the name after
           a partial failure renames from the fresh reference to the new
           target. A preserved differing copy is warned about precisely in
           this dialog and never silently closed over. */
        (async function () {
          if (!navigator.locks || !navigator.locks.request) {
            var unavailable = new Error('This browser cannot safely coordinate cloud renames across tabs. Nothing was renamed.');
            unavailable.kind = 'rename-lock'; throw unavailable;
          }
          var preserved = await navigator.locks.request('ultima.cloud-delete', async function () {
            guard();
            if (!pending || pending.name !== target) pending = await U.cloudFiles.rename(pending || reviewed, target, guard);
            else {
              var current = await U.cloudFiles.metadata(pending, guard);
              if (current.name !== pending.name) {
                var moved = new Error('The cloud file name changed.'); moved.kind = 'rename-stale'; moved.current = current; throw moved;
              }
              pending = current;
            }
            return relink(item, pending, guard);
          });
          if (preserved && preserved.length) {
            warned = true;
            save.disabled = false; cancel.disabled = false;
            input.disabled = true; ext.disabled = true;
            save.textContent = 'Close';
            msg.textContent = 'Renamed in ' + names[item.provider] + '. ' + preservedWarning(preserved);
            msg.hidden = false;
            return;
          }
          finish(pending); U.modal.close();
        })().catch(function (e) {
          save.disabled = false; cancel.disabled = false;
          if (e && e.kind === 'rename-stale' && e.current) {
            latest = e.current;
            var name = el('bdi'); fileName(name, latest.name);
            msg.replaceChildren('The cloud file is now named ', name, '. Review that name before renaming.');
            save.textContent = 'Review current name';
          } else if (pending) {
            save.textContent = 'Retry';
            /* The cloud rename did happen, so a stored-file refusal must not
               claim "Nothing was changed": scope it to the stored link. */
            var detail = reason(e, '').replace('Nothing was changed.', 'That stored link was left unchanged.');
            msg.textContent = 'Renamed in ' + names[item.provider] + ', but updating its links and download did not finish. Press Retry to finish. ' + detail +
              (e && e.preservedCopies && e.preservedCopies.length ? ' ' + preservedWarning(e.preservedCopies) : '');
          } else {
            msg.textContent = reason(e, 'Could not rename this file. Try again.');
          }
          msg.hidden = false;
        });
      };
      bar.appendChild(cancel); bar.appendChild(save); body.appendChild(bar);
      /* Closing after a partial failure still reports the renamed reference,
         so the row follows the cloud instead of showing the old name. */
      U.modal.open('Rename file', body, { cls: 'cloud-panel', onClose: function () { finish(pending); } });
      input.focus(); input.select();
    });
  }
  /* Direct cloud deletion needs a durable result separate from the app's
     existing Bin jobs, even for one file. Recovery may verify or clean up,
     never delete a cloud original. */
  var DELETE_JOB = 'cloudDelete.';
  function cloudDeleteLock(fn) {
    if (!navigator.locks || !navigator.locks.request) throw new Error('This browser cannot safely track a batch of cloud deletions. No new cloud files were deleted.');
    return navigator.locks.request('ultima.cloud-delete', fn);
  }
  /* A local-only batch can keep a link even if its provider is disconnected,
     but a connection or identity change during review invalidates the batch. */
  function lineOnlyReview(entries) {
    var providers = Array.from(new Set(entries.map(function (e) { return e.item.provider; })));
    function accounts() {
      return JSON.stringify(providers.map(function (id) {
        var r = U.session.get(id);
        return r && r.auth.signedIn() ? [true, r.auth.identity ? r.auth.identity() : r.auth.account()] : [false];
      }));
    }
    var reviewed = accounts();
    return async function (apply, stillHere) {
      function validReview() { return stillHere() && accounts() === reviewed; }
      if (!navigator.locks || !navigator.locks.request) throw new Error('This browser cannot pause sync during removal. No selected lines moved to the Bin.');
      return cloudDeleteLock(async function () {
        var active = await pendingCloudDeletions();
        if (active.some(function (job) { return job.entries.some(function (row) {
          return (row.state === 'checking' || row.state === 'removed') && entries.some(function (e) { return row.id === e.id || same(row.item, e.item); });
        }); })) throw new Error('An earlier deletion is still pending for a selected file. Check its status in Settings, Delete, then Data. No selected lines moved to the Bin.');
        var links = await Promise.all(entries.map(async function (e) {
          return { id: e.id, item: e.item, path: await linkPath(e.item), text: function (old) { return savedLinkText(old, e.item, e.place); } };
        }));
        return apply(links, validReview);
      });
    };
  }
  function isOriginalAccount(rows) {
    return !U.session.changing && rows.every(function (entry) {
      var R = U.session.get(entry.item.provider), current = R && R.auth.signedIn() && R.auth.identity();
      return U.guard.compareIdentity(entry.account, current) === 'ok';
    });
  }
  function cloudDeletionCheck(rows, sameView) {
    if (sameView && !sameView() || !isOriginalAccount(rows)) throw new Error('The cloud session changed. Reconnect the original accounts to check this deletion.');
  }
  function pendingCloudDeletions() { return U.store.listMeta(DELETE_JOB); }
  function cloudDeletionResult(job) {
    return job.entries.map(function (entry) {
      var label = { waiting: 'Not attempted', checking: 'Removal not verified', removed: 'Original removed; local cleanup pending', clean: 'Original removed and local cleanup complete', left: 'Original still exists' };
      if (!entry.checked) {
        label.removed = 'Original already absent; local cleanup pending';
        label.clean = 'Original already absent and local cleanup complete';
      }
      return { name: entry.item.name, label: label[entry.state] };
    });
  }
  function checkedEntry(tree, entry) {
    var n = tree.get(entry.id), item = n && valid(n.cloud);
    return n && tree.visible(entry.id) && n.parent === entry.parent && n.t === 'cloud' && item &&
      Object.keys(entry.item).every(function (key) { return item[key] === entry.item[key]; }) && !tree.children(entry.id).length;
  }
  async function transitionCloud(job, entry, state, guard) {
    var before = entry.state;
    entry.state = state;
    try { await U.store.setCloudDeleteJob(DELETE_JOB + job.id, job, guard); }
    catch (e) { entry.state = before; throw e; }
  }
  async function cloudAbsent(entry, guard) {
    guard();
    try { await U.cloudFiles.metadata(entry.item, guard); }
    catch (e) { guard(); if (e && e.kind === 'notfound') return true; throw e; }
    guard(); return false;
  }
  async function finishCloudCleanup(job, entry, guard) {
    guard();
    await U.data.markCloudCleanup(entry, guard);
    guard();
    await delLocal(entry.item, guard);
    var path = await linkPath(entry.item);
    guard();
    await U.data.change(path, function () { return null; }, false, function () { guard(); return true; });
    guard();
    await U.bin.purge(entry.id, null, entry.marker, guard);
    guard();
    await transitionCloud(job, entry, 'clean', guard);
  }
  async function bulkCloudDelete(entries, checked, sameView, sameSession) {
    return cloudDeleteLock(async function () {
      var job = { id: U.tree.rid(), entries: entries.map(function (entry, i) {
        var r = U.session.get(entry.item.provider), owner = r && r.auth.signedIn() && r.auth.identity();
        return { id: entry.id, item: entry.item, parent: entry.parent, checked: checked[i] || null,
          account: owner && { id: owner.id, email: owner.email }, marker: U.tree.rid(), time: Date.now(), state: 'waiting' };
      }) };
      function guard() { cloudDeletionCheck(job.entries, sameSession); }
      cloudDeletionCheck(job.entries, sameView);
      var tree = await U.tree.load();
      if (!job.entries.every(function (e) { return checkedEntry(tree, e) && (!e.checked || same(e.checked, e.item)); })) throw new Error('The selected cloud lines changed. Open Delete again.');
      var pending = await pendingCloudDeletions();
      if (pending.some(function (j) { return j.entries.some(function (a) { return (a.state === 'checking' || a.state === 'removed') && job.entries.some(function (b) { return a.id === b.id || same(a.item, b.item); }); }); })) {
        throw new Error('An earlier deletion is still pending for a selected file. Open Settings, Delete, then Data to check its status.');
      }
      cloudDeletionCheck(job.entries, sameView);
      try { await U.store.setCloudDeleteJob(DELETE_JOB + job.id, job, guard); }
      catch (e) { throw new Error('Could not save cloud deletion status. No cloud files were deleted.'); }
      for (var entry of job.entries) {
        try {
          guard();
          if (!checkedEntry(await U.tree.load(), entry)) throw new Error('A selected cloud line changed.');
          var duplicate = job.entries.some(function (prior) { return prior.state === 'clean' && same(prior.item, entry.item); });
          if (!duplicate) {
            if (entry.checked) {
              guard(); await transitionCloud(job, entry, 'checking', guard);
              await U.cloudFiles.removeReviewed(entry.checked, guard);
            }
            if (!await cloudAbsent(entry, guard)) throw new Error('The original removal is not confirmed.');
          }
          await transitionCloud(job, entry, 'removed', guard);
          await finishCloudCleanup(job, entry, guard);
        } catch (e) { return { complete: false, results: cloudDeletionResult(job) }; }
      }
      try { await U.store.removeMeta(DELETE_JOB + job.id); } catch (e) { /* finished report can be dismissed later */ }
      return { complete: true };
    });
  }
  async function checkCloudDeletion(id) {
    return cloudDeleteLock(async function () {
      var job = await U.store.getMeta(DELETE_JOB + id);
      if (!job) return;
      var sameSession = U.data.replaceSession();
      function guard() { cloudDeletionCheck(job.entries, sameSession); }
      guard();
      for (var entry of job.entries) {
        if (entry.state === 'checking') {
          try { await transitionCloud(job, entry, await cloudAbsent(entry, guard) ? 'removed' : 'left', guard); }
          catch (e) { /* no proof: the pending entry remains, and no deletion is retried */ }
        }
        if (entry.state === 'removed') {
          try { await finishCloudCleanup(job, entry, guard); } catch (e) { /* keep the durable pending cleanup */ }
        }
      }
      guard();
      return cloudDeletionResult(job);
    });
  }
  async function dismissCloudDeletion(id) {
    return cloudDeleteLock(async function () {
      var job = await U.store.getMeta(DELETE_JOB + id);
      if (!job) return;
      cloudDeletionCheck(job.entries);
      if (job.entries.some(function (entry) { return entry.state === 'checking' || entry.state === 'removed'; })) throw new Error('This deletion still needs a status check.');
      await U.store.removeMeta(DELETE_JOB + id);
    });
  }
  /* Device CacheStorage and the local note database do not share a transaction.
     Journal the exact reviewed copies before any cache delete. A restart can
     observe the current cache, never resume deletes without a new selection. */
  var DEVICE_JOB = 'deviceDelete.';
  function deviceReview(entries) {
    return entries.map(function (e) {
      var r = U.session.get(e.item.provider), who = r && r.auth.signedIn() && r.auth.identity();
      return { id: e.id, item: e.item, account: who && { id: who.id, email: who.email }, who: account(e.item.provider) };
    });
  }
  function deviceAccountsMatch(job) {
    return isOriginalAccount(job.entries) && job.entries.every(function (e) { return e.who && account(e.item.provider) === e.who; });
  }
  function deviceGuard(job, sameView) {
    if (sameView && !sameView() || !deviceAccountsMatch(job)) throw new Error('The selection or cloud account changed. No selected lines moved to the Bin.');
  }
  function deviceLock(run) {
    if (!navigator.locks || !navigator.locks.request || !('caches' in window)) throw new Error('This browser cannot safely track downloaded copies. No selected lines moved to the Bin.');
    return cloudDeleteLock(run);
  }
  function deviceProofKey(job) { return new URL('./__device-delete-proofs/' + job.id, location.href).href; }
  function pendingDeviceDeletes() { return U.store.listMeta(DEVICE_JOB); }
  function deviceStillActive(job, entry) {
    return !job.finished && job.entries.some(function (row) { return row.id === entry.id || same(row.item, entry.item); });
  }
  async function deviceSignature(response, item) {
    if (!response) return null;
    var header = response.headers.get('X-Ultima-File'), checked;
    try { checked = valid(JSON.parse(decodeURIComponent(header))); } catch (e) { /* inaccessible or inconsistent copy */ }
    if (!checked || !same(checked, item)) throw new Error('The saved download could not be verified.');
    var bytes = await response.arrayBuffer(), digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [header, response.headers.get('Content-Type'), bytes.byteLength, Array.from(digest).map(function (n) { return n.toString(16).padStart(2, '0'); }).join('')];
  }
  async function deviceCopyStates(job) {
    var states = [];
    try {
      var c = await caches.has(CACHE) && await caches.open(CACHE);
      /* A disposable browser can drop an entire cache at restart. A missing
         batch marker is not proof that the individual deletion succeeded. */
      if (c && await c.match(deviceProofKey(job))) {
        for (var copy of job.copies) {
          try { states.push(await c.match(copy.key) ? 'present' : 'absent'); }
          catch (e) { states.push('unknown'); }
        }
      }
    } catch (e) { /* no trustworthy CacheStorage view */ }
    return job.copies.map(function (copy, i) { return states[i] || 'unknown'; });
  }
  function deviceResult(job, observed) {
    var labels = { absent: 'Download absent', present: 'Download still on this device', unknown: 'Download status not verified', waiting: 'Not checked yet' };
    return job.copies.map(function (copy, i) {
      var label = observed ? labels[observed[i]] : copy.state === 'absent' ? 'Absent when last checked' : labels[copy.state];
      return { name: copy.item.name, label: label };
    });
  }
  async function finishDeviceGroups(job, commit, c) {
    var receipt = Object.assign({}, job, { finished: true });
    var moved = await commit({ key: DEVICE_JOB + job.id, value: receipt });
    try { await U.store.removeMeta(DEVICE_JOB + job.id); } catch (e) { /* finished receipt stays visible */ }
    try { await c.delete(deviceProofKey(job)); } catch (e) { /* marker is harmless if cleanup fails */ }
    return moved;
  }
  async function bulkDeviceDelete(entries, groups, reviewed, cached, stillHere) {
    var job = { id: U.tree.rid(), entries: reviewed, groups: groups, copies: [], finished: false };
    function guard() { deviceGuard(job, stillHere); }
    guard();
    var unique = new Map();
    for (var i = 0; i < reviewed.length; i++) {
      var e = reviewed[i], key = cacheKey(e.item, e.who), prior = unique.get(key), initial;
      try { initial = await deviceSignature(cached[i], e.item); }
      catch (error) { throw new Error('The saved download could not be verified. No selected lines moved to the Bin.'); }
      if (prior && JSON.stringify(initial) !== JSON.stringify(prior.initial)) throw new Error('A selected download changed. Open Delete again. No selected lines moved to the Bin.');
      if (!prior) unique.set(key, { key: key, item: e.item, initial: initial, state: 'waiting' });
    }
    job.copies = Array.from(unique.values());
    if (!job.copies.some(function (c) { return c.initial; })) throw new Error('No reviewed download was found. Open Delete again. No selected lines moved to the Bin.');
    return deviceLock(function () {
      return U.data.deviceDeleteSelected(groups, entries, function () { guard(); return true; }, function (validate, commit) {
        return serial(async function () {
          guard();
          if ((await pendingDeviceDeletes()).some(function (old) { return entries.some(function (e2) { return deviceStillActive(old, e2); }); }) ||
              (await pendingCloudDeletions()).some(function (old) { return old.entries.some(function (row) {
                return (row.state === 'checking' || row.state === 'removed') && entries.some(function (e2) { return row.id === e2.id || same(row.item, e2.item); });
              }); })) throw new Error('An earlier deletion for a selected file needs a status check in Settings, Delete, then Data. No selected lines moved to the Bin.');
          await validate();
          var c = await caches.has(CACHE) && await caches.open(CACHE);
          if (!c) throw new Error('The downloaded copies are not available to review. No selected lines moved to the Bin.');
          async function recheck(copy) {
            guard();
            var current = await deviceSignature(await c.match(copy.key), copy.item);
            if (JSON.stringify(current) !== JSON.stringify(copy.initial)) throw new Error('A selected download changed. Open Delete again.');
            guard();
          }
          try { for (var copy of job.copies) await recheck(copy); }
          catch (err) { throw new Error(err.message + ' No selected lines moved to the Bin.'); }
          try { await U.store.setCloudDeleteJob(DEVICE_JOB + job.id, job, guard); }
          catch (err) { throw new Error('Could not save device deletion status. No downloads were removed and no selected lines moved to the Bin.'); }
          try {
            guard(); await c.put(deviceProofKey(job), new Response('Device copy status'));
            for (var target of job.copies) {
              await validate(); await recheck(target);
              if (target.initial) { guard(); await c.delete(target.key); }
              if (await c.match(target.key)) throw new Error('The download is still present.');
              guard(); target.state = 'absent';
              await U.store.setCloudDeleteJob(DEVICE_JOB + job.id, job, guard);
            }
            if (!(await deviceCopyStates(job)).every(function (state) { return state === 'absent'; })) throw new Error('Not all device outcomes are verified.');
            var moved = await finishDeviceGroups(job, commit, c);
            return { complete: true, moved: moved };
          } catch (err) {
            var visible = deviceAccountsMatch(job);
            var checked = visible && await deviceCopyStates(job);
            if (!deviceAccountsMatch(job)) visible = false;
            return { complete: false, results: visible ? deviceResult(job, checked) : [] };
          }
        });
      });
    });
  }
  async function checkDeviceDelete(id) {
    return deviceLock(function () {
      return serial(async function () {
        var job = await U.store.getMeta(DEVICE_JOB + id);
        if (!job) return;
        deviceGuard(job);
        var states = await deviceCopyStates(job);
        deviceGuard(job);
        return { results: deviceResult(job, states), ready: !job.finished && states.every(function (s) { return s === 'absent'; }) };
      });
    });
  }
  async function finishDeviceDelete(id) {
    return deviceLock(async function () {
      var job = await U.store.getMeta(DEVICE_JOB + id);
      if (!job || job.finished) return;
      function guard() { deviceGuard(job); return true; }
      guard();
      return U.data.deviceDeleteSelected(job.groups, job.entries, guard, function (validate, commit) {
        return serial(async function () {
          guard();
          var checked = await deviceCopyStates(job), c = await caches.has(CACHE) && await caches.open(CACHE);
          if (!c || !checked.every(function (state) { return state === 'absent'; })) throw new Error('Not all reviewed downloads are confirmed absent. No selected lines moved to the Bin.');
          await finishDeviceGroups(job, commit, c);
        });
      });
    });
  }
  async function dismissDeviceDelete(id) {
    return deviceLock(function () {
      return serial(async function () {
        var job = await U.store.getMeta(DEVICE_JOB + id);
        if (!job) return;
        deviceGuard(job);
        await U.store.removeMeta(DEVICE_JOB + id);
        try { if (await caches.has(CACHE)) await (await caches.open(CACHE)).delete(deviceProofKey(job)); } catch (e) { /* harmless marker */ }
      });
    });
  }

  /* The delete choices for selected cloud lines (the selection bar's Delete opens these).
     -> null (cancelled), { scope: 'line' } or { scope: 'device' }, or { scope: 'cloud', items } where items
     parallels entries: a fresh reference, or null when the file is already gone from the cloud. */
  async function deleteScope(entries, others, cls, checkAccount) {
    var one = entries.length === 1, first = entries[0].item;
    var provs = []; entries.forEach(function (e) { if (provs.indexOf(e.item.provider) < 0) provs.push(e.item.provider); });
    var pname = provs.length === 1 ? names[provs[0]] : 'the cloud';
    var cached = await Promise.all(entries.map(function (e) { return lookup(e.item); }));
    var has = cached.some(function (r) { return !!r; });
    var pick = await new Promise(function (resolve) {
      var body = el('div'), done = false;
      function finish(v) { if (done) return; done = true; resolve(v || null); }
      var chosen = el('p', one ? null : entries.length + ' cloud files', 'cl-current');
      if (one) fileName(chosen, first.name);
      body.appendChild(chosen);
      if (others) body.appendChild(el('p', 'The other selected line' + (others === 1 ? ' goes' : 's go') + ' to Deleted pages.', 'cl-current'));
      function add(label, detail, iconName, value, danger) {
        body.appendChild(option(label, detail, iconName, function () { finish(value); U.modal.close(); }, danger));
      }
      add('Remove line only', 'Keep the cloud file and any download. Save the link.', 'node', { scope: 'line' });
      if (has) add('Delete from this device', 'Remove the download and the line. Keep the cloud file.', 'dl', { scope: 'device' });
      add('Delete from ' + pname, 'Delete the cloud original, the download and the line, for good. The line does not go to Deleted pages.', 'trash', { scope: 'cloud' }, true);
      heading('Delete cloud file' + (one ? '' : 's'), provs.length === 1 ? provs[0] : null, body, function () { finish(null); }, null, cls);
    });
    if (pick && pick.scope === 'device') pick.copies = cached;
    if (!pick || pick.scope !== 'cloud') return pick;
    /* cloud delete: re-read every file first, so a stale link never deletes blindly. A file already
       gone from the cloud (null entry) is skipped; its line and download are still removed. No second
       confirmation: he chose Delete from OneDrive, so it happens at once. */
    var fresh = [];
    for (var i = 0; i < entries.length; i++) {
      var m = null;
      if (checkAccount) checkAccount();
      try { m = await U.cloudFiles.metadata(entries[i].item, checkAccount); } catch (e) { if (!e || e.kind !== 'notfound') throw e; }
      if (checkAccount) checkAccount();
      fresh.push(m);
    }
    /* He asked for no second confirmation: choosing Delete from OneDrive deletes at once.
       The re-read above still guards against stale links (fresh metadata feeds the version check). */
    return { scope: 'cloud', items: fresh };
  }
  function line(raw, place, renamed) {
    var item = valid(raw), w = el('div', null, 'cl-line');
    if (!item) { w.textContent = 'Missing cloud file link'; return w; }
    w.appendChild(branded(item.provider));
    var open = button('', 'cl-open'), label = el('span', null, 'cl-label'); fileName(label, item.name);
    open.setAttribute('aria-label', 'Open ' + item.name); open.appendChild(label); w.appendChild(open);
    var dl = ibtn('Download for offline use', 'dl'), rn = ibtn('Rename ' + item.name, 'edit');
    /* The rename pencil carries the state: a ring around it with a small cloud while the file is
       cloud-only, a small computer once a copy is on this device. No status text on the row. */
    var stat = el('span', null, 'cl-status'), badge = el('span', null, 'cl-badge');
    badge.setAttribute('role', 'img');
    stat.appendChild(badge); stat.appendChild(rn);
    w.appendChild(dl); w.appendChild(stat); var local = false, shownState = 'checking';
    function show(state) {
      shownState = state;
      local = state === 'current';
      /* The button never promises a replacement. With a copy already on
         this device it is a read-only comparison; only with no copy at
         all is it a first download for offline use. Until the device
         check answers, the label promises neither. The shown state is
         pinned at click time and cacheFile re-pins from the copies held
         before fetching, so a compare press can never become a write --
         not even if the held copy disappears mid-fetch -- and a stale
         label can never cause an overwrite. Opening never does any of
         this unprompted. */
      dl.hidden = state === 'checking';
      var action = state === 'cloud' ? 'Download for offline use' :
        state === 'checking' ? 'Checking this device' : 'Compare with cloud (read-only)';
      dl.title = action; dl.setAttribute('aria-label', action);
      dl.replaceChildren(branded(state === 'cloud' ? 'dl' : 'cloud'));
      stat.classList.toggle('local', local);
      var text = local ? 'On this device' :
        state === 'older' ? 'Older version on this device — version uncertain as current; compare with the cloud (read-only) when you choose' :
        state === 'unverified' ? 'Version unverified on this device — its size does not match its version, so its version is uncertain; compare with the cloud (read-only) when you choose' :
        state === 'held-unknown' ? 'A copy is on this device but cannot be identified, so its version is uncertain; compare with the cloud (read-only) when you choose' :
        state === 'checking' ? 'Checking this device…' : 'Cloud only';
      stat.title = text; badge.setAttribute('aria-label', text);
      badge.replaceChildren(branded(state === 'cloud' || state === 'checking' ? 'cloud' : 'pc'));
    }
    async function refreshState() {
      var who = account(item.provider);
      if (!who || !('caches' in window) || !(await caches.has(CACHE))) { show('cloud'); return; }
      var held = await deviceCopies(await caches.open(CACHE), item, who);
      var main = null;
      held.copies.forEach(function (copy) { if (copy.key === held.mainKey) main = copy; });
      if (!main) { show(held.copies.length ? 'older' : held.mainOccupied ? 'held-unknown' : 'cloud'); return; }
      if (main.item.rev !== item.rev) { show('older'); return; }
      /* Only a distinguishably uncertain copy (size disagrees with the
         version it claims) is marked unverified; a merely unmarked copy
         whose size and version agree is not marked. */
      var mainSize = (await main.response.blob()).size;
      show(main.item.size === mainSize && mainSize === item.size ? 'current' : 'unverified');
    }
    show('checking');
    refreshState().catch(function () {});
    dl.onclick = function () {
      /* Pin the intent synchronously at click time: a button shown as
         compare stays read-only whatever storage does during the fetch. */
      if (shownState === 'checking') return;
      var readOnlyAtClick = shownState !== 'cloud';
      return busy(dl, async function () {
        w.classList.add('cl-dling');
        try {
          var result = await cacheFile(item, readOnlyAtClick);
          if (result && result.mode === 'compared') {
            await refreshState().catch(function () {});
            await warn('Cloud comparison', result.message);
          } else show('current');
        } catch (e) { await refreshState().catch(function () {}); throw e; }
        finally { w.classList.remove('cl-dling'); }
      }, 'Cloud check did not finish', 'Could not fetch the cloud copy to compare or download. Check your connection and device space. Nothing on this device was replaced.');
    };
    open.onclick = function () {
      open.disabled = true;
      return openFile(item).catch(function (e) { return warn('Could not open file', reason(e, 'This file is not available.')); }).finally(function () { open.disabled = false; });
    };
    rn.onclick = function () {
      return busy(rn, async function () {
        var fresh = await renameAsk(item);
        if (!fresh) return;
        item = fresh;
        fileName(label, fresh.name);
        open.setAttribute('aria-label', 'Open ' + fresh.name);
        rn.setAttribute('aria-label', 'Rename ' + fresh.name);
        rn.title = 'Rename ' + fresh.name;
        await refreshState().catch(function () {});
        if (renamed) await renamed(fresh);
      }, 'Could not rename file', 'Try again.');
    };
    return w;
  }
  U.cloudUI = { choose: choose, line: line, fileName: fileName, icon: branded, valid: valid, names: names, downloads: downloads, delLocal: delLocal, clear: clearDevice, remember: remember, deleteScope: deleteScope, lineOnlyReview: lineOnlyReview, bulkDelete: bulkCloudDelete, pendingDeletes: pendingCloudDeletions,
    deleteResult: cloudDeletionResult, deleteAccountsMatch: isOriginalAccount, checkDeletion: checkCloudDeletion, dismissDeletion: dismissCloudDeletion,
    pendingDeviceDeletes: pendingDeviceDeletes, deviceReview: deviceReview, bulkDeviceDelete: bulkDeviceDelete, deviceAccountsMatch: deviceAccountsMatch,
    deviceResult: deviceResult, checkDeviceDelete: checkDeviceDelete, finishDeviceDelete: finishDeviceDelete, dismissDeviceDelete: dismissDeviceDelete,
    openDownload: openDownload };
})();
