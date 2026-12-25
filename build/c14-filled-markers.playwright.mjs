/* Preserve the two colored SVG shapes when replacing their duplicate markup builders. */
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
   const dots=await p.evaluate(async()=>{
    const U=Ultima;
    await U.data.save('/tags/c14-marker.json',U.format.encode({id:'c14-marker',name:'لون (Color)',color:'#185e98',fields:[],views:[{id:'list',name:'List',type:'list'}]}));
    return [[ '#abc',undefined],[ '#A9b1f2','dotsvg'],['#12345678','dotsvg'],['red',undefined],['',undefined]].map(([color,cls])=>{
     const e=U.fields.dot(color,cls),part=e.firstElementChild;
     return {outer:e.outerHTML,fill:part.getAttribute('fill'),class:e.getAttribute('class'),ns:part.namespaceURI};
    });
   });
   assert.deepEqual(dots.map(e=>[e.fill,e.class,e.ns]),[['#abc','dot'],['#A9b1f2','dotsvg'],['#12345678','dotsvg'],['#9aa0a6','dot'],['#9aa0a6','dot']].map(arr=>arr.concat('http://www.w3.org/2000/svg')));
   await p.goto(new URL('#/t/c14-marker',base).href);
   const hash=p.locator('.ttitle .thash');const svg=hash.locator('svg.thashdot');await svg.waitFor();
   await p.evaluate(async()=>{await document.fonts.ready;for(let j=0;j<10;j++)await new Promise(requestAnimationFrame);});
   const mark=await svg.evaluate(el=>({outer:el.outerHTML,ns:el.namespaceURI,color:getComputedStyle(el.firstElementChild).fill,shape:el.firstElementChild.localName}));
   assert.deepEqual([mark.ns,mark.color,mark.shape],['http://www.w3.org/2000/svg','rgb(24, 94, 152)','rect']);
   const shot=await hash.screenshot({animations:'disabled',...(process.env.SHOTS?{path:`${process.env.SHOTS}/${engine}-${width}-${i}-tag-marker.png`}:{})});
   assert.deepEqual(errors,[]);results.push({dots,mark,shot});
  }finally{await c.close();}
 }
 if(compareBaseline)assert.deepEqual(results[0],results[1]);
 console.log(JSON.stringify({engine,width,dotCases:5,tagMarkerSvgAndPixelsExact:compareBaseline}));
}finally{await b.close();}
