/* Ultima Dropbox file layer. One of the stores (see remotes.js).
   Small functions over the Dropbox HTTP API. No library. Used only by sync.js.
   Paths are relative to the app folder ("/lists/groceries.json"). The Dropbox key is app-folder only,
   so the app folder is Dropbox's root for us.
   Only ".json" files are synced. Audio (".webm") is read and written by audio.js through download and upload, never listed.

   Every call goes through call(), which:
   - refreshes the token once on a 401,
   - waits and retries when Dropbox says "too many requests" (429),
   - turns failures into an Error with a .kind: network, auth, scope, limit, conflict, notfound, reset, api, server. */
(function () {
  'use strict';
  var U = window.Ultima;
  var ROOT = '';

  var { fail, sleep, retryAfter } = U.remoteTransport;
  function isSynced(path) { return !/^\/cloud files(?:\/|$)/i.test(path) && /\.json$/i.test(path); }
  function isBin(path) { return /\.webm$/i.test(path); }

  /* The Dropbox-API-Arg header must be plain ASCII: escape everything else. */
  function argHeader(o) {
    return JSON.stringify(o).replace(/[\u007f-\uffff]/g, function (c) {
      return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
    });
  }

  /* make(token) returns a fetch promise. Resolves with the Response when it is ok. */
  var pauseUntil = 0;                                        /* set when the store says slow down: every request waits, not only the one that was told */
  async function call(make) {
    for (var attempt = 0; attempt < 4; attempt++) {
      var hold = pauseUntil - Date.now();
      if (hold > 0) await sleep(hold);
      var tok = await U.dbxAuth.token(attempt > 0);
      if (!tok) throw fail('auth', 'Not signed in');
      var r;
      try { r = await make(tok); } catch (e) { if (e.kind === 'device-hold') throw e; throw fail('network', 'No connection'); }
      if (r.ok) return r;
      var body = '';
      try { body = await r.text(); } catch (e) { /* ignore */ }
      if (r.status === 401) {
        if (/missing_scope/.test(body)) throw fail('scope', 'The Dropbox app has no permission for files');
        if (attempt === 0) continue;                       /* try once more with a fresh token */
        throw fail('auth', 'Dropbox sign-in expired');
      }
      if (r.status === 429) {
        var wait = retryAfter(r);
        if (wait > 60) throw fail('limit', 'Dropbox asked to slow down');
        pauseUntil = Math.max(pauseUntil, Date.now() + wait * 1000);
        await sleep(wait * 1000);
        continue;
      }
      if (r.status === 409 && /too_many_write_operations/.test(body)) {   /* several writes at once in one folder: wait a moment and retry */
        pauseUntil = Math.max(pauseUntil, Date.now() + 1000);
        continue;
      }
      if (r.status === 409) {
        var kind = /reset/.test(body) ? 'reset' : /conflict/.test(body) ? 'conflict' : /not_found/.test(body) ? 'notfound' : 'api';
        throw fail(kind, body.slice(0, 200));
      }
      throw fail('server', 'Dropbox error ' + r.status);
    }
    throw fail('limit', 'Dropbox asked to slow down');
  }

  function rpc(endpoint, arg, check) {
    return call(async function (t) {
      if (check) await check();
      return fetch('https://api.dropboxapi.com/2/' + endpoint, {
        method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(arg)
      });
    }).then(function (r) { return r.json(); });
  }

  function syncWriteGuard(extra) {
    var check = U.devices.dispatchGuard();
    if (!extra) return check;
    return async function () { await check(); await extra(); check.assertScope(); };
  }

  U.dbx = {
    root: ROOT,
    isSynced: isSynced,

    /* Changes since cursor (everything when cursor is empty).
       -> { entries: [{ path, tag: 'file'|'deleted'|'shadow', folder, rev, modified }], cursor, full }
       A DeletedMetadata entry covers its own path and any descendants if it was a folder.
       A FolderMetadata at a file-shaped path replaces the file, not the folder's children. */
    enrollmentList: function () { return U.dbx.list(null, true); },
    list: async function (cursor, enrollment) {
      var j;
      try {
        j = cursor ? await rpc('files/list_folder/continue', { cursor: cursor })
                   : await rpc('files/list_folder', { path: ROOT, recursive: true, include_deleted: !enrollment });
      } catch (e) {
        if (!enrollment && e.kind === 'notfound' && !cursor) return { entries: [], cursor: null, full: true };
        throw e;
      }
      var all = [], visited = new Set();
      for (;;) {
        if (!Array.isArray(j.entries) || !j.cursor) throw fail('server', 'Incomplete Dropbox change listing');
        if (enrollment && (typeof j.has_more !== 'boolean' || visited.size >= 32)) throw fail('server', 'Incomplete Dropbox listing');
        if (j.has_more && visited.has(j.cursor)) throw fail('server', 'Dropbox repeated a listing page');
        j.entries.forEach(function (entry) { all.push(entry); });
        if (!j.has_more) break;
        visited.add(j.cursor);
        j = await rpc('files/list_folder/continue', { cursor: j.cursor });
      }
      var entries = [];
      all.forEach(function (e) {
        var path = e.path_display || e.path_lower;
        if (!path || /^\/(?:cloud files(?:\/|$)|ultima-device-[a-f0-9]{32}\.device$)/i.test(path)) return;
        if (e['.tag'] === 'file') entries.push(isSynced(path)
          ? { path: path, tag: 'file', rev: e.rev, modified: e.server_modified }
          : { path: path, tag: 'shadow' });  // non-app file can still replace a folder
        else if (e['.tag'] === 'deleted') entries.push({ path: path, tag: 'deleted', folder: true });
        else if (e['.tag'] === 'folder' && isSynced(path)) entries.push({ path: path, tag: 'deleted', folder: false });
      });
      return { entries: entries, cursor: j.cursor, full: !cursor };
    },

    /* Dropbox's change channel: one hanging request that answers the moment something under the root
       changes (or after `timeout` seconds). The documented replacement for rapid polling, and the only
       call that takes no token. -> { changes: bool, backoff?: seconds } */
    longpoll: async function (cursor, timeout, signal) {
      var r;
      try {
        r = await fetch('https://notify.dropboxapi.com/2/files/list_folder/longpoll', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal,
          body: JSON.stringify({ cursor: cursor, timeout: timeout || 120 })
        });
      } catch (e) { throw fail('network', 'No connection'); }
      if (!r.ok) throw fail(r.status === 429 ? 'limit' : 'server', 'longpoll failed: ' + r.status);
      return r.json();
    },

    /* -> { text, rev, modified } */
    download: async function (path) {
      var r = await call(function (t) {
        return fetch('https://content.dropboxapi.com/2/files/download', {
          method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': argHeader({ path: ROOT + path }) }
        });
      });
      var m = JSON.parse(r.headers.get('Dropbox-API-Result') || '{}');
      if (isBin(path)) return { text: await U.blob.fromBlob(new Blob([await r.arrayBuffer()], { type: 'audio/webm' })), rev: m.rev, modified: m.server_modified };
      return { text: await r.text(), rev: m.rev, modified: m.server_modified };
    },

    /* Write only if the file is still at rev (rev empty = only if it does not exist yet).
       Dropbox refuses with kind 'conflict' instead of overwriting. -> { rev, modified } */
    upload: async function (path, text, rev, extra) {
      return upload(path, text, rev, syncWriteGuard(extra));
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
    remove: async function (path, rev, extra) { return remove(path, rev, syncWriteGuard(extra)); },

    /* -> { rev, modified }, or null when the file does not exist. */
    meta: async function (path) {
      try {
        var m = await rpc('files/get_metadata', { path: ROOT + path });
        return m['.tag'] === 'file' ? { rev: m.rev, modified: m.server_modified } : null;
      } catch (e) {
        if (e.kind === 'notfound') return null;
        throw e;
      }
    }
  };

  function remove(path, rev, check) {
    var a = { path: ROOT + path };
    if (rev) a.parent_rev = rev;
    return rpc('files/delete_v2', a, check);
  }

  async function upload(path, text, rev, check) {
    var arg = { path: ROOT + path, mode: rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' }, autorename: false, mute: true };
    /* Content uploads must distinguish a new create from an existing identical
       file. Keep deletion-marker, device-record and audio transport unchanged. */
    var content = isSynced(path);
    if (!rev && content) arg.strict_conflict = true;
    var r = await call(async function (t) {
      await check();
      return fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': argHeader(arg), 'Content-Type': 'application/octet-stream' },
        body: isBin(path) ? U.blob.toBytes(text) : text
      });
    });
    var m = await r.json();
    var ack = { rev: m.rev, modified: m.server_modified, hash: m.content_hash || null };
    if (content) {
      /* Verify that the provider stored this content at the exact requested path. */
      ack.path = typeof m.path_lower === 'string' ? m.path_lower : null;
      ack.pathExact = !!ack.path && ack.path.toLowerCase() === String(arg.path).toLowerCase();
    }
    return ack;
  }

  U.session.add({ id: 'dbx', name: 'Dropbox', auth: U.dbxAuth, api: U.dbx });
})();
