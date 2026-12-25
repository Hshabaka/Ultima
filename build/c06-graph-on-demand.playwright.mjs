/* Synthetic fixtures only. Compare document startup separately from background PWA installation. */
import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';
const base=new URL(process.env.BASE), before=(process.env.C06_BASELINE ? new URL(process.env.C06_BASELINE) : null), engine=process.env.ENGINE||'chromium';
assert.ok([base,before].filter(Boolean).every(u=>u.hostname==='127.0.0.1'));
const b=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
const local=async(c,origin)=>{await c.route('**/*',r=>new URL(r.request().url()).origin===origin&&r.request().method()==='GET'?r.continue():r.abort());};
const fixture=async c=>c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
const metrics=async(p)=>p.evaluate(()=>{
 const paths=performance.getEntriesByType('resource').filter(x=>['script','link'].includes(x.initiatorType)&&/\.(?:js|css)$/.test(new URL(x.name).pathname));
 const doc=performance.getEntriesByType('navigation')[0];
 return { requests:paths.length+1, encoded:paths.reduce((n,x)=>n+x.encodedBodySize,doc.encodedBodySize), decoded:paths.reduce((n,x)=>n+x.decodedBodySize,doc.decodedBodySize), graph:paths.some(x=>x.name.endsWith('/js/graph.js')), graphModel:paths.some(x=>x.name.endsWith('/js/graph-model.js')), tasksModel:paths.some(x=>x.name.endsWith('/js/tasks-model.js')) };
});
const settle=async(fn,description)=>{for(let i=0;i<180;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}throw new Error(description);};
try{
 for(const signed of [false,true]){
  const stats=[];
  for(const site of [before,base].filter(Boolean)){
   const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,site.origin);if(signed)await fixture(c);
   const p=await c.newPage();await p.goto(site.href);await p.locator(signed?'#signin.on':'.gate h1').waitFor();
   stats.push(await metrics(p));await c.close();
  }
  const candidate=stats.at(-1);assert.ok(!candidate.graph&&!candidate.graphModel&&!candidate.tasksModel);
  if(before){
  assert.equal(stats[0].graph,true);assert.equal(stats[1].graph,false);
  assert.equal(stats[1].graphModel,false);assert.equal(stats[1].tasksModel,false);
  assert.equal(stats[0].requests-stats[1].requests,1);assert.ok(stats[1].encoded<stats[0].encoded&&stats[1].decoded<stats[0].decoded);
  console.log(JSON.stringify({engine,signed,baseline:stats[0],candidate:stats[1]}));
  }else console.log(JSON.stringify({engine,signed,candidate}));
 }
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,base.origin);await fixture(c);
 const p=await c.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 let hold, hits=0; const older=await readFile(process.env.ORIGINAL_GRAPH);
 await p.route('**/js/graph.js',async r=>{hits++;if(hits===1){await new Promise(resolve=>{hold=resolve;});}if(hits<=2)return r.fulfill({status:200,contentType:'application/javascript',body:older});return r.continue();});
 await p.evaluate(()=>Ultima.go('graph'));await settle(()=>!!hold,'Graph was never requested');
 await p.evaluate(()=>{Ultima.refresh();Ultima.go('home');});await p.waitForURL(u=>!u.hash);hold();await settle(()=>p.evaluate(()=>!document.querySelector('script[src="js/graph.js"]')),'Stale load never settled');
 assert.equal(await p.locator('.gcv').count(),0);assert.equal(await p.getByText('Graph could not load.',{exact:false}).count(),0);assert.equal(await p.evaluate(()=>!window.Ultima.graphRender),true);
 await p.evaluate(()=>Ultima.go('graph'));await p.getByRole('button',{name:'Try Graph again'}).waitFor();assert.equal(hits,2);assert.equal(await p.evaluate(()=>!Ultima.graphRender),true);
 await p.getByRole('button',{name:'Try Graph again'}).click();await p.locator('.gcv').waitFor();assert.equal(hits,3);assert.equal(await p.evaluate(()=>typeof Ultima.graphRender),'function');
 await p.evaluate(()=>Ultima.go('home'));await p.waitForURL(u=>!u.hash);await p.evaluate(()=>Ultima.go('graph'));await p.locator('.gcv').waitFor();assert.equal(hits,3);
 await c.close();
 // Real offline first visit to Graph after the release was prepared. Use a fresh browser tab.
 const off=await b.newContext({viewport:{width:390,height:820},reducedMotion:'reduce'});await local(off,base.origin);await fixture(off);
 const warm=await off.newPage();await warm.goto(base.href);await warm.locator('#signin.on').waitFor();
 const ver=await (await warm.request.get(new URL('files.json',base).href)).json();
 await settle(()=>warm.evaluate(async v=>{if(!navigator.serviceWorker.controller||!await caches.has('ult-release-pointer-v2'))return false;const meta=await caches.open('ult-release-pointer-v2');const r=await meta.match(new URL('__current-release__',location.href));return (await r?.text())?.startsWith('ult-release-v2-'+v+'-');},ver.v),'Offline release not prepared');
 const outage=process.env.ORIGIN_DOWN_FILE;
 if(outage)await writeFile(outage,'down');else await off.setOffline(true);
 try{
  const q=await off.newPage();await q.goto(new URL('index.html#/graph',base).href);await q.getByRole('application',{name:/Graph, \d+ nodes/}).waitFor();assert.equal(await q.evaluate(()=>typeof Ultima.graphRender),'function');
  if(process.env.SHOTS)await q.screenshot({path:process.env.SHOTS+'/c06-offline-graph-'+engine+'.png',animations:'disabled'});
 }finally{if(outage)await unlink(outage);}
 console.log(JSON.stringify({engine,olderGraphRefused:true,noStaleRouteSwap:true,retryThenReuse:true,offlineDeepLink:true,offlineTest:outage?'origin unavailable':'browser offline',release:ver.v}));
}finally{await b.close();}
