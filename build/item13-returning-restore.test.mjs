import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import { legacyRoute } from './fixtures/legacy-runtime.mjs';
const source=readFileSync(new URL('../js/device-registry.js',import.meta.url),'utf8');
const id='1'.repeat(32), scope=JSON.stringify([['od','fixture']]), path='/nodes/abcdefghijkl.json', key='rejoin.restore.'+id+'.'+path;
const text=(title,id='abcdefghijkl')=>JSON.stringify({v:1,id,title});
function scenario({move=false,localEdit=false,afterSendLost=false,wrongScope=false,changeBeforeWrite=false,failLocal=false,noJobs=false,fresh=false,occupied=false,occupiedExact=false}={}){
 const target=fresh?'/nodes/restoredcopy.json':path, pendingKey='rejoin.restore.'+id+'.'+target;
 const events=[];let live={rev:'base-rev',text:text('Cloud version')}, local={path,content:live.text,revs:{od:live.rev}};
 let job=noJobs?null:{key:path,path,baseRev:live.rev,baseText:live.text,text:text('Device version'),device:id,scope:wrongScope?'wrong':scope,root:'bound-root',pendingKey:key};
 if(fresh){
  local=null;live=occupied||occupiedExact?{rev:'prior-occupant',text:occupiedExact?text('Device version','restoredcopy'):text('Other note','restoredcopy')}:null;
  job={...job,kind:'new',sourceKey:path,key:target,path:target,pendingKey,baseRev:null,baseText:null,text:text('Device version','restoredcopy')};
 }
 const card={rev:'card-rev',text:JSON.stringify({schema:1,id,label:'Phone',lastOk:null})};
 if(move)live={rev:'newer',text:text('Later update')};
 if(localEdit)local={...local,dirty:true};
 const od={id:'od',auth:{signedIn:()=>true,identity:()=>({id:'fixture'})},api:{
  meta:async p=>p===target?live&&{rev:live.rev}:p.endsWith('.device')?{rev:card.rev}:null,
  download:async p=>p===target?live:card,
  reviewRoot:async()=> 'bound-root',
  upload:async (p,body,expected,check,root)=>{
   assert.equal(root,'bound-root');assert.equal(p,target);assert.equal(expected,fresh?null:'base-rev');
   if(changeBeforeWrite)live={rev:'last-moment',text:text('Last moment update')};
   await check();assert.equal(live?.rev||null,expected);events.push('remote-write');
   live={rev:'received',text:body};if(afterSendLost)throw Error('Lost acknowledgement');
   return {rev:live.rev};
  }
 }};
 const U={generationRuntime:legacyRoute,store:{workspaceCurrent:()=>true,cloudFirstIntent:()=>null,
  listMeta:async p=>p==='rejoin.restore.'+id+'.'&&job?[job]:[],
  getMeta:async p=>p===pendingKey?job:p==='device.enrolled.'+id?scope:null,
  get:async()=>local,markReturningRestoreAttempt:async (item,guard)=>{
   guard();assert.equal(item,job);events.push('pin-attempt');job={...item,attempted:true};return job;
  },completeReturningRestore:async (expected,seen,guard)=>{
   guard(); assert.equal(expected,job);assert.equal(seen,live); if(failLocal)throw Error('Strict storage failed');
   local={...local,content:seen.text,revs:{od:seen.rev}};job=null;events.push('local-commit');
  }},session:{active:()=>[od],get:()=>od},format:{assertWritable(){}},remoteTransport:{fail:(kind,msg)=>Object.assign(Error(msg),{kind})}};
 runInNewContext(source,{window:{Ultima:U},navigator:{onLine:true},document:{currentScript:{dataset:{}}},localStorage:{getItem:p=>p==='ultima.device-card'?id:null}});
 return {devices:U.devices,events,pending:()=>!!job,live:()=>live,local:()=>local};
}
test('an enrolled device does nothing when no Restore was selected',async()=>{
 const p=scenario({noJobs:true});await p.devices.applyReturningRestores();assert.deepEqual(p.events,[]);
});
test('confirmed first sync updates only the reviewed OneDrive revision and consumes its durable choice',async()=>{
 const p=scenario();await p.devices.applyReturningRestores();await p.devices.applyReturningRestores();
 assert.deepEqual(p.events,['remote-write','local-commit']);assert.deepEqual(p.local().revs,{od:'received'});assert.equal(p.local().content,text('Device version'));assert.equal(p.pending(),false);
});
test('stale remote/local state, scope and pre-dispatch races never upload',async()=>{
 for(const opts of [{move:true},{localEdit:true},{wrongScope:true},{changeBeforeWrite:true}]){
  const p=scenario(opts);await assert.rejects(p.devices.applyReturningRestores(),{kind:'device-hold'});assert.deepEqual(p.events,[]);assert.ok(p.pending());
 }
});
test('lost acknowledgement re-reads and confirms the exact selected bytes without repeating the write',async()=>{
 const p=scenario({afterSendLost:true});await assert.rejects(p.devices.applyReturningRestores(),/Lost acknowledgement/);assert.ok(p.pending());
 await p.devices.applyReturningRestores();assert.deepEqual(p.events,['remote-write','local-commit']);assert.equal(p.pending(),false);
});
test('failed strict local commit never clears a verified remote restore or its pending evidence',async()=>{
 const p=scenario({failLocal:true});for(let n=0;n<2;n++)await assert.rejects(p.devices.applyReturningRestores(),/Strict storage failed/);
 assert.deepEqual(p.events,['remote-write']);assert.ok(p.pending());assert.equal(p.live().text,text('Device version'));assert.equal(p.local().content,text('Cloud version'));
});

test('an explicit fresh copy uses create-if-absent only at its durable new ID',async()=>{
 const p=scenario({fresh:true});await p.devices.applyReturningRestores();await p.devices.applyReturningRestores();
 assert.deepEqual(p.events,['pin-attempt','remote-write','local-commit']);
 assert.equal(p.local().content,text('Device version','restoredcopy'));assert.equal(p.pending(),false);
});
test('occupied fresh destinations are held, including an exact match that predates dispatch',async()=>{
 for(const o of [{occupied:true},{occupiedExact:true},{wrongScope:true},{changeBeforeWrite:true}]){
  const p=scenario({fresh:true,...o});await assert.rejects(p.devices.applyReturningRestores(),{kind:'device-hold'});
  assert.deepEqual(p.events,o.changeBeforeWrite?['pin-attempt']:[]);assert.ok(p.pending());
 }
});
test('a fresh copy with a lost upload acknowledgement reuses its durable ID and never writes twice',async()=>{
 const p=scenario({fresh:true,afterSendLost:true});await assert.rejects(p.devices.applyReturningRestores(),/Lost acknowledgement/);
 assert.deepEqual(p.events,['pin-attempt','remote-write']);assert.ok(p.pending());
 await p.devices.applyReturningRestores();assert.deepEqual(p.events,['pin-attempt','remote-write','local-commit']);assert.equal(p.pending(),false);
});
