import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {legacyRoute} from './fixtures/legacy-runtime.mjs';
const source=readFileSync(new URL('../js/device-registry.js',import.meta.url),'utf8');
const id='1'.repeat(32), path=`/ultima-device-${id}.device`, scope=JSON.stringify([['od','account']]);
function enrolled({card,receipt=scope}) {
 let rev='first',writes=[];
 const od={id:'od',auth:{signedIn:()=>true,identity:()=>({id:'account'})},api:{
  meta:async name=>{assert.equal(name,path);return {rev};},download:async name=>{assert.equal(name,path);return {rev,text:JSON.stringify(card)};},
  writeDevice:async(name,text,expected,check)=>{assert.equal(name,path);assert.equal(expected,rev);await check();card=JSON.parse(text);writes.push(card);return {rev:rev='written'};}
 }};
 const U={generationRuntime:legacyRoute,store:{workspaceCurrent:()=>true,cloudFirstIntent:async()=>null,getMeta:async k=>k===`device.enrolled.${id}`?receipt:null,
  listMeta:async()=>assert.fail('Ordinary stamping must not enumerate deletion proof')},session:{active:()=>[od],get:()=>od},remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind})}};
 runInNewContext(source,{window:{Ultima:U},navigator:{onLine:true,locks:{request:(_,fn)=>fn()}},document:{currentScript:{dataset:{}}},localStorage:{getItem:k=>k==='ultima.device-card'?id:null}});
 return {devices:U.devices,writes};
}
test('the inactive retirement build stamps the exact #449 schema-1 card without consulting deletion evidence',async()=>{
 const f=enrolled({card:{schema:1,id,label:'Phone',lastOk:800}});
 assert.equal((await f.devices.ensure()).returningRestores,false);
 await f.devices.success(900);assert.deepEqual(f.writes,[{schema:1,id,label:'Phone',lastOk:900}]);
});
test('the inactive retirement build leaves existing schema-2 cards untouched, as #449 did',async()=>{
 const f=enrolled({card:{schema:2,id,label:'Phone',lastOk:800,appliedDeletions:['f'.repeat(64)]}});
 await f.devices.requireAdmission();await f.devices.success(900);assert.deepEqual(f.writes,[]);
});
test('only a returning receipt enables the restore queue in ordinary Sync',async()=>{
 const f=enrolled({card:{schema:1,id,label:'Phone',lastOk:800},receipt:JSON.stringify([['od','account'],['returning-restore',1]])});
 assert.equal((await f.devices.ensure()).returningRestores,true);
});
