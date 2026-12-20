/* A focused special line can still be removed with Delete, but only as displayed. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'move', kind=process.env.KIND||'img';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const name=kind==='img'?'ملف Report.txt':'مرجع (Reference)';
 await a.evaluate(async({name,kind})=>{
  await Ultima.tree.createFromDraft('target-special',{title:name,order:1});
  await Ultima.tree.createFromDraft('dest-special',{title:'Destination folder',order:2});
  await Ultima.tree.createFromDraft('e10-special-line',{title:kind==='img'?name:'',t:kind,ref:kind==='ref'?'target-special':'',img:kind==='img'?'e10-file':'',plain:true,order:3});
  if(kind==='img')await Ultima.data.save('/media/e10-file.json',JSON.stringify({v:1,id:'e10-file',name,mime:'text/plain',data:'data:text/plain;base64,YQ=='}));
 },{name,kind});
 await Promise.all([a.goto(new URL('#/h/nd',base).href),z.goto(new URL('#/h/nd',base).href)]);
 const selector='.oitem[data-id="e10-special-line"]',special=z.locator(selector+' .special');await special.waitFor();
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected store state did not arrive.');}
 const stored=()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/e10-special-line.json')));
 if(mode==='move'){
  await a.locator(selector+' .seldot').click();await a.getByRole('button',{name:'Move selected lines'}).click();
  await a.locator('.pkrow').filter({hasText:'Destination folder'}).click();await until(async()=>(await stored()).parent==='dest-special');
 }
 if(process.env.BASELINE!=='1'){
  const nameNode=special.getByText(name,{exact:true});await nameNode.waitFor();
  assert.equal(await nameNode.evaluate(e=>getComputedStyle(e).direction),'rtl');
  if(kind==='img'){
   const extension=await nameNode.locator('bdi').evaluate(e=>{
    const p=e.parentElement, range=document.createRange();range.selectNode(p.firstChild);
    return [e.textContent,getComputedStyle(e).direction,range.toString(),e.getBoundingClientRect().left>=range.getBoundingClientRect().right-.5];
   });
   assert.deepEqual(extension,['.txt','ltr','Report',true]);
  }
 }
 await special.press('Delete');
 if(process.env.BASELINE==='1'||mode==='fresh'){
  await until(async()=>!!(await stored()).deleted);
  if(mode==='move')assert.equal((await stored()).parent,'dest-special');
  if(kind==='img')assert.notEqual(await a.evaluate(()=>Ultima.data.read('/media/e10-file.json')),null);
 }else{
  await z.getByRole('alert').filter({hasText:'The line changed in another tab'}).waitFor();
  assert.equal((await stored()).parent,'dest-special');assert.ok(!(await stored()).deleted);
  if(process.env.SHOTS)await z.screenshot({path:process.env.SHOTS+`/special-key-delete-${kind}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,kind,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
