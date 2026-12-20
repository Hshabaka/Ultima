/* A stale Item composer may not file a new text or attachment beneath a deleted parent. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'stale-file';
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const name=mode==='stale-text'?'نص محفوظ (Draft)':'ملف طفل (Draft).txt', bytes=Buffer.from('Synthetic child file.');
 await a.evaluate(async()=>{const U=Ultima;await U.tree.createFromDraft('stale-child-parent',{title:'Fixture parent'});await U.home.editTabs(t=>t.push({id:'alternate-home',name:'وجهة جديدة (Home)',order:9}));});
 const item=new URL('#/p/stale-child-parent',base).href;await Promise.all([a.goto(item),b.goto(item)]);
 const composer=a.getByRole('textbox',{name:'Add a line at the end of this page'});await composer.waitFor();
 const read=()=>b.evaluate(async()=>{const U=Ultima;return{notes:(await U.data.list('/nodes/')).map(r=>JSON.parse(r.content)),media:(await U.data.list('/media/')).map(r=>JSON.parse(r.content))};});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected fixture state did not arrive.');}
 let picker;
 if(mode!=='stale-text'){
  await composer.fill('/');
  [picker]=await Promise.all([a.waitForEvent('filechooser'),a.getByRole('option',{name:'Image / file',exact:true}).click()]);
 }
 if(mode!=='fresh-file'){
  await b.getByRole('button',{name:'Delete page',exact:true}).click();await b.getByRole('dialog',{name:'Delete page',exact:true}).getByRole('button',{name:'Delete',exact:true}).click();
  await until(async()=>(await read()).notes.find(n=>n.id==='stale-child-parent').deleted);
 }
 if(picker)await picker.setFiles({name,mimeType:'text/plain',buffer:bytes});
 else{await composer.fill(name);await composer.press('Enter');}
 if(mode!=='fresh-file'){
  await a.getByRole('button',{name:'Review Home destination',exact:true}).click();
  const review=a.getByRole('dialog',{name:'Choose where to save the draft',exact:true});
  await review.getByText('The parent page is no longer available.',{exact:false}).waitFor();
  const label=review.locator('.ptext > bdi');assert.deepEqual(await label.evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[name,'rtl']);
  if(picker)assert.deepEqual(await label.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),['.txt','ltr']);
  const early=await read();assert.equal(early.notes.length,1);assert.equal(early.media.length,0);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+`/child-composer-${mode}.png`,animations:'disabled'});
  await review.getByRole('button',{name:'وجهة جديدة (Home)',exact:true}).click();
 }
 await until(async()=>(await read()).notes.some(n=>n.title===name));
 const end=await read(), saved=end.notes.find(n=>n.title===name);assert.ok(saved&&!saved.deleted);
 if(mode==='fresh-file')assert.equal(saved.parent,'stale-child-parent');
 else{assert.equal(saved.parent,null);assert.equal(saved.tab,'alternate-home');}
 if(picker){assert.equal(end.media.length,1);assert.equal(saved.img,end.media[0].id);assert.deepEqual(Buffer.from(end.media[0].data.split(',').at(-1),'base64'),bytes);}
 else assert.equal(end.media.length,0);
 console.log(JSON.stringify({mode,passed:true}));
}finally{await browser.close();}
