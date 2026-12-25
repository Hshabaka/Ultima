import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), engine=process.env.ENGINE||'chromium', shots=process.env.SHOTS;
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const ctx=await browser.newContext({locale:'ar-SA',viewport:{width:320,height:780},serviceWorkers:'block'}); let exterior=0;
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():(exterior++,r.abort()));
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');});
 const a=await ctx.newPage(),b=await ctx.newPage();await Promise.all([a.goto(base.href),b.goto(base.href)]);
 const fixture={path:'/nodes/مستندReportABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ (v2).json',title:'عنوان محلي (Local)',second:'أحدث تعديل (Second)',remote:'نسخة السحابة (Cloud)'};
 await a.evaluate(async f=>{
  const U=Ultima, payload=title=>JSON.stringify({v:1,id:'readonly-conflict-fixture',title});
  window.calls=[]; const R={id:'od',name:'OneDrive',auth:{signedIn:()=>true},api:{download:async()=>{calls.push('download');return {text:payload(f.remote),rev:'r2'};},upload:async(p,t,v)=>{calls.push(['upload',JSON.parse(t).title,v]);return {rev:'r3'};}}};
  U.session.get=id=>id==='od'?R:null; U.session.active=()=>[R];U.runSync=()=>{};
  await U.store.put({path:f.path,content:payload(f.title),v:2,dirty:true,revs:{od:'r1'},sv:{od:1},conflict:{od:{rev:'r2'}}});
 },fixture);
 const read=()=>a.evaluate(async f=>{const r=await Ultima.store.get(f.path);return {title:JSON.parse(r.content).title,conflict:r.conflict,calls,backups:(await Ultima.sync.backups()).map(x=>JSON.parse(x.content).title)};},fixture);
 const open=async()=>{await a.evaluate(()=>{window.reviewed=false;void Ultima.sync.review(true).finally(()=>window.reviewed=true);});const d=a.getByRole('dialog',{name:'Newer version on OneDrive',exact:true});await d.waitFor();return d;};
 const decide=async(d,name)=>{await d.getByRole('button',{name,exact:true}).click();await a.waitForFunction(()=>window.reviewed);};
 let d=await open(); const text=d.locator('.ptext');const layout=await text.evaluate(el=>({text:el.textContent,isolated:!!el.querySelector('bdi'),fits:el.scrollWidth<=el.clientWidth+1}));assert.ok(layout.text.includes(fixture.path.slice(1))); if(process.env.BASELINE==='1'){assert.equal(layout.isolated,false); assert.equal(layout.fits,false);}else{assert.equal(layout.isolated,true); assert.equal(await d.locator('bdi').textContent(),fixture.path.slice(1)); assert.ok(layout.fits);}
 if(shots)await a.screenshot({path:`${shots}/sync-review-${engine}.png`});
 await decide(d,'Decide later'); assert.deepEqual(await read(),{title:fixture.title,conflict:{od:{rev:'r2'}},calls:[],backups:[]});
 d=await open();await b.evaluate(async f=>{await Ultima.store.mutateFile(f.path,r=>{r.content=JSON.stringify({...JSON.parse(r.content),title:f.second});r.v++;return r;});},fixture);
 await decide(d,'Use OneDrive version'); assert.deepEqual(await read(),{title:fixture.second,conflict:{od:{rev:'r2'}},calls:[],backups:[]});
 d=await open();await decide(d,'Use OneDrive version');assert.deepEqual(await read(),{title:fixture.remote,conflict:null,calls:['download'],backups:[fixture.second]});
 console.log(JSON.stringify({engine,isolatedPath:layout.isolated,fit320:layout.fits,decideLater:true,staleReviewRefused:true,newLocalEditRecovered:true,exteriorBlocked:exterior}));
}finally{await browser.close();}
