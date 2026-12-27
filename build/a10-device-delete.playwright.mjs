/* One local batch for the selected lines and their Saved links. Every provider is synthetic. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),mode=process.env.MODE||'success',provider=process.env.PROVIDER||'od',engine=process.env.ENGINE||'chromium';
const width=Number(process.env.WIDTH||390), ids=['plain-root','plain-child','fixture-cloud-a','fixture-cloud-b','fixture-cloud-dup','keep'];
assert.equal(base.hostname,'127.0.0.1');
assert.equal((await (await fetch(new URL('files.json',base),{cache:'no-store'})).json()).v,process.env.MANIFEST);
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:830}}), outside=[];
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&req.method()==='GET')return r.continue();
  if(provider==='dbx'&&u.origin==='https://api.dropboxapi.com'&&u.pathname==='/2/users/get_current_account'&&req.method()==='POST'){
   return r.fulfill({json:{account_id:'a10-line-only-fixture',email:'fixture@example.test',name:{display_name:'Fixture'}},headers:{'Access-Control-Allow-Origin':'*'}});
  }
  /* The enabled build reads the OneDrive app folder before it lists or writes: answer that read
     the way Graph does, and keep every other unapproved provider request refused. */
  if(provider==='od'&&u.origin==='https://graph.microsoft.com'&&u.pathname.endsWith('/special/approot'))
   return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
  outside.push([req.method(),u.origin,u.pathname]);return r.abort();
 });
 await ctx.addInitScript(provider=>{
  const del=Cache.prototype.delete;
  Cache.prototype.delete=async function(k,...args){
   if(location.origin!==new URL(k,location.href).origin||!String(k).includes('/__device-files/'))return del.call(this,k,...args);
   const current=+(localStorage.getItem('test-cache-attempts')||0)+1;
   localStorage.setItem('test-cache-attempts',String(current));
   if(window.injectCache==='second-refusal'&&current===2)throw new DOMException('Synthetic download refusal','QuotaExceededError');
   if(window.injectCache==='cache-order'&&current===1)await new Promise(ready=>{window.releaseCache=ready;});
   if(window.injectCache==='reload-before'&&current===1)await new Promise(()=>{});
   const result=await del.call(this,k,...args);
   if(window.injectCache==='reload-after-first'&&current===1||['reload-after-both','reload-after-both-stale'].includes(window.injectCache)&&current===2){
    localStorage.setItem('test-cache-written',String(current));await new Promise(()=>{});
   }
   return result;
  };
  if(localStorage.getItem('a10-line-only-init'))return;
  localStorage.setItem('a10-line-only-init','yes');
  const profile={id:'a10-line-only-fixture',email:'fixture@example.test'};
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'a10-throwaway-mock',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(profile));
 },provider);
 const p=await ctx.newPage();let q=await ctx.newPage();
 for(const page of [p,q]){page.setDefaultTimeout(9500);await page.goto(base.href);await page.locator('#signin.on').waitFor();}
 await q.evaluate(async ({ids, provider})=>{
  const U=Ultima, profile={id:'a10-line-only-fixture',email:'fixture@example.test'};
  const item=(id,name)=>({provider,id:provider==='dbx'?'id:'+id:id,name,rev:'fixture-r1',size:3});
  const a=item('alpha-test','Alpha memo.txt'), b=item('beta-test','Beta memo.txt');
  const titles=['An ordinary parent','Its child','Alpha memo.txt','Beta memo.txt','Another link to Alpha','Keep this line'];
  for(const [i,id] of ids.entries()){
   const props={title:titles[i],parent:i===1?ids[0]:null,order:i};
   if(i>=2&&i<=4)Object.assign(props,{t:'cloud',cloud:i===3?b:a});
   await U.tree.createFromDraft(id,props);
   await U.store.mutateFile('/nodes/'+id+'.json',r=>{r.revs[provider]='r-'+id;r.sv[provider]=r.v;r.dirty=false;return r;});
  }
  await U.cloudUI.remember(a,'An earlier location');
  const [{path}]=await U.data.list('/cloud-links/');
  await U.data.change(path,old=>U.format.encode({...JSON.parse(old),futureKey:'keep this field'}));
  await U.store.mutateFile(path,r=>{r.revs[provider]='r-existing-link';r.sv[provider]=r.v;r.dirty=false;return r;});
  const encode=s=>Array.from(new TextEncoder().encode(s)).map(b=>b.toString(16).padStart(2,'0')).join('');
  const cache=await caches.open('ult-device-cloudfiles-v1');
  for(const [i,file] of [a,b].entries()){
   const key=new URL('./__device-files/'+provider+'/'+encode(profile.email)+'/'+encode(file.id),location.href).href;
   await cache.put(key,new Response(i?'def':'abc',{headers:{'X-Ultima-File':encodeURIComponent(JSON.stringify({...file,verified:1})),'Content-Type':'text/plain'}}));
  }
  const alternate=new URL('./__device-files/'+provider+'/'+encode(profile.email)+'/'+encode(a.id)+'-preserved',location.href).href;
  const unrelated=new URL('./__device-files/'+provider+'/'+encode('another@example.test')+'/'+encode(a.id),location.href).href;
  await cache.put(alternate,new Response('older',{headers:{'X-Ultima-File':encodeURIComponent(JSON.stringify({...a,rev:'older-r',size:5,verified:1}))}}));
  await cache.put(unrelated,new Response('other',{headers:{'X-Ultima-File':encodeURIComponent(JSON.stringify({...a,size:5,verified:1}))}}));
  await U.store.setMeta('account.'+provider,profile);await U.store.setMeta('cursor.'+provider,'fixture');
  const r=U.session.get(provider);window.pushes=[];r.api.list=async()=>({entries:[],cursor:'fixture',full:false});
  r.api.upload=async path=>{pushes.push({path,rows:await Promise.all(ids.map(async id=>!!JSON.parse(await U.data.read('/nodes/'+id+'.json')).deleted)),links:(await U.data.list('/cloud-links/')).length});return {rev:'fixture-upload'};};
 },{ids,provider});
 const read=()=>q.evaluate(async ids=>{
  const read=async(id)=>JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));
  const cache=await caches.open('ult-device-cloudfiles-v1');
  return {nodes:await Promise.all(ids.map(read)),saved:(await Ultima.data.list('/cloud-links/')).map(r=>[r.path,JSON.parse(r.content)]),bin:(await Ultima.tree.load()).bin().map(n=>[n.id,n.count]).sort(),pending:await Ultima.cloudUI.pendingDeviceDeletes(), attempts:+(localStorage.getItem('test-cache-attempts')||0), marker:(await cache.keys()).some(r=>r.url.includes('/__device-delete-proofs/')),downloads:await Promise.all((await cache.keys()).filter(req=>req.url.includes('/__device-files/')).map(async req=>[req.url,await (await cache.match(req)).text()]))};
 },ids);
 if(mode==='already-absent')await q.evaluate(async()=>{
  const c=await caches.open('ult-device-cloudfiles-v1'),keys=await c.keys();
  for(const k of keys)if(await (await c.match(k)).text()==='def')await c.delete(k);
  localStorage.setItem('test-cache-attempts','0');
 });
 const initial=await read();assert.equal(initial.saved.length,1);assert.equal(initial.downloads.length,mode==='already-absent'?3:4);
 await p.goto(new URL('#/h/nd',base).href);
 for(const id of mode==='single'?[ids[2]]:[ids[0],...ids.slice(2,5)])await p.locator(`.oitem[data-id="${id}"] > .oline .seldot`).click();
 await p.getByRole('button',{name:'Delete selected lines',exact:true}).click();
 const review=p.getByRole('dialog',{name:mode==='single'?'Delete cloud file':'Delete cloud files',exact:true});
 const choose=review.getByRole('button',{name:/Delete from this device/});await choose.waitFor();
 const shot=async name=>{if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${name}-${provider}-${engine}-${mode}.png`,animations:'disabled'});};
 const results=()=>q.evaluate(()=>window.pushes);
 const unchanged=now=>{assert.deepEqual(now.nodes,initial.nodes);assert.deepEqual(now.saved,initial.saved);assert.deepEqual(now.bin,[]);};
 await shot('review');
 if(mode==='cancel'){
  await p.keyboard.press('Escape');await review.waitFor({state:'hidden'});
  assert.deepEqual(await read(),initial);assert.deepEqual(outside,[]);
  console.log(JSON.stringify({mode,provider,engine,width,passed:true,syntheticOnly:true}));
  process.exitCode=0;
 }else {
 if(mode==='stale-copy')await q.evaluate(async provider=>{
  const c=await caches.open('ult-device-cloudfiles-v1'),key=(await c.keys()).find(x=>!x.url.endsWith('-preserved'));
  const old=await c.match(key);
  await c.put(key,new Response('new',{headers:old.headers}));
 },provider);
 if(mode==='journal-quota'||mode==='node-quota')await p.evaluate(mode=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(v,...args){
   if(mode==='journal-quota'&&this.name==='meta'&&v.k.startsWith('deviceDelete.')||mode==='node-quota'&&this.name==='files'&&v.path==='/nodes/plain-child.json'&&JSON.parse(v.content).deleted)throw new DOMException('Synthetic write refusal','QuotaExceededError');
   return put.call(this,v,...args);
  };
 },mode);
 if(mode==='no-durability')await p.evaluate(()=>{const transaction=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(names,access){return transaction.call(this,names,access);};});
 if(mode==='no-locks')await p.evaluate(()=>Object.defineProperty(navigator,'locks',{value:undefined,configurable:true}));
 if(['success','stale-child','stale-account'].includes(mode)){
  await p.evaluate(()=>{
   const request=navigator.locks.request.bind(navigator.locks);window.deviceQueued=false;
   navigator.locks.request=function(name,...args){const pending=request(name,...args);if(name==='ultima.sync'&&new Error().stack.includes('deviceDeleteSelected'))window.deviceQueued=true;return pending;};
  });
  await q.evaluate(()=>Ultima.sync.running);
  await q.evaluate(()=>new Promise(ready=>void navigator.locks.request('ultima.sync',()=>new Promise(release=>{window.unlock=release;ready();}))));
 }
 await p.evaluate(mode=>{window.injectCache=['other-account','marker-lost'].includes(mode)?'second-refusal':mode;},mode);
 await choose.click();
 if(['success','stale-child','stale-account'].includes(mode)){
  await p.waitForFunction(()=>window.deviceQueued);assert.deepEqual(await read(),initial);
  if(mode==='stale-child')await q.evaluate(()=>Ultima.tree.createFromDraft('device-late-child',{title:'A very new child',parent:'fixture-cloud-a'}));
  if(mode==='stale-account')await p.evaluate(provider=>{const r=Ultima.session.get(provider);r.auth.identity=()=>({id:'someone-else',email:'different@example.test'});},provider);
  if(mode==='success'){
   await q.evaluate(()=>{window.scheduled=Ultima.sync.run();});
   await q.waitForFunction(async()=> (await navigator.locks.query()).pending.filter(x=>x.name==='ultima.sync').length>=2);
  }
  await q.evaluate(()=>unlock());
  if(mode==='success')await q.evaluate(()=>scheduled);
 }
 if(mode==='cache-order'){
  await p.waitForFunction(()=>!!window.releaseCache);
  await q.evaluate(provider=>{window.queuedCache=Ultima.cloudUI.delLocal({provider,id:'missing-fixture',name:'Missing',rev:'v1',size:3});},provider);
  await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.device-copies'));
  const held=await read();assert.equal(held.attempts,1);unchanged(held);
  await p.evaluate(()=>window.releaseCache());
  assert.equal(await q.evaluate(()=>window.queuedCache),false);
 }
 const expectSuccess=async recovery=>{
  const end=await read();assert.deepEqual(end.nodes.map(n=>!!n.deleted),[true,true,true,true,true,false]);
  assert.deepEqual(end.bin,[['fixture-cloud-a',1],['fixture-cloud-b',1],['fixture-cloud-dup',1],['plain-root',2]]);
  assert.deepEqual(end.saved,initial.saved);assert.equal(end.attempts,mode==='cache-order'?3:mode==='already-absent'?1:2);assert.deepEqual(end.pending,[]);
  assert.deepEqual(end.downloads.map(x=>x[1]).sort(),['older','other']);
  if(!recovery){const pushed=await results();assert.equal(pushed.length,5);assert.ok(pushed.every(s=>s.links===1&&JSON.stringify(s.rows)===JSON.stringify([true,true,true,true,true,false])));}
 };
 if(mode==='single'){
  await p.locator('.oitem[data-id="fixture-cloud-a"]').waitFor({state:'hidden'});
  const end=await read();assert.deepEqual(end.nodes.map(n=>!!n.deleted),[false,false,true,false,false,false]);
  assert.deepEqual(end.bin,[['fixture-cloud-a',1]]);assert.equal(end.attempts,1);assert.deepEqual(end.pending,[]);
  assert.deepEqual(end.saved,initial.saved);assert.deepEqual(end.downloads.map(x=>x[1]).sort(),['def','older','other']);
 }else if(['success','cache-order','already-absent'].includes(mode)){
  await p.locator('.oitem[data-id="plain-root"]').waitFor({state:'hidden'});await expectSuccess(mode!=='success');await shot('finished');
 }else if(['stale-copy','stale-child','stale-account','journal-quota','no-durability','no-locks'].includes(mode)){
  const warning=p.getByRole('dialog',{name:'Could not finish',exact:true});await warning.getByText('No selected lines moved to the Bin.',{exact:false}).waitFor();
  const result=await read();unchanged(result);assert.equal(result.attempts,0);assert.equal(result.marker,false);assert.deepEqual(result.pending,[]);
  if(mode==='stale-copy')assert.ok(result.downloads.some(x=>x[1]==='new'));else assert.deepEqual(result.downloads,initial.downloads);
  await shot('refusal');
 }else{
  if(mode.startsWith('reload-')){
   await p.waitForFunction(mode=>mode==='reload-before'?localStorage.getItem('test-cache-attempts')==='1':localStorage.getItem('test-cache-written')===(mode==='reload-after-first'?'1':'2'),mode);
  }else{
   const pause=p.getByRole('dialog',{name:'Device deletion paused',exact:true});await pause.getByText('No selected lines moved to the Bin.',{exact:false}).waitFor();await shot('paused');
  }
  const before=await read();unchanged(before);assert.equal(before.pending.length,1);assert.ok(before.marker);
  assert.deepEqual(before.downloads.map(x=>x[1]).sort(),(mode==='reload-before'?['abc','def','older','other']:mode==='reload-after-first'||mode==='second-refusal'||mode==='other-account'||mode==='marker-lost'?['def','older','other']:['older','other']).sort());
  if(mode==='marker-lost')await q.evaluate(async()=>{
   const cache=await caches.open('ult-device-cloudfiles-v1');
   await Promise.all((await cache.keys()).filter(k=>k.url.includes('/__device-delete-proofs/')).map(k=>cache.delete(k)));
  });
  if(mode==='reload-after-both-stale')await q.evaluate(()=>Ultima.tree.createFromDraft('device-recovery-child',{title:'New since device deletion',parent:'fixture-cloud-a'}));
  if(mode==='other-account')await p.evaluate(provider=>{
   const changed={id:'another-fixture',email:'different@example.test'};
   localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'other-test',account:changed,exp:Date.now()+3600000}));
   localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(changed));
  },provider);
  if(process.env.COLD==='1')await q.close();
  await p.reload();await p.locator('#signin.on').waitFor();
  if(process.env.COLD==='1'){q=await ctx.newPage();q.setDefaultTimeout(9500);await q.goto(base.href);await q.locator('#signin.on').waitFor();}
  const notice=p.getByRole('status').filter({hasText:'Device deletion needs a status check.'});await notice.waitFor();await shot('reopened');
  await notice.getByRole('button',{name:'Check status',exact:true}).click();
  await p.getByText('Device deletion status',{exact:true}).waitFor();
  if(mode==='other-account'){
   await p.getByText('Connect the original accounts to check a device deletion.',{exact:true}).waitFor();
   assert.equal(await p.getByText(/Alpha memo.txt: Download/).count(),0);assert.equal(await p.getByRole('button',{name:'Check status',exact:true}).count(),0);
  }else{
   const afterReload=await read();
   if(engine!=='webkit')assert.equal(afterReload.marker,mode!=='marker-lost');
   await p.getByRole('button',{name:'Check status',exact:true}).click();
   if(!afterReload.marker)await p.getByText('Alpha memo.txt: Download status not verified',{exact:true}).waitFor();
   else{
    const first=mode==='reload-before'?'Download still on this device':'Download absent';
    await p.getByText(`Alpha memo.txt: ${first}`,{exact:true}).waitFor();
    const both=mode==='reload-after-both'||mode==='reload-after-both-stale'||mode==='node-quota';
    await p.getByText(`Beta memo.txt: ${both?'Download absent':'Download still on this device'}`,{exact:true}).waitFor();
    if(both)await p.getByRole('button',{name:'Move reviewed lines to Bin',exact:true}).waitFor();
   }
   const observed=await read();unchanged(observed);
   assert.equal(observed.attempts,before.attempts);assert.deepEqual(observed.pending,before.pending);
   assert.deepEqual(observed.downloads,afterReload.downloads);await shot('checked');
   const finishing=p.getByRole('button',{name:'Move reviewed lines to Bin',exact:true});
   if(afterReload.marker&&(mode==='reload-after-both'||mode==='node-quota')){
    await finishing.click();await p.getByText('Device deletion status',{exact:true}).waitFor({state:'hidden'});await expectSuccess(true);await shot('recovered');
   }else if(afterReload.marker&&mode==='reload-after-both-stale'){
    await finishing.click();await p.getByRole('dialog',{name:'Device deletion status',exact:true}).getByText('No selected lines moved to the Bin.',{exact:false}).waitFor();
    const rejected=await read();unchanged(rejected);assert.deepEqual(rejected.pending,before.pending);
    assert.equal(await q.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/device-recovery-child.json')).title),'New since device deletion');
   }else assert.equal(await finishing.count(),0);
   console.log(JSON.stringify({markerSurvivedReload:afterReload.marker,copiesBefore:before.downloads.length,copiesAfter:observed.downloads.length}));
  }
 }
 assert.deepEqual(outside,[]);
 console.log(JSON.stringify({mode,provider,engine,width,passed:true,syntheticOnly:true}));
 }
}finally{await browser.close();}
