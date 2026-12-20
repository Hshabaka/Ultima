/* C16 Graph filters, synthetic notes only. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), width=Number(process.env.WIDTH||390), engine=process.env.ENGINE||'chromium', touch=width<600;
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
assert.equal((await (await fetch(new URL('files.json',base))).json()).v,process.env.MANIFEST);
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width,height:800},hasTouch:touch,isMobile:touch&&engine!=='firefox'});
 await ctx.route('**/*',r=>{const req=r.request(),u=new URL(req.url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&req.method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture-token',exp:Date.now()+3600000}));});
 await ctx.addInitScript(()=>{const original=CanvasRenderingContext2D.prototype.fillText;window.graphFixtureDirections={};CanvasRenderingContext2D.prototype.fillText=function(label,...args){if(this.canvas.classList.contains('gcv'))window.graphFixtureDirections[label]=this.direction;return original.call(this,label,...args);};});
 const p=await ctx.newPage(); const errors=[]; p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async()=>{
  await Ultima.tree.createFromDraft('c16graphmixed',{title:'ملاحظات (Review 2026)'});
  await Ultima.tree.createFromDraft('c16graphopen',{title:'Open graph task',cb:1});
  await Ultima.tree.createFromDraft('c16graphdone',{title:'Done graph task',cb:1,done:true});
 });
 await p.goto(new URL('#/graph',base).href);
 const tasks=p.getByRole('button',{name:'Tasks in the graph',exact:true});await p.waitForFunction(()=>document.querySelector('.gtask')?.disabled===false);
 const shot=async name=>{if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${name}-${engine}-${width}.png`,animations:'disabled'});};
 const controls=p.locator('#hbar .gchip'), dims=el=>el.evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {label:e.getAttribute('aria-label')||e.textContent,size:[Math.round(r.width),Math.round(r.height)],left:r.left,right:r.right,center:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}));
 const buttons=await dims(controls), recenter=await p.getByRole('button',{name:'Recenter',exact:true}).count(), cv=p.locator('canvas.gcv'), live=p.locator('.glive');
 await cv.focus();for(let i=0;i<12&&!(await live.textContent()).includes('Review 2026');i++)await p.keyboard.press(']');
 assert.match(await live.textContent(),/Review 2026/);
 const announced=await live.evaluate(e=>({text:e.textContent,child:e.querySelector('bdi')?.textContent||null,childDirection:e.querySelector('bdi')?getComputedStyle(e.querySelector('bdi')).direction:null}));
 await tasks.focus();await p.keyboard.press('Enter');
 const menu=p.getByRole('menu',{name:'Tasks in the graph'});await menu.waitFor();
 const options=menu.getByRole('menuitemradio');const picks=await dims(options);
 const focus=()=>p.evaluate(()=>document.activeElement?.getAttribute('role')||document.activeElement?.className||'');
 const opened=await focus(), first=await options.evaluateAll(es=>es.findIndex(e=>e===document.activeElement));await p.keyboard.press('ArrowDown');const direction=await focus(), second=await options.evaluateAll(es=>es.findIndex(e=>e===document.activeElement));
 await shot('graph-menu');await p.keyboard.press('Escape');await menu.waitFor({state:'hidden'});const escaped=await focus();
 const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);await shot('graph');
 const canvasDirections=await p.evaluate(()=>window.graphFixtureDirections);
 const crumb=await p.locator('#pathbox .pcur').evaluate(e=>({s:e.textContent,width:e.clientWidth,scroll:e.scrollWidth}));
 console.log(JSON.stringify({engine,width,touch,buttons,picks,recenter,opened,direction,escaped,first,second,announced,canvasDirections,crumb,overflow,errors}));
 if(!process.env.BASELINE){
  assert.equal(overflow,0);assert.equal(announced.childDirection,'rtl');assert.equal(announced.child,'ملاحظات (Review 2026)');
  assert.equal(recenter,0);
  if(touch)assert.ok([...buttons,...picks].every(v=>v.size.every(n=>n>=44)&&v.center));
  assert.equal(opened,'menuitemradio');assert.equal(direction,'menuitemradio');assert.match(escaped,/gtask/);
  assert.equal(first,0);assert.equal(second,1);
  assert.equal(canvasDirections['ملاحظات (Review 2026)'],'rtl');assert.equal(canvasDirections['Open graph task'],'ltr');
  assert.equal(crumb.s,'Graph');assert.ok(crumb.width>=crumb.scroll,'visible Graph breadcrumb fits');
  await p.keyboard.press('ArrowUp');await menu.waitFor();assert.equal(await options.evaluateAll(es=>es.findIndex(e=>e===document.activeElement)),2);
  await p.keyboard.press('Home');assert.equal(await options.evaluateAll(es=>es.findIndex(e=>e===document.activeElement)),0);
  await p.keyboard.press('End');assert.equal(await options.evaluateAll(es=>es.findIndex(e=>e===document.activeElement)),2);
  await p.keyboard.press('Tab');await menu.waitFor({state:'hidden'});assert.doesNotMatch(await focus(),/gtask/);
  await tasks.focus();await p.keyboard.press('ArrowDown');await p.keyboard.press('ArrowDown');
  await p.evaluate(()=>window.graphFixtureDirections={});await p.keyboard.press('Enter');
  await p.waitForFunction(()=>!document.querySelector('.gtask')?.disabled&&document.activeElement===document.querySelector('.gtask'));
  await p.keyboard.press('Enter');await menu.waitFor();assert.equal(await options.nth(1).getAttribute('aria-checked'),'true');
  assert.equal(await p.evaluate(()=>localStorage.getItem('ultima.graph.tasks')),'none');
  await p.waitForFunction(()=>window.graphFixtureDirections['Home']==='ltr');
  assert.equal(await p.evaluate(()=>Object.keys(window.graphFixtureDirections).filter(x=>x.endsWith(' graph task')).length),0);
  await p.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
  if(touch){const b=await tasks.boundingBox();await p.touchscreen.tap(b.x+2,b.y+b.height/2);await menu.waitFor();const opt=await options.nth(0).boundingBox();await p.touchscreen.tap(opt.x+4,opt.y+4);await menu.waitFor({state:'hidden'});assert.equal(await p.evaluate(()=>localStorage.getItem('ultima.graph.tasks')),'all');}
  await p.goto(base.href);await p.waitForFunction(()=>!document.querySelector('.gbar'));
  assert.equal(await p.evaluate(()=>Ultima.layers.count()),0);
  assert.deepEqual(errors,[]);
 }
}finally{await browser.close();}
