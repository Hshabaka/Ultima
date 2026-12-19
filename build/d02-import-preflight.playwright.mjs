/* D02 harmless test fixture: normal tiny Ultima ZIP, locally injected 11-byte budget. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE);assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block'});
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==base.origin||r.request().method()!=='GET')return r.abort();
  if(!u.pathname.endsWith('/js/backup.js'))return r.continue();
  const response=await r.fetch(),body=await response.text(),needle='var IMPORT_BYTES = 512 * 1024 * 1024;';
  assert.ok(body.includes(needle));
  return r.fulfill({response,body:body.replace(needle,'var IMPORT_BYTES = 11;')});
 });
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'d02-disposable',exp:Date.now()+3600000}));});
 const p=await c.newPage();p.setDefaultTimeout(8000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const bytes=await p.evaluate(()=>{
  const U=Ultima, inspect=U.zip.inspect;
  const snapshot={files:[{path:'/nodes/d02.json',content:U.format.encode({id:'d02',title:'Ordinary sample'})}],queue:[]};
  window.proof=[];
  U.zip.inspect=input=>{
   const archive=inspect(input),data=archive.data;
   archive.data=entry=>{window.proof.push(entry.name);return data(entry);};
   return archive;
  };
  return Array.from(U.backup.build('raw',snapshot).bytes);
 });
 await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();
 await p.getByRole('button',{name:'Backup',exact:true}).click();
 await p.locator('input[aria-label="Choose an Ultima export zip"]').setInputFiles({name:'d02-normal-fixture.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
 await p.getByRole('heading',{name:'Import stopped',exact:true}).waitFor();
 await p.getByText('This export is too large to import safely. Nothing was imported.',{exact:true}).waitFor();
 assert.deepEqual(await p.evaluate(()=>window.proof),['ultima-export.json']);
 assert.equal(await p.evaluate(async()=>Boolean(await Ultima.store.get('/nodes/d02.json'))),false);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/d02-import-stopped.png'});
 console.log('PASS normal tiny ZIP with a test-only small budget fails after reading only the manifest; no preview or writes; real UI reports no import.');
}finally{await b.close();}
