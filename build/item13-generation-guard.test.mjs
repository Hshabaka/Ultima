import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const sources=['generation-codec','onedrive','generation-transition'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const root='fixture-root',epoch='2'.repeat(32),record=n=>({operation:n.repeat(32),plan:n.repeat(64)});
async function fixture({loseAck=false,replaceAtRelease=false,takeTwo=false,replaceFailure='',releaseAckLost=false}={}) {
 let current=null,id=0, session=0, turn=0, account='fixture', control=null, lock=false, journal=null;
 const locks={request:async(_key,_opts,work)=>{if(lock)return work(null);lock=true;try{return await work({});}finally{lock=false;}}};
 const log=[], sessions=new Set();
 let releaseBoth;const both=new Promise(r=>{releaseBoth=r;});
 const U={fileSizePolicy:{oneDriveChunkBytes:4096},remoteTransport:{fail:(kind,msg)=>Object.assign(Error(msg),{kind}),sleep:async()=>{},retryAfter:()=>0},
   session:{add(x){this.r=x;},get(key){return this.r?.id===key?this.r:null;}},odAuth:{token:async()=> 'fixture',identity:()=>({id:account}),signedIn:()=>true}};
 const response=(x,status=200)=>new Response(JSON.stringify(x),{status});
 const metadata=(row)=>({id:row.id,eTag:row.rev,folder:null,file:{},parentReference:{id:root},name:row.path.slice(1),size:row.bytes.length});
 const fetch=async (url,opt)=>{
   const u=new URL(url), path=decodeURIComponent(u.pathname);
   if(u.origin==='https://graph.microsoft.com'){
     if(path.endsWith('/approot'))return response({id:root,folder:{}});
     if(path.endsWith('/createUploadSession')) {
       assert.equal(opt.method,'POST');assert.equal(JSON.parse(opt.body).item['@microsoft.graph.conflictBehavior'],'fail');
       if(current)return response({},409);
       const sid=String(++session),uploadUrl='https://upload.1drv.com/'+sid;
       sessions.add(sid);return response({uploadUrl});
     }
     if(path.includes('/me/drive/items/')){
       const target=path.split('/items/')[1];
       if(path.endsWith('/coordinator/content')&&opt.method==='PUT') {
         assert.ok(current);assert.ok(!('If-Match' in opt.headers));log.push('replace-wire');
         if(replaceFailure==='before')throw Error('request outcome is not known');
         control={...control,bytes:opt.body,rev:'coordinator-next'};
         if(replaceFailure==='after')throw Error('response lost');
         return response(metadata(control));
       }
       if(opt.method==='DELETE'){
         log.push({target,rev:opt.headers['If-Match']});
         if(replaceAtRelease&&current?.id===target)current={...current,id:'successor',rev:'newer'};
         if(!current||target!==current.id)return response({},404);
         if(opt.headers['If-Match']!==current.rev)return response({},412);
         current=null;if(releaseAckLost)throw Error('delete confirmation lost');return new Response(null,{status:204});
       }
       return current?.id===target?response(metadata(current)):response({},404);
     }
     if(control && path.includes(':'+control.path+':'))return path.endsWith('/content')?new Response(control.bytes):response(metadata(control));
     if(!current)return response({},404);
     assert.ok(path.includes(':'+current.path+':'));
     return path.endsWith('/content')?new Response(current.bytes):response(metadata(current));
   }
   assert.equal(u.origin,'https://upload.1drv.com');assert.equal(opt.credentials,'omit');assert.equal(opt.headers.Authorization,undefined);
   assert.ok(sessions.delete(path.slice(1)));
   if(takeTwo) {if(++turn===2)releaseBoth();await both;}
   if(current)return response({},409);
   const next=++id;
   current={path:exactPath,bytes:opt.body,id:'item'+next,rev:'e'+next};
   // Model atomic final conflict resolution, not conflict at session creation alone.
   if(takeTwo&&id>1)assert.fail('both contenders reached publication');
   if(loseAck)throw Error('transport lost response after publication');
   return response(metadata(current),201);
 };
 for(const code of sources)runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch,navigator:{locks}});
 const guardPath=async()=>U.generationCodec.address(epoch,'control','dispatch-guard');
 // Resolve the exact path before either contender is allowed to stage.
 const exactPath=await guardPath();
 async function bound(stage) {log.push(stage);return true;}
 return {log,exactPath,acquire:n=>U.od.createGenerationGuard('fixture',root,epoch,record(n),bound),
  inspect:()=>U.od.inspectGenerationGuard('fixture',root,epoch,bound),release:expected=>U.od.releaseGenerationGuard('fixture',root,epoch,expected,bound),setAccount:v=>{account=v;},
  transition:async()=>{
    const pinned={epoch,account,root,coordinator:'coordinator'}, encode=new TextEncoder(), path=await U.generationCodec.address(epoch,'control','writer-coordinator');
    control={path,id:'coordinator',rev:'base',bytes:(await U.generationCodec.pack(epoch,'control','writer-coordinator',encode.encode('{"seq":0}'))).bytes};
    const store={workspaceCurrent:()=>true,getMeta:async()=>structuredClone(journal),changeGenerationDispatch:async(_key,before,after,check)=>{
      assert.ok(check());assert.equal(JSON.stringify(before),JSON.stringify(journal));journal=structuredClone(after);return after;}};
    const t=await U.generationTransition.open(pinned,{store,names:{store:'fixture'}}),op=t.operation();
    return {replace:()=>t.transition(pinned,path,'base',encode.encode(JSON.stringify({seq:1,operation:op})),op,bound),
      recover:()=>t.recover(pinned,path,bound),journal:()=>journal};
  }};
}
test('two valid upload sessions arbitrate on the exact create slot at final publication',async()=>{
 const f=await fixture({takeTwo:true});
 const rs=await Promise.allSettled([f.acquire('a'),f.acquire('b')]);
 const wins=rs.filter(x=>x.status==='fulfilled'),losses=rs.filter(x=>x.status==='rejected');
 assert.equal(wins.length,1);assert.equal(losses.length,1);assert.equal(losses[0].reason.kind,'guard-occupied');
 const proof=wins[0].value;assert.equal(proof.path,f.exactPath);assert.equal((await f.inspect()).id,proof.id);
 assert.equal((await f.release(proof)).released,true);assert.equal(await f.inspect(),null);
});
test('network loss after publication never permits automatic takeover',async()=>{
 const f=await fixture({loseAck:true});
 await assert.rejects(f.acquire('a'),{kind:'network'});const actual=await f.inspect();assert.equal(actual.body.operation,'a'.repeat(32));
 await assert.rejects(f.acquire('b'),{kind:'guard-occupied'});assert.equal((await f.inspect()).id,actual.id);
 f.setAccount('different');await assert.rejects(f.release(actual),{kind:'device-hold'});
 assert.ok(f.log.every(x=>typeof x==='string'));
});
test('the release request binds the immutable ID and the exact eTag, never deleting a replacement',async()=>{
 const f=await fixture({replaceAtRelease:true}), proof=await f.acquire('a');
 await assert.rejects(f.release(proof),{kind:'notfound'});
 assert.deepEqual(f.log.find(x=>typeof x==='object'),{target:proof.id,rev:proof.rev});
 assert.equal((await f.inspect()).id,'successor');
});
test('local restart confirms a replacement with exact operation bytes, never sending it twice',async()=>{
 const f=await fixture({replaceFailure:'after'}), t=await f.transition();
 await assert.rejects(t.replace(),/response lost/);assert.equal(t.journal().phase,'replacement-requested');assert.ok(await f.inspect());
 assert.equal(await t.recover(),true);assert.equal(t.journal(),null);assert.equal(await f.inspect(),null);
 assert.equal(f.log.filter(x=>x==='replace-wire').length,1);
});
test('an unconfirmed replacement retains the guard and durable intent instead of retrying or clearing',async()=>{
 const f=await fixture({replaceFailure:'before'}), t=await f.transition();
 await assert.rejects(t.replace(),/outcome is not known/);assert.equal(t.journal().phase,'replacement-requested');
 await assert.rejects(t.recover(),/still unconfirmed/);assert.ok(await f.inspect());
 assert.equal(f.log.filter(x=>x==='replace-wire').length,1);
});
test('lost guard release closes only after exact immutable ID absence and leaves a successor intact',async()=>{
 const f=await fixture({releaseAckLost:true}), t=await f.transition();
 await assert.rejects(t.replace(),{kind:'network'});assert.equal(t.journal().phase,'replacement-confirmed');assert.equal(await f.inspect(),null);
 const next=await f.acquire('b');assert.equal(await t.recover(),true);assert.equal(t.journal(),null);
 assert.equal((await f.inspect()).id,next.id);assert.equal(f.log.filter(x=>x==='replace-wire').length,1);
});
