/* Removing a checkbox in one real tab must not let a stale Done button resurrect it. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(()=>Ultima.tree.createFromDraft('e10-check',{title:'Existing line',plain:true,cb:1}));
 const href=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(href),z.goto(href)]);
 const row=p=>p.locator('.oitem[data-id="e10-check"]');const box=p=>row(p).getByRole('checkbox',{name:'Done',exact:true});
 await box(a).waitFor();await box(z).waitFor();
 const text=row(a).getByRole('textbox',{name:'Line',exact:true});await text.press('Home');await text.press('Backspace');
 await box(a).waitFor({state:'detached'});assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const stored=()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/e10-check.json')));
 assert.equal((await stored()).cb??0,0);await box(z).click();await z.evaluate(()=>Ultima.outline.flushAndCheck());
 if(process.env.BASELINE==='1') {assert.equal((await stored()).cb,2);console.log('Baseline: stale Done recreated a removed checkbox.');}
 else {
  await z.getByText(/checkbox changed in another tab/i).waitFor();await box(z).waitFor({state:'detached'});
  const record=await stored();assert.equal(record.cb??0,0);assert.equal(record.title,'Existing line');console.log('Stale Done refused, neither removed checkbox nor title overwritten.');
 }
}finally{await b.close();}
