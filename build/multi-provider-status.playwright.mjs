/* Verify the names and independent recovery states of two synthetic stores. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8942/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  for(const id of ['dbx','od'])localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
  localStorage.setItem('ultima.dbx.account', JSON.stringify({ id:'dbx-demo', email:'demo@example.test' }));
 });
 const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const run=()=>p.evaluate(async()=>{const U=Ultima;await U.sync.run();return {label:U.sync.text(),errors:U.sync.status.providerErrors??null};});
 await p.evaluate(async()=>{
  const U=Ultima;await U.store.clear();U.runSync=()=>Promise.resolve();
  window.breakPull={dbx:true,od:true};window.breakPush={dbx:false,od:false};
  const kinds={dbx:'network',od:'auth'};
  for(const id of ['dbx','od']){
   const api=U.session.get(id).api;
   const failure=()=>Object.assign(new Error('Synthetic provider failure'),{kind:kinds[id]});
   api.list=async()=>{if(window.breakPull[id])throw failure();return {entries:[],cursor:'synthetic-'+id,full:false};};
   api.upload=async()=>{if(window.breakPush[id])throw failure();return {rev:'synthetic-'+id};};
  }
 });
 const both=await run();console.log('double pull:',both);
 if(!process.env.BASELINE){
  assert.match(both.label,/Dropbox: no connection/);assert.match(both.label,/OneDrive: sign-in expired/);assert.equal(both.errors.length,2);
  await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Sync',exact:true}).click();
  await p.getByText('Dropbox: no connection · OneDrive: sign-in expired.',{exact:true}).waitFor();
  if(process.env.SHOT)await p.screenshot({path:process.env.SHOT});
  await p.evaluate(()=>{window.breakPull.dbx=false;});const onlyOD=await run();assert.match(onlyOD.label,/OneDrive sign-in expired/);assert.doesNotMatch(onlyOD.label,/Dropbox/);
  await p.evaluate(()=>{window.breakPull.od=false;});const ok=await run();assert.match(ok.label,/^Synced/);assert.deepEqual(ok.errors,[]);
  await p.evaluate(async()=>{await Ultima.tree.createFromDraft('a21-queued-note',{title:'Local synthetic note'});window.breakPush={dbx:true,od:true};});
  const pushed=await run();console.log('double push:',pushed);assert.match(pushed.label,/Dropbox: no connection/);assert.match(pushed.label,/OneDrive: sign-in expired/);
  await p.evaluate(()=>{window.breakPush.od=false;});const onlyDBX=await run();assert.match(onlyDBX.label,/No connection to Dropbox/);assert.doesNotMatch(onlyDBX.label,/OneDrive/);
 } else { assert.doesNotMatch(both.label,/OneDrive/); }
} finally {await browser.close();}
