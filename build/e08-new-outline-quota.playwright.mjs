import assert from 'node:assert/strict';
import {chromium, firefox, webkit} from 'playwright';
const base=new URL(process.env.BASE);
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium';
const LAUNCH=engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{};
const b=await ({chromium,firefox,webkit})[engine].launch(LAUNCH);
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:Number(process.env.WIDTH||390),height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 const text='Rejected new Outline line';
 await c.addInitScript(text=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
  const add=IDBObjectStore.prototype.add, put=IDBObjectStore.prototype.put;
  function wrap(write){return function(row,...args){if(this.name==='files'&&row?.path?.startsWith('/nodes/')&&JSON.parse(row.content).title===text){window.refusals=(window.refusals||0)+1;throw new DOMException('Simulated device quota','QuotaExceededError');}return write.call(this,row,...args);};}
  IDBObjectStore.prototype.add=wrap(add);IDBObjectStore.prototype.put=wrap(put);
 },text);
 const p=await c.newPage();p.setDefaultTimeout(11000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(()=>Ultima.data.save('/nodes/newline-root.json',JSON.stringify({id:'newline-root',v:1,title:'Existing root'})));
 await p.goto(new URL('#/p/newline-root',base).href);
 const add=p.getByRole('textbox',{name:'Add a line at the end of this page'});await add.fill(text);await add.press('Enter');
 await p.waitForFunction(()=>window.refusals>0);
 await p.waitForFunction(async t=>(await Ultima.store.readOutlineDrafts()).some(d=>d.text===t),text);
 const paths=()=>p.evaluate(async()=> (await Ultima.store.list('/nodes/')).map(r=>r.path));
 assert.deepEqual(await paths(),['/nodes/newline-root.json']);
 await p.reload();await p.getByRole('button',{name:'Review text',exact:true}).click();
 await p.getByRole('dialog',{name:'Review unsaved Outline text'}).getByRole('button',{name:text,exact:true}).click();
 const preview=p.getByRole('dialog',{name:'Preview unsaved Outline text'});
 assert.equal(await preview.getByRole('textbox',{name:'Unsaved Outline text'}).inputValue(),text);
 assert.equal(await preview.getByRole('button',{name:'Restore text'}).count(),0);assert.deepEqual(await paths(),['/nodes/newline-root.json']);
 console.log('Refused first Outline write: no partial page; exact text available in the copy-only review after reload.');
}finally{await b.close();}
