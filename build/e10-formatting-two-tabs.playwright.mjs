/* A stale slash style action must preserve a newer style and still save an independent title. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(()=>Ultima.tree.createFromDraft('e10-style-same',{title:'Starting heading',plain:true,t:'h'}));
 const href=new URL('#/h/nd',base).href;await Promise.all([a.goto(href),z.goto(href)]);
 const line=p=>p.locator('.oitem[data-id="e10-style-same"] textarea.ltxt');
 await line(a).waitFor();await line(z).waitFor();
 assert.equal(await line(a).evaluate(e=>e.classList.contains('head')),true);assert.equal(await line(z).evaluate(e=>e.classList.contains('head')),true);
 await line(a).fill('Starting heading /');await a.getByRole('option',{name:'Callout',exact:true}).click();
 assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 assert.equal(await a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/e10-style-same.json')).t),'c');
 if(process.env.BACKSPACE==='1') {await line(z).press('Home');await line(z).press('Backspace');}
 else {await line(z).fill('Independent title /');await z.getByRole('option',{name:'Heading',exact:true}).click();}
 assert.equal(await z.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const saved=await a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/e10-style-same.json')));
 assert.equal(saved.title,process.env.BACKSPACE==='1'?'Starting heading':'Independent title');
 if(process.env.BASELINE==='1') {assert.equal(saved.t??'','');console.log('Baseline: removing a stale heading silently removed a newer Callout style.');}
 else {assert.equal(saved.t,'c');await z.getByText(/formatting changed in another tab/i).waitFor();assert.equal(await line(z).evaluate(e=>e.classList.contains('call')),true);console.log('Stale format action refused, newer Callout and independent title both kept.');}
}finally{await b.close();}
