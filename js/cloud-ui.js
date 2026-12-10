/* Cloud attachment pickers, device downloads and small synced references. No public links are created. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el, CACHE = 'ult-device-cloudfiles-v1', SAVED = '/cloud-links/', epoch = 0, tail = Promise.resolve();
  var names = { od: 'OneDrive', dbx: 'Dropbox' };
  var icons = {
    od: '<path fill="#0364b8" d="M8 7a5.4 5.4 0 0 1 10.3 1.3l-5.2 6L8 7Z"/><path fill="#0078d4" d="M5.1 9.4a4.1 4.1 0 0 1 4.8-2.7l5.9 5 4-1.4A4.6 4.6 0 0 1 19.5 19H6z"/><path fill="#28a8ea" d="M4.8 8.9c2.3 0 4 1.1 5.3 2l4.2 3.2L7 19H5a5 5 0 1 1-.2-10.1Z"/><path fill="#50c9f5" d="M9.9 13.9 16.6 9a4.9 4.9 0 1 1 2.7 10H5z"/>',
    dbx: '<path class="cl-dbmark" fill="#0061ff" d="m6 3 6 3.8L6 10.6 0 6.8zm12 0 6 3.8-6 3.8-6-3.8zM6 10.6l6 3.8-6 3.8-6-3.8zm12 0 6 3.8-6 3.8-6-3.8zm-6 5 6 3.8-6 3.8-6-3.8z"/>',
    dl: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>'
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
  function words(label, sub) { var w = el('span', null, 'cl-words'); w.appendChild(el('span', label, 'cl-label')); if (sub) w.appendChild(el('span', sub, 'cl-detail')); return w; }
  function option(label, sub, icon, fn, danger) {
    var b = button('', 'cl-action' + (danger ? ' cl-danger' : ''));
    b.appendChild(icons[icon] ? branded(icon) : U.fields.svg(icon, 'ic cl-icon'));
    b.appendChild(words(label, sub)); b.onclick = fn; return b;
  }
  function heading(title, provider, body, close) {
    U.modal.open(title, body, { cls: 'cloud-panel', onClose: close });
    if (provider) { var h = document.querySelector('#sets .top h2'); if (h) h.prepend(branded(provider)); }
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
  async function remember(item, place) { await U.data.save(await linkPath(item), JSON.stringify({ item: item, place: String(place || 'Home').slice(0, 280) })); }
  async function saved(provider) {
    var records = await U.data.list(SAVED + provider + '-'), rows = [];
    records.forEach(function (r) { try { var j = JSON.parse(r.content), v = valid(j.item); if (v && v.provider === provider) rows.push({ item: v, place: String(j.place || 'Home') }); } catch (e) { /* invalid record */ } });
    return rows;
  }
  function account(provider) {
    var r = U.session.get(provider), a = r && r.auth.signedIn() && r.auth.account();
    return a && typeof a.email === 'string' && a.email ? a.email.trim().toLowerCase() : '';
  }
  function cacheKey(item, email) { return new URL('./__device-files/' + item.provider + '/' + idPart(email) + '/' + idPart(item.id), location.href).href; }
  async function lookup(item) {
    var who = account(item.provider);
    if (!who || !('caches' in window) || !(await caches.has(CACHE))) return null;
    return (await caches.open(CACHE)).match(cacheKey(item, who));
  }
  function serial(fn) { var next = tail.then(fn, fn); tail = next.catch(function () {}); return next; }
  async function cacheFile(item) {
    var started = epoch, who = account(item.provider);
    if (!('caches' in window)) throw new Error('No device cache');
    if (!who) { var e = new Error('Connect ' + names[item.provider] + ' to download this file for offline use.'); e.kind = 'auth'; throw e; }
    var d = await U.cloudFiles.download(item), encoded = encodeURIComponent(JSON.stringify(d.item));
    return serial(async function () {
      if (started !== epoch || account(item.provider) !== who) throw new Error('Account changed during download');
      var c = await caches.open(CACHE);
      await c.put(cacheKey(item, who), new Response(d.blob, { headers: { 'X-Ultima-File': encoded, 'Content-Type': d.blob.type || 'application/octet-stream' } }));
      if (U.store && U.store.persist) U.store.persist();
      return d.item;
    });
  }
  function delLocal(item) {
    var who = account(item.provider);
    return serial(async function () {
      if (who && 'caches' in window && await caches.has(CACHE)) return (await caches.open(CACHE)).delete(cacheKey(item, who));
      return false;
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
      var r = await c.match(keys[i]), item;
      try { item = valid(JSON.parse(decodeURIComponent(r.headers.get('X-Ultima-File')))); } catch (e) { continue; }
      if (item && account(item.provider) && cacheKey(item, account(item.provider)) === keys[i].url) rows.push(item);
    }
    return rows.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  async function openFile(item) {
    var r = await lookup(item), d = r ? { item: item, blob: await r.blob() } : await U.cloudFiles.download(item);
    /* Never navigate to a same-origin blob supplied by the cloud (e.g. HTML or SVG). Download it safely instead. */
    var url = URL.createObjectURL(d.blob), a = el('a');
    a.href = url; a.download = d.item.name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  function choose(provider) {
    return new Promise(function (resolve) {
      var flow = 0, done = false;
      function finish(item) { if (done) return; done = true; resolve(item || null); }
      function screen(title, body, onCancel) { var f = ++flow; heading(title, provider, body, function () { if (flow === f) { if (onCancel) onCancel(); finish(); } }); }
      function picked(item) { if (done) return; finish(item); ++flow; U.modal.close(); }
      function startUpload(file) {
        if (done || !file) return;
        var body = el('div'), meter = el('progress', null, 'cl-meter'), ctl = new AbortController();
        meter.max = 100; meter.value = 0; meter.setAttribute('aria-label', 'Upload progress');
        body.appendChild(el('p', file.name, 'cl-current')); body.appendChild(meter);
        var cancel = button('Cancel upload', 'ubtn'); cancel.onclick = function () { U.modal.close(); }; body.appendChild(cancel);
        screen('Uploading to ' + names[provider], body, function () { ctl.abort(); });
        U.cloudFiles.upload(provider, file, function (n, total) { meter.value = total ? 100 * n / total : 100; }, ctl.signal)
          .then(picked).catch(function (e) {
            if (done) return;
            ++flow; U.modal.close(); finish(); warn('Upload did not finish', reason(e, 'The file was not linked. Check the app folder before trying again.'));
          });
      }
      function browser() {
        var body = el('div'), tabs = el('div', null, 'cl-tabs'), list = el('div', null, 'picklist cl-list'), serialId = 0;
        var folder = button('App folder'), remembered = button('Saved links');
        tabs.appendChild(folder); tabs.appendChild(remembered); body.appendChild(tabs); body.appendChild(list);
        screen('Link existing', body);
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
                if (!showSaved) { picked(r.item); return; }
                link.disabled = true;
                U.cloudFiles.metadata(r.item).then(picked).catch(function (e) {
                  link.disabled = false; if (!done && id === serialId) list.appendChild(el('p', reason(e, 'Could not link this file.'), 'cl-error'));
                });
              });
              link.appendChild(el('span', 'Link', 'cl-link-hint'));
              link.setAttribute('aria-label', r.item.name + ' ' + (showSaved ? 'Last linked in ' + r.place : 'Link file'));
              list.appendChild(link);
            });
          } catch (e) { if (!done && id === serialId) list.replaceChildren(el('p', reason(e, 'Could not list the files.'), 'cl-error')); }
        }
        folder.onclick = function () { load(false); }; remembered.onclick = function () { load(true); }; load(false);
      }
      var r = U.session.get(provider), body = el('div'), f = document.createElement('input');
      if (!r || !r.auth.signedIn()) { body.appendChild(el('p', 'Connect ' + names[provider] + ' in Settings first.', 'cl-current')); screen(names[provider], body); return; }
      f.type = 'file'; f.className = 'filein'; f.tabIndex = -1; f.setAttribute('aria-label', 'File or photo to upload');
      f.onchange = function () { startUpload(f.files && f.files[0]); };
      body.appendChild(f);
      body.appendChild(option('Link existing', 'Choose from the Ultima app folder', 'node', browser));
      body.appendChild(option('Upload new', 'Choose a file or photo from this device', 'upload', function () { f.click(); }));
      screen(names[provider], body);
    });
  }
  async function references(item) {
    var t = await U.tree.load(), count = 0;
    Object.keys(t.nodes).forEach(function (id) { if (!t.nodes[id].deleted && same(t.nodes[id].cloud, item)) count++; });
    var rows = await U.data.list('/tagdata/');
    rows.forEach(function (r) { try { var values = JSON.parse(r.content).values || {}; Object.keys(values).forEach(function (t) { Object.keys(values[t] || {}).forEach(function (f) { if (same(values[t][f], item)) count++; }); }); } catch (e) { /* invalid tag row */ } });
    return count;
  }
  function xMenu(item, has, place, clearLine, guard) {
    var body = el('div'); body.appendChild(el('p', item.name, 'cl-current'));
    function add(label, detail, iconName, task, danger) {
      var b = option(label, detail, iconName, function () { return busy(b, task, 'Could not remove file', 'Nothing was removed. Try again.'); }, danger);
      body.appendChild(b);
    }
    add('Remove line only', 'Keep the cloud file and any download. Save the link.', 'node', async function () {
      if (guard) await guard(); await remember(item, place); await clearLine(); U.modal.close();
    });
    if (has) add('Delete from this device', 'Remove the download and this line. Keep the cloud file.', 'dl', async function () {
      if (guard) await guard(); await delLocal(item); await clearLine(); U.modal.close();
    });
    add('Delete from ' + names[item.provider], 'Delete the cloud original, this line, and this device’s download.', 'trash', async function () {
      if (guard) await guard();
      var fresh = await U.cloudFiles.metadata(item), count = await references(item);
      var msg = 'Delete "' + fresh.name + '" from ' + names[item.provider] + '? This will also remove the download on this device and this entry.';
      if (count > 1) msg += ' There are ' + (count - 1) + ' other linked entries here. Their cloud links will stop working.';
      var yes = await U.modal.ask('Delete cloud original?', msg, [{ label: 'Cancel', value: false, primary: true }, { label: 'Delete from ' + names[item.provider], value: true }], false);
      if (!yes) return;
      if (guard) await guard();
      await U.cloudFiles.remove(fresh);
      var cleanup = await Promise.allSettled([Promise.resolve().then(clearLine), delLocal(item), linkPath(item).then(function (p) { return U.data.remove(p); })]);
      if (cleanup.some(function (x) { return x.status === 'rejected'; })) await warn('Cloud file deleted', 'The cloud file was deleted, but some local cleanup failed. Check the local download and this entry.');
    }, true);
    heading('File actions', item.provider, body);
  }
  function line(raw, place, clearLine, guard) {
    var item = valid(raw), w = el('div', null, 'cl-line');
    if (!item) { w.textContent = 'Missing cloud file link'; return w; }
    w.appendChild(branded(item.provider));
    var open = button('', 'cl-open'), status = el('span', '', 'cl-detail'), label = el('span', item.name, 'cl-label');
    open.setAttribute('aria-label', 'Open ' + item.name); open.appendChild(label); open.appendChild(status); w.appendChild(open);
    var dl = ibtn('Download for offline use', 'dl'), x = ibtn('File actions', 'x');
    w.appendChild(dl); w.appendChild(x); var local = false;
    function show(isLocal) { local = isLocal; status.textContent = local ? 'Available offline' : 'Cloud only'; dl.hidden = local; }
    show(false);
    lookup(item).then(function (r) { show(!!r); }).catch(function () {});
    dl.onclick = function () { return busy(dl, async function () { status.textContent = 'Downloading…'; try { await cacheFile(item); show(true); } catch (e) { show(false); throw e; } }, 'Download did not finish', 'Could not save this download. Check your connection and device space.'); };
    open.onclick = function () { return busy(open, function () { return openFile(item); }, 'Could not open file', 'This file is not available.'); };
    x.onclick = function () { return busy(x, async function () { var has = await lookup(item); show(!!has); xMenu(item, local, place, clearLine, guard); }, 'File actions', 'Could not check this download.'); };
    return w;
  }
  U.cloudUI = { choose: choose, line: line, icon: branded, valid: valid, names: names, downloads: downloads, delLocal: delLocal, clear: clearDevice };
})();
