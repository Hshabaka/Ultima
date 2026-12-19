/* Synthetic ordinary Outline split. Reject only the newly created row's local IndexedDB write. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8926/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
 const p=await ctx.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async()=>{
  await Ultima.tree.createFromDraft('e08-split-root',{title:'Local split example'});
  await Ultima.tree.createFromDraft('e08-split-row',{title:'Keep both fragments',parent:'e08-split-root',t:'ol',plain:true});
 });
 await p.goto(new URL('#/p/e08-split-root',base).href);
 const line=p.locator('.oitem[data-id="e08-split-row"] textarea');await line.waitFor();
 await p.evaluate(rejectFirst=>{
  window.__simulatedWriteFailures=0; window.__quotaEnabled=true; window.__rejectFirst=rejectFirst;
  for(const op of ['put','add']) {
   const real=IDBObjectStore.prototype[op];
   IDBObjectStore.prototype[op]=function(r,...args){
    const first = r.path === '/nodes/e08-split-row.json';
    if(window.__quotaEnabled && this.name==='files' && r.path?.startsWith('/nodes/') && r.path!=='/nodes/e08-split-root.json' && (window.__rejectFirst ? first : !first)){
     ++window.__simulatedWriteFailures;throw new DOMException('Simulated quota full','QuotaExceededError');
    }
    return real.call(this,r,...args);
   };
  }
 }, Boolean(process.env.REJECT_FIRST));
 const intended = process.env.CHECK_MODIFIED ? 'Keep both fragments plus a local edit' : 'Keep both fragments';
 await line.focus();
 await line.evaluate((e,v)=>{
  if(e.value!==v){e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));}
  e.setSelectionRange(5,5);
 },intended);
 await line.press('Enter');
 await p.waitForFunction(()=>window.__simulatedWriteFailures>0);
 if(!process.env.BASELINE) { await p.getByRole('alert').filter({hasText:'The saved line was not shortened'}).waitFor(); assert.equal(await line.inputValue(),intended); }
 const saved=await p.evaluate(async()=>{
  const settled=await Ultima.outline.flushAndCheck();
  const rows=(await Ultima.tree.load()).children('e08-split-root').map(n=>n.title);
  return {settled,rows,refusals:window.__simulatedWriteFailures};
 });
 await p.reload();await line.waitFor();
 const fresh = await p.evaluate(async()=> (await Ultima.tree.load()).children('e08-split-root').map(n=>n.title));
 console.log(JSON.stringify({saved,fresh}));
 assert.ok(saved.refusals>0);
 if(process.env.BASELINE){assert.deepEqual(saved.rows,['Keep ']);assert.deepEqual(fresh,['Keep ']);assert.equal(saved.settled,false);}
 else{
  assert.deepEqual(saved.rows,['Keep both fragments']);assert.deepEqual(fresh,['Keep both fragments']);
  assert.equal(saved.settled,!process.env.CHECK_MODIFIED, 'in-tab renewal waits on new unsaved text, but the stored lines are safe');
  if(process.env.CHECK_RETRY){
   await line.focus(); await line.evaluate(e=>e.setSelectionRange(5,5)); await line.press('Enter');
   await p.waitForFunction(()=>document.activeElement?.value==='both fragments');
   assert.equal(await p.evaluate(()=>Ultima.outline.flushAndCheck()),true);
   const rows=await p.evaluate(async()=> (await Ultima.tree.load()).children('e08-split-root').map(n=>[n.title,n.t]));
   assert.deepEqual(rows,[['Keep ','ol'],['both fragments','ol']]);
   assert.equal(await p.evaluate(()=>document.activeElement.selectionStart),0);
   console.log('Retry: original and new lines committed together, with numbering and caret.');
  }
 }
}finally{await browser.close();}
