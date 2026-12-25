import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390);
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const out=[];
try{
 for(const [id,href] of [['before',process.env.BEFORE],['after',process.env.AFTER||process.env.BASE]].filter(([,url])=>url)){
  const base=new URL(href);assert.equal(base.hostname,'127.0.0.1');
  const ctx=await browser.newContext({viewport:{width,height:820},hasTouch:width<500,isMobile:width<500&&engine!=='firefox',reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'UTC'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await ctx.addInitScript(()=>{const now=Date.now();localStorage.setItem('ultima.theme','night');localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.tasks.filter.v2',JSON.stringify({status:'all',due:'all',source:'all'}));localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:now+3600000}));window.Notification=class{static permission='denied';};});
  const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(22000);p.on('pageerror',e=>errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-23T12:00:00Z'));await p.goto(base.href,{waitUntil:'domcontentloaded'});await p.locator('#signin.on').waitFor();
  assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),id==='after'?process.env.MANIFEST:'0800a87c37');
  await p.evaluate(async()=>{
   const U=Ultima;
   await U.tree.createFromDraft('review-root',{title:'Local sample page'});
   await U.tree.createFromDraft('review-child',{title:'صفحة فرعية',parent:'review-root'});
  });
  async function shot(what){if(process.env.SHOTS){await p.mouse.move(width-2,5);await p.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<7;i++)await new Promise(requestAnimationFrame);});await p.screenshot({path:`${process.env.SHOTS}/${engine}-${width}-${id}-${what}.png`,animations:'disabled'});}}
  await p.goto(new URL('#/p/review-root',base).href);const del=p.getByRole('button',{name:'Delete page',exact:true}), review=p.getByRole('dialog',{name:'Delete page',exact:true});
  const available=()=>p.evaluate(async()=>{const t=await Ultima.tree.load();return [t.get('review-root').deleted,t.get('review-child').deleted];});
  await del.click();await review.waitFor();assert.equal(await review.locator('.ubtn.pri').innerText(),'Cancel');
  assert.match(await review.locator('.ptext').innerText(),/Local sample page and 1 under it/);await shot('delete');
  await p.keyboard.press('Escape');await review.waitFor({state:'hidden'});assert.deepEqual(await available(),[false,false]);
  assert.equal(await p.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Delete page');
  await del.click();await review.getByRole('button',{name:'Cancel',exact:true}).click();await review.waitFor({state:'hidden'});assert.deepEqual(await available(),[false,false]);
  await p.evaluate(()=>{window.origBusy=Ultima.record.isBusy;window.origFlush=Ultima.outline.flushAndCheck;Ultima.record.isBusy=()=>true;
   navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'update-ready'}}));});
  const banner=p.locator('.upd[role=status]');await banner.waitFor();const refresh=banner.getByRole('button',{name:'Refresh',exact:true});
  await refresh.click();assert.equal(await banner.locator('strong').innerText(),'Finish saving before refresh');assert.ok(p.url().endsWith('#/p/review-root'));
  await banner.getByRole('button',{name:'Hide update notice'}).click();await banner.waitFor({state:'hidden'});
  await p.evaluate(()=>{Ultima.record.isBusy=()=>false;Ultima.outline.flushAndCheck=async()=>false;
   navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'update-ready'}}));});
  await refresh.click();assert.equal(await banner.locator('strong').innerText(),'Finish saving before refresh');await shot('refresh-blocked');
  await banner.getByRole('button',{name:'Hide update notice'}).click();
  await p.evaluate(()=>{Ultima.record.isBusy=window.origBusy;Ultima.outline.flushAndCheck=window.origFlush;});
  await del.click();await review.getByRole('button',{name:'Delete',exact:true}).click();await p.waitForURL(u=>!u.hash||u.hash==='#/home');
  assert.deepEqual(await available(),[true,true]);
  assert.deepEqual(errors,[]);out.push({id,safeDefault:true,cancelPreservesData:true,escapeRestoresFocus:true,recordingBlocksRefresh:true,unsavedBlocksRefresh:true,explicitDeleteMovesGroup:true});await ctx.close();
 }
 console.log(JSON.stringify({engine,width,out}));
}finally{await browser.close();}
