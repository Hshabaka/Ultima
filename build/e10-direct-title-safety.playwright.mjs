/* Ordinary title edits in two real editor views, with synthetic local data. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/'), browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const cases=[['item','item','cancel'],['outline','item','cancel'],['item','outline','cancel'],['outline','outline','cancel'],['item','item','reapply'],['outline','outline','reapply'],['outline','item','another-change'],['item','outline','another-change'],['outline','item','keep'],['item','outline','keep'],['item','outline','same-value'],['outline','item','same-value']];
const url=p=>new URL(p,base).href;
async function exercise([first,second,mode]){
 const c=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:Number(process.env.WIDTH)||390,height:820}});
 try{
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const a=await c.newPage(),b=await c.newPage(),errors=[];for(const p of [a,b]){p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));}
  await a.goto(base.href);await a.locator('#signin.on').waitFor();await a.evaluate(()=>Ultima.tree.createFromDraft('title-fixture',{title:'Initial demo title',order:1,fl:[{id:'keep',type:'text',name:'Fixture field',value:'Earlier field'}]}));
  const route=k=>k==='item'?'#/p/title-fixture':'#/h/nd';await a.goto(url(route(first)));await b.goto(url(route(second)));
  const field=(p,k)=>k==='item'?p.getByRole('textbox',{name:'Page title'}):p.locator('.oitem[data-id="title-fixture"] textarea.ltxt');
  const A=field(a,first),B=field(b,second);assert.equal(await A.inputValue(),'Initial demo title');assert.equal(await B.inputValue(),'Initial demo title');
  const state=()=>a.evaluate(async()=>{const U=Ultima,n=(await U.tree.load()).get('title-fixture');return {title:n.title,f:n.fl[0].value,v:(await U.store.get('/nodes/title-fixture.json')).v};});
  const flush=p=>p.evaluate(()=>Ultima.outline.flushAndCheck());
  async function enter(p,f,k,value){await f.fill(value);await f.press(k==='item'?'Enter':'Tab');return flush(p);}
  assert.equal(await enter(a,A,first,'First explicit title'),true);assert.equal((await state()).title,'First explicit title');assert.equal(await A.inputValue(),'First explicit title');
  assert.equal(await a.getByRole('dialog',{name:'Review title',exact:true}).count(),0);
  assert.equal(await B.inputValue(),'Initial demo title');
  await a.evaluate(()=>Ultima.tree.change('title-fixture',n=>({fl:[{...n.fl[0],value:'Independent field edit'}]})));
  const before=await state(), pending=mode==='same-value'?'First explicit title':'Second explicit title';
  const secondSaved=await enter(b,B,second,pending);
  if(mode==='same-value'){
   assert.equal(secondSaved,true);assert.deepEqual(await state(),before);assert.equal(await b.getByRole('dialog',{name:'Review title',exact:true}).count(),0);assert.deepEqual(errors,[]);console.log(first+'→'+second+' / '+mode+': PASS');return;
  }
  assert.equal(secondSaved,false);assert.deepEqual(await state(),before);
  const review=b.getByRole('dialog',{name:'Review title',exact:true});
  const oldText='Saved title: First explicit title Your pending title: Second explicit title';
  await review.getByText(oldText,{exact:true}).waitFor();
  if(process.env.SHOTS&&mode==='reapply')await b.screenshot({path:process.env.SHOTS+'/direct-review-'+first+'-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
  if(mode==='cancel')await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();
  else{
   await review.getByRole('button',{name:'Keep saved title',exact:true}).click();
   const confirm=b.getByRole('dialog',{name:'Apply your pending title?',exact:true});
   await confirm.getByText(oldText,{exact:true}).waitFor();assert.deepEqual(await state(),before);
   if(process.env.SHOTS&&mode==='reapply')await b.screenshot({path:process.env.SHOTS+'/direct-reapply-'+first+'-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
   if(mode==='keep')await confirm.getByRole('button',{name:'Keep saved title',exact:true}).click();
   else if(mode==='reapply')await confirm.getByRole('button',{name:'Apply pending title',exact:true}).click();
   else{
    assert.equal(await enter(a,A,first,'Third explicit title'),true);
    assert.equal((await state()).title,'Third explicit title');
    await confirm.getByRole('button',{name:'Apply pending title',exact:true}).click();
    assert.equal(await flush(b),false);assert.equal((await state()).title,'Third explicit title');
    await b.getByRole('button',{name:'Review title',exact:true}).click();
    await review.getByText('Saved title: Third explicit title Your pending title: Second explicit title',{exact:true}).waitFor();
    await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();
   }
  }
  await b.waitForFunction(async()=>await Ultima.outline.flushAndCheck()); const after=await state();assert.equal(after.title,mode==='reapply'?'Second explicit title':mode==='another-change'?'Third explicit title':'First explicit title');
  assert.equal(after.f,'Independent field edit');if(mode==='cancel'||mode==='keep')assert.deepEqual(after,before);
  await b.waitForFunction(({second,expected})=>{const t=document.querySelector(second==='item'?'.ptitle':'.oitem[data-id="title-fixture"] textarea.ltxt');return t?.value===expected;},{second,expected:after.title});
  assert.deepEqual(errors,[]);console.log(first+'→'+second+' / '+mode+': PASS');
 }finally{await c.close();}
}
async function rapid(kind){
 const c=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:390,height:820}});
 try{
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const p=await c.newPage();p.setDefaultTimeout(8500);await p.goto(base.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(()=>Ultima.tree.createFromDraft('rapid-title',{title:'Initial demo title',order:1}));
  await p.goto(url(kind==='item'?'#/p/rapid-title':'#/h/nd'));
  const t=kind==='item'?p.getByRole('textbox',{name:'Page title'}):p.locator('.oitem[data-id=rapid-title] textarea.ltxt');
  await t.waitFor();
  await p.evaluate(()=>{
   const original=Ultima.tree.change;
   let paused=false;
   Ultima.tree.change=async function(id,edit){
    if(id==='rapid-title'&&!paused){paused=true;await new Promise(resolve=>window.releaseFirstTitle=resolve);}
    return original(id,edit);
   };
  });
  await t.fill('First local edit');await t.press(kind==='item'?'Enter':'Tab');
  await p.waitForFunction(()=>typeof window.releaseFirstTitle==='function');
  await t.fill('Second local edit');await t.press(kind==='item'?'Enter':'Tab');
  await p.evaluate(()=>window.releaseFirstTitle());
  assert.equal(await p.evaluate(()=>Ultima.outline.flushAndCheck()),true);
  assert.equal(await p.evaluate(async()=> (await Ultima.tree.load()).get('rapid-title').title),'Second local edit');
  assert.equal(await p.getByRole('dialog',{name:'Review title',exact:true}).count(),0);
  console.log(kind+' / quick local edits: PASS');
 }finally{await c.close();}
}
async function splitWaitsForReview(){
 const c=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
 try {
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(8000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();await a.evaluate(()=>Ultima.tree.createFromDraft('split-fixture',{title:'Initial demo title',order:1}));
 await a.goto(new URL('#/p/split-fixture',base).href);await b.goto(new URL('#/h/nd',base).href);
 const A=a.getByRole('textbox',{name:'Page title'}),B=b.locator('.oitem[data-id=split-fixture] textarea.ltxt');
 assert.equal(await A.inputValue(),'Initial demo title');assert.equal(await B.inputValue(),'Initial demo title');
 const saveA=async(value)=>{await A.fill(value);await A.press('Enter');assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);};
 const state=()=>a.evaluate(async()=>{const t=await Ultima.tree.load();return t.children(null).map(n=>[n.id,n.title]);});
 await saveA('First explicit title');
 await B.fill('Second explicit title');await B.press('Tab');assert.equal(await b.evaluate(()=>Ultima.outline.flushAndCheck()),false);
 await b.getByRole('dialog',{name:'Review title',exact:true}).getByRole('button',{name:'Keep saved title',exact:true}).click();
 const confirm=b.getByRole('dialog',{name:'Apply your pending title?',exact:true});await confirm.waitFor();
 await saveA('Initial demo title');
 await confirm.getByRole('button',{name:'Apply pending title',exact:true}).click();await b.getByRole('button',{name:'Review title',exact:true}).waitFor();
 const before=await state();assert.deepEqual(before,[['split-fixture','Initial demo title']]);
 await B.focus();await B.evaluate(t=>t.setSelectionRange(6,6));await B.press('Enter');assert.equal(await b.evaluate(()=>Ultima.outline.flushAndCheck()),false);
 await b.getByText('The line was not split. Finish saving or reviewing the title first.',{exact:true}).waitFor();
 assert.deepEqual(await state(),before);
 await b.getByRole('button',{name:'Review title',exact:true}).click();
 await b.getByRole('dialog',{name:'Review title',exact:true}).getByRole('button',{name:'Cancel and reopen',exact:true}).click();
 await b.waitForFunction(async()=>await Ultima.outline.flushAndCheck());
 await b.waitForFunction(()=>document.querySelector('.oitem[data-id=split-fixture] textarea.ltxt')?.value==='Initial demo title');
 await B.focus();await B.evaluate(t=>t.setSelectionRange(7,7));await B.press('Enter');
 assert.equal(await b.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const after=await state();assert.deepEqual(after.map(x=>x[1]),['Initial',' demo title']);
 console.log('outline / split waits for unresolved direct-title review: PASS');
 }finally{await c.close();}
}
async function softDeleted(){
 const c=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
 try {
 const editor=await c.newPage(),bin=await c.newPage(),other=await c.newPage(),errors=[];
 for(const p of [editor,bin,other]){p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));}
 await editor.goto(base.href);await editor.locator('#signin.on').waitFor();
 await editor.evaluate(async()=>{
  const U=Ultima;await U.tree.createFromDraft('folder',{title:'فريق A',order:1});
  await U.tree.createFromDraft('restore-root',{parent:'folder',title:'مسودة April',order:2});
  await U.tree.createFromDraft('restore-child',{parent:'restore-root',title:'تفاصيل April',order:3});
  await U.tree.createFromDraft('leave-alone',{parent:'folder',title:'ملاحظة مستقلة',order:4});
  await U.data.save('/tagdata/restore-child.json',JSON.stringify({v:1,id:'restore-child',tags:['synthetic'],values:{synthetic:{memo:'بيانات محفوظة'}}}));
 });
 const state=()=>bin.evaluate(async()=>{const U=Ultima;const nodes=await Promise.all(['restore-root','restore-child','leave-alone'].map(async id=>JSON.parse(await U.data.read('/nodes/'+id+'.json'))));
 return {nodes:nodes.map(n=>[n.title,n.parent,n.deleted]),tags:(await U.tags.dataOf('restore-child')).values};});
 await bin.goto(base.href);await bin.locator('#signin.on').waitFor();
 await editor.goto(new URL('#/p/restore-root',base).href);const title=editor.getByRole('textbox',{name:'Page title'});assert.equal(await title.inputValue(),'مسودة April');
 await other.goto(new URL('#/p/restore-root',base).href);const competing=other.getByRole('textbox',{name:'Page title'});assert.equal(await competing.inputValue(),'مسودة April');
 await bin.evaluate(()=>Ultima.tree.remove('restore-root'));
 await bin.locator('#signin').click();await bin.getByRole('button',{name:'Settings',exact:true}).click();await bin.getByRole('button',{name:'Delete',exact:true}).click();
 const row=bin.locator('.brow').filter({hasText:'مسودة April'});await row.waitFor();assert.equal(await title.inputValue(),'مسودة April');
 await title.fill('مسودة May');await title.press('Enter');assert.equal(await editor.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 assert.deepEqual((await state()).nodes[0],['مسودة May','folder',true]);
 await competing.fill('مسودة June');await competing.press('Enter');assert.equal(await other.evaluate(()=>Ultima.outline.flushAndCheck()),false);
 const review=other.getByRole('dialog',{name:'Review title',exact:true});await review.getByText('Saved title: مسودة May Your pending title: مسودة June',{exact:true}).waitFor();
 await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();await other.waitForFunction(async()=>await Ultima.outline.flushAndCheck());
 assert.deepEqual((await state()).nodes[0],['مسودة May','folder',true]);
 await row.getByRole('button',{name:'Restore',exact:true}).click();
 await row.waitFor({state:'detached'});
 const after=await state();assert.deepEqual(after.nodes,[['مسودة May','folder',false],['تفاصيل April','restore-root',false],['ملاحظة مستقلة','folder',false]]);assert.deepEqual(after.tags,{synthetic:{memo:'بيانات محفوظة'}});
 await editor.reload();assert.equal(await title.inputValue(),'مسودة May');assert.deepEqual(errors,[]);
 console.log('item / soft-deleted title saves and restores with hierarchy and tags: PASS');
 }finally{await c.close();}
}
async function purged(){
 const c=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:390,height:820}});
 try {
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const open=await c.newPage(),remove=await c.newPage();for(const p of [open,remove])p.setDefaultTimeout(8500);
  await remove.goto(base.href);await remove.locator('#signin.on').waitFor();await remove.evaluate(()=>Ultima.tree.createFromDraft('purged-title',{title:'No longer present',order:1}));
  await open.goto(url('#/p/purged-title'));const title=open.getByRole('textbox',{name:'Page title'});assert.equal(await title.inputValue(),'No longer present');
  await remove.evaluate(async()=>{await Ultima.tree.remove('purged-title');await Ultima.data.remove('/nodes/purged-title.json');});
  const state=()=>remove.evaluate(async()=>!!(await Ultima.store.get('/nodes/purged-title.json')));
  assert.equal(await state(),false,'fixture is physically absent, not merely in the Bin');
  await title.fill('Try draft');await title.press('Enter');assert.equal(await open.evaluate(()=>Ultima.outline.flushAndCheck()),false);
  const review=open.getByRole('dialog',{name:'Review title',exact:true});await review.getByText('This line is no longer available.',{exact:true}).waitFor();
  assert.equal(await review.getByRole('button',{name:'Keep saved title',exact:true}).count(),0);
  assert.equal(await state(),false);await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();
  await open.waitForFunction(async()=>await Ultima.outline.flushAndCheck());assert.equal(await state(),false);
  console.log('item / physically purged line cannot be recreated by a stale title: PASS');
 }finally{await c.close();}
}
try{
 for(const test of cases)if(!process.env.SINGLE||test.join('/')===process.env.SINGLE)await exercise(test);
 for(const kind of ['item','outline'])if(!process.env.SINGLE||process.env.SINGLE==='rapid/'+kind)await rapid(kind);
 if(!process.env.SINGLE||process.env.SINGLE==='split-unresolved-title')await splitWaitsForReview();
 if(!process.env.SINGLE||process.env.SINGLE==='soft-deleted-title')await softDeleted();
 if(!process.env.SINGLE||process.env.SINGLE==='purged-title')await purged();
}finally{await browser.close();}
