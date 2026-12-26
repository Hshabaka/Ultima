/* Ultima OneDrive file layer. One of the stores (see remotes.js). Same calls as dropbox.js.
   Small functions over the Microsoft Graph API. No library. Used only by sync.js.
   Files live in the app's own folder (Graph "approot": Apps/<app name> in OneDrive), all in that one folder:
   "/lists/groceries.json" is stored as "lists~groceries.json" (a "/" becomes "~"; characters OneDrive does not allow,
   and "%" and "~" themselves, become "%XX"). Only ".json" files are synced. Text only.

   Every call goes through call(), which:
   - refreshes the token once on a 401,
   - waits and retries when Microsoft says "too many requests" (429, 503),
   - turns failures into an Error with a .kind: network, auth, scope, limit, conflict, notfound, reset, api, server.

   A file's version (rev) is its eTag. Writes send it back (If-Match), so Microsoft refuses instead of overwriting.
   Small existing files use a single PUT. Pulls confirm that a downloaded file still matches its listed version.
   Listing uses delta with a full-list fallback. */
(function () {
  'use strict';
  var U = window.Ultima;
  var API = 'https://graph.microsoft.com/v1.0/me/drive/special/approot';
  var SIMPLE = U.fileSizePolicy.oneDriveSimpleUpdateBytes;                              /* up to this size a file goes in one request */
  var CHUNK = U.fileSizePolicy.oneDriveChunkBytes;                                  /* 3.75 MiB: must be a multiple of 320 KiB */

  var { fail, sleep, retryAfter } = U.remoteTransport;
  function isSynced(path) { return !/^\/cloud files(?:\/|$)/i.test(path) && /\.json$/i.test(path); }
  function isBin(path) { return /\.webm$/i.test(path); }

  /* path <-> the one flat name used in OneDrive */
  function enc(path) {
    var n = String(path).replace(/^\//, '').replace(/[\u0000-\u001f"*:<>?\\|%~#]/g, function (c) {
      return '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2).toUpperCase();
    }).replace(/\//g, '~');
    return n.replace(/^[ .]/, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); });
  }
  function dec(name) {
    try { return '/' + name.replace(/~/g, '/').replace(/%([0-9A-F]{2})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }); }
    catch (e) { return null; }
  }
  function itemUrl(path) { return API + ':/' + encodeURIComponent(enc(path)) + ':'; }

  /* make(token) returns a fetch promise. Resolves with the Response when it is ok. */
  var pauseUntil = 0;                                        /* set when the store says slow down: every request waits, not only the one that was told */
  async function call(make) {
    for (var attempt = 0; attempt < 4; attempt++) {
      var hold = pauseUntil - Date.now();
      if (hold > 0) await sleep(hold);
      var tok = await U.odAuth.token(attempt > 0);
      if (!tok) throw fail('auth', 'Not signed in');
      var r;
      try { r = await make(tok); } catch (e) { if (e.kind === 'device-hold') throw e; throw fail('network', 'No connection'); }
      if (r.ok) return r;
      var body = '';
      try { body = await r.text(); } catch (e) { /* ignore */ }
      if (r.status === 401) {
        if (attempt === 0) continue;                       /* try once more with a fresh token */
        throw fail('auth', 'OneDrive sign-in expired');
      }
      if (r.status === 403) throw fail('scope', 'The OneDrive app has no permission for files');
      if (r.status === 429 || r.status === 503) {
        var wait = retryAfter(r);
        if (wait > 60) throw fail('limit', 'OneDrive asked to slow down');
        pauseUntil = Math.max(pauseUntil, Date.now() + wait * 1000);
        await sleep(wait * 1000);
        continue;
      }
      if (r.status === 404) throw fail('notfound', 'not found');
      if (r.status === 409 || r.status === 412) throw fail('conflict', body.slice(0, 200));
      if (r.status === 410) throw fail('reset', 'gone');
      throw fail('server', 'OneDrive error ' + r.status);
    }
    throw fail('limit', 'OneDrive asked to slow down');
  }

  function graphUrl(value) {
    var u;
    try { u = new URL(value); } catch (e) { throw fail('server', 'Invalid OneDrive API URL'); }
    if (u.origin !== 'https://graph.microsoft.com' || u.username || u.password) throw fail('server', 'Unexpected OneDrive API host');
    return u.href;
  }

  function signedFileUrl(value) {
    var u;
    try { u = new URL(value); } catch (e) { throw fail('server', 'Invalid OneDrive upload URL'); }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !/(?:^|\.)(?:1drv\.com|sharepoint\.com|microsoftpersonalcontent\.com)$/.test(u.hostname)) {
      throw fail('server', 'Unexpected OneDrive file host');
    }
    return u.href;
  }

  function get(url, allowRedirect) {
    var target = graphUrl(url);
    return call(function (t) { return fetch(target, { headers: { Authorization: 'Bearer ' + t }, cache: 'no-store', redirect: allowRedirect ? 'follow' : 'error' }); });
  }

  /* Read a delta answer to its end. -> { entries, link, unnamed } */
  async function deltaRead(url) {
    var items = new Map(), entries = [], link = null, unnamed = false, guard = 0;
    while (url && guard++ < 500) {
      var j = await (await get(url)).json();
      (j.value || []).forEach(function (it) {
        var key = it.id || (it.name && it.name.toLowerCase());
        if (!key) { if (it.deleted) unnamed = true; return; }
        items.delete(key);
        items.set(key, it);
      });
      link = j['@odata.deltaLink'] || link;
      url = j['@odata.nextLink'] || null;
    }
    if (url || !link) throw fail('server', 'Incomplete OneDrive change listing');
    link = graphUrl(link);
    items.forEach(function (it) {
      var parentPath = it.parentReference && it.parentReference.path;
      if (parentPath && /(?:^|\/)(?:cloud%20files|cloud files)(?:\/|$)/i.test(parentPath)) return;
      if (it.deleted && !it.name) { unnamed = true; return; }
      if (!it.name || (!it.file && !it.deleted)) return;
      var p = dec(it.name);
      if (p && isSynced(p)) entries.push(it.deleted ? { path: p, tag: 'deleted', folder: false }
        : { path: p, tag: 'file', rev: it.eTag, modified: it.lastModifiedDateTime });
    });
    return { entries: entries, link: link, unnamed: unnamed };
  }

  /* The whole folder in one pass; the signature lets sync skip a listing that is the same as the last one. */
  async function plainList(check) {
    var devices = check === 'devices';
    var url = API + '/children?$select=name,eTag,lastModifiedDateTime,file' + (devices ? ',size,createdDateTime' : '') + '&$top=200', entries = [];
    var visited = new Set();
    while (url) {
      if (check && (visited.size >= 32 || new URL(url).pathname !== new URL(API + '/children').pathname)) throw fail('server', 'Incomplete OneDrive listing');
      if (visited.has(url)) throw fail('server', 'OneDrive repeated a listing page');
      visited.add(url);
      var j = await (await get(url)).json();
      if (check && !Array.isArray(j.value)) throw fail('server', 'Incomplete device listing');
      (j.value || []).forEach(function (it) {
        if (check && (!it || typeof it.name !== 'string' || !it.name)) throw fail('server', 'Incomplete OneDrive listing');
        if (devices && it.name && /^ultima-device-.*\.device$/i.test(it.name)) {
          if (!it.file) throw fail('server', 'Invalid device card');
          entries.push({path: '/' + it.name, rev: it.eTag, modified: it.lastModifiedDateTime, size: it.size, created: it.createdDateTime});
        }
        if (devices || !it.file || !it.name) return;
        var p = dec(it.name);
        if (p && isSynced(p)) entries.push({ path: p, tag: 'file', rev: it.eTag, modified: it.lastModifiedDateTime });
      });
      url = j['@odata.nextLink'] || null;
    }
    if (devices) return entries;
    var sig = entries.map(function (e) { return e.path.toLowerCase() + '@' + e.rev; }).sort().join('|') || 'empty';
    return { entries: entries, cursor: 'ls', full: true, sig: sig };
  }

  U.od = {
    isSynced: isSynced,
    enc: enc, dec: dec,
    deviceEntries: function () { return plainList('devices'); },
    enrollmentList: function () { return plainList('enrollment'); },
    reviewRoot: async function () {
      var row = await (await get(API + '?$select=id,folder')).json();
      if (!row?.folder || typeof row.id !== 'string' || !row.id) throw fail('server','Unreadable OneDrive app folder');
      return row.id;
    },

    /* Changes since cursor (a Microsoft delta link). No cursor: everything, and a first cursor.
       -> { entries: [{ path, tag: 'file'|'deleted', rev, modified }], cursor, full, sig? }
       If Microsoft cannot give a change list (a deleted item without a name, a refused delta), the whole folder is read instead. */
    list: async function (cursor) {
      if (cursor === 'ls') cursor = null;                    /* an older version saved this marker: start again */
      try {
        if (cursor) {
          var inc = await deltaRead(cursor);
          if (!inc.unnamed) return { entries: inc.entries, cursor: inc.link, full: false };
        }
        var all = await deltaRead(API + '/delta');
        if (all.link) return { entries: all.entries.filter(function (e) { return e.tag === 'file'; }), cursor: all.link, full: true };
      } catch (e) {
        if (e.kind === 'reset') throw e;                     /* sync starts again from a full listing */
        if (e.kind === 'network' || e.kind === 'auth' || e.kind === 'limit' || e.kind === 'scope') throw e;
        /* anything else: the plain listing below still works */
      }
      return plainList();
    },

    /* -> { rev, modified }, or null when the file does not exist. */
    meta: async function (path, expectedRoot) {
      try {
        var j = await (await get(itemUrl(path) + '?$select=eTag,lastModifiedDateTime' + (expectedRoot ? ',name,parentReference' : ''))).json();
        if (scopeOfReply(path,expectedRoot,j) === 'foreign') throw fail('protocol','OneDrive returned a different file or app folder.');
        return { rev: j.eTag, modified: j.lastModifiedDateTime };
      } catch (e) {
        if (e.kind === 'notfound') return null;
        throw e;
      }
    },

    /* Bind returned bytes to a stable revision across metadata and content reads. */
    download: async function (path, known, expectedRoot) {
      var m = known && known.rev ? known : await U.od.meta(path,expectedRoot);
      if (!m) throw fail('notfound', 'not found');
      var r = await get(itemUrl(path) + '/content', true);
      var text = isBin(path) ? await U.blob.fromBlob(new Blob([await r.arrayBuffer()], { type: 'audio/webm' })) : await r.text();
      var after = await U.od.meta(path,expectedRoot);
      if (!after || after.rev !== m.rev) throw fail('conflict', 'OneDrive file changed while reading');
      return { text: text, rev: m.rev, modified: m.modified };
    },

    /* Write only if the file is still at rev (rev empty = only if it does not exist yet).
       Microsoft refuses with kind 'conflict' instead of overwriting. An update up to 4 MB is one PUT; a new or larger file uses an upload session.
       -> { rev, modified } */
    upload: async function (path, text, rev, fresh, expectedRoot) {
      return upload(path, text, rev, scopedDispatch(fresh), expectedRoot);
    },
    writeDevice: function (path, text, rev, check) {
      if (!/^\/ultima-device-[a-f0-9]{32}\.device$/.test(path)) throw fail('scope', 'Invalid device path');
      return upload(path, text, rev, check);
    },

    removeDevice: async function (path, rev, check) {
      if (!/^\/ultima-device-[a-f0-9]{32}\.device$/.test(path) || !rev) throw fail('scope', 'Invalid device removal');
      return remove(path, rev, check);
    },

    /* Delete only if the file is still at rev. */
    remove: async function (path, rev, fresh) { return remove(path, rev, scopedDispatch(fresh)); }
  };

  function scopedDispatch(fresh) {
    var device = U.devices.dispatchGuard();
    return fresh ? async function (stage) {
      await device();
      await fresh(stage);
      device.assertScope();
    } : device;
  }

  function scopeOfReply(path,expectedRoot,body) {
    if (!expectedRoot) return undefined;
    var name = body?.name, parent = body?.parentReference?.id;
    if (name != null && name !== enc(path) || parent != null && parent !== expectedRoot) return 'foreign';
    return name && parent ? 'exact' : 'ambiguous';
  }
  function uploadReply(path,expectedRoot,body) {
    var scope = scopeOfReply(path,expectedRoot,body);
    if (scope === 'foreign') throw fail('protocol','OneDrive confirmed a different file or app folder.');
    var result = { rev:body.eTag,modified:body.lastModifiedDateTime,hash:body.hashes?.sha256Hex || null };
    if (expectedRoot) result.scope = scope;
    return result;
  }

  async function remove(path, rev, check) {
    await call(async function (t) {
      await check();
      var h = { Authorization: 'Bearer ' + t };
      if (rev) h['If-Match'] = rev;
      return fetch(itemUrl(path), { method: 'DELETE', headers: h });
    });
    return {};
  }

  async function upload(path, text, rev, check, expectedRoot) {
    var bytes = isBin(path) ? U.blob.toBytes(text) : new TextEncoder().encode(text), total = bytes.length, last = null;
    if (rev && total <= SIMPLE) {          /* an update: one request. A new file keeps the upload session, which refuses to overwrite. */
      var jr = await (await call(async function (t) {
        await check();
        var h = { Authorization: 'Bearer ' + t, 'Content-Type': 'text/plain' };
        h['If-Match'] = rev;
        return fetch(itemUrl(path) + '/content?@microsoft.graph.conflictBehavior=replace', { method: 'PUT', headers: h, body: bytes });
      })).json();
      return uploadReply(path,expectedRoot,jr);
    }
    if (!total) throw fail('empty-file', 'Empty file');
    var item = { '@microsoft.graph.conflictBehavior': rev ? 'replace' : 'fail' };
    var s = await (await call(async function (t) {
      await check('session');
      var h = { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
      if (rev) h['If-Match'] = rev;
      return fetch(itemUrl(path) + '/createUploadSession', { method: 'POST', headers: h, body: JSON.stringify({ item: item }) });
    })).json();
    var uploadUrl = signedFileUrl(s.uploadUrl);
    for (var from = 0; from < total; from += CHUNK) {
      var to = Math.min(from + CHUNK, total);
      var r;
      await check('payload');
      try {
        /* the upload address is already signed: no Authorization header here */
        r = await fetch(uploadUrl, {
          method: 'PUT', redirect: 'error', credentials: 'omit', headers: { 'Content-Range': 'bytes ' + from + '-' + (to - 1) + '/' + total }, body: bytes.slice(from, to)
        });
      } catch (e) { throw fail('network', 'No connection'); }
      if (r.status === 412 || r.status === 409) throw fail('conflict', 'changed');
      if (r.status === 404) throw fail('notfound', 'not found');
      if (r.status === 429 || r.status === 503) throw fail('limit', 'OneDrive asked to slow down');
      if (!r.ok) throw fail('server', 'OneDrive error ' + r.status);
      if (to >= total) last = await r.json();
    }
    if (!last) throw fail('server', 'OneDrive gave no answer');
    return uploadReply(path,expectedRoot,last);
  }

  U.session.add({ id: 'od', name: 'OneDrive', auth: U.odAuth, api: U.od });
})();
