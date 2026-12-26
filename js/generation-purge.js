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
