/* A10 atomic Outline picker Move to an existing page. Disposable Chrome and fake provider only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE);
assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const mode of ['success','stale-destination','new-descendant-destination','changed-synthetic-account']){
 const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:1280,height:840}});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  /* The enabled build verifies the OneDrive app folder before it lists or writes: answer that one
     read the way Graph does, and keep every other provider request refused. */
  if(u.origin==='https://graph.microsoft.com'&&u.pathname.endsWith('/special/approot'))
   return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
  return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();
 });
 await ctx.addInitScript(()=>{
  const principal={id:'a10-move-od-only',email:'fixture@example.test'};
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-move-mock',account:principal,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.od.account',JSON.stringify(principal));
 });
 const ids=['a10-one','a10-two','a10-dest','a10-existing'], p=await ctx.newPage(), q=await ctx.newPage();
 for(const page of [p,q]){page.setDefaultTimeout(9000);await page.goto(base.href);await page.locator('#signin.on').waitFor();}
 await q.evaluate(async ids=>{
  const U=Ultima, title=['First source','Second source','Target folder','Existing child'];
  for(let i=0;i<ids.length;i++){
   const path='/nodes/'+ids[i]+'.json';
   await U.tree.createFromDraft(ids[i],{title:title[i],order:i===3?4:i,parent:i===3?ids[2]:null});
   await U.store.mutateFile(path,r=>{r.revs.od='r'+i;r.sv.od=r.v;r.dirty=false;return r;});
  }
  await U.store.setMeta('account.od',{id:'a10-move-od-only',email:'fixture@example.test'});
  await U.store.setMeta('cursor.od','test');
  const R=U.session.get('od');
  window.uploadedMoves=[];
  R.api.list=async()=>({entries:[],cursor:'test',full:false});
  R.api.upload=async(path,body,rev)=>{
   const records=await Promise.all(ids.slice(0,2).map(async id=>JSON.parse(await U.data.read('/nodes/'+id+'.json'))));
   uploadedMoves.push({path,rev,parents:records.map(x=>x.parent),sent:JSON.parse(body)});
   return {rev:'r-'+path.split('/').pop()};
  };
 },ids);
 await p.goto(new URL('#/h/nd',base).href);
 for(const id of ids.slice(0,2))await p.locator(`.oitem[data-id="${id}"] > .oline .seldot`).click();
 await p.getByRole('button',{name:'Move selected lines',exact:true}).click();
 await p.locator('.pkrow').filter({hasText:'Target folder'}).waitFor();
 await q.evaluate(()=>new Promise(ready=>{
  void navigator.locks.request('ultima.sync',()=>new Promise(release=>{window.releaseMove=release;ready();}));
 }));
 await p.locator('.pkrow').filter({hasText:'Target folder'}).click();
 await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
 const rows=()=>q.evaluate(async ids=>Promise.all(ids.slice(0,2).map(async id=>JSON.parse(await Ultima.data.read('/nodes/'+id+'.json')))),ids);
 assert.deepEqual((await rows()).map(x=>x.parent??null),[null,null]);
 if(mode==='success'){
  await q.evaluate(()=>Ultima.tree.patch('a10-one',{title:'Newer title from second tab'}));
  await q.evaluate(()=>{window.syncOnTest=Ultima.sync.run();});
  await q.waitForFunction(async()=> (await navigator.locks.query()).pending.filter(x=>x.name==='ultima.sync').length===2);
  await q.evaluate(()=>releaseMove());
  await q.evaluate(()=>syncOnTest);
  const moved=await rows();assert.deepEqual(moved.map(x=>x.parent),['a10-dest','a10-dest']);
  assert.deepEqual(moved.map(x=>x.order),[5,6]); assert.deepEqual(moved.map(x=>x.title),['Newer title from second tab','Second source']);
  const seen=await q.evaluate(()=>uploadedMoves);
  assert.deepEqual(seen.map(x=>x.path).sort(),['/nodes/a10-one.json','/nodes/a10-two.json']);
  assert.ok(seen.every(x=>x.sent.parent==='a10-dest'&&x.parents.every(y=>y==='a10-dest')));
  if(process.env.SHOTS){await p.goto(new URL('#/p/a10-dest',base).href);await p.locator('textarea.ltxt[data-id="a10-two"]').waitFor();
    await p.waitForFunction(()=>{const first=document.querySelector('textarea.ltxt[data-id="a10-one"]');return first&&first.value==='Newer title from second tab'&&first.getBoundingClientRect().height>10;});
    await p.waitForTimeout(150);await p.screenshot({path:process.env.SHOTS+'/move-success.png',animations:'disabled'});}
  console.log(JSON.stringify({mode,heldSyncLockBeforeMove:true,concurrentTitlePreserved:true,bothVisibleBeforeAnyPush:true,orders:moved.map(x=>x.order)}));
 }else{
  if(mode==='stale-destination')await q.evaluate(()=>Ultima.tree.patch('a10-dest',{deleted:true}));
  else if(mode==='new-descendant-destination')await q.evaluate(()=>Ultima.tree.patch('a10-dest',{parent:'a10-one'}));
  else await q.evaluate(()=>{
   const principal={id:'different-throwaway-account',email:'different@example.test'};
   localStorage.setItem('ultima.od.account',JSON.stringify(principal));
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-other-synthetic',account:principal,exp:Date.now()+3600000}));
  });
  await q.evaluate(()=>releaseMove());
  const failure=p.getByRole('dialog',{name:'Could not finish',exact:true});
  if(mode!=='changed-synthetic-account')await failure.getByText('The selected lines or destination changed.',{exact:false}).waitFor();
  else await q.waitForFunction(async()=>!(await navigator.locks.query()).held.length&&!(await navigator.locks.query()).pending.length);
  assert.deepEqual((await rows()).map(x=>x.parent??null),[null,null]);assert.deepEqual(await q.evaluate(()=>uploadedMoves),[]);
  if(process.env.SHOTS&&mode==='stale-destination')await p.screenshot({path:process.env.SHOTS+'/move-stale-destination.png'});
  console.log(JSON.stringify({mode,noSelectedLineMoved:true,noProviderWrites:true}));
 }
 await ctx.close();
 }
}finally{await b.close();}
