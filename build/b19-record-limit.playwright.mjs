/* B19: real browser recorder with synthetic mic, accelerated application clock. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE); assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
 for(const mode of (process.env.MODE?[process.env.MODE]:['auto','manual','resume'])){
  const c=await b.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820},permissions:['microphone']});
  try{
   await c.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
   await c.addInitScript(()=>{
    localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+7200000}));
    const start=MediaRecorder.prototype.start, stop=MediaRecorder.prototype.stop;
    window.recStarts=0;window.recStops=0;
    MediaRecorder.prototype.start=function(...args){window.lastRecStart=Date.now();window.recStarts++;const result=start.apply(this,args);this.addEventListener('dataavailable',e=>{if(e.data?.size)window.hasSample=true;});return result;};
    MediaRecorder.prototype.stop=function(...args){window.recStops++;return stop.apply(this,args);};
   });
   const p=await c.newPage();p.setDefaultTimeout(10500);await p.clock.install();await p.goto(base.href);await p.locator('#signin.on').waitFor();
   const id='b19-timer-'+mode, title='تسجيل (Limit)';await p.evaluate(async ({id,title})=>Ultima.tree.createFromDraft(id,{title}),{id,title});
   await p.goto(new URL('#/h/nd',base).href);await c.setOffline(true);
   await p.evaluate(()=>{const put=Ultima.store.addQueue; window.queuedRecordIds=[]; Ultima.store.addQueue=async function(x){const res=await put.call(this,x);window.queuedRecordIds.push(x.nid);return res;};});
   const row=p.locator('.oitem[data-id="'+id+'"]');
   await row.locator('textarea.ltxt').fill(title+' /');await p.getByRole('option',{name:'Add record',exact:true}).click();
   const stop=row.getByRole('button',{name:'Stop',exact:true});await stop.waitFor();await p.waitForFunction(()=>window.hasSample===true);
   const alert=p.getByRole('status').filter({hasText:'5-minute warning'});
   const threeSecondsEarly=55*60000-3000;
   const advance=async delta=>p.clock.fastForward(Math.max(10,delta+await p.evaluate(()=>window.lastRecStart-Date.now())));
   if(mode==='resume'){
    await advance(60*60000+80);
   }else{
    await advance(threeSecondsEarly);assert.equal(await alert.count(),0);assert.equal(await p.evaluate(()=>window.recStops),0);
    await advance(55*60000+90);await alert.waitFor();assert.equal(await alert.count(),1);assert.equal(await p.evaluate(()=>window.recStops),0);
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/b19-warning-'+mode+'.png',animations:'disabled'});
    if(mode==='manual')await stop.click();else{
     await advance(60*60000-2200);assert.equal(await p.evaluate(()=>window.recStops),0);
     await advance(60*60000+80);
    }
   }
   const saved=()=>p.evaluate(async id=>{const U=Ultima;return {row:JSON.parse(await U.data.read('/nodes/'+id+'.json')),queue:(await U.store.queueAll()).filter(x=>x.nid===id),queuedIds:window.queuedRecordIds,online:navigator.onLine,stops:window.recStops,busy:U.record.isBusy()};},id);
   let s;
   for(let i=0;i<80;i++){s=await saved();if(!s.busy&&s.row.a?.dur>0&&s.queue.length===1)break;await new Promise(r=>setTimeout(r,75));}
   assert.equal(s.stops,1);assert.equal(s.online,false);assert.deepEqual(s.queuedIds,[id]);assert.equal(s.queue.length,1,JSON.stringify({queuedIds:s.queuedIds,duration:s.row.a?.dur}));assert.equal(s.busy,false);assert.equal(s.row.title,title);
   assert.match(s.queue[0].data,/^data:audio\/webm[^,]*,GkXf/);
   assert.ok(Math.abs(s.row.a.dur-(mode==='manual'?3300:3600))<=2,JSON.stringify(s.row.a));
   await row.getByRole('button',{name:'Play',exact:true}).waitFor();assert.equal(await alert.count(),0);
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/b19-saved-'+mode+'.png',animations:'disabled'});
   console.log(JSON.stringify({mode,warningBeforeLimit:mode!=='resume',stoppedExactlyOnce:true,metadataSeconds:s.row.a.dur,queuedBlobs:s.queue.length,realSyntheticMic:true}));
  }finally{await c.close();}
 }
}finally{await b.close();}
