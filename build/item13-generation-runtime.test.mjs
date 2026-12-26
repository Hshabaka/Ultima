import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync(new URL('../js/generation-runtime.js',import.meta.url),'utf8');
test('a previously verified generation never falls back to legacy on a missing or changed authority',async()=>{
 const epoch='a'.repeat(32), account='fixture',root='root', stored=new Map();
 let result={state:'not-established',account,root};
 const od={id:'od',auth:{signedIn:()=>true,identity:()=>({id:account})}};
 const U={generationActivation:{enabled:true},workspaceChoice:'choice',remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind})},session:{get:()=>od},generationAuthority:{inspect:async()=>result},openGenerationWorkspace:async()=>({store:{getMeta:async()=>null},names:{device:'fixture-device'}})};
 runInNewContext(code,{window:{Ultima:U},TextDecoder,TextEncoder,localStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)}});
 assert.equal((await U.generationRuntime.open()).state,'legacy');
 const pointer={state:'generation',id:'pointer-id',revision:'r1',record:{epoch,account,root,coordinator:'id',commit:'reviewed',cutover:{}}};result=pointer;
 const first=await U.generationRuntime.open();assert.equal(first.state,'untrusted');assert.equal(first.uploads,false);
 result={...pointer,id:'replacement-pointer'};await assert.rejects(U.generationRuntime.open(),/generation changed/);
 result={...pointer,revision:'different'};await assert.rejects(U.generationRuntime.open(),/generation changed/);
 result={state:'not-established',account,root};await assert.rejects(U.generationRuntime.open(),/previously verified/);
});

test('default OFF never reads typed authority and never falls back from a selected workspace',async()=>{
 const stored=new Map();let calls=0;
 const U={workspaceChoice:'choice',generationActivation:{enabled:false},remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind})},
  generationAuthority:{inspect:async()=>{calls++;throw Error('Synthetic authority failure');}}};
 runInNewContext(code,{window:{Ultima:U},TextDecoder,TextEncoder,localStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)}});
 const R=U.generationRuntime;
 assert.equal(R.usesGeneration(),false);assert.equal((await R.open()).state,'legacy');assert.equal(await R.requireLegacy(),true);assert.equal(await R.hasAuthority(),false);
 stored.set('choice','["selected-but-unverifiable"]');
 assert.equal(R.usesGeneration(),true);
 for(const fn of [R.open,R.requireLegacy,R.attach,R.archives])await assert.rejects(fn(),{kind:'device-hold'});
 assert.equal(calls,0);
});
