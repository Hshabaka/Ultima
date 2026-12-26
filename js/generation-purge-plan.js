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
