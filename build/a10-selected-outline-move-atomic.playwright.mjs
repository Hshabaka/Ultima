/* A10 Move baseline: storage refusal during a normal selected-lines command in a disposable profile. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE);
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const m=await (await fetch(new URL('files.json',base),{cache:'no-store'})).json();
assert.equal(m.v,(process.env.MANIFEST||'e23fce8eb1'));
const engine=process.env.ENGINE||'chromium', noLocks=process.env.NO_LOCKS==='1';
const b=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:1280,height:840}});
 await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
 await c.addInitScript(noLocks=>{if(noLocks)Object.defineProperty(navigator,'locks',{value:undefined});localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'a10-move-synthetic',exp:Date.now()+3600000}));},noLocks);
 const p=await c.newPage();p.setDefaultTimeout(8000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 if(noLocks)assert.equal(await p.evaluate(()=>!!navigator.locks),false);
 await p.evaluate(async()=>{
  const U=Ultima;
  for(const [id,title,order] of [['a10-first','Source one',0],['a10-second','Source two',1],['a10-dest','Target folder',2]])await U.tree.createFromDraft(id,{title,order});
  window.a10Reject=0;const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(doc,...args){
   if(this.name==='files'&&doc.path==='/nodes/a10-second.json'&&doc.content&&JSON.parse(doc.content).parent==='a10-dest'){
    ++a10Reject;throw new DOMException('Synthetic second write refusal','QuotaExceededError');
   }
   return put.call(this,doc,...args);
  };
 });
 await p.goto(new URL('#/h/nd',base).href);
 for(const id of ['a10-first','a10-second'])await p.locator(`.oitem[data-id="${id}"] > .oline .seldot`).click();
 await p.getByRole('button',{name:'Move selected lines',exact:true}).click();
 await p.locator('.pkrow').filter({hasText:'Target folder'}).click();
 await p.waitForFunction(()=>a10Reject>0);
 await p.getByRole('dialog',{name:'Could not finish',exact:true}).getByText('Could not save the move. No selected lines moved.',{exact:true}).waitFor();
 const final=await p.evaluate(async()=>{
  const U=Ultima, result=await U.outline.flushAndCheck();
  const records=await Promise.all(['a10-first','a10-second'].map(async id=>JSON.parse(await U.data.read('/nodes/'+id+'.json'))));
  return {result,rejects:a10Reject,parents:records.map(x=>x.parent??null),titles:records.map(x=>x.title)};
 });
 assert.ok(final.rejects>0);assert.deepEqual(final.parents,[null,null]);assert.deepEqual(final.titles,['Source one','Source two']);
 console.log(JSON.stringify({engine,noLocks,manifest:m.v,atomicSelectedMoveOnSyntheticStorageFailure:true,localStoreOnly:true,...final}));
}finally{await b.close();}
