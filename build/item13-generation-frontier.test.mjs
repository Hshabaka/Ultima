import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto,createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const epoch='a'.repeat(32),root='folder',scope={account:'fixture',root,epoch},allow=async()=>true;
const code=['generation-codec','generation-frontier'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const part=x=>createHash('sha256').update(x.toLowerCase()).digest('hex').slice(0,2);
function fixture(){
 const U={}, rows=new Map();
 for(const text of code)runInNewContext(text,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView});
 const read=async p=>rows.get(p)||null;
 const put=async(key,bytes,check)=>{
   assert.equal(await check(),true);
   const wrapped=await U.generationCodec.pack(epoch,'proof',key,bytes);
   assert.equal(rows.has(wrapped.path),false);
   const row={root,rev:'revision-'+key,id:'id-'+key,...wrapped};rows.set(wrapped.path,row);return row;
 };
 const F=U.generationFrontier, store={source:read,put};
 return {F,codec:U.generationCodec,store,rows};
}
test('an exact empty directory anchors an immutable append-only permanent proof',async()=>{
 const {F,codec,store,rows}=fixture(), a='d'.repeat(32), b='e'.repeat(32), c='f'.repeat(32);
 const boot=await F.stage(scope,a,null,null,store,allow);
 assert.equal(rows.size,1);
 const paths=['/nodes/Foo.json','/records/Track.webm'];
 const proof={epoch,subject:'e'.repeat(64),origin:'f'.repeat(64),components:paths};
 const before=await F.open(scope,boot.anchor,store.source,allow);
 assert.equal(before.refs.length,256);
 assert.ok(before.refs.every(r=>r===null));
 assert.equal(await before.checkWrite(paths[0]),true);
 const next=await F.stage(scope,b,boot.anchor,proof,store,allow);
 assert.equal(rows.size,2+new Set(paths.map(part)).size);
 const head=await F.open(scope,next.anchor,store.source,allow);
 assert.equal(await head.confirm({...proof,digest:next.digest}),true);
 await assert.rejects(head.checkWrite(paths[0].toUpperCase()),/cannot be recreated/);
 await assert.rejects(head.checkWrite(paths[1]),/cannot be recreated/);
 assert.equal(await head.checkWrite('/nodes/fresh.json'),true);
 await assert.rejects(F.stage(scope,c,next.anchor,{...proof,origin:'1'.repeat(64)},store,allow),/not be verified/);
 const original=[...rows.values()].find(r=>r.id==='id-frontier-'+part(paths[0])+'-'+b);
 const packet=await codec.pack(epoch,'proof','frontier-'+part(paths[0])+'-'+b,
   new TextEncoder().encode(JSON.stringify({v:2,epoch,part:part(paths[0]),rows:[]})));
 for(const changed of [{bytes:packet.bytes},{rev:'new-rev'},{id:'new-id'},null]) {
   rows.set(original.path,changed&&{...original,...changed});
   await assert.rejects(head.checkWrite(paths[0]),/not be verified/);
   await assert.rejects(head.confirm({...proof,digest:next.digest}),/not be verified/);
 }
 for(const anchor of [{...next.anchor,id:'new-item'},{...next.anchor,rev:'new-rev'}])
   await assert.rejects(F.open(scope,anchor,store.source,allow),/not be verified/);
 await assert.rejects(F.open(scope,next.anchor,async()=>null,allow),/not be verified/);
 await assert.rejects(F.open({...scope,root:'other'},next.anchor,store.source,allow),/not be verified/);
 await assert.rejects(before.checkWrite('/cloud files/a.json'),/not be verified/);
});
