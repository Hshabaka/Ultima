/* Synthetic recording queue and status; no real account or upload. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8940/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
 });
 const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const pending=await p.evaluate(async()=>{
  const U=window.Ultima,api=U.session.get('od').api;
  window.failAudio=true;window.reads=0;const bytes='data:audio/webm;base64,AQID';
  api.list=async()=>({entries:[],cursor:'demo-cursor',full:false});
  api.upload=async()=>{if(window.failAudio)throw Object.assign(new Error('Simulated upload failure'),{kind:'network'});return {rev:'ready'};};
  api.download=async()=>({text:bytes});
  await U.store.clear();U.runSync=()=>Promise.resolve();await U.sync.run();
  const initial=U.sync.text(); const real=U.store.counts;U.store.counts=async()=>{window.reads++;return real();};
  await U.audio.save('a20-waiting',bytes);await U.audio.idle();
  return {initial,after:U.sync.text(),queued:(await U.store.queueAll()).length,count:U.sync.status.audioWaiting,fullScans:window.reads};
 });
 console.log(pending);assert.match(pending.initial,/^Synced/);assert.equal(pending.queued,1);

 assert.equal(pending.count,1);assert.match(pending.after,/1 recording waiting to upload/);assert.doesNotMatch(pending.after,/Synced/);assert.equal(pending.fullScans,0);
 await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Sync',exact:true}).click();
 await p.getByText('1 recording waiting to upload',{exact:true}).waitFor();
 if(process.env.SHOT)await p.screenshot({path:process.env.SHOT});
 const after=await p.evaluate(async()=>{
  const U=window.Ultima;window.failAudio=false;await U.audio.flush();
  return {text:U.sync.text(),count:U.sync.status.audioWaiting,queued:(await U.store.queueAll()).length,fullScans:window.reads};
 });
 console.log(after);assert.equal(after.queued,0);assert.equal(after.count,0);assert.match(after.text,/^Synced/);assert.equal(after.fullScans,0);
 const unavailable = await p.evaluate(async()=>{
  const U=window.Ultima, real=U.store.queueCount;
  try {
   U.store.queueCount=async()=>{throw new Error('Synthetic count unavailable');};
   await U.sync.recountAudio();
   return U.sync.text();
  } finally { U.store.queueCount=real; await U.sync.recountAudio(); }
 });
 assert.match(unavailable,/Could not check waiting recordings/);assert.doesNotMatch(unavailable,/Synced/);

} finally {await browser.close();}
