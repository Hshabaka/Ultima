/* One synthetic provider has a conflict; the healthy provider keeps its own revision. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8946/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  for(const id of ['dbx','od'])localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
  localStorage.setItem('ultima.dbx.account',JSON.stringify({id:'synthetic-dropbox'}));
 });
 const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async()=>{
  const U=Ultima;await U.store.clear();U.runSync=()=>Promise.resolve();window.writes=[];
  for(const id of ['dbx','od']){
   const api=U.session.get(id).api;
   api.list=async()=>({entries:[],cursor:'synthetic-'+id,full:false});
   api.upload=async(path,text,rev)=>{window.writes.push({id,path,rev,title:JSON.parse(text).title});return {rev:id+'-ack'};};
  }
  const id='a15-synthetic-note';await U.tree.createFromDraft(id,{title:'Edited note'});
  await U.store.mutateFile('/nodes/'+id+'.json',r=>{
   r.revs={dbx:'dbx-old',od:'od-old'};r.sv={dbx:0,od:0};r.conflict={od:{rev:'od-new'}};r.dirty=true;return r;
  });
 });
 const snapshot=()=>p.evaluate(async()=>{
  const U=Ultima;await U.sync.run();
  const record=await U.store.get('/nodes/a15-synthetic-note.json');
  return {writes:window.writes,rev:record.revs,conflict:record.conflict,waiting:U.sync.status.waiting,conflicts:U.sync.status.conflicts};
 });
 const first=await snapshot();console.log(first);
 assert.deepEqual(first.conflict,{od:{rev:'od-new'}});assert.equal(first.conflicts,1);
 if(process.env.BASELINE){assert.deepEqual(first.writes,[]);await browser.close();process.exit(0);}
 assert.deepEqual(first.writes,[{id:'dbx',path:'/nodes/a15-synthetic-note.json',rev:'dbx-old',title:'Edited note'}]);
 assert.deepEqual(first.rev,{dbx:'dbx-ack',od:'od-old'});
 assert.deepEqual(await snapshot(),first,'no second upload and no resolution was chosen');

 await p.evaluate(async()=>{
  await Ultima.store.mutateFile('/nodes/a15-synthetic-note.json',r=>{
   r.revs={dbx:'dbx-old',od:'od-old'};r.sv={dbx:0,od:0};r.conflict={dbx:{rev:'dbx-new'}};r.dirty=true;return r;
  });
  window.writes=[];
 });
 const reverse=await snapshot();console.log('Reverse conflict:',reverse);
 assert.deepEqual(reverse.writes,[{id:'od',path:'/nodes/a15-synthetic-note.json',rev:'od-old',title:'Edited note'}]);
 assert.deepEqual(reverse.conflict,{dbx:{rev:'dbx-new'}});
 assert.deepEqual(await snapshot(),reverse,'no repeat write after OneDrive acknowledges');

 await p.evaluate(async()=>{
  await Ultima.store.mutateFile('/nodes/a15-synthetic-note.json',r=>{
   r.revs={dbx:'dbx-old',od:'od-old'};r.sv={dbx:0,od:0};r.conflict={dbx:{rev:'dbx-new'},od:{rev:'od-new'}};r.dirty=true;return r;
  });
  window.writes=[];
 });
 const both=await snapshot();console.log('Two conflicts:',both);
 assert.deepEqual(both.writes,[]);assert.deepEqual(both.conflict,{dbx:{rev:'dbx-new'},od:{rev:'od-new'}});

} finally{await browser.close();}
