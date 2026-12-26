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
