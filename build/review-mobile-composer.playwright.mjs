/* Use browser touch for navigation and mock visualViewport keyboard geometry in Chromium. */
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
  await p.goto(base.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(async()=>{
   const U=Ultima;
   await U.data.save('/home-tabs.json',U.format.encode({tabs:[{id:'nd',name:'Not defined',order:0},{id:'work',name:'Work',order:1}]}));
   await U.tree.createFromDraft('root-page',{title:'Launch project',tab:'work'});
   await U.tree.createFromDraft('child-page',{title:'Launch checklist',parent:'root-page'});
   await U.tree.createFromDraft('child-row',{title:'Confirm launch date',parent:'child-page'});
   await U.home.load();U.refresh();
  });
  const bar=p.locator('.addbar:not([hidden])'), home=p.locator('#homebtn'), branch=p.locator('#dock-tabs'), input=bar.locator('.abin');
  const launch=p.locator('#dock-add'), close=bar.getByRole('button',{name:'Close composer',exact:true});
  const collapsed=async()=>{await launch.waitFor();await bar.waitFor({state:'hidden'});};
  const open=async()=>{
   await collapsed();const h=await home.boundingBox();
   assert(h&&h.width===50&&Math.abs(h.x+h.width/2-width/2)<1&&height-h.y-h.height===9);
   await launch.tap();await input.waitFor();const a=await bar.boundingBox();
   assert(a&&a.width===width-16&&a.y===h.y+4&&a.height===42);
   assert.equal(await home.isVisible(),false);
  };
  await collapsed();await home.locator('.geo-network').waitFor();
  const network=home.locator('.geo-network');
  await p.waitForFunction(()=>Number(document.querySelector('#homebtn .geo-network')?.dataset.networkBeat)>4);
  const beat=await network.getAttribute('data-network-beat');
  await p.waitForFunction(beat=>document.querySelector('#homebtn .geo-network')?.dataset.networkBeat!==beat,beat);
  await open();
  const accent=await launch.evaluate(e=>getComputedStyle(e.parentNode,'::after').backgroundColor);
  assert.equal(accent,await p.evaluate(()=>{const s=document.createElement('span');s.style.color='var(--qf-ring)';document.body.append(s);const c=getComputedStyle(s).color;s.remove();return c;}));
  await p.emulateMedia({reducedMotion:'reduce'});
  await bar.getByRole('button',{name:/Choose where the line goes/}).tap();
  await bar.getByRole('button',{name:'Work',exact:true}).tap();
  await input.fill('New line for Work');await input.press('Enter');
  await p.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='New line for Work'&&n.tab==='work'));
  await close.tap();
  for(const [route,title] of [['root-page','Launch project'],['child-page','Launch checklist']]){
   await p.evaluate(id=>Ultima.go('p/'+id),route);
   await p.waitForFunction(title=>document.querySelector('#hbar .ptitle')?.value===title,title);
   await open();assert.equal(await bar.locator('.abtarget').innerText(),title);
   await bar.getByRole('button',{name:'Blocks',exact:true}).tap();
   await p.getByRole('option',{name:'Text',exact:true}).waitFor();await p.keyboard.press('Escape');
   await input.tap();await p.evaluate(kb=>{
    const vv=window.visualViewport;
    Object.defineProperty(vv,'height',{configurable:true,value:window.innerHeight-kb});
    vv.dispatchEvent(new Event('resize'));
   },kb);
   await home.waitFor({state:'hidden'});
   const a=await bar.boundingBox();assert(a&&a.width>=width-25&&a.y+a.height<=height-kb-7&&a.y+a.height>=height-kb-9);
   await input.fill('Child entry from '+route);await input.press('Enter');
   await p.waitForFunction(async id=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='Child entry from '+id&&n.parent===id),route);
   await input.blur();await p.evaluate(()=>{delete window.visualViewport.height;window.visualViewport.dispatchEvent(new Event('resize'));});
   await close.tap();await collapsed();
  }
  await p.locator('#tabsbtn').tap(); await branch.waitFor();
  assert.deepEqual(await branch.locator('button').allTextContents(),['Not defined','Work','Default']);
  if(process.env.SHOTS&&theme==='night')await p.screenshot({path:process.env.SHOTS+'/composer-actual-tabs.png',animations:'disabled'});
  await p.keyboard.press('Escape'); await branch.waitFor({state:'hidden'});
  await p.locator('#graphbtn').tap(); await p.waitForURL('**/#/graph'); await p.locator('.gtask:enabled').waitFor();
  await home.tap(); await p.waitForURL(u=>!u.hash); await collapsed();
  assert.deepEqual(errors,[]);console.log({width,theme,row:true,animation:true,graphTap:true,keyboardGeometry:true,homeTarget:true,crossPageDestination:true});await c.close();
 }
}finally{await b.close();}
