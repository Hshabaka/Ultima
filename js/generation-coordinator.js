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
