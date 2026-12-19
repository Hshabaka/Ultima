/* Real editor, keyboard and local file chooser, with synthetic cloud and capture callbacks. No provider traffic. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/'), b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const cases=[['slash','stale'],['slash','own'],['slash','keep'],['file-cancel','stale'],['file-cancel','own'],['file-cancel','abandon'],['file','stale'],['file','own'],['file','keep'],['file','abandon'],['file','blank'],['file','blank-title'],['file','blank-child'],['cloud','stale'],['cloud','own'],['cloud','keep'],['cloud','blank'],['cloud','blank-title'],['cloud','blank-tag'],['cloud-cancel','stale'],['record','stale'],['record','own'],['record','keep'],['record','abandon']];
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
async function run([kind,mode]){
 const c=await b.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:Number(process.env.WIDTH)||390,height:820}});
 try{
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
  const add=await c.newPage(), edit=await c.newPage(), errors=[];
  for(const p of [add,edit]){p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));}
  const blank=mode.startsWith('blank'), conflict=mode==='keep'||mode==='abandon', explicit=conflict||mode==='own';
  const stale=mode==='stale'||conflict||mode==='blank-title', initial=blank?'':'Original demo title', pending='Pending demo title';
  const picked=kind==='file'||kind==='cloud', label=kind==='file'?'file':'cloud link', name=kind==='file'?'disposable.gif':'mock.txt';
  const inputType=kind==='file'||kind==='file-cancel', cloud=kind==='cloud'||kind==='cloud-cancel';
  await edit.goto(base.href);await edit.locator('#signin.on').waitFor();
  await edit.evaluate(async initial=>{const U=Ultima;await U.tree.createFromDraft('fixture',{title:initial,order:1});await U.tree.createFromDraft('after-fixture',{title:'Sibling fixture',order:2});},initial);
  await add.goto(new URL('#/h/nd',base).href);await edit.goto(new URL('#/p/fixture',base).href);
  const title=add.locator('.oitem[data-id="fixture"] textarea.ltxt'), pageTitle=edit.getByRole('textbox',{name:'Page title'});
  const read=()=>edit.evaluate(async()=>{const U=Ultima,t=await U.tree.load(),n=t.get('fixture');return {title:n.title,kind:n.t,v:(await U.store.get('/nodes/fixture.json')).v,recording:n.a?.dur||null,recordBytes:(await U.store.queueAll()).find(x=>x.nid==='fixture')?.data,media:(await U.data.list('/media/')).map(x=>JSON.parse(x.content)),special:t.children(null).filter(o=>o.t==='cloud'||o.t==='img').map(o=>({id:o.id,order:o.order,img:o.img,cloud:o.cloud?.name,title:o.title})),kids:t.children('fixture').map(o=>o.id),tags:(await U.tags.dataOf('fixture')).tags};});
  const replace=async value=>{await pageTitle.fill(value);await pageTitle.press('Enter');assert.equal(await edit.evaluate(()=>Ultima.outline.flushAndCheck()),true);assert.equal((await read()).title,value);};
  await add.evaluate(()=>{const U=Ultima;U.record.start=(n,hooks)=>{window.finishFixtureRecord=async()=>{await U.audio.save(n.id,'data:audio/webm;base64,c3ludGhldGlj');return hooks.done({dur:1});};};U.cloudUI.choose=()=>new Promise(resolve=>{window.finishFixtureCloud=cancel=>resolve(cancel?null:{provider:'od',id:'fixture',rev:'r1',size:6,name:'mock.txt'});});});
  assert.equal(await title.inputValue(),initial);await title.fill((explicit?pending:initial)+(blank?'':' ')+'/');
  let chooser;
  if(inputType)[chooser]=await Promise.all([add.waitForEvent('filechooser'),add.getByRole('option',{name:'Image / file',exact:true}).click()]);
  if(kind==='record')await add.getByRole('option',{name:'Add record',exact:true}).click();
  if(cloud)await add.evaluate(()=>{const editor=Ultima.outline.current;editor.stripTrigger()._hadTrigger=true;editor.closeMenu();void editor.doCloud('fixture','od');});
  if(stale)await replace('Newer demo title');
  if(mode==='blank-child')await edit.evaluate(()=>Ultima.tree.createFromDraft('new-child',{title:'Edited child',parent:'fixture'}));
  if(mode==='blank-tag')await edit.evaluate(async()=>{const U=Ultima,d=await U.tags.create({name:'Added fixture tag'});await U.tags.tag('fixture',d.id);});
  const previous=(await read()).v;
  const settle=()=>add.evaluate(()=>Ultima.outline.flushAndCheck());
  if(kind==='slash')await add.keyboard.press('Escape');
  if(kind==='file-cancel')await add.locator('input.filein').dispatchEvent('cancel');
  if(kind==='file')await chooser.setFiles({name,mimeType:'image/gif',buffer:gif});
  if(cloud)await add.evaluate(cancel=>window.finishFixtureCloud(cancel),kind==='cloud-cancel');
  if(kind==='record')await add.evaluate(()=>window.finishFixtureRecord());
  const refuses=blank&&mode!=='blank';
  if(refuses){
   const heading=kind==='file'?'File not added':'Cloud link not added', warning=add.getByRole('dialog',{name:heading,exact:true});
   await warning.getByText('This line changed. Reopen it before choosing the '+label+' again.',{exact:true}).waitFor();
   if(process.env.SHOTS&&mode==='blank-title')await add.screenshot({path:process.env.SHOTS+'/'+kind+'-reopen-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
   await warning.getByRole('button',{name:'OK',exact:true}).click();
  }else if(conflict){
   const trigger=add.getByRole('button',{name:'Review title',exact:true});await trigger.waitFor();assert.equal(await settle(),false);const interim=await read();assert.equal(interim.title,'Newer demo title');assert.deepEqual(interim.special,[]);assert.deepEqual(interim.media,[]);
   if(kind==='record'){assert.equal(interim.recording,1);assert.equal(interim.recordBytes,'data:audio/webm;base64,c3ludGhldGlj');}
   await trigger.click();const review=add.getByRole('dialog',{name:picked?'Review title before adding '+label:'Review title',exact:true});
   const info=kind==='record'?' Your recording is already saved on this line.':'';
   await review.getByText('Saved title: Newer demo title Your pending title: Pending demo title'+info,{exact:true}).waitFor();
   if(process.env.SHOTS&&mode==='keep')await add.screenshot({path:process.env.SHOTS+'/'+kind+'-review-'+(process.env.WIDTH||'390')+'.png',animations:'disabled'});
   const keep=picked?'Keep saved title and add '+label:'Keep saved title';
   if(mode==='keep'){
    await replace('Even newer demo title');await review.getByRole('button',{name:keep,exact:true}).click();assert.equal(await settle(),false);
    const mid=await read();assert.equal(mid.title,'Even newer demo title');assert.deepEqual(mid.special,[]);assert.deepEqual(mid.media,[]);
    await trigger.click();await review.getByText('Saved title: Even newer demo title Your pending title: Pending demo title'+info,{exact:true}).waitFor();
   }
   await review.getByRole('button',{name:mode==='keep'?keep:'Cancel and reopen',exact:true}).click();
  }else if(picked){
   await add.waitForFunction(async()=> (await Ultima.tree.load()).children(null).some(o=>o.t==='cloud'||o.t==='img'));
  }
  assert.equal(await settle(),true);const state=await read();
  assert.equal(state.title,mode==='keep'?'Even newer demo title':stale?'Newer demo title':explicit?pending:blank&&picked&&!refuses?name:initial);
  if(mode==='stale'&&kind!=='record'||refuses)assert.equal(state.v,previous,'untouched existing row was not versioned');
  assert.deepEqual(state.kids,mode==='blank-child'?['new-child']:[]);assert.equal(state.tags.length,mode==='blank-tag'?1:0);
  assert.equal(state.recording,kind==='record'?1:null);assert.equal(state.recordBytes||null,kind==='record'?'data:audio/webm;base64,c3ludGhldGlj':null);
  const added=picked&&!refuses&&mode!=='abandon';assert.equal(state.special.length,added?1:0);assert.equal(state.media.length,added&&kind==='file'?1:0);
  if(added){const sp=state.special[0];assert.equal(sp.id==='fixture',blank);assert.equal(sp.title,name);if(kind==='file'){assert.equal(sp.img,state.media[0].id);assert.equal(state.media[0].name,name);assert.equal(state.media[0].data,'data:image/gif;base64,'+gif.toString('base64'));}else assert.equal(sp.cloud,name);if(!blank)assert.ok(sp.order>1&&sp.order<2);}
  assert.deepEqual(errors,[]);console.log(kind+'-'+mode+': PASS');
 }finally{await c.close();}
}
try{const selected=cases.filter(x=>!process.env.SINGLE||x.join('-')===process.env.SINGLE);assert.ok(selected.length);for(const test of selected)await run(test);}finally{await b.close();}
