/* Normal Dropbox list_folder continuation results, intercepted entirely in Chromium. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const BASE=new URL(process.env.BASE||'http://127.0.0.1:8984/');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const keys=['/nodes/left.json','/nodes/recreated.json','/nodes/archive/cut.json','/nodes/archive/return.json'];
const A=keys[0],B=keys[1],C=keys[2],D=keys[3];
const file=(path,rev)=>({'.tag':'file',path_display:path,rev,server_modified:'2026-12-19T01:00:00Z'}), gone=path=>({'.tag':'deleted',path_lower:path});
const first=[file(A,'old-update'),gone(B),file(C,'old-in-folder')];
const second=[gone('/nodes/archive'),gone(A.toUpperCase()),file(B,'recreated'),file(D,'recreated-child')];
const remote=new Map([[B,'recreated'],[D,'recreated-child']]);
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type, Dropbox-API-Arg','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Expose-Headers':'Dropbox-API-Result'};
const cursors=[],downloads=[],unexpected=[];let refusePage2=true;
try{
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url());
  if(url.origin===BASE.origin && req.method()==='GET')return r.continue();
  if(!['api.dropboxapi.com','content.dropboxapi.com'].includes(url.hostname)){unexpected.push(url.hostname);return r.abort();}
  if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:cors});
  const send=(json,status=200)=>r.fulfill({status,headers:{...cors,'Content-Type':'application/json'},body:JSON.stringify(json)});
  if(url.pathname==='/2/users/get_current_account')return send({account_id:'synthetic-account',email:'fixture@example.invalid',name:{display_name:'Fixture'}});
  if(url.pathname==='/2/files/list_folder/continue'){
   const {cursor}=JSON.parse(req.postData());cursors.push(cursor);
   if(cursor==='start')return send({cursor:'p2',has_more:true,entries:first});
   if(cursor==='p2')return refusePage2?send({error_summary:'synthetic temporary failure'},500):send({cursor:'done',has_more:false,entries:second});
   if(cursor==='done')return send({cursor:'done',has_more:false,entries:[]});
  }
  if(url.pathname==='/2/files/download'){
   const path=JSON.parse(req.headers()['dropbox-api-arg']).path;downloads.push(path);
   if(!remote.has(path))return send({error_summary:'path/not_found'},409);
   const id=path.split('/').at(-1).slice(0,-5);
   return r.fulfill({status:200,headers:{...cors,'Content-Type':'application/octet-stream','Dropbox-API-Result':JSON.stringify({rev:remote.get(path)})},body:JSON.stringify({v:1,id,title:remote.get(path),parent:null,deleted:false,order:0})});
  }
  unexpected.push(url.pathname);return send({error_summary:'unexpected fixture request'},500);
 });
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.dbx.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));localStorage.setItem('ultima.dbx.account',JSON.stringify({id:'synthetic-account',email:'fixture@example.invalid'}));});
 const p=await ctx.newPage();await p.goto(BASE.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async keys=>{
  const U=Ultima; await U.store.clear();U.runSync=()=>Promise.resolve();
  for(const path of keys){const id=path.split('/').at(-1).slice(0,-5);await U.store.put({path,content:JSON.stringify({v:1,id,title:'old '+id,parent:null,order:0,deleted:false}),v:1,revs:{dbx:'old',od:'onedrive-'+id},sv:{dbx:1,od:1},deleted:false,dirty:false});}
  await U.store.setMeta('account.dbx',{id:'synthetic-account',email:'fixture@example.invalid'});await U.store.setMeta('cursor.dbx','start');
 },keys);
 const cycle=()=>p.evaluate(async keys=>{
  const U=Ultima;await U.sync.run();const rows=await Promise.all(keys.map(k=>U.store.get(k)));
  return {cursor:await U.store.getMeta('cursor.dbx'),rows:rows.map(r=>r?r.revs.dbx||'local':null),copies:rows.map(r=>r&&[r.revs.od,r.content]),phase:U.sync.status.phase};
 },keys);
 const partialNetwork=await cycle();assert.equal(partialNetwork.cursor,'start');assert.deepEqual(partialNetwork.rows,keys.map(()=> 'old'));assert.deepEqual(downloads,[]);
 refusePage2=false;
 if(process.env.BASELINE){
  const baseline=await cycle();assert.equal(baseline.cursor,'done');assert.equal(baseline.rows[0],'old');assert.equal(baseline.rows[2],'old');
  console.log(JSON.stringify({partialNetwork,baseline,cursors,downloads}));
 }else{
  await p.evaluate(path=>{const U=Ultima,original=U.store.mutateFile;window.fixtureRestore=()=>{U.store.mutateFile=original;};U.store.mutateFile=async function(patchPath,update){if(patchPath===path)throw new Error('Synthetic interrupted local delete');return original(patchPath,update);};},A);
  const partialLocal=await cycle();assert.equal(partialLocal.cursor,'start');assert.equal(partialLocal.rows[0],'old');
  await p.evaluate(()=>window.fixtureRestore());
  const complete=await cycle();assert.equal(complete.cursor,'done');assert.deepEqual(complete.rows,['local','recreated','local','recreated-child']);
  for(const i of [0,2])assert.deepEqual(complete.copies[i],partialNetwork.copies[i],
    'Dropbox-site deletion must preserve the exact local bytes and known OneDrive revision');
  assert.deepEqual(cursors,['start','p2','start','p2','start','p2']);
  assert.deepEqual([...downloads].sort(),[B,D].sort());
  console.log(JSON.stringify({partialNetwork,partialLocal,complete,cursors,downloads}));
 }
 assert.deepEqual(unexpected,[]);
}finally{await browser.close();}
