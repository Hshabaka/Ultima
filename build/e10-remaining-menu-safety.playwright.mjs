/* Two synthetic tabs exercising real Callout, Bullet list, Numbering and Create tag menus. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/'), b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const scenarios=['keep-current','explicit-own','review-keep','review-cancel'];
const styles=[['Callout','c'],['Bullet list','ul'],['Numbering','ol'],['Create tag','']];
async function exercise([item,type],scenario){
 const c=await b.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:Number(process.env.WIDTH)||390,height:820}});
 try {
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const add=await c.newPage(),edit=await c.newPage(),errors=[];
  for(const p of [add,edit]){p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message));}
  const explicit=scenario!=='keep-current', contested=scenario.startsWith('review'), tag=item==='Create tag', verb=tag?'create tag':'apply '+item;
  await edit.goto(base.href);await edit.locator('#signin.on').waitFor();
  await edit.evaluate(async()=>{await Ultima.tree.createFromDraft('style-fixture',{title:'Earlier demo title',order:1});await Ultima.tags.create({name:'Work fixture'});await Ultima.tags.tag('style-fixture',(await Ultima.tags.create({name:'Retained fixture'})).id);});
  await add.goto(new URL('#/h/nd',base).href);await edit.goto(new URL('#/p/style-fixture',base).href);
  const title=add.locator('.oitem[data-id="style-fixture"] textarea.ltxt'),pageTitle=edit.getByRole('textbox',{name:'Page title'});
  const read=()=>edit.evaluate(async()=>{const U=Ultima,n=(await U.tree.load()).get('style-fixture'),d=await U.tags.dataOf('style-fixture');return {title:n.title,t:n.t,cb:n.cb,tags:d.tags.length,definitions:(await U.tags.list()).map(x=>x.name).sort(),v:(await U.store.get('/nodes/style-fixture.json')).v};});
  const replace=async v=>{await pageTitle.fill(v);await pageTitle.press('Enter');assert.equal(await edit.evaluate(()=>Ultima.outline.flushAndCheck()),true);assert.equal((await read()).title,v);};
  const settle=()=>add.evaluate(()=>Ultima.outline.flushAndCheck());
  assert.equal(await title.inputValue(),'Earlier demo title');await title.fill((explicit?'Pending demo title':'Earlier demo title')+' '+(tag?'#Newfixture':'/'));
  const option=add.getByRole('option',{name:tag?'Create tag "Newfixture"':item,exact:true});await option.waitFor();
  if(scenario!=='explicit-own')await replace('Newer demo title');
  if(!tag)await edit.evaluate(()=>Ultima.tree.patch('style-fixture',{cb:1}));
  const before=await read();
  if(tag){
   // Let the 400ms title debounce elapse with the menu open. The provisional
   // hash and pending title must both stay out of the stored record.
   await add.waitForTimeout(550);assert.deepEqual(await read(),before);
  }
  await option.click();
  if(contested){
   assert.equal(await settle(),false);assert.deepEqual(await read(),before);
   const reviewButton=add.getByRole('button',{name:'Review title',exact:true});await reviewButton.click();
   const review=add.getByRole('dialog',{name:'Review title',exact:false});const extra=tag?' Tag to create: Newfixture':'';await review.getByText('Saved title: Newer demo title Your pending title: Pending demo title'+extra,{exact:true}).waitFor();
   if(process.env.SHOTS)await add.screenshot({path:process.env.SHOTS+'/'+item.split(' ')[0]+'-'+scenario+'-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
   const keep='Keep saved title and '+verb;
   if(scenario==='review-keep'){
    await replace('Even newer demo title');await review.getByRole('button',{name:keep,exact:true}).click();assert.equal(await settle(),false);
    const newer=await read();assert.equal(newer.title,'Even newer demo title');assert.equal(newer.t,before.t);assert.equal(newer.cb,before.cb);assert.equal(newer.tags,before.tags);assert.deepEqual(newer.definitions,before.definitions);
    await reviewButton.click();await review.getByText('Saved title: Even newer demo title Your pending title: Pending demo title'+extra,{exact:true}).waitFor();
   }
   await review.getByRole('button',{name:scenario==='review-cancel'?'Cancel and reopen':keep,exact:true}).click();
  }
  assert.equal(await settle(),true);const state=await read();const apply=scenario!=='review-cancel';
  assert.equal(state.title,scenario==='explicit-own'?'Pending demo title':scenario==='review-keep'?'Even newer demo title':'Newer demo title');
  assert.equal(state.t,apply&&!tag?type:before.t);assert.equal(state.cb,before.cb);
  assert.equal(state.tags,before.tags+(apply&&tag?1:0));assert.deepEqual(state.definitions,apply&&tag?[...before.definitions,'Newfixture'].sort():before.definitions);if(tag&&scenario==='keep-current')assert.equal(state.v,before.v,'adding existing tag did not write the title record');
  assert.deepEqual(errors,[]);console.log(item+' / '+scenario+': PASS');
 }finally{await c.close();}
}
async function atomicCreate(){
 const c=await b.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:390,height:820}});
 try{
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const p=await c.newPage();p.setDefaultTimeout(9000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(async()=>{await Ultima.tree.createFromDraft('atomic-create',{title:'Earlier title',order:1});await Ultima.tags.tag('atomic-create',(await Ultima.tags.create({name:'Retained fixture'})).id);});
  await p.goto(new URL('#/h/nd',base).href);
  const t=p.locator('.oitem[data-id=atomic-create] textarea.ltxt');await t.waitFor();
  const read=()=>p.evaluate(async()=>{const U=Ultima,n=(await U.tree.load()).get('atomic-create'),d=await U.tags.dataOf(n.id);return {title:n.title,tags:d.tags,defs:(await U.tags.list()).map(x=>[x.id,x.name])};});
  const before=await read();
  await p.evaluate(()=>{
   const real=IDBObjectStore.prototype.add;
   IDBObjectStore.prototype.add=function(row){if(row?.path?.startsWith('/tags/') && JSON.parse(row.content).name==='Atomicfixture')throw new DOMException('Synthetic quota failure','QuotaExceededError');return real.apply(this,arguments);};
   window.releaseTagFault=()=>{IDBObjectStore.prototype.add=real;};
  });
  await t.fill('Pending change #Atomicfixture');await p.getByRole('option',{name:'Create tag "Atomicfixture"',exact:true}).click();
  const retry=p.getByRole('button',{name:'Retry',exact:true});await retry.waitFor();assert.equal(await p.evaluate(()=>Ultima.outline.flushAndCheck()),false);assert.deepEqual(await read(),before);
  await p.evaluate(()=>window.releaseTagFault());await retry.click();await p.waitForFunction(async()=>await Ultima.outline.flushAndCheck());
  const after=await read(),made=after.defs.filter(d=>d[1]==='Atomicfixture');assert.equal(after.title,'Pending change');assert.equal(made.length,1);assert.deepEqual(after.tags,[...before.tags,made[0][0]]);
  console.log('Create tag / atomic failure and one safe retry: PASS');
 }finally{await c.close();}
}
try{
 for(const action of styles)for(const scenario of scenarios)if(!process.env.SINGLE||process.env.SINGLE===action[0]+'/'+scenario)await exercise(action,scenario);
 if(!process.env.SINGLE||process.env.SINGLE==='atomic-create')await atomicCreate();
}finally{await b.close();}
