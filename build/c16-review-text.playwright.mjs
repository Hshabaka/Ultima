/* Mixed-direction title review on two local tabs. Synthetic fixtures only. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), engine=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390), touch=width<600;
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
assert.equal((await (await fetch(new URL('files.json',base))).json()).v,process.env.MANIFEST);
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const titles={saved:'الحالة (Review 2026) 42',pending:'Pending (ملاحظات 7) <draft> 2026',newer:'نسخة جديدة (Review 2027)'};
try{
 const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width,height:810},hasTouch:touch,isMobile:touch&&engine!=='firefox'});
 await ctx.route('**/*',r=>{const q=r.request(),u=new URL(q.url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&q.method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture-token',exp:Date.now()+3600000}));});
 const a=await ctx.newPage(),p=await ctx.newPage(),errors=[];for(const pg of [a,p]){pg.setDefaultTimeout(8500);pg.on('pageerror',e=>errors.push(e.message));}
 await a.goto(base.href); await a.locator('#signin.on').waitFor();
 await a.evaluate(async()=>{for(const id of ['c16-review-direct','c16-review-append'])await Ultima.tree.createFromDraft(id,{title:'Original demo title'});});
 const go=(pg,hash)=>pg.goto(new URL(hash,base).href), change=(id,title)=>a.evaluate(([id,title])=>Ultima.tree.patch(id,{title}),[id,title]);
 const snapshot=id=>a.evaluate(async id=>{const n=(await Ultima.tree.load()).get(id);return {title:n.title,fields:n.fl?.length||0};},id);
 const flush=()=>p.evaluate(()=>Ultima.outline.flushAndCheck());
 const shot=async name=>{if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${name}-${engine}-${width}.png`,animations:'disabled'});};
 const display=async(dialog,saved,pending,name)=>{
  const details=await dialog.locator('.ptext').evaluate(e=>({text:e.textContent,dir:getComputedStyle(e).direction,values:[...e.querySelectorAll('bdi')].map(x=>({s:x.textContent,dir:getComputedStyle(x).direction})),literalNoElement:!e.querySelector('draft'),overflow:e.scrollWidth>e.clientWidth}));
  assert.ok(details.text.includes(saved)&&details.text.includes(pending));
  const buttons=await dialog.locator('button').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {label:e.getAttribute('aria-label')||e.textContent,w:Math.round(r.width),h:Math.round(r.height),center:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}));
  await shot(name);
  if(!process.env.BASELINE){
   assert.deepEqual(details.values,[{s:saved,dir:'rtl'},{s:pending,dir:'ltr'}]);assert.equal(details.dir,'ltr');assert.equal(details.overflow,false);assert.equal(details.literalNoElement,true);
   if(touch)assert.ok(buttons.every(b=>b.w>=44&&b.h>=44&&b.center),JSON.stringify(buttons));
  }
  return {details,buttons};
 };
 const direct='c16-review-direct';await go(p,'#/p/'+direct);
 const box=p.getByRole('textbox',{name:'Page title'});assert.equal(await box.inputValue(),'Original demo title');
 await change(direct,titles.saved);await box.fill(titles.pending);await box.press('Enter');
 const review=p.getByRole('dialog',{name:'Review title',exact:true});await review.waitFor();const first=await display(review,titles.saved,titles.pending,'review-direct');
 await review.getByRole('button',{name:'Keep saved title',exact:true}).click();
 const confirm=p.getByRole('dialog',{name:'Apply your pending title?',exact:true});await confirm.waitFor();const second=await display(confirm,titles.saved,titles.pending,'review-confirm');
 await change(direct,titles.newer);await confirm.getByRole('button',{name:'Apply pending title',exact:true}).click();assert.equal(await flush(),false);
 assert.equal((await snapshot(direct)).title,titles.newer);
 await p.getByRole('button',{name:'Review title',exact:true}).click();await review.waitFor();await display(review,titles.newer,titles.pending,'review-refreshed');
 await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();await p.waitForFunction(async()=>await Ultima.outline.flushAndCheck());assert.equal((await snapshot(direct)).title,titles.newer);
 const append='c16-review-append';await go(p,'#/h/nd');const line=p.locator('[data-id="'+append+'"]').getByRole('textbox',{name:'Line',exact:true});assert.equal(await line.inputValue(),'Original demo title');
 await change(append,titles.saved);await line.fill(titles.pending+' /');await p.getByRole('option',{name:'Text',exact:true}).click();assert.equal(await flush(),false);
 const addition=p.getByRole('dialog',{name:'Review title before adding field',exact:true});const launch=p.getByRole('button',{name:'Review title',exact:true});await launch.click();await addition.waitFor();
 const third=await display(addition,titles.saved,titles.pending,'review-append');
 await p.keyboard.press('Escape');await addition.waitFor({state:'hidden'});assert.equal(await flush(),false);assert.deepEqual(await snapshot(append),{title:titles.saved,fields:0});
 await launch.click();await addition.getByRole('button',{name:'Keep saved title and add field',exact:true}).click();assert.equal(await flush(),true);assert.deepEqual(await snapshot(append),{title:titles.saved,fields:1});
 assert.deepEqual(errors,[]); console.log(JSON.stringify({engine,width,first,second,third}));
}finally{await browser.close();}
