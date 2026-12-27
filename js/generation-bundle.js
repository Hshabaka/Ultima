/* Generated in order by build/release_manifest.py; edit the source modules. */
;
/* js/onedrive.js */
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
  async function call(make, noRetry) {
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
        if (!noRetry && attempt === 0) continue;                       /* try once more with a fresh token */
        throw fail('auth', 'OneDrive sign-in expired');
      }
      if (r.status === 403) throw fail('scope', 'The OneDrive app has no permission for files');
      if (r.status === 429 || r.status === 503) {
        if(noRetry) throw fail('limit','The OneDrive marker request is unsettled.');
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

    // Existing cohort file only. Its short wire form is revision-conditioned;
    // neither this method nor an unverified read implicitly creates a fence.
    legacySeedInventory: async function (account,root) {
      if(!account || !root) throw fail('scope','The legacy OneDrive account was not verified.');
      await checkSeedRoot(account,root);
      var rows=await scopedRootRows(account,root), files=[], retained=[];
      for(var raw of rows) {
        var path=dec(raw.name);
        if(raw.folder||!path||/^\/cloud files(?:\/|$)/i.test(path)||!/\.json$/i.test(path)&&!/^\/records\/[\w-]+\.webm$/i.test(path)) {
          retained.push({name:raw.name,id:raw.id,kind:raw.folder?'folder':'legacy-only'});continue;
        }
        var entry=exactLegacyMetadata(raw,root);
        if(enc(path)!==raw.name)throw fail('protocol','A legacy OneDrive file has an unsupported path.');
        files.push(entry);
      }
      files.sort(function (a,b) {return a.path.toLowerCase().localeCompare(b.path.toLowerCase());});
      if(new Set(files.map(function (row) {return row.path.toLowerCase();})).size!==files.length) throw fail('protocol','The legacy OneDrive paths were ambiguous.');
      return {root:root,files:files,retained:retained};
    },
    legacySeedRead: async function (account,root,entry) {
      if(!account || !root || typeof entry?.id!=='string' || !entry.id) throw fail('scope','The legacy OneDrive file was not verified.');
      async function live() {
        await checkSeedRoot(account,root);
        var url=API.replace('/special/approot','/items/'+encodeURIComponent(entry.id));
        var raw=await (await get(url)).json(), result=exactLegacyMetadata(raw,root);
        if(result.id!==entry.id || result.path!==entry.path || result.name!==entry.name || result.rev!==entry.rev || result.size!==entry.size)
          throw fail('conflict','The reviewed legacy OneDrive file changed. The old copy was kept.');
        return {value:result,url:url};
      }
      var first=await live(), r=await get(first.url+'/content',true), bytes=await readExactBytes(r,first.value.size);
      await live();await checkSeedRoot(account,root);
      return {root:root,id:entry.id,path:entry.path,name:entry.name,rev:entry.rev,bytes:bytes};
    },
    generationInventory: async function (account,root,epoch,check) {
      if(typeof epoch!=='string'||!(/^[a-f0-9]{32}$/).test(epoch)||typeof check!=='function')throw fail('scope','The exact generation inventory was not verified.');
      async function guard() {await generationGuardScope(account,root,check,'inventory');}
      var rows=await scopedRootRows(account,root,guard), out=[], prefix='ultima-g2-'+epoch+'-';
      for(var raw of rows) {
        if(!raw.name.toLowerCase().startsWith(prefix))continue;
        if(!raw.file||!new RegExp('^'+prefix+'[a-f0-9]{64}\\.u2data$').test(raw.name)||typeof raw.eTag!=='string'||!raw.eTag||
          !Number.isSafeInteger(raw.size)||raw.size<8||raw.size>268435456)throw fail('protocol','A OneDrive generation item could not be listed exactly.');
        out.push({path:'/'+raw.name,id:raw.id,rev:raw.eTag,size:raw.size});
      }
      await guard();return out.sort(function (a,b) {return a.path.localeCompare(b.path);});
    },
    /* Provider time gates the weekly claim only. The only browser-readable current time is the
       lastModifiedDateTime Graph returns for a write this coordinator itself made; a response Date
       header is not exposed to script, so it is never used as a clock. */
    /* Exact byte read for generation objects; ordinary list and import never see this type. */
    readGenerationObject: async function (root,path,maximum,immutableId) {
      if(maximum===undefined) maximum=65536;
      if(!Number.isSafeInteger(maximum)||maximum<8||maximum>268435456) throw fail('scope','The generation read size was not verified.');
      if(!root || typeof path!=='string' || !/^\/ultima-g2-[a-f0-9]{32}-[a-f0-9]{64}\.u2data$/.test(path))
        throw fail('scope','The data generation object was not verified.');
      if(await U.od.reviewRoot()!==root) throw fail('scope','The OneDrive app folder changed.');
      async function current() {
        var row;
        try {row=await (await get(itemUrl(path)+'?$select=eTag,name,parentReference,file,size'+(immutableId?',id':''))).json();}
        catch(e) {if(e.kind==='notfound') return null; throw e;}
        if(scopeOfReply(path,root,row)!=='exact' || !row.file || typeof row.eTag!=='string' || !row.eTag ||
           !Number.isSafeInteger(row.size) || row.size<8 || row.size>maximum || immutableId && (typeof row.id!=='string'||!row.id))
          throw fail('protocol','The generation control item was not verified.');
        return {rev:row.eTag,size:row.size,id:immutableId?row.id:null};
      }
      var before=await current();
      if(!before) {
        if(await U.od.reviewRoot()!==root) throw fail('scope','The OneDrive app folder changed.');
        return null;
      }
      var data=await readExactBytes(await get(itemUrl(path)+'/content',true),before.size);
      var after=await current();
      if(after?.rev!==before.rev || after.id!==before.id || after.size!==before.size || await U.od.reviewRoot()!==root)
        throw fail('conflict','The data generation object changed while reading.');
      return {root:root,path:path,rev:before.rev,bytes:data,...(immutableId?{id:before.id}:{})};
    },
    /* Additive build foundation. Does not activate a generation or write its authority pointer. */
    putGenerationStage: async function (root,epoch,type,path,bytes,check) {
      var frontier=type==='proof'&&/^frontier-(?:[a-f0-9]{2}|directory)-[a-f0-9]{32}$/.test(path);
      var card=type==='card'&&/^device-[a-f0-9]{32}$/.test(path), birth=type==='proof'&&/^birth-[a-f0-9]{32}$/.test(path),
        history=type==='proof'&&/^history-[a-f0-9]{32}-[a-f0-9]{64}$/.test(path), receipt=type==='proof'&&/^applied-[a-f0-9]{32}-[a-f0-9]{64}$/.test(path),
        terminal=type==='proof'&&(/^(?:origin|terminal|weekly-removal)-[a-f0-9]{64}$/.test(path)||/^weekly-transition-[a-f0-9]{32}$/.test(path)), marker=type==='marker'&&/^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(path);
      if(!U.generationCodec || !frontier&&!card&&!birth&&!history&&!receipt&&!terminal&&!marker&&!['archive','payload','versioned-payload','index'].includes(type) || !root || typeof check!=='function' || !(bytes instanceof Uint8Array))
        throw fail('scope','The generation staging data was not verified.');
      var owner=U.odAuth.identity()?.id;
      if(!owner) throw fail('scope','The OneDrive account is not verified.');
      if(card&&new TextDecoder('utf-8',{fatal:true}).decode(bytes)!==JSON.stringify({v:2,account:owner,root:root,epoch:epoch,device:path.slice(7),state:'active'}))
        throw fail('scope','The initial generation card was not verified.');
      var packed=await U.generationCodec.pack(epoch,type,path,bytes), expected=packed.bytes;
      var equal=function (row) { return row && row.bytes.length===expected.length && row.bytes.every(function (n,i) {return n===expected[i];}); };
      async function guard(stage) {
        if(U.session.changing || U.odAuth.identityUnverified?.() || U.odAuth.identity()?.id!==owner || await U.od.reviewRoot()!==root)
          throw fail('device-hold','The OneDrive account or app folder changed.');
        if(await check({stage:stage,epoch:epoch,type:type,path:path,target:packed.path})!==true || U.session.changing || U.odAuth.identity()?.id!==owner)
          throw fail('device-hold','The reviewed generation staging permission changed.');
      }
      await guard('before');
      if(((birth||history||receipt)&&expected.length>8192)||(terminal&&expected.length>65536)||(marker&&bytes.length>512)||(frontier&&expected.length>65536)) throw fail('scope','The exact permanent frontier exceeds the read limit.');
      var seen=await U.od.readGenerationObject(root,packed.path,expected.length,true);
      if(seen) {
        await guard('readback');
        if(!equal(seen)) throw fail('conflict','The staged generation path is occupied. It was kept.');
        return seen;
      }
      var answer=await upload(packed.path,null,null,guard,root,expected,true);
      seen=await U.od.readGenerationObject(root,packed.path,expected.length,true);
      await guard('readback');
      if(!equal(seen) || !answer.rev || seen.rev!==answer.rev || seen.id!==answer.id) throw fail('protocol','Could not verify the exact staged generation bytes.');
      return seen;
    },
    /* Initial coordinator staging is create-only and cannot establish authority. */
    stageGenerationCoordinator: async function (account,root,epoch,liveDigest,frontier,check) {
      if(typeof check!=='function'||typeof liveDigest!=='string'||!/^[a-f0-9]{64}$/.test(liveDigest)||!U.generationFrontier?.validAnchor(frontier))
        throw fail('scope','The initial generation directory was not verified.');
      var expected=new TextEncoder().encode(JSON.stringify({v:1,scope:[account,root,epoch],seq:0,active:[],tickets:[],retirement:null,liveDigest:liveDigest,frontier:frontier}));
      var packed=await U.generationCodec.pack(epoch,'control','writer-coordinator',expected), target=packed.path;
      async function guard(stage) {await generationGuardScope(account,root,check,stage);}
      function exact(row) {return row?.id && row.bytes.length===packed.bytes.length && row.bytes.every(function (n,i) {return n===packed.bytes[i];});}
      await guard('initial-check');
      var before=await U.od.readGenerationObject(root,target,65536,true);
      if(before) {
        await guard('initial-readback');if(!exact(before)) throw fail('conflict','The initial coordinator path is occupied. Nothing was replaced.');
        return before;
      }
      var answer=await upload(target,null,null,guard,root,packed.bytes,true);
      var row=await U.od.readGenerationObject(root,target,65536,true);
      await guard('initial-readback');
      if(!exact(row)||row.rev!==answer.rev||row.id!==answer.id) throw fail('protocol','The initial coordinator was not verified.');
      return row;
    },
    createGenerationAuthority: async function (account,root,proposal,check) {
      if(typeof check!=='function'||!proposal?.coordinator||!proposal?.cutover||!U.generationAuthority?.canonical)throw fail('scope','The exact staged authority was not approved.');
      var text=JSON.stringify(proposal), exact=U.generationAuthority.canonical(text,account,root);
      var packed=await U.generationCodec.pack('0'.repeat(32),'control','authoritative-generation',new TextEncoder().encode(text));
      async function guard(stage) {
        await generationGuardScope(account,root,check,stage);
        if(stage==='session'||stage==='payload') {
          if(await U.od.readGenerationObject(root,packed.path,8192,true))throw fail('conflict','OneDrive authority already exists. Nothing was replaced.');
        }
      }
      var answer=await upload(packed.path,null,null,guard,root,packed.bytes,true);
      await guard('readback');
      var readback=await U.generationAuthority.inspect();
      if(readback.state!=='generation'||readback.id!==answer.id||readback.revision!==answer.rev||JSON.stringify(readback.record)!==JSON.stringify(exact))
        throw fail('protocol','The one-time authority outcome is unconfirmed.');
      return readback;
    },
    /* Candidate transport only. The app does not acquire/release this control guard from any workflow. */
    inspectGenerationGuard: async function (account,root,epoch,check) {
      if(typeof check!=='function') throw fail('scope','The generation guard scope was not verified.');
      var target=await U.generationCodec.address(epoch,'control','dispatch-guard');
      await generationGuardScope(account,root,check,'inspect');
      var held=await U.od.readGenerationObject(root,target,1024,true);
      await generationGuardScope(account,root,check,'inspect');
      if(!held) return null;
      var unpacked=await U.generationCodec.unpack(epoch,target,held.bytes), body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(unpacked.bytes));
      if(body?.v!==1 || body.account!==account || body.root!==root || body.epoch!==epoch || typeof body.operation!=='string' || !/^[a-f0-9]{32}$/.test(body.operation) ||
         typeof body.plan!=='string' || !/^[a-f0-9]{64}$/.test(body.plan) || Object.keys(body).length!==(body.weekly===undefined?6:7) || body.weekly!==undefined&&!weeklyGuardRecord(body.weekly) || unpacked.type!=='control' || unpacked.path!=='dispatch-guard')
        throw fail('protocol','The exact generation guard was not verified.');
      await generationGuardScope(account,root,check,'inspect');
      return {id:held.id,rev:held.rev,path:held.path,body:body};
    },
    createGenerationGuard: async function (account,root,epoch,record,check) {
      if(typeof check!=='function' || !/^[a-f0-9]{32}$/.test(record?.operation||'') || !/^[a-f0-9]{64}$/.test(record.plan||''))
        throw fail('scope','The exact generation guard operation was not verified.');
      var body={v:1,account:account,root:root,epoch:epoch,operation:record.operation,plan:record.plan};
      if(record.weekly!==undefined) {if(!weeklyGuardRecord(record.weekly))throw fail('scope','The weekly guard outcome scope was not verified.');body.weekly=record.weekly;}
      var packet=await U.generationCodec.pack(epoch,'control','dispatch-guard',new TextEncoder().encode(JSON.stringify(body)));
      if(packet.bytes.length>1024) throw fail('limit','The dispatch guard exceeds the verified size.');
      async function guard(stage) {await generationGuardScope(account,root,check,stage);}
      await guard('before');
      var answer=await upload(packet.path,null,null,guard,root,packet.bytes,true);
      var readback=await U.od.inspectGenerationGuard(account,root,epoch,check);
      if(!readback || answer.id!==readback.id || answer.rev!==readback.rev || answer.scope!=='exact' || JSON.stringify(body)!==JSON.stringify(readback.body))
        throw fail('protocol','The exact generation guard was not confirmed.');
      return readback;
    },
    verifyGenerationGuardAbsent: async function (account,root,expectedId,check) {
      if(typeof expectedId!=='string'||!expectedId||typeof check!=='function') throw fail('scope','The exact guard ID was not verified.');
      await generationGuardScope(account,root,check,'guard-absence');
      var item=graphUrl('https://graph.microsoft.com/v1.0/me/drive/items/'+encodeURIComponent(expectedId));
      try {await get(item+'?$select=id');} catch(e) {
        if(e.kind!=='notfound') throw e;
        await generationGuardScope(account,root,check,'guard-absence');return true;
      }
      return false;
    },
    releaseGenerationGuard: async function (account,root,epoch,expected,check) {
      if(typeof check!=='function' || typeof expected?.id!=='string' || !expected.id || typeof expected.rev!=='string' || !expected.rev)
        throw fail('scope','The exact generation guard release was not verified.');
      var item=graphUrl('https://graph.microsoft.com/v1.0/me/drive/items/'+encodeURIComponent(expected.id)), now;
      var ack=await call(async function (token) {
        now=await U.od.inspectGenerationGuard(account,root,epoch,check);
        if(!now || now.id!==expected.id || now.rev!==expected.rev || now.path!==expected.path || JSON.stringify(now.body)!==JSON.stringify(expected.body))
          throw fail('device-hold','The generation guard changed. It was kept.');
        await generationGuardScope(account,root,check,'release');
        return fetch(item,{method:'DELETE',redirect:'error',headers:{Authorization:'Bearer '+token,'If-Match':now.rev}});
      });
      if(ack.status!==204) throw fail('protocol','OneDrive did not confirm release of the exact guard item.');
      await generationGuardScope(account,root,check,'released');
      if(!await U.od.verifyGenerationGuardAbsent(account,root,now.id,check)) throw fail('protocol','The exact released guard item is still present.');
      return {released:true,id:now.id,rev:now.rev};
    },
    /* Serialized by the verified create-only guard, not by content PUT If-Match.
       Never retry this request: an unknown outcome must keep the guard held. */
    replaceGuardedGenerationCoordinator: async function (account,root,epoch,before,bytes,held,check) {
      if(typeof check!=='function' || !(bytes instanceof Uint8Array) || typeof before?.id!=='string' || !before.id ||
         typeof before.rev!=='string' || !before.rev || !held?.body?.operation)
        throw fail('scope','The guarded generation state was not verified.');
      var packed=await U.generationCodec.pack(epoch,'control','writer-coordinator',bytes);
      if(packed.path!==before.path||packed.bytes.length>65536) throw fail('scope','The exact guarded generation path was not verified.');
      async function guard(stage) {
        var actual=await U.od.inspectGenerationGuard(account,root,epoch,check);
        if(!actual || actual.id!==held.id || actual.rev!==held.rev || JSON.stringify(actual.body)!==JSON.stringify(held.body))
          throw fail('device-hold','The exact generation guard is no longer held.');
        await generationGuardScope(account,root,check,stage);
      }
      await guard('before-replacement');
      var current=await U.od.readGenerationObject(root,packed.path,65536,true);
      if(!current || current.id!==before.id || current.rev!==before.rev || current.root!==root)
        throw fail('conflict','The guarded state changed before replacement.');
      var token=await U.odAuth.token();
      if(!token) throw fail('auth','The OneDrive sign-in changed.');
      await guard('replacement-dispatch');
      var response=await fetch(graphUrl('https://graph.microsoft.com/v1.0/me/drive/items/'+encodeURIComponent(current.id)+'/content'),{
        method:'PUT',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:packed.bytes});
      if(!response.ok) throw fail('protocol','The guarded replacement is unsettled.');
      var accepted=await response.json();
      if(accepted.id!==current.id || scopeOfReply(packed.path,root,accepted)!=='exact' || !accepted.eTag || accepted.eTag===current.rev)
        throw fail('protocol','The guarded replacement is unconfirmed.');
      var saved=await U.od.readGenerationObject(root,packed.path,65536,true);
      await guard('replacement-readback');
      if(saved?.id!==current.id || saved.rev!==accepted.eTag || saved.bytes.length!==packed.bytes.length || !saved.bytes.every(function (n,i) {return n===packed.bytes[i];}))
        throw fail('protocol','The guarded generation state did not read back exactly.');
      /* The write's own server timestamp is the only clock this build may use. */
      return Object.assign({},saved,{modified:typeof accepted.lastModifiedDateTime==='string'?accepted.lastModifiedDateTime:null});
    },
    /* Independent readback is also usable after an omitted or lost delete response. */
    confirmGenerationMarkerAbsent: async function (expected,check) {
      if(typeof check!=='function'||expected?.provider!=='od') throw fail('scope','The scoped OneDrive purge marker was not verified.');
      U.generationMarker.valid(expected);
      if(expected.path!==await U.generationCodec.address(expected.epoch,'marker',expected.key)) throw fail('scope','The exact OneDrive marker path changed.');
      return exactGenerationAbsence(expected,check,4616);
    },
    retireGenerationPurgeMarker: async function (expected,check) {
      if(typeof check!=='function'||expected?.provider!=='od') throw fail('scope','The scoped OneDrive purge marker was not verified.');
      U.generationMarker.valid(expected);
      var item=graphUrl('https://graph.microsoft.com/v1.0/me/drive/items/'+encodeURIComponent(expected.id));
      async function pinned(stage) {
        await generationGuardScope(expected.account,expected.root,function () {return check(expected,stage);},stage);
      }
      var ack,refused=false;
      try {
        ack=await call(async function (token) {
          await pinned('before');
          var exact=await U.od.readGenerationObject(expected.root,expected.path,4616,true);
          await U.generationMarker.verify(expected,exact);
          await pinned('delete');
          var response=await fetch(item,{method:'DELETE',redirect:'error',headers:{Authorization:'Bearer '+token,'If-Match':expected.rev}});
          refused=response.status===412;
          return response;
        },true);
      } catch(e) {
        if(!refused||e.kind!=='conflict')throw e;
        // A witnessed conditional refusal is a distinct outcome. An absent
        // reply, changed revision or unverifiable original is never equivalent.
        await pinned('readback');
        await U.generationMarker.verify(expected,await U.od.readGenerationObject(expected.root,expected.path,4616,true));
        await pinned('readback');
        return {path:expected.path,id:expected.id,rev:expected.rev,digest:expected.digest,removed:false,refused:412};
      }
      if(ack.status!==204||!await U.od.confirmGenerationMarkerAbsent(expected,check)) throw fail('protocol','The exact OneDrive marker delete was not confirmed.');
      return {path:expected.path,id:expected.id,rev:expected.rev,digest:expected.digest,removed:true};
    },
    confirmGenerationHolderAbsent: async function (item,check) {
      await U.generationPurgePlan.checkHolder(item);
      if(item.provider!=='od'||typeof check!=='function')throw fail('scope','The reviewed generation holder was not verified.');
      return exactGenerationAbsence(item,check,item.size);
    },
    purgeGenerationHolder: async function (item,check) {
      if(item?.provider!=='od'||typeof check!=='function')throw fail('scope','The reviewed generation holder was not verified.');
      async function pin(stage) {await generationGuardScope(item.account,item.root,function () {return check(item,stage);},stage);}
      var ack=await call(async function (token) {
        await pin('before');
        await U.generationPurgePlan.checkHolder(item,await U.od.readGenerationObject(item.root,item.path,item.size,true));
        var target=graphUrl('https://graph.microsoft.com/v1.0/me/drive/items/'+encodeURIComponent(item.id));
        await pin('delete');
        return fetch(target,{method:'DELETE',redirect:'error',headers:{Authorization:'Bearer '+token,'If-Match':item.rev}});
      },true);
      if(ack.status!==204||!await U.od.confirmGenerationHolderAbsent(item,check))throw fail('protocol','The exact generation holder removal was not confirmed.');
      return true;
    },
    removeDevice: async function (path, rev, check) {
      if (!/^\/ultima-device-[a-f0-9]{32}\.device$/.test(path) || !rev) throw fail('scope', 'Invalid device removal');
      return remove(path, rev, check);
    },

    /* Delete only if the file is still at rev. */
    remove: async function (path, rev, fresh) { return remove(path, rev, scopedDispatch(fresh)); }
  };

  async function exactGenerationAbsence(item,check,max) {
    async function pin() {return check(item,'readback');}
    await generationGuardScope(item.account,item.root,pin,'readback');
    if(!await U.od.verifyGenerationGuardAbsent(item.account,item.root,item.id,pin)||await U.od.readGenerationObject(item.root,item.path,max,true))return false;
    await generationGuardScope(item.account,item.root,pin,'readback');return true;
  }
  async function checkSeedRoot(account,root) {
    if(U.session.changing || !U.odAuth.signedIn() || U.odAuth.identityUnverified?.() || U.odAuth.identity()?.id!==account || await U.od.reviewRoot()!==root ||
      U.session.changing || U.odAuth.identity()?.id!==account) throw fail('device-hold','The legacy OneDrive account or app folder changed.');
  }
  function weeklyGuardRecord(row) {
    return row&&Object.keys(row).length===4&&typeof row.item==='string'&&!!row.item&&typeof row.priorRev==='string'&&!!row.priorRev&&
      /^[a-f0-9]{64}$/.test(row.priorDigest||'')&&/^[a-f0-9]{64}$/.test(row.nextDigest||'');
  }
  async function generationGuardScope(account,root,check,stage) {
    if(typeof account!=='string'||!account||typeof root!=='string'||!root) throw fail('device-hold','The generation guard account or app folder is missing.');
    await checkSeedRoot(account,root);
    if(await check(stage)!==true) throw fail('device-hold','The reviewed generation guard scope changed.');
    await checkSeedRoot(account,root);
  }
  async function scopedRootRows(account,root,guard) {
    var first=API.replace('/special/approot','/items/'+encodeURIComponent(root))+'/children';
    var url=first+'?$select=id,name,eTag,size,file,folder,parentReference&$top=200', seen=new Set(), ids=new Set(), names=new Set(), out=[];
    while(url) {
      if(seen.size>=1000 || seen.has(url) || new URL(graphUrl(url)).pathname!==new URL(first).pathname)
        throw fail('protocol','The scoped OneDrive file inventory was incomplete.');
      seen.add(url);
      if(guard)await guard();
      var page=await (await get(url)).json();
      if(!page || !Array.isArray(page.value) || page['@odata.nextLink']!==undefined && (typeof page['@odata.nextLink']!=='string'||!page['@odata.nextLink']))
        throw fail('protocol','The scoped OneDrive file inventory was incomplete.');
      for(var raw of page.value) {
        if(!raw || typeof raw.id!=='string'||!raw.id || typeof raw.name!=='string'||!raw.name || raw.parentReference?.id!==root ||
           !!raw.file===!!raw.folder || ids.has(raw.id) || names.has(raw.name.toLowerCase())) throw fail('protocol','The scoped OneDrive file inventory was ambiguous.');
        ids.add(raw.id);names.add(raw.name.toLowerCase());out.push(raw);
      }
      await checkSeedRoot(account,root);
      url=page['@odata.nextLink'] || null;
    }
    return out;
  }
  function exactLegacyMetadata(raw,root) {
    if(!raw || !raw.file || raw.parentReference?.id!==root || typeof raw.id!=='string'||!raw.id || typeof raw.name!=='string'||!raw.name ||
       typeof raw.eTag!=='string'||!raw.eTag || !Number.isSafeInteger(raw.size)||raw.size<0||raw.size>268435456)
      throw fail('protocol','The exact legacy OneDrive file was not verified.');
    var path=dec(raw.name);
    if(!path || enc(path)!==raw.name || /^\/cloud files(?:\/|$)/i.test(path) || !/\.json$/i.test(path) && !/^\/records\/[\w-]+\.webm$/i.test(path))
      throw fail('protocol','The legacy OneDrive file is not part of the reviewed notes workspace.');
    return {id:raw.id,name:raw.name,path:path,rev:raw.eTag,size:raw.size};
  }
  async function readExactBytes(response,size) {
    var reader=response.body?.getReader(), data=new Uint8Array(size), offset=0;
    if(!reader) {if(size===0 && response.ok) return data;throw fail('protocol','The OneDrive file bytes could not be read.');}
    for(;;) {
      var next=await reader.read();
      if(next.done) break;
      if(offset+next.value.length>size) {await reader.cancel();throw fail('protocol','The OneDrive file size changed.');}
      data.set(next.value,offset);offset+=next.value.length;
    }
    if(offset!==size) throw fail('protocol','The OneDrive file bytes were incomplete.');
    return data;
  }
  function scopedDispatch(fresh) {
    var device = U.devices.dispatchGuard();
    return fresh ? async function (stage) {
      await device();
      await fresh(stage);
      device.assertScope();
    } : device;
  }

  async function assertLegacyPath(path,root) {
    if(typeof path!=='string'||/\.u2data$/i.test(path)) throw fail('device-hold','A generation object cannot be written through the old workspace.');
    if(!U.generationRuntime.usesGeneration())return;
    var account=U.odAuth.identity?.()?.id;
    await U.generationRuntime.requireLegacy(root);
    if(U.session.changing||U.odAuth.identity?.()?.id!==account)
      throw fail('device-hold','The OneDrive account changed. Nothing else was sent.');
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
      await assertLegacyPath(path);
      var h = { Authorization: 'Bearer ' + t };
      if (rev) h['If-Match'] = rev;
      return fetch(itemUrl(path), { method: 'DELETE', headers: h });
    });
    return {};
  }

  async function upload(path, text, rev, check, expectedRoot, generationBytes, requireCreate) {
    var bytes = generationBytes || (isBin(path) ? U.blob.toBytes(text) : new TextEncoder().encode(text)), total = bytes.length, last = null;
    if (rev && total <= SIMPLE) {          /* an update: one request. A new file keeps the upload session, which refuses to overwrite. */
      var jr = await (await call(async function (t) {
        await check();
        if(!generationBytes) await assertLegacyPath(path,expectedRoot);
        var h = { Authorization: 'Bearer ' + t, 'Content-Type': 'text/plain' };
        h['If-Match'] = rev;
        return fetch(itemUrl(path) + '/content?@microsoft.graph.conflictBehavior=replace', { method: 'PUT', headers: h, body: bytes });
      })).json();
      return uploadReply(path,expectedRoot,jr);
    }
    if (!total) throw fail('empty-file', 'Empty file');
    var item = { '@microsoft.graph.conflictBehavior': rev ? 'replace' : 'fail' };
    var s;
    try {
      s = await (await call(async function (t) {
        await check('session');
        if(!generationBytes) await assertLegacyPath(path,expectedRoot);
        var h = { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' };
        if (rev) h['If-Match'] = rev;
        return fetch(itemUrl(path) + '/createUploadSession', { method: 'POST', headers: h, body: JSON.stringify({ item: item }) });
      })).json();
    } catch(e) {
      if(requireCreate && e.kind==='conflict') throw fail('guard-occupied','OneDrive declined creation of an occupied item.');
      throw e;
    }
    var uploadUrl = signedFileUrl(s.uploadUrl);
    for (var from = 0; from < total; from += CHUNK) {
      var to = Math.min(from + CHUNK, total);
      var r;
      await check('payload');
      if(!generationBytes) await assertLegacyPath(path,expectedRoot);
      try {
        /* the upload address is already signed: no Authorization header here */
        r = await fetch(uploadUrl, {
          method: 'PUT', redirect: 'error', credentials: 'omit', headers: { 'Content-Range': 'bytes ' + from + '-' + (to - 1) + '/' + total }, body: bytes.slice(from, to)
        });
      } catch (e) { throw fail('network', 'No connection'); }
      if (r.status === 412 || r.status === 409) throw requireCreate ? fail('guard-occupied','OneDrive declined creation of an occupied item.') : fail('conflict', 'changed');
      if (r.status === 404) throw fail('notfound', 'not found');
      if (r.status === 429 || r.status === 503) throw fail('limit', 'OneDrive asked to slow down');
      if (!r.ok) throw fail('server', 'OneDrive error ' + r.status);
      if (generationBytes && to<total) {
        var progress=await r.json();
        if(r.status!==202 || !Array.isArray(progress?.nextExpectedRanges) || !progress.nextExpectedRanges.some(function (n) {
          return typeof n==='string' && n.split('-')[0]===String(to);
        })) throw fail('protocol','OneDrive did not confirm the next generation upload range.');
      }
      if (to >= total) {
        if(generationBytes && r.status!==200 && r.status!==201) throw fail('protocol','OneDrive did not confirm the generation upload.');
        if(requireCreate && r.status!==201) throw fail('protocol','OneDrive did not confirm a new item.');
        last = await r.json();
      }
    }
    if (!last) throw fail('server', 'OneDrive gave no answer');
    var answer=uploadReply(path,expectedRoot,last);
    if(requireCreate) {
      if(typeof last.id!=='string'||!last.id) throw fail('protocol','OneDrive did not confirm the new item ID.');
      answer.id=last.id;
    }
    return answer;
  }

  U.session.add({ id: 'od', name: 'OneDrive', auth: U.odAuth, api: U.od });
})();
;
/* js/generation-codec.js */
/* Binary generation objects. This module has no storage or network rights. */
(function () {
  'use strict';
  var U = window.Ultima = window.Ultima || {};
  var kinds = new Set(['payload','versioned-payload','archive','card','marker','proof','index','control']);
  var magic = Uint8Array.of(0x55,0x4c,0x54,0x02), headerLimit=4096;
  var encoder = new TextEncoder(), decoder = new TextDecoder('utf-8',{fatal:true});
  function generation(v) { return typeof v==='string' && /^[a-f0-9]{32}$/.test(v); }
  function mismatch() { return Error('Generation object scope or bytes could not be verified.'); }
  function same(a,b) { return a.length===b.length && a.every(function (n,i) { return n===b[i]; }); }
  async function digest(bytes) {
    var data = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(data,function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function payloadPath(path) {
    return typeof path==='string' && path.startsWith('/')&&!/[\\\u0000-\u001f]|\/\.\.?(?:\/|$)|\/\//.test(path)&&!/^\/cloud files(?:\/|$)/i.test(path)&&
      (/\.json$/i.test(path)||/^\/records\/[\w-]+\.webm$/i.test(path));
  }
  function versionedKey(path,version) {
    if(!payloadPath(path)||!generation(version)) throw mismatch();
    return 'v'+version+':'+path;
  }
  async function address(epoch,type,key) {
    if(!generation(epoch)||!kinds.has(type)||typeof key!=='string'||!key||/[\\\u0000-\u001f]/.test(key)) throw mismatch();
    if((type==='payload'||type==='archive') && !payloadPath(key)) throw mismatch();
    if(type==='versioned-payload') {
      var match=/^v([a-f0-9]{32}):(.*)$/.exec(key);
      if(!match||!payloadPath(match[2])) throw mismatch();
    }
    return '/ultima-g2-'+epoch+'-'+await digest(encoder.encode(JSON.stringify([type,key.toLowerCase()])))+'.u2data';
  }
  function metadata(epoch,type,path,bytes,hash) {return {v:2,epoch:epoch,type:type,path:path,bytes:bytes.length,sha256:hash};}
  async function pack(epoch,type,path,input) {
    if(!(input instanceof Uint8Array)) throw mismatch();
    var bytes=new Uint8Array(input), target=await address(epoch,type,path);
    var header=encoder.encode(JSON.stringify(metadata(epoch,type,path,bytes,await digest(bytes))));
    if(header.length>headerLimit) throw mismatch();
    var packed=new Uint8Array(8+header.length+bytes.length);
    packed.set(magic);new DataView(packed.buffer).setUint32(4,header.length);
    packed.set(header,8);packed.set(bytes,8+header.length);
    return {path:target,bytes:packed};
  }
  async function unpack(epoch,path,input) {
    if(!(input instanceof Uint8Array)) throw mismatch();
    var bytes=new Uint8Array(input);
    if(bytes.length<8||!same(bytes.subarray(0,4),magic)) throw mismatch();
    var count=new DataView(bytes.buffer).getUint32(4), end=8+count;
    if(!count||count>headerLimit||end>bytes.length) throw mismatch();
    var header=bytes.subarray(8,end), payload=bytes.subarray(end), listed;
    try {listed=JSON.parse(decoder.decode(header));} catch(e) { throw mismatch(); }
    if(!listed||listed.epoch!==epoch||typeof listed.type!=='string'||typeof listed.path!=='string') throw mismatch();
    var actual=await digest(payload), encoded=encoder.encode(JSON.stringify(metadata(epoch,listed.type,listed.path,payload,actual)));
    if(!same(encoded,header)||await address(epoch,listed.type,listed.path)!==path) throw mismatch();
    return {type:listed.type,path:listed.path,bytes:payload,digest:actual};
  }
  async function workspaceNames(scope) {
    if(!scope||!generation(scope.epoch)||typeof scope.account!=='string'||!scope.account||typeof scope.root!=='string'||!scope.root||
       typeof scope.pointerRevision!=='string'||!scope.pointerRevision) throw mismatch();
    // Pointer revision is required evidence, but unrelated pointer metadata cannot create a different database.
    var tag=await digest(encoder.encode(JSON.stringify([scope.epoch,scope.account,scope.root]))), base='ultima-g2-'+tag;
    if(scope.slot!=null&&!generation(scope.slot))throw mismatch();
    var store=scope.slot?base+'-return-'+scope.slot:base;
    return Object.freeze({store:store,archive:base+'-archive',workspace:store+'.workspace',device:store+'.device-card',pause:store+'.device-paused'});
  }
  U.generationCodec = Object.freeze({address:address,pack:pack,unpack:unpack,workspaceNames:workspaceNames,versionedKey:versionedKey});
})();
;
/* js/generation-authority.js */
/* OneDrive is the only source of authority. Missing state grants no generation writes. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  var controlEpoch='00000000000000000000000000000000', key='authoritative-generation';
  var digest=function (d) { return typeof d==='string' && /^[a-f0-9]{64}$/.test(d); };
  var epoch=function (e) { return typeof e==='string' && /^[a-f0-9]{32}$/.test(e) && e!==controlEpoch; };
  function hold() {throw Error('The OneDrive data generation could not be verified.');}
  function parse(text,owner,root) {
    var row;
    try {row=JSON.parse(text);} catch(e) {hold();}
    if(!row || row.v!==2 || row.account!==owner || row.root!==root || !epoch(row.epoch) || !digest(row.commit)) hold();
    var result={v:2,account:owner,root:root,epoch:row.epoch,commit:row.commit};
    if(row.cutover!==undefined) {
      var c=row.cutover;
      if(!c || c.mode!=='point-in-time' || c.includesAllConcurrentChanges!==false || !digest(c.baselineDigest) || !digest(c.liveDigest) ||
         !digest(c.backupDigest) || !Array.isArray(c.backupAccounts) || new Set(c.backupAccounts).size!==c.backupAccounts.length ||
         c.backupAccounts.some(function (a) {return typeof a!=='string'||!a;})) hold();
      result.cutover=Object.freeze({mode:'point-in-time',baselineDigest:c.baselineDigest,liveDigest:c.liveDigest,backupDigest:c.backupDigest,
        backupAccounts:Object.freeze(c.backupAccounts.slice()),includesAllConcurrentChanges:false});
      if(row.coordinator!==undefined) {
        if(typeof row.coordinator!=='string'||!row.coordinator||row.coordinator.length>256) hold();
        result.coordinator=row.coordinator;
      }
    }
    if(JSON.stringify(result)!==text) hold();
    return Object.freeze(result);
  }
  function owner(store) {
    var identity=store?.auth?.identity();
    return !U.session?.changing && store?.id==='od' && store.auth.signedIn() && !store.auth.identityUnverified?.() &&
      typeof identity?.id==='string' && identity.id || '';
  }
  async function inspect() {
    var store=U.session.get('od'), account=owner(store);
    if(!account || !U.generationCodec || typeof store.api.readGenerationObject!=='function') hold();
    function stable() {if(U.session.get('od')!==store || owner(store)!==account) hold();}
    var root=await store.api.reviewRoot(); stable(); if(!root) hold();
    var path=await U.generationCodec.address(controlEpoch,'control',key);stable();
    var row=await store.api.readGenerationObject(root,path,65536,true);stable();
    if(row===null) return Object.freeze({state:'not-established',account:account,root:root});
    if(!row || row.path!==path || row.root!==root || !row.rev || !row.id) hold();
    var content=await U.generationCodec.unpack(controlEpoch,path,row.bytes);stable();
    if(content.type!=='control'||content.path!==key) hold();
    var authority=parse(new TextDecoder('utf-8',{fatal:true}).decode(content.bytes),account,root);
    if(await store.api.reviewRoot()!==root) hold();stable();
    return Object.freeze({state:'generation',revision:row.rev,id:row.id,record:authority});
  }
  U.generationAuthority=Object.freeze({inspect:inspect,canonical:parse});
})();
;
/* js/generation-directory.js */
/* Verified generation indexes avoid reopening note bodies just to list the workspace. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  var modes=new Set(['live','archive','backup']);
  function err() {return Error('The generation directory could not be verified.');}
  function validHash(d) {return typeof d==='string' && /^[a-f0-9]{64}$/.test(d);}
  function validPart(p) {return typeof p==='string' && /^[a-f0-9]{2}$/.test(p);}
  async function hash(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  function rootKey(mode,version) {
    if(!modes.has(mode)||version!==undefined&&(mode!=='live'||typeof version!=='string'||!/^[a-f0-9]{32}$/.test(version))) throw err();
    return 'directory-'+mode+(version===undefined?'':'-'+version);
  }
  function rowKey(mode,part,version) {if(!validPart(part)) throw err();return rootKey(mode,version)+'-'+part;}
  function type(mode) {return mode==='archive'?'archive':'payload';}
  function birthRef(ref) {return Array.isArray(ref)&&ref.length===4&&typeof ref[0]==='string'&&/^[a-f0-9]{32}$/.test(ref[0])&&
    ref.slice(1,3).every(function (x) {return typeof x==='string'&&x.length>0&&x.length<=256;})&&validHash(ref[3]);}
  function tuple(r) {return [r.path,r.target,r.rev,r.size,r.digest,...(r.version?[r.version]:[]),...(r.birth||r.history?[r.birth||null]:[]),...(r.history?[r.history]:[])];}
  async function checkRow(epoch,mode,row) {
    if(!Array.isArray(row)||row.length!==5&&(mode!=='live'||![6,7,8].includes(row.length))) throw err();
    var path=row[0], target=row[1], rev=row[2], size=row[3], digest=row[4];
    var revision=row[5], born=row[6];
    if(typeof path!=='string'||row.length>5&&!revision||row.length>=7&&(!(/^(?:\/(?:nodes|tagdata|media)\/[A-Za-z0-9_-]{12}\.json|\/records\/[A-Za-z0-9_-]{12}\.webm)$/).test(path)||!birthRef(born)&&!(row.length===8&&born===null)) || row.length===8&&(!birthRef(row[7])||row[7][0]!==revision) || target!==await U.generationCodec.address(epoch,revision?'versioned-payload':type(mode),revision?U.generationCodec.versionedKey(path,revision):path) || typeof rev!=='string'||!rev||rev.length>256||
      !Number.isSafeInteger(size)||size<0||!validHash(digest)) throw err();
    return (await hash(enc.encode(path.toLowerCase()))).slice(0,2);
  }
  async function create(epoch,mode,rows,version) {
    if(!U.generationCodec || !modes.has(mode) || !Array.isArray(rows) || !rows.length) throw err();
    var grouped=new Map(), used=new Set();
    for(var row of rows) {
      var id=await checkRow(epoch,mode,row), key=row[0].toLowerCase(), group=grouped.get(id)||[];
      if(used.has(key)) throw err();
      used.add(key);group.push(row.slice());grouped.set(id,group);
    }
    var writes=[], indexes=[];
    for(var part of Array.from(grouped.keys()).sort()) {
      var logical=rowKey(mode,part,version);
      var items=grouped.get(part).sort(function (a,b) {return a[0].toLowerCase().localeCompare(b[0].toLowerCase());});
      var bytes=enc.encode(JSON.stringify({v:2,epoch:epoch,mode:mode,id:part,items:items}));
      if(bytes.length>60000) throw err();
      var physical=await U.generationCodec.address(epoch,'index',logical);
      indexes.push([part,physical,await hash(bytes)]);writes.push({key:logical,path:physical,bytes:bytes});
    }
    var root=rootKey(mode,version), master=enc.encode(JSON.stringify({v:2,epoch:epoch,mode:mode,...(version===undefined?{}:{version:version}),count:rows.length,parts:indexes}));
    var masterPath=await U.generationCodec.address(epoch,'index',root), digest=await hash(master);
    writes.push({key:root,path:masterPath,bytes:master});
    return {writes:writes,masterPath:masterPath,digest:digest};
  }
  async function verified(epoch,key,digest,read) {
    var path=await U.generationCodec.address(epoch,'index',key), row=await read(path);
    if(!row||row.path!==path || !row.rev) throw err();
    var object=await U.generationCodec.unpack(epoch,path,row.bytes);
    if(object.type!=='index'||object.path!==key||object.digest!==digest) throw err();
    return JSON.parse(dec.decode(object.bytes));
  }
  async function inspect(epoch,mode,digest,read,version) {
    if(!validHash(digest)||typeof read!=='function'||!modes.has(mode)) throw err();
    var master=await verified(epoch,rootKey(mode,version),digest,read);
    if(!master||master.v!==2||master.mode!==mode||master.version!==version||master.epoch!==epoch||!Number.isSafeInteger(master.count)||master.count<=0||
      !Array.isArray(master.parts)||!master.parts.length||master.parts.length>256) throw err();
    var partIDs=new Set(), keys=new Set(), out=[];
    for(var row of master.parts) {
      if(!Array.isArray(row)||row.length!==3||!validPart(row[0])||partIDs.has(row[0])||!validHash(row[2])) throw err();
      var id=row[0], key=rowKey(mode,id,version);
      if(row[1]!==await U.generationCodec.address(epoch,'index',key)) throw err();
      partIDs.add(id);
      var directory=await verified(epoch,key,row[2],read);
      if(!directory||directory.v!==2||directory.epoch!==epoch||directory.mode!==mode||directory.id!==id||!Array.isArray(directory.items)) throw err();
      for(var entry of directory.items) {
        if(await checkRow(epoch,mode,entry)!==id||keys.has(entry[0].toLowerCase())) throw err();
        keys.add(entry[0].toLowerCase());
        out.push(Object.freeze({path:entry[0],target:entry[1],rev:entry[2],size:entry[3],digest:entry[4],...(entry[5]?{version:entry[5]}:{}),...(entry[6]?{birth:Object.freeze(entry[6])}:{}),...(entry[7]?{history:Object.freeze(entry[7])}:{})}));
      }
    }
    if(out.length!==master.count) throw err();
    return Object.freeze(out);
  }
  U.generationDirectory=Object.freeze({create:create,inspect:inspect,tuple:tuple,birthRef:birthRef});
})();
;
/* js/generation-seed.js */
/* Point-in-time seed orchestration. Never installs authority or changes original OneDrive files. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  var encoder=new TextEncoder();
  function fail(s) {return Error(s);}
  async function sha(value) {
    var data=new Uint8Array(await crypto.subtle.digest('SHA-256',value));
    return Array.from(data,function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function strictId(account) {return typeof account==='string'&&!!account;}
  function verified(provider, store) {
    var id=store?.auth?.identity()?.id;
    return !U.session.changing && store?.id===provider && store.auth.signedIn() && !store.auth.identityUnverified?.() && strictId(id) && id || '';
  }
  async function bound() {
    var od=U.session.get('od'), dbx=U.session.get('dbx'), account=verified('od',od), backup=verified('dbx',dbx);
    if(!account || dbx?.auth.signedIn() && !backup) throw fail('Verify the original cloud accounts before reviewing the seed.');
    var root=await od.api.reviewRoot();
    function stable() {
      if(!root || U.session.get('od')!==od || verified('od',od)!==account || U.session.get('dbx')!==dbx || verified('dbx',dbx)!==backup)
        throw fail('The cloud accounts changed. The seed was not activated.');
    }
    stable();
    return {od:od,dbx:dbx,scope:Object.freeze({account:account,root:root,backup:backup||null}),stable:stable};
  }
  async function read(context,entry) {
    context.stable();
    var scope=context.scope, row=await context.od.api.legacySeedRead(scope.account,scope.root,entry);
    if(!row || row.root!==scope.root || row.id!==entry.id || row.path!==entry.path || row.name!==entry.name || row.rev!==entry.rev ||
       !(row.bytes instanceof Uint8Array) || row.bytes.length!==entry.size) throw fail('The legacy OneDrive bytes changed. The original was kept.');
    context.stable();return row.bytes;
  }
  function rowsKey(rows) {return JSON.stringify(rows);}
  async function reviewUsing(context,epoch) {
    var scope=context.scope, first=await context.od.api.legacySeedInventory(scope.account,scope.root), proved=[];
    context.stable();
    if(first?.root!==scope.root || !Array.isArray(first.files) || !first.files.length) throw fail('Could not verify a complete, non-empty OneDrive source.');
    for(var entry of first.files) {
      // Validate that every source can be represented. A file is never omitted silently.
      var target=await U.generationCodec.address(epoch,'payload',entry.path);
      var archive=await U.generationCodec.address(epoch,'archive',entry.path);
      var digest=await sha(await read(context,entry));
      proved.push(Object.freeze({entry:Object.freeze(Object.assign({},entry)),target:target,archive:archive,digest:digest}));
    }
    var after=await context.od.api.legacySeedInventory(scope.account,scope.root);
    context.stable();
    if(after?.root!==scope.root || rowsKey(first.files)!==rowsKey(after.files)) throw fail('The OneDrive source changed during review. Check again.');
    var value={mode:'point-in-time',epoch:epoch,scope:scope,rows:Object.freeze(proved)};
    return Object.freeze(Object.assign({},value,{commit:await sha(encoder.encode(JSON.stringify(value)))}));
  }
  async function review() {
    var context=await bound(), epoch=crypto.randomUUID().replace(/-/g,'');
    return reviewUsing(context,epoch);
  }
  async function stage(reviewed,check) {
    var context=await bound(), scope=context.scope;
    if(!reviewed || reviewed.mode!=='point-in-time' || typeof check!=='function' || JSON.stringify(reviewed.scope)!==JSON.stringify(scope) ||
       !U.generationDirectory || !/^[a-f0-9]{32}$/.test(reviewed.epoch) || !Array.isArray(reviewed.rows) || !reviewed.rows.length) throw fail('The OneDrive seed review was not verified.');
    var value={mode:reviewed.mode,epoch:reviewed.epoch,scope:reviewed.scope,rows:reviewed.rows};
    var commit=await sha(encoder.encode(JSON.stringify(value)));
    if(commit!==reviewed.commit) throw fail('The OneDrive seed review changed.');
    async function guard(next) {
      context.stable();
      if(await check(Object.assign({review:commit,scope:scope,epoch:reviewed.epoch},next))!==true) throw fail('The reviewed seed has not been approved for staging.');
      context.stable();return true;
    }
    await guard({stage:'reviewed'});
    var result=[];
    for(var row of reviewed.rows) {
      var entry=row.entry, path=entry.path, bytes=await read(context,entry);
      if(await sha(bytes)!==row.digest || await U.generationCodec.address(reviewed.epoch,'payload',path)!==row.target ||
         await U.generationCodec.address(reviewed.epoch,'archive',path)!==row.archive) throw fail('OneDrive bytes or staging path changed after review.');
      var archived=await context.od.api.putGenerationStage(scope.root,reviewed.epoch,'archive',path,bytes,guard);
      var live=await context.od.api.putGenerationStage(scope.root,reviewed.epoch,'payload',path,bytes,guard);
      var copy=scope.backup && await context.dbx.api.putGenerationBackup(scope.backup,reviewed.epoch,'payload',path,bytes,guard);
      if(archived?.path!==row.archive || !archived.rev || live?.path!==row.target || !live.rev ||
         scope.backup && (copy?.path!==row.target || !copy.rev)) throw fail('The exact staged copies could not be verified.');
      result.push(Object.freeze({path:path,target:row.target,archive:row.archive,type:'payload',digest:row.digest,bytes:bytes.length,archiveRev:archived.rev,liveRev:live.rev,backupRev:copy?.rev||null}));
    }
    async function directory(mode) {
      var backup=mode==='backup', archive=mode==='archive';
      var entries=result.map(function (r) {return [r.path,archive?r.archive:r.target,backup?r.backupRev:archive?r.archiveRev:r.liveRev,r.bytes,r.digest];});
      var plan=await U.generationDirectory.create(reviewed.epoch,mode,entries);
      for(var piece of plan.writes) {
        var checked=backup?await context.dbx.api.putGenerationBackup(scope.backup,reviewed.epoch,'index',piece.key,piece.bytes,guard):
          await context.od.api.putGenerationStage(scope.root,reviewed.epoch,'index',piece.key,piece.bytes,guard);
        if(checked?.path!==piece.path || !checked.rev) throw fail('The staged generation directory could not be verified.');
      }
      return plan.digest;
    }
    var baselineDigest=await directory('archive'), liveDigest=await directory('live');
    var backupDigest=scope.backup?await directory('backup'):await sha(encoder.encode('no-dropbox-backup'));
    await guard({stage:'staged'});
    return Object.freeze({mode:'point-in-time',scope:scope,epoch:reviewed.epoch,sourceCommit:commit,copies:Object.freeze(result),
      baselineDigest:baselineDigest,liveDigest:liveDigest,backupDigest:backupDigest,includesAllConcurrentChanges:false,authorityChanged:false});
  }
  async function prepareActivation(reviewed,staged,check) {
    var context=await bound(), scope=context.scope;
    if(!reviewed || !staged || typeof check!=='function' || !U.generationAuthority || !U.generationLegacyReview ||
      staged.mode!=='point-in-time' || staged.includesAllConcurrentChanges!==false || staged.authorityChanged!==false ||
      staged.sourceCommit!==reviewed.commit || staged.epoch!==reviewed.epoch || rowsKey(staged.scope)!==rowsKey(scope) ||
      rowsKey(reviewed.scope)!==rowsKey(scope) || !Array.isArray(staged.copies) || staged.copies.length!==reviewed.rows?.length) throw fail('The exact staged seed could not be verified.');
    var reviewValue={mode:reviewed.mode,epoch:reviewed.epoch,scope:reviewed.scope,rows:reviewed.rows};
    if(await sha(encoder.encode(JSON.stringify(reviewValue)))!==reviewed.commit) throw fail('The staged review lost its exact manifest.');
    async function guard(action) {
      context.stable();if(await check({phase:action,scope:scope,epoch:staged.epoch,review:reviewed.commit})!==true) throw fail('The reviewed generation changed.');
      context.stable();
    }
    await guard('verify');
    var current=await U.generationAuthority.inspect();
    if(current.state!=='not-established'||current.account!==scope.account||current.root!==scope.root) throw fail('OneDrive already has another authority state.');
    async function readIndexed(mode,digest,backup) {
      return U.generationDirectory.inspect(staged.epoch,mode,digest,async function (p) {
        return backup?context.dbx.api.readGenerationBackup(scope.backup,p,65536):context.od.api.readGenerationObject(scope.root,p);
      });
    }
    var baseline=await readIndexed('archive',staged.baselineDigest), live=await readIndexed('live',staged.liveDigest);
    var backup=scope.backup?await readIndexed('backup',staged.backupDigest,true):[];
    var directories={archive:new Map(baseline.map(function (r) {return [r.path,r];})),payload:new Map(live.map(function (r) {return [r.path,r];})),
      backup:new Map(backup.map(function (r) {return [r.path,r];}))};
    if(baseline.length!==reviewed.rows.length||live.length!==reviewed.rows.length||scope.backup&&backup.length!==reviewed.rows.length)
      throw fail('The staged directories do not cover all reviewed OneDrive files.');
    async function exactPayload(type,row,reported,prior,backupMode) {
      var path=row.entry.path, target=type==='archive'?row.archive:row.target, max=row.entry.size+4104;
      if(!reported||reported.path!==path||reported.target!==target||reported.digest!==row.digest||reported.size!==row.entry.size||reported.rev!==prior||max>268435456)
        throw fail('The staged directory does not match the exact seed.');
      var stored=backupMode?await context.dbx.api.readGenerationBackup(scope.backup,target,max):await context.od.api.readGenerationObject(scope.root,target,max);
      if(!stored||stored.rev!==prior||stored.path!==target||stored.root!==(backupMode?scope.backup:scope.root)) throw fail('A staged generation object changed.');
      var decoded=await U.generationCodec.unpack(staged.epoch,target,stored.bytes);
      if(decoded.type!==type||decoded.path!==path||decoded.digest!==row.digest||decoded.bytes.length!==row.entry.size) throw fail('Staged generation bytes differ.');
    }
    for(var i=0;i<reviewed.rows.length;i++) {
      var r=reviewed.rows[i], copy=staged.copies[i], p=r.entry.path;
      if(copy?.path!==p||copy.digest!==r.digest) throw fail('The staged source review changed.');
      await exactPayload('archive',r,directories.archive.get(p),copy.archiveRev,false);
      await exactPayload('payload',r,directories.payload.get(p),copy.liveRev,false);
      if(scope.backup) await exactPayload('payload',r,directories.backup.get(p),copy.backupRev,true);
      await guard('readback');
    }
    var retained=await context.od.api.legacySeedInventory(scope.account,scope.root);
    if(retained?.root!==scope.root||!Array.isArray(retained.files)) throw fail('The original OneDrive workspace could not be reached.');
    await guard('legacy-read-only');
    if((await U.generationAuthority.inspect()).state!=='not-established') throw fail('The OneDrive authority changed.');
    await guard('no-activation');
    return Object.freeze({v:2,account:scope.account,root:scope.root,epoch:staged.epoch,commit:reviewed.commit,
      cutover:Object.freeze({mode:'point-in-time',baselineDigest:staged.baselineDigest,liveDigest:staged.liveDigest,backupDigest:staged.backupDigest,
        backupAccounts:Object.freeze(scope.backup?[scope.backup]:[]),includesAllConcurrentChanges:false})});
  }
  async function stageCoordinator(reviewed,staged,check) {
    var proposal=await prepareActivation(reviewed,staged,check), context=await bound(), scope=context.scope;
    var epoch=proposal.epoch, liveDigest=proposal.cutover.liveDigest;
    if(proposal.account!==scope.account||proposal.root!==scope.root) throw fail('The reviewed coordinator scope changed.');
    async function exact(stage) {
      context.stable();
      var authority=await U.generationAuthority.inspect();
      if(authority.state!=='not-established'||authority.account!==scope.account||authority.root!==scope.root||
        await check({phase:'prepare-coordinator:'+stage,scope:scope,epoch:epoch,review:proposal.commit})!==true) throw fail('The reviewed coordinator staging changed.');
      context.stable();return true;
    }
    var stagedFrontier=await U.generationFrontier.stage({account:scope.account,root:scope.root,epoch:epoch},epoch,null,null,{
      source:function (p) {return context.od.api.readGenerationObject(scope.root,p,65536,true);},
      put:function (key,bytes,guard) {return context.od.api.putGenerationStage(scope.root,epoch,'proof',key,bytes,guard);}
    },function () {return exact('frontier');}), frontier=stagedFrontier.anchor;
    var row=await context.od.api.stageGenerationCoordinator(scope.account,scope.root,epoch,liveDigest,frontier,exact);
    var opened=await U.generationCodec.unpack(epoch,row.path,row.bytes);
    var expected={v:1,scope:[scope.account,scope.root,epoch],seq:0,active:[],tickets:[],retirement:null,liveDigest:liveDigest,frontier:frontier};
    if(row.root!==scope.root||!row.id||!row.rev||opened.type!=='control'||opened.path!=='writer-coordinator'||
      new TextDecoder('utf-8',{fatal:true}).decode(opened.bytes)!==JSON.stringify(expected)) throw fail('The prepared coordinator does not match the reviewed directory.');
    await exact('complete');
    return Object.freeze({proposal:Object.freeze(Object.assign({},proposal,{coordinator:row.id})),coordinator:Object.freeze({id:row.id,rev:row.rev,digest:opened.digest}),frontier:frontier,authorityChanged:false});
  }
  U.generationSeed=Object.freeze({review:review,stage:stage,prepareActivation:prepareActivation,stageCoordinator:stageCoordinator});
})();
;
/* js/generation-legacy-review.js */
/* Read-only access to the reviewed baseline and the old OneDrive app workspace. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  function hold() {throw Error('The original OneDrive copies could not be verified.');}
  async function sha(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function exact(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function binding() {
    if(!U.generationAuthority || !U.generationDirectory) hold();
    var pointer=await U.generationAuthority.inspect(), record=pointer.record, od=U.session.get('od');
    if(pointer.state!=='generation'||record?.cutover?.mode!=='point-in-time'||record.cutover.includesAllConcurrentChanges!==false||
      od?.id!=='od'||!od.auth.signedIn()||od.auth.identity()?.id!==record.account) hold();
    return {record:record,od:od,id:pointer.id,revision:pointer.revision};
  }
  async function stable(c) {
    var now=await binding();
    if(now.od!==c.od || !exact(now.record,c.record) || now.id!==c.id || now.revision!==c.revision) hold();
  }
  async function loadBaseline(c) {
    var r=c.record;
    return U.generationDirectory.inspect(r.epoch,'archive',r.cutover.baselineDigest,async function (path) {
      var file=await c.od.api.readGenerationObject(r.root,path);
      if(file?.root!==r.root) hold();
      return file;
    });
  }
  async function openLegacy(c,entry) {
    var r=c.record, raw=await c.od.api.legacySeedRead(r.account,r.root,entry);
    if(!raw || raw.path!==entry.path||raw.id!==entry.id||raw.rev!==entry.rev||raw.root!==r.root||!(raw.bytes instanceof Uint8Array)||raw.bytes.length!==entry.size) hold();
    return raw.bytes;
  }
  async function review() {
    var c=await binding(), r=c.record, baseline=await loadBaseline(c);
    var before=new Map(baseline.map(function (x) {return [x.path.toLowerCase(),x];}));
    var first=await c.od.api.legacySeedInventory(r.account,r.root), seen=new Set(), changes=[];
    if(first?.root!==r.root || !Array.isArray(first.files)) hold();
    for(var entry of first.files) {
      var key=entry.path.toLowerCase(), old=before.get(key), digest=await sha(await openLegacy(c,entry));
      if(seen.has(key)) hold();seen.add(key);
      if(!old || old.digest!==digest || old.path!==entry.path || old.size!==entry.size)
        changes.push(Object.freeze({path:entry.path,kind:old?'legacy-edited':'legacy-added',decision:'review-only',entry:Object.freeze(Object.assign({},entry)),digest:digest}));
    }
    for(var row of baseline) if(!seen.has(row.path.toLowerCase()))
      changes.push(Object.freeze({path:row.path,kind:'legacy-missing',decision:'read-only-baseline',digest:row.digest}));
    var after=await c.od.api.legacySeedInventory(r.account,r.root);
    if(after?.root!==r.root||!exact(after.files,first.files)) hold();
    await stable(c);
    return Object.freeze({scope:Object.freeze({account:r.account,root:r.root,epoch:r.epoch,baseline:r.cutover.baselineDigest}),
      pointerId:c.id,pointerRevision:c.revision,baseline:baseline,changes:Object.freeze(changes.sort(function (a,b) {return a.path.localeCompare(b.path); })),uploads:false});
  }
  async function readSelected(result,path,kind) {
    var c=await binding(), r=c.record;
    if(!result||result.pointerId!==c.id||result.pointerRevision!==c.revision||!exact(result.scope,{account:r.account,root:r.root,epoch:r.epoch,baseline:r.cutover.baselineDigest})) hold();
    var bytes;
    if(kind==='legacy') {
      var changed=result.changes?.find(function (x) {return x.path===path&&x.decision==='review-only';});
      if(!changed) hold();
      bytes=await openLegacy(c,changed.entry);if(await sha(bytes)!==changed.digest) hold();
    } else if(kind==='baseline') {
      var listed=(await loadBaseline(c)).find(function (x) {return x.path===path;});
      if(!listed || listed.size>268431352) hold();
      var stored=await c.od.api.readGenerationObject(r.root,listed.target,listed.size+4104);
      if(stored?.rev!==listed.rev || stored.path!==listed.target || stored.root!==r.root) hold();
      var file=await U.generationCodec.unpack(r.epoch,listed.target,stored.bytes);
      if(file.type!=='archive'||file.path!==path||file.bytes.length!==listed.size||file.digest!==listed.digest) hold();
      bytes=file.bytes;
    } else hold();
    await stable(c);return bytes;
  }
  U.generationLegacyReview=Object.freeze({review:review,readSelected:readSelected});
})();
;
/* js/generation-coordinator.js */
/* Exact writer reservations. A device card is not permission to forget an unsettled provider request. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  var key='writer-coordinator', week=24*60*60*1000;
  function id(s) {return typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);}
  function digest(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  function tick(n) {return Number.isSafeInteger(n)&&n>0&&n<=8640000000000000;}
  function equal(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function hold(text) {throw Error(text);}
  function ref(v) {return v&&typeof v.id==='string'&&!!v.id&&typeof v.rev==='string'&&!!v.rev&&digest(v.digest);}
  function validProgress(r,s) {
    if(r.shared===undefined)return r.actor===undefined&&r.done===undefined&&r.inFlight===undefined;
    return ref(r.shared)&&Number.isSafeInteger(r.copies)&&r.copies>0&&r.copies<=256&&id(r.actor)&&s.active.includes(r.actor)&&
      Number.isSafeInteger(r.done)&&r.done>=0&&r.done<=r.copies&&
      (r.inFlight===null||r.inFlight===r.done&&r.done<r.copies&&digest(r.frontierDigest))&&
      (r.done===0||digest(r.frontierDigest));
  }
  function sameWork(r,p) {return r&&r.claim===p?.claim&&r.subject===p.subject&&r.journal===p.journal;}
  function terminal(p,row) {
    return p&&id(p.id)&&id(p.device)&&row.active.includes(p.device)&&digest(p.intent)&&equal(p.cohort,row.active)&&
      !row.tickets.length&&row.retirement===null&&!row.weekly?.pending&&
      (p.seal===null||p.seal&&digest(p.seal.subject)&&digest(p.seal.origin)&&digest(p.seal.fact)&&digest(p.seal.markers)&&
       row.liveVersion===p.id&&row.liveDigest===p.seal.directory&&U.generationFrontier?.validAnchor(row.frontier)&&row.frontier.version===p.id);
  }
  function verified(row,scope) {
    if(!row||row.v!==1||!equal(row.scope,[scope.account,scope.root,scope.epoch])||!Number.isSafeInteger(row.seq)||row.seq<0||
       row.seq>0&&!id(row.operation)||!digest(row.liveDigest)||row.liveVersion!==undefined&&!id(row.liveVersion)||!Array.isArray(row.active)||row.active.length>100||!row.active.every(id)||new Set(row.active).size!==row.active.length||
       !Array.isArray(row.tickets)||row.tickets.length>128||row.tickets.some(function (t) {return !t||!id(t.id)||!id(t.device)||!digest(t.dispatch)||!['reserved','exposed'].includes(t.status);})||
       new Set(row.tickets.map(function (t) {return t.id;})).size!==row.tickets.length||row.retirement!==null&&
       (!row.retirement||!id(row.retirement.device)||!digest(row.retirement.subject)||!equal(row.retirement.cohort,row.active) ||
        !id(row.retirement.claim)||!digest(row.retirement.journal)||row.retirement.frontierDigest!==undefined&&!digest(row.retirement.frontierDigest)||row.weekly?.pending?.id!==row.retirement.claim||row.weekly.pending.device!==row.retirement.device||!validProgress(row.retirement,row))||
       row.weekly!==undefined&&(!row.weekly||row.weekly.last!==null&&!tick(row.weekly.last)||row.weekly.cancelled!==undefined&&!id(row.weekly.cancelled)||row.weekly.refused!==undefined&&
        (!id(row.weekly.refused?.claim)||!digest(row.weekly.refused?.subject)||!digest(row.weekly.refused?.journal)||
          !Number.isSafeInteger(row.weekly.refused?.index)||row.weekly.refused.index<0||row.weekly.refused.index>255||row.weekly.refused.status!==412||row.weekly.pending!==null)||row.weekly.recovered!==undefined&&(!id(row.weekly.recovered?.id)||!id(row.weekly.recovered?.device)||!digest(row.weekly.recovered?.subject))||row.weekly.completed!==undefined&&(!id(row.weekly.completed?.id)||!digest(row.weekly.completed?.inventory)||row.weekly.completed.at!==row.weekly.last)||row.weekly.recent!==undefined&&(!row.weekly.pending||!validProgress(row.weekly.recent,row)||row.weekly.recent.claim!==row.weekly.pending.id||
          !row.weekly.recent.shared||row.weekly.recent.inFlight!==null||row.weekly.recent.done!==row.weekly.recent.copies||
          !sameWork(row.weekly.recent,row.lastRetired))||row.weekly.pending!==null&&
        (!id(row.weekly.pending?.id)||!id(row.weekly.pending?.device)||!row.active.includes(row.weekly.pending.device)||row.weekly.pending.at!==null&&!tick(row.weekly.pending.at)||
         row.weekly.last!==null&&row.weekly.pending.at!==null&&row.weekly.pending.at-row.weekly.last<week||row.weekly.pending.inventory!==null&&!digest(row.weekly.pending.inventory)))||
       row.purge!=null&&!terminal(row.purge,row)||row.lastPurge!==undefined&&(!id(row.lastPurge?.id)||!digest(row.lastPurge?.intent)||!digest(row.lastPurge?.subject)||!ref(row.lastPurge?.proof))||
       row.frontier!==undefined&&!U.generationFrontier?.validAnchor(row.frontier)||
       row.lastRetired!==undefined&&(!id(row.lastRetired?.claim)||!digest(row.lastRetired?.subject)||!digest(row.lastRetired?.journal)))
      hold('The generation write coordinator could not be verified.');
    return row;
  }
  async function open(scope,stillReviewed,transport) {
    if(!scope || !id(scope.epoch) || !scope.root || !scope.account || typeof stillReviewed!=='function' || !U.generationCodec || typeof transport?.read!=='function' || typeof transport?.transition!=='function' || typeof transport?.operation!=='function') hold('A verified OneDrive generation is required.');
    var od=U.session.get('od'), path=await U.generationCodec.address(scope.epoch,'control',key);
    async function bound() {
      if(U.session.get('od')!==od || U.session.changing || !od.auth.signedIn() || od.auth.identityUnverified?.() || od.auth.identity()?.id!==scope.account ||
        await stillReviewed()!==true || U.session.get('od')!==od || od.auth.identity()?.id!==scope.account) hold('The reviewed OneDrive generation changed.');
      return true;
    }
    await bound();
    async function decode(row) {
      if(!row||row.root!==scope.root||row.path!==path||!row.rev) hold('The generation write coordinator is missing. No write was allowed.');
      var body=await U.generationCodec.unpack(scope.epoch,path,row.bytes);await bound();
      if(body.type!=='control'||body.path!==key) hold('The generation write coordinator could not be verified.');
      return {rev:row.rev,state:verified(JSON.parse(dec.decode(body.bytes)),scope)};
    }
    async function read() {await bound();return decode(await transport.read(scope,path,bound));}
    async function write(row,changes,fixed) {
      var operation=fixed===undefined?transport.operation():fixed;
      if(!id(operation)) hold('The generation coordinator operation is missing.');
      var state=verified(Object.assign({},row.state,changes,{seq:row.state.seq+1,operation:operation}),scope);
      var outcome=await transport.transition(scope,path,row.rev,enc.encode(JSON.stringify(state)),operation,bound,
        Object.hasOwn(changes,'weekly')||Object.hasOwn(changes,'retirement'));
      var result=await decode(outcome);
      if(!equal(result.state,state)) hold('The generation write coordinator changed.');
      /* The provider's own write reply is the only current time available to the browser. */
      return Object.assign({},result,{serverTime:Number.isSafeInteger(outcome?.serverTime)&&outcome.serverTime>0?outcome.serverTime:null});
    }
    function member(s,device) {if(!s.active.includes(device)) hold('This device is not active in the verified generation.');}
    function ticket(s,p) {
      var found=s.tickets.find(function (t) {return t.id===p?.id && t.device===p.device && t.dispatch===p.dispatch;});
      if(!found) hold('The exact generation write ticket was not verified.');
      return found;
    }
    function replaceTicket(s,p,next) {return s.tickets.flatMap(function (t) {return t.id!==p.id?[t]:next?[Object.assign({},t,{status:next})]:[];});}
    return Object.freeze({read:read,
      recover:async function () {await bound();return typeof transport.recover==='function'&&await transport.recover(scope,path,bound);},
      recoverConfirmedWeeklyGuard:async function () {await bound();return typeof transport.recoverConfirmedWeekly==='function'&&await transport.recoverConfirmedWeekly(scope,path,bound);},
      admit:async function (device,proof) {
        var row=await read(), s=row.state;
        if(!id(device)||s.retirement||s.purge||s.weekly?.pending||s.active.includes(device)||s.tickets.length||!U.generationFrontier?.validAnchor(s.frontier)||
          proof?.epoch!==scope.epoch||proof.revision!==row.rev||proof.directory!==s.liveDigest||!equal(proof.frontier,s.frontier)||!proof.exactCloudFirstInstalled||!proof.authoritativeCardVerified||!proof.noLegacyAutoImport)
          hold('The cloud-first admission was not verified.');
        return write(row,{active:s.active.concat([device])},proof.operation);
      },
      reserve:async function (p) {
        if(!id(p?.id)||!id(p.device)||!digest(p.dispatch)) hold('The exact generation dispatch was not verified.');
        var row=await read(), s=row.state;member(s,p.device);
        if(s.retirement||s.purge||s.weekly?.pending||s.tickets.some(function (t) {return t.id===p.id||t.device===p.device;})) hold('A write or retirement is already pending.');
        return write(row,{tickets:s.tickets.concat([{id:p.id,device:p.device,dispatch:p.dispatch,status:'reserved'}])});
      },
      expose:async function (p,proof) {
        var row=await read(), s=row.state, t=ticket(s,p);member(s,t.device);
        if(s.retirement||s.purge||t.status!=='reserved'||proof?.dispatch!==t.dispatch||!proof.durableExactPrepared) hold('The exact generation payload was not durably prepared.');
        return write(row,{tickets:replaceTicket(s,t,'exposed')});
      },
      canDispatch:async function (p) {
        var row=await read(), s=row.state, t=ticket(s,p);member(s,t.device);
        if(s.retirement||s.purge||t.status!=='exposed') hold('The generation payload is not admitted for dispatch.');
        return true;
      },
      // An exposed payload can leave a physical holder, even after an upload session is cancelled.
      // Only selecting its verified catalog can clear this ticket; an unresolved exposure blocks purge.
      settle:async function (p,proof) {
        var row=await read(), s=row.state, t=ticket(s,p);
        if(proof?.dispatch!==t.dispatch||!proof.independentlyVerified||!proof.durablyRecorded||
           t.status!=='reserved'||proof.outcome!=='never-exposed')
          hold('The generation write is still unsettled.');
        return write(row,{tickets:replaceTicket(s,t,null)});
      },
      settleCatalog:async function (p,proof) {
        var row=await read(),s=row.state,t=ticket(s,p);
        if(s.retirement||s.purge||s.weekly?.pending||!s.active.includes(t.device)||t.status!=='exposed'||proof?.dispatch!==t.dispatch||proof.prior!==s.liveDigest||proof.priorVersion!==(s.liveVersion||null)||!equal(proof.frontier,s.frontier)||proof.version!==t.id||
           !digest(proof.directory)||proof.directory===s.liveDigest||proof.outcome!=='all-results-confirmed'||proof.independentlyVerified!==true||proof.durablyRecorded!==true)
          hold('The confirmed generation catalog was not verified.');
        return write(row,{liveVersion:proof.version,liveDigest:proof.directory,tickets:replaceTicket(s,t,null)});
      },
      deactivate:async function (actor,device,proof) {
        var row=await read(), s=row.state;member(s,actor);member(s,device);
        if(s.retirement||s.purge||s.weekly?.pending||proof?.rev!==row.rev||!ref(proof.actor)||!ref(proof.target)||proof.cloudFirstOnReturn!==true)
          hold('The generation deactivation was not verified.');
        // Membership changes cannot certify an exposed dispatch as settled.
        return write(row,{active:s.active.filter(function (d) {return d!==device;})});
      },
      claimPurge:async function (device,proof) {
        var row=await read(),s=row.state;member(s,device);
        if(!id(proof?.id)||!digest(proof.intent)||s.purge||s.retirement||s.weekly?.pending||s.tickets.length||proof.rev!==row.rev||
          s.lastPurge?.id===proof.id||!equal(s.active,proof.cohort)||!equal([s.liveDigest,s.liveVersion||null],proof.live)||
          !U.generationFrontier.validAnchor(s.frontier)||!equal(s.frontier,proof.frontier)||proof.durable!==true)
          hold('The exact terminal purge intent was not reserved.');
        return write(row,{purge:{id:proof.id,device:device,intent:proof.intent,cohort:s.active.slice(),seal:null}});
      },
      sealPurge:async function (device,proof) {
        var row=await read(),s=row.state,p=s.purge;
        if(!p||p.device!==device||p.id!==proof?.id||p.intent!==proof.intent||p.seal!==null||proof.rev!==row.rev||
          !equal([s.liveDigest,s.liveVersion||null],proof.priorLive)||!equal(s.frontier,proof.priorFrontier)||s.frontier.version===p.id||
          proof.frontier?.version!==p.id||!U.generationFrontier.validAnchor(proof.frontier)||
          ![proof.directory,proof.subject,proof.origin,proof.fact,proof.markers].every(digest)||proof.directory===s.liveDigest||proof.durable!==true||proof.verified!==true)
          hold('The terminal catalog and its permanent no-recreation fence were not verified.');
        var seal={subject:proof.subject,origin:proof.origin,fact:proof.fact,markers:proof.markers,directory:proof.directory};
        return write(row,{liveVersion:p.id,liveDigest:proof.directory,frontier:proof.frontier,purge:Object.assign({},p,{seal:seal})});
      },
      finishPurge:async function (device,proof) {
        var row=await read(), p=row.state.purge;
        if(!p?.seal||p.device!==device||p.id!==proof?.id||p.intent!==proof.intent||p.seal.subject!==proof.subject||proof.rev!==row.rev||
          !ref(proof.terminal)||proof.verifiedAbsence!==true||proof.durable!==true)hold('The exact prior-holder cleanup is not settled.');
        return write(row,{purge:null,lastPurge:{id:p.id,intent:p.intent,subject:p.seal.subject,proof:proof.terminal}});
      },
      /* A cheap pre-check. It cannot read a clock, so it only reports that a claim may start; the
         exact due decision belongs to beginWeekly, which takes its time from its own write. */
      weeklyDue:async function (device) {
        var row=await read(), s=row.state, weekly=s.weekly||{last:null,pending:null};member(s,device);
        if(weekly.refused)hold('OneDrive refused an exact removal. The marker was kept and weekly retirement needs review.');
        if(weekly.pending||s.retirement||s.purge||s.tickets.length)
          hold('A weekly retirement claim cannot be started.');
        return {due:true,revision:row.rev};
      },
      beginWeekly:async function (device,claim,preflightRevision) {
        var row=await read(), s=row.state, weekly=s.weekly||{last:null,pending:null};member(s,device);
        if(weekly.refused||s.retirement||s.purge||s.tickets.length||preflightRevision!==undefined&&preflightRevision!==row.rev)
          hold('A weekly retirement claim cannot be started.');
        /* A claim written without a time is one a crash or a lost conditional write left behind. It
           never carried a pass: it is abandoned here so it can neither block later passes nor count
           as a pass. A concurrent device's fresh claim loses its own conditional write instead. */
        if(weekly.pending&&weekly.pending.at===null) {
          row=await write(row,{weekly:Object.assign({},weekly,{pending:null,cancelled:weekly.pending.id})});
          s=row.state;weekly=s.weekly;
        }
        if(!id(claim)||weekly.pending) hold('A weekly retirement claim cannot be started.');
        var saved=await write(row,{weekly:Object.assign({},weekly,{pending:{id:claim,device:device,at:null,inventory:null}})});
        var now=saved.serverTime;
        if(!tick(now)||weekly.last!==null&&now<weekly.last) {
          /* The claim carries no usable time, so it never carried a pass. Release it before holding:
             a claim left behind would block every later pass, and no retirement was ever decided. */
          try { await write(saved,{weekly:Object.assign({},saved.state.weekly,{pending:null,cancelled:claim})}); } catch (e) {}
          hold('OneDrive time could not be verified. Weekly retirement was held.');
        }
        if(weekly.last!==null&&now-weekly.last<week) {
          /* Not due: the claim is released in this same pass. */
          await write(saved,{weekly:Object.assign({},saved.state.weekly,{pending:null,cancelled:claim})});
          return Object.freeze({due:false});
        }
        var started=await write(saved,{weekly:Object.assign({},saved.state.weekly,{pending:Object.assign({},saved.state.weekly.pending,{at:now})})});
        return Object.freeze({due:true,state:started.state.weekly.pending});
      },
      pinWeeklyInventory:async function (device,claim,proof) {
        var row=await read(), s=row.state, w=s.weekly?.pending;
        if(!w||w.device!==device||w.id!==claim||w.inventory!==null||s.retirement||s.tickets.length||
          !digest(proof?.inventory)||proof.exactComplete!==true||proof.durableJournal!==true)
          hold('The complete weekly marker inventory was not verified.');
        return write(row,{weekly:Object.assign({},s.weekly,{pending:Object.assign({},w,{inventory:proof.inventory})})});
      },
      releaseUnexposedWeekly:async function (device,proof) {
        var row=await read(),s=row.state,w=s.weekly?.pending;member(s,device);
        // Binding the permanent frontier is a prerequisite to every provider
        // deletion guard. A completed subject is also proof of prior exposure.
        if(!w||w.id!==proof?.claim||row.rev!==proof.rev||s.tickets.length||s.purge||
          s.retirement?.frontierDigest!==undefined&&(!s.retirement.shared||s.retirement.done!==0||s.retirement.inFlight!==null)||s.lastRetired?.claim===w.id)
          hold('This weekly pass cannot be released without verifying the outstanding removal.');
        return write(row,{retirement:null,weekly:Object.assign({},s.weekly,{pending:null,cancelled:w.id})});
      },
      fenceRetirement:async function (device,proof) {
        var row=await read(),s=row.state,w=s.weekly?.pending;member(s,device);
        if(s.retirement||s.tickets.length||w?.device!==device||w.id!==proof?.claim||w.inventory!==proof?.inventory||!digest(w.inventory)||
          !digest(proof?.subject)||!digest(proof.journal)||proof.rev!==row.rev||!equal(proof.cohort,s.active)||proof.exactAppliedProofsVerified!==true)
          hold('There is no exact settled retirement fence.');
        var next={device:device,subject:proof.subject,cohort:s.active.slice(),claim:w.id,journal:proof.journal};
        if(proof.shared!==undefined)Object.assign(next,{shared:proof.shared,copies:proof.copies,actor:device,done:0,inFlight:null});
        return write(row,{retirement:next});
      },
      exposeWeeklyCopy:async function (device,proof) {
        var row=await read(),s=row.state,r=s.retirement;member(s,device);
        if(!sameWork(r,proof)||r.actor!==device||!r.shared||!digest(r.frontierDigest)||r.inFlight!==null||
          r.done>=r.copies||proof.index!==r.done||proof.rev!==row.rev)
          hold('The exact weekly copy could not be exposed. Nothing was sent.');
        return write(row,{retirement:Object.assign({},r,{inFlight:r.done})});
      },
      confirmWeeklyCopy:async function (device,proof) {
        var row=await read(),s=row.state,r=s.retirement;member(s,device);
        if(!sameWork(r,proof)||!r.shared||r.inFlight===null||r.inFlight!==proof.index||proof.rev!==row.rev||
          proof.immutableIdAbsent!==true||proof.pathAbsent!==true)hold('The uncertain marker removal is not independently confirmed.');
        return write(row,{retirement:Object.assign({},r,{done:r.done+1,inFlight:null})});
      },
      stopWeeklyOnRefusal:async function (device,proof) {
        var row=await read(),s=row.state,r=s.retirement;member(s,device);
        if(!sameWork(r,proof)||r.actor!==device||!r.shared||r.inFlight===null||r.inFlight!==proof.index||proof.rev!==row.rev||
          proof.status!==412||proof.provider!=='od'||proof.exactOriginalStillPresent!==true)hold('The final outcome of the conditional marker request is not verified.');
        return write(row,{retirement:null,weekly:Object.assign({},s.weekly,{pending:null,recent:undefined,
          refused:{claim:r.claim,subject:r.subject,journal:r.journal,index:r.inFlight,status:412}})});
      },
      takeOverWeeklySubject:async function (device,proof) {
        var row=await read(),s=row.state,r=s.retirement;member(s,device);
        if(!sameWork(r,proof)||!r.shared||r.actor===device||r.inFlight!==null||proof.rev!==row.rev||!digest(r.frontierDigest))
          hold('An outstanding weekly marker removal must be verified before continuing on this device.');
        return write(row,{retirement:Object.assign({},r,{actor:device})});
      },
      closeRecoveredWeekly:async function (device,proof) {
        var row=await read(),s=row.state,w=s.weekly?.pending;member(s,device);
        if(!w||w.id!==proof?.claim||row.rev!==proof.rev||s.tickets.length||s.purge||s.retirement||
          !equal(s.lastRetired,{claim:proof.claim,subject:proof.subject,journal:proof.journal})||!s.weekly.recent?.shared||proof.independentlyVerified!==true)
          hold('The recovered weekly subject is not settled. The remaining markers were kept.');
        return write(row,{weekly:Object.assign({},s.weekly,{last:w.at,pending:null,completed:undefined,recent:undefined,recovered:{id:w.id,device:device,subject:proof.subject}})});
      },
      bindRetirementFrontier:async function (device,proof) {
        var row=await read(),s=row.state,r=s.retirement;
        if(!r||r.frontierDigest!==undefined||r.device!==device||r.subject!==proof?.subject||r.claim!==proof.claim||r.journal!==proof.journal||
          proof.rev!==row.rev||!U.generationFrontier?.validAnchor(s.frontier)||!equal(s.frontier,proof.anchor)||
          !digest(proof.digest)||proof.independentlyVerified!==true||proof.durableJournal!==true)
          hold('The existing permanent generation deletion record was not verified.');
        return write(row,{retirement:Object.assign({},r,{frontierDigest:proof.digest})});
      },
      finishRetirement:async function (device,proof) {
        var row=await read(),s=row.state,r=s.retirement;
        if(!sameWork(r,proof)||(r.actor||r.device)!==device||!digest(r.frontierDigest)||proof.frontierDigest!==r.frontierDigest||proof.permanentFrontier!==true||
          proof.allCopiesIndependentlyConfirmed!==true||proof.durableJournal!==true||r.shared&&(r.inFlight!==null||r.done!==r.copies))
          hold('The generation marker retirement is not settled.');
        return write(row,{retirement:null,lastRetired:{claim:r.claim,subject:r.subject,journal:r.journal},
          ...(r.shared?{weekly:Object.assign({},s.weekly,{recent:r})}:{})});
      },
      finishWeekly:async function (device,claim,proof) {
        var row=await read(),s=row.state,w=s.weekly?.pending;
        if(!w||w.device!==device||w.id!==claim||!digest(w.inventory)||w.inventory!==proof?.inventory||s.retirement||s.tickets.length||
          proof.allDecisionsSettled!==true||proof.durableJournal!==true) hold('The weekly retirement pass is still unsettled.');
        return write(row,{weekly:Object.assign({},s.weekly,{last:w.at,pending:null,recent:undefined,completed:{id:claim,at:w.at,inventory:w.inventory}})});
      }
    });
  }
  U.generationCoordinator=Object.freeze({open:open});
})();
;
/* js/generation-transition.js */
/* A create-only OneDrive guard serializes coordinator replacement by immutable item ID. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, journal='generation.coordinator.pending', encoding=new TextEncoder(), decoding=new TextDecoder('utf-8',{fatal:true});
  function fail(message) {throw Error(message);}
  function hash(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function equal(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digest(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  async function open(scope,workspace) {
    var account=scope?.account, root=scope?.root, epoch=scope?.epoch, coordinatorId=scope?.coordinator, store=workspace?.store;
    var od=U.session.get('od'), provider=od?.api, locks=globalThis.navigator?.locks;
    if(!id(epoch)||!account||!root||typeof coordinatorId!=='string'||!coordinatorId||typeof store?.changeGenerationDispatch!=='function'||typeof locks?.request!=='function' || !workspace.names?.store ||
      typeof provider?.replaceGuardedGenerationCoordinator!=='function') fail('A durable coordinated OneDrive workspace is required.');
    var path=await U.generationCodec.address(epoch,'control','writer-coordinator'), lockName=workspace.names.store+'.coordinator';
    var expectedScope=[account,root,epoch,coordinatorId];
    function local(s,p) {
      return p===path&&equal([s?.account,s?.root,s?.epoch,s?.coordinator],expectedScope)&&store.workspaceCurrent()&&U.session.get('od')===od;
    }
    async function scopeCurrent(s,p,check) {
      if(!local(s,p)||typeof check!=='function'||await check()!==true||!local(s,p)) fail('The coordinated OneDrive scope changed.');
    }
    function exclusive(action) {
      return locks.request(lockName,{mode:'exclusive',ifAvailable:true},function (lock) {
        if(!lock) fail('Another open tab is checking the OneDrive generation.');
        return action();
      });
    }
    async function read(s,p,check) {
      await scopeCurrent(s,p,check);
      var row=await provider.readGenerationObject(root,p,65536,true);
      await scopeCurrent(s,p,check);
      if(row?.id!==coordinatorId) fail('The designated OneDrive coordinator changed.');
      return row;
    }
    async function update(s,p,expectedRevision,bytes,operation,check,weekly) {
      if(!id(operation)||!expectedRevision||!(bytes instanceof Uint8Array)||JSON.parse(decoding.decode(bytes))?.operation!==operation)
        fail('The coordinated OneDrive transition was not verified.');
      return exclusive(async function () {
        var current=await read(s,p,check);
        if(!current?.id||current.rev!==expectedRevision||await store.getMeta(journal)) fail('A OneDrive transition is unresolved or its revision changed.');
        var expectedHash=await digest(bytes), oldHash=await digest(current.bytes);
        var plan=await digest(encoding.encode(JSON.stringify([expectedScope,p,current.id,current.rev,oldHash,expectedHash,operation])));
        var state=null, shared={v:1,scope:expectedScope,path:p,item:current.id,priorRev:current.rev,priorDigest:oldHash,
          nextDigest:expectedHash,operation:operation,plan:plan};
        async function pin(phase,held) {
          await scopeCurrent(s,p,check);
          var next=phase?Object.assign({},shared,{phase:phase,guard:held||null}):null;
          await store.changeGenerationDispatch(journal,state,next,function () {return local(s,p);});state=next;
        }
        async function checkHeld() {
          await scopeCurrent(s,p,check);
          return equal(await store.getMeta(journal),state);
        }
        await pin('acquire-requested');
        var held;
        var guard={operation:operation,plan:plan};
        if(weekly)guard.weekly={item:shared.item,priorRev:shared.priorRev,priorDigest:shared.priorDigest,nextDigest:shared.nextDigest};
        try {held=await provider.createGenerationGuard(account,root,epoch,guard,checkHeld);}
        catch(e) {if(e.kind==='guard-occupied')await pin(null);throw e;}
        // Exact mutation intent was durably bound to the old version before acquiring the guard.
        // Once held we must re-read it. A conflicting prior update is never overwritten.
        var locked=await read(s,p,check);
        if(locked?.id!==current.id||locked.rev!==current.rev||await digest(locked.bytes)!==oldHash) {
          await pin('no-replacement',held);
          await provider.releaseGenerationGuard(account,root,epoch,held,checkHeld);
          await pin(null);fail('The guarded coordinator changed before replacement.');
        }
        await pin('replacement-requested',held);
        var saved=await provider.replaceGuardedGenerationCoordinator(account,root,epoch,locked,bytes,held,checkHeld);
        if(saved.id!==locked.id||saved.rev===locked.rev) fail('The guarded OneDrive replacement is unconfirmed.');
        var body=await U.generationCodec.unpack(epoch,p,saved.bytes);
        if(body.digest!==expectedHash || JSON.parse(decoding.decode(body.bytes))?.operation!==operation)
          fail('The guarded OneDrive replacement did not match.');
        await pin('replacement-confirmed',held);
        await provider.releaseGenerationGuard(account,root,epoch,held,checkHeld);
        await pin(null);
        var written=typeof saved.modified==='string'?Date.parse(saved.modified):NaN;
        return Object.assign({},saved,{serverTime:Number.isSafeInteger(written)&&written>0?written:null});
      });
    }
    function proofKey(operation) {return 'weekly-transition-'+operation;}
    function witness(held,row) {
      return {v:1,scope:expectedScope,guard:held,item:row.id,revision:row.rev};
    }
    async function recoverConfirmedWeekly(s,p,check) {
      return exclusive(async function () {
        await scopeCurrent(s,p,check);
        if(await store.getMeta(journal))fail('Recover the local coordinator request first.');
        async function current() {await scopeCurrent(s,p,check);return !await store.getMeta(journal);}
        var held=await provider.inspectGenerationGuard(account,root,epoch,current), w=held?.body.weekly;
        if(!w)return false;
        var op=held.body.operation, tag=await digest(encoding.encode(JSON.stringify([expectedScope,p,w.item,w.priorRev,w.priorDigest,w.nextDigest,op])));
        if(held.body.plan!==tag||w.item!==coordinatorId)fail('The shared weekly coordinator guard could not be verified.');
        var row=await read(s,p,check);
        async function exact(candidate) {
          if(candidate?.id!==w.item||candidate.rev===w.priorRev) return false;
          var bytes=await U.generationCodec.unpack(epoch,p,candidate.bytes);
          return bytes.digest===w.nextDigest&&JSON.parse(decoding.decode(bytes.bytes))?.operation===op;
        }
        if(!await exact(row))fail('The weekly coordinator outcome is still unknown. The guard was kept.');
        async function pinned() {
          if(!await current())return false;
          var again=await read(s,p,check);
          return again.rev===row.rev&&await exact(again)&&await current();
        }
        var bytes=encoding.encode(JSON.stringify(witness(held,row)));
        await provider.putGenerationStage(root,epoch,'proof',proofKey(op),bytes,async function () {
          return await pinned()&&equal(held,await provider.inspectGenerationGuard(account,root,epoch,current));
        });
        // The exact replacement is already durable. This releases only the old
        // immutable guard item, never a new guard or an unconfirmed operation.
        await provider.releaseGenerationGuard(account,root,epoch,held,pinned);
        return true;
      });
    }
    async function peerConfirmed(pending,pin) {
      if(!pending.guard?.body.weekly||!await pin())return false;
      var key=proofKey(pending.operation), target=await U.generationCodec.address(epoch,'proof',key);
      var row=await provider.readGenerationObject(root,target,65536,true);
      if(!row||row.path!==target||row.root!==root||!row.id||!row.rev)return false;
      var packet=await U.generationCodec.unpack(epoch,target,row.bytes), text=decoding.decode(packet.bytes), stored=JSON.parse(text);
      if(packet.type!=='proof'||packet.path!==key||typeof stored?.revision!=='string'||!stored.revision||stored.revision===pending.priorRev||
        text!==JSON.stringify(witness(pending.guard,{id:pending.item,rev:stored.revision})))return false;
      return await provider.verifyGenerationGuardAbsent(account,root,pending.guard.id,pin)&&await pin();
    }
    async function recover(s,p,check) {
      return exclusive(async function () {
        await scopeCurrent(s,p,check);
        var pending=await store.getMeta(journal);
        if(!pending) return false;
        if(pending.v!==1||!equal(pending.scope,expectedScope)||pending.path!==p||!pending.item||!pending.priorRev||!hash(pending.priorDigest)||
          !hash(pending.nextDigest)||!hash(pending.plan)||!id(pending.operation)||
          !['acquire-requested','no-replacement','replacement-requested','replacement-confirmed'].includes(pending.phase)||
          await digest(encoding.encode(JSON.stringify([expectedScope,p,pending.item,pending.priorRev,pending.priorDigest,pending.nextDigest,pending.operation])))!==pending.plan)
          fail('The pending coordinator operation cannot be verified.');
        async function pinned() {await scopeCurrent(s,p,check);return equal(await store.getMeta(journal),pending);}
        var held=await provider.inspectGenerationGuard(account,root,epoch,pinned);
        if(!held || held.body.operation!==pending.operation || held.body.plan!==pending.plan || pending.guard && !equal(pending.guard,held)) {
          if(['replacement-requested','replacement-confirmed'].includes(pending.phase)&&await peerConfirmed(pending,pinned)) {
            await store.changeGenerationDispatch(journal,pending,null,function () {return local(s,p);});return true;
          }
          if(['no-replacement','replacement-confirmed'].includes(pending.phase)&&pending.guard?.id &&
             held?.id!==pending.guard.id && await provider.verifyGenerationGuardAbsent(account,root,pending.guard.id,pinned)) {
            await store.changeGenerationDispatch(journal,pending,null,function () {return local(s,p);});return true;
          }
          fail('The guard outcome is not confirmed. No mutation was retried.');
        }
        if(pending.phase==='replacement-requested'||pending.phase==='replacement-confirmed') {
          var row=await read(s,p,check);
          if(row?.id!==pending.item||row.rev===pending.priorRev) fail('The OneDrive replacement is still unconfirmed.');
          var file=await U.generationCodec.unpack(epoch,p,row.bytes);
          if(file.digest!==pending.nextDigest||JSON.parse(decoding.decode(file.bytes))?.operation!==pending.operation)
            fail('The OneDrive replacement is still unconfirmed.');
        }
        await provider.releaseGenerationGuard(account,root,epoch,held,pinned);
        await store.changeGenerationDispatch(journal,pending,null,function () {return local(s,p);});
        return true;
      });
    }
    return Object.freeze({read:read,transition:update,recover:recover,recoverConfirmedWeekly:recoverConfirmedWeekly,operation:function () {return crypto.randomUUID().replace(/-/g,'');}});
  }
  U.generationTransition=Object.freeze({open:open});
})();
;
/* js/generation-cloud.js */
/* OneDrive read-only, exact cloud-first landing. No acquired account or card is changed. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, dec=new TextDecoder('utf-8',{fatal:true}), enc=new TextEncoder();
  function fail(text) {throw Error(text);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function digest(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  function bytesEqual(a,b) {return a.length===b.length&&a.every(function (n,i) {return n===b[i];});}
  async function bound() {
    var pointer=await U.generationAuthority.inspect(), r=pointer.record, od=U.session.get('od');
    if(pointer.state!=='generation'||!r?.coordinator||r.cutover?.mode!=='point-in-time'||od?.id!=='od'||od.auth.identity()?.id!==r.account)
      fail('Verify the current OneDrive generation before downloading.');
    function current() {return !U.session.changing&&U.session.get('od')===od&&od.auth.signedIn()&&!od.auth.identityUnverified?.()&&od.auth.identity()?.id===r.account;}
    if(!current()) fail('The current OneDrive account changed.');
    return {pointer:pointer,scope:r,od:od,current:current};
  }
  async function indexVersion(c) {
    var r=c.scope, p=await U.generationCodec.address(r.epoch,'control','writer-coordinator');
    var coordinator=await c.od.api.readGenerationObject(r.root,p,65536,true);
    if(coordinator?.id!==r.coordinator||coordinator.root!==r.root||coordinator.path!==p||!coordinator.rev||!c.current()) fail('The OneDrive workspace is not ready.');
    var decoded=await U.generationCodec.unpack(r.epoch,p,coordinator.bytes), row=JSON.parse(dec.decode(decoded.bytes));
    if(decoded.type!=='control'||decoded.path!=='writer-coordinator'||row?.v!==1||!same(row.scope,[r.account,r.root,r.epoch])||
       !Number.isSafeInteger(row.seq)||row.seq<0||!digest(row.liveDigest)||(row.liveVersion===undefined?row.liveDigest!==r.cutover.liveDigest:typeof row.liveVersion!=='string'||!/^[a-f0-9]{32}$/.test(row.liveVersion))||
       !Array.isArray(row.tickets)||row.tickets.length||row.retirement!==null||row.purge||row.weekly?.pending||!U.generationFrontier?.validAnchor(row.frontier))
      fail('The OneDrive workspace changed or is checking another operation.');
    return {rev:coordinator.rev,digest:row.liveDigest,coordinatorDigest:decoded.digest,...(row.liveVersion?{version:row.liveVersion}:{})};
  }
  async function exact(c,prior) {
    var now=await bound();
    if(now.od!==c.od||now.pointer.id!==c.pointer.id||now.pointer.revision!==c.pointer.revision||!same(now.scope,c.scope)||!same(prior,await indexVersion(c)))
      fail('OneDrive changed during the check. The device workspace was kept.');
  }
  async function materialize(c,row) {
    if(row.size+4104>268435456) fail('A OneDrive file is larger than this device can verify.');
    var r=c.scope, remote=await c.od.api.readGenerationObject(r.root,row.target,row.size+4104,true);
    if(remote?.path!==row.target||remote.root!==r.root||remote.rev!==row.rev||!c.current()) fail('A OneDrive file changed. Nothing was moved.');
    var object=await U.generationCodec.unpack(r.epoch,row.target,remote.bytes), text;
    if(object.type!==(row.version?'versioned-payload':'payload')||object.path!==(row.version?U.generationCodec.versionedKey(row.path,row.version):row.path)||object.digest!==row.digest||object.bytes.length!==row.size)
      fail('A OneDrive file could not be verified. Nothing was moved.');
    if(/\.webm$/i.test(row.path)) text=await U.blob.fromBlob(new Blob([object.bytes],{type:'audio/webm'}));
    else {
      text=dec.decode(object.bytes);
      if(!bytesEqual(enc.encode(text),object.bytes)) fail('A OneDrive file could not be opened without changing its bytes.');
      var note=JSON.parse(text);
      if(!note||typeof note!=='object') fail('A OneDrive file is not ready to open. The original was kept.');
    }
    if(typeof text!=='string') fail('A OneDrive file could not be opened on this device.');
    return Object.freeze({key:row.path.toLowerCase(),path:row.path,content:text,revs:Object.freeze({od:row.rev}),sv:Object.freeze({od:1}),dirty:false,deleted:false,v:1});
  }
  async function list(c,index) {
    var r=c.scope, files=await U.generationDirectory.inspect(r.epoch,'live',index.digest,async function (p) {
      var remote=await c.od.api.readGenerationObject(r.root,p);
      if(!remote||remote.root!==r.root||!c.current()) fail('The OneDrive folder changed.');
      return remote;
    },index.version);
    return files;
  }
  async function download(c,index) {
    var files=await list(c,index), contents=[];
    for(var f of files) contents.push(await materialize(c,f));
    contents.sort(function (a,b) {return a.key<b.key?-1:a.key>b.key?1:0;});
    if(!contents.length) fail('OneDrive did not verify a non-empty workspace.');
    await exact(c,index);
    return contents;
  }
  async function review(read) {
    var c=await bound(), idx=await indexVersion(c), contents=await download(c,idx);
    if(typeof read==='function')await read(contents);
    await exact(c,idx);
    return Object.freeze({source:c.scope,pointerId:c.pointer.id,revision:c.pointer.revision,coordinator:Object.freeze(idx),inventory:Object.freeze(contents.map(function (x) {return Object.freeze([x.path,x.revs.od]);})),uploads:false});
  }
  async function install(reviewed,check,options,target) {
    var c=await bound(), idx=await indexVersion(c), scope=c.scope;
    if(!reviewed||typeof check!=='function'||reviewed.uploads!==false||reviewed.pointerId!==c.pointer.id||reviewed.revision!==c.pointer.revision||!same(reviewed.source,scope)||!same(reviewed.coordinator,idx))
      fail('The reviewed OneDrive download changed. Nothing was moved.');
    if(await check(reviewed)!==true) fail('The reviewed OneDrive download was not approved.');
    var contents=await download(c,idx);
    var marker=Object.freeze({v:1,account:scope.account,root:scope.root,epoch:scope.epoch,pointerId:c.pointer.id,pointer:c.pointer.revision,coordinator:idx.coordinatorDigest,
      directory:idx.digest,inventory:contents.map(function (x) {return [x.path,x.revs.od];}),uploads:false,...(options?{rejoin:options}:{})});
    if(!same(reviewed.inventory,marker.inventory)) fail('The reviewed OneDrive download changed. Nothing was moved.');
    if(target&&(typeof target.current!=='function'||!/^[a-f0-9]{32}$/.test(target.slot)))fail('The returning workspace was not verified.');
    function current() {return c.current()&&(!target||target.current()===true);}
    var open=await U.openGenerationWorkspace({epoch:scope.epoch,account:scope.account,root:scope.root,pointerRevision:c.pointer.revision,slot:target?.slot,current:current});
    await exact(c,idx);
    if(await check(reviewed)!==true||!c.current()) fail('The reviewed OneDrive download changed. Nothing was moved.');
    await open.store.installGenerationCloudFirst(marker,contents,current);
    await exact(c,idx);
    return Object.freeze({store:open.store,names:open.names,installed:marker,cloudFirst:true,uploads:false});
  }
  U.generationCloud=Object.freeze({review:review,install:install,list:list,materialize:materialize});
})();
;
/* js/generation-marker.js */
/* Typed retirement proofs for new-generation purge markers only. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, dec=new TextDecoder('utf-8',{fatal:true});
  function hash(v) {return typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);}
  function id(v) {return typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);}
  function key(v) {return typeof v==='string'&&/^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(v);}
  function hold() {var e=Error('The exact generation purge marker was not verified.');e.kind='device-hold';throw e;}
  function valid(expect) {
    if(!expect||!id(expect.epoch)||!key(expect.key)||!id(expect.owner)||!hash(expect.origin)||!hash(expect.digest)||
       typeof expect.path!=='string'||!new RegExp('^/ultima-g2-'+expect.epoch+'-[a-f0-9]{64}[.]u2data$').test(expect.path)||typeof expect.id!=='string'||!expect.id||typeof expect.rev!=='string'||!expect.rev||
       typeof expect.account!=='string'||!expect.account||typeof expect.root!=='string'||!expect.root||!['od','dbx'].includes(expect.provider))hold();
  }
  async function verify(expect,actual) {
    valid(expect);
    if(expect.path!==await U.generationCodec.address(expect.epoch,'marker',expect.key)||!actual||
       actual.root!==expect.root||actual.path!==expect.path||actual.id!==expect.id||actual.rev!==expect.rev)hold();
    var decoded=await U.generationCodec.unpack(expect.epoch,expect.path,actual.bytes);
    if(decoded.digest!==expect.digest||decoded.type!=='marker'||decoded.path!==expect.key||decoded.bytes.length>512)hold();
    var body={v:2,epoch:expect.epoch,action:'purge',owner:expect.owner,origin:expect.origin};
    if(dec.decode(decoded.bytes)!==JSON.stringify(body))hold();
    return true;
  }
  U.generationMarker=Object.freeze({valid:valid,verify:verify});
})();
;
/* js/generation-frontier.js */
/* Permanent no-recreation facts. Exact rows stay in shared shards, not per-marker files. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function h(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  function id(s) {return typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);}
  function fail() {throw Error('The permanent generation deletion record could not be verified.');}
  function p(s) {return typeof s==='string'&&/^\/(?!cloud files(?:\/|$))/i.test(s)&&!/\/\.\.?(?:\/|$)|\/\/|[\u0000-\u001f]/.test(s)&&(/\.json$/i.test(s)||/^\/records\/[\w-]+\.webm$/i.test(s));}
  async function hash(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  async function position(path) {if(!p(path))fail();var key=await hash(enc.encode(path.toLowerCase()));return {key:key,part:key.slice(0,2)};}
  function raw(epoch,part,rows) {return enc.encode(JSON.stringify({v:2,epoch:epoch,part:part,rows:rows}));}
  function keyFor(part) {return 'frontier-'+part;}
  async function read(scope,part,source,check,ref) {
    if(await check()!==true)fail();
    // Only the verified immutable directory can attest that a shard is empty.
    if(ref===null)return [];
    var key=ref[0], target=await U.generationCodec.address(scope.epoch,'proof',key), row=await source(target);
    if(row?.root!==scope.root||row.path!==target||row.id!==ref[1]||row.rev!==ref[2])fail();
    var obj=await U.generationCodec.unpack(scope.epoch,target,row.bytes);
    if(obj.type!=='proof'||obj.path!==key||obj.bytes.length>60000||obj.digest!==ref[3])fail();
    var wire=dec.decode(obj.bytes), body=JSON.parse(wire), last='';
    if(!Array.isArray(body?.rows)||wire!==dec.decode(raw(scope.epoch,part,body.rows)))fail();
    for(var entry of body.rows) {
      if(!Array.isArray(entry)||entry.length!==4||!entry.every(h)||!entry[0].startsWith(part)||entry[0]<=last)fail();last=entry[0];
    }
    if(await check()!==true)fail();
    return body.rows;
  }
  function canonical(scope,proof) {
    if(proof.terminal!==undefined&&!h(proof.terminal))fail();
    return {epoch:scope.epoch,subject:proof.subject,origin:proof.origin,components:proof.components.map(function (x) {return x.toLowerCase();}).sort(),
      ...(proof.terminal===undefined?{}:{terminal:proof.terminal})};
  }
  async function plan(scope,frontier,source,check,refs) {
    if(frontier?.epoch!==scope?.epoch||!h(frontier.subject)||!h(frontier.origin)||!Array.isArray(frontier.components)||!frontier.components.length||
      !frontier.components.every(p)||new Set(frontier.components.map(function (x) {return x.toLowerCase();})).size!==frontier.components.length)fail();
    var proof=canonical(scope,frontier), overall=await hash(enc.encode(JSON.stringify(proof))), shards=new Map(), changes=[];
    for(var c of proof.components) {
      var at=await position(c), shard=shards.get(at.part);
      if(!shard) {shard=await read(scope,at.part,source,check,refs[parseInt(at.part,16)]);shards.set(at.part,shard);}
      var fact=[at.key,frontier.subject,frontier.origin,overall], previous=shard.find(function (r) {return r[0]===at.key;});
      if(previous && JSON.stringify(previous)!==JSON.stringify(fact))fail();
      if(!previous)shard.push(fact);
    }
    for(var part of Array.from(shards.keys()).sort()) {
      var next=raw(scope.epoch,part,shards.get(part).sort(function (a,b) {return a[0]<b[0]?-1:a[0]>b[0]?1:0;}));
      if(next.length>60000)fail();
      changes.push({part:part,bytes:next});
    }
    if(await check()!==true)fail();
    return Object.freeze({subject:frontier.subject,origin:frontier.origin,digest:overall,updates:Object.freeze(changes)});
  }
  function partAt(i) {return i.toString(16).padStart(2,'0');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function catalogKey(version) {return 'frontier-directory-'+version;}
  function validAnchor(a) {return id(a?.version)&&typeof a.id==='string'&&!!a.id&&typeof a.rev==='string'&&!!a.rev&&h(a.digest);}
  function catalogValue(scope,version,refs) {
    if(!scope?.account||!scope.root||!id(scope.epoch)||!id(version)||!Array.isArray(refs)||refs.length!==256)fail();
    var names=new Set();
    if(!refs.every(function (r,i) {
      if(r===null)return true;
      if(!Array.isArray(r)||r.length!==4||typeof r[0]!=='string'||!new RegExp('^'+keyFor(partAt(i))+'-[a-f0-9]{32}$').test(r[0])||
         typeof r[1]!=='string'||!r[1]||names.has(r[1])||typeof r[2]!=='string'||!r[2]||!h(r[3]))return false;
      names.add(r[1]);return true;
    }))fail();
    return {v:2,scope:[scope.account,scope.root,scope.epoch],version:version,refs:refs};
  }
  async function directory(scope,version,refs) {
    var bytes=enc.encode(JSON.stringify(catalogValue(scope,version,refs)));
    if(bytes.length>60000)fail();
    return Object.freeze({key:catalogKey(version),bytes:bytes,digest:await hash(bytes)});
  }
  async function open(scope,anchor,source,check) {
    if(!validAnchor(anchor)||typeof source!=='function'||typeof check!=='function'||await check()!==true)fail();
    var key=catalogKey(anchor.version), path=await U.generationCodec.address(scope.epoch,'proof',key), row=await source(path);
    if(row?.root!==scope.root||row.path!==path||row.id!==anchor.id||row.rev!==anchor.rev)fail();
    var item=await U.generationCodec.unpack(scope.epoch,path,row.bytes), raw=dec.decode(item.bytes), body=JSON.parse(raw);
    if(item.type!=='proof'||item.path!==key||item.bytes.length>60000||item.digest!==anchor.digest||
      raw!==JSON.stringify(catalogValue(scope,anchor.version,body?.refs))||await check()!==true)fail();
    return Object.freeze({
      refs:Object.freeze(body.refs.map(function (r) {return r&&Object.freeze(r);})),
      checkWrite:async function (path) {
        var at=await position(path), shard=await read(scope,at.part,source,check,body.refs[parseInt(at.part,16)]);
        if(shard.some(function (r) {return r[0]===at.key;}))
          throw Error('This exact OneDrive note or recording was permanently deleted. It cannot be recreated under its old ID.');
        return true;
      },
      resolve:async function (subject,origin,path) {
        var at=await position(path), shard=await read(scope,at.part,source,check,body.refs[parseInt(at.part,16)]);
        var entry=shard.find(function (r) {return r[0]===at.key&&r[1]===subject&&r[2]===origin;});
        if(!entry||await check()!==true)fail();return entry[3];
      },
      confirm:async function (proof) {
        if(!proof||!Array.isArray(proof.components)||!proof.components.length||!h(proof.subject)||!h(proof.origin)||!h(proof.digest)||
          !proof.components.every(p)||new Set(proof.components.map(function (v) {return v.toLowerCase();})).size!==proof.components.length)fail();
        var value=canonical(scope,proof);
        if(await hash(enc.encode(JSON.stringify(value)))!==proof.digest)fail();
        for(var path of value.components) {
          var at=await position(path), shard=await read(scope,at.part,source,check,body.refs[parseInt(at.part,16)]);
          if(!shard.some(function (r) {return same(r,[at.key,proof.subject,proof.origin,proof.digest]);}))fail();
        }
        return await check()===true;
      }
    });
  }
  async function stage(scope,version,prior,proof,transport,check) {
    if(!id(version)||typeof transport?.source!=='function'||typeof transport?.put!=='function'||typeof check!=='function'||await check()!==true)fail();
    async function exactPut(key,bytes) {
      if(await check()!==true)fail();
      var wire=await U.generationCodec.pack(scope.epoch,'proof',key,bytes), row=await transport.put(key,bytes,check);
      var digest=await hash(bytes), fresh=await transport.source(wire.path);
      if(row?.path!==wire.path||!row.id||!row.rev||fresh?.id!==row.id||fresh.rev!==row.rev||fresh.root!==scope.root||fresh.path!==wire.path)fail();
      var stored=await U.generationCodec.unpack(scope.epoch,wire.path,fresh.bytes);
      if(stored.type!=='proof'||stored.path!==key||stored.digest!==digest||await check()!==true)fail();
      return {id:row.id,rev:row.rev,digest:digest};
    }
    var refs=Array(256).fill(null), result=null;
    if(prior!==null||proof!==null) {
      if(!proof||!validAnchor(prior)||prior.version===version)fail();
      var previous=await open(scope,prior,transport.source,check);
      refs=previous.refs.slice();
      result=await plan(scope,proof,transport.source,check,refs);
      for(var update of result.updates) {
        var k=keyFor(update.part)+'-'+version, written=await exactPut(k,update.bytes);
        refs[parseInt(update.part,16)]=[k,written.id,written.rev,written.digest];
      }
    }
    var next=await directory(scope,version,refs), root=await exactPut(next.key,next.bytes), anchor=Object.freeze(Object.assign({version:version},root));
    var verified=await open(scope,anchor,transport.source,check);
    if(result&&await verified.confirm(Object.assign({},proof,{digest:result.digest}))!==true)fail();
    return Object.freeze({anchor:anchor,prior:prior,subject:result?.subject||null,digest:result?.digest||null});
  }
  U.generationFrontier=Object.freeze({open:open,stage:stage,validAnchor:validAnchor});
})();
;
/* js/generation-catalog-stage.js */
/* Stage copy-on-write changes. Only the exact coordinator transition selects a catalog. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  function hold() {throw Error('The exact OneDrive catalog change was not verified.');}
  function id(s) {return typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);}
  function h(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  async function stage(scope,base,version,edits,check) {
    var od=U.session.get('od'), dbx=U.session.get('dbx'), backed=scope?.backup;
    if(!scope||!scope.account||!scope.root||!id(scope.epoch)||!id(version)||!h(base?.digest)||typeof check!=='function'||
      !Array.isArray(edits)||!edits.length||edits.length>128) hold();
    async function guard(action) {
      if(U.session.changing||U.session.get('od')!==od||od?.auth.identityUnverified?.()||od?.auth.identity()?.id!==scope.account||
         await od.api.reviewRoot()!==scope.root||await check(action)!==true||U.session.changing||U.session.get('od')!==od||od.auth.identity()?.id!==scope.account||
         backed&&(U.session.get('dbx')!==dbx||dbx?.auth.identityUnverified?.()||dbx?.auth.identity()?.id!==backed)) hold();
      return true;
    }
    var epoch=scope.epoch;
    var frontier=await U.generationFrontier.open(scope,base.frontier,function (path) {
      return od.api.readGenerationObject(scope.root,path,65536,true);
    },function () {return guard({stage:'frontier-directory'});});
    async function read(p) {
      await guard({stage:'read',path:p});var row=await od.api.readGenerationObject(scope.root,p);
      if(!row||row.root!==scope.root) hold();return row;
    }
    var current=await U.generationDirectory.inspect(epoch,'live',base.digest,read,base.version), rows=new Map();
    for(var r of current) rows.set(r.path.toLowerCase(),U.generationDirectory.tuple(r));
    var previousRows=new Map(rows), seen=new Set(), births=new Set();
    for(var edit of edits) {
      if(typeof edit?.path!=='string'||!(edit.raw instanceof Uint8Array)) hold();
      var lower=edit.path.toLowerCase(), old=rows.get(lower);
      if(seen.has(lower)||edit.prior!==(old?old[2]:null)||old&&old[0]!==edit.path||
         edit.birth&&(old||births.has(edit.birth)||!id(edit.birth)||!id(scope.device))) hold();
      seen.add(lower);if(edit.birth)births.add(edit.birth);
      await frontier.checkWrite(edit.path);
    }
    var components=[], histories=[];
    for(var change of edits) {
      var key=U.generationCodec.versionedKey(change.path,version);
      var packed=await U.generationCodec.pack(epoch,'versioned-payload',key,change.raw), entry=await U.generationCodec.unpack(epoch,packed.path,packed.bytes);
      var proposed=await od.api.putGenerationStage(scope.root,epoch,'versioned-payload',key,entry.bytes,guard);
      if(!proposed?.rev||proposed.path!==packed.path)hold();
      if(backed) {
        var backup=await dbx.api.putGenerationBackup(backed,epoch,'versioned-payload',key,entry.bytes,guard);
        if(backup?.path!==packed.path||!backup.rev)hold();
      }
      var prior=rows.get(change.path.toLowerCase()), birth=prior&&prior[6];
      if(change.component)components.push({edit:change,saved:proposed,digest:entry.digest});
      else if(change.birth)birth=await U.generationOrigin.stage(scope,change,version,proposed,entry.digest,guard,od.api);
      rows.set(change.path.toLowerCase(),[change.path,packed.path,proposed.rev,entry.bytes.length,entry.digest,version,...(birth?[birth]:[])]);
      if(prior?.[6]||!birth&&!change.component&&/^\/(?:nodes|tagdata)\/[A-Za-z0-9_-]{12}\.json$/.test(change.path))histories.push({path:change.path,saved:proposed});
    }
    function described(path,source) {
      var t=source.get(path.toLowerCase());if(t?.[0]!==path)hold();
      return {path:t[0],target:t[1],rev:t[2],size:t[3],digest:t[4],version:t[5],birth:t[6],history:t[7]};
    }
    function prospective(path) {return described(path,rows);}
    function baseRow(path) {return described(path,previousRows);}
    for(var component of components) {
      var edit=component.edit, claim=edit.component, owner=prospective(claim[1]);
      var birth=await U.generationOrigin.stageComponent(scope,Object.assign({},edit,{role:claim[0],relationship:claim.slice(2).map(prospective)}),
        version,component.saved,component.digest,owner,guard,od.api);
      rows.get(edit.path.toLowerCase()).push(birth);
    }
    for(var entry of histories) {
      var now=prospective(entry.path), prior=previousRows.has(entry.path.toLowerCase())?baseRow(entry.path):null;
      var born=prior?.birth&&!prior.history?(entry.path.startsWith('/nodes/')?await U.generationOrigin.verify(scope,prior,od.api):await U.generationOrigin.verifyComponent(scope,prior,baseRow,od.api)):null;
      var history=await U.generationOrigin.stageHistory(scope,prior,now,entry.saved,born?.first,guard,od.api);
      if(history) {var tuple=rows.get(entry.path.toLowerCase());if(!now.birth)tuple.push(null);tuple.push(history);}
    }
    var directory=await U.generationDirectory.create(epoch,'live',Array.from(rows.values()),version);
    for(var piece of directory.writes) {
      var saved=await od.api.putGenerationStage(scope.root,epoch,'index',piece.key,piece.bytes,guard);
      if(saved?.path!==piece.path||!saved.rev)hold();
    }
    var verified=await U.generationDirectory.inspect(epoch,'live',directory.digest,read,version);
    if(verified.length!==rows.size||!verified.every(function (row) {
      var expected=rows.get(row.path.toLowerCase());
      return expected&&JSON.stringify(expected)===JSON.stringify(U.generationDirectory.tuple(row));
    })) hold();
    await guard({stage:'staged',digest:directory.digest});
    return Object.freeze({prior:base.digest,directory:directory.digest,version:version,authorityChanged:false});
  }
  U.generationCatalogStage=Object.freeze({stage:stage});
})();
;
/* js/generation-retirement-evidence.js */
/* Exact retirement eligibility. It never opens a weekly pass or calls a remove endpoint. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function h(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function stop() {throw Error('The exact source and active-device purge evidence was not verified. The markers were kept.');}
  async function hash(value) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(value)))),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  function uniq(list) {return Array.isArray(list)&&list.length>0&&new Set(list).size===list.length;}
  function contentPath(x) {return typeof x==='string'&&x===x.toLowerCase()&&/^\/(?!cloud files(?:\/|$))/.test(x)&&!/\/\.\.?(?:\/|$)|\/\/|[\u0000-\u001f]/.test(x)&&(/\.json$/.test(x)||/^\/records\/[\w-]+\.webm$/.test(x));}
  async function row(ctx,kind,key,ref,read) {
    var path=await U.generationCodec.address(ctx.epoch,kind,key), record=await read(path);
    if(!ref?.id||!ref?.rev||!h(ref.digest)||record?.path!==path||record.root!==ctx.root||record.id!==ref.id||record.rev!==ref.rev) stop();
    var blob=await U.generationCodec.unpack(ctx.epoch,path,record.bytes);
    if(blob.type!==kind||blob.path!==key||blob.digest!==ref.digest) stop();
    var text=dec.decode(blob.bytes), value=JSON.parse(text);
    if(!value||JSON.stringify(value)!==text) stop();
    return value;
  }
  async function readSubject(ctx,cohort,claim,source,issue) {
    if(!id(ctx?.epoch)||!ctx.account||!ctx.root||!uniq(cohort?.active)||!cohort.active.every(id)||!cohort.rev||
       !Array.isArray(ctx.providers)||!ctx.providers.length||ctx.providers.length>2||
       !ctx.providers.every(function (v) {return Array.isArray(v)&&v.length===3&&['od','dbx'].includes(v[0])&&v[1]&&v[2];})||
       new Set(ctx.providers.map(function (v) {return v[0];})).size!==ctx.providers.length||
       !ctx.providers.some(function (v) {return same(v,['od',ctx.account,ctx.root]);})||!id(claim?.owner)||!h(claim.origin?.digest)||
       !Array.isArray(claim.markers)||!claim.markers.length||claim.markers.length>256||
       typeof source?.coordinator!=='function'||typeof source.proof!=='function'||typeof source.marker!=='function'||typeof source.inventory!=='function') stop();
    async function relevant() {
      var live=await source.coordinator();
      if(live?.rev!==cohort.rev||!same(live.state?.active,cohort.active)||live.state?.retirement!==null||live.state.purge||!Array.isArray(live.state?.tickets)||live.state.tickets.length||issue&&live.state.weekly?.pending) stop();
    }
    await relevant();
    var scope=[ctx.account,ctx.root,ctx.epoch], origin=await row(ctx,'proof','origin-'+claim.origin.digest,claim.origin,source.proof);
    if(![2,3].includes(origin.v)||!same(origin.scope,scope)||origin.owner!==claim.owner||origin.lineage!==(origin.v===2?'born-in-generation':'born-in-generation-compound')||
       !uniq(origin.components)||!origin.components.every(contentPath)||!same(origin.components,origin.components.slice().sort())||
       !uniq(origin.keys)||!origin.keys.every(function (k) {return /^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(k);})||
       !same(origin.providers,ctx.providers)||claim.markers.length!==origin.keys.length*ctx.providers.length) stop();
    var exact=[], seen=new Set();
    for(var m of claim.markers) {
      var part=m.provider+'\n'+m.key;
      if(seen.has(part)||!origin.keys.includes(m.key)||m.epoch!==ctx.epoch||m.owner!==origin.owner||m.origin!==claim.origin.digest||
         !ctx.providers.some(function (x) {return same(x,[m.provider,m.account,m.root]);})) stop();
      seen.add(part);
      await U.generationMarker.verify(m,await source.marker(m));
      exact.push([m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest]);
    }
    exact.sort(function (a,b) {var aa=a[0]+a[3],bb=b[0]+b[3];return aa<bb?-1:aa>bb?1:0;});
    var subject=await hash([scope,claim.origin.digest,exact]);
    var facts={subject:subject,origin:claim.origin.digest,record:origin,rev:cohort.rev,cohort:Object.freeze(cohort.active.slice()),components:Object.freeze(origin.components.slice()),
      copies:Object.freeze(exact.map(Object.freeze))};
    var all=await source.inventory(origin.components,facts);
    if(origin.v===3&&!all?.terminal?.binding)stop();
    // All prior stores, not just the active directory, must be independently enumerated before reporting this inventory.
    if(!all||!same(all.providers,ctx.providers)||!same(all.components,origin.components)||!same(all.scope,scope)||
      !h(all.lineageDigest)||all.lineageDigest!==origin.lineageDigest||!Array.isArray(all.remaining)||all.remaining.length) stop();
    await relevant();
    return Object.freeze(Object.assign(facts,all.terminal?{terminal:all.terminal}:{}));
  }
  async function verify(ctx,cohort,claim,source) {
    if(!Array.isArray(claim?.receipts)||claim.receipts.length!==cohort?.active?.length)stop();
    var checked=await readSubject(ctx,cohort,claim,source), scope=[ctx.account,ctx.root,ctx.epoch], verified=[], devices=new Set();
    for(var ref of claim.receipts) {
      if(!checked.cohort.includes(ref.device)||devices.has(ref.device)) stop();devices.add(ref.device);
      var d=await row(ctx,'proof','applied-'+ref.device+'-'+checked.subject,ref,source.proof);
      if(d.v!==2||!same(d.scope,scope)||d.subject!==checked.subject||d.device!==ref.device||d.origin!==checked.origin||
          !['applied','verified-absent'].includes(d.outcome)||!same(d.components,checked.components)) stop();
      verified.push(Object.freeze([d.device,ref.digest,d.outcome]));
    }
    var final=await source.coordinator();
    if(final?.rev!==checked.rev||final.state?.tickets?.length||final.state?.retirement!==null||final.state.purge||!same(final.state?.active,checked.cohort))stop();
    return Object.freeze({subject:checked.subject,origin:checked.origin,rev:checked.rev,cohort:checked.cohort,components:checked.components,
      receipts:Object.freeze(verified),copies:checked.copies,...(checked.terminal?{terminal:checked.terminal}:{})});
  }
  U.generationRetirementEvidence=Object.freeze({verify:verify,readSubject:readSubject});
})();
;
/* js/generation-retirement-journal.js */
/* Strict local crash record for one subject in the pinned weekly inventory. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, key='generation.retirement.pending', encode=new TextEncoder();
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function hash(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function hold() {throw Error('The exact generation retirement is still held. No additional marker may be removed.');}
  async function digest(value) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(JSON.stringify(value)))),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function open(scope,workspace,coordinator,current) {
    var store=workspace?.store, binding=[scope?.account,scope?.root,scope?.epoch,scope?.coordinator,scope?.device];
    if(!binding[0]||!binding[1]||!id(binding[2])||!binding[3]||!id(binding[4])||typeof current!=='function'||
       typeof store?.changeGenerationDispatch!=='function'||typeof coordinator?.read!=='function')hold();
    function local() {return current()===true&&store.workspaceCurrent();}
    function plan(p) {
      if(!hash(p?.subject)||!hash(p.origin)||!p.rev||!id(p.claim)||!hash(p.inventory)||!Array.isArray(p.cohort)||!p.cohort.includes(scope.device)||!p.cohort.every(id)||
         new Set(p.cohort).size!==p.cohort.length||!Array.isArray(p.components)||!p.components.length||
         !Array.isArray(p.copies)||!p.copies.length||p.copies.length>256||!Array.isArray(p.receipts)||p.receipts.length!==p.cohort.length)hold();
      var seen=new Set();
      for(var c of p.copies) {
        if(!Array.isArray(c)||c.length!==8||!c.every(function (x) {return typeof x==='string'&&!!x;})||
           !['od','dbx'].includes(c[0])||c[0]==='od'&&(c[1]!==scope.account||c[2]!==scope.root)||!hash(c[7])||
           !/^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(c[3])||!c[4].startsWith('/ultima-g2-'+scope.epoch+'-')||!/\.u2data$/.test(c[4])||seen.has(c[0]+':'+c[3]))hold();
        seen.add(c[0]+':'+c[3]);
      }
      return JSON.parse(JSON.stringify([p.subject,p.origin,p.rev,p.cohort,p.components,p.receipts,p.copies,p.claim,p.inventory]));
    }
    async function load() {
      if(!local())hold();var s=await store.getMeta(key);
      if(s==null)return null;
      if(s.v!==1||!same(s.scope,binding)||!Array.isArray(s.plan)||s.plan.length!==9||s.digest!==await digest([binding,s.plan])||
         !Number.isSafeInteger(s.done)||s.done<0||s.done>s.plan[6].length||s.inFlight!==null&&(s.inFlight!==s.done||s.done===s.plan[6].length)||
         s.frontier!==null&&!hash(s.frontier)||s.frontier===null&&(s.done!==0||s.inFlight!==null)||!local())hold();
      return s;
    }
    async function pinned(s,readFrontier,beforeFence) {
      var row=await coordinator.read(), r=row?.state?.retirement, w=row?.state?.weekly?.pending;
      if(w?.id!==s.plan[7]||w.device!==scope.device||w.inventory!==s.plan[8]||!same(row.state.active,s.plan[3])||
         !Array.isArray(row.state.tickets)||row.state.tickets.length||!local())hold();
      if(beforeFence ? r!==null||row.rev!==s.plan[2] :
        !r||r.device!==scope.device||r.subject!==s.plan[0]||r.claim!==s.plan[7]||r.journal!==s.digest||!same(r.cohort,s.plan[3])||s.frontier!==null&&r.frontierDigest!==s.frontier)hold();
      if(readFrontier&&(typeof readFrontier!=='function'||await readFrontier(s.plan[0],s.plan[4],s.frontier)!==true||!local()))hold();
    }
    async function save(before,after) {
      if(!local()||!same(await store.changeGenerationDispatch(key,before,after,local),after)||!local())hold();
    }
    return Object.freeze({
      pending:load,
      stage:async function (proof) {
        var p=plan(proof), prior=await load(), tag=await digest([binding,p]);
        if(prior!==null)hold();
        var s={v:1,scope:binding,plan:p,digest:tag,frontier:null,done:0,inFlight:null};
        await pinned(s,null,true);await save(null,s);return s;
      },
      confirmFrontier:async function (digestValue,readFrontier) {
        var s=await load();if(!s||s.frontier!==null||!hash(digestValue)||typeof readFrontier!=='function')hold();
        var next=Object.assign({},s,{frontier:digestValue});
        await pinned(next,readFrontier);await save(s,next);return next;
      },
      prepareRemoval:async function (copy,readFrontier) {
        var s=await load();
        if(!s?.frontier||s.inFlight!==null||!same(copy,s.plan[6][s.done])||typeof readFrontier!=='function')hold();
        await pinned(s,readFrontier);
        var next=Object.assign({},s,{inFlight:s.done});await save(s,next);
        // A reload has no delete callback. It may only independently confirm the exact pending outcome.
        var issued=false;
        return async function (item,stage) {
          if(!item||item.epoch!==scope.epoch||item.origin!==s.plan[1]||!same(copy,[item.provider,item.account,item.root,item.key,item.path,item.id,item.rev,item.digest])||
             !['before','delete','readback'].includes(stage)||!same(await load(),next))hold();
          await pinned(next,readFrontier);
          if(!same(await load(),next))hold();
          if(stage==='delete') {if(issued)hold();issued=true;}
          return true;
        };
      },
      confirmAbsence:async function (copy,readFrontier,readAbsence) {
        var s=await load();
        if(!s?.frontier||s.inFlight===null||!same(copy,s.plan[6][s.inFlight])||typeof readFrontier!=='function'||typeof readAbsence!=='function')hold();
        await pinned(s,readFrontier);
        var found=await readAbsence(copy);
        if(!same(found?.copy,copy)||found.immutableIdAbsent!==true||found.pathAbsent!==true)hold();
        await pinned(s,readFrontier);
        var next=Object.assign({},s,{done:s.done+1,inFlight:null});await save(s,next);return next;
      },
      settled:async function (readFrontier) {
        var s=await load();
        if(!s?.frontier||s.inFlight!==null||s.done!==s.plan[6].length||typeof readFrontier!=='function')hold();
        await pinned(s,readFrontier);
        return Object.freeze({subject:s.plan[0],claim:s.plan[7],journal:s.digest,frontierDigest:s.frontier,permanentFrontier:true,allCopiesIndependentlyConfirmed:true,durableJournal:true});
      },
      acknowledgeCancelled:async function (claim) {
        var s=await load(), row=await coordinator.read();
        if(row.state.weekly?.cancelled!==claim||row.state.weekly?.pending?.id===claim||row.state.retirement?.claim===claim)hold();
        if(!s)return true;
        if(s.plan[7]!==claim||s.frontier!==null||s.done!==0||s.inFlight!==null)hold();
        await save(s,null);return true;
      },
      acknowledgeSharedClosed:async function (recovered) {
        var s=await load(), row=await coordinator.read();
        if(!s)return false;
        if(recovered ? row.state.weekly?.recovered?.id!==s.plan[7]&&row.state.weekly?.refused?.claim!==s.plan[7] :
          row.state.retirement!==null||!same(row.state.lastRetired,{claim:s.plan[7],subject:s.plan[0],journal:s.digest})||
          !row.state.weekly?.recent?.shared||row.state.weekly.recent.done!==s.plan[6].length)hold();
        await save(s,null);return true;
      },
      acknowledgeClosed:async function () {
        var s=await load(), row=await coordinator.read();
        if(!s?.frontier||s.inFlight!==null||s.done!==s.plan[6].length||row?.state?.retirement!==null||
          !same(row.state.lastRetired,{claim:s.plan[7],subject:s.plan[0],journal:s.digest}))hold();
        await save(s,null);return true;
      }
    });
  }
  U.generationRetirementJournal=Object.freeze({open:open});
})();
;
/* js/generation-runtime.js */
/* Device/runtime binding for the verified generation. Membership changes use the guarded coordinator. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, decoder=new TextDecoder('utf-8',{fatal:true}), encoder=new TextEncoder(), prefix='ultima.generation-seen.', mounted=null;
  function fail(message) {throw hold(message||'The verified OneDrive generation is not ready. Uploads are paused.');}
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function identity(od) {
    return !U.session.changing&&U.session.get('od')===od&&od?.id==='od'&&od.auth.signedIn()&&!od.auth.identityUnverified?.()&&od.auth.identity()?.id||'';
  }
  function historyKey(account) {return prefix+encodeURIComponent(account);}
  function observe(pointer,account) {
    var key=historyKey(account), seen=localStorage.getItem(key);
    if(pointer.state==='not-established') {
      if(pointer.account!==account||!pointer.root||seen!==null) fail('The previously verified OneDrive generation cannot be reached. Uploads are paused.');
      return false;
    }
    var r=pointer.record;
    if(pointer.state!=='generation'||!pointer.id||!pointer.revision||r?.account!==account||!r.root||!id(r.epoch)||!r.coordinator||!r.cutover) fail();
    var exact=JSON.stringify([r.root,r.epoch,r.coordinator,r.commit,pointer.id,pointer.revision]);
    if(seen!==null&&seen!==exact) fail('The verified OneDrive generation changed. Uploads are paused.');
    if(seen===null) {
      localStorage.setItem(key,exact);
      if(localStorage.getItem(key)!==exact) fail();
    }
    return true;
  }
  function hold(text) {return U.remoteTransport.fail('device-hold',text);}
  function selected() {return localStorage.getItem(U.workspaceChoice)!==null;}
  function enabled() {return U.generationActivation?.enabled===true;}
  function usesGeneration() {return enabled()||selected();}
  async function route() {
    if(!enabled())fail();
    var od=U.session.get('od'), account=identity(od);
    if(!account) {
      var who=od?.auth?.identity?.();
      if(od?.auth?.signedIn?.()&&!od.auth.identityUnverified?.()&&typeof who?.email==='string'&&who.email)
        throw hold('Sign in to OneDrive again to finish setting up this device. Unsynced changes stay on this device until you do.');
      throw hold('Verify the OneDrive account before opening a cloud workspace.');
    }
    try {
      var pointer=await U.generationAuthority.inspect();
      if(identity(od)!==account) fail();
      return {state:observe(pointer,account)?'generation':'legacy',account:account,od:od,pointer:pointer};
    } catch(e) {
      if(e?.kind==='auth'||e?.kind==='device-hold') throw e;
      throw hold('The OneDrive workspace could not be verified. Cloud changes were held.');
    }
  }
  async function requireLegacy(root) {
    if(!usesGeneration())return true;
    if(!enabled())fail();
    var binding=await route();
    if(binding.state!=='legacy') throw hold('This is an old untrusted version of the workspace. Cloud changes are paused.');
    if(root&&binding.pointer.root!==root) throw hold('The OneDrive folder changed. Cloud changes were held.');
    return true;
  }
  async function bind() {
    var binding=await route(), od=binding.od, account=binding.account, pointer=binding.pointer;
    if(binding.state==='legacy') return Object.freeze({state:'legacy',account:account,root:pointer.root});
    var r=pointer.record, seen=localStorage.getItem(historyKey(account)), choice=localStorage.getItem(U.workspaceChoice);
    var parts=[account,r.root,r.epoch,pointer.id,pointer.revision], slot=null;
    if(choice!==null) {
      var parsed;
      try{parsed=JSON.parse(choice);}catch(e){fail();}
      if(!Array.isArray(parsed)||![5,6].includes(parsed.length)||!same(parsed.slice(0,5),parts)||parsed.length===6&&!id(parsed[5])||JSON.stringify(parsed)!==choice)fail();
      slot=parsed[5]||null;
    }
    function current() {
      try{return identity(od)===account&&localStorage.getItem(historyKey(account))===seen&&localStorage.getItem(U.workspaceChoice)===choice;}catch(e){return false;}
    }
    async function stillReviewed() {
      if(!current()) fail();
      var now=await U.generationAuthority.inspect();
      if(!current()||now.state!=='generation'||now.id!==pointer.id||now.revision!==pointer.revision||!same(now.record,r)) fail();
      return true;
    }
    var workspace=await U.openGenerationWorkspace({epoch:r.epoch,account:account,root:r.root,pointerRevision:pointer.revision,slot:slot,current:current});
    await stillReviewed();
    return {scope:r,od:od,pointer:pointer,workspace:workspace,stillReviewed:stillReviewed,current:current,selection:choice||JSON.stringify(parts),slot:slot};
  }
  function cardRecord(r,device) {return {v:2,account:r.account,root:r.root,epoch:r.epoch,device:device,state:'active'};}
  async function card(c,device) {
    var r=c.scope, key='device-'+device,path=await U.generationCodec.address(r.epoch,'card',key);
    var exact=await c.od.api.readGenerationObject(r.root,path,5120,true);
    if(!exact||exact.root!==r.root||exact.path!==path||!exact.rev||!exact.id) fail('This device is not registered in the verified OneDrive generation.');
    var body=await U.generationCodec.unpack(r.epoch,path,exact.bytes), expected=cardRecord(r,device);
    if(body.type!=='card'||body.path!==key||decoder.decode(body.bytes)!==JSON.stringify(expected)) fail('The device record could not be verified.');
    return Object.freeze({id:exact.id,rev:exact.rev,digest:body.digest,record:Object.freeze(expected)});
  }
  async function coordinated(c) {
    return U.generationCoordinator.open(c.scope,c.stillReviewed,await U.generationTransition.open(c.scope,c.workspace));
  }
  async function rejoin(review,plan,check) {
    if(!enabled())fail();
    var c=await bind(), r=c.scope;
    if(c.state==='legacy'||!same(review?.source,r)||review.pointerId!==c.pointer.id||review.revision!==c.pointer.revision||
       !plan||!Array.isArray(plan.restore)||typeof check!=='function')fail();
    var coordinator=await coordinated(c), key=c.workspace.names.device, store=c.workspace.store;
    var device=localStorage.getItem(key);
    if(!device) {device=crypto.randomUUID().replace(/-/g,'');localStorage.setItem(key,device);}
    if(!id(device))fail();
    async function stable() {
      if(localStorage.getItem(key)!==device||!store.workspaceCurrent()||!await c.stillReviewed()||await check()!==true)fail();
      var row=await coordinator.read(), state=row.state;
      if(state.active.includes(device)||state.retirement||state.purge||state.weekly?.pending||state.tickets.length||
         row.rev!==review.coordinator.rev||state.liveDigest!==review.coordinator.digest)fail('OneDrive changed during Rejoin. No note was uploaded.');
      return row;
    }
    await stable();
    var installed=await U.generationCloud.install(review,async function () {await stable();return true;},Object.assign({device:device},plan));
    async function pinned() {
      await stable();
      if(!same(await store.getMeta('generation.cloud-first'),installed.installed))fail();
      return true;
    }
    var saved=await c.od.api.putGenerationStage(r.root,r.epoch,'card','device-'+device,encoder.encode(JSON.stringify(cardRecord(r,device))),pinned);
    var checked=await card(c,device), baseline=await stable();
    await pinned();
    if(saved.id!==checked.id||saved.rev!==checked.rev)fail();
    await coordinator.admit(device,{epoch:r.epoch,revision:baseline.rev,directory:baseline.state.liveDigest,frontier:baseline.state.frontier,
      exactCloudFirstInstalled:true,authoritativeCardVerified:true,noLegacyAutoImport:true});
    var ready=await open();
    if(ready.state!=='ready'||ready.device!==device)fail();
    return {selection:ready.selection,uploads:false};
  }
  async function open() {
    if(!enabled()) {if(selected())fail();return Object.freeze({state:'legacy'});}
    var c=await bind();
    if(c.state==='legacy') return c;
    var r=c.scope, store=c.workspace.store;
    var installed=await store.getMeta('generation.cloud-first'), device=localStorage.getItem(c.workspace.names.device);
    var base={state:'untrusted',scope:r,cloudFirstReady:false,uploads:false};
    if(!installed||installed.v!==1||!same([installed.account,installed.root,installed.epoch,installed.pointerId,installed.pointer,installed.uploads,installed.rejoin?.device],
      [r.account,r.root,r.epoch,c.pointer.id,c.pointer.revision,false,device])||!id(device)) return Object.freeze(base);
    var coordinator=await coordinated(c);
    async function exactPaused() {
      if(localStorage.getItem(U.workspaceChoice)!==c.selection||localStorage.getItem(c.workspace.names.device)!==device||!store.workspaceCurrent())fail();
      var first=await coordinator.read(), witness=await card(c,device), last=await coordinator.read();
      if(first.state.active.includes(device)||!same(first,last)||localStorage.getItem(c.workspace.names.device)!==device||!await c.stillReviewed())fail();
      return {row:last,card:witness};
    }
    async function requireAdmission() {
      var first=await coordinator.read();
      if(!first.state.active.includes(device)||localStorage.getItem(c.workspace.names.device)!==device) fail();
      var active=await card(c,device), last=await coordinator.read();
      if(last.rev!==first.rev||!await c.stillReviewed()||!store.workspaceCurrent()) fail();
      return active;
    }
    var registration;
    try {registration=await requireAdmission();} catch(e) {
      if(!c.current()) throw e;
      try {
        var paused=await exactPaused();
        return Object.freeze(Object.assign({},base,{state:'paused',cloudFirstReady:true,selection:c.selection,device:device,registration:paused.card,
          current:c.current,workspace:c.workspace,coordinator:coordinator,exactPaused:exactPaused,stillReviewed:c.stillReviewed}));
      } catch(ignored) {return Object.freeze(Object.assign({},base,{cloudFirstReady:true}));}
    }
    var ready={state:'ready',scope:r,od:c.od,workspace:c.workspace,device:device,registration:registration,coordinator:coordinator,requireAdmission:requireAdmission,
      selection:c.selection,
      current:c.current,stillReviewed:c.stillReviewed,uploads:false};
    return Object.freeze(Object.assign({},ready,{catalog:U.generationDispatch.open(ready)}));
  }
  async function deactivate(review) {
    if(!U.generationActivation?.enabled||!id(review?.id)||!review.card||!review.rev||U.record?.isBusy())fail('The selected device was not verified.');
    var r=await open();if(!U.generationRuntime.mounted(r))fail();
    var c=r.coordinator, store=r.workspace.store;
    if(await store.getMeta('generation.coordinator.pending')||await store.getMeta('generation.purge.pending')||await store.getMeta('generation.catalog.pending'))
      fail('This device has a pending OneDrive change. Check it before deactivating a device.');
    var prior=await c.read(), target=await card(r,review.id), actor=await r.requireAdmission();
    if(!same(actor,r.registration)||target.id!==review.card||target.rev!==review.rev||!prior.state.active.includes(review.id)||prior.state.tickets.length||
      !(await r.stillReviewed())||!U.generationRuntime.mounted(r))fail('The selected device or OneDrive changed. No device was deactivated.');
    var updated=await c.deactivate(r.device,review.id,{rev:prior.rev,actor:actor,target:target,cloudFirstOnReturn:true});
    var current=await c.read();
    if(!same(current,updated)||current.state.active.includes(review.id)||!same(await card(r,review.id),target)||!r.current())
      fail('Could not confirm deactivation. Local files and the card were kept.');
    return {id:review.id,self:review.id===r.device};
  }
  async function activeCards() {
    var r=await open();
    if(r.state!=='ready'||!mounted||r.selection!==mounted||!U.store.workspaceCurrent())return null;
    var row=await r.coordinator.read(), out=[], width=new Set(row.state.active.map(function (key) {return key.slice(-8);})).size===row.state.active.length?8:32;
    for(var device of row.state.active) {
      var info=await card(r,device), own=device===r.device;
      out.push({id:device,label:own?'Device':'Device '+device.slice(-width),lastOk:null,joined:null,card:info.id,rev:info.rev,thisDevice:own,generation:true});
    }
    if((await r.coordinator.read()).rev!==row.rev||!await r.stillReviewed())fail();
    return out.sort(function (a,b) {return Number(b.thisDevice)-Number(a.thisDevice)||a.id.localeCompare(b.id);});
  }
  var returnKey='generation.rejoin.pending';
  function token() {return crypto.randomUUID().replace(/-/g,'');}
  async function previousWorkspace(recover) {
    var r=await open();if(r.state!=='paused')fail('The previous device copy could not be verified. Nothing was moved.');
    var store=r.workspace.store;
    if(recover&&await store.getMeta('generation.coordinator.pending')) {
      await r.coordinator.recover();await r.exactPaused();
    }
    if(await store.getMeta('generation.coordinator.pending')||await store.getMeta('generation.catalog.pending')||
      await store.getMeta('generation.purge.pending')||await store.getMeta('generation.weekly.pending')||await store.getMeta('generation.retirement.pending'))
      fail('The previous device has an unresolved OneDrive operation. Its files were kept.');
    return r;
  }
  async function pausedSource(recover) {
    var r=await previousWorkspace(recover), before=await r.exactPaused(), snapshot=await r.workspace.store.cloudStartSnapshot(), after=await r.exactPaused();
    if(!same(before,after)||!r.current())fail('The previous device copy changed. Nothing was moved.');
    return Object.freeze({scope:r.scope,selection:r.selection,device:r.device,registration:r.registration,coordinator:after.row,snapshot:snapshot});
  }
  function selectionFor(r,slot) {return JSON.stringify(JSON.parse(r.selection).slice(0,5).concat([slot]));}
  async function startReturn(source,review,restore,verify) {
    if(!U.generationActivation?.enabled||!Array.isArray(restore)||typeof verify!=='function'||await verify()!==true)fail();
    var r=await previousWorkspace(false), store=r.workspace.store, current=await pausedSource(false);
    if(await store.getMeta(returnKey)||!same(source,current)||!same(review?.source,r.scope)||review.coordinator?.rev!==current.coordinator.rev||!r.current())
      fail('The previous device or reviewed OneDrive copy changed. Nothing was moved.');
    var slot=token(), device=token(), operation=token(), archive=token(), snapshot=await U.generationPurgePlan.digest(current.snapshot);
    var intent={v:1,source:r.selection,former:r.device,slot:slot,device:device,operation:operation,archive:archive,
      snapshot:snapshot,review:review,restore:restore,phase:'reviewed'};
    function guard() {if(!r.current()||!store.workspaceCurrent()||U.record?.isBusy())fail('This device changed. Its original files were kept.');return true;}
    guard();store.rotateWorkspace(); // Old tabs cannot keep saving once this exact return is approved.
    if(await U.generationPurgePlan.digest(await store.cloudStartSnapshot())!==snapshot)fail('The previous device changed. Rejoin was held.');
    await store.prepareCloudFirst({id:slot,owner:r.scope.account},current.snapshot,{id:archive,at:Date.now()},guard,slot);
    if(await verify()!==true||await U.generationPurgePlan.digest(await store.cloudStartSnapshot())!==snapshot)fail();
    guard();await store.changeGenerationDispatch(returnKey,null,intent,guard);
    return finishReturn();
  }
  async function returnPending() {
    var r=await previousWorkspace(false);
    return !!await r.workspace.store.getMeta(returnKey);
  }
  async function finishReturn() {
    if(!U.generationActivation?.enabled)fail();
    var r=await previousWorkspace(true), s=r.scope, store=r.workspace.store, p=await store.getMeta(returnKey);
    if(p?.v!==1||p.source!==r.selection||p.former!==r.device||!id(p.slot)||!id(p.device)||!id(p.operation)||!id(p.archive)||p.device===p.former||
      !same(p.review?.source,s)||p.review.pointerId!==JSON.parse(r.selection)[3]||p.review.revision!==JSON.parse(r.selection)[4]||
      !['reviewed','installed','admitting','admitted'].includes(p.phase)||!Array.isArray(p.restore)||!/^[a-f0-9]{64}$/.test(p.snapshot||''))fail('The pending Rejoin was not verified.');
    var slot=p.slot, next=selectionFor(r,slot), index=p.review.coordinator;
    function guard() {return r.current()&&store.workspaceCurrent()&&!U.record?.isBusy();}
    function requireGuard() {if(!guard())fail('This device changed. Its original files were kept.');return true;}
    async function pin(phase,extra) {
      var q=Object.assign({},p,extra||{},{phase:phase});await store.changeGenerationDispatch(returnKey,p,q,guard);p=q;
    }
    async function intact() {
      var paused=await r.exactPaused(), work=await store.cloudStartSnapshot();
      var archive=await store.localArchive(p.archive);
      // Compare exact original file, recording and metadata entries, not only a summary/listing.
      var wanted=work.files.map(function (x) {return ['file',x];}).concat(work.queue.map(function (x) {return ['audio',x];}),work.meta.map(function (x) {return ['meta',x];}));
      var actual=archive.filter(function (x) {return x.kind!=='summary';}).map(function (x) {return [x.kind,x.value];});
      if(await U.generationPurgePlan.digest(work)!==p.snapshot||!same(wanted.map(function (x) {return JSON.stringify(x);}).sort(),actual.map(function (x) {return JSON.stringify(x);}).sort())||
        archive.filter(function (x) {return x.kind==='summary'&&x.value.id===p.archive&&x.value.counts.files===work.files.length&&x.value.counts.queue===work.queue.length;}).length!==1||
        !same(await store.getMeta(returnKey),p)||!guard())fail('The original device snapshot or its archive changed. Rejoin was held.');
      return paused.row;
    }
    await intact();
    var dest=await U.openGenerationWorkspace({epoch:s.epoch,account:s.account,root:s.root,pointerRevision:p.review.revision,slot:slot,current:guard});
    var c={scope:s,od:U.session.get('od'),workspace:dest,stillReviewed:r.stillReviewed};
    var coordinator=await coordinated(c), options={device:p.device,archive:p.archive,restore:p.restore};
    async function original() {
      var row=await intact();
      if(row.rev!==index.rev||row.state.liveDigest!==index.digest||(row.state.liveVersion||null)!==(index.version||null)||row.state.tickets.length||
         row.state.active.includes(p.device)||row.state.purge||row.state.retirement||row.state.weekly?.pending)fail('The reviewed OneDrive copy changed. Rejoin did not send note data.');
      return row;
    }
    if(p.phase==='reviewed') {
      await original();
      var installed=await U.generationCloud.install(p.review,async function () {await original();return true;},options,{slot:slot,current:guard});
      if(!same(installed.names,dest.names)||!same(await dest.store.getMeta('generation.cloud-first'),installed.installed))fail();
      await pin('installed',{installed:installed.installed,download:await U.generationPurgePlan.digest(await dest.store.cloudStartSnapshot())});
    }
    async function installedExact() {
      if(!same(await dest.store.getMeta('generation.cloud-first'),p.installed)||!same(p.installed?.rejoin,options)||!p.installed?.inventory||!guard())fail('The downloaded returning workspace changed.');
      var fresh=await dest.store.cloudStartSnapshot();
      if(await U.generationPurgePlan.digest(fresh)!==p.download||fresh.queue.length||!same(fresh.files.map(function (row) {return [row.path,row.revs?.od];}),p.installed.inventory)||fresh.files.some(function (row) {return row.deleted||row.dirty;}))fail('The installed device contents changed.');
      return true;
    }
    await installedExact();
    var localDevice=localStorage.getItem(dest.names.device);
    if(localDevice===null) {requireGuard();localStorage.setItem(dest.names.device,p.device);}
    if(localStorage.getItem(dest.names.device)!==p.device||!guard())fail();
    if(p.phase==='installed') {
      var saved=await c.od.api.putGenerationStage(s.root,s.epoch,'card','device-'+p.device,encoder.encode(JSON.stringify(cardRecord(s,p.device))),async function () {
        await original();return installedExact();
      });
      var witness=await card(c,p.device);
      if(saved.id!==witness.id||saved.rev!==witness.rev)fail();
      await pin('admitting',{card:witness});
    }
    if(await dest.store.getMeta('generation.coordinator.pending'))await coordinator.recover();
    if(p.phase==='admitting') {
      var now=await coordinator.read();
      if(!now.state.active.includes(p.device)) {
        var baseline=await original();await installedExact();
        if(!same(await card(c,p.device),p.card))fail();
        now=await coordinator.admit(p.device,{epoch:s.epoch,revision:baseline.rev,directory:baseline.state.liveDigest,frontier:baseline.state.frontier,
          exactCloudFirstInstalled:true,authoritativeCardVerified:true,noLegacyAutoImport:true,operation:p.operation});
      }
      if(now.state.operation!==p.operation||!now.state.active.includes(p.device)||now.state.active.includes(p.former)||!same(await card(c,p.device),p.card))
        fail('The exact returning membership could not be confirmed. Nothing was resent.');
      await pin('admitted',{admission:now.rev});
    }
    var final=await coordinator.read();
    if(!final.state.active.includes(p.device)||final.state.active.includes(p.former)||!same(await card(c,p.device),p.card))fail('The returning device is not active.');
    await intact();await installedExact();
    if(!same(await coordinator.read(),final))fail();
    requireGuard();localStorage.setItem(U.workspaceChoice,next);
    if(localStorage.getItem(U.workspaceChoice)!==next)fail('The verified workspace was not opened.');
    return {reload:true};
  }
  async function archives(id) {
    var c=await bind();
    if(c.state==='legacy'||!c.current())fail();
    var rows=await (id?c.workspace.store.localArchive(id):c.workspace.store.localArchives());
    if(!c.current())fail();return rows;
  }
  async function attach() {
    var selection=localStorage.getItem(U.workspaceChoice);
    if(selection===null)return false;
    var r=await open();
    if(r.state==='paused'&&r.selection===selection)return 'paused';
    if(r.state!=='ready'||r.selection!==selection)fail('This OneDrive workspace could not be reopened. No local data was moved.');
    U.attachGenerationWorkspace(r.workspace.store,selection);
    mounted=r.selection;
    return true;
  }
  U.generationRuntime=Object.freeze({open:open,attach:attach,rejoin:rejoin,deactivate:deactivate,pausedSource:pausedSource,startReturn:startReturn,finishReturn:finishReturn,returnPending:returnPending,archives:archives,activeCards:activeCards,requireLegacy:requireLegacy,selected:selected,usesGeneration:usesGeneration,
    mounted:function (r) {return !!mounted&&r?.selection===mounted&&localStorage.getItem(U.workspaceChoice)===mounted&&U.store.workspaceCurrent()&&r.workspace.store.workspaceCurrent();},hasAuthority:async function () {return enabled()&&(await route()).state==='generation';}});
})();
;
/* js/generation-dispatch.js */
/* A versioned catalog write is exposed only for its exact, durable intent. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, key='generation.catalog.pending', enc=new TextEncoder();
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function hold() {throw Error('The exact OneDrive catalog write is held. No request was retried.');}
  function hash(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  async function digest(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function baseline(s) {return {digest:s.liveDigest,version:s.liveVersion||null,frontier:s.frontier};}
  function open(runtime) {
    var scope=runtime.scope, device=runtime.device, store=runtime.workspace.store, c=runtime.coordinator;
    var binding=[scope.account,scope.root,scope.epoch,scope.coordinator,device], backups=scope.cutover.backupAccounts;
    if(runtime.state!=='ready'||!Array.isArray(backups)||backups.length>1)hold();
    function local() {return runtime.current()&&store.workspaceCurrent();}
    async function requireLocal() {if(!local()||await runtime.stillReviewed()!==true||!local())hold();}
    async function write(old,next) {
      await requireLocal();
      if(!same(await store.changeGenerationDispatch(key,old,next,local),next))hold();
    }
    async function tag(plan) {return digest(enc.encode(JSON.stringify(plan)));}
    function ticket(row,t) {return row.state.tickets.find(function (r) {return r.id===t.id&&r.device===t.device&&r.dispatch===t.dispatch;});}
    async function persist(edits,check,commit) {
      if(!Array.isArray(edits)||!edits.length||edits.length>128||typeof check!=='function')hold();
      await requireLocal();await runtime.requireAdmission();
      if(await store.getMeta(key))hold();
      var base=baseline((await c.read()).state), id=crypto.randomUUID().replace(/-/g,''), copies=[], specifications=[], seen=new Set();
      if(!U.generationFrontier.validAnchor(base.frontier)||commit&&(!same(commit.base,base)||!hash(commit.snapshot)||typeof commit.finish!=='function'))hold();
      for(var e of edits) {
        if(typeof e?.path!=='string'||!(e.raw instanceof Uint8Array)||e.prior!==null&&(typeof e.prior!=='string'||!e.prior)||seen.has(e.path.toLowerCase()))hold();
        seen.add(e.path.toLowerCase());
        if(e.birth!==undefined&&(e.prior!==null||!commit||!(/^[a-f0-9]{32}$/).test(e.birth)))hold();
        var relation=e.component;
        if(relation&&(!e.birth||!Array.isArray(relation)||relation.length!==(relation[0]==='field-media'?4:2)||
          !U.generationOrigin.owns(e.path,relation[0],relation[1])||relation.slice(2).some(function (p) {return typeof p!=='string';})))hold();
        var copy={path:e.path,prior:e.prior,raw:new Uint8Array(e.raw),...(e.birth?{birth:e.birth}:{}),...(relation?{component:relation.slice()}:{})};
        var target=await U.generationCodec.address(scope.epoch,'versioned-payload',U.generationCodec.versionedKey(copy.path,id));
        specifications.push([copy.path,copy.prior,target,copy.raw.length,await digest(copy.raw),...(copy.birth?[copy.birth]:[]),...(relation?[copy.component]:[])]);copies.push(copy);
      }
      var plan={scope:binding,base:base,backup:backups[0]||null,version:id,edits:specifications,...(commit?{snapshot:commit.snapshot}:{})};
      var t={id:id,device:device,dispatch:await tag(plan)}, state=null;
      async function pin(phase,selected) {
        var next={plan:plan,ticket:t,phase:phase,directory:selected||null};await write(state,next);state=next;
      }
      async function reviewed(details) {
        await requireLocal();if(await check({dispatch:t.dispatch,details:details})!==true||!local())hold();
      }
      await reviewed({stage:'intent'});await pin('intent');
      await c.reserve(t);await pin('reserved');
      var reserved=await c.read();
      if(ticket(reserved,t)?.status!=='reserved'||!same(baseline(reserved.state),base))hold();
      await reviewed({stage:'expose'});await c.expose(t,{dispatch:t.dispatch,durableExactPrepared:true});await pin('exposed');
      async function verify(details,phase) {
        await reviewed(details);
        var remote=await c.read();
        if(!same(await store.getMeta(key),state)||state.phase!==phase||!remote.state.active.includes(device)||ticket(remote,t)?.status!=='exposed'||
          remote.state.retirement||remote.state.purge||remote.state.weekly?.pending||!same(baseline(remote.state),base)||!local())hold();
        return true;
      }
      var change=await U.generationCatalogStage.stage(Object.assign({backup:plan.backup,device:device},scope),
        {digest:base.digest,version:base.version||undefined,frontier:base.frontier},id,copies,
        function (details) {return verify(details,'exposed');});
      if(change.prior!==base.digest||change.version!==id||!hash(change.directory)||change.authorityChanged!==false)hold();
      await pin('verified',change.directory);await verify({stage:'select'},'verified');
      await c.settleCatalog(t,{prior:base.digest,priorVersion:base.version,frontier:base.frontier,version:id,directory:change.directory,dispatch:t.dispatch,
        outcome:'all-results-confirmed',independentlyVerified:true,durablyRecorded:true});
      if(await recover(commit?.finish)!==true)hold();
      return {version:id,directory:change.directory};
    }
    async function recover(finish) {
      await requireLocal();var saved=await store.getMeta(key);
      if(!saved)return false;
      var plan=saved.plan,t=saved.ticket;
      if(!same(plan?.scope,binding)||t?.device!==device||!/^([a-f0-9]{32})$/.test(t.id||'')||t.id!==plan.version||t.dispatch!==await tag(plan)||
        saved.phase!=='verified'||!hash(saved.directory))hold();
      var row=await c.read();
      if(row.state.liveVersion!==t.id||row.state.liveDigest!==saved.directory||row.state.tickets.some(function (r) {return r.id===t.id;}))hold();
      if(plan.snapshot!==undefined) {
        if(!hash(plan.snapshot)||typeof finish!=='function'||await finish(saved,row)!==true||await store.getMeta(key))hold();
      } else {
        if(finish)hold();
        await write(saved,null);
      }
      return true;
    }
    return Object.freeze({persist:persist,recover:recover});
  }
  U.generationDispatch=Object.freeze({open:open});
})();
;
/* js/generation-sync.js */
/* Normal Sync for a mounted generation. No legacy reads, writes or deletion fallback. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function hold(message) {throw U.remoteTransport.fail('device-hold',message||'The exact OneDrive sync is still pending. Local files were kept.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digest(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function baseline(row) {
    var s=row.state;
    return {digest:s.liveDigest,version:s.liveVersion||null,frontier:s.frontier};
  }
  function meta(state,key) {return state.meta.find(function (r) {return r.k===key;})?.v;}
  function editable(r) {return r&&typeof r.content==='string'&&!r.deleted&&!r.uploading&&!r.conflict&&!r.detached?.length&&!r.dropboxReviewOnly;}
  function note(p,raw,previous) {
    var parsed=U.tree.parse({path:p,content:raw}).node;
    if(!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(p)||!parsed||U.tree.path(parsed.id)!==p)hold('Only verified notes can upload in this workspace. Pending changes were kept.');
    U.format.assertWritable(p,previous,raw);
  }
  async function run(r,trash,collision) {
    var runtime=U.generationRuntime, store=r?.workspace?.store, c=r?.coordinator;
    function mounted() {return runtime.mounted(r)&&r.current();}
    if(!mounted()||document.hidden||!navigator.onLine)hold('Reopen the verified OneDrive workspace before syncing.');
    async function admitted() {
      if(!mounted()||document.hidden||!navigator.onLine||U.record?.isBusy()||await r.stillReviewed()!==true||!mounted()||
         !same(await r.requireAdmission(),r.registration))hold('The verified workspace or device changed. Sync was held.');
    }
    async function idle() {
      await admitted();
      var row=await c.read();
      if(row.state.tickets.length||row.state.retirement||row.state.purge||row.state.weekly?.pending||!U.generationFrontier.validAnchor(row.state.frontier))hold();
      return row;
    }
    async function stable(row) {
      if(!same(row,await idle()))hold('OneDrive changed during Sync. No local files were replaced.');
    }
    function index(row) {return {digest:row.state.liveDigest,version:row.state.liveVersion};}
    function catalog(row) {return U.generationCloud.list(r,index(row));}
    function hashState(state) {return digest(enc.encode(JSON.stringify(state)));}
    function validateState(state) {
      if(state.meta.some(function (entry) {
        return !['generation.cloud-first','generation.sync.restore'].includes(entry.k);
      }))hold('This device has pending recordings, drafts or other work. Nothing was removed.');
      var marker=meta(state,'generation.cloud-first'), done=meta(state,'generation.sync.restore');
      if(!marker||marker.rejoin?.device!==r.device||marker.uploads!==false||!Array.isArray(marker.rejoin.restore)||
        done&&(done.device!==r.device||typeof done.version!=='string'||!/^[a-f0-9]{32}$/.test(done.version)))hold();
      return done?[]:marker.rejoin.restore;
    }
    function expected(state, entries) {
      var local=new Map(state.files.map(function (row) {return [row.key,row];})), remote=new Map(entries.map(function (row) {return [row.path.toLowerCase(),row];}));
      if(local.size!==state.files.length||remote.size!==entries.length||state.files.some(function (row) {return !editable(row)||row.path.toLowerCase()!==row.key;}))hold('Some local changes need a separate review. None were removed.');
      return {local:local,remote:remote};
    }
    function recordingPlans(state,maps) {
      var seen=new Set(), out=[];
      for(var entry of state.queue) {
        if(!Number.isSafeInteger(entry.id)||entry.id<1||typeof entry.nid!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(entry.nid)||
          !same(entry.generation,[r.scope.account,r.scope.root,r.scope.epoch])||seen.has(entry.nid.toLowerCase())||typeof entry.fresh!=='boolean'||(!entry.owner&&!entry.fresh))
          hold('A waiting recording could not be matched to a verified note. The copy was kept.');
        seen.add(entry.nid.toLowerCase());
        var node='/nodes/'+entry.nid+'.json', path='/records/'+entry.nid+'.webm', key=path.toLowerCase();
        var owner=maps.local.get(node.toLowerCase()), old=maps.local.get(key), note=owner&&U.tree.parse(owner).node;
        if(!note||note.id!==entry.nid||note.deleted||!note.a?.dur||owner.path!==node||(owner.revs?.od||null)!==entry.owner||
          entry.fresh&&!/^[a-f0-9]{32}$/.test(owner.generationBirth||'')||old||entry.base!==null||typeof entry.data!=='string'||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(entry.data))
          hold('A waiting recording or its note changed. The recording was kept.');
        var bytes=U.blob.toBytes(entry.data);
        if(!bytes.length||bytes.length>67108864)hold('A waiting recording is too large to check here. It was kept.');
        out.push({id:entry.id,path:path,prior:entry.base,owner:node,ownerPrior:entry.owner,fresh:entry.fresh,raw:bytes});
      }
      return out;
    }
    function metadata(rec,prior) {
      var path=rec.path, parsed=JSON.parse(rec.content), label=/^\/(tags|tagdata|media)\/([A-Za-z0-9_-]{12})\.json$/.exec(path);
      function blocked() {hold('An attached file or tag could not be matched to its verified page. Pending changes were kept.');}
      if(!label||!parsed||Array.isArray(parsed)||parsed.id!==label[2]||U.format.isNewer(rec.content))blocked();
      var kind=label[1], id=label[2];
      if(kind==='media') {
        if(prior||!['inline-media','field-media'].includes(rec.generationNew)||typeof parsed.name!=='string'||typeof parsed.mime!=='string'||
          typeof parsed.data!=='string'||parsed.data.length>U.fileSizePolicy.attachmentDataUrlChars||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(parsed.data))blocked();
      } else if(kind==='tags') {
        if(!prior&&rec.generationNew!=='tag'||typeof parsed.name!=='string'||!Array.isArray(parsed.fields)||!Array.isArray(parsed.views))blocked();
      } else if(!prior&&rec.generationNew!=='tagdata'||!Array.isArray(parsed.tags)||new Set(parsed.tags).size!==parsed.tags.length||
        !parsed.tags.every(function (tag) {return typeof tag==='string'&&/^[A-Za-z0-9_-]{12}$/.test(tag);})||!parsed.values||typeof parsed.values!=='object'||Array.isArray(parsed.values))blocked();
      return {path:path,kind:kind,id:id,row:parsed,source:rec.generationNew,blocked:blocked};
    }
    function ownComponent(maps,edits,change,claim) {
      var owner=claim[1].toLowerCase();
      if(change.prior===null&&(maps.remote.get(owner)?.birth||edits.get(owner)?.birth)) {
        change.component=claim;change.birth=crypto.randomUUID().replace(/-/g,'');
      }
    }
    async function verifyRelations(maps,edits,metaEdits) {
      async function text(path) {
        var key=path.toLowerCase(), local=maps.local.get(key), remote=maps.remote.get(key);
        var edit=edits.get(key);
        if(edit?.path===path)return dec.decode(edit.raw);
        if(edit||!local||local.path!==path||!remote||remote.path!==path||local.revs?.od!==remote.rev||local.dirty)hold();
        var verified=await U.generationCloud.materialize(r,remote);
        if(local.content!==verified.content)hold();return verified.content;
      }
      var inline=new Map(), fields=new Map();
      async function requireMedia(id,refs,claim) {
        if(typeof id!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(id))hold();
        var media='/media/'+id+'.json', found=JSON.parse(await text(media));
        if(found.id!==id||typeof found.data!=='string')hold();
        if(!refs.has(media))refs.set(media,[]);refs.get(media).push(claim);
      }
      for(var edit of edits.values()) {
        if(!/^\/nodes\//.test(edit.path))continue;
        var n=U.tree.parse({path:edit.path,content:dec.decode(edit.raw)}).node;
        if(!n.deleted&&n.ref) {
          if(!/^[A-Za-z0-9_-]{12}$/.test(n.ref)||n.ref===n.id)hold();
          var target=U.tree.path(n.ref), linked=U.tree.parse({path:target,content:await text(target)}).node;
          if(!linked||linked.id!==n.ref||linked.deleted)hold();
        }
        if(n.img)await requireMedia(n.img,inline,n.fmt===1&&!n.deleted?['inline-media',edit.path]:null);
      }
      for(var info of metaEdits) {
        if(info.kind==='tagdata') {
          var path=U.tree.path(info.id), node=U.tree.parse({path:path,content:await text(path)}).node;
          if(!node||node.id!==info.id||node.deleted)info.blocked();
          if(info.row.v===1&&node.fmt===1)ownComponent(maps,edits,edits.get(info.path.toLowerCase()),['tagdata',path]);
          for(var tag of info.row.tags) {
            var defText=await text(U.tags.path(tag)), rawDef=JSON.parse(defText), def=U.tags.parseDef({content:defText});
            if(!def||def.id!==tag||def.deleted)info.blocked();
            var values=info.row.values[tag];
            if(values&& (typeof values!=='object'||Array.isArray(values)))info.blocked();
            for(var field of def.fields) {
              if(field.type==='file'&&values?.[field.id])await requireMedia(values[field.id],fields,info.row.v===1&&node.fmt===1&&rawDef.v===1&&
                rawDef.fields?.filter(function (f) {return f?.id===field.id&&f.type==='file';}).length===1?['field-media',path,info.path,U.tags.path(tag)]:null);
            }
          }
        }
      }
      for(var info of metaEdits) if(info.kind==='media') {
        var refs=(info.source==='inline-media'?inline:fields).get(info.path);
        if(!refs)info.blocked();
        if(refs[0]&&(inline.get(info.path)?.length||0)+(fields.get(info.path)?.length||0)===1)ownComponent(maps,edits,edits.get(info.path.toLowerCase()),refs[0]);
      }
    }
    async function collect(state,entries) {
      var restores=validateState(state), maps=expected(state,entries), edits=new Map(), metaEdits=[];
      for(var item of restores) {
        var local=maps.local.get(item.key), remote=maps.remote.get(item.key), fresh=item.kind==='new';
        if(typeof item.path!=='string'||item.key!==item.path.toLowerCase()||!['new','replace'].includes(item.kind)||edits.has(item.key)||
          (fresh?local||remote||item.baseText!==null||item.baseRev!==null||item.sourceKey===item.key||!/^\/nodes\/[a-z0-9_-]{12}\.json$/.test(item.sourceKey):
            !local||local.path!==item.path||local.dirty||local.revs?.od!==item.baseRev||local.content!==item.baseText||
            !remote||remote.path!==item.path||remote.rev!==item.baseRev||(await U.generationCloud.materialize(r,remote)).content!==item.baseText))
          hold('OneDrive or the device copy changed. The selected restores were kept pending.');
        note(item.path,item.text,item.baseText);
        edits.set(item.key,{path:item.path,prior:item.baseRev,raw:enc.encode(item.text)});
      }
      for(var rec of state.files) {
        var target=maps.remote.get(rec.key);
        if(!target&&rec.dirty&&!rec.revs?.od&&/^[a-f0-9]{32}$/.test(rec.generationBirth||'')&&!edits.has(rec.key)) {
          note(rec.path,rec.content,null);
          if(U.tree.parse(rec).node.deleted)hold('A new note already in Trash was kept for review.');
          edits.set(rec.key,{path:rec.path,prior:null,raw:enc.encode(rec.content),birth:rec.generationBirth});continue;
        }
        if(rec.dirty&&!edits.has(rec.key)&&/^\/(?:tags|tagdata|media)\//.test(rec.path)) {
          if(target&&(rec.path!==target.path||rec.revs?.od!==target.rev)||!target&&rec.revs?.od)hold('An attachment or tag changed on OneDrive. The local copy was kept.');
          var info=metadata(rec,target), prior=target?(await U.generationCloud.materialize(r,target)).content:null;
          U.format.assertWritable(rec.path,prior,rec.content);
          metaEdits.push(info);edits.set(rec.key,{path:rec.path,prior:target?.rev||null,raw:enc.encode(rec.content)});continue;
        }
        if(target&&rec.dirty&&!rec.revs?.od&&rec.generationBirth) {
          var error=U.remoteTransport.fail('device-hold','A new note ID is already used on OneDrive. Both notes were kept.');
          error.generationCollision=rec.path;throw error;
        }
        if(!target||target.path!==rec.path)hold('A device file is missing from the verified OneDrive inventory. It was kept for review.');
        if(!rec.dirty)continue;
        if(edits.has(rec.key)||!rec.revs?.od||rec.revs.od!==target.rev)hold('This edit does not match the latest OneDrive revision. It was kept for review.');
        var base=await U.generationCloud.materialize(r,target);
        note(rec.path,rec.content,base.content);
        edits.set(rec.key,{path:rec.path,prior:target.rev,raw:enc.encode(rec.content)});
      }
      await verifyRelations(maps,edits,metaEdits);
      for(var rec of recordingPlans(state,maps)) {
        var current=maps.remote.get(rec.path.toLowerCase()), source=maps.remote.get(rec.owner.toLowerCase());
        var validOwner=rec.fresh?!source&&!!edits.get(rec.owner.toLowerCase())?.birth:source?.path===rec.owner&&source.rev===rec.ownerPrior;
        if((current?.rev||null)!==rec.prior||current&&current.path!==rec.path||!validOwner||edits.has(rec.path.toLowerCase()))
          hold('OneDrive changed the recording or note. The device copy was kept.');
        ownComponent(maps,edits,rec,['recording',rec.owner]);
        edits.set(rec.path.toLowerCase(),rec);
      }
      return {edits:Array.from(edits.values()),restores:restores};
    }
    async function checkCollision(row,state,entries) {
      function paused() {hold('These notes or related files could not be verified. Both copies were kept.');}
      var path=collision.path, maps=expected(state,entries), key=path.toLowerCase(), old=maps.local.get(key), cloud=maps.remote.get(key);
      if(!collision.current()||validateState(state).length||state.queue.length||!old?.dirty||Object.values(old.revs||{}).some(Boolean)||
         !/^[a-f0-9]{32}$/.test(old.generationBirth||'')||!cloud||old.path!==path||cloud.path!==path)paused();
      function plain(text) {
        var n=JSON.parse(text), allowed={v:1,id:1,title:1,parent:1,order:1,deleted:1,cb:1,t:1,lk:1,plain:1};
        if(!n||Object.keys(n).some(function (k) {return !Object.hasOwn(allowed,k);})||n.id!==path.slice(7,-5)||typeof n.title!=='string'||
           n.parent!=null||n.deleted||n.t&&n.t!=='text'||n.v!==1)paused();
        return n;
      }
      var local=plain(old.content), checked=await U.generationCloud.materialize(r,cloud), remote=plain(checked.content), id=local.id.toLowerCase();
      for(var file of state.files.concat(entries)) {
        if(file.path===path)continue;
        if(file.path.toLowerCase().split('/').at(-1).split('.')[0]===id)paused();
      }
      for(var file of state.files) {
        if(file.path===path||!/^\/nodes\//.test(file.path))continue;
        var other=U.tree.parse(file).node;
        if(!other||other.parent?.toLowerCase()===id||other.ref?.toLowerCase()===id)paused();
      }
      var proof=await hashState([r.selection,r.device,row,await hashState(state),cloud]);
      await stable(row);
      if(!collision.current())paused();
      if(!collision.proof)return Object.freeze({proof:proof,device:local.title,oneDrive:remote.title});
      if(proof!==collision.proof)hold('The reviewed copies changed. Review them again before keeping both.');
      var freshId=U.tree.rid(), freshPath=U.tree.path(freshId), freshKey=freshPath.toLowerCase();
      if(!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(freshPath)||maps.local.has(freshKey)||maps.remote.has(freshKey))paused();
      var frontier=await U.generationFrontier.open(r.scope,row.state.frontier,function (p) {
        return r.od.api.readGenerationObject(r.scope.root,p,65536,true);
      },async function () {await stable(row);return collision.current();});
      if(!await frontier.checkWrite(freshPath))paused();
      local.id=freshId;
      var fresh={key:freshKey,path:freshPath,content:JSON.stringify(local),revs:{},sv:{},dirty:true,deleted:false,v:1,generationBirth:crypto.randomUUID().replace(/-/g,'')};
      var cloudVersion=(old.v||0)+1, restore=Object.assign({},checked,{v:cloudVersion,sv:{od:cloudVersion}});
      await stable(row);
      function current() {return r.current()&&collision.current()&&!document.hidden&&navigator.onLine&&!U.record?.isBusy();}
      if(!mounted()||!current())paused();
      // Rotate the actual mounted store binding, not the temporary read-only verifier.
      await U.store.generationSyncState({before:state,pending:null,rows:[restore],collision:fresh},current);
      return freshId;
    }
    async function trashPlan(state,entries) {
      function moved() {hold('This deleted page or its related data changed. Nothing was restored.');}
      function id(v) {return typeof v==='string'&&/^[A-Za-z0-9_-]{12}$/.test(v);}
      var maps=expected(state,entries), nodes=new Map(), kids=new Map(), checked=new Map();
      if(!trash.current()||validateState(state).length||state.queue.length||state.files.some(function (f) {return f.dirty;}))moved();
      function local(path) {
        var key=path.toLowerCase(), a=maps.local.get(key), b=maps.remote.get(key);
        if(a?.path!==path||b?.path!==path||a.revs?.od!==b.rev||!b.rev)moved();
        return {local:a,remote:b};
      }
      async function verify(path) {
        if(checked.has(path))return checked.get(path);
        var f=local(path), exact;
        try {exact=await U.generationCloud.materialize(r,f.remote);} catch(e) {moved();}
        if(exact.content!==f.local.content)moved();checked.set(path,exact.content);return exact.content;
      }
      function optional(path) {return maps.remote.has(path.toLowerCase())||maps.local.has(path.toLowerCase());}
      // Compare full node membership to the exact catalog. Use catalog digests for unrelated nodes;
      // then re-read the affected group and every dependency byte-for-byte from the provider.
      if(state.files.filter(function (f) {return /^\/nodes\//i.test(f.path);}).length!==entries.filter(function (f) {return /^\/nodes\//i.test(f.path);}).length)moved();
      for(var row of entries) {
        if(!/^\/nodes\//i.test(row.path))continue;
        var f=local(row.path), bytes=enc.encode(f.local.content), n=U.tree.parse(f.local).node;
        if(!n||!id(n.id)||U.tree.path(n.id)!==row.path||bytes.length!==row.size||await digest(bytes)!==row.digest)moved();
        nodes.set(n.id,n);
        if(n.parent) {
          if(!kids.has(n.parent))kids.set(n.parent,[]);
          kids.get(n.parent).push(n);
        }
      }
      var root=nodes.get(trash.id), group=[], seen=new Set(), stack=root?[root]:[];
      if(!root?.deleted||root.parent&&nodes.get(root.parent)?.deleted&&nodes.get(root.parent).dt===root.dt)moved();
      function openParent(parent) {
        var visited=new Set();
        while(parent) {
          var n=nodes.get(parent);
          if(!n||n.deleted||visited.has(parent))moved();
          visited.add(parent);parent=n.parent;
        }
      }
      openParent(root.parent);
      while(stack.length) {
        var n=stack.pop();
        if(seen.has(n.id)||n._x?.trashGroup!==root._x?.trashGroup)moved();
        seen.add(n.id);group.push(n);
        for(var child of kids.get(n.id)||[]) {
          if(!child.deleted)moved();
          if(child.dt===root.dt)stack.push(child);
        }
      }
      if(group.length>1&&(!id(root._x?.trashGroup)||!Number.isSafeInteger(root.dt)||root.dt<=0)||
        !same(group.slice().sort(byId).map(U.tree.encode),trash.notes))moved();
      function byId(a,b) {return a.id<b.id?-1:a.id>b.id?1:0;}
      async function media(idValue) {
        if(!id(idValue))moved();
        var raw=await verify('/media/'+idValue+'.json'), m=JSON.parse(raw);
        if(m?.id!==idValue||U.format.isNewer(raw)||typeof m.data!=='string'||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(m.data))moved();
      }
      async function tags(n) {
        var p=U.tags.tpath(n.id);
        if(!optional(p))return;
        var text=await verify(p), data=JSON.parse(text);
        if(data?.id!==n.id||U.format.isNewer(text)||!Array.isArray(data.tags)||!data.tags.every(id)||new Set(data.tags).size!==data.tags.length||
          !data.values||typeof data.values!=='object'||Array.isArray(data.values)||Object.keys(data).some(function (k) {return !['id','v','tags','values'].includes(k);})||
          Object.keys(data.values).some(function (tag) {return !data.tags.includes(tag);}))moved();
        for(var tag of data.tags) {
          var raw=await verify(U.tags.path(tag)), def=JSON.parse(raw), values=Object.hasOwn(data.values,tag)?data.values[tag]:{};
          if(def?.id!==tag||def.deleted||U.format.isNewer(raw)||!Array.isArray(def.fields)||!values||typeof values!=='object'||Array.isArray(values)||
            !def.fields.every(function (f) {return id(f?.id)&&U.fields.def(f.type).id===f.type;})||new Set(def.fields.map(function (f) {return f.id;})).size!==def.fields.length||
            Object.keys(values).some(function (key) {return !def.fields.some(function (f) {return f.id===key;});}))moved();
          for(var f of def.fields)if(f.type==='file'&&Object.hasOwn(values,f.id)&&values[f.id])await media(values[f.id]);
        }
      }
      var edits=[];
      for(var n of group) {
        var path=U.tree.path(n.id), text=await verify(path), raw=JSON.parse(text), audio='/records/'+n.id+'.webm';
        if(n.cloud||raw.cloud||U.format.isNewer(text)||n.t&&!['text','h','c','ref','link','img'].includes(n.t)||
          Object.keys(n._x||{}).some(function (k) {return k!=='trashGroup';})||n.t==='ref'&&!n.ref||n.t==='img'&&!n.img||!!raw.a!==!!n.a)moved();
        if(n.ref) {
          var linked=nodes.get(n.ref);
          if(!id(n.ref)||!linked||n.ref===n.id||linked.deleted&&!seen.has(n.ref))moved();
          if(!seen.has(n.ref))openParent(linked.parent);
          await verify(U.tree.path(n.ref));
        }
        if(n.img)await media(n.img);
        if(n.a) {
          if(!(await verify(audio)).includes(';base64,'))moved();
        } else if(optional(audio))moved();
        await tags(n);
        raw.deleted=false;delete raw.dt;delete raw.trashGroup;
        var next=JSON.stringify(raw);note(path,next,text);
        edits.push({path:path,prior:local(path).remote.rev,raw:enc.encode(next)});
      }
      return {edits:edits,restores:[]};
    }
    async function apply(state,entries,selected,checkedBirths) {
      var maps=expected(state,entries), changes=[];
      for(var local of state.files) {
        var row=maps.remote.get(local.key);
        if(!row||row.path!==local.path||local.dirty&&!selected.has(local.key))hold();
      }
      for(var item of entries) {
        var key=item.path.toLowerCase(), before=maps.local.get(key);
        if(before?.revs?.od===item.rev&&!selected.has(key)) continue;
        if(item.birth&&!checkedBirths?.has(key)) {
          if(/^\/nodes\//.test(item.path))await U.generationOrigin.verify(r.scope,item,r.od.api);
          else await U.generationOrigin.verifyComponent(r.scope,item,function (p) {return maps.remote.get(p.toLowerCase());},r.od.api);
        }
        var checked=await U.generationCloud.materialize(r,item), v=before?before.v+(before.content===checked.content?0:1):1;
        changes.push(Object.assign({},checked,{v:v,sv:{od:v}}));
      }
      return changes;
    }
    async function finish(pending,row) {
      var read=await store.generationSyncState(), state=read.state, plan=pending.plan, restores=validateState(state);
      if(!same(read.pending,pending)||await hashState(state)!==plan.snapshot||!same(row,await idle()))hold();
      var entries=await catalog(row), maps=expected(state,entries), selected=new Set(), checkedBirths=new Set();
      for(var spec of plan.edits) {
        var key=spec[0].toLowerCase(), file=maps.remote.get(key);
        if(!file||file.path!==spec[0]||file.version!==plan.version||file.target!==spec[2]||file.size!==spec[3]||file.digest!==spec[4]||spec[5]&&file.birth?.[0]!==spec[5]||selected.has(key))hold();
        if(spec[6]) {
          var claim=spec[6], proof=await U.generationOrigin.verifyComponent(r.scope,file,maps.remote.get(claim[1].toLowerCase()),r.od.api);
          if(proof.role!==claim[0]||!same(proof.relations.slice(1).map(function (relation) {return relation[0];}),claim.slice(2)))hold();
          checkedBirths.add(key);
        }
        selected.add(key);
      }
      if(!plan.edits.length||restores.some(function (item) {return !selected.has(item.key);}))hold();
      var queue=recordingPlans(state,maps);
      for(var rec of queue) {
        var written=plan.edits.find(function (s) {return s[0]===rec.path;});
        if(!written||written[1]!==rec.prior||written[4]!==await digest(rec.raw))hold();
      }
      var changes=await apply(state,entries,selected,checkedBirths);
      await stable(row);
      await store.generationSyncState({before:state,pending:pending,rows:changes,
        restored:restores.length?{device:r.device,version:plan.version}:null,queue:queue.map(function (r) {return r.id;})},mounted);
      U.audio.syncApplied(queue.map(function (entry) {return entry.path.slice(9,-5);}));
      return true;
    }
    await admitted();
    if(trash||collision) {
      if(collision&&(!U.generationActivation?.enabled||!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(collision.path)||!collision.current())||trash&&(typeof trash.current!=='function'||!trash.current()||!/^[A-Za-z0-9_-]{12}$/.test(trash.id)||!Array.isArray(trash.notes)||!trash.notes.length)||
        await store.getMeta('generation.coordinator.pending')||await store.getMeta('generation.purge.pending'))hold();
    } else {
      if(await store.getMeta('generation.coordinator.pending'))await c.recover();
      if(await r.catalog.recover(finish))return;
    }
    var row=await idle(), read=await store.generationSyncState(), state=read.state;
    if(read.pending)hold(trash?'Another OneDrive change is pending. Choose Sync now to check it before restoring.':null);
    var files=await catalog(row);
    if(collision)return checkCollision(row,state,files);
    var planned=trash?await trashPlan(state,files):await collect(state,files);
    await stable(row);
    if(planned.edits.length) {
      var snapshot=await hashState(state);
      await r.catalog.persist(planned.edits,async function () {
        if(!mounted()||trash&&!trash.current()||document.hidden||!navigator.onLine||U.record?.isBusy()||!same(await r.requireAdmission(),r.registration))return false;
        return mounted()&&await hashState((await store.generationSyncState()).state)===snapshot;
      },{base:baseline(row),snapshot:snapshot,finish:finish});
    } else {
      var changes=await apply(state,files,new Set());
      await stable(row);
      if(changes.length)await store.generationSyncState({before:state,pending:null,rows:changes},mounted);
    }
  }
  function reviewCollision(path,proof,current) {
    if(!navigator.locks?.request||typeof current!=='function')hold();
    return navigator.locks.request('ultima.workspace.capture',{ifAvailable:true},function (capture) {
      if(!capture)hold('Finish the recording before reviewing these notes.');
      return navigator.locks.request('ultima.sync',async function () {
        return run(await U.generationRuntime.open(),null,{path:path,proof:proof,current:current});
      });
    });
  }
  U.generationSync=Object.freeze({run:run,reviewCollision:reviewCollision});
})();
;
/* js/generation-origin.js */
/* A birth anchor is selected with the exact first payload. Imports and restores cannot issue it. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function digest(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function str(x) {return typeof x==='string'&&x.length>0&&x.length<=256;}
  function stop() {throw Error('The exact new-generation note origin could not be verified.');}
  function scope(r) {return [r.account,r.root,r.epoch];}
  function valid(p) {return typeof p==='string'&&/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(p);}
  async function stage(r,edit,version,saved,hash,guard,api) {
    if(!id(r.device)||!id(edit.birth)||!id(version)||!valid(edit.path)||edit.prior!==null||!str(saved?.id)||!str(saved?.rev)||!digest(hash)||
      saved.root!==r.root||saved.path!==await U.generationCodec.address(r.epoch,'versioned-payload',U.generationCodec.versionedKey(edit.path,version)))stop();
    var key='birth-'+edit.birth, value={v:2,scope:scope(r),kind:'generation-birth',token:edit.birth,device:r.device,node:edit.path,
      first:[version,saved.path,saved.id,saved.rev,hash]};
    var bytes=enc.encode(JSON.stringify(value)), proof=await api.putGenerationStage(r.root,r.epoch,'proof',key,bytes,guard);
    if(!str(proof?.id)||!str(proof?.rev)||proof.root!==r.root||proof.path!==await U.generationCodec.address(r.epoch,'proof',key))stop();
    var decoded=await U.generationCodec.unpack(r.epoch,proof.path,proof.bytes);
    if(decoded.type!=='proof'||decoded.path!==key||dec.decode(decoded.bytes)!==JSON.stringify(value))stop();
    return [edit.birth,proof.id,proof.rev,decoded.digest];
  }
  async function verify(r,row,api) {
    if(!valid(row.path)||!U.generationDirectory.birthRef(row.birth)||!id(row.version))stop();
    var [token,proofId,proofRev,hash]=row.birth, key='birth-'+token, address=await U.generationCodec.address(r.epoch,'proof',key);
    var proof=await api.readGenerationObject(r.root,address,8192,true);
    if(proof?.id!==proofId||proof.rev!==proofRev||proof.root!==r.root||proof.path!==address)stop();
    var decProof=await U.generationCodec.unpack(r.epoch,address,proof.bytes), text=dec.decode(decProof.bytes), entry=JSON.parse(text);
    if(decProof.type!=='proof'||decProof.path!==key||decProof.digest!==hash||JSON.stringify(entry)!==text||entry?.v!==2||entry.kind!=='generation-birth'||
      JSON.stringify(entry.scope)!==JSON.stringify(scope(r))||entry.token!==token||!id(entry.device)||entry.node!==row.path||!Array.isArray(entry.first)||entry.first.length!==5)stop();
    var [version,first,firstId,firstRev,firstHash]=entry.first;
    if(!id(version)||!str(firstId)||!str(firstRev)||!digest(firstHash)||first!==await U.generationCodec.address(r.epoch,'versioned-payload',U.generationCodec.versionedKey(row.path,version))||
       version===row.version&&(row.target!==first||row.rev!==firstRev||row.digest!==firstHash))stop();
    var saved=await api.readGenerationObject(r.root,first,268435456,true);
    if(saved?.id!==firstId||saved.rev!==firstRev||saved.root!==r.root||saved.path!==first)stop();
    var payload=await U.generationCodec.unpack(r.epoch,first,saved.bytes);
    if(payload.type!=='versioned-payload'||payload.path!==U.generationCodec.versionedKey(row.path,version)||payload.digest!==firstHash)stop();
    return Object.freeze(entry);
  }
  function owns(path,role,node) {
    if(!valid(node)||typeof path!=='string')return false;
    var nid=node.slice(7,-5);
    if(role==='recording')return path==='/records/'+nid+'.webm';
    if(role==='tagdata')return path==='/tagdata/'+nid+'.json';
    return ['inline-media','field-media'].includes(role)&&/^\/media\/[A-Za-z0-9_-]{12}\.json$/.test(path);
  }
  async function componentFirst(r,ref,api,latest) {
    if(!Array.isArray(ref)||ref.length!==5)stop();
    var [version,path,savedId,rev,hash]=ref;
    if(!id(version)||!str(savedId)||!str(rev)||!digest(hash))stop();
    var logical=U.generationCodec.versionedKey(latest.path,version);
    if(path!==await U.generationCodec.address(r.epoch,'versioned-payload',logical)||
       version===latest.version&&(latest.target!==path||latest.rev!==rev||latest.digest!==hash))stop();
    var saved=await api.readGenerationObject(r.root,path,268435456,true);
    if(saved?.id!==savedId||saved.rev!==rev||saved.root!==r.root||saved.path!==path)stop();
    var payload=await U.generationCodec.unpack(r.epoch,path,saved.bytes);
    if(payload.type!=='versioned-payload'||payload.path!==logical||payload.digest!==hash)stop();
    return payload;
  }
  async function readRelation(r,ref,api) {
    if(!Array.isArray(ref)||ref.length!==6)stop();
    var [path,version,target,remoteId,rev,hash]=ref;
    if(!str(remoteId)||!str(rev)||!digest(hash)||version!==null&&!id(version))stop();
    var logical=version?U.generationCodec.versionedKey(path,version):path, type=version?'versioned-payload':'payload';
    if(target!==await U.generationCodec.address(r.epoch,type,logical))stop();
    var row=await api.readGenerationObject(r.root,target,268435456,true);
    if(row?.id!==remoteId||row.rev!==rev||row.root!==r.root||row.path!==target)stop();
    var object=await U.generationCodec.unpack(r.epoch,target,row.bytes), data=JSON.parse(dec.decode(object.bytes));
    if(object.type!==type||object.path!==logical||object.digest!==hash||!data||Array.isArray(data)||typeof data!=='object')stop();
    return data;
  }
  async function relationRef(r,row,api) {
    var item=await api.readGenerationObject(r.root,row.target,268435456,true);
    if(!str(item?.id))stop();
    return [row.path,row.version||null,row.target,item.id,row.rev,row.digest];
  }
  async function ownership(r,role,path,owner,refs,bytes,api) {
    var field=role==='field-media';
    if(!Array.isArray(refs)||refs.length!==(field?3:1)||refs[0]?.[0]!==owner)stop();
    var note=await readRelation(r,refs[0],api), nid=owner.slice(7,-5);
    if(note.id!==nid||note.deleted||note.v!==1)stop();
    if(role==='recording') {if(!note.a||!(note.a.dur>0)||!bytes.length)stop();return;}
    var component=JSON.parse(dec.decode(bytes)), componentId=path.split('/').at(-1).slice(0,-5);
    if(!component||component.id!==componentId||component.v!==1)stop();
    if(role==='tagdata') {
      if(!Array.isArray(component.tags)||!component.values||typeof component.values!=='object'||Array.isArray(component.values))stop();return;
    }
    if(typeof component.data!=='string')stop();
    if(role==='inline-media') {if(note.img!==componentId)stop();return;}
    if(refs[1]?.[0]!=='/tagdata/'+nid+'.json'||!/^\/tags\/[A-Za-z0-9_-]{12}\.json$/.test(refs[2]?.[0]||''))stop();
    var tags=await readRelation(r,refs[1],api), def=await readRelation(r,refs[2],api), tag=refs[2][0].slice(6,-5);
    if(tags.id!==nid||tags.v!==1||!Array.isArray(tags.tags)||!tags.tags.includes(tag)||def.id!==tag||def.v!==1||def.deleted||!Array.isArray(def.fields))stop();
    var fields=def.fields.filter(function (f) {return f?.type==='file'&&tags.values?.[tag]?.[f.id]===componentId;});
    if(fields.length!==1||!/^[A-Za-z0-9_-]{12}$/.test(fields[0].id))stop();
  }
  /* Only a new typed component with an already-verified node birth can receive this claim.
     A relationship discovered in a later catalog never grants a birth. */
  async function stageComponent(r,edit,version,saved,hash,owner,guard,api) {
    if(!id(r.device)||!id(edit?.birth)||!id(version)||edit.prior!==null||!(edit.raw instanceof Uint8Array)||!owns(edit.path,edit.role,owner?.path)||
       typeof guard!=='function'||await guard()!==true)stop();
    var root=await verify(r,owner,api), first=[version,saved?.path,saved?.id,saved?.rev,hash];
    var latest={path:edit.path,version:version,target:saved?.path,rev:saved?.rev,digest:hash};
    if(saved?.root!==r.root)stop();
    var payload=await componentFirst(r,first,api,latest);
    if(payload.bytes.length!==edit.raw.length||!payload.bytes.every(function (n,i) {return n===edit.raw[i];}))stop();
    var ref=[owner.path,root.token,owner.birth[1],owner.birth[2],owner.birth[3]], key='birth-'+edit.birth;
    var relations=[await relationRef(r,owner,api)];
    for(var row of edit.relationship||[])relations.push(await relationRef(r,row,api));
    await ownership(r,edit.role,edit.path,owner.path,relations,payload.bytes,api);
    var value={v:3,scope:scope(r),kind:'generation-component-birth',token:edit.birth,device:r.device,path:edit.path,role:edit.role,owner:ref,first:first,relations:relations};
    var bytes=enc.encode(JSON.stringify(value));
    if(await guard()!==true)stop();
    var proof=await api.putGenerationStage(r.root,r.epoch,'proof',key,bytes,guard);
    if(!str(proof?.id)||!str(proof?.rev)||proof.root!==r.root||proof.path!==await U.generationCodec.address(r.epoch,'proof',key))stop();
    var refOut=[edit.birth,proof.id,proof.rev,await hashProof(r,proof,key,value)];
    await verifyComponent(r,Object.assign({birth:refOut},latest),owner,api);
    if(await guard()!==true)stop();return Object.freeze(refOut);
  }
  async function hashProof(r,proof,key,expected) {
    var obj=await U.generationCodec.unpack(r.epoch,proof.path,proof.bytes);
    if(obj.type!=='proof'||obj.path!==key||dec.decode(obj.bytes)!==JSON.stringify(expected))stop();
    return obj.digest;
  }
  async function verifyComponent(r,row,owner,api) {
    if(!id(row?.version)||!U.generationDirectory.birthRef(row.birth))stop();
    var [token,proofId,proofRev,hash]=row.birth, key='birth-'+token, address=await U.generationCodec.address(r.epoch,'proof',key);
    var proof=await api.readGenerationObject(r.root,address,8192,true);
    if(proof?.id!==proofId||proof.rev!==proofRev||proof.root!==r.root||proof.path!==address)stop();
    var doc=await U.generationCodec.unpack(r.epoch,address,proof.bytes), text=dec.decode(doc.bytes), entry=JSON.parse(text);
    if(doc.type!=='proof'||doc.path!==key||doc.digest!==hash||entry?.v!==3||entry.kind!=='generation-component-birth'||entry.token!==token||
       !id(entry.device)||entry.path!==row.path||!owns(row.path,entry.role,entry.owner?.[0]))stop();
    if(typeof owner==='function')owner=owner(entry.owner[0]);
    if(owner?.path!==entry.owner[0])stop();
    var root=await verify(r,owner,api), ref=[owner.path,root.token,owner.birth[1],owner.birth[2],owner.birth[3]];
    var expected={v:3,scope:scope(r),kind:entry.kind,token:token,device:entry.device,path:row.path,role:entry.role,owner:ref,first:entry.first,relations:entry.relations};
    if(text!==JSON.stringify(expected))stop();
    var payload=await componentFirst(r,entry.first,api,row);
    await ownership(r,entry.role,row.path,owner.path,entry.relations,payload.bytes,api);return Object.freeze(expected);
  }
  async function historyKey(version,path) {
    var hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(path))),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
    return 'history-'+version+'-'+hash;
  }
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function holderRef(f) {return Array.isArray(f)&&f.length===5&&(f[0]===null||id(f[0]))&&str(f[1])&&str(f[2])&&str(f[3])&&digest(f[4]);}
  async function holderPath(r,path,version) {
    return U.generationCodec.address(r.epoch,version?'versioned-payload':'payload',version?U.generationCodec.versionedKey(path,version):path);
  }
  function wireRefs(row,ref) {return (row.version||null)===ref[0]&&ref[1]===row.target&&ref[3]===row.rev&&ref[4]===row.digest;}
  async function baseHolder(r,row,api) {
    var address=await holderPath(r,row.path,null), item=await api.readGenerationObject(r.root,address,268435456,true);
    if(row.version||row.target!==address||item?.path!==address||item.root!==r.root||item.rev!==row.rev||!str(item.id))stop();
    var object=await U.generationCodec.unpack(r.epoch,address,item.bytes);
    if(object.type!=='payload'||object.path!==row.path||object.digest!==row.digest||object.bytes.length!==row.size)stop();
    return [null,address,item.id,item.rev,row.digest];
  }
  async function verifyHistory(r,row,first,api) {
    var born=row.birth||null;
    if(born&&(!id(row.version)||!U.generationDirectory.birthRef(born)||!holderRef(first)||!id(first[0])||first[1]!==await holderPath(r,row.path,first[0])))stop();
    if(!row.history) {
      if(!born&&!row.version)return [await baseHolder(r,row,api)];
      if(!born||!wireRefs(row,first))stop();return [first];
    }
    var ref=row.history, seen=new Set(born?[first[0]]:[]), chain=[];
    while(ref!==null) {
      if(chain.length>=127||!U.generationDirectory.birthRef(ref)||seen.has(ref[0]))stop();
      seen.add(ref[0]);
      var key=await historyKey(ref[0],row.path), address=await U.generationCodec.address(r.epoch,'proof',key), proof=await api.readGenerationObject(r.root,address,8192,true);
      if(proof?.path!==address||proof.id!==ref[1]||proof.rev!==ref[2]||proof.root!==r.root)stop();
      var object=await U.generationCodec.unpack(r.epoch,address,proof.bytes), text=dec.decode(object.bytes), doc=JSON.parse(text);
      if(doc?.v!==1||doc.kind!=='generation-version-lineage'||!same(doc.scope,scope(r))||doc.path!==row.path||!same(doc.birth,born)||
         object.type!=='proof'||object.path!==key||object.digest!==ref[3]||JSON.stringify(doc)!==text||
         !holderRef(doc.version)||doc.version[0]!==ref[0]||(!chain.length&&!wireRefs(row,doc.version))||
         doc.version[1]!==await holderPath(r,row.path,ref[0]))stop();
      chain.push(doc.version);ref=doc.previous;
      if(!born&&ref===null&&doc.base!==null) {
        if(!holderRef(doc.base)||doc.base[0]!==null||doc.base[1]!==await holderPath(r,row.path,null))stop();
        chain.push(doc.base);
      } else if(doc.base!==undefined&&!(doc.base===null&&!born&&ref===null))stop();
    }
    return born?chain.concat([first]):chain;
  }
  async function stageHistory(r,prior,latest,saved,first,guard,api) {
    var birth=latest.birth||null;
    if(prior&&(prior.path!==latest.path||latest.version===prior.version||!same(prior.birth||null,birth))||!id(latest.version)||!str(saved?.id)||saved.root!==r.root||
       saved.path!==latest.target||saved.rev!==latest.rev||typeof guard!=='function'||await guard()!==true)stop();
    var previous=prior?.history||null, base;
    if(previous&&(!U.generationDirectory.birthRef(previous)||previous[0]!==prior.version))stop();
    if(!previous) {
      if(birth) {if(!first||!wireRefs(prior,first))return null;}
      else if(prior?.version)return null; // Never invent a chain over a preexisting gap.
      else base=prior?await baseHolder(r,prior,api):null;
    }
    var key=await historyKey(latest.version,latest.path), value={v:1,scope:scope(r),kind:'generation-version-lineage',path:latest.path,birth:birth,
      version:[latest.version,latest.target,saved.id,latest.rev,latest.digest],previous:previous,...(base===undefined?{}:{base:base})};
    if(await guard()!==true)stop();
    var row=await api.putGenerationStage(r.root,r.epoch,'proof',key,enc.encode(JSON.stringify(value)),guard);
    if(!str(row?.id)||!str(row?.rev)||row.root!==r.root||row.path!==await U.generationCodec.address(r.epoch,'proof',key))stop();
    return [latest.version,row.id,row.rev,await hashProof(r,row,key,value)];
  }
  U.generationOrigin=Object.freeze({stage:stage,verify:verify,owns:owns,stageComponent:stageComponent,verifyComponent:verifyComponent,stageHistory:stageHistory,verifyHistory:verifyHistory});
})();
;
/* js/generation-receipt.js */
/* Local applied evidence is atomically durable before its exact typed OneDrive receipt can be published. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function hold() {throw Error('The exact generation purge evidence is incomplete. No receipt was asserted.');}
  async function digestRecording(text) {
    if(typeof text!=='string'||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(text))hold();
    return U.generationPurgePlan.digestBytes(U.blob.toBytes(text));
  }
  async function publish(r,ctx,cohort,claim,source) {
    if(!U.generationRuntime.mounted(r)||!cohort?.active?.includes(r.device)||!same([ctx.account,ctx.root,ctx.epoch],[r.scope.account,r.scope.root,r.scope.epoch])||
       !Array.isArray(ctx.providers))hold();
    source=source||U.generationPurge.source(r);
    var api=r.od.api, store=r.workspace.store;
    var initial=await U.generationRetirementEvidence.readSubject(ctx,cohort,claim,source,true);
    if(!initial.components.length||initial.components.length>64)hold();
    var proofKey='generation.applied.'+r.device+'.'+initial.subject, key='applied-'+r.device+'-'+initial.subject;
    var terminal=initial.terminal||await source.terminal(initial);
    // This evidence must come from the exact committed purge and complete prior store readback.
    // Being out of the live catalog by itself does not prove safe local application.
    if(terminal?.subject!==initial.subject||terminal.origin!==initial.origin||terminal.revision!==initial.rev||!Array.isArray(terminal.local)||
       !same(terminal.local.map(function (f) {return f?.path;}),initial.components)||!Array.isArray(terminal.owners)||!terminal.owners.length||!/^([a-f0-9]{64})$/.test(terminal.frontier||''))hold();
    var localBefore=[], already=await store.getMeta(proofKey);
    for(var file of terminal.local) {
      var local=await store.get(file.path)??null;
      var localDigest=local&&(file.path.startsWith('/records/')?await digestRecording(local.content):await U.generationPurgePlan.digestText(local.content));
      if(local&&(already||local.dirty||local.uploading||local.conflict||local.detached?.length||
          !Array.isArray(file.copies)||!file.copies.some(function (x) {return x.rev===local.revs?.od&&x.digest===localDigest;})))hold();
      localBefore.push({path:file.path,before:local});
    }
    var expected={account:ctx.account,root:ctx.root,epoch:ctx.epoch,device:r.device,origin:initial.origin,subject:initial.subject,ownerIds:terminal.owners,binding:terminal.binding,
      outcome:already?.receipt?.outcome||(localBefore.every(function (x) {return x.before===null;})?'verified-absent':'applied'),components:localBefore};
    var row={v:2,scope:[ctx.account,ctx.root,ctx.epoch],device:r.device,subject:initial.subject,origin:initial.origin,outcome:expected.outcome,components:initial.components};
    function current() {return U.generationRuntime.mounted(r)&&r.current();}
    async function unchanged() {
      if(!current()||!same(await r.requireAdmission(),r.registration))hold();
      var now=await r.coordinator.read();
      if(now.rev!==initial.rev||!same(now.state.active,initial.cohort)||now.state.tickets.length||now.state.retirement||now.state.purge||now.state.weekly?.pending||!current())hold();
      return now;
    }
    async function verified() {
      var now=await unchanged();
      var protectedPaths=await U.generationFrontier.open(ctx,now.state.frontier,function (path) {return api.readGenerationObject(ctx.root,path,65536,true);},
        async function () {return current()&&(await r.coordinator.read()).rev===now.rev;});
      if(!await protectedPaths.confirm({origin:initial.origin,subject:initial.subject,components:initial.components,digest:terminal.frontier,terminal:terminal.binding}))hold();
      var active=await U.generationCloud.list(r,{digest:now.state.liveDigest,version:now.state.liveVersion});
      if(active.some(function (entry) {return initial.components.includes(entry.path.toLowerCase());}))hold();
      var proof=await U.generationRetirementEvidence.readSubject(ctx,cohort,claim,source,true);
      if(!same(proof,initial)||!same(proof.terminal||await source.terminal(proof),terminal)||!current())hold();
    }
    await verified();
    var witness=already||await store.applyGenerationPurge(expected,current);
    if(!same(witness.receipt,row)||!/^([a-f0-9]{64})$/.test(witness.digest||''))hold();
    // A receipt attests to the already applied exact local outcome. Recheck the scoped
    // authority and the committed local transaction at every upload boundary, without
    // restarting the two complete, already verified provider censuses. A later call
    // starts from fresh evidence; weekly removal independently checks physical absence.
    async function pinned() {
      await unchanged();
      if(!same(await store.getMeta(proofKey),witness)||!current())hold();
      var repeated=Object.assign({},expected,{repeat:true,components:initial.components.map(function (path) {return {path:path,before:null};})});
      if(!same(await store.applyGenerationPurge(repeated,current),witness))hold();
      return current();
    }
    var address=await U.generationCodec.address(ctx.epoch,'proof',key), bytes=enc.encode(JSON.stringify(row));
    await pinned();
    var saved=await api.putGenerationStage(ctx.root,ctx.epoch,'proof',key,bytes,pinned), exact=await api.readGenerationObject(ctx.root,address,8192,true);
    if(!saved?.id||!saved.rev||exact?.id!==saved.id||exact.rev!==saved.rev||exact.root!==ctx.root||exact.path!==address)hold();
    var decoded=await U.generationCodec.unpack(ctx.epoch,address,exact.bytes);
    if(decoded.type!=='proof'||decoded.path!==key||decoded.digest!==witness.digest||dec.decode(decoded.bytes)!==JSON.stringify(row))hold();
    await pinned();
    return Object.freeze({device:r.device,id:exact.id,rev:exact.rev,digest:decoded.digest});
  }
  U.generationReceipt=Object.freeze({publish:publish});
})();
;
/* js/generation-weekly-recovery.js */
/* Shared intent and exposure. Recovery only re-reads a previously exposed copy. */
(function () {
  'use strict';
  var U=window.Ultima, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function hold() {throw Error('Weekly retirement is held. The exact marker outcome could not be verified. Nothing was resent.');}
  async function digest(value) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(value)))),function (b) {return b.toString(16).padStart(2,'0');}).join('');
  }
  function ref(row,tag) {return {id:row.id,rev:row.rev,digest:tag};}
  function fields(m) {return [m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest];}
  function open(r,source,local) {
    var scope=r.scope,c=r.coordinator,od=r.od.api;
    function proofScope(device) {return [scope.account,scope.root,scope.epoch,scope.coordinator,device];}
    async function validate(recipe,tag) {
      var p=recipe?.plan, f=recipe?.fence, m=recipe?.markers, owner=recipe?.scope?.[4];
      if(!local()||recipe?.v!==1||!same(recipe.scope,proofScope(owner))||!(/^[a-f0-9]{32}$/).test(owner)||
        !Array.isArray(p)||p.length!==9||!Array.isArray(p[3])||!p[3].includes(owner)||!Array.isArray(p[6])||!Array.isArray(m)||
        m.length!==p[6].length||!m.length||m.length>256||!f||f.subject!==p[0]||f.origin!==p[1]||!same(f.components,p[4])||
        !(/^[a-f0-9]{64}$/).test(f.digest)||await digest([recipe.scope,p])!==tag)hold();
      if(!same(m.map(fields),p[6])||await digest([recipe.scope.slice(0,3),p[1],p[6]])!==p[0])hold();
      for(var item of m) {
        U.generationMarker.valid(item);
        var permitted=item.provider==='od'&&item.account===scope.account&&item.root===scope.root||
          item.provider==='dbx'&&scope.cutover.backupAccounts.includes(item.account)&&item.root===item.account;
        if(!permitted||item.epoch!==scope.epoch||item.origin!==p[1]||item.path!==await U.generationCodec.address(scope.epoch,'marker',item.key))hold();
      }
      if(!local())hold();
      return recipe;
    }
    async function stage(j,d,check) {
      var recipe={v:1,scope:proofScope(r.device),plan:j.plan,fence:d.fence,markers:j.plan[6].map(function (copy) {
        return d.claim.markers.find(function (m) {return same(fields(m),copy);});
      })};
      if(recipe.markers.some(function (m) {return !m;}))hold();
      await validate(recipe,j.digest);
      var key='weekly-removal-'+j.digest, bytes=enc.encode(JSON.stringify(recipe));
      var row=await od.putGenerationStage(scope.root,scope.epoch,'proof',key,bytes,check), p=await U.generationCodec.unpack(scope.epoch,row.path,row.bytes);
      if(!local()||row.root!==scope.root||!row.id||!row.rev||p.type!=='proof'||p.path!==key||dec.decode(p.bytes)!==dec.decode(bytes))hold();
      return ref(row,p.digest);
    }
    async function read(row,finished) {
      var s=row.state,x=finished?s.weekly?.recent:s.retirement,w=s.weekly?.pending;
      if(!x?.shared||x.claim!==w?.id||!local())hold();
      var key='weekly-removal-'+x.journal, path=await U.generationCodec.address(scope.epoch,'proof',key);
      var found=await od.readGenerationObject(scope.root,path,65536,true);
      if(found?.path!==path||found.root!==scope.root||!same(ref(found,x.shared.digest),x.shared))hold();
      var body=await U.generationCodec.unpack(scope.epoch,path,found.bytes), text=dec.decode(body.bytes), recipe=JSON.parse(text);
      if(body.type!=='proof'||body.path!==key||body.digest!==x.shared.digest||JSON.stringify(recipe)!==text)hold();
      await validate(recipe,x.journal);
      if(recipe.scope[4]!==x.device||recipe.plan[0]!==x.subject||recipe.plan[7]!==x.claim||recipe.plan[8]!==w.inventory||
        !same(recipe.plan[3],s.active)||recipe.markers.length!==x.copies||x.frontierDigest!==undefined&&recipe.fence.digest!==x.frontierDigest)hold();
      await stable(row);return recipe;
    }
    async function stable(row) {
      if(!local()||!same(await c.read(),row)||!local())hold();return true;
    }
    async function frontier(row,recipe) {
      await stable(row);
      var f=await U.generationFrontier.open(scope,row.state.frontier,source.proof,function () {return stable(row);});
      if(!await f.confirm(recipe.fence))hold();return stable(row);
    }
    function identity(row) {
      var x=row.state.retirement;
      return {claim:x.claim,subject:x.subject,journal:x.journal,rev:row.rev,index:x.inFlight===null?x.done:x.inFlight};
    }
    function api(item) {return item.provider==='od'?od:U.session.get('dbx')?.api;}
    async function confirm(row,recipe) {
      var x=row.state.retirement,item=recipe.markers[x.inFlight];
      if(x.inFlight===null||!item||!await api(item)?.confirmGenerationMarkerAbsent(item,function () {return stable(row);}))hold();
      await frontier(row,recipe);
      return c.confirmWeeklyCopy(r.device,Object.assign(identity(row),{pathAbsent:true,immutableIdAbsent:true}));
    }
    async function run(row,recipe,takeOver) {
      var x=row.state.retirement;
      if(x.actor!==r.device&&!takeOver)hold();
      await frontier(row,recipe);
      if(x.frontierDigest===undefined) {
        if(x.device!==r.device)hold();
        row=await c.bindRetirementFrontier(r.device,Object.assign(identity(row),{anchor:row.state.frontier,digest:recipe.fence.digest,independentlyVerified:true,durableJournal:true}));
        x=row.state.retirement;
      }
      // No callback is reconstructed for a previously exposed marker. Only the
      // independent path and immutable-ID check can advance shared progress.
      if(x.inFlight!==null) {row=await confirm(row,recipe);x=row.state.retirement;}
      if(x.actor!==r.device) {
        if(!takeOver)hold();
        row=await c.takeOverWeeklySubject(r.device,identity(row));x=row.state.retirement;
      }
      while(x.done<x.copies) {
        await frontier(row,recipe);
        var at=x.done, item=recipe.markers[at];
        row=await c.exposeWeeklyCopy(r.device,identity(row));x=row.state.retirement;
        if(x.inFlight!==at||x.actor!==r.device)hold();
        var issued=false;
        var result=await api(item).retireGenerationPurgeMarker(item,async function (candidate,step) {
          if(!same(candidate,item)||!['before','delete','readback'].includes(step)||!await stable(row))hold();
          if(step==='delete') {if(issued)hold();issued=true;}
          return true;
        });
        if(result?.refused===412) {
          if(!issued||item.provider!=='od'||result.removed!==false||!same([result.path,result.id,result.rev,result.digest],[item.path,item.id,item.rev,item.digest]))hold();
          await frontier(row,recipe);
          await c.stopWeeklyOnRefusal(r.device,Object.assign(identity(row),{provider:'od',status:412,exactOriginalStillPresent:true}));
          return {claim:x.claim,subject:x.subject,journal:x.journal,refused:true};
        }
        row=await confirm(row,recipe);x=row.state.retirement;
      }
      await frontier(row,recipe);
      await c.finishRetirement(r.device,Object.assign(identity(row),{frontierDigest:recipe.fence.digest,permanentFrontier:true,allCopiesIndependentlyConfirmed:true,durableJournal:true}));
      return {claim:x.claim,subject:x.subject,journal:x.journal};
    }
    async function closeRecovered(row) {
      var s=row.state,x=s.weekly?.recent, recipe=await read(row,true);
      if(!x||s.retirement)hold();
      await frontier(row,recipe);
      for(var item of recipe.markers) {
        if(!await api(item)?.confirmGenerationMarkerAbsent(item,function () {return stable(row);}))hold();
      }
      await frontier(row,recipe);
      return c.closeRecoveredWeekly(r.device,{claim:x.claim,subject:x.subject,journal:x.journal,rev:row.rev,independentlyVerified:true});
    }
    return Object.freeze({stage:stage,read:read,run:run,closeRecovered:closeRecovered});
  }
  U.generationWeeklyRecovery=Object.freeze({open:open});
})();
;
/* js/generation-weekly.js */
/* A pass journal preserves one frozen decision list and never repeats exposure. No timer or deletion is wired here. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, key='generation.weekly.pending', enc=new TextEncoder();
  /* The completed pass is recorded on this device so the full census is not repeated every cycle.
     This record only decides whether to do the work now: the due decision itself is still made from
     OneDrive's own write time, so a wrong local clock can skip a pass or start one early, never
     retire a marker early. */
  var passKey='ultima.generation.weekly.localpass.';
  function passRecent(account) {
    try {
      var at=Number(localStorage.getItem(passKey+encodeURIComponent(account)));
      if(!Number.isFinite(at)||at<=0)return false;
      var age=Date.now()-at;
      return age>=0&&age<23*60*60*1000;
    } catch (e) { return false; }
  }
  function markPass(account) {
    try { localStorage.setItem(passKey+encodeURIComponent(account),String(Date.now())); } catch (e) {}
  }
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function hash(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function hold() {throw Error('The exact weekly pass is pending. No further marker removal was allowed.');}
  async function digest(x) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(x)))),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function open(r) {
    var store=r?.workspace?.store, c=r?.coordinator, device=r?.device;
    var scope=[r?.scope?.account,r?.scope?.root,r?.scope?.epoch,r?.scope?.coordinator,device];
    if(!scope[0]||!scope[1]||!id(scope[2])||!scope[3]||!id(device)||typeof c?.read!=='function'||typeof store?.changeGenerationDispatch!=='function')hold();
    function local() {return r.current()===true&&store.workspaceCurrent();}
    function validPlan(p) {
      if(!p||p.complete!==true||!hash(p.source)||!Array.isArray(p.decisions)||p.decisions.length>256)hold();
      var prior='';
      for(var d of p.decisions) {
        if(!d||!hash(d.subject)||d.subject<=prior||!['keep','eligible'].includes(d.kind)||!hash(d.evidence))hold();
        prior=d.subject;
      }
    }
    async function load() {
      if(!local())hold();
      var p=await store.getMeta(key)??null;
      if(p===null)return p;
      if(p.v!==1||!same(p.scope,scope)||!id(p.id)||!['claiming','freezing','frozen','scanning','closing'].includes(p.phase)||
         !Number.isSafeInteger(p.next)||p.next<0||p.plan&&p.next>p.plan.decisions?.length||
         p.inFlight!==null&&(!p.plan||p.inFlight!==p.next||p.plan.decisions[p.next]?.kind!=='eligible')||
         ['frozen','scanning','closing'].includes(p.phase)!==!!p.plan)hold();
      if(p.plan) {validPlan(p.plan);if(p.digest!==await digest([scope,p.id,p.at,p.cohort,p.plan]))hold();}
      else if(p.digest!==null||p.next!==0)hold();
      if(!local())hold();return p;
    }
    async function save(before,after) {
      if(!local()||!same(await store.changeGenerationDispatch(key,before,after,local),after)||!local())hold();
      return after;
    }
    async function rowFor(p,checkInventory) {
      var row=await c.read(), s=row?.state, w=s?.weekly?.pending;
      if(w?.id!==p.id||w.device!==device||!Number.isSafeInteger(w.at)||w.at<=0||p.at!==null&&p.at!==w.at||
         !Array.isArray(s.active)||!s.active.includes(device)||!s.active.every(id)||new Set(s.active).size!==s.active.length||p.cohort&&!same(p.cohort,s.active)||
         s.purge||!Array.isArray(s.tickets)||s.tickets.length||checkInventory&&w.inventory!==p.digest||!local())hold();
      return row;
    }
    async function start(claim,revision) {
      if(!id(claim)||await load())hold();
      var requested={v:1,scope:scope,id:claim,phase:'claiming',at:null,cohort:null,plan:null,digest:null,next:0,inFlight:null};
      await save(null,requested);
      var created=await c.beginWeekly(device,claim,revision);
      if(created?.due===false) {await save(requested,null);return false;}
      await acknowledgeClaim();return true;
    }
    async function acknowledgeClaim() {
      var p=await load();if(p?.phase!=='claiming')hold();
      var row=await rowFor(p,false), w=row.state.weekly.pending;
      if(w.inventory!==null||row.state.retirement!==null)hold();
      return save(p,Object.assign({},p,{phase:'freezing',at:w.at,cohort:row.state.active}));
    }
    async function freeze(plan,validate) {
      var p=await load();if(p?.phase!=='freezing'||typeof validate!=='function')hold();
      var copy=JSON.parse(JSON.stringify(plan));validPlan(copy);
      var row=await rowFor(p,false);
      if(row.state.weekly.pending.inventory!==null||row.state.retirement!==null||await validate(copy,row)!==true||
         (await rowFor(p,false)).rev!==row.rev)hold();
      return save(p,Object.assign({},p,{phase:'frozen',plan:copy,digest:await digest([scope,p.id,p.at,p.cohort,copy])}));
    }
    async function pin() {
      var p=await load();if(p?.phase!=='frozen')hold();
      var row=await rowFor(p,false), w=row.state.weekly.pending;
      if(row.state.retirement!==null||w.inventory!==null&&w.inventory!==p.digest)hold();
      if(w.inventory===null) await c.pinWeeklyInventory(device,p.id,{inventory:p.digest,exactComplete:true,durableJournal:true});
      await rowFor(p,true);
      return save(p,Object.assign({},p,{phase:'scanning'}));
    }
    async function keep() {
      var p=await load();if(p?.phase!=='scanning'||p.inFlight!==null||p.plan.decisions[p.next]?.kind!=='keep')hold();
      if((await rowFor(p,true)).state.retirement!==null)hold();
      return save(p,Object.assign({},p,{next:p.next+1}));
    }
    async function expose(verify) {
      var p=await load();if(p?.phase!=='scanning'||p.inFlight!==null||p.plan.decisions[p.next]?.kind!=='eligible'||typeof verify!=='function')hold();
      var row=await rowFor(p,true), d=p.plan.decisions[p.next];
      if(row.state.retirement!==null||await verify(d,row)!==true||(await rowFor(p,true)).rev!==row.rev)hold();
      var saved=await save(p,Object.assign({},p,{inFlight:p.next}));
      return Object.freeze({claim:p.id,inventory:p.digest,decision:d,stillPending:async function () {
        return same(await load(),saved)&&!!await rowFor(saved,true);
      }});
    }
    async function settle(verify) {
      var p=await load();if(p?.phase!=='scanning'||p.inFlight===null||typeof verify!=='function')hold();
      var row=await rowFor(p,true), d=p.plan.decisions[p.inFlight];
      if(row.state.retirement!==null||row.state.lastRetired?.claim!==p.id||row.state.lastRetired.subject!==d.subject||
         !hash(row.state.lastRetired.journal)||await verify(d,row)!==true||(await rowFor(p,true)).rev!==row.rev)hold();
      return save(p,Object.assign({},p,{inFlight:null,next:p.next+1}));
    }
    async function close() {
      var p=await load();if(!p||!['scanning','closing'].includes(p.phase)||p.inFlight!==null||p.next!==p.plan.decisions.length)hold();
      if(p.phase==='scanning') {
        if((await rowFor(p,true)).state.retirement!==null)hold();
        p=await save(p,Object.assign({},p,{phase:'closing'}));
      }
      var row=await c.read(), w=row.state.weekly;
      if(w?.pending) {
        if((await rowFor(p,true)).state.retirement!==null)hold();
        await c.finishWeekly(device,p.id,{inventory:p.digest,allDecisionsSettled:true,durableJournal:true});
        row=await c.read();w=row.state.weekly;
      }
      if(w?.pending!==null||!same(w.completed,{id:p.id,at:p.at,inventory:p.digest})||!local())hold();
      await save(p,null);return true;
    }
    async function acknowledgeCancelled(journal) {
      var p=await load();if(!p)return false;
      var row=await c.read(), w=row.state.weekly;
      if(w?.cancelled!==p.id||w.pending?.id===p.id||row.state.retirement?.claim===p.id)return false;
      await journal.acknowledgeCancelled(p.id);
      await save(p,null);return true;
    }
    async function acknowledgeRecovered(journal) {
      var p=await load();if(!p)return false;
      var row=await c.read();
      if(row.state.weekly?.recovered?.id!==p.id&&row.state.weekly?.refused?.claim!==p.id||row.state.weekly.pending?.id===p.id||row.state.retirement?.claim===p.id)return false;
      await journal.acknowledgeSharedClosed(true);
      await save(p,null);return true;
    }
    return Object.freeze({acknowledgeCancelled:acknowledgeCancelled,acknowledgeRecovered:acknowledgeRecovered,pending:load,start:start,acknowledgeClaim:acknowledgeClaim,freeze:freeze,pin:pin,keep:keep,expose:expose,settle:settle,close:close});
  }
  function services(r) {
    var scope=r.scope,backup=scope.cutover.backupAccounts[0],mirror=U.session.get('dbx');
    var source=U.generationPurge.source(r);
    function local() {return U.generationRuntime.mounted(r)&&r.current()&&(!backup||U.session.get('dbx')===mirror&&mirror?.auth.signedIn()&&!mirror.auth.identityUnverified?.()&&mirror.auth.identity()?.id===backup);}
    async function ready() {if(!local()||!same(await r.requireAdmission(),r.registration))hold();}
    return {source:source,local:local,ready:ready,recovery:U.generationWeeklyRecovery.open(r,source,local)};
  }
  function run(r) {
    var c=r.coordinator, device=r.device, store=r.workspace.store, scope=r.scope, backup=scope.cutover.backupAccounts[0],
      access=services(r),source=access.source,census=U.generationWeeklyInventory,pass=open(r),recovery=access.recovery;
    var ctx={account:scope.account,root:scope.root,epoch:scope.epoch,providers:[['od',scope.account,scope.root],...(backup?[['dbx',backup,backup]]:[])]};
    var journal=U.generationRetirementJournal.open(Object.assign({device:device},scope),r.workspace,c,access.local);
    async function verify(d,row) {
      var p=await U.generationRetirementEvidence.verify(ctx,{rev:row.rev,active:row.state.active},d.claim,source);
      if(p.subject!==d.subject||!same(d.fence,{subject:p.subject,origin:p.origin,components:p.components,digest:p.terminal?.frontier,terminal:p.terminal?.binding})||
        await census.fingerprint(p)!==d.evidence)hold();
      return p;
    }
    async function subject(p,d) {
      var j=await journal.pending(), row=await c.read(), ret=row.state.retirement;
      if(!j) {
        if(ret)hold();
        j=await journal.stage(Object.assign({},await verify(d,row),{claim:p.id,inventory:p.digest}));
      }
      if(j.plan[0]!==d.subject||j.plan[7]!==p.id||j.plan[8]!==p.digest)hold();
      var closed={claim:p.id,subject:d.subject,journal:j.digest};
      if(!ret&&same(row.state.lastRetired,closed))return closed;
      if(!ret) {
        var shared=await recovery.stage(j,d,async function () {
          return access.local()&&same(await journal.pending(),j)&&same(await c.read(),row)&&row.rev===j.plan[2];
        });
        row=await c.fenceRetirement(device,{claim:p.id,inventory:p.digest,subject:d.subject,journal:j.digest,rev:row.rev,cohort:p.cohort,
          exactAppliedProofsVerified:true,shared:shared,copies:j.plan[6].length});
      }
      ret=row.state.retirement;
      if(!ret?.shared||ret.claim!==p.id||ret.subject!==d.subject||ret.journal!==j.digest)hold();
      return recovery.run(row,await recovery.read(row),false);
    }
    return navigator.locks.request('ultima.sync',{ifAvailable:true},async function (lock) {
      if(!lock)hold();await access.ready();
      if(await store.getMeta('generation.coordinator.pending'))await c.recover();
      if(await pass.acknowledgeCancelled(journal))return false;
      if(await pass.acknowledgeRecovered(journal)&&!(await c.read()).state.weekly?.refused)return false;
      var p=await pass.pending();
      if(p===null) {
        var due=await c.weeklyDue(device);
        if(!due.due)return false;
        if(passRecent(r?.scope?.account))return false;
        var claim=crypto.randomUUID().replace(/-/g,'');
        // Do not install the shared write fence if a complete initial inventory
        // cannot be verified. Recheck the exact census under the acquired fence.
        var checked=await census.snapshot(r,claim,due.revision);
        if(checked.complete!==true||checked.revision!==due.revision)hold();
        if(await pass.start(claim,checked.revision)===false)return false;
      }
      p=await pass.pending();if(p.phase==='claiming')p=await pass.acknowledgeClaim();
      if(p.phase==='freezing') {
        var snapshot=await census.snapshot(r,p.id), plan=await census.decide(r,snapshot,source);
        p=await pass.freeze(plan,async function (_p,row) {return row.rev===snapshot.revision;});
      }
      if(p.phase==='frozen')p=await pass.pin();
      var prior=await journal.pending();
      if(prior&&p.inFlight===null) {
        if(p.plan.decisions[p.next-1]?.subject!==prior.plan[0]||prior.plan[7]!==p.id||prior.plan[8]!==p.digest)hold();
        await journal.acknowledgeSharedClosed();
      }
      while(p.phase==='scanning'&&p.next<p.plan.decisions.length) {
        var d=p.plan.decisions[p.next];
        if(d.kind==='keep')p=await pass.keep();
        else {
          if(p.inFlight===null) {await pass.expose(async function (entry,row) {return !!await verify(entry,row);});p=await pass.pending();}
          var retired=await subject(p,d);
          if(retired.refused) {await pass.acknowledgeRecovered(journal);throw Error('OneDrive refused an exact removal. The marker was kept and weekly retirement needs review.');}
          p=await pass.settle(async function (_d,row) {return same(row.state.lastRetired,retired);});
          await journal.acknowledgeSharedClosed();
        }
      }
      var closed=await pass.close();
      if(closed)markPass(r?.scope?.account);
      return closed;
    });
  }
  function recover(r,expected) {
    var c=r.coordinator, access=services(r);
    return navigator.locks.request('ultima.sync',{ifAvailable:true},async function (lock) {
      if(!lock)hold();await access.ready();
      var row=await c.read(),w=row.state.weekly?.pending;
      if(!w||w.id!==expected?.claim||row.rev!==expected.rev)hold();
      if(await r.workspace.store.getMeta('generation.coordinator.pending')) await c.recover();
      else await c.recoverConfirmedWeeklyGuard();
      row=await c.read();
      if(row.state.weekly?.pending?.id!==expected.claim||row.rev!==expected.rev)hold();
      if(row.state.retirement) {
        var recipe=await access.recovery.read(row);
        var recovered=await access.recovery.run(row,recipe,true);
        if(recovered.refused)return recovered;
        row=await c.read();
      }
      return access.recovery.closeRecovered(row);
    });
  }
  U.generationWeekly=Object.freeze({enabled:true,open:open,run:run,recover:recover,localPassRecent:passRecent,markLocalPass:markPass});
})();
;
/* js/generation-weekly-inventory.js */
/* Strict, read-only typed marker census. It does not decide eligibility or change any provider item. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, dec=new TextDecoder('utf-8',{fatal:true}), enc=new TextEncoder();
  function hold() {throw Error('Could not verify the complete scoped marker inventory. No markers were selected for removal.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digest(x) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(x)))),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  async function snapshot(r,claim,preflightRevision) {
    var scope=r?.scope, od=r?.od, dbx=U.session.get('dbx'), backups=scope?.cutover?.backupAccounts;
    if(!U.generationRuntime.mounted(r)||!Array.isArray(backups)||backups.length>1||!(/^[a-f0-9]{32}$/).test(claim||''))hold();
    var providers=[['od',scope.account,scope.root]], backup=backups[0];
    if(backup)providers.push(['dbx',backup,backup]);
    var c=r.coordinator, first=await c.read(), expected=first.state.weekly?.pending;
    var phase=preflightRevision===undefined?expected?.id===claim&&expected.device===r.device&&expected.inventory===null:!expected&&first.rev===preflightRevision;
    if(!phase||first.state.tickets.length||first.state.retirement||first.state.purge||!first.state.active.includes(r.device))hold();
    function local() {
      return U.generationRuntime.mounted(r)&&r.current()&&(!backup||U.session.get('dbx')===dbx&&dbx.auth.signedIn()&&!dbx.auth.identityUnverified?.()&&dbx.auth.identity()?.id===backup);
    }
    async function stable() {
      if(!local()||!same(first,await c.read())||!local())hold();return true;
    }
    async function lists() {
      await stable();
      var found=[await od.api.generationInventory(scope.account,scope.root,scope.epoch,stable)];
      if(backup)found.push(await dbx.api.generationInventory(backup,scope.epoch,stable));
      if(found.some(function (rows) {return !Array.isArray(rows)||rows.length>25000;}))hold();
      await stable();return found;
    }
    var before=await lists(), markers=[];
    for(var i=0;i<providers.length;i++) {
      var provider=providers[i], seen=new Set();
      for(var item of before[i]) {
        if(item.size>4616)continue; // Too large to be an accepted marker (512 payload bytes and the bounded envelope).
        await stable();
        var row=i===0?await od.api.readGenerationObject(scope.root,item.path,4616,true):await dbx.api.readGenerationBackup(backup,item.path,4616,true);
        if(row?.id!==item.id||row.rev!==item.rev||row.path!==item.path||row.root!==provider[2]||row.bytes.length!==item.size)hold();
        var body=await U.generationCodec.unpack(scope.epoch,item.path,row.bytes);
        if(body.type!=='marker')continue;
        var contents=JSON.parse(dec.decode(body.bytes)), exact={provider:provider[0],account:provider[1],root:provider[2],epoch:scope.epoch,
          key:body.path,owner:contents.owner,origin:contents.origin,id:row.id,rev:row.rev,path:row.path,digest:body.digest};
        await U.generationMarker.verify(exact,row);
        if(seen.has(exact.key)||markers.length>=256)hold();
        seen.add(exact.key);markers.push(Object.freeze(exact));
      }
    }
    if(!same(before,await lists()))hold();
    var payload=[providers,scope.epoch,claim,first.rev,first.state.active,before,markers];
    return Object.freeze({complete:true,source:await digest(payload),claim:claim,revision:first.rev,cohort:Object.freeze(first.state.active.slice()),
      providers:Object.freeze(providers.map(Object.freeze)),markers:Object.freeze(markers)});
  }
  function fingerprint(p) {return digest([p.subject,p.origin,p.cohort,p.components,p.copies,p.receipts,p.terminal?.frontier,p.terminal?.binding]);}
  async function decide(r,snapshot,source) {
    if(snapshot.complete!==true)hold();
    var scope=r.scope, ctx={account:scope.account,root:scope.root,epoch:scope.epoch,providers:snapshot.providers},
      cohort={rev:snapshot.revision,active:snapshot.cohort}, groups=new Map(), decisions=[];
    async function stable() {
      var row=await source.coordinator();
      if(!r.current()||row.rev!==cohort.rev||row.state.weekly?.pending?.id!==snapshot.claim||row.state.weekly.pending.inventory!==null||
        !same(row.state.active,cohort.active)||row.state.retirement||row.state.purge||row.state.tickets.length)hold();
    }
    async function ref(key) {
      var address=await U.generationCodec.address(ctx.epoch,'proof',key), row=await source.proof(address);
      if(!row)return null;
      var body=await U.generationCodec.unpack(ctx.epoch,address,row.bytes);
      if(row.path!==address||row.root!==ctx.root||!row.id||!row.rev||body.type!=='proof'||body.path!==key)hold();
      return {id:row.id,rev:row.rev,digest:body.digest};
    }
    for(var marker of snapshot.markers) groups.set(marker.origin,(groups.get(marker.origin)||[]).concat(marker));
    for(var [origin,markers] of groups) {
      await stable();
      var copies=markers.map(function(m){return [m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest];}).sort(function(a,b){return (a[0]+a[3]).localeCompare(b[0]+b[3]);});
      var subject=await digest([[ctx.account,ctx.root,ctx.epoch],origin,copies]), proof=null, claim=null, reason='missing-origin';
      try {
        var originRef=await ref('origin-'+origin);
        if(originRef?.digest===origin) {
          claim={origin:originRef,owner:markers[0].owner,markers:markers,receipts:[]};reason='missing-device-receipt';
          for(var device of cohort.active) {
            var found=await ref('applied-'+device+'-'+subject);
            if(found)claim.receipts.push(Object.assign({device:device},found));
          }
          if(claim.receipts.length===cohort.active.length) {
            reason='verification-held';proof=await U.generationRetirementEvidence.verify(ctx,cohort,claim,source);
            if(proof.subject!==subject||!proof.terminal?.binding)hold();
          }
        }
      } catch(e) {reason='verification-held';proof=null;}
      await stable();
      decisions.push(proof?{subject:subject,kind:'eligible',evidence:await fingerprint(proof),claim:claim,fence:{subject:subject,origin:origin,components:proof.components,digest:proof.terminal.frontier,terminal:proof.terminal.binding}}:{subject:subject,kind:'keep',evidence:await digest([subject,reason,copies]),reason:reason});
    }
    await stable();
    return {complete:true,source:snapshot.source,decisions:decisions.sort(function(a,b){return a.subject<b.subject?-1:a.subject>b.subject?1:0;})};
  }
  U.generationWeeklyInventory=Object.freeze({snapshot:snapshot,decide:decide,fingerprint:fingerprint});
})();
;
/* js/generation-activation.js */
/* Explicit one-time activation mechanism. No startup, UI, timer or sync code invokes it. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), key='generation.activation.pending';
  function fail() {throw Error('The one-time OneDrive activation could not be verified. No request was retried.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function open(bootstrap) {
    var p=bootstrap?.proposal, od=U.session.get('od'), locks=globalThis.navigator?.locks;
    if(!p||!p.coordinator||bootstrap.authorityChanged!==false||p.coordinator!==bootstrap.coordinator?.id||!bootstrap.coordinator.rev||!bootstrap.coordinator.digest||
       !U.generationFrontier.validAnchor(bootstrap.frontier)||U.generationAuthority.canonical(JSON.stringify(p),p.account,p.root).epoch!==p.epoch||!locks?.request)fail();
    function current() {return !U.session.changing&&U.session.get('od')===od&&od?.auth.signedIn()&&!od.auth.identityUnverified?.()&&od.auth.identity()?.id===p.account;}
    if(!current()||await od.api.reviewRoot()!==p.root)fail();
    var workspace=await U.openGenerationWorkspace({account:p.account,root:p.root,epoch:p.epoch,pointerRevision:bootstrap.coordinator.rev,current:current});
    var store=workspace.store, lock='ultima.authority.'+p.account;
    var identity=JSON.parse(JSON.stringify([p,bootstrap.coordinator,bootstrap.frontier]));
    function exclusive(action) {return locks.request(lock,{ifAvailable:true},function (value) {if(!value)fail();return action();});}
    function local() {return current()&&store.workspaceCurrent();}
    async function record(before,after) {
      if(!local()||!same(await store.changeGenerationDispatch(key,before,after,local),after))fail();
      return after;
    }
    async function recover() {
      var prior=await store.getMeta(key);
      if(!local()||prior?.v!==1||!same(prior.intent,identity)||!['requested','confirmed'].includes(prior.phase))fail();
      var now=await U.generationAuthority.inspect();
      if(now.state!=='generation'||!same(now.record,p)||!now.id||!now.revision||!local()||
        prior.phase==='confirmed'&&!same(prior.pointer,[now.id,now.revision]))fail();
      if(prior.phase==='requested')await record(prior,{v:1,intent:identity,phase:'confirmed',pointer:[now.id,now.revision]});
      return now;
    }
    async function coordinator() {
      var address=await U.generationCodec.address(p.epoch,'control','writer-coordinator');
      var row=await od.api.readGenerationObject(p.root,address,65536,true);
      if(row?.id!==p.coordinator||row.rev!==bootstrap.coordinator.rev||row.root!==p.root||row.path!==address)fail();
      var expected={v:1,scope:[p.account,p.root,p.epoch],seq:0,active:[],tickets:[],retirement:null,liveDigest:p.cutover.liveDigest,frontier:bootstrap.frontier};
      var packed=await U.generationCodec.pack(p.epoch,'control','writer-coordinator',enc.encode(JSON.stringify(expected)));
      var body=await U.generationCodec.unpack(p.epoch,address,row.bytes);
      if(body.digest!==bootstrap.coordinator.digest||packed.bytes.length!==row.bytes.length||!packed.bytes.every(function (n,i) {return n===row.bytes[i];}))fail();
    }
    return Object.freeze({recover:function () {return exclusive(recover);},activate:function (reviewed,staged,approve) {
      return exclusive(async function () {
        if(typeof approve!=='function'||!local()||await store.getMeta(key))fail();
        async function approved(phase) {
          if(!local()||await approve({phase:phase,proposal:identity[0],coordinator:identity[1],frontier:identity[2]})!==true||!local())fail();
          return true;
        }
        async function verify() {
          var exact=await U.generationSeed.prepareActivation(reviewed,staged,function (step) {return approved(step.phase);});
          if(!same(Object.assign({},exact,{coordinator:p.coordinator}),p))fail();
          await coordinator();
          await U.generationFrontier.open(p,bootstrap.frontier,function (path) {return od.api.readGenerationObject(p.root,path,65536,true);},
            function () {return approved('frontier-readback');});
        }
        await verify();await approved('before-activation-intent');
        var prior=await record(null,{v:1,intent:identity,phase:'requested'});
        await od.api.createGenerationAuthority(p.account,p.root,p,async function (phase) {
          if(!same(await store.getMeta(key),prior))fail();
          if(phase==='payload')await verify();
          return approved(phase);
        });
        return recover();
      });
    }});
  }
  async function recoverCurrent() {
    var current=U.data.replaceSession(), p=await U.generationAuthority.inspect(), r=p.record;
    if(p.state!=='generation'||!current())fail();
    var workspace=await U.openGenerationWorkspace(Object.assign({pointerRevision:p.revision,current:current},r));
    var intent=(await workspace.store.getMeta(key))?.intent;
    return intent?(await open({proposal:intent[0],coordinator:intent[1],frontier:intent[2],authorityChanged:false})).recover():p;
  }
  U.generationActivation=Object.freeze({enabled:true,open:open,recoverCurrent:recoverCurrent});
})();
;
/* js/generation-purge-plan.js */
/* Read-only terminal-purge preflight for a plain, genuinely new-generation note. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder();
  function hold() {throw Error('The exact generation note and its prior copies could not be verified. No further removals were allowed.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digestBytes(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function digestText(text) {return digestBytes(enc.encode(text));}
  function digest(value) {return digestText(JSON.stringify(value));}
  function matches(path,nid) {
    var p=path.toLowerCase(), stem=nid.toLowerCase();
    return p==='/nodes/'+stem+'.json'||p==='/tagdata/'+stem+'.json'||p==='/records/'+stem+'.webm';
  }
  async function scan(scope,listed,readers,note,guard,current) {
    async function inventories() {
      if(await guard()!==true)hold();
      var result=await Promise.all(readers.map(function (r) {return r.inventory(guard);}));
      if(result.some(function (rows) {return !Array.isArray(rows)||rows.length>2048||rows.reduce(function (n,o) {return n+o.size;},0)>67108864;})||await guard()!==true)hold();
      return result;
    }
    var before=await inventories(), found=[], duplicates=new Set();
    async function inspect(i,item) {
      if((current?current():await guard())!==true)hold();
      var remote=await readers[i].read(item.path,Math.max(8,item.size));
      if(remote?.id!==item.id||remote.rev!==item.rev||remote.root!==listed[i][2]||remote.path!==item.path||remote.bytes.length!==item.size||duplicates.has(i+':'+item.id)||current&&current()!==true)hold();
      duplicates.add(i+':'+item.id);
      var object=await U.generationCodec.unpack(scope.epoch,item.path,remote.bytes);
      if(!['payload','versioned-payload','archive'].includes(object.type))return null;
      var logical=object.type==='versioned-payload'?object.path.slice(34):object.path;
      return (typeof note==='function'?note(logical):matches(logical,note))?{provider:listed[i],item:item,object:object,logical:logical}:null;
    }
    for(var i=0;i<listed.length;i++)for(var j=0;j<before[i].length;) {
      // Bounded independent reads. Ordered results bind the same complete inventory at both ends.
      var width=current?4:1, batch=await Promise.all(before[i].slice(j,j+width).map(function (item) {return inspect(i,item);}));
      found.push(...batch.filter(Boolean));j+=width;
    }
    if(!same(before,await inventories()))hold();return found;
  }
  function providers(scope,od,dbx) {
    var backup=scope.cutover.backupAccounts[0], listed=[['od',scope.account,scope.root]], readers=[{
      inventory:function (check) {return od.api.generationInventory(scope.account,scope.root,scope.epoch,check);},
      read:function (path,size) {return od.api.readGenerationObject(scope.root,path,size,true);}
    }];
    if(backup) {
      listed.push(['dbx',backup,backup]);readers.push({inventory:function (check) {return dbx.api.generationInventory(backup,scope.epoch,check);},
        read:function (path,size) {return dbx.api.readGenerationBackup(backup,path,size,true);}});
    }
    return {listed:listed,readers:readers};
  }
  function paths(values,allowEmpty) {
    return Array.isArray(values)&&(allowEmpty||values.length>0)&&new Set(values).size===values.length&&
      same(values,values.slice().sort())&&values.every(function (v) {return supported(v)&&v===v.toLowerCase();});
  }
  async function empty(r,basis,check) {
    var scope=r.scope, p=providers(scope,r.od,U.session.get('dbx')), compound=basis.kind==='compound';
    if(!same(basis.providers,p.listed)||typeof check!=='function'||!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(basis.node))hold();
    var wanted=basis.node.slice(7,-5), quick;
    if(compound) {
      if(!paths(basis.components,false)||!basis.components.includes(basis.node.toLowerCase()))hold();
      wanted=function (p) {return basis.components.includes(p.toLowerCase());};
      quick=function () {return U.generationRuntime.mounted(r)&&r.current();};
    } else if(!same(basis.components,[basis.node.toLowerCase()]))hold();
    if((await scan(scope,p.listed,p.readers,wanted,check,quick)).length)hold();
    return true;
  }
  function simple(row,text,nid) {
    var parsed=U.tree.parse({path:row.path,content:text}).node;
    if(!parsed||parsed.id!==nid||parsed.ref||parsed.t&&parsed.t!=='text'||parsed.a||parsed.img||parsed.url||parsed.cloud||parsed.fl?.length||
       Object.keys(parsed._x||{}).some(function (k) {return k!=='trashGroup';})||
       U.format.isNewer(text)||!/^[A-Za-z0-9_-]{12}$/.test(nid))hold();
    return parsed;
  }
  function exactHistory(verified,seen) {
    return verified.length===seen.length&&verified.every(function (prior) {
      return seen.some(function (v) {return same(prior.slice(1),v);});
    });
  }
  async function referenceHistory(scope,row,hits,read,api) {
    // Catalogue-selected live reference sources need the same history completeness as the target.
    var live=hits.filter(function (h) {return h.provider[0]==='od'&&h.object.type!=='archive';});
    if(!row.version) {
      if(live.length!==1||live[0].item.path!==row.target||live[0].item.rev!==row.rev||live[0].object.digest!==row.digest)hold();
      return;
    }
    var proof=row.birth?(row.path.startsWith('/nodes/')?await U.generationOrigin.verify(scope,row,api):await U.generationOrigin.verifyComponent(scope,row,read,api)):null;
    var chain=await U.generationOrigin.verifyHistory(scope,row,proof?.first,api);
    if(!exactHistory(chain,live.map(function (h) {return [h.item.path,h.item.id,h.item.rev,h.object.digest];})))hold();
  }
  async function review(r,selection,held) {
    var scope=r?.scope, c=r?.coordinator, od=r?.od, dbx=U.session.get('dbx'), backups=scope?.cutover?.backupAccounts;
    if(!U.generationRuntime.mounted(r)||!/^[A-Za-z0-9_-]{12}$/.test(selection?.note||'')||!selection.revision||!Array.isArray(backups)||backups.length>1)hold();
    var path=U.tree.path(selection.note), p=providers(scope,od,dbx), listed=p.listed, backup=backups[0];
    function local() {
      return U.generationRuntime.mounted(r)&&r.current()&&(!backup||U.session.get('dbx')===dbx&&dbx?.auth.signedIn()&&!dbx.auth.identityUnverified?.()&&dbx.auth.identity()?.id===backup);
    }
    if(!local()||!same(await r.requireAdmission(),r.registration))hold();
    var first=await c.read(), state=first.state;
    if(state.tickets.length||state.retirement||state.weekly?.pending||!state.active.includes(r.device)||!U.generationFrontier.validAnchor(state.frontier)||
       (held?state.purge?.id!==held.id||state.purge.intent!==held.intent||state.purge.device!==r.device||state.purge.seal!==null:state.purge))hold();
    async function stable() {
      if(!local()||!same(first,await c.read())||!local())hold();return true;
    }
    var catalog=await U.generationCloud.list(r,{digest:state.liveDigest,version:state.liveVersion});
    var live=catalog.find(function (row) {return row.path===path;});
    if(!live||live.rev!==selection.revision||!live.birth||catalog.length<2)hold();
    var birth=await U.generationOrigin.verify(scope,live,od.api), text=(await U.generationCloud.materialize(r,live)).content;
    if(!simple(live,text,selection.note).deleted)hold();
    for(var row of catalog) {
      if(row.path===path)continue;
      if(matches(row.path,selection.note))hold();
      if(!/^\/nodes\//i.test(row.path))continue;
      var current=U.tree.parse(await U.generationCloud.materialize(r,row)).node;
      if(!current||current.parent===selection.note||current.ref===selection.note)hold();
    }
    var observed=await scan(scope,listed,p.readers,function (logical) {return matches(logical,selection.note)||/^\/nodes\//i.test(logical);},stable), foreign=new Map();
    for(var hit of observed) if(!matches(hit.logical,selection.note)) {
      var logic=logicalType(hit.logical);
      if(!logic||logic[1]!=='nodes'||logic[3]!=='json')hold();
      var text=new TextDecoder('utf-8',{fatal:true}).decode(hit.object.bytes), parsed=U.tree.parse({path:hit.logical,content:text}).node;
      if(!parsed||U.format.isNewer(text)||parsed.id!==logic[2]||parsed.parent===selection.note||parsed.ref===selection.note)hold();
      var history=foreign.get(hit.logical)||[];history.push(hit);foreign.set(hit.logical,history);
    }
    for(var row of catalog) if(row.path!==path&&/^\/nodes\//i.test(row.path)&&(row.version||foreign.has(row.path))) {
      await referenceHistory(scope,row,foreign.get(row.path)||[],function (logical) {return catalog.find(function (file) {return file.path===logical;});},od.api);
    }
    var holders=observed.filter(function (hit) {return matches(hit.logical,selection.note);}).map(function (hit) {
      var item=hit.item, object=hit.object;
      if(hit.logical!==path||object.type!=='versioned-payload')hold();
      var actual=new TextDecoder('utf-8',{fatal:true}).decode(object.bytes);
      simple({path:path},actual,selection.note);
      return hit.provider.concat([item.path,item.id,item.rev,object.digest,item.size,object.path]);
    });
    var chain=await U.generationOrigin.verifyHistory(scope,live,birth.first,od.api);
    if(!exactHistory(chain,holders.filter(function (h) {return h[0]==='od';}).map(function (h) {return h.slice(3,7);})))hold();
    if(!holders.some(function (h) {return h[0]==='od'&&h[3]===live.target&&h[5]===live.rev&&h[6]===live.digest;})||
       !holders.some(function (h) {return h[0]==='od'&&h[3]===birth.first[1]&&h[4]===birth.first[2]&&h[5]===birth.first[3]&&h[6]===birth.first[4];})||
       backup&&holders.some(function (h) {return !holders.some(function (other) {return other[0]!==h[0]&&other[3]===h[3]&&other[6]===h[6];});}))hold();
    var basis={scope:[scope.account,scope.root,scope.epoch,scope.coordinator,r.device],coordinator:held?held.original:first.rev,cohort:state.active.slice(),
      live:[state.liveDigest,state.liveVersion||null],frontier:state.frontier,birth:live.birth.slice(),first:birth.first.slice(),node:path,revision:live.rev,
      providers:listed,holders:holders,components:[path.toLowerCase()]};
    return Object.freeze({basis:basis,digest:await digest(basis),writes:false});
  }
  function logicalType(path) {
    return typeof path==='string'&&/^\/(nodes|tagdata|media|records)\/([A-Za-z0-9_-]{12})\.(json|webm)$/.exec(path);
  }
  function supported(path) {
    var m=logicalType(path);return !!m&&((m[1]==='records')===(m[3]==='webm'));
  }
  async function localCompound(r) {
    var snap=await r.workspace.store.generationSyncState();
    if(snap.pending||snap.state.queue.length||snap.state.meta.some(function (m) {return !['generation.cloud-first','generation.sync.restore'].includes(m.k);})||
      snap.state.files.some(function (f) {return f.dirty||f.deleted||f.uploading||f.conflict||f.detached?.length||f.dropboxReviewOnly;}))hold();
    return {state:snap.state,digest:await digest(snap.state)};
  }
  async function reviewGroup(r,selection,held) {
    var scope=r?.scope, c=r?.coordinator, od=r?.od, dbx=U.session.get('dbx'), backups=scope?.cutover?.backupAccounts;
    if(!U.generationRuntime.mounted(r)||!/^[A-Za-z0-9_-]{12}$/.test(selection?.note||'')||!selection.revision||!Array.isArray(backups)||backups.length>1)hold();
    var path=U.tree.path(selection.note), p=providers(scope,od,dbx), listed=p.listed, backup=backups[0], api=od.api;
    function local() {
      return U.generationRuntime.mounted(r)&&r.current()&&(!backup||U.session.get('dbx')===dbx&&dbx?.auth.signedIn()&&!dbx.auth.identityUnverified?.()&&dbx.auth.identity()?.id===backup);
    }
    if(!local()||!same(await r.requireAdmission(),r.registration))hold();
    var first=await c.read(), state=first.state;
    if(state.tickets.length||state.retirement||state.weekly?.pending||!state.active.includes(r.device)||!U.generationFrontier.validAnchor(state.frontier)||
       (held?state.purge?.id!==held.id||state.purge.intent!==held.intent||state.purge.device!==r.device||state.purge.seal!==null:state.purge))hold();
    async function stable() {if(!local()||!same(first,await c.read())||!local())hold();return true;}
    var device=await localCompound(r), catalog=await U.generationCloud.list(r,{digest:state.liveDigest,version:state.liveVersion}), byPath=new Map();
    for(var entry of catalog)byPath.set(entry.path.toLowerCase(),entry);
    function read(path) {
      var row=byPath.get(path.toLowerCase());if(row?.path!==path)hold();return row;
    }
    var observed=await scan(scope,listed,p.readers,function (path) {return /^\/(?:nodes|tagdata|media|records)\//i.test(path);},stable,local);
    var versions=new Map(), current=new Map(), audioNeeded=new Set(), assets=new Map(), owners=new Map();
    function noteKey(id) {return U.tree.path(id).toLowerCase();}
    function addAsset(asset,owner) {
      if(!assets.has(asset))assets.set(asset,new Set());assets.get(asset).add(owner);
    }
    function parse(hit) {
      var parsed=logicalType(hit.logical);
      if(!parsed||!supported(hit.logical))hold();
      var kind=parsed[1], nid=parsed[2];
      if(kind!=='nodes'&&kind!=='tagdata')return null;
      var text=new TextDecoder('utf-8',{fatal:true}).decode(hit.object.bytes), raw=JSON.parse(text);
      if(!raw||Array.isArray(raw)||typeof raw!=='object'||raw.id!=null&&raw.id!==nid||U.format.isNewer(text))hold();
      if(kind==='nodes') {
        var n=U.tree.parse({path:hit.logical,content:text}).node;
        if(!n||n.id!==nid)hold();return n;
      }
      if(!Array.isArray(raw.tags)||!raw.values||typeof raw.values!=='object'||Array.isArray(raw.values))hold();
      return raw;
    }
    for(var hit of observed) {
      var key=hit.logical.toLowerCase(), history=versions.get(key)||[];
      if(history.some(function (item) {return item.logical!==hit.logical;}))hold();
      hit.decoded=parse(hit);history.push(hit);versions.set(key,history);
      var row=byPath.get(key);
      if(row?.target===hit.item.path&&hit.provider[0]==='od') {
        if(row.path!==hit.logical||row.rev!==hit.item.rev||row.size!==hit.object.bytes.length||row.digest!==hit.object.digest||current.has(key))hold();
        current.set(key,hit);
      }
    }
    for(var row of catalog)if(/^\/(?:nodes|tagdata|media|records)\//i.test(row.path)&&!current.has(row.path.toLowerCase()))hold();
    var root=current.get(path.toLowerCase())?.decoded, live=read(path);
    if(!root?.deleted||live.rev!==selection.revision||!live.birth)hold();
    var members=new Set(), queue=[root], kids=new Map();
    for(var hit of current.values()) if(hit.logical.startsWith('/nodes/')&&hit.decoded.parent) {
      var child=hit.decoded, below=kids.get(noteKey(child.parent))||[];below.push(child);kids.set(noteKey(child.parent),below);
    }
    if(root.parent&&current.get(noteKey(root.parent))?.decoded?.deleted&&current.get(noteKey(root.parent))?.decoded?.dt===root.dt)hold();
    while(queue.length) {
      var n=queue.pop(), notePath=noteKey(n.id);
      if(members.has(notePath)||!n.deleted||n.dt!==root.dt||n._x?.trashGroup!==root._x?.trashGroup||n.cloud||n._x?.cloudDeletePending)hold();
      members.add(notePath);for(var child of kids.get(notePath)||[])queue.push(child);
    }
    if(members.size>1&&(!Number.isSafeInteger(root.dt)||root.dt<=0||!/^[A-Za-z0-9_-]{12}$/.test(root._x?.trashGroup||'')))hold();
    for(var row of catalog) {
      if(!/^\/(?:nodes|tagdata)\//.test(row.path)||members.has(row.path.toLowerCase()))continue;
      var tag=logicalType(row.path);
      if(!tag)hold();
      if(tag[1]==='tagdata'&&members.has(noteKey(tag[2])))continue; // Exact selected components are checked below.
      await referenceHistory(scope,row,versions.get(row.path.toLowerCase())||[],read,api);
    }
    for(var [key,history] of versions) for(var hit of history) {
      var match=logicalType(hit.logical), n=hit.decoded, kind=match[1], owner=noteKey(match[2]);
      if(kind==='nodes') {
        if(!members.has(key)&&(n.parent&&members.has(noteKey(n.parent))||n.ref&&members.has(noteKey(n.ref))))hold();
        if(n.img) {
          if(!/^[A-Za-z0-9_-]{12}$/.test(n.img))hold();addAsset('/media/'+n.img.toLowerCase()+'.json',key);
        }
        if(members.has(key)) {
          if(n.cloud||Object.keys(n._x||{}).some(function (k) {return k!=='trashGroup';}))hold();
          if(n.a)audioNeeded.add('/records/'+n.id.toLowerCase()+'.webm');
        }
      } else if(kind==='tagdata') {
        if(members.has(owner))owners.set(key,owner);
        for(var value of Object.values(n.values)) {
          if(!value||typeof value!=='object'||Array.isArray(value))hold();
          for(var possible of Object.values(value)) if(typeof possible==='string'&&/^[A-Za-z0-9_-]{12}$/.test(possible)) {
            var media='/media/'+possible.toLowerCase()+'.json';
            if(versions.has(media))addAsset(media,owner);
          }
        }
      } else if(kind==='records'&&members.has(owner))owners.set(key,owner);
    }
    for(var required of audioNeeded)if(!owners.has(required))hold();
    var retained=[], released=[];
    for(var [asset,linked] of assets) {
      var inGroup=Array.from(linked).filter(function (key) {return members.has(key);});
      if(!inGroup.length)continue;
      if(linked.size>inGroup.length) {
        retained.push(asset);
        var retainedRow=byPath.get(asset);
        if(retainedRow?.birth) {
          var keepProof=await U.generationOrigin.verifyComponent(scope,retainedRow,read,api);
          if(members.has(keepProof.owner[0].toLowerCase()))released.push(asset);
        }
        continue;
      }
      owners.set(asset,inGroup);
    }
    var components=Array.from(new Set(Array.from(members).concat(Array.from(owners.keys())))).sort();
    if(!components.length||components.length>64||catalog.length<=components.length)hold();
    var births=[], holders=[];
    for(var key of components) {
      var found=current.get(key), row=found&&read(found.logical), history=versions.get(key), birth;
      if(!row?.birth||!history.every(function (h) {return h.object.type==='versioned-payload';}))hold();
      if(members.has(key))birth=await U.generationOrigin.verify(scope,row,api);
      else {
        birth=await U.generationOrigin.verifyComponent(scope,row,read,api);
        var allowed=owners.get(key), bornOwner=birth.owner[0].toLowerCase();
        if(Array.isArray(allowed)?!allowed.includes(bornOwner):allowed!==bornOwner)hold();
      }
      var chain=await U.generationOrigin.verifyHistory(scope,row,birth.first,api);
      var onedrive=history.filter(function (h) {return h.provider[0]==='od';});
      if(!exactHistory(chain,onedrive.map(function (h) {return [h.item.path,h.item.id,h.item.rev,h.object.digest];})))hold();
      births.push([key,row.birth.slice(),birth.first.slice(),row.history||null]);
      for(var h of history) {
        if(backup&&!history.some(function (other) {return h.provider[0]!==other.provider[0]&&h.item.path===other.item.path&&h.object.digest===other.object.digest;}))hold();
        holders.push(h.provider.concat([h.item.path,h.item.id,h.item.rev,h.object.digest,h.item.size,h.object.path]));
      }
      if(!history.some(function (h) {return h.provider[0]==='od'&&same([h.item.path,h.item.id,h.item.rev,h.object.digest],birth.first.slice(1));}))hold();
    }
    if(!holders.length||holders.length>256)hold();
    var rootLocal=device.state.files.find(function (row) {return row.path===path;});
    if(!rootLocal||rootLocal.revs?.od!==live.rev||await digestText(rootLocal.content)!==live.digest)hold();
    for(var row of device.state.files) if(components.includes(row.path.toLowerCase())) {
      var source=read(row.path), hash=row.path.startsWith('/records/')?await digestBytes(U.blob.toBytes(row.content)):await digestText(row.content);
      if(source.rev!==row.revs?.od||hash!==source.digest)hold();
    }
    await stable();if((await localCompound(r)).digest!==device.digest)hold();
    var basis={kind:'compound',local:device.digest,scope:[scope.account,scope.root,scope.epoch,scope.coordinator,r.device],coordinator:held?held.original:first.rev,
      cohort:state.active.slice(),live:[state.liveDigest,state.liveVersion||null],frontier:state.frontier,node:path,revision:live.rev,
      providers:listed,members:Array.from(members).sort(),components:components,births:births,retained:retained.sort(),released:released.sort(),holders:holders};
    if(enc.encode(JSON.stringify(basis)).length>60000)hold();
    return Object.freeze({basis:basis,digest:await digest(basis),writes:false});
  }
  async function checkHolder(item,row) {
    if(!item?.account||!item.root||!['od','dbx'].includes(item.provider)||!item.id||!item.rev||typeof item.key!=='string'||
       !/^v[a-f0-9]{32}:/.test(item.key)||item.key.slice(34)!==item.logical||
       (item.compound===true?!supported(item.logical):!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(item.logical))||
       !/^[a-f0-9]{64}$/.test(item.digest||'')||!Number.isSafeInteger(item.size)||item.size<8||item.size>67108864||
       item.path!==await U.generationCodec.address(item.epoch,'versioned-payload',item.key))hold();
    if(row===undefined)return;
    if(row?.id!==item.id||row.rev!==item.rev||row.root!==item.root||row.path!==item.path||row.bytes.length!==item.size)hold();
    var exact=await U.generationCodec.unpack(item.epoch,item.path,row.bytes);
    if(exact.type!=='versioned-payload'||exact.path!==item.key||exact.digest!==item.digest)hold();
  }
  U.generationPurgePlan=Object.freeze({review:review,reviewGroup:reviewGroup,digest:digest,digestText:digestText,checkHolder:checkHolder,empty:empty,paths:paths,localCompound:localCompound,digestBytes:digestBytes});
})();
;
/* js/generation-purge.js */
/* Reviewed terminal transition with durable holder and local receipt recovery. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), key='generation.purge.pending';
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function stop() {throw Error('The exact terminal purge is still pending. No uncertain removal was retried.');}
  function bytes(x) {return enc.encode(JSON.stringify(x));}
  function digest(x) {return U.generationPurgePlan.digest(x);}
  function tuple(m) {return [m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest];}
  function compound(basis) {return basis.kind==='compound';}
  function owner(basis) {
    return compound(basis)?basis.births.find(function (birth) {return birth[0]===basis.node.toLowerCase();})?.[1][0]:basis.birth[0];
  }
  function exactHolder(row,epoch,basis) {
    if(!Array.isArray(row)||row.length!==9||typeof row[8]!=='string')stop();
    var logical=compound(basis)?row[8].slice(34):basis.node;
    if(!basis.components.includes(logical.toLowerCase()))stop();
    return {provider:row[0],account:row[1],root:row[2],path:row[3],id:row[4],rev:row[5],digest:row[6],size:row[7],key:row[8],epoch:epoch,logical:logical,...(compound(basis)?{compound:true}:{})};
  }
  async function batches(values,fn) {
    for(var at=0;at<values.length;at+=4)await Promise.all(values.slice(at,at+4).map(fn));
  }
  async function validateCompound(scope,doc,record,api) {
    var valid=U.generationPurgePlan.paths;
    if(!valid(doc.members,false)||!valid(doc.retained,true)||!valid(doc.released,true)||!valid(doc.components,false)||!doc.members.includes(doc.node?.toLowerCase())||
       !doc.members.every(function (p) {return p.startsWith('/nodes/')&&doc.components.includes(p);})||
       !doc.retained.every(function (p) {return p.startsWith('/media/')&&!doc.components.includes(p);})||!doc.released.every(function (p) {return doc.retained.includes(p);})||
       !Array.isArray(doc.births)||!same(doc.births.map(function (b) {return b?.[0];}),doc.components)||
       !same([doc.members,doc.retained,doc.released,doc.births],[record.members,record.retained,record.released,record.births])||!id(owner(doc))||owner(doc)!==record.owner||
       !doc.births.every(function (b) {
         return Array.isArray(b)&&b.length===4&&U.generationDirectory.birthRef(b[1])&&Array.isArray(b[2])&&b[2].length===5&&
           doc.holders.some(function (h) {return h[0]==='od'&&same([h[3],h[4],h[5],h[6]],b[2].slice(1))&&h[8].slice(34).toLowerCase()===b[0];});
       }))stop();
    await batches(doc.births,async function (birth) {
      var selected=doc.holders.filter(function (h) {return h[0]==='od'&&h[8].slice(34).toLowerCase()===birth[0];});
      var head=selected.find(function (h) {return (birth[3]?birth[3][0]:birth[2][0])===h[8].slice(1,33);});
      if(!head)stop();
      var chain=await U.generationOrigin.verifyHistory(scope,{path:head[8].slice(34),target:head[3],rev:head[5],digest:head[6],version:head[8].slice(1,33),birth:birth[1],history:birth[3]},birth[2],api);
      if(chain.length!==selected.length||!chain.every(function (f) {return selected.some(function (h) {return same(f.slice(1),[h[3],h[4],h[5],h[6]]);});}))stop();
    });
  }
  async function terminal(r,checked) {
    var scope=r.scope, od=r.od.api, mirror=U.session.get('dbx'), row=await r.coordinator.read(), s=row.state, record=checked.record, name='terminal-'+checked.subject;
    function read(path) {return od.readGenerationObject(scope.root,path,65536,true);}
    async function stable() {
      if(!U.generationRuntime.mounted(r)||!r.current()||row.rev!==checked.rev||s.purge||s.retirement||s.tickets.length||!same(s.active,checked.cohort)||
        U.session.get('dbx')!==mirror||(await r.coordinator.read()).rev!==row.rev)stop();return true;
    }
    await stable();
    var path=await U.generationCodec.address(scope.epoch,'proof',name), exact=await read(path);
    if(exact?.path!==path||exact.root!==scope.root||!exact.id||!exact.rev)stop();
    var doc=await U.generationCodec.unpack(scope.epoch,path,exact.bytes), v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(doc.bytes));
    if(doc.type!=='proof'||doc.path!==name||doc.digest!==await digest(v)||v.v!==record.v||![2,3].includes(v.v)||v.subject!==checked.subject||v.origin!==checked.origin||
      !same(v.scope,[scope.account,scope.root,scope.epoch])||!same(v.components,checked.components)||!same(v.providers,record.providers)||
      !Array.isArray(v.holders)||!v.holders.length||await digest(v.holders)!==record.lineageDigest)stop();
    if(v.v===3) {if(!compound(v))stop();await validateCompound(scope,v,record,od);}else if(v.kind!==undefined)stop();
    var anchor=await U.generationFrontier.open(scope,s.frontier,read,stable), frontier=await anchor.resolve(v.subject,v.origin,v.components[0]);
    if(await anchor.confirm({subject:v.subject,origin:v.origin,components:v.components,digest:frontier,terminal:doc.digest})!==true)stop();
    if(s.lastPurge?.subject===v.subject&&!same(s.lastPurge,{id:v.operation,intent:v.intent,subject:v.subject,proof:{path:path,id:exact.id,rev:exact.rev,digest:doc.digest}}))stop();
    var copies=new Map(v.components.map(function (p) {return [p,[]];})), ownerIds=new Map();
    async function verifyAbsent(h) {
      var item=exactHolder(h,scope.epoch,v), api=item.provider==='od'?od:mirror?.api;
      if(!v.providers.some(function (p) {return same(p,h.slice(0,3));})||await api?.confirmGenerationHolderAbsent(item,stable)!==true)stop();
    }
    await batches(v.holders,verifyAbsent);
    for(var h of v.holders) {
      var item=exactHolder(h,scope.epoch,v), key=item.logical.toLowerCase();
      if(item.provider==='od') {
        copies.get(key).push({rev:item.rev,digest:item.digest});
        if(key.startsWith('/nodes/'))ownerIds.set(key,item.logical.slice(7,-5));
      }
    }
    if(Array.from(copies.values()).some(function (rows) {return !rows.length;})||!same(Array.from(ownerIds.keys()).sort(),compound(v)?v.members:v.components))stop();
    await U.generationPurgePlan.empty(r,v,stable);
    return {subject:v.subject,origin:v.origin,revision:row.rev,frontier:frontier,binding:doc.digest,owners:Array.from(ownerIds.values()).sort(),
      local:v.components.map(function (p) {return {path:p,copies:copies.get(p)};})};
  }
  function source(r) {
    var scope=r.scope, od=r.od.api, mirror=U.session.get('dbx');
    return Object.freeze({coordinator:r.coordinator.read,proof:function (path) {return od.readGenerationObject(scope.root,path,65536,true);},
      marker:function (m) {return m.provider==='od'?od.readGenerationObject(scope.root,m.path,4616,true):mirror?.api.readGenerationBackup(m.account,m.path,4616,true);},
      inventory:async function (components,facts) {
        var proof=await terminal(r,facts);
        return {scope:facts.record.scope,components:components,providers:facts.record.providers,lineageDigest:facts.record.lineageDigest,remaining:[],terminal:proof};
      }});
  }
  function open(r) {
    var store=r?.workspace?.store, c=r?.coordinator, scope=r?.scope, device=r?.device, od=r?.od?.api, backup=scope?.cutover?.backupAccounts?.[0], mirror=U.session.get('dbx');
    if(!U.generationRuntime.mounted(r)||!id(device)||!navigator.locks?.request)stop();
    var binding=[scope.account,scope.root,scope.epoch,scope.coordinator,device];
    function local() {return U.generationRuntime.mounted(r)&&r.current()&&(!backup||U.session.get('dbx')===mirror&&mirror?.auth.signedIn()&&!mirror.auth.identityUnverified?.()&&mirror.auth.identity()?.id===backup);}
    function lock(fn) {return navigator.locks.request('ultima.sync',{ifAvailable:true},function (x) {if(!x)stop();return fn();});}
    async function get() {
      if(!local())stop();
      var p=await store.getMeta(key)??null;
      if(p===null)return p;
      if(p.v!==1||!id(p.id)||!same(p.basis?.scope,binding)||p.intent!==await digest([p.id,p.basis])||
        !['claiming','claimed','prepared','sealed','closing'].includes(p.phase)||!Number.isSafeInteger(p.next)||p.next<0||!Array.isArray(p.basis.holders)||!p.basis.holders.length||p.next>p.basis.holders.length||
        p.phase!=='sealed'&&p.inFlight!==null||p.phase==='closing'&&(p.next!==p.basis.holders.length||!p.terminal?.id||!p.terminal.rev)||
        !['sealed','closing'].includes(p.phase)&&p.next!==0||
        p.inFlight!==null&&(p.inFlight!==p.next||!p.basis.holders[p.next])||
        ['prepared','sealed','closing'].includes(p.phase)!==!!p.selection||p.selection&&p.selectionDigest!==await digest(p.selection)||!local())stop();
      return p;
    }
    async function save(prior,p) {
      if(!local()||!same(await store.changeGenerationDispatch(key,prior,p,local),p)||!local())stop();return p;
    }
    async function frozen(p,sealed) {
      if(!same(await get(),p)||!local()||compound(p.basis)&&(await U.generationPurgePlan.localCompound(r)).digest!==p.basis.local)stop();
      var row=await c.read(), remote=row.state.purge;
      if(remote?.id!==p.id||remote.device!==device||remote.intent!==p.intent||!same(remote.cohort,p.basis.cohort)||row.state.tickets.length||
        row.state.retirement||row.state.weekly?.pending||!local())stop();
      if(sealed) {
        var s=p.selection;
        if(!same(remote.seal,{subject:s.subject,origin:s.origin.digest,fact:s.fact,markers:s.markerDigest,directory:s.directory})||!same(row.state.frontier,s.frontier)||
          row.state.liveDigest!==s.directory||row.state.liveVersion!==p.id)stop();
      } else if(remote.seal!==null||!same([row.state.liveDigest,row.state.liveVersion||null],p.basis.live)||!same(row.state.frontier,p.basis.frontier))stop();
      return row;
    }
    function read(path,max) {return od.readGenerationObject(scope.root,path,max||65536,true);}
    async function exact(type,name,value,owner,guard) {
      var path=await U.generationCodec.address(scope.epoch,type,name), want=bytes(value);
      if(await guard()!==true)stop();
      var api=owner==='od'?od:mirror.api;
      var saved=owner==='od'?await od.putGenerationStage(scope.root,scope.epoch,type,name,want,guard):await api.putGenerationBackup(backup,scope.epoch,type,name,want,guard);
      var item=owner==='od'?await read(path):await api.readGenerationBackup(backup,path,65536,true);
      if(!saved?.id||!saved.rev||item?.id!==saved.id||item.rev!==saved.rev||item.root!==(owner==='od'?scope.root:backup)||item.path!==path)stop();
      var decoded=await U.generationCodec.unpack(scope.epoch,path,item.bytes);
      if(decoded.type!==type||decoded.path!==name||decoded.bytes.length!==want.length||!decoded.bytes.every(function (n,i) {return n===want[i];})||await guard()!==true)stop();
      return {path:path,id:item.id,rev:item.rev,digest:decoded.digest};
    }
    async function stage(p) {
      await frozen(p,false);
      var selection={note:p.basis.node.slice(7,-5),revision:p.basis.revision}, verified=await review(p.basis,selection,{id:p.id,intent:p.intent,original:p.basis.coordinator});
      if(!same(verified.basis,p.basis))stop();
      async function guard() {return !!await frozen(p,false);}
      var basis=p.basis, birthOwner=owner(basis), group=compound(basis);
      if(!id(birthOwner))stop();
      var markerKey='/ultima-trash-'+await digest([binding.slice(0,3),basis.node.toLowerCase(),birthOwner])+'.marker';
      var content={v:group?3:2,scope:binding.slice(0,3),owner:birthOwner,lineage:group?'born-in-generation-compound':'born-in-generation',components:basis.components,keys:[markerKey],providers:basis.providers,
        lineageDigest:await digest(basis.holders),...(group?{members:basis.members,births:basis.births,retained:basis.retained,released:basis.released}:{birth:basis.birth,first:basis.first})};
      var originHash=await digest(content), originKey='origin-'+originHash;
      if(group) {
        var dummy={subject:originHash,origin:{digest:originHash},markerDigest:originHash};
        if((await U.generationCodec.pack(scope.epoch,'proof',originKey,bytes(content))).bytes.length>65536||
           (await U.generationCodec.pack(scope.epoch,'proof','terminal-'+originHash,bytes(await evidence(p,dummy)))).bytes.length>65536)stop();
      }
      var origin=await exact('proof',originKey,content,'od',guard), markers=[];
      for(var provider of p.basis.providers) {
        var body={v:2,epoch:scope.epoch,action:'purge',owner:birthOwner,origin:origin.digest};
        var sent=await exact('marker',markerKey,body,provider[0],guard);
        markers.push(Object.assign({provider:provider[0],account:provider[1],root:provider[2],epoch:scope.epoch,key:markerKey,owner:birthOwner,origin:origin.digest},sent));
      }
      markers.sort(function (a,b) {return a.provider<b.provider?-1:a.provider>b.provider?1:0;});
      var subject=await digest([binding.slice(0,3),origin.digest,markers.map(tuple)]), nextProof={subject:subject,origin:origin,markers:markers,markerDigest:await digest(markers.map(tuple))};
      nextProof.terminalDigest=await digest(await evidence(p,nextProof));
      var transition={epoch:scope.epoch,subject:subject,origin:origin.digest,components:p.basis.components,terminal:nextProof.terminalDigest};
      var frontier=await U.generationFrontier.stage(scope,p.id,p.basis.frontier,transition,{source:read,put:function (k,b) {
        return od.putGenerationStage(scope.root,scope.epoch,'proof',k,b,guard);
      }},guard);
      var files=await U.generationCloud.list(r,{digest:p.basis.live[0],version:p.basis.live[1]||undefined});
      var retained=files.filter(function (row) {return !basis.components.includes(row.path.toLowerCase());}).map(function (row) {
        var tuple=U.generationDirectory.tuple(row);
        if(group&&basis.released.includes(row.path.toLowerCase())) {
          if(!row.birth)stop();tuple.splice(6); // A shared component survives but cannot claim ownership through a deleted note.
        }
        return tuple;
      });
      if(retained.length!==files.length-basis.components.length||!retained.length)stop();
      var catalog=await U.generationDirectory.create(scope.epoch,'live',retained,p.id);
      for(var part of catalog.writes) await od.putGenerationStage(scope.root,scope.epoch,'index',part.key,part.bytes,guard);
      var next=await U.generationCloud.list(r,{digest:catalog.digest,version:p.id});
      function ordered(rows) {return rows.slice().sort(function(a,b){return a[0]<b[0]?-1:a[0]>b[0]?1:0;});}
      if(!same(ordered(retained),ordered(next.map(U.generationDirectory.tuple))))stop();
      var plan=Object.assign(nextProof,{frontier:frontier.anchor,fact:frontier.digest,directory:catalog.digest});
      await guard();return save(p,Object.assign({},p,{phase:'prepared',selection:plan,selectionDigest:await digest(plan)}));
    }
    async function shield(p) {
      var row=await frozen(p,true), s=p.selection;
      async function stable() {return (await frozen(p,true)).rev===row.rev;}
      var frontier=await U.generationFrontier.open(scope,s.frontier,read,stable);
      if(!await frontier.confirm({subject:s.subject,origin:s.origin.digest,components:p.basis.components,digest:s.fact,terminal:s.terminalDigest})||
        (await U.generationCloud.list(r,{digest:s.directory,version:p.id})).some(function (file) {return p.basis.components.includes(file.path.toLowerCase());}))stop();
      for(var m of s.markers) {
        var actual=m.provider==='od'?await read(m.path,4616):await mirror.api.readGenerationBackup(backup,m.path,4616,true);
        await U.generationMarker.verify(m,actual);
      }
      if(!await stable())stop();return row;
    }
    async function settleHolder(p) {
      var item=exactHolder(p.basis.holders[p.next],scope.epoch,p.basis), api=item.provider==='od'?od:mirror.api, issued=false, sameRun=p.inFlight===null;
      await shield(p);
      if(sameRun)p=await save(p,Object.assign({},p,{inFlight:p.next}));
      async function check(found,phase) {
        if(!same(found,item)||!['before','delete','readback'].includes(phase)||phase==='delete'&&(!sameRun||issued))stop();
        await frozen(p,true);if(phase==='delete') {await shield(p);issued=true;}return true;
      }
      if(sameRun)await api.purgeGenerationHolder(item,check);
      if(await api.confirmGenerationHolderAbsent(item,check)!==true)stop();
      await shield(p);return save(p,Object.assign({},p,{inFlight:null,next:p.next+1}));
    }
    async function absence(p) {
      var row=await shield(p);
      await batches(p.basis.holders,async function (holder) {
        var item=exactHolder(holder,scope.epoch,p.basis), api=item.provider==='od'?od:mirror.api;
        if(await api.confirmGenerationHolderAbsent(item,function () {return frozen(p,true).then(Boolean);})!==true)stop();
      });
      await U.generationPurgePlan.empty(r,p.basis,async function () {return (await frozen(p,true)).rev===row.rev;});
      if((await frozen(p,true)).rev!==row.rev)stop();return row;
    }
    async function evidence(p,s) {
      return {v:compound(p.basis)?3:2,scope:binding.slice(0,3),operation:p.id,intent:p.intent,cohort:p.basis.cohort,subject:s.subject,
        origin:s.origin.digest,markers:s.markerDigest,providers:p.basis.providers,node:p.basis.node,
        components:p.basis.components,holders:p.basis.holders,lineageDigest:await digest(p.basis.holders),
        ...(compound(p.basis)?{kind:'compound',members:p.basis.members,births:p.basis.births,retained:p.basis.retained,released:p.basis.released}:{})};
    }
    async function confirmTerminal(p) {
      var keyName='terminal-'+p.selection.subject,path=await U.generationCodec.address(scope.epoch,'proof',keyName), ref=p.terminal, row=await read(path);
      if(ref.path!==path||row?.path!==path||row.root!==scope.root||row.id!==ref.id||row.rev!==ref.rev)stop();
      var decoded=await U.generationCodec.unpack(scope.epoch,path,row.bytes);
      if(decoded.type!=='proof'||decoded.path!==keyName||decoded.digest!==ref.digest||decoded.digest!==p.selection.terminalDigest||decoded.digest!==await digest(await evidence(p,p.selection)))stop();
    }
    async function progress(expectedId) {
      var p=await get();if(!p||expectedId&&p.id!==expectedId)stop();
      if(await store.getMeta('generation.coordinator.pending'))await c.recover();
      if(p.phase==='claiming') {await frozen(p,false);p=await save(p,Object.assign({},p,{phase:'claimed'}));}
      if(p.phase==='claimed')p=await stage(p);
      if(p.phase==='prepared') {
        var remote=await c.read(), s=p.selection;
        if(!remote.state.purge?.seal) {
          var prior=await frozen(p,false);
          await c.sealPurge(device,{id:p.id,intent:p.intent,rev:prior.rev,priorLive:p.basis.live,priorFrontier:p.basis.frontier,
            frontier:s.frontier,directory:s.directory,subject:s.subject,origin:s.origin.digest,fact:s.fact,markers:s.markerDigest,durable:true,verified:true});
        }
        await shield(p);p=await save(p,Object.assign({},p,{phase:'sealed'}));
      }
      if(p.phase==='sealed') {
        while(p.next<p.basis.holders.length)p=await settleHolder(p);
        await absence(p);
        var terminal=await evidence(p,p.selection), ref=await exact('proof','terminal-'+terminal.subject,terminal,'od',function () {return shield(p).then(Boolean);});
        p=await save(p,Object.assign({},p,{phase:'closing',terminal:ref}));
      }
      var row=await c.read(), expected={id:p.id,intent:p.intent,subject:p.selection.subject,proof:p.terminal};
      await confirmTerminal(p);
      if(row.state.purge) {
        var ready=await absence(p);
        await c.finishPurge(device,{id:p.id,intent:p.intent,subject:p.selection.subject,rev:ready.rev,terminal:p.terminal,verifiedAbsence:true,durable:true});
        row=await c.read();
      }
      if(row.state.purge||row.state.lastPurge?.subject===expected.subject&&!same(row.state.lastPurge,expected))stop();
      return Object.freeze({claim:{owner:owner(p.basis),origin:p.selection.origin,markers:p.selection.markers},terminal:p.terminal});
    }
    function acknowledge(receipt) {return lock(async function () {
      var p=await get(), name='applied-'+device+'-'+p?.selection?.subject;
      if(p?.phase!=='closing'||receipt?.device!==device||!receipt.id||!receipt.rev||!receipt.digest)stop();
      await confirmTerminal(p);
      var path=await U.generationCodec.address(scope.epoch,'proof',name), row=await read(path,8192), localProof=await store.getMeta('generation.applied.'+device+'.'+p.selection.subject);
      if(!row||row.id!==receipt.id||row.rev!==receipt.rev||row.root!==scope.root||row.path!==path||localProof?.digest!==receipt.digest)stop();
      var payload=await U.generationCodec.unpack(scope.epoch,path,row.bytes);
      if(payload.type!=='proof'||payload.path!==name||payload.digest!==receipt.digest||payload.digest!==await digest(localProof.receipt))stop();
      await save(p,null);return true;
    });}
    function review(basis,selection,held) {
      return (compound(basis)?U.generationPurgePlan.reviewGroup:U.generationPurgePlan.review)(r,selection,held);
    }
    return Object.freeze({pending:get,acknowledge:acknowledge,resume:function (expectedId) {return lock(function () {return progress(expectedId);});},start:function (reviewed,approve) {
      return lock(async function () {
        if(await get()||typeof approve!=='function'||!reviewed?.basis||!same(reviewed.basis.scope,binding))stop();
        var b=reviewed.basis, selection={note:b.node.slice(7,-5),revision:b.revision}, again=await review(b,selection);
        if(!same(reviewed,again)||await approve(again)!==true||!local())stop();
        if(!same(await r.requireAdmission(),r.registration))stop();
        var op=crypto.randomUUID().replace(/-/g,''), p={v:1,id:op,basis:b,intent:await digest([op,b]),phase:'claiming',selection:null,next:0,inFlight:null};
        await save(null,p);
        await c.claimPurge(device,{id:op,intent:p.intent,rev:b.coordinator,cohort:b.cohort,live:b.live,frontier:b.frontier,durable:true});
        return progress();
      });
    }});
  }
  U.generationPurge=Object.freeze({open:open,terminal:terminal,source:source});
})();
