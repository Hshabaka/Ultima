/* Synthetic local notifications only, no provider or operating system notification. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE);
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const guard=[];
try {
 async function setup(zone,iso,mutableZone=false){
  const c=await browser.newContext({...(mutableZone?{}:{timezoneId:zone}),serviceWorkers:'block'});
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  await c.addInitScript(()=>{
    localStorage.setItem('ultima.sync','0');
    localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3_600_000}));
    window.delivered=[];
    window.Notification=class { static permission='granted';static requestPermission(){return Promise.resolve('granted');}constructor(title,info){window.delivered.push({title,body:info.body,tag:info.tag,at:new Date().toISOString()});window.lastFixtureNotification=this;}close(){} };
  });
  const p=await c.newPage(),cdp=mutableZone?await c.newCDPSession(p):null;
  if(cdp)await cdp.send('Emulation.setTimezoneOverride',{timezoneId:zone});
  await init(p,iso);return [c,p,cdp];
 }
 async function init(p,iso){
  p.on('pageerror',e=>guard.push(e.message));
  await p.clock.install({time:new Date(iso)});await p.clock.pauseAt(new Date(Date.parse(iso)+100));
  await p.goto(base.href);await p.locator('#signin.on').waitFor({timeout: 7000});
 }
 async function seed(p,id,title,day,rep,reminder=true){return p.evaluate(async ({id,title,day,rep,reminder})=>{
   const U=window.Ultima;
   const save=(d,i,v)=>U.data.save(`/${d}/${i}.json`,JSON.stringify({...v,v:1,id:i}));
   await save('nodes',id,{title,parent:null,order:1,cb:1});
   await save('tags','e11dates',{name:'E11 fixture',fields:[{id:'due',name:'Due',type:'date'}]});
   await save('tagdata',id,{tags:['e11dates'],values:{e11dates:{due:day,'due~p':rep,'due~r':reminder?'at':''}}});
   await U.alerts.refresh();
 },{id,title,day,rep,reminder});}
 const settle=()=>new Promise(r=>setTimeout(r,320));
 const awaitCount=async(p,n)=>{for(let i=0;i<12;i++){if(await p.evaluate(()=>delivered.length)===n)return;await settle();}assert.equal(await p.evaluate(()=>delivered.length),n);};
 const state=(p)=>p.evaluate(()=>({today:Ultima.fields.today(),next:Ultima.fields.nextDay('2026-01-31','month'),notes:delivered}));
 console.error('completion');
 const [c,p]=await setup('America/Los_Angeles','2026-12-18T16:59:00Z');
 await seed(p,'repeating','Daily fixture','2026-12-18T09:00','day');
 assert.equal((await state(p)).notes.length,0);
 await p.clock.runFor(6000);await settle();await p.clock.fastForward(56_000);await awaitCount(p,1);
 assert.equal((await state(p)).notes[0].tag,'repeating|e11dates|due|2026-12-18T09:00');
 await p.evaluate(async()=>{await Ultima.tree.patch('repeating',{cb:2});await Ultima.alerts.refresh();});
 await p.clock.setSystemTime(new Date('2026-12-19T17:03:00Z'));
 await p.evaluate(()=>Ultima.alerts.refresh());
 assert.equal((await state(p)).notes.length,1,'completed task does not reopen or remind the next day');
 await p.evaluate(async()=>{await Ultima.tree.patch('repeating',{cb:1});await Ultima.alerts.refresh();});
 await awaitCount(p,2);
 assert.equal((await state(p)).notes[1].tag,'repeating|e11dates|due|2026-12-19T09:00');
 const done=await state(p); await c.close();
 console.error('timezone profiles');
 const zoneTest=[];
 for(const zone of ['Asia/Riyadh','America/Los_Angeles']){
   const [z,q]=await setup(zone,'2026-12-19T01:00:00Z');
   await seed(q,'zoned','Zone fixture','2026-12-18T09:00','day');
   const due=await q.evaluate(()=>({today:Ultima.fields.today(),next:Ultima.fields.nextDay('2026-12-18','day'),at:new Date(2026,11,19,9).toISOString(),notes:delivered}));
   zoneTest.push({zone,...due});await z.close();
 }
 assert.deepEqual(zoneTest.map(x=>[x.next,x.at,x.notes.length]),[['2026-12-19','2026-12-19T06:00:00.000Z',0],['2026-12-18','2026-12-19T17:00:00.000Z',1]]);
 console.error('reopen');
 const [closed,a]=await setup('Asia/Riyadh','2026-12-18T05:59:00Z');
 await seed(a,'same','Same-day fixture','2026-12-18T09:00','');
 await seed(a,'previous','Never catches up yesterday','2026-12-17T09:00','');
 assert.equal((await state(a)).notes.length,0);await a.close();
 const reopen=await closed.newPage();await init(reopen,'2026-12-18T07:00:00Z');
 await reopen.evaluate(()=>Ultima.alerts.refresh());await awaitCount(reopen,1);
 const caught=(await state(reopen)).notes;
 assert.equal(caught[0].tag,'same|e11dates|due|2026-12-18T09:00');
 console.error('opt-in');
 const [opt,o]=await setup('Asia/Riyadh','2026-12-18T05:59:00Z');
 await seed(o,'repeat-only','Repeat with Reminder off','2026-12-18T09:00','day',false);
 await seed(o,'neither','One-off with Reminder off','2026-12-18T09:00','',false);
 await seed(o,'unclocked','Reminder with no time','2026-12-18','',true);
 await seed(o,'bad-time','Invalid imported time','2026-12-18T29:00','',true);
 await o.clock.runFor(6000);await settle();await o.clock.fastForward(56_000);await settle();
 const optIn=(await state(o)).notes;
 assert.deepEqual(optIn,[]);await opt.close();
 console.error('long idle');
 const [future,q]=await setup('Asia/Riyadh','2026-12-18T00:00:00Z');
 await seed(q,'over-day','Long open reminder','2026-12-19T15:00','');
 await q.clock.runFor(6000);await settle();assert.deepEqual((await state(q)).notes,[]);
 await q.clock.fastForward(21*3600000+2000-6000);await settle();assert.deepEqual((await state(q)).notes,[]);
 await q.clock.fastForward(15*3600000);await settle();
 const openWithoutInteraction=(await state(q)).notes;assert.equal(openWithoutInteraction.length,1);
 await q.evaluate(()=>Ultima.alerts.refresh());await settle();
 const afterRefresh=(await state(q)).notes;assert.deepEqual(afterRefresh,openWithoutInteraction);await future.close();

 console.error('month');
 const [m,month]=await setup('Asia/Riyadh','2026-02-27T20:59:00Z');
 await seed(month,'end-month','Monthly timed reminder','2026-01-31T09:00','month');
 await month.clock.fastForward(62000);await settle();assert.deepEqual((await state(month)).notes,[]);
 await month.clock.fastForward(9*3600000-3000);await settle();assert.deepEqual((await state(month)).notes,[]);
 await month.clock.runFor(3000);await settle();
 const monthEnd=(await state(month)).notes;
 assert.deepEqual(monthEnd.map(n=>[n.tag,n.at]),[['end-month|e11dates|due|2026-02-28T09:00','2026-02-28T06:00:00.500Z']]);
 await month.clock.setSystemTime(new Date('2026-03-01T00:00:00Z'));
 assert.equal(await month.evaluate(()=>Ultima.fields.nextDay('2026-01-31','month')),'2026-03-31');await m.close();

 console.error('focus zone');
 const [tz,z,cdp]=await setup('America/Los_Angeles','2026-12-19T07:00:00Z',true);
 await seed(z,'travel','Timed reminder after timezone change','2026-12-19T09:00','');
 await z.clock.runFor(6000);await settle();assert.deepEqual((await state(z)).notes,[]);
 await cdp.send('Emulation.setTimezoneOverride',{timezoneId:''});
 await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Riyadh'});
 assert.equal((await state(z)).today,'2026-12-19');assert.deepEqual((await state(z)).notes,[]);
 await z.evaluate(()=>window.dispatchEvent(new Event('focus')));await settle();
 const focusAfterTimezone=(await state(z)).notes;
 assert.deepEqual(focusAfterTimezone.map(n=>n.tag),['travel|e11dates|due|2026-12-19T09:00']);await tz.close();

 console.error('DST');
 const [dst,d]=await setup('America/Los_Angeles','2027-03-14T08:00:00Z');
 await seed(d,'spring','Timed reminder after spring clock change','2027-03-15T09:00','');
 await d.clock.runFor(6000);await settle();
 await d.clock.fastForward(23*3600000+2000-6000);await settle();assert.deepEqual((await state(d)).notes,[]);
 await d.clock.fastForward(9*3600000);await settle();
 const spring=(await state(d)).notes;
 assert.deepEqual(spring.map(n=>n.tag),['spring|e11dates|due|2027-03-15T09:00']);await dst.close();
 console.error('standalone outline Date and notification taps');
 const [inline,l]=await setup('Asia/Riyadh','2026-12-18T05:58:00Z');
 if(process.env.REMINDER_WIDTH)await l.setViewportSize({width:+process.env.REMINDER_WIDTH,height:820});
 await l.evaluate(async()=>{
   const save=(path,value)=>Ultima.data.save(path,JSON.stringify({v:1,...value}));
   await save('/home-tabs.json',{tabs:[{id:'work',name:'Work',order:0}]});
   await save('/nodes/meeting.json',{id:'meeting',title:'Projects',tab:'work',parent:null,order:0});
   await save('/nodes/standalone.json',{id:'standalone',title:'Send estimate',plain:true,parent:'meeting',order:0,fl:[{id:'estimate',name:'Deadline',type:'date',value:'2026-12-18',extra:'kept'}]});
 });
 await l.goto(new URL('#/p/meeting',base).href);
 const inlineDate=l.locator('.oitem[data-id="standalone"]').getByRole('button',{name:'Deadline',exact:true});
 await inlineDate.click();
 const dialog=l.getByRole('dialog',{name:'Date',exact:true});
 await dialog.getByRole('button',{name:'Time',exact:true}).first().click();
 await dialog.getByRole('button',{name:'Reminder',exact:true}).click();
 if(process.env.SHOTS)await l.screenshot({path:process.env.SHOTS+'/inline-timed-reminder.png',animations:'disabled'});
 await dialog.getByRole('button',{name:'Done',exact:true}).click();
 const saved=()=>l.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/standalone.json')).fl[0]);
 await l.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/standalone.json')).fl[0].reminder==='at');
 assert.deepEqual(await saved(),{id:'estimate',name:'Deadline',type:'date',value:'2026-12-18T09:00',extra:'kept',reminder:'at'});
 await l.reload();await inlineDate.waitFor();
 await l.evaluate(()=>Ultima.alerts.refresh());await settle();assert.deepEqual((await state(l)).notes,[]);
 await l.clock.fastForward(122000);await awaitCount(l,1);
 const message=(await state(l)).notes[0];
 assert.equal(message.title,'Send estimate');
 assert.equal(message.body,'Home › Work › Projects · Deadline · 9:00 AM');
 assert.equal(message.tag,'standalone|@inline|estimate|2026-12-18T09:00');
 const expectInline=async()=>{
  await l.waitForURL('**/#/p/meeting',{timeout:7000});
  await l.waitForFunction(()=>document.activeElement===document.querySelector('.oitem[data-id=standalone] > .oline'));
  await inlineDate.waitFor();
 };
 // Start outside the source page so both paths must find and focus the actual inline block.
 await l.evaluate(()=>Ultima.go('home')); await l.waitForURL(u=>!u.hash);
 await l.evaluate(()=>window.lastFixtureNotification.onclick());
 await expectInline();
 await l.goto(base.href);
 await l.getByRole('button',{name:/^Alerts/}).click();
 const alert=l.getByRole('dialog',{name:'Alerts',exact:true});
 await alert.getByText('Home › Work › Projects',{exact:true}).waitFor();
 if(process.env.SHOTS)await l.screenshot({path:process.env.SHOTS+'/reminder-alerts.png',animations:'disabled'});
 await alert.getByRole('button',{name:'Open Send estimate',exact:true}).click();
 await expectInline();
 if(process.env.SHOTS)await l.screenshot({path:process.env.SHOTS+'/reminder-open-item.png',animations:'disabled'});
 await inline.close();
 assert.deepEqual(guard,[]);
 console.log(JSON.stringify({foregroundAndCompletion:done.notes,zones:zoneTest,reopen:caught,optIn,openWithoutInteraction,afterRefresh,monthEnd,focusAfterTimezone,spring},null,2));
}finally{await browser.close();}
