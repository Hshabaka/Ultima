import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'https://hshabaka.github.io/Ultima/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
assert.equal((await(await fetch(new URL('files.json',base))).json()).v,process.env.MANIFEST || '1b300aa83c');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const cases=[{label:'Page title',old:'Saved page title',pending:'Pending title fixture',path:'/nodes/e08-item.json'},
 {label:'Inline sample',old:'Saved inline text',pending:'Pending inline fixture',path:'/nodes/e08-item.json'},
 {label:'Tagged sample',old:'Saved tagged text',pending:'Pending tagged fixture',path:'/tagdata/e08-item.json'}];
try{
 for(const cfg of cases.filter(x=>!process.env.ONLY || x.label===process.env.ONLY)){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
  try{
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{
    localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture-account',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
    const put=IDBObjectStore.prototype.put, add=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(r,...a){if(this.name==='meta'&&r?.k?.startsWith('outline.recovery.'))throw new DOMException('Synthetic recovery quota is full','QuotaExceededError');return add.call(this,r,...a);};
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

   assert.ok(!state.copies.includes(cfg.pending));
   const review=p.getByRole('button',{name:'Review text',exact:true});await review.click();
   await p.getByRole('dialog',{name:'Review unsaved Item edits'}).getByRole('button',{name:cfg.pending,exact:true}).click();
   const dialog=p.getByRole('dialog',{name:'Preview unsaved Item text'});await dialog.getByText(/No recovery copy is confirmed/).waitFor();
   assert.equal(await dialog.getByRole('textbox',{name:'Unsaved Item text'}).inputValue(),cfg.pending);
   assert.equal(await raw(),saved);assert.deepEqual(errors,[]);
   if(process.env.SHOTS&&cfg.label==='Tagged sample')await p.screenshot({path:process.env.SHOTS+'/item-review-double-quota-390.png',animations:'disabled'});
   await dialog.getByRole('button',{name:/^Close/i}).click();
   const [warn]=await Promise.all([p.waitForEvent('dialog'),p.close({runBeforeUnload:true})]);
   assert.equal(warn.type(),'beforeunload');await warn.dismiss();assert.equal(await raw(),saved);
   console.log(JSON.stringify({route:cfg.label,doubleRefusal:true,originalUnchanged:true,copyInCurrentTab:true,nativeLeaveWarning:true,durableCopyClaim:false}));
  }finally{await c.close();}
 }
}finally{await browser.close();}
