/* Actual Tasks controls in two same-origin Chromium tabs, disposable task records only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'stale';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
assert.ok(base.hostname==='127.0.0.1'||mode==='stale');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await context.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await context.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await context.newPage(),b=await context.newPage();for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const ids=['rank-a','rank-b','rank-c'];
 await a.evaluate(async ids=>{for(const [i,id] of ids.entries())await Ultima.tree.createFromDraft(id,{title:'Fixture '+id,order:i,cb:1,tk:10*(i+1)});},ids);
 const href=new URL('#/tasks',base).href;await Promise.all([a.goto(href),b.goto(href)]);
 const row=(p,id)=>p.locator(`.tkitem[data-id="${id}"]`);
 for(const p of [a,b])for(const id of ids)await row(p,id).waitFor();
 const read=()=>a.evaluate(async ids=>Promise.all(ids.map(async id=>{const n=JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));return [n.tk,n.title,n.cb];})),ids);
 async function untilRank(k){for(let i=0;i<100;i++){if((await read())[1][0]===k)return;await new Promise(r=>setTimeout(r,75));}throw new Error('The expected task rank did not arrive.');}
 const button=p=>p.getByRole('button',{name:'Move up',exact:true});
 if(mode==='stale'){
  await row(a,ids[1]).locator('.seldot').click();await button(a).click();
  await untilRank(0);
  assert.deepEqual((await read()).map(r=>r[0]),[1,0,2]);
 }else if(mode==='title'){
  await a.evaluate(()=>Ultima.tree.patch('rank-b',{title:'New title from other tab'}));
 }else if(mode==='new-task'){
  await a.evaluate(()=>Ultima.tree.createFromDraft('rank-new',{title:'New task',order:3,tk:15,cb:1}));
 }else if(mode==='rollback'){
  await b.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,...a){if(this.name==='files'&&v.path==='/nodes/rank-b.json'&&JSON.parse(v.content).tk===2)throw new DOMException('Synthetic failed second write','QuotaExceededError');return put.call(this,v,...a);};});
 }
 await row(b,ids[2]).locator('.seldot').click();await button(b).click();
 if(process.env.BASELINE==='1'){
  await untilRank(2);
  assert.deepEqual((await read()).map(r=>r[0]),[0,2,1]);
  console.log('Published baseline: stale Tasks Up silently replaced a newer ranking.');
 }else if(mode==='title'){
  await untilRank(2);
  assert.deepEqual((await read()).map(r=>r[0]),[0,2,1]);assert.equal((await read())[1][1],'New title from other tab');
 }else{
  await b.getByRole('alert').filter({hasText:mode==='rollback'?'No ranks were saved':'Tasks changed in another tab'}).waitFor();
  assert.deepEqual((await read()).map(r=>r[0]),mode==='stale'?[1,0,2]:[10,20,30]);
  if(process.env.SHOTS)await b.screenshot({path:process.env.SHOTS+`/tasks-rank-${mode}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
