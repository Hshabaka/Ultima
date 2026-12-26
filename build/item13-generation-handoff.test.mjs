import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {webcrypto} from 'node:crypto';import {runInNewContext} from 'node:vm';
const scripts=['generation-codec','generation-directory','generation-seed','generation-legacy-review','generation-cloud','generation-frontier','generation-catalog-stage','generation-coordinator','generation-dispatch'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const account='fixture-owner', root='fixture-root', bk='fixture-backup', path='/nodes/fixture.json';
function main(options={}){
  const stores={od:new Map(),dbx:new Map()}, sends=[];
  let card=null,legacy=options.legacy||Uint8Array.of(1,17,255), revision='reviewed', oldPresent=true;
  const record=()=>({id:'legacy-note-id',name:'nodes~fixture.json',path,rev:revision,size:legacy.length});
  const current=()=>({state:card?'generation':'not-established',account,root,record:card,revision:'installed'});
  const sourceRead=async(a,r,entry)=>{
    assert.equal(a,account);assert.equal(r,root);
    if(entry.rev!==revision||!oldPresent)throw Error('Source changed');
    return {...record(),root,bytes:Uint8Array.from(legacy)};
  };
  const U={
    session:{get:id=>id==='od'?od:dbx},generationAuthority:{inspect:async()=>current()}
  };
  const write=async (provider,scope,epoch,type,key,bytes,check)=>{
    assert.equal(scope,provider==='od'?root:bk);assert.equal(await check({stage:'stage',type}),true);
    const packed=await U.generationCodec.pack(epoch,type,key,bytes);
    const row={id:provider+'-item-'+sends.length,root:scope,rev:provider+'-rev-'+sends.length,path:packed.path,bytes:packed.bytes};
    stores[provider].set(row.path,row);sends.push([provider,type,key]);return row;
  };
  const od={id:'od',auth:{signedIn:()=>true,identity:()=>({id:account})},api:{reviewRoot:async()=>root,
    legacySeedInventory:async()=>({root,files:oldPresent?[record()]:[]}),legacySeedRead:sourceRead,
    stageGenerationCoordinator:async(_a,_r,epoch,liveDigest,frontier,check)=>{
      const body={v:1,scope:[account,root,epoch],seq:0,active:[],tickets:[],retirement:null,liveDigest,frontier};
      const row=await write('od',root,epoch,'control','writer-coordinator',new TextEncoder().encode(JSON.stringify(body)),()=>check('fixture'));
      row.id='control-id';return row;
    },
    putGenerationStage:(...args)=>write('od',...args),readGenerationObject:async(r,p)=>{assert.equal(r,root);return stores.od.get(p)||null;}}};
  const dbx={id:'dbx',auth:{signedIn:()=>true,identity:()=>({id:bk})},api:{
    putGenerationBackup:(...args)=>write('dbx',...args),readGenerationBackup:async(r,p)=>{assert.equal(r,bk);return stores.dbx.get(p)||null;}}};
  for(const text of scripts)runInNewContext(text,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL});
  return {U,sends,stores,install:r=>{card=r;},drift:()=>{legacy=Uint8Array.of(0,53,24);revision='late-revision';},lose:()=>{oldPresent=false;}};
}
test('actual app handoff preflight verifies archive/live/backup directories and exact bytes without activating anything',async()=>{
  const f=main(), approve=async()=>true, review=await f.U.generationSeed.review(), staged=await f.U.generationSeed.stage(review,approve);
  const initial=f.sends.length;f.drift();
  const pointer=await f.U.generationSeed.prepareActivation(review,staged,approve);
  assert.equal(f.sends.length,initial);assert.equal(pointer.cutover.mode,'point-in-time');assert.equal(pointer.cutover.includesAllConcurrentChanges,false);
  assert.notEqual(pointer.cutover.baselineDigest,pointer.cutover.liveDigest);
  assert.equal((await f.U.generationAuthority.inspect()).state,'not-established');
});
test('late legacy versions and the exact preserved baseline remain explicitly readable, never imported; a later source race holds',async()=>{
  const f=main(), approve=async()=>true, review=await f.U.generationSeed.review(), staged=await f.U.generationSeed.stage(review,approve);
  const pointer=await f.U.generationSeed.prepareActivation(review,staged,approve);f.install(pointer);f.drift();
  const before=f.sends.length, cmp=await f.U.generationLegacyReview.review();
  assert.equal(cmp.uploads,false);assert.equal(cmp.changes[0].kind,'legacy-edited');assert.equal(cmp.changes[0].decision,'review-only');
  assert.deepEqual(Array.from(await f.U.generationLegacyReview.readSelected(cmp,path,'legacy')),[0,53,24]);
  assert.deepEqual(Array.from(await f.U.generationLegacyReview.readSelected(cmp,path,'baseline')),[1,17,255]);
  f.lose();await assert.rejects(f.U.generationLegacyReview.readSelected(cmp,path,'legacy'),/Source changed/);
  assert.equal(f.sends.length,before);
});
test('changed staged bytes or an unexpected directory revision hold publication preflight',async()=>{
  const f=main(), approve=async()=>true, review=await f.U.generationSeed.review(), staged=await f.U.generationSeed.stage(review,approve);
  const row=f.stores.od.get(staged.copies[0].archive);row.bytes[row.bytes.length-1]^=255;
  await assert.rejects(f.U.generationSeed.prepareActivation(review,staged,approve));
  assert.equal((await f.U.generationAuthority.inspect()).state,'not-established');
});
test('bootstrap stages an empty active set and pins the coordinator id but cannot activate or upload notes',async()=>{
  const text=JSON.stringify({title:'fixture'}), f=main({legacy:new TextEncoder().encode(text)}), approve=async()=>true;
  const review=await f.U.generationSeed.review(), staged=await f.U.generationSeed.stage(review,approve);
  const boot=await f.U.generationSeed.stageCoordinator(review,staged,approve);
  assert.equal(boot.authorityChanged,false);assert.equal(boot.proposal.coordinator,boot.coordinator.id);
  assert.equal((await f.U.generationAuthority.inspect()).state,'not-established');
  f.install(boot.proposal);
  const ready=await f.U.generationCloud.review(), writes=f.sends.length;
  assert.equal(ready.uploads,false);
  let local;
  f.U.openGenerationWorkspace=async s=>({names:{store:'fixture'},store:{installGenerationCloudFirst:async(marker,rows,check)=>{
    assert.equal(s.epoch,boot.proposal.epoch);assert.equal(check(),true);local={marker,rows};}}});
  const installed=await f.U.generationCloud.install(ready,approve);
  assert.equal(installed.uploads,false);assert.equal(local.rows[0].content,text);
  assert.equal(f.sends.length,writes);
  const control=[...f.stores.od.values()].find(x=>x.id===boot.coordinator.id);control.id='replaced';
  await assert.rejects(f.U.generationCloud.install(ready,approve),/workspace is not ready/);
  assert.equal(f.sends.length,writes);
});
test('invalid note bytes retain the existing workspace instead of creating a partial landing',async()=>{
  const f=main(), approve=async()=>true, review=await f.U.generationSeed.review(), staged=await f.U.generationSeed.stage(review,approve);
  const boot=await f.U.generationSeed.stageCoordinator(review,staged,approve);f.install(boot.proposal);
  await assert.rejects(f.U.generationCloud.review());
});
test('a versioned landing uses only the current pinned catalog while old seed bytes stay reachable',async()=>{
  const text=JSON.stringify({title:'initial'}), newer=JSON.stringify({title:'current'}), enc=new TextEncoder();
  const f=main({legacy:enc.encode(text)}), U=f.U, approve=async()=>true, review=await U.generationSeed.review(), staged=await U.generationSeed.stage(review,approve);
  const b=await U.generationSeed.stageCoordinator(review,staged,approve);f.install(b.proposal);
  const first=await U.generationCloud.review(), epoch=b.proposal.epoch, version='f'.repeat(32);
  const scope={root,account,epoch,backup:bk}, edits=[{path,raw:enc.encode(newer),prior:first.inventory[0][1]}];
  const counts=f.sends.length;
  await assert.rejects(U.generationCatalogStage.stage(scope,{digest:staged.liveDigest},version,edits,approve),/permanent generation deletion record/);
  assert.equal(f.sends.length,counts);
  const frontier=b.frontier;
  const change=await U.generationCatalogStage.stage(scope,{digest:staged.liveDigest,frontier},version,edits,approve);
  assert.equal(change.authorityChanged,false);assert.deepEqual((await U.generationCloud.review()).inventory,first.inventory);
  assert.ok(f.sends.some(x=>x[0]==='dbx'&&x[1]==='versioned-payload'));
  const control=[...f.stores.od.values()].find(x=>x.id===b.coordinator.id);
  const wire=await U.generationCodec.pack(epoch,'control','writer-coordinator',enc.encode(JSON.stringify({v:1,scope:[account,root,epoch],seq:1,operation:version,
    active:[],tickets:[],retirement:null,liveDigest:change.directory,liveVersion:version,frontier})));
  Object.assign(control,{bytes:wire.bytes,rev:'next-coordinator-rev'});
  const ready=await U.generationCloud.review();
  assert.equal(ready.coordinator.version,version);
  let installed;
  U.openGenerationWorkspace=async()=>({store:{installGenerationCloudFirst:async(_m,rows)=>{installed=rows;}}});
  await assert.rejects(U.generationCloud.install(first,approve),/changed/);await U.generationCloud.install(ready,approve);
  assert.equal(installed[0].content,newer);
  const baseline=f.stores.od.get(staged.copies[0].target);
  assert.equal(new TextDecoder().decode((await U.generationCodec.unpack(epoch,baseline.path,baseline.bytes)).bytes),text);
});


async function liveCatalog({loseSelection=false,loseStage=false}={}) {
  const enc=new TextEncoder(), initial='{"title":"initial"}', approve=async()=>true;
  const f=main({legacy:enc.encode(initial)}), U=f.U, review=await U.generationSeed.review(), staged=await U.generationSeed.stage(review,approve);
  const boot=await U.generationSeed.stageCoordinator(review,staged,approve), scope=boot.proposal;
  f.install(scope);
  const current=[...f.stores.od.values()].find(r=>r.id===boot.coordinator.id), device='1'.repeat(32);
  let serial=0, local=null;
  const transition=async(_s,p,revision,bytes,_operation,check)=>{
    await check();assert.equal(revision,current.rev);assert.equal(p,current.path);
    if(JSON.parse(new TextDecoder().decode(bytes)).liveVersion) assert.equal(local?.phase,'verified');
    const wire=await U.generationCodec.pack(scope.epoch,'control','writer-coordinator',bytes);
    Object.assign(current,{bytes:wire.bytes,rev:'updated-'+(++serial)});
    if(loseSelection&&JSON.parse(new TextDecoder().decode(bytes)).liveVersion)throw Error('selection response lost');
    return current;
  };
  const c=await U.generationCoordinator.open(scope,approve,{read:async()=>current,transition,operation:()=>webcrypto.randomUUID().replace(/-/g,'')});
  const preAdmission=await c.read();
  await c.admit(device,{epoch:scope.epoch,revision:preAdmission.rev,directory:staged.liveDigest,frontier:boot.frontier,exactCloudFirstInstalled:true,authoritativeCardVerified:true,noLegacyAutoImport:true});
  const edits=[{path,raw:enc.encode('{"title":"new"}'),prior:staged.copies[0].liveRev}];
  const od=U.session.get('od'), send=od.api.putGenerationStage;
  od.api.putGenerationStage=async (...args)=>{
    const row=await c.read();assert.equal(local?.phase,'exposed');assert.equal(row.state.tickets[0].status,'exposed');
    assert.equal(row.state.tickets[0].dispatch,local.ticket.dispatch);
    const staged=await send(...args);
    if(loseStage)throw Error('stage response lost');
    return staged;
  };
  const store={workspaceCurrent:()=>true,getMeta:async()=>local,changeGenerationDispatch:async(_k,from,to,check)=>{
    assert.deepEqual(from,local);assert.equal(check(),true);local=to;return local;
  }};
  const ready={state:'ready',scope,device,coordinator:c,current:()=>true,stillReviewed:approve,requireAdmission:approve,workspace:{store}};
  return {f,c,ready,edits,approve,staged,readLocal:()=>local,open:()=>U.generationDispatch.open(ready)};
}

test('exact runtime catalog writer stages only while its durable ticket is exposed and selects only after exact verification',async()=>{
  const x=await liveCatalog(), before=(await x.c.read()).state.liveDigest;
  const counts=x.f.sends.length;
  await assert.rejects(x.open().persist(x.edits,async()=>false),/No request was retried/);
  assert.equal(x.f.sends.length,counts);assert.equal(x.readLocal(),null);
  const saved=await x.open().persist(x.edits,x.approve), actual=(await x.c.read()).state;
  assert.notEqual(actual.liveDigest,before);assert.equal(actual.liveDigest,saved.directory);
  assert.equal(actual.liveVersion,saved.version);assert.equal(actual.tickets.length,0);assert.equal(x.readLocal(),null);
  assert.ok(x.f.sends.slice(counts).some(r=>r[0]==='od'&&r[1]==='versioned-payload'));
  assert.ok(x.f.sends.slice(counts).some(r=>r[0]==='dbx'&&r[1]==='versioned-payload'));
});

test('lost staging never dispatches again, and a lost selection response can finish by exact readback only',async()=>{
  let x=await liveCatalog({loseStage:true});
  await assert.rejects(x.open().persist(x.edits,x.approve),/stage response lost/);
  assert.equal(x.readLocal().phase,'exposed');assert.equal((await x.c.read()).state.liveDigest,x.staged.liveDigest);
  const sent=x.f.sends.length;
  await assert.rejects(x.open().persist(x.edits,x.approve),/No request was retried/);
  await assert.rejects(x.open().recover(),/No request was retried/);assert.equal(x.f.sends.length,sent);
  x=await liveCatalog({loseSelection:true});
  await assert.rejects(x.open().persist(x.edits,x.approve),/selection response lost/);
  assert.equal(x.readLocal().phase,'verified');
  const writes=x.f.sends.length;
  assert.equal(await x.open().recover(),true);assert.equal(x.readLocal(),null);assert.equal(x.f.sends.length,writes);
  assert.equal(await x.open().recover(),false);
});
