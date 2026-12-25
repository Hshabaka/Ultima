/* B29: ordinary patch cannot recreate a purged page. Chromium, disposable local data only. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE);
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const name=process.env.ENGINE||'chromium', engine={chromium,firefox,webkit}[name];
const browser=await engine.launch(name==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'b29-fixture',exp:Date.now()+3600000}));
 });
 const a=await ctx.newPage(),b=await ctx.newPage();
 for(const p of [a,b]){await p.goto(base.href);await p.locator('#signin.on').waitFor();}
 const seed=(p,id,attrs)=>p.evaluate(({id,attrs})=>Ultima.data.save(Ultima.tree.path(id),Ultima.format.encode({id,parent:null,title:'Disposable local page',order:0,deleted:false,...attrs})),{id,attrs});
 await seed(a,'stale-patched');
 await seed(a,'sibling');
 await b.evaluate(async()=>{const t=await Ultima.tree.load();if(!t.get('stale-patched'))throw new Error('Fixture page not loaded');window.b29ReviewedId=t.get('stale-patched').id;});
 await a.evaluate(async()=>{await Ultima.tree.remove('stale-patched');await Ultima.bin.purge('stale-patched');});
 assert.equal(await a.evaluate(async()=>Boolean(await Ultima.store.get('/nodes/stale-patched.json'))),false);
 const outcome=await b.evaluate(async()=>{
  let error=null;
  try{await Ultima.tree.patch(window.b29ReviewedId,{order:14});}catch(e){error={kind:e.kind,message:e.message};}
  return {error,node:await Ultima.data.read('/nodes/stale-patched.json'),record:!!await Ultima.store.get('/nodes/stale-patched.json')};
 });
 console.log(JSON.stringify({afterPurge:outcome}));
 assert.equal(outcome.record,false,'a stale field edit must not recreate the purged record or queue a new upload');
 assert.equal(outcome.node,null);
 assert.equal(outcome.error?.kind,'node-missing');
 await b.evaluate(()=>Ultima.tree.patch('sibling',{title:'Updated existing page'}));
 assert.equal(await a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/sibling.json')).title),'Updated existing page');
 await seed(a,'waiting-delete');
 await a.evaluate(async()=>{await Ultima.store.mutateFile('/nodes/waiting-delete.json',r=>{r.revs.od='synthetic';return r;});await Ultima.data.remove('/nodes/waiting-delete.json');});
 const pending=await b.evaluate(async()=>{
  const before=await Ultima.store.get('/nodes/waiting-delete.json');
  let patchFailed=false,createFailed=false;
  try{await Ultima.tree.patch('waiting-delete',{title:'Stale edit'});}catch(e){patchFailed=e.kind==='node-missing';}
  try{await Ultima.tree.createFromDraft('waiting-delete',{title:'Duplicate live draft'});}catch(e){createFailed=e.kind==='node-exists';}
  const after=await Ultima.store.get('/nodes/waiting-delete.json');
  return {patchFailed,createFailed,same:JSON.stringify(before)===JSON.stringify(after),pending:after.deleted};
 });
 assert.deepEqual(pending,{patchFailed:true,createFailed:true,same:true,pending:true});
 await a.evaluate(async()=>{
  await Ultima.tree.createFromDraft('new-draft',{title:'New draft',parent:null,order:2,plain:true});
  await Ultima.tree.patch('new-draft',{title:'Edited draft'});
 });
 assert.deepEqual(await b.evaluate(async()=>{const n=JSON.parse(await Ultima.data.read('/nodes/new-draft.json'));return [n.title,n.order,n.plain];}),['Edited draft',2,true]);
 await a.goto(new URL('#/h/nd',base).href);
 const composer=a.locator('[aria-label="Add a line to this tab"]');
 await composer.waitFor();await composer.fill('B29 new line created through Outline');await composer.press('Enter');
 await b.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='B29 new line created through Outline'));
 if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+'/b29-new-outline-'+name+'.png',animations:'disabled'});
 console.log('PASS B29 ('+name+'): real purge plus stale two-tab patch, retained pending deletion, ordinary edit and explicit new draft creation.');
}finally{await browser.close();}
