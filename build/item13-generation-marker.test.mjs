import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const codes=['generation-codec','generation-marker','generation-purge-plan','onedrive','dropbox'].map(s=>readFileSync(new URL(`../js/${s}.js`,import.meta.url),'utf8'));
const key='/ultima-trash-'+'a'.repeat(64)+'.marker', epoch='b'.repeat(32), owner='c'.repeat(32), origin='d'.repeat(64);
async function fixture({action='purge',replacement=false,refused=false,dropResponse=false,ambiguous=false,payload=false,residualPath=false,crossedRead=false}={}) {
 let live={od:true,dbx:true}, packet, changed=false;
 const logical='/nodes/fixtureborn1.json', root='folder-id', account='owner', backup='backup', read=[], deletes=[];
 const json=(val,status=200)=>new Response(JSON.stringify(val),{status});
 const notfound=()=>json({error:{'.tag':'path',path:{'.tag':'not_found'}}},409);
 const metadata=kind=>kind==='od'?{id:crossedRead?'foreign-item':'drive-item',eTag:changed?'e2':'e1',file:{},name:packet.path.slice(1),parentReference:{id:root},size:packet.bytes.length}:
   {'.tag':'file',id:crossedRead?'id:foreign':'id:dbx-item',rev:'a'.repeat(10),path_lower:packet.path,size:packet.bytes.length};
 const fetch=async (address,opt)=>{
   const u=new URL(address), path=decodeURIComponent(u.pathname);
   if(u.hostname==='graph.microsoft.com') {
     if(path.endsWith('/approot'))return json({id:root,folder:{}});
     if(opt.method==='DELETE'){
       assert.equal(path,'/v1.0/me/drive/items/drive-item');assert.equal(opt.headers['If-Match'],'e1');deletes.push('od');
       if(replacement){changed=true;return json({},412);}if(refused)return json({},412);assert.ok(live.od);live.od=false;if(ambiguous)return json({},503);if(dropResponse)throw Error('fixture lost response');return new Response(null,{status:204});
     }
     if(!live.od&&(!residualPath||!path.includes(':'+packet.path+':')))return json({},404);
     if(path.endsWith('/content')){read.push('od');return new Response(packet.bytes);}
     assert.ok(path.includes(':'+packet.path+':')||path.endsWith('/items/drive-item'));return json(metadata('od'));
   }
   if(u.hostname==='api.dropboxapi.com') {
     const body=JSON.parse(opt.body);
     if(path.endsWith('/delete_v2')) {
       assert.equal(body.path,'id:dbx-item');assert.equal(body.parent_rev,'a'.repeat(10));deletes.push('dbx');
       if(replacement)return json({error:{'.tag':'path_lookup',path_lookup:{'.tag':'conflict'}}},409);
       assert.ok(live.dbx);live.dbx=false;if(ambiguous)return json({},429);if(dropResponse)throw Error('fixture lost response');return json({metadata:metadata('dbx')});
     }
     assert.ok([packet.path,'id:dbx-item'].includes(body.path));return live.dbx||residualPath&&body.path===packet.path?json(metadata('dbx')):notfound();
   }
   assert.equal(u.hostname,'content.dropboxapi.com');read.push('dbx');return new Response(packet.bytes,{headers:{'Dropbox-API-Result':JSON.stringify(metadata('dbx'))}});
 };
 const auth=id=>({signedIn:()=>true,identity:()=>({id}),token:async()=> 'fixture-token'});
 const U={session:{add(){}},fileSizePolicy:{},odAuth:auth(account),dbxAuth:auth(backup),
   remoteTransport:{fail:(kind,msg)=>Object.assign(Error(msg),{kind}),sleep:async()=>{},retryAfter:()=>0}};
 for(const code of codes)runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch});
 const actualKey=payload?U.generationCodec.versionedKey(logical,owner):key;
 packet=await U.generationCodec.pack(epoch,payload?'versioned-payload':'marker',actualKey,new TextEncoder().encode(JSON.stringify({v:2,epoch,action,owner,origin})));
 const {digest}=await U.generationCodec.unpack(epoch,packet.path,packet.bytes), core={epoch,key:actualKey,owner,origin,digest,path:packet.path,logical,size:packet.bytes.length};
 return {U,read,deletes,live,od:{...core,provider:'od',root,account,id:'drive-item',rev:'e1'},
   dbx:{...core,provider:'dbx',root:backup,account:backup,id:'id:dbx-item',rev:'a'.repeat(10)}};
}
test('typed purge marker removals verify exact bytes and use provider ID plus revision',async()=>{
 const f=await fixture(), check=async()=>true;
 assert.equal((await f.U.od.retireGenerationPurgeMarker(f.od,check)).removed,true);
 assert.equal((await f.U.dbx.retireGenerationPurgeMarker(f.dbx,check)).removed,true);
 assert.deepEqual(f.read,['od','dbx']);assert.deepEqual(f.deletes,['od','dbx']);assert.deepEqual(f.live,{od:false,dbx:false});
});
test('restore, legacy, different exact body or revised provider marker is kept',async()=>{
 const allow=async()=>true;
 let f=await fixture({action:'restore'});
 await assert.rejects(f.U.od.retireGenerationPurgeMarker(f.od,allow),/not verified/);
 await assert.rejects(f.U.dbx.retireGenerationPurgeMarker(f.dbx,allow),/not verified/);assert.deepEqual(f.deletes,[]);
 f=await fixture();
 await assert.rejects(f.U.od.retireGenerationPurgeMarker({...f.od,path:key},allow),/not verified/);
 await assert.rejects(f.U.dbx.retireGenerationPurgeMarker({...f.dbx,origin:'f'.repeat(64)},allow),/not verified/);assert.deepEqual(f.deletes,[]);
 f=await fixture({replacement:true});
 await assert.rejects(f.U.od.retireGenerationPurgeMarker(f.od,allow));
 await assert.rejects(f.U.dbx.retireGenerationPurgeMarker(f.dbx,allow));assert.deepEqual(f.live,{od:true,dbx:true});
});


test('a witnessed OneDrive 412 reports no effect only with the same exact original',async()=>{
 const f=await fixture({refused:true});
 const result=await f.U.od.retireGenerationPurgeMarker(f.od,async()=>true);
 assert.equal(result.removed,false);assert.equal(result.refused,412);assert.equal(result.rev,f.od.rev);assert.equal(f.live.od,true);
 assert.deepEqual(f.deletes,['od']);
});
test('unknown or throttled deletion outcomes are not retried; a separate exact read confirms actual absence',async()=>{
 const check=async()=>true;
 for(const settings of [{dropResponse:true},{ambiguous:true}]){
  const f=await fixture(settings);
  assert.equal(await f.U.od.confirmGenerationMarkerAbsent(f.od,check),false);
  assert.equal(await f.U.dbx.confirmGenerationMarkerAbsent(f.dbx,check),false);
  await assert.rejects(f.U.od.retireGenerationPurgeMarker(f.od,check));
  await assert.rejects(f.U.dbx.retireGenerationPurgeMarker(f.dbx,check));
  assert.deepEqual(f.deletes,['od','dbx']);
  assert.equal(await f.U.od.confirmGenerationMarkerAbsent(f.od,check),true);
  assert.equal(await f.U.dbx.confirmGenerationMarkerAbsent(f.dbx,check),true);
  assert.deepEqual(f.deletes,['od','dbx'],'readback never dispatches');
 }
});

test('actual terminal holder adapters conditionally remove only exact typed versioned payloads, then verify both provider ID and path',async()=>{
 const allow=async()=>true, f=await fixture({payload:true});
 for(const k of ['od','dbx'])assert.equal(await f.U[k].purgeGenerationHolder(f[k],allow),true);
 assert.deepEqual(f.deletes,['od','dbx']);assert.deepEqual(f.read,['od','dbx']);
 for(const changes of [{},{payload:true,crossedRead:true},{payload:true,replacement:true},{payload:true,residualPath:true}]){
   const g=await fixture(changes);
   for(const k of ['od','dbx'])await assert.rejects(g.U[k].purgeGenerationHolder(g[k],allow));
   if(changes.replacement||changes.residualPath)assert.deepEqual(g.deletes,['od','dbx']);else assert.deepEqual(g.deletes,[]);
   for(const k of ['od','dbx']){
     if(changes.payload)assert.equal(await g.U[k].confirmGenerationHolderAbsent(g[k],allow),false);
   }
 }
});
test('terminal holder wire recovery is read-only after a lost reply or throttle and never reissues DELETE',async()=>{
 for(const condition of [{dropResponse:true},{ambiguous:true}]){
   const f=await fixture({payload:true,...condition}), allow=async()=>true;
   for(const k of ['od','dbx'])await assert.rejects(f.U[k].purgeGenerationHolder(f[k],allow));
   for(const k of ['od','dbx'])assert.equal(await f.U[k].confirmGenerationHolderAbsent(f[k],allow),true);
   assert.deepEqual(f.deletes,['od','dbx']);
 }
});
