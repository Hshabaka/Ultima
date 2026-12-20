/* A two-line tag selection is one edit, on Outline and on Tasks. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'node-removed', route=process.env.ROUTE||'outline';
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const tag='مشروع (Project)', kept='قيمة أحدث (Newer)';
 await a.evaluate(async tag=>{
  const U=Ultima;await U.tree.createFromDraft('selection-tag-one',{title:'First selected task',cb:1,order:1});
  await U.tree.createFromDraft('selection-tag-two',{title:'Second selected task',cb:1,order:2});
  await U.data.save('/tags/selection-tag.json',JSON.stringify({v:1,id:'selection-tag',name:tag,fields:[{id:'memo',name:'Memo',type:'text'}],views:[{id:'main',type:'list',name:'List'}]}));
 },tag);
 const href=x=>new URL(x,base).href;
 await Promise.all([a.goto(href(route==='tasks'?'#/tasks':'#/h/nd')),z.goto(href(mode==='tag-removed'?'#/t/selection-tag':'#/p/selection-tag-two'))]);
 for(const id of ['selection-tag-one','selection-tag-two'])await a.locator(`.seldot[data-id="${id}"]`).click();
 await a.getByRole('button',{name:'Tag selected lines',exact:true}).click();
 const option=a.getByRole('dialog',{name:'Tag',exact:true}).getByRole('button',{name:`# ${tag}`,exact:true});
 assert.deepEqual(await option.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[tag,'rtl']);
 const read=()=>a.evaluate(async()=>{const U=Ultima;return {tag:await U.tags.get('selection-tag'),one:await U.tags.dataOf('selection-tag-one'),two:await U.tags.dataOf('selection-tag-two'),note:JSON.parse(await U.data.read('/nodes/selection-tag-two.json'))};});
 async function until(fn){for(let i=0;i<104;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected fixture state did not arrive.');}
 if(mode==='node-removed'){
  await z.getByRole('button',{name:'Delete page',exact:true}).click();
  await z.getByRole('dialog',{name:'Delete page',exact:true}).getByRole('button',{name:'Delete',exact:true}).click();
  await until(async()=>(await read()).note.deleted);
 }else if(mode==='tag-removed'){
  await z.getByRole('button',{name:'Tag settings',exact:true}).first().click();
  await z.getByRole('button',{name:'Delete tag',exact:true}).click();
  await z.getByRole('dialog',{name:'Delete tag',exact:true}).getByRole('button',{name:'Delete tag',exact:true}).click();
  await until(async()=>!(await read()).tag);
 }else if(mode==='rollback'){
  await a.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(row,...args){if(this.name==='files'&&row.path==='/tagdata/selection-tag-two.json')throw new DOMException('Synthetic tagdata write refused','QuotaExceededError');return put.call(this,row,...args);};});
 }else{
  await z.getByRole('button',{name:'Add tag',exact:true}).click();
  await z.getByRole('dialog',{name:'Add tag',exact:true}).getByRole('button',{name:tag,exact:true}).click();
  const val=z.getByRole('textbox',{name:'Memo',exact:true});await val.fill(kept);await val.press('Tab');
  await until(async()=>(await read()).two.values['selection-tag']?.memo===kept);
 }
 await option.click();
 if(mode==='fresh'){
  await until(async()=>{const r=await read(); return r.one.tags.includes('selection-tag')&&r.two.tags.includes('selection-tag');});
  const r=await read();assert.equal(r.one.values['selection-tag'].memo,'');assert.equal(r.two.values['selection-tag'].memo,kept);
 }else{
  const refused=a.getByRole('dialog',{name:mode==='rollback'?'Could not finish':'Tag not added',exact:true});await refused.waitFor();
  const r=await read(); assert.deepEqual(r.one.tags,[]);assert.deepEqual(r.two.tags,[]);
  if(mode==='node-removed')assert.equal(r.note.deleted,true);if(mode==='tag-removed')assert.equal(r.tag,null);
  if(process.env.SHOTS&&mode==='node-removed')await a.screenshot({path:process.env.SHOTS+`/tag-selection-${route}-${mode}.png`,animations:'disabled'});
  await refused.getByRole('button',{name:'OK',exact:true}).click();
 }
 console.log(JSON.stringify({route,mode,passed:true}));
}finally{await browser.close();}
