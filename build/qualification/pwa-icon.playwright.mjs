import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync} from "node:fs";
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright';
const paths=process.argv.slice(2);assert.equal(paths.length,2);
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',webp:'image/webp',png:'image/png'};
{
 const outcomes=[];
 for(const path of paths){
  const dir=resolve(path), manifest=JSON.parse(readFileSync(join(dir,'manifest.webmanifest'))), precache=JSON.parse(readFileSync(join(dir,'files.json'))), icon=manifest.icons.find(v=>v.purpose==='any'&&v.sizes==='512x512');
  assert.ok(icon);assert.ok(precache.files.includes(icon.src));
  const srv=createServer((req,res)=>{
   try{const pathname=new URL(req.url,'http://127.0.0.1').pathname,path=resolve(dir,'.'+pathname+(pathname==='/'?'index.html':''));
    if(!path.startsWith(dir+'/')||req.method!=='GET')return res.writeHead(400).end();
    const data=readFileSync(path);res.writeHead(200,{'Content-Type':types[path.split('.').at(-1)]||'text/plain'}).end(data);
   }catch{res.writeHead(404).end();}
  });
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${srv.address().port}/`, profile=mkdtempSync("/tmp/pwa-icon-"), ctx=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROME_BIN||"/usr/bin/google-chrome",headless:!process.env.DISPLAY,args:["--disable-background-networking"],acceptDownloads:false});
  try{
   await ctx.route('**/*',r=>r.request().url().startsWith(base)&&r.request().method()==='GET'?r.continue():r.abort());
   await ctx.addInitScript(()=>{window.__pwa=[];addEventListener('beforeinstallprompt',e=>{e.preventDefault();window.__pwa.push([...e.platforms]);});});
   const p=await ctx.newPage();await p.goto(base);await p.mouse.click(22,22);
   const dev=await ctx.newCDPSession(p);await dev.send('Page.enable');
   const installed=await dev.send('Page.getInstallabilityErrors');assert.deepEqual(installed.installabilityErrors,[]);
   const browserManifest=await dev.send('Page.getAppManifest');assert.equal(browserManifest.errors.length,0);assert.ok(JSON.parse(browserManifest.data).icons.some(v=>v.src===icon.src&&v.type===icon.type));
   await p.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated');
   await p.reload();await p.mouse.click(22,22);
   const online=await p.evaluate(async url=>{
    const response=await fetch(url), bmp=await createImageBitmap(await response.blob()), c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
    const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bmp,0,0);const hash=await crypto.subtle.digest('SHA-256',g.getImageData(0,0,c.width,c.height).data);return [bmp.width,bmp.height,[...new Uint8Array(hash)].map(v=>v.toString(16).padStart(2,'0')).join('')];
   },icon.src);
   assert.equal(online[0],512);assert.equal(online[1],512);
   await p.waitForFunction(()=>window.__pwa.length>0);
   const event=await p.evaluate(()=>window.__pwa);
   assert.ok(event.some(x=>x.includes('web')));
   await ctx.setOffline(true);await p.reload();await p.waitForFunction(()=>!!window.Ultima?.outline);
   const offline=await p.evaluate(async url=>{const r=await fetch(url), b=await r.arrayBuffer(), h=await crypto.subtle.digest('SHA-256',b);return [r.ok,r.headers.get('content-type'),[...new Uint8Array(h)].map(v=>v.toString(16).padStart(2,'0')).join('')];},icon.src);
   assert.deepEqual(offline,[true,icon.type,precache.sha256[icon.src]]);
   const cacheName=await p.evaluate(async()=>{const cache=await caches.open('ult-release-pointer-v2');return (await cache.match(new URL('__current-release__',location.href))).text();});assert.ok(cacheName.startsWith('ult-release-v2-'+precache.v+'-'));
   if(icon.type==='image/webp')for(const n of ['ultima-192.png','ultima-maskable-512.png'])assert.equal(createHash('sha256').update(readFileSync(join(dir,'icons',n))).digest('hex'),createHash('sha256').update(readFileSync(join(paths[0],'icons',n))).digest('hex'));
   outcomes.push(online);console.log(JSON.stringify({version:precache.v,icon,installabilityErrors:installed.installabilityErrors,beforeinstallprompt:event,rgba:online,offline,cacheName}));
  }finally{await ctx.close();srv.close();rmSync(profile,{recursive:true,force:true});}
 }
 assert.deepEqual(outcomes[0],outcomes[1]);
}
