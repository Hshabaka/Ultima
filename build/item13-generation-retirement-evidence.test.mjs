import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const code=['generation-codec','generation-marker','generation-retirement-evidence'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const owner='a'.repeat(32), another='b'.repeat(32), epoch='c'.repeat(32), root='root',account='fixture',scope=[account,root,epoch];
const components=['/nodes/fresh.json'],key='/ultima-trash-'+'d'.repeat(64)+'.marker',lineageDigest='e'.repeat(64),providers=[['od',account,root]];
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function fixture(lineage='born-in-generation'){
 const U={}, rows=new Map(), index={rev:'c0',active:[owner,another]};
 for(const part of code)runInNewContext(part,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView});
 async function add(type,key,body) {
   const binary=await U.generationCodec.pack(epoch,type,key,new TextEncoder().encode(JSON.stringify(body))), id='fixture-'+rows.size,rev='r'+rows.size;
   rows.set(binary.path,{id,root,rev,...binary});return {id,rev,path:binary.path,digest:hash(body)};
 }
 const originBody={v:2,scope,owner,lineage,components,keys:[key],providers,lineageDigest};
 const origin=await add('proof','origin-'+hash(originBody),originBody);
 const m=await add('marker',key,{v:2,epoch,action:'purge',owner,origin:origin.digest});
 const marker={...m,provider:'od',epoch,account,root,key,owner,origin:origin.digest};
 const exact=[[marker.provider,account,root,key,m.path,m.id,m.rev,m.digest]], subject=hash([scope,origin.digest,exact]);
 const receipts=[];
 for(const device of index.active) receipts.push({device,...await add('proof','applied-'+device+'-'+subject,
   {v:2,scope,device,subject,origin:origin.digest,outcome:device===owner?'applied':'verified-absent',components})});
 const proof=async path=>rows.get(path), side={remaining:[],components,providers,scope,lineageDigest};
 const sources={proof,marker:async it=>rows.get(it.path),coordinator:async()=>({rev:index.rev,state:{active:index.active,tickets:[],retirement:null}}),inventory:async()=>side};
 const ctx={epoch,account,root,providers}, claim={owner,origin,markers:[marker],receipts};
 return {verify:(x=claim)=>U.generationRetirementEvidence.verify(ctx,{rev:'c0',active:[owner,another]},x,sources),claim,subject,index,side};
}
test('exact current active device proofs and origin-bound marker bytes identify a single subject',async()=>{
 const f=await fixture(), p=await f.verify();assert.equal(p.subject,f.subject);assert.equal(p.receipts.length,2);
 await assert.rejects(f.verify({...f.claim,receipts:[f.claim.receipts[0],f.claim.receipts[0]]}),/not verified/);
 await assert.rejects(f.verify({...f.claim,markers:[{...f.claim.markers[0],rev:'replacement'}]}),/not verified/);
});
test('seeded, remaining prior holder and changed active cohort never qualify',async()=>{
 let f=await fixture('seeded-from-legacy');await assert.rejects(f.verify(),/not verified/);
 f=await fixture();f.side.remaining.push('/historical/replica');await assert.rejects(f.verify(),/not verified/);
 f=await fixture();f.index.active=[owner];await assert.rejects(f.verify(),/not verified/);
});
