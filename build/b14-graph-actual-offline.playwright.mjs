/* Real Ultima, Cache Storage and the Graph adapter in Chromium. All provider traffic is
   intercepted. The held-copy viewer runs with the browser explicitly offline. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8987/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const results=[];
try {
 for(const conflict of [false,true]){
  const c=await browser.newContext({serviceWorkers:'allow',acceptDownloads:true});
  await installPostEnrollmentFixture(c);
  await installLegacyGenerationStub(c);
  const calls=[],graphHits=[];let ran=false;
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, If-Match, Content-Type','Access-Control-Allow-Methods':'GET, PATCH, OPTIONS','Content-Type':'application/json'};
  await c.route('**/*',async r=>{
   const q=r.request(), u=new URL(q.url());
   if(u.origin===base.origin)return r.continue();
   if(u.origin!=='https://graph.microsoft.com')return r.abort();
   graphHits.push(q.method()+' '+u.pathname);
   if(q.method()==='OPTIONS')return r.fulfill({status:204,headers});
   const send=(body,status=200)=>r.fulfill({status,headers,json:body});
   const root='/v1.0/me/drive';
   if(u.pathname===root+'/special/approot')return send({id:'fixture-root',folder:{}});
   if(decodeURIComponent(u.pathname)===root+'/items/fixture-root:/Cloud files:')return send({id:'fixture-folder',folder:{}});
   if(u.pathname===root+'/items/fixture-cloud/content'&&ran&&q.method()==='GET')return r.fulfill({status:200,headers:{...headers,'Content-Type':'text/plain'},body:'CLOUD3'});
   if(u.pathname!==root+'/items/fixture-cloud')return send({error:{code:'notFound'}},404);
   const file={id:'fixture-cloud',file:{},parentReference:{id:'fixture-folder'},name:ran?'Renamed.txt':'Report.txt',size:6,eTag:ran?'r3':(conflict?'r2':'r1')};
   if(q.method()==='GET')return send(file);
   if(q.method()==='PATCH'){
    calls.push({etag:q.headers()['if-match'],body:JSON.parse(q.postData())});
    if(q.headers()['if-match']!==file.eTag)return send({error:{code:'preconditionFailed'}},412);
    ran=true;return send({...file,name:'Renamed.txt',eTag:'r3'});
   }
   return send({error:{code:'methodNotAllowed'}},405);
  });
  await c.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   localStorage.setItem('ultima.od.account',JSON.stringify({id:'fixture',email:'device@example.invalid'}));
  });
  const p=await c.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
  const seed=await p.evaluate(async conflict=>{
   const U=Ultima;U.runSync=()=>Promise.resolve();
   const acct={id:'fixture',email:'device@example.invalid'}, od=U.session.get('od');od.auth.account=()=>acct;od.auth.identity=()=>acct;
   const old={provider:'od',id:'fixture-cloud',name:'Report.txt',size:6,rev:'r1'};
   const fresh={...old,rev:'r2'};
   const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(old.id)));
   const hex=x=>Array.from(typeof x==='string'?new TextEncoder().encode(x):x,b=>b.toString(16).padStart(2,'0')).join('');
   const ref='/cloud-links/od-'+hex(digest)+'.json';
   const record={v:conflict?4:1,item:conflict?fresh:old,place:'Fixture',keep:{unknown:true}};
   await U.store.put({path:ref,content:JSON.stringify(record),v:9,revs:{},sv:{},deleted:false,dirty:true});
   const key=new URL('./__device-files/od/'+hex(acct.email)+'/'+hex(old.id),location.href).href;
   const dup=key+'-prior-key';const cache=await caches.open('ult-device-cloudfiles-v1');
   const response=(item,body)=>new Response(body,{headers:{'X-Ultima-File':encodeURIComponent(JSON.stringify(item)),'Content-Type':'text/plain'}});
   await cache.put(key,response(old,conflict?'staled':'newest'));await cache.put(dup,response(conflict?fresh:old,'newest'));
   if(!conflict){const change=U.data.change;let fail=true;U.data.change=async (path,fn)=>{if(fail&&path===ref){fail=false;const e=new Error('Synthetic temporary storage failure');e.kind='fixture';throw e;}return change(path,fn);};}
   const row=U.cloudUI.line(old,'Fixture',null);row.id='fixture-row';row.style.cssText='position:fixed;top:100px;left:20px;z-index:500';document.body.appendChild(row);
   return {ref,key,dup,record};
  },conflict);
  await p.getByRole('button',{name:'Rename Report.txt'}).click();
  const dialog=p.getByRole('dialog',{name:'Rename file'});
  await dialog.locator('input.cl-rename').first().fill('Renamed');
  await dialog.getByRole('button',{name:'Rename',exact:true}).click();
  await dialog.getByRole('button',{name:'Retry',exact:true}).waitFor({timeout:6000});
  if(process.env.SHOTS&&process.env.STAGE_SHOTS)await p.screenshot({path:process.env.SHOTS+(conflict?'/protected-refusal.png':'/temporary-retry.png')});
  const collect=()=>p.evaluate(async ({ref,key,dup})=>{
    const row=await Ultima.store.get(ref), cache=await caches.open('ult-device-cloudfiles-v1');
    const copies=[];for(const url of [key,dup]){const r=await cache.match(url);copies.push(r?{body:await r.text(),item:JSON.parse(decodeURIComponent(r.headers.get('X-Ultima-File')))}:null);}
    return {body:JSON.parse(row.content),dirty:row.dirty,copies};
  },seed);
  const beforeRetry=await collect();
  await dialog.getByRole('button',{name:'Retry',exact:true}).click();
  if(!conflict)await dialog.waitFor({state:'hidden',timeout:6000});
  else await dialog.getByRole('button',{name:'Retry',exact:true}).waitFor({timeout:6000});
  const afterRetry=await collect();
  if(conflict){
   await p.evaluate(()=>navigator.serviceWorker.ready.then(r=>r.active!==null));
   await p.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:12000});
   await p.keyboard.press('Escape');await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Delete',exact:true}).click();
   await p.getByRole('button',{name:'Data',exact:true}).click();
   const row=p.locator('.brow').filter({hasText:'Report.txt'});await row.getByText('preserved copy',{exact:false}).waitFor();
   const open=row.getByRole('button',{name:'Open Report.txt version r2 from this device'});
   const baseline=graphHits.length;await c.setOffline(true);
   const [prev]=await Promise.all([p.waitForEvent('popup',{timeout:7500}),open.click()]);
   await prev.locator('pre').getByText('newest',{exact:true}).waitFor({timeout:9000});
   assert.equal(await prev.title(),'Report.txt');assert.equal(graphHits.length,baseline);
   if(process.env.SHOTS)await prev.screenshot({path:process.env.SHOTS+'/preserved-offline.png'});
   await prev.close();
   const canon=p.getByRole('button',{name:'Open Renamed.txt version r1 from this device'});
   const [old]=await Promise.all([p.waitForEvent('popup',{timeout:7500}),canon.click()]);
   await old.locator('pre').getByText('staled',{exact:true}).waitFor({timeout:9000});
   assert.equal(await old.title(),'Renamed.txt');assert.equal(graphHits.length,baseline);
   await old.close();console.log('Actual Settings > Delete > Data opened the two exact preserved byte versions offline without a Graph request: Report.txt r2/newest and Renamed.txt r1/staled.');
   await c.setOffline(false);await p.keyboard.press('Escape');
   await p.evaluate(()=>{const row=Ultima.cloudUI.line({provider:'od',id:'fixture-cloud',name:'Renamed.txt',size:6,rev:'r3'},'Demo fresh link',null);row.id='fixture-fresh';row.style.cssText='position:fixed;top:160px;left:20px;z-index:500';document.body.appendChild(row);});
   const [fresh]=await Promise.all([p.waitForEvent('popup',{timeout:7500}),p.locator('#fixture-fresh .cl-open').click()]);
   await fresh.locator('pre').getByText('staled',{exact:true}).waitFor({timeout:9000});
   assert.equal(await fresh.title(),'Renamed.txt');
   assert.equal(graphHits.length,baseline,'opening the held copy made no Graph request');
   await fresh.close();
   const notice=p.getByRole('dialog',{name:'Version uncertain'});
   await notice.waitFor({timeout:9000});
   assert.match(await notice.innerText(),/not claimed to be the current cloud version/);
   await notice.getByRole('button',{name:'OK',exact:true}).click();
   const beforeCompare=await collect();
   assert.deepEqual(beforeCompare.copies.map(x=>[x.body,x.item.rev]),[['staled','r1'],['newest','r2']]);
   await p.locator('#fixture-fresh').getByRole('button',{name:'Compare with cloud (read-only)',exact:true}).click();
   const comparison=p.getByRole('dialog',{name:'Cloud comparison'});
   await comparison.waitFor({timeout:9000});
   assert.match(await comparison.innerText(),/different bytes from the cloud version/);
   assert.match(await comparison.innerText(),/the cloud copy was not stored/);
   assert.deepEqual(await collect(),beforeCompare,'read-only Compare preserved stored references, cache keys, headers and bytes');
   assert.equal(graphHits.slice(baseline).filter(x=>x.endsWith('/fixture-cloud/content')).length,1,'only explicit Compare fetched synthetic Graph bytes');
   assert.deepEqual(calls,[{etag:'r2',body:{name:'Renamed.txt'}}],'Open and Compare did not write to the provider');
   await comparison.getByRole('button',{name:'OK',exact:true}).click();
   console.log('Actual current cloud link opened the r1 device copy without Graph, then explicit Compare fetched synthetic r3 once and preserved both r1/r2 device copies.');
  }
  results.push({conflict,beforeRetry,afterRetry,calls});
  await c.close();
 }
 console.log(JSON.stringify(results,null,2));
 assert.deepEqual(results[0].calls,[{etag:"r1",body:{name:"Renamed.txt"}}]);
 assert.deepEqual(results[1].calls,[{etag:"r2",body:{name:"Renamed.txt"}}]);
 assert.equal(results[0].afterRetry.body.item.name,'Renamed.txt');
 assert.equal(results[0].afterRetry.copies.filter(Boolean).length,1);
 assert.deepEqual(results[1].afterRetry.body,results[1].beforeRetry.body);
 assert.equal(results[1].afterRetry.body.v,4);assert.equal(results[1].afterRetry.dirty,true);
 assert.ok(results[1].afterRetry.copies.some(x=>x?.body==='newest'),'distinct newer offline bytes must remain reachable or retained');
 const canonical=results[1].afterRetry.copies[0];
 assert.notDeepEqual([canonical.body,canonical.item.rev],['staled','r3'],'older canonical bytes must not be stamped as the just-renamed cloud revision');
}finally{await browser.close();}
