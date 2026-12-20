/* Same name edited in two real browser tabs, disposable local fixture only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const kind of ['home','tag','field','option']){
  const c=await b.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
  try{
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
   await c.addInitScript(()=>{window.fixtureName=async kind=>{if(kind==='home')return JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs[0].name;const d=await Ultima.tags.get('fixture-renaming');return kind==='field'?d.fields[0].name:kind==='option'?d.fields[0].options[0].label:d.name;};});
   const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
   await a.goto(base.href);await a.locator('#signin.on').waitFor();
   const original='اسم أول (v1)',first='اسم محفوظ (v2)',pending='اسم معلّق (v3)',newest='اسم أحدث (v4)';
   await a.evaluate(async t=>{
    await Ultima.data.save('/home-tabs.json',JSON.stringify({v:1,tabs:[{id:'fixture-home',name:t,icon:'list',tint:'gray',order:0}]}));
    await Ultima.data.save('/tags/fixture-renaming.json',JSON.stringify({v:1,id:'fixture-renaming',name:t,color:'#34a46c',fields:[{id:'rename-field',name:t,type:'options',options:[{id:'rename-option',label:t,color:'#34a46c'}]}],views:[{id:'v',type:'list',name:'List',range:'agenda',groupBy:null,filters:[]}]}));
   },original);
   const path=kind==='home'?'#/h/fixture-home':'#/t/fixture-renaming';
   const go=async p=>{await p.goto(new URL(path,base).href);if(kind==='home'){
    await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('button[data-tab="view"]').click();
   }else await p.getByRole('button',{name:'Tag settings',exact:true}).click();};
   await go(a);await go(z);
   const names={home:['Tab name','input.sttabin'],tag:['Tag name','input.nameinput'],field:['Field name','input.fname'],option:['Option name','input.oname']};
   const [label,selector]=names[kind];
   const input=p=>p.getByRole('textbox',{name:label,exact:true});
   const read=p=>p.evaluate(kind=>window.fixtureName(kind),kind);
   const written=(p,value)=>p.waitForFunction(async ({kind,value})=>await window.fixtureName(kind)===value,{kind,value});
   const displayed=(p,value)=>p.waitForFunction(({selector,value})=>{const el=document.querySelector(selector);return el?.value===value&&!el.disabled;},{selector,value});
   const fill=async(p,text)=>{await input(p).fill(text);await input(p).press('Tab');};
   assert.equal(await input(a).inputValue(),original);assert.equal(await input(z).inputValue(),original);
   await fill(a,first);await written(a,first);
   assert.equal(await input(z).inputValue(),original);
   await fill(z,pending);
   if(process.env.BASELINE==='1') {
    await written(z,pending);
    console.log(`${kind}: stale rename silently replaced saved rename`);
   } else {
    const dialog=z.getByRole('dialog',{name:'Review field change',exact:true});await dialog.waitFor();assert.equal(await read(a),first);
    await dialog.getByText(first,{exact:true}).waitFor();await dialog.getByText(pending,{exact:true}).waitFor();
    await displayed(a,first);
    await fill(a,newest);
    await written(a,newest);
    await dialog.getByRole('button',{name:'Apply my change',exact:true}).click();
    await dialog.getByText(newest,{exact:true}).waitFor();assert.equal(await read(a),newest);
    await dialog.getByRole('button',{name:'Keep saved value',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    await displayed(z,newest);
    assert.equal(await read(a),newest);assert.equal(await input(z).inputValue(),newest);
    console.log(`${kind}: stale review was refused; Keep showed the newer value without overwriting it.`);
   }
  }finally{await c.close();}
 }
}finally{await b.close();}
