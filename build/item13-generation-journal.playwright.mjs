import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
const epoch='a'.repeat(32), sources=['store','generation-codec','generation-retirement-journal','generation-weekly'].map(n=>{
 const path=`${n}.js`, location=process.env.JOURNAL_ROOT?resolve(process.env.JOURNAL_ROOT,path):new URL(`../js/${path}`,import.meta.url);
 return readFileSync(location,'utf8');
});
const server=createServer((_q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Synthetic generation journal</title>'));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
 const key='generation.coordinator.pending', pending={phase:'replacement-requested',operation:'b'.repeat(32)};
 async function page(account) {
   const p=await context.newPage();await p.goto(url);
   for(const script of sources)await p.addScriptTag({content:script});
   await p.evaluate(async({epoch,account})=>{
     window.currentScope=true;
     window.scoped=await Ultima.openGenerationWorkspace({epoch,account,root:'fixture-root',pointerRevision:'pinned',current:()=>window.currentScope});
   },{epoch,account});return p;
 }
 const one=await page('fixture'), two=await page('fixture'), foreign=await page('other');
 const set=(p,before,after)=>p.evaluate(({key,before,after})=>scoped.store.changeGenerationDispatch(key,before,after,()=>true),{key,before,after});
 const get=p=>p.evaluate(k=>scoped.store.getMeta(k),key);
 const attempts=await Promise.allSettled([set(one,null,pending),set(two,null,{phase:'competing',operation:'c'.repeat(32)})]);
 assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
 const saved=attempts.find(a=>a.status==='fulfilled').value;
 assert.deepEqual(await get(one),saved);assert.deepEqual(await get(two),saved);
 assert.equal((await get(foreign))??null,null);
 await assert.rejects(one.evaluate(({key,pending})=>Ultima.store.changeGenerationDispatch(key,null,pending,()=>true),{key,pending}),/not available/);
 assert.equal((await one.evaluate(key=>Ultima.store.getMeta(key),key))??null,null);
 await one.evaluate(()=>{window.currentScope=false;});await assert.rejects(set(one,saved,null),/changed/);
 await one.close();await two.close();
 const recovered=await page('fixture');assert.deepEqual(await get(recovered),saved);
 await assert.rejects(set(recovered,pending.phase===saved.phase?null:pending,null),/exact generation dispatch journal/);
 await set(recovered,saved,null);assert.equal((await get(recovered))??null,null);
 const terminalKey='generation.purge.pending', terminal={phase:'sealed',id:'8'.repeat(32),next:0,inFlight:0};
 let pinned=await page('terminal-fixture');
 await pinned.evaluate(({terminalKey,terminal})=>scoped.store.changeGenerationDispatch(terminalKey,null,terminal,()=>true),{terminalKey,terminal});
 await pinned.close();pinned=await page('terminal-fixture');
 assert.deepEqual(await pinned.evaluate(k=>scoped.store.getMeta(k),terminalKey),terminal);
 assert.equal((await foreign.evaluate(k=>scoped.store.getMeta(k),terminalKey))??null,null);
 await assert.rejects(pinned.evaluate(({terminalKey,terminal})=>scoped.store.changeGenerationDispatch(terminalKey,{...terminal,inFlight:null},null,()=>true),{terminalKey,terminal}),/exact generation dispatch journal/);
 console.log('Chromium: a sealed terminal-purge cursor survives tab close in strict IndexedDB, is account-scoped and cannot be overwritten by a stale compare-and-set.');
 const plan=await page('install-fixture');
 const rows=[{key:'/nodes/test.json',path:'/nodes/test.json',content:'{"title":"fixture"}',revs:{od:'r1'},sv:{od:1},dirty:false,deleted:false,v:1}];
 const marker={v:1,account:'install-fixture',root:'fixture-root',epoch,uploads:false,inventory:rows.map(x=>[x.path,x.revs.od])};
 const install=p=>p.evaluate(({rows,marker})=>scoped.store.installGenerationCloudFirst(marker,rows,()=>window.currentScope),{rows,marker});
 await plan.evaluate(()=>Ultima.store.put({path:'/nodes/test.json',content:'legacy preserved',v:1,dirty:true}));
 await install(plan);await install(plan);
 assert.equal(await plan.evaluate(async()=>{return (await Ultima.store.get('/nodes/test.json')).content;}),'legacy preserved');
 await plan.evaluate(()=>scoped.store.put({path:'/nodes/test.json',content:'new local edit',v:2,dirty:true}));
 await assert.rejects(install(plan),/already has data/);
 assert.equal(await plan.evaluate(async()=>{return (await scoped.store.get('/nodes/test.json')).content;}),'new local edit');
 const purge=await page('purge-fixture');
 const component='/nodes/a.json';
 await purge.evaluate(path=>scoped.store.put({path,content:'exact deleted copy',v:1,dirty:false}),component);
 const checked=await purge.evaluate(path=>scoped.store.get(path),component);
 const expected={device:'c'.repeat(32),epoch,account:'purge-fixture',root:'fixture-root',origin:'d'.repeat(64),subject:'e'.repeat(64),outcome:'applied',
   ownerIds:['a'],components:[{path:component,before:checked}]};
 const apply=(p,e)=>p.evaluate(x=>scoped.store.applyGenerationPurge(x,()=>window.currentScope),e);
 await purge.evaluate(()=>scoped.store.addQueue({nid:'a',data:'pending'}));
 await assert.rejects(apply(purge,expected),/pending recording/);
 const proofKey='generation.applied.'+expected.device+'.'+expected.subject;
 assert.equal((await purge.evaluate(k=>scoped.store.getMeta(k),proofKey))??null,null);
 await assert.rejects(apply(foreign,expected),/not prepared/);
 const clean=await page('purge-no-pending');
 await clean.evaluate(path=>scoped.store.put({path,content:'exact deleted copy',v:1,dirty:false}),component);
 const cleanPlan={...expected,account:'purge-no-pending'};
 await assert.rejects(apply(clean,{...cleanPlan,components:[{path:component,before:{...checked,content:'changed'}}]}),/changed/);
 const pendingCatalog={phase:'exposed',version:'c'.repeat(32)};
 await clean.evaluate(row=>scoped.store.changeGenerationDispatch('generation.catalog.pending',null,row,()=>true),pendingCatalog);
 await assert.rejects(apply(clean,cleanPlan),/pending device work/);
 await clean.evaluate(row=>scoped.store.changeGenerationDispatch('generation.catalog.pending',row,null,()=>true),pendingCatalog);
 const witness=await apply(clean,cleanPlan);
 assert.equal(witness.receipt.outcome,'applied');assert.match(witness.digest,/^[a-f0-9]{64}$/);
 assert.equal((await clean.evaluate(p=>scoped.store.get(p),component))??null,null);
 await clean.close();const reopened=await page('purge-no-pending');
 assert.deepEqual(await reopened.evaluate(k=>scoped.store.getMeta(k),proofKey),witness);
 assert.deepEqual(await apply(reopened,cleanPlan),witness);
 // Real IndexedDB durability beneath the weekly subject journal. Provider and coordinator reads stay synthetic.
 const retiredAccount='retirement-fixture', owner='c'.repeat(32), weekly='d'.repeat(32), subject='1'.repeat(64), origin='2'.repeat(64), inventory='3'.repeat(64), frontier='4'.repeat(64);
 const markerKey='/ultima-trash-'+'5'.repeat(64)+'.marker', typed='/ultima-g2-'+epoch+'-'+'6'.repeat(64)+'.u2data';
 const exactCopy=['od',retiredAccount,'fixture-root',markerKey,typed,'marker-item','marker-rev','7'.repeat(64)];
 const proof={subject,origin,claim:weekly,inventory,rev:'coordinator-before-fence',cohort:[owner],components:['/nodes/test.json'],receipts:[[owner,'8'.repeat(64),'applied']],copies:[exactCopy]};
 const installRetirement=(p,record)=>p.evaluate(({epoch,owner,retiredAccount,proof,record,frontier})=>{
   const scope={epoch,root:'fixture-root',account:retiredAccount,coordinator:'coordinator-item',device:owner};
   window.coordinator={rev:proof.rev,state:{active:[owner],tickets:[],weekly:{pending:{id:proof.claim,device:owner,inventory:proof.inventory}},retirement:record}};
   window.journal=Ultima.generationRetirementJournal.open(scope,scoped,{read:async()=>window.coordinator},()=>window.currentScope);
   window.readFrontier=async(s,_paths,d)=>s===proof.subject&&d===frontier;
 },{epoch,owner,retiredAccount,proof,record,frontier});
 let first=await page(retiredAccount);
 await installRetirement(first,null);
 const queued=await first.evaluate(proof=>journal.stage(proof),proof);
 const fence={subject,cohort:[owner],device:owner,claim:weekly,journal:queued.digest,frontierDigest:frontier};
 await first.evaluate(fence=>{coordinator.state.retirement=fence;},fence);
 await first.evaluate(frontier=>journal.confirmFrontier(frontier,readFrontier),frontier);
 assert.equal(await first.evaluate(async ({copy,epoch,origin})=>{
   const [provider,account,root,key,path,id,rev,digest]=copy;
   const permit=await journal.prepareRemoval(copy,readFrontier);
   return permit({provider,account,root,key,path,id,rev,digest,epoch,origin},'delete');
 },{copy:exactCopy,epoch,origin}),true);
 await first.close();
 first=await page(retiredAccount);
 await installRetirement(first,fence);
 assert.equal((await first.evaluate(()=>journal.pending())).inFlight,0);
 await assert.rejects(first.evaluate(marker=>journal.prepareRemoval(marker,readFrontier),exactCopy),/still held/);
 await assert.rejects(first.evaluate(marker=>journal.confirmAbsence(marker,readFrontier,async copy=>({copy,pathAbsent:true,immutableIdAbsent:false})),exactCopy),/still held/);
 await first.evaluate(marker=>journal.confirmAbsence(marker,readFrontier,async copy=>({copy,pathAbsent:true,immutableIdAbsent:true})),exactCopy);
 assert.equal((await first.evaluate(()=>journal.settled(readFrontier))).journal,queued.digest);
 await first.evaluate(({claim,subject,journalDigest})=>{
  coordinator.state.retirement=null;coordinator.state.lastRetired={claim,subject,journal:journalDigest};
 },{claim:weekly,subject,journalDigest:queued.digest});
 assert.equal(await first.evaluate(()=>journal.acknowledgeClosed()),true);
 assert.equal(await first.evaluate(()=>journal.pending()),null);
 console.log('Chromium: a typed marker retirement request survives restart in strict IndexedDB, cannot be issued again, and advances only after independent exact absence and remote closure.');
 console.log('Chromium: local exact purge and its scope-bound evidence commit together; changed bytes or waiting audio keep files and produce no proof.');
 console.log('Chromium: strict cloud-first install is isolated, idempotent for the same verified bytes, and cannot overwrite a subsequent local edit.');
 console.log('Chromium: strict exact journal transition survives tab restart; same-origin rivals cannot overwrite a pinned phase; a different account or the legacy store cannot access it.');
 // Use the real scoped store across a reload, with exact synthetic coordinator responses.
 const weeklyAccount='weekly-pass-fixture', weeklyClaim='b'.repeat(32), weeklyDevice='d'.repeat(32);
 const initialWeekly={rev:'initial',state:{active:[weeklyDevice],tickets:[],retirement:null,weekly:{last:null,pending:null}}};
 let wk=await page(weeklyAccount);
 async function installWeekly(p,remote) {
   await p.evaluate(({epoch,weeklyAccount,weeklyDevice,remote})=>{
     window.weeklyRemote=remote;
     window.weeklyCalls={begin:0,pin:0,finish:0};
     const r={scope:{epoch,account:weeklyAccount,root:'fixture-root',coordinator:'fixture-coordinator'},workspace:scoped,device:weeklyDevice,current:()=>window.currentScope,
       coordinator:{
        read:async()=>structuredClone(weeklyRemote),
        beginWeekly:async (device,id)=>{
          weeklyCalls.begin++;weeklyRemote.rev='claimed';weeklyRemote.state.weekly.pending={id,device,at:1000,inventory:null};
          throw Error('lost initial claim response');
        },
        pinWeeklyInventory:async (device,id,p)=>{
          weeklyCalls.pin++;const w=weeklyRemote.state.weekly.pending;
          if(w.device!==device||w.id!==id||w.inventory!==null||!p.durableJournal||!p.exactComplete)throw Error('not exact');
          w.inventory=p.inventory;weeklyRemote.rev='pinned';throw Error('lost pin response');
        },
        finishWeekly:async (device,id,p)=>{
          weeklyCalls.finish++;const w=weeklyRemote.state.weekly.pending;
          if(w.device!==device||w.id!==id||w.inventory!==p.inventory||!p.allDecisionsSettled)throw Error('not exact');
          weeklyRemote.state.weekly={last:w.at,pending:null,completed:{id,at:w.at,inventory:p.inventory}};
          weeklyRemote.rev='closed';throw Error('lost close response');
        }
       }
     };
     window.weeklyPass=Ultima.generationWeekly.open(r);
   },{epoch,weeklyAccount,weeklyDevice,remote});
 }
 await installWeekly(wk,initialWeekly);
 await assert.rejects(wk.evaluate(claim=>weeklyPass.start(claim),weeklyClaim),/lost initial/);
 let wr=await wk.evaluate(()=>weeklyRemote);await wk.close();wk=await page(weeklyAccount);await installWeekly(wk,wr);
 await wk.evaluate(()=>weeklyPass.acknowledgeClaim());
 const weekPlan={complete:true,source:'9'.repeat(64),decisions:[{subject:'1'.repeat(64),kind:'keep',evidence:'7'.repeat(64)},{subject:'2'.repeat(64),kind:'eligible',evidence:'8'.repeat(64)}]};
 await wk.evaluate(plan=>weeklyPass.freeze(plan,async()=>true),weekPlan);
 await assert.rejects(wk.evaluate(plan=>weeklyPass.freeze(plan,async()=>true),{...weekPlan,decisions:[]}),/pending/);
 await assert.rejects(wk.evaluate(()=>weeklyPass.pin()),/lost pin/);
 const originalPin=(await wk.evaluate(()=>weeklyPass.pending())).digest;
 wr=await wk.evaluate(()=>weeklyRemote);await wk.close();wk=await page(weeklyAccount);await installWeekly(wk,wr);
 await wk.evaluate(()=>weeklyPass.pin());assert.equal(await wk.evaluate(()=>weeklyCalls.pin),0);
 await assert.rejects(wk.evaluate(()=>weeklyPass.close()),/pending/);
 await wk.evaluate(()=>weeklyPass.keep());
 const exposure=await wk.evaluate(async()=>{const x=await weeklyPass.expose(async()=>true);return {claim:x.claim,inventory:x.inventory,decision:x.decision};});
 assert.equal(exposure.inventory,originalPin);assert.equal(exposure.decision.subject,weekPlan.decisions[1].subject);
 wr=await wk.evaluate(()=>weeklyRemote);await wk.close();wk=await page(weeklyAccount);await installWeekly(wk,wr);
 await assert.rejects(wk.evaluate(()=>weeklyPass.expose(async()=>true)),/pending/);
 await assert.rejects(wk.evaluate(()=>weeklyPass.settle(async()=>true)),/pending/);
 await wk.evaluate(({weeklyClaim,subject})=>{weeklyRemote.state.lastRetired={claim:weeklyClaim,subject,journal:'5'.repeat(64)};weeklyRemote.rev='retired';},{weeklyClaim,subject:exposure.decision.subject});
 await wk.evaluate(()=>weeklyPass.settle(async()=>true));
 await assert.rejects(wk.evaluate(()=>weeklyPass.close()),/lost close/);
 wr=await wk.evaluate(()=>weeklyRemote);await wk.close();wk=await page(weeklyAccount);await installWeekly(wk,wr);
 assert.equal(await wk.evaluate(()=>weeklyPass.close()),true);
 assert.equal(await wk.evaluate(()=>weeklyCalls.finish),0);assert.equal(await wk.evaluate(()=>weeklyPass.pending()),null);
 /* The local last-pass record only decides whether to repeat the census. A record that is missing,
    in the future (a wrong local clock) or older than about a day never shortens the work, and the
    record is kept per account. */
 const shortcut=await wk.evaluate(account=>{
   localStorage.clear();
   const W=Ultima.generationWeekly, now=Date.now();
   const fresh=W.localPassRecent(account);
   W.markLocalPass(account);
   const marked=W.localPassRecent(account);
   localStorage.setItem('ultima.generation.weekly.localpass.'+encodeURIComponent(account),String(now+3600000));
   const future=W.localPassRecent(account);
   localStorage.setItem('ultima.generation.weekly.localpass.'+encodeURIComponent(account),String(now-30*3600000));
   const stale=W.localPassRecent(account);
   localStorage.setItem('ultima.generation.weekly.localpass.'+encodeURIComponent(account),String(now-2*3600000));
   const twoHours=W.localPassRecent(account);
   const other=W.localPassRecent('someone-else');
   localStorage.clear();
   return {fresh,marked,future,stale,twoHours,other};
 },weeklyAccount);
 assert.deepEqual(shortcut,{fresh:false,marked:true,future:false,stale:false,twoHours:true,other:false});
 console.log('Chromium: the local last-pass record skips only a census taken within about a day, and a wrong local clock never shortens the work.');
 console.log('Chromium: a frozen weekly pass recovers lost claim, inventory pin, in-flight subject and closure without a second exposure or a rescan.');

} finally {await browser.close();await new Promise(resolve=>server.close(resolve));}
