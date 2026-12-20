/* Actual Tag Filter and group settings, in two live tabs sharing local IndexedDB. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'group';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const field1='أولوية (Priority)',field2='ملاحظات (Notes)';
 await a.evaluate(async ({field1,field2,mode})=>{
  await Ultima.data.save('/tags/e10-settings.json',JSON.stringify({v:1,id:'e10-settings',name:'عرض (Work)',color:'#34a46c',fields:[{id:'status',name:field1,type:'options',options:[{id:'current',label:'حالي',color:'#34a46c'},{id:'old',label:'قديم',color:'#777777'}]},{id:'notes',name:field2,type:'text'},{id:'when',name:'موعد',type:'date'}],views:[{id:'main',type:mode==='calendar'?'calendar':'list',name:'قائمة أولى',groupBy:null,filters:[]},{id:'other',type:'cards',name:'بطاقات'}]}));
 },{field1,field2,mode});
 const go=async(p,panel)=>{await p.goto(new URL('#/t/e10-settings',base).href);if(panel)await p.getByRole('button',{name:panel,exact:true}).first().click();};
 await Promise.all([go(a,mode==='option'?'Tag settings':['calendar','delete-fresh'].includes(mode)?null:'Filter and group'),go(b,['calendar','delete','delete-fresh'].includes(mode)?null:'Filter and group')]);
 const read=()=>a.evaluate(()=>Ultima.tags.get('e10-settings'));
 async function until(fn){for(let i=0;i<105;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected tag state did not arrive.');}
 const group=(p,field)=>p.locator('.growb').getByText(field,{exact:true});
 if(mode==='group'){
  await group(a,field1).click();await until(async()=>(await read()).views[0].groupBy==='status');
  await group(b,field2).click();
 }else if(mode==='calendar'){
  await a.getByRole('button',{name:'Week',exact:true}).click();await until(async()=>(await read()).views[0].range==='week');
  await b.getByRole('button',{name:'Month',exact:true}).click();
 }else if(mode==='delete'||mode==='delete-fresh'){
  await b.getByRole('button',{name:'Delete view',exact:true}).click();
  const dialog=b.getByRole('dialog',{name:'Delete view',exact:true});
  await dialog.getByRole('button',{name:'Cancel',exact:true}).waitFor();
  if(process.env.BASELINE!=='1')assert.deepEqual(await dialog.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),['قائمة أولى','rtl']);
  if(mode==='delete'){await group(a,field1).click();await until(async()=>(await read()).views[0].groupBy==='status');}
  await dialog.getByRole('button',{name:'Delete view',exact:true}).click();
 }else{
  await b.getByRole('button',{name:'+ Add filter',exact:true}).click();await b.getByRole('combobox',{name:'Filter field'}).selectOption('status');
  if(mode==='option'){
   const old=a.locator('.orow').nth(1);assert.equal(await old.getByRole('textbox',{name:'Option name'}).inputValue(),'قديم');
   await old.getByRole('button',{name:'Delete option'}).click();
   await until(async()=>!(await read()).fields[0].options.some(o=>o.id==='old'));
  }else{
   await group(a,field2).click();await until(async()=>(await read()).views[0].groupBy==='notes');
  }
  await b.getByRole('combobox',{name:'Filter value'}).selectOption(mode==='option'?'old':'current');
 }
 if(process.env.BASELINE==='1'||mode==='independent'||mode==='delete-fresh'){
  await until(async()=>{const v=(await read()).views;return mode==='group'?v[0].groupBy==='notes':mode==='calendar'?v[0].range==='month':mode.startsWith('delete')?v.length===1:v[0].filters.length===1;});
  const d=await read();if(mode==='independent'){assert.equal(d.views[0].groupBy,'notes');assert.equal(d.views[0].filters[0].value,'current');}
  if(mode==='option')assert.equal(d.views[0].filters[0].value,'old');
 }else{
  const dialog=b.getByRole('dialog',{name:'Tag settings changed',exact:true});await dialog.waitFor();
  const d=await read();assert.equal(d.views.length,2);
  if(mode==='option')assert.equal(d.views[0].filters.length,0);else if(mode==='calendar')assert.equal(d.views[0].range,'week');else assert.equal(d.views[0].groupBy,'status');
  if(process.env.SHOTS)await b.screenshot({path:process.env.SHOTS+`/tag-view-settings-${mode}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
