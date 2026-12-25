import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
import { resolve,relative,isAbsolute } from 'node:path';
const base=new URL(process.env.BASE), previous=process.env.PREVIOUS_TREE, browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const c=await browser.newContext({serviceWorkers:'block'}), requests=[];
 await installPostEnrollmentFixture(c);
 await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===base.origin&&r.request().method()==='GET')return r.continue(); requests.push(u.hostname);return r.abort();});
 await c.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0'); localStorage.setItem('ultima.autobackup','off');
   for(const provider of ['od','dbx']){localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'fixture',exp:Date.now()+3600000}));localStorage.setItem('ultima.'+provider+'.account',JSON.stringify({email:provider+'@fixture.test'}));}
 });
 const n=await c.newPage();await n.goto(base.href);await n.locator('#signin.on').waitFor();
 await n.evaluate(async()=>{window.onlineEvents=0;window.addEventListener('online',()=>window.onlineEvents++);const U=Ultima;window.markerReads=0;for(const id of ['dbx','od']){const R=U.session.get(id);R.auth.identity=()=>({email:id+'@fixture.test'});await U.store.setMeta('account.'+id,{email:id+'@fixture.test'});R.api.meta=async()=>{window.markerReads++;throw Object.assign(new Error('synthetic offline'),{kind:'network'});};}});
 await c.setOffline(true);
 const data='data:audio/webm;base64,YXRl';
 await n.evaluate(async data=>{const U=Ultima;await U.audio.save('a03-old-offer',data,true);await U.audio.idle();await U.tree.createFromDraft('a03-old-offer',{title:'Older tab offer',a:{dur:1}});await U.tree.remove('a03-old-offer');},data);
 const read=async()=>n.evaluate(async()=>{const U=Ultima, row=await U.store.get('/nodes/a03-old-offer.json');return {deleted:JSON.parse(row.content).deleted,queue:(await U.store.queueAll()).map(x=>[x.nid,x.neverOffered,x.data])};});
 const holding=await read();assert.deepEqual(holding,{deleted:true,queue:[['a03-old-offer',1,data]]});
 const frozen=process.env.FROZEN==='1', cdp=frozen?await c.newCDPSession(n):null;
 if(frozen)await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
 await c.setOffline(false);if(!frozen)await n.waitForFunction(()=>window.onlineEvents>0);
 const old=await c.newPage();await old.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==base.origin||r.request().method()!=='GET')return r.abort();const path=resolve(previous,'.'+(u.pathname==='/'?'/index.html':u.pathname)),rel=relative(previous,path);if(!rel||rel.startsWith('..')||isAbsolute(rel))return r.abort();return r.fulfill({path}).catch(()=>r.fulfill({status:404}));});
 await old.goto(base.href);await old.locator('#signin.on').waitFor();
 const oldOffers=await old.evaluate(async data=>{
  const U=Ultima,o=U.session.get('od'),d=U.session.get('dbx'), offers=[];U.sync.isPaused=()=>false;
  o.api.upload=async()=>{offers.push('od failed');throw Object.assign(new Error('test lost upload acknowledgement'),{kind:'network'});};
  d.api.upload=async()=>{offers.push('dbx accepted');return {};};d.api.download=async()=>({text:data});
  await U.audio.flush();return offers.sort();
 },data);
 assert.deepEqual(oldOffers,['dbx accepted','od failed']);await old.close();
 if(!frozen)assert.deepEqual(await read(),holding,'exact older uploader had no provenance update');
 await c.setOffline(true);if(frozen){await cdp.send('Page.setWebLifecycleState',{state:'active'});await n.waitForFunction(()=>navigator.onLine===false);assert.deepEqual(await read(),holding);console.log('Frozen candidate had '+await n.evaluate(()=>window.onlineEvents)+' observed online events after resume.');}await n.goto(new URL('#/home',base).href);
 await n.locator('#signin').click();await n.getByRole('button',{name:'Settings',exact:true}).click();await n.getByRole('button',{name:'Delete',exact:true}).click();
 await n.getByRole('button',{name:'Restore',exact:true}).click();
 await n.getByText(/could not be verified|Verify and resume|Reconnect the original/).waitFor();assert.deepEqual(await read(),holding);
 assert.equal(await n.evaluate(()=>window.markerReads),1);assert.ok(requests.every(host=>host.endsWith('dropboxapi.com')||host==='graph.microsoft.com'),'any incidental synthetic requests were intercepted and aborted');
 console.log('Exact #310 old tab offered the fresh recording to both simulated providers, one accepted, queue and prior proof tag stayed. New tab saw online transition, did not trust persisted tag, paused Restore when offline again and preserved queued bytes.');
 await c.close();
}finally{await browser.close();}
