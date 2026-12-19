import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8921/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 for(const mode of ['edited-elsewhere','changed-signin']) {
  const ctx=await b.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  const a=await ctx.newPage();await a.goto(base.href);
  await a.evaluate(async()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
   await Ultima.tree.createFromDraft('split-guard-parent',{title:'Local example'});
   await Ultima.tree.createFromDraft('split-guard-line',{title:'Original whole title',parent:'split-guard-parent',t:'ol',plain:true});
  });
  const url=new URL('#/p/split-guard-parent',base).href;
  await a.goto(url);await a.reload();
  const edit=a.locator('.oitem[data-id="split-guard-line"] textarea');await edit.waitFor();
  assert.equal(await edit.inputValue(),'Original whole title');
  if(mode==='edited-elsewhere') {
   const other=await ctx.newPage();await other.goto(url);
   await other.evaluate(async()=>await Ultima.tree.patch('split-guard-line',{title:'A newer committed title in the other tab'}));
  } else {
   await a.evaluate(()=>{void Ultima.outline.saveTask('synthetic-queue-hold',()=>new Promise(r=>window.releaseSyntheticQueue=r));});
   await a.waitForFunction(()=>window.releaseSyntheticQueue);
  }
  await edit.focus();await edit.evaluate(e=>e.setSelectionRange(9,9));await edit.press('Enter');
  if(mode==='changed-signin') await a.evaluate(()=>{
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-new-session',exp:Date.now()+3600000}));
   window.releaseSyntheticQueue();
  });
  await a.getByRole('alert').filter({hasText:'The line was not split'}).waitFor();
  const all=await a.evaluate(async()=> (await Ultima.tree.load()).children('split-guard-parent').map(n=>n.title));
  assert.deepEqual(all,[mode==='edited-elsewhere'?'A newer committed title in the other tab':'Original whole title']);
  console.log(mode, 'protected stored title; no second row');
  await ctx.close();
 }
}finally{await b.close();}
