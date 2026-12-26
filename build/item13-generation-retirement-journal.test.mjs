import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const src=readFileSync(new URL('../js/generation-retirement-journal.js',import.meta.url),'utf8');
const scope={account:'fixture-account',root:'fixture-root',epoch:'a'.repeat(32),coordinator:'control-id',device:'b'.repeat(32)};
const subject='1'.repeat(64), origin='2'.repeat(64), permanent='3'.repeat(64), target='/ultima-g2-'+scope.epoch+'-'+'4'.repeat(64)+'.u2data';
const raw=['/ultima-trash-'+'5'.repeat(64)+'.marker',target,'immutable','rev','6'.repeat(64)];
const od=['od',scope.account,scope.root,...raw], dbx=['dbx','backup','backup-root',...raw];
const claim='c'.repeat(32), inventory='d'.repeat(64);
const proof={subject,origin,claim,inventory,rev:'before-interlock',cohort:[scope.device],components:['/nodes/fiction.json'],receipts:[[scope.device,'7'.repeat(64),'applied']],copies:[od,dbx]};
const marker=([provider,account,root,key,path,id,rev,digest])=>({provider,account,root,key,path,id,rev,digest,epoch:scope.epoch,origin});
const exact=(copy)=>({copy,immutableIdAbsent:true,pathAbsent:true});
function fixture(){
 const U={}, coordinator={read:async()=>state};
 let local=null, state={rev:proof.rev,state:{active:proof.cohort,retirement:null,weekly:{pending:{id:claim,device:scope.device,inventory}},tickets:[]}}, attached=true;
 const workspace={store:{workspaceCurrent:()=>attached,getMeta:async()=>structuredClone(local),changeGenerationDispatch:async(_,old,next,guard)=>{
  assert.equal(guard(),true);assert.equal(JSON.stringify(old),JSON.stringify(local));local=structuredClone(next);return local;
 }}};
 runInNewContext(src,{window:{Ultima:U},TextEncoder,crypto:webcrypto});
 return {newTab:()=>U.generationRetirementJournal.open(scope,workspace,coordinator,()=>attached),
  fence:s=>{state.state.retirement={device:scope.device,subject,cohort:proof.cohort,claim,journal:s.digest,frontierDigest:permanent};},
  close:s=>{state.state.retirement=null;state.state.lastRetired={claim,subject,journal:s.digest};},
  modify:f=>state=f(state), detach:()=>{attached=false;}, tamper:()=>{local.plan[6].reverse();}};
}
const frontier=async(s,paths,p)=>s===subject&&paths.join()===proof.components.join()&&p===permanent;
test('never exposes a removal before the exact permanent frontier is verified',async()=>{
 const f=fixture(), j=f.newTab();const pending=await j.stage(proof);f.fence(pending);
 await assert.rejects(j.prepareRemoval(od,frontier),/still held/);
 await assert.rejects(j.confirmFrontier('8'.repeat(64),frontier),/still held/);
 await j.confirmFrontier(permanent,frontier);
 await assert.rejects(j.prepareRemoval(dbx,frontier),/still held/);
 const allowed=await j.prepareRemoval(od,frontier);await assert.rejects(allowed(marker(dbx),'delete'),/still held/);
 assert.equal(await allowed(marker(od),'before'),true);
 const raced=await Promise.allSettled([allowed(marker(od),'delete'),allowed(marker(od),'delete')]);
 assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(await allowed(marker(od),'readback'),true);
 await assert.rejects(j.prepareRemoval(dbx,frontier),/still held/);
});
test('resume never re-exposes an uncertain removal and only advances on exact independent absence',async()=>{
 const f=fixture();let j=f.newTab();const pending=await j.stage(proof);f.fence(pending);await j.confirmFrontier(permanent,frontier);
 const oldPermit=await j.prepareRemoval(od,frontier);
 j=f.newTab();await assert.rejects(j.prepareRemoval(od,frontier),/still held/);
 await assert.rejects(j.confirmAbsence(od,frontier,async copy=>({...exact(copy),immutableIdAbsent:false})),/still held/);
 await assert.rejects(j.confirmAbsence(dbx,frontier,exact),/still held/);
 assert.equal((await j.pending()).inFlight,0);
 await j.confirmAbsence(od,frontier,exact);await assert.rejects(oldPermit(marker(od),'delete'),/still held/);
 await assert.rejects(j.settled(frontier),/still held/);
 await j.prepareRemoval(dbx,frontier);await j.confirmAbsence(dbx,frontier,exact);
 await assert.rejects(j.acknowledgeClosed(),/still held/);
 assert.deepEqual(JSON.parse(JSON.stringify(await j.settled(frontier))),{subject,claim,journal:pending.digest,frontierDigest:permanent,permanentFrontier:true,allCopiesIndependentlyConfirmed:true,durableJournal:true});
 f.close(pending);j=f.newTab();assert.equal(await j.acknowledgeClosed(),true);assert.equal(await j.pending(),null);
});
test('cohort, ticket, frontier and local plan drift stop a previously issued callback',async()=>{
 for(const mutate of [f=>f.modify(s=>({state:{...s.state,active:[]}})), f=>f.modify(s=>({state:{...s.state,tickets:['unsettled']}})), f=>f.detach(), f=>f.tamper()]){
  const f=fixture(), j=f.newTab();const pending=await j.stage(proof);f.fence(pending);await j.confirmFrontier(permanent,frontier);
  const permit=await j.prepareRemoval(od,frontier);mutate(f);await assert.rejects(permit(marker(od),'delete'),/still held/);
 }
});
