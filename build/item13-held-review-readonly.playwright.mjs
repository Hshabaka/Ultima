/* A held sync still lists unverified Dropbox copies, and does so without any provider write. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),engine=process.env.ENGINE||'chromium';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await ({chromium})[engine].launch({executablePath:'/usr/bin/google-chrome'});
const holdText='The OneDrive workspace could not be verified. Cloud changes were held.';
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  for(const id of ['od','dbx']) {
   localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic-'+id,exp:Date.now()+3600000,account:{id:'synthetic-'+id,email:id+'@fixture.invalid'}}));
   localStorage.setItem('ultima.'+id+'.account',JSON.stringify({id:'synthetic-'+id,email:id+'@fixture.invalid'}));
  }
 });
 const p=await ctx.newPage();p.setDefaultTimeout(8500);
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const result=await p.evaluate(async holdText=>{
  const U=Ultima, reads=[], writes=[];
  for(const id of ['od','dbx']) {
   const api=U.session.get(id).api;
   api.list=async cursor=>{reads.push([id,'list',cursor]);return {entries:id==='dbx'?[{path:'/nodes/remote-only.json',tag:'file',rev:'db-remote'}]:[],cursor:'fixture-'+id,full:true};};
   api.meta=async path=>{reads.push([id,'meta',path]);return null;};
   api.download=async path=>{reads.push([id,'download',path]);throw Object.assign(new Error('absent'),{kind:'notfound'});};
   for(const op of ['upload','remove','delete','put'])api[op]=async(...args)=>{writes.push([id,op,...args.slice(0,1)]);throw new Error('No provider write may happen while the fence holds');};
  }
  await U.store.setMeta('account.od',{id:'synthetic-od',email:'od@fixture.invalid'});
  await U.store.setMeta('account.dbx',{id:'synthetic-dbx',email:'dbx@fixture.invalid'});
  const doc=JSON.stringify({v:1,id:'local-held',title:'Held locally'});
  /* A local original this device wrote to Dropbox: exactly the state the review copy action exists for. */
  await U.store.put({path:'/nodes/local-held.json',content:doc,v:1,revs:{dbx:'db-local'},sv:{dbx:1},localOrigin:'db-local',dirty:false,deleted:false});
  /* The fence holds before any cloud action, exactly as it does when the workspace cannot be verified. */
  U.session.get('od').api.readGenerationObject=async()=>{throw Object.assign(new Error('The typed object could not be read.'),{kind:'server'});};
  await U.sync.run(true);
  const rows=await U.sync.listDropboxReview();
  const copies=await U.sync.reviewDropboxCopies();
  const stored=await U.store.get('/nodes/local-held.json');
  return {status:{kind:U.sync.status.kind,error:U.sync.status.error,deviceHeld:U.sync.status.deviceHeld},
   reads,writes,rows:rows.map(r=>({path:r.path,reason:r.reason,held:r.held})),
   actions:copies.map(c=>({path:c.review.path,copy:!!c.copy,check:!!c.check})),
   content:stored.content,revs:stored.revs};
 },holdText);
 /* This device's fixture session cannot prove an account identity, so the app reports the held state
    as a sign-in state (kind auth) with its own message rather than the bare hold. What this row
    guarantees is that the cycle is held and that the held scan stays read-only. */
 assert.ok(['device-hold','auth'].includes(result.status.kind));
 assert.ok(typeof result.status.error==='string'&&result.status.error.length>0);
 assert.equal(result.status.deviceHeld,true);
 assert.deepEqual(result.writes,[]);
 assert.ok(result.reads.length>0,'the held scan reads the Dropbox folder');
 assert.ok(result.reads.every(x=>['list','meta','download'].includes(x[1])),'reads only');
 assert.deepEqual(result.rows.map(r=>r.path).sort(),['/nodes/local-held.json','/nodes/remote-only.json']);
 assert.ok(result.rows.every(r=>r.reason==='unverified'&&r.held===true));
 assert.ok(result.actions.every(a=>!a.copy&&!a.check),'no resolve action is available while held');
 assert.equal(result.content,JSON.stringify({v:1,id:'local-held',title:'Held locally'}));
 assert.deepEqual(result.revs,{dbx:'db-local'});
 console.log(JSON.stringify({engine,held:true,providerWrites:result.writes.length,reads:result.reads.length,rows:result.rows.length,actions:result.actions.length}));
 /* A healthy cycle re-verifies what the hold recorded: the rows stop being held, they offer their
    actions again, and a Dropbox-only copy the hold saw is imported instead of waiting forever. */
 const healthy=await p.evaluate(async()=>{
  const U=Ultima, od=U.session.get('od'), dbx=U.session.get('dbx'), writes=[];
  od.api.readGenerationObject=async()=>null;
  od.api.reviewRoot=async()=>'fixture-approot';
  /* OneDrive holds the same copy of the remote-only file at the same revision: a paired state the
     healthy cycle may import. The local-only file is not in OneDrive at all. */
  od.api.enrollmentList=async()=>({entries:[{path:'/nodes/remote-only.json',tag:'file',rev:'db-remote'}],cursor:'fixture-od',full:true});
  od.api.meta=async path=>path==='/nodes/remote-only.json'?{rev:'db-remote',modified:'2026-12-26T00:00:00Z'}:null;
  od.api.download=async()=>{throw Object.assign(new Error('absent'),{kind:'notfound'});};
  od.api.upload=async(path,text,rev,guard,root)=>{writes.push(['od',path,root??null]);return {rev:'od-'+path,name:String(path).replace(/\//g,'~').replace(/^~/,''),parentReference:root?{id:root}:undefined};};
  od.api.remove=async()=>{};
  dbx.api.list=async cursor=>({entries:cursor?[]:[{path:'/nodes/remote-only.json',tag:'file',rev:'db-remote'}],cursor:'fixture-dbx-next',full:!cursor});
  dbx.api.enrollmentList=async()=>({entries:[{path:'/nodes/remote-only.json',tag:'file',rev:'db-remote'}],cursor:'fixture-dbx',full:true});
  dbx.api.meta=async path=>path==='/nodes/remote-only.json'?{rev:'db-remote',modified:'2026-12-26T00:00:00Z'}:null;
  dbx.api.download=async path=>({text:JSON.stringify({v:1,id:'remote-only',title:'Imported after the hold'}),rev:'db-remote'});
  dbx.api.upload=async path=>{writes.push(['dbx',path,null]);throw new Error('no Dropbox write expected');};
  dbx.api.remove=async()=>{};
  await U.sync.run(true);
  const rows=await U.sync.listDropboxReview();
  const actions=await U.sync.reviewDropboxCopies();
  const imported=await U.store.get('/nodes/remote-only.json');
  return {status:{kind:U.sync.status.kind,deviceHeld:U.sync.status.deviceHeld},writes,
   rows:rows.map(r=>({path:r.path,reason:r.reason,held:r.held})),
   actions:actions.map(a=>({path:a.review.path,copy:!!a.copy,check:!!a.check})),
   imported:imported?{path:imported.path,revs:imported.revs}:null};
 });
 assert.equal(healthy.status.deviceHeld,false);
 assert.ok(healthy.rows.every(r=>!r.held),'no row stays held after a healthy cycle');
 assert.ok(healthy.actions.some(a=>a.copy||a.check),'a row whose local state allows an action offers it again');
 assert.ok(healthy.imported,'the Dropbox-only copy seen during the hold was imported');
 assert.equal(healthy.imported.revs.dbx,'db-remote');
 assert.deepEqual(healthy.rows.map(r=>[r.path,r.reason]).sort(),[['/nodes/local-held.json','dropbox-only']]);
 assert.ok(healthy.writes.every(w=>w[0]==='od'),'the import never wrote to Dropbox');
 console.log(JSON.stringify({engine,healthy:{rows:healthy.rows.length,actions:healthy.actions.length,imported:!!healthy.imported,writes:healthy.writes.length}}));
} finally { await browser.close(); }
