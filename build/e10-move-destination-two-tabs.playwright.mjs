/* Two synthetic tabs: a destination moved under the source must not become its parent. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium';
const b=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async()=>{await Ultima.tree.createFromDraft('move-alpha',{title:'Alpha',order:10});await Ultima.tree.createFromDraft('move-beta',{title:'Beta',order:20});});
 const href=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(href),z.goto(href)]);
 const line=(p,id)=>p.locator(`textarea[data-id="move-${id}"]`);
 await line(a,'beta').waitFor();await line(z,'beta').waitFor();
 await line(a,'beta').press('Tab');assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const read=()=>a.evaluate(async()=>Promise.all(['alpha','beta'].map(async id=>JSON.parse(await Ultima.data.read('/nodes/move-'+id+'.json')).parent)));
 assert.deepEqual(await read(),[null,'move-alpha']);
 await line(z,'alpha').press('Alt+ArrowDown');await z.evaluate(()=>Ultima.outline.flushAndCheck());
 if(await z.getByText(/position changed in another tab/i).count()===0) {await line(z,'alpha').press('Tab');await z.evaluate(()=>Ultima.outline.flushAndCheck());}
 if(process.env.BASELINE==='1') {assert.deepEqual(await read(),['move-beta','move-alpha']);console.log('Baseline: two ordinary keyboard moves created a parent cycle.');}
 else {
  assert.deepEqual(await read(),[null,'move-alpha']);await z.getByText(/position changed in another tab/i).waitFor();
  if(process.env.SHOTS) await z.screenshot({path:process.env.SHOTS+'/stale-destination-'+engine+'.png',animations:'disabled'});
  const ancestry=await a.evaluate(async()=>{
   const n=JSON.parse(await Ultima.data.read('/nodes/move-alpha.json'));
   const result=await Ultima.data.moveOneOutlineNode('move-alpha',{parent:n.parent,order:n.order,tab:n.tab||''},'move-beta',1,[],()=>true);
   return result.applied;
  });
  assert.equal(ancestry,false);assert.deepEqual(await read(),[null,'move-alpha']);
  console.log('Stale destination and a current descendant destination both refused atomically; no parent cycle.');
 }
}finally{await b.close();}
