/* A10 cloud bulk deletion interruption, no provider network. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), mode=process.env.MODE||'partial', provider=process.env.PROVIDER||'od';
assert.equal(base.hostname,'127.0.0.1');
const engine=process.env.ENGINE||'chromium';
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:Number(process.env.WIDTH||390),height:840}});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(provider=>{
  if(localStorage.getItem('test-cloud-initialized'))return;
  localStorage.setItem('test-cloud-initialized','1');
  const profile={id:'a10-bulk-cloud-fixture',email:'fixture@example.test'};
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'a10-bulk-cloud-mock',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(profile));
 }, provider);
 const p=await ctx.newPage();p.setDefaultTimeout(9500);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const prefix=provider==='dbx'?'id:':'';
 const items=['alpha','beta'].map(label=>({provider,id:prefix+label+'-fixture-file',name:label+' fixture.txt',rev:'mock-r1',size:3}));
 await p.evaluate(async ({items,mode})=>{
  const U=Ultima;
  for(const [i,item] of items.entries()){
   await U.tree.createFromDraft('cloud-'+i,{title:item.name,order:i,t:'cloud',cloud:item});
   await U.cloudUI.remember(item,'Synthetic Home');
   const encode=s=>Array.from(new TextEncoder().encode(s)).map(b=>b.toString(16).padStart(2,'0')).join('');
   const key=new URL('./__device-files/'+item.provider+'/'+encode('fixture@example.test')+'/'+encode(item.id),location.href).href;
   await (await caches.open('ult-device-cloudfiles-v1')).put(key,new Response('xyz',{headers:{'X-Ultima-File':encodeURIComponent(JSON.stringify({...item,verified:1})),'Content-Type':'text/plain'}}));
  }
  if(mode==='mixed'||mode==='mixed-partial')await U.tree.createFromDraft('plain-kept',{title:'Other checked line',order:2});
  localStorage.setItem('test-removed','[]');localStorage.setItem('test-attempts','[]');
 },{items,mode});
 const install=()=>p.evaluate(({mode,items})=>{
  const U=Ultima;
  U.cloudFiles.metadata=async (item,guard)=>{
   guard?.();if(mode==='preflight-failure'&&item.id===items[1].id)throw Error('Synthetic preflight could not verify the second file.');
   if(JSON.parse(localStorage.getItem('test-removed')).includes(item.id)){const e=Error('Synthetic absent.');e.kind='notfound';throw e;}
   return {...item,rev:'mock-fresh'};
  };
  U.cloudFiles.removeReviewed=async (item,guard)=>{
   guard();assertFixtureRevision();
   function assertFixtureRevision(){if(item.rev!=='mock-fresh')throw Error('Wrong checked revision');}
   const attempts=JSON.parse(localStorage.getItem('test-attempts'));attempts.push(item.id);localStorage.setItem('test-attempts',JSON.stringify(attempts));
   if((mode==='partial'||mode==='mixed-partial'||mode==='other-account')&&item.id===items[1].id)throw Error('Synthetic second call did not delete.');
   const removed=JSON.parse(localStorage.getItem('test-removed'));removed.push(item.id);localStorage.setItem('test-removed',JSON.stringify(removed));
   if(mode==='lost-response'&&item.id===items[1].id)throw Error('Synthetic response unobserved after confirmed original removal.');
   if(mode==='reload-during-request')await new Promise(()=>{});
   guard();
  };
 },{mode,items});
 await install();
 const read=()=>p.evaluate(async()=>({
  removed:JSON.parse(localStorage.getItem('test-removed')),attempts:JSON.parse(localStorage.getItem('test-attempts')),
  pending:await Ultima.cloudUI.pendingDeletes(), lines:await Promise.all(['cloud-0','cloud-1','plain-kept'].map(async id=>JSON.parse((await Ultima.data.read('/nodes/'+id+'.json'))??'null'))),
  links:(await Ultima.data.list('/cloud-links/')).length,
  copies:(await (await caches.open('ult-device-cloudfiles-v1')).keys()).length
 }));
 await p.goto(new URL('#/h/nd',base).href);
 const select=id=>p.locator(`.oitem[data-id="${id}"] > .oline .seldot`).click();
 await select('cloud-0');await select('cloud-1');
 if(mode==='mixed'||mode==='mixed-partial')await select('plain-kept');
 await p.getByRole('button',{name:'Delete selected lines',exact:true}).click();
 const review=p.getByRole('dialog',{name:'Delete cloud files',exact:true});await review.waitFor();
 if(mode==='no-locks')await p.evaluate(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
 if(mode==='no-durability')await p.evaluate(()=>{
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(store,mode,options){return transaction.call(this,store,mode,store==='meta'&&mode==='readwrite'&&options?.durability==='strict'?{durability:'relaxed'}:options);};
 });
 if(mode==='journal-quota')await p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...args){if(this.name==='meta'&&value.k.startsWith('cloudDelete.'))throw new DOMException('Synthetic quota refusal','QuotaExceededError');return put.call(this,value,...args);};
 });
 if(mode==='cleanup-interrupted')await p.evaluate(()=>{
  const drop=Cache.prototype.delete;
  Cache.prototype.delete=function(){Cache.prototype.delete=drop;throw Error('Synthetic cache cleanup interruption.');};
 });
 await review.getByRole('button',{name:new RegExp('Delete from '+(provider==='od'?'OneDrive':'Dropbox'))}).click();
 if(mode==='preflight-failure'){
  await p.getByRole('dialog',{name:'Could not delete',exact:true}).waitFor();const failed=await read();
  assert.deepEqual(failed.attempts,[]);assert.deepEqual(failed.pending,[]);assert.equal(failed.copies,2);assert.equal(failed.links,2);
 }else if(mode==='journal-quota'||mode==='no-durability'||mode==='no-locks'){
  const message=mode==='no-locks'?'No new cloud files were deleted.':'No cloud files were deleted.';
  await p.getByText(message,{exact:false}).waitFor();
  const current=await read();assert.deepEqual(current.attempts,[]);assert.deepEqual(current.pending,[]);assert.equal(current.copies,2);assert.equal(current.links,2);
 }else if(mode==='reload-during-request'){
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('test-removed')).length===1);
  assert.deepEqual((await read()).pending[0].entries.map(e=>e.state),['checking','waiting']);
  await p.reload();await p.locator('#signin.on').waitFor();await install();
  const beforeCheck=await read();assert.deepEqual(beforeCheck.attempts,[items[0].id]);
  const notice=p.getByRole('status').filter({hasText:'Cloud deletion needs a status check.'});
  await notice.waitFor();
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/reopened-${provider}-${engine}.png`,animations:'disabled'});
  await notice.getByRole('button',{name:'Check status',exact:true}).click();
  await p.getByText('Cloud deletion status',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Check status',exact:true}).click();await p.getByRole('button',{name:'Dismiss report',exact:true}).waitFor();
  const checked=await read();assert.deepEqual(checked.attempts,[items[0].id]);assert.deepEqual(checked.pending[0].entries.map(e=>e.state),['clean','waiting']);
  assert.equal(checked.lines[0],null);assert.equal(checked.lines[1].deleted,false);assert.equal(checked.links,1);
  // WebKit's disposable CacheStorage can be empty on reload before cleanup starts.
  assert.equal(checked.copies,beforeCheck.copies===2?1:beforeCheck.copies);
  console.log(JSON.stringify({engine,mode,offlineCopiesBeforeCleanup:beforeCheck.copies,offlineCopiesAfterCleanup:checked.copies}));
 }else if(mode==='success'||mode==='mixed'){
  await p.locator('.oitem[data-id="cloud-0"]').waitFor({state:'hidden'});
  const current=await read();assert.deepEqual(current.attempts,items.map(i=>i.id));assert.deepEqual(current.removed,current.attempts);
  assert.deepEqual(current.pending,[]);assert.equal(current.copies,0);assert.equal(current.links,0);assert.deepEqual(current.lines.slice(0,2),[null,null]);
  if(mode==='mixed')assert.equal(current.lines[2].deleted,true);
 }else{
  const paused=p.getByRole('dialog',{name:'Cloud deletion paused',exact:true});await paused.waitFor();
  const current=await read(), states=current.pending[0].entries.map(e=>e.state);
  const isCleanup=mode==='cleanup-interrupted', lost=mode==='lost-response';
  assert.deepEqual(states,isCleanup?['removed','waiting']:['clean','checking']);
  assert.deepEqual(current.attempts,isCleanup?[items[0].id]:items.map(i=>i.id));
  assert.deepEqual(current.removed,lost?items.map(i=>i.id):[items[0].id]);
  assert.equal(current.lines[0]===null||current.lines[0].deleted,true);assert.equal(current.lines[1].deleted,false);
  if(mode==='mixed-partial')assert.equal(current.lines[2].deleted,false);
  if(isCleanup)await assert.rejects(p.evaluate(()=>Ultima.bin.restore('cloud-0')),/removed cloud file cannot be restored/);
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/paused-${provider}-${mode}.png`,animations:'disabled'});
  if(mode==='other-account')await p.evaluate(provider=>{
   const changed={id:'another-synthetic-account',email:'other@example.test'};
   localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'another-synthetic-token',account:changed,exp:Date.now()+3600000}));
   localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(changed));
  },provider);
  await p.reload();await p.locator('#signin.on').waitFor();await install();
  const banner=p.getByRole('status').filter({hasText:'Cloud deletion needs a status check.'});
  await banner.getByRole('button',{name:'Hide cloud deletion notice'}).click();
  const stalled=await read();assert.deepEqual(stalled.attempts,current.attempts);assert.deepEqual(stalled.pending[0].entries.map(e=>e.state),states);
  await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();
  await p.getByRole('button',{name:'Delete',exact:true}).click();await p.getByRole('button',{name:'Data',exact:true}).click();
  await p.getByText('Cloud deletion status',{exact:true}).waitFor();
  if(mode==='other-account'){
   await p.getByText('Connect the original accounts to check a cloud deletion.',{exact:true}).waitFor();
   assert.equal(await p.getByText(/alpha fixture.txt: Original/).count(),0);
   assert.equal(await p.getByRole('button',{name:'Check status',exact:true}).count(),0);
   assert.deepEqual((await read()).attempts,current.attempts);
  }else{
  await p.getByRole('button',{name:'Check status',exact:true}).click();await p.getByRole('button',{name:'Dismiss report',exact:true}).waitFor();
  const checked=await read();assert.deepEqual(checked.attempts,current.attempts);
  assert.deepEqual(checked.pending[0].entries.map(e=>e.state),isCleanup?['clean','waiting']:lost?['clean','clean']:['clean','left']);
  assert.equal(checked.lines[0],null);assert.equal(checked.links,lost?0:1);assert.equal(checked.copies,lost?0:1);
  if(lost)assert.equal(checked.lines[1],null);
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/after-status-${provider}-${mode}.png`,animations:'disabled'});
  await p.getByRole('button',{name:'Dismiss report',exact:true}).click();await p.getByText('Cloud deletion status',{exact:true}).waitFor({state:'hidden'});
  assert.deepEqual((await read()).pending,[]);
  }
 }
 console.log(JSON.stringify({mode,provider,engine,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
