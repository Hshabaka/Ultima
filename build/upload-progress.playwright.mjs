/* Synthetic provider upload queue: one file error does not stop the rest. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8944/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
 });
 const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async()=>{
  const U=Ultima,api=U.session.get('od').api;
  await U.store.clear();U.runSync=()=>Promise.resolve();
  window.uploaded=[];window.attempted=[];window.failFirst=true;
  api.list=async()=>({entries:[],cursor:'synthetic',full:false});
  api.upload=async path=>{
   window.attempted.push(path);
   if(window.failFirst&&path==='/nodes/upload-local-0.json')throw Object.assign(new Error('Synthetic file server failure'),{kind:'server'});
   window.uploaded.push(path);return{rev:'r-'+path};
  };
  for(let i=0;i<6;i++)await U.tree.createFromDraft('upload-local-'+i,{title:'Synthetic '+i});
 });
 const snapshot=()=>p.evaluate(async()=>{
  const U=Ultima;await U.sync.run();
  return {attempted:window.attempted,uploaded:window.uploaded,phase:U.sync.status.phase,waiting:U.sync.status.waiting,errors:U.sync.status.fileErrors,label:U.sync.text()};
 });
 const first=await snapshot();console.log('First pass:',first);
 assert.equal(first.attempted[0],'/nodes/upload-local-0.json');assert.doesNotMatch(first.label,/Synced/);
 if(process.env.BASELINE){assert.ok(first.uploaded.length<5);}
 else{
  assert.equal(first.uploaded.length,5);assert.equal(first.waiting,1);assert.equal(first.phase,'error');
  assert.deepEqual(first.errors,[{provider:'od',path:'/nodes/upload-local-0.json',kind:'server'}]);
  await p.evaluate(()=>{window.failFirst=false;window.attempted=[];window.uploaded=[];});
  const final=await snapshot();console.log('Retry:',final);
  assert.deepEqual(final.uploaded,['/nodes/upload-local-0.json']);assert.equal(final.waiting,0);assert.deepEqual(final.errors,[]);assert.match(final.label,/^Synced/);
 }
} finally{await browser.close();}
