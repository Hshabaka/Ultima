/* A Bin confirmation must not permanently delete a page edited in the second tab after review. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),mode=process.env.MODE||'stale';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await installPostEnrollmentFixture(c);
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const title='صفحة (Old)', newer='صفحة أحدث (New)';
 await a.evaluate(t=>Ultima.tree.createFromDraft('e10-bin-review',{title:t}),title);
 const item=new URL('#/p/e10-bin-review',base).href;await Promise.all([a.goto(item),z.goto(item)]);
 const open=z.getByRole('textbox',{name:'Page title',exact:true});await open.waitFor();
 await a.getByRole('button',{name:'Delete page',exact:true}).click();await a.getByRole('dialog',{name:'Delete page'}).getByRole('button',{name:'Delete',exact:true}).click();
 const toast=a.locator('.undobar');await toast.waitFor();
 if(process.env.BASELINE!=='1')assert.deepEqual(await toast.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[title,'rtl']);
 const read=()=>a.evaluate(async()=>{const r=await Ultima.store.get('/nodes/e10-bin-review.json');return r?JSON.parse(r.content):null;});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected Bin state did not arrive.');}
 await until(async()=>(await read())?.deleted);
 await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.getByRole('button',{name:'Delete',exact:true}).click();
 const row=a.locator('.brow').filter({hasText:title}),button=row.getByRole('button',{name:'Delete forever',exact:true});
 if(mode==='bulk-cancel'||mode==='bulk-fresh'){
  await a.getByRole('button',{name:'Delete all',exact:true}).first().click();
  const bulk=a.getByRole('dialog',{name:'Delete all',exact:true});
  assert.deepEqual(await bulk.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[title,'rtl']);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+'/bin-delete-all-review-rtl.png',animations:'disabled'});
  if(mode==='bulk-fresh'){
   await bulk.getByRole('button',{name:'Delete all',exact:true}).click();await until(async()=>await read()===null);
  }else{await bulk.getByRole('button',{name:'Cancel',exact:true}).click();assert.ok((await read()).deleted);}
 }else{
 await button.click();
 await button.getByText('Sure?',{exact:true}).waitFor();
 if(mode==='stale'){
  await open.fill(newer);await open.press('Enter');await until(async()=>(await read())?.title===newer);
 }
 await button.click();
 if(process.env.BASELINE==='1'||mode==='fresh')await until(async()=>await read()===null);
 else{
  await a.getByText('The deleted pages changed.',{exact:false}).waitFor();
  const kept=await read();assert.ok(kept.deleted);assert.equal(kept.title,newer);
  await a.locator('.brow').filter({hasText:newer}).waitFor();
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+'/bin-single-purge-stale.png',animations:'disabled'});
 }
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
