/* Stale Item scalar choices use a copy, never a replay. Two local synthetic tabs. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), memory=process.env.MEMORY==='1', engine=process.env.ENGINE||'chromium';
assert.equal(base.hostname,'127.0.0.1');
const b=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
try {
 const c=await b.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await c.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(), z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 const id='e10-option-copy-page', key='e10-option-tag', name='قيمة (Original)';
 const labels=['قديم (Old)','مؤكد (Saved)','معلق (Pending)','بديل (Fresh)']; const vals=['old','saved','pending','fresh'];
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async ({id,key,name,labels,vals})=>{
  const U=Ultima, options=vals.map((v,i)=>({id:v,label:labels[i],color:'#008855'}));
  await U.data.save('/tags/'+key+'.json',JSON.stringify({v:1,id:key,name:'حقل Demo',color:'#00aa55',fields:[{id:'field',name,type:'options',options}],views:[{id:'list',name:'List',type:'list'}]}));
  await U.tree.createFromDraft(id,{title:'صفحة Sample'});await U.tags.tag(id,key);await U.tags.setValue(id,key,'field',vals[0]);
 },{id,key,name,labels,vals});
 const url=new URL('#/p/'+id,base).href;
 await Promise.all([a.goto(url),z.goto(url)]);
 if(memory)await z.evaluate(()=>{Ultima.store.keepOutlineDraft=async()=>{throw new DOMException('Synthetic copy storage full','QuotaExceededError');};});
 const read=()=>a.evaluate(async ({id,key})=>(await Ultima.tags.dataOf(id)).values[key].field,{id,key});
 const drafts=()=>z.evaluate(()=>Ultima.store.readOutlineDrafts());
 const pick=async(p,current)=>{await p.getByRole('button',{name:name+': '+current,exact:true}).click();return p.getByRole('dialog',{name,exact:true});};
 const [ad,zd]=await Promise.all([pick(a,labels[0]),pick(z,labels[0])]);
 await ad.getByRole('button',{name:labels[1],exact:true}).click();assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);assert.equal(await read(),vals[1]);
 await zd.getByRole('button',{name:labels[2],exact:true}).click();assert.equal(await z.evaluate(()=>Ultima.outline.flushAndCheck()),false);assert.equal(await read(),vals[1]);
 if(memory)assert.deepEqual(await drafts(),[]);else assert.ok((await drafts()).some(e=>e.text===labels[2]&&e.kind==='copy-item-field'));
 const notice=z.locator('#savemsg');await notice.getByText(/saved field changed/i).waitFor();assert.equal(await notice.getByRole('button',{name:'Retry',exact:true}).count(),0);
 const preview=async()=>{
  await notice.getByRole('button',{name:'Review text',exact:true}).click();
  await z.getByRole('dialog',{name:'Review unsaved Item edits'}).getByRole('button',{name:labels[2],exact:true}).click();
  const pane=z.getByRole('dialog',{name:'Preview unsaved Item text'}), input=pane.getByRole('textbox',{name:'Unsaved Item text'});
  assert.equal(await input.inputValue(),labels[2]);assert.equal(await input.evaluate(e=>getComputedStyle(e).direction),'rtl');
  assert.equal(await pane.locator('bdi').filter({hasText:name}).evaluate(e=>getComputedStyle(e).direction),'rtl');
  assert.equal(await pane.getByRole('button',{name:'Restore text',exact:true}).count(),0);
  return pane;
 };
 let pane=await preview();
 await pane.getByText(memory?'No recovery copy is confirmed. Keep this tab open and copy the text to a safe place.':'A copy is saved on this browser only.',{exact:true}).waitFor();
 if(process.env.SHOTS)await z.screenshot({path:process.env.SHOTS+'/item-conflict-copy-'+(memory?'memory':'durable')+'-'+engine+'.png',animations:'disabled'});
 await z.keyboard.press('Escape');
 await z.getByRole('button',{name:'Back',exact:true}).click();await z.waitForFunction(()=>!location.hash.startsWith('#/p/'));
 await z.goto(url);
 const fresh=await pick(z,labels[1]);await fresh.getByRole('button',{name:labels[3],exact:true}).click();
 await a.waitForFunction(async ({id,key,value})=>(await Ultima.tags.dataOf(id)).values[key].field===value,{id,key,value:vals[3]});
 if(!memory){await z.reload();await z.getByRole('button',{name:name+': '+labels[3],exact:true}).waitFor();}
 pane=await preview();await pane.getByRole('button',{name:'Discard text',exact:true}).click();await notice.waitFor({state:'detached'});
 assert.deepEqual(await drafts(),[]);assert.equal(await z.evaluate(()=>Ultima.outline.flushAndCheck()),true);assert.equal(await read(),vals[3]);
 console.log(JSON.stringify({engine,memoryFallback:memory,newerSavedPreserved:true,exactPendingChoiceKept:true,freshReopenCanSave:true,noAutomaticRestore:true}));
}finally{await b.close();}
