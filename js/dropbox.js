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
  async function call(make, noRetry) {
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
        if (!noRetry && attempt === 0) continue;                       /* try once more with a fresh token */
        throw fail('auth', 'Dropbox sign-in expired');
      }
      if (r.status === 429) {
        if(noRetry) throw fail('limit','The Dropbox marker request is unsettled.');
        var wait = retryAfter(r);
        if (wait > 60) throw fail('limit', 'Dropbox asked to slow down');
        pauseUntil = Math.max(pauseUntil, Date.now() + wait * 1000);
        await sleep(wait * 1000);
        continue;
      }
      if (!noRetry && r.status === 409 && /too_many_write_operations/.test(body)) {   /* several writes at once in one folder: wait a moment and retry */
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

  function rpc(endpoint, arg, check, noRetry) {
    return call(async function (t) {
      if (check) await check();
      return fetch('https://api.dropboxapi.com/2/' + endpoint, {
        method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(arg)
      });
    },noRetry).then(function (r) { return r.json(); });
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

    /* Generation data is a backup target only. These helpers cannot set OneDrive authority. */
    readGenerationBackup: async function (account,path,maximum,immutableId) {
      if(!account || !generationPath(path) || !Number.isSafeInteger(maximum) || maximum<8 || maximum>268435456)
        throw fail('scope','The Dropbox generation object was not verified.');
      function stable() {
        if(U.session.changing || !U.dbxAuth.signedIn() || U.dbxAuth.identityUnverified?.() || U.dbxAuth.identity()?.id!==account)
          throw fail('device-hold','The Dropbox backup account changed.');
      }
      stable();
      var before=await generationMeta(path,maximum,stable);
      if(!before) {stable();return null;}
      var response=await generationTransfer('download',{path:'rev:'+before.rev},null,stable);
      var receipt=JSON.parse(response.headers.get('Dropbox-API-Result')||'null');
      if(!exactGenerationItem(receipt,path,maximum) || receipt.rev!==before.rev || receipt.id!==before.id || receipt.size!==before.size)
        throw fail('protocol','The Dropbox backup byte source was not verified.');
      var reader=response.body?.getReader(), bytes=new Uint8Array(before.size), at=0;
      if(!reader) throw fail('protocol','The Dropbox generation bytes could not be read.');
      for(;;) {
        var read=await reader.read();if(read.done) break;
        if(at+read.value.length>bytes.length) {await reader.cancel();throw fail('protocol','The Dropbox backup size changed.');}
        bytes.set(read.value,at);at+=read.value.length;
      }
      var after=await generationMeta(path,maximum,stable);stable();
      if(at!==bytes.length || after?.rev!==before.rev || after.id!==before.id || after.size!==before.size)
        throw fail('conflict','The Dropbox generation backup changed while reading.');
      return {root:account,path:path,rev:after.rev,bytes:bytes,...(immutableId?{id:after.id}:{})};
    },
    generationInventory: async function (account,epoch,check) {
      if(!account||typeof epoch!=='string'||!(/^[a-f0-9]{32}$/).test(epoch)||typeof check!=='function')throw fail('scope','The exact Dropbox generation inventory was not verified.');
      function stable() {
        if(U.session.changing||!U.dbxAuth.signedIn()||U.dbxAuth.identityUnverified?.()||U.dbxAuth.identity()?.id!==account)
          throw fail('device-hold','The Dropbox inventory account changed.');
      }
      async function guard() {stable();if(await check()!==true)throw fail('device-hold','The scoped inventory changed.');stable();}
      var seen=new Set(), ids=new Set(), names=new Set(), rows=[], prefix='/ultima-g2-'+epoch+'-';
      var cursor=null;
      for(;;) {
        await guard();
        var j=cursor?await rpc('files/list_folder/continue',{cursor:cursor},guard):await rpc('files/list_folder',{path:ROOT,recursive:false,include_deleted:false},guard);
        if(!Array.isArray(j?.entries)||typeof j.has_more!=='boolean'||typeof j.cursor!=='string'||!j.cursor||j.has_more&&seen.has(j.cursor)||seen.size>=1000)
          throw fail('protocol','The Dropbox generation inventory was incomplete.');
        for(var raw of j.entries) {
          if(!raw||typeof raw.path_lower!=='string'||!raw.path_lower.startsWith('/'))throw fail('protocol','A Dropbox item could not be listed exactly.');
          if(!raw.path_lower.startsWith(prefix))continue;
          var path=raw.path_lower;
          if(raw['.tag']!=='file'||!new RegExp('^'+prefix+'[a-f0-9]{64}\\.u2data$').test(path)||!exactGenerationItem(raw,path,268435456)||ids.has(raw.id)||names.has(path))
            throw fail('protocol','A Dropbox generation item could not be listed exactly.');
          ids.add(raw.id);names.add(path);rows.push({path:path,id:raw.id,rev:raw.rev,size:raw.size});
        }
        if(!j.has_more)break;
        seen.add(j.cursor);cursor=j.cursor;
      }
      await guard();return rows.sort(function (a,b) {return a.path.localeCompare(b.path);});
    },
    confirmGenerationMarkerAbsent: async function (expected,check) {
      var pinned=markerGuard(expected,check);
      if(expected.path!==await U.generationCodec.address(expected.epoch,'marker',expected.key)) throw fail('scope','The exact Dropbox marker path changed.');
      return exactAbsence(expected,pinned);
    },
    retireGenerationPurgeMarker: async function (expected,check) {
      var pinned=markerGuard(expected,check);
      await pinned('before');
      var exact=await U.dbx.readGenerationBackup(expected.account,expected.path,4616,true);
      await U.generationMarker.verify(expected,exact);
      var answer=await rpc('files/delete_v2',{path:expected.id,parent_rev:expected.rev},function () {return pinned('delete');},true), item=answer?.metadata;
      if(item?.['.tag']!=='file'||!exactGenerationItem(item,expected.path,4616)||item.id!==expected.id||item.rev!==expected.rev||
        !await U.dbx.confirmGenerationMarkerAbsent(expected,check)) throw fail('protocol','The exact Dropbox marker delete was not confirmed.');
      return {path:expected.path,id:expected.id,rev:expected.rev,digest:expected.digest,removed:true};
    },
    confirmGenerationHolderAbsent: async function (item,check) {
      await U.generationPurgePlan.checkHolder(item);
      return exactAbsence(item,holderGuard(item,check));
    },
    purgeGenerationHolder: async function (item,check) {
      var pin=holderGuard(item,check);
      await pin('before');
      await U.generationPurgePlan.checkHolder(item,await U.dbx.readGenerationBackup(item.account,item.path,item.size,true));
      var answer=await rpc('files/delete_v2',{path:item.id,parent_rev:item.rev},function () {return pin('delete');},true), row=answer?.metadata;
      if(row?.['.tag']!=='file'||!exactGenerationItem(row,item.path,item.size)||row.id!==item.id||row.rev!==item.rev||row.size!==item.size||
         !await U.dbx.confirmGenerationHolderAbsent(item,check))throw fail('protocol','The exact Dropbox holder removal was not confirmed.');
      return true;
    },
    putGenerationBackup: async function (account,epoch,type,path,bytes,check) {
      if(!account || !U.generationCodec || !['payload','versioned-payload','index'].includes(type)&&!(type==='marker'&&/^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(path)&&bytes?.length<=512) || !(bytes instanceof Uint8Array) || typeof check!=='function')
        throw fail('scope','The Dropbox generation backup was not verified.');
      var packed=await U.generationCodec.pack(epoch,type,path,bytes), data=packed.bytes, target=packed.path;
      function stable() {
        if(U.session.changing || !U.dbxAuth.signedIn() || U.dbxAuth.identityUnverified?.() || U.dbxAuth.identity()?.id!==account)
          throw fail('device-hold','The Dropbox backup account changed.');
      }
      async function guard(stage) {
        stable();
        if(await check({stage:stage,epoch:epoch,type:type,path:path,target:target})!==true) throw fail('device-hold','The reviewed Dropbox backup permission changed.');
        stable();
      }
      var exact=function (row) {return row && row.bytes.length===data.length && row.bytes.every(function (n,i) {return n===data[i];});};
      await guard('before');
      var found=await U.dbx.readGenerationBackup(account,target,data.length,true);
      if(found) {await guard('readback');if(!exact(found)) throw fail('conflict','The Dropbox generation backup path is occupied. It was kept.');return found;}
      var step=4*1024*1024;
      var first=await (await generationTransfer('upload_session/start',{close:false},data.subarray(0,step),function () {return guard('session');})).json();
      if(typeof first?.session_id!=='string' || !first.session_id) throw fail('protocol','The Dropbox upload session was not verified.');
      var offset=Math.min(step,data.length), cursor=function () {return {session_id:first.session_id,offset:offset};};
      while(offset+step<data.length) {
        await generationTransfer('upload_session/append_v2',{cursor:cursor(),close:false},data.subarray(offset,offset+step),function () {return guard('payload');});
        offset+=step;
      }
      var commit={path:target,mode:{'.tag':'add'},autorename:false,mute:true,strict_conflict:true};
      var accepted=await (await generationTransfer('upload_session/finish',{cursor:cursor(),commit:commit},data.subarray(offset),function () {return guard('commit');})).json();
      if(!exactGenerationItem(accepted,target,data.length) || accepted.size!==data.length) throw fail('protocol','The Dropbox backup write was not verified.');
      found=await U.dbx.readGenerationBackup(account,target,data.length,true);
      await guard('readback');
      if(!exact(found) || found.rev!==accepted.rev || found.id!==accepted.id) throw fail('protocol','Could not verify the exact Dropbox generation backup bytes.');
      return found;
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

  function holderGuard(item,check) {
    if(typeof check!=='function'||item?.provider!=='dbx'||item.root!==item.account||!/^id:.+/.test(item.id)||!(/^[a-f0-9]{9,128}$/).test(item.rev))
      throw fail('scope','The exact Dropbox generation item was not verified.');
    function stable() {
      if(U.session.changing||!U.dbxAuth.signedIn()||U.dbxAuth.identityUnverified?.()||U.dbxAuth.identity()?.id!==item.account)
        throw fail('device-hold','The Dropbox generation account changed.');
    }
    return async function (stage) {stable();if(await check(item,stage)!==true)throw fail('device-hold','The exact generation fence changed.');stable();};
  }
  function markerGuard(expected,check) {
    U.generationMarker.valid(expected);return holderGuard(expected,check);
  }
  async function exactAbsence(expected,pinned) {
    async function absent(path) {
      try {await rpc('files/get_metadata',{path:path,include_deleted:false},function () {return pinned('readback');});return false;}
      catch(e) {
        if(e.kind!=='notfound')throw e;
        var body;try {body=JSON.parse(e.message);}catch(parseError) {throw e;}
        if(body.error?.['.tag']!=='path'||body.error.path?.['.tag']!=='not_found')throw e;
        return true;
      }
    }
    await pinned('readback');
    if(!await absent(expected.id)||!await absent(expected.path))return false;
    await pinned('readback');return true;
  }
  function generationPath(path) {return typeof path==='string' && /^\/ultima-g2-[a-f0-9]{32}-[a-f0-9]{64}\.u2data$/.test(path);}
  function exactGenerationItem(row,path,maximum) {
    return row && (!row['.tag'] || row['.tag']==='file') && row.path_lower===path && typeof row.id==='string' && !!row.id &&
      typeof row.rev==='string' && !!row.rev && Number.isSafeInteger(row.size) && row.size>=8 && row.size<=maximum;
  }
  async function generationMeta(path,maximum,check) {
    var row;
    try {row=await rpc('files/get_metadata',{path:path,include_deleted:false},check);}
    catch(e) {if(e.kind==='notfound') return null;throw e;}
    if(row?.['.tag']!=='file' || !exactGenerationItem(row,path,maximum)) throw fail('protocol','The Dropbox backup path or account was not verified.');
    return row;
  }
  function generationTransfer(action,arg,body,check) {
    return call(async function (token) {
      await check();
      return fetch('https://content.dropboxapi.com/2/files/'+action,{method:'POST',redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream','Dropbox-API-Arg':argHeader(arg)},body:body||undefined});
    });
  }
  async function assertLegacyPath(path) {
    if(typeof path!=='string'||/\.u2data$/i.test(path)) throw fail('device-hold','A generation object cannot be written through the old workspace.');
    if(!U.generationRuntime.usesGeneration())return;
    var account=U.dbxAuth.identity?.()?.id;
    await U.generationRuntime.requireLegacy();
    if(U.session.changing||U.dbxAuth.identity?.()?.id!==account)
      throw fail('device-hold','The Dropbox account changed. Nothing else was sent.');
  }
  function remove(path, rev, check) {
    var a = { path: ROOT + path };
    if (rev) a.parent_rev = rev;
    return rpc('files/delete_v2', a, async function () {await check();await assertLegacyPath(path);});
  }

  async function upload(path, text, rev, check) {
    var arg = { path: ROOT + path, mode: rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' }, autorename: false, mute: true };
    /* Content uploads must distinguish a new create from an existing identical
       file. Keep deletion-marker, device-record and audio transport unchanged. */
    var content = isSynced(path);
    if (!rev && content) arg.strict_conflict = true;
    var r = await call(async function (t) {
      await check();
      await assertLegacyPath(path);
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
