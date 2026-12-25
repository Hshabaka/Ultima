import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 for(const kind of ['plain-local','never-offered','legacy-ambiguous','attempted-unknown','previously-offered-complete','reconnect-during-commit']){
  const c=await browser.newContext({serviceWorkers:'block'}), requests=[];
  await installPostEnrollmentFixture(c);
  try {
   await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===base.origin&&r.request().method()==='GET')return r.continue();requests.push(u.hostname);return r.abort();});
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',exp:Date.now()+3600000}));localStorage.setItem('ultima.od.account',JSON.stringify({email:'fixture@example.test'}));});
   const p=await c.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
   await p.evaluate(async()=>{const U=Ultima;const R=U.session.get('od');R.auth.identity=()=>({email:'fixture@example.test'});await U.store.setMeta('account.od',{email:'fixture@example.test'}); window.providerOffers=0; window.verificationCalls=0; R.api.meta=async()=>{window.verificationCalls++;throw Object.assign(new Error('Synthetic offline verification'),{kind:'network'});};});
   const data='data:audio/webm;base64,YXRl';await c.setOffline(true);
   await p.evaluate(async ({kind,data})=>{const U=Ultima, id='proof';
    if(kind==='legacy-ambiguous')await U.store.addQueue({nid:id,data});
    else if(kind!=='plain-local'){await U.audio.save(id,data,true);await U.audio.idle();}
    await U.tree.createFromDraft(id,{title:'Synthetic playback',a:kind==='plain-local'?null:{dur:1}});await U.tree.remove(id);
   },{kind,data});
   if(kind.startsWith('attempted') || kind.startsWith('previously')){
     await c.setOffline(false);
     await p.evaluate(async ({kind,data})=>{const U=Ultima,R=U.session.get('od');R.api.upload=async()=>{window.providerOffers++;if(kind==='attempted-unknown')throw Object.assign(new Error('Synthetic lost upload acknowledgement'),{kind:'network'});return {};};R.api.download=async()=>({text:data});await U.audio.flush();}, {kind,data});
     await c.setOffline(true);
   }
   const initial=await p.evaluate(async()=>({offers:window.providerOffers,queue:(await Ultima.store.queueAll()).map(x=>[x.nid,x.neverOffered||null,x.data])}));
   await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Delete',exact:true}).click();
   if(kind==='reconnect-during-commit')await p.evaluate(()=>{const U=Ultima, original=U.data.restoreReviewedTrash;U.data.restoreReviewedTrash=async(...args)=>{await new Promise(r=>window.finishOfflineCommit=r);return original(...args);};});
   await p.locator('.brow').filter({hasText:'Synthetic playback'}).getByRole('button',{name:'Restore',exact:true}).click();
   if(kind==='reconnect-during-commit'){
     await p.waitForFunction(()=>typeof window.finishOfflineCommit==='function');
     await p.evaluate(()=>{window.sawReconnect=0;window.addEventListener('online',()=>window.sawReconnect++);});
     await c.setOffline(false);await p.waitForFunction(()=>window.sawReconnect>0);await c.setOffline(true);
     await p.evaluate(()=>window.finishOfflineCommit());
   }
   let done=false; for(let i=0;i<90&&!done;i++){ done=await p.evaluate(async()=>{const r=await Ultima.store.get('/nodes/proof.json');return JSON.parse(r.content).deleted===false||Array.from(document.querySelectorAll('[role=status]')).some(e=>/could not be verified|Verify and resume|Reconnect the original|No pages were restored/.test(e.textContent));});if(!done)await new Promise(r=>setTimeout(r,70)); } assert.ok(done,kind+': no observed Restore result');
   const state=await p.evaluate(async()=>({deleted:JSON.parse((await Ultima.store.get('/nodes/proof.json')).content).deleted,verify:window.verificationCalls,queue:(await Ultima.store.queueAll()).map(x=>[x.nid,x.neverOffered||null,x.data])}));
   console.log(JSON.stringify({kind,state,status:await p.getByRole('status').allTextContents(),who:await p.evaluate(()=>({locks:!!navigator.locks,signed:Ultima.session.signedIn(),account:Ultima.session.active().map(x=>x.id)}))}));
   assert.equal(state.deleted,!['plain-local','never-offered'].includes(kind));
   assert.deepEqual(state.queue,initial.queue);assert.equal(requests.length,0);
   if(kind==='never-offered')assert.deepEqual(initial,{offers:0,queue:[['proof',1,data]]});
   if(kind==='attempted-unknown')assert.deepEqual(initial,{offers:1,queue:[['proof',null,data]]});
   if(kind==='previously-offered-complete')assert.deepEqual(initial,{offers:1,queue:[]});
   if(kind==='plain-local'||kind==='never-offered'||kind==='reconnect-during-commit')assert.equal(state.verify,0);
   else assert.equal(state.verify,1);
   console.log(JSON.stringify({kind,offers:initial.offers,restore:!state.deleted,verificationCalls:state.verify,exactQueueBytesPreserved:JSON.stringify(state.queue)===JSON.stringify(initial.queue)}));
  } finally {await c.close();}
 }
}finally{await browser.close();}
