/* Stable header paint and spinner placement against exact old/new static bytes. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE),engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||390),touch=width<500;
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const manifest=await (await fetch(new URL('files.json',base))).json();
assert.equal(manifest.v,process.env.MANIFEST);
const startup=manifest.files.includes('js/app.js')?'js/app.js':'js/workspace-ui-bundle.js';
const b=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const results=[];
try{
 for(const theme of ['light','dark','oled'])for(const signedIn of [false,true]){
  const c=await b.newContext({viewport:{width,height:820},hasTouch:touch,isMobile:touch&&engine!=='firefox',reducedMotion:'reduce',serviceWorkers:'block',colorScheme:'light'});
  let release, at;
  const ready=new Promise(r=>{at=r;}),blocked=new Promise(r=>{release=r;});
  const stall=engine!=='webkit';
  try{
   await c.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==base.origin||!u.pathname.startsWith(base.pathname)||req.method()!=='GET')return route.abort();if(stall&&u.pathname===new URL(startup,base).pathname){at();await blocked;}return route.continue();});
   await c.addInitScript(({signedIn,theme})=>{
    localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.theme',theme);
    if(signedIn)localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture-token',exp:Date.now()+3600000}));
    window.framesSeen=[];
    const sample=()=>{const btn=document.getElementById('signin'),css=getComputedStyle(document.documentElement);if(btn&&css.getPropertyValue('--bg'))window.framesSeen.push({bg:css.backgroundColor,visibility:getComputedStyle(btn).visibility,active:btn.classList.contains('on')});if(window.framesSeen.length<150)requestAnimationFrame(sample);};requestAnimationFrame(sample);
   },{signedIn,theme});
   const p=await c.newPage();p.setDefaultTimeout(9000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
   let colors=[];
   if(stall){
    await Promise.all([p.goto(base.href,{waitUntil:'commit'}),ready]);
    await p.waitForFunction(()=>window.framesSeen.length>=5);
    const early=await p.evaluate(()=>[...window.framesSeen]);colors=[...new Set(early.map(x=>x.bg))];assert.equal(colors.length,1);assert.notEqual(colors[0],'rgba(0, 0, 0, 0)');assert.ok(early.every(x=>x.visibility==='hidden'&&!x.active));
   }else await p.goto(base.href);
   const header=p.locator('#hbar');const screenshot=async name=>{
    const path=process.env.SHOTS&&`${process.env.SHOTS}/${engine}-${width}-${theme}-${signedIn?'in':'out'}-${name}.png`;
    let bytes;
    if(name==='boot'&&engine==='chromium'){
     const cdp=await c.newCDPSession(p);const png=await cdp.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width,height:48,scale:1}});await cdp.detach();bytes=Buffer.from(png.data,'base64');
     if(path){const {writeFile}=await import('node:fs/promises');await writeFile(path,bytes);}
    }else if(name==='boot')return null;
    else bytes=await header.screenshot({path:path||undefined,animations:'disabled'});
    return createHash('sha256').update(bytes).digest('hex');
   };
   const before=await screenshot('boot');release();
   await p.waitForFunction(signedIn=>{const b=document.querySelector('#signin');return !b.hasAttribute('data-starting')&&getComputedStyle(b).visibility==='visible'&&b.classList.contains('on')===signedIn;},signedIn);
   const settled=await screenshot('settled');
   const state=()=>p.evaluate(()=>{
    const spin=document.getElementById('spin'),r=spin.getBoundingClientRect(),s=getComputedStyle(spin);
    return {bg:getComputedStyle(document.documentElement).backgroundColor,theme:document.documentElement.dataset.theme||'light',parent:spin.parentElement.id,total:document.querySelectorAll('#spin').length,dock:!!document.querySelector('#bbar #spin'),display:s.display,size:[Math.round(r.width),Math.round(r.height)]};
   });
   const resting=await state();assert.deepEqual([resting.parent,resting.total,resting.dock,resting.display],['signin',1,false,'none']);if(stall)assert.equal(resting.bg,colors[0]);assert.equal(resting.theme,theme);
   await p.locator('#signin').evaluate(e=>e.classList.add('sync'));
   const syncing=await state();assert.equal(syncing.display,'block');assert.ok(syncing.size.every(n=>n>0));const sync=await screenshot('sync');
   await p.locator('#signin').evaluate(e=>e.classList.remove('sync'));
   const routes=[];if(signedIn)for(const name of ['tasks','graph','search']){
    await p.goto(new URL('#/'+name,base).href);await p.waitForFunction(name=>Ultima.current===name,name);
    const r=await state();assert.equal(r.parent,'signin');assert.equal(r.dock,false);routes.push([name,r.parent,r.dock]);
   }
   assert.deepEqual(errors,[]);results.push({theme,signedIn,before,settled,sync,resting,syncing,routes});
  }finally{release();await c.close();}
 }
 console.log(JSON.stringify({engine,width,results}));
}finally{await b.close();}
