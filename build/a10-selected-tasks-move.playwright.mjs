/* A10 selected Tasks move. Real browser IndexedDB and sync lock; disposable data only. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), width=Number(process.env.WIDTH||1280), engine=process.env.ENGINE||'chromium';
const mode=process.env.MODE||'rollback', toRoot=mode==='home-tab'||mode==='home-rollback', rollback=mode==='rollback'||mode==='home-rollback';
assert.equal(base.hostname,'127.0.0.1');
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:840}});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(()=>{
  const profile={id:'a10-task-move-fixture',email:'fixture@example.test'};
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-task-mock',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.od.account',JSON.stringify(profile));
 });
 const p=await ctx.newPage(),q=await ctx.newPage(), ids=['task-first','task-second'], tagged=mode==='tagged-task';
 for(const page of [p,q]){page.setDefaultTimeout(9500);await page.goto(base.href);await page.locator('#signin.on').waitFor();}
 await q.evaluate(async ({ids,tagged})=>{
  const U=Ultima, rows=[
   [ids[0],{title:'First capture',order:1,tab:'tasks',tk:20}],
   [ids[1],{title:'Second capture',order:2,tab:'tasks',tk:30}],
   ['task-target',{title:'Target folder',order:3}],
   ['task-child',{title:'Existing child',parent:'task-target',order:4,cb:1}],
   ['tab-child',{title:'Existing tab line',order:4,tab:'fixture-tab'}]
  ];
  await U.home.editTabs(tabs=>tabs.push({id:'fixture-tab',name:'Fixture tab'}));
  for(const [id,data] of rows){
   await U.tree.createFromDraft(id,data);
   await U.store.mutateFile('/nodes/'+id+'.json',r=>{r.revs.od='r-'+id;r.sv.od=r.v;r.dirty=false;return r;});
  }
  await U.store.mutateFile(U.home.TPATH,r=>{r.revs.od='r-home';r.sv.od=r.v;r.dirty=false;return r;});
  if(tagged){
   await U.data.save('/tags/fixture-task.json',JSON.stringify({v:1,id:'fixture-task',name:'Fixture Task',task:true,fields:[],views:[]}));
   await U.tags.saveData({id:ids[0],tags:['fixture-task'],values:{}});
   for(const path of ['/tags/fixture-task.json',U.tags.tpath(ids[0])])await U.store.mutateFile(path,r=>{r.revs.od='r-fixture-tag';r.sv.od=r.v;r.dirty=false;return r;});
  }

  await U.store.setMeta('account.od',{id:'a10-task-move-fixture',email:'fixture@example.test'});
  await U.store.setMeta('cursor.od','test');
  const R=U.session.get('od');window.pushed=[];
  R.api.list=async()=>({entries:[],cursor:'test',full:false});
  R.api.upload=async(path,body)=>{
   const atPush=await Promise.all(ids.map(async id=>JSON.parse(await U.data.read('/nodes/'+id+'.json'))));
   pushed.push({path,value:JSON.parse(body),state:atPush.map(n=>[n.parent??null,n.tab??'',n.order,n.cb??0])});
   return {rev:'r-'+path.split('/').pop()};
  };
 },{ids,tagged});
 await p.reload();await p.locator('#signin.on').waitFor();await p.goto(new URL('#/tasks',base).href);
 const read=()=>q.evaluate(async ids=>Promise.all(ids.map(async id=>{
  const n=JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));
  return [n.parent??null,n.tab??'',n.order,n.cb??0,n.title,n.tk];
 })),ids);
 const initial=await read();assert.deepEqual(initial,[[null,'tasks',1,0,'First capture',20],[null,'tasks',2,0,'Second capture',30]]);
 for(const id of ids)await p.locator(`.tkitem[data-id="${id}"] .seldot`).click();
 await p.getByRole('button',{name:'Move selected lines',exact:true}).click();
 if(toRoot)await p.getByRole('tab',{name:'Fixture tab',exact:true}).click();
 if(rollback)await p.evaluate(toRoot=>{
  const put=IDBObjectStore.prototype.put;window.refusals=0;
  IDBObjectStore.prototype.put=function(v,...args){
   if(this.name==='files'&&v.path==='/nodes/task-second.json'&&v.content){
    const n=JSON.parse(v.content);
    if(toRoot?n.tab==='fixture-tab':n.parent==='task-target'){++refusals;throw new DOMException('Synthetic storage write refusal','QuotaExceededError');}
   }
   return put.call(this,v,...args);
  };
 },toRoot);
 else await q.evaluate(()=>new Promise(ready=>void navigator.locks.request('ultima.sync',()=>new Promise(release=>{window.unlock=release;ready();}))));
 if(toRoot)await p.getByRole('button',{name:'Move to Fixture tab',exact:true}).click();
 else await p.locator('.pkrow').filter({hasText:'Target folder'}).click();
 const refusal=p.getByRole('dialog',{name:'Could not finish',exact:true});
 if(rollback){
  await refusal.getByText('Could not save the move. No selected lines moved.',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>refusals),1);assert.deepEqual(await read(),initial);
 }else{
  await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
  assert.deepEqual(await read(),initial);
  if(mode==='stale-selection'||mode==='stale-destination'){
   if(mode==='stale-selection')await q.evaluate(()=>Ultima.tree.patch('task-second',{order:27}));
   else await q.evaluate(()=>Ultima.tree.patch('task-target',{parent:'task-first'}));
   await q.evaluate(()=>unlock());
   await refusal.getByText('The selected lines or destination changed.',{exact:false}).waitFor();
   const expected=initial.map(x=>x.slice());if(mode==='stale-selection')expected[1][2]=27;
   assert.deepEqual(await read(),expected);assert.deepEqual(await q.evaluate(()=>pushed),[]);
   if(process.env.SHOTS){
    await p.screenshot({path:process.env.SHOTS+`/tasks-move-${mode}-${width}.png`,animations:'disabled'});
    await p.goto(new URL(toRoot?'#/h/fixture-tab':'#/p/task-target',base).href);
    await p.waitForFunction(()=>['task-first','task-second'].every(id=>{const row=document.querySelector(`textarea.ltxt[data-id="${id}"]`);return row&&row.getBoundingClientRect().height>10&&row.value.length>0;}));
    await p.screenshot({path:process.env.SHOTS+`/tasks-move-destination-${mode}-${width}.png`,animations:'disabled'});
   }
  }else{
   await q.evaluate(async()=>{
    await Ultima.tree.patch('task-first',{title:'Newer title from other tab'});
    await Ultima.tree.patch('task-second',{cb:2});
   });
   await q.evaluate(()=>{window.scheduled=Ultima.sync.run();});
   await q.waitForFunction(async()=> (await navigator.locks.query()).pending.filter(x=>x.name==='ultima.sync').length===2);
   await q.evaluate(()=>unlock());await q.evaluate(()=>scheduled);
   const parent=toRoot?null:'task-target',tab=toRoot?'fixture-tab':'',cb=tagged?0:1;
   assert.deepEqual(await read(),[[parent,tab,5,cb,'Newer title from other tab',20],[parent,tab,6,2,'Second capture',30]]);
   const pushed=await q.evaluate(()=>window.pushed);
   assert.deepEqual(pushed.map(o=>o.path).sort(),['/nodes/task-first.json','/nodes/task-second.json']);
   assert.ok(pushed.every(o=>JSON.stringify(o.state)===JSON.stringify([[parent,tab,5,cb],[parent,tab,6,2]])));
   await p.locator('.tkitem[data-id="task-first"]').getByText('Newer title from other tab',{exact:true}).waitFor();
   if(process.env.SHOTS){
    await p.screenshot({path:process.env.SHOTS+`/tasks-move-${mode}-${width}.png`,animations:'disabled'});
    await p.goto(new URL(toRoot?'#/h/fixture-tab':'#/p/task-target',base).href);
    await p.waitForFunction(()=>['task-first','task-second'].every(id=>{const row=document.querySelector(`textarea.ltxt[data-id="${id}"]`);return row&&row.getBoundingClientRect().height>10&&row.value.length>0;}));
    await p.screenshot({path:process.env.SHOTS+`/tasks-move-destination-${mode}-${width}.png`,animations:'disabled'});
   }
  }
 }
 console.log(JSON.stringify({mode,width,engine,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
