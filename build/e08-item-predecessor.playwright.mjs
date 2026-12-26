/* Exact predecessor and candidate on a single disposable loopback origin. No provider traffic. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname,join} from 'node:path';
import { chromium } from 'playwright';
const [oldArt,newArt]=[process.env.OLD_ARTIFACT,process.env.ARTIFACT];
const manifest=async p=>JSON.parse(await readFile(join(p,'files.json'),'utf8'));
const oldManifest=await manifest(oldArt), nextManifest=await manifest(newArt);
assert.equal(oldManifest.v,'1b300aa83c');assert.notEqual(oldManifest.v,nextManifest.v);
const root=new URL(process.env.BASE||'http://127.0.0.1:8987/');assert.equal(root.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block'});
 const old=await c.newPage(), current=await c.newPage();
 const accessible=m=>new Set(['index.html','files.json',...m.files]);
 const oldAccess=accessible(oldManifest),nextAccess=accessible(nextManifest);
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==root.origin||r.request().method()!=='GET'||!u.pathname.startsWith(root.pathname))return r.abort();
  const previous=r.request().frame().page()===old;
  const file=u.pathname.slice(root.pathname.length)||'index.html';if(!(previous?oldAccess:nextAccess).has(file))return r.fulfill({status:404});
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json'};
  return r.fulfill({body:await readFile(join(previous?oldArt:newArt,file)),contentType:mime[extname(file)]||'application/octet-stream'});
 });
 await c.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  if(!localStorage.getItem('ultima.od.token')) localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture-a',email:'a@fixture.invalid'},exp:Date.now()+3600000}));
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(row,...rest){
    if(window.rejectDemoField&&this.name==='files'&&row.path==='/nodes/item-compat.json')throw new DOMException('Synthetic quota full','QuotaExceededError');
    return put.call(this,row,...rest);
  };
 });
 old.setDefaultTimeout(12000);current.setDefaultTimeout(12000);
 await old.goto(root.href);await old.locator('#signin.on').waitFor();
 await old.evaluate(()=>Ultima.data.save('/nodes/item-compat.json',JSON.stringify({id:'item-compat',v:1,title:'Unchanged actual page title',fl:[{id:'demo',name:'Legacy test field',type:'text',value:'Unchanged saved field'}]})));
 const u=new URL('#/p/item-compat',root).href;await old.goto(u);await current.goto(u);
 const field=current.getByRole('textbox',{name:'Legacy test field'});await field.waitFor();
 const pending='Private copy from new Item field';
 await current.evaluate(()=>window.rejectDemoField=true);await field.fill(pending);await field.press('Tab');
 const check=()=>current.evaluate(async()=> (await Ultima.store.readOutlineDrafts()).map(r=>r.text));
 await current.waitForFunction(async()=> (await Ultima.store.readOutlineDrafts()).length===1);
 assert.deepEqual(await check(),[pending]);
 const show=(p,title)=>p.getByRole('dialog',{name:title,exact:true});
 await old.getByRole('button',{name:'Review text',exact:true}).click();
 await show(old,'Review unsaved Outline text').getByRole('button',{name:pending,exact:true}).click();
 const oldPreview=show(old,'Preview unsaved Outline text');await oldPreview.waitFor();
 assert.equal(await oldPreview.getByRole('button',{name:/restore text|retry saving/i}).count(),0);
 assert.equal(await oldPreview.getByRole('textbox').inputValue(),pending);
 await oldPreview.getByRole('button',{name:/^close/i}).click();
 const original=await current.evaluate(()=>Ultima.data.read('/nodes/item-compat.json'));
 await current.getByRole('button',{name:'Review text',exact:true}).click();
 await show(current,'Review unsaved Item edits').getByRole('button',{name:pending,exact:true}).click();
 const newPreview=show(current,'Preview unsaved Item text'); await newPreview.waitFor();
 assert.equal(JSON.parse(original).title,'Unchanged actual page title');
 assert.equal(JSON.parse(original).fl[0].value,'Unchanged saved field');
 await old.locator('#signin').click();await old.getByRole('button',{name:'Settings',exact:true}).click();
 await old.getByRole('button',{name:'Log out',exact:true}).click();
 await show(old,'Log out').getByText(/Unsaved Outline recovery copies will also be removed/).waitFor();
 await old.getByRole('button',{name:'Log out anyway',exact:true}).click();
 await current.waitForFunction(async()=>!Ultima.session.signedIn()&&(await Ultima.store.readOutlineDrafts()).length===0);
 await newPreview.waitFor({state:'hidden'});
 assert.equal(await current.getByText(pending,{exact:true}).count(),0);
 assert.deepEqual(await check(),[]);
 console.log(JSON.stringify({old:oldManifest.v,new:nextManifest.v,oldCanReadLocalCopy:true,oldCannotRestoreFieldAsTitle:true,bothSavedContentsUntouched:true,oldLogoutWarnedThenCleared:true,upgradedPreviewClosed:true}));
}finally{await b.close();}
