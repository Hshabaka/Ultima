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
