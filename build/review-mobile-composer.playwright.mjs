/* Use real browser touch for taps and hold/slide; use visualViewport keyboard geometry in desktop Chromium. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 for (const [width,theme] of [[320,'light'],[390,'night'],[390,'dark'],[390,'oled']]) {
  const height=760,kb=285;
  const c=await b.newContext({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'no-preference'});
  await c.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  await c.addInitScript(theme=>{
   localStorage.setItem('ultima.theme',theme);localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'composer-fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
  },theme);
  const p=await c.newPage();p.setDefaultTimeout(6500);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const cd=await c.newCDPSession(p);
  const td=(type,point)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
  async function center(el){const r=await el.boundingBox();assert(r);return {x:r.x+r.width/2,y:r.y+r.height/2};}
  await p.goto(base.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(async()=>{
   const U=Ultima;
   await U.data.save('/home-tabs.json',U.format.encode({tabs:[{id:'nd',name:'Not defined',order:0},{id:'work',name:'Work',order:1}]}));
   await U.tree.createFromDraft('root-page',{title:'Launch project',tab:'work'});
   await U.tree.createFromDraft('child-page',{title:'Launch checklist',parent:'root-page'});
   await U.tree.createFromDraft('child-row',{title:'Confirm launch date',parent:'child-page'});
   await U.home.load();U.refresh();
  });
  const bar=p.locator('.addbar:not([hidden])'), home=p.locator('#homebtn'), dial=p.locator('#home-tab-dial'), input=bar.locator('.abin');
  async function row() {
   await bar.waitFor();await home.locator('.geo-network').waitFor();
   const [a,h]=await Promise.all([bar.boundingBox(),home.boundingBox()]);
   assert(a&&h&&h.width===50&&h.x>=a.x+a.width+7&&Math.abs(a.y+a.height/2-h.y-h.height/2)<1);
   assert(a.width>=238&&width-h.x-h.width===12&&height-h.y-h.height===12);
  }
  await row();
  const network=home.locator('.geo-network');
  await p.waitForFunction(()=>Number(document.querySelector('#homebtn .geo-network')?.dataset.networkBeat)>4);
  const beat=await network.getAttribute('data-network-beat');
  await p.waitForFunction(beat=>document.querySelector('#homebtn .geo-network')?.dataset.networkBeat!==beat,beat);
  await p.emulateMedia({reducedMotion:'reduce'});
  await bar.getByRole('button',{name:/Choose where the line goes/}).tap();
  await bar.getByRole('button',{name:'Work',exact:true}).tap();
  await input.fill('New line for Work');await input.press('Enter');
  await p.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='New line for Work'&&n.tab==='work'));
  for(const [route,title] of [['root-page','Launch project'],['child-page','Launch checklist']]){
   await p.evaluate(id=>Ultima.go('p/'+id),route);
   await p.waitForFunction(title=>document.querySelector('#hbar .ptitle')?.value===title,title);
   await row();assert.equal(await bar.locator('.abgo').count(),0);
   await bar.getByRole('button',{name:'Blocks',exact:true}).tap();
   await p.getByRole('option',{name:'Text',exact:true}).waitFor();await p.keyboard.press('Escape');
   await input.tap();await p.evaluate(kb=>{
    const vv=window.visualViewport;
    Object.defineProperty(vv,'height',{configurable:true,value:window.innerHeight-kb});
    vv.dispatchEvent(new Event('resize'));
   },kb);
   await home.waitFor({state:'hidden'});
   const a=await bar.boundingBox();assert(a&&a.width>=width-25&&a.y+a.height<=height-kb-7&&a.y+a.height>=height-kb-9);
   await input.fill('New child from the composer');await input.press('Enter');
   await p.waitForFunction(async id=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='New child from the composer'&&n.parent===id),route);
   await input.blur();await p.evaluate(()=>{delete window.visualViewport.height;window.visualViewport.dispatchEvent(new Event('resize'));});
   await home.waitFor();await row();
  }
  const start=await center(home);await td('touchStart',start);await dial.waitFor();
  const links=dial.locator('.hts-geo-vertex');assert.deepEqual(await links.evaluateAll(els=>els.map(e=>e.getAttribute('aria-label'))),['Not defined','Work','Tasks','Search','Graph','Tags']);
  assert(await links.evaluateAll(els=>els.every(e=>{const b=e.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;})));
  if(process.env.SHOTS&&theme==='night')await p.screenshot({path:process.env.SHOTS+'/composer-actual-held.png',animations:'disabled'});
  const to=await center(dial.getByRole('button',{name:'Graph',exact:true}));
  for(let i=1;i<=8;i++)await td('touchMove',{x:start.x+(to.x-start.x)*i/8,y:start.y+(to.y-start.y)*i/8});
  await td('touchEnd');await p.waitForURL('**/#/graph');await dial.waitFor({state:'hidden'});await p.locator('.gtask:enabled').waitFor();
  const h=await center(home);assert.equal(h.x,width/2);await home.tap();await p.waitForURL(u=>!u.hash);await row();
  assert.deepEqual(errors,[]);console.log({width,theme,row:true,animation:true,heldGraph:true,keyboardGeometry:true,homeTarget:true,childAdd:true});await c.close();
 }
}finally{await b.close();}
