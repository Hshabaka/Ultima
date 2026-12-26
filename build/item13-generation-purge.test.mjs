import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {webcrypto} from 'node:crypto';import {runInNewContext} from 'node:vm';
const scripts=['generation-codec','generation-frontier','generation-directory','generation-coordinator','generation-marker','generation-origin','generation-purge-plan','generation-purge'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const account='fixture',root='fixture-root',epoch='1'.repeat(32),device='2'.repeat(32),proofKey='generation.purge.pending';
const node='fixtureborn1',peer='fixturepeer1',path='/nodes/'+node+'.json',peerPath='/nodes/'+peer+'.json';
const enc=new TextEncoder(),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function fixture(mode){
 const objects=new Map(),meta=new Map(),events=[],catalogs=new Map();let serial=0,coordinator,allow=true,lost=false,canRead=true;
 const scope={account,root,epoch,coordinator:'exact-coordinator',cutover:{backupAccounts:[]}}, store={getMeta:async k=>structuredClone(meta.get(k)),changeGenerationDispatch:async(k,b,a,g)=>{
   assert.ok(same(meta.get(k)??null,b));assert.equal(g(),true);events.push(['journal',a?.phase,a?.inFlight,a?.next]);if(a)meta.set(k,structuredClone(a));else meta.delete(k);return a;
 }};
 const od={auth:{signedIn:()=>true,identity:()=>({id:account})},api:{putGenerationStage:(_r,_e,t,p,b,g)=>stage(t,p,b,g),readGenerationObject:async(_r,p)=>objects.get(p)??null,
   generationInventory:async(_a,_r,_e,g)=>{assert.equal(await g(),true);return [...objects.values()].filter(o=>o.kind!=='control').map(o=>({path:o.path,id:o.id,rev:o.rev,size:o.bytes.length}));},
   purgeGenerationHolder:async(item,check)=>{
     assert.equal(await check(item,'before'),true);await U.generationPurgePlan.checkHolder(item,objects.get(item.path));
     const current=await coordinator.read(),j=meta.get(proofKey);assert.ok(current.state.purge.seal);assert.equal(j.inFlight,j.next);
     assert.equal(await check(item,'delete'),true);events.push(['delete',item.id]);
     if(mode!=='unsettled'||lost)objects.delete(item.path);
     if(mode==='late'&&!events.some(e=>e[0]==='late')) {
       const extra=await version('8'.repeat(32),false);events.push(['late',extra.first[2]]);
     }
     if(['lost','unsettled'].includes(mode)&&!lost){lost=true;throw Error('lost response');}
     await assert.rejects(check(item,'delete'),/pending/);
     return true;
   },
   confirmGenerationHolderAbsent:async(item,check)=>{assert.equal(await check(item,'readback'),true);events.push(['readback',item.id]);return canRead&&!objects.has(item.path)&&![...objects.values()].some(o=>o.id===item.id);}
 }};
 const U={session:{get:k=>k==='od'?od:null},generationRuntime:{mounted:()=>allow},tree:{path:k=>'/nodes/'+k+'.json',parse:o=>({node:JSON.parse(o.content)})},format:{isNewer:()=>false},
  generationCloud:{list:async(_r,idx)=>{if(catalogs.has(idx.digest))return catalogs.get(idx.digest);return U.generationDirectory.inspect(epoch,'live',idx.digest,async p=>objects.get(p),idx.version);},materialize:async(_r,row)=>({content:JSON.stringify({id:row.path===path?node:peer,deleted:row.path===path})})}};
 for(const code of scripts)runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,navigator:{locks:{request:async(_n,_o,fn)=>fn({})}}});
 async function stage(type,key,bytes,guard){
   if(guard)assert.equal(await guard(),true);const p=await U.generationCodec.pack(epoch,type,key,bytes),prior=objects.get(p.path);
   if(prior){assert.ok(same(Array.from(prior.bytes),Array.from(p.bytes)));return prior;}
   if(type==='proof'&&key.startsWith('terminal-'))assert.equal([...objects.values()].filter(o=>o.kind==='versioned-payload').length,0);
   const i=++serial,saved={...p,root,id:'item-'+i,rev:'rev-'+i,kind:type};objects.set(p.path,saved);events.push(['stage',type,key]);return saved;
 }
 async function version(v,deleted){const key=U.generationCodec.versionedKey(path,v),b=enc.encode(JSON.stringify({id:node,deleted})),s=await stage('versioned-payload',key,b),loaded=await U.generationCodec.unpack(epoch,s.path,s.bytes);return {first:[v,s.path,s.id,s.rev,loaded.digest],row:{path,target:s.path,rev:s.rev,size:b.length,digest:loaded.digest,version:v,birth:[device,'proof-id','proof-rev','3'.repeat(64)]}};}
 const a=await version('4'.repeat(32),false),b=await version('5'.repeat(32),true);
 b.row.history=await U.generationOrigin.stageHistory(scope,a.row,b.row,objects.get(b.row.target),a.first,async()=>true,od.api);
 U.generationOrigin={...U.generationOrigin,verify:async()=>a};
 const anchor=(await U.generationFrontier.stage(scope,epoch,null,null,{source:async p=>objects.get(p),put:(k,bytes)=>stage('proof',k,bytes)},async()=>true)).anchor;
 const live='f'.repeat(64),other=await U.generationCodec.address(epoch,'payload',peerPath);
 catalogs.set(live,[b.row,{path:peerPath,target:other,rev:'peer-rev',size:9,digest:'e'.repeat(64)}]);
 let state={v:1,scope:[account,root,epoch],seq:0,active:[device],tickets:[],retirement:null,liveDigest:live,frontier:anchor}, rev=0;
 const transport={read:async()=>({...await U.generationCodec.pack(epoch,'control','writer-coordinator',enc.encode(JSON.stringify(state))),rev:'coordinator-'+rev,root}),
   operation:()=>webcrypto.randomUUID().replace(/-/g,''),transition:async(_s,_p,v,bytes,_op,guard)=>{
     assert.equal(v,'coordinator-'+rev);await guard();const next=JSON.parse(new TextDecoder().decode(bytes));
     const phase=next.purge?.seal?'seal':next.purge?'claim':'close';events.push(['coordinator',phase]);
     if(next.lastPurge){assert.ok(meta.get(proofKey)?.terminal);assert.equal([...objects.values()].filter(o=>o.kind==='versioned-payload').length,0);}
     state=next;rev++;if(mode===phase&&!lost){lost=true;throw Error('lost coordinator '+phase);}return transport.read();
   }};
 coordinator=await U.generationCoordinator.open(scope,async()=>allow,transport);
 const registration={id:'card',rev:'exact-card'},runtime={scope,od,device,registration,requireAdmission:async()=>registration,workspace:{store},coordinator,current:()=>allow};
 async function receipt() {
   const p=meta.get(proofKey), subject=p.selection.subject, row={v:2,scope:[account,root,epoch],device,subject,origin:p.selection.origin.digest,outcome:'applied',components:p.basis.components};
   const found=await stage('proof','applied-'+device+'-'+subject,enc.encode(JSON.stringify(row)));
   const digest=(await U.generationCodec.unpack(epoch,found.path,found.bytes)).digest;
   meta.set('generation.applied.'+device+'.'+subject,{receipt:row,digest});return {device,id:found.id,rev:found.rev,digest};
 }
 return {receipt,terminal:async(result,edit={})=>{
   const o=objects.get(result.claim.origin.path),t=objects.get(result.terminal.path), d=await U.generationCodec.unpack(epoch,t.path,t.bytes);
   const value=JSON.parse(new TextDecoder().decode(d.bytes));
   if(edit.corrupt){const p=await U.generationCodec.pack(epoch,'proof',d.path,enc.encode(JSON.stringify({...value,intent:'9'.repeat(64)})));objects.set(t.path,{...t,bytes:p.bytes});}
   const origin=await U.generationCodec.unpack(epoch,o.path,o.bytes), current=await coordinator.read();
   return U.generationPurge.terminal(runtime,{record:JSON.parse(new TextDecoder().decode(origin.bytes)),rev:current.rev,cohort:current.state.active,subject:value.subject,origin:origin.digest,components:value.components});
 },open:()=>U.generationPurge.open(runtime),review:()=>U.generationPurgePlan.review(runtime,{note:node,revision:b.row.rev}),events,coordinator,canRead:x=>{canRead=x;}};
}
test('terminal purge selects the permanent fence and new catalog, records exact absence and closes with an immutable typed proof',async()=>{
 const f=await fixture(), controller=f.open(), proposal=await f.review();
 await assert.rejects(controller.start(proposal,async()=>false),/pending/);assert.equal(await controller.pending(),null);
 const result=await controller.start(proposal,async()=>true);
 assert.equal(result.claim.markers.length,1);assert.equal((await controller.pending()).phase,'closing');
 await assert.rejects(controller.acknowledge({device}),/pending/);
 const receipt=await f.receipt();await assert.rejects(controller.acknowledge({...receipt,rev:'wrong'}),/pending/);
 assert.equal((await controller.pending()).phase,'closing');
 assert.equal(await controller.acknowledge(receipt),true);assert.equal(await controller.pending(),null);
 const steps=f.events.map(e=>e.join(':')), firstDelete=steps.findIndex(s=>s.startsWith('delete:')),terminal=steps.findIndex(s=>s.startsWith('stage:proof:terminal-'));
 assert.ok(steps.indexOf('journal:claiming::0')<steps.indexOf('coordinator:claim'));
 assert.ok(steps.indexOf('coordinator:seal')<firstDelete);assert.ok(firstDelete<terminal);assert.ok(terminal<steps.indexOf('coordinator:close'));
 assert.equal(f.events.filter(x=>x[0]==='delete').length,2);
 const checked=await f.terminal(result);assert.equal(checked.binding,result.terminal.digest);assert.equal(checked.local[0].copies.length,2);
 assert.ok(checked.local[0].copies.every(x=>/^[a-f0-9]{64}$/.test(x.digest)&&!('text' in x)));
 await assert.rejects(f.terminal(result,{corrupt:true}),/could not be verified/);
});
test('terminal purge reload adopts a lost successful delete by immutable readback and never reissues an unresolved dispatch',async()=>{
 for(const mode of ['lost','unsettled']){
   const f=await fixture(mode), c=f.open(),proposal=await f.review();await assert.rejects(c.start(proposal,async()=>true),/lost response/);
   assert.equal((await c.pending()).inFlight,0);assert.equal((await f.coordinator.read()).state.lastPurge,undefined);
   f.canRead(false);await assert.rejects(f.open().resume(),/pending/);f.canRead(true);
   if(mode==='lost'){await f.open().resume();assert.equal((await c.pending()).phase,'closing');assert.equal(f.events.filter(e=>e[0]==='delete').length,2);}
   else {await assert.rejects(f.open().resume(),/pending/);assert.equal(f.events.filter(e=>e[0]==='delete').length,1);assert.equal((await c.pending()).inFlight,0);assert.equal((await f.coordinator.read()).state.lastPurge,undefined);}
 }
});

test('the final source census holds without terminal proof when a new typed holder appears outside the original frozen identities',async()=>{
 const f=await fixture('late'), c=f.open();
 await assert.rejects(c.start(await f.review(),async()=>true),/No further removals/);
 assert.equal((await c.pending()).next,2);assert.equal((await f.coordinator.read()).state.lastPurge,undefined);
 assert.equal(f.events.filter(e=>e[0]==='delete').length,2);
 await assert.rejects(f.open().resume(),/No further removals/);
 assert.equal(f.events.filter(e=>e[0]==='delete').length,2);
});
test('lost applied coordinator claim, atomic selection or closure is recovered without replaying that phase',async()=>{
 for(const phase of ['claim','seal','close']){
   const f=await fixture(phase),c=f.open();
   await assert.rejects(c.start(await f.review(),async()=>true),new RegExp('lost coordinator '+phase));
   await f.open().resume();assert.equal((await c.pending()).phase,'closing');
   for(const step of ['claim','seal','close'])assert.equal(f.events.filter(e=>e[0]==='coordinator'&&e[1]===step).length,1);
 }
});
