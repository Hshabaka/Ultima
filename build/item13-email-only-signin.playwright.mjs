/* The documented email-only OneDrive state: writes are held with a visible message, the unsynced
   edit stays on the device, and signing in again with an account id lets that same edit upload. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),engine=process.env.ENGINE||'chromium';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const exp=Date.now()+3600000;
const emailOnly={access:'fixture-email-only',account:{email:'email-only@fixture.invalid'},exp};
const signedIn={access:'fixture-signed-in',account:{id:'fixture-account',email:'email-only@fixture.invalid'},exp};
const holdText='Sign in to OneDrive again to finish setting up this device. Unsynced changes stay on this device until you do.';
const note={v:1,id:'held-note',title:'Held note'};
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>{const url=new URL(r.request().url());
  /* The enabled build verifies the OneDrive app folder before it lists or writes: answer that one
     read the way Graph does, and keep every other provider request refused. */
  if(url.origin==='https://graph.microsoft.com'&&url.pathname.endsWith('/special/approot'))
   return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
  return url.origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort();});
 const p=await ctx.newPage();p.setDefaultTimeout(8500);
 await p.addInitScript(t=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify(t));},emailOnly);
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 if(process.env.MANIFEST)assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),process.env.MANIFEST);
 const held=await p.evaluate(async note=>{
  const U=Ultima,R=U.session.get('od');
  if(R.auth.originalIdentity)R.auth.identity=R.auth.originalIdentity;
  const F={uploads:[],lists:[]};window.F=F;
  R.api.list=async()=>{F.lists.push(1);return {entries:[],cursor:'fixture-cursor',full:false};};
  R.api.upload=async path=>{F.uploads.push(path);return {rev:'fixture-'+path};};
  R.api.download=async()=>({text:null,rev:null});
  R.api.remove=async()=>{};
  await U.data.save('/nodes/held-note.json',JSON.stringify(note));
  await U.sync.run();
  const rows=await U.store.list('/nodes/');
  const row=rows.find(x=>x.path==='/nodes/held-note.json');
  return {identity:R.auth.identity(),kind:U.sync.status.kind,error:U.sync.status.error,deviceHeld:U.sync.status.deviceHeld,
   uploads:F.uploads.slice(),stored:row?JSON.parse(await U.data.read('/nodes/held-note.json')):null,dirty:row?!!row.dirty:null};
 },note);
 assert.equal(held.identity.id,'');
 /* An email-only session cannot prove an identity, so the app reports the existing sign-in state
    rather than a generic hold; the edit still stays on the device. */
 assert.equal(held.kind,'auth');
 assert.equal(held.deviceHeld,true);
 /* The fuller existing sentence, so the user is told both what to do and that nothing is lost. */
 assert.equal(held.error,'Sign in to OneDrive again to finish setting up this device. Unsynced changes stay on this device until you do.');
 assert.deepEqual(held.uploads,[]);
 assert.deepEqual(held.stored,note);
 assert.equal(held.dirty,true);
 await p.addInitScript(t=>localStorage.setItem('ultima.od.token',JSON.stringify(t)),signedIn);
 await p.reload();await p.locator('#signin.on').waitFor();
 const after=await p.evaluate(async note=>{
  const U=Ultima,R=U.session.get('od'),F={uploads:[]};window.F=F;
  R.api.list=async()=>({entries:[],cursor:'fixture-cursor',full:false});
  R.api.upload=async path=>{F.uploads.push(path);return {rev:'fixture-'+path};};
  R.api.download=async()=>({text:null,rev:null});
  R.api.remove=async()=>{};
  await U.sync.run();
  const rows=await U.store.list('/nodes/');
  const row=rows.find(x=>x.path==='/nodes/held-note.json');
  return {identity:R.auth.identity(),kind:U.sync.status.kind,uploads:F.uploads.slice(),
   stored:row?JSON.parse(await U.data.read('/nodes/held-note.json')):null,dirty:row?!!row.dirty:null};
 },note);
 assert.equal(after.identity.id,'fixture-account');
 assert.deepEqual(after.uploads,['/nodes/held-note.json']);
 assert.deepEqual(after.stored,note);
 assert.equal(after.dirty,false);
 assert.notEqual(after.kind,'device-hold');
 console.log(JSON.stringify({engine,held:{identity:held.identity,kind:held.kind,error:held.error,uploads:held.uploads,dirty:held.dirty},after:{identity:after.identity,uploads:after.uploads,dirty:after.dirty,kind:after.kind}}));
} finally { await browser.close(); }
