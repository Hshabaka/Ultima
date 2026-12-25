/* Only synthetic data and a provider stub. Network outside the application origin is blocked. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const bytes=11_200_000;
const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
 await ctx.addInitScript(()=>localStorage.setItem('ultima.sync','0'));
 const p=await ctx.newPage(); p.setDefaultTimeout(7000); await p.goto(base.href);
 const path='/nodes/e08-conflict.json';
 await p.evaluate(async ({path,bytes})=>{
   const U=window.Ultima, local=JSON.stringify({id:'e08-conflict',v:1,title:'local synthetic',notes:'L'.repeat(bytes)}), remote=JSON.stringify({id:'e08-conflict',v:1,title:'remote synthetic',notes:'R'.repeat(bytes)});
   const F=window.e08={local,remote,uploads:0,remoteAt:remote,quota:false,attemptedCopies:[]};
   const R={id:'od',name:'Synthetic Drive',auth:{signedIn:()=>true},api:{download:async()=>({text:remote,rev:'synthetic-r2',modified:'2026-12-19T00:00:00Z'}),upload:async(path, text)=>{F.uploads++;F.remoteAt=text;return {rev:'synthetic-r3',modified:'2026-12-19T00:00:00Z'};}}};
   U.session.get=id=>id==='od'?R:null;
   U.session.active=()=>[R];
   U.runSync=()=>{};
   await U.store.put({path,content:local,v:2,dirty:true,revs:{od:'synthetic-r1'},sv:{od:1},conflict:{od:{rev:'synthetic-r2',modified:'2026-12-19T00:00:00Z'}}});
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(rec,...more){
     if(this.name==='meta' && rec.k==='backups'){
       F.attemptedCopies.push(rec.v.at(-1).content.length);
       if(F.quota)throw new DOMException('Synthetic quota full','QuotaExceededError');
     }
     return put.call(this,rec,...more);
   };
   F.quota=true;
 },{path,bytes});
 const status=()=>p.evaluate(async path=>{const {store,sync}=window.Ultima;const r=await store.get(path),F=window.e08, backups=await sync.backups();return {local: r.content===F.local,remoteSavedHere:r.content===F.remote,remoteUnchanged:F.remoteAt===F.remote,conflict:!!r.conflict,uploads:F.uploads,numBackups:backups.length,backupLocal:backups[0]?.content===F.local,attempted:F.attemptedCopies,text:sync.text(),kind:sync.status.kind};},path);
 const choose=async name=>{
   await p.evaluate(()=>{window.e08.done=false;void window.Ultima.sync.review(true).finally(()=>window.e08.done=true);});
   const modal=p.getByRole('dialog',{name:'Newer version on Synthetic Drive'});
   await modal.getByRole('button',{name,exact:true}).click();
   if(await p.evaluate(()=>window.e08.quota)){
     const why=p.getByRole('dialog',{name:'Not enough browser storage'});
     await why.getByText(/Neither version was replaced/).waitFor();
     await why.getByText(/Free space, then review the conflict again/).waitFor();
     if(process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+'/conflict-quota-visible.png'});
     await why.getByRole('button',{name:'OK',exact:true}).click();
   }
   await p.waitForFunction(()=>window.e08.done);
 };
 await choose('Use Synthetic Drive version');
 let x=await status(); assert.ok(x.local&&x.remoteUnchanged&&x.conflict); assert.equal(x.uploads,0);assert.equal(x.numBackups,0); assert.match(x.text,/Not enough browser storage.*Free space/); assert.equal(x.kind,'quota-backup');
 console.log('Use remote: both versions and conflict retained under quota; clear recovery status:',x.text);
 await choose('Use my version');
 x=await status();assert.ok(x.local&&x.remoteUnchanged&&x.conflict);assert.equal(x.uploads,0);assert.equal(x.numBackups,0);assert.equal(x.attempted.length,2);assert.ok(x.attempted.every(n=>n>bytes));
 console.log('Use mine: both versions and conflict retained, provider stub received zero writes; each losing copy exceeded 11.2 MB.');
 await p.evaluate(()=>window.e08.quota=false);
 await choose('Use Synthetic Drive version');
 x=await status();assert.ok(x.remoteSavedHere&&!x.conflict&&x.backupLocal);assert.equal(x.numBackups,1);assert.equal(x.uploads,0);
 console.log('Retry after simulated space returns: confirmed remote copy now local, exact local losing copy retained, conflict cleared.');
}finally{await browser.close();}
