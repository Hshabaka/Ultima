/* Exercise the real Outline and Item controls using a harmless WAV and a provider fixture. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE),engine=process.env.ENGINE||'chromium',audioMode=process.env.NATIVE==='1'?'browser':'fixture';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const wav=Buffer.alloc(48044,128);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);wav.writeUInt16LE(1,32);wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
const clip='data:audio/wav;base64,'+wav.toString('base64');
try {
 const c=await browser.newContext({locale:'ar-SA',viewport:{width:390,height:820},serviceWorkers:'block'});
 await installPostEnrollmentFixture(c);
 const attempted=[];await c.route('**/*',r=>{const url=new URL(r.request().url());if(url.origin===base.origin&&(url.protocol==='blob:'||url.pathname.startsWith(base.pathname))&&r.request().method()==='GET')return r.continue();attempted.push(url.origin);return r.abort();});
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7500);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 if(process.env.MANIFEST)assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),process.env.MANIFEST);
 await p.evaluate(async ({clip,audioMode})=>{
  const U=Ultima,R=U.session.get('od');U.runSync=()=>Promise.resolve();window.fixtureReads=[];window.fixtureWrites=[];
  R.api.download=async path=>{fixtureReads.push(path);return {text:clip,rev:'audio-fixture'};};
  R.api.upload=async path=>{fixtureWrites.push(path);throw Error('Fixture playback must not upload');};
  R.api.remove=async path=>{fixtureWrites.push(path);throw Error('Fixture playback must not delete');};
  if(audioMode==='fixture')window.Audio=class {
   constructor(url){this.src=url;this.currentTime=0;this.paused=true;}
   play(){this.paused=false;if(!this.currentTime)this.currentTime=0.25;return Promise.resolve();}
   pause(){this.paused=true;}
  };
  await U.tree.createFromDraft('item-play-fixture',{title:'تسجيل تجربة (Demo)',a:{dur:6}});
  // A recording-only line deep-links back to Outline; use a real tagged Item.
  await U.data.save('/tags/playback-tag.json',U.format.encode({id:'playback-tag',name:'Playback fixture',fields:[]}));
  await U.tags.tag('item-play-fixture','playback-tag');
 },{clip,audioMode});
 const saved=()=>p.evaluate(()=>Ultima.data.read('/nodes/item-play-fixture.json'));
 const original=await saved();assert.equal(JSON.parse(original).a.dur,6);
 const flow=[];
 for(const kind of process.env.BASELINE==='1'?['item']:['outline','item']){
  await p.goto(new URL(kind==='outline'?'#/h/nd':'#/p/item-play-fixture',base).href);
  const row=p.locator(kind==='outline'?'.oitem[data-id="item-play-fixture"] .recline':'.ipbody > .recwrap .recline').first();
  const play=row.getByRole('button',{name:'Play',exact:true});const stop=row.getByRole('button',{name:'Stop',exact:true});const seek=row.getByRole('slider',{name:'Seek',exact:true});
  if(process.env.BASELINE==='1'){
    const error=p.waitForEvent('pageerror');await play.click();assert.match((await error).message,/redrawRow/);flow.push('Item callback fails before fix');break;
  }
  const seeking=async fraction=>{const width=await seek.evaluate(el=>el.clientWidth),dir=await seek.evaluate(el=>getComputedStyle(el).direction);await seek.click({position:{x:Math.floor(width*(dir==='rtl'?1-fraction:fraction)),y:2}});};
  await play.click();await stop.waitFor();
  await p.waitForFunction(()=>Ultima.record.playing()==='item-play-fixture'&&Ultima.record.position('item-play-fixture')>0);
  await seeking(0.6);await p.waitForFunction(()=>Ultima.record.position('item-play-fixture')>3);
  if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${engine}-${audioMode}-${kind}-playing.png`,animations:'disabled'});
  await stop.click();await play.waitFor();assert.equal(await p.evaluate(()=>Ultima.record.playing()),null);
  await seeking(0.31);await stop.waitFor();await p.waitForFunction(()=>Ultima.record.position('item-play-fixture')>=1.5);
  await stop.click();await play.waitFor();assert.equal(await p.evaluate(()=>Ultima.record.playing()),null);
  flow.push(kind);
 }
 assert.equal(await saved(),original);assert.deepEqual(attempted,[]);
 const calls=await p.evaluate(()=>({reads:fixtureReads,writes:fixtureWrites}));assert.ok(calls.reads.length>0&&calls.reads.every(path=>path==='/records/item-play-fixture.webm'));assert.deepEqual(calls.writes,[]);
 if(process.env.BASELINE!=='1')assert.deepEqual(errors,[]);
 console.log(JSON.stringify({engine,audioMode,flow,unchangedNote:true,providerWrites:0}));
}finally{await browser.close();}
