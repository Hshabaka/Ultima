/* Tag field settings must not erase edits made after the editor rendered. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'type';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(()=>Ultima.data.save('/tags/e10-field-settings.json',JSON.stringify({v:1,id:'e10-field-settings',name:'مشروع (Project)',fields:[{id:'status',name:'الحالة (State)',type:'options',options:[{id:'first',label:'قديم (Original)',color:'#34a46c'}]},{id:'notes',name:'Notes',type:'text'}],views:[{id:'main',type:'list',name:'List'}]})));
 const href=new URL('#/t/e10-field-settings',base).href;
 await Promise.all([a,z].map(async p=>{await p.goto(href);await p.getByRole('button',{name:'Tag settings',exact:true}).first().click();}));
 const row=p=>p.locator('.fwrap').first();
 const read=()=>a.evaluate(()=>Ultima.tags.get('e10-field-settings'));
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected store state did not arrive.');}
 const colorInput=p=>p.getByRole('dialog',{name:'Color',exact:true}).getByRole('textbox',{name:'Color code',exact:true});
 if(mode.includes('color')){
  const swatch=p=>mode==='tag-color'?p.locator('.colorrow').getByRole('button',{name:'Choose color'}):row(p).getByRole('button',{name:'Choose color'});
  await swatch(z).click();await swatch(a).click();const field=colorInput(a);await field.fill('#123abc');await field.press('Enter');
  const current=async()=>{const d=await read();return mode==='tag-color'?d.color:d.fields[0].options[0].color;};
  await until(async()=>await current()==='#123abc');const pending=colorInput(z);await pending.fill('#fedcba');await pending.press('Enter');
  if(process.env.BASELINE==='1')await until(async()=>await current()==='#fedcba');
  else{await z.getByRole('dialog',{name:'Tag settings changed',exact:true}).waitFor();assert.equal(await current(),'#123abc');}
  console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
 }else{
 if(mode==='type'||mode==='independent')await row(z).getByRole('button',{name:/^Field type/}).click();
 const renamed='أحدث (Newer)';
 const changed=mode==='independent'?a.locator('.fwrap').nth(1).getByRole('textbox',{name:'Field name'}):row(a).getByRole('textbox',{name:mode==='field'?'Field name':'Option name',exact:true});
 await changed.fill(renamed);await changed.press('Tab');
 await until(async()=>{const d=await read();return mode==='independent'?d.fields[1].name===renamed:mode==='field'?d.fields[0].name===renamed:d.fields[0].options[0].label===renamed;});
 if(mode==='type'||mode==='independent')await z.getByRole('dialog',{name:'Field type',exact:true}).getByRole('button',{name:'Text',exact:true}).click();
 else await row(z).getByRole('button',{name:mode==='field'?'Delete field':'Delete option',exact:true}).click();
 if(process.env.BASELINE==='1'||mode==='independent'){
  await until(async()=>{const d=await read();return mode==='field'?d.fields.length===1:mode==='option'?d.fields[0].options.length===0:d.fields[0].type==='text';});
  if(mode==='independent')assert.equal((await read()).fields[1].name,renamed);
 }else{
  const modal=z.getByRole('dialog',{name:'Tag settings changed',exact:true});await modal.waitFor();
  const d=await read();assert.equal(d.fields.length,2);assert.equal(d.fields[0].type,'options');
  if(mode==='field')assert.equal(d.fields[0].name,renamed);else assert.equal(d.fields[0].options[0].label,renamed);
  if(process.env.SHOTS&&mode==='type')await z.screenshot({path:process.env.SHOTS+'/tag-field-schema-stale.png',animations:'disabled'});
 }
 console.log(JSON.stringify({mode,baseline:process.env.BASELINE==='1',passed:true}));
 }
}finally{await b.close();}
