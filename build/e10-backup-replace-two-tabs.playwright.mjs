/* Backup Replace and a real Item editor honor whichever action was committed first. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'edit-first';
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const archiveName='نسخة (Snapshot)', original='قبل المعاينة (Before)', typed='تعديل أحدث (Newer)';
 const archive=await a.evaluate(async ({archiveName,original})=>{
  const U=Ultima;await U.tree.createFromDraft('backup-edit-fixture',{title:archiveName});
  if(U.loadBackup)await U.loadBackup(true);
  const exported=U.backup.build('raw',await U.data.snapshot());
  await U.tree.patch('backup-edit-fixture',{title:original});return Array.from(exported.bytes);
 },{archiveName,original});
 await b.goto(new URL('#/p/backup-edit-fixture',base).href);
 const user=b.getByRole('textbox',{name:'Page title',exact:true});assert.equal(await user.inputValue(),original);
 await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.getByRole('button',{name:'Backup',exact:true}).click();
 await a.locator('input[aria-label="Choose an Ultima export zip"]').setInputFiles({name:'synthetic-export.zip',mimeType:'application/zip',buffer:Buffer.from(archive)});
 await a.getByRole('button',{name:'Replace…',exact:true}).click();
 const replace=a.getByRole('dialog',{name:"Replace this device's copy?",exact:true});await replace.waitFor();
 const read=()=>b.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/backup-edit-fixture.json')).title);
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected fixture state did not arrive.');}
 if(mode==='edit-first'){
  await user.fill(typed);await user.press('Enter');await until(async()=>await read()===typed);
 }
 await replace.getByRole('button',{name:'Replace',exact:true}).click();
 if(mode==='edit-first'){
  await a.getByRole('dialog',{name:'Preview out of date',exact:true}).waitFor();
  assert.equal(await read(),typed);assert.equal(await a.evaluate(()=>Ultima.data.replaceRecovery()),undefined);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+'/backup-live-edit-refused.png',animations:'disabled'});
 }else{
  await a.getByRole('dialog',{name:'Import done',exact:true}).waitFor();await until(async()=>await read()===archiveName);
  await user.fill(typed);await user.press('Enter');
  const review=b.getByRole('dialog',{name:'Review title',exact:true});await review.waitFor();
  const values=await review.locator('bdi').evaluateAll(es=>es.map(e=>[e.textContent,getComputedStyle(e).direction]));
  assert.deepEqual(values,[[archiveName,'rtl'],[typed,'rtl']]);assert.equal(await read(),archiveName);
  if(process.env.SHOTS)await b.screenshot({path:process.env.SHOTS+'/backup-old-editor-title-review.png',animations:'disabled'});
  await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();
  await b.waitForFunction(text=>document.querySelector('.ptitle')?.value===text,archiveName);
  await until(async()=>await read()===archiveName);
 }
 console.log(JSON.stringify({mode,passed:true}));
}finally{await browser.close();}
