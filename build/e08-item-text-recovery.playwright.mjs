import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
const base=new URL(process.env.BASE||'https://hshabaka.github.io/Ultima/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
assert.equal((await(await fetch(new URL('files.json',base))).json()).v,process.env.MANIFEST || '1b300aa83c');
const engine=process.env.ENGINE||'chromium';
const LAUNCH=engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{};
const browser=await ({chromium,firefox,webkit})[engine].launch(LAUNCH);
const cases=[{label:'Page title',old:'Saved page title',pending:'Pending title fixture',path:'/nodes/e08-item.json'},
 {label:'Inline sample',old:'Saved inline text',pending:'Pending inline fixture',path:'/nodes/e08-item.json'},
 {label:'Tagged sample',old:'Saved tagged text',pending:'Pending tagged fixture',path:'/tagdata/e08-item.json'}];
try{
 for(const cfg of cases.filter(x=>!process.env.ONLY || x.label===process.env.ONLY)){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:Number(process.env.WIDTH||390),height:820}});
  try{
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{
    localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture-account',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
    const put=IDBObjectStore.prototype.put;
    window.rejectPath=null; window.refused=0; IDBObjectStore.prototype.put=function(r,...a){
     if(this.name==='files'&&window.rejectPath&&r?.path===window.rejectPath){window.refused++;throw new DOMException('Synthetic user-device quota is full','QuotaExceededError');}
     return put.call(this,r,...a);
    };
   });
   const p=await c.newPage();p.setDefaultTimeout(9000);const errors=[];p.on('pageerror',x=>errors.push(x.message));await p.goto(base.href);await p.locator('#signin.on').waitFor();
   await p.evaluate(async()=>{
    const d=window.Ultima.data;
    await d.save('/nodes/e08-item.json',JSON.stringify({id:'e08-item',v:1,title:'Saved page title',order:1,fl:[{id:'inline',name:'Inline sample',type:'text',value:'Saved inline text'}]}));
    await d.save('/tags/e08-item.json',JSON.stringify({id:'e08-item',v:1,name:'Sample tag',fields:[{id:'field',name:'Tagged sample',type:'text'}]}));
    await d.save('/tagdata/e08-item.json',JSON.stringify({id:'e08-item',v:1,tags:['e08-item'],values:{'e08-item':{field:'Saved tagged text'}}}));
   });
   const nav=new URL('#/p/e08-item',base).href;await p.goto(nav);
   const field=p.getByRole('textbox',{name:cfg.label,exact:true});await field.waitFor();assert.equal(await field.inputValue(),cfg.old);
   const raw=()=>p.evaluate(path=>Ultima.data.read(path),cfg.path); const saved=await raw();
   await p.evaluate(path=>window.rejectPath=path,cfg.path);await field.fill(cfg.pending);await field.press(cfg.label==='Page title'?'Enter':'Tab');
   await p.waitForFunction(()=>window.refused>0);const flushed=await p.evaluate(()=>Ultima.outline.flushAndCheck());
   const capture=()=>p.evaluate(async()=>({copies:(await Ultima.store.readOutlineDrafts()).map(r=>r.text),message:document.querySelector('#savemsg')?.textContent||null}));
   const state=await capture();assert.equal(await raw(),saved);assert.equal(await field.inputValue(),cfg.pending);assert.equal(flushed,false);

   await p.reload();await field.waitFor();const after=await capture(), afterReloadValue=await field.inputValue();assert.equal(await raw(),saved);assert.deepEqual(errors,[]);
   const review=p.getByRole('button',{name:'Review text',exact:true});await review.waitFor();await review.click();
   const choices=p.getByRole('dialog',{name:'Review unsaved Item edits',exact:true});await choices.getByRole('button',{name:cfg.pending,exact:true}).click();
   const dialog=p.getByRole('dialog',{name:'Preview unsaved Item text',exact:true});await dialog.waitFor();
   const fieldCopy=dialog.getByRole('textbox',{name:'Unsaved Item text',exact:true});assert.equal(await fieldCopy.inputValue(),cfg.pending);assert.ok(!(await fieldCopy.isEditable()));
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/item-review-'+cfg.label.replaceAll(' ','-')+'-'+engine+'-'+(process.env.WIDTH||390)+'.png',animations:'disabled'});
   const restore=dialog.getByRole('button',{name:'Restore text',exact:true});
   if(cfg.label==='Page title') {
     await restore.click();await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/e08-item.json')).title==='Pending title fixture');
     assert.ok(!(await capture()).copies.includes(cfg.pending));
   }else{
     assert.equal(await restore.count(),0);await dialog.getByText(/Copy-only recovery/).waitFor();assert.equal(await raw(),saved);
     await dialog.getByRole('button',{name:'Discard text',exact:true}).click();await dialog.waitFor({state:'hidden'});
     assert.ok(!(await capture()).copies.includes(cfg.pending));assert.equal(await raw(),saved);
   }
   console.log(JSON.stringify({uiRecovery:cfg.label,copyExact:true,explicitTitleRestore:cfg.label==='Page title',fieldNeverApplied:cfg.label!=='Page title'}));
   console.log(JSON.stringify({route:cfg.label,fixtureRefused:true,originalPreserved:true,textPreservedInSameTab:true,message:state.message,durableBeforeReload:state.copies.includes(cfg.pending),durableAfterReload:after.copies.includes(cfg.pending),pendingInEditorAfterReload:afterReloadValue===cfg.pending}));
  }finally{await c.close();}
 }
}finally{await browser.close();}
