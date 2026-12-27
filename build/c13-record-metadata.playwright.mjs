/* Preserve the current audio path after removing an obsolete note-metadata maintenance job. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),engine=process.env.ENGINE||'chromium';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
function wav(value){
 const data=Buffer.alloc(32044,value);data.write('RIFF',0);data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(8000,24);data.writeUInt32LE(8000,28);data.writeUInt16LE(1,32);data.writeUInt16LE(8,34);data.write('data',36);data.writeUInt32LE(data.length-44,40);return 'data:audio/wav;base64,'+data.toString('base64');
}
try {
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await installPostEnrollmentFixture(ctx);
 await installLegacyGenerationStub(ctx);
 await ctx.route('**/*',r=>{
  const url=new URL(r.request().url());
  /* The enabled build verifies the OneDrive app folder before it lists or writes: answer that one
     read the way Graph does, and keep every other provider request refused. */
  if(url.origin==='https://graph.microsoft.com'&&url.pathname.endsWith('/special/approot'))
   return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
  return url.origin===base.origin&&(url.protocol==='blob:'||url.pathname.startsWith(base.pathname))&&r.request().method()==='GET'?r.continue():r.abort();
 });
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const p=await ctx.newPage();p.setDefaultTimeout(8500);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 if(process.env.MANIFEST)assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),process.env.MANIFEST);
 const old=wav(128),fresh=wav(132);
 const initialized=await p.evaluate(async fixture=>{
  const U=window.Ultima,R=U.session.get('od');U.runSync=()=>Promise.resolve();
  const oldPath='/nodes/legacy-voice-note.json',emptyPath='/nodes/legacy-empty-note.json',newPath='/nodes/current-voice-note.json';
  const legacy={v:1,id:'legacy-voice-note',title:'مذكرة صوتية (Legacy)',a:{dur:4,tx:'Obsolete synthetic transcript',hide:true,extra:'Keep this field'}};
  const empty={v:1,id:'legacy-empty-note',title:'علامة قديمة (Empty)',a:{dur:0,tx:'Unused placeholder'}};
  const current={v:1,id:'current-voice-note',title:'مذكرة جديدة (New)',a:{dur:4}};
  for(const [path,doc] of [[oldPath,legacy],[emptyPath,empty]]){
   await U.store.put({path,content:JSON.stringify(doc),v:1,revs:{od:'fixture-old'},sv:{od:1},dirty:false,deleted:false});
  }
  await U.data.save(newPath,JSON.stringify(current));
  const downloads={'/records/legacy-voice-note.webm':fixture.old};
  window.F={oldPath,emptyPath,newPath,legacy,empty,current,downloads,uploads:[],deletes:[],failAudio:true};
  R.api.list=async()=>({entries:[],cursor:'fixture-success',full:false});
  R.api.remove=async(path)=>{F.deletes.push(path);};
  R.api.upload=async(path,text)=>{
   if(path.startsWith('/records/')&&F.failAudio)throw Object.assign(new Error('Fixture upload failed once'),{kind:'network'});
   F.uploads.push([path,text]);downloads[path]=text;return {rev:'fixture-new'};
  };
  R.api.download=async path=>({text:downloads[path],rev:'fixture-new'});
  const view=await U.tree.load();await U.sync.run();
  const after=[await U.data.read(oldPath),await U.data.read(emptyPath)];
  await U.audio.save('current-voice-note',fixture.fresh);await U.audio.idle();
  return {oldUnchanged:after[0]===JSON.stringify(legacy),emptyUnchanged:after[1]===JSON.stringify(empty),oldTitle:view.get('legacy-voice-note').title,oldAudio:view.get('legacy-voice-note').a,emptyAudio:view.get('legacy-empty-note').a,queued:(await U.store.queueAll()).map(x=>[x.nid,x.data]),noteWrites:F.uploads.map(x=>x[0]),deletes:F.deletes};
 },{old,fresh});
 const baseline=process.env.BASELINE==='1';
 assert.deepEqual(initialized,{oldUnchanged:!baseline,emptyUnchanged:!baseline,oldTitle:'مذكرة صوتية (Legacy)',oldAudio:{dur:4,extra:'Keep this field'},emptyAudio:null,queued:[['current-voice-note',fresh]],noteWrites:baseline?initialized.noteWrites:['/nodes/current-voice-note.json'],deletes:[]});
 if(baseline)assert.deepEqual(initialized.noteWrites.slice().sort(),['/nodes/current-voice-note.json','/nodes/legacy-empty-note.json','/nodes/legacy-voice-note.json']);
 const final=await p.evaluate(async()=>{
  const U=Ultima;F.failAudio=false;await U.audio.flush();
  const legacyUrl=await U.audio.url('legacy-voice-note');const newUrl=await U.audio.url('current-voice-note');
  if(legacyUrl)URL.revokeObjectURL(legacyUrl);if(newUrl)URL.revokeObjectURL(newUrl);
  return {queue:(await U.store.queueAll()).length,oldBytes:F.downloads['/records/legacy-voice-note.webm'],newBytes:F.downloads['/records/current-voice-note.webm'],oldPlayable:!!legacyUrl,newPlayable:!!newUrl,newMeta:JSON.parse(await U.data.read(F.newPath)),deletes:F.deletes};
 });
 assert.deepEqual(final,{queue:0,oldBytes:old,newBytes:fresh,oldPlayable:true,newPlayable:true,newMeta:{v:1,id:'current-voice-note',title:'مذكرة جديدة (New)',a:{dur:4}},deletes:[]});
 // The headless environment does not provide an audio sink for every engine.
 // Exercise app wiring against an explicit test player, not an OS playback claim.
 await p.evaluate(()=>{window.fixturePlay=[];window.Audio=class {
  constructor(url){this.src=url;this.currentTime=0;this.paused=true;}
  play(){window.fixturePlay.push(this);this.paused=false;this.currentTime=0.25;return Promise.resolve();}
  pause(){this.paused=true;}
 };});
 await p.goto(new URL('#/h/nd',base).href);
 const row=p.locator('.oitem[data-id="current-voice-note"] .recline');
 const play=row.getByRole('button',{name:'Play',exact:true}),stop=row.getByRole('button',{name:'Stop',exact:true}),seek=row.getByRole('slider',{name:'Seek',exact:true});
 await play.click();await stop.waitFor();assert.equal(await p.evaluate(()=>Ultima.record.playing()),'current-voice-note');
 const width=await seek.evaluate(el=>el.clientWidth),rtl=await seek.evaluate(el=>getComputedStyle(el).direction==='rtl');
 await seek.click({position:{x:Math.floor(width*(rtl?0.41:0.59)),y:2}});
 assert.ok(await p.evaluate(()=>Ultima.record.position('current-voice-note'))>2);
 await stop.click();await play.waitFor();assert.equal(await p.evaluate(()=>Ultima.record.playing()),null);
 assert.equal(await p.evaluate(()=>fixturePlay.at(-1).paused),true);
 if(process.env.PROBE_ITEM==='1'){
  const faulty=p.waitForEvent('pageerror');
  await p.goto(new URL('#/p/current-voice-note',base).href);
  await p.locator('.recline').first().getByRole('button',{name:'Play',exact:true}).click();
  const error=await faulty;assert.match(error.message,/redrawRow/);console.log(JSON.stringify({engine,preexistingItemPlayCallbackError:error.message}));
 }
 console.log(JSON.stringify({engine,oldNotesUnchanged:!baseline,validLegacyAudioPreserved:true,newQueueRetriesAndUploads:true,bytesAndReadbackVerified:true,outlinePlaybackControls:true,providerDeletionCalls:0}));
}finally{await browser.close();}
