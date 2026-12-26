import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const enc=new TextEncoder(), r={account:'synthetic',root:'root',epoch:'1'.repeat(32),device:'2'.repeat(32)};
const v='3'.repeat(32), node='/nodes/OwnNoteID001.json', audio='/records/OwnNoteID001.webm';
const U={};
for(const name of ['generation-codec','generation-directory','generation-origin']) {
 const code=readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8');
 runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView});
}
async function fixture(){
 const files=new Map(), writes=[];
 async function save(kind,key,bytes){
  const packet=await U.generationCodec.pack(r.epoch,kind,key,bytes), row={...packet,root:r.root,id:'id-'+files.size,rev:'rev-'+files.size};
  files.set(row.path,row);return row;
 }
 const guard=async()=>true, api={
  readGenerationObject:async(root,path)=>root===r.root?files.get(path):undefined,
  putGenerationStage:async(root,epoch,kind,key,bytes,check)=>{
   assert.equal(root,r.root);assert.equal(epoch,r.epoch);assert.equal(await check(),true);
   assert.equal(files.has(await U.generationCodec.address(epoch,kind,key)),false);writes.push(key);
   return save(kind,key,bytes);
  }
 };
 async function first(path,raw,version=v){
  const key=U.generationCodec.versionedKey(path,version), saved=await save('versioned-payload',key,raw);
  const digest=(await U.generationCodec.unpack(r.epoch,saved.path,saved.bytes)).digest;
  return {saved,row:{version,path,target:saved.path,rev:saved.rev,digest}};
 }
 const item=await first(node,enc.encode(JSON.stringify({v:1,id:'OwnNoteID001',title:'Own note',a:{dur:3}})));
 item.row.birth=await U.generationOrigin.stage(r,{path:node,birth:'4'.repeat(32),prior:null},v,item.saved,item.row.digest,guard,api);
 const raw=Uint8Array.from([26,69,223,163,1,2,3,4]), record=await first(audio,raw);
 const edit={path:audio,birth:'5'.repeat(32),prior:null,role:'recording',raw};
 return {edit,record,item,api,writes,files,first,guard};
}
test('typed component anchor pins its first holder and exact independently verified owner birth',async()=>{
 const f=await fixture();
 f.record.row.birth=await U.generationOrigin.stageComponent(r,f.edit,v,f.record.saved,f.record.row.digest,f.item.row,f.guard,f.api);
 const proof=await U.generationOrigin.verifyComponent(r,f.record.row,f.item.row,f.api);
 assert.deepEqual(Array.from(proof.owner),[node,...f.item.row.birth]);
 assert.equal(proof.role,'recording');
 assert.deepEqual(Array.from(proof.first),[v,f.record.saved.path,f.record.saved.id,f.record.saved.rev,f.record.row.digest]);
 const version2=await f.first(audio,Uint8Array.from([26,69,223,163,5,6,7,8]),'6'.repeat(32));
 version2.row.birth=f.record.row.birth;
 assert.equal((await U.generationOrigin.verifyComponent(r,version2.row,f.item.row,f.api)).first[1],f.record.saved.path);
 f.files.set(f.record.saved.path,{...f.record.saved,rev:'replaced-revision'});
 await assert.rejects(U.generationOrigin.verifyComponent(r,version2.row,f.item.row,f.api),/origin could not be verified/);
});
test('no component birth is written for an unrelated node, wrong bytes, existing file or unverified owner',async()=>{
 const f=await fixture(), stage=(ed=f.edit,owner=f.item.row,guard=f.guard)=>
  U.generationOrigin.stageComponent(r,ed,v,f.record.saved,f.record.row.digest,owner,guard,f.api);
 await assert.rejects(stage(f.edit,{...f.item.row,path:'/nodes/OtherNote001.json'}),/origin could not be verified/);
 await assert.rejects(stage({...f.edit,role:'field-media'}),/origin could not be verified/);
 await assert.rejects(stage({...f.edit,prior:'previous-revision'}),/origin could not be verified/);
 await assert.rejects(stage({...f.edit,raw:Uint8Array.from([1,2,3])}),/origin could not be verified/);
 await assert.rejects(stage(f.edit,{...f.item.row,birth:undefined}),/origin could not be verified/);
 await assert.rejects(stage(f.edit,f.item.row,async()=>false),/origin could not be verified/);
 const altered=await f.first(node,enc.encode(JSON.stringify({v:1,id:'OwnNoteID001',title:'No recording'})),'a'.repeat(32));
 altered.row.birth=f.item.row.birth;
 await assert.rejects(stage(f.edit,altered.row),/origin could not be verified/);
 assert.deepEqual(f.writes,['birth-'+'4'.repeat(32)]);
});

test('field attachment needs the exact owner tag data and a unique matching file field definition',async()=>{
 const f=await fixture(), tag='TagID0000001', mid='MediaID00001', field='Field0000001';
 const raw=enc.encode(JSON.stringify({v:1,id:mid,data:'data:image/png;base64,AQID'})), media=await f.first('/media/'+mid+'.json',raw);
 const tags=await f.first('/tagdata/OwnNoteID001.json',enc.encode(JSON.stringify({v:1,id:'OwnNoteID001',tags:[tag],values:{[tag]:{[field]:mid}}})));
 const def=async type=>f.first('/tags/'+tag+'.json',enc.encode(JSON.stringify({v:1,id:tag,fields:[{id:field,type}]})),type==='file'?'b'.repeat(32):'c'.repeat(32));
 const edit={path:media.row.path,prior:null,birth:'8'.repeat(32),role:'field-media',raw};
 const wrong=await def('text');
 const stage=relationship=>U.generationOrigin.stageComponent(r,{...edit,relationship},v,media.saved,media.row.digest,f.item.row,f.guard,f.api);
 await assert.rejects(stage([tags.row,wrong.row]),/origin could not be verified/);
 assert.equal(f.writes.length,1);
 const right=await def('file');
 media.row.birth=await stage([tags.row,right.row]);
 assert.equal((await U.generationOrigin.verifyComponent(r,media.row,f.item.row,f.api)).relations.length,3);
 f.files.set(right.saved.path,{...right.saved,rev:'different'});
 await assert.rejects(U.generationOrigin.verifyComponent(r,media.row,f.item.row,f.api),/origin could not be verified/);
});
