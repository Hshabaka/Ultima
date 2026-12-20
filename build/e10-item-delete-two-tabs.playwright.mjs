/* Item Delete must not include a child added after the confirmation was shown. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'child';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage(); for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const title='وثيقة (Original 1)', child='ملاحظة لاحقة (Child 2)', changed='وثيقة أحدث (New 3)';
 await a.evaluate(async ({title,child,mode})=>{
  const U=Ultima;await U.tree.createFromDraft('e10-delete-root',{title});
  if(mode==='fresh'||mode==='rollback')await U.tree.createFromDraft('e10-delete-child',{title:child,parent:'e10-delete-root'});
 },{title,child,mode});
 const href=new URL('#/p/e10-delete-root',base).href;await Promise.all([a.goto(href),b.goto(href)]);
 const read=()=>b.evaluate(async()=> (await Ultima.data.list('/nodes/')).map(f=>JSON.parse(f.content)).filter(n=>n.id==='e10-delete-root'||n.parent==='e10-delete-root'));
 async function until(fn){for(let i=0;i<105;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected stored state not reached.');}
 await a.getByRole('button',{name:'Delete page',exact:true}).click();
 const confirm=a.getByRole('dialog',{name:'Delete page',exact:true});
 await confirm.getByRole('button',{name:'Cancel'}).waitFor();
 if(process.env.BASELINE!=='1'){
  assert.deepEqual(await confirm.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[title,'rtl']);
  if(process.env.SHOTS&&mode==='child')await a.screenshot({path:process.env.SHOTS+'/item-delete-confirmation-rtl.png',animations:'disabled'});
 }
 if(mode==='child'){
  const input=b.getByRole('textbox',{name:'Add a line at the end of this page'});await input.fill(child);await input.press('Enter');
  await until(async()=>(await read()).length===2);
 }else if(mode==='title'){
  const input=b.getByRole('textbox',{name:'Page title',exact:true});await input.fill(changed);await input.press('Tab');
  await until(async()=>(await read())[0].title===changed);
 }else if(mode==='rollback'){
  await a.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,...a){if(this.name==='files'&&v.path==='/nodes/e10-delete-child.json'&&JSON.parse(v.content).deleted)throw new DOMException('Synthetic second write refused','QuotaExceededError');return put.call(this,v,...a);};});
 }
 await confirm.getByRole('button',{name:'Delete',exact:true}).click();
 if(process.env.BASELINE==='1'||mode==='fresh'){
  await until(async()=>(await read()).every(n=>n.deleted));
  const rows=await read();assert.ok(rows.length===2||mode==='title');assert.ok(rows.every(n=>n.trashGroup===rows[0].trashGroup));
 }else{
  await a.getByRole('dialog',{name:'Delete page',exact:true}).getByText(mode==='rollback'?'could not be moved':'Nothing moved to the Bin',{exact:false}).waitFor();
  assert.ok((await read()).every(n=>!n.deleted));
  if(mode==='title')assert.equal((await read())[0].title,changed);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+`/item-delete-${mode}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
