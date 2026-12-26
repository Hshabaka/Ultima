import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../js/onedrive.js',import.meta.url),'utf8');
const now=Date.UTC(2026,11,26,15,20), known=new Date(now).toUTCString(), account='account', root='root-id', id='item-id';
function setup({date=known,item=id,parent=root}={}){
 let actor=account, requests=[];
 const U={fileSizePolicy:{},remoteTransport:{fail:(kind,msg)=>Object.assign(Error(msg),{kind})},session:{add(){}},
   odAuth:{identity:()=>({id:actor}),signedIn:()=>true,token:async()=> 'fixture-token'}};
 const fetch=async(address,opt)=>{
  const u=new URL(address);assert.equal(u.origin,'https://graph.microsoft.com');assert.equal(opt.cache,'no-store');
  assert.equal(opt.headers.Authorization,'Bearer fixture-token');requests.push(u.pathname);
  if(u.pathname.endsWith('/approot'))return Response.json({id:root,folder:{}});
  assert.ok(u.pathname.endsWith('/items/'+id));
  return Response.json({id:item,parentReference:{id:parent},file:{}},{headers:date?{Date:date}:{}});
 };
 runInNewContext(source,{window:{Ultima:U},Date,URL,fetch});
 return {U,requests,switchAccount:()=>{actor='other';}};
}
test('weekly timing requires a browser-readable exact provider Date for the designated item and scope',async()=>{
 const check=async()=>true;
 const f=setup();assert.equal(await f.U.od.generationProviderTime(account,root,id,check),now);
 const folder='/v1.0/me/drive/special/approot';
 assert.deepEqual(f.requests,[folder,folder,'/v1.0/me/drive/items/item-id',folder,folder]);
 for(const options of [{date:null},{date:'invalid'},{item:'other'},{parent:'other'}]){
  await assert.rejects(setup(options).U.od.generationProviderTime(account,root,id,check),/clock is unavailable/);
 }
 let checked=0;
 await assert.rejects(f.U.od.generationProviderTime(account,root,id,async()=>{if(++checked===1)f.switchAccount();return true;}),/scope changed|account or app folder changed/);
});
