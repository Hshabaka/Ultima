/* Synthetic browser fixture for the date editor's local save lane. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 const ctx=await browser.newContext({serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.od.token', JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));});
 const p=await ctx.newPage(); p.setDefaultTimeout(3500);
 const errors=[]; p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base.href);
 await p.evaluate(()=>{
   const U=window.Ultima;
   window.b04={calls:[],view:null,close:null};
   U.datepick.isOpen=()=>false;
   U.datepick.open=(trigger,state,onChange,onClose)=>{window.b04.view=onChange;window.b04.close=onClose;};
   const editor=U.page.editor({name:'Fixture date',id:'due',type:'date'},'2026-12-18','b04-note',async v=>{
     window.b04.calls.push(v); if(window.b04.calls.length===1) throw new Error('synthetic failed first date save');
   },()=>{},null);
   editor.id='b04-direct-fixture'; document.body.appendChild(editor);
 });
 const date=p.getByRole('button',{name:'Fixture date',exact:true}); await date.click();
 await p.evaluate(()=>window.b04.view({d:'2026-12-19',t:'12:30',rem:false,rep:''}));
 await p.evaluate(()=>window.b04.close());
 if (process.env.BASELINE) {
   await p.waitForTimeout(150);
   assert.ok(errors.some(x=>x.includes('synthetic failed first date save')));
   await date.click(); await p.evaluate(()=>{window.b04.view({d:'2026-12-20',t:'12:35',rem:false,rep:''});window.b04.close();});
   await p.waitForTimeout(100);
   assert.deepEqual(await p.evaluate(()=>window.b04.calls),['2026-12-19T12:30']);
   console.log('B04 baseline: rejected first save is unhandled and prevents the later date change reaching storage.');
 } else {
   await p.getByText('Date change not saved. Try again.',{exact:true}).waitFor();
   await date.click();
   await p.evaluate(()=>{window.b04.view({d:'2026-12-20',t:'12:35',rem:false,rep:''});window.b04.close();});
   await p.waitForFunction(()=>window.b04.calls.length===2);
   assert.deepEqual(await p.evaluate(()=>window.b04.calls),['2026-12-19T12:30','2026-12-20T12:35']);
   assert.deepEqual(errors,[]);
   await p.evaluate(async()=>{
     const U=window.Ultima;
     document.getElementById('b04-direct-fixture').remove();
     await U.data.save('/nodes/b04.json',JSON.stringify({id:'b04',v:1,title:'B04 test note',parent:'',order:100}));
     await U.data.save('/tags/b04.json',JSON.stringify({id:'b04',v:1,name:'B04 test tag',fields:[{id:'due',name:'Queued date',type:'date'}]}));
     await U.data.save('/tagdata/b04.json',JSON.stringify({id:'b04',v:1,tags:['b04'],values:{b04:{due:'2026-12-18'}}}));
     const put=IDBObjectStore.prototype.put;
     window.undo=()=>{IDBObjectStore.prototype.put=put;};
     IDBObjectStore.prototype.put=function(record,...args){
       if(this.name==='files' && record.path==='/tagdata/b04.json') throw new Error('synthetic storage rejection');
       return put.call(this,record,...args);
     };
   });
   await p.goto(new URL('#/p/b04',base).href);
   const queued=p.getByRole('button',{name:'Queued date',exact:true});
   await queued.click();
   await p.evaluate(()=>{window.b04.view({d:'2026-12-19',t:'12:30',rem:false,rep:''});window.b04.close();});
   const retry=p.locator('#savemsg').getByRole('button',{name:'Retry'});
   await retry.waitFor();
   await p.getByText('Date change not saved. Try again.',{exact:true}).waitFor();
   const read=()=>p.evaluate(async()=>JSON.parse(await window.Ultima.data.read('/tagdata/b04.json')).values.b04);
   assert.deepEqual(await read(),{due:'2026-12-18'});
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-b04-visible-failed-save.png'});
   await p.evaluate(()=>window.undo());
   await queued.click();
   await p.evaluate(()=>{window.b04.view({d:'2026-12-20',t:'12:35',rem:true,rep:'weekly'});window.b04.close();});
   await retry.waitFor({state:'hidden'});
   await p.waitForFunction(async()=>JSON.parse(await window.Ultima.data.read('/tagdata/b04.json')).values.b04.due==='2026-12-20T12:35');
   assert.deepEqual(await read(),{due:'2026-12-20T12:35','due~r':'at','due~p':'weekly'});
   await p.reload();
   await p.getByRole('button',{name:'Queued date',exact:true}).waitFor();
   assert.deepEqual(await read(),{due:'2026-12-20T12:35','due~r':'at','due~p':'weekly'});
   assert.deepEqual(errors,[]);
   // After reload, use the real (unmocked) date picker and its actual Done control.
   await p.getByRole('button',{name:'Queued date',exact:true}).click();
   const panel=p.getByRole('dialog',{name:'Date',exact:true});
   await panel.getByRole('button',{name:'2026-12-21',exact:true}).click();
   await panel.getByRole('button',{name:'Done',exact:true}).click();
   await p.waitForFunction(async()=>JSON.parse(await window.Ultima.data.read('/tagdata/b04.json')).values.b04.due==='2026-12-21T12:35');
   assert.deepEqual(await read(),{due:'2026-12-21T12:35','due~r':'at','due~p':'weekly'});
   assert.deepEqual(errors,[]);
   console.log('B04: first refusal is visible; IndexedDB remains unchanged on failure; next edit saves date/reminder/repeat, survives reload, and still saves through the real picker.');
 }
}finally{await browser.close();}
