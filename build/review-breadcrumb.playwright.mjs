import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
const site=base.href;
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const width of [1280,390,320]){
  const touch=width<500;
  const c=await browser.newContext({viewport:{width,height:820},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',serviceWorkers:'block'});
  await c.route('**/*',r=>r.request().url().startsWith(site)&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.theme','night');localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'local-breadcrumb-fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
  const p=await c.newPage(), errors=[];p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(site);await p.locator('#signin.on').waitFor();
  const data=await p.evaluate(async()=>{
   const U=Ultima;
   await U.data.save('/home-tabs.json',U.format.encode({tabs:[{id:'nd',name:'Not defined',order:0},{id:'projects',name:'Projects',order:1}]}));
   await U.tree.createFromDraft('audit-fold',{title:'Campaigns folder',tab:'projects'});
   await U.tree.createFromDraft('audit-task',{title:'Task 1',parent:'audit-fold',cb:1});
   await U.tree.createFromDraft('audit-deep',{title:'Draft brief',parent:'audit-task'});
   const tree=await U.tree.load();const labels=id=>tree.path(id).map(i=>tree.nodes[i].title);
   U.go('p/audit-fold');return {tabs:(await U.home.load()).map(t=>t.name),parent:labels('audit-fold'),task:labels('audit-task'),deep:labels('audit-deep'),rootTab:tree.nodes['audit-fold'].tab};
  });
  assert.equal(data.rootTab,'projects'); assert.ok(data.tabs.includes('Projects'));assert.deepEqual(data.task,['Campaigns folder','Task 1']);assert.deepEqual(data.deep,['Campaigns folder','Task 1','Draft brief']);
  const bar=p.locator('#pathbox');
  async function snapshot(route,value){
   if(route)await p.evaluate(route=>Ultima.go('p/'+route),route);
   await p.waitForFunction(v=>document.querySelector('#pathbox .ptitle')?.value===v&&document.querySelector('#pathbox').title.endsWith(v),value);
   return bar.evaluate(el=>({fullTitle:el.title,crumbs:[...el.querySelectorAll('.pseg')].map(e=>({text:e.tagName==='INPUT'?e.value:e.textContent,display:getComputedStyle(e).display,width:Math.round(e.getBoundingClientRect().width),type:e.tagName})),width:el.clientWidth,scrollWidth:el.scrollWidth}));
  }
  const folder=await snapshot(null,'Campaigns folder');
  assert.equal(folder.fullTitle,'Home > Projects > Campaigns folder');
  const short=await snapshot('audit-task','Task 1');
  assert.equal(short.fullTitle,'Home > Projects > Campaigns folder > Task 1');
  const visible=short.crumbs.filter(x=>x.display!=='none'&&x.width>0).map(x=>x.text);
  assert.deepEqual(visible,width<500?['Home','…','Task 1']:['Home','Projects','Campaigns folder','Task 1']);
  if (process.env.SHOTS) await p.locator('#hbar').screenshot({path:`${process.env.SHOTS}/breadcrumb-${width}.png`});
  if(width===1280){
   await p.setViewportSize({width:320,height:820});
   await bar.getByRole('button',{name:'Show the whole path'}).waitFor();
   await p.setViewportSize({width,height:820});
   await bar.getByRole('link',{name:'Projects'}).waitFor();
  }
  if(width===320){
   const fold=bar.getByRole('button',{name:'Show the whole path'}), panel=p.getByRole('navigation',{name:'Full page path'});
   await fold.tap();assert.equal(await fold.getAttribute('aria-expanded'),'true');
   assert.deepEqual(await panel.locator('.pseg').allTextContents(),['Home','Projects','Campaigns folder','Task 1']);
   assert.equal(await panel.getByRole('link',{name:'Projects'}).getAttribute('href'),'#/h/projects');
   assert.equal(await panel.locator('[aria-current=page]').textContent(),'Task 1');
   assert.equal(await panel.getByRole('link',{name:'Task 1',exact:true}).count(),0);
   if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/breadcrumb-expanded-${width}.png`,clip:{x:0,y:0,width,height:170}});
   await p.keyboard.press('Escape');await panel.waitFor({state:'hidden'});assert.equal(await fold.getAttribute('aria-expanded'),'false');
   await fold.tap();await panel.getByRole('link',{name:'Campaigns folder'}).tap();await p.waitForURL('**/#/p/audit-fold');await panel.waitFor({state:'hidden'});
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({width,crumbs:visible,fullPath:short.fullTitle}));await c.close();
 }
}finally{await browser.close();}
