/* Actual empty-line Backspace in one tab must not trash text saved in another. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'title';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async mode=>{await Ultima.tree.createFromDraft('e10-empty',{title:''});
  if(mode==='tags')await Ultima.data.save('/tags/e10-empty-tag.json',JSON.stringify({v:1,id:'e10-empty-tag',name:'Fixturetag',color:'#34a46c',fields:[]}));
 },mode);
 const href=new URL('#/h/nd',base).href;await Promise.all([a.goto(href),b.goto(href)]);
 const field=p=>p.locator('.oitem[data-id="e10-empty"] textarea.ltxt');
 await field(a).waitFor();await field(b).waitFor();
 if(mode==='title'){
  await field(b).fill('Title saved by the other tab');await field(b).press('Tab');
  assert.equal(await b.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 }else if(mode==='tags'){
  await field(b).fill('#Fixturetag');await b.getByRole('option',{name:/Fixturetag/}).first().click();
  assert.equal(await b.evaluate(()=>Ultima.outline.flushAndCheck()),true);
  assert.deepEqual(await b.evaluate(async()=> (await Ultima.tags.dataOf('e10-empty')).tags),['e10-empty-tag']);
 }
 assert.equal(await field(a).inputValue(),'');
 await field(a).press('Backspace');
 const read=()=>b.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/e10-empty.json')));
 if(process.env.BASELINE==='1'||mode==='blank'){
  for(let i=0;i<110&&!(await read()).deleted;i++)await new Promise(r=>setTimeout(r,75));
  assert.ok((await read()).deleted);
 }else{
  await a.getByRole('alert').filter({hasText:'The line changed in another tab'}).waitFor();
  assert.ok(!(await read()).deleted);
  if(mode==='title')assert.equal((await read()).title,'Title saved by the other tab');
  if(process.env.SHOTS&&mode==='title')await a.screenshot({path:process.env.SHOTS+'/blank-backspace-stale.png',animations:'disabled'});
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
