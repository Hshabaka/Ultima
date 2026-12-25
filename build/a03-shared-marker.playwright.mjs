/* Two independent browser stores, simulated provider state only. No request leaves the app origin. */
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE),shots=process.env.SHOTS;
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const variants=new Map();
const err=(message,kind)=>Object.assign(new Error(message),{kind});
const problems=[];
function scenario(){return {files:new Map(), log:[], mode:new Map()};}
async function open(env, providers=['od']){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},reducedMotion:'reduce'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript((names)=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   for(const id of names){
     localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic',exp:Date.now()+3_600_000}));
     localStorage.setItem('ultima.'+id+'.account',JSON.stringify({email:id+'@example.test'}));
   }
 },providers);
 const label='tab-'+variants.size; variants.set(label,ctx);
 await ctx.exposeBinding('mockA03Provider', (_,provider,verb,path,text,rev)=>{
   assert.ok(providers.includes(provider));
   assert.match(path,/^\/ultima-trash-[0-9a-f]{64}\.marker$/);
   const key=provider+path;const old=env.files.get(key);const mode=env.mode.get(label+':'+provider);
   env.log.push({label,provider,verb,path});
   if(mode==='offline')return {kind:'network'};
   if(verb==='upload'){
     assert.equal(rev,null,'only reserve by create-if-absent, never overwrite a claim');
     if(old)return {kind:'conflict'};
     if(mode==='refuse-upload')return {kind:'network'};
     const marker=JSON.parse(text);assert.deepEqual(Object.keys(marker),['v','action','owner']);
     env.files.set(key,text);
     return mode==='lost-ack'?{kind:'network'}:{rev:'r1'};
   }
   if(verb==='remove'){
     assert.equal(rev,'r1');assert.ok(old);assert.equal(JSON.parse(old).action,'purge');
     env.files.delete(key);return {};
   }
   if(verb==='meta')return old?{rev:'r1'}:null;
   if(verb==='download')return old?{text:old,rev:'r1'}:{kind:'notfound'};
   throw Error('unexpected operation');
 });
 const p=await ctx.newPage();p.on('pageerror',e=>problems.push(e.message));await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async ids=>{
  const U=Ultima;window.audioDeletes=[];
  for(const id of ids){
    const R=U.session.get(id);
    await U.store.setMeta('account.'+id,{email:id+'@example.test'});
    // Set only auth identity for this synthetic provider; no real auth used.
    R.auth.signedIn=()=>true; R.auth.identity=()=>({email:id+'@example.test'});
    for(const verb of ['meta','download','upload','remove'])R.api[verb]=async(path,text,rev)=>{
      const answer=await window.mockA03Provider(id,verb,path,verb==='remove'?null:text??null,verb==='remove'?text:rev??null);
      if(answer?.kind)throw Object.assign(new Error(answer.kind),{kind:answer.kind});return answer;
    };
  }
  U.audio.reviewPurge=async id=>({id});
  U.audio.removeReviewedPurge=async review=>{window.audioDeletes.push(review.id);};
 },providers);
 return {p,ctx,label};
}
async function seed(device,providers=[],audio=false,onlyChild=false,dt=2026){
 await device.p.evaluate(async ({providers,audio,onlyChild,dt})=>{
   const U=Ultima;
   if(!onlyChild)await U.tree.createFromDraft('group',{title:'Synthetic group',deleted:true,dt,a:audio?{dur:1}:null});
   await U.tree.createFromDraft('child',{title:'Synthetic child',parent:'group',deleted:true,dt});
   if(!onlyChild)await U.data.save('/tagdata/group.json','{"v":1,"id":"group","tags":[],"values":{}}');
   for(const path of ['/nodes/group.json','/nodes/child.json','/tagdata/group.json'])await U.store.mutateFile(path,r=>{
     if(!r)return; for(const provider of providers){r.revs[provider]='base';r.sv[provider]=r.v;}return r;
   });
 },{providers,audio,onlyChild,dt});
}
const trash=(d,id)=>d.p.evaluate(async id=>{const x=await Ultima.data.read('/nodes/'+id+'.json');return x!==null&&JSON.parse(x).deleted;},id);
const op=(d,name,id)=>d.p.evaluate(({name,id})=>Ultima.bin[name](id),{name,id});
async function close(...d){for(const x of d)await x.ctx.close();}
try{
 {
  const e=scenario(),origin=await open(e), stale=await open(e), child=await open(e);
  await seed(origin,['od'],true);await seed(stale,['od'],true);await seed(child,['od'],false,true);
  await origin.p.evaluate(()=>{const old=Ultima.data.removeReviewed;Ultima.data.removeReviewed=(path,version)=>path==='/nodes/child.json'?Promise.reject(new Error('test failure after audio and tag')):old(path,version);});
  e.mode.set(origin.label+':od','lost-ack');
  await assert.rejects(op(origin,'purge','group'),/failure after audio/);
  assert.deepEqual(await origin.p.evaluate(()=>audioDeletes),['group']);assert.equal(e.files.size,2,'both reservations read back despite lost acknowledgment');
  e.mode.set(stale.label+':od','offline');
  await assert.rejects(op(stale,'restore','group'),/could not be verified/);assert.equal(await trash(stale,'group'),true);
  e.mode.delete(stale.label+':od');
  await assert.rejects(op(stale,'restore','group'),/group was marked for permanent deletion/);assert.equal(await trash(stale,'child'),true);
  await assert.rejects(op(child,'restore','child'),/group was marked for permanent deletion/);assert.equal(await trash(child,'child'),true);
  if(shots){
    const p=stale.p;await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Delete',exact:true}).click();await p.getByRole('button',{name:'Restore',exact:true}).click();
    await p.getByRole('status').filter({hasText:'This group was marked for permanent deletion'}).waitFor();
    await p.screenshot({path:shots+'/a03-second-device-purge-paused.png',animations:'disabled'});
  }
  await close(origin,stale,child);
 }
 {
  const e=scenario(), restore=await open(e), purge=await open(e);
  await seed(restore,['od']);await seed(purge,['od'],true);
  await op(restore,'restore','group');assert.equal(await trash(restore,'group'),false);assert.equal(await trash(restore,'child'),false);
  await assert.rejects(op(purge,'purge','group'),/Restore was requested/);
  assert.equal(await trash(purge,'group'),true);assert.deepEqual(await purge.p.evaluate(()=>audioDeletes),[]);
  assert.equal(await purge.p.evaluate(()=>Ultima.store.getMeta('purge.group')),undefined,'a losing unused purge intent does not hide the group locally');
  await close(restore,purge);
 }
 {
  const e=scenario(), first=await open(e,['od','dbx']);await seed(first,['od','dbx'],true);
  e.mode.set(first.label+':od','refuse-upload');
  await assert.rejects(op(first,'purge','group'),/could not be verified/);
  assert.equal(e.files.size,2,'first provider accepted reservations');assert.equal(await trash(first,'group'),true);assert.deepEqual(await first.p.evaluate(()=>audioDeletes),[]);
  e.mode.delete(first.label+':od');
  await assert.rejects(op(first,'purge','group'),/still waiting for cloud confirmation/);
  assert.equal(e.files.size,4);assert.deepEqual(await first.p.evaluate(()=>audioDeletes),['group']);
  await close(first);
 }
 {
  const e=scenario(),purge=await open(e,['od','dbx']),restore=await open(e,['od']);
  await seed(purge,['od','dbx'],true);await seed(restore,['od']);
  e.mode.set(purge.label+':od','offline');
  await assert.rejects(op(purge,'purge','group'),/could not be verified/);
  assert.equal(e.files.size,0,'verify all providers before adding the first claim');assert.deepEqual(await purge.p.evaluate(()=>audioDeletes),[]);
  await op(restore,'restore','group');
  e.mode.delete(purge.label+':od');
  await assert.rejects(op(purge,'purge','group'),/Restore was requested/);
  assert.equal(await purge.p.evaluate(()=>Ultima.store.getMeta('purge.group')),undefined);
  assert.ok([...e.files.keys()].every(k=>k.startsWith('od')),'only our unused Dropbox reservations were canceled');
  assert.equal(await trash(purge,'group'),true);assert.deepEqual(await purge.p.evaluate(()=>audioDeletes),[]);
  await close(purge,restore);
 }

 {
  const e=scenario(), local=await open(e);await seed(local,[]);
  await op(local,'restore','group');assert.equal(await trash(local,'child'),false);assert.deepEqual(e.log,[],'local-only non-audio groups do not touch providers');
  await close(local);
 }
 {
  const e=scenario(), retry=await open(e);await seed(retry,['od']);
  await retry.p.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(v,...args){if(this.name==='files'&&v.path==='/nodes/child.json')throw Error('test restore transaction failure');return put.call(this,v,...args);};
   window.restorePut=()=>{IDBObjectStore.prototype.put=put;};
  });
  await assert.rejects(op(retry,'restore','group'),/restore transaction failure/);
  assert.equal(await trash(retry,'group'),true);assert.equal(await trash(retry,'child'),true);
  await retry.p.evaluate(()=>restorePut());await op(retry,'restore','group');
  assert.equal(await trash(retry,'group'),false);assert.equal(await trash(retry,'child'),false);
  await close(retry);
 }
 {
  const e=scenario(),first=await open(e),orphan=await open(e);
  const rows=await first.p.evaluate(async()=>{
    const U=Ultima;await U.tree.createFromDraft('new-root',{title:'New group'});
    for(let i=0;i<30;i++)await U.tree.createFromDraft('new-'+i,{title:'Child '+i,parent:'new-root'});
    assertInCount(await U.tree.remove('new-root'));
    function assertInCount(count){if(count!==31)throw Error('unexpected group');}
    const all=(await U.store.list('/nodes/new-')).filter(r=>JSON.parse(r.content).deleted);
    for(const r of all){r.revs.od='base';await U.store.put(r);}
    return all.map(r=>({path:r.path,content:r.content,versions:r.revs}));
  });
  assert.equal(new Set(rows.map(r=>JSON.parse(r.content).trashGroup)).size,1);
  assert.match(JSON.parse(rows[0].content).trashGroup,/^[A-Za-z0-9_-]{12}$/);
  const child=rows.find(r=>r.path==='/nodes/new-3.json');
  await orphan.p.evaluate(row=>Ultima.store.put({path:row.path,content:row.content,v:1,revs:row.versions,sv:{},deleted:false,dirty:false}),child);
  await first.p.evaluate(()=>{ const remove=Ultima.data.removeReviewed;Ultima.data.removeReviewed=(path,v)=>path.includes('new-3')?Promise.reject(Error('fixture interruption for new group')):remove(path,v); });
  await assert.rejects(op(first,'purge','new-root'),/interruption for new group/);
  assert.equal(e.files.size,1,'a current 31-page group needs one reservation per provider');
  await assert.rejects(op(orphan,'restore','new-3'),/This group was marked for permanent deletion/);
  assert.equal(await trash(orphan,'new-3'),true);
  await close(first,orphan);
 }
 assert.deepEqual(problems,[]);
 console.log('A03 local: independent stale and orphaned replicas refuse interrupted purge; offline refuses; restore claim wins against stale purge; partial two-provider claim does no local/audio deletion; retry works; local-only restore; atomic restore rollback and retry.');
}finally{await browser.close();}
