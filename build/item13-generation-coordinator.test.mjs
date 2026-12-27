import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {webcrypto} from 'node:crypto';import {runInNewContext} from 'node:vm';
const codes=['generation-codec','onedrive','generation-frontier','generation-coordinator'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const claim='5'.repeat(32), inventory='6'.repeat(64), journal='7'.repeat(64), week=24*60*60*1000;
const account='fixture',root='fixture-root',epoch='1'.repeat(32),phone='2'.repeat(32),desktop='3'.repeat(32),pathKey='writer-coordinator';
const initial={version:'1'.repeat(32),id:'old-frontier-id',rev:'f-rev',digest:'4'.repeat(64)},
  published={version:'2'.repeat(32),id:'next-frontier-id',rev:'g-rev',digest:'5'.repeat(64)}, frontierDigest='8'.repeat(64);
const scope={account,root,epoch}, p={id:'4'.repeat(32),dispatch:'a'.repeat(64),device:phone};
async function setup({wrongWriteReply=false,serverTime=true}={}){
 let identity=account, allowed=true, current=null, rev=0, remoteOps=[], providerNow=Date.UTC(2026,11,26);
 const body=()=>({v:1,scope:[account,root,epoch],seq:0,active:[phone,desktop],tickets:[],retirement:null,liveDigest:'d'.repeat(64),frontier:initial});
 const U={fileSizePolicy:{},remoteTransport:{fail:(kind,msg)=>Object.assign(Error(msg),{kind}),sleep:async()=>{},retryAfter:()=>0},
   session:{add(x){this.r=x;},get(id){return this.r?.id===id?this.r:null;}},odAuth:{token:async()=> 'fixture',identity:()=>({id:identity}),signedIn:()=>true}};
 const reply=(obj,status=200)=>new Response(JSON.stringify(obj),{status});
 const fetch=async (address,opts)=>{
  const u=new URL(address);assert.equal(u.origin,'https://graph.microsoft.com');
  if(u.pathname.endsWith('/approot'))return reply({id:root,folder:{}});
  assert.ok(current);assert.ok(decodeURIComponent(u.pathname).includes(':'+current.path+':'));
  if(opts.method==='PUT') {
   remoteOps.push([opts.method,opts.headers['If-Match']]);
   if(opts.headers['If-Match']!=='r'+rev)return reply({},412);
   current={...current,bytes:opts.body};rev++;
   return reply({name:current.path.slice(1),eTag:'r'+rev,parentReference:{id:wrongWriteReply?'different':root}});
  }
  if(u.pathname.endsWith('/content'))return new Response(current.bytes);
  return reply({file:{},name:current.path.slice(1),size:current.bytes.length,eTag:'r'+rev,parentReference:{id:root}});
 };
 for(const code of codes)runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch});
 current=await U.generationCodec.pack(epoch,'control',pathKey,new TextEncoder().encode(JSON.stringify(body())));
 const transport={time:async()=>providerNow,operation:()=>webcrypto.randomUUID().replace(/-/g,''),read:(_s,path)=>U.od.readGenerationObject(root,path),transition:async(_s,path,expected,newBytes,_operation,guard)=>{
   await guard();remoteOps.push(['transition',expected]);if(expected!=='r'+rev)throw Error('stale transition');
   current=await U.generationCodec.pack(epoch,'control',pathKey,newBytes);rev++;
   if(wrongWriteReply)throw Error('not confirmed');
   /* Graph's write reply is the only current time the browser can read. */
   return Object.assign({},await U.od.readGenerationObject(root,path),{modified:serverTime?new Date(providerNow).toISOString():null,serverTime:serverTime?providerNow:null});
 }};
 const coordinator=await U.generationCoordinator.open(scope,async()=>allowed,transport);
 return {coordinator,remoteOps,advance:ms=>{providerNow+=ms;},switchAccount:()=>{identity='other';},cancelReview:()=>{allowed=false;},
   setServerTime:v=>{serverTime=v;},
   /* Seed the provider's coordinator object directly, for states a pass can leave behind. */
   seed:async weekly=>{const b=body();b.weekly=weekly;current=await U.generationCodec.pack(epoch,'control',pathKey,new TextEncoder().encode(JSON.stringify(b)));rev++;current={...current,rev:'r'+rev};}};
}
const card={id:'card',rev:'card-rev',digest:'1'.repeat(64)};
const deactivation=rev=>({rev,actor:card,target:card,cloudFirstOnReturn:true});
const verify=(outcome)=>({outcome,dispatch:p.dispatch,independentlyVerified:true,durablyRecorded:true});
const retirement=async c=>{const now=await c.read();return c.fenceRetirement(desktop,{subject:'b'.repeat(64),claim,inventory,journal,rev:now.rev,cohort:now.state.active,exactAppliedProofsVerified:true});};
test('actual app coordinator through isolated transition fixture holds unresolved exposed payloads even after deactivation',async()=>{
 const f=await setup(), c=f.coordinator;
 await c.reserve(p);await assert.rejects(c.canDispatch(p),/not admitted/);
 await c.expose(p,{dispatch:p.dispatch,durableExactPrepared:true});assert.equal(await c.canDispatch(p),true);
 await assert.rejects(c.deactivate(desktop,phone,deactivation('stale')),/not verified/);
 await c.deactivate(desktop,phone,deactivation((await c.read()).rev));
 await assert.rejects(c.canDispatch(p),/not active/);await assert.rejects(retirement(c),/no exact settled/);
 await assert.rejects(c.settle(p,verify('timed-out')),/unsettled/);
 await assert.rejects(c.settle(p,verify('all-results-confirmed')),/unsettled/);
 await assert.rejects(c.settle(p,verify('all-sessions-confirmed-cancelled')),/unsettled/);
 await assert.rejects(c.beginWeekly(desktop,claim),/cannot be started/);
 assert.equal((await c.read()).state.tickets[0].status,'exposed');
 assert.deepEqual(f.remoteOps.map(a=>a[1]),['r0','r1','r2']);
});
test('weekly retirement freezes the exact current cohort only when no writer is exposed',async()=>{
 const f=await setup(),c=f.coordinator;
 await c.deactivate(desktop,phone,deactivation((await c.read()).rev));
 await c.beginWeekly(desktop,claim);
 await assert.rejects(c.admit('5'.repeat(32),{epoch,exactCloudFirstInstalled:true,authoritativeCardVerified:true,noLegacyAutoImport:true}),/not verified/);
 await assert.rejects(c.reserve({...p,device:desktop}),/already pending/);
 await c.pinWeeklyInventory(desktop,claim,{inventory,exactComplete:true,durableJournal:true});
 const locked=await retirement(c);
 assert.deepEqual(Array.from(locked.state.retirement.cohort),[desktop]);
 await assert.rejects(c.reserve({...p,device:desktop}),/already pending/);
 assert.deepEqual(f.remoteOps.map(a=>a[1]),['r0','r1','r2','r3','r4']);
});
test('a crossed provider confirmation, revoked review or unverified rejoin does not grant dispatch',async()=>{
 let f=await setup({wrongWriteReply:true});await assert.rejects(f.coordinator.reserve(p),/not confirmed/);await assert.rejects(f.coordinator.canDispatch(p),/not admitted/);
 f=await setup();await assert.rejects(f.coordinator.admit('5'.repeat(32),{epoch,exactCloudFirstInstalled:true,authoritativeCardVerified:true,noLegacyAutoImport:false}),/not verified/);
 f.cancelReview();await assert.rejects(f.coordinator.reserve(p),/reviewed OneDrive generation changed/);assert.equal(f.remoteOps.length,0);
 f=await setup();f.switchAccount();await assert.rejects(f.coordinator.reserve(p),/reviewed OneDrive generation changed/);assert.equal(f.remoteOps.length,0);
});
test('the current catalog is changed only with an exact durable settlement of its exposed ticket',async()=>{
 const c=(await setup()).coordinator;await c.reserve(p);await c.expose(p,{dispatch:p.dispatch,durableExactPrepared:true});
 const correct={...verify('all-results-confirmed'),prior:'d'.repeat(64),priorVersion:null,frontier:initial,directory:'e'.repeat(64),version:p.id};
 await assert.rejects(c.settleCatalog(p,{...correct,prior:'f'.repeat(64)}),/catalog was not verified/);
 await assert.rejects(c.settleCatalog(p,{...correct,durablyRecorded:false}),/catalog was not verified/);
 assert.equal((await c.read()).state.liveDigest,correct.prior);
 const shown=await c.settleCatalog(p,correct);assert.equal(shown.state.liveDigest,correct.directory);
 assert.equal(shown.state.liveVersion,p.id);assert.equal(shown.state.tickets.length,0);
});


test('weekly coordination is provider-clock paced, pins one inventory and refuses unsafe second passes',async()=>{
 const f=await setup(), c=f.coordinator;
 assert.equal((await c.beginWeekly(desktop,claim)).due,true);
 await assert.rejects(c.beginWeekly(phone,'8'.repeat(32)),/cannot be started/);
 await assert.rejects(c.pinWeeklyInventory(desktop,claim,{inventory,exactComplete:false,durableJournal:true}),/not verified/);
 await c.pinWeeklyInventory(desktop,claim,{inventory,exactComplete:true,durableJournal:true});
 await assert.rejects(c.pinWeeklyInventory(desktop,claim,{inventory,exactComplete:true,durableJournal:true}),/not verified/);
 await retirement(c);
 await assert.rejects(c.finishWeekly(desktop,claim,{inventory,allDecisionsSettled:true,durableJournal:true}),/unsettled/);
 const staged={subject:'b'.repeat(64),claim,journal,rev:(await c.read()).rev,anchor:initial,digest:frontierDigest,independentlyVerified:true,durableJournal:true};
 const settled={subject:staged.subject,claim,journal,frontierDigest,permanentFrontier:true,allCopiesIndependentlyConfirmed:true,durableJournal:true};
 await assert.rejects(c.finishRetirement(desktop,settled),/not settled/);
 await assert.rejects(c.bindRetirementFrontier(desktop,{...staged,anchor:published}),/not verified/);
 const pinned=await c.bindRetirementFrontier(desktop,staged);
 assert.equal(pinned.state.frontier.digest,initial.digest);
 await assert.rejects(c.bindRetirementFrontier(desktop,{...staged,rev:pinned.rev}),/not verified/);
 await assert.rejects(c.finishRetirement(desktop,{...settled,journal:'9'.repeat(64)}),/not settled/);
 const done=await c.finishRetirement(desktop,settled);
 assert.equal(done.state.lastRetired.journal,journal);
 await c.finishWeekly(desktop,claim,{inventory,allDecisionsSettled:true,durableJournal:true});
 f.advance(-1);await assert.rejects(c.beginWeekly(desktop,claim),/time could not be verified/);
 f.advance(week);assert.equal((await c.beginWeekly(desktop,claim)).due,false);
 f.advance(1);assert.equal((await c.beginWeekly(desktop,'8'.repeat(32))).due,true);
});
test('terminal claim excludes writers and membership changes; catalog, frontier and terminal proof cannot skip their ordered fences',async()=>{
 const f=await setup(),c=f.coordinator,base=await c.read(),operation='9'.repeat(32), intent='a'.repeat(64);
 const start={id:operation,intent,rev:base.rev,cohort:base.state.active,live:[base.state.liveDigest,null],frontier:initial,durable:true};
 for(const invalid of [{rev:'stale'},{cohort:[phone]},{durable:false}])await assert.rejects(c.claimPurge(phone,{...start,...invalid}),/not reserved/);
 await c.reserve(p);await assert.rejects(c.claimPurge(phone,{...start,rev:(await c.read()).rev}),/not reserved/);
 await c.settle(p,verify('never-exposed'));
 await c.claimPurge(phone,{...start,rev:(await c.read()).rev});const held=await c.read();
 assert.equal(held.state.purge.seal,null);assert.equal(held.state.liveDigest,start.live[0]);
 for(const action of [()=>c.claimPurge(desktop,{...start,rev:held.rev}),()=>c.reserve(p),()=>c.deactivate(phone,desktop,deactivation(held.rev)),()=>c.beginWeekly(desktop,claim),()=>c.admit('f'.repeat(32),{epoch,revision:held.rev,directory:held.state.liveDigest,frontier:initial,exactCloudFirstInstalled:true,authoritativeCardVerified:true,noLegacyAutoImport:true})])await assert.rejects(action());
 const subject='b'.repeat(64),terminal={id:'proof-id',rev:'proof-rev',digest:'c'.repeat(64)}, directory='e'.repeat(64),frontier={...published,version:operation};
 const seal={id:operation,intent,rev:held.rev,priorLive:start.live,priorFrontier:initial,frontier,directory,subject,origin:'f'.repeat(64),fact:frontierDigest,markers:inventory,durable:true,verified:true};
 const finish={id:operation,intent,subject,rev:held.rev,terminal,durable:true,verifiedAbsence:true};
 await assert.rejects(c.finishPurge(phone,finish),/not settled/);
 for(const wrong of [{priorLive:[directory,null]},{frontier:published},{rev:'stale'},{verified:false},{intent:inventory}])await assert.rejects(c.sealPurge(phone,{...seal,...wrong}),/not verified/);
 await assert.rejects(c.sealPurge(desktop,seal),/not verified/);
 const sealed=await c.sealPurge(phone,seal);
 assert.equal(sealed.state.liveDigest,directory);assert.equal(sealed.state.liveVersion,operation);assert.equal(sealed.state.frontier.version,operation);
 assert.equal(sealed.state.purge.seal.subject,subject);assert.equal(sealed.state.lastPurge,undefined);
 for(const wrong of [{rev:held.rev},{verifiedAbsence:false},{terminal:{id:'proof-id',rev:'',digest:terminal.digest}},{subject:inventory}])await assert.rejects(c.finishPurge(phone,{...finish,rev:sealed.rev,...wrong}),/not settled/);
 const closed=await c.finishPurge(phone,{...finish,rev:sealed.rev});assert.equal(closed.state.purge,null);
 assert.deepEqual(JSON.parse(JSON.stringify(closed.state.lastPurge)),{id:operation,intent,subject,proof:terminal});
 await c.reserve(p);
});

test('another admitted device can release only the exact unexposed weekly pass, preserving the permanent frontier',async()=>{
 const c=(await setup()).coordinator;
 await c.beginWeekly(desktop,claim);
 const before=await c.read();
 await c.pinWeeklyInventory(desktop,claim,{inventory,exactComplete:true,durableJournal:true});
 await assert.rejects(c.releaseUnexposedWeekly(phone,{claim,rev:before.rev}),/cannot be released/);
 const staged=await retirement(c);
 const after=await c.releaseUnexposedWeekly(phone,{claim,rev:staged.rev});
 assert.deepEqual(after.state.frontier,before.state.frontier);
 assert.equal(after.state.retirement,null);assert.equal(after.state.weekly.pending,null);assert.equal(after.state.weekly.cancelled,claim);
 await assert.rejects(c.bindRetirementFrontier(desktop,{claim,subject:'b'.repeat(64),journal,rev:staged.rev,anchor:initial,digest:frontierDigest,independentlyVerified:true,durableJournal:true}),/not verified/);
 await c.reserve(p);
});

test('weekly release refuses both possible exposure and a completed removal',async()=>{
 const c=(await setup()).coordinator;await c.beginWeekly(desktop,claim);
 await c.pinWeeklyInventory(desktop,claim,{inventory,exactComplete:true,durableJournal:true});
 const staged=await retirement(c),subject='b'.repeat(64);
 const guarded=await c.bindRetirementFrontier(desktop,{claim,subject,journal,rev:staged.rev,anchor:initial,digest:frontierDigest,independentlyVerified:true,durableJournal:true});
 await assert.rejects(c.releaseUnexposedWeekly(phone,{claim,rev:guarded.rev}),/cannot be released/);
 const settled=await c.finishRetirement(desktop,{claim,subject,journal,frontierDigest,permanentFrontier:true,allCopiesIndependentlyConfirmed:true,durableJournal:true});
 await assert.rejects(c.releaseUnexposedWeekly(phone,{claim,rev:settled.rev}),/cannot be released/);
 assert.equal((await c.read()).state.weekly.pending.id,claim);
});

test('a stale preflight revision never acquires the shared weekly write fence',async()=>{
 const c=(await setup()).coordinator, preflight=await c.weeklyDue(desktop);
 assert.equal((await c.read()).state.weekly,undefined);
 await c.deactivate(desktop,phone,deactivation(preflight.revision));
 await assert.rejects(c.beginWeekly(desktop,claim,preflight.revision),/cannot be started/);
 assert.equal((await c.read()).state.weekly,undefined);
});

test('the weekly claim takes its time only from its own write reply, releases a not-due claim in the same pass, abandons a claim left without a time, and admits one claimant',async()=>{
 const f=await setup({serverTime:false}),c=f.coordinator;
 await c.deactivate(desktop,phone,deactivation((await c.read()).rev));
 /* No readable time in the write reply: no pass may start, nothing may be recorded as one, and the
    claim that carried no time is released before the hold so it cannot block a later pass. */
 await assert.rejects(c.beginWeekly(desktop,claim),/time could not be verified/);
 let weekly=(await c.read()).state.weekly;
 assert.equal(weekly.pending,null);assert.equal(weekly.cancelled,claim);assert.equal(weekly.last,null);
 /* The reply now carries the server time: the leftover claim is abandoned and a fresh one proceeds. */
 f.setServerTime(true);
 await c.beginWeekly(desktop,'8'.repeat(32));
 weekly=(await c.read()).state.weekly;
 assert.equal(weekly.pending.id,'8'.repeat(32));assert.equal(weekly.pending.at,Date.UTC(2026,11,26));assert.equal(weekly.cancelled,claim);
 /* One winner: another admitted device cannot claim while this claim stands. */
 await assert.rejects(c.beginWeekly(desktop,'9'.repeat(32)),/cannot be started/);
 /* The configured cadence has not passed since the last completed pass: the claim is released in
    that same pass and nothing is recorded as a pass. */
 const last=Date.UTC(2026,11,26)-60*60*1000;
 await f.seed({last:last,pending:null});
 const outcome=await c.beginWeekly(desktop,'7'.repeat(32));
 assert.equal(outcome.due,false);
 weekly=(await c.read()).state.weekly;
 assert.equal(weekly.pending,null);assert.equal(weekly.cancelled,'7'.repeat(32));assert.equal(weekly.last,last);
});
