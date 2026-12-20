/* Simulated IndexedDB quota for a user-selected synthetic local attachment. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const root=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(root.hostname==='127.0.0.1'||root.href==='https://hshabaka.github.io/Ultima/');
const baseline=process.env.BASELINE==='1';
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===root.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'local-fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
  for (const method of ['put','add']) {
   const original=IDBObjectStore.prototype[method];
   IDBObjectStore.prototype[method]=function(row,...rest){
    if(this.name==='files'&&((window.refuse==='link'&&row.path==='/tagdata/file-fixture.json')||(window.refuse==='media'&&row.path?.startsWith('/media/')))) {
     window.refusals=(window.refusals||0)+1;throw new DOMException('Synthetic quota full','QuotaExceededError');
    }
    return original.call(this,row,...rest);
   };
  }
 });
 const p=await c.newPage();p.setDefaultTimeout(13000);await p.goto(root.href);await p.locator('#signin.on').waitFor();
 const read=()=>p.evaluate(async()=>({field:JSON.parse(await Ultima.data.read('/tagdata/file-fixture.json')).values['file-fixture'].sample,media:(await Ultima.data.list('/media/')).map(r=>JSON.parse(r.content))}));
 await p.evaluate(async()=>{
  const d=Ultima.data, id='file-fixture';
  await d.save('/nodes/'+id+'.json',JSON.stringify({id,v:1,title:'Existing page'}));
  await d.save('/tags/'+id+'.json',JSON.stringify({id,v:1,name:'Fixture tag',fields:[{id:'sample',name:'Sample file',type:'file'}]}));
  await d.save('/media/original-file.json',JSON.stringify({v:1,id:'original-file',name:'original-fixture.txt',mime:'text/plain',data:'data:text/plain;base64,b2xk'}));
  await d.save('/tagdata/'+id+'.json',JSON.stringify({id,v:1,tags:[id],values:{[id]:{sample:'original-file'}}}));
 });
 await p.goto(new URL('#/p/file-fixture',root).href);
 const input=p.locator('input[type=file][aria-label="Sample file"]');
 const pick=()=>input.setInputFiles({name:'replacement-fixture.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic attachment bytes')});
 for(const phase of baseline?['link']:['link','media']) {
  await p.evaluate(phase=>{window.refuse=phase;window.refusals=0;},phase);
  await pick(); await p.waitForFunction(()=>window.refusals>0);
  if(baseline) await p.locator('#savemsg').getByRole('button',{name:'Retry',exact:true}).waitFor();
  else {
   const warn=p.getByRole('dialog',{name:'Attachment',exact:true});
   await warn.getByText(/Not enough browser storage.*original file.*choose it again/i).waitFor();
   if(process.env.SHOTS&&phase==='media') await p.screenshot({path:process.env.SHOTS+'/attachment-quota-retry.png'});
   await warn.getByRole('button',{name:'OK',exact:true}).click();
  }
  let records=await read(); assert.equal(records.field,'original-file');assert.equal(records.media.length,baseline?2:1);
  await p.reload(); records=await read();assert.equal(records.field,'original-file');assert.equal(records.media.length,baseline?2:1);
  console.log(`${phase}: saved attachment unchanged; orphan count ${records.media.length-1} after reload`);
 }
 if(!baseline){
  const other=await c.newPage();await other.goto(root.href);await other.locator('#signin.on').waitFor();
  await other.evaluate(()=>Ultima.tags.setValue('file-fixture','file-fixture','sample',null));
  await pick();
  const stale=p.getByRole('dialog',{name:'Attachment',exact:true});
  await stale.getByText(/saved attachment changed/i).waitFor();
  await stale.getByRole('button',{name:'OK',exact:true}).click();
  const changed=await read();assert.equal(changed.field,null);assert.equal(changed.media.length,1);
  await other.evaluate(()=>Ultima.tags.setValue('file-fixture','file-fixture','sample','original-file'));
  await other.close();await p.reload();
  console.log('Concurrent field change: rejected stale replacement without writing a media record.');
  await pick();await p.getByRole('link',{name:'replacement-fixture.txt',exact:true}).waitFor();
  const records=await read();assert.notEqual(records.field,'original-file');assert.equal(records.media.length,2);assert.equal(records.media.find(m=>m.id===records.field).data,'data:text/plain;base64,'+Buffer.from('synthetic attachment bytes').toString('base64'));
  console.log('Reselection after storage recovered: exact bytes and Item link committed together.');
 }
} finally {await b.close();}
