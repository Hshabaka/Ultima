/* Independent phone/laptop stores against synthetic OneDrive, with and without a Dropbox backup. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from '../fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE), shots = process.env.SHOTS;
assert.equal(base.hostname, '127.0.0.1');
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
async function device(env, phone) {
 const viewport = phone ? {width:390,height:820} : {width:1280,height:800};
 const ctx = await browser.newContext({viewport, isMobile:phone, hasTouch:phone, serviceWorkers:'block', reducedMotion:'reduce'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*', r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(id=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   localStorage.setItem('ultima.'+id+'.account',JSON.stringify({id:'fixture',email:'replica@fixture.invalid'}));
   if(id==='dbx')localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-paired',exp:Date.now()+3600000,account:{id:'paired-fixture',email:'onedrive@fixture.invalid'}}));
 },env.id);
 await ctx.exposeBinding('replicaStore', (_,provider,verb,path,text,rev)=>{
   const files=provider===env.id?env.files:env.authority;
   assert.ok(files,'unexpected replica provider');
   const old=files.get(path);
   env.log.push({phone,provider,verb,path});
   if(env.offline===phone) return {kind:'network'};
   if(verb==='list') return {full:true,entries:[...files].filter(([p])=>p.endsWith('.json')).map(([path,value])=>({tag:'file',path,rev:value.rev}))};
   if(verb==='meta') return old ? {rev:old.rev} : null;
   if(verb==='download') return old || {kind:'notfound'};
   if(verb==='upload') {
     if((old?.rev??null)!==rev)return {kind:'conflict'};
     const next={text,rev:'r'+(++env.seq)};files.set(path,next);return {rev:next.rev};
   }
   if(verb==='remove') {
     if(!old) return {kind:'notfound'};
     if(old.rev!==rev) return {kind:'conflict'};
     if(env.hold===path) return {kind:'network'};
     files.delete(path);return {};
   }
   throw Error('Unexpected transport call');
 });
 const page = await ctx.newPage(); page.setDefaultTimeout(6000); const errors=[];
 page.on('pageerror', e=>errors.push(e.message));
 await page.goto(base.href); await page.locator('#signin.on').waitFor();
 await page.evaluate(async id=>{
   const U=Ultima;
   U.devices.replicaScope=()=>({id:'4'.repeat(32),scope:'proof-fixture-pair'});
   U.runSync=()=>{}; // Only explicitly tested sync cycles run against the fixture.
   for(const provider of (id==='dbx'?['dbx','od']:[id])){
     const R=U.session.get(provider),identity=provider===id?{id:'fixture',email:'replica@fixture.invalid'}:{id:'paired-fixture',email:'onedrive@fixture.invalid'};
     R.auth.signedIn=()=>true;R.auth.identity=()=>identity;
     await U.store.setMeta('account.'+provider,identity);
     for(const verb of ['list','meta','download','upload','remove']) R.api[verb]=async(path,text,rev,guard)=>{
       const confirm=verb==='remove'?rev:guard;
       if(typeof confirm==='function')await confirm();
       const result=await replicaStore(provider,verb,path??null,verb==='upload'?text:null,verb==='remove'?text:rev??null);
       if(result?.kind)throw Object.assign(Error(result.kind),{kind:result.kind});return result;
     };
   }
 },env.id);
 return {page,ctx,errors};
}
const notices = d => d.page.evaluate(()=>Ultima.store.listMeta('deletion.applied.'));
const purge = d => d.page.evaluate(()=>Ultima.bin.purge('fixture-root'));
const state = d => d.page.evaluate(async()=>{
 const U=Ultima;
 return {root:!!await U.store.get('/nodes/fixture-root.json'), child:!!await U.store.get('/nodes/fixture-child.json'),
   tag:!!await U.store.get('/tagdata/fixture-root.json'),pending:!!await U.store.getMeta('purge.fixture-root'),keep:!!await U.store.get('/nodes/fixture-keep.json')};
});
try {
 for(const [id,firstPhone] of [['od',false],['od',true],['dbx',false],['dbx',true]]) {
   const hold='/nodes/fixture-root.json';
   const env={id,files:new Map(),authority:id==='dbx'?new Map():null,seq:0,log:[],offline:null,hold};
   const first=await device(env,firstPhone), second=await device(env,!firstPhone);
   await first.page.evaluate(async()=>{
     const U=Ultima;
     await U.tree.createFromDraft('fixture-root',{title:'Synthetic deleted page'});
     await U.tree.createFromDraft('fixture-child',{title:'Synthetic child',parent:'fixture-root'});
     await U.tree.createFromDraft('fixture-keep',{title:'Keep this page'});
     await U.data.save('/tagdata/fixture-root.json',U.format.encode({id:'fixture-root',tags:[],values:{}}));
     await U.tree.remove('fixture-root');
     await U.sync.run();
   });
   await second.page.evaluate(()=>Ultima.sync.run());
   assert.deepEqual(await state(second),{root:true,child:true,tag:true,keep:true,pending:false});
   await assert.rejects(purge(first),/still waiting for cloud confirmation/);
   assert.ok(env.files.has(hold));
   if(env.authority)assert.ok(env.authority.has(hold),'a failed OneDrive delete keeps the OneDrive copy and Dropbox backup pending');
   await assert.rejects(purge(second),/marked for permanent deletion/);
   assert.deepEqual(await state(second),{root:true,child:true,tag:true,keep:true,pending:true});
   env.hold=null;
   await purge(first);
   assert.deepEqual(await state(first),{root:false,child:false,tag:false,keep:true,pending:false});
   assert.equal([...env.files.keys()].filter(p=>p.endsWith('.json')).length,1);
   const p=second.page;
   await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Delete',exact:true}).click();
   const retry=p.getByRole('button',{name:'Retry deletion',exact:true});await retry.waitFor();
   if(shots&&id==='od')await p.screenshot({path:shots+'/Phone-Pending-Replica-Purge.png',animations:'disabled'});
   env.offline=!firstPhone;
   await retry.click();await p.getByRole('status').filter({hasText:'could not be verified'}).waitFor();
   assert.equal(await retry.count(),1);assert.equal((await state(second)).root,true);
   env.offline=null;
   await p.evaluate(id=>Ultima.store.setMeta('guard.'+id,{kind:'mass',state:'paused'}),id);
   await retry.click();await p.getByRole('status').filter({hasText:'Verify and resume sync'}).waitFor();
   assert.equal((await state(second)).root,true,'a persisted guard from another tab blocks the retry');
   await p.evaluate(id=>Ultima.store.removeMeta('guard.'+id),id);
   await p.evaluate(()=>Ultima.store.addQueue({nid:'fixture-child',data:'synthetic pending clip'}));
   await retry.click();await p.getByRole('status').filter({hasText:'A waiting recording was kept'}).waitFor();
   assert.equal((await state(second)).root,true,'a late recording aborts the whole local reconciliation');
   assert.deepEqual(await notices(second),[],'aborted transaction has no receipt');
   await p.evaluate(async()=>{for(const clip of await Ultima.store.queueAll()) await Ultima.store.queueRemove(clip.id);});
   const stamp=env.log.length;
   await retry.click();await p.getByRole('status').filter({hasText:'Permanent deletion confirmed.'}).waitFor();
   await p.getByText('Nothing here.',{exact:true}).waitFor();
   assert.deepEqual(await state(second),{root:false,child:false,tag:false,keep:true,pending:false});
   assert.ok(env.log.slice(stamp).every(({verb})=>['meta','download'].includes(verb)),'replica confirmation must not write or delete cloud files');
   const receipt=await notices(second);
   assert.equal(receipt.length,1);
   assert.equal(receipt[0].scope,'proof-fixture-pair');
   assert.match(receipt[0].digest,/^[a-f0-9]{64}$/);
   assert.equal(receipt[0].evidence[0],'replica-applied-1');
   const expect = [ ['od',env.authority||env.files,env.authority?'paired-fixture':'fixture'], ...(env.authority?[['dbx',env.files,'fixture']]:[]) ]
     .flatMap(([provider,files,account])=>[...files].filter(([path])=>path.endsWith('.marker')).map(([path,f])=>[provider,account,path,f.rev,f.text]))
     .sort((a,b)=>a[0].localeCompare(b[0])||a[2].localeCompare(b[2]));
   assert.deepEqual(receipt[0].evidence[2],expect,'exact scope and marker bytes survive atomic local apply');
   assert.deepEqual(await notices(first),[],'origin is not mislabeled replica proof');
   await p.reload();
   assert.deepEqual(await notices(second),receipt,'witness persists after reload');

   assert.deepEqual([...env.files.keys()].filter(p=>p.endsWith('.json')),['/nodes/fixture-keep.json']);
   if(shots&&id==='od')await p.screenshot({path:shots+'/Phone-Confirmed-Replica-Purge.png',animations:'disabled'});
   assert.deepEqual([...first.errors,...second.errors],[]);await first.ctx.close();await second.ctx.close();
   if(env.authority)assert.deepEqual([...env.authority.keys()].filter(p=>p.endsWith('.json')),['/nodes/fixture-keep.json']);
   console.log('PASS',id==='dbx'?'paired OneDrive and Dropbox':id,firstPhone?'phone → laptop':'laptop → phone');
 }
 // OneDrive has a completed foreign claim. Dropbox is bound on the stale phone,
 // but has no claim. Retry may neither manufacture proof nor remove the local journal.
 {
   const env={id:'od',files:new Map(),seq:0,log:[],offline:null,hold:null};
   const first=await device(env,false), second=await device(env,true);
   await first.page.evaluate(async()=>{
     const U=Ultima;
     await U.tree.createFromDraft('fixture-root',{title:'Two-provider witness'});
     await U.tree.remove('fixture-root');await U.sync.run();
   });
   await second.page.evaluate(()=>Ultima.sync.run());await purge(first);
   const dropbox=new Map(), calls=[];
   await second.ctx.exposeBinding('secondProvider',(_,verb,path,text)=>{
     calls.push({verb,path});const before=dropbox.get(path);
     if(verb==='meta')return before ? {rev:before.rev} : null;
     if(verb==='download')return before;
     if(verb==='upload') {const next={text,rev:'dbx-1'};dropbox.set(path,next);return next;}
     throw Error('Unexpected Dropbox operation');
   });
   await second.page.evaluate(async()=>{
     const U=Ultima,R=U.session.get('dbx'),identity={id:'dbx-fixture',email:'second@fixture.invalid'};
     R.auth.signedIn=()=>true;R.auth.identity=()=>identity;
     await U.store.setMeta('account.dbx',identity);
     for(const verb of ['meta','download','upload']) R.api[verb]=async(path,text)=>secondProvider(verb,path,verb==='upload'?text:null);
   });
   const stamp=env.log.length;
   await assert.rejects(purge(second),/marked for permanent deletion/);
   assert.equal((await state(second)).root,true);
   assert.equal((await state(second)).pending,true);
   assert.equal(dropbox.size,0); assert.deepEqual(await notices(second),[]);
   assert.ok(calls.length>0&&calls.every(x=>x.verb==='meta'));
   assert.ok(env.log.slice(stamp).every(x=>['meta','download'].includes(x.verb)));
   assert.deepEqual([...first.errors,...second.errors],[]);await first.ctx.close();await second.ctx.close();
   console.log('PASS missing first-provider claim with a later foreign claim: neither a write nor local deletion');
 }
} finally {await browser.close();}
