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
