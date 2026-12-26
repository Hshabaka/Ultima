/* C07: the real browser caches one shell and the decoder license notices, and
   cold-starts root and explicit index.html offline under the app's scope. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const vendor = 'js/vendor/';
const labels = ['LICENSE_JBIG2','LICENSE_OPENJPEG','LICENSE_PDFJS_JBIG2','LICENSE_PDFJS_OPENJPEG'];
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext();
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.route(new URL('sw.js',base).href,async r=>{const got=await r.fetch();const source=await got.text();return r.fulfill({contentType:'text/javascript',body:"Object.defineProperty(self.navigator,'locks',{value:undefined});\n"+source});});
  const p = await ctx.newPage();
  await p.goto(base.href);
  const d = await (await p.request.get(new URL('files.json', base).href)).json();
  const found = await p.evaluate(async data => {
    await navigator.serviceWorker.ready;
    const key = new URL('__current-release__', location.href), base = location.href;
    for (let i=0; i<100; i++) {
      if (navigator.serviceWorker.controller && await caches.has('ult-release-pointer-v2')) {
        const response = await (await caches.open('ult-release-pointer-v2')).match(key);
        const name = response && await response.text();
        if (name?.startsWith('ult-release-v2-'+data.v+'-')) {
          const cache = await caches.open(name);
          return (await cache.keys()).map(r=>r.url.slice(base.length)).map(f=>f || './').sort();
        }
      }
      await new Promise(r=>setTimeout(r,150));
    }
    return [];
  },d);
  assert.deepEqual(found,[...d.files].sort(),'the current offline cache contains exactly the generated precache set');
  for (const name of ['index.html','sw.js',vendor+'VENDOR.md', ...d.pdf]) assert.ok(!found.includes(name),name);
  const onlineNotes=await p.request.get(new URL(vendor+'VENDOR.md',base).href);
  assert.equal(onlineNotes.status(),200);
  assert.match(await onlineNotes.text(), /Vendored dependencies/);
  const worker=await p.request.get(new URL('sw.js',base).href);
  assert.equal(worker.status(),200);
  const startup=d.files.includes('js/app.js')?'js/app.js':'js/workspace-ui-bundle.js';
  const repair=await p.evaluate(async startup=>{
    const meta=await caches.open('ult-release-pointer-v2');
    const key=new URL('__current-release__',location.href);
    const name=await (await meta.match(key)).text();
    const cache=await caches.open(name), entry=new URL(startup,location.href);
    const before=await (await cache.match(entry)).text();
    if(!await cache.delete(entry)) throw Error('could not remove fixture entry');
    navigator.serviceWorker.controller.postMessage('repair');
    for(let n=0;n<100;n++){
      const repaired=await cache.match(entry);
      if(repaired) return { restored:(await repaired.text())===before,pointerSame:await(await meta.match(key)).text()===name };
      await new Promise(r=>setTimeout(r,75));
    }
    return null;
  },startup);
  assert.deepEqual(repair,{restored:true,pointerSame:true});
  await ctx.setOffline(true);
  const q=await ctx.newPage(), want=new URL('index.html?fixture=synthetic',base).href;
  for (const u of [base.href,want]) {
    const response=await q.goto(u);
    assert.equal(response.status(),200);
    assert.equal(q.url(),u,'offline shell alias preserves the requested URL');
    await q.waitForFunction(()=>Boolean(window.Ultima?.outline));
  }
  const currentNoLock=await q.evaluate(async()=>{const m=await caches.open('ult-release-pointer-v2');return(await m.match(new URL('__current-release__',location.href))).text();});
  assert.ok(currentNoLock.includes('-c09f-'),'actual app installed by its no-Web-Locks fallback');
  const offline = await q.evaluate(async ({vendors,labels}) => {
    const paths = labels.map(f=>vendors+'wasm/'+f);
    return await Promise.all(paths.map(async path=>{
      const res=await fetch(path);
      return {path,ok:res.ok,digest:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await res.arrayBuffer())), b=>b.toString(16).padStart(2,'0')).join('')};
    }));
  }, {vendors:vendor,labels});
  assert.ok(offline.every(x=>x.ok && x.digest===d.sha256[x.path]));
  console.log('PASS no-Web-Locks exact app: same-version repair restores the missing bytes without moving the pointer; offline root and index.html serve decoder notices without startup PDF assets.');
} finally { await browser.close(); }
