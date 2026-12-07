/* Ultima OneDrive file layer. One of the stores (see remotes.js). Same calls as dropbox.js.
   Small functions over the Microsoft Graph API. No library. Used only by sync.js.
   Files live in the app's own folder (Graph "approot": Apps/<app name> in OneDrive), all in that one folder:
   "/lists/groceries.json" is stored as "lists~groceries.json" (a "/" becomes "~"; characters OneDrive does not allow,
   and "%" and "~" themselves, become "%XX"). Only ".json" files are synced. Text only.

   Every call goes through call(), which:
   - refreshes the token once on a 401,
   - waits and retries when Microsoft says "too many requests" (429, 503),
   - turns failures into an Error with a .kind: network, auth, scope, limit, conflict, notfound, reset, api, server.

   A file's version (rev) is its eTag. Writes send it back (If-Match), so Microsoft refuses instead of overwriting. */
(function () {
  'use strict';
  var U = window.Ultima;
  var API = 'https://graph.microsoft.com/v1.0/me/drive/special/approot';
  var CHUNK = 12 * 327680;                                  /* 3.75 MiB: must be a multiple of 320 KiB */

  function fail(kind, msg) { var e = new Error(msg || kind); e.kind = kind; return e; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function isSynced(path) { return /\.json$/i.test(path); }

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
  async function call(make) {
    for (var attempt = 0; attempt < 4; attempt++) {
      var tok = await U.odAuth.token(attempt > 0);
      if (!tok) throw fail('auth', 'Not signed in');
      var r;
      try { r = await make(tok); } catch (e) { throw fail('network', 'No connection'); }
      if (r.ok) return r;
      var body = '';
      try { body = await r.text(); } catch (e) { /* ignore */ }
      if (r.status === 401) {
        if (attempt === 0) continue;                       /* try once more with a fresh token */
        throw fail('auth', 'OneDrive sign-in expired');
      }
      if (r.status === 403) throw fail('scope', 'The OneDrive app has no permission for files');
      if (r.status === 429 || r.status === 503) {
        var wait = +r.headers.get('Retry-After') || 5;
        if (wait > 60) throw fail('limit', 'OneDrive asked to slow down');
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

  function get(url) {
    return call(function (t) { return fetch(url, { headers: { Authorization: 'Bearer ' + t }, cache: 'no-store' }); });
  }

  U.od = {
    isSynced: isSynced,
    enc: enc, dec: dec,

    /* Everything in the folder, every time (one request for up to 200 files).
       -> { entries: [{ path, tag: 'file', rev, modified }], cursor, full: true, sig }
       sig changes whenever any file is added, changed or removed, so sync can skip a listing that is the same as the last one. */
    list: async function () {
      var url = API + '/children?$select=name,eTag,lastModifiedDateTime,file&$top=200', entries = [];
      try {
        while (url) {
          var j = await (await get(url)).json();
          (j.value || []).forEach(function (it) {
            if (!it.file) return;
            var p = dec(it.name);
            if (p && isSynced(p)) entries.push({ path: p, tag: 'file', rev: it.eTag, modified: it.lastModifiedDateTime });
          });
          url = j['@odata.nextLink'] || null;
        }
      } catch (e) {
        if (e.kind !== 'notfound') throw e;
        entries = [];
      }
      var sig = entries.map(function (e) { return e.path.toLowerCase() + '@' + e.rev; }).sort().join('|') || 'empty';
      return { entries: entries, cursor: 'ls', full: true, sig: sig };
    },

    /* -> { rev, modified }, or null when the file does not exist. */
    meta: async function (path) {
      try {
        var j = await (await get(itemUrl(path) + '?$select=eTag,lastModifiedDateTime')).json();
        return { rev: j.eTag, modified: j.lastModifiedDateTime };
      } catch (e) {
        if (e.kind === 'notfound') return null;
        throw e;
      }
    },

    /* -> { text, rev, modified }. The version is read first: if the file changes in between, the next pull just reads it again. */
    download: async function (path) {
      var m = await U.od.meta(path);
      if (!m) throw fail('notfound', 'not found');
      var r = await get(itemUrl(path) + '/content');
      return { text: await r.text(), rev: m.rev, modified: m.modified };
    },

    /* Write only if the file is still at rev (rev empty = only if it does not exist yet).
       Microsoft refuses with kind 'conflict' instead of overwriting. Always an upload session: it takes any size and honours If-Match.
       -> { rev, modified } */
    upload: async function (path, text, rev) {
      var item = { '@microsoft.graph.conflictBehavior': rev ? 'replace' : 'fail' };
      var s = await (await call(function (t) {
        var h = { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
        if (rev) h['If-Match'] = rev;
        return fetch(itemUrl(path) + '/createUploadSession', { method: 'POST', headers: h, body: JSON.stringify({ item: item }) });
      })).json();
      var bytes = new TextEncoder().encode(text), total = bytes.length, last = null;
      for (var from = 0; from < total; from += CHUNK) {
        var to = Math.min(from + CHUNK, total);
        var r;
        try {
          /* the upload address is already signed: no Authorization header here */
          r = await fetch(s.uploadUrl, {
            method: 'PUT', headers: { 'Content-Range': 'bytes ' + from + '-' + (to - 1) + '/' + total }, body: bytes.slice(from, to)
          });
        } catch (e) { throw fail('network', 'No connection'); }
        if (r.status === 412 || r.status === 409) throw fail('conflict', 'changed');
        if (r.status === 404) throw fail('notfound', 'not found');
        if (r.status === 429 || r.status === 503) throw fail('limit', 'OneDrive asked to slow down');
        if (!r.ok) throw fail('server', 'OneDrive error ' + r.status);
        if (to >= total) last = await r.json();
      }
      if (!last) throw fail('server', 'OneDrive gave no answer');
      return { rev: last.eTag, modified: last.lastModifiedDateTime };
    },

    /* Delete only if the file is still at rev. */
    remove: async function (path, rev) {
      await call(function (t) {
        var h = { Authorization: 'Bearer ' + t };
        if (rev) h['If-Match'] = rev;
        return fetch(itemUrl(path), { method: 'DELETE', headers: h });
      });
      return {};
    }
  };

  U.session.add({ id: 'od', name: 'OneDrive', auth: U.odAuth, api: U.od });
})();
