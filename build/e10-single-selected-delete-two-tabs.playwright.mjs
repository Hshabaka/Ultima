/* Single ordinary selection Delete, in Outline and Tasks, vs a late child. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), route=process.env.ROUTE||'outline', mode=process.env.MODE||'child';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(()=>Ultima.tree.createFromDraft('e10-one-root',{title:'مهمة (First task)',cb:1}));
 const href=x=>new URL(x,base).href;
 await Promise.all([a.goto(href(route==='outline'?'#/h/nd':'#/tasks')),b.goto(href('#/p/e10-one-root'))]);
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected stored state did not arrive.');}
 const read=()=>b.evaluate(async()=> (await Ultima.data.list('/nodes/')).map(f=>JSON.parse(f.content)).filter(n=>n.id==='e10-one-root'||n.parent==='e10-one-root'));
 await a.locator('.seldot[data-id="e10-one-root"]').click();
 await a.getByRole('button',{name:'Delete selected lines',exact:true}).click();
 const dialog=a.getByRole('dialog',{name:'Delete lines',exact:true});await dialog.getByRole('button',{name:'Delete',exact:true}).waitFor();
 if(process.env.BASELINE!=='1'){
  assert.deepEqual(await dialog.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),['مهمة (First task)','rtl']);
  if(process.env.SHOTS&&mode==='child')await a.screenshot({path:process.env.SHOTS+`/single-selected-delete-${route}-review.png`,animations:'disabled'});
 }
 if(mode==='child'){
  const input=b.getByRole('textbox',{name:'Add a line at the end of this page'});await input.fill('New child in other tab');await input.press('Enter');
  await until(async()=>(await read()).length===2);
 }else if(mode==='title'){
  const title=b.getByRole('textbox',{name:'Page title',exact:true});await title.fill('Title changed in second tab');await title.press('Tab');
  await until(async()=>(await read())[0].title==='Title changed in second tab');
 }
 await dialog.getByRole('button',{name:'Delete',exact:true}).click();
 if(process.env.BASELINE==='1'||mode==='fresh'){
  await until(async()=>(await read()).find(n=>n.id==='e10-one-root')?.deleted);
  const rows=await read();const child=rows.find(n=>n.parent==='e10-one-root');
  if(mode==='child')assert.equal(!!child?.deleted,route==='tasks');
 }else{
  await a.getByRole('dialog',{name:'Could not finish',exact:true}).getByText('No selected lines moved to the Bin.',{exact:false}).waitFor();
  const rows=await read();assert.ok(rows.every(n=>!n.deleted));
  if(mode==='child')assert.equal(rows.length,2);else assert.equal(rows[0].title,'Title changed in second tab');
  if(process.env.SHOTS&&mode==='child')await a.screenshot({path:process.env.SHOTS+`/single-selected-delete-${route}.png`,animations:'disabled'});
  if(mode==='child'){
   const refused=a.getByRole('dialog',{name:'Could not finish',exact:true});
   const old=await a.locator('.oitem[data-id="e10-one-root"]').elementHandle();
   await refused.getByRole('button',{name:'OK',exact:true}).click();
   await a.waitForFunction(el=>!el.isConnected, old);
   await a.locator('.seldot[data-id="e10-one-root"]').click();
   await a.getByRole('button',{name:'Delete selected lines',exact:true}).click();
   await dialog.getByText('and the 1 line under it?',{exact:false}).waitFor();
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
   assert.ok((await read()).every(n=>!n.deleted));
  }
 }
 console.log(JSON.stringify({route,mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
