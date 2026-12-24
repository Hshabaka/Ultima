/* New local attachment on Home: bytes and link wait for a live filing destination. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'stale';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const old='المصدر (Old)', next='الوجهة (New)', filename='ملف (Test).txt', bytes=Buffer.from('Local fixture bytes only.');
 await a.evaluate(async ({names,mode})=>{
  await Ultima.home.editTabs(t=>t.splice(0,t.length,{id:'block-old',name:names[0],order:0},{id:'block-new',name:names[1],order:1}));
  if(mode==='existing')await Ultima.tree.createFromDraft('old-existing',{title:'Existing title',tab:'block-old'});
 },{names:[old,next],mode});
 const full=new URL('#/h/block-old',base).href;await Promise.all([a.goto(full),z.goto(full)]);
 if(process.env.BASELINE!=='1')await z.locator('#dock-composer').waitFor();
 if(mode==='existing')await z.locator('.oitem[data-id="old-existing"] textarea.ltxt').fill('Existing title /');
 else await z.locator('.addbar').getByRole('button',{name:'Blocks',exact:true}).click();
 const [chooser]=await Promise.all([z.waitForEvent('filechooser'),z.getByRole('option',{name:'Image / file',exact:true}).click()]);
 async function until(fn){for(let i=0;i<115;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected state did not arrive.');}
 const stale=mode==='stale'||mode==='existing';
 if(stale){
  await a.locator('#signin.on').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.locator('button[data-tab="view"]').click();
  await a.getByRole('button',{name:'Delete '+old,exact:true}).click();await a.getByRole('dialog',{name:'Delete tab'}).getByRole('button',{name:'Delete',exact:true}).click();
  await until(()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.every(t=>t.id!=='block-old')));
 }else if(mode==='quota'){
  await z.evaluate(()=>{const add=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(n,...args){if(this.name==='files'&&n.path.startsWith('/media/'))throw new DOMException('Synthetic media write refused','QuotaExceededError');return add.call(this,n,...args);};});
 }
 await chooser.setFiles({name:filename,mimeType:'text/plain',buffer:bytes});
 const read=()=>a.evaluate(async()=>{const [nodes,media]=await Promise.all([Ultima.data.list('/nodes/'),Ultima.data.list('/media/')]);return {nodes:nodes.map(r=>JSON.parse(r.content)),media:media.map(r=>JSON.parse(r.content))};});
 if(process.env.BASELINE==='1'){
  await until(async()=>(await read()).nodes.some(n=>n.t==='img'));
  const state=await read();assert.equal(state.nodes.find(n=>n.t==='img').tab,'block-old');assert.equal(state.media.length,1);
 }else if(mode==='quota'){
  await z.getByText(/Browser storage is full/i).waitFor();assert.deepEqual(await read(),{nodes:[],media:[]});
 }else{
  if(stale){
   if(mode==='stale')await z.getByText('File not saved yet',{exact:true}).waitFor();
   await z.getByRole('button',{name:'Review Home destination',exact:true}).click();
   const modal=z.getByRole('dialog',{name:'Choose where to save the draft',exact:true});
   const label=modal.locator('.ptext > bdi');await label.waitFor();assert.equal(await label.textContent(),filename);
   assert.equal(await label.evaluate(e=>getComputedStyle(e).direction),'rtl');
   assert.deepEqual(await label.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),['.txt','ltr']);
   const pending=await read();assert.deepEqual(pending.media,[]);
   assert.deepEqual(pending.nodes.map(n=>[n.title,n.tab]),mode==='existing'?[['Existing title','block-new']]:[]);
   if(process.env.SHOTS)await z.screenshot({path:process.env.SHOTS+'/home-file-stale-review.png',animations:'disabled'});
   await modal.getByRole('button',{name:next,exact:true}).click();
  }
  await until(async()=>(await read()).nodes.some(n=>n.t==='img'));
  const state=await read(), attached=state.nodes.find(n=>n.t==='img');assert.equal(state.nodes.length,mode==='existing'?2:1);assert.equal(state.media.length,1);
  assert.deepEqual([attached.tab,attached.title,attached.img],[stale?'block-new':'block-old',filename,state.media[0].id]);
  assert.deepEqual(Buffer.from(state.media[0].data.split(',').at(-1),'base64'),bytes);
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
