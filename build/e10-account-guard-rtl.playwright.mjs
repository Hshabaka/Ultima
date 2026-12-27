/* E10 account labels and paused-store copy on a disposable browser profile. Provider calls cannot leave the browser. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:9002/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||320), provider=process.env.PROVIDER||'od';
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const context=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',reducedMotion:'reduce',viewport:{width,height:820}});
await installPostEnrollmentFixture(context);
await installLegacyGenerationStub(context);
const latin=process.env.LATIN_FIRST==='1', current={id:'fixture-current',name:'New account',email:latin?'Beta.42-المشروع@fictional-account-fixture.example':'مشروع-الاختبار-القديم-للقراءة-فقط.42-Beta@fictional-account-fixture.example'};
const unknown=process.env.UNKNOWN==='1';
const bound={id:'fixture-bound',name:'حساب المشروع 27 (Archive 19)',email:null};
const p=await context.newPage();p.setDefaultTimeout(8500); const errors=[];p.on('pageerror',e=>errors.push(e.message));
const outbound=[];
await context.route('**/*',r=>{const url=new URL(r.request().url());
 /* The enabled build verifies the OneDrive app folder before it lists or writes: answer that one
    read the way Graph does, and keep every other provider request refused and recorded. */
 if(url.origin==='https://graph.microsoft.com'&&url.pathname.endsWith('/special/approot'))return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
 if(url.origin===base.origin&&r.request().method()==='GET')return r.continue();if(provider==='dbx'&&url.hostname==='api.dropboxapi.com'&&url.pathname==='/2/users/get_current_account'&&r.request().method()==='POST')return r.fulfill({json:{account_id:current.id,name:{display_name:current.name},email:current.email}});outbound.push([url.hostname,r.request().method()]);return r.abort();});
await context.addInitScript(({provider,current})=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'disposable-fixture',account:current,exp:Date.now()+3600000}));localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(current));},{provider,current});
const stats=loc=>loc.evaluate(e=>({dir:getComputedStyle(e).direction,wrap:getComputedStyle(e).overflowWrap,client:e.clientWidth,scroll:e.scrollWidth,text:e.textContent,isolated:[...e.querySelectorAll('bdi')].map(a=>[a.textContent,getComputedStyle(a).direction])}));
const shot=async key=>process.env.SHOTS&&p.screenshot({path:`${process.env.SHOTS}/${provider}-${engine}-${width}-${key}.png`,animations:'disabled'});
try{
 await p.goto(base.href); await p.locator('#signin.on').waitFor();
 assert.equal(await p.evaluate(async()=> (await (await fetch('./files.json')).json()).v),process.env.MANIFEST);
 await p.evaluate(async({bound,provider,unknown})=>{
   const U=Ultima;window.syntheticCalls=[];const r=U.session.get(provider);
   await U.store.setMeta('account.'+provider,bound);
   await U.tree.createFromDraft('synthetic-note',{title:'ملاحظة (Fixture 34)'});
   for(const op of ['list','upload','download','remove'])r.api[op]=async()=>{syntheticCalls.push(op);throw new Error('Wrong fixture provider operation');};
   if(unknown){
     await U.store.setMeta('guard.'+provider,{kind:'unknown',state:'paused',bound});
     await U.sync.recount(); void U.sync.reviewGuards(true);
   }else void U.runSync(true);
 },{bound,provider,unknown});
 const label=(provider==='od'?'OneDrive':'Dropbox')+' sync paused';
 const dialog=p.getByRole('dialog',{name:label,exact:true}), msg=dialog.locator('.ptext');
 await dialog.waitFor(); await shot('prompt');
 const m=await stats(msg);assert.ok(m.text.includes(bound.name));assert.equal(m.text.includes(current.email),!unknown);
 const keep=dialog.getByRole('button',{name:'Keep paused',exact:true});
 await keep.scrollIntoViewIfNeeded(); await shot('choices'); await keep.click(); await dialog.waitFor({state:'hidden'});
 await p.locator('#signin.on').click(); await p.getByRole('button',{name:'Settings',exact:true}).click();
 await p.locator('button[data-tab="login"]').click();
 const note=p.locator('.provider-row .note').filter({hasText:current.email});await note.waitFor();
 const n=await stats(note);await shot('login');
 await p.getByRole('button',{name:'Review',exact:true}).click();await dialog.waitFor();assert.deepEqual(await stats(msg),m);
 await dialog.getByRole('button',{name:'Keep paused',exact:true}).click();
 const saved=await p.evaluate(async provider=>({guard:(await Ultima.store.getMeta('guard.'+provider)).kind, kept:JSON.parse(await Ultima.data.read('/nodes/synthetic-note.json')).title, calls:syntheticCalls}),provider);
 assert.deepEqual(saved,{guard:unknown?'unknown':'account',kept:'ملاحظة (Fixture 34)',calls:[]});assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({engine,width,provider,login:n,prompt:m,saved},null,2));
 if(process.env.BASELINE!=='1'){assert.deepEqual(n.isolated,[[current.email,latin?'ltr':'rtl']]);assert.equal(n.client,n.scroll);assert.equal(m.client,m.scroll);assert.equal(m.isolated.some(([text,d])=>text===current.email&&d===(latin?'ltr':'rtl')),!unknown);assert.ok(m.isolated.some(([text,d])=>text===bound.name&&d==='rtl'));} else {assert.deepEqual(n.isolated,[]);assert.deepEqual(m.isolated,[]);}
}finally{await browser.close();}
