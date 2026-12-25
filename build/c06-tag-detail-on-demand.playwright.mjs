/* Release-matched synthetic tag details; no account or provider calls. */
import assert from 'node:assert/strict';
import {readFile,unlink,writeFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), before=(process.env.C06_BASELINE ? new URL(process.env.C06_BASELINE) : null), engine=process.env.ENGINE||'chromium';
assert.ok([base,before].filter(Boolean).every(u=>u.hostname==='127.0.0.1'));
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const tag='عرض (Sample tag)', route='#/t/c06-lazy';
const local=(c,url)=>c.route('**/*',r=>{const q=r.request();return q.method()==='GET'&&new URL(q.url()).origin===url.origin?r.continue():r.abort();});
const sign=c=>c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
const seed=p=>p.evaluate(async name=>{
 await Ultima.data.save('/tags/c06-lazy.json',JSON.stringify({v:1,id:'c06-lazy',name,color:'#34a46c',fields:[{id:'date',name:'Event date',type:'date'}],views:[{id:'list',type:'list',name:'List',groupBy:null,filters:[]},{id:'cal',type:'calendar',name:'Calendar',range:'week',groupBy:null,filters:[]}]}));
},tag);
const wait=async check=>{for(let i=0;i<150;i++){if(await check())return;await new Promise(r=>setTimeout(r,75));}throw Error('Timed out waiting for browser state');};
const metrics=p=>p.evaluate(()=>{
 const js=performance.getEntriesByType('resource').filter(x=>['script','link'].includes(x.initiatorType)&&/\.(?:js|css)$/.test(new URL(x.name).pathname));
 const n=performance.getEntriesByType('navigation')[0];
 return {requests:js.length+1,encoded:js.reduce((a,e)=>a+e.encodedBodySize,n.encodedBodySize),decoded:js.reduce((a,e)=>a+e.decodedBodySize,n.decodedBodySize),detail:js.some(x=>x.name.endsWith('/js/tagpage.js')),graph:js.some(x=>x.name.endsWith('/js/graph.js'))};
});
const enter=(p,href=base)=>p.goto(new URL('#/tags',href).href);
const pick=p=>p.locator('.tag-list button').filter({hasText:'Sample tag'}).click();
try {
 for(const signed of [false,true]){
  const sample=[];
  for(const u of [before,base].filter(Boolean)){
   const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,u);if(signed)await sign(c);
   const p=await c.newPage();await p.goto(u.href);await p.locator(signed?'#signin.on':'.gate h1').waitFor();sample.push(await metrics(p));await c.close();
  }
  const candidate=sample.at(-1);assert.ok(!candidate.detail&&!candidate.graph);
  if(before){
  assert.equal(sample[0].detail,true);assert.equal(sample[1].detail,false);assert.ok(sample.every(x=>!x.graph));
  assert.equal(sample[0].requests-sample[1].requests,1);assert.ok(sample[1].encoded<sample[0].encoded&&sample[1].decoded<sample[0].decoded);
  console.log(JSON.stringify({engine,signed,baseline:sample[0],candidate:sample[1]}));
  }else console.log(JSON.stringify({engine,signed,candidate}));
 }
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,base);await sign(c);const p=await c.newPage();p.setDefaultTimeout(10000);
 await p.goto(base.href);await p.locator('#signin.on').waitFor();await seed(p);await enter(p);
 assert.equal(await p.evaluate(()=>typeof Ultima.tagpage),'undefined');
 const older=await readFile(process.env.ORIGINAL_TAGPAGE);let hits=0, release;
 await p.route('**/js/tagpage.js',async r=>{hits++;if(hits===1)await new Promise(ok=>{release=ok;});if(hits<=2)return r.fulfill({status:200,contentType:'application/javascript',body:older});return r.continue();});
 await pick(p);await p.getByText('Loading tag…',{exact:true}).waitFor();await wait(()=>release);
 await p.evaluate(()=>Ultima.go('home'));await p.waitForURL(u=>!u.hash);release();
 await wait(()=>p.evaluate(()=>!document.querySelector('script[src="js/tagpage.js"]')));
 assert.equal(await p.locator('.tsplit').count(),0);assert.equal(await p.getByRole('button',{name:'Try tag again'}).count(),0);assert.equal(await p.evaluate(()=>typeof Ultima.tagpage),'undefined');
 await enter(p);await pick(p);await p.getByRole('button',{name:'Try tag again'}).waitFor();assert.equal(hits,2);assert.equal(await p.evaluate(()=>typeof Ultima.tagpage),'undefined');
 await p.getByRole('button',{name:'Try tag again'}).click();await p.locator('.tname').waitFor();assert.equal(await p.locator('.tname').textContent(),tag);assert.equal(hits,3);
 assert.equal(await p.locator('.tname').evaluate(e=>getComputedStyle(e).direction),'rtl');
 await p.getByRole('button',{name:'Calendar',exact:true}).click();await p.getByRole('button',{name:'Week',exact:true}).waitFor();
 await p.getByRole('button',{name:'Tag settings',exact:true}).click();await p.locator('.tsplit .tright').waitFor();
 if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/tag-detail-${engine}.png`,animations:'disabled'});
 await p.evaluate(()=>Ultima.go('tags'));await p.waitForURL('**/#/tags');await pick(p);await p.locator('.tname').waitFor();assert.equal(hits,3);
 await c.close();
 const off=await browser.newContext({viewport:{width:390,height:820},reducedMotion:'reduce'});await local(off,base);await sign(off);
 const warm=await off.newPage();await warm.goto(base.href);await warm.locator('#signin.on').waitFor();await seed(warm);
 const ver=await (await warm.request.get(new URL('files.json',base).href)).json();
 await wait(()=>warm.evaluate(async v=>{if(!navigator.serviceWorker.controller||!await caches.has('ult-release-pointer-v2'))return false;
   const meta=await caches.open('ult-release-pointer-v2');const r=await meta.match(new URL('__current-release__',location.href));return (await r?.text())?.startsWith('ult-release-v2-'+v+'-');},ver.v));
 const down=process.env.ORIGIN_DOWN_FILE;
 if(down)await writeFile(down,'down');else await off.setOffline(true);
 try{
  const q=await off.newPage();await q.goto(new URL('index.html'+route,base).href);await q.locator('.tname').waitFor();assert.equal(await q.locator('.tname').textContent(),tag);
  if(!down)assert.equal(await q.evaluate(()=>navigator.onLine),false);
  if(process.env.SHOTS)await q.screenshot({path:`${process.env.SHOTS}/tag-offline-${engine}.png`,animations:'disabled'});
 }finally{if(down)await unlink(down);}
 console.log(JSON.stringify({engine,olderTagModuleRefused:true,staleSwapPrevented:true,retryReused:true,tagListCalendarAndSettings:true,offline:down?'origin unavailable':'browser offline',release:ver.v}));
} finally {await browser.close();}
