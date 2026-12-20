/* An open Item tag picker must still refer to a live item and a live tag. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'node-removed', editor=process.env.EDITOR||'item';
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const tag='مشروع (Project)', newer='صفحة أحدث (Newer)';
 await a.evaluate(async tag=>{
  const U=Ultima;await U.tree.createFromDraft('tag-choice-note',{title:'Document'});
  await U.data.save('/tags/tag-choice.json',JSON.stringify({v:1,id:'tag-choice',name:tag,fields:[{id:'memo',name:'Memo',type:'text'}],views:[{id:'main',type:'list',name:'List'}]}));
 },tag);
 const item=new URL('#/p/tag-choice-note',base).href, outline=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(editor==='item'?item:outline),z.goto(mode==='tag-removed'||mode==='title-only'?new URL('#/t/tag-choice',base).href:item)]);
 let pick;
 if(editor==='item'){
  await a.getByRole('button',{name:'Add tag',exact:true}).click();
  pick=a.getByRole('dialog',{name:'Add tag',exact:true}).getByRole('button',{name:tag,exact:true});
  assert.deepEqual(await pick.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[tag,'rtl']);
 }else{
  const text=a.locator('.oitem[data-id="tag-choice-note"] textarea.ltxt');
  await text.fill((mode==='title-only'?newer:'Document')+' #');
  pick=a.getByRole('option',{name:tag,exact:true});await pick.waitFor();
 }
 const read=()=>a.evaluate(async()=>{const U=Ultima;return {note:JSON.parse(await U.data.read('/nodes/tag-choice-note.json')),tag:await U.tags.get('tag-choice'),values:await U.tags.dataOf('tag-choice-note')};});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected fixture state did not arrive.');}
 if(mode==='node-removed'){
  await z.getByRole('button',{name:'Delete page',exact:true}).click();
  await z.getByRole('dialog',{name:'Delete page',exact:true}).getByRole('button',{name:'Delete',exact:true}).click();
  await until(async()=>(await read()).note.deleted);
 }else if(mode==='tag-removed'||mode==='title-only'){
  await z.getByRole('button',{name:'Tag settings',exact:true}).first().click();
  await z.getByRole('button',{name:'Delete tag',exact:true}).click();
  await z.getByRole('dialog',{name:'Delete tag',exact:true}).getByRole('button',{name:'Delete tag',exact:true}).click();
  await until(async()=>!(await read()).tag);
 }else{
  const title=z.getByRole('textbox',{name:'Page title',exact:true});await title.fill(newer);await title.press('Tab');
  await until(async()=>(await read()).note.title===newer);
 }
 await pick.click();
 if(mode==='fresh'){
  await until(async()=>(await read()).values.tags.includes('tag-choice'));
  const done=await read();assert.equal(done.note.title,newer);assert.equal(done.values.values['tag-choice'].memo,'');
 }else{
  const notice=a.getByRole('dialog',{name:'Tag not added',exact:true});await notice.waitFor();
  const done=await read();assert.deepEqual(done.values.tags,[]);assert.deepEqual(done.values.values,{});
  if(mode==='node-removed')assert.equal(done.note.deleted,true);else assert.equal(done.tag,null);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+`/tag-choice-${editor}-${mode}.png`,animations:'disabled'});
  if(mode==='title-only'){
   assert.equal(done.note.title,'Document','refused tag does not partially save a typed title');
   await notice.getByRole('button',{name:'Save title only',exact:true}).click();
   await until(async()=>(await read()).note.title===newer);
   assert.deepEqual((await read()).values.tags,[]);
  }else await notice.getByRole('button',{name:'OK',exact:true}).click();
 }
 console.log(JSON.stringify({mode,editor,passed:true}));
}finally{await browser.close();}
