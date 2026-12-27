/* Independent A10 atomic Merge check. Two tabs, real IndexedDB/Web Locks, synthetic data only. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE);
assert.equal(base.hostname,'127.0.0.1');
const name=process.env.ENGINE||'chromium';
const engine={chromium,firefox,webkit}[name];
const browser=await engine.launch(name==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const paths=['/nodes/a10-first.json','/nodes/a10-second.json'];
try{
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 /* The enabled build verifies the OneDrive app folder before it lists or writes. Answer that one
    read the way Graph does and keep every other provider request refused, as before. */
 await ctx.route('https://graph.microsoft.com/**',r=>{
  const u=new URL(r.request().url());
  if(u.pathname.endsWith('/special/approot'))return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
  return r.abort();
 });
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-synthetic',exp:Date.now()+3600000}));
 });
 if(process.env.NO_LOCKS==='1')await ctx.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
 const a=await ctx.newPage(),b=await ctx.newPage();
 for(const p of [a,b]){await p.goto(base.href);await p.locator('#signin.on').waitFor();}
 await a.evaluate(async paths=>{
  const U=Ultima;if(U.loadBackup)await U.loadBackup(false);
  const make=(id,extra={})=>U.format.encode({id,title:id,parent:null,order:0,deleted:false,...extra});
  await U.data.save('/nodes/control.json',make('control',{title:'More recent local control'}));
  await U.data.save('/nodes/waiting.json',make('waiting'));
  await U.store.mutateFile('/nodes/waiting.json',r=>{r.revs.od='a10-fixture';return r;});
  await U.data.remove('/nodes/waiting.json');
  window.imported={files:[...paths.map((path,i)=>({path,content:make(i?'a10-second':'a10-first',i?{parent:'a10-first'}:{})})),{path:'/nodes/control.json',content:make('control')},{path:'/nodes/waiting.json',content:make('waiting')}],queue:[{nid:'a10-first',data:'data:audio/webm;base64,YTEw'}]};
  window.reviewed=U.backup.planImport(window.imported,await U.data.snapshot());
  const put=IDBObjectStore.prototype.put;window.stopSecond=true;
  IDBObjectStore.prototype.put=function(value,...rest){
   if(window.stopSecond&&this.name==='files'&&value.path===paths[1])throw Error('Synthetic rejection of second file write');
   return put.call(this,value,...rest);
  };
 },paths);
 await assert.rejects(a.evaluate(()=>Ultima.backup.applyImport(window.imported,'merge',Ultima.data,window.reviewed)),/Synthetic rejection of second file write/);
 const state=()=>b.evaluate(async paths=>({
  files:await Promise.all(paths.map(async p=>!!await Ultima.store.get(p))),
  audio:(await Ultima.data.importedAudio()).map(q=>q.nid),queue:(await Ultima.store.queueAll()).length,
  pending:(await Ultima.store.get('/nodes/waiting.json')).deleted,
  control:JSON.parse(await Ultima.data.read('/nodes/control.json')).title,
  recovery:(await Ultima.data.replaceRecovery())??null
 }),paths);
 const interrupted=await state();console.log(JSON.stringify({engine:name,interrupted}));
 assert.deepEqual(interrupted,{files:[false,false],audio:[],queue:0,pending:true,control:'More recent local control',recovery:null},'another tab must not observe any partial Merge');
 await a.evaluate(()=>{
  const U=Ultima, priorActive=U.session.active, R=U.session.get('od'), priorIdentity=R.auth.identity;
  U.session.active=()=>[R];
  R.auth.identity=()=>({id:'first-disposable-account',email:'first-disposable@example.invalid'});
  window.reviewed.reviewed.session=U.data.replaceSession();
  R.auth.identity=()=>({id:'second-disposable-account',email:'second-disposable@example.invalid'});
  window.restoreFixtureSession=()=>{U.session.active=priorActive;R.auth.identity=priorIdentity;delete window.reviewed.reviewed.session;};
 });
 await assert.rejects(a.evaluate(()=>Ultima.backup.applyImport(window.imported,'merge',Ultima.data,window.reviewed)),/account changed after your import preview/i);
 assert.deepEqual(await state(),interrupted);
 await a.evaluate(()=>window.restoreFixtureSession());
 await a.evaluate(async()=>{
  window.stopSecond=false;
  const old=Ultima.store.commitImport;
  Ultima.store.commitImport=async function(fn){
   window.commitGateReached=true;await new Promise(resolve=>window.releaseCommit=resolve);
   return old(fn);
  };
 });
 const finished=a.evaluate(()=>Ultima.backup.applyImport(window.imported,'merge',Ultima.data,window.reviewed));
 await a.waitForFunction(()=>window.commitGateReached===true);
 const proveLock=await a.evaluate(()=>!!navigator.locks?.request);
 let waiting;
 if(proveLock){
  waiting=b.evaluate(async ()=>{
   const U=Ultima;
   const R=U.session.get('od');R.auth.signedIn=()=>true;R.auth.identity=()=>({id:'a10-fixture-account',email:'a10-fixture@example.invalid'});
   U.session.active=()=>[R];
   R.api.list=async()=>{window.syncSaw=(await U.store.list('/nodes/a10-')).map(r=>r.path).sort();return {entries:[],cursor:'fixture-cursor',full:false};};
   R.api.upload=async(path,text,rev,guard,root)=>({rev:'fake-'+path,name:String(path).replace(/\//g,'~').replace(/^~/,''),parentReference:root?{id:root}:undefined});
   R.api.remove=async()=>{throw Error('Synthetic unrelated waiting deletion');};
   window.kicked=true;await U.sync.run();return window.syncSaw;
  });
  await b.waitForFunction(async()=>window.kicked===true&&(await navigator.locks.query()).pending.some(x=>x.name==='ultima.sync'));
  const lock=await b.evaluate(async()=>{const k=await navigator.locks.query();return {held:k.held.some(x=>x.name==='ultima.sync'),pending:k.pending.some(x=>x.name==='ultima.sync'),transportStarted:!!window.syncSaw};});
  assert.deepEqual(lock,{held:true,pending:true,transportStarted:false});
 }
 assert.deepEqual((await state()).files,[false,false]);
 await a.evaluate(()=>window.releaseCommit());
 const report=await finished;
 assert.equal(report.added,2);assert.equal(report.kept,1);assert.equal(report.pendingDelete,1);assert.equal(report.queueAdded,1);
 if(waiting)assert.deepEqual(await waiting,paths);
 const completed=await state();
 assert.deepEqual(completed,{...interrupted,files:[true,true],audio:['a10-first']});
 console.log(JSON.stringify({engine:name,lockAvailable:proveLock,report,completed}));
 if(process.env.UI_PROOF==='1'){
  const zip=await a.evaluate(async()=>{
   const U=Ultima;if(U.loadBackup)await U.loadBackup(true);
   const file=id=>({path:'/nodes/'+id+'.json',content:U.format.encode({id,title:id})});
   const zip=U.backup.build('raw',{files:[file('a10-ui-1'),file('a10-ui-2')],queue:[]});
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(v,...args){if(this.name==='files'&&v.path==='/nodes/a10-ui-2.json')throw Error('Synthetic disk write refused');return put.call(this,v,...args);};
   return Array.from(zip.bytes);
  });
  // Restore the unwrapped method after the direct lock fixture.
  await a.reload();await a.locator('#signin.on').waitFor();
  await a.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(v,...args){if(this.name==='files'&&v.path==='/nodes/a10-ui-2.json')throw Error('Synthetic disk write refused');return put.call(this,v,...args);};
  });
  await a.locator('#signin').click();
  await a.getByRole('button',{name:'Settings',exact:true}).click();
  await a.getByRole('button',{name:'Backup',exact:true}).click();
  await a.locator('input[aria-label="Choose an Ultima export zip"]').setInputFiles({name:'synthetic-a10.zip',mimeType:'application/zip',buffer:Buffer.from(zip)});
  await a.getByRole('button',{name:'Merge (safe)',exact:true}).click();
  const error=a.getByRole('heading',{name:'Merge stopped',exact:true});await error.waitFor();
  await a.getByText('No files or recording copies were imported.',{exact:false}).waitFor();
  assert.equal(await b.evaluate(async()=>Boolean(await Ultima.store.get('/nodes/a10-ui-1.json'))),false);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+'/a10-merge-stopped-'+name+'.png',animations:'disabled'});
  console.log('PASS real ZIP import UI truthfully reports no files or recording copies were imported.');
 }

}finally{await browser.close();}
