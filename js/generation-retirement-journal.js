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
