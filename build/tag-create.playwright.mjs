/* Real UI and IndexedDB with synthetic data and no live provider. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
 const p=await ctx.newPage(), errors=[];
 p.on('pageerror',e=>errors.push(e.message)); p.setDefaultTimeout(8000);
 await p.goto(base.href);
 const recs=()=>p.evaluate(async()=>{
   const U=window.Ultima;
   return [(await U.data.list('/nodes/')).map(r=>JSON.parse(r.content)),(await U.data.list('/tagdata/')).map(r=>JSON.parse(r.content))];
 });
 await p.evaluate(()=>window.Ultima.data.save('/tags/b03-demo.json',JSON.stringify({v:1,id:'b03-demo',name:'Demo',fields:[{id:'f',type:'text',name:'Test field'}],views:[{id:'list',name:'List',type:'list'}]})));
 const route=new URL('#/t/b03-demo',base);
 await p.goto(route.href);
 const create=p.getByRole('button',{name:'Create new',exact:true});
 await create.click();
 if (process.env.BASELINE) {
   await p.getByRole('textbox',{name:'Page title',exact:true}).waitFor();
   await p.goBack();
   const leaked=await recs();
   assert.equal(leaked[0].length,1); assert.equal(leaked[1].length,1);
   assert.equal(leaked[0][0].title,'');
   console.log('B03 baseline: opening then Back left one empty tagged note.');
   process.exitCode=0;
 } else {
 const countAfterOpen=await recs();
 assert.equal(countAfterOpen[0].length,0,'a screen for an empty draft creates no record');
 assert.equal(countAfterOpen[1].length,0);
 const dlg=p.getByRole('dialog',{name:'Create item'});
 const title=dlg.getByRole('textbox',{name:'Item name',exact:true});
 await title.fill('Discard this draft');
 await p.goBack();
 await dlg.waitFor({state:'hidden'});
 assert.deepEqual(await recs(),[[],[]]);
 await p.goto(route.href);
 await create.click(); await title.fill('Keep this title on retry');
 await p.evaluate(()=>{
   const native=IDBObjectStore.prototype.add;
   window.b03Undo=()=>{IDBObjectStore.prototype.add=native;};
   IDBObjectStore.prototype.add=function(r,...args){
     if(this.name==='files' && r.path.startsWith('/tagdata/')) throw new Error('synthetic second write failure');
     return native.call(this,r,...args);
   };
 });
 await dlg.getByRole('button',{name:'Create item',exact:true}).click();
 await dlg.getByText('No page or tag was saved. Try again.',{exact:true}).waitFor();
 assert.equal(await title.inputValue(),'Keep this title on retry');
 assert.deepEqual(await recs(),[[],[]]);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-b03-retry.png'});
 await p.evaluate(()=>window.b03Undo());
 await dlg.getByRole('button',{name:'Create item',exact:true}).click();
 await p.getByRole('textbox',{name:'Page title',exact:true}).waitFor();
 const saved=await recs();
 assert.equal(saved[0].length,1);
 assert.equal(saved[1].length,1);
 assert.equal(saved[0][0].title,'Keep this title on retry');
 assert.equal(saved[1][0].id,saved[0][0].id);
 assert.deepEqual(saved[1][0].tags,['b03-demo']);
 await p.goto(route.href);
 const inline=p.getByRole('button',{name:'+ New item',exact:true});
 await inline.click();
 const draft=p.getByPlaceholder('Item name',{exact:true});
 await draft.fill('Inline draft');
 await p.evaluate(()=>{
   const native=IDBObjectStore.prototype.add;
   window.b03Undo=()=>{IDBObjectStore.prototype.add=native;};
   IDBObjectStore.prototype.add=function(r,...args){
     if(this.name==='files' && r.path.startsWith('/tagdata/')) throw new Error('synthetic inline tag write failure');
     return native.call(this,r,...args);
   };
 });
 await draft.press('Enter');
 await p.getByText('No page or tag was saved. Press Enter to retry.',{exact:true}).waitFor();
 assert.equal(await draft.inputValue(),'Inline draft');
 assert.equal((await recs())[0].length,1);
 await p.evaluate(()=>window.b03Undo());
 await draft.press('Enter');
 await p.waitForFunction(async()=> (await window.Ultima.data.list('/nodes/')).length===2);
 const finish=await recs();
 assert.deepEqual(finish[0].map(n=>n.title).sort(),['Inline draft','Keep this title on retry']);
 assert.equal(finish[1].length,2);
 assert.deepEqual(errors,[]);
 console.log('B03: Back writes nothing; failed tag writes roll back both files, preserve modal and inline drafts, and each retry saves exactly one tagged note.');
 }
}finally{await browser.close();}
