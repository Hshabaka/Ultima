/* Keep the seven existing cloud glyphs and their file-row rendering unchanged. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||390),touch=width<500;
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
   await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',exp:Date.now()+3600000}));});
   const p=await c.newPage(),errors=[];p.setDefaultTimeout(9500);p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base.href);await p.locator('#signin.on').waitFor();
   assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),expected[i]);
   const glyphs=await p.evaluate(()=>{
    const U=Ultima;
    return ['od','dbx','dl','upload','edit','cloud','pc'].map(name=>{
     const glyph=U.cloudUI.icon(name);
     return {name,outer:glyph.outerHTML,ns:glyph.namespaceURI,accessible:glyph.getAttribute('aria-hidden'),stroke:glyph.getAttribute('stroke'),paths:glyph.childElementCount};
    });
   });
   assert.ok(glyphs.every(g=>g.paths>0&&g.ns==='http://www.w3.org/2000/svg'&&g.accessible==='true'));
   assert.deepEqual(glyphs.map(g=>g.stroke),[null,null,...Array(5).fill('currentColor')]);
   await p.evaluate(()=>{
    const wrapper=document.createElement('section');wrapper.id='cloud-glyph-fixture';
    for(const provider of ['od','dbx'])wrapper.appendChild(Ultima.cloudUI.line({provider,id:'fixture-'+provider,rev:'fixture',name:`${provider} sample.pdf`,size:16},'Fixture'));
    Object.assign(wrapper.style,{position:'fixed',top:'105px',left:'10px',right:'10px',zIndex:'45'});
    document.body.appendChild(wrapper);
   });
   const row=p.locator('#cloud-glyph-fixture');
   await row.getByRole('button',{name:'Download for offline use',exact:true}).first().waitFor();
   const actual=await row.locator('svg.cl-mark').evaluateAll(els=>els.map(el=>el.outerHTML));
   assert.equal(actual.length,2);
   await p.evaluate(async()=>{await document.fonts.ready;for(let j=0;j<10;j++)await new Promise(requestAnimationFrame);});
   const shot=await row.screenshot({animations:'disabled',...(process.env.SHOTS?{path:`${process.env.SHOTS}/${engine}-${width}-${i}-cloud-glyphs.png`}:{})});
   assert.deepEqual(errors,[]);results.push({glyphs,actual,shot});
  }finally{await c.close();}
 }
 if(compareBaseline)assert.deepEqual(results[0],results[1]);
 console.log(JSON.stringify({engine,width,glyphs:7,providerMarkupAndFileRowPixelsExact:compareBaseline}));
}finally{await b.close();}
