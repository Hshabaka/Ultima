/* Synthetic only: interrupted one-provider upload of an already-reviewed tag deletion. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8974/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  /* A signed-in device has a verified account on each provider. */
  for(const id of ['dbx','od'])localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000,account:{id:'synthetic-'+id,email:id+'@fixture.invalid'}}));
  localStorage.setItem('ultima.dbx.account',JSON.stringify({id:'synthetic-dropbox'}));
 });
 const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const initial=await p.evaluate(async()=>{
  const U=Ultima;await U.store.clear();U.runSync=()=>Promise.resolve();
  // The partial-write fixture starts after device enrollment.
  U.devices.ensure=async()=>({}); U.devices.success=async()=>{};
  const docs={
   '/tags/review.json':{v:1,id:'review',name:'Delete only this tagged data',fields:[],views:[],deleted:false},
   '/tagdata/a.json':{v:1,id:'a',tags:['review','keep'],values:{review:{memo:'first placeholder'},keep:{memo:'other first'}},futureFlag:'preserve'},
   '/tagdata/b.json':{v:1,id:'b',tags:['review','keep'],values:{review:{memo:'second placeholder'},keep:{memo:'other second'}},futureFlag:'preserve'}
  };
  window.remote=Object.fromEntries(['dbx','od'].map(id=>[id, structuredClone(docs)]));
  window.uploads=[]; window.failFolder=true;
  for(const id of ['dbx','od']){
   const api=U.session.get(id).api;
   api.list=async()=>({entries:[],cursor:'synthetic-'+id,full:false});
   api.upload=async(path,text,rev)=>{
    if(id==='od'&&path==='/tagdata/b.json'&&window.failFolder){
     window.uploads.push([id,path,rev,'failed']);
     throw Object.assign(new Error('Synthetic interrupted upload'),{kind:'server'});
    }
    window.uploads.push([id,path,rev,'confirmed']);
    window.remote[id][path]=JSON.parse(text);return {rev:id+'-ack'};
   };
  }
  for(const [path,doc] of Object.entries(docs))await U.store.put({path,content:JSON.stringify(doc),dirty:false,deleted:false,v:1,revs:{dbx:'dbx-old',od:'od-old'},sv:{dbx:1,od:1}});
  const review=await U.tags.reviewRemoval('review');
  const result=await U.tags.removeReviewed(review);
  return {pages:review.related.length,values:review.values,result};
 });
 assert.deepEqual(initial,{pages:2,values:2,result:3});
 const snapshot=()=>p.evaluate(async()=>{
  const U=Ultima;await U.sync.run();return {waiting:U.sync.status.waiting,uploads:window.uploads,remote:window.remote,local:(await U.data.list('/tagdata/')).map(r=>JSON.parse(r.content))};
 });
 const first=await snapshot();
 assert.equal(first.waiting,1);assert.equal(first.uploads.length,6);
 assert.ok(first.remote.od['/tags/review.json'].deleted);assert.ok(first.remote.dbx['/tags/review.json'].deleted);
 assert.equal(first.remote.od['/tagdata/b.json'].values.review.memo,'second placeholder');
 for(const [side,path] of [['od','/tagdata/a.json'],['dbx','/tagdata/a.json'],['dbx','/tagdata/b.json']]){
  assert.equal(first.remote[side][path].values.review,undefined);assert.ok(first.remote[side][path].values.keep.memo);assert.equal(first.remote[side][path].futureFlag,'preserve');
 }
 for(const d of first.local){assert.deepEqual(d.tags,['keep']);assert.ok(d.values.keep.memo);assert.equal(d.futureFlag,'preserve');}
 await p.evaluate(()=>{window.failFolder=false;window.uploads=[];});
 const second=await snapshot();
 assert.equal(second.waiting,0);
 assert.deepEqual(second.uploads,[['od','/tagdata/b.json','od-old','confirmed']]);
 assert.deepEqual(second.remote.od,second.remote.dbx);
 const third=await snapshot();assert.deepEqual(third,second,'no additional uploads');
 console.log('A13 synthetic both providers: confirms 2 pages/2 explicit values. One OneDrive upload failed; 5 confirmed updates and 1 waiting. Retry uploads only that pending file, finishes both providers, preserves other tags and unknown keys.');
}finally{await browser.close();}
