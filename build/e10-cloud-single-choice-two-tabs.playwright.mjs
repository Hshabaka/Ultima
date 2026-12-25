/* Single-link deletion uses the same reviewed workflow as multi-select, with synthetic providers only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), mode=process.env.MODE||'fresh', provider=process.env.PROVIDER||'od';
assert.equal(base.hostname,'127.0.0.1');
assert.ok(['od','dbx'].includes(provider));
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const ctx=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:840}});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(provider=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  const profile={id:'single-cloud-fixture',email:'fixture@example.test'};
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'mock-fixture',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(profile));
 },provider);
 const a=await ctx.newPage(),b=await ctx.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const item={provider,id:(provider==='dbx'?'id:':'')+'single-not-real',name:'مستند (Cloud 12).txt',rev:'link-fixture',size:3};
 await a.evaluate(async ({item,mode})=>{
  const U=Ultima;await U.tree.createFromDraft('single-cloud',{title:item.name,t:'cloud',cloud:item});
  await U.cloudUI.remember(item,'Fixture Home');
  localStorage.setItem('fixture.original',mode==='absent'?'absent':'present');
  localStorage.setItem('fixture.calls','[]');
  if(mode.startsWith('device')){
   const encode=s=>Array.from(new TextEncoder().encode(s)).map(c=>c.toString(16).padStart(2,'0')).join('');
   const key=new URL('./__device-files/'+item.provider+'/'+encode('fixture@example.test')+'/'+encode(item.id),location.href).href;
   await (await caches.open('ult-device-cloudfiles-v1')).put(key,new Response('abc',{headers:{'X-Ultima-File':encodeURIComponent(JSON.stringify({...item,verified:1})),'Content-Type':'text/plain'}}));
  }
  const auth=U.session.get(item.provider).auth;
  auth.signedIn=()=>true;auth.identity=()=>({id:'single-cloud-fixture',email:'fixture@example.test'});
  U.cloudFiles.remove=async()=>{throw new Error('Unreviewed deletion is not part of this workflow.');};
  U.cloudFiles.metadata=async (file,guard)=>{
   guard?.();
   if(mode==='stale-original'&&!window.fixtureContinue){
    await new Promise(resolve=>{window.fixtureWaiting=true;window.fixtureContinue=resolve;});guard?.();
   }
   if(localStorage.getItem('fixture.original')==='absent'){const e=Error('Fixture original absent');e.kind='notfound';throw e;}
   return {...file,rev:'reviewed-provider-fixture'};
  };
  U.cloudFiles.removeReviewed=async (ref,guard)=>{
   guard();if(ref.rev!=='reviewed-provider-fixture')throw Error('Wrong fixture revision');
   const calls=JSON.parse(localStorage.getItem('fixture.calls'));calls.push(ref.id);localStorage.setItem('fixture.calls',JSON.stringify(calls));
   localStorage.setItem('fixture.original','absent');
   if(mode==='interrupted')throw Error('Fixture transport lost the response');
  };
 },{item,mode});
 const home=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(home),b.goto(home)]);
 await a.locator('.seldot[data-id="single-cloud"]').click();
 await a.getByRole('button',{name:'Delete selected lines',exact:true}).click();
 const pick=a.getByRole('dialog',{name:'Delete cloud file',exact:true});await pick.waitFor();
 assert.deepEqual(await pick.locator('.cl-current').first().evaluate(e=>[e.textContent,getComputedStyle(e).direction,e.querySelector('bdi')?.textContent,getComputedStyle(e.querySelector('bdi')).direction]),[item.name,'rtl','.txt','ltr']);
 if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+`/cloud-single-${provider}-${mode}.png`,animations:'disabled'});
 const read=()=>b.evaluate(async()=>{const U=Ultima;return{node:JSON.parse((await U.data.read('/nodes/single-cloud.json'))??'null'),links:(await U.data.list('/cloud-links/')).length,bin:(await U.tree.load()).bin().map(r=>r.id),pending:await U.cloudUI.pendingDeletes(),copies:(await (await caches.open('ult-device-cloudfiles-v1')).keys()).length,calls:JSON.parse(localStorage.getItem('fixture.calls')),original:localStorage.getItem('fixture.original')};});
 async function until(fn){for(let i=0;i<105;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected fixture state did not arrive.');}
 if(mode==='line-stale'||mode==='device-stale')await b.evaluate(async item=>{await Ultima.tree.patch('single-cloud',{cloud:{...item,rev:'newer-link-from-other-tab'}});},item);
 if(mode.startsWith('line'))await pick.getByRole('button',{name:/Remove line only/}).click();
 else if(mode.startsWith('device'))await pick.getByRole('button',{name:/Delete from this device/}).click();
 else await pick.getByRole('button',{name:new RegExp('Delete from '+(provider==='dbx'?'Dropbox':'OneDrive'))}).click();
 if(mode==='stale-original'){
  await a.waitForFunction(()=>window.fixtureWaiting===true);
  await b.evaluate(async item=>{await Ultima.tree.patch('single-cloud',{cloud:{...item,rev:'newer-link-from-other-tab'}});},item);
  await a.evaluate(()=>window.fixtureContinue());
 }
 if(mode==='line-stale'||mode==='stale-original'||mode==='device-stale'){
  await a.getByRole('dialog',{name:'Could not finish',exact:true}).waitFor();
  const end=await read();assert.equal(end.node.cloud.rev,'newer-link-from-other-tab');assert.equal(end.original,'present');assert.deepEqual(end.calls,[]);assert.deepEqual(end.pending,[]);assert.deepEqual(end.bin,[]);assert.equal(end.links,1);
  if(mode==='device-stale')assert.equal(end.copies,1);
 }else if(mode==='line-fresh'||mode==='device-fresh'){
  await until(async()=>(await read()).node.deleted);
  const end=await read();assert.deepEqual(end.bin,['single-cloud']);assert.equal(end.original,'present');assert.equal(end.links,1);assert.deepEqual(end.calls,[]);
  if(mode==='device-fresh')assert.equal(end.copies,0);
 }else{
  if(mode==='interrupted'){
   const paused=a.getByRole('dialog',{name:'Cloud deletion paused',exact:true});await paused.waitFor();
   const pending=await read();assert.equal(pending.pending[0].entries[0].state,'checking');assert.equal(pending.original,'absent');assert.deepEqual(pending.bin,[]);
   await paused.getByRole('button',{name:'OK',exact:true}).click();
   await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();
   await a.getByRole('button',{name:'Delete',exact:true}).click();await a.getByRole('button',{name:'Data',exact:true}).click();
   await a.getByText('Cloud deletion status',{exact:true}).waitFor();
   const statusName=a.locator('.brow .btxt .bs > bdi').filter({hasText:item.name});
   assert.deepEqual(await statusName.evaluate(e=>[e.textContent,getComputedStyle(e).direction,e.querySelector('bdi').textContent,getComputedStyle(e.querySelector('bdi')).direction]),[item.name,'rtl','.txt','ltr']);
   await a.getByRole('button',{name:'Check status',exact:true}).click();
   await a.getByRole('button',{name:'Dismiss report',exact:true}).waitFor();
  }
  await until(async()=>(await read()).node===null);
  const end=await read();assert.equal(end.original,'absent');assert.deepEqual(end.calls,mode==='absent'?[]:[item.id]);assert.deepEqual(end.bin,[]);assert.equal(end.links,0);
  if(mode==='interrupted')assert.equal(end.pending[0].entries[0].state,'clean');else assert.deepEqual(end.pending,[]);
 }
 console.log(JSON.stringify({provider,mode,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
