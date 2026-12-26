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
