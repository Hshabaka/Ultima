/* Warm the exact release without visiting Graph; test the first Graph visit with the browser offline. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({viewport:{width:390,height:820},hasTouch:true,reducedMotion:'reduce'});
 await c.route(url=>url.origin!==base.origin,r=>r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.theme','night');localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const warm=await c.newPage();await warm.goto(base.href);await warm.locator('#signin.on').waitFor();
 const manifest=await (await warm.request.get(new URL('files.json',base).href)).json();
 await warm.evaluate(async()=>{await Ultima.tree.createFromDraft('offline-review',{title:'Offline sample page'});});
 const cached=()=>warm.evaluate(async(v)=>{
  if(!navigator.serviceWorker.controller||!await caches.has('ult-release-pointer-v2'))return false;
  const index=await caches.open('ult-release-pointer-v2'), link=await index.match(new URL('__current-release__',location.href));
  const name=await link?.text();
  if(!name?.startsWith('ult-release-v2-'+v+'-'))return false;
  const release=await caches.open(name);
  return !!(await release.match(new URL('./',location.href))&&await release.match(new URL('js/graph.js',location.href)));
 },manifest.v);
 let prepared=false;
 for(let i=0;i<180&&!prepared;i++){
  prepared=await cached();
  if(!prepared)await new Promise(resolve=>setTimeout(resolve,75));
 }
 assert.ok(prepared,'The current release archived its root and Graph module before disconnect');
 assert.equal(await warm.evaluate(()=>typeof Ultima.graphRender),'undefined');
 await c.setOffline(true);
 const p=await c.newPage();await p.goto(new URL('index.html#/p/offline-review',base).href);await p.locator('#pathbox .ptitle').waitFor();
 assert.equal(await p.evaluate(()=>navigator.onLine),false);
 assert.equal(await p.locator('#pathbox .ptitle').inputValue(),'Offline sample page');
 assert.equal(await p.evaluate(()=>typeof Ultima.graphRender),'undefined');
 const xy=async l=>{const r=await l.boundingBox();return{x:r.x+r.width/2,y:r.y+r.height/2};};
 const cd=await c.newCDPSession(p), td=(type,point)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const from=await xy(p.locator('#homebtn')), target=p.locator('.hts-dial').getByRole('button',{name:'Graph',exact:true});
 await td('touchStart',from);await target.waitFor();const to=await xy(target);
 for(let i=1;i<=8;i++)await td('touchMove',{x:from.x+(to.x-from.x)*i/8,y:from.y+(to.y-from.y)*i/8});
 await td('touchEnd');const cv=p.locator('.gcv');
 await p.waitForFunction(()=>/^Graph, 3 nodes/.test(document.querySelector('.gcv')?.getAttribute('aria-label')));
 assert.equal(await cv.evaluate(e=>e.getBoundingClientRect().top===e.parentElement.getBoundingClientRect().top),true);
 assert.equal(await p.locator('.graph-source').count(),0);
 console.log({manifest:manifest.v,offlineBeforeFirstGraphVisit:true,realTouch:true,contextIsolated:true,noPathRow:true});
}finally{await b.close();}
