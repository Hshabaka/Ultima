import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const script=readFileSync(new URL('../js/onedrive-auth.js',import.meta.url),'utf8');
const token='ultima.od.token', account='ultima.od.account', pkce='ultima.od.pkce';
const t0={access:'local-fixture-access-a',refresh:'local-fixture-refresh-a',exp:Date.now()+3600000};
const a={id:'test:account-a',email:'a@example.test',name:'A'};
const local=source=>{const map=new Map(source);return { getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k) };};
function fixture({prior = t0, priorAccount = a, answer, failed = false}={}){
  const Ultima={}, localStorage=local([[token,JSON.stringify(prior)],[account,JSON.stringify(priorAccount)]]);
  const sessionStorage=local([[pkce,JSON.stringify({v:'local-fixture',s:'local-fixture-state'})]]);
  const location={origin:'https://ultima.test',pathname:'/',search:'?code=local-fixture-code&state=local-fixture-state'};
  const calls=[];
  const fetch=async (url,opts)=>{
    assert.equal(new URL(url).hostname,'login.microsoftonline.com');
    calls.push(opts.body.get('grant_type'));
    return {ok:!failed,status:failed?400:200,json:async()=>answer};
  };
  const ctx={window:{Ultima},localStorage,sessionStorage,location,history:{replaceState(){}},URLSearchParams,fetch,atob,AbortSignal};
  runInNewContext(readFileSync(new URL('../js/remotes.js',import.meta.url),'utf8'),ctx);
  runInNewContext(script,ctx);
  return {auth:Ultima.odAuth,localStorage,calls};
}

test('A17: a new sign-in without identity pauses instead of using a previous account',async()=>{
  const {auth,localStorage,calls}=fixture({answer:{access_token:'local-fixture-access-b',refresh_token:'local-fixture-refresh-b'}});
  assert.equal(await auth.finishLogin(),'ok');
  assert.equal(auth.signedIn(),true,'local editing remains available');
  assert.equal(auth.identity(),null);
  assert.equal(auth.identityUnverified(),true);
  assert.equal(await auth.token(),null,'provider writes and reads cannot start');
  assert.equal(auth.fresh(),false);
  assert.equal(localStorage.getItem(account),null);
  assert.deepEqual(JSON.parse(localStorage.getItem(token)),{account:null},'older tabs cannot find either provider credential');
  assert.deepEqual(calls,['authorization_code']);
});

test('A17: a refresh without identity retains only the account already bound to that token chain',async()=>{
  const {auth,localStorage,calls}=fixture({prior:{...t0,account:a},priorAccount:{id:'stale-legacy',email:'wrong@example.test'},answer:{access_token:'local-fixture-refreshed'}});
  assert.equal(await auth.token(true),'local-fixture-refreshed');
  assert.equal(auth.identity().id,a.id);
  assert.equal(JSON.parse(localStorage.getItem(token)).account.id,a.id);
  assert.deepEqual(calls,['refresh_token']);
});

test('A17: a refused sign-in leaves the prior verified identity and token unchanged',async()=>{
  const {auth,calls}=fixture({failed:true});
  assert.equal(await auth.finishLogin(),'failed');
  assert.equal(auth.identity().id,a.id);
  assert.equal(await auth.token(),t0.access);
  assert.deepEqual(calls,['authorization_code']);
});

test('A17: signing in again records an id from oid, and from sub when oid is absent',async()=>{
  const idt=claims=>({access_token:'local-fixture-access-c',refresh_token:'local-fixture-refresh-c',id_token:'x.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.y'});
  const withOid=fixture({answer:idt({oid:'fixture-oid',tid:'fixture-tid',name:'Fixture',preferred_username:'fixture@example.test'})});
  assert.equal(await withOid.auth.finishLogin(),'ok');
  assert.equal(withOid.auth.identity().id,'fixture-tid:fixture-oid');
  assert.equal(withOid.auth.identity().email,'fixture@example.test');
  const withSub=fixture({answer:idt({sub:'fixture-sub',name:'Fixture',preferred_username:'fixture@example.test'})});
  assert.equal(await withSub.auth.finishLogin(),'ok');
  assert.equal(withSub.auth.identity().id,'sub:fixture-sub','sub is the fallback when oid is absent');
  assert.equal(withSub.auth.identityUnverified(),false);
  assert.equal(await withSub.auth.token(),'local-fixture-access-c','provider writes can start after the id is recorded');
});
