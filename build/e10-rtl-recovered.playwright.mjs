/* E10 mixed-direction Data/Recovered overlays, isolated synthetic media names and notes. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const p=await c.newPage();p.setDefaultTimeout(9000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const backup='نسخة محفوظة (Review 19)',unplaced='صفحة مستعادة (Orphan 20)',file='تنزيل (File 21).txt';
 await p.evaluate(async ({backup,unplaced,file})=>{
  const U=Ultima;
  await U.tree.createFromDraft('rtl-unplaced',{title:unplaced,parent:'unavailable-parent'});
  U.sync.backups=async()=>[{path:'/nodes/rtl-backup.json',ts:Date.now(),kept:'mine',content:JSON.stringify({id:'rtl-backup',v:1,title:backup})}];
  U.cloudUI.downloads=async()=>[{id:'rtl-download',provider:'od',name:file,size:12,rev:'synthetic'}];
 },{backup,unplaced,file});
 const checks=[];
 async function check(name,locator,value){
  await locator.waitFor();const got=await locator.evaluate(e=>({text:e.textContent,dir:getComputedStyle(e).direction,suffix:e.querySelector('bdi')?.textContent}));
  assert.equal(got.text,value);checks.push({name,actual:got.dir});if(!process.env.BASELINE&&value.endsWith('.txt'))assert.equal(got.suffix,'.txt');
 }
 await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('button[data-tab="bin"]').click();
 await p.locator('button[data-pane="data"]').click();await check('Bin Data file',p.locator('.bbody .bt').filter({hasText:file}),file);
 await p.locator('button[data-pane="recovered"]').click();await check('Recovered local conflict copy',p.locator('.bbody .bt').filter({hasText:backup}),backup);
 await check('Recovered unplaced page',p.locator('.bbody .bt').filter({hasText:unplaced}),unplaced);
 await p.getByRole('button',{name:'View kept copy',exact:true}).click();
 const dialog=p.getByRole('dialog',{name:backup,exact:true});await check('Recovered preview title',dialog.getByRole('heading'),backup);
 const view=dialog.locator('.bview');assert.ok((await view.textContent()).startsWith(backup+'\n'));
 if(!process.env.BASELINE) assert.equal(await view.evaluate(e=>getComputedStyle(e).unicodeBidi),'plaintext');
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/rtl-recovered-preview.png'});
 console.log(JSON.stringify(checks));if(process.env.BASELINE==='1') assert.ok(checks.some(x=>x.actual==='ltr'));else assert.ok(checks.every(x=>x.actual==='rtl'));
}finally{await b.close();}
