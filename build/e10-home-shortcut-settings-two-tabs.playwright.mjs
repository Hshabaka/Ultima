/* Settings View: test stale shortcut neighbors and independent tab ordering. */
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
 await a.evaluate(async names=>{await Ultima.home.editTabs((t,data)=>{t.splice(0,t.length,...names.map((name,i)=>({id:'tab-'+i,name,icon:'list',tint:'gray',order:i})));data.dockOrder=['tags','search','tasks','graph'];});},names);
 const href=new URL('#/h/tab-0',base).href;
 await Promise.all([a,z].map(async p=>{await p.goto(href);await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('button[data-tab="view"]').click();}));
 const read=()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')));
 async function until(fn){for(let i=0;i<108;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected store state did not arrive.');}
 const label=z.getByRole('textbox',{name:'Tab name'}).first();await label.waitFor();assert.equal(await label.evaluate(e=>getComputedStyle(e).direction),'rtl');
 assert.ok(['order','independent-order'].includes(mode), 'Unknown shortcut settings test mode');
 const prior=['search','tags','tasks','graph'];
 await a.getByRole('button',{name:'Move Search up',exact:true}).click();
 await until(async()=>JSON.stringify((await read()).dockOrder)===JSON.stringify(prior));
 assert.deepEqual((await read()).tabs.map(t=>t.id),['tab-0','tab-1','tab-2']);
 if(mode==='order'){
  await z.getByRole('button',{name:'Move Search down',exact:true}).click();
  await z.getByText('The shortcuts changed in another tab.',{exact:false}).waitFor();
  assert.deepEqual((await read()).dockOrder,prior);
  assert.deepEqual(await z.locator('.shortcut-order .sttabrow').evaluateAll(els=>els.map(e=>e.dataset.route)),prior);
  if(process.env.SHOTS){await z.getByRole('alert').filter({hasText:'The shortcuts changed in another tab.'}).scrollIntoViewIfNeeded();await z.screenshot({path:process.env.SHOTS+'/home-shortcut-stale.png',animations:'disabled'});}
 }else{
  await z.getByRole('button',{name:'Move tab '+names[2]+' up',exact:true}).click();
  await until(async()=>JSON.stringify((await read()).tabs.map(t=>t.id))==='["tab-0","tab-2","tab-1"]');
  assert.deepEqual((await read()).dockOrder,prior);
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
