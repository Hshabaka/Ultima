/* Everyday ZIP import, with synthetic backup files and local pending deletes. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8981/');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try{
 const ctx=await b.newContext({serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',exp:Date.now()+3600000}));});
 const p=await ctx.newPage();p.setDefaultTimeout(8000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const bytes=Buffer.from(await p.evaluate(async()=>{
  const U=Ultima;if(U.loadBackup)await U.loadBackup(true);await U.store.clear();U.runSync=()=>Promise.resolve();
  function rec(id){return {path:'/nodes/'+id+'.json',content:JSON.stringify({v:1,id,title:'Backup '+id,parent:null,order:0,deleted:false}),v:1,revs:{od:'synthetic-old'},sv:{od:1},dirty:false,deleted:false};}
  const source=['pending','ack','late','new'].map(rec);
  for(const note of source.slice(0,3)){await U.store.put(structuredClone(note));}
  await U.data.remove('/nodes/pending.json');await U.data.remove('/nodes/ack.json');
  return Array.from(U.backup.build('raw',{files:source,queue:[]},new Date()).bytes);
 }));
 await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Backup',exact:true}).click();
 await p.locator('#sets input[type=file]').setInputFiles({name:'synthetic-previous.zip',mimeType:'application/zip',buffer:bytes});
 const preview=p.getByRole('dialog',{name:'Import export'});
 await preview.waitFor();const previewText=await preview.innerText();
 await p.evaluate(async()=>{
  const U=Ultima;
  await U.store.remove('/nodes/ack.json'); // synthetic provider's delete acknowledgment after the preview
  await U.data.remove('/nodes/late.json'); // another ordinary edit made while the preview is open
 });
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/a09-merge-preview.png'});
 await p.getByRole('button',{name:'Merge (safe)',exact:true}).click();
 const result=p.getByRole('dialog',{name:'Import done'}); await result.waitFor();const resultText=await result.innerText();
 const state=await p.evaluate(async()=>{
  const out={};for(const id of ['pending','ack','late','new']){const r=await Ultima.store.get('/nodes/'+id+'.json');out[id]=r?r.deleted?'tombstone':JSON.parse(r.content).title:null;}return out;
 });
 if(process.env.BASELINE){assert.equal(state.pending,'Backup pending');assert.equal(state.ack,'Backup ack');assert.equal(state.late,'Backup late');}
 else {assert.deepEqual(state,{pending:'tombstone',ack:null,late:'tombstone',new:'Backup new'});assert.match(previewText,/2 pending deletion/);assert.match(resultText,/3 pending deletion\(s\) skipped/);}
 console.log(JSON.stringify({previewText,resultText,state}));
}finally{await b.close();}
