import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {createHash,webcrypto} from 'node:crypto';import {runInNewContext} from 'node:vm';
const scripts=['generation-codec','onedrive','generation-authority'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const account='fixture-user', root='fixture-folder', epoch='b'.repeat(32), zero='0'.repeat(32), title='authoritative-generation';
const fixed=JSON.stringify({v:2,account,root,epoch,commit:'c'.repeat(64)});
function fixture({otherRoot=false,foreignItem=false,changedRev=false,changedId=false,missing=false,changedAccount=false,oversized=false}={}) {
  const paths=[], identity={id:account};let packed, revisions=0, ids=0;
  const U={fileSizePolicy:{},remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind}),sleep:async()=>{},retryAfter:()=>0},
    odAuth:{signedIn:()=>true,token:async()=> 'fixture',identity:()=>identity},session:{add(r){ this.r=r; },get(id){ return this.r?.id===id?this.r:null; }}};
  const fetch=async address=>{
    const u=new URL(address);assert.equal(u.origin,'https://graph.microsoft.com');paths.push(u.pathname);
    if(u.pathname.endsWith('/approot'))return new Response(JSON.stringify({id:root,folder:{}}));
    assert.ok(packed);assert.ok(decodeURIComponent(u.pathname).includes(':'+packed.path+':'));
    if(u.pathname.endsWith('/content')){
      if(changedAccount)identity.id='other';
      return new Response(packed.bytes);
    }
    if(missing)return new Response('',{status:404});
    return new Response(JSON.stringify({name:foreignItem?'foreign':packed.path.slice(1),file:{},id:changedId?'changed-'+(++ids):'pointer-id',size:oversized?65537:packed.bytes.length,
      parentReference:{id:otherRoot?'other':root},eTag:changedRev?'changed-'+(++revisions):'tested-revision'}));
  };
  const ctx={window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch};
  for(const text of scripts)runInNewContext(text,ctx);
  return {U,paths,put:x=>{packed=x;}};
}
test('browser-compatible codec matches canonical wire bytes, locks scope and preserves raw empty/binary data',async()=>{
  const {U}=fixture();const C=U.generationCodec,path='/records/example.webm';
  for(const raw of [Uint8Array.of(0,53,255),new Uint8Array()]){
    const o=await C.pack(epoch,'payload',path,raw);
    const sha=s=>createHash('sha256').update(s).digest('hex');
    const name='/ultima-g2-'+epoch+'-'+sha(JSON.stringify(['payload',path]))+'.u2data';
    assert.equal(o.path,name);
    const parsed=await C.unpack(epoch,name,o.bytes);assert.deepEqual(parsed.bytes,raw);assert.equal(parsed.digest,sha(raw));
    await assert.rejects(C.unpack('d'.repeat(32),name,o.bytes),/could not/);
  }
  const names=await C.workspaceNames({epoch,account,root,pointerRevision:'first'});
  assert.deepEqual(await C.workspaceNames({epoch,account,root,pointerRevision:'second'}),names);
  assert.notEqual((await C.workspaceNames({epoch,account,root:'different',pointerRevision:'first'})).store,names.store);
  await assert.rejects(C.workspaceNames({epoch,account,root}),/could not/);
});
test('actual app authority is a byte-exact OneDrive-only read; missing does not grant a new write mode',async()=>{
  for(const missing of [false,true]){
    const {U,put,paths}=fixture({missing});
    put(await U.generationCodec.pack(zero,'control',title,new TextEncoder().encode(fixed)));
    const found=await U.generationAuthority.inspect();
    assert.equal(found.state,missing?'not-established':'generation');
    if(!missing){assert.equal(found.id,'pointer-id');assert.equal(found.record.account,account);assert.equal(found.revision,'tested-revision');assert.equal(found.record.epoch,epoch);}
    assert.equal(paths.some(p=>p.endsWith('/content')),!missing);
  }
});
test('wrong account, parent, name, revision, oversize or noncanonical pointer bytes fail closed',async()=>{
  for(const opt of [{otherRoot:true},{foreignItem:true},{changedRev:true},{changedId:true},{changedAccount:true},{oversized:true},{body:fixed+' '}]){
    const {U,put}=fixture(opt);put(await U.generationCodec.pack(zero,'control',title,new TextEncoder().encode(opt.body||fixed)));
    await assert.rejects(U.generationAuthority.inspect());
  }
});
function stageFixture({lost=false,changeRoot=false,badRange=false,bound=true,crossed=false}={}) {
  const calls=[], owner={id:account};let rootReads=0, record=null, incoming=[], physical='';
  const stage='https://fixture.1drv.com/stage';
  const U={fileSizePolicy:{oneDriveChunkBytes:327680},remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind}),sleep:async()=>{},retryAfter:()=>0},
    odAuth:{signedIn:()=>true,token:async()=> 'fixture-token',identity:()=>owner},session:{add(r){this.r=r;},get(){return this.r;}}};
  const a=(data,status=200)=>new Response(JSON.stringify(data),{status});
  const fetch=async (address,opts)=>{
    const u=new URL(address);
    if(address===stage){
      assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
      calls.push('signed');incoming.push(Buffer.from(opts.body));const bytes=Buffer.concat(incoming);
      const want=Number(opts.headers['Content-Range'].split('/')[1]);
      if(bytes.length<want)return a({nextExpectedRanges:[(badRange?0:bytes.length)+'-']},202);
      record={bytes,rev:'staged'};
      if(lost && calls.filter(c=>c==='session').length===1)throw Error('lost response');
      return a({id:crossed?'crossed':'typed-item',name:physical.slice(1),file:{},eTag:record.rev,parentReference:{id:root}},201);
    }
    assert.equal(u.origin,'https://graph.microsoft.com');
    if(u.pathname.endsWith('/approot'))return a({id:changeRoot&&++rootReads===4?'other':root,folder:{}});
    const match=decodeURIComponent(u.pathname).match(/approot:([^:]+):(?:\/(.*))?$/);assert.ok(match);physical=match[1];
    if(match[2]==='createUploadSession'){
      calls.push('session');assert.equal(JSON.parse(opts.body).item['@microsoft.graph.conflictBehavior'],'fail');assert.equal(record,null);
      return a({uploadUrl:stage});
    }
    if(match[2]==='content'){assert.ok(record);return new Response(record.bytes);}
    return record?a({id:'typed-item',name:physical.slice(1),file:{},size:record.bytes.length,parentReference:{id:root},eTag:record.rev}):a({},404);
  };
  const ctx={window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch};
  for(const text of scripts)runInNewContext(text,ctx);
  return {U,calls,check:async()=>bound};
}
test('actual OneDrive generation staging conditionally creates only typed staged bytes, then verifies exactly and reuses safely after a lost response',async()=>{
  const f=stageFixture({lost:true}), raw=Uint8Array.of(0,42,255), logical='/records/sample.webm';
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'payload',logical,raw,f.check),/No connection/);
  const saved=await f.U.od.putGenerationStage(root,epoch,'payload',logical,raw,f.check);
  assert.equal(saved.rev,'staged');assert.deepEqual(Array.from((await f.U.generationCodec.unpack(epoch,saved.path,saved.bytes)).bytes),Array.from(raw));
  assert.deepEqual(f.calls,['session','signed']);
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'payload',logical,Uint8Array.of(0,43,255),f.check),/occupied/);
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'control','authority',raw,f.check),/not verified/);
});
test('the OneDrive create-only frontier wire confirms the exact immutable item and never replaces an occupied path',async()=>{
  const key='frontier-directory-'+epoch, bytes=new TextEncoder().encode('exact fixture');
  const f=stageFixture({lost:true});
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'proof',key,bytes,f.check),/No connection/);
  const saved=await f.U.od.putGenerationStage(root,epoch,'proof',key,bytes,f.check);
  assert.equal(saved.id,'typed-item');
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'proof',key,Uint8Array.of(255),f.check));
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'proof','unrelated',bytes,f.check),/not verified/);
  assert.deepEqual(f.calls,['session','signed']);
  const changed=stageFixture({crossed:true});
  await assert.rejects(changed.U.od.putGenerationStage(root,epoch,'proof',key,bytes,changed.check),/exact staged generation bytes/);
});
test('staging holds before extra requests on an unapproved plan or changed intermediate next range',async()=>{
  let f=stageFixture({bound:false});
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'archive','/notes/example.json',Uint8Array.of(1),f.check),/permission changed/);
  assert.deepEqual(f.calls,[]);
  f=stageFixture({badRange:true});
  await assert.rejects(f.U.od.putGenerationStage(root,epoch,'payload','/records/example.webm',new Uint8Array(330000),f.check),/next generation upload range/);
  assert.deepEqual(f.calls,['session','signed']);
});
test('actual legacy OneDrive scope reads every page, includes raw notes and audio, and does not move protected markers',async()=>{
  const files=[{id:'item1',name:'nodes~seeded.json',eTag:'rev1',size:2,file:{},parentReference:{id:root}},
    {id:'item2',name:'records~clip.webm',eTag:'rev2',size:1,file:{},parentReference:{id:root}},
    {id:'legacy-only',name:'ultima-trash-'+('a'.repeat(64))+'.marker',eTag:'marker-rev',size:1,file:{},parentReference:{id:root}}];
  let seen=[],foreign=false,revisionChanged=false;
  const U={fileSizePolicy:{},remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind}),sleep:async()=>{},retryAfter:()=>0},
    odAuth:{signedIn:()=>true,token:async()=> 'fixture-token',identity:()=>({id:account})},session:{add(r){this.r=r;}}};
  const reply=x=>new Response(JSON.stringify(x));
  const fetch=async (url,opts)=>{
    const u=new URL(url);assert.equal(u.origin,'https://graph.microsoft.com');assert.equal(opts.method,undefined);seen.push(u.pathname);
    if(u.pathname.endsWith('/approot'))return reply({id:root,folder:{}});
    if(u.pathname.endsWith('/children'))return reply(u.searchParams.has('next')?{value:files.slice(1)}:{value:files.slice(0,1),
      '@odata.nextLink':(foreign?'https://example.invalid':u.origin)+u.pathname+'?next=1'});
    const item=files.find(f=>u.pathname.includes('/items/'+f.id));assert.ok(item);
    if(u.pathname.endsWith('/content')){if(revisionChanged)item.eTag='newer';return new Response(Uint8Array.of(255).slice(0,item.size));}
    return reply(item);
  };
  for(const text of scripts)runInNewContext(text,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch});
  const list=await U.od.legacySeedInventory(account,root);
  assert.deepEqual(Array.from(list.files,r=>r.path),['/nodes/seeded.json','/records/clip.webm']);
  assert.equal(list.retained[0].id,'legacy-only');
  const sample=await U.od.legacySeedRead(account,root,list.files[1]);assert.deepEqual(Array.from(sample.bytes),[255]);
  revisionChanged=true;await assert.rejects(U.od.legacySeedRead(account,root,list.files[1]),/reviewed legacy OneDrive file changed/);
  foreign=true;seen=[];await assert.rejects(U.od.legacySeedInventory(account,root),/Unexpected OneDrive API host/);
  assert.ok(seen.some(p=>p.endsWith('/children')));
});

function seedFixture() {
  const codes=[scripts[0],...['generation-directory','generation-seed'].map(name=>readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8'))], log=[];
  let bytes=Uint8Array.of(0,42,255), identity=account, stageAllowed=true;
  const row={id:'fixture',name:'records~clip.webm',path:'/records/clip.webm',rev:'verified',size:3};
  const od={id:'od',auth:{signedIn:()=>true,identity:()=>({id:identity})},api:{reviewRoot:async()=>root,
    legacySeedInventory:async()=>({root,files:[row]}),legacySeedRead:async()=>({...row,root,bytes}),
    putGenerationStage:async (scope,epoch,type,path,input,check)=>{
      assert.equal(scope,root);if(type!=='index')assert.deepEqual(input,bytes);assert.equal(await check({stage:'OD-stage'}),true);log.push(['od',type]);
      return {path:await U.generationCodec.address(epoch,type,path),rev:type+'-received'};
    }}};
  const dbx={id:'dbx',auth:{signedIn:()=>true,identity:()=>({id:'fixture-backup'})},api:{
    putGenerationBackup:async (scope,epoch,type,path,input,check)=>{
      assert.equal(scope,'fixture-backup');if(type!=='index')assert.deepEqual(input,bytes);assert.equal(await check({stage:'DB-stage'}),true);log.push(['dbx',type]);
      return {path:await U.generationCodec.address(epoch,type,path),rev:'backup-received'};
    }}};
  const U={session:{get:id=>id==='od'?od:dbx}};
  for(const text of codes)runInNewContext(text,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL});
  return {U,log,allowed:async()=>stageAllowed,block:()=>{stageAllowed=false;},drift:()=>{bytes=Uint8Array.of(0,43,255);},switchAccount:()=>{identity='other';}};
}
test('app point-in-time review is read-only; explicit approval stages exact OD archive and live data and DB backup without activation',async()=>{
  const f=seedFixture(), review=await f.U.generationSeed.review();assert.deepEqual(f.log,[]);
  const stage=await f.U.generationSeed.stage(review,f.allowed);
  assert.deepEqual(f.log.slice(0,3),[['od','archive'],['od','payload'],['dbx','payload']]);
  assert.equal(f.log.filter(v=>v[1]==='index').length,6);
  assert.notEqual(stage.baselineDigest,stage.liveDigest);
  assert.equal(stage.authorityChanged,false);assert.equal(stage.includesAllConcurrentChanges,false);assert.equal(stage.sourceCommit,review.commit);
  assert.equal(stage.copies[0].digest,review.rows[0].digest);
});
test('app seed refuses stale source bytes, account/scope or absent approval before any staged copy',async()=>{
  for(const apply of [f=>f.drift(),f=>f.switchAccount(),f=>f.block()]){
    const f=seedFixture(), review=await f.U.generationSeed.review();apply(f);
    await assert.rejects(f.U.generationSeed.stage(review,f.allowed));assert.deepEqual(f.log,[]);
  }
});
