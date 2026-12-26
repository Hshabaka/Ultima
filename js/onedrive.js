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
    /* Provider time gates the weekly claim only. Missing browser-readable evidence never supplies a clock. */
    generationProviderTime: async function (account,root,id,check) {
      if(typeof id!=='string'||!id||typeof check!=='function') throw fail('device-hold','The OneDrive clock scope was not verified.');
      await generationGuardScope(account,root,check,'provider-time');
      var res=await get('https://graph.microsoft.com/v1.0/me/drive/items/'+encodeURIComponent(id)+'?$select=id,parentReference,file');
      var server=res.headers.get('Date'), body=await res.json(), ms=Date.parse(server);
      if(body?.id!==id||body.parentReference?.id!==root||!body.file||!server||!Number.isSafeInteger(ms)||new Date(ms).toUTCString()!==server)
        throw fail('device-hold','A current OneDrive clock is unavailable. No weekly pass was started.');
      await generationGuardScope(account,root,check,'provider-time');return ms;
    },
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
      return saved;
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
