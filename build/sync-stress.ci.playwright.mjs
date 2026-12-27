/* Real IndexedDB and Web Locks, disposable contexts, in-memory provider accounts. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE);assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const sample='data:audio/webm;base64,GkXfo3N5bnRoZXRpYw==';
function deferred(){let finish;const promise=new Promise(r=>{finish=r;});return {promise,finish};}
function fixture(){
 const copies={od:new Map(),dbx:new Map()},ids={od:'fixture-one',dbx:'fixture-two'},calls=[];let seq=0,hook=()=>null;
 async function io(provider,...args){
  const [operation,path,text,rev]=args, rows=copies[provider];
  calls.push({provider,operation,path,text,rev});
  const decision=hook(provider,operation,path,text,rev);if(decision?.gate)await decision.gate.promise;
  if(decision?.before)return {error:decision.before};
  if(operation==='list')return {value:{entries:[...rows.entries()].filter(([p])=>p.startsWith('/nodes/')).map(([path,r])=>({path,tag:'file',rev:r.rev,modified:r.modified})),cursor:`next-${provider}`,full:false}};
  const row=rows.get(path);
  if(operation==='meta')return {value:row||null};
  if(operation==='download')return row?{value:decision?.download||row}:{error:'notfound'};
  if(operation==='remove')return {error:'forbidden-in-fixture'};
  if(operation!=='upload')throw new Error(`Unexpected mock operation ${operation}`);
  if((row?.rev||null)!==(rev||null))return {error:'conflict'};
  const next={rev:`${provider}-${++seq}`,text,path:decision?.wrongPath?'/other'+path:path,pathExact:!decision?.wrongPath,modified:new Date(Date.UTC(2026,11,24)+1000*seq).toISOString()};
  rows.set(path,next);
  return decision?.after?{error:decision.after}:{value:next};
 }
 return {copies,ids,calls,io,policy:fn=>{hook=fn;}};
}
async function pages(f){
 const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 await installPostEnrollmentFixture(c);
 await installLegacyGenerationStub(c);
 const network=[];
 await c.route('**/*',r=>{
  const req=r.request(),url=new URL(req.url());
  if(url.origin===base.origin&&req.method()==='GET')return r.continue();
  network.push({origin:url.origin,method:req.method()});return r.abort();
 });
 const errors=[];
 for(const label of ['a','b']){
  const p=await c.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('fixtureIO',(provider,args)=>f.io(provider,...args));
  await p.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');});
  await p.goto(base.href,{waitUntil:'domcontentloaded'});
  await p.getByRole('heading',{name:'Sign in to Ultima',exact:true}).waitFor();
  await p.evaluate(ids=>{
   const U=Ultima, provider=name=>{
    const identity=()=>({id:localStorage.getItem(`fixture.identity.${name}`)||ids[name],email:`${ids[name]}@example.invalid`});
    /* The provider holds no generation objects: the typed control read answers like Graph does. */
    const api={reviewRoot:async()=>'fixture-approot',readGenerationObject:async()=>null};
    for(const op of ['list','meta','upload','download','remove'])api[op]=async(...args)=>{
     const result=await fixtureIO(name,[op,...args]);
     if(result.error){
      if(result.error==='limit')setTimeout(()=>{window.fixtureLimitDelivered=true;},0);
      throw Object.assign(new Error(`Synthetic ${result.error}`),{kind:result.error});
     }
     return result.value;
    };
    return {id:name,name:name==='od'?'OneDrive':'Dropbox',api,auth:{signedIn:()=>true,identity,account:identity,fresh:()=>true}};
   };
   const stores=['od','dbx'].map(provider);
   U.session.active=()=>stores;U.session.get=id=>stores.find(x=>x.id===id);U.runSync=()=>Promise.resolve();
   // This marker is read only by sync proof code; no real provider auth is used.
   for(const id of Object.keys(ids))localStorage.setItem(`ultima.${id}.token`,'fixture-session');
  },f.ids);
  if(label==='a')c.a=p;else c.b=p;
 }
 return {c,a:c.a,b:c.b,network,errors};
}
const title=x=>JSON.parse(x.text).title;
const open=(p,id,name)=>p.evaluate(([id,name])=>Ultima.tree.createFromDraft(id,{title:name}),[id,name]);
const edit=(p,id,name)=>p.evaluate(([id,name])=>Ultima.tree.patch(id,{title:name}),[id,name]);
const state=(p,id)=>p.evaluate(async id=>{
 const r=await Ultima.store.get(`/nodes/${id}.json`);
 return {title:JSON.parse(r.content).title,version:r.v,seen:r.sv,revision:r.revs,dirty:r.dirty,conflict:r.conflict,uploading:r.uploading||null};
},id);
const run=p=>p.evaluate(async()=>{await Ultima.sync.run();return {phase:Ultima.sync.status.phase,kind:Ultima.sync.status.kind,status:Ultima.sync.status.providerErrors};});
const uploads=(f,p,path)=>f.calls.filter(c=>c.provider===p&&c.operation==='upload'&&c.path===path);
const log=(test,x)=>console.log(JSON.stringify({test,...x}));
const limit=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,j)=>{timer=setTimeout(()=>j(new Error('Synthetic gate not reached')),8000);})]);}finally{clearTimeout(timer);}};
try{
 {
  const f=fixture(),{c,a,b,network,errors}=await pages(f),id='stress-delayed-ack',path=`/nodes/${id}.json`;
  const reached=deferred(),ack=deferred();
  try{
   await open(a,id,'Version one');
   let blocked=false;
   f.policy((p,op,pth)=>{if(p==='od'&&op==='upload'&&pth===path&&!blocked){blocked=true;reached.finish();return {gate:ack};}});
   const syncing=run(a);await limit(reached.promise);
   await edit(b,id,'Version two');
   const pending=await state(b,id);assert.equal(pending.title,'Version two');assert.equal(pending.dirty,true);
   ack.finish();await syncing;
   const after=await state(b,id);
   assert.equal(after.title,'Version two');assert.equal(after.dirty,true);assert.notEqual(after.seen.od,after.version);assert.equal(after.seen.dbx,after.version);
   assert.equal(title(f.copies.od.get(path)),'Version one');assert.equal(title(f.copies.dbx.get(path)),'Version two');
   await run(b);const done=await state(a,id);
   assert.equal(done.dirty,false);assert.equal(done.seen.od,done.version);assert.equal(done.seen.dbx,done.version);
   assert.equal(title(f.copies.od.get(path)),'Version two');assert.equal(uploads(f,'od',path).length,2);assert.equal(uploads(f,'dbx',path).length,1);
   assert.equal(uploads(f,'od',path)[1].rev,after.revision.od);
   assert.equal(f.calls.filter(x=>x.operation==='remove').length,0);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   log('delayed provider ack with newer edit in second tab',{passed:true,localTitle:done.title,version:done.version,odUploads:2,dbxUploads:1,verifiedVersionGuard:true});
  }finally{ack.finish();await c.close();}
 }
 {
  const f=fixture(),{c,a,b,network,errors}=await pages(f),id='stress-lost-response',path=`/nodes/${id}.json`;
  try{
   await open(a,id,'One logical remote file');
   let lost=false;f.policy((p,op,pth)=>{if(p==='od'&&op==='upload'&&pth===path&&!lost){lost=true;return {after:'network'};}});
   const first=await run(a);assert.equal(first.kind,'network');assert.equal(first.status[0].name,'OneDrive');
   const awaiting=await state(a,id);assert.equal(awaiting.dirty,true);assert.equal(awaiting.seen.dbx,awaiting.version);assert.notEqual(awaiting.seen.od,awaiting.version);assert.ok(f.copies.od.get(path));
   const second=await run(b),done=await state(b,id);
   assert.equal(second.phase,'idle');assert.equal(done.dirty,false);assert.ok(!done.conflict);
   assert.equal(done.revision.od,f.copies.od.get(path).rev);assert.equal(done.uploading,null);
   assert.equal(uploads(f,'od',path).length,1);assert.equal(uploads(f,'dbx',path).length,1);
   assert.equal(f.calls.filter(x=>x.operation==='remove').length,0);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   log('remote commit but response lost',{passed:true,reconciledOnPull:true,odUploads:1,dbxUploads:1,localTitle:done.title});
  }finally{await c.close();}
 }
 {
  const f=fixture(),{c,a,b,network,errors}=await pages(f),id='stress-recording',sound=`/records/${id}.webm`;
  try{
   await a.evaluate(({sample,id})=>Ultima.store.addQueue({nid:id,data:sample}),{sample,id});
   let fail=true;f.policy((p,op,pth)=>p==='od'&&op==='upload'&&pth===sound&&fail?{before:'network'}:null);
   await a.evaluate(()=>Ultima.audio.flush());
   const checkQueue=()=>b.evaluate(async id=> (await Ultima.store.queueAll()).filter(x=>x.nid===id),id);
   const waiting=await checkQueue();assert.equal(waiting.length,1);assert.equal(waiting[0].data,sample);
   assert.equal(f.copies.dbx.get(sound).text,sample);assert.equal(f.copies.od.has(sound),false);
   fail=false;await Promise.all([a.evaluate(()=>Ultima.audio.flush()),b.evaluate(()=>Ultima.audio.flush())]);
   assert.deepEqual(await checkQueue(),[]);
   assert.equal(f.copies.od.get(sound).text,sample);assert.equal(f.copies.dbx.get(sound).text,sample);
   assert.equal([...f.copies.od.keys()].filter(p=>p.endsWith('.webm')).length,1);assert.equal([...f.copies.dbx.keys()].filter(p=>p.endsWith('.webm')).length,1);
   assert.equal(f.calls.filter(x=>x.operation==='remove').length,0);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   log('queued recording survives one-provider connectivity failure and resumes across two tabs',{passed:true,waitingRetainedDuringFailure:true,logicalCopiesPerProvider:1,partiallySuccessfulProviderVerified:true});
  }finally{await c.close();}
 }
 {
  const f=fixture(),{c,a,b,network,errors}=await pages(f),reached=deferred(),stopOne=deferred(),finishRest=deferred();
  let started=0,manage=true;
  try{
   const ids=Array.from({length:9},(_,i)=>`stress-throttle-${i}`);
   for(const id of ids)await open(a,id,`Synthetic note ${id}`);
   f.policy((p,op)=>{
    if(!manage||p!=='od'||op!=='upload')return null;
    const n=++started;
    if(n===4)reached.finish();
    return n===1?{gate:stopOne,before:'limit'}:{gate:finishRest};
   });
   const syncing=run(a);await limit(reached.promise);
   assert.equal(started,4,'only four OneDrive uploads start in the first batch');
   stopOne.finish();
   // The next task runs after the real error handler has consumed the rejected Promise.
   await a.waitForFunction(()=>window.fixtureLimitDelivered===true);
   finishRest.finish();
   const waiting=await syncing;assert.equal(waiting.kind,'limit');assert.equal(started,4);
   assert.equal(f.copies.od.size,3);assert.equal(f.copies.dbx.size,9);
   const observed=await Promise.all(ids.map(id=>state(b,id)));assert.equal(observed.filter(r=>r.dirty).length,6);
   manage=false;const recovered=await run(b);assert.equal(recovered.phase,'idle');
   assert.equal(f.copies.od.size,9);assert.equal(f.copies.dbx.size,9);
   assert.equal(f.calls.filter(x=>x.operation==='upload'&&x.provider==='od').length,10);
   assert.equal(f.calls.filter(x=>x.operation==='upload'&&x.provider==='dbx').length,9);
   assert.ok((await Promise.all(ids.map(id=>state(a,id)))).every(r=>!r.dirty));
   assert.equal(f.calls.filter(x=>x.operation==='remove').length,0);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   log('provider-wide throttling with a mixed in-flight batch',{passed:true,boundedInFlight:4,healthyProviderFinished:9,onlyMissingCopiesRetried:6});
  }finally{stopOne.finish();finishRest.finish();await c.close();}
 }
 {
  const f=fixture(),{c,a,b,network,errors}=await pages(f),id='stress-account-boundary',path=`/nodes/${id}.json`;
  try{
   await open(a,id,'Bound initial copy');await run(a);
   await b.evaluate(()=>localStorage.setItem('fixture.identity.od','synthetic-wrong-account'));
   await edit(b,id,'Local edit after switch');const before=f.calls.length;
   await run(b);const done=await state(a,id);
   assert.equal(f.calls.slice(before).filter(x=>x.provider==='od').length,0);
   assert.equal((await a.evaluate(()=>Ultima.store.getMeta('guard.od'))).kind,'account');
   assert.equal(done.title,'Local edit after switch');assert.equal(done.dirty,true);
   assert.equal(title(f.copies.dbx.get(path)),'Local edit after switch');assert.equal(title(f.copies.od.get(path)),'Bound initial copy');
   assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   log('different provider account with local changes',{passed:true,wrongAccountRequests:0,healthyProviderUpdated:true,localEditPreserved:true});
  }finally{await c.close();}
 }
}finally{await browser.close();}
