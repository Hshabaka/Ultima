import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { legacyRoute } from './fixtures/legacy-runtime.mjs';
const source = readFileSync(new URL('../js/device-registry.js', import.meta.url), 'utf8');
const device = '1'.repeat(32), release = '2'.repeat(64), account = 'fixture-account';
const session = { id:account };
const note = (id,title,other={}) => ({key:`/nodes/${id}.json`,path:`/nodes/${id}.json`,content:JSON.stringify({id,title,...other})});
function fixture({locals=[],cloud=[],queue=[],changeRoot=false,changeList=false,changeLocal=false,listedCard=false,failList=false}={}) {
  let rootReads=0, snapshots=0, syncListings=0, ids=0;
  const remote = new Map(cloud.map((file,i)=>[file.path,{...file,rev:`r${i}`}])) ;
  const writes = [];
  const forbidden = kind => () => { writes.push(kind); throw new Error('unexpected write'); };
  const od = {id:'od', auth:{signedIn:()=>true,identity:()=>session}, api:{
    deviceEntries:async()=>failList ? null : listedCard ? [{path:`/ultima-device-${device}.device`,rev:'card-r'}] : [],
    meta:async path => remote.get(path) ?? null,
    reviewRoot:async()=>changeRoot && ++rootReads>1 ? 'other' : 'root',
    enrollmentList:async()=>({full:true,entries:[...remote.values()].map(file=>({...file,tag:'file',rev:changeList && syncListings>0 ? 'changed' : file.rev})).map((file,i,all)=>{if(i===all.length-1) syncListings++;return file;})}),
    download:async path => ({text:remote.get(path).content,rev:remote.get(path).rev}),
    upload:forbidden('upload'),writeDevice:forbidden('card'),remove:forbidden('delete')
  }};
  const Ultima={generationRuntime:legacyRoute,store:{getMeta:async()=>null,workspaceCurrent:()=>true,
    cloudStartSnapshot:async()=>({files:changeLocal && ++snapshots>1 ? [] : locals,queue,meta:[]}),
    installCloudFirst:forbidden('install'),setMeta:forbidden('local mutation')},session:{active:()=>[od],get:()=>od},
    tree:{FMT:1,path:id=>`/nodes/${id}.json`,parse:row=>{try{return {node:JSON.parse(row.content)};}catch{return {};}}},tags:{tpath:id=>`/tags/${id}.json`},
    remoteTransport:{fail:(kind,message)=>Object.assign(new Error(message),{kind})}};
  const context={window:{Ultima},localStorage:{getItem:key=>key==='ultima.device-card'?device:null,setItem:forbidden('pause change')},
    document:{currentScript:{dataset:{deviceRelease:release}},hidden:false},navigator:{onLine:true,locks:{request:(_,fn)=>fn()}},
    crypto:{randomUUID:()=> 'fixture-request-'+(++ids)},AbortSignal,fetch:async()=>({ok:true,json:async()=>({deviceRelease:release})})};
  runInNewContext(source,context);
  return { devices:Ultima.devices,writes,remote };
}
const view = rows => JSON.parse(JSON.stringify(rows));
test('returning preview downloads OneDrive only and separates exact matches from divergent and held rows',async()=>{
  const one=note('one','same'), two=note('two','local'), three=note('three','local only'), four=note('four','held',{a:{dur:4}});
  const f=fixture({locals:[one,two,three,four],cloud:[one,note('two','cloud'),note('five','cloud only')],queue:[{}]});
  const out=await f.devices.reviewReturning();
  assert.deepEqual(view(out.rows).map(x=>[x.title,x.cloudTitle,x.state]),[['local','cloud','different'],['local only',null,'local'],['held',null,'held']]);
  assert.equal(out.recordings,1);
  assert.deepEqual(f.writes,[]);
});
for (const cause of ['changeRoot','changeList','changeLocal','listedCard','failList']) test(`returning preview stops without a mutation for ${cause}`,async()=>{
  const row=note('one','same'), f=fixture({locals:[row],cloud:[row],[cause]:true});
  await assert.rejects(()=>f.devices.reviewReturning(),{kind:'device-hold'});
  assert.deepEqual(f.writes,[]);
});

test('each reviewed version requires a supported explicit action; a choice stages no upload',async()=>{
 const id='abcdefghijkl';
 const one=note(id,'local text',{fmt:1}),two=note('two','local only');
 const f=fixture({locals:[one,two],cloud:[note(id,'cloud text',{fmt:1})]});
 const review=await f.devices.reviewReturning();
 assert.deepEqual(view(review.rows).map(r=>r.choices),[['delete-local','restore'],['delete-local']]);
 await assert.rejects(f.devices.confirmReturning(review.id,[[one.key,'delete-local']]),{kind:'device-hold'});
 await assert.rejects(f.devices.confirmReturning(review.id,[[one.key,'restore'],[two.key,'restore']]),{kind:'device-hold'});
 const plan=await f.devices.confirmReturning(review.id,[[one.key,'restore'],[two.key,'delete-local']]);
 assert.deepEqual(view(plan.choices).map(r=>r.action),['restore','delete-local']);assert.deepEqual(f.writes,[]);
});
test('before accepting choices the exact snapshot is read again; a stale choice writes nothing',async()=>{
 const one=note('one','local text'); const selected=note('one','cloud text');
 const f=fixture({locals:[one],cloud:[selected]});
 const review=await f.devices.reviewReturning();
 f.remote.set(one.key,{...selected,content:JSON.stringify({id:'one',title:'version changed'}),rev:'r-new'});
 await assert.rejects(f.devices.confirmReturning(review.id,[[one.key,'delete-local']]),{kind:'device-hold'});
 await assert.rejects(f.devices.confirmReturning(review.id,[[one.key,'delete-local']]),{kind:'device-hold'});
 assert.deepEqual(f.writes,[]);
});

test('bulk replace is a separate exact-snapshot mode with no writes until final Rejoin',async()=>{
 const one=note('one','unsynced note');const f=fixture({locals:[one],queue:[{nid:'clip'}]});
 const first=await f.devices.reviewReturning();
 const chosen=await f.devices.confirmReturning(first.id,[],'cloud');
 assert.equal(chosen.mode,'cloud');assert.equal(chosen.files,1);assert.equal(chosen.recordings,1);assert.deepEqual(view(chosen.choices),[]);
 await assert.rejects(f.devices.confirmReturning(first.id,[[one.key,'delete-local']],'cloud'),{kind:'device-hold'});
 assert.deepEqual(f.writes,[]);
});
