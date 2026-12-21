/* Both providers run in one app instance with ordinary disposable credentials and no network. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
const script=name=>readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8');
const keys={dbx:'ultima.dbx.token',od:'ultima.od.token'};
function harness(replies={dbx:200,od:200}){
 const Ultima={}, saved=new Map(), calls=[], historyCalls=[], randomCalls=[];
 const location={origin:'https://fixture.test',pathname:'/app/',search:'',href:'https://fixture.test/app/'};
 const generate=a=>{randomCalls.push(a.length);a.fill(randomCalls.length);return a;};
 const stores={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
 for(const id of ['dbx','od'])stores.setItem(keys[id],JSON.stringify({access:id+'-prior',refresh:id+'-refresh',exp:Date.now()-1000,...(id==='od'?{account:{id:'fixture-account',email:'fixture@example.test'},signedInAt:1700000000000}:{})}));
 const context={window:{Ultima},localStorage:stores,sessionStorage:stores,location,history:{replaceState:(...a)=>historyCalls.push(a)},URLSearchParams,TextEncoder,btoa,crypto:{getRandomValues:generate,subtle:{digest:async(algorithm,bytes)=>{assert.equal(algorithm,'SHA-256');return createHash('sha256').update(bytes).digest();}}},AbortSignal:{timeout:ms=>({ms})},fetch:async(url,req)=>{
  const id={'api.dropboxapi.com':'dbx','login.microsoftonline.com':'od'}[new URL(url).hostname];
  assert.ok(id,'only the mocked provider endpoint is expected');
  calls.push({id,url,path:new URL(url).pathname,method:req.method,type:req.headers['Content-Type'],timeout:req.signal.ms,grant:req.body.get('grant_type'),ref:req.body.get('refresh_token'),scope:req.body.get('scope')});
  const result=replies[id];
  if(result==='offline')throw new Error('Synthetic offline');
  return {ok:result===200,status:result,json:async()=>({access_token:id+'-renewed',expires_in:3600})};
 }};
 for(const name of ['remotes','auth','onedrive-auth'])runInNewContext(script(name),context);
 return {Ultima,stores,calls,location,historyCalls,randomCalls};
}

test('C14: a shared transport still separates provider forms and the local refresh queues',async()=>{
 const {Ultima,stores,calls}=harness();
 assert.deepEqual(await Promise.all([Ultima.dbxAuth.token(true),Ultima.dbxAuth.token(true),Ultima.odAuth.token(true),Ultima.odAuth.token(true)]),['dbx-renewed','dbx-renewed','od-renewed','od-renewed']);
 assert.equal(calls.length,2,'each provider deduplicates only its own refreshes');
 for(const c of calls){assert.deepEqual([c.method,c.type,c.timeout,c.grant,c.ref],['POST','application/x-www-form-urlencoded',8000,'refresh_token',c.id+'-refresh']);}
 assert.deepEqual(calls.map(c=>[c.path,c.scope]),[['/oauth2/token',null],['/common/oauth2/v2.0/token','openid profile email offline_access Files.ReadWrite.AppFolder']]);
 assert.equal(JSON.parse(stores.getItem(keys.dbx)).access,'dbx-renewed');
 const od=JSON.parse(stores.getItem(keys.od));assert.equal(od.access,'od-renewed');assert.equal(od.account.id,'fixture-account');assert.equal(od.signedInAt,1700000000000);
});

test('C14: provider-specific sign-in messages, server errors and offline outcomes stay distinct',async()=>{
 for(const [replies,expected] of [[{dbx:400,od:401},[['auth','Dropbox sign-in expired'],['auth','OneDrive sign-in expired']]],[{dbx:429,od:503},[['server','token 429'],['server','token 503']]],[{dbx:'offline',od:'offline'},[['network','No connection'],['network','No connection']]]]){
  const {Ultima,stores,calls}=harness(replies),prior=Object.values(keys).map(stores.getItem);
  const states=await Promise.allSettled([Ultima.dbxAuth.token(true),Ultima.odAuth.token(true)]);
  assert.deepEqual(states.map(s=>[s.status,s.reason?.kind,s.reason?.message]),expected.map(e=>['rejected',...e]));
  assert.deepEqual(Object.values(keys).map(stores.getItem),prior);
  assert.equal(calls.length,2);
 }
});

test('C14: malformed local auth JSON does not trigger a provider call',async()=>{
 const {Ultima,stores,calls}=harness();
 stores.setItem(keys.dbx,'not JSON');stores.setItem(keys.od,'not JSON');
 assert.deepEqual(await Promise.all([Ultima.dbxAuth.token(true),Ultima.odAuth.token(true)]),[null,null]);
 assert.deepEqual([Ultima.dbxAuth.signedIn(),Ultima.odAuth.signedIn(),calls.length],[false,false,0]);
});


test('C14: both local authorization starts preserve their exact provider URLs and isolated session state',async()=>{
 const {Ultima,stores,location,historyCalls,calls,randomCalls}=harness();
 for(const [i,id] of ['dbx','od'].entries()){
  await Ultima[id+'Auth'].login();
  const url=new URL(location.href), query=url.searchParams;
  assert.equal(url.origin+url.pathname,id==='dbx'?'https://www.dropbox.com/oauth2/authorize':'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  const persisted=JSON.parse(stores.getItem('ultima.'+id+'.pkce'));
  const verifier=Buffer.alloc(48,1+i*2).toString('base64url');
  const state=Buffer.alloc(16,2+i*2).toString('base64url');
  assert.deepEqual(persisted,{v:verifier,s:state});
  assert.equal(query.get('state'),state);
  assert.equal(query.get('redirect_uri'),'https://fixture.test/app/');
  assert.equal(query.get('response_type'),'code');
  assert.equal(query.get('code_challenge_method'),'S256');
  assert.equal(query.get('code_challenge'),createHash('sha256').update(verifier).digest('base64url'));
  assert.equal(query.get('token_access_type'),id==='dbx'?'offline':null);
  assert.equal(query.get('response_mode'),id==='od'?'query':null);
  assert.equal(query.get('prompt'),id==='od'?'select_account':null);
 }
 assert.deepEqual(randomCalls,[48,16,48,16]);
 assert.equal(calls.length,0);
 assert.equal(historyCalls.length,0);
});

test('C14: a callback only consumes its own valid state; denial leaves both prior sessions alone',async()=>{
 const {Ultima,stores,location,historyCalls,calls}=harness();
 const prior=Object.values(keys).map(stores.getItem);
 stores.setItem('ultima.dbx.pkce',JSON.stringify({v:'demo-dbx',s:'state-dbx'}));
 stores.setItem('ultima.od.pkce',JSON.stringify({v:'demo-od',s:'state-od'}));
 assert.equal(await Ultima.odAuth.finishLogin(),'none');
 location.search='?error=user_cancelled&state=state-od';
 assert.equal(await Ultima.dbxAuth.finishLogin(),'none');
 assert.equal(historyCalls.length,0);
 assert.equal(await Ultima.odAuth.finishLogin(),'failed');
 assert.equal(stores.getItem('ultima.od.pkce'),null);
 assert.deepEqual(JSON.parse(stores.getItem('ultima.dbx.pkce')),{v:'demo-dbx',s:'state-dbx'});
 assert.deepEqual(historyCalls,[[null,'','/app/']]);
 assert.deepEqual(Object.values(keys).map(stores.getItem),prior);
 assert.equal(calls.length,0);
});
