/* Two actual tabs, local synthetic browser microphones, no network or provider. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'collision';
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820},permissions:['microphone']});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
  window.micOpens=0;
  if(navigator.mediaDevices){const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=options=>{window.micOpens++; return original(options);};}
 });
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const name='تسجيل (Voice)';
 await a.evaluate(title=>Ultima.tree.createFromDraft('record-collision',{title}),name);
 const home=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(home),b.goto(/^(removed|bin|bin-bulk|queue-only)$/.test(mode)?new URL('#/p/record-collision',base).href:home)]);
 const row=p=>p.locator('.oitem[data-id="record-collision"]');
 const start=async p=>{await row(p).locator('textarea.ltxt').fill(name+' /');const command=p.getByRole('option',{name:'Add record',exact:true});await command.waitFor();return command;};
 const read=()=>a.evaluate(async()=>{const U=Ultima;return {note:JSON.parse(await U.data.read('/nodes/record-collision.json')),waiting:(await U.store.queueAll()).filter(r=>r.nid==='record-collision')};});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected fixture state did not arrive.');}
 await c.setOffline(true);
 if(mode==='unsupported')await a.evaluate(()=>Object.defineProperty(navigator,'locks',{value:undefined,configurable:true}));
 const first=await start(a);
 if(mode==='unsupported'){
  await first.click();
  await row(a).getByText('This browser cannot check for another tab recording on this line. Add a new line to record safely.',{exact:true}).waitFor();
  assert.equal(await a.evaluate(()=>window.micOpens),0);assert.deepEqual((await read()).waiting,[]);
 }else if(mode==='removed'||mode==='bin'||mode==='bin-bulk'||mode==='queue-only'){
  const recording=mode==='bin'||mode==='bin-bulk';
  if(recording){await first.click();await row(a).getByRole('button',{name:'Stop',exact:true}).waitFor();}
  await b.getByRole('button',{name:'Delete page',exact:true}).click();await b.getByRole('dialog',{name:'Delete page',exact:true}).getByRole('button',{name:'Delete',exact:true}).click();
  await until(async()=>(await read()).note.deleted);
  if(mode==='removed'){
   await first.click();await row(a).getByText('This line is no longer available for recording.',{exact:true}).waitFor();
   assert.equal(await a.evaluate(()=>window.micOpens),0);assert.deepEqual((await read()).waiting,[]);
  }else{
   if(mode==='queue-only')await a.evaluate(()=>Ultima.store.addQueue({nid:'record-collision',data:'data:audio/webm;base64,GkXfo3N5bnRoZXRpYw=='}));
   await b.locator('#signin').click();await b.getByRole('button',{name:'Settings',exact:true}).click();await b.getByRole('button',{name:'Delete',exact:true}).click();
   if(mode==='bin-bulk'){
    await b.getByRole('button',{name:'Delete all',exact:true}).first().click();
    await b.getByRole('dialog',{name:'Delete all',exact:true}).getByRole('button',{name:'Delete all',exact:true}).click();
   }else{
    const remove=b.locator('.brow').filter({hasText:name}).getByRole('button',{name:'Delete forever',exact:true});
    await remove.click();await remove.getByText('Sure?',{exact:true}).waitFor();await remove.click();
   }
   await b.getByText(recording?'A recording is still running or saving on one of these lines. Finish it before deleting. Nothing was deleted.':'A waiting recording is not linked to its line yet. The recording and pages were kept.',{exact:true}).waitFor();
   if(process.env.SHOTS&&recording)await b.screenshot({path:process.env.SHOTS+`/record-${mode}-capture-refused.png`,animations:'disabled'});
   assert.equal(await b.evaluate(()=>Ultima.store.getMeta('purge.record-collision')),undefined);
   if(recording){
    const stop=row(a).getByRole('button',{name:'Stop',exact:true});
    await row(a).locator('.rectime').getByText(/^0:0[1-9]$/).waitFor();await stop.click();
    await until(async()=>{const q=await read();return q.note.a?.dur>0&&q.waiting.length===1;});
   }
   const kept=await read();assert.equal(kept.note.deleted,true);assert.equal(kept.waiting.length,1);
  }
 }else{
  const second=await start(b);await first.click();
  const stop=row(a).getByRole('button',{name:'Stop',exact:true});await stop.waitFor();await second.click();
  const alert=row(b).getByText('This line is recording in another tab. Nothing was recorded here.',{exact:true});
  await alert.waitFor();
  const [message,button]=await Promise.all([alert.boundingBox(),row(b).getByRole('button',{name:'Retry recording'}).boundingBox()]);
  assert.ok(message.width>175&&button.y>=message.y+message.height,'phone warning uses a full row above the actions');
  assert.equal(await b.evaluate(()=>window.micOpens),0);assert.deepEqual((await read()).waiting,[]);
  if(process.env.SHOTS)await b.screenshot({path:process.env.SHOTS+'/record-collision-refused.png',animations:'disabled'});
  await row(a).locator('.rectime').getByText('0:01',{exact:true}).waitFor();await stop.click();
  await row(a).getByRole('button',{name:'Play',exact:true}).waitFor();
  await until(async()=>{const r=await read();return r.note.a?.dur>0&&r.waiting.length===1;});
  await a.waitForFunction(()=>!Ultima.record.isBusy());
  const before=await read();assert.match(before.waiting[0].data,/^data:audio\/webm[^,]*,GkXf/);
  await row(b).getByRole('button',{name:'Retry recording',exact:true}).click();
  await row(b).getByText('This line already has a recording or a waiting audio copy. Add a new line to keep both.',{exact:true}).waitFor();
  assert.equal(await b.evaluate(()=>window.micOpens),0);assert.deepEqual(await read(),before);
 }
 console.log(JSON.stringify({mode,passed:true}));
}finally{await browser.close();}
