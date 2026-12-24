/* Real dock layout and routing against a disposable, local-only account fixture. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 for (const [width,height,touch] of [[390,760,true],[1280,800,false],[320,650,true]]) {
  const c=await b.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  await c.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  await c.addInitScript(()=>{
   localStorage.setItem('ultima.theme','dark');localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'dock-fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
  });
  const p=await c.newPage();p.setDefaultTimeout(6500);const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base.href);await p.locator('#signin.on').waitFor();
  assert.deepEqual(await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script'
    && /\/(?:graph|graph-model|tasks-model)\.js$/.test(r.name)).map(r=>r.name)),[], 'none of the on-demand models load on Home');
  await p.evaluate(async()=>{
   const U=Ultima;
   await U.data.save('/home-tabs.json',U.format.encode({unknown:'keep',tabs:[{id:'nd',name:'Not defined',order:0},{id:'work',name:'Work',order:1},{id:'personal',name:'شخصي',order:2}]}));
   await U.tree.createFromDraft('dock-item',{title:'Test item',tab:'work'});
   await U.tree.createFromDraft('legacy-root',{title:'Existing Home entry'});
   await U.tree.createFromDraft('legacy-child',{title:'Existing nested entry',parent:'legacy-root'});
   await U.tree.createFromDraft('legacy-grandchild',{title:'Existing deeper entry',parent:'legacy-child'});
   await U.home.load();
  });
  const legacyRoot=()=>p.evaluate(()=>Ultima.data.read('/nodes/legacy-root.json'));
  const rootBefore=await legacyRoot();
  const dock=p.locator('#bbar'),home=p.locator('#homebtn'),bars=p.locator('#dock-composer'), input=bars.locator('.abin'), tabs=p.getByRole('button',{name:'Tabs',exact:true}), branch=p.getByRole('group',{name:'Tabs',exact:true});
  const launch=p.getByRole('button',{name:'Open composer',exact:true}), close=p.getByRole('button',{name:'Close composer',exact:true});
  const hit=e=>touch?e.tap():e.click();
  const openComposer=async()=>{await hit(launch);await input.waitFor();assert.equal(await dock.evaluate(e=>e.inert),true);};
  const closeComposer=async()=>{await hit(close);await bars.waitFor({state:'hidden'});assert.equal(await dock.evaluate(e=>e.inert),false);};
  await home.locator('.geo-network').waitFor();await launch.waitFor();
  const center=async()=>{
   const {x,y,width:hw,height:hh}=await home.boundingBox();
   assert(Math.abs(x+hw/2-width/2)<1,JSON.stringify({x,hw,width}));
   assert(y+hh<=height&&y+hh>=height-22,JSON.stringify({y,hh,height}));
   const sizes=await dock.locator('.dock-label').evaluateAll(xs=>xs.map(x=>[x.textContent,x.clientWidth,x.scrollWidth,getComputedStyle(x).fontSize]));
   assert(sizes.every(([,w,sw])=>w>=sw-1),JSON.stringify(sizes));
  };
  await center();
  assert.equal(await bars.isVisible(),false);
  assert.equal(await p.locator('#hbar').evaluate(el=>el.offsetHeight),touch?36:47);
  assert.deepEqual(await dock.locator('.dock-start .dock-label').allTextContents(),['Search','Tasks']);
  assert.deepEqual(await dock.locator('.dock-end .dock-label').allTextContents(),['Graph','Tags']);
  assert.equal(await tabs.textContent(),'Tabs');
  assert.equal(await tabs.locator('*').count(),0);
  assert.equal(await tabs.evaluate(e=>getComputedStyle(e).fontWeight),'400');
  assert(await launch.evaluate(e=>{
   const ring=getComputedStyle(e.firstElementChild), divider=getComputedStyle(e.parentNode,'::after');
   const r=e.getBoundingClientRect();
   return ring.borderRadius==='50%' && ring.boxShadow.includes('inset') && divider.display==='none' && r.height>=44;
  }));
  await p.waitForFunction(()=>Number(document.querySelector('#homebtn .geo-network')?.dataset.networkBeat)>1);
  await p.emulateMedia({reducedMotion:'reduce'});
  const grid=await dock.boundingBox(), launchRect=await launch.boundingBox(), tabRect=await tabs.boundingBox();
  assert.equal(launchRect.y, tabRect.y);
  assert.ok(launchRect.width>grid.width*.7 && launchRect.x+launchRect.width<tabRect.x);
  assert.ok(launchRect.y+launchRect.height<(await home.boundingBox()).y);
  assert.deepEqual(await dock.locator('button:visible').evaluateAll(xs=>xs.map(e=>e.id)),['dock-add','tabsbtn','searchbtn','tasksbtn','homebtn','graphbtn','tagsbtn']);
  if(process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+`/dock-home-${width}.png`,animations:'disabled'});
  await openComposer();
  assert.equal(await dock.isVisible(),true,'the lower row stays visible while Home composer is open');
  const rect=await bars.boundingBox(), x=await close.boundingBox();
  assert.equal(rect.x,launchRect.x);assert.equal(rect.width,launchRect.width);assert.equal(rect.y,launchRect.y);
  assert(x.x+x.width>rect.x+rect.width-8);
  if(process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+`/dock-composer-${width}.png`,animations:'disabled'});
  await input.fill('Keep this draft');await closeComposer();await openComposer();
  assert.equal(await input.inputValue(),'Keep this draft');
  const got=async text=>await p.evaluate(async t=>(await Ultima.data.list('/nodes/')).map(f=>JSON.parse(f.content)).filter(n=>n.title===t).map(n=>[n.tab,n.parent]),text);
  const expectStore=async test=>{for(let j=0;j<70;j++){if(await test())return;await new Promise(resolve=>setTimeout(resolve,60));}assert.fail('Expected fixture bytes did not reach IndexedDB');};
  const destination=p.getByRole('group',{name:'Choose where the line goes'}), pick=bars.locator('.abgo');
  await pick.getByText('Default',{exact:true}).waitFor();
  const defaultId=await p.evaluate(async()=>(await Ultima.home.load()).find(t=>t.name==='Default').id);
  await input.fill('Automatic fallback destination');await input.press('Enter');
  await expectStore(async()=>JSON.stringify(await got('Automatic fallback destination'))===JSON.stringify([[defaultId,null]]));
  assert.equal(new URL(p.url()).hash,'','filing to the fallback leaves Home open');
  await pick.click();await destination.getByRole('button',{name:'Work',exact:true}).click();
  await input.fill('');await closeComposer();
  if(touch) await tabs.tap();else {await tabs.focus();await tabs.press('Enter');}
  await branch.waitFor();
  assert.deepEqual(await branch.locator('button').allTextContents(),['Not defined','Work','شخصي','Default']);
  assert.equal(await branch.locator('.dock-tab-dot').count(),4);
  if(width===390) {
   for(const theme of ['light','dark','oled','night']) {
    const background=await branch.evaluate((e,mode)=>{
     if(mode==='light')document.documentElement.removeAttribute('data-theme');
     else document.documentElement.dataset.theme=mode;
     return getComputedStyle(e).backgroundColor;
    },theme);
    assert.equal(background==='rgba(0, 0, 0, 0)',theme==='night');
   }
   await branch.evaluate(()=>document.documentElement.dataset.theme='dark');
  }
  if(!touch){assert.equal(await p.locator(':focus').innerText(),'Not defined');await p.keyboard.press('ArrowDown');assert.equal(await p.locator(':focus').innerText(),'Work');}
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/center-dock-${width}.png`,animations:'disabled'});
  await p.keyboard.press('Escape');await branch.waitFor({state:'hidden'});
  assert.equal(await tabs.getAttribute('aria-expanded'),'false');
  await tabs.click();await branch.getByRole('button',{name:'Work',exact:true}).click();await p.waitForURL('**/#/h/work');
  await p.locator('#view .ltxt').first().waitFor();await center();
  assert.equal(await launch.locator('.dock-add-label').isVisible(),false);
  assert.equal((await launch.boundingBox()).y,(await tabs.boundingBox()).y);
  await openComposer();
  assert.equal(await dock.isVisible(),false,'non-root composer still replaces the dock');
  assert.equal(await p.locator('#view input[placeholder="Add a line"]').count(),0);
  await p.locator('.abgo').getByText('Work',{exact:true}).waitFor();
  assert.equal(await p.locator('.abgo .abarrow').isVisible(),true);
  await input.fill('Saved in the current tab');await input.press('Enter');
  await expectStore(async()=>JSON.stringify(await got('Saved in the current tab'))==='[["work",null]]');
  await input.fill('Work-only draft');
  await closeComposer();await tabs.click();await branch.getByRole('button',{name:'شخصي',exact:true}).click();
  await openComposer();await p.locator('.abgo').getByText('شخصي',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'');
  await input.fill('Saved to the Arabic tab');await input.press('Enter');
  await expectStore(async()=>JSON.stringify(await got('Saved to the Arabic tab'))==='[["personal",null]]');
  await closeComposer();await tabs.click();await branch.getByRole('button',{name:'Work',exact:true}).click();
  await openComposer();await p.locator('.abgo').getByText('Work',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'Work-only draft');
  await input.fill('');await closeComposer();
  await p.getByRole('button',{name:'Graph',exact:true}).click();await p.waitForURL('**/#/graph');await center();
  await p.getByRole('button',{name:'Search',exact:true}).click();await p.waitForURL('**/#/search');await center();
  await openComposer();await input.fill('Saved from Search');await input.press('Enter');
  await expectStore(async()=>JSON.stringify(await got('Saved from Search'))==='[["work",null]]');
  assert.deepEqual(await got('Saved from Search'),[['work',null]]);
  await p.evaluate(()=>Ultima.go('p/dock-item'));
  await p.waitForURL('**/#/p/dock-item');await openComposer();
  const child=p.getByRole('textbox',{name:'Add a child line to this item'});
  assert.equal(await p.locator('#view input[placeholder="Add a line"]').count(),0);
  await child.fill('Child from the item control');await child.press('Enter');
  await expectStore(async()=>(await got('Child from the item control')).some(([,parent])=>parent==='dock-item'));
  await closeComposer();await home.click();await p.waitForURL(u=>!u.hash);await center();
  assert.equal(await legacyRoot(),rootBefore,'new-entry routing does not rewrite old Home-root bytes');
  await tabs.click();
  await branch.getByRole('button',{name:'Not defined',exact:true}).click();
  await p.waitForURL('**/#/h/nd');
  await p.locator('.oitem[data-id="legacy-root"]').waitFor();
  assert.equal(await p.locator('.oitem[data-id="legacy-root"] textarea').first().inputValue(),'Existing Home entry');
  await p.evaluate(()=>Ultima.go('p/legacy-child'));
  const existing=p.locator('.oitem[data-id="legacy-grandchild"] textarea').first();
  await existing.fill('Edited within the original nested page');await existing.blur();
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/legacy-grandchild.json')).title==='Edited within the original nested page');
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/legacy-grandchild.json')).parent==='legacy-child');
  assert.equal(await legacyRoot(),rootBefore);
  await home.click();await p.waitForURL(u=>!u.hash);
  await p.locator('#view .home-overview').waitFor({state:'attached'});
  assert.equal(await p.locator('#view textarea').count(),0);
  assert.equal(await p.locator('#home-tab-dial,.hts-wash,[data-arc]').count(),0);
  await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('button[data-tab="view"]').click();
  await p.getByRole('button',{name:'Move tab Work up',exact:true}).click();
  const settings=()=>p.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')));
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs[0].id==='work');
  assert.equal((await settings()).dockOrder,undefined);
  await p.getByRole('button',{name:'Move Tasks up',exact:true}).click();
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).dockOrder?.[0]==='tasks');
  assert.deepEqual((await settings()).tabs.map(t=>t.id),['work','nd','personal',defaultId]);
  assert.equal((await settings()).unknown,'keep');
  assert.equal(await legacyRoot(),rootBefore);
  await p.keyboard.press('Escape');
  const other=await c.newPage();await other.goto(base.href);
  await openComposer();await pick.click();await destination.getByRole('button',{name:'Work',exact:true}).click();
  await input.fill('Draft retained after destination removal');
  await other.evaluate(async()=>{await Ultima.home.editTabs(ts=>ts.splice(ts.findIndex(t=>t.id==='work'),1));});
  await input.press('Enter');
  await p.getByText('The chosen tab changed or was removed.',{exact:false}).waitFor();
  assert.equal(await input.inputValue(),'Draft retained after destination removal');
  assert.deepEqual(await got('Draft retained after destination removal'),[]);
  await other.evaluate(async()=>{await Ultima.home.editTabs(ts=>ts.unshift({id:'work',name:'Work',icon:'list',tint:'gray'}));});
  await other.close();
  await p.bringToFront();await closeComposer();
  await tabs.click();await branch.waitFor();
  assert.deepEqual(await branch.locator('button').allTextContents(),['Work','Not defined','شخصي','Default']);
  await p.keyboard.press('Escape');
  await p.evaluate(()=>{document.documentElement.dir='rtl';document.documentElement.style.zoom='1.5';});await center();
  await p.evaluate(async()=>{
   document.documentElement.dir='ltr'; document.documentElement.style.zoom='';
   await Ultima.home.editTabs((rows,data)=>{
    rows.push(...Array.from({length:12},(_,i)=>({id:'extra'+i,name:'Extra tab '+(i+1),icon:'list',tint:'gray'})));
    data.dockOrder=['tags','search','tasks','graph','tabs']; // retained legacy preference must not restore the old label
   });
   await Ultima.home.load();
  });
  await center();await tabs.click();await branch.waitFor();
  assert.equal(await branch.locator('.dock-tab-dot').count(),16);
  await branch.getByRole('button',{name:'Extra tab 12',exact:true}).click();
  await p.waitForURL('**/#/h/extra11');
  assert.deepEqual(errors,[]);
  console.log(`Centered dock passes at ${width}: animated Home, keyboard/touch Tabs, separate persistent order, explicit destination, and contextual child.`);
  await c.close();
 }
} finally {await b.close();}
