/* Paint sampling from fresh local Chromium with synthetic signed-in/signed-out fixtures. */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
const manifest=await (await fetch(new URL('files.json',base))).json();
const startup=manifest.files.includes('js/app.js')?'js/app.js':'js/workspace-ui-bundle.js';
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 for(const width of [390,1280])for(const signedIn of [true,false]){
  const c=await browser.newContext({viewport:{width,height:820},isMobile:width<500,hasTouch:width<500,serviceWorkers:'block'});
  await c.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  await c.addInitScript(signedIn=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   if(signedIn)localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   window.framesSeen=[];
   function sample(){
    const b=document.getElementById('signin');
    if(b){const s=getComputedStyle(b);window.framesSeen.push({v:s.visibility,c:s.borderColor,on:b.classList.contains('on')});}
    requestAnimationFrame(sample);
   }
   requestAnimationFrame(sample);
  },signedIn);
  let release, reached;
  const wait=new Promise(r=>{reached=r;});const blocked=new Promise(r=>{release=r;});
  await c.route(new URL(startup,base).href,async r=>{reached();await blocked;await r.continue();});
  const p=await c.newPage(); p.setDefaultTimeout(4500);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  try {
   const load=p.goto(base.href,{waitUntil:'commit'});
   await Promise.all([load,wait]);
   await p.waitForFunction(()=>framesSeen.length>=5);
   const pre=await p.evaluate(()=>framesSeen.slice());
   if(process.env.BASELINE){
    assert.ok(pre.some(x=>x.v==='visible'&&!x.on),'the startup frame is visible with the signed-out state');
   }else{
    assert.ok(pre.every(x=>x.v==='hidden'),'no unpainted account button has appeared');
    const h=p.locator('#hbar');assert.equal(await h.isVisible(),true,'the header space is retained');
   }
   if(process.env.SHOTS&&signedIn&&width===390){
    const cdp=await c.newCDPSession(p);const image=await cdp.send('Page.captureScreenshot',{format:'png'});
    await writeFile(process.env.SHOTS+'/before-boot.png',Buffer.from(image.data,'base64'));await cdp.detach();
   }
   release();
   await p.waitForFunction(signedIn=>{
    const b=document.querySelector('#signin');return getComputedStyle(b).visibility==='visible'&&b.classList.contains('on')===signedIn;
   },signedIn);
   const seen=await p.evaluate(()=>framesSeen);
   if(!process.env.BASELINE)assert.ok(!seen.some(x=>x.v==='visible'&&x.on!==signedIn));
   assert.deepEqual(errors,[]);
   if(process.env.SHOTS&&signedIn&&width===390)await p.screenshot({path:process.env.SHOTS+'/after-boot.png'});
  }finally{release();await c.close();}
 }
 console.log(process.env.BASELINE?'B08 baseline: slow first paint exposes signed-out account ring before known sign-in state.':'B08: phone and desktop startup never expose an unpainted account state; expected signed-in and signed-out presentations remain.');
}finally{await browser.close();}
