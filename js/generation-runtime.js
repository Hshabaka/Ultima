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
