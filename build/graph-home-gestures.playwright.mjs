/* Real mouse and browser touch input on synthetic local data. No account or provider calls. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), engine=process.env.ENGINE||'chromium', touch=process.env.TOUCH==='1';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try {
 const c=await b.newContext({viewport:{width:touch?390:1280,height:820},hasTouch:touch,isMobile:touch&&engine!=='firefox',reducedMotion:process.env.MOTION||'reduce',serviceWorkers:'block'});
 await c.route('**/*',r=>{const q=r.request();return q.method()==='GET'&&new URL(q.url()).origin===base.origin?r.continue():r.abort();});
 await c.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   for(const type of ['pointerdown','pointerup','dblclick'])document.addEventListener(type,ev=>{if(ev.target.matches('.gcv'))(window.graphInputs??=[]).push([ev.type,ev.pointerType,ev.isTrusted]);},true);
   const label=CanvasRenderingContext2D.prototype.fillText;
   CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...rest){if(this.canvas.matches('.gcv')&&text==='Home'){const t=this.getTransform(), p=new DOMPoint(x,y-2-Math.min(10,15*Math.min(2,devicePixelRatio)/t.a)).matrixTransform(t);window.graphRoot=[p.x/Math.min(2,devicePixelRatio),p.y/Math.min(2,devicePixelRatio)];}return label.call(this,text,x,y,...rest);};
 });
 const p=await c.newPage();p.setDefaultTimeout(7000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base.href);await p.locator('#signin.on').waitFor();await p.locator('.home-composer .abin').waitFor();
 const xy=async l=>{const r=await l.boundingBox();assert(r);return{x:r.x+r.width/2,y:r.y+r.height/2};};
 const home=p.locator('#homebtn'),dial=p.locator('.hts-dial'),entry=dial.getByRole('button',{name:'Graph',exact:true});
 const cd=touch&&engine==='chromium'?await c.newCDPSession(p):null;
 if(touch)assert.ok(cd,'Actual touch drag is provided by the Chromium input driver');
 let unhold,held=false;
 if(process.env.HOLD)await p.route('**/js/graph.js',async route=>{held=true;await new Promise(resolve=>{unhold=resolve;});await route.continue();});
 const td=(type,point)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const interpolate=async(a,z)=>{for(let n=1;n<=8;n++)await td('touchMove',{x:a.x+(z.x-a.x)*n/8,y:a.y+(z.y-a.y)*n/8});};
 if(cd){const from=await xy(home);await td('touchStart',from);await entry.waitFor();await interpolate(from,await xy(entry));await td('touchEnd');}
 else {await home.hover();await entry.waitFor();await entry.click();}
 await p.waitForURL('**/#/graph');
 if(process.env.HOLD){
  try{
   if(process.env.BASELINE){
    await p.waitForFunction(()=>document.querySelector('.hts-dial')?.inert);
    await p.waitForTimeout(380);
    assert.equal(held,true);assert.equal(await dial.isVisible(),true);assert.equal(await p.locator('.hts-wash').isVisible(),true);assert.equal(await p.locator('.gcv').count(),0);
    assert.equal(await p.getByText('Loading Graph…',{exact:true}).count(),0);
    console.log('Prior release: the inert Home dial still covers Home while the Graph script waits.');
   }else{await p.getByText('Loading Graph…',{exact:true}).waitFor({timeout:2000});await dial.waitFor({state:'hidden',timeout:2000});assert.equal(held,true);}
  }
  finally{if(unhold)unhold();}
 }
 await dial.waitFor({state:'hidden'});
 const cv=p.locator('canvas.gcv');await p.waitForFunction(()=>window.graphRoot&&document.querySelector('.gtask')?.disabled===false).catch(async err=>{console.error(await p.evaluate(()=>({body:document.getElementById('view').innerText,root:window.graphRoot,graph:typeof Ultima.graphRender,canvas:!!document.querySelector('.gcv'),disabled:document.querySelector('.gtask')?.disabled})),errors);throw err;});
 const rect=await cv.boundingBox();assert(rect.width>250&&rect.height>250);const empty={x:rect.x+40,y:rect.y+145};
 assert.equal(await p.evaluate(a=>document.elementFromPoint(a.x,a.y).className,empty),'gcv');
 const root=()=>p.evaluate(()=>window.graphRoot);
 const getMoved=(before,threshold)=>p.waitForFunction(([a,n])=>Math.hypot(graphRoot[0]-a[0],graphRoot[1]-a[1])>n,[before,threshold]);
 const before=await root();const end={x:empty.x+70,y:empty.y+45};
 async function drag(a,z,check){if(cd){await td('touchStart',a);await interpolate(a,z);if(check)await check();await td('touchEnd');}else{await p.mouse.move(a.x,a.y);await p.mouse.down();await p.mouse.move(z.x,z.y,{steps:8});if(check)await check();await p.mouse.up();}}
 await drag(empty,end,()=>getMoved(before,50));
 const panned=await root();assert.ok(Math.hypot(panned[0]-before[0],panned[1]-before[1])>50);
 if(cd){for(let i=0;i<2;i++){await td('touchStart',empty);if(process.env.TOUCH_DRIFT)await td('touchMove',{x:empty.x+6,y:empty.y+3});await td('touchEnd');}}else await p.mouse.dblclick(empty.x,empty.y);
 if((process.env.MOTION||'reduce')==='reduce')await p.waitForFunction(a=>Math.hypot(graphRoot[0]-a[0],graphRoot[1]-a[1])<1.1,before);
 else await getMoved(panned,45);
 const after=await root(), buttonCount=await p.getByRole('button',{name:'Recenter',exact:true}).count();
 const inputs=await p.evaluate(()=>window.graphInputs);assert.ok(inputs.length>=6&&inputs.every(x=>x[2]));assert.ok(inputs.some(x=>x[1]===(touch?'touch':'mouse')));
 if(!process.env.BASELINE){assert.equal(buttonCount,0);const distant={x:empty.x+62,y:empty.y};
  await drag(empty,end,()=>getMoved(after,50));const moved=await root();
  if(cd){await p.touchscreen.tap(empty.x,empty.y);await p.touchscreen.tap(distant.x,distant.y);}
  else{await p.mouse.click(empty.x,empty.y);await p.mouse.click(distant.x,distant.y);}
  if((process.env.MOTION||'reduce')==='reduce')assert.deepEqual(await root(),moved,'Separate singles must not recenter');
  await cv.focus();await p.keyboard.press('0');
  if((process.env.MOTION||'reduce')==='reduce')await p.waitForFunction(a=>Math.hypot(graphRoot[0]-a[0],graphRoot[1]-a[1])<1.1,before);
  else await getMoved(moved,45);
 }
 const nodeStart=await root();const node={x:rect.x+nodeStart[0],y:rect.y+nodeStart[1]};const nodeEnd={x:node.x+45,y:node.y+27};
 await drag(node,nodeEnd,()=>getMoved(nodeStart,25));
 await p.waitForURL('**/#/graph');
 assert.deepEqual(errors,[]);
 if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${engine}-${touch?'touch':'mouse'}-${process.env.BASELINE?'before':'after'}.png`,animations:'disabled'});
 console.log(JSON.stringify({engine,touch,homeMenu:true,canvasHit:true,before,panned,after,nodeDrag:true,buttonCount,inputs}));
}finally{await b.close();}
