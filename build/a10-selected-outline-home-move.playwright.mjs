/* Selected Outline Move to Home root, exact browser boundary using synthetic data. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), width=Number(process.env.WIDTH||1280), engine=process.env.ENGINE||'chromium';
const mode=process.env.MODE||'rollback', isDefault=mode==='default'||mode==='default-no-config', tabId=isDefault?'':'fixture-tab';
assert.equal(base.hostname,'127.0.0.1');
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:840}});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(()=>{
  const principal={id:'a10-outline-root-fixture',email:'fixture@example.test'};
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-root-mock',account:principal,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.od.account',JSON.stringify(principal));
 });
 const p=await ctx.newPage(),q=await ctx.newPage();
 for(const page of [p,q]){page.setDefaultTimeout(9500);await page.goto(base.href);await page.locator('#signin.on').waitFor();}
 await q.evaluate(async ({tabId,mode})=>{
  const U=Ultima;
  const add=(id, title, order, parent=null, tab='')=>U.tree.createFromDraft(id,{title,parent,tab,order});
  if(mode!=='default-no-config')await U.home.editTabs(tabs=>tabs.push({id:'fixture-tab',name:'Fixture tab'},{id:'other-tab',name:'Other tab'}));
  await add('root-src','Source group',0);
  await add('root-a','First line',1,'root-src','other-tab');
  await add('root-b','Second line',2,'root-src','other-tab');
  await add('root-sibling','Existing tab line',4,null,tabId);
  await add('root-elsewhere','Other tab line',100,null,'other-tab');
  for(const id of ['root-src','root-a','root-b','root-sibling','root-elsewhere'])await U.store.mutateFile('/nodes/'+id+'.json',r=>{r.revs.od='r-'+id;r.sv.od=r.v;r.dirty=false;return r;});
  if(mode!=='default-no-config')await U.store.mutateFile(U.home.TPATH,r=>{r.revs.od='r-home';r.sv.od=r.v;r.dirty=false;return r;});
  await U.store.setMeta('account.od',{id:'a10-outline-root-fixture',email:'fixture@example.test'});
  await U.store.setMeta('cursor.od','test');
  const R=U.session.get('od');window.pushed=[];
  R.api.list=async()=>({entries:[],cursor:'test',full:false});
  R.api.upload=async(path,body)=>{
   const atPush=await Promise.all(['root-a','root-b'].map(async id=>JSON.parse(await U.data.read('/nodes/'+id+'.json'))));
   pushed.push({path,value:JSON.parse(body),state:atPush.map(n=>[n.parent??null,n.tab??'',n.order])});
   return {rev:'r-'+path.split('/').pop()};
  };
 },{tabId,mode});
 await p.reload();await p.locator('#signin.on').waitFor();
 await p.goto(new URL('#/p/root-src',base).href);
 const selected=['root-a','root-b'];
 const read=()=>q.evaluate(async ids=>Promise.all(ids.map(async id=>{
  const n=JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));
  return [n.parent??null,n.tab??'',n.order,n.title];
 })),selected);
 const initial=await read();
 assert.deepEqual(initial,[['root-src','other-tab',1,'First line'],['root-src','other-tab',2,'Second line']]);
 for(const id of selected)await p.locator(`.oitem[data-id="${id}"] > .oline .seldot`).click();
 await p.getByRole('button',{name:'Move selected lines',exact:true}).click();
 if(!isDefault)await p.getByRole('tab',{name:'Fixture tab',exact:true}).click();
 if(mode==='rollback')await p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;window.refusals=0;
  IDBObjectStore.prototype.put=function(v,...args){
   if(this.name==='files'&&v.path==='/nodes/root-b.json'&&v.content&&JSON.parse(v.content).parent===null){++refusals;throw new DOMException('Synthetic storage write refusal','QuotaExceededError');}
   return put.call(this,v,...args);
  };
 });
 else await q.evaluate(()=>new Promise(ready=>void navigator.locks.request('ultima.sync',()=>new Promise(release=>{window.unlock=release;ready();}))));
 await p.getByRole('button',{name:isDefault?'Move to Not defined':'Move to Fixture tab',exact:true}).click();
 if(mode==='rollback'){
  await p.getByText('Could not save the move. No selected lines moved.',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>refusals),1);assert.deepEqual(await read(),initial);
 }else{
  await q.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
  assert.deepEqual(await read(),initial);
  if(mode==='removed-tab'||mode==='renamed-tab'){
   await q.evaluate(mode=>Ultima.home.editTabs(tabs=>{
    const i=tabs.findIndex(t=>t.id==='fixture-tab');
    if(mode==='removed-tab')tabs.splice(i,1);
    else tabs[i].name='Renamed fixture tab';
   }),mode);
   await q.evaluate(()=>unlock());
   await p.getByText('The selected lines or destination changed.',{exact:false}).waitFor();
   assert.deepEqual(await read(),initial);assert.deepEqual(await q.evaluate(()=>pushed),[]);
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/home-root-${mode}-${width}.png`,animations:'disabled'});
  }else{
   await q.evaluate(()=>Ultima.tree.patch('root-a',{title:'Newer title from other tab'}));
   await q.evaluate(()=>{window.scheduled=Ultima.sync.run();});
   await q.waitForFunction(async()=> (await navigator.locks.query()).pending.filter(x=>x.name==='ultima.sync').length===2);
   await q.evaluate(()=>unlock());await q.evaluate(()=>scheduled);
   assert.deepEqual(await read(),[[null,tabId,5,'Newer title from other tab'],[null,tabId,6,'Second line']]);
   const pushed=await q.evaluate(()=>window.pushed);
   assert.deepEqual(pushed.map(o=>o.path).sort(),['/nodes/root-a.json','/nodes/root-b.json']);
   assert.ok(pushed.every(o=>JSON.stringify(o.state)===JSON.stringify([[null,tabId,5],[null,tabId,6]])));
   if(process.env.SHOTS){
    await p.goto(new URL('#/h/'+(tabId||'nd'),base).href);
    await p.waitForFunction(()=>{const row=document.querySelector('textarea.ltxt[data-id="root-a"]');return row?.value==='Newer title from other tab'&&row.getBoundingClientRect().height>10;});
    await p.screenshot({path:process.env.SHOTS+`/home-root-${mode}-${width}.png`,animations:'disabled'});
   }
  }
 }
 console.log(JSON.stringify({mode,width,engine,tabId,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
