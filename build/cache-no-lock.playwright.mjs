import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
const exact=await readFile(new URL('./fixtures/c09-public-310-preclaim.js',import.meta.url),'utf8');
const source=await fetch(new URL('sw.js',process.env.BASE||'http://127.0.0.1:8901/'));
assert.ok(source.ok);
const revised=await source.text();
const sha=s=>createHash('sha256').update(s).digest('hex');
assert.equal(sha(exact),'f39ae7afd897aa08064b1efcd86aea5daa043e28fe691c1c220f00d8068c7595');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const origin=new URL('http://127.0.0.1:9228/');
const files=['./','js/app.js'];
const releaseName=/^ult-release-v2-([a-f0-9]+)-/;
async function run(newWorker, baseline){
 const c=await browser.newContext();
 try {
  let v='1111111111', release, hit=false;
  const held=new Promise(r=>release=r);
  let stall=false;
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==origin.origin)return r.abort();
   if(u.pathname==='/harness')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>no locks fixture</title>'});
   if(/^\/site\/sw[23]?\.js$/.test(u.pathname))return r.fulfill({contentType:'text/javascript',headers:{'cache-control':'no-store'},body:"Object.defineProperty(self.navigator,'locks',{value:undefined});\n"+(u.pathname==='/site/sw.js'?exact:newWorker)});
   if(u.pathname==='/site/files.json')return r.fulfill({json:{v,files,sha256:Object.fromEntries(files.map(f=>[f,sha(`${v}:${f}`)]))}});
   const f=u.pathname.slice('/site/'.length)||'./', inRequest=v;
   if(!files.includes(f))return r.fulfill({status:404,body:'not a fixture'});
   if(stall&&inRequest==='2222222222'&&f==='js/app.js'){hit=true;await held;}
   return r.fulfill({contentType:f==='./'?'text/html':'text/javascript',body:`${inRequest}:${f}`});
  });
  const p=await c.newPage();await p.goto(new URL('harness',origin).href);
  const read=()=>p.evaluate(async()=>{const n=await caches.keys(), p=n.includes('ult-release-pointer-v2')?await caches.open('ult-release-pointer-v2'):null,x=p&&await p.match(location.origin+'/site/__current-release__');return {caches:n,pointer:x&&await x.text(),ledger:!!(p&&await p.match(location.origin+'/site/__cleanup-ledger__'))};});
  async function awaitState(label,pred){for(let n=0;n<150;n++){const s=await read();if(pred(s))return s;await new Promise(r=>setTimeout(r,100));}assert.fail('timeout: '+label+' '+JSON.stringify(await read()));}
  await p.evaluate(async()=>{const legacy=await caches.open('ultima-9999999999');await legacy.put(location.origin+'/site/',new Response('legacy'));await (await caches.open('dismiss-v1')).put(location.origin+'/keep',new Response('unrelated'));await navigator.serviceWorker.register('/site/sw.js',{scope:'/site/'});});
  await awaitState('first protected offline cache',s=>s.pointer?.includes('1111111111')&&s.caches.includes(s.pointer));
  const oldPage=await c.newPage();await oldPage.goto(new URL('site/',origin).href);
  await oldPage.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.equal(await oldPage.locator('body').innerText(),'1111111111:./');
  v='2222222222';stall=true;await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/site/');(r.active||r.installing||r.waiting).postMessage('check');});
  const s2=await awaitState('v2 staging cache exists',s=>s.caches.some(k=>k.includes('2222222222')));
  for(let n=0;n<150&&!hit;n++)await new Promise(r=>setTimeout(r,50));assert.ok(hit);const staging=s2.caches.find(k=>k.includes('2222222222'));
  // Seed after the old worker took its pre-install snapshot. The new
  // worker has never proved who owns this incomplete, old-looking name.
  await p.evaluate(async()=>{const orphan=await caches.open('ult-release-v2-4444444444-'+(Date.now()-26*3600000)+'-staging');await orphan.put(location.origin+'/site/',new Response('unknown fixture'));});
  v='3333333333';await p.evaluate(()=>navigator.serviceWorker.register('/site/sw3.js',{scope:'/site/'}));
  const s3=await awaitState('third complete before releasing v2',s=>s.pointer?.includes('3333333333')&&s.caches.includes(s.pointer));
  assert.ok(s3.caches.includes(staging));assert.ok(s3.caches.includes('ultima-9999999999'));assert.ok(s3.caches.includes('dismiss-v1'));
  const expiredPruned=!s3.caches.some(k=>k.includes('4444444444'));
  assert.equal(expiredPruned,baseline,'elapsed time alone must not retire a cache whose owner is unknown');
  assert.ok(!s3.ledger);assert.ok(!s3.caches.some(k=>k.startsWith('ult-installing-')));
  release();const late=await awaitState('legacy late pointer remains usable',s=>s.pointer===staging);assert.ok(late.caches.includes(late.pointer));
  await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/site/');(r.active||r.waiting||r.installing).postMessage('check');});
  const settle=await awaitState('next check installs latest complete version',s=>s.pointer?.includes('3333333333')&&s.caches.includes(s.pointer));
  assert.equal(await oldPage.locator('body').innerText(),'1111111111:./','legacy app was not refreshed or navigated');
  assert.ok(settle.caches.some(k=>k.includes('1111111111')),'the exact legacy shell stays available');
  let final=settle;
  const keep=[];
  if (!baseline) {
    for (const digit of ['5','6','7','8','9']) {
      v=digit.repeat(10);
      await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration('/site/');r.active.postMessage('check');});
      await awaitState('confirmed '+v,s=>s.pointer?.includes(v)&&s.caches.includes(s.pointer));
      await p.waitForTimeout(130);
      final=await read();
      keep.push(final.caches.filter(k=>k.includes('-c09f-')).length);
      assert.ok(final.caches.includes(staging),'the late old commit stays complete');
      assert.equal(await oldPage.locator('body').innerText(),'1111111111:./');
    }
    assert.deepEqual(keep,[2,2,2,2,2],'a continuously open pre-upgrade tab does not pin every new release');
  }

  const q=await c.newPage();await q.goto(new URL('site/',origin).href); await q.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await c.setOffline(true);await q.reload();
  const offline=await q.evaluate(async()=> (await fetch('/site/js/app.js')).text());assert.equal(offline,v+':js/app.js');
  return {current:final.pointer.match(releaseName)[1],oldStagePreserved:true,expiredPruned,legacyPreserved:true,offline,newReleasesWithLegacyWindow:keep,ledger:final.ledger,releaseVersions:final.caches.map(x=>x.match(releaseName)?.[1]).filter(Boolean).sort()};
 } finally {await c.close();}
}
try{
 const pre=await run(exact,true), after=await run(revised,false);
 assert.equal(pre.offline,'3333333333:js/app.js');assert.equal(after.offline,'9999999999:js/app.js');
 console.log(JSON.stringify({previous:pre,candidate:after}));
 console.log('Real Chromium worker API suppressed for both builds: legacy staged v2 survived a newer publish and its late pointer remained complete. The next check reconverged and opened offline. Only the old implementation deleted unknown staging by age.');
} finally {await browser.close();}
