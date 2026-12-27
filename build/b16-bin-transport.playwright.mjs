/* Browser exercises the actual Dropbox/OneDrive adapters. All provider requests are intercepted. */
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE);
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const valid=/^\/ultima-trash-[0-9a-f]{64}\.marker$/;
try{
 for(const target of ['dbx','od']){
  const markers=new Map(),attempts=[],requests=[],sessions=new Map();let seq=0;
  let audioRev='audio-r1',race=false,leaveBytes=true,authoritativeAudioReads=0,checkedBeforeDelete=0;const audioPath='/records/voice.webm',audioAttempts=[];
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

  const removeAudio=(expected,reply)=>{audioAttempts.push(expected);if(race){race=false;audioRev='audio-r2';}if(expected!==audioRev)return reply({error_summary:'path/conflict'},409);if(!leaveBytes)audioRev=null;return reply({});};
  async function open(label){
   const ctx=await browser.newContext({serviceWorkers:'block'});
   await installPostEnrollmentFixture(ctx);
   await installLegacyGenerationStub(ctx);
   await ctx.addInitScript(id=>{
     localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
     localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic-fixture-token',exp:Date.now()+3_600_000}));
     localStorage.setItem('ultima.'+id+'.account',JSON.stringify({id:'mock-id',email:'sample@example.test'}));
     if(id==='dbx'){
       const account={id:'synthetic-od-audio',email:'onedrive@example.test'};
       localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-od-audio-fixture',exp:Date.now()+3600000,account}));
     }
   },target);
   await ctx.route('**/*', async route=>{
    const r=route.request(),u=new URL(r.url()),method=r.method();
    if(u.origin===base.origin&&method==='GET')return route.continue();
    const json=(obj,status=200)=>route.fulfill({status,json:obj,headers:{'Access-Control-Allow-Origin':'*'}});
    const stage=(path,text,provider=target)=>{
      assert.match(path,valid);const payload=JSON.parse(text);assert.ok(['purge','restore'].includes(payload.action));assert.deepEqual(Object.keys(payload),['v','action','owner']);
      attempts.push({path,label,action:payload.action});
      const marker=provider+path;
      if(markers.has(marker))return json({error_summary:'path/conflict'},409);
      markers.set(marker,text);return json({rev:'r1',eTag:'r1'});
    };
    requests.push([label,u.hostname,method,u.pathname]);
    if(target==='dbx'&&u.hostname==='api.dropboxapi.com'&&u.pathname==='/2/users/get_current_account'){
      assert.equal(r.headers().authorization,'Bearer synthetic-fixture-token');
      return json({account_id:'mock-id',email:'sample@example.test',name:{display_name:'Synthetic Dropbox'}});
    }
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
      return markers.has('dbx'+path)?json({'.tag':'file',rev:'r1'}):sharedAbsent(path,()=>json({error_summary:'path/not_found'},409));
    }
    if(target==='dbx'&&u.hostname==='content.dropboxapi.com'){
      assert.equal(r.headers().authorization,'Bearer synthetic-fixture-token');
      const arg=JSON.parse(r.headers()['dropbox-api-arg']);assert.match(arg.path,valid);
      if(u.pathname==='/2/files/upload'){
        assert.deepEqual(arg,{path:arg.path,mode:{'.tag':'add'},autorename:false,mute:true});
        return stage(arg.path,r.postData());
      }
      if(u.pathname==='/2/files/download')return markers.has('dbx'+arg.path)?route.fulfill({status:200,body:markers.get('dbx'+arg.path),headers:{'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Dropbox-API-Result','Dropbox-API-Result':'{"rev":"r1"}'}}):json({error_summary:'path/not_found'},409);
    }
    if(u.hostname==='graph.microsoft.com'){
      assert.equal(r.headers().authorization,target==='dbx'?'Bearer synthetic-od-audio-fixture':'Bearer synthetic-fixture-token');
      const m=/\/special\/approot:\/([^:]+):(?:\/(content|createUploadSession))?$/.exec(u.pathname);
      if(m){
        const path='/'+decodeURIComponent(m[1]).replace('~','/');
        if(path===audioPath){
          if(target==='dbx'){
            assert.equal(method,'GET','a reviewed-absent OneDrive recording is never deleted');
            authoritativeAudioReads++;
            return json({error:{code:'itemNotFound'}},404);
          }
          if(method==='DELETE')return removeAudio(r.headers()['if-match'],json);
          if(method==='GET')return audioRev?json({eTag:audioRev}):json({error:{code:'itemNotFound'}},404);
        }
        assert.match(path,valid);
        if(method==='POST'&&m[2]==='createUploadSession'){
          assert.deepEqual(r.postDataJSON(),{item:{'@microsoft.graph.conflictBehavior':'fail'}});assert.equal(r.headers()['if-match'],undefined);
          const key=String(++seq);sessions.set(key,path);return json({uploadUrl:'https://upload.1drv.com/marker-fixture/'+key});
        }
        if(method==='GET')return markers.has('od'+path)?(m[2]==='content'?route.fulfill({status:200,body:markers.get('od'+path)}):json({eTag:'r1'})):sharedAbsent(path,()=>json({error:{code:'itemNotFound'}},404));
      }
    }
    if(u.hostname==='upload.1drv.com'&&method==='PUT'){
      assert.equal(r.headers().authorization,undefined);
      assert.match(r.headers()['content-range'],/^bytes 0-\d+\/\d+$/);
      return stage(sessions.get(u.pathname.split('/').at(-1)),r.postData(),'od');
    }
    return route.abort();
   });
   const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
   assert.equal(await p.evaluate(()=>typeof Ultima.audio.remove),'undefined','the unused legacy no-readback deletion helper must not be callable');
   await p.evaluate(async id=>{
    const U=Ultima;await U.store.setMeta('account.'+id,{id:'mock-id',email:'sample@example.test'});
    if(id==='dbx')await U.store.setMeta('account.od',{id:'synthetic-od-audio',email:'onedrive@example.test'});
    await U.tree.createFromDraft('voice',{title:'Disposable B16 audio page',deleted:true,dt:123,a:{dur:1}});
    await U.store.mutateFile('/nodes/voice.json',r=>{r.revs[id]='base';r.sv[id]=r.v;if(id==='dbx'){r.revs.od='base-od';r.sv.od=r.v;}return r;});
    U.audio.flush=()=>Promise.resolve();U.runSync=()=>Promise.resolve();
    await U.store.addQueue({nid:'voice',data:'data:audio/webm;base64,AQID'});
   },target);
   return [ctx,p];
  }
  const [ctx,first]=await open('origin');first.setDefaultTimeout(8500);
  await first.locator('#signin').click();await first.getByRole('button',{name:'Settings',exact:true}).click();await first.getByRole('button',{name:'Delete',exact:true}).click();
  const row=first.locator('.brow').filter({hasText:'Disposable B16 audio page'});
  const del=row.getByRole('button',{name:'Delete forever',exact:true});await del.click();await del.click();
  await first.getByText('The recording deletion is not confirmed.',{exact:true}).waitFor();
  await row.getByText('Permanent deletion pending. Restore is unavailable.',{exact:true}).waitFor();
  const queue=()=>first.evaluate(async()=>(await Ultima.store.queueAll()).filter(q=>q.nid==='voice').length);
  assert.equal(await queue(),1);assert.equal(audioRev,'audio-r1');assert.deepEqual(audioAttempts,['audio-r1']);
  assert.equal(await first.getByText('Permanent deletion confirmed.',{exact:true}).count(),0);
  if(process.env.SHOTS)await first.screenshot({path:process.env.SHOTS+'/b16-'+target+'-unconfirmed.png'});
  leaveBytes=false;await row.getByRole('button',{name:'Retry deletion',exact:true}).click();
  await first.waitForFunction(async()=>!(await Ultima.data.read('/nodes/voice.json')),null,{timeout:9000});
  await first.getByText('Some components are still waiting for cloud confirmation.',{exact:true}).waitFor();
  assert.equal(await row.getByRole('button',{name:'Retry deletion',exact:true}).isVisible(),true);
  assert.equal(await queue(),0);assert.equal(audioRev,null);assert.deepEqual(audioAttempts,['audio-r1','audio-r1']);
  console.log(target+': Bin showed the exact recording error and kept the queue after a silent provider acknowledgment. On retry, the queue cleared after verified audio absence, and the overall job correctly stayed pending because node sync was disabled.');
  await ctx.close();
 }
}finally{await browser.close();}
