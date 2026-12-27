/* Browser exercises the actual Dropbox/OneDrive adapters. All provider requests are intercepted. */
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE);
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const valid=/^\/ultima-trash-[0-9a-f]{64}\.marker$/;
try{
 for(const target of ['dbx','od']){
  const markers=new Map(),attempts=[],requests=[],sessions=new Map();let seq=0;
  let audioRev='audio-r1',race=false,authoritativeAudioReads=0,checkedBeforeDelete=0;const audioPath='/records/voice.webm',audioAttempts=[];
  let barrierOn=false, barrierDone=false;const waiting=[];
  async function sharedAbsent(path, notFound){
    if(!barrierOn||barrierDone)return notFound();
    return new Promise(resolve=>{
      waiting.push({path,notFound,resolve});
      if(waiting.length!==2)return;
      barrierDone=true;assert.equal(waiting[0].path,waiting[1].path);
      for(const pending of waiting)pending.resolve(pending.notFound());
    });
  }

  const removeAudio=(expected,reply)=>{audioAttempts.push(expected);if(race){race=false;audioRev='audio-r2';}if(expected!==audioRev)return reply({error_summary:'path/conflict'},409);audioRev=null;return reply({});};
  async function open(label){
   const ctx=await browser.newContext({serviceWorkers:'block'});
   await installPostEnrollmentFixture(ctx);
   await ctx.addInitScript(id=>{
     localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
     localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic-fixture-token',exp:Date.now()+3_600_000}));
     localStorage.setItem('ultima.'+id+'.account',JSON.stringify({id:'mock-id',email:'sample@example.test'}));
     /* A device with a Dropbox backup is signed in to OneDrive too: the write fence binds every cloud
        write to that verified account, and the trash marker is written to every bound provider. */
     localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-fixture-token',exp:Date.now()+3_600_000}));
     localStorage.setItem('ultima.od.account',JSON.stringify({id:'mock-id',email:'sample@example.test'}));
   },target);
   await ctx.route('**/*', async route=>{
    const r=route.request(),u=new URL(r.url()),method=r.method();
    if(u.origin===base.origin&&method==='GET')return route.continue();
    const json=(obj,status=200)=>route.fulfill({status,json:obj,headers:{'Access-Control-Allow-Origin':'*'}});
    const stage=(path,text)=>{
      assert.match(path,valid);const payload=JSON.parse(text);assert.ok(['purge','restore'].includes(payload.action));assert.deepEqual(Object.keys(payload),['v','action','owner']);
      attempts.push({path,label,action:payload.action});
      if(markers.has(path))return json({error_summary:'path/conflict'},409);
      markers.set(path,text);return json({rev:'r1',eTag:'r1'});
    };
    requests.push([label,u.hostname,method,u.pathname]);
    if(target==='dbx'&&u.hostname==='api.dropboxapi.com'&&u.pathname==='/2/files/delete_v2'){
      assert.ok(authoritativeAudioReads>checkedBeforeDelete,'each Dropbox backup delete requires a fresh authoritative OneDrive read');
      checkedBeforeDelete=authoritativeAudioReads;
      const arg=r.postDataJSON();assert.equal(arg.path,audioPath);return removeAudio(arg.parent_rev,json);
    }
    if(target==='dbx'&&u.hostname==='api.dropboxapi.com'&&u.pathname==='/2/files/get_metadata'){
      assert.equal(r.headers().authorization,'Bearer synthetic-fixture-token');
      const path=r.postDataJSON().path;
      if(path===audioPath)return audioRev?json({'.tag':'file',rev:audioRev}):json({error_summary:'path/not_found'},409);
      assert.match(path,valid);
      return markers.has(path)?json({'.tag':'file',rev:'r1'}):sharedAbsent(path,()=>json({error_summary:'path/not_found'},409));
    }
    if(target==='dbx'&&u.hostname==='content.dropboxapi.com'){
      assert.equal(r.headers().authorization,'Bearer synthetic-fixture-token');
      const arg=JSON.parse(r.headers()['dropbox-api-arg']);assert.match(arg.path,valid);
      if(u.pathname==='/2/files/upload'){
        assert.deepEqual(arg,{path:arg.path,mode:{'.tag':'add'},autorename:false,mute:true});
        return stage(arg.path,r.postData());
      }
      if(u.pathname==='/2/files/download')return markers.has(arg.path)?route.fulfill({status:200,body:markers.get(arg.path),headers:{'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Dropbox-API-Result','Dropbox-API-Result':'{"rev":"r1"}'}}):json({error_summary:'path/not_found'},409);
    }
    if(target==='dbx'&&u.hostname==='graph.microsoft.com'&&/\/special\/approot:\/records~voice\.webm:$/.test(u.pathname)){
      assert.equal(method,'GET','recovery with an absent OneDrive copy must not dispatch a deletion there');
      assert.equal(r.headers().authorization,'Bearer synthetic-od-audio-fixture');
      authoritativeAudioReads++;
      return json({error:{code:'itemNotFound'}},404);
    }
    if(u.hostname==='graph.microsoft.com'){
      /* Only this fixture's synthetic tokens may reach it, in either phase of the row. */
      assert.ok(['Bearer synthetic-fixture-token','Bearer synthetic-od-audio-fixture'].includes(r.headers().authorization),'synthetic token only');
      /* The app folder itself, as Graph returns it: the fence reads it before any cloud write. */
      if(method==='GET'&&u.pathname.endsWith('/special/approot'))return json({id:'od-folder',folder:{}});
      const m=/\/special\/approot:\/([^:]+):(?:\/(content|createUploadSession))?$/.exec(u.pathname);
      if(m){
        const path='/'+decodeURIComponent(m[1]).replace('~','/');
        if(path===audioPath){
          if(method==='DELETE')return removeAudio(r.headers()['if-match'],json);
          if(method==='GET')return audioRev?json({eTag:audioRev}):json({error:{code:'itemNotFound'}},404);
        }
        assert.match(path,valid);
        if(method==='POST'&&m[2]==='createUploadSession'){
          assert.deepEqual(r.postDataJSON(),{item:{'@microsoft.graph.conflictBehavior':'fail'}});assert.equal(r.headers()['if-match'],undefined);
          const key=String(++seq);sessions.set(key,path);return json({uploadUrl:'https://upload.1drv.com/marker-fixture/'+key});
        }
        if(method==='GET')return markers.has(path)?(m[2]==='content'?route.fulfill({status:200,body:markers.get(path)}):json({eTag:'r1'})):sharedAbsent(path,()=>json({error:{code:'itemNotFound'}},404));
      }
    }
    if(u.hostname==='upload.1drv.com'&&method==='PUT'){
      assert.equal(r.headers().authorization,undefined);
      assert.match(r.headers()['content-range'],/^bytes 0-\d+\/\d+$/);
      return stage(sessions.get(u.pathname.split('/').at(-1)),r.postData());
    }
    return route.abort();
   });
   const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
   await p.evaluate(async id=>{
    const U=Ultima;await U.store.setMeta('account.'+id,{id:'mock-id',email:'sample@example.test'});
    await U.store.setMeta('account.od',{id:'mock-id',email:'sample@example.test'});
    await U.tree.createFromDraft('root',{title:'Disposable audio page',deleted:true,dt:123,a:{dur:1}});
    await U.tree.createFromDraft('child',{title:'Disposable child',parent:'root',deleted:true,dt:123});
    for(const id0 of ['root','child'])await U.store.mutateFile('/nodes/'+id0+'.json',r=>{r.revs[id]='base';r.sv[id]=r.v;return r;});
    window.reviewRealRecordingPurge=U.audio.reviewPurge;window.removeRealRecordingPurge=U.audio.removeReviewedPurge;
    U.audio.reviewPurge=async id=>({id});
    U.audio.removeReviewedPurge=async()=>{throw new Error('A recording deletion is still waiting for cloud confirmation.');};
   },target);
   return [ctx,p];
  }
  const [origin,first]=await open('origin'),[ind,second]=await open('second');
  try {await assert.rejects(first.evaluate(()=>Ultima.bin.purge('root')),/recording deletion is still waiting/);} catch(e) {console.error({requests,attempts,markers:markers.size});throw e;}
  /* The Dropbox pass now runs on a device that is signed in to OneDrive too, so each marker is
     written once per bound provider; the OneDrive pass still has a single bound provider. */
  const boundProviders=target==='dbx'?2:1;
  assert.equal(markers.size,2,'the same two markers on each bound provider');
  assert.equal(attempts.length,2*boundProviders);
  await assert.rejects(second.evaluate(()=>Ultima.bin.restore('root')),/This group was marked for permanent deletion/);
  assert.equal(attempts.length,2*boundProviders,'independent restore does not overwrite the purge reservations');
  assert.equal(await second.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/child.json')).deleted),true);
  assert.ok(requests.some(x=>x[0]==='second'));assert.ok(!requests.some(x=>x[2]==='DELETE'));
  if(target==='od')assert.equal(sessions.size,2);
  console.log(`${target}: actual adapter used create-only reservation and verified read-back; independent restore was stopped; no write/delete escaped the synthetic marker fixture.`);
  await first.evaluate(async id=>{
    const U=Ultima;window.audioGuard=async()=>{};
    await U.store.addQueue({nid:'voice',data:'data:audio/webm;base64,AQID'});
    await U.data.keepImportedAudio([{nid:'voice',data:'data:audio/webm;base64,BAUG'}]);
    window.audioPlan=await reviewRealRecordingPurge('voice',[id],audioGuard);
  },target);
  // Keep coverage for both the new Dropbox-only hold and the original
  // exact-revision race, now under a verified OneDrive connection.
  const recordingProviders=target==='dbx'?['dbx','od']:[target];
  if(target==='dbx'){
    await assert.rejects(first.evaluate(()=>removeRealRecordingPurge(audioPlan,audioGuard)),/Verify the recording on OneDrive/);
    assert.equal(audioRev,'audio-r1');assert.deepEqual(audioAttempts,[]);
    assert.equal(await first.evaluate(async()=>(await Ultima.store.queueAll()).filter(x=>x.nid==='voice').length),1);
    await first.evaluate(async providers=>{
      const account={id:'synthetic-od-audio',email:'onedrive@example.test'};
      localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-od-audio-fixture',exp:Date.now()+3600000,account}));
      window.audioPlan=await reviewRealRecordingPurge('voice',providers,audioGuard);
    },recordingProviders);
  }
  race=true;
  await assert.rejects(first.evaluate(()=>removeRealRecordingPurge(audioPlan,audioGuard)),/conflict/);
  assert.equal(audioRev,'audio-r2');assert.deepEqual(audioAttempts,['audio-r1']);
  assert.equal(await first.evaluate(async()=>(await Ultima.store.queueAll()).filter(x=>x.nid==='voice').length),1);
  await assert.rejects(first.evaluate(()=>removeRealRecordingPurge(audioPlan,audioGuard)),/newer recording was kept/);
  assert.deepEqual(audioAttempts,['audio-r1']);
  // A different explicitly reviewed operation may remove the now-current copy.
  await first.evaluate(async providers=>{
    window.audioPlan=await reviewRealRecordingPurge('voice',providers,audioGuard);
    await removeRealRecordingPurge(audioPlan,audioGuard);
  },recordingProviders);
  assert.equal(audioRev,null);assert.deepEqual(audioAttempts,['audio-r1','audio-r2']);
  assert.equal(await first.evaluate(async()=>(await Ultima.store.queueAll()).filter(x=>x.nid==='voice').length),0);
  assert.equal(await first.evaluate(async()=>(await Ultima.data.importedAudio()).filter(x=>x.nid==='voice').length),1);
  console.log(`${target}: transport refused an audio version changed at commit, retained the waiting copy, then a fresh reviewed synthetic action removed only its exact revision. Separate backup copy kept.`);
  /* The audio phase used its own OneDrive token; the device is still signed in, so the fence keeps
     working for the race that follows. The absent OneDrive copy is the fixture's 404, not a signed-out
     session. */
  if(target==='dbx') await first.evaluate(()=>{
    localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-fixture-token',exp:Date.now()+3_600_000}));
    localStorage.setItem('ultima.od.account',JSON.stringify({id:'mock-id',email:'sample@example.test'}));
  });
  /* Both devices hold the page on the provider this pass serves, so the race is decided on one
     marker path regardless of how many providers are signed in. */
  for(const p of [first,second])await p.evaluate(async provider=>{
    await Ultima.tree.createFromDraft('race',{title:'Create-only battle fixture',deleted:true,dt:456,a:{dur:1}});
    await Ultima.store.mutateFile('/nodes/race.json',r=>{r.revs[provider]='base';return r;});
  },target);
  barrierOn=true;
  const [purgeResult,restoreResult]=await Promise.allSettled([
    first.evaluate(()=>Ultima.bin.purge('race')),
    second.evaluate(()=>Ultima.bin.restore('race'))
  ]);
  assert.equal(barrierDone,true);assert.equal(purgeResult.status,'rejected');
  const outcomes=attempts.filter(x=>x.path===waiting[0].path);assert.equal(outcomes.length,2);assert.deepEqual(outcomes.map(x=>x.action).sort(),['purge','restore']);
  if(restoreResult.status==='fulfilled')assert.match(purgeResult.reason.message,/Restore was requested/);
  else {assert.match(purgeResult.reason.message,/recording deletion is still waiting/);assert.match(restoreResult.reason.message,/This group was marked for permanent deletion/);}
  console.log(`${target}: two initially absent reads led to competing create requests; loser read the existing winning claim instead of overwriting it.`);
  await origin.close();await ind.close();
 }
}finally{await browser.close();}
