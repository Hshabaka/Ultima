/* Settings > View delete and a second real tab editing the reviewed destination. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'rename';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({locale:'ar-SA',viewport:{width:390,height:820},serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(), z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const source='تبويب المصدر',dest='وجهة الحفظ', renamed='وجهة أحدث';
 await a.evaluate(async ({source,dest})=>{
  await Ultima.home.editTabs(t=>t.splice(0,t.length,{id:'rank-source',name:source,order:0},{id:'rank-dest',name:dest,order:1}));
  for(const [i,id] of ['rank-one','rank-two'].entries())await Ultima.tree.createFromDraft(id,{title:'Fixture '+id,order:i,tab:'rank-source'});
 },{source,dest});
 const go=async p=>{await p.goto(new URL('#/h/rank-source',base).href);await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('button[data-tab="view"]').click();await p.getByRole('button',{name:'Delete '+source,exact:true}).waitFor();};
 await Promise.all([go(a),go(z)]);
 await a.getByRole('button',{name:'Delete '+source,exact:true}).click();
 const confirm=a.getByRole('dialog',{name:'Delete tab',exact:true});await confirm.getByText(dest,{exact:false}).waitFor();
 if(process.env.BASELINE!=='1'){
  assert.deepEqual(await confirm.locator('bdi').evaluateAll(els=>els.map(e=>[e.textContent,getComputedStyle(e).direction])),[[source,'rtl'],[dest,'rtl']]);
  if(process.env.SHOTS&&mode==='rename')await a.screenshot({path:process.env.SHOTS+'/home-tab-delete-confirmation-rtl.png',animations:'disabled'});
 }
 const read=()=>z.evaluate(async()=>({tabs:JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.map(t=>[t.id,t.name]),nodes:await Promise.all(['rank-one','rank-two'].map(async id=>{const n=JSON.parse(await Ultima.data.read('/nodes/'+id+'.json'));return [n.tab,n.title];}))}));
 async function until(fn){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('The expected store state did not arrive.');}
 if(mode==='rename'){
  const field=z.locator('.sttabrow').filter({has:z.getByRole('button',{name:'Delete '+dest,exact:true})}).getByRole('textbox',{name:'Tab name'});
  await field.fill(renamed);await field.press('Tab');
  await until(async()=>(await read()).tabs[1][1]===renamed);
 }else if(mode==='rollback'){
  await a.evaluate(()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,...a){if(this.name==='files'&&v.path==='/nodes/rank-two.json'&&JSON.parse(v.content).tab==='rank-dest')throw new DOMException('Synthetic failed second write','QuotaExceededError');return put.call(this,v,...a);};});
 }else if(mode==='title'){
  const line=async()=>{await z.keyboard.press('Escape');await z.goto(new URL('#/h/rank-source',base).href);return z.locator('.oitem[data-id="rank-one"] textarea');};
  const title=await line();await title.fill('New title in second tab');await title.press('Tab');
  await until(async()=>(await read()).nodes[0][1]==='New title in second tab');
 }
 await confirm.getByRole('button',{name:'Delete',exact:true}).click();
 if(process.env.BASELINE==='1'||mode==='title'){
  await until(async()=>(await read()).tabs.length===1);
  const result=await read();assert.deepEqual(result.tabs,[['rank-dest',mode==='rename'?renamed:dest]]);
  assert.deepEqual(result.nodes,[['rank-dest',mode==='title'?'New title in second tab':'Fixture rank-one'],['rank-dest','Fixture rank-two']]);
 }else{
  await a.getByRole('dialog',{name:'Could not save Home tabs',exact:true}).getByText(mode==='rename'?'Home tabs changed':'No lines moved',{exact:false}).waitFor();
  const result=await read();assert.deepEqual(result.tabs,[['rank-source',source],['rank-dest',mode==='rename'?renamed:dest]]);
  assert.deepEqual(result.nodes,[['rank-source','Fixture rank-one'],['rank-source','Fixture rank-two']]);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+`/home-tab-delete-${mode}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
