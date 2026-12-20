/* Disposable browser data and ordinary simulated quota refusal; no provider traffic. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
const root=new URL(process.env.BASE||'http://127.0.0.1:8901/');assert.ok(root.hostname==='127.0.0.1'||root.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium';
const LAUNCH=engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{};
const b=await ({chromium,firefox,webkit})[engine].launch(LAUNCH);
const proof=[];
try{
for(const mode of ['tag-date','inline-date','create-modal','create-inline']) {
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:Number(process.env.WIDTH||390),height:820}});
 try {
  await c.route('**/*',r=>new URL(r.request().url()).origin===root.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'ephemeral-fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
   const put=IDBObjectStore.prototype.put,add=IDBObjectStore.prototype.add;
   window.failure={put:null,creation:false,writes:0};
   IDBObjectStore.prototype.put=function(r,...a){if(this.name==='files'&&failure.put===r?.path){failure.writes++;throw new DOMException('Simulated quota full','QuotaExceededError');}return put.call(this,r,...a);};
   IDBObjectStore.prototype.add=function(r,...a){if(this.name==='files'&&failure.creation&&r?.path?.startsWith('/tagdata/')){failure.writes++;throw new DOMException('Simulated quota full','QuotaExceededError');}return add.call(this,r,...a);};
  });
  const p=await c.newPage();p.setDefaultTimeout(10000);await p.goto(root.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(async()=>{
   const d=Ultima.data;
   await d.save('/nodes/date-fixture.json',JSON.stringify({id:'date-fixture',v:1,title:'Existing item',fl:[{id:'idate',name:'Inline date',type:'date',value:'2026-12-18T10:30'}]}));
   await d.save('/tags/date-fixture.json',JSON.stringify({id:'date-fixture',v:1,name:'Demo date tag',fields:[{id:'due',name:'Tagged date',type:'date'}]}));
   await d.save('/tagdata/date-fixture.json',JSON.stringify({id:'date-fixture',v:1,tags:['date-fixture'],values:{'date-fixture':{due:'2026-12-18T12:35','due~r':'at','due~p':'weekly'}}}));
  });
  const paths=()=>p.evaluate(async()=>[(await Ultima.store.list('/nodes/')).map(r=>[r.path,r.content]),(await Ultima.store.list('/tagdata/')).map(r=>[r.path,r.content])]);
  const previous=await paths(); let expected;
  if(mode.endsWith('-date')){
   await p.goto(new URL('#/p/date-fixture',root).href);const tagged=mode==='tag-date';
   await p.evaluate(path=>failure.put=path,tagged?'/tagdata/date-fixture.json':'/nodes/date-fixture.json');
   await p.getByRole('button',{name:tagged?'Tagged date':'Inline date',exact:true}).click();
   const date=p.getByRole('dialog',{name:'Date',exact:true});await date.getByRole('button',{name:'2026-12-21',exact:true}).click();await date.getByRole('button',{name:'Done',exact:true}).click();
   expected=tagged?'Date: 2026-12-21T12:35\nReminder: on\nRepeat: weekly':'Date: 2026-12-21T10:30\nReminder: none\nRepeat: none';
  }else{
   await p.goto(new URL('#/t/date-fixture',root).href);await p.evaluate(()=>failure.creation=true);
   expected=mode==='create-modal'?'Pending new title from modal':'Pending new title from inline';
   if(mode==='create-modal'){
    await p.getByRole('button',{name:'Create new',exact:true}).click();const modal=p.getByRole('dialog',{name:'Create item'});
    await modal.getByRole('textbox',{name:'Item name'}).fill(expected);await modal.getByRole('button',{name:'Create item',exact:true}).click();
    await modal.getByText('No page or tag was saved. Try again.',{exact:true}).waitFor();
   }else{
    await p.getByRole('button',{name:'+ New item',exact:true}).first().click();
    const t=p.getByPlaceholder('Item name',{exact:true});await t.fill(expected);await t.press('Enter');
    await p.getByText('No page or tag was saved. Press Enter to retry.',{exact:true}).waitFor();
   }
  }
  await p.waitForFunction(()=>failure.writes>0);
  await p.waitForFunction(async t=>(await Ultima.store.readOutlineDrafts()).some(x=>x.text===t),expected);
  assert.deepEqual(await paths(),previous);
  await p.reload();const show=p.getByRole('button',{name:'Review text',exact:true});await show.click();
  const choices=p.getByRole('dialog',{name:'Review unsaved Item edits'});
  await choices.getByRole('button',{name:new RegExp(expected.split('\n')[0].replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))}).click();
  const dlg=p.getByRole('dialog',{name:'Preview unsaved Item text'});
  assert.equal(await dlg.getByRole('textbox',{name:'Unsaved Item text'}).inputValue(),expected);
  assert.equal(await dlg.getByRole('button',{name:'Restore text',exact:true}).count(),0);
  assert.deepEqual(await paths(),previous);
  if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/item-review-${mode}-${engine}-${process.env.WIDTH||390}.png`,animations:'disabled'});
  proof.push({mode,stoppedAfterQuota:true,noPartialFiles:true,survivedReload:true,exactPreview:true,copyOnly:true});
 }finally{await c.close();}
}
console.log(JSON.stringify(proof));
}finally{await b.close();}
