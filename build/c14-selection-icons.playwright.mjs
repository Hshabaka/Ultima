/* Compare exact toolbar glyphs, accessible names and normal interaction before/after the SVG renderer consolidation. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390), touch=width<500;
const compareBaseline=!!process.env.BEFORE;
const bases=[...(compareBaseline?[new URL(process.env.BEFORE)]:[]),new URL(process.env.AFTER||process.env.BASE)];
for(const u of bases)assert.ok(u.hostname==='127.0.0.1'||u.href==='https://hshabaka.github.io/Ultima/');
const expected=[...(compareBaseline?[process.env.BASE_MANIFEST]:[]),process.env.MANIFEST];
const b=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome',args:['--disable-gpu','--disable-lcd-text']}:{ });
const results=[];
try{
 for(const [i,base] of bases.entries()){
  const c=await b.newContext({serviceWorkers:'block',hasTouch:touch,isMobile:touch&&engine!=='firefox',viewport:{width,height:820},reducedMotion:'reduce',locale:'ar-SA'});
  try{
   await c.route('**/*',r=>{const url=new URL(r.request().url());return url.origin===base.origin&&url.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',exp:Date.now()+3600000}));});
   const p=await c.newPage(),errors=[];p.setDefaultTimeout(9500);p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base.href);await p.locator('#signin.on').waitFor();
   assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),expected[i]);
   await p.evaluate(async()=>{const U=Ultima;await U.tree.createFromDraft('c14-folder',{title:'مجموعة (Folder)'});await U.tree.createFromDraft('c14-child',{title:'عينة (Sample)',parent:'c14-folder',cb:1});await U.tree.createFromDraft('c14-neighbor',{title:'مكان آخر (Destination)'});});
   await p.evaluate(()=>Ultima.go('p/c14-folder'));
   await p.locator('.ipbody').waitFor();
   const dot=p.locator('.oitem[data-id="c14-child"] .seldot').first();
   await dot.waitFor().catch(async error=>{console.error({state:await p.evaluate(()=>({route:Ultima.current,text:document.querySelector('#view').innerText,rows:[...document.querySelectorAll('.oitem')].map(e=>[e.dataset.id,!!e.querySelector('.seldot')])}))});throw error;});
   if(touch) await dot.tap();else await dot.click();
   const toolbar=p.getByRole('toolbar',{name:'Selected lines',exact:true});await toolbar.waitFor();
   await p.evaluate(async()=>{await document.fonts.ready;for(let j=0;j<10;j++)await new Promise(requestAnimationFrame);});
   const actual=await toolbar.getByRole('button').evaluateAll(buttons=>buttons.map(button=>{
    const glyph=button.querySelector('svg'), r=glyph.getBoundingClientRect(), style=getComputedStyle(glyph);
    return {name:button.getAttribute('aria-label'),title:button.title,hidden:glyph.getAttribute('aria-hidden'),ns:glyph.namespaceURI,outer:glyph.outerHTML,width:r.width,height:r.height,stroke:style.stroke};
   }));
   assert.equal(actual.length,7);assert.ok(actual.every(x=>x.hidden==='true'&&x.ns==='http://www.w3.org/2000/svg'&&x.width>0&&x.height>0));
   const image=await toolbar.screenshot({animations:'disabled',...(process.env.SHOTS?{path:`${process.env.SHOTS}/${engine}-${width}-${i}-selection.png`}:{})});
   await toolbar.getByRole('button',{name:'Move selected lines',exact:true}).click();
   const picker=p.getByRole('dialog',{name:'Move to',exact:true});await picker.waitFor();
   await p.keyboard.press('Escape');await picker.waitFor({state:'hidden'});
   assert.equal(await p.evaluate(async()=> (await Ultima.tree.load()).get('c14-child').parent),'c14-folder');
   assert.deepEqual(errors,[]);results.push({actual,image});
  }finally{await c.close();}
 }
 if(compareBaseline)assert.deepEqual(results[1],results[0]);
 console.log(JSON.stringify({engine,width,glyphs:results[0].actual.length,svgMarkupAndPixelsExact:compareBaseline,movePickerOpensAndCancels:true,noteParentUnchanged:true}));
}finally{await b.close();}
