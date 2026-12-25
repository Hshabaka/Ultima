/* Verify real Item UI and release cache with a read-only synthetic provider listing. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), before=(process.env.C06_BASELINE ? new URL(process.env.C06_BASELINE) : null), engine=process.env.ENGINE||'chromium';
assert.ok([base,before].filter(Boolean).every(u=>u.hostname==='127.0.0.1'));
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const file={provider:'od',id:'sample-only',name:'مستند (Example 12).txt',rev:'synthetic-release',size:3};
const local=(c,url)=>c.route('**/*',r=>{const q=r.request();return q.method()==='GET'&&new URL(q.url()).origin===url.origin?r.continue():r.abort();});
const sign=c=>c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
const seed=p=>p.evaluate(async()=>{
 await Ultima.tree.createFromDraft('cloud-pick-only',{title:'Synthetic attachment field'});
 await Ultima.data.save('/tags/cloud-pick-tag.json',JSON.stringify({v:1,id:'cloud-pick-tag',name:'Attachment fixture',fields:[{id:'cloud',name:'Cloud file',type:'od'}]}));
 await Ultima.tags.tag('cloud-pick-only','cloud-pick-tag');
});
const mockList=p=>p.evaluate(f=>{window.listCalls=0;Ultima.cloudFiles.list=async()=>{window.listCalls++;return [f];};},file);
const wait=async check=>{for(let i=0;i<160;i++){if(await check())return;await new Promise(r=>setTimeout(r,75));}throw Error('Timed out waiting for browser state');};
const metrics=p=>p.evaluate(()=>{
 const js=performance.getEntriesByType('resource').filter(x=>['script','link'].includes(x.initiatorType)&&/\.(?:js|css)$/.test(new URL(x.name).pathname));
 const n=performance.getEntriesByType('navigation')[0];
 return {requests:js.length+1,encoded:js.reduce((a,e)=>a+e.encodedBodySize,n.encodedBodySize),decoded:js.reduce((a,e)=>a+e.decodedBodySize,n.decodedBodySize),picker:js.some(x=>x.name.endsWith('/js/cloud-picker.js'))};
});
const choose=p=>p.getByRole('button',{name:'Choose file for Cloud file',exact:true});
const listing=p=>p.getByRole('dialog',{name:'OneDrive',exact:true}).getByRole('button',{name:file.name+' Link file',exact:true});
try{
 for(const signed of [false,true]){
  const stats=[];for(const site of [before,base].filter(Boolean)){
   const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,site);if(signed)await sign(c);
   const p=await c.newPage();await p.goto(site.href);await p.locator(signed?'#signin.on':'.gate h1').waitFor();stats.push(await metrics(p));await c.close();
  }
  const candidate=stats.at(-1);assert.equal(candidate.picker,false);
  if(before){
  assert.ok(stats.every(s=>!s.picker));assert.equal(stats[0].requests,stats[1].requests);assert.ok(stats[1].encoded<stats[0].encoded&&stats[1].decoded<stats[0].decoded);
  console.log(JSON.stringify({engine,signed,baseline:stats[0],candidate:stats[1]}));
  }else console.log(JSON.stringify({engine,signed,candidate}));
 }
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,base);await sign(c);
 const p=await c.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();await seed(p);
 await p.goto(new URL('#/p/cloud-pick-only',base).href);await choose(p).waitFor();await mockList(p);
 let release,hits=0;const other=await readFile(process.env.OLD_CLOUD_UI);
 await p.route('**/js/cloud-picker.js',async r=>{hits++;if(hits===1)await new Promise(done=>{release=done;});return hits<=2?r.fulfill({status:200,contentType:'application/javascript',body:other}):r.continue();});
 await choose(p).click();await p.getByText('Loading cloud files…',{exact:true}).waitFor();await wait(()=>release);
 await p.getByRole('button',{name:'Close onedrive',exact:true}).click();release();await wait(()=>p.evaluate(()=>!document.querySelector('script[src="js/cloud-picker.js"]')));
 assert.equal(await p.locator('#sets').isVisible(),false);assert.equal(await p.evaluate(()=>window.listCalls),0);assert.equal(await p.evaluate(()=>typeof Ultima.cloudPicker),'undefined');
 await choose(p).click();await p.getByRole('dialog',{name:'Cloud file picker did not load',exact:true}).getByRole('button',{name:'OK',exact:true}).click();
 assert.equal(await p.evaluate(()=>window.listCalls),0);assert.equal(await p.evaluate(()=>typeof Ultima.cloudPicker),'undefined');
 await choose(p).click();await listing(p).waitFor();assert.equal(hits,3);
 assert.deepEqual(await listing(p).locator('.cl-label').evaluate(e=>[e.textContent,getComputedStyle(e).direction,e.querySelector('bdi').textContent]),[file.name,'rtl','.txt']);
 if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/cloud-picker-${engine}.png`,animations:'disabled'});
 await listing(p).click();await p.locator('.pcl .pfilename').filter({hasText:file.name}).waitFor();
 await p.getByRole('button',{name:'Replace file in Cloud file',exact:true}).click();await listing(p).waitFor();assert.equal(hits,3);
 await p.getByRole('button',{name:'Close onedrive',exact:true}).click();await c.close();
 if(engine==='chromium'){
  const stale=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(stale,base);await sign(stale);
  const moving=await stale.newPage();await moving.goto(base.href);await moving.locator('#signin.on').waitFor();await seed(moving);await moving.goto(new URL('#/p/cloud-pick-only',base).href);await mockList(moving);
  let finishLate;await moving.route('**/js/cloud-picker.js',async r=>{await new Promise(done=>{finishLate=done;});await r.continue();});
  await choose(moving).click();await moving.getByText('Loading cloud files…',{exact:true}).waitFor();await wait(()=>finishLate);
  await moving.evaluate(()=>{Ultima.session.changing=true;});finishLate();await moving.locator('#sets').waitFor({state:'hidden'});
  assert.equal(await moving.evaluate(()=>window.listCalls),0);await stale.close();
  const off=await browser.newContext({viewport:{width:390,height:820},reducedMotion:'reduce'});await local(off,base);await sign(off);
  const w=await off.newPage();await w.goto(base.href);await w.locator('#signin.on').waitFor();await seed(w);
  const ver=await (await w.request.get(new URL('files.json',base).href)).json();
  await wait(()=>w.evaluate(async v=>{if(!navigator.serviceWorker.controller||!await caches.has('ult-release-pointer-v2'))return false;const m=await caches.open('ult-release-pointer-v2');return (await (await m.match(new URL('__current-release__',location.href)))?.text())?.startsWith('ult-release-v2-'+v+'-');},ver.v));
  await off.setOffline(true);const q=await off.newPage();await q.goto(new URL('index.html#/p/cloud-pick-only',base).href);await choose(q).waitFor();assert.equal(await q.evaluate(()=>navigator.onLine),false);
  await mockList(q);await choose(q).click();await listing(q).waitFor();assert.equal(await q.evaluate(()=>typeof Ultima.cloudPicker),'function');
  if(process.env.SHOTS)await q.screenshot({path:`${process.env.SHOTS}/cloud-picker-offline-fixture.png`,animations:'disabled'});
  console.log(JSON.stringify({engine,accountTransitionNeverListed:true,offlineCache:true,providerListingMocked:true,release:ver.v}));
 }
 console.log(JSON.stringify({engine,wrongModuleBlocked:true,cancelNeverLists:true,retry:true,itemField:true,rtl:true,reuse:true}));
}finally{await browser.close();}
