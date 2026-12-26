import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const scripts=['generation-codec','generation-directory','generation-origin','generation-purge-plan'].map(n=>readFileSync(new URL(`../js/${n}.js`,import.meta.url),'utf8'));
const account='test-account',root='test-root',epoch='a'.repeat(32),id='fixtureborn1',path='/nodes/'+id+'.json',other='/nodes/fixturepeer1.json';
const text=(n,deleted=false)=>JSON.stringify({id:n,deleted}), enc=new TextEncoder();
async function fixture(withBackup=false){
 const stores=[new Map(),new Map()], authority={rev:'coordinator-rev',state:{active:['b'.repeat(32)],tickets:[],retirement:null,weekly:null,liveDigest:'f'.repeat(64),frontier:{version:epoch}}};
 let attached=true, broken=false, late=false, branch=null, scans=0;
 const scope={account,root,epoch,coordinator:'coordinator',cutover:{backupAccounts:withBackup?['backup']:[]}};
 const od={api:{generationInventory:async()=>inventory(0),readGenerationObject:async (root,p)=>stores[0].get(p)}}, dbx={auth:{signedIn:()=>true,identity:()=>({id:'backup'})},api:{generationInventory:async()=>inventory(1),readGenerationBackup:async (owner,p)=>stores[1].get(p)}};
 function inventory(index){
   scans++;
   return [...stores[index].values()].map(r=>({id:r.id,rev:broken&&r.path===current.target?'mismatch':r.rev,path:r.path,size:r.bytes.length})).filter(r=>!(index===1&&late&&r.path===original.target));
 }
 let original,current;
 const U={session:{get:p=>p==='dbx'?dbx:od},generationRuntime:{mounted:()=>attached},generationFrontier:{validAnchor:()=>true},
  tree:{path:n=>'/nodes/'+n+'.json',parse:r=>({node:JSON.parse(r.content)})},format:{isNewer:()=>false},generationCloud:{list:async()=>[current,{path:other}],materialize:async (_r,row)=>({path:row.path,content:row.path===path?text(id,true):JSON.stringify({id:'fixturepeer1',parent:branch})})}};
 for(const code of scripts)runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView});
 async function stage(logical,version,raw,kind='versioned-payload'){
   const bytes=enc.encode(raw), who=kind==='versioned-payload'?U.generationCodec.versionedKey(logical,version):logical;
   const packet=await U.generationCodec.pack(epoch,kind,who,bytes), opened=await U.generationCodec.unpack(epoch,packet.path,packet.bytes);
   const entry={path:logical,version,target:packet.path,id:'id-'+version,rev:'rev-'+version,digest:opened.digest,birth:['c'.repeat(32),'birth-id','birth-rev','b'.repeat(64)]};
   for(let i=0;i<(withBackup?2:1);i++)stores[i].set(packet.path,{...packet,root:i?'backup':root,id:i?'backup-'+entry.id:entry.id,rev:entry.rev});
   return entry;
 }
 original=await stage(path,'c'.repeat(32),text(id));current=await stage(path,'d'.repeat(32),text(id,true));
 const first=[original.version,original.target,original.id,original.rev,original.digest];
 od.api.putGenerationStage=async(_r,_e,t,k,bytes)=>{
   const p=await U.generationCodec.pack(epoch,t,k,bytes),row={...p,root,id:'proof-'+k,rev:'proof-rev'};
   stores[0].set(p.path,row);return row;
 };
 current.history=await U.generationOrigin.stageHistory(scope,original,current,stores[0].get(current.target),first,async()=>true,od.api);
 U.generationOrigin={...U.generationOrigin,verify:async()=>({first})};
 const registration={id:'card',rev:'card-rev'}, runtime={od,scope,registration,device:authority.state.active[0],current:()=>attached,requireAdmission:async()=>registration,coordinator:{read:async()=>structuredClone(authority)}};
 return {review:()=>U.generationPurgePlan.review(runtime,{note:id,revision:current.rev}),stage,detach:()=>{attached=false;},ticket:()=>authority.state.tickets.push('outstanding'),breakRev:()=>{broken=true;},loseBackup:()=>{late=true;},child:()=>{branch=id;},scans:()=>scans};
}
test('terminal purge preflight binds all exact typed prior versions, both configured holders and the live fence without writes',async()=>{
 const f=await fixture(true), result=await f.review();
 assert.equal(result.writes,false);assert.match(result.digest,/^[a-f0-9]{64}$/);
 assert.equal(JSON.stringify(result.basis.components),JSON.stringify([path]));
 assert.equal(result.basis.holders.length,4);assert.equal(f.scans(),4);
 assert.equal((await f.review()).digest,result.digest);
});
test('terminal purge preflight rejects a dirty scope, companions, prior legacy objects, partial backup or changed immutable revision',async()=>{
 for(const mode of ['detach','ticket','breakRev','loseBackup','child']){
   const f=await fixture(true);f[mode]();await assert.rejects(f.review(),/No further removals/);
 }
 const f=await fixture();await f.stage('/records/'+id+'.webm','e'.repeat(32),'audio');await assert.rejects(f.review(),/No further removals/);
 const seeded=await fixture();await seeded.stage(path,'e'.repeat(32),text(id),'archive');await assert.rejects(seeded.review(),/No further removals/);
});
