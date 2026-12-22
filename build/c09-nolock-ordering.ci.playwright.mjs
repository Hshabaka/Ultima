/* No-Web-Locks release ordering: stop boundaries and capability failures with disposable data. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
const served=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(served.hostname,'127.0.0.1');
const workerResponse=await fetch(new URL('sw.js',served));
assert.ok(workerResponse.ok);const sw=await workerResponse.text();
const origin='http://127.0.0.1:9442', files=['./','app.js'];
const hash=s=>createHash('sha256').update(s).digest('hex');
const version=n=>String(n).repeat(10);
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
function injected(mode,phase){
  const prefix="Object.defineProperty(self.navigator,'locks',{value:undefined});\n";
  const unavailable=(mode==='no-idb'&&phase===2)||mode==='no-idb-fresh'?"Object.defineProperty(self,'indexedDB',{value:undefined});\n":'';
  return prefix+unavailable+(mode==='pre-pointer'||mode==='post-pointer'? `
  const realWrite=Cache.prototype.put;
  Cache.prototype.put=async function(k,r){
    if(String(k).endsWith('/__current-release__') && (await r.clone().text()).startsWith('ult-release-v2-2222222222-')) {
      if (${JSON.stringify(mode)}==='post-pointer') await realWrite.call(this,k,r);
      await fetch(new URL('fixture-hold', self.registration.scope));
      if (${JSON.stringify(mode)}==='post-pointer') return;
    }
    return realWrite.call(this,k,r);
  };\n`:'');
}
for(const mode of ['no-idb','no-idb-fresh','manifest-order','pre-pointer','post-pointer','open-window','unknown-window']){
  /* Old and new manifests can validly differ while served asset bytes stay identical. */
  const ordered=mode==='manifest-order';
  const fixture=(v,f)=>ordered?'same-bytes-for-both-worker-releases:'+f:v+':'+f;
  const ctx=await browser.newContext();let v=version(1), enteredResolve, resume, heldResponse=false, registrations=0, requests=[], offlineScope=false;
  const entered=new Promise(r=>enteredResolve=r), held=new Promise(r=>resume=r);
  try{
    await ctx.route('**/*',async r=>{
      const u=new URL(r.request().url()); if(u.origin!==origin)return r.abort();
      if(offlineScope&&u.pathname.startsWith('/v/'))return r.abort();
      if(u.pathname==='/harness')return r.fulfill({contentType:'text/html',body:'<!doctype html>'});
      const p=u.pathname.slice(3), f=p||'./';
      if(/^sw\d\.js$/.test(p))return r.fulfill({contentType:'text/javascript',headers:{'cache-control':'no-store'},body:injected(mode,Number(p.match(/\d/)[0]))+sw+'\n// variant '+p});
      if(p==='unknown-fixture')return r.fulfill({contentType:'text/html',body:'<!doctype html><p>not a cached app shell</p>'});
      if(p==='fixture-hold'){enteredResolve(); await held; return r.fulfill({body:'resume'}).catch(()=>{});}
      if(p==='files.json'){
        const captured=v;requests.push(['manifest',captured]);
        if((mode==='no-idb'||mode==='no-idb-fresh')&&heldResponse)enteredResolve();
        if(mode==='manifest-order'&&captured===version(2)&&!heldResponse){heldResponse=true;enteredResolve();await held;}
        return r.fulfill({json:{v:captured,files,sha256:Object.fromEntries(files.map(f=>[f,hash(fixture(captured,f))]))}});
      }
      if(files.includes(f))requests.push([f,v]);
      if(files.includes(f))return r.fulfill({contentType:'text/plain',body:fixture(v,f)});
      return r.abort();
    });
    const p=await ctx.newPage(); await p.goto(origin+'/harness');
    const reg=()=>p.evaluate(n=>navigator.serviceWorker.register('/v/sw'+n+'.js',{scope:'/v/'}).then(()=>true),++registrations);
    const ask=()=>p.evaluate(async()=>{(await navigator.serviceWorker.getRegistration('/v/')).active.postMessage('check');});
    const state=()=>p.evaluate(async()=>{const m=await caches.open('ult-release-pointer-v2'),name=await (await m.match(location.origin+'/v/__current-release__'))?.text();const keys=await caches.keys();const served=name&&keys.includes(name)?await (await (await caches.open(name)).match(location.origin+'/v/app.js'))?.text():null;return {name,served,releases:keys.filter(k=>k.startsWith('ult-release-v2-'))};});
    async function until(n){for(let i=0;i<150;i++){const s=await state();if(s.name?.startsWith(`ult-release-v2-${version(n)}-`)){assert.equal(s.served,fixture(version(n),'app.js'));return s;} await new Promise(r=>setTimeout(r,40));} throw Error('No v'+n+' '+JSON.stringify(await state()));}
    async function offlineShell(n) {
      offlineScope=true;
      const q=await ctx.newPage(); await q.goto(origin+'/v/');
      assert.equal(await q.locator('body').innerText(),fixture(version(n),'./'));
      await q.close(); offlineScope=false;
    }
    if(mode==='no-idb-fresh'){
      heldResponse=true;await reg();await entered;
      const fresh=await until(1); assert.equal(fresh.releases.length,1);assert.ok(!fresh.name.includes('-c09f-'));
      await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration('/v/'))?.active);
      await offlineShell(1);
      console.log(JSON.stringify({mode,firstInstallOffline:fresh.served}));continue;
    }
    await reg();const original=await until(1);
    await p.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration('/v/'))?.active);
    if(mode==='no-idb'){
      heldResponse=true;v=version(2);
      await reg();await entered;const second=await until(2);
      assert.ok(second.releases.includes(original.name),'no coordinator cannot retire the predecessor');
      assert.ok(!second.name.includes('-c09f-'));
      await p.waitForFunction(async()=>(await navigator.serviceWorker.getRegistration('/v/'))?.active?.scriptURL.endsWith('/sw2.js'));
      await offlineShell(2);
      v=version(3);await reg();const recovered=await until(3);
      assert.ok(recovered.releases.includes(second.name));
      console.log(JSON.stringify({mode,verifiedWithoutPruning:second.served,recovered:recovered.served}));
    }else if(mode==='unknown-window'){
      // A later window rendered from a network-only URL has no cache pin.
      // The migration receipt cannot scope it as an old pre-candidate window.
      const unknown=await ctx.newPage();await unknown.goto(origin+'/v/unknown-fixture');
      await unknown.waitForFunction(()=>!!navigator.serviceWorker.controller);
      const unclassified=[];
      for(let n=2;n<=5;n++){
        v=version(n);await ask();await until(n);await p.waitForTimeout(120);
        unclassified.push((await state()).releases.length);
      }
      assert.deepEqual(unclassified,[2,3,4,5],'unknown window retains all potentially needed named caches');
      await unknown.close();v=version(6);await ask();await until(6);await p.waitForTimeout(250);
      assert.equal((await state()).releases.length,2);
      console.log(JSON.stringify({mode,unclassified,afterClosingAndPublishing:2}));
    }else if(mode==='open-window'){
      const app=await ctx.newPage();await app.goto(origin+'/v/');await app.waitForFunction(()=>!!navigator.serviceWorker.controller);
      assert.equal(await app.locator('body').innerText(),fixture(version(1),'./'));
      const counts=[original.releases.length]; let previous=original.name;
      for(let n=2;n<=7;n++){
        if(n===5){
          const session=await ctx.newCDPSession(app);await session.send('ServiceWorker.enable');
          await session.send('ServiceWorker.stopAllWorkers');await session.detach();
        }
        v=version(n);await ask(); const update=await until(n);await p.waitForTimeout(120);
        const current=await state(); counts.push(current.releases.length);
        assert.deepEqual(current.releases.sort(),[...new Set([original.name,previous,update.name])].sort());
        previous=update.name;
      }
      assert.equal(await app.locator('body').innerText(),fixture(version(1),'./'),'continually open tab not refreshed or replaced');
      const boot=await app.evaluate(async name=>await (await caches.match(location.origin+'/v/',{cacheName:name}))?.text(),original.name);
      assert.equal(boot,fixture(version(1),'./'),'the original cache remains byte-for-byte available to roll back');
      const open=await state();assert.equal(open.releases.length,3);
      // Close the window and advance the synthetic navigation grace record.
      await app.close();
      await p.evaluate(async()=>{const m=await caches.open('ult-release-pointer-v2'); for(const r of await m.keys()) if(r.url.includes('/__fallback-client-v1__/')){let e=await (await m.match(r)).json(); e.at-=3600000;await m.put(r,new Response(JSON.stringify(e)));}});
      v=version(8);await ask();await until(8);await p.waitForTimeout(700);
      const closed=await state();assert.equal(closed.releases.length,2);
      console.log(JSON.stringify({mode,counts,workerRestartedWhileTabOpen:true,whileOpen:open.releases.length,afterClosingAndPublishing:closed.releases.length}));
    }else{
      // The existing active worker begins an update, then a separate worker installs concurrently.
      v=version(2);await ask();await Promise.race([entered, new Promise((_,rej)=>setTimeout(()=>rej(new Error('failed to pause '+mode)),4000))]);
      if(mode==='pre-pointer'||mode==='post-pointer'){
        const atStop=await state(); assert.equal(atStop.served,fixture(version(mode==='pre-pointer'?1:2),'app.js'));
        const cdp=await ctx.newCDPSession(p), life=[];
        cdp.on('ServiceWorker.workerVersionUpdated',({versions})=>life.push(...versions.map(x=>x.runningStatus)));
        await cdp.send('ServiceWorker.enable'); await cdp.send('ServiceWorker.stopAllWorkers');
        for(let i=0;i<60&&!life.includes('stopped');i++)await p.waitForTimeout(25);
        assert.ok(life.includes('stopped'),JSON.stringify(life));
        v=version(3);resume();await ask();const recovered=await until(3);await p.waitForTimeout(350);
        const final=await state();assert.equal(final.name,recovered.name);assert.ok(life.includes('running'),JSON.stringify(life));
        console.log(JSON.stringify({mode,pointerAtStop:atStop.served,recovered:final.served,cacheCountAfterRecovery:final.releases.length,life}));
      }else{
        v=version(3);await reg();const latest=await until(3);
        const baseline=requests.length;resume();await p.waitForTimeout(650);const late=await state();
        assert.equal(late.name,latest.name,'an older network response must not revise the newer confirmed release');
        assert.deepEqual(requests.slice(baseline),[],'do not start assets for the obsolete response');
        console.log(JSON.stringify({mode,newerPointer:latest.name,afterLate:late.name,assetBytes:latest.served,stillServedManifest:v}));
      }
    }
  }finally{resume();await ctx.close();}
}
await browser.close();
