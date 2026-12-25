/* Compare the rendered filter rows and native interactions in the three header controls. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||390),touch=width<500;
const compareBaseline=!!process.env.BEFORE;
const bases=[...(compareBaseline?[new URL(process.env.BEFORE)]:[]),new URL(process.env.AFTER||process.env.BASE)];
for(const u of bases)assert.ok(u.hostname==='127.0.0.1'||u.href==='https://hshabaka.github.io/Ultima/');
const expected=[...(compareBaseline?[process.env.BASE_MANIFEST]:[]),process.env.MANIFEST];
const b=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome',args:['--disable-gpu','--disable-lcd-text']}:{ });
const results=[],chips=process.env.C14_CHIPS==='1';
try{
 for(const [i,base] of bases.entries()){
  const c=await b.newContext({serviceWorkers:'block',hasTouch:touch,isMobile:touch&&engine!=='firefox',viewport:{width,height:820},reducedMotion:'reduce',locale:'ar-SA'});
  try{
   await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',exp:Date.now()+3600000}));});
   const p=await c.newPage(),errors=[];p.setDefaultTimeout(9500);p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base.href);await p.locator('#signin.on').waitFor();
   assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),expected[i]);
   const report={};
   const capture=async(name,list)=>{
    await list.waitFor();
    await p.evaluate(async()=>{await document.fonts.ready;for(let j=0;j<8;j++)await new Promise(requestAnimationFrame);});
    const rows=await list.locator('.abp-row').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return {markup:e.outerHTML,box:[r.x,r.y,r.width,r.height]};}));
    const image=await list.screenshot({animations:'disabled',...(process.env.SHOTS?{path:`${process.env.SHOTS}/${engine}-${width}-${i}-${name}.png`}:{})});
    report[name]={rows,image};return rows;
   };
   const captureChips=async(name,bar)=>{
    if(!chips)return;
    await bar.waitFor();
    await p.evaluate(async()=>{await document.fonts.ready;for(let j=0;j<8;j++)await new Promise(requestAnimationFrame);});
    const buttons=await bar.locator('button.tkfbtn').evaluateAll(els=>els.map(e=>{
     const r=e.getBoundingClientRect();return {attributes:[...e.attributes].map(a=>[a.name,a.value]).sort(),children:e.innerHTML,box:[r.x,r.y,r.width,r.height]};
    }));
    assert.ok(buttons.length>=3);
    const image=await bar.screenshot({animations:'disabled',...(process.env.SHOTS?{path:`${process.env.SHOTS}/${engine}-${width}-${i}-${name}-chips.png`}:{})});
    report[name+'Chips']={buttons,image};
   };
   await p.goto(new URL('#/search',base).href);
   let trigger=p.getByRole('button',{name:'Search in: All',exact:true});await trigger.waitFor();await captureChips('search',p.locator('.srchfilters'));await trigger.click();
   const search=p.getByRole('listbox',{name:'Search in',exact:true});
   assert.ok((await capture('search',search)).length>=3);
   await search.getByRole('option',{name:/^Tasks Tasks page$/}).click();
   trigger=p.getByRole('button',{name:'Search in: Tasks',exact:true});await trigger.click();
   assert.equal(await search.getByRole('option',{name:/^Tasks Tasks page$/}).getAttribute('aria-selected'),'true');
   await p.keyboard.press('Escape');await search.waitFor({state:'hidden'});
   await p.goto(new URL('#/tasks',base).href);
   trigger=p.getByRole('button',{name:'Show: Open',exact:true});await trigger.waitFor();await captureChips('tasks',p.locator('.tkbar'));await trigger.click();
   const tasks=p.getByRole('listbox',{name:'Show',exact:true});
   assert.equal((await capture('tasks',tasks)).length,3);
   await tasks.getByRole('option',{name:/^Completed Show$/}).click();
   trigger=p.getByRole('button',{name:'Show: Completed',exact:true});await trigger.click();
   assert.equal(await tasks.getByRole('option',{name:/^Completed Show$/}).getAttribute('aria-selected'),'true');
   await p.keyboard.press('Escape');await tasks.waitFor({state:'hidden'});
   await p.goto(new URL('#/graph',base).href);
   trigger=p.getByRole('button',{name:'Tasks in the graph',exact:true});
   await p.waitForFunction(()=>document.querySelector('.gtask')?.disabled===false);await captureChips('graph',p.locator('.gbar'));
   await trigger.focus();await p.keyboard.press('ArrowDown');
   const graph=p.getByRole('menu',{name:'Tasks in the graph',exact:true}),opts=graph.getByRole('menuitemradio');
   assert.equal((await capture('graph',graph)).length,3);
   assert.equal(await opts.nth(0).evaluate(e=>e===document.activeElement),true);
   await p.keyboard.press('ArrowDown');assert.equal(await opts.nth(1).evaluate(e=>e===document.activeElement),true);
   await p.keyboard.press('Enter');await graph.waitFor({state:'hidden'});
   await p.waitForFunction(()=>document.querySelector('.gtask')?.disabled===false&&document.activeElement===document.querySelector('.gtask'));
   assert.equal(await p.evaluate(()=>localStorage.getItem('ultima.graph.tasks')),'none');
   await trigger.click();assert.equal(await opts.nth(1).getAttribute('aria-checked'),'true');
   await p.keyboard.press('Escape');await graph.waitFor({state:'hidden'});
   assert.equal(await p.evaluate(()=>Ultima.layers.count()),0);
   assert.deepEqual(errors,[]);results.push(report);
  }finally{await c.close();}
 }
 if(compareBaseline)assert.deepEqual(results[0],results[1]);
 console.log(JSON.stringify({engine,width,views:Object.keys(results[0]),markupGeometryPixelsExact:compareBaseline,selectedOptionsKeyboardEscapePreserved:true}));
}finally{await b.close();}
