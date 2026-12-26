import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const enc=new TextEncoder(), dec=new TextDecoder(), bytes=x=>enc.encode(JSON.stringify(x));
const scripts=['generation-codec','generation-frontier','generation-directory','generation-coordinator','generation-marker','generation-origin','generation-purge-plan','generation-purge','generation-retirement-evidence','generation-receipt'];
const baseScope={account:'fixture',root:'root',epoch:'1'.repeat(32),coordinator:'id',device:'2'.repeat(32),cutover:{backupAccounts:[]}};
const {account,root,epoch,device}=baseScope, token=n=>String(n).repeat(32), nid=s=>s.repeat(12), np=s=>'/nodes/'+nid(s)+'.json';
const main=np('m'), child=np('c'), outsider=np('o'), media='/media/'+nid('x')+'.json', recording='/records/'+nid('c')+'.webm';
const pending='generation.purge.pending', guard=async()=>true, plain=(id,attrs={})=>({v:1,id:nid(id),title:id,...attrs});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function fixture(mode){
 const backup=['backup','backup-gap'].includes(mode)?'fixture-mirror':null;
 const scope={...baseScope,cutover:{backupAccounts:backup?[backup]:[]}}, mirror=new Map();
 const objects=new Map(), meta=new Map(), local=new Map(), events=[];let serial=0,recovery,deleteLost=false,receiptLost=false,receiptMoved=false,hide=null;
 const store={getMeta:async k=>structuredClone(meta.get(k)),changeGenerationDispatch:async(k,b,a,g)=>{
   assert.ok(same(meta.get(k)??null,b));assert.equal(g(),true);if(a)meta.set(k,structuredClone(a));else meta.delete(k);return a;
  },generationSyncState:async()=>({pending:null,state:{files:[...local.values()],queue:[],meta:[]}}),get:async k=>local.get(k.toLowerCase()),
  applyGenerationPurge:async(exp,g)=>{
   assert.equal(g(),true);
   const k='generation.applied.'+device+'.'+exp.subject, prior=meta.get(k);
   if(exp.repeat){assert.ok(prior);assert.ok(exp.components.every(f=>!local.has(f.path)));return prior;}
   assert.ok(!prior);assert.deepEqual(Array.from(exp.ownerIds),[nid('c'),nid('m')]);
   for(const f of exp.components)assert.ok(same(local.get(f.path)??null,f.before));
   for(const f of exp.components)local.delete(f.path);
   const receipt={v:2,scope:[account,root,epoch],device,subject:exp.subject,origin:exp.origin,outcome:exp.outcome,components:exp.components.map(x=>x.path)};
   const witness={receipt,digest:await U.generationPurgePlan.digest(receipt)};meta.set(k,witness);events.push(['local receipt',exp.outcome]);return witness;
  }};
 const api={putGenerationStage:(_r,_e,t,k,b,g)=>stage(t,k,b,g),readGenerationObject:async(_r,p)=>objects.get(p)??null,
   generationInventory:async(_a,_r,_e,g)=>{
     assert.equal(await g(),true);
     if(mode==='many')return Array.from({length:2049},(_x,i)=>({id:'many-'+i,path:'/many-'+i,rev:'r',size:8}));
     const inventory=[...objects.values()].filter(x=>x.path!==hide).map(x=>({id:x.id,path:x.path,rev:x.rev,size:x.bytes.length}));
     if(mode==='large')inventory.push({id:'large',path:'/large',rev:'r',size:67108865});
     return inventory;
   },
   confirmGenerationHolderAbsent:async(item,g)=>{assert.equal(await g(item,'readback'),true);return !objects.has(item.path)&&![...objects.values()].some(o=>o.id===item.id);},
   purgeGenerationHolder:async(item,g)=>{
    assert.equal(await g(item,'before'),true);await U.generationPurgePlan.checkHolder(item,objects.get(item.path));
    const j=meta.get(pending);assert.equal(j.inFlight,j.next);assert.ok((await recovery.read()).state.purge.seal);
    assert.equal(await g(item,'delete'),true);events.push(['holder',item.logical,item.id]);
    if(mode!=='not-applied'||deleteLost)objects.delete(item.path);
    if(mode==='late'&&!events.some(e=>e[0]==='late')){await payload(child,'9'.repeat(32),bytes(plain('c')));events.push(['late']);}
    if(['lost','not-applied'].includes(mode)&&!deleteLost){deleteLost=true;throw Error('holder response lost');}
    return true;
   }};
 const mirrorApi={
  generationInventory:async(a,e,g)=>{assert.deepEqual([a,e],[backup,epoch]);assert.equal(await g(),true);return [...mirror.values()].map(o=>({id:o.id,path:o.path,rev:o.rev,size:o.bytes.length}));},
  readGenerationBackup:async(a,p)=>{assert.equal(a,backup);return mirror.get(p)??null;},
  putGenerationBackup:async(a,e,t,k,b,g)=>{
   assert.deepEqual([a,e,t],[backup,epoch,'marker']);assert.equal(await g(),true);
   const p=await U.generationCodec.pack(epoch,t,k,b), row={...p,root:backup,id:'b'+(++serial),rev:'br'+serial};mirror.set(row.path,row);return row;
  },
  purgeGenerationHolder:async(item,g)=>{
   assert.equal(item.provider,'dbx');assert.equal(item.root,backup);assert.equal(await g(item,'before'),true);
   await U.generationPurgePlan.checkHolder(item,mirror.get(item.path));
   assert.ok((await recovery.read()).state.purge.seal);assert.equal(await g(item,'delete'),true);
   events.push(['mirror holder',item.logical,item.id]);mirror.delete(item.path);return true;
  },
  confirmGenerationHolderAbsent:async(item,g)=>{assert.equal(await g(item,'readback'),true);return !mirror.has(item.path)&&![...mirror.values()].some(o=>o.id===item.id);}
 };
 const od={api,auth:{signedIn:()=>true,identity:()=>({id:account})}}, dbx=backup?{api:mirrorApi,auth:{signedIn:()=>true,identity:()=>({id:backup})}}:null;
 const U={session:{get:k=>k==='od'?od:k==='dbx'?dbx:null},generationRuntime:{mounted:()=>true},
   tree:{path:k=>'/nodes/'+k+'.json',parse:o=>{const n=JSON.parse(o.content),{trashGroup,...rest}=n;return {node:{...rest,_x:trashGroup?{trashGroup}:{}}};}},
   format:{isNewer:raw=>JSON.parse(raw).v>1},blob:{toBytes:s=>Uint8Array.from(Buffer.from(s.split(',')[1],'base64'))},
   generationCloud:{list:async(_r,idx)=>U.generationDirectory.inspect(epoch,'live',idx.digest,p=>api.readGenerationObject(root,p),idx.version)}};
 for(const name of scripts)runInNewContext(readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8'),{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,navigator:{locks:{request:async(_n,_o,fn)=>fn({})}}});
 async function stage(type,key,raw,g){
   if(mode==='receipt-revision'&&key.startsWith('applied-')&&!receiptMoved) {
     receiptMoved=true;rev++;state={...state,seq:state.seq+1};
   }
   if(g)assert.equal(await g(),true);
   const p=await U.generationCodec.pack(epoch,type,key,raw), prev=objects.get(p.path);
   if(prev){assert.ok(same(Array.from(prev.bytes),Array.from(p.bytes)));return prev;}
   const saved={...p,root,id:'p'+(++serial),rev:'r'+serial};objects.set(p.path,saved);events.push(['create',type,key]);
   if(backup&&type==='versioned-payload'&&!(mode==='backup-gap'&&key.endsWith(recording)))mirror.set(p.path,{...p,root:backup,id:'b'+serial,rev:'br'+serial});
   if(mode==='lost'&&key.startsWith('applied-')&&!receiptLost){receiptLost=true;throw Error('receipt response lost');}
   return saved;
 }
 async function payload(path,version,raw){const saved=await stage(version?'versioned-payload':'payload',version?U.generationCodec.versionedKey(path,version):path,raw),
   digest=(await U.generationCodec.unpack(epoch,saved.path,saved.bytes)).digest;
   return {saved,row:{path,target:saved.path,rev:saved.rev,size:raw.length,digest,...(version?{version}:{})}};
 }
 async function birth(path,raw,t){const p=await payload(path,token(3),raw);p.row.birth=await U.generationOrigin.stage(scope,{path,birth:token(t),prior:null},token(3),p.saved,p.row.digest,guard,api);return p;}
 const mainBefore=await birth(main,bytes(plain('m',{t:'img',img:nid('x')})),4),
   childBefore=await birth(child,bytes(plain('c',{parent:nid('m'),a:{dur:3}})),5);
 async function component(path,raw,owner,role,t){const p=await payload(path,token(3),raw);p.row.birth=await U.generationOrigin.stageComponent(scope,{path,birth:token(t),prior:null,role,raw},token(3),p.saved,p.row.digest,owner,guard,api);return p;}
 const asset=await component(media,bytes({v:1,id:nid('x'),data:'data:image/png;base64,AAAA'}),mainBefore.row,'inline-media',6);
 const audio=Uint8Array.from([26,69,223,163,1,2]), clip=await component(recording,audio,childBefore.row,'recording',7);
 const marker={deleted:true,dt:123,trashGroup:nid('z')};
 const mainData=plain('m',{t:'img',img:nid('x'),...marker}),childData=plain('c',{parent:nid('m'),a:{dur:3},...marker});
 const currentMain=await payload(main,token(8),bytes(mainData)),currentChild=await payload(child,token(8),bytes(childData));
 currentMain.row.birth=mainBefore.row.birth;currentChild.row.birth=childBefore.row.birth;
 const middle=mode==='hide-middle'?await payload(main,'a'.repeat(32),bytes(plain('m',{t:'img',img:nid('x'),title:'middle'}))):null;
 if(middle){middle.row.birth=mainBefore.row.birth;middle.row.history=await U.generationOrigin.stageHistory(scope,mainBefore.row,middle.row,middle.saved,[mainBefore.row.version,mainBefore.row.target,mainBefore.saved.id,mainBefore.row.rev,mainBefore.row.digest],guard,api);}
 for(const [prev,next] of [[middle??mainBefore,currentMain],[childBefore,currentChild]]) {
   const first=prev===middle?mainBefore:prev;
   next.row.history=await U.generationOrigin.stageHistory(scope,prev.row,next.row,next.saved,[first.row.version,first.row.target,first.saved.id,first.row.rev,first.row.digest],guard,api);
 }
 if(middle)hide=middle.saved.path;
 const outsideData=plain('o',{t:'img',img:nid('x'),...(mode==='outside-link'?{ref:nid('m')}:{})});
 const externalBase=await payload(outsider,null,bytes(outsideData));
 const external=mode==='outside-unowned'?await payload(outsider,'b'.repeat(32),bytes(outsideData)):externalBase;
 if(external!==externalBase)external.row.history=await U.generationOrigin.stageHistory(scope,externalBase.row,external.row,external.saved,null,guard,api);
 const index=await U.generationDirectory.create(epoch,'live',[currentMain.row,currentChild.row,external.row,asset.row,clip.row].map(U.generationDirectory.tuple),token(8));
 for(const p of index.writes)await stage('index',p.key,p.bytes);
 const anchor=(await U.generationFrontier.stage(scope,epoch,null,null,{source:p=>api.readGenerationObject(root,p),put:(k,b)=>stage('proof',k,b)},guard)).anchor;
 for(const [picked,content] of [[currentMain.row,JSON.stringify(mainData)],[clip.row,'data:audio/webm;base64,GkXfowEC'],[external.row,JSON.stringify(outsideData)]])
   local.set(picked.path,{path:picked.path,key:picked.path,content,dirty:false,deleted:false,revs:{od:picked.rev},v:1});
 let state={v:1,scope:[account,root,epoch],seq:0,active:[device],tickets:[],retirement:null,liveDigest:index.digest,liveVersion:token(8),frontier:anchor}, rev=0;
 const transport={read:async()=>({...await U.generationCodec.pack(epoch,'control','writer-coordinator',bytes(state)),rev:'c'+rev,root}),
  operation:()=>webcrypto.randomUUID().replace(/-/g,''),transition:async(_s,_p,r,raw,_op,g)=>{assert.equal(r,'c'+rev);await g();state=JSON.parse(dec.decode(raw));rev++;return transport.read();}};
 recovery=await U.generationCoordinator.open(scope,guard,transport);
 const registration={id:'card',rev:'cardrev'}, runtime={scope,registration,requireAdmission:async()=>registration,device,workspace:{store},od,coordinator:recovery,current:()=>true};
 const review=()=>U.generationPurgePlan.reviewGroup(runtime,{note:nid('m'),revision:currentMain.row.rev});
 const receipt=async claim=>{const now=await recovery.read();return U.generationReceipt.publish(runtime,{account,root,epoch,providers:[['od',account,root],...(backup?[['dbx',backup,backup]]:[])]},{rev:now.rev,active:now.state.active},claim);};
 const catalog=async()=>{const now=await recovery.read();return U.generationCloud.list(runtime,{digest:now.state.liveDigest,version:now.state.liveVersion});};
 return {review,receipt,catalog,local,events,open:()=>U.generationPurge.open(runtime),hide:()=>{hide=mainBefore.saved.path;}};
}
test('compound terminal census, shared-image retention, five guarded removals and lost holder/receipt recovery',async()=>{
 const f=await fixture('lost'), proposal=await f.review();
 assert.deepEqual(Array.from(proposal.basis.components),[child,main,recording]);assert.deepEqual(Array.from(proposal.basis.retained),[media]);
 assert.deepEqual(Array.from(proposal.basis.released),[media]);assert.equal(proposal.basis.holders.length,5);
 const c=f.open();await assert.rejects(c.start(proposal,async()=>true),/holder response lost/);
 assert.equal((await c.pending()).inFlight,0);
 const finished=await f.open().resume();
 assert.deepEqual(Array.from(await f.catalog()).map(x=>x.path).sort(),[media,outsider]);
 assert.equal((await f.catalog()).find(x=>x.path===media).birth,undefined);
 await assert.rejects(f.receipt(finished.claim),/receipt response lost/);
 assert.equal(f.local.has(recording),false);assert.equal(f.local.has(main),false);assert.equal(f.local.has(outsider),true);
 const durable=await f.receipt(finished.claim);assert.equal(await c.acknowledge(durable),true);assert.equal(await c.pending(),null);
 const deletes=f.events.filter(e=>e[0]==='holder');assert.equal(deletes.length,5);assert.equal(new Set(deletes.map(e=>e[2])).size,5);
 assert.equal(f.events.filter(e=>e[0]==='create'&&e[2].startsWith('applied-')).length,1);
 assert.equal(f.events.filter(e=>e[0]==='local receipt').length,1);
});
test('compound review holds incomplete typed history and historical links to a selected note',async()=>{
 const f=await fixture();f.hide();await assert.rejects(f.review(),/prior copies could not be verified/);
 const middle=await fixture('hide-middle');await assert.rejects(middle.review(),/prior copies could not be verified/);
 const unrelated=await fixture('outside-unowned');assert.equal((await unrelated.review()).basis.holders.length,5);
 const linked=await fixture('outside-link');await assert.rejects(linked.review(),/prior copies could not be verified/);
});
test('an uncertain compound dispatch is not repeated whether still present or a late holder appears',async()=>{
 const f=await fixture('not-applied'), c=f.open();
 await assert.rejects(c.start(await f.review(),async()=>true),/holder response lost/);
 await assert.rejects(f.open().resume(),/pending/);assert.equal(f.events.filter(e=>e[0]==='holder').length,1);
 const late=await fixture('late'), p=late.open();
 await assert.rejects(p.start(await late.review(),async()=>true),/prior copies could not be verified/);
 assert.equal((await p.pending()).phase,'sealed');assert.equal(late.events.filter(e=>e[0]==='holder').length,5);
});

test('a receipt guard holds a remote coordinator change after local application, then a fresh review can publish once',async()=>{
 const f=await fixture('receipt-revision'), c=f.open();
 const finished=await c.start(await f.review(),async()=>true);
 await assert.rejects(f.receipt(finished.claim),/evidence is incomplete/);
 assert.equal(f.local.has(recording),false);assert.equal(f.local.has(main),false);
 assert.equal((await c.pending()).phase,'closing');
 assert.equal(f.events.filter(e=>e[0]==='create'&&e[2].startsWith('applied-')).length,0);
 const durable=await f.receipt(finished.claim);
 assert.equal(await c.acknowledge(durable),true);
 assert.equal(f.events.filter(e=>e[0]==='create'&&e[2].startsWith('applied-')).length,1);
 assert.equal(f.events.filter(e=>e[0]==='local receipt').length,1);
});

test('paired compound scope requires every mirrored holder and removes only its exact paired components',async()=>{
 const hold=await fixture('backup-gap');
 await assert.rejects(hold.review(),/prior copies could not be verified/);
 assert.equal(hold.events.filter(e=>e[0].includes('holder')).length,0);
 const f=await fixture('backup'), proposal=await f.review();
 assert.deepEqual(Array.from(proposal.basis.providers).map(p=>p[0]),['od','dbx']);
 assert.equal(proposal.basis.holders.length,10);
 const c=f.open(), finished=await c.start(proposal,async()=>true);
 assert.equal(await c.acknowledge(await f.receipt(finished.claim)),true);
 for(const type of ['holder','mirror holder']) {
  const removed=f.events.filter(e=>e[0]===type);
  assert.equal(new Set(removed.map(e=>e[2])).size,5);
  assert.ok(removed.every(e=>[main,child,recording].includes(e[1])));
 }
 assert.equal((await f.catalog()).find(r=>r.path===media).birth,undefined);
});

test('bounded compound inventory holds without exposure above its object or total-byte cap',async()=>{
 for(const mode of ['many','large']) {
  const f=await fixture(mode), setup=f.events.length;
  await assert.rejects(f.review(),/prior copies could not be verified/);
  assert.equal(f.events.length,setup);assert.equal(await f.open().pending(),null);
 }
});
