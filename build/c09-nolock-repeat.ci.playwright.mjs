/* C09 no-Web-Locks baseline/acceptance for repeated local releases only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
const base=new URL(process.env.BASE);assert.equal(base.hostname,'127.0.0.1');
const sw=await (await fetch(new URL('sw.js',base))).text();
const files=['./','js/app.js','pdf-fixture.txt'];
const hash=s=>createHash('sha256').update(s).digest('hex');
const v=i=>i.toString(16).padStart(10,'0');
let version=v(1),broken=false,networkDown=false;
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const ctx=await browser.newContext();
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==base.origin)return r.abort();
  const p=u.pathname;if(networkDown&&p.startsWith('/v/'))return r.abort();
  if(p==='/c09-master.html')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>isolated C09 matrix</title>'});
  if(p==='/v/sw.js')return r.fulfill({contentType:'text/javascript',headers:{'Cache-Control':'no-store'},body:"Object.defineProperty(self.navigator,'locks',{value:undefined});\n"+sw});
  if(p==='/v/files.json')return r.fulfill({json:{v:version,files,sha256:Object.fromEntries(files.map(f=>[f,hash(version+':'+f)]))}});
  const f=p.slice(3)||'./';if(!p.startsWith('/v/')||!files.includes(f))return r.abort();
  if(broken&&f==='pdf-fixture.txt')return r.fulfill({status:503,body:'synthetic incomplete asset'});
  return r.fulfill({contentType:f==='./'?'text/html':'text/plain',body:version+':'+f});
 });
 const p=await ctx.newPage();await p.goto(new URL('/c09-master.html',base).href);
 const seed=await p.evaluate(async()=>{
  // Older workers can legally hold these caches without cooperative metadata.
  await (await caches.open('ultima-9999999999')).put(location.origin+'/v/',new Response('legacy remains'));
  const unknown='ult-release-v2-8888888888-'+String(Date.now()-48*3600000)+'-c09f-11111111-1111-4111-8111-111111111111';
  await (await caches.open(unknown)).put(location.origin+'/v/js/app.js',new Response('old still loading'));
  await (await caches.open('dismiss-v1')).put(location.origin+'/v/fixture',new Response('unrelated copy'));
  await navigator.serviceWorker.register('/v/sw.js',{scope:'/v/'});return unknown;
 });
 const state=()=>p.evaluate(async()=>{
  const cachesNow=await caches.keys(),m=await caches.open('ult-release-pointer-v2');
  const response=await m.match(location.origin+'/v/__current-release__');const pointer=response&&await response.text();
  const cache=pointer&&await caches.has(pointer)?await caches.open(pointer):null;
  const data=cache?await Promise.all(['','js/app.js','pdf-fixture.txt'].map(x=>cache.match(location.origin+'/v/'+x).then(r=>r?.text()))):[];
  const receipt=await m.match(location.origin+'/v/__fallback-confirmed-v1__');
  const committed=receipt&&(await receipt.json())[0]?.name;
  return {caches:cachesNow,pointer,data,committed,release:cachesNow.filter(k=>k.startsWith('ult-release-v2-')&&!k.includes('8888888888')).sort()};
 });
 const confirm=async expected=>{
  for(let i=0;i<80;i++){
   const s=await state();
   if(s.pointer?.startsWith('ult-release-v2-'+expected+'-')&&s.pointer===s.committed){
    assert.deepEqual(s.data,files.map(f=>expected+':'+f));return s;
   }
   await p.waitForTimeout(65);
  }
  throw Error('Expected complete pointer '+expected+': '+JSON.stringify(await state()));
 };
 const ask=()=>p.evaluate(async()=>{
  const r=await navigator.serviceWorker.getRegistration('/v/');(r.active||r.waiting||r.installing).postMessage('check');
 });
 const seen=[await confirm(version)];
 for(let i=2;i<=5;i++){version=v(i);await ask();seen.push(await confirm(version));await p.waitForTimeout(250);}
 assert.deepEqual(seen.map(s=>s.release.length),[1,2,2,2,2]);
 const good=await state();
 console.log(JSON.stringify({oldUnknownName:seed,counts:seen.map(s=>s.release.length),final:good}));
 assert.ok(good.caches.includes(seed),'an old worker can still be loading; timestamp alone cannot establish safe deletion');
 assert.ok(good.caches.includes('ultima-9999999999')&&good.caches.includes('dismiss-v1'));
 assert.deepEqual(good.release,[seen[3].pointer,seen[4].pointer].sort());
 // A candidate must keep a truly verified fallback if the immediate previous cache has damaged bytes.
 await p.evaluate(async name=>{
  await (await caches.open(name)).put(location.origin+'/v/pdf-fixture.txt',new Response('disposable wrong rollback bytes'));
 },good.pointer);
 version=v(6);await ask();await confirm(version);await p.waitForTimeout(250);
 assert.ok((await state()).release.includes(seen[3].pointer),'last good v4 remains when immediate v5 is corrupt');
 const open=await ctx.newPage();await open.goto(new URL('/v/',base).href);await open.waitForFunction(()=>!!navigator.serviceWorker.controller);
 version=v(7);await ask();const seventh=await confirm(version);await p.waitForTimeout(250);
 const occupied=await state();assert.ok(!occupied.release.includes(seen[3].pointer),'old good rollback is now superseded by the verified boot cache and can retire');
 assert.equal(await open.locator('body').innerText(),v(6)+':./');
 await open.close();
 await p.evaluate(async()=>{const m=await caches.open('ult-release-pointer-v2');for(const r of await m.keys())if(r.url.includes('/__fallback-client-v1__/')){let e=await(await m.match(r)).json();e.at-=3600000;await m.put(r,new Response(JSON.stringify(e)));}});
 version=v(8);await ask();const eighth=await confirm(version);await p.waitForTimeout(250);
 const newGood=await state();assert.deepEqual(newGood.release,[seventh.pointer,eighth.pointer].sort());assert.ok(newGood.caches.includes(seed));
 console.log(JSON.stringify({corruptImmediateRollback:good.pointer,deliberatelyRetainedGood:seen[3].pointer,occupied:occupied.release.length,safeNextPublish:newGood.release.length}));
 version=v(9);broken=true;await ask();await p.waitForTimeout(650);
 assert.deepEqual(await state(),newGood);
 console.log('PASS the failed #9 install did not move the pointer, add a cache or alter surviving entries.');
 // Real worker process restart, then offline serving, not a synthetic API response.
 const q=await ctx.newPage();q.setDefaultTimeout(6500);await q.goto(new URL('/v/',base).href);
 await q.waitForFunction(()=>!!navigator.serviceWorker.controller);
 const cdp=await ctx.newCDPSession(q), life=[];
 cdp.on('ServiceWorker.workerVersionUpdated',({versions})=>life.push(...versions.map(x=>x.runningStatus)));
 await cdp.send('ServiceWorker.enable');await cdp.send('ServiceWorker.stopAllWorkers');
 networkDown=true;
 // A real offline request wakes a stopped Service Worker and reads its persisted release pointer.
 let served;
 for(let i=0;i<40&&!served;i++){
  served=await q.evaluate(async()=>{
   try{return await (await fetch('pdf-fixture.txt',{signal:AbortSignal.timeout(200)})).text();}catch(e){return null;}
  });
  if(!served)await q.waitForTimeout(75);
 }
 assert.equal(served,v(8)+':pdf-fixture.txt');
 assert.ok(life.includes('stopped')&&life.includes('running'),JSON.stringify(life));
 console.log(JSON.stringify({workerRestart:life,offlineBytes:served}));
}finally{await browser.close();}
