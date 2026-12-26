import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {webcrypto} from 'node:crypto';import {runInNewContext} from 'node:vm';
const codes=['generation-codec','dropbox'].map(s=>readFileSync(new URL(`../js/${s}.js`,import.meta.url),'utf8'));
const account='fixture-backup', epoch='a'.repeat(32);
function fixture({switchDuringSession=false,foreignHeader=false}={}){
  let live=account,saved,block=[];const log=[];
  const json=(v,status=200)=>new Response(JSON.stringify(v),{status});
  const U={remoteTransport:{fail:(kind,message)=>Object.assign(Error(message),{kind}),sleep:async()=>{},retryAfter:()=>1},
    session:{add(store){this.r=store;}},dbxAuth:{signedIn:()=>true,identity:()=>({id:live}),token:async()=> 'fixture-token'}};
  const fetch=async (address,opts)=>{
    const u=new URL(address);assert.equal(opts.method,'POST');log.push(u.pathname);
    if(u.hostname==='api.dropboxapi.com'){
      assert.match(u.pathname,/get_metadata$/);return saved?json(saved):json({error:{'.tag':'path',path:{'.tag':'not_found'}}},409);
    }
    assert.equal(u.hostname,'content.dropboxapi.com');assert.equal(opts.redirect,'error');
    const arg=JSON.parse(opts.headers['Dropbox-API-Arg']);
    if(u.pathname.endsWith('/download')) {assert.equal(arg.path,'rev:revision');return new Response(Buffer.concat(block),{headers:{'Dropbox-API-Result':JSON.stringify({...saved,path_lower:foreignHeader?'/other':saved.path_lower})}});}
    if(u.pathname.endsWith('/start')){block.push(Buffer.from(opts.body));if(switchDuringSession)live='different';return json({session_id:'session'});}
    assert.equal(arg.cursor.session_id,'session');assert.equal(arg.cursor.offset,Buffer.concat(block).length);
    block.push(Buffer.from(opts.body));
    if(u.pathname.endsWith('/append_v2'))return json({});
    assert.equal(arg.commit.mode['.tag'],'add');assert.equal(arg.commit.strict_conflict,true);assert.equal(arg.commit.autorename,false);
    saved={'.tag':'file',id:'file',path_lower:arg.commit.path,rev:'revision',size:Buffer.concat(block).length};return json(saved);
  };
  for(const code of codes)runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView,URL,fetch});
  return {U,log};
}
test('actual Dropbox generation backup add-only staged copies have exact independent byte readback',async()=>{
  const {U,log}=fixture(), input=new Uint8Array(9*1024*1024), logical='/records/clip.webm';input[9]=93;
  const found=await U.dbx.putGenerationBackup(account,epoch,'payload',logical,input,async()=>true);
  assert.equal(found.rev,'revision');assert.equal((await U.generationCodec.unpack(epoch,found.path,found.bytes)).bytes[9],93);
  assert.ok(log.some(p=>p.endsWith('/append_v2')));
  const before=log.filter(p=>p.includes('upload_session')).length;
  await U.dbx.putGenerationBackup(account,epoch,'payload',logical,input,async()=>true);assert.equal(log.filter(p=>p.includes('upload_session')).length,before);
});
test('Dropbox backup holds on mid-session sign-in change and independently rejects a crossed readback path',async()=>{
  let f=fixture({switchDuringSession:true});const raw=Uint8Array.of(1), logical='/notes/clip.json';
  await assert.rejects(f.U.dbx.putGenerationBackup(account,epoch,'payload',logical,raw,async()=>true),/account changed/);
  assert.equal(f.log.filter(p=>p.includes('upload_session')).length,1);
  f=fixture({foreignHeader:true});await assert.rejects(f.U.dbx.putGenerationBackup(account,epoch,'payload',logical,raw,async()=>true),/byte source was not verified/);
});
