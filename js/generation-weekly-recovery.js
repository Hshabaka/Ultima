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
