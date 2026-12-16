import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
const script = n => readFileSync(new URL(`../js/${n}.js`, import.meta.url), 'utf8');
const J = o => JSON.stringify(o);
function make(fetchImpl) {
  const Ultima = {}; const store = new Map();
  const ls = { getItem:k=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:k=>store.delete(k) };
  const ctx = { window:{Ultima,__ULTIMA_SINGLE_FILE__:true}, localStorage:ls, sessionStorage:ls,
    location:{protocol:'file:',origin:'null',pathname:'/C:/Ultima.html',search:''}, history:{replaceState(){}},
    crypto:webcrypto, TextEncoder, URLSearchParams, URL, atob, btoa, fetch:fetchImpl, console };
  ctx.window.crypto = webcrypto;
  runInNewContext(script('onedrive-auth'), ctx);
  return {U:Ultima, ls};
}
const idt = () => { const b=o=>Buffer.from(J(o)).toString('base64url'); return b({alg:'none'})+'.'+b({oid:'oid1',tid:'tid1',name:'H',email:'h@example.test'})+'.x'; };
test('file auth: pasted localhost address parsing is strict', () => {
  const {U}=make(async()=>{throw new Error('no')});
  const p=U.odAuth._test.parsePasted;
  assert.deepEqual({...p('http://localhost/ultima-auth?code=abc123&state=xyz')},{code:'abc123',state:'xyz'});
  assert.equal(p('https://evil.example/?code=abc'),null);
  assert.equal(p('http://localhost/other?code=abc'),null);
  assert.deepEqual({...p('http://localhost/ultima-auth?error=access_denied')},{error:'access_denied'});
  assert.equal(U.odAuth._test.FILE_REDIRECT,'http://localhost/ultima-auth');
});
test('file auth: manual code exchange stores token in browser storage only, state checked', async () => {
  let body=null;
  const {U,ls}=make(async(url,opt)=>{ body=new URLSearchParams(opt.body);
    return {ok:true,json:async()=>({access_token:'acc',refresh_token:'ref',expires_in:3600,id_token:idt()})}; });
  U.odAuth._test.setPending('verifier-1','state-1');
  await assert.rejects(()=>U.odAuth._test.completeManual('http://localhost/ultima-auth?code=c1&state=wrong'),/older sign-in/);
  await U.odAuth._test.completeManual('http://localhost/ultima-auth?code=c1&state=state-1');
  assert.equal(body.get('grant_type'),'authorization_code');
  assert.equal(body.get('redirect_uri'),'http://localhost/ultima-auth');
  assert.equal(body.get('code_verifier'),'verifier-1');
  assert.equal(U.odAuth.signedIn(),true);
  assert.equal(U.odAuth.identity().email,'h@example.test');
  assert.equal(U.odAuth.renewalEstimate(),null,'file refresh token is not on SPA 24h clock');
  await U.odAuth.logout();
  assert.equal(U.odAuth.signedIn(),false);
  assert.equal(ls.getItem('ultima.od.token'),null);
});
