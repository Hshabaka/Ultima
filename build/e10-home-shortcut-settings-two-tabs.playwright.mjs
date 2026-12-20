/* Settings View: test stale shortcut neighbors and independent icon/tint edits. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'order';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const names=['الأول (A)','الثاني (B)','الثالث (C)'];
 await a.evaluate(async names=>{await Ultima.home.editTabs(t=>t.splice(0,t.length,...names.map((name,i)=>({id:'tab-'+i,name,icon:'list',tint:'gray',order:i}))));},names);
 const href=new URL('#/h/tab-0',base).href;
 await Promise.all([a,z].map(async p=>{await p.goto(href);await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('button[data-tab="view"]').click();}));
 const read=()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')));
 async function until(fn){for(let i=0;i<108;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected store state did not arrive.');}
 const label=z.locator('.shortcut-label').getByText(names[0],{exact:true});await label.waitFor();assert.equal(await label.evaluate(e=>getComputedStyle(e).direction),'rtl');
 if(mode==='order'||mode==='independent-order'){
  await a.getByRole('button',{name:'Move '+names[2]+(mode==='order'?' up':' down'),exact:true}).click();
  const prior=mode==='order'?['h/tab-0','h/tab-2','h/tab-1','tasks']:['h/tab-0','h/tab-1','tasks','h/tab-2'];
  await until(async()=>JSON.stringify((await read()).shortcutOrder?.slice(0,4))===JSON.stringify(prior));
  await z.getByRole('button',{name:'Move '+names[0]+' down',exact:true}).click();
  if(process.env.BASELINE==='1'||mode==='independent-order'){
   const desired=mode==='order'?['h/tab-2','h/tab-1','h/tab-0','tasks']:['h/tab-1','h/tab-0','tasks','h/tab-2'];
   await until(async()=>JSON.stringify((await read()).shortcutOrder?.slice(0,4))===JSON.stringify(desired));
  }else{
   await z.getByText('The shortcuts changed in another tab.',{exact:false}).waitFor();
   assert.deepEqual((await read()).shortcutOrder.slice(0,4),prior);
   const current=z.locator('.shortcut-order .sttabrow');
   assert.deepEqual(await current.evaluateAll(els=>els.slice(0,4).map(e=>e.dataset.route)),prior);
   if(process.env.SHOTS){await z.getByRole('alert').filter({hasText:'The shortcuts changed in another tab.'}).scrollIntoViewIfNeeded();await z.screenshot({path:process.env.SHOTS+'/home-shortcut-stale.png',animations:'disabled'});}
  }
 }else{
  const get=p=>p.getByRole('dialog',{name:'Icon for '+names[0],exact:true});
  for(const p of [a,z])await p.getByRole('button',{name:'Pick an icon for '+names[0],exact:true}).click();
  if(process.env.BASELINE!=='1')assert.deepEqual(await get(z).locator('h2 bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[names[0],'rtl']);
  if(process.env.SHOTS&&mode==='icon')await z.screenshot({path:process.env.SHOTS+'/home-icon-picker-rtl.png',animations:'disabled'});
  const icon=p=>get(p).getByRole('button',{name:p===a&&mode==='icon'?'date':p===z&&mode!=='tint'?'star':'list',exact:true});
  if(mode!=='icon')await get(a).getByRole('button',{name:'Color blue',exact:true}).click();
  await icon(a).click();
  await until(async()=>{const t=(await read()).tabs[0];return mode==='icon'?t.icon==='date':t.tint==='blue';});
  if(mode==='tint')await get(z).getByRole('button',{name:'Color red',exact:true}).click();
  await icon(z).click();
  if(process.env.BASELINE==='1'||mode==='merge'){
   await until(async()=>{const t=(await read()).tabs[0];return mode==='tint'?t.tint==='red':t.icon==='star';});
   const t=(await read()).tabs[0];if(mode==='merge')assert.equal(t.tint,process.env.BASELINE==='1'?'gray':'blue');
  }else{
   const warning=z.getByRole('dialog',{name:'Could not save Home tabs',exact:true});await warning.waitFor();
   await warning.getByText('This Home tab appearance changed in another tab.',{exact:false}).waitFor();
   const t=(await read()).tabs[0];assert.deepEqual([t.icon,t.tint],mode==='icon'?['date','gray']:['list','blue']);
   if(process.env.SHOTS&&mode==='icon')await z.screenshot({path:process.env.SHOTS+'/home-icon-stale.png',animations:'disabled'});
  }
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
