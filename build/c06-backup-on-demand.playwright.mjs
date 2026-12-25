/* Local synthetic backup fixtures only. Restarted sessions and browser downloads, no providers. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), before=(process.env.C06_BASELINE ? new URL(process.env.C06_BASELINE) : null);
assert.ok([base,before].filter(Boolean).every(u=>u.hostname==='127.0.0.1'));
const engine=process.env.ENGINE||'chromium', browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const local=(c,url)=>c.route('**/*',r=>{const q=r.request();return q.method()==='GET'&&new URL(q.url()).origin===url.origin?r.continue():r.abort();});
const sign=c=>c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('c06-sign-out-fixture'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
const seed=p=>p.evaluate(()=>Ultima.data.save('/nodes/c06-backup.json',JSON.stringify({v:1,id:'c06-backup',title:'Synthetic note for backup',order:0})));
const wait=async check=>{for(let i=0;i<160;i++){if(await check())return;await new Promise(r=>setTimeout(r,75));}throw Error('Timed out waiting for browser state');};
const downloads=async (p,click)=>{const result=p.waitForEvent('download',{timeout:10000});await click();const file=await result;assert.match(file.suggestedFilename(),/\.zip$/i);const d=await readFile(await file.path());assert.equal(d.subarray(0,2).toString(),'PK');return [...d];};
const metrics=p=>p.evaluate(()=>{
 const js=performance.getEntriesByType('resource').filter(x=>['script','link'].includes(x.initiatorType)&&/\.(?:js|css)$/.test(new URL(x.name).pathname));
 const n=performance.getEntriesByType('navigation')[0];
 return {requests:js.length+1,encoded:js.reduce((a,e)=>a+e.encodedBodySize,n.encodedBodySize),decoded:js.reduce((a,e)=>a+e.decodedBodySize,n.decodedBodySize),backup:js.some(x=>x.name.endsWith('/js/backup.js')),zip:js.some(x=>x.name.endsWith('/js/zip.js'))};
});
const setting=(p,t)=>p.locator('#sets').getByRole('button',{name:t,exact:true});
const openSettings=async p=>{await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();};
const decode=(p,data)=>p.evaluate(b=>Ultima.backup.parseImport(new Uint8Array(b)).files.some(f=>f.path==='/nodes/c06-backup.json'&&JSON.parse(f.content).title==='Synthetic note for backup'),data);
try{
 for(const signed of [false,true]){
  const stats=[];for(const site of [before,base].filter(Boolean)){
   const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});await local(c,site);if(signed)await sign(c);
   const p=await c.newPage();await p.goto(site.href);await p.locator(signed?'#signin.on':'.gate h1').waitFor();stats.push(await metrics(p));await c.close();
  }
  const candidate=stats.at(-1);assert.ok(!candidate.backup&&!candidate.zip);
  if(before){
  assert.equal(stats[0].backup&&stats[0].zip,true);assert.equal(stats[1].backup||stats[1].zip,false);assert.equal(stats[0].requests-stats[1].requests,2);assert.ok(stats[0].encoded>stats[1].encoded&&stats[0].decoded>stats[1].decoded);
  console.log(JSON.stringify({engine,signed,baseline:stats[0],candidate:stats[1]}));
  }else console.log(JSON.stringify({engine,signed,candidate}));
 }
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},acceptDownloads:true});await local(c,base);await sign(c);
 const p=await c.newPage();p.setDefaultTimeout(9000);await p.goto(base.href);await p.locator('#signin.on').waitFor();await seed(p);
 let held, backupHits=0, zipHits=0;const older=await readFile(process.env.ORIGINAL_BACKUP);
 await p.route('**/js/backup.js',async r=>{backupHits++;if(backupHits===1)await new Promise(ok=>{held=ok;});return backupHits<=2?r.fulfill({status:200,contentType:'application/javascript',body:older}):r.continue();});
 const olderZip=await readFile(process.env.ORIGINAL_ZIP);
 await p.route('**/js/zip.js',r=>{zipHits++;return zipHits===1?r.fulfill({status:200,contentType:'application/javascript',body:olderZip}):r.continue();});
 await openSettings(p);await setting(p,'Backup').click();await p.getByText('Loading Backup…',{exact:true}).waitFor();await wait(()=>held);
 await setting(p,'View').click();held();await wait(()=>p.evaluate(()=>!document.querySelector('script[src="js/backup.js"]')));
 assert.equal(await p.getByRole('button',{name:'Try Backup again'}).count(),0);assert.equal(await p.evaluate(()=>typeof Ultima.backup),'undefined');
 await setting(p,'Backup').click();await p.getByRole('button',{name:'Try Backup again'}).click();
 const full=p.locator('#sets .row').filter({hasText:'Export everything'}).getByRole('button',{name:'Export',exact:true});
 await full.waitFor();assert.equal(backupHits,3);assert.equal(zipHits,0);
 await full.click();await p.getByText(/Export failed: The backup tools could not load/).waitFor();assert.equal(zipHits,1);assert.equal(await p.evaluate(()=>typeof Ultima.zip),'undefined');
 const pack=await downloads(p,()=>full.click());assert.equal(await decode(p,pack),true);assert.equal(zipHits,2);
 const input=p.locator('#sets input[aria-label="Choose an Ultima export zip"]');await input.setInputFiles({name:'synthetic-export.zip',mimeType:'application/zip',buffer:Buffer.from(pack)});
 const preview=p.getByRole('dialog',{name:'Import export',exact:true});await preview.waitFor();await preview.getByRole('button',{name:'Cancel',exact:true}).click();
 assert.equal(zipHits,2);assert.equal(await p.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/c06-backup.json')).title),'Synthetic note for backup');
 await c.close();
 if(engine!=='chromium'){console.log(JSON.stringify({engine,olderBackupRefused:true,olderZipRefused:true,staleSettingsNotReplaced:true,retry:true,zipOnlyOnExport:true,safeImportPreview:true}));} else {
 const off=await browser.newContext({viewport:{width:390,height:820},reducedMotion:'reduce',acceptDownloads:true});await local(off,base);await sign(off);
 const warm=await off.newPage();await warm.goto(base.href);await warm.locator('#signin.on').waitFor();await seed(warm);
 const ver=await (await warm.request.get(new URL('files.json',base).href)).json();
 await wait(()=>warm.evaluate(async v=>{if(!navigator.serviceWorker.controller||!await caches.has('ult-release-pointer-v2'))return false;const m=await caches.open('ult-release-pointer-v2');return (await (await m.match(new URL('__current-release__',location.href)))?.text())?.startsWith('ult-release-v2-'+v+'-');},ver.v));
 await warm.evaluate(()=>{localStorage.setItem('c06-sign-out-fixture','1');localStorage.removeItem('ultima.od.token');});await off.setOffline(true);
 const q=await off.newPage();await q.goto(new URL('index.html',base).href);await q.getByText('Signed out — read-only local copy',{exact:true}).waitFor();
 assert.equal(await q.evaluate(()=>navigator.onLine),false);assert.equal(await q.evaluate(()=>typeof Ultima.zip),'undefined');
 await q.getByText('Synthetic note for backup',{exact:true}).waitFor();const offlinePack=await downloads(q,()=>q.getByRole('button',{name:'Export everything',exact:true}).click());assert.equal(await decode(q,offlinePack),true);
 if(process.env.SHOTS)await q.screenshot({path:`${process.env.SHOTS}/signed-out-offline-backup.png`,animations:'disabled'});
 console.log(JSON.stringify({engine,olderBackupRefused:true,olderZipRefused:true,staleSettingsNotReplaced:true,retry:true,zipOnlyOnExport:true,safeImportPreview:true,offlineReadOnlyAndExport:true,release:ver.v}));
 }
} finally{await browser.close();}
