/* Durable origin observations are never global retirement authority. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from '../fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE), shots = process.env.SHOTS;
assert.equal(base.hostname, '127.0.0.1');
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
async function device(env, phone) {
 const viewport = phone ? {width:390,height:820} : {width:1280,height:800};
 const ctx = await browser.newContext({viewport, isMobile:phone, hasTouch:phone, serviceWorkers:'block', reducedMotion:'reduce'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*', r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(id=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   localStorage.setItem('ultima.'+id+'.account',JSON.stringify({id:'fixture',email:'replica@fixture.invalid'}));
   if(id==='dbx')localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-paired',exp:Date.now()+3600000,account:{id:'paired-fixture',email:'onedrive@fixture.invalid'}}));
 },env.id);
 await ctx.exposeBinding('replicaStore', (_,provider,verb,path,text,rev)=>{
   const files=provider===env.id?env.files:env.authority;
   assert.ok(files,'unexpected replica provider');
   const old=files.get(path);
   env.log.push({phone,provider,verb,path});
   if(verb==='root')return env.root || 'fixture-approot';
   if(env.offline===phone) return {kind:'network'};
   if(verb==='list') return {full:true,entries:[...files].filter(([p])=>p.endsWith('.json')).map(([path,value])=>({tag:'file',path,rev:value.rev}))};
   if(verb==='meta') return old ? {rev:old.rev} : null;
   if(verb==='download') return old || {kind:'notfound'};
   if(verb==='upload') {
     if((old?.rev??null)!==rev)return {kind:'conflict'};
     const next={text,rev:'r'+(++env.seq)};files.set(path,next);return {rev:next.rev};
   }
   if(verb==='remove') {
     if(!old) return {kind:'notfound'};
     if(old.rev!==rev) return {kind:'conflict'};
     if(env.hold===path) return {kind:'network'};
     files.delete(path);return {};
   }
   throw Error('Unexpected transport call');
 });
 const page = await ctx.newPage(); page.setDefaultTimeout(6000); const errors=[];
 page.on('pageerror', e=>errors.push(e.message));
 await page.goto(base.href); await page.locator('#signin.on').waitFor();
 const configure=()=>page.evaluate(async id=>{
   const U=Ultima;
   U.devices.replicaScope=()=>({id:'4'.repeat(32),scope:'proof-fixture-pair'});
   U.session.get('od').api.reviewRoot=()=>replicaStore('od','root',null,null,null);
   U.runSync=()=>{}; // Only explicitly tested sync cycles run against the fixture.
   for(const provider of (id==='dbx'?['dbx','od']:[id])){
     const R=U.session.get(provider),identity=provider===id?{id:'fixture',email:'replica@fixture.invalid'}:{id:'paired-fixture',email:'onedrive@fixture.invalid'};
     R.auth.signedIn=()=>true;R.auth.identity=()=>identity;
     await U.store.setMeta('account.'+provider,identity);
     for(const verb of ['list','meta','download','upload','remove']) R.api[verb]=async(path,text,rev,guard)=>{
       const confirm=verb==='remove'?rev:guard;
       if(typeof confirm==='function')await confirm();
       const result=await replicaStore(provider,verb,path??null,verb==='upload'?text:null,verb==='remove'?text:rev??null);
       if(result?.kind)throw Object.assign(Error(result.kind),{kind:result.kind});return result;
     };
   }
 },env.id);
 await configure();
 return {page,ctx,errors,configure};
}

const path='/nodes/fixture-root.json', audio='/records/fixture-child.webm';
const purge=p=>p.evaluate(()=>Ultima.bin.purge('fixture-root'));
const state=p=>p.evaluate(async()=>({job:await Ultima.store.getMeta('purge.fixture-root'),
 origin:await Ultima.store.listMeta('deletion.origin-bound.'),replica:await Ultima.store.listMeta('deletion.applied.'),queue:await Ultima.store.queueAll()}));
try{
 for(const [id,mode] of [['od','resume'],['dbx','resume'],['od','late-audio'],['od','changed-claim'],['od','changed-folder'],['od','legacy-started']]){
  const env={id,files:new Map(),authority:id==='dbx'?new Map():null,seq:0,log:[],offline:null,hold:path};
  const {page:p,ctx,configure,errors}=await device(env,true);
  await p.evaluate(async()=>{
   const U=Ultima;
   await U.tree.createFromDraft('fixture-root',{title:'Synthetic origin'});
   await U.tree.createFromDraft('fixture-child',{title:'Synthetic recording',parent:'fixture-root',a:{dur:1}});
   await U.tree.createFromDraft('fixture-keep',{title:'Keep this'});
   await U.tree.remove('fixture-root');await U.sync.run();
  });
  for(const r of [env.files,env.authority].filter(Boolean))r.set(audio,{rev:'audio-before',text:'data:audio/webm;base64,AQID'});
  await assert.rejects(purge(p),/waiting for cloud confirmation/);
  const first=await state(p);
  assert.equal(first.job.started,true);
  assert.equal(first.job.origin.root,'fixture-approot');
  assert.equal(first.job.origin.audio[0].id,'fixture-child');
  assert.deepEqual(first.job.audio,[]);
  assert.equal(first.job.origin.receipt.scope,'proof-fixture-pair');
  assert.deepEqual(first.origin,[]); assert.deepEqual(first.replica,[]);
  assert.ok(env.files.has(path));
  if(mode==='legacy-started')await p.evaluate(async()=>{const {origin,originFormat,...legacy}=await Ultima.store.getMeta('purge.fixture-root');await Ultima.store.setMeta('purge.fixture-root',legacy);});
  if(mode==='changed-claim'){
   const mark=[...env.files].find(([key])=>key.endsWith('.marker'));
   env.files.set(mark[0],{...mark[1],rev:'changed-by-other-writer'});
  }
  if(mode==='changed-folder')env.root='new-approot';
  await p.reload(); await p.locator('#signin.on').waitFor(); await configure();
  if(mode!=='legacy-started')assert.deepEqual((await state(p)).job.origin,first.job.origin);
  env.hold=null;
  if(mode==='late-audio') {
   await p.evaluate(()=>{
    const S=Ultima.store, close=S.finishReplicaTrash;
    S.finishReplicaTrash=async (...args)=>{S.finishReplicaTrash=close;await S.addQueue({nid:'fixture-child',data:'late audio'});return close(...args);};
   });
   await assert.rejects(purge(p),/waiting recording was kept/);
   const conflict=await state(p);assert.ok(conflict.job);assert.equal(conflict.queue.length,1);assert.deepEqual(conflict.origin,[]);
   await p.evaluate(async()=>{for(const row of await Ultima.store.queueAll()) await Ultima.store.queueRemove(row.id);});
  }
  if(mode.startsWith('changed-')){
   await assert.rejects(purge(p),/cloud status.*could not be verified/i);
   assert.ok(env.files.has(path),'changed source must not delete the still-present payload');
   assert.ok((await state(p)).job);assert.deepEqual((await state(p)).origin,[]);
  } else {
   await purge(p);
   const after=await state(p); assert.equal(after.job,undefined);
   assert.deepEqual(after.replica,[],'origin does not contribute replica or card proof');
   if(mode==='legacy-started')assert.deepEqual(after.origin,[]);
   else {
    assert.equal(after.origin.length,1);assert.deepEqual(after.origin[0].receipt,first.job.origin.receipt);
    assert.deepEqual(after.origin[0].origin.audio,['fixture-child']);
    await p.reload();await p.locator('#signin.on').waitFor();assert.deepEqual((await state(p)).origin,after.origin);
   }
  }
  assert.ok(env.files.has('/nodes/fixture-keep.json'));
  assert.ok(!env.log.some(x=>x.verb==='remove' && x.path.endsWith('.marker')));
  assert.deepEqual(errors,[]);await ctx.close();
  console.log(id+' '+mode+': origin inventory verified, retirement authority not granted');
 }
}finally{await browser.close();}
