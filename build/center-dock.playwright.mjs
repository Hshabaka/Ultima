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
   localStorage.setItem('ultima.theme','light');localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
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
  const hit=e=>touch?e.tap():e.click();
  const openComposer=async()=>{await input.waitFor();assert.equal(await dock.evaluate(e=>e.inert),false);};
  await home.locator('.geo-network').waitFor();await openComposer();
  const center=async()=>{
   const {x,y,width:hw,height:hh}=await home.boundingBox();
   assert(Math.abs(x+hw/2-width/2)<1,JSON.stringify({x,hw,width}));
   assert(y+hh<=height&&y+hh>=height-22,JSON.stringify({y,hh,height}));
   const slots=await dock.locator('button').evaluateAll(xs=>xs.map(b=>{
    const r=b.getBoundingClientRect();return [r.x+r.width/2,r.width,b.scrollWidth];
   }));
   assert(slots.length===5&&slots.every(([,w,sw])=>w>=sw-1),JSON.stringify(slots));
   const pitch=slots[1][0]-slots[0][0];
   assert(slots.slice(1).every(([x],i)=>Math.abs(x-slots[i][0]-pitch)<1));
  };
  await center();
  assert.equal(await p.locator('#dock-add').count(),0);
  assert.equal(await p.locator('#hbar').evaluate(el=>el.offsetHeight),touch?36:47);
  assert.deepEqual(await dock.locator('.dock-start .dock-label').allTextContents(),['Search','Tasks']);
  assert.deepEqual(await dock.locator('.dock-end .dock-label').allTextContents(),['Graph','Tags']);
  assert.equal(await bars.locator('#tabsbtn').count(),1);
  assert.equal(await p.locator('#tabs-edge').isVisible(),false);
  assert.equal(await bars.getByRole('button',{name:'Blocks',exact:true}).innerText(),'/');
  await p.waitForFunction(()=>Number(document.querySelector('#homebtn .geo-network')?.dataset.networkBeat)>1);
  await p.emulateMedia({reducedMotion:'reduce'});
  const rect=await bars.boundingBox(),tr=await tabs.boundingBox();
  assert(rect.x<tr.x && rect.y===tr.y && tr.x+tr.width===rect.x+rect.width);
  assert(rect.y+rect.height<=(await home.boundingBox()).y);
  if(process.env.SHOTS) await p.screenshot({path:process.env.SHOTS+`/dock-home-${width}.png`,animations:'disabled'});
  await input.fill('Keep this draft');await hit(p.locator('#searchbtn'));
  await bars.waitFor({state:'hidden'});await hit(home);await openComposer();
  assert.equal(await input.inputValue(),'Keep this draft');
  const got=async text=>await p.evaluate(async t=>(await Ultima.data.list('/nodes/')).map(f=>JSON.parse(f.content)).filter(n=>n.title===t).map(n=>[n.tab,n.parent]),text);
  const expectStore=async test=>{for(let j=0;j<70;j++){if(await test())return;await new Promise(resolve=>setTimeout(resolve,60));}assert.fail('Expected fixture bytes did not reach IndexedDB');};
  const destination=p.getByRole('group',{name:'Choose where the line goes'}), pick=bars.locator('.abgo');
  await pick.getByText('Default',{exact:true}).waitFor();
  assert.equal(await p.evaluate(async()=>(await Ultima.home.load()).some(t=>t.name==='Default')),false,'no database write on render');
  await input.fill('Automatic fallback destination');await input.press('Enter');
  await expectStore(async()=>(await got('Automatic fallback destination')).length===1);
  const defaultId=await p.evaluate(async()=>(await Ultima.home.load()).find(t=>t.name==='Default').id);
  await expectStore(async()=>JSON.stringify(await got('Automatic fallback destination'))===JSON.stringify([[defaultId,null]]));
  assert.equal(new URL(p.url()).hash,'','filing to the fallback leaves Home open');
  await pick.click();await destination.getByRole('button',{name:'Work',exact:true}).click();
  await input.fill('');
  if(touch) await tabs.tap();else {await tabs.focus();await tabs.press('Enter');}
  await branch.waitFor();
  assert.deepEqual(await branch.locator('button').allTextContents(),['Not defined','Work','شخصي','Default']);
  assert.equal(await branch.locator('svg,.dock-tab-dot').count(),0);
  assert.equal(await tabs.locator('svg').evaluate(e=>e.getBoundingClientRect().width),15);
  if(width===390) {
   const palettes=[];
   for(const theme of ['light','dark','oled','night']) {
    palettes.push(await branch.evaluate((e,mode)=>{
     if(mode==='light')document.documentElement.removeAttribute('data-theme');
     else document.documentElement.dataset.theme=mode;
     return [getComputedStyle(e).backgroundColor,getComputedStyle(e.firstElementChild).boxShadow,
      getComputedStyle(e.querySelector('.dock-tab + .dock-tab'),'::after').backgroundColor];
    },theme));
   }
   assert(palettes.every(x=>x[0]==='rgba(0, 0, 0, 0)'&&x[1]!=='none'));
   assert.equal(new Set(palettes.map(x=>x[1])).size,4,'row rule follows the active theme');
   assert.equal(new Set(palettes.map(x=>x[2])).size,4,'short dividers follow the active theme');
   await branch.evaluate(()=>document.documentElement.removeAttribute('data-theme'));
  }
  if(!touch){assert.equal(await p.locator(':focus').innerText(),'Not defined');await p.keyboard.press('ArrowRight');assert.equal(await p.locator(':focus').innerText(),'Work');}
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/center-dock-${width}.png`,animations:'disabled'});
  await p.keyboard.press('Escape');await branch.waitFor({state:'hidden'});
  assert.equal(await tabs.getAttribute('aria-expanded'),'false');
  await tabs.click();await branch.getByRole('button',{name:'Work',exact:true}).click();await p.waitForURL('**/#/h/work');
  await p.locator('#view .ltxt').first().waitFor();await center();
  await openComposer();
  assert.equal(await dock.isVisible(),true,'navigation stays available on creation pages');
  assert.equal(await p.locator('#view input[placeholder="Add a line"]').count(),0);
  await p.locator('.abgo').getByText('Work',{exact:true}).waitFor();
  assert.equal(await p.locator('.abgo svg').isVisible(),true);
  await input.fill('Saved in the current tab');await input.press('Enter');
  await expectStore(async()=>JSON.stringify(await got('Saved in the current tab'))==='[["work",null]]');
  await input.fill('Work-only draft');
  await tabs.click();await branch.getByRole('button',{name:'شخصي',exact:true}).click();
  await openComposer();await p.locator('.abgo').getByText('شخصي',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'');
  await input.fill('Saved to the Arabic tab');await input.press('Enter');
  await expectStore(async()=>JSON.stringify(await got('Saved to the Arabic tab'))==='[["personal",null]]');
  await tabs.click();await branch.getByRole('button',{name:'Work',exact:true}).click();
  await openComposer();await p.locator('.abgo').getByText('Work',{exact:true}).waitFor();
  assert.equal(await input.inputValue(),'Work-only draft');
  await input.fill('');
  for (const [route,id] of [['search','searchbtn'],['tasks','tasksbtn'],['graph','graphbtn'],['tags','tagsbtn']]) {
   await hit(p.locator('#'+id));await p.waitForURL('**/#/'+route);await center();
   await bars.waitFor({state:'hidden'});
   const edge=p.locator('#tabs-edge');await edge.waitFor();
   const e=await edge.boundingBox();assert(e.width>=44&&e.height>=44&&Math.abs(e.x+e.width-width)<1);
   if(route==='search'&&process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/dock-search-${width}.png`,animations:'disabled'});
   await hit(tabs);await branch.waitFor();
   assert(Math.abs(await tabs.locator('svg').evaluate(el=>el.getBoundingClientRect().width)/19-1.3)<0.001);
   const menu=await branch.boundingBox();assert(menu.x>=0&&menu.x+menu.width<width-15&&menu.y>=0);
   if(route==='search'&&process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+`/dock-search-tabs-${width}.png`,animations:'disabled'});
   await p.keyboard.press('Escape');await branch.waitFor({state:'hidden'});
  }
  await p.evaluate(()=>Ultima.go('p/dock-item'));
  await p.waitForURL('**/#/p/dock-item');await openComposer();
  const child=p.getByRole('textbox',{name:'Add a child line to this item'});
  assert.equal(await p.locator('#view input[placeholder="Add a line"]').count(),0);
  await child.fill('Child from the item control');await child.press('Enter');
  await expectStore(async()=>(await got('Child from the item control')).some(([,parent])=>parent==='dock-item'));
  await home.click();await p.waitForURL(u=>!u.hash);await center();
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
  await p.getByRole('button',{name:'+ Add a tab',exact:true}).click();
  await p.getByRole('button',{name:'Move tab New tab up',exact:true}).waitFor();
  const newName=p.getByRole('textbox',{name:'Tab name',exact:true}).last();
  assert.equal(await newName.inputValue(),'New tab');
  await newName.fill('Research');await newName.press('Enter');
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.some(t=>t.name==='Research'));
  await p.getByRole('button',{name:'Move tab Research up',exact:true}).click();
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.at(-2)?.name==='Research');
  await p.getByRole('dialog',{name:'Settings'}).getByRole('button',{name:'Move tab Research down',exact:true}).waitFor();
  if(process.env.SHOTS&&width===390)await p.screenshot({path:process.env.SHOTS+'/dock-settings-390.png',animations:'disabled'});
  await p.getByRole('dialog',{name:'Settings'}).getByRole('button',{name:'Close settings',exact:true}).click();
  await p.getByRole('dialog',{name:'Settings'}).waitFor({state:'hidden'});
  assert.deepEqual(await dock.locator('button').allTextContents(),['Tasks','Search','Home','Graph','Tags']);await center();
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
  await p.bringToFront();
  await tabs.click();await branch.waitFor();
  assert.deepEqual(await branch.locator('button').allTextContents(),['Work','Not defined','شخصي','Research','Default']);
  await p.keyboard.press('Escape');
  await p.evaluate(()=>{document.documentElement.dir='rtl';document.documentElement.style.zoom='1.5';});await center();
  await p.evaluate(async()=>{
   document.documentElement.dir='ltr'; document.documentElement.style.zoom='';
   await Ultima.home.editTabs((rows,data)=>{
    rows.push(...Array.from({length:12},(_,i)=>({id:'extra'+i,name:i===0?'A much longer tab name for narrow screens':'Extra tab '+(i+1),icon:'list',tint:'gray'})));
    data.dockOrder=['tags','search','tasks','graph','tabs']; // retained legacy preference must not restore the old label
   });
   await Ultima.home.load();
  });
  await center();await tabs.click();await branch.waitFor();
  assert.equal(await branch.locator('button').count(),17);
  const rows=await branch.locator('.dock-tab-row').evaluateAll(rs=>rs.map(r=>Array.from(r.children,b=>{
   const box=b.getBoundingClientRect();return {x:box.x,right:box.right,w:box.width,h:box.height,name:b.textContent};
  })));
  assert(rows.length>=3&&rows.every(row=>row.length<=6&&row.every(b=>b.w>=44&&b.h>=44&&b.x>=0&&b.right<=width)));
  assert.equal(rows.flat().find(b=>b.name.startsWith('A much longer')).name,'A much longer tab name for narrow screens');
  await branch.locator('button').first().focus();
  await p.keyboard.press('ArrowDown');
  assert(await branch.locator('.dock-tab-row:nth-child(2) :focus').count());
  await branch.getByRole('button',{name:'Extra tab 12',exact:true}).click();
  await p.waitForURL('**/#/h/extra11');
  assert.deepEqual(errors,[]);
  console.log(`Centered dock passes at ${width}: animated Home, keyboard/touch Tabs, separate persistent order, explicit destination, and contextual child.`);
  await c.close();
 }
} finally {await b.close();}
