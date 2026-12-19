import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8992/');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try{
 for(const mode of (process.env.B30_MODE?[process.env.B30_MODE]:['oversize','normal'])){
 const c=await browser.newContext({serviceWorkers:'block'});
 c.setDefaultTimeout(9000);
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
 });
 const p=await c.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async mode=>{
  const U=Ultima;U.runSync=()=>Promise.resolve();await U.store.clear();
  function record(id,parent,title){const path='/nodes/'+id+'.json';return {key:path,path,content:JSON.stringify({v:1,id,parent,title,order:0,deleted:false}),v:1,revs:{},sv:{},deleted:false,dirty:false};}
  const db=await new Promise((res,rej)=>{const r=indexedDB.open('ultima');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
  await new Promise((res,rej)=>{
   const tx=db.transaction('files','readwrite'),files=tx.objectStore('files');tx.oncomplete=res;tx.onabort=()=>rej(tx.error);
   files.put(record('b30-large',null,'Large test page'));files.put(record('b30-small',null,'Small test page'));
   files.put(record('b30-small-child','b30-small','Child test page'));
   const size=mode==='oversize'?10000:0;
   for(let i=0;i<size;i++)files.put(record('large-'+i,i<20?'b30-large':i<400?'large-'+(i%20):'large-'+(20+i%380),'Synthetic page '+i));
  });db.close();
 },mode);
 const page=async id=>{await p.goto(new URL('#/p/'+id,base).href);await p.reload();await p.getByRole('button',{name:'Delete page',exact:true}).waitFor();};
 const open=()=>p.getByRole('button',{name:'Delete page',exact:true}).click({noWaitAfter:true});
 const warn=p.getByRole('dialog',{name:'Delete page'});
 const verifyNotice=async()=>{
   await warn.getByText('This group contains more than 10,000 pages.',{exact:false}).waitFor();
   assert.equal(await warn.getByRole('button',{name:'Delete',exact:true}).count(),0);
 };
 const active=()=>p.evaluate(async()=>{
  const U=Ultima;return {count:await U.tree.count('b30-large'),versions:(await U.store.list('/nodes/large-')).every(r=>r.v===1&&!JSON.parse(r.content).deleted)};
 });
 if(mode==='oversize'){
  await page('b30-large');await open();await verifyNotice();
  assert.deepEqual(await active(),{count:10001,versions:true});
  if(process.env.B30_SHOTS)await p.screenshot({path:process.env.B30_SHOTS+'/b30-limit-warning.png'});
  console.log('B30 browser: 10,001 refused with zero writes before review.');
 }else{
  await page('b30-small');await open();await warn.getByRole('button',{name:'Delete',exact:true}).click({noWaitAfter:true});
  await p.waitForFunction(()=>!location.hash.includes('b30-small'),null,{timeout:6000});
  const deleted=await p.evaluate(async()=>{const U=Ultima,t=await U.tree.load();return ['b30-small','b30-small-child'].map(id=>t.get(id)?.deleted);});
  assert.deepEqual(deleted,[true,true]);console.log('B30 browser: ordinary two-page removal still succeeds.');
 }
 await c.close();
 }
}finally{await browser.close();}
