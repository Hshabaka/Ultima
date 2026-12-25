/* Review and atomically soft-delete the selected groups with only disposable browser data. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), width=Number(process.env.WIDTH||1280), engine=process.env.ENGINE||'chromium';
const mode=process.env.MODE||'rollback', taskView=mode==='tasks', noLocks=mode==='no-locks';
assert.equal(base.hostname,'127.0.0.1');
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:840}});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(noLocks=>{
  const profile={id:'a10-delete-fixture',email:'fixture@example.test'};
  if(noLocks)Object.defineProperty(navigator,'locks',{value:undefined});
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-delete-mock',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.od.account',JSON.stringify(profile));
 },noLocks);
 const p=await ctx.newPage(),q=await ctx.newPage(), ids=['del-alpha','del-child','del-beta','del-other'];
 for(const page of [p,q]){page.setDefaultTimeout(9500);await page.goto(base.href);await page.locator('#signin.on').waitFor();}
 await q.evaluate(async ({ids,mode})=>{
  const U=Ultima, titles=['First group','Its child','Second group','Keep this line'];
  for(const [i,id] of ids.entries()){
   await U.tree.createFromDraft(id,{title:titles[i],parent:i===1?ids[0]:null,order:i,cb:i===1?0:1});
   if(mode!=='restore')await U.store.mutateFile('/nodes/'+id+'.json',r=>{r.revs.od='r-'+id;r.sv.od=r.v;r.dirty=false;return r;});
  }
  await U.tags.saveData({id:ids[1],tags:['fixture'],values:{fixture:{field:'Preserve this value'}}});
  if(mode!=='restore')await U.store.mutateFile(U.tags.tpath(ids[1]),r=>{r.revs.od='r-tagdata';r.sv.od=r.v;r.dirty=false;return r;});
  await U.store.setMeta('account.od',{id:'a10-delete-fixture',email:'fixture@example.test'});
  await U.store.setMeta('cursor.od','test');
  const R=U.session.get('od');window.pushed=[];
  R.api.list=async()=>({entries:[],cursor:'test',full:false});
  R.api.upload=async(path,body)=>{
   const atPush=await Promise.all(ids.map(async id=>JSON.parse(await U.data.read('/nodes/'+id+'.json'))));
   pushed.push({path,value:JSON.parse(body),deleted:atPush.map(n=>!!n.deleted)});
   return {rev:'r-'+path.split('/').pop()};
  };
 },{ids,mode});
 await p.goto(new URL(taskView?'#/tasks':'#/h/nd',base).href);
 const read=()=>q.evaluate(async ids=>({
  nodes:await Promise.all(ids.map(async id=>JSON.parse(await Ultima.data.read('/nodes/'+id+'.json')))),
  tag:await Ultima.data.read(Ultima.tags.tpath(ids[1])),
  bin:(await Ultima.tree.load()).bin()
 }),ids);
 const initial=await read();
 for(const id of [ids[0],ids[2]])await p.locator(`${taskView?'.tkitem':'.oitem'}[data-id="${id}"] > .oline .seldot`).click();
 await p.getByRole('button',{name:'Delete selected lines',exact:true}).click();
 const review=p.getByRole('dialog',{name:'Delete lines',exact:true});
 await review.getByText('Delete these 2 lines and the 1 line under them?',{exact:false}).waitFor();
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/review-${mode}-${width}.png`,animations:'disabled'});
 if(mode==='cancel'){
  await review.getByRole('button',{name:'Cancel',exact:true}).click();assert.deepEqual(await read(),initial);
 }else{
  if(mode==='rollback')await p.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;window.refusals=0;
   IDBObjectStore.prototype.put=function(v,...args){
    if(this.name==='files'&&v.path==='/nodes/del-child.json'&&v.content&&JSON.parse(v.content).deleted){++refusals;throw new DOMException('Synthetic storage write refusal','QuotaExceededError');}
    return put.call(this,v,...args);
   };
  });
  if(mode==='success'||mode==='stale-subtree'||taskView)await q.evaluate(()=>new Promise(ready=>void navigator.locks.request('ultima.sync',()=>new Promise(release=>{window.unlock=release;ready();}))));
  await review.getByRole('button',{name:'Delete',exact:true}).click();
  const warning=p.getByRole('dialog',{name:'Could not finish',exact:true});
  if(mode==='rollback'||noLocks){
   await warning.getByText('No selected lines moved to the Bin.',{exact:false}).waitFor();
   if(!noLocks)assert.equal(await p.evaluate(()=>refusals),1);
   assert.deepEqual(await read(),initial);assert.deepEqual(await q.evaluate(()=>pushed),[]);
  }else if(mode==='stale-subtree'){
   await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
   await q.evaluate(()=>Ultima.tree.createFromDraft('late-child',{title:'Not included in review',parent:'del-alpha'}));
   await q.evaluate(()=>unlock());
   await warning.getByText('The selection or its child lines changed.',{exact:false}).waitFor();
   assert.deepEqual(await read(),initial);
   assert.equal(await q.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/late-child.json')).title),'Not included in review');
   assert.deepEqual(await q.evaluate(()=>pushed),[]);
  }else{
   if(mode!=='restore'){
    await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
    assert.deepEqual(await read(),initial);
    await q.evaluate(()=>Ultima.tree.patch('del-child',{title:'Latest child text'}));
    await q.evaluate(()=>{window.scheduled=Ultima.sync.run();});
    await q.waitForFunction(async()=> (await navigator.locks.query()).pending.filter(x=>x.name==='ultima.sync').length===2);
    await q.evaluate(()=>unlock());await q.evaluate(()=>scheduled);
   }
   await p.locator('.oitem[data-id="del-alpha"]').waitFor({state:'hidden'});
   const atEnd=await read();assert.deepEqual(atEnd.nodes.map(n=>!!n.deleted),[true,true,true,false]);assert.equal(atEnd.tag,initial.tag);
   assert.equal(atEnd.nodes[0].trashGroup,atEnd.nodes[1].trashGroup);
   assert.equal(atEnd.nodes[0].dt,atEnd.nodes[1].dt);
   assert.notEqual(atEnd.nodes[0].trashGroup,atEnd.nodes[2].trashGroup);
   assert.deepEqual(atEnd.bin.map(n=>[n.id,n.count]).sort(),[['del-alpha',2],['del-beta',1]]);
   if(mode!=='restore'){
    const pushed=await q.evaluate(()=>window.pushed);
    assert.deepEqual(pushed.map(o=>o.path).sort(),['/nodes/del-alpha.json','/nodes/del-beta.json','/nodes/del-child.json']);
    assert.ok(pushed.every(o=>JSON.stringify(o.deleted)===JSON.stringify([true,true,true,false])));
    assert.equal(atEnd.nodes[1].title,'Latest child text');
   }else{
    await p.evaluate(()=>Ultima.bin.restore('del-alpha'));
    const repaired=await read();assert.deepEqual(repaired.nodes.map(n=>!!n.deleted),[false,false,true,false]);
    assert.deepEqual(repaired.bin.map(n=>n.id),['del-beta']);assert.equal(repaired.nodes[1].parent,'del-alpha');assert.equal(repaired.tag,initial.tag);
   }
  }
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/result-${mode}-${width}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,width,engine,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
