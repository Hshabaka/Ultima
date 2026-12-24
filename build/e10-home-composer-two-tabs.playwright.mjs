/* Two real tabs: never file composer text under a Home tab deleted in the other tab. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), route=process.env.ROUTE||'full', engine=process.env.ENGINE||'chromium';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const source='مصدر قديم',dest='وجهة جديدة', text='مسودة لم تختف (Draft 1)';
 await a.evaluate(async ({source,dest})=>{
  await Ultima.home.editTabs(t=>t.splice(0,t.length,{id:'fixture-old',name:source,order:0},{id:'fixture-new',name:dest,order:1}));
 },{source,dest});
 const from=new URL('#/h/fixture-old',base).href;
 await Promise.all([a.goto(from),z.goto(route==='full'?from:base.href)]);
 if(process.env.BASELINE!=='1')await z.locator('#dock-composer').waitFor();
 if(route!=='full'){
  await z.locator('.abgo').click();await z.getByRole('group',{name:'Choose where the line goes'}).getByRole('button',{name:source,exact:true}).click();
 }
 const input=z.getByRole('textbox',{name:route==='full'?'Add a line to this tab':'Add a line to the selected tab'});await input.fill(text);
 await a.locator('#signin.on').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.locator('button[data-tab="view"]').click();
 await a.getByRole('button',{name:'Delete '+source,exact:true}).click();
 await a.getByRole('dialog',{name:'Delete tab',exact:true}).getByRole('button',{name:'Delete',exact:true}).click();
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('The expected store state did not arrive.');}
 await until(()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.every(t=>t.id!=='fixture-old')));
 await input.press('Enter');
 const read=()=>a.evaluate(async title=>(await Ultima.data.list('/nodes/')).map(f=>JSON.parse(f.content)).filter(n=>n.title===title),text);
 if(process.env.BASELINE==='1'){
  await until(async()=>(await read()).length===1);
  assert.equal((await read())[0].tab,'fixture-old');
  await a.goto(new URL('#/h/fixture-new',base).href);await a.getByRole('textbox',{name:'Add a line to this tab'}).waitFor();
  await a.waitForFunction(value=>Array.from(document.querySelectorAll('.oitem textarea')).some(e=>e.value===value),text);
 }else if(route==='full'){
  assert.equal((await read()).length,0);
  await z.getByRole('button',{name:'Review Home destination',exact:true}).click();
  const modal=z.getByRole('dialog',{name:'Choose where to save the draft'});
  await modal.getByText(text,{exact:true}).waitFor();
  await modal.getByRole('button',{name:dest,exact:true}).click();
  await until(async()=>(await read()).length===1);assert.equal((await read())[0].tab,'fixture-new');
 }else{
  await z.getByText('The chosen tab changed or was removed.',{exact:false}).waitFor();
  assert.equal((await read()).length,0);assert.equal(await input.inputValue(),text);
  assert.equal(await input.evaluate(e=>getComputedStyle(e).direction),'rtl');
  if(process.env.SHOTS)await z.screenshot({path:process.env.SHOTS+`/home-composer-${route}-${engine}-stale.png`,animations:'disabled'});
  if(process.env.SIGNOUT==='1'){
   await a.keyboard.press('Escape');await a.locator('#signin.on').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.locator('button[data-tab="login"]').click();
   await a.getByRole('button',{name:'Log out',exact:true}).click();
   await a.getByRole('button',{name:'Log out anyway',exact:true}).click();
   await a.locator('#signin.on').waitFor({state:'hidden'});
   await z.waitForFunction(()=>document.querySelector('.abin')?.value==='');
   await z.getByText('The chosen tab changed or was removed.',{exact:false}).waitFor({state:'hidden'});
  }else{
   await z.locator('.abgo').click();
   await z.getByRole('group',{name:'Choose where the line goes'}).getByRole('button',{name:dest,exact:true}).click();
   await input.waitFor();assert.equal(await input.inputValue(),text);
   await input.press('Enter');await until(async()=>(await read()).length===1);assert.equal((await read())[0].tab,'fixture-new');
  }
 }
 console.log(JSON.stringify({route,engine,signout:process.env.SIGNOUT==='1',baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
