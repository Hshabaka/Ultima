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
  if(localStorage.getItem('a10-line-only-init'))return;
  localStorage.setItem('a10-line-only-init','yes');
  const profile={id:'a10-line-only-fixture',email:'fixture@example.test'};
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'a10-throwaway-mock',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(profile));
 },provider);
 const p=await ctx.newPage(),q=await ctx.newPage();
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
  await U.store.setMeta('account.'+provider,profile);await U.store.setMeta('cursor.'+provider,'fixture');
  const r=U.session.get(provider);window.pushes=[];r.api.list=async()=>({entries:[],cursor:'fixture',full:false});
  r.api.upload=async (path,text,rev,guard,root)=>{pushes.push({path,rows:await Promise.all(ids.map(async id=>!!JSON.parse(await U.data.read('/nodes/'+id+'.json')).deleted)),links:(await U.data.list('/cloud-links/')).length});return {rev:'fixture-upload',name:String(path).replace(/\//g,'~').replace(/^~/,''),parentReference:root?{id:root}:undefined};};
 },{ids,provider});
 const read=()=>q.evaluate(async ids=>{
  const read=async(id)=>JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));
  const cache=await caches.open('ult-device-cloudfiles-v1');
  return {nodes:await Promise.all(ids.map(read)),saved:(await Ultima.data.list('/cloud-links/')).map(r=>[r.path,JSON.parse(r.content)]),bin:(await Ultima.tree.load()).bin().map(n=>[n.id,n.count]).sort(),downloads:await Promise.all((await cache.keys()).map(async req=>[req.url,await (await cache.match(req)).text()]))};
 },ids);
 const initial=await read();assert.equal(initial.saved.length,1);assert.equal(initial.downloads.length,2);
 await p.goto(new URL('#/h/nd',base).href);
 for(const id of [ids[0],...ids.slice(2,5)])await p.locator(`.oitem[data-id="${id}"] > .oline .seldot`).click();
 await p.getByRole('button',{name:'Delete selected lines',exact:true}).click();
 const review=p.getByRole('dialog',{name:'Delete cloud files',exact:true});
 await review.getByRole('button',{name:/Remove line only/}).waitFor();
 if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/menu-${provider}-${width}-${mode}.png`,animations:'disabled'});
 if(mode==='cancel'){
  await p.keyboard.press('Escape');await review.waitFor({state:'hidden'});assert.deepEqual(await read(),initial);
 }else{
  if(mode==='fail-link'||mode==='fail-node')await p.evaluate(mode=>{
   const put=IDBObjectStore.prototype.put;window.writes=[];
   IDBObjectStore.prototype.put=function(v,...args){
    if(this.name==='files'&&(v.path.startsWith('/cloud-links/')||JSON.parse(v.content).deleted)){
     writes.push(v.path);
     if(mode==='fail-link'?v.path.startsWith('/cloud-links/'):v.path==='/nodes/plain-child.json')throw new DOMException('Synthetic storage refusal','QuotaExceededError');
    }
    return put.call(this,v,...args);
   };
  },mode);
  if(mode==='success'||mode.startsWith('stale-')){
   // Mark the actual application request. A generic pending-lock count can include a startup task.
   await p.evaluate(()=>{
    const request=navigator.locks.request.bind(navigator.locks);
    window.deleteLockQueued=false;
    navigator.locks.request=function(name,...args){
     const result=request(name,...args);
     if(name==='ultima.sync'&&new Error().stack.includes('softDeleteSelected'))window.deleteLockQueued=true;
     return result;
    };
   });
   await q.evaluate(()=>Ultima.sync.running);
   await q.evaluate(()=>new Promise(ready=>void navigator.locks.request('ultima.sync',()=>new Promise(release=>{window.unlock=release;ready();}))));
  }
  await review.getByRole('button',{name:/Remove line only/}).click();
  if(mode==='success'||mode.startsWith('stale-')){
   await p.waitForFunction(()=>window.deleteLockQueued);
   await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
   assert.deepEqual(await read(),initial);
   if(mode==='stale-file')await q.evaluate(async id=>{const row=JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));await Ultima.tree.patch(id,{cloud:{...row.cloud,rev:'newer'}});},ids[2]);
   if(mode==='stale-child')await q.evaluate(async id=>{await Ultima.tree.createFromDraft('new-child',{title:'A new child',parent:id});},ids[2]);
   if(mode==='stale-account')await p.evaluate(provider=>{const r=Ultima.session.get(provider);r.auth.identity=()=>({id:'another-fixture',email:'different@example.test'});},provider);
   if(mode==='success'){
    await q.evaluate(()=>{window.scheduled=Ultima.sync.run();});
    await q.waitForFunction(async()=> (await navigator.locks.query()).pending.filter(x=>x.name==='ultima.sync').length>=2);
   }
   await q.evaluate(()=>unlock());
   if(mode==='success')await q.evaluate(()=>scheduled);
  }
  if(mode==='success'){
   await p.locator('.oitem[data-id="plain-root"]').waitFor({state:'hidden'});
   const end=await read();assert.deepEqual(end.nodes.map(n=>!!n.deleted),[true,true,true,true,true,false]);
   assert.deepEqual(end.bin,[['fixture-cloud-a',1],['fixture-cloud-b',1],['fixture-cloud-dup',1],['plain-root',2]]);
   assert.equal(end.nodes[0].trashGroup,end.nodes[1].trashGroup);
   assert.equal(new Set(end.bin.map(([id])=>end.nodes[ids.indexOf(id)].trashGroup)).size,4);
   assert.equal(end.saved.length,2);assert.deepEqual(end.saved.map(r=>r[1].item.name).sort(),['Alpha memo.txt','Beta memo.txt']);
   assert.equal(end.saved.find(r=>r[1].futureKey)?.[1].futureKey,'keep this field');
   assert.deepEqual(end.downloads,initial.downloads);
   const pushes=await q.evaluate(()=>window.pushes);assert.equal(pushes.length,7);
   assert.ok(pushes.every(s=>s.links===2&&JSON.stringify(s.rows)===JSON.stringify([true,true,true,true,true,false])));
  }else{
   const refusal=p.getByRole('dialog',{name:'Could not finish',exact:true});
   await refusal.getByText('No selected lines moved to the Bin.',{exact:false}).waitFor();
   if(mode==='fail-link'||mode==='fail-node')assert.ok((await p.evaluate(()=>writes)).length>=2);
   const end=await read();assert.deepEqual(end.bin,initial.bin);assert.deepEqual(end.saved,initial.saved);assert.deepEqual(end.downloads,initial.downloads);
   assert.deepEqual(end.nodes.map(n=>!!n.deleted),Array(ids.length).fill(false));
   assert.deepEqual(await q.evaluate(()=>pushes),[]);
  }
  if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/result-${provider}-${width}-${mode}.png`,animations:'disabled'});
 }
 assert.deepEqual(outside,[]);
 console.log(JSON.stringify({mode,provider,engine,width,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
