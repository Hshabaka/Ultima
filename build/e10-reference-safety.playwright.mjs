/* The actual reference picker on two synthetic tabs. All provider traffic is blocked. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/'),b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const cases=['append-keep','cancel-keep','append-own-title','cancel-own-title','append-review','append-abandon','cancel-review','blank-normal','blank-title','blank-tag','blank-child'];
try{
 for(const mode of cases.filter(x=>!process.env.SINGLE||x===process.env.SINGLE)){
  const c=await b.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:Number(process.env.WIDTH)||390,height:820}});
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const add=await c.newPage(),edit=await c.newPage(),errors=[];
  for(const p of [add,edit]){p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message));}
  const blank=mode.startsWith('blank'), cancel=mode.startsWith('cancel');
  const explicit=mode.endsWith('own-title')||mode==='append-review'||mode==='append-abandon'||mode==='cancel-review';
  const shouldRefuseBlank=blank&&mode!=='blank-normal';const initial=blank?'':'Original demo title';
  await edit.goto(base.href);await edit.locator('#signin.on').waitFor();
  await edit.evaluate(async initial=>{const U=Ultima;await U.tree.createFromDraft('src-ref',{title:initial,order:1});await U.tree.createFromDraft('reference-dest',{title:'Destination group',order:2});await U.tree.createFromDraft('reference-child',{title:'Selected reference',parent:'reference-dest',order:1});},initial);
  await add.goto(new URL('#/h/nd',base).href);await edit.goto(new URL('#/p/src-ref',base).href);
  const title=add.locator('.oitem[data-id="src-ref"] textarea.ltxt'), pageTitle=edit.getByRole('textbox',{name:'Page title'});
  assert.equal(await title.inputValue(),initial);
  await title.fill((explicit?'Pending demo title':initial).trimEnd()+(blank?'':' ')+'/');
  await add.getByRole('option',{name:'Reference',exact:true}).click();
  const picker=add.getByRole('dialog',{name:'Choose a page'});await picker.waitFor();
  const read=()=>edit.evaluate(async()=>{const U=Ultima,t=await U.tree.load(),source=t.get('src-ref');return {title:source.title,version:(await U.store.get('/nodes/src-ref.json')).v,kind:source.t,refs:t.children(null).filter(n=>n.t==='ref').map(n=>[n.id,n.ref,n.order]),children:t.children('src-ref').map(n=>n.id),tags:(await U.tags.dataOf('src-ref')).tags};});
  const replace=async value=>{await pageTitle.fill(value);await pageTitle.press('Enter');assert.equal(await edit.evaluate(()=>Ultima.outline.flushAndCheck()),true);assert.equal((await read()).title,value);};
  if(['append-keep','cancel-keep','append-review','append-abandon','cancel-review','blank-title'].includes(mode))await replace('Newer demo title');
  if(mode==='blank-tag')await edit.evaluate(async()=>{const U=Ultima,d=await U.tags.create({name:'New fixture tag'});await U.tags.tag('src-ref',d.id);});
  if(mode==='blank-child')await edit.evaluate(()=>Ultima.tree.createFromDraft('new-child',{title:'New demo child',parent:'src-ref'}));
  const initialVersion=(await read()).version;
  if(cancel)await add.keyboard.press('Escape');else {
   await picker.getByRole('textbox',{name:'Search pages'}).fill('Selected reference');
   await picker.getByText('Selected reference',{exact:true}).click();
  }
  await picker.waitFor({state:'hidden'});
  if(shouldRefuseBlank){
   const warning=add.getByRole('dialog',{name:'Reference not added'});
   await warning.getByText('This line changed. Reopen it before choosing the reference again.',{exact:true}).waitFor();
   if(process.env.SHOTS&&mode==='blank-title')await add.screenshot({path:process.env.SHOTS+'/reference-reopen-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
   await warning.getByRole('button',{name:'OK',exact:true}).click();
   const state=await read();assert.equal(state.title,mode==='blank-title'?'Newer demo title':'');assert.equal(state.kind,'');assert.deepEqual(state.refs,[]);
   if(mode==='blank-child')assert.deepEqual(state.children,['new-child']);
   if(mode==='blank-tag')assert.equal(state.tags.length,1);
  } else if(mode==='append-review'||mode==='append-abandon'||mode==='cancel-review'){
   assert.equal(await add.evaluate(()=>Ultima.outline.flushAndCheck()),false);
   assert.deepEqual((await read()).refs,[]);assert.equal((await read()).title,'Newer demo title');
   await add.getByRole('button',{name:'Review title',exact:true}).click();
   const review=add.getByRole('dialog',{name:cancel?'Review title':'Review title before adding reference',exact:true});
   await review.getByText('Saved title: Newer demo title Your pending title: Pending demo title',{exact:true}).waitFor();
   if(process.env.SHOTS&&mode==='append-review')await add.screenshot({path:process.env.SHOTS+'/reference-review-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
   if(mode==='cancel-review'){
    await review.getByRole('button',{name:'Keep saved title',exact:true}).click();
    assert.equal(await add.evaluate(()=>Ultima.outline.flushAndCheck()),true);
    assert.deepEqual((await read()).refs,[]);assert.equal((await read()).title,'Newer demo title');
   }else if(mode==='append-abandon'){
    await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();
    assert.equal(await add.evaluate(()=>Ultima.outline.flushAndCheck()),true);
    assert.deepEqual((await read()).refs,[]);assert.equal((await read()).title,'Newer demo title');
   }else{
    await replace('Even newer title');
    await review.getByRole('button',{name:'Keep saved title and add reference',exact:true}).click();
    assert.equal(await add.evaluate(()=>Ultima.outline.flushAndCheck()),false);assert.deepEqual((await read()).refs,[]);
    await add.getByRole('button',{name:'Review title',exact:true}).click();
    await review.getByText('Saved title: Even newer title Your pending title: Pending demo title',{exact:true}).waitFor();
    await review.getByRole('button',{name:'Keep saved title and add reference',exact:true}).click();
    assert.equal(await add.evaluate(()=>Ultima.outline.flushAndCheck()),true);const state=await read();
    assert.equal(state.title,'Even newer title');assert.equal(state.refs.length,1);assert.equal(state.refs[0][1],'reference-child');assert.notEqual(state.refs[0][0],'src-ref');assert.ok(state.refs[0][2]>1&&state.refs[0][2]<2);
   }
  }else{
   assert.equal(await add.evaluate(()=>Ultima.outline.flushAndCheck()),true);const state=await read();
   assert.equal(state.title,blank?'':explicit?'Pending demo title':'Newer demo title');
   if(['append-keep','cancel-keep'].includes(mode))assert.equal(state.version,initialVersion,'the untouched title did not generate a write');
   assert.deepEqual(state.refs.map(x=>x[1]),cancel?[]:['reference-child']);
   if(!cancel){if(blank){assert.equal(state.refs[0][0],'src-ref');assert.equal(state.refs[0][2],1);}else{assert.notEqual(state.refs[0][0],'src-ref');assert.ok(state.refs[0][2]>1&&state.refs[0][2]<2);}}
  }
  assert.deepEqual(errors,[]);console.log(mode+': PASS');await c.close();
 }
}finally{await b.close();}
