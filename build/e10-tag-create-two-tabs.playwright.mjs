/* Actual Tag item creation keeps a draft when the definition/group is changed in a second tab. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), mode=process.env.MODE||'option-removed';
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:835}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const title='عنصر جديد (Draft)', option='خيار (Option)', tag='وسم (Tag)';
 await a.evaluate(async ({tag,option})=>{
  const def={v:1,id:'tag-new-fixture',name:tag,fields:[{id:'status',type:'options',name:'الحالة (State)',options:[{id:'chosen',label:option,color:'#34a46c'}]}],views:[{id:'view',type:'list',name:'List',groupBy:'status'}]};
  await Ultima.data.save('/tags/tag-new-fixture.json',JSON.stringify(def));
 },{tag,option});
 const href=new URL('#/t/tag-new-fixture',base).href;await Promise.all([a.goto(href),b.goto(href)]);
 let input;
 if(mode==='tag-removed'){
  await a.getByRole('button',{name:'Create new',exact:true}).click();
  input=a.getByRole('dialog',{name:'Create item',exact:true}).getByRole('textbox',{name:'Item name'});
  await b.getByRole('button',{name:'Tag settings',exact:true}).first().click();
  await b.getByRole('button',{name:'Delete tag',exact:true}).click();
  const review=b.getByRole('dialog',{name:'Delete tag',exact:true});
  assert.deepEqual(await review.locator('bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[tag,'rtl']);
  await review.getByRole('button',{name:'Delete tag',exact:true}).click();
 }else{
  const group=a.locator('.grp').filter({has:a.getByText(option,{exact:true})});
  assert.deepEqual(await group.locator('bdi.gname').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[option,'rtl']);
  await group.getByRole('button',{name:'+ New item',exact:true}).click();input=group.locator('input.newitemin');
  if(mode==='option-removed'){
   await b.getByRole('button',{name:'Tag settings',exact:true}).first().click();
   await b.getByRole('button',{name:'Delete option',exact:true}).click();
  }
 }
 const read=()=>b.evaluate(async()=>{const U=Ultima;return{tag:await U.tags.get('tag-new-fixture'),nodes:await U.data.list('/nodes/'),values:(await U.data.list('/tagdata/')).map(r=>JSON.parse(r.content))};});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected fixture state did not arrive.');}
 if(mode==='tag-removed')await until(async()=>!(await read()).tag);
 if(mode==='option-removed')await until(async()=>!(await read()).tag.fields[0].options.length);
 await input.fill(title);assert.equal(await input.evaluate(e=>getComputedStyle(e).direction),'rtl');await input.press('Enter');
 if(mode==='fresh'){
  await until(async()=>(await read()).nodes.some(r=>JSON.parse(r.content).title===title));
  const result=await read();assert.equal(result.nodes.length,1);assert.equal(result.values.length,1);assert.equal(result.values[0].values['tag-new-fixture'].status,'chosen');
 }else{
  await a.getByText(mode==='tag-removed'?'This tag or parent is no longer available. Nothing was saved.':'This group changed. Nothing was saved.',{exact:false}).waitFor();
  assert.equal(await input.inputValue(),title);const result=await read();assert.deepEqual(result.nodes,[]);assert.deepEqual(result.values,[]);
  if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+`/tag-create-${mode}.png`,animations:'disabled'});
 }
 console.log(JSON.stringify({mode,passed:true}));
}finally{await browser.close();}
