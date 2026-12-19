/* Local-only UI acceptance: all external requests are blocked. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
try {
 for (const width of [390,1280]) {
  const ctx = await browser.newContext({viewport:{width,height:820},hasTouch:width===390,timezoneId:'Asia/Riyadh',serviceWorkers:'block'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  await ctx.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   // Record timing/deduplication without firing an OS notification.
   window.testNotices=[];
   window.Notification=class { static permission='granted'; static requestPermission(){} constructor(title,opts){window.testNotices.push({title,...opts});} };
  });
  const p=await ctx.newPage(); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-14T09:00:00Z'));
  await p.goto(base.href); await p.locator('#signin.on').waitFor();
  const bt=(name)=>p.getByRole('button',{name,exact:true});
  const visible=async name=>bt(name).waitFor();
  const shot=async key=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/Ultima-ui4-${key}-${width}.png`});};
  async function settings(tab){await p.locator('#signin').click();await bt('Settings').click();await bt(tab).click();}
  const htmlURL='https://raw.githubusercontent.com/Hshabaka/Ultima/standalone-download/build/Ultima.html';
  const fixture='<!doctype html><title>Standalone download fixture</title>';
  let failDownload=true;
  await ctx.route(htmlURL,r=>r.fulfill({status:failDownload?503:200,contentType:'text/plain',headers:{'access-control-allow-origin':'*'},body:failDownload?'Unavailable':fixture}));
  await settings('Download');
  const pane=p.locator('#sets .spane[data-tab=download]');
  assert(await bt('Download').evaluate(b=>{
   const text=document.createRange();text.selectNodeContents(b);
   return text.getBoundingClientRect().right<=b.getBoundingClientRect().right;
  }),'Download label fits the sidebar');
  assert.equal(await pane.locator('.download-row').count(),2);
  const apkURL='https://github.com/Hshabaka/Ultima/releases/download/android-download/Ultima.apk';
  const apkLink=pane.getByRole('link',{name:'Download Android APK'});
  assert.equal(await apkLink.getAttribute('href'),apkURL);
  assert.equal(await pane.locator('a').count(),1,'only the approved APK is a navigation link');
  await ctx.route(apkURL,r=>r.fulfill({status:200,contentType:'application/vnd.android.package-archive',headers:{'content-disposition':'attachment; filename="Ultima.apk"'},body:'APK route fixture'}));
  /* A download from target=_blank is reported on either the opener or its
     new page, depending on how promptly Chromium creates the new target. */
  const downloadPages=new Set([p]);
  let gotApk;
  const apkEvent=new Promise(resolve=>{gotApk=resolve;});
  const onApk=d=>{if(d.url()===apkURL)gotApk(d);};
  const onPage=q=>{downloadPages.add(q);q.on('download',onApk);};
  p.on('download',onApk);ctx.on('page',onPage);
  let apkTimeout;
  try {
   const deadline=new Promise((_,reject)=>{apkTimeout=setTimeout(()=>reject(new Error('No simulated APK download from opener or new page')),8000);});
   const [apk]=await Promise.all([Promise.race([apkEvent,deadline]),apkLink.click()]);
   assert.equal(apk.suggestedFilename(),'Ultima.apk');
   const payload=[];
   for await (const chunk of await apk.createReadStream())payload.push(chunk);
   assert.equal(Buffer.concat(payload).toString(),'APK route fixture');
  } finally {
   clearTimeout(apkTimeout);ctx.off('page',onPage);
   downloadPages.forEach(q=>q.off('download',onApk));
  }
  await bt('Download standalone HTML').click();
  await pane.getByText(/Could not download/).waitFor();
  failDownload=false;
  const [saved]=await Promise.all([p.waitForEvent('download'),bt('Download standalone HTML').click()]);
  assert.equal(saved.suggestedFilename(),'Ultima.html');
  const chunks=[];
  for await (const chunk of await saved.createReadStream()) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(),fixture);
  assert.equal(p.url(),base.href,'downloading does not open or navigate to the HTML');
  await shot('downloads');
  await p.keyboard.press('Escape');
  await p.evaluate(()=>Ultima.tree.createFromDraft('demobin',{title:'Reference source'}));
  await p.evaluate(async()=>{
   const U=Ultima,d=await U.tags.create({name:'Follow-up'});
   await U.tags.update(d.id,{fields:[{id:'morning',name:'Morning',type:'date'},{id:'later',name:'Afternoon',type:'date'}]});
   await U.tree.createFromDraft('reminder',{title:'Demo reminders'});await U.tags.tag('reminder',d.id);
   await U.tags.setValue('reminder',d.id,'morning','2026-12-14T09:00');await U.tags.setValue('reminder',d.id,'morning~r','at');await U.tags.setValue('reminder',d.id,'morning~p','1:day');
   await U.tags.setValue('reminder',d.id,'later','2026-12-14T13:00');await U.tags.setValue('reminder',d.id,'later~r','at');
   await U.alerts.refresh();
  });
  await bt('Alerts, 2').click();await visible('Dismiss Morning');await visible('Dismiss Afternoon');await shot('reminders');
  assert.equal(await p.evaluate(()=>testNotices.length),1,'only 09:00 is due at noon Riyadh');
  await bt('Dismiss Morning').click();await bt('Dismiss Morning').waitFor({state:'detached'});await visible('Dismiss Afternoon');
  await p.reload(); await bt('Alerts, 1').click(); await visible('Dismiss Afternoon'); assert.equal(await bt('Dismiss Morning').count(),0);
  await p.clock.setFixedTime(new Date('2026-12-15T07:00:00Z'));await p.evaluate(()=>Ultima.alerts.refresh());
  await visible('Dismiss Morning'); await visible('Dismiss Afternoon');
  assert(await p.evaluate(()=>testNotices.some(x=>x.tag.includes('morning')&&x.tag.includes('2026-12-15'))));
  await p.keyboard.press('Escape');
  console.log(`PASS ${width}: two field reminders, independent dismissals, recurring date, and simulated 09:00 versus 13:00 delivery in Riyadh.`);
  await settings('View'); await bt('Zoom in').click(); await p.locator('.zlayer').waitFor(); await shot('zoom-active');
  if(width===390)await p.locator('.zlayer').tap({position:{x:5,y:120}});else await p.keyboard.press('Escape');
  await p.locator('.zlayer').waitFor({state:'detached'}); await p.locator('#sets').waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>localStorage.getItem('ultima.zoom')),'110');
  await p.locator('#signin').click(); await bt('Settings').waitFor(); await shot('zoom'); await p.keyboard.press('Escape');
  console.log(`PASS ${width}: Zoom ${width===390?'outside touch':'Escape'} releases the page and keeps 110%.`);
  const home=async(name, include=true)=>p.evaluate(([name,include])=>Ultima.data.save('/home-tabs.json',JSON.stringify({v:1,tabs:[{id:'nd',name:'Not defined',order:0},...(include?[{id:'stable',name,order:1}]:[])]})),[name,include]);
  await home('Work');
  await p.evaluate(async()=>{await Ultima.tree.createFromDraft('stabletask',{title:'Task in selected tab',cb:1,tab:'stable'});await Ultima.tree.createFromDraft('other-task',{title:'Task elsewhere',cb:1});});
  await p.goto(base.href+'#/tasks'); await bt('From: Everywhere').click(); await p.getByRole('option',{name:/^Work/}).click();
  await p.getByText('Task in selected tab',{exact:true}).waitFor(); assert.equal(await p.getByText('Task elsewhere',{exact:true}).count(),0);
  await home('Renamed work');await p.reload();await visible('From: Renamed work');
  assert.equal(await p.getByText('Task elsewhere',{exact:true}).count(),0);await shot('tasks-source');
  await bt('From: Renamed work').click();await p.getByRole('option',{name:/^Everywhere/}).click();await p.getByText('Task elsewhere',{exact:true}).waitFor();
  await bt('From: Everywhere').click();await p.getByRole('option',{name:/^Renamed work/}).click();await home('Renamed work',false);await p.reload();
  await visible('From: Everywhere');await p.getByText('Task elsewhere',{exact:true}).waitFor();await p.getByText('Task in selected tab',{exact:true}).waitFor();
  console.log(`PASS ${width}: stable Tasks source survives rename; Everywhere and deleted-source fallback match results.`);
  await p.evaluate(async()=>{
   await Ultima.tree.createFromDraft('graphtarget',{title:'Reference target'});
   await Ultima.tree.createFromDraft('reference-demo',{title:'Demo reference',parent:'demobin',t:'ref',ref:'graphtarget'});
   await Ultima.tree.createFromDraft('completed-demo',{title:'Completed demo',cb:2});
   const stroke=CanvasRenderingContext2D.prototype.stroke;
   const clear=CanvasRenderingContext2D.prototype.clearRect;
   window.graphStrokes={parent:0,link:0,tag:0};
   CanvasRenderingContext2D.prototype.clearRect=function(...a){
    if(this.canvas.classList.contains('gcv')) window.graphStrokes={parent:0,link:0,tag:0};
    return clear.apply(this,a);
   };
   CanvasRenderingContext2D.prototype.stroke=function(...a){
    if(this.canvas.classList.contains('gcv')){
     if(this.getLineDash().length) graphStrokes.link++;
     else if(this.globalAlpha===0.84) graphStrokes.parent++;
     else if(this.globalAlpha===0.34) graphStrokes.tag++;
    }
    return stroke.apply(this,a);
   };
  });
  await p.goto(base.href+'#/graph');
  const chip=(name)=>p.locator('.gbar').getByRole('button',{name,exact:true});
  await p.waitForFunction(()=>graphStrokes.link>0 && graphStrokes.parent>0 && graphStrokes.tag>0);
  await chip('Parent').click(); await chip('Tags').click();
  await bt('Tasks in the graph').click();await p.getByRole('menuitemradio',{name:'Remaining only'}).click();
  const chips=async()=>Object.fromEntries(await Promise.all(['Parent','Reference','Tags'].map(async(name)=>[name,await chip(name).getAttribute('aria-pressed')])));
  const expected={Parent:'false',Reference:'true',Tags:'false'};
  await p.waitForFunction(()=>document.querySelector('.gtask')?.title.includes('remaining only'));
  assert.deepEqual(await chips(),expected);
  await p.waitForFunction(()=>graphStrokes.link>0 && graphStrokes.parent===0 && graphStrokes.tag===0);
  await shot('graph-lines');
  await p.reload();await visible('Parent');assert.deepEqual(await chips(),expected);
  await bt('Tasks in the graph').click();assert.equal(await p.getByRole('menuitemradio',{name:'Remaining only'}).getAttribute('aria-checked'),'true');await shot('graph');
  assert.deepEqual(errors,[]);await ctx.close();
  console.log(`PASS ${width}: Graph relation chips preserved through Task mode and reload; task-mode choice persisted.`);
 }
} finally {await browser.close();}
