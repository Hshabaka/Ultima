/* Generated in order by build/release_manifest.py; edit the source modules. */
;
/* js/cloudfiles.js */
/* Private binary attachments. Provider bytes never go through U.data or through the other provider.
   Storage is limited to each provider's Ultima app folder. Only stable item IDs go into a link. */
(function () {
  'use strict';
  var U = window.Ultima, FOLDER = 'Cloud files', MARKER = '.ultima-file';
  var MS = 'https://graph.microsoft.com/v1.0/me/drive', DB = 'https://api.dropboxapi.com/2/', CONTENT = 'https://content.dropboxapi.com/2/';
  var DB_CHUNK = U.fileSizePolicy.dropboxChunkBytes, OD_CHUNK = U.fileSizePolicy.oneDriveChunkBytes;
  var LIST_PATH = '/cloud files';

  function err(kind, msg) { var e = new Error(msg); e.kind = kind; return e; }
  function safeName(input) {
    var n = String(input || '').replace(/[\u0000-\u001f"*:<>?\\/|#%]/g, '_').trim().replace(/[. ]+$/, '');
    if (!n || n === '.' || /^~\$/.test(n) || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(n)) n = '_' + (n || 'file');
    if (n.length > 180) throw err('name', 'File name is too long. Rename it and try again.');
    /* A .json uploaded on an updated client cannot look like a note to an older Dropbox delta reader. */
    return /\.json$/i.test(n) || n.endsWith(MARKER) ? n + MARKER : n;
  }
  function display(n) { return n.endsWith(MARKER) ? n.slice(0, -MARKER.length) : n; }
  /* Split a display name for the rename dialog: the editable base and the extension beside it.
     A leading dot (".gitignore") or a trailing one ("notes.") stays part of the base. */
  function splitName(name) {
    var n = String(name || ''), dot = n.lastIndexOf('.');
    if (dot <= 0 || dot === n.length - 1) return { base: n, ext: '' };
    return { base: n.slice(0, dot), ext: n.slice(dot + 1) };
  }
  function encoded(x) { return encodeURIComponent(x); }
  function dbArg(x) { return JSON.stringify(x).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'); }); }

  async function request(url, opts) {
    try { return await fetch(url, opts); } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw err('network', 'Could not reach the cloud. Check your connection and try again.');
    }
  }
  async function checked(r) {
    if (r.ok) return r;
    var j = await r.json().catch(function () { return {}; });
    var summary = j.error_summary || (j.error && j.error.code) || '';
    if (r.status === 401) throw err('auth', 'Sign in to this cloud account again.');
    if (r.status === 403) throw err('scope', 'This account does not allow this file action.');
    if (r.status === 404 || /not_found/i.test(summary)) throw err('notfound', 'Cloud file not found.');
    if (r.status === 507 || /insufficient_space|quota/i.test(summary)) throw err('quota', 'This cloud account is out of space.');
    if (r.status === 413 || /too_large|sizeLimit/i.test(summary)) throw err('limit', 'This file exceeds a provider limit.');
    if (r.status === 409 || r.status === 412) throw err('conflict', 'The file already exists or changed. Refresh and try again.');
    if (r.status === 429 || r.status === 503) throw err('limit', 'The cloud provider is busy. Try again later.');
    throw err('cloud', 'Cloud file request failed (' + r.status + ').');
  }
  async function authFetch(provider, url, opts, checkAccount) {
    var write = provider === 'od' ? opts.method && opts.method !== 'GET' : /\/files\/(?:create_folder_v2|move_v2|delete_v2|upload_session\/)/.test(url);
    if (checkAccount) checkAccount();
    var R = U.session.get(provider);
    if (!R || !R.auth.signedIn()) throw err('auth', 'Connect ' + (provider === 'od' ? 'OneDrive' : 'Dropbox') + ' in Settings first.');
    var dispatch = write && (checkAccount && checkAccount.dispatch || U.devices.dispatchGuard());
    for (var i = 0; i < 2; i++) {
      var secret = await R.auth.token(i > 0);
      if (checkAccount) checkAccount();
      if (!secret) throw err('auth', 'Sign in to this cloud account again.');
      if (dispatch) {
        await dispatch();
        if(U.generationRuntime.usesGeneration()) {await U.generationRuntime.requireLegacy();dispatch.assertScope();if(checkAccount)checkAccount();}
      }
      var headers = new Headers(opts.headers); headers.set('Authorization', 'Bearer ' + secret);
      var r = await request(url, Object.assign({ redirect: 'error' }, opts, { headers: headers }));
      if (r.status !== 401 || i) return r;
    }
  }
  function bindWrite(checkAccount) {
    var dispatch = U.devices.dispatchGuard();
    function same() { if (checkAccount) checkAccount(); dispatch.assertScope(); }
    same.dispatch = dispatch;
    return same;
  }
  async function dbRpc(endpoint, data, checkAccount) {
    var r = await authFetch('dbx', DB + 'files/' + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }, checkAccount);
    return (await checked(r)).json();
  }
  function dbContent(endpoint, args, blob, signal, checkAccount) {
    var h = { 'Dropbox-API-Arg': dbArg(args) };
    if (blob) h['Content-Type'] = 'application/octet-stream';
    return authFetch('dbx', CONTENT + 'files/' + endpoint, { method: 'POST', headers: h, body: blob, signal: signal }, checkAccount);
  }
  async function odReq(path, opts, checkAccount) {
    return checked(await authFetch('od', MS + path, Object.assign({ cache: 'no-store' }, opts || {}), checkAccount));
  }
  function json(method, value, signal) { return { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value), signal: signal }; }
  function odJson(path, opts, checkAccount) { return odReq(path, opts, checkAccount).then(function (r) { return r.json(); }); }
  function odItem(id) { return '/items/' + encoded(id); }
  function ref(provider, m) {
    var rev = provider === 'od' ? m.eTag : m.rev;
    if (!m.id || typeof m.name !== 'string' || !Number.isSafeInteger(m.size) || m.size < 0 || !rev) throw err('cloud', 'The provider did not return a complete file record.');
    return { provider: provider, id: m.id, name: display(m.name), size: m.size, rev: rev };
  }

  async function dbFolder(create, checkAccount) {
    var m;
    try { m = await dbRpc('get_metadata', { path: '/' + FOLDER }, checkAccount); }
    catch (e) {
      if (e.kind !== 'notfound') throw e;
      if (!create) return false;
      try { m = (await dbRpc('create_folder_v2', { path: '/' + FOLDER, autorename: false }, checkAccount)).metadata; }
      catch (x) { if (x.kind !== 'conflict') throw x; m = await dbRpc('get_metadata', { path: '/' + FOLDER }, checkAccount); }
      /* create_folder_v2 returns FolderMetadata without a union tag. */
      if (m && !m['.tag'] && m.id) return true;
    }
    if (!m || m['.tag'] !== 'folder') throw err('conflict', 'A file is already named Cloud files. Rename it in Dropbox first.');
    return true;
  }
  async function odFolder(create, checkAccount) {
    var root = await odJson('/special/approot?$select=id', null, checkAccount), m;
    if (!root.id) throw err('scope', 'Could not open the Ultima app folder.');
    var child = odItem(root.id) + ':/' + encoded(FOLDER) + ':';
    try { m = await odJson(child + '?$select=id,folder', null, checkAccount); }
    catch (e) {
      if (e.kind !== 'notfound') throw e;
      if (!create) return null;
      try { m = await odJson(odItem(root.id) + '/children', json('POST', { name: FOLDER, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }), checkAccount); }
      catch (x) { if (x.kind !== 'conflict') throw x; m = await odJson(child + '?$select=id,folder', null, checkAccount); }
    }
    if (!m || !m.id || !m.folder) throw err('conflict', 'A file is already named Cloud files. Rename it in OneDrive first.');
    return m.id;
  }
  function dbIsFile(m) { return m && m['.tag'] === 'file' && typeof m.path_lower === 'string' && m.path_lower.startsWith(LIST_PATH + '/'); }
  async function listDropbox() {
    if (!(await dbFolder(false))) return [];
    var j = await dbRpc('list_folder', { path: '/' + FOLDER, recursive: false }), all = [];
    while (true) {
      (j.entries || []).filter(dbIsFile).forEach(function (m) { all.push(ref('dbx', m)); });
      if (!j.has_more) return all;
      j = await dbRpc('list_folder/continue', { cursor: j.cursor });
    }
  }
  async function listOneDrive() {
    var folder = await odFolder(false), all = [];
    if (!folder) return all;
    var next = MS + odItem(folder) + '/children?$select=id,name,size,eTag,file&$top=200';
    while (next) {
      var u = new URL(next);
      if (u.origin !== 'https://graph.microsoft.com' || !u.pathname.startsWith('/v1.0/')) throw err('cloud', 'Unexpected OneDrive listing URL.');
      var j = await (await checked(await authFetch('od', u.href, { cache: 'no-store' }))).json();
      (j.value || []).forEach(function (m) { if (m.file) all.push(ref('od', m)); });
      next = j['@odata.nextLink'];
    }
    return all;
  }
  async function metadata(item, checkAccount) {
    if (!item || typeof item.id !== 'string' || !item.id) throw err('file', 'Invalid cloud file reference.');
    var m;
    if (item.provider === 'dbx' && /^id:[^/]+$/.test(item.id)) {
      m = await dbRpc('get_metadata', { path: item.id }, checkAccount);
      if (!dbIsFile(m) || m.id !== item.id) throw err('scope', 'This file is outside the Ultima Cloud files folder.');
    } else if (item.provider === 'od') {
      var folder = await odFolder(false, checkAccount);
      if (!folder) throw err('notfound', 'Cloud file not found.');
      m = await odJson(odItem(item.id) + '?$select=id,name,size,eTag,file,parentReference', null, checkAccount);
      if (!m.file || m.id !== item.id || !m.parentReference || m.parentReference.id !== folder) throw err('scope', 'This file is outside the Ultima Cloud files folder.');
    } else throw err('file', 'Invalid cloud file reference.');
    return ref(item.provider, m);
  }

  async function uploadDropbox(file, name, progress, signal, checkAccount) {
    await dbFolder(true, checkAccount);
    var first = file.slice(0, DB_CHUNK), off = first.size;
    var j = await (await checked(await dbContent('upload_session/start', { close: false }, first, signal, checkAccount))).json();
    if (!j.session_id) throw err('cloud', 'Dropbox did not open an upload session.');
    if (progress && off < file.size) progress(off, file.size);
    while (off + DB_CHUNK < file.size) {
      await checked(await dbContent('upload_session/append_v2', { close: false, cursor: { session_id: j.session_id, offset: off } }, file.slice(off, off + DB_CHUNK), signal, checkAccount));
      off += DB_CHUNK; if (progress) progress(off, file.size);
    }
    var commit = { path: '/' + FOLDER + '/' + name, mode: { '.tag': 'add' }, autorename: false, mute: true, strict_conflict: true };
    var m = await (await checked(await dbContent('upload_session/finish', { cursor: { session_id: j.session_id, offset: off }, commit: commit }, file.slice(off), signal, checkAccount))).json();
    if (m.size !== file.size || !dbIsFile(Object.assign({ '.tag': 'file' }, m))) throw err('cloud', 'Could not verify the uploaded Dropbox file.');
    return ref('dbx', m);
  }
  function verifiedUploadUrl(value, what) {
    var u;
    try { u = new URL(value); } catch (e) { throw err('cloud', what === 'download' ? 'OneDrive did not return a download address.' : 'OneDrive did not open an upload session.'); }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !/(?:^|\.)(?:1drv\.com|sharepoint\.com|microsoftpersonalcontent\.com)$/.test(u.hostname)) throw err('cloud', what === 'download' ? 'OneDrive returned an unexpected download host.' : 'OneDrive returned an unexpected upload host.');
    return u.href;
  }
  async function uploadOneDrive(file, name, progress, signal, checkAccount) {
    var folder = await odFolder(true, checkAccount), base = odItem(folder) + ':/' + encoded(name) + ':', m;
    if (!file.size) {
      m = await odJson(base + '/content?@microsoft.graph.conflictBehavior=fail', { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'If-None-Match': '*' }, body: file, signal: signal }, checkAccount);
    } else {
      var q = await odJson(base + '/createUploadSession', json('POST', { item: { '@microsoft.graph.conflictBehavior': 'fail' } }, signal), checkAccount);
      var url = verifiedUploadUrl(q.uploadUrl);
      for (var off = 0; off < file.size; off += OD_CHUNK) {
        var to = Math.min(off + OD_CHUNK, file.size);
        if (checkAccount) checkAccount();
        await checkAccount.dispatch();
        if(U.generationRuntime.usesGeneration()) {await U.generationRuntime.requireLegacy();checkAccount();}
        var r = await checked(await request(url, { method: 'PUT', redirect: 'error', credentials: 'omit', signal: signal, headers: { 'Content-Range': 'bytes ' + off + '-' + (to - 1) + '/' + file.size }, body: file.slice(off, to) }));
        var result = await r.json();
        if (to === file.size && (r.status === 200 || r.status === 201)) m = result;
        else if (r.status !== 202 || !(result.nextExpectedRanges || []).some(function (range) { return parseInt(range, 10) === to; })) throw err('cloud', 'OneDrive did not confirm the next part of this upload.');
        if (progress && to < file.size) progress(to, file.size);
      }
    }
    if (!m || !m.file || m.size !== file.size) throw err('cloud', 'Could not verify the uploaded OneDrive file.');
    return ref('od', m);
  }
  U.cloudFiles = {
    splitName: splitName,
    list: function (provider) {
      if (provider === 'dbx') return listDropbox();
      if (provider === 'od') return listOneDrive();
      return Promise.reject(err('file', 'Unknown cloud provider.'));
    },
    metadata: metadata,
    upload: async function (provider, file, progress, signal, checkAccount) {
      if (checkAccount) checkAccount();
      checkAccount = bindWrite(checkAccount);
      if (!(file instanceof Blob) || !file.name) throw err('file', 'Choose a file first.');
      var name = safeName(file.name), m;
      if (signal && signal.aborted) throw new DOMException('Upload cancelled', 'AbortError');
      if (provider === 'dbx') m = await uploadDropbox(file, name, progress, signal, checkAccount);
      else if (provider === 'od') m = await uploadOneDrive(file, name, progress, signal, checkAccount);
      else throw err('file', 'Unknown cloud provider.');
      if (progress) progress(file.size, file.size);
      return m;
    },
    download: async function (item, signal) {
      var m = await metadata(item), r;
      if (m.provider === 'dbx') r = await checked(await dbContent('download', { path: 'rev:' + m.rev }, undefined, signal));
      else {
        /* No $select here: a selected item answer drops @microsoft.graph.downloadUrl, the full one carries it. */
        var raw = await odJson(odItem(m.id));
        if (raw.eTag !== m.rev) throw err('conflict', 'The OneDrive file changed. Try again.');
        var dl = raw['@microsoft.graph.downloadUrl'];
        if (dl) r = await checked(await request(verifiedUploadUrl(dl, 'download'), { redirect: 'error', credentials: 'omit', signal: signal, cache: 'no-store' }));
        /* Older answers without the address: read the bytes straight from Graph (same call the note sync uses). */
        else r = await checked(await authFetch('od', MS + odItem(m.id) + '/content', { redirect: 'follow', signal: signal, cache: 'no-store' }));
      }
      var blob = await r.blob();
      if (blob.size !== m.size) throw err('cloud', 'The download is incomplete. Try again.');
      return { item: m, blob: blob };
    },
    /* Rename in the cloud and report the fresh reference (the version changes with the name).
       The stored link's version must not gate this: OneDrive rotates eTags on its own background
       metadata updates, so that check blocked every old link. The write is still protected - it
       carries If-Match with the just-read version, so a real change between read and write fails. */
    rename: async function (item, name, checkAccount) {
      checkAccount = bindWrite(checkAccount);
      var m = await metadata(item, checkAccount);
      if (checkAccount) checkAccount();
      var target = safeName(name);
      if (display(target) === m.name) return m;
      if (m.name !== item.name) {
        var changed = err('rename-stale', 'The cloud file name changed after this dialog opened. Review the current name before renaming.');
        changed.current = m; throw changed;
      }
      var out;
      if (m.provider === 'dbx') {
        var mv = await dbRpc('move_v2', { from_path: m.id, to_path: '/' + FOLDER + '/' + target, autorename: false }, checkAccount);
        out = mv && mv.metadata ? mv.metadata : mv;
        if (!dbIsFile(out)) throw err('cloud', 'Could not verify the renamed Dropbox file.');
      } else {
        var opts = json('PATCH', { name: target });
        opts.headers['If-Match'] = m.rev;
        out = await odJson(odItem(m.id), opts, checkAccount);
        if (!out || !out.file || !out.name) throw err('cloud', 'Could not verify the renamed OneDrive file.');
      }
      return ref(m.provider, out);
    },
    /* Delete the cloud original. Same rule as rename: the write carries the just-read version
       (If-Match / parent_rev), so a genuinely changed file is caught at the provider instead of
       every old link being refused. */
    remove: async function (item) {
      var checkAccount = bindWrite(), m = await metadata(item, checkAccount);
      if (m.provider === 'dbx') await dbRpc('delete_v2', { path: m.id, parent_rev: m.rev }, checkAccount);
      else await odReq(odItem(m.id), { method: 'DELETE', headers: { 'If-Match': m.rev } }, checkAccount);
    },
    /* Bulk deletion pins the checked version and account before each request. */
    removeReviewed: async function (item, checkAccount) {
      checkAccount = bindWrite(checkAccount);
      var m = await metadata(item, checkAccount);
      checkAccount();
      if (m.rev !== item.rev || m.name !== item.name || m.size !== item.size) throw err('conflict', 'A selected cloud file changed. Open Delete again.');
      if (m.provider === 'dbx') await dbRpc('delete_v2', { path: m.id, parent_rev: m.rev }, checkAccount);
      else await odReq(odItem(m.id), { method: 'DELETE', headers: { 'If-Match': m.rev } }, checkAccount);
    }
  };
})();
;
/* js/format.js */
/* Ultima file format versioning (see FORMAT.md for the written specification).
   Every JSON file the app writes carries "v": the format version of that file.
   This module is the one place that knows the version this build writes (FMT) and
   the never-downgrade rule: a file whose v is newer than FMT is read-only here.
   It may be read, synced and exported exactly as stored, and a newer copy may be
   restored over an older one, but no edit, delete or older restore may rewrite it
   at FMT and lose keys this build does not understand. The rule is enforced in
   the data API (sync.js changeFile), the one door every view writes through,
   so no writer can forget it. Pure functions, no DOM, no store. */
(function () {
  'use strict';
  var U = window.Ultima;

  var FMT = 1;                 // the format version this build writes

  /* The v of a stored file's text (or an already-parsed object).
     0 = no usable v: written before versions existed, or unreadable. Both load
     with v1 rules and are stamped v:FMT on their next ordinary edit. */
  function version(text) {
    var n = text;
    if (typeof text === 'string') {
      try { n = JSON.parse(text); } catch (e) { return 0; }
    }
    if (!n || typeof n !== 'object' || Array.isArray(n)) return 0;
    var v = +n.v;
    return isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  function isNewer(text) { return version(text) > FMT; }

  /* The one refusal wording, so every surface says the same thing. */
  function refusal(path, v) {
    var e = new Error('"' + String(path || 'This file').replace(/^\//, '') + '" was written by a newer Ultima ' +
      '(format v' + v + '; this app writes v' + FMT + '), so it is read-only here. ' +
      'Update Ultima to edit it. Nothing was changed.');
    e.kind = 'format';
    return e;
  }

  /* May `next` replace `current` at path? Only a downgrade is refused:
     rewriting or deleting a newer file with anything older (or nothing).
     Writing a newer file verbatim over an older or absent one is allowed:
     that is import/restore bringing a quarantined file in untouched, and
     from then on this same rule keeps it read-only. */
  function assertWritable(path, current, next) {
    if (current == null) return;
    var cur = version(current);
    if (cur <= FMT) return;
    if (next != null && version(next) >= cur) return;
    throw refusal(path, cur);
  }

  /* Stamp an object the app is about to write. Unknown keys already on the
     object are left alone; only v is set. Returns the object. */
  function stamp(obj) { obj.v = FMT; return obj; }

  /* Serialize one file the app writes, v first. Every writer goes through
     here (or an encoder that does), so no file leaves without its version. */
  function encode(obj) { return JSON.stringify(Object.assign({ v: FMT }, obj, { v: FMT })); }

  /* The newer-than-this-build files in a list of { path, content } records
     (a data API snapshot), for the Recovered list: [{ path, v }], path order. */
  function newerIn(files) {
    var out = [];
    (files || []).forEach(function (r) {
      if (!r || r.deleted || !/\.json$/i.test(r.path || '')) return;
      var v = version(r.content);
      if (v > FMT) out.push({ path: r.path, v: v });
    });
    return out.sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
  }

  function importKey(path, quiet) {
    var reason = typeof path !== 'string' || path[0] !== '/' ? 'expected a path starting with /'
      : /[\\\0]|\.\./.test(path) ? 'invalid path characters'
      : /^\/cloud files(?:\/|$)/i.test(path) ? 'Cloud Files are outside the backup'
      : /\.json$/i.test(path) || /^\/records\/[\w-]+\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.test(path) ? '' : 'unsupported file type';
    if (!reason) return path.toLowerCase();
    if (!quiet) throw new Error('Ultima will not restore this file: ' + reason + '. Nothing was imported.');
  }

  U.format = {
    FMT: FMT, importKey: importKey, version: version, isNewer: isNewer, refusal: refusal,
    assertWritable: assertWritable, stamp: stamp, encode: encode, newerIn: newerIn
  };
})();
;
/* js/guard.js */
/* Ultima data-safety guard: the pure decisions behind sync's circuit breakers.
   No store, no network, no DOM here, so build/guard.test.mjs can test every rule directly.
   sync.js owns the state (bound account and paused guard per store, in the device store meta)
   and the dialogs; this module only answers three questions:
     1. Is the signed-in account the account this store was bound to?
     2. Would this pull delete so much at once that a person must confirm it first?
     3. Which conflict backups are still inside their keeping window? */
(function () {
  'use strict';
  var U = window.Ultima;

  /* A pull that would delete more than 10 known files and more than a fifth of everything
     the store is known to hold stops for explicit confirmation. Both halves matter:
     11 deletions in a 1,000-file store is routine. A small library still stops if at
     least two known live files would be removed and they are more than half. The
     separate empty-folder guard still takes priority over both checks. */
  var MASS_MIN = 10, MASS_SHARE = 0.2;
  var BACKUP_MS = 5 * 864e5;                 /* conflict backups are kept 5 days, as the dialog promises */

  function normEmail(e) { return String(e || '').trim().toLowerCase(); }
  function normId(id) { return String(id || '').trim(); }

  /* An identity is { id, email, name }: id is the provider's stable account id when the
     provider gives one (Dropbox account_id, Microsoft oid), email is the fallback for
     sessions saved before ids were recorded. Either one alone identifies an account. */
  function knownIdentity(a) { return !!a && !!(normId(a.id) || normEmail(a.email)); }

  /* bound = the identity recorded for this store (null when never bound),
     current = the identity signed in now (null when the provider gave neither id nor email).
     -> 'unbound' (nothing recorded yet), 'ok', 'mismatch', or 'unknown' (bound, but the
        current sign-in cannot be identified, so it cannot be verified as the same account).
     Ids decide when both sides have one; email only decides when an id is missing on a side,
     so recording an id later for the same account never reads as a different account. */
  function compareIdentity(bound, current) {
    if (!knownIdentity(bound)) return 'unbound';
    if (!knownIdentity(current)) return 'unknown';
    var bid = normId(bound.id), cid = normId(current.id);
    if (bid && cid) return bid === cid ? 'ok' : 'mismatch';
    var be = normEmail(bound.email), ce = normEmail(current.email);
    if (be && ce) return be === ce ? 'ok' : 'mismatch';
    return 'unknown';
  }

  /* The identity to record after a verified pull: the current one, keeping any field the
     current sign-in did not supply (an email-only session must not erase a recorded id). */
  function mergeIdentity(bound, current) {
    if (!knownIdentity(current)) return bound || null;
    return {
      id: normId(current.id) || normId(bound && bound.id),
      email: normEmail(current.email) || normEmail(bound && bound.email),
      name: String(current.name || (bound && bound.name) || '')
    };
  }

  /* Would applying this pull delete too much at once?
     full         the listing claims to be the whole app folder (not a delta)
     listed       files the listing shows
     known        live files this store is known to hold (recorded revs)
     deletingPaths live known files this pull would delete here
     approvedPaths deletions the user already confirmed for this exact situation
     unboundDisjoint initial full listing overlaps none of the device's known files;
                    the new majority check must not shadow the account guard
     -> { action: 'ok' } or { action: 'empty' | 'mass-delete', known, deleting }
     An empty folder while known files exist is never read as a mass deletion: it is the
     wrong-account / emptied-folder signature, and it stops even for a single file.
     A first connection to an empty store (known = 0) is not suspicious: local files push up. */
  function assessPull(o) {
    var deleting = o.deletingPaths || [], approved = {};
    (o.approvedPaths || []).forEach(function (p) { approved[String(p).toLowerCase()] = 1; });
    var unapproved = deleting.filter(function (p) { return !approved[String(p).toLowerCase()]; });
    if (!unapproved.length) return { action: 'ok', known: o.known, deleting: deleting.length };
    if (o.full && !o.listed && o.known > 0) return { action: 'empty', known: o.known, deleting: deleting.length };
    var many = deleting.length > MASS_MIN && deleting.length > o.known * MASS_SHARE;
    var majority = !o.unboundDisjoint && deleting.length >= 2 && deleting.length > o.known / 2;
    if (many || majority) {
      return { action: 'mass-delete', known: o.known, deleting: deleting.length };
    }
    return { action: 'ok', known: o.known, deleting: deleting.length };
  }

  /* Conflict backups inside their 5-day window. There is deliberately no count cap:
     resolving many conflicts in one review must not evict the earliest losing copies
     before their 5 days are up. */
  function pruneBackups(list, now) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (b) {
      return b && b.path && isFinite(+b.ts) && now - b.ts < BACKUP_MS;
    });
  }

  /* What to call a backup in the Recovered list: the page title when the kept copy is a
     node, else the file name. A kept deletion has no content to title. */
  function backupTitle(b) {
    if (b && !b.deleted && b.content) {
      try {
        var n = JSON.parse(b.content);
        if (n && (n.title || n.url)) return String(n.title || n.url);
      } catch (e) { /* not JSON: fall through to the path */ }
    }
    return String((b && b.path) || '').replace(/^\//, '');
  }

  /* A stable key for one paused situation, so the same warning is asked once per app open
     and a changed situation (more deletions, another account) is asked again. */
  function fingerprint(parts) {
    return (parts || []).map(function (p) { return String(p); }).sort().join('\n');
  }

  U.guard = {
    MASS_MIN: MASS_MIN, MASS_SHARE: MASS_SHARE, BACKUP_MS: BACKUP_MS,
    knownIdentity: knownIdentity, compareIdentity: compareIdentity, mergeIdentity: mergeIdentity,
    assessPull: assessPull, pruneBackups: pruneBackups, backupTitle: backupTitle, fingerprint: fingerprint
  };
})();
;
/* js/sync-presentation.js */
/* Sync wording and display choices. Inputs are snapshots; this never runs sync. */
(function () {
  'use strict';
  var U = window.Ultima;

  /* One short sentence for a paused store, shown in Settings and the sync status. */
  function guardText(g) {
    if (g.kind === 'account') return g.name + ' sync is paused: a different account is signed in.';
    if (g.kind === 'unknown') return g.name + ' sync is paused: the signed-in account could not be verified.';
    if (g.kind === 'empty') return g.name + ' sync is paused: its app folder came back empty while ' + g.known + (g.known === 1 ? ' file is' : ' files are') + ' known here.';
    return g.name + ' sync is paused: ' + g.deleting + ' of ' + g.known + ' known files would be deleted at once.';
  }

  function multipleProviderText(problems) {
    var reasons = { network: 'no connection', auth: 'sign-in expired', scope: 'no permission for files', limit: 'asked to slow down', 'empty-file': 'empty file pending' };
    return problems.map(function (p) { return p.name + ': ' + (reasons[p.kind] || 'sync failed'); }).join(' \u00b7 ') + '.';
  }

  /* Same event and clock source, with a deliberate short form for the account
     menu. Recovery dates and OneDrive sign-in estimates describe other events. */
  function syncTime(value, compact) {
    var stamp = new Date(value);
    return compact ? stamp.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) : stamp.toLocaleTimeString();
  }

  /* The Settings sentence always names paused stores that need a decision. */
  function statusDetails(s, settings) {
    var n, base;
    if (s.phase === 'syncing') base = s.progress && s.progress.total ? 'Syncing ' + s.progress.done + ' of ' + s.progress.total : 'Syncing';
    else {
      var extra = '';
      if (s.dropboxReview) extra += ' \u00b7 Dropbox items waiting for review in Settings';
      if (s.waiting) { n = s.waiting; extra += ' \u00b7 ' + n + (n === 1 ? ' edit' : ' edits') + ' waiting'; }
      if (s.conflicts) { n = s.conflicts; extra += ' \u00b7 ' + n + (n === 1 ? ' file needs' : ' files need') + ' your choice'; }
      if (s.phase === 'error' || s.phase === 'offline') {
        var nm = s.store || 'Dropbox';
        var m = {
          'device-hold': s.error,
          network: (s.store ? 'No connection to ' + s.store + '.' : 'No connection.') + ' Your edits stay on this device and sync later.',
          auth: nm + ' sign-in expired. Log out and sign in again.',
          scope: 'The ' + nm + ' app has no permission for files.' + (nm === 'Dropbox' ? ' Check its permissions in the Dropbox console.' : ''),
          limit: nm + ' asked to slow down. Trying again soon.',
          'empty-file': 'Empty file still waiting for ' + nm + '.',
          'quota-backup': 'Not enough browser storage to keep both versions. Free space, then review the conflict again.'
        }[s.kind] || 'Sync failed. Trying again soon.';
        base = (s.providerErrors.length > 1 ? multipleProviderText(s.providerErrors) : m) + extra;
      } else if (s.lastOk && s.audioWaiting === 0) base = (settings ? 'Last synced at ' : 'Synced ') + syncTime(s.lastOk, settings) + extra;
      else base = extra ? extra.slice(3) : '';
    }
    if (s.audioWaiting === null || s.audioWaiting > 0) {
      var audio = s.audioWaiting === null ? 'Could not check waiting recordings.' :
        s.audioWaiting + (s.audioWaiting === 1 ? ' recording waiting to upload' : ' recordings waiting to upload');
      base = base ? base + ' \u00b7 ' + audio : audio;
    }
    if (s.guards && s.guards.length) {
      var warn = s.guards.map(function (g) { return guardText(g); }).join(' ') + ' Review it in Settings.';
      return base ? warn + ' ' + base : warn;
    }
    return base;
  }

  function present(s) {
    return {
      get details() { return statusDetails(s); },
      get settings() { return statusDetails(s, true); },
      get compact() { return s.lastOk ? 'last synced ' + syncTime(s.lastOk, true) : 'not synced yet'; },
      syncing: s.phase === 'syncing',
      needsReview: !!s.conflicts,
      hasPausedStores: !!(s.guards && s.guards.length)
    };
  }
  U.syncPresentation = { details: statusDetails, present: present, guardText: guardText };
})();
;
/* js/sync.js */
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
;
/* js/tree.js */
/* Ultima tree module: the structure of the pages and folders the user creates.

   Decision (owner-approved): flat, id-based. Every page or folder is one small JSON file,
   /nodes/<id>.json, and the tree is built on the device from those files. The names of files
   and folders in Dropbox do not matter; the id in the file name is the identity. A rename or a
   move changes one field in one file, never a Dropbox path.

   Node file format (full specification: FORMAT.md):
     { v, id, parent, title, order, deleted }
     v        format version (format.js FMT). Every JSON the app writes carries it.
              A node with a newer v is read-only here, never rewritten older.
     id       random, made once by create(); also the file name
     parent   id of the parent node, null = top level
     title    what the user sees
     order    position among siblings; ties are broken by id so the order is stable
     deleted  soft delete: the file stays so every device learns the node is gone

   Broken files never break the app: unreadable JSON or a node whose parent chain is missing or
   loops lands in "recovered", a virtual top-level list, instead of vanishing. */
(function () {
  'use strict';
  var U = window.Ultima;

  var FMT = U.format.FMT;      // current node format version (format.js)
  var DIR = '/nodes/';         // the one Dropbox folder for all nodes

  /* Random id: 9 bytes, base64url, e.g. "k3Q9x1Ab2zR8". */
  function rid() {
    var a = new Uint8Array(9), s = '';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function nodePath(id) { return DIR + id + '.json'; }

  /* A single opaque id is copied into every member newly sent to Trash.
     Older clients preserve the unknown JSON field; it is not a format bump. */
  function trashPatch() {
    return { deleted: true, dt: Date.now(), trashGroup: rid() };
  }


  /* Parse one stored record into a node. Returns { node, problem } (only one is set). */
  function parse(rec) {
    var n;
    try { n = JSON.parse(rec.content); } catch (e) { return { problem: 'unreadable ' + rec.path }; }
    if (!n || typeof n !== 'object' || Array.isArray(n)) return { problem: 'not a node ' + rec.path };
    if (!n.id) n.id = rec.path.slice(DIR.length, -'.json'.length);
    var known = { v: 1, id: 1, parent: 1, title: 1, order: 1, deleted: 1, cb: 1, t: 1, ref: 1, url: 1, img: 1, fl: 1, lk: 1, dt: 1, a: 1, cloud: 1, plain: 1, tab: 1, tk: 1 }, x = {};
    for (var k in n) if (!known[k]) x[k] = n[k];            // keys from a newer version are kept and written back
    var node = {
      id: String(n.id),
        parent: n.parent != null ? String(n.parent) : null,
        title: n.title != null ? String(n.title) : '',
        order: isFinite(+n.order) ? +n.order : 0,
        deleted: !!n.deleted,
        cb: n.cb === 2 ? 2 : n.cb === 1 ? 1 : 0,          // line checkbox: 0 none, 1 open, 2 done
        t: typeof n.t === 'string' && n.t !== 'rec' ? n.t : '',  // line kind: '' text, h heading, c callout, ref, link, img (old 'rec' lines are plain lines with a record)
        ref: n.ref ? String(n.ref) : '',                  // ref lines: the page they point to
        url: n.url ? String(n.url) : '',                  // link lines: the address
        img: n.img ? String(n.img) : '',                  // img lines: id of the file in /media/
        cloud: n.cloud || null,
        dt: isFinite(+n.dt) ? +n.dt : 0,                    // when it was deleted (ms); pages deleted together share it
        a: n.a && typeof n.a === 'object' && !Array.isArray(n.a) && +n.a.dur > 0      // voice record on the line: { dur seconds }; audio is in the cloud (audio.js)
          ? Object.assign({}, n.a, { dur: +n.a.dur }) : null,   // unknown keys in a{} ride along; tx/hide are stripped below
        lk: n.lk === true,                                 // page lock: no editing of the content of this page
        plain: n.plain === true || n.plain === 1,          // slash-made line: its dot opens no page
        tab: n.tab != null && n.tab !== '' ? String(n.tab) : '',   // Home tab the line belongs to; '' = Not defined
        tk: isFinite(+n.tk) && n.tk != null && n.tk !== '' ? +n.tk : null,   // Tasks hub order; null = never moved there
        fl: Array.isArray(n.fl) ? n.fl.filter(function (f) {
          return f && typeof f === 'object' && !Array.isArray(f);
        }).map(function (f) {  // fields typed on the line itself: { id, name, type, value }; unknown keys ride along in _x
          var fknown = { id: 1, name: 1, type: 1, value: 1 }, fx = {};
          if (f.type === 'date') { fknown.reminder = 1; fknown.repeat = 1; }
          for (var fk in f) if (!fknown[fk]) fx[fk] = f[fk];
          var field = { id: String(f.id || rid()), name: String(f.name || ''), type: ['text', 'date', 'number', 'url'].indexOf(f.type) >= 0 ? f.type : 'text', value: f.value == null ? '' : f.value, _x: fx };
          if (f.type === 'date') {
            field.reminder = typeof f.reminder === 'string' ? f.reminder : '';
            field.repeat = typeof f.repeat === 'string' ? f.repeat : '';
          }
          return field;
        }) : [],
        fmt: U.format.version(n),            // 0 = written before format versions existed
        _x: x
    };
    if (node.a) { delete node.a.tx; delete node.a.hide; }   // the removed transcription feature never comes back
    return { node: node };
  }

  function byOrder(a, b) { return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }

  /* A loaded tree: use through the methods, the fields are implementation.
     The by-parent index is built once here: children() used to scan every node
     on every call, which made page pickers and the Bin quadratic at a few
     thousand nodes (20k synthetic nodes: ~1s of children() calls alone). */
  function Tree(nodes, problems) {
    this.nodes = nodes; this.problems = problems;
    this._kids = Object.create(null);    // parent id ('' = top) -> every child, deleted included
    this._visible = Object.create(null); // id -> bool, filled lazily by visible()
    for (var id in nodes) {
      var key = nodes[id].parent || '';
      (this._kids[key] || (this._kids[key] = [])).push(nodes[id]);
    }
    for (var k in this._kids) this._kids[k].sort(byOrder);
  }

  /* Sorted children of a parent id (null = top level). Recovered nodes are kept apart:
     they are listed by recovered() only, so a broken file never lands silently among real pages. */
  Tree.prototype.children = function (parent) {
    var all = this._kids[parent || ''] || [];
    return all.filter(function (n) { return !n.deleted && !n._recovered; });
  };

  Tree.prototype.get = function (id) { return this.nodes[id] || null; };

  /* True when id and every ancestor are present, not deleted and not recovered.
     Memoized, so search/tasks can ask for every node in linear total time. */
  Tree.prototype.visible = function (id) {
    var memo = this._visible, chain = [], n = this.nodes[id], ok = true, guard = 0;
    while (n) {
      if (memo[n.id] !== undefined) { ok = memo[n.id]; break; }
      if (n.deleted || n._recovered) { ok = false; memo[n.id] = false; break; }
      chain.push(n.id);
      if (!n.parent) break;
      n = this.nodes[n.parent];
      if (!n || guard++ >= 1000) { ok = false; break; }
    }
    if (!this.nodes[id]) return false;
    for (var i = 0; i < chain.length; i++) memo[chain[i]] = ok;
    return ok;
  };

  /* Chain of ids from the top down to id (empty when id is unknown). */
  Tree.prototype.path = function (id) {
    var out = [], n = this.nodes[id], guard = 0;
    while (n && guard++ < 1000) { out.push(n.id); n = n.parent && this.nodes[n.parent]; }
    return out.reverse();
  };

  /* Source provenance is separate from the Home reader's legacy placement fallback.
     Only a known tab or the built-in Tasks view can own a real source route. */
  var TASKS_SOURCE = Object.freeze({ kind: 'tasks', id: 'tasks', name: 'Tasks', route: 'tasks' });
  function locationIndex(tabs) {
    var byId = new Map();
    tabs.forEach(function (t) { if (!byId.has(t.id)) byId.set(t.id, t); });
    function forTab(raw) {
      if (raw === 'tasks') return TASKS_SOURCE;
      var key = raw || 'nd', tab = byId.get(key);
      if (tab) return { kind: 'home-tab', id: tab.id, name: tab.name, route: 'h/' + tab.id };
      return key === 'nd' ? { kind: 'default', id: '', name: 'Not defined', route: null } :
        { kind: 'missing-tab', id: '', name: 'Unknown tab', route: null };
    }
    function forNode(tree, id) {
      var path = tree.path(id), root = tree.nodes[path[0]], source = null;
      if (root && !root.parent) source = forTab(root.tab);
      var placement = source && !source.route ? homePlacement(root.tab) : null;
      return { path: path, source: source, openRoute: source && source.route || (placement ? 'h/' + placement.id : 'home') };
    }
    function homePlacement(raw) { return raw === 'tasks' ? undefined : byId.get(raw || 'nd') || tabs[0]; }
    return { forNode: forNode, forTab: forTab, homePlacement: homePlacement };
  }

  /* Nodes that could not be placed (missing parent, loop, or unreadable file), plus
     newer-format nodes: those stay readable in place but are read-only, and are listed
     here so Recovered can show them. Each entry: { id, reason, v? } with reason
     'missing parent', 'loop', 'unreadable' or 'newer-format'. */
  Tree.prototype.recovered = function () { return this._recovered || []; };

  /* The pages deleted together with id: id itself and every deleted page under it that went at the same time. */
  Tree.prototype.group = function (id) {
    var nodes = this.nodes, root = nodes[id], out = [], stack = [id], seen = Object.create(null);
    if (!root || !root.deleted) return out;
    while (stack.length) {
      var cur = stack.pop();
      if (seen[cur]) continue;
      seen[cur] = 1;
      out.push(cur);
      var kids = this._kids[cur] || [];
      for (var i = 0; i < kids.length; i++) if (kids[i].deleted && kids[i].dt === root.dt) stack.push(kids[i].id);
    }
    return out;
  };

  /* The Recycle Bin: the first page of each deleted group, newest first. count = pages in the group. */
  Tree.prototype.bin = function () {
    var nodes = this.nodes, out = [], self = this;
    for (var id in nodes) {
      var n = nodes[id];
      if (!n.deleted) continue;
      var up = n.parent && nodes[n.parent];
      if (up && up.deleted && up.dt === n.dt) continue;
      out.push({ id: id, title: n.title || n.url || '', dt: n.dt, count: self.group(id).length });
    }
    return out.sort(function (a, b) { return b.dt - a.dt || (a.id < b.id ? -1 : 1); });
  };

  /* The exact active pages in a soft-delete group, in the existing write order. */
  Tree.prototype.subtree = function (id) {
    var out = [], stack = [id], nodes = this.nodes, seen = Object.create(null);
    while (stack.length) {
      var cur = stack.pop();
      if (seen[cur] || !nodes[cur] || nodes[cur].deleted) continue;
      seen[cur] = 1;
      out.push(cur);
      var kids = this._kids[cur] || [];
      for (var i = 0; i < kids.length; i++) if (!kids[i].deleted) stack.push(kids[i].id);
    }
    return out;
  };

  Tree.prototype.subtreeCount = function (id) { return this.subtree(id).length; };

  var REMOVE_LIMIT = 10000;
  function removeLimitMessage() {
    return 'This group contains more than 10,000 pages. Nothing was moved to the Recycle Bin. Move smaller groups separately.';
  }

  async function reviewDeleteGroup(id) {
    var records = await U.store.list(DIR), tree = fromRecords(records), root = tree.get(id);
    if (!root || !tree.visible(id)) return null;
    var ids = tree.subtree(id);
    if (ids.length > REMOVE_LIMIT) {
      var error = new Error(removeLimitMessage()); error.kind = 'soft-delete-limit'; throw error;
    }
    var byPath = new Map(records.map(function (r) { return [r.path.toLowerCase(), r]; }));
    return { root: root, entries: ids.map(function (key) {
      var n = tree.get(key), record = byPath.get(nodePath(key).toLowerCase());
      return { id: key, parent: n.parent, type: n.t, content: record && !record.deleted ? record.content : null };
    }) };
  }

  /* Build the view without rewriting the stored notes. */
  async function load() {
    return fromRecords(await U.store.list(DIR));
  }

  function fromRecords(recs) {
    var nodes = {}, problems = [], orphans = [], newer = [];
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.deleted) continue;                       // file-level delete not yet synced
      var p = parse(r);
      if (p.problem) { problems.push(p.problem); orphans.push({ id: r.path.slice(DIR.length, -'.json'.length), reason: 'unreadable' }); continue; }
      if (p.node.fmt > FMT) {
        problems.push('newer format v' + p.node.fmt + ' in ' + r.path + ' (read-only; update Ultima to edit it)');
        newer.push({ id: p.node.id, reason: 'newer-format', v: p.node.fmt });
      }
      nodes[p.node.id] = p.node;
    }
    /* Detach nodes whose chain to the top is missing or loops. Each chain is
       resolved once and memoized, so validation stays linear in node count
       instead of walking every ancestor chain from scratch. */
    var recovered = orphans.slice(), verdict = Object.create(null);   // id -> '' (placed) or the recovery reason
    function resolve(start) {
      if (verdict[start] !== undefined) return verdict[start];
      var chain = [], seen = Object.create(null), n = nodes[start], bad = '';
      while (n) {
        if (verdict[n.id] !== undefined) { bad = verdict[n.id]; break; }
        if (seen[n.id]) { bad = 'loop'; break; }
        seen[n.id] = 1; chain.push(n.id);
        if (!n.parent) break;
        if (!nodes[n.parent]) { bad = 'missing parent'; break; }
        if (chain.length >= 1000) { bad = 'loop'; break; }
        n = nodes[n.parent];
      }
      for (var i = 0; i < chain.length; i++) verdict[chain[i]] = bad;
      return bad;
    }
    for (var id in nodes) {
      var bad = resolve(id);
      if (bad) { recovered.push({ id: id, reason: bad }); nodes[id].parent = null; nodes[id]._recovered = true; }
    }
    var t = new Tree(nodes, problems);
    t._recovered = recovered.concat(newer);
    return t;
  }

  /* Serialize and save through the data API (sync does the rest). */
  function encodeNode(n) {
    var o = {};
    for (var k in (n._x || {})) o[k] = n._x[k];
    o.id = n.id; o.parent = n.parent; o.title = n.title; o.order = n.order; o.deleted = !!n.deleted;
    if (n.cb) o.cb = n.cb;
    if (n.t) o.t = n.t;
    if (n.ref) o.ref = n.ref;
    if (n.url) o.url = n.url;
    if (n.img) o.img = n.img;
    if (n.cloud) o.cloud = n.cloud;
    if (n.fl && n.fl.length) o.fl = n.fl.map(function (f) {
      var fo = {};
      for (var fk in (f._x || {})) fo[fk] = f._x[fk];
      fo.id = f.id; fo.name = f.name; fo.type = f.type; fo.value = f.value;
      if (f.type === 'date') {
        if (f.reminder) fo.reminder = f.reminder;
        if (f.repeat) fo.repeat = f.repeat;
      }
      return fo;
    });
    if (n.a) o.a = n.a;
    if (n.lk) o.lk = true;
    if (n.plain) o.plain = true;
    if (n.deleted && n.dt) o.dt = n.dt;
    if (n.tab) o.tab = n.tab;
    if (n.tk != null) o.tk = n.tk;
    return U.format.encode(o);   // stamps v:FMT; a newer node never reaches here (data API refuses)
  }

  function saveNode(n) {
    return U.data.save(nodePath(n.id), encodeNode(n));
  }

  async function changeNode(id, edit, intent, outlineDraft, checkHomeDestination, media, parentId) {
    var path = nodePath(id), n, relatedPath = parentId ? nodePath(parentId) : checkHomeDestination && U.home.TPATH;
    function prepare(text, record, related, witness) {
      var p = text !== null ? parse({ path: path, content: text }) : null;
      if (p && p.problem) throw new Error(p.problem);
      if (intent === 'create' && record) {
        var collision = new Error('This new line could not be saved because that page already exists.');
        collision.kind = 'node-exists'; throw collision;
      }
      if (text === null && outlineDraft) throw new Error('The saved line is no longer available.');
      if (text === null && intent !== 'create') {
        if (intent !== 'patch') return;
        var missing = new Error('This page is no longer available. Reopen the list to continue.');
        missing.kind = 'node-missing'; throw missing;
      }
      n = p ? p.node : { id: id, parent: null, title: '', order: 0, deleted: false, cb: 0, t: '', ref: '', url: '', img: '', fl: [], tab: '', _x: {} };
      var patch = edit(n);
      if (!patch) return;
      if (parentId) {
        var parent = witness && !witness.deleted && !(witness.conflict && Object.keys(witness.conflict).length) && parse(witness).node;
        if (!parent || parent.id !== parentId || parent.deleted) {
          var stale = new Error('The parent page is no longer available to file under.'); stale.kind = 'parent-composer-stale'; throw stale;
        }
      } else if (checkHomeDestination) checkHomeDestination(witness);
      if (patch.deleted === false) delete n._x.trashGroup;
      else if (patch.deleted === true && /^[A-Za-z0-9_-]{12}$/.test(patch.trashGroup || '')) n._x.trashGroup = patch.trashGroup;
      ['title', 'parent', 'order', 'cb', 't', 'ref', 'url', 'img', 'fl', 'deleted', 'lk', 'dt', 'a', 'cloud', 'plain', 'tab', 'tk'].forEach(function (k) {
        if (patch[k] !== undefined) n[k] = patch[k];
      });
      return encodeNode(n);
    }
    if (media) await U.data.changeNewBlock(path, prepare, media, relatedPath);
    else await U.data.change(path,prepare,false,null,null,null,outlineDraft,relatedPath,intent==='create');
    return n;
  }

  U.tree = {
    FMT: FMT,
    byOrder: byOrder,
    DIR: DIR,
    rid: rid,
    path: nodePath,
    trashPatch: trashPatch,
    load: load,
    locationIndex: locationIndex,
    tasksSource: TASKS_SOURCE,
    fromRecords: fromRecords,
    parse: parse,          // one stored record -> { node } or { problem }; encode is its inverse
    encode: encodeNode,
    splitLine: function (n, expectedTitle, before, child, stillHere) {
      var path = nodePath(n.id);
      return U.data.splitLine(path, nodePath(child.id), function (text) {
        var parsed = parse({path: path, content: text}), current = parsed && parsed.node;
        if (!current || current.title !== expectedTitle || current.parent !== n.parent || current.order !== n.order || current.t !== n.t || current.cb !== n.cb || current.tab !== n.tab || !!current.plain !== !!n.plain) {
          throw new Error('This line changed. Open it again before splitting.');
        }
        current.title = before;
        return [encodeNode(current), encodeNode(child)];
      }, stillHere);
    },

    /* New node under parent (null = top level), placed after its siblings. Returns the node. */
    create: async function (opts) {
      opts = opts || {};
      var t = await load();
      var sibs = t.children(opts.parent || null);
      var n = {
        id: opts.id || rid(),
        parent: opts.parent || null,
        title: opts.title || '',
        order: opts.order != null ? opts.order : sibs.length ? sibs[sibs.length - 1].order + 1 : 0,
        deleted: false, cb: opts.cb || 0, t: opts.t || '', ref: opts.ref || '', url: opts.url || '', img: opts.img || '', fl: opts.fl || [], tab: opts.tab || '', _x: {}
      };
      if(!opts.id&&U.generationRuntime?.selected()) {
        await U.data.change(nodePath(n.id),function (text,prior) {
          if(prior)throw Error('The new note ID is already used. Retry creating the note.');
          return encodeNode(n);
        },false,null,null,null,null,null,true);
      } else await saveNode(n);
      return n;
    },

    /* Change one field. move() refuses to place a node under itself or its children. */
    update: async function (id, patch) {
      var t = await load(), n = t.get(id);
      if (!n) throw new Error('unknown node ' + id);
      if (patch.parent !== undefined && patch.parent !== n.parent) {
        var up = patch.parent, guard = 0;
        while (up && guard++ < 1000) {
          if (up === id) throw new Error('a folder cannot go inside itself');
          var p = t.get(up);
          up = p && p.parent;
        }
        n.parent = patch.parent;
      }
      if (patch.title !== undefined) n.title = String(patch.title);
      if (patch.order !== undefined) n.order = +patch.order || 0;
      var fields = {};
      if (patch.parent !== undefined) fields.parent = n.parent;
      if (patch.title !== undefined) fields.title = n.title;
      if (patch.order !== undefined) fields.order = n.order;
      return U.tree.patch(id, fields);
    },

    /* Change only the selected fields in one device-store transaction. */
    patch: function (id, patch, check) { return changeNode(id, function () { if (check) check(); return patch; }, 'patch'); },

    /* Initial writes only: no existing page or pending deletion can be overwritten. */
    createFromDraft: function (id, fields, check, checkHomeDestination, media, verifyParent) {
      return changeNode(id, function () { if (check) check(); return fields; }, 'create', null, checkHomeDestination, media, verifyParent && fields.parent);
    },

    /* Reuse an existing blank row only if it still has no content. Read its
       own bytes, tag data and children in the same IndexedDB transaction. */
    convertEmptyBlock: function (shown, block) {
      function changed() { var e = new Error('This line changed. Reopen it before choosing the ' + block.label + ' again.'); e.kind = 'block-line-changed'; return e; }
      return U.data.changeEmptyBlock(shown.id, function (text, record, related) {
        var parsed = text == null ? null : parse({path: nodePath(shown.id), content: text}), n = parsed && parsed.node;
        var tags = related.tags && !related.tags.deleted ? U.tags.parseData(related.tags) : null;
        if (!n || n.deleted || n.title !== shown.title || n.title.trim() || n.t || n.cb || n.a || n.url || n.img || n.cloud || n.ref || n.fl.length ||
            n.parent !== shown.parent || n.order !== shown.order || n.tab !== shown.tab || tags && (tags._bad || tags.tags.length)) throw changed();
        var children = related.nodes.some(function (row) {
          if (row.deleted || row.path === record.path) return false;
          var child;
          try { child = JSON.parse(row.content); } catch (e) { return false; }
          return child && !child.deleted && child.parent != null && String(child.parent) === shown.id;
        });
        if (children) throw changed();
        Object.assign(n, block.fields, { plain: true });
        return encodeNode(n);
      }, block.media);
    },

    /* For edits derived from another screen, verify their precondition against the current node. */
    change: function (id, edit) { return changeNode(id, edit); },
    restoreOutlineTitle: function (id, edit, draft) { return changeNode(id, edit, null, draft); },

    /* Soft delete id and everything under it. Returns how many nodes were marked,
       so the caller can ask "delete N items?" first via count(). */
    reviewDeleteGroup: reviewDeleteGroup,
    remove: async function (id) {
      var t = await load(), ids = t.subtree(id);
      if (ids.length > REMOVE_LIMIT) {
        var e = new Error(removeLimitMessage()); e.kind = 'soft-delete-limit'; throw e;
      }
      var trash = trashPatch();
      for (var i = 0; i < ids.length; i++) await U.tree.patch(ids[i], trash);
      return ids.length;
    },

    /* How many nodes remove(id) would mark. Ask first, then remove. */
    count: async function (id) { var t = await load(); return t.subtreeCount(id); },
    removeLimit: REMOVE_LIMIT,
    removeLimitMessage: removeLimitMessage
  };
})();
;
/* js/fields.js */
/* Ultima field types (supertags, part A).
   The 8 approved types, their icons, their empty value, the filter operators each one supports,
   and how a value is shown as short text. Shared by the tag page, the item page and the filters.
   Everything visual is a class in css/app.css; values are set as text, never as HTML. */
(function () {
  'use strict';
  var U = window.Ultima;

  /* 24x24 stroke icons, one per type plus the chrome icons the views use. */
  var I = {
    /* The selection toolbar keeps its original glyphs, separate from other chrome variants. */
    selectionMove: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    selectionTrash: '<path d="M4 7h16M9 7V4h6v3M6 7l1.2 13h9.6L18 7M10 11v6M14 11v6"/>',
    selectionLeft: '<path d="M12.5 6l-6 6 6 6M19 6l-6 6 6 6"/>',
    selectionRight: '<path d="M11.5 6l6 6-6 6M5 6l6 6-6 6"/>',
    selectionUp: '<path d="M12 20V5M6 11l6-6 6 6"/>',
    selectionDown: '<path d="M12 4v15M6 13l6 6 6-6"/>',
    selectionTag: '<path d="M3 12.5V4h8.5L21 13.5 13.5 21 3 12.5z"/><circle cx="7.6" cy="8.6" r="1.3"/>',

    sync: '<path d="M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5"/>',
    sliders: '<path d="M4 7h7m4 0h5M4 17h11m4 0h1M11 4v6m4 4v6"/>',
    backup: '<path d="M4 11v9h16v-9m-8 5V4m-4 4 4-4 4 4"/>',
    download: '<path d="M4 15v5h16v-5m-8-12v12m-4-4 4 4 4-4"/>',
    center: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6m-3-13v8m-4-4h8"/>',

    text: '<path d="M4 5h16M12 5v14m-4 0h8"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="9" y1="21" x2="15" y2="21"/>',
    play: '<polygon points="7 4 20 12 7 20" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
    number: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
    date: '<path d="M5 6h14v15H5zM8 3v6m8-6v6M5 11h14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
    bell: '<path d="M4 17h16l-2-3V9a6 6 0 1 0-12 0v5zM10 21h4"/>',
    repeat: '<path d="M5 7h15l-3-3m3 3-3 3M19 17H4l3 3m-3-3 3-3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    oled: '<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',
    night: '<path d="M11 3a6.5 6.5 0 1 0 8 10M17 3v6m-3-3h6"/>',
    options: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    checkbox: '<path d="M20 12v8H4V4h12m-8 8 4 4 9-10"/>',
    node: '<path d="m10 13 4-4m-6 6-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m4 0 2-2a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0"/>',
    url: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    file: '<path d="M8 13l6-6a2 2 0 0 1 3 3l-7 7a3.5 3.5 0 0 1-5-5l8-8a5 5 0 0 1 7 7l-7 7"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    dots: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    chevr: '<path d="m9 6 6 6-6 6"/>',
    chevd: '<path d="m6 9 6 6 6-6"/>',
    chevu: '<path d="m6 15 6-6 6 6"/>',
    chevl: '<path d="m15 6-6 6 6 6"/>',
    trash: '<path d="M3 6h18M6 6l1 14h10l1-14M9 6V3h6v3m-5 4v6m4-6v6"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    outd: '<polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/>',
    ind: '<polyline points="6 17 11 12 6 7"/><polyline points="13 17 18 12 13 7"/>',
    up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
    down: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/>',
    attach: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    head: '<path d="M6 4v16M18 4v16M6 12h12"/>',
    call: '<rect x="3" y="4" width="18" height="16" rx="3"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="17" y2="13"/>',
    olist: '<text x="2" y="8" font-size="7" fill="currentColor" stroke="none">1</text><line x1="11" y1="6" x2="20" y2="6"/><text x="2" y="15" font-size="7" fill="currentColor" stroke="none">2</text><line x1="11" y1="12" x2="20" y2="12"/><text x="2" y="22" font-size="7" fill="currentColor" stroke="none">3</text><line x1="11" y1="18" x2="20" y2="18"/>',
    bull: '<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    home: '<path d="M3 11l9-7 9 7M6 10v10h4v-5h4v5h4V10"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    list: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
    cards: '<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="16" rx="2"/>',
    tiles: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    imagezoom: '<circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 5 5M7.5 10h5m-2.5-2.5v5"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    hash: '<path d="M9 3 6 21m12-18-3 18M4 9h17M3 15h17"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
    folder: '<path d="M3 6h7l2 2h9v11H3z"/>',
    gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    plane: '<path d="M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    car: '<path d="M3 17v-4l2-6h14l2 6v4z"/><line x1="3" y1="13" x2="21" y2="13"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V18h6v-1.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    mail: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22 6 12 13 2 6"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    coffee: '<path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h14v4"/><path d="M3 7v12a2 2 0 0 0 2 2h16V9H5a2 2 0 0 1-2-2z"/><circle cx="17" cy="15" r="1"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
    cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    pie: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
    cap: '<path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/><line x1="22" y1="10" x2="22" y2="16"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
    bed: '<path d="M3 20V8M3 14h18v6M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.5"/>',
    bag: '<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    laptop: '<rect x="3" y="4" width="18" height="12" rx="2"/><line x1="2" y1="20" x2="22" y2="20"/>',
    bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    dropbox: '<path d="M3 8l9-5 9 5-9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    onedrive: '<path d="M18 10a5 5 0 0 0-9.9-1A4 4 0 0 0 7 17h11a3.5 3.5 0 0 0 0-7z"/>'
  };

  /* Fixed provider and cloud action paths keep their original appearance. */
  var cloudIcons = {
    od: '<path fill="#0364b8" d="M8 7a5.4 5.4 0 0 1 10.3 1.3l-5.2 6L8 7Z"/><path fill="#0078d4" d="M5.1 9.4a4.1 4.1 0 0 1 4.8-2.7l5.9 5 4-1.4A4.6 4.6 0 0 1 19.5 19H6z"/><path fill="#28a8ea" d="M4.8 8.9c2.3 0 4 1.1 5.3 2l4.2 3.2L7 19H5a5 5 0 1 1-.2-10.1Z"/><path fill="#50c9f5" d="M9.9 13.9 16.6 9a4.9 4.9 0 1 1 2.7 10H5z"/>',
    dbx: '<path class="cl-dbmark" fill="#0061ff" d="m6 3 6 3.8L6 10.6 0 6.8zm12 0 6 3.8-6 3.8-6-3.8zM6 10.6l6 3.8-6 3.8-6-3.8zm12 0 6 3.8-6 3.8-6-3.8zm-6 5 6 3.8-6 3.8-6-3.8z"/>',
    dl: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
    edit: '<path d="M4 16.5V20h3.5L18.6 8.9l-3.5-3.5L4 16.5z"/><path d="m13.8 6.7 3.5 3.5"/>',
    cloud: '<path d="M6.6 19a4.4 4.4 0 0 1-.9-8.7 6 6 0 0 1 11.6-1.5A3.8 3.8 0 0 1 17.8 19z"/>',
    pc: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M9 20.5h6m-3-4v4"/>'
  };

  function drawGlyph(path, cls, stroke) {
    var host = document.createElement('span');
    host.innerHTML = '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24" fill="none"' + (stroke ? ' stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' : '') + ' aria-hidden="true">' + path + '</svg>';
    return host.firstElementChild;
  }

  function cloudGlyph(name, knownOnly) {
    var known = Object.prototype.hasOwnProperty.call(cloudIcons, name);
    if (!known && knownOnly) return null;
    var mark = name === 'od' || name === 'dbx';
    return drawGlyph(known ? cloudIcons[name] : '', 'ic cl-icon' + (mark ? ' cl-mark' : ''), !mark);
  }

  /* svg('date') returns a stroke icon; name only selects a fixed literal. */
  function svg(name, cls) {
    var el = (name === 'od' || name === 'dbx') && U.cloudUI ? cloudGlyph(name) : drawGlyph(Object.prototype.hasOwnProperty.call(I, name) ? I[name] : '', '', true);
    if (cls) el.setAttribute('class', cls);
    return el;
  }

  /* Filled markers share one SVG builder. Callers keep their original color and fallback rules. */
  function filledMarker(shape, attrs, color, cls) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg'), part = document.createElementNS(ns, shape);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    Object.keys(attrs).forEach(function (name) { part.setAttribute(name, attrs[name]); });
    part.setAttribute('fill', color);
    svg.appendChild(part);
    svg.setAttribute('class', cls);
    return svg;
  }

  /* Shared name controls only. Callers retain naming rules, review, and writes
     for their own records and providers. */
  function nameInput(spec) {
    var input = U.el('input', null, spec.cls);
    input.type = 'text'; input.value = spec.value;
    input.setAttribute('aria-label', spec.label);
    if (spec.dir) input.dir = spec.dir;
    if (spec.maxLength) input.maxLength = spec.maxLength;
    if (spec.spellcheck === false) input.spellcheck = false;
    return input;
  }
  function renameActions(form) {
    var bar = U.el('div', null, 'bar'), cancel = U.el('button', 'Cancel', 'ubtn'), rename = U.el('button', 'Rename', 'ubtn pri');
    cancel.type = 'button'; rename.type = form ? 'submit' : 'button';
    bar.appendChild(cancel); bar.appendChild(rename);
    return { bar: bar, cancel: cancel, rename: rename };
  }

  function renameField(input, label) {
    var field = U.el('label', null, 'rename-field');
    field.appendChild(U.el('span', label, 'rename-label'));
    field.appendChild(input);
    return field;
  }
  function renameText(spec) {
    var input = nameInput({ cls: 'rename-input', label: spec.label, value: spec.value,
      dir: 'auto', maxLength: spec.maxLength, spellcheck: false });
    return new Promise(function (resolve) {
      var form = U.el('form'), actions = renameActions(true);
      actions.cancel.onclick = function () { U.modal.close(); };
      form.onsubmit = function (e) { e.preventDefault(); resolve(input.value.trim()); U.modal.close(); };
      form.append(renameField(input, spec.label), actions.bar);
      U.modal.open(spec.title, form, { cls: 'rename-dialog', onClose: function () { resolve(null); } });
      if (!matchMedia('(pointer: coarse)').matches) { input.focus(); input.select(); }
    });
  }

  /* Semantic notice wrapper; placement, timeout and actions belong to caller. */
  function liveNote(tag, text, cls, kind) {
    var note = U.el(tag, text, cls);
    note.setAttribute('role', kind === 'alert' ? 'alert' : 'status');
    return note;
  }
  function replaceInlineAlert(host, selector, message, cls) {
    var old = host.querySelector(selector);
    if (old) old.remove();
    if (message) host.prepend(liveNote('p', message, cls, 'alert'));
  }

  /* Reader-facing names follow the browser locale. Never use this for stored IDs, paths or revision order. */
  function compareDisplayName(a, b) { return a.localeCompare(b); }

  function dot(color, cls) {
    var c = /^#[0-9a-f]{3,8}$/i.test(color || '') ? color : '#9aa0a6';
    return filledMarker('circle', { cx: '12', cy: '12', r: '9' }, c, cls || 'dot');
  }

  function tagMark(color) {
    var c = /^#[0-9a-f]{6}$/i.test(color) ? color : '#34a46c';
    return filledMarker('rect', { x: '1', y: '1', width: '22', height: '22', rx: '6' }, c, 'thashdot');
  }

  /* A Tag's text and color come from its definition. Interactive surfaces
     attach their own existing name/remove controls to the same chip shell. */
  function tagAppearance(node, color, strong) {
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--c', c);
    node.style.setProperty('--cb', c + '22');
    if (strong) node.style.setProperty('--cs', c + '2e');
  }
  function tagLabel(node, name) {
    node.append(document.createTextNode('# '), U.el('bdi', name));
    return node;
  }
  function tagChip(tag, opts) {
    var chip = U.el('span', null, 'chip');
    tagAppearance(chip, tag.color, opts && opts.strong);
    if (!opts || !opts.interactive) chip.appendChild(tagLabel(U.el('span'), tag.name));
    return chip;
  }

  /* Shared pick rows for Search, Tasks and Graph. Each view keeps its own
     option state, click actions, focus behavior and menu placement. */
  function filterPickRow(spec) {
    var el = U.el, radio = spec.radio === true;
    var row = el(radio ? 'button' : 'div', null, 'abp-row' + (radio ? ' gtopt' : spec.selected ? ' on' : ''));
    if (radio) { row.type = 'button'; row.tabIndex = -1; }
    row.setAttribute('role', radio ? 'menuitemradio' : 'option');
    if (!radio) row.setAttribute('aria-selected', spec.selected ? 'true' : 'false');
    row.appendChild(el('span', null, 'abp-dot'));
    var label = el('span', spec.label, 'abp-lab');
    if (spec.autoDir) label.dir = 'auto';
    row.appendChild(label);
    if (!radio) row.appendChild(el('span', spec.hint, 'abp-tag'));
    return row;
  }

  /* The three headers use the same chip structure, while the owning view
     retains its own saved state and decides how each chip works. */
  function filterChip(spec) {
    var el = U.el, b = el('button', null, 'tkfbtn' + (spec.extraClass ? ' ' + spec.extraClass : '') + (spec.active ? ' on' : ''));
    b.type = 'button';
    if (spec.disabled) b.disabled = true;
    b.title = spec.label;
    b.setAttribute('aria-label', spec.label);
    if (spec.popup) {
      b.setAttribute('aria-haspopup', spec.popup);
      b.setAttribute('aria-expanded', spec.expanded ? 'true' : 'false');
    } else {
      b.setAttribute('aria-pressed', spec.active ? 'true' : 'false');
    }
    if (spec.icon) b.appendChild(U.fields.svg(spec.icon));
    b.appendChild(el('span', spec.text, 'tkflab'));
    if (spec.popup) b.appendChild(U.fields.svg('chevd', 'tkfchev'));
    return b;
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  /* Wraps display text in Unicode LTR isolate marks so dates always read day-month-year
     left to right, even inside RTL (Arabic) text around them. */
  var LRI = '\u2066', PDI = '\u2069';
  function ltr(s) { return LRI + s + PDI; }

  /* '2026-12-06' -> '6 Dec 26'. Anything else comes back as-is. */
  function dateText(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    return ltr(+m[3] + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1].slice(2));
  }
  /* '2026-12-10' -> 'Thursday' */
  function dayName(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? DAYS[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : '';
  }

  /* A clickable link element for a url value. Only http and https are ever linked. */
  function link(value, cls) {
    var v = String(value || '').trim();
    if (!/^https?:\/\//i.test(v)) v = /^[\w-]+(\.[\w-]+)+/.test(v) ? 'https://' + v : '';
    if (!v) return el0('span', String(value || ''), cls);
    var a = document.createElement('a');
    a.href = v;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = String(value);
    a.className = 'ulink' + (cls ? ' ' + cls : '');
    a.addEventListener('click', function (e) { e.stopPropagation(); });
    return a;
  }
  function el0(tag, text, cls) { var e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function addDays(iso, n) {
    var d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  /* The 8 types in the approved order. */
  var TYPES = [
    { id: 'text', label: 'Text' },
    { id: 'number', label: 'Number' },
    { id: 'date', label: 'Date' },
    { id: 'options', label: 'Options' },
    { id: 'checkbox', label: 'Checkbox' },
    { id: 'node', label: 'Link to node' },
    { id: 'url', label: 'URL' },
    { id: 'file', label: 'Attach file' },
    { id: 'od', label: 'OneDrive' },
    { id: 'dbx', label: 'Dropbox' }
  ];

  function def(type) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].id === type) return TYPES[i];
    return TYPES[0];
  }

  /* The empty value a field starts with (the template default applied when a tag is added). */
  function empty(type) {
    return type === 'checkbox' ? false : type === 'number' ? null : type === 'options' || type === 'node' || type === 'file' || type === 'od' || type === 'dbx' ? null : '';
  }

  /* Filter operators per type. node and file fields cannot be filtered yet. */
  var OPS = {
    text: [{ id: 'contains', label: 'contains' }],
    url: [{ id: 'contains', label: 'contains' }],
    number: [{ id: 'is', label: 'is' }, { id: 'over', label: 'over' }, { id: 'under', label: 'under' }],
    date: [{ id: 'within', label: 'within' }, { id: 'before', label: 'before' }, { id: 'after', label: 'after' }, { id: 'is', label: 'is' }],
    options: [{ id: 'is', label: 'is' }],
    checkbox: [{ id: 'is', label: 'is' }],
    node: [],
    file: [],
    od: [],
    dbx: []
  };

  /* Arabic-aware text folding shared by Search and tag filters: hamza/alef
     variants, taa marbuta, alef maksura, diacritics, tatweel, Arabic digits. */
  var FOLD = { '\u0622': '\u0627', '\u0623': '\u0627', '\u0625': '\u0627', '\u0671': '\u0627',
    '\u0624': '\u0648', '\u0626': '\u064a', '\u0629': '\u0647', '\u0649': '\u064a' };
  function foldChar(c) {
    var code = c.charCodeAt(0);
    if ((code >= 0x064b && code <= 0x0652) || code === 0x0670 || code === 0x0640) return '';
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return FOLD[c] || c;
  }
  function normText(s, withOffsets) {
    var raw = String(s == null ? '' : s), low = raw.toLowerCase(), out = '';
    if (withOffsets !== true) {
      for (var i = 0; i < low.length; i++) out += foldChar(low[i]);
      return out;
    }
    var from = [], to = [], pos = 0, offset = 0;
    /* Use the actual lowercased string (context matters for final sigma) and
       take widths from each source code point. An expanded character such as
       İ still maps back to its one source position, not the following letter. */
    for (var source of raw) {
      var next = pos + source.length;
      for (var n = source.toLowerCase().length; n > 0; n--) {
        var folded = foldChar(low[offset++]);
        if (!folded) continue;
        out += folded; from.push(pos); to.push(next);
      }
      pos = next;
    }
    return { text: out, from: from, to: to };
  }

  /* Does a stored value pass one filter? filter = { field, op, value }. fieldDef = the tag's field. */
  function match(fieldDef, filter, value) {
    var t = fieldDef.type, op = filter.op, want = filter.value;
    if (t === 'text' || t === 'url') return normText(value).indexOf(normText(want)) >= 0;
    if (t === 'number') {
      var n = value == null || value === '' ? null : +value, w = +want;
      if (n == null || !isFinite(n) || !isFinite(w)) return false;
      return op === 'over' ? n > w : op === 'under' ? n < w : n === w;
    }
    if (t === 'date') {
      if (!value) return false;
      value = dpart(value);
      if (op === 'within') { var days = +want || 7, t0 = today(); return value >= t0 && value <= addDays(t0, days); }
      if (op === 'before') return value < want;
      if (op === 'after') return value > want;
      return value === want;
    }
    if (t === 'options') return value === want;
    if (t === 'checkbox') return !!value === (want === 'checked');
    return true;
  }

  /* Short display text for one value ('Dec 12', an option label, 'Yes'). */
  function text(fieldDef, value, nodeTitle) {
    if (value == null || value === '') return '';
    var t = fieldDef.type;
    if (t === 'date') return dateTimeText(value);
    if (t === 'checkbox') return value ? 'Yes' : '';
    if (t === 'options') {
      var os = fieldDef.options || [];
      for (var i = 0; i < os.length; i++) if (os[i].id === value) return os[i].label;
      return '';
    }
    if (t === 'node') return nodeTitle || '';
    if (t === 'od' || t === 'dbx') return value && typeof value === 'object' ? String(value.name || '') : '';
    return String(value);
  }

  /* A Date field stores 'YYYY-MM-DD', or 'YYYY-MM-DDTHH:MM' when a time is set. Two extra keys sit next to it in the page's
     values: <field id>~r = 'at' (Reminder on) and <field id>~p = 'day' | 'week' | 'month' | 'year' (Repeat). */
  function dpart(v) { return typeof v === 'string' ? v.slice(0, 10) : ''; }
  function tpart(v) { return typeof v === 'string' && /T\d{2}:\d{2}$/.test(v) ? v.slice(11, 16) : ''; }
  function remKey(f) { return f.id + '~r'; }
  function repKey(f) { return f.id + '~p'; }
  /* A line's own Date field uses the same picker but stores the options beside its value. */
  function inlineDate(f) { return { value: f.value || '', reminder: f.reminder || '', repeat: f.repeat || '' }; }
  function inlineDateContext(f, setDate, done) {
    var vals = {};
    vals[remKey(f)] = f.reminder;
    vals[repKey(f)] = f.repeat;
    return { vals: vals, setDate: setDate, done: done };
  }
  /* '22:05' -> '10:05 PM'. Anything else comes back as-is. */
  function timeText(t) {
    var m = /^(\d{2}):(\d{2})$/.exec(t || '');
    if (!m) return t || '';
    var h = +m[1], ap = h >= 12 ? 'PM' : 'AM';
    return (h % 12 || 12) + ':' + m[2] + ' ' + ap;
  }
  function dateTimeText(v) { var t = tpart(v); return dateText(dpart(v)) + (t ? ', ' + timeText(t) : ''); }

  /* A page counts as done when its own checkbox (the one a task tag gives a line) is checked, or any Checkbox field of the same tag is. */
  function isDone(def0, vals, node) {
    if (node && node.cb === 2) return true;
    return (def0.fields || []).some(function (f) { return f.type === 'checkbox' && vals && vals[f.id]; });
  }
  /* The date a repeating Date shows now: the stored day, moved forward by its repeat until it is today or later. */
  function nextDay(iso, rep) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m || !rep) return iso;
    var t0 = today(), y = +m[1], mo = +m[2] - 1, d = +m[3], n = 0;
    var cm = /^(\d{1,3}):(day|week|month|year)$/.exec(rep), step = cm ? Math.max(1, +cm[1]) : 1, unit = cm ? cm[2] : rep;
    if (!/^(day|week|month|year)$/.test(unit)) return iso;
    function mk() {
      var k = n * step, x;
      if (unit === 'day') x = new Date(y, mo, d + k);
      else if (unit === 'week') x = new Date(y, mo, d + 7 * k);
      else {
        /* Clamp to the target month's last day, anchored on the original day:
           Jan 31 monthly -> Feb 28/29 -> Mar 31 (never Mar 3 drift). */
        var ty = unit === 'month' ? y + Math.floor((mo + k) / 12) : y + k;
        var tm = unit === 'month' ? (mo + k) % 12 : mo;
        var last = new Date(ty, tm + 1, 0).getDate();
        x = new Date(ty, tm, Math.min(d, last));
      }
      return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
    }
    var cur = mk();
    while (cur < t0 && n < 20000) { n++; cur = mk(); }
    return cur;
  }
  /* 'overdue' before today, 'today' on today, '' otherwise or when done. */
  function dateState(iso, done) {
    if (done || !/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
    var t0 = today();
    return iso < t0 ? 'overdue' : iso === t0 ? 'today' : '';
  }
  /* The thin outline line only accents dates with a one-off reminder. */
  function outlineDateState(day, reminder, repeat, done) {
    return reminder && !repeat ? dateState(day, done) : '';
  }
  /* The first Date field of a tag: the one rows, tiles and the calendar show. */
  function dateField(def0) {
    var fs = def0.fields || [];
    for (var i = 0; i < fs.length; i++) if (fs[i].type === 'date') return fs[i];
    return null;
  }
  /* The date to show for one page (first filled Date field).
     -> { f, v, day, eff, time, rem, rep, state } or null. eff = the day after Repeat is applied; state is overdue / today / ''. */
  function pickDate(def0, vals, node) {
    var fs = def0.fields || [], f = null, i;
    for (i = 0; i < fs.length; i++) if (fs[i].type === 'date' && dpart(vals[fs[i].id])) { f = fs[i]; break; }
    if (!f) return null;
    for (i = 0; i < fs.length; i++) if (fs[i].type === 'date' && dpart(vals[fs[i].id]) && (vals[remKey(fs[i])] === 'at' || vals[repKey(fs[i])])) { f = fs[i]; break; }
    var v = vals[f.id], rep = vals[repKey(f)] || '', rem = vals[remKey(f)] === 'at', eff = nextDay(dpart(v), rep);
    return { f: f, v: v, day: dpart(v), eff: eff, time: tpart(v), rem: rem, rep: rep, state: rem || rep ? dateState(eff, isDone(def0, vals, node)) : '' };
  }

  U.fields = {
    TYPES: TYPES, OPS: OPS,
    svg: svg, dot: dot, tagMark: tagMark, cloudGlyph: cloudGlyph, filterPickRow: filterPickRow, filterChip: filterChip,
    nameInput: nameInput, renameActions: renameActions, renameField: renameField, renameText: renameText,
    liveNote: liveNote, replaceInlineAlert: replaceInlineAlert,
    compareDisplayName: compareDisplayName,
    tagAppearance: tagAppearance, tagLabel: tagLabel, tagChip: tagChip,
    def: def, empty: empty, match: match, text: text,
    dpart: dpart, tpart: tpart, remKey: remKey, repKey: repKey, inlineDate: inlineDate, inlineDateContext: inlineDateContext, dateTimeText: dateTimeText, timeText: timeText, isDone: isDone, nextDay: nextDay, dateState: dateState, outlineDateState: outlineDateState, dateField: dateField, pickDate: pickDate,
    dateText: dateText, dayName: dayName, normText: normText, link: link, today: today, addDays: addDays, MONTHS: MONTHS, ltr: ltr
  };
})();
;
/* js/task-state.js */
/* Workspace task membership and completion. This module never reads, writes or renders.
   Date alerts and per-tag display keep their own narrower rules in their callers. */
(function () {
  'use strict';
  var U = window.Ultima;
  function classify(node, tags, values, withDue) {
    var checkbox = node.cb === 1 || node.cb === 2;
    var capture = !node.parent && node.tab === U.tree.tasksSource.id;
    var taskTag = tags.some(function (tag) { return !!tag.task; });
    var done = node.cb === 2, reminded = false, due = null, plain = null;
    tags.forEach(function (tag) {
      var vals = values && values[tag.id] || {};
      if (!done && U.fields.isDone(tag, vals, node)) done = true;
      if (!withDue && (checkbox || taskTag || reminded)) return;
      (tag.fields || []).forEach(function (f) {
        if (f.type !== 'date') return;
        var value = vals[f.id], day = U.fields.dpart(value);
        if (!day) return;
        var rep = vals[U.fields.repKey(f)] || '', rem = vals[U.fields.remKey(f)] === 'at';
        if (rem || rep) reminded = true;
        if (!withDue) return;
        var date = { eff: U.fields.nextDay(day, rep), time: U.fields.tpart(value), rem: rem, rep: rep,
          tag: tag, tagId: tag.id, fieldId: f.id, value: value, day: day };
        if (rem || rep) { if (!due || date.eff < due.eff) due = date; }
        else if (!plain || date.eff < plain.eff) plain = date;
      });
    });
    return { isTask: checkbox || capture || taskTag || reminded, done: done,
      captureOnly: capture && !node.cb && !taskTag && !reminded, due: due || plain };
  }
  U.taskState = { classify: classify };
})();
;
/* js/page-label.js */
/* A page title is stored as typed. Presentation can choose whether to trim it,
   and whether an unnamed or missing page gets a different label. */
(function () {
  'use strict';
  var U = window.Ultima;
  var untitled = 'Untitled', missing = 'Missing page';
  function display(value, trim) {
    return typeof value === 'string' ? (trim ? value.trim() : value) : '';
  }
  function text(value, trim) { return display(value, trim) || untitled; }
  function title(node, trim) { return text(node && node.title, trim); }
  function reference(node, unavailable) {
    return !node || node.deleted ? (unavailable === undefined ? missing : unavailable) : title(node);
  }
  /* Keep ranking, fallback order and what gets indexed for Search in Search.
     This descriptor identifies the source independently of its displayed text. */
  function describe(node, candidates, trim) {
    var value = display(node && node.title, trim);
    if (value) return { text: value, status: 'named', source: 'title' };
    var status = node ? 'empty' : 'missing';
    for (var i = 0; candidates && i < candidates.length; i++) {
      value = display(candidates[i][1], trim);
      if (value) return { text: value, status: status, source: candidates[i][0] };
    }
    return { text: untitled, status: status, source: 'placeholder' };
  }
  U.pageLabel = { untitled: untitled, text: text, title: title, reference: reference, describe: describe };
})();
;
/* js/cloud-ui.js */
/* Cloud attachment pickers, device downloads and small synced references. No public links are created. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el, CACHE = 'ult-device-cloudfiles-v1', SAVED = '/cloud-links/', epoch = 0, tail = Promise.resolve();
  var names = { od: 'OneDrive', dbx: 'Dropbox' };
  function branded(name) { return U.fields.cloudGlyph(name); }
  function valid(item) {
    if (!item || (item.provider !== 'od' && item.provider !== 'dbx') || typeof item.id !== 'string' || !item.id || item.id.length > 256 || typeof item.rev !== 'string' || !item.rev || typeof item.name !== 'string' || !item.name || !Number.isSafeInteger(item.size) || item.size < 0) return null;
    return { provider: item.provider, id: item.id, name: item.name, rev: item.rev, size: item.size };
  }
  function button(label, cls) { var b = el('button', label || null, cls); b.type = 'button'; return b; }
  function ibtn(label, icon) {
    var b = button('', 'cl-ibtn'); b.title = label; b.setAttribute('aria-label', label); b.appendChild(U.fields.cloudGlyph(icon, true) || U.fields.svg(icon, 'ic cl-icon')); return b;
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
    b.appendChild(U.fields.cloudGlyph(icon, true) || U.fields.svg(icon, 'ic cl-icon'));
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
      return { mode: 'downloaded', item: d.item, pdf: /^application\/pdf$/i.test(fileType(d.item.name, d.blob.type)) };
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
    return rows.sort(function (a, b) { return U.fields.compareDisplayName(a.name, b.name) || a.rev.localeCompare(b.rev); });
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
      if (preview) {
        showViewer(win, blob, d.item.name, type);
        if (notice) await warn('Version uncertain', notice);
        return;
      }
      if (win) win.close();
      /* Never navigate to a same-origin blob supplied by the cloud (e.g. HTML or SVG). */
      var url = URL.createObjectURL(blob), a = el('a');
      a.href = url; a.download = d.item.name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
      if (notice) await warn('Version uncertain', notice);
    } catch (e) { if (win) win.close(); throw e; }
  }
  function choose(provider, stillHere) {
    var sameSession = U.data.replaceSession(), seq = U._renderSeq;
    function active() { return !U.session.changing && sameSession() && seq === U._renderSeq && (!stillHere || stillHere()); }
    function start() {
      return U.cloudPicker(provider, { heading: heading, button: button, warn: warn, reason: reason,
        names: names, fileName: fileName, ibtn: ibtn, option: option, linkPath: linkPath, valid: valid, SAVED: SAVED }, sameSession);
    }
    if (!active()) return Promise.resolve(null);
    if (U.cloudPicker) return start();
    var loading = el('p', 'Loading cloud files…', 'cl-current');
    loading.setAttribute('role', 'status');
    var body = el('div'); body.appendChild(loading);
    heading(names[provider], provider, body);
    return U.loadCloudPicker().then(function () {
      if (!body.isConnected) return null;
      if (!active()) { U.modal.close(); return null; }
      return start();
    }, function () {
      if (!body.isConnected) return null;
      if (!active()) { U.modal.close(); return null; }
      return warn('Cloud file picker did not load', 'Your files were not changed. Close this message and try again.').then(function () { return null; });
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
      var input = U.fields.nameInput({ cls: 'rename-input cl-rename', label: 'File name', value: parts.base, maxLength: 160, spellcheck: false, dir: 'auto' });
      var ext = U.fields.nameInput({ cls: 'rename-input cl-rename cl-renext', label: 'File extension', value: parts.ext, maxLength: 20, spellcheck: false });
      row.appendChild(U.fields.renameField(input, 'File name'));
      row.appendChild(U.fields.renameField(ext, 'Extension'));
      body.appendChild(row);
      var msg = el('p', null, 'cl-error'); msg.hidden = true; body.appendChild(msg);
      var actions = U.fields.renameActions(false), cancel = actions.cancel, save = actions.rename;
      cancel.onclick = function () { U.modal.close(); };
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
      body.appendChild(actions.bar);
      /* Closing after a partial failure still reports the renamed reference,
         so the row follows the cloud instead of showing the old name. */
      U.modal.open('Rename file', body, { cls: 'cloud-panel rename-dialog', onClose: function () { finish(pending); } });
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
          } else {
            var ready = !result || !result.pdf || await import('./pdf-offline.js').then(function () { return window.UltimaPdfOffline.preparePdf(); }).catch(function () { return false; });
            show('current');
            if (!ready) await warn('PDF saved on this device', 'The file was saved, but the offline viewer is not ready. Open the PDF online to finish preparing it. You can still download the saved file.');
          }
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
  function showViewer(win, blob, name, type) {
    var url = URL.createObjectURL(blob);
    var view = new URL('viewer.html', location.href);
    view.search = new URLSearchParams({ src: url, name: name, type: type }).toString();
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
  }
  U.cloudUI = { choose: choose, line: line, fileName: fileName, icon: branded, valid: valid, names: names, downloads: downloads, delLocal: delLocal, clear: clearDevice, remember: remember, deleteScope: deleteScope, lineOnlyReview: lineOnlyReview, bulkDelete: bulkCloudDelete, pendingDeletes: pendingCloudDeletions,
    deleteResult: cloudDeletionResult, deleteAccountsMatch: isOriginalAccount, checkDeletion: checkCloudDeletion, dismissDeletion: dismissCloudDeletion,
    pendingDeviceDeletes: pendingDeviceDeletes, deviceReview: deviceReview, bulkDeviceDelete: bulkDeviceDelete, deviceAccountsMatch: deviceAccountsMatch,
    deviceResult: deviceResult, checkDeviceDelete: checkDeviceDelete, finishDeviceDelete: finishDeviceDelete, dismissDeviceDelete: dismissDeviceDelete,
    openDownload: openDownload, showViewer: showViewer };
})();
;
/* js/audio.js */
/* Voice audio lives in the cloud only (Dropbox or OneDrive), never in the app's own storage.
   save    on stop: upload to every connected store and check the copy (by the store's hash, else a read-back). Not connected or the upload fails:
           the audio waits on this device (the 'queue' store) and is uploaded later by flush; it is only removed after the check passes.
   url     play: the audio is fetched into memory as a blob URL (the caller revokes it); nothing is kept.
   remove  delete from the stores and from the waiting list.
   flush   upload what waits; first moves audio saved by older versions (/records/ in the file store) into the waiting list. */
(function () {
  'use strict';
  var U = window.Ultima, store = U.store;
  var errs = {}, pend = {}, busy = null, again = false;
  // An older open app can offer a queue entry without clearing its tag.
  // Trust fresh provenance only within this foreground offline period.
  var localProofs = new Map(), offlineEpoch = 0;
  function clearLocalProofs() { offlineEpoch++; localProofs.clear(); }
  window.addEventListener('online', clearLocalProofs);
  window.addEventListener('pagehide', clearLocalProofs);
  document.addEventListener('freeze', clearLocalProofs);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') clearLocalProofs();
  });
  function canProveLocal() { return navigator.onLine === false && document.visibilityState === 'visible'; }


  function path(id) { return '/records/' + id + '.webm'; }
  function same(a, b) {
    var x = U.blob.toBytes(a), y = U.blob.toBytes(b);
    if (x.length !== y.length) return false;
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }

  /* The upload answer can prove the stored copy itself: Dropbox's content_hash (SHA-256 over the SHA-256 of
     each 4 MB piece, one piece for a memo) and OneDrive's sha256Hex. -> true/false, or null when no hash
     came back and the copy still needs the read-back check. */
  async function hashMatch(R, m, data) {
    if (!m || !m.hash || !window.crypto || !crypto.subtle) return null;
    var bytes = U.blob.toBytes(data), h;
    if (R.id === 'dbx') {
      var BS = 4 * 1024 * 1024, n = Math.max(1, Math.ceil(bytes.length / BS)), cat = new Uint8Array(32 * n);
      for (var i = 0; i < n; i++) cat.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice(i * BS, (i + 1) * BS))), i * 32);
      h = hex(await crypto.subtle.digest('SHA-256', cat));
    } else {
      h = hex(await crypto.subtle.digest('SHA-256', bytes));
    }
    return h === String(m.hash).toLowerCase();
  }

  /* Write to one store and check the copy: by hash when the upload answer carries one (no download), else by reading it back. */
  async function put(R, id, data) {
    var p = path(id), m;
    try { m = await R.api.upload(p, data, null); }
    catch (e) {
      if (e.kind !== 'conflict') throw e;                    /* already there: replace it */
      var mm = await R.api.meta(p);
      m = await R.api.upload(p, data, mm && mm.rev);
    }
    var hm = await hashMatch(R, m, data);
    if (hm === true) return;
    if (hm === false) throw new Error('Upload check failed');
    var back = await R.api.download(p);
    if (!same(back.text, data)) throw new Error('Upload check failed');
  }

  function recountWaiting() {
    return U.sync && U.sync.recountAudio ? U.sync.recountAudio().catch(function () {}) : Promise.resolve();
  }

  function waiting() { return store.queueAll().then(function (a) { return a.filter(function (x) { return x.nid; }); }); }

  function withRecording(id, fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.audio.' + id, fn) : fn();
  }
  async function purgeWaiting(id) {
    var jobs = await store.listMeta('purge.');
    return jobs.some(function (job) { return job.ids.indexOf(id) >= 0; });
  }


  async function moveOld() {
    var old = (await store.list('/records/')).filter(function (r) { return /\.webm$/i.test(r.path) && !r.deleted && r.content; });
    for (var i = 0; i < old.length; i++) {
      var id = old[i].path.replace(/^.*\//, '').replace(/\.webm$/i, '');
      await store.addQueue({ nid: id, data: old[i].content });   /* kept in the waiting list first, then dropped from the file store */
      await store.remove(old[i].path);
    }
    return old.length;
  }

  /* Update the notes already on screen (no redraw of the page): the text changes, and it goes away when the audio is in the cloud. */
  function paint() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-an]'), function (e) {
      var t = A.note(e.getAttribute('data-an'));
      if (t) e.textContent = t; else e.remove();
    });
  }

  /* Stores sync has paused (different account, empty folder, mass deletion) get no audio
     writes or reads either, until the user decides in Settings. */
  function liveStores() {
    return U.session.active().filter(function (r) { return !(U.sync && U.sync.isPaused(r.id)); });
  }
  function anyPaused() {
    return U.session.active().some(function (r) { return U.sync && U.sync.isPaused(r.id); });
  }

  /* One round: move old audio into the waiting list, upload everything that waits.  */
  async function round() {
    if (navigator.onLine === false) return;
    if (U.session.signedIn()) {
      try { await U.devices.requireAdmission(); }
      catch (e) {
        (await waiting()).forEach(function (item) { pend[item.nid] = 1; errs[item.nid] = e.message + ' Kept on this device.'; });
        return;
      }
    }
    if (await moveOld()) await recountWaiting();
    var items = await waiting(), rs = liveStores();
    items.forEach(function (x) { pend[x.nid] = 1; });
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      await withRecording(item.nid, async function () {
        if (await purgeWaiting(item.nid)) return;
        // The same queue entry may have been finished in another browser tab.
        var it = await store.queueGet(item.id);
        if (!it || it.nid !== item.nid) return;
        if (rs.length && !await store.markRecordingOffered(it.id, it.nid)) return;
        var ok = rs.length > 0 && !anyPaused();
        errs[it.nid] = rs.length ? '' : 'Not in the cloud. Connect Dropbox or OneDrive in Settings.';
        for (var j = 0; j < rs.length; j++) {
          try { await put(rs[j], it.nid, it.data); }
          catch (e) { ok = false; errs[it.nid] = 'Not uploaded yet: ' + (e.kind === 'network' ? 'no connection' : e.message) + '. Kept on this phone.'; }
        }
        if (ok) { await store.queueRemove(it.id); U.devices.markAudio(); delete errs[it.nid]; delete pend[it.nid]; }
      });
    }
  }

  /* ---- Playback/export copy choice (read-only) ----
     Nothing below writes, deletes, uploads, or touches the waiting list;
     save/put/round/remove above and below are exactly as published.
     A waiting copy is this device's newest recording of the line (queue
     order is arrival order, so the last waiting copy wins over an older
     duplicate and over the cloud). Otherwise every live store's copy is
     read: identical copies are interchangeable, differing copies are
     ordered by the store's modified time and the newest is authoritative.
     Differing copies that cannot be ordered (equal or missing modified
     times) are a conflict: neither is played or exported, the conflict is
     surfaced in note(id), and both copies are left exactly where they are. */
  var CONFLICT = 'Two different copies of this recording exist and neither is newer, so neither was played or exported. Nothing was deleted.';

  /* The real type from the bytes: a recording made where MediaRecorder
     gives MP4/AAC (Safari) is stored under the live .webm name and read
     back labelled WebM, which some browsers then refuse to play. */
  function sniffMime(data) {
    var b;
    try { b = U.blob.toBytes(data); } catch (e) { return ''; }
    function tag(at, s) {
      if (b.length < at + s.length) return false;
      for (var i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
      return true;
    }
    if (tag(4, 'ftyp')) return 'audio/mp4';
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
    if (tag(0, 'OggS')) return 'audio/ogg';
    if (tag(0, 'RIFF') && tag(8, 'WAVE')) return 'audio/wav';
    if (tag(0, 'ID3') || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return 'audio/mpeg';
    return '';
  }
  function declaredMime(data) {
    var m = /^data:([^;,]*)/.exec(String(data || ''));
    return m && m[1] ? m[1].toLowerCase() : '';
  }
  /* The copy as a data URL typed by its bytes, so an export never inherits
     the .webm label for MP4 bytes; already-correct data is returned as-is. */
  function typedData(data) {
    var mime = sniffMime(data);
    if (!mime || mime === declaredMime(data)) return data;
    return 'data:' + mime + ';base64,' + String(data).slice(String(data).indexOf(',') + 1);
  }

  /* -> { data } | { conflict: true } | { why } */
  async function readCopy(id) {
    var w = (await waiting()).filter(function (x) { return x.nid === id && x.data; });
    if (w.length) return { data: w[w.length - 1].data };
    if(U.workspaceChoice&&localStorage.getItem(U.workspaceChoice)!==null) {
      var local=await store.get(path(id));
      return local&&!local.deleted?{data:local.content}:{why:'Could not verify the recording in this workspace.'};
    }
    var rs = liveStores();
    if (!rs.length) return { why: 'Connect Dropbox or OneDrive to play it.' };
    var found = [], offline = false, failed = false;
    for (var i = 0; i < rs.length; i++) {
      try {
        var d = await rs[i].api.download(path(id));
        if (d && d.text) found.push({ data: d.text, modified: Date.parse(d.modified || '') });
      } catch (e) {
        if (e.kind === 'network') offline = true;
        else if (e.kind !== 'notfound') failed = true;
      }
    }
    if (!found.length) {
      return { why: offline ? 'No connection. The audio is in your cloud.'
        : failed ? 'Could not load the audio.' : 'The audio is not in your cloud.' };
    }
    var differ = found.some(function (f) { return !same(f.data, found[0].data); });
    if (!differ) return { data: found[0].data };
    var timed = found.filter(function (f) { return isFinite(f.modified); });
    if (timed.length === found.length) {
      var newest = Math.max.apply(null, found.map(function (f) { return f.modified; }));
      var top = found.filter(function (f) { return f.modified === newest; });
      if (top.every(function (f) { return same(f.data, top[0].data); })) return { data: top[0].data };
    }
    return { conflict: true };
  }

  var A = U.audio = {
    /* Keep the audio on the device and return at once; the upload and check run in the background. */
    save: async function (id, data, fresh) {
      if(U.generationRuntime?.selected()) {
        await withRecording(id,function () {return store.queueGenerationRecording(id,data,fresh);});
        pend[id]=1;await recountWaiting();return;
      }
      await withRecording(id, async function () {
        var entry = { nid: id, data: data }, epoch = offlineEpoch;
        if (fresh && canProveLocal() && navigator.locks && navigator.locks.request &&
          !await store.get(U.tree.path(id)) && !await store.get(path(id)) && !(await waiting()).some(function (row) { return row.nid === id; })) entry.neverOffered = 1;
        var key = await store.addQueue(entry);
        if (entry.neverOffered && canProveLocal() && epoch === offlineEpoch) localProofs.set(id, key);
      });
      pend[id] = 1;
      await recountWaiting();
      A.flush();
    },

    // Only this foreground offline period can prove that older clients
    // did not offer the bytes; a persisted tag alone is never evidence.
    withRestoreProof: function (ids, action) {
      var ordered = ids.slice().sort();
      function next(index) {
        if (index !== ordered.length) return withRecording(ordered[index], function () { return next(index + 1); });
        return waiting().then(function (queue) {
          var proof = new Set();
          if (canProveLocal()) ordered.forEach(function (id) {
            var rows = queue.filter(function (row) { return row.nid === id; });
            if (rows.length === 1 && rows[0].neverOffered === 1 && rows[0].id === localProofs.get(id) && rows[0].data) proof.add(id);
          });
          var epoch = offlineEpoch;
          return action(proof, function () { return epoch === offlineEpoch && canProveLocal(); });
        });
      }
      return next(0);
    },

    fail: function (id, msg) { errs[id] = msg; },
    syncApplied:function (ids) {ids.forEach(function (id) {delete pend[id];delete errs[id];});paint();},

    /* The recording as a data URL (authoritative copy, typed by its bytes), or null.
       Used by Backup's include-recordings export; never deletes anything.
       A conflict returns null (the export counts it missed) and says why in note(id). */
    fetchData: async function (id) {
      var r = await readCopy(id);
      if (r.conflict) { errs[id] = CONFLICT; return null; }
      if (!r.data) return null;
      if (errs[id] === CONFLICT) delete errs[id];
      return typedData(r.data);
    },

    /* The one-line message for audio that is not in the cloud yet ('' when there is nothing to say). */
    note: function (id) {
      if (pend[id] && U.generationRuntime?.selected()) return 'Waiting for OneDrive Sync. Kept on this device.';
      if (pend[id] && navigator.onLine === false) return 'Waiting to upload. Kept on this device.';
      return errs[id] || (pend[id] ? 'Uploading' : '');
    },

    idle: function () { return busy || Promise.resolve(); },

    flush: function () {
      if (U.session.changing || !U.session.signedIn() || U.generationRuntime?.selected()) return Promise.resolve();
      if (busy) { again = true; return busy; }          /* audio added while one round runs is taken by another round */
      busy = (async function () {
        do {
          again = false;
          try { await round(); } catch (e) { /* the audio stays where it is; the next flush tries again */ }
          await recountWaiting();
          paint();
        } while (again && !U.session.changing);
        busy = null;
      })();
      return busy;
    },

    /* A blob URL of the authoritative copy, typed by its bytes, or null
       with a reason (including a copy conflict) in note(id). */
    url: async function (id) {
      var r = await readCopy(id);
      if (r.conflict) { errs[id] = CONFLICT; return null; }
      if (!r.data) { errs[id] = r.why; return null; }
      delete errs[id];
      return URL.createObjectURL(new Blob([U.blob.toBytes(r.data)],
        { type: sniffMime(r.data) || declaredMime(r.data) || 'audio/webm' }));
    },

    /* A03 only: bind permanent deletion to the reviewed cloud revisions and
       waiting copies. The ordinary recording removal and upload paths stay as-is. */
    reviewPurge: async function (id, providers, verifyAccounts) {
      return withRecording(id, async function () {
        if (await store.get(path(id))) throw new Error('This recording is still in older on-device storage. Migrate it before permanent deletion.');
        var expected = [];
        for (var provider of providers) {
          await verifyAccounts();
          var R = U.session.get(provider), m = await R.api.meta(path(id));
          if (m && !m.rev) throw new Error('Could not verify the recording version.');
          expected.push({ provider: provider, rev: m ? m.rev : null });
        }
        await verifyAccounts();
        var queue = (await waiting()).filter(function (row) { return row.nid === id; }).map(function (row) { return row.id; }).sort();
        return { id: id, stores: expected, queue: queue };
      });
    },
    removeReviewedPurge: function (review, verifyAccounts) {
      return withRecording(review.id, async function () {
        var queue = (await waiting()).filter(function (row) { return row.nid === review.id; }).map(function (row) { return row.id; }).sort();
        if (JSON.stringify(queue) !== JSON.stringify(review.queue) && queue.length) throw new Error('The waiting recording changed. It was kept on this device.');
        var active = [], target = path(review.id);
        var one = review.stores.find(function (entry) { return entry.provider === 'od'; });
        if (!one && review.stores.some(function (entry) { return entry.provider === 'dbx'; })) {
          throw new Error('Verify the recording on OneDrive before changing its Dropbox backup.');
        }
        for (var expected of review.stores) {
          await verifyAccounts();
          var R = U.session.get(expected.provider), m = await R.api.meta(target);
          if (!m) continue;  // idempotent retry: an already absent copy is not a deletion request
          if (!expected.rev || m.rev !== expected.rev) throw new Error('A newer recording was kept. Review the cloud copy before continuing.');
          active.push({ store: R, rev: expected.rev });
        }
        active.sort(function (a,b) { return Number(b.store.id === 'od') - Number(a.store.id === 'od'); });
        async function backupMayChange() {
          await verifyAccounts();
          var od = U.session.get('od');
          if (!od || await od.api.meta(target)) throw U.remoteTransport.fail('device-hold','Confirm the recording deletion on OneDrive before removing its Dropbox backup.');
          await verifyAccounts();
        }
        for (var item of active) {
          await verifyAccounts();
          var backup = item.store.id === 'dbx' ? backupMayChange : undefined;
          if (backup) await backup();
          try { await item.store.api.remove(target,item.rev,backup); }
          catch (e) { if (e.kind !== 'notfound') throw e; }
          if (await item.store.api.meta(target)) throw new Error('The recording deletion is not confirmed.');
        }
        await verifyAccounts();
        await store.removeReviewedQueue(review.id, queue);
        delete errs[review.id]; delete pend[review.id];
        await recountWaiting();
      });
    }
  };
})();
;
/* js/record.js */
/* Voice records: a line carries a recording ({ a: { dur } }). The audio is kept in the cloud only (audio.js).
   Recording is Opus in WebM (mono, 24 kbps). */
(function () {
  'use strict';
  var U = window.Ultima;

  /* ============ Recording ============ */
  var acquiring = false, writing = false;
  var rec = null;
  var LIMIT_MS = 60 * 60 * 1000, WARN_MS = LIMIT_MS - 5 * 60 * 1000;

  function fmt(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function elapsed(r) { return Math.max(0, performance.now() - r.mono, Date.now() - r.t0); }

  function showLimitNotice(r, message) {
    if (!r.notice) {
      r.notice = U.el('div', null, 'upd rec-limit-notice');
      r.notice.setAttribute('role', 'status');
      r.notice.appendChild(U.el('span'));
      document.body.appendChild(r.notice);
    }
    r.notice.firstChild.textContent = message;
  }
  function hideLimitNotice(r) { if (r.notice) { r.notice.remove(); r.notice = null; } }

  function tick(r) {
    if (rec !== r || r.stopping) return;
    var ms = elapsed(r), s = document.getElementById('rectime-' + r.id);
    if (s) s.textContent = fmt(Math.min(ms, LIMIT_MS) / 1000);
    if (ms >= LIMIT_MS) {
      stopRecording(r, true);
    } else if (ms >= WARN_MS && !r.warned) {
      r.warned = true;
      showLimitNotice(r, '5-minute warning: recording stops and saves at 60 minutes.');
    }
  }
  function resumeLimit() { if (rec) tick(rec); }
  window.addEventListener('pageshow', resumeLimit);
  window.addEventListener('focus', resumeLimit);
  document.addEventListener('visibilitychange', resumeLimit);

  /* The one teardown for a recording, however it ends: detach the recorder's
     handlers so a late data/stop/error event from it can do nothing, stop the
     recorder if it is still running, release the mic, clear the timer and
     drop the pending state. Only the recording it is given is torn down, so
     a stale event can never kill a newer recording. */
  function cleanup(r) {
    if (!r) return;
    if (rec === r) rec = null;
    clearInterval(r.timer);
    clearTimeout(r.warnTimer);
    clearTimeout(r.limitTimer);
    r.timer = r.warnTimer = r.limitTimer = null;
    r.mr.ondataavailable = null;
    r.mr.onstop = null;
    r.mr.onerror = null;
    if (r.mr.state && r.mr.state !== 'inactive') { try { r.mr.stop(); } catch (e) {} }
    if (r.stream) r.stream.getTracks().forEach(function (t) { t.stop(); });
    r.chunks = [];
  }

  /* A failed recording ends here, exactly once: cleaned up, partial audio
     discarded (never saved), and hooks.fail() shows the retryable failure. */
  function failRecording(r) {
    if (!r || r.settled) return;
    r.settled = true;
    var hooks = r.hooks;
    cleanup(r);
    hideLimitNotice(r);
    if (r.release) r.release();
    hooks.fail();
  }

  function captureLock(id) { return 'ultima.record.capture.' + id; }

  async function assertNoCapture(ids) {
    if (!navigator.locks || !navigator.locks.query) throw new Error('Could not check for recordings in other tabs. Nothing was deleted.');
    var names = new Set(ids.map(captureLock)), state = await navigator.locks.query();
    if ((state.held || []).concat(state.pending || []).some(function (lock) { return names.has(lock.name); })) {
      throw new Error('A recording is still running or saving on one of these lines. Finish it before deleting. Nothing was deleted.');
    }
  }

  /* Start recording into line node. hooks: { redraw, done(a), fail() } */
  function start(node, hooks) {
    if (rec || acquiring || writing || U.session.changing) return hooks.fail();
    if (U.store?.workspaceCurrent && !U.store.workspaceCurrent()) return hooks.fail('Reopen Ultima before recording in this tab.');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return hooks.fail();
    acquiring = true;
    function refused(reason, release) {
      if (release) release();
      acquiring = false;
      hooks.fail(reason);
    }
    async function acquire(release) {
      var stream, r;
      try {
        var reason = hooks.prepare && await hooks.prepare();
        if (reason) { refused(reason, release); return; }
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
        if (U.session.changing || hooks.stillHere && !hooks.stillHere()) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          refused('The recording location changed before the microphone opened.', release); return;
        }
        acquiring = false;
        var mr;
        try { mr = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24000 }); }
        catch (e) { mr = new MediaRecorder(stream); }
        r = { id: node.id, fresh: !!node._new, mr: mr, stream: stream, chunks: [], t0: Date.now(), mono: performance.now(), hooks: hooks, settled: false, release: release };
        rec = r;
        mr.ondataavailable = function (e) { if (rec === r && !r.settled && e.data && e.data.size) r.chunks.push(e.data); };
        mr.onstop = function () { finish(r); };
        mr.onerror = function () { failRecording(r); };
        mr.start(1000);
        r.timer = setInterval(function () { tick(r); }, 500);
        r.warnTimer = setTimeout(function () { tick(r); }, WARN_MS);
        r.limitTimer = setTimeout(function () { tick(r); }, LIMIT_MS);
        hooks.redraw();
      } catch (e) {
        if (r) { failRecording(r); return; }
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        refused(null, release);
      }
    }
    if (!navigator.locks || !navigator.locks.request) {
      if (!hooks.prepare || node._new) acquire();
      else refused('This browser cannot check for another tab recording on this line. Add a new line to record safely.');
      return;
    }
    navigator.locks.request('ultima.workspace.capture', {mode:'shared',ifAvailable:true},function (scope) {
      if (!scope || U.store?.workspaceCurrent && !U.store.workspaceCurrent()) {
        refused('Reopen Ultima before recording if this device was just set up.'); return;
      }
      if (!hooks.prepare) return new Promise(function (release) { acquire(release); });
      return navigator.locks.request(captureLock(node.id), { ifAvailable: true }, function (lock) {
        if (!lock) { refused('This line is recording in another tab. Nothing was recorded here.'); return; }
        // Both locks stay held through the local queue and line saves.
        return new Promise(function (release) { acquire(release); });
      });
    }).catch(function () { refused('Could not check recording in other tabs. Try again.'); });
  }

  function finish(r) {
    if (!r || r.settled) return;   /* an error already ended it: never save the partial */
    r.settled = true;
    var blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
    var dur = Math.round((r.stopElapsed == null ? elapsed(r) : r.stopElapsed) / 1000);
    var hooks = r.hooks, id = r.id;
    cleanup(r);
    if (!blob.size || dur < 1) { hideLimitNotice(r); if (r.release) r.release(); return hooks.fail(); }
    writing = true;
    U.blob.fromBlob(blob).then(function (dataUrl) {
      return U.audio.save(id, dataUrl, r.fresh);
    }).then(function () { return hooks.done({ dur: dur }); })
      .catch(function () { hooks.fail(); }).finally(function () {
        hideLimitNotice(r); writing = false; if (r.release) r.release();
        if(U.generationRuntime?.selected())U.runSync(true);
      });
  }

  function stopRecording(r, limit) {
    if (!r || rec !== r || r.stopping || r.settled) return;
    r.stopping = true;
    r.stopElapsed = elapsed(r);
    if (limit) showLimitNotice(r, 'Recording reached the 60-minute limit. Finishing the save…');
    else hideLimitNotice(r);
    if (r.mr.state !== 'inactive') { try { r.mr.stop(); } catch (e) { failRecording(r); } }
  }
  function stop() { stopRecording(rec, false); }

  /* ============ Playback ============ */
  var play = null;  /* { id, audio, url, hooks } */
  var loading = null, playGeneration = 0;

  function stopPlay() {
    ++playGeneration; loading = null;
    if (play) { play.audio.pause(); URL.revokeObjectURL(play.url); var h = play.hooks; play = null; h.redraw(); }
  }

  /* Move the progress bar and clock of the playing record without redrawing the page. */
  function paint(id, cur, dur) {
    var b = document.querySelector('[data-rb="' + id + '"] i'), t = document.querySelector('[data-rt="' + id + '"]');
    if (b) b.style.width = (dur ? Math.min(100, 100 * cur / dur) : 0) + '%';
    if (t) t.textContent = fmt(cur) + ' / ' + fmt(dur);
  }

  /* Play the record (from 'at' seconds when given); tapping it again stops. */
  function playRec(node, hooks, at) {
    if (play && play.id === node.id && at == null) { stopPlay(); return; }
    if (loading === node.id) return;
    stopPlay();
    var generation = playGeneration;
    loading = node.id;
    U.audio.url(node.id).then(function (url) {
      if (generation !== playGeneration) { if (url) URL.revokeObjectURL(url); return; }
      loading = null;
      if (!url) { hooks.redraw(); return; }
      var a = new Audio(url), dur = node.a ? node.a.dur : 0;
      play = { id: node.id, audio: a, url: url, hooks: hooks };
      function stopIfCurrent() { if (play && play.audio === a) stopPlay(); }
      a.onended = stopIfCurrent;
      a.onerror = stopIfCurrent;
      a.ontimeupdate = function () { paint(node.id, a.currentTime, dur); };
      if (at) a.currentTime = at;
      a.play().catch(stopIfCurrent);
      hooks.redraw();
    }).catch(function () {
      if (generation !== playGeneration) return;
      stopPlay();
      U.audio.fail(node.id, 'Could not load the recording.');
      hooks.redraw();
    });
  }

  function seek(id, sec) { if (play && play.id === id) play.audio.currentTime = sec; }
  function position(id) { return play && play.id === id ? play.audio.currentTime : 0; }

  U.record = {
    isBusy: function () { return acquiring || !!rec || writing; },
    recording: function () { return rec ? rec.id : null; },
    assertNoCapture: assertNoCapture,
    start: start,
    stop: stop,
    playing: function () { return play ? play.id : null; },
    play: playRec,
    seek: seek,
    position: position,
    stopPlay: stopPlay,
    fmt: fmt
  };
})();
;
/* js/tags.js */
/* Ultima supertags data layer (part B).
   A tag is data, not code: one small JSON file per tag definition in /tags/, and one small JSON
   file per item that carries tags in /tagdata/. The items themselves stay tree nodes (/nodes/).
   Everything goes through U.data and U.tree, so the approved sync rules apply unchanged:
   rev-based, conditional push, offline-first, conflicts surface to the user.

   Full specification: FORMAT.md. A file with a newer v is read-only here, never rewritten older.
   Tag definition file, /tags/<id>.json:
     { v, id, name, color, fields, views, order, deleted }
     v       format version (FMT)
     color   validated hex
     fields  [{ id, name, type, options? }]   type is one of U.fields.TYPES; options: [{ id, label, color }]
     views   [{ id, type: 'list'|'calendar'|'cards'|'tiles', range: 'agenda'|'week'|'month' (calendar), name, groupBy: fieldId|null, filters: [{ field, op, value }] }]
     deleted soft delete: the file stays so every device learns the tag is gone

   Item tag data file, /tagdata/<nodeId>.json:
     { v, id, tags: [tagId], values: { tagId: { fieldId: value } } } */
(function () {
  'use strict';
  var U = window.Ultima;

  var FMT = U.format.FMT;
  var DIR = '/tags/', TDIR = '/tagdata/';

  var rid = U.tree.rid;
  var VNAME = { list: 'List', calendar: 'Calendar', cards: 'Cards', tiles: 'Tiles' };
  function hex(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : '#34a46c'; }
  function path(id) { return DIR + id + '.json'; }
  function tpath(nodeId) { return TDIR + nodeId + '.json'; }

  function objects(list) {
    return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === 'object' && !Array.isArray(x); });
  }

  function parseDef(rec) {
    var n;
    try { n = JSON.parse(rec.content); } catch (e) { return null; }
    if (!n || typeof n !== 'object' || Array.isArray(n) || !n.id) return null;
    var dknown = { v: 1, id: 1, name: 1, color: 1, fields: 1, views: 1, order: 1, task: 1, deleted: 1 }, dx = {};
    for (var dk in n) if (!dknown[dk]) dx[dk] = n[dk];   // keys from a newer version are kept and written back (same policy as tree.js)
    return {
      id: String(n.id),
      name: n.name != null ? String(n.name) : '',
      color: hex(n.color),
      fields: objects(n.fields).map(function (f) {
        var fknown = { id: 1, name: 1, type: 1, options: 1 }, fx = {};
        for (var fk in f) if (!fknown[fk]) fx[fk] = f[fk];
        return {
          id: String(f.id || rid()),
          name: String(f.name || ''),
          type: U.fields.def(f.type).id,
          options: Array.isArray(f.options) ? objects(f.options).map(function (o) {
            var oknown = { id: 1, label: 1, color: 1 }, ox = {};
            for (var ok in o) if (!oknown[ok]) ox[ok] = o[ok];
            return { id: String(o.id || rid()), label: String(o.label || ''), color: hex(o.color), _x: ox };
          }) : undefined,
          _x: fx
        };
      }),
      views: objects(n.views).map(function (w) {
        var wknown = { id: 1, type: 1, name: 1, range: 1, groupBy: 1, filters: 1 }, wx = {};
        for (var wk in w) if (!wknown[wk]) wx[wk] = w[wk];
        return {
          id: String(w.id || rid()),
          type: ['calendar', 'cards', 'tiles'].indexOf(w.type) >= 0 ? w.type : 'list',
          name: String(w.name || VNAME[w.type] || 'List'),
          range: ['agenda', 'week', 'month'].indexOf(w.range) >= 0 ? w.range : 'agenda',
          groupBy: w.groupBy != null ? String(w.groupBy) : null,
          filters: Array.isArray(w.filters) ? w.filters : [],
          _x: wx
        };
      }),
      order: isFinite(+n.order) ? +n.order : 0,
      task: !!n.task,
      deleted: !!n.deleted,
      fmt: U.format.version(n),
      _x: dx
    };
  }

  function encodeDef(d) {
    var o = {};
    for (var k in (d._x || {})) o[k] = d._x[k];
    o.id = d.id; o.name = d.name; o.color = d.color;
    o.fields = (d.fields || []).map(function (f) {
      var fo = {};
      for (var fk in (f._x || {})) fo[fk] = f._x[fk];
      fo.id = f.id; fo.name = f.name; fo.type = f.type;
      if (f.options) fo.options = f.options.map(function (op) {
        var oo = {};
        for (var ok in (op._x || {})) oo[ok] = op._x[ok];
        oo.id = op.id; oo.label = op.label; oo.color = op.color;
        return oo;
      });
      return fo;
    });
    o.views = (d.views || []).map(function (w) {
      var wo = {};
      for (var wk in (w._x || {})) wo[wk] = w._x[wk];
      wo.id = w.id; wo.type = w.type; wo.name = w.name; wo.range = w.range; wo.groupBy = w.groupBy; wo.filters = w.filters;
      return wo;
    });
    o.order = d.order; o.task = !!d.task; o.deleted = !!d.deleted;
    return U.format.encode(o);
  }

  function saveDef(d) {
    return U.data.change(path(d.id), function (text) { if (text === null) return encodeDef(d); },false,null,null,null,null,null,'tag');
  }

  /* Definition editors change the latest record, not a snapshot from the open panel. */
  async function editDef(id, edit) {
    var def, p = path(id);
    await U.data.change(p, function (text) {
      def = text === null ? null : parseDef({ path: p, content: text });
      if (!def || def.deleted) throw new Error('Unknown tag ' + id);
      if (edit(def) !== false) return encodeDef(def);
    });
    return def;
  }

  function parseData(rec) {
    var n = null, bad = false;
    try { n = JSON.parse(rec.content); } catch (e) { bad = rec.content != null; }
    if (!n || typeof n !== 'object' || Array.isArray(n)) { if (rec.content != null && n !== null) bad = true; n = {}; }
    var known = { v: 1, id: 1, tags: 1, values: 1 }, x = {};
    for (var k in n) if (!known[k]) x[k] = n[k];   // keys from a newer version are kept and written back
    return {
      id: String(n.id || rec.path.slice(TDIR.length, -'.json'.length)),
      tags: Array.isArray(n.tags) ? n.tags.map(String) : [],
      values: n.values && typeof n.values === 'object' ? n.values : {},
      fmt: U.format.version(n),
      _bad: bad,          // stored text exists but is not a tagdata object: reads as empty, edits refuse
      _x: x
    };
  }

  function encodeData(d) {
    var o = {};
    for (var k in (d._x || {})) o[k] = d._x[k];
    o.id = d.id; o.tags = d.tags; o.values = d.values;
    return U.format.encode(o);
  }

  function saveData(d) {
    return U.data.save(tpath(d.id), encodeData(d));
  }

  async function list(includeDeleted) {
    var recs = await U.data.list(DIR), out = [];
    recs.forEach(function (r) {
      if (r.deleted) return;
      var d = parseDef(r);
      if (d && (!d.deleted || includeDeleted === true)) out.push(d);
    });
    return out.sort(function (a, b) { return a.order - b.order || (a.id < b.id ? -1 : 1); });
  }

  async function get(id) {
    var rec = await U.data.read(path(id));
    if (!rec) return null;
    var d = parseDef({ content: rec, path: path(id) });
    return d && !d.deleted ? d : null;
  }

  /* Item ids carrying a tag (from the tagdata files, not the tree). */
  async function items(tagId) {
    var recs = await U.data.list(TDIR), out = [];
    recs.forEach(function (r) {
      if (r.deleted) return;
      var d = parseData(r);
      if (d.tags.indexOf(tagId) >= 0) out.push(d.id);
    });
    return out;
  }

  async function dataOf(nodeId) {
    var rec = await U.data.read(tpath(nodeId));
    return rec ? parseData({ content: rec, path: tpath(nodeId) }) : { id: nodeId, tags: [], values: {} };
  }

  function checkFieldDefinition(record, witness) {
    var def = record && !record.deleted && !U.format.isNewer(record.content) && parseDef(record);
    var field = def && !def.deleted && def.id === witness.tag && def.fields.find(function (f) { return f.id === witness.id && f.type === witness.type; });
    var missingOption = field && field.type === 'options' && witness.value != null && witness.value !== '' &&
      !(field.options || []).some(function (o) { return o.id === witness.value; });
    if (field && !missingOption) return;
    var message = missingOption ? 'That option was removed in another tab. The stored value was not changed.' :
      'This field was changed or removed. The stored value was not changed.';
    var error = new Error(message); error.kind = 'inline-field-state';
    error.review = async function () {
      var choice = await U.modal.ask('Field changed', message, [{ label: 'Refresh field', value: 'cancel', primary: true }], null);
      return choice === 'cancel' ? 'cancel' : undefined;
    };
    error.review.label = 'Reopen field';
    throw error;
  }

  async function changeTags(nodeId, update, localAttachment, witness, guardNode) {
    var target = tpath(nodeId), d;
    var edit = function (text, liveDef) {
      if (witness) checkFieldDefinition(liveDef, witness);
      d = parseData({ content: text, path: target });
      /* A corrupt tagdata file reads as empty but is never overwritten by an edit:
         the original may be repairable, and it stays visible in the raw export. */
      if (d._bad) throw new Error('"' + target.replace(/^\//, '') + '" is unreadable, so it was not overwritten. Nothing was changed.');
      if (update(d) === false) return;
      return d.tags.length ? encodeData(d) : null;
    };
    if (witness) await U.data.changeTagField(target, path(witness.tag), edit, localAttachment);
    else if (guardNode) await U.data.change(target, function (text, record, related, linked) {
      if (!guardNode(linked)) return;
      return edit(text);
    }, false, null, null, null, null, U.tree.path(nodeId));
    else await U.data.change(target, edit);
    return d;
  }

  function attachFile(nodeId, tagId, fieldId, previous, media, check) {
    var id = U.tree.rid();
    var attachment = { path: '/media/' + id + '.json', content: U.format.encode({ id: id, name: media.name, mime: media.mime, data: media.data }) };
    return changeTags(nodeId, function (d) {
      check();
      var fields = d.values[tagId];
      if (d.tags.indexOf(tagId) < 0 || ((fields && fields[fieldId]) || null) !== (previous || null)) {
        var error = new Error('The saved attachment changed. Reopen the Item before replacing it.');
        error.kind = 'inline-field-state'; throw error;
      }
      if (!fields) fields = d.values[tagId] = {};
      fields[fieldId] = id;
    }, attachment, { tag: tagId, id: fieldId, type: 'file' });
  }

  function tagChoiceUnavailable(message, reason) {
    var error = new Error(message); error.kind = 'tag-choice-stale'; error.reason = reason; throw error;
  }

  function liveTagChoice(nodeRecord, tagRecord, nodeId, tagId) {
    function available(r) { return r && !r.deleted && !(r.conflict && Object.keys(r.conflict).length); }
    var node = available(nodeRecord) && U.tree.parse(nodeRecord), def = available(tagRecord) && parseDef(tagRecord);
    if (U.session.changing || !node || node.problem || !node.node || node.node.id !== nodeId || node.node.deleted) {
      tagChoiceUnavailable('This item is no longer available for editing. Nothing was changed.', 'item');
    }
    if (!def || def.deleted || def.id !== tagId || def.fmt > FMT) {
      tagChoiceUnavailable('This tag is no longer available. Choose a current tag.', 'tag');
    }
    return { node: node.node, def: def };
  }

  function tagDataForEdit(target, text) {
    var data = parseData({ content: text, path: target });
    if (data._bad) throw new Error('"' + target.replace(/^\//, '') + '" is unreadable, so it was not overwritten. Nothing was changed.');
    return data;
  }

  function chooseTag(data, def) {
    var tagId = def.id, changed = false;
    if (data.tags.indexOf(tagId) < 0) { data.tags.push(tagId); changed = true; }
    if (!data.values[tagId]) { data.values[tagId] = {}; changed = true; }
    def.fields.forEach(function (f) {
      if (data.values[tagId][f.id] === undefined) { data.values[tagId][f.id] = U.fields.empty(f.type); changed = true; }
    });
    if (changed) return encodeData(data);
  }

  /* A picker can outlive either record. Read the current line, definition,
     and tagdata in the same write transaction, using only live field defaults. */
  async function tag(nodeId, tagId, check) {
    var target = tpath(nodeId);
    return U.data.change(target, function (text, record, related, linked) {
      if (check) check();
      var data = tagDataForEdit(target, text), current = liveTagChoice(linked[0], linked[1], nodeId, tagId);
      return chooseTag(data, current.def);
    }, false, null, null, null, null, [U.tree.path(nodeId), path(tagId)],'tagdata');
  }

  async function tagOnLine(id, tagId, checkTitle, checkAccount) {
    var saved;
    await U.data.addLineTag(id, tagId, function (nodeRecord, tagData, definition) {
      checkAccount();
      var current = liveTagChoice(nodeRecord, definition, id, tagId);
      saved = current.node;
      var patch = checkTitle(saved), next;
      if (patch && patch.title !== undefined) { saved.title = patch.title; next = U.tree.encode(saved); }
      var data = tagDataForEdit(tpath(id), tagData && !tagData.deleted ? tagData.content : null);
      return { node: next, tags: chooseTag(data, current.def) };
    }, true);
    return saved;
  }

  async function tagSelection(ids, tagId, stillHere) {
    return U.data.tagSelection(ids, tagId, function (definition, nodes, records) {
      if (!stillHere()) tagChoiceUnavailable('The selection changed. Choose the lines again.');
      return ids.map(function (id, i) {
        var current = liveTagChoice(nodes[i], definition, id, tagId), r = records[i];
        var data = tagDataForEdit(tpath(id), r && !r.deleted ? r.content : null);
        return chooseTag(data, current.def);
      });
    });
  }

  async function untag(nodeId, tagId, displayedValues, check) {
    var refused = false;
    function shape(values) {
      return JSON.stringify(Object.keys(values || {}).sort().map(function (key) { return [key, values[key]]; }));
    }
    var data = await changeTags(nodeId, function (d) {
      if (d.tags.indexOf(tagId) < 0) return false;
      if (shape(d.values[tagId]) !== shape(displayedValues)) { refused = true; return false; }
      d.tags = d.tags.filter(function (t) { return t !== tagId; });
      delete d.values[tagId];
    }, null, null, function (r) {
      check();
      var node = r && !r.deleted && U.tree.parse(r).node;
      if (!node || node.id !== nodeId || node.deleted) { refused = true; return false; }
      return true;
    });
    return refused ? null : data;
  }

  /* Changing a checkbox exposed by a task tag depends on both the node and
     the task tag still being present when the write runs. */
  async function setItemDone(nodeId, displayedTags, before, desired, check) {
    var nodePath = U.tree.path(nodeId), witnesses = [tpath(nodeId)].concat(displayedTags.map(path)), stale = false;
    function available(r) { return r && !r.deleted && !(r.conflict && Object.keys(r.conflict).length); }
    await U.data.change(nodePath, function (text, record, related, linked) {
      check();
      var node = available(record) && U.tree.parse(record).node;
      var tags = available(linked[0]) && parseData(linked[0]);
      var sameTask = tags && !tags._bad && tags.fmt <= FMT && displayedTags.some(function (id, i) {
        var def = available(linked[i + 1]) && parseDef(linked[i + 1]);
        return tags.tags.indexOf(id) >= 0 && def && def.id === id && !def.deleted && def.fmt <= FMT && def.task;
      });
      if (!node || node.id !== nodeId || node.deleted || !sameTask || (node.cb !== before && node.cb !== desired)) { stale = true; return; }
      if (node.cb === desired) return;
      var raw = JSON.parse(text); raw.cb = desired;
      return U.format.encode(raw);
    }, false, null, null, null, null, witnesses);
    return !stale;
  }

  async function setValues(nodeId, tagId, values, check, seenField) {
    var witness = seenField && { tag: tagId, id: seenField.id, type: seenField.type, value: values[seenField.id] };
    await changeTags(nodeId, function (d) {
      if (check && check(d) === false) return false;
      if (d.tags.indexOf(tagId) < 0) throw new Error('item does not carry tag ' + tagId);
      if (!d.values[tagId]) d.values[tagId] = {};
      Object.keys(values).forEach(function (id) { d.values[tagId][id] = values[id]; });
    }, null, witness);
  }

  function setValue(nodeId, tagId, fieldId, value, check, seenField) {
    var values = Object.create(null);
    values[fieldId] = value;
    return setValues(nodeId, tagId, values, check, seenField);
  }

  function carried(d, id) {
    return d.tags.indexOf(id) >= 0 || Object.prototype.hasOwnProperty.call(d.values, id);
  }

  function reviewRecords(id, recs) {
    var definition = null, related = [];
    recs.forEach(function (rec) {
      if (rec.deleted) return;
      if (rec.path.toLowerCase() === path(id).toLowerCase()) {
        definition = { rec: rec, def: parseDef(rec) };
      } else if (rec.path.indexOf(TDIR) === 0) {
        var data = parseData(rec);
        if (carried(data, id)) related.push({ rec: rec, data: data });
      }
    });
    if (!definition || !definition.def || definition.def.id !== id) throw new Error('This tag is no longer available.');
    related.sort(function (a, b) { return a.rec.path.localeCompare(b.rec.path); });
    var values = related.reduce(function (sum, item) {
      return sum + Object.keys(item.data.values[id] || {}).filter(function (key) { return key.indexOf('~') < 0; }).length;
    }, 0);
    var signature = [definition.rec].concat(related.map(function (x) { return x.rec; })).map(function (r) {
      return [r.path, r.v, r.content, r.conflict];
    });
    return { id: id, definition: definition, related: related, values: values, signature: JSON.stringify(signature) };
  }

  async function reviewRemoval(id) {
    var tokens = [localStorage.getItem('ultima.dbx.token'), localStorage.getItem('ultima.od.token')];
    var preview = reviewRecords(id, (await U.data.list(DIR)).concat(await U.data.list(TDIR)));
    preview.stillHere = function () {
      return localStorage.getItem('ultima.dbx.token') === tokens[0] && localStorage.getItem('ultima.od.token') === tokens[1];
    };
    return preview;
  }

  async function removeReviewed(preview) {
    return U.data.applyReviewedTagEdit(path(preview.id), preview.stillHere, function (recs) {
      var latest = reviewRecords(preview.id, recs);
      if (latest.signature !== preview.signature) throw new Error('The tag or its values changed after the preview. Review the updated counts and try again.');
      var writes = [];
      var def = latest.definition.def;
      if (!def.deleted) {
        def.deleted = true;
        writes.push({ path: latest.definition.rec.path, text: encodeDef(def) });
      }
      latest.related.forEach(function (item) {
        var d = item.data;
        d.tags = d.tags.filter(function (tagId) { return tagId !== preview.id; });
        delete d.values[preview.id];
        /* Keep unrelated fields and even an empty data record; other tag values
           and unknown keys are not part of this removal. */
        writes.push({ path: item.rec.path, text: encodeData(d) });
      });
      return writes;
    });
  }

  async function confirmRemoval(id) {
    try {
      if (!await U.outline.flushAndCheck()) return false;
      var preview = await reviewRemoval(id), definition = preview.definition.def;
      var title = definition.deleted ? 'Finish tag cleanup' : 'Delete tag';
      var n = preview.related.length, values = preview.values, details = document.createDocumentFragment();
      details.append('"', U.el('bdi', definition.name), '": removes this tag from ' + n + (n === 1 ? ' page' : ' pages') +
        ' and removes ' + values + (values === 1 ? ' stored field value.' : ' stored field values.') +
        ' The pages, other tags, and their values stay.');
      var answer = await U.modal.ask(title, details,
        [{ label: 'Cancel', value: 'cancel', primary: true }, { label: title, value: 'delete' }], 'cancel');
      if (answer !== 'delete') return false;
      await removeReviewed(preview);
      return true;
    } catch (e) {
      await U.modal.ask('Could not finish deleting this tag', (e && e.message || 'Nothing was removed.') + ' Review and try again.', [{ label: 'OK', value: true }], true);
      return false;
    }
  }

  U.tags = {
    FMT: FMT, DIR: DIR, TDIR: TDIR,
    saveDef: saveDef, saveData: saveData, parseDef: parseDef, encodeDef: encodeDef,
    parseData: parseData, encodeData: encodeData, tpath: tpath, path: path,
    list: list, get: get, items: items, editDef: editDef, dataOf: dataOf, tag: tag, tagOnLine: tagOnLine, tagSelection: tagSelection, untag: untag, setValue: setValue, setValues: setValues, attachFile: attachFile, setItemDone: setItemDone,

    /* New tag with one default List view, placed after its siblings. */
    create: async function (opts) {
      opts = opts || {};
      var all = await list();
      var d = {
        id: rid(),
        name: opts.name || 'New tag',
        color: hex(opts.color),
        fields: [],
        views: [{ id: rid(), type: 'list', name: 'List', groupBy: null, filters: [] }],
        order: all.length ? all[all.length - 1].order + 1 : 0,
        task: !!opts.task,
        deleted: false
      };
      await saveDef(d);
      return d;
    },

    /* Same as create() but the definition is returned at once (not after the save), so a screen can use it
       in the same click and keep the keyboard open. The caller saves it in the background (saveDef). */
    build: function (opts, existing) {
      opts = opts || {};
      var d = {
        id: rid(), name: opts.name || 'New tag', color: hex(opts.color), fields: [],
        views: [{ id: rid(), type: 'list', name: 'List', groupBy: null, filters: [] }],
        order: existing.length ? existing[existing.length - 1].order + 1 : 0, task: !!opts.task, deleted: false
      };
      return d;
    },

    /* patch: plain object with any of name/color/fields/views/order. */
    update: async function (id, patch) {
      return editDef(id, function (d) {
        ['name', 'color', 'fields', 'views', 'order', 'task'].forEach(function (k) {
          if (patch[k] !== undefined) d[k] = k === 'color' ? hex(patch[k]) : patch[k];
        });
      });
    },

    reviewRemoval: reviewRemoval, removeReviewed: removeReviewed,
    confirmRemoval: confirmRemoval,

    /* The new node and the tag values are committed locally in one write. */
    createItem: async function (opts) {
      var title = String(opts.title || '').trim(), id = rid(), node;
      if (!title) throw new Error('Enter a title before creating the item.');
      await U.data.createTaggedPair(path(opts.tagId), function (def, siblings) {
        if (opts.check) opts.check();
        var definition = def && !def.deleted && parseDef(def), parent = opts.parent || null;
        var parentOk = !parent, order = 0;
        siblings.forEach(function (r) {
          var p = r.deleted ? null : U.tree.parse(r), n = p && p.node;
          if (!n || n.deleted) return;
          if (n.id === parent) parentOk = true;
          if (n.parent === parent) order = Math.max(order, n.order + 1);
        });
        function refuse(message) { var e = new Error(message); e.kind = 'tag-create-stale'; throw e; }
        if (!parentOk || !definition || definition.deleted || definition.fmt > FMT) {
          refuse('This tag or parent is no longer available. Nothing was saved. Your typed name is still here.');
        }
        var group = opts.reviewGroup;
        if (group) {
          var view = definition.views.find(function (v) { return v.id === group.view; });
          var field = definition.fields.find(function (f) { return f.id === group.field; });
          var matchingOption = field && (field.type !== 'options' || !group.key || (field.options || []).some(function (o) {
            return o.id === group.key && o.label === group.label;
          }));
          if (!view || view.groupBy !== group.field || !field || field.type !== group.type || field.name !== group.name || !matchingOption) {
            refuse('This group changed. Nothing was saved. Your typed name is still here; copy it before reopening the view.');
          }
        }
        node = { id: id, parent: parent, title: title, order: order, fl: [] };
        var vals = Object.create(null);
        definition.fields.forEach(function (f) {
          vals[f.id] = opts.preset && Object.prototype.hasOwnProperty.call(opts.preset, f.id) ? opts.preset[f.id] : U.fields.empty(f.type);
        });
        var values = Object.create(null); values[definition.id] = vals;
        return [{ path: U.tree.path(id), text: U.tree.encode(node) },
                { path: tpath(id), text: encodeData({ id: id, tags: [definition.id], values: values }) }];
      });
      return node;
    },

    /* The stored title check, optional title edit, tag definition and
       item tag data succeed or fail together. */
    createOnLine: async function (id, def, checkTitle) {
      var saved;
      await U.data.addLineTag(id, def.id, function (rec, currentTags) {
        var parsed = rec && !rec.deleted && U.tree.parse(rec);
        saved = parsed && !parsed.problem ? parsed.node : null;
        var patch = checkTitle(saved), next;
        if (patch && patch.title !== undefined) { saved.title = patch.title; next = U.tree.encode(saved); }
        var data = parseData({ content: currentTags && !currentTags.deleted ? currentTags.content : null, path: tpath(id) });
        if (data._bad) throw new Error('This line has unreadable tag data. Nothing was saved.');
        data.tags.push(def.id); data.values[def.id] = {};
        return { node: next, tags: encodeData(data), def: encodeDef(def) };
      });
      return saved;
    },

    used: async function (id) { return (await items(id)).length; },
    rid: rid
  };
})();
