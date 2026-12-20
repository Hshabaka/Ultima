/* Disposable Item values, local browser quota refusal; no provider or external traffic. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
const root = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
assert.ok(root.hostname === '127.0.0.1' || root.href === 'https://hshabaka.github.io/Ultima/');
const engine = process.env.ENGINE || 'chromium';
const width=Number(process.env.WIDTH||390);
const b = await ({chromium,firefox,webkit})[engine].launch(engine === 'chromium' ? {executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'} : {});
const cases = [['inline','number',42,'42'],['tag','number',42,'42'],['inline','url','https://example.invalid/draft','https://example.invalid/draft'],['tag','url','https://example.invalid/draft','https://example.invalid/draft'],['tag','checkbox',true,'Checked'],['tag','options','opt-a','Chosen option']];
try {
 for(const [kind,type,value,expected] of cases){
  const c = await b.newContext({serviceWorkers:'block',viewport:{width,height:820}});
  try {
   await c.route('**/*',r=>new URL(r.request().url()).origin===root.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{
    localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'local-fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(r,...a){
     if(this.name==='files'&&r.path===window.quotaTarget) throw new DOMException('Synthetic quota full','QuotaExceededError');
     return put.call(this,r,...a);
    };
   });
   const p=await c.newPage();p.setDefaultTimeout(12000);await p.goto(root.href);await p.locator('#signin.on').waitFor();
   if(process.env.MANIFEST) assert.equal(await p.evaluate(async()=> (await (await fetch('files.json',{cache:'no-store'})).json()).v),process.env.MANIFEST);
   const path=kind==='inline'?'/nodes/scalar-fixture.json':'/tagdata/scalar-fixture.json';
   await p.evaluate(async ({kind,type,path})=>{
    const field={id:'field',type,name:'Sample scalar',value:type==='number'?7:type==='checkbox'?false:'',options:type==='options'?[{id:'opt-a',label:'Chosen option'}]:undefined};
    const d=Ultima.data;
    await d.save('/nodes/scalar-fixture.json',JSON.stringify({id:'scalar-fixture',v:1,title:'Existing fixture',fl:kind==='inline'?[field]:[]}));
    if(kind==='tag'){
     await d.save('/tags/scalar-fixture.json',JSON.stringify({id:'scalar-fixture',v:1,name:'Fixture tag',fields:[field]}));
     await d.save('/tagdata/scalar-fixture.json',JSON.stringify({id:'scalar-fixture',v:1,tags:['scalar-fixture'],values:{'scalar-fixture':{field:field.value}}}));
    }
    window.quotaTarget=path;
   },{kind,type,path});
   const read=()=>p.evaluate(q=>Ultima.data.read(q),path);const before=await read();
   await p.goto(new URL('#/p/scalar-fixture',root).href);
   if(type==='checkbox') await p.getByRole('checkbox',{name:'Sample scalar'}).check();
   else if(type==='options') {
    await p.getByRole('button',{name:'Sample scalar'}).click();
    await p.getByRole('dialog',{name:'Sample scalar'}).getByRole('button',{name:expected,exact:true}).click();
   }
   else {
    const input=type==='number'?p.getByRole('spinbutton'):p.getByRole('textbox',{name:'Sample scalar',exact:true});
    await input.fill(String(value));await input.press('Tab');
   }
   await p.waitForFunction(async t=>(await Ultima.store.readOutlineDrafts()).some(row=>row.text===t),expected);
   assert.equal(await read(),before);await p.reload();
   await p.getByRole('button',{name:'Review text',exact:true}).click();
   await p.getByRole('dialog',{name:'Review unsaved Item edits'}).getByRole('button',{name:expected,exact:true}).click();
   const dlg=p.getByRole('dialog',{name:'Preview unsaved Item text'});
   assert.equal(await dlg.getByRole('textbox',{name:'Unsaved Item text'}).inputValue(),expected);
   assert.equal(await dlg.getByRole('button',{name:'Restore text'}).count(),0);
   assert.equal(await read(),before);
   console.log(`${engine} ${width}px ${kind} ${type}: exact local copy survived reload, no automatic write`);
  } finally { await c.close(); }
 }
} finally { await b.close(); }
