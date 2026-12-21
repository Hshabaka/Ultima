import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE),engine=process.env.ENGINE||'chromium',mode=process.env.MODE||'swap',browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const ctx=await browser.newContext({locale:'ar-SA',viewport:{width:390,height:800},serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await ctx.newPage(),b=await ctx.newPage();for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const f={id:'e10-kept-no-loss',path:'/nodes/e10-kept-no-loss.json',old:'نسخة محفوظة (Kept)',current:'صفحة أصلية (Current)',edit:'أحدث تعديل (Second tab)'};
 await a.evaluate(async f=>{const U=Ultima;await U.tree.createFromDraft(f.id,{title:f.current});const n=JSON.parse(await U.data.read(f.path));await U.store.setMeta('backups',[{id:'synthetic-kept',path:f.path,content:JSON.stringify({...n,title:f.old}),kept:'theirs',storeName:'Fixture',deleted:false,ts:Date.now()}]);},f);
 await b.goto(new URL('#/p/'+f.id,base).href);const edit=b.getByRole('textbox',{name:'Page title',exact:true});await edit.waitFor();
 await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.getByRole('button',{name:'Delete',exact:true}).click();await a.locator('button[data-pane="recovered"]').click();
 const restore=a.getByRole('button',{name:'Restore kept copy',exact:true});await restore.waitFor();
 const state=()=>a.evaluate(async f=>{const n=await Ultima.data.read(f.path);return {live:n&&JSON.parse(n).title,copies:(await Ultima.sync.backups()).filter(x=>x.path===f.path).map(x=>JSON.parse(x.content).title)};},f);
 if(mode==='deletion'){
  await a.evaluate(async f=>{const U=Ultima;await U.store.setMeta('backups',[{id:'synthetic-kept',path:f.path,content:null,kept:'theirs',storeName:'Fixture',deleted:true,ts:Date.now()}]);},f);
  await a.reload();await a.locator('#signin.on').waitFor();await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.getByRole('button',{name:'Delete',exact:true}).click();await a.locator('button[data-pane="recovered"]').click();
  await restore.click();await a.waitForFunction(async f=>await Ultima.data.read(f.path)===null,f);
  assert.deepEqual(await state(),{live:null,copies:[f.current]});
  const latest=await a.evaluate(async f=>(await Ultima.sync.backups()).find(x=>x.path===f.path),f);
  assert.equal(await a.evaluate(b=>Ultima.sync.restoreBackup(b),latest),true);
  assert.equal((await state()).live,f.current);
  console.log(JSON.stringify({engine,keptDeletionReversible:true,fixtureOnly:true}));
 }else if(mode==='newer-format'){
  await b.evaluate(async f=>{await Ultima.store.mutateFile(f.path,r=>{r.content=JSON.stringify({...JSON.parse(r.content),v:2});r.v++;return r;});},f);
  await restore.click();await a.getByRole('dialog',{name:'Kept copy not restored',exact:true}).waitFor();
  const version=await a.evaluate(async f=>JSON.parse(await Ultima.data.read(f.path)).v,f);assert.equal(version,2);
  assert.deepEqual(await state(),{live:f.current,copies:[f.old]});
  console.log(JSON.stringify({engine,newerFormatUntouched:true,fixtureOnly:true}));
 }else if(mode==='quota'||mode==='abort-file'){
  await a.evaluate(({mode,f})=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(rec,...rest){
   if(mode==='quota'&&this.name==='meta'&&rec.k==='backups')throw new DOMException('Fixture quota full','QuotaExceededError');
   if(mode==='abort-file'&&this.name==='files'&&rec.path===f.path)throw new Error('Fixture record write failed');
   return put.call(this,rec,...rest);
  };},{mode,f});
  await restore.click();const modal=a.getByRole('dialog',{name:'Kept copy not restored',exact:true});
  await modal.getByText(mode==='quota'?/Neither version was changed/:/could not be restored/).waitFor();
  assert.deepEqual(await state(),{live:f.current,copies:[f.old]});
  if(process.env.SHOTS)await a.screenshot({path:`${process.env.SHOTS}/kept-restore-${mode}-${engine}.png`});
  console.log(JSON.stringify({engine,mode,failedWritePreservedBoth:true,fixtureOnly:true}));
 }else{
  await a.evaluate(f=>{const U=Ultima,save=U.data.save,atomic=U.store.editBackups;window.writeReached=false;window.releaseWrite=null;
   async function barrier(){window.writeReached=true;await new Promise(resolve=>window.releaseWrite=resolve);}
   if(atomic)U.store.editBackups=async(path,fn)=>{if(path===f.path&&!window.writeReached)await barrier();return atomic(path,fn);};
   else U.data.save=async(path,text)=>{if(path===f.path&&JSON.parse(text).title===f.old)await barrier();return save(path,text);};
  },f);
  await restore.click();await a.waitForFunction(()=>window.writeReached);
  await edit.fill(f.edit);await edit.press('Tab');await b.waitForFunction(async f=>JSON.parse(await Ultima.data.read(f.path)).title===f.edit,f);
  await a.evaluate(()=>window.releaseWrite());await a.waitForFunction(async f=>JSON.parse(await Ultima.data.read(f.path)).title===f.old,f);
  await a.waitForFunction(async f=>(await Ultima.sync.backups()).some(x=>x.path===f.path&&x.id!=='synthetic-kept'),f);
  assert.deepEqual(await state(),{live:f.old,copies:[process.env.BASELINE==='1'?f.current:f.edit]});
  if(process.env.BASELINE!=='1'){
   assert.equal(await a.evaluate(entry=>Ultima.sync.restoreBackup(entry),{id:'synthetic-kept',path:f.path}),false);
   const newest=await a.evaluate(async f=>(await Ultima.sync.backups()).find(x=>x.path===f.path),f);
   assert.equal(await a.evaluate(entry=>Ultima.sync.restoreBackup(entry),newest),true);
   assert.deepEqual(await state(),{live:f.edit,copies:[f.old]});
  }
  console.log(JSON.stringify({engine,secondTabSaved:true,secondTabEditRetained:process.env.BASELINE!=='1',fixtureOnly:true}));
 }

}finally{await browser.close();}
