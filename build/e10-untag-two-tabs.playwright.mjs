/* Removing a tag must not discard a field saved in the other live tab. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),editor=process.env.EDITOR||'item', mode=process.env.MODE||'stale';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const tag='مشروع (Tag)',changed='نص أحدث (New)';
 await a.evaluate(async tag=>{
  const U=Ultima;await U.tree.createFromDraft('e10-untag-note',{title:'Note'});
  await U.data.save('/tags/e10-untag-tag.json',JSON.stringify({v:1,id:'e10-untag-tag',name:tag,fields:[{id:'memo',name:'Memo',type:'text'}],views:[{id:'main',type:'list',name:'List'}]}));
  await U.tags.tag('e10-untag-note','e10-untag-tag');await U.tags.setValue('e10-untag-note','e10-untag-tag','memo','Original');
 },tag);
 const item=new URL('#/p/e10-untag-note',base).href;
 await Promise.all([a.goto(item),z.goto(editor==='item'?item:new URL('#/h/nd',base).href)]);
 const chip=z.locator('.chip').filter({hasText:tag});await chip.waitFor();
 const read=()=>a.evaluate(()=>Ultima.tags.dataOf('e10-untag-note'));
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected tag state did not arrive.');}
 if(mode!=='fresh'){
  const owner=mode==='own'?z:a, edit=owner.getByRole('textbox',{name:'Memo',exact:true});
  await edit.fill(changed);await edit.press('Tab');await until(async()=>(await read()).values['e10-untag-tag'].memo===changed);
 }
 await chip.hover();await chip.getByRole('button',{name:'Remove tag from item',exact:true}).click();
 if(process.env.BASELINE==='1'||mode!=='stale')await until(async()=>!(await read()).tags.length);
 else{
  const dialog=z.getByRole('dialog',{name:'Tag changed',exact:true});await dialog.waitFor();
  const state=await read();assert.deepEqual(state.tags,['e10-untag-tag']);assert.equal(state.values['e10-untag-tag'].memo,changed);
  if(process.env.SHOTS)await z.screenshot({path:process.env.SHOTS+`/untag-${editor}-stale.png`,animations:'disabled'});
  await dialog.getByRole('button',{name:'OK',exact:true}).click();
  if(editor==='item')await z.waitForFunction(value=>Array.from(document.querySelectorAll('textarea')).some(t=>t.value===value),changed);
 }
 console.log(JSON.stringify({editor,mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
