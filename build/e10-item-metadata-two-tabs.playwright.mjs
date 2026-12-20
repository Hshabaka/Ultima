/* A stale Item metadata Remove must not clear another tab's new file or link. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), kind=process.env.KIND||'file', mode=process.env.MODE||'stale';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const title='مرفق (Attachment)', first='ملف (First).txt', second='ملف (Second).txt';
 await a.evaluate(async ({kind,title,first})=>{
  await Ultima.tree.createFromDraft('e10-metadata-note',{title:'Note'});
  await Ultima.tree.createFromDraft('e10-old-target',{title:'مرجع أول'});
  await Ultima.tree.createFromDraft('e10-new-target',{title:'مرجع جديد'});
  await Ultima.data.save('/tags/e10-metadata-tag.json',JSON.stringify({v:1,id:'e10-metadata-tag',name:'ملفات Files',fields:[{id:'accessory',name:title,type:kind}],views:[{id:'main',type:'list',name:'List'}]}));
  if(kind==='file')await Ultima.data.save('/media/e10-old-file.json',JSON.stringify({v:1,id:'e10-old-file',name:first,mime:'text/plain',data:'data:text/plain;base64,YQ=='}));
  const value=kind==='file'?'e10-old-file':kind==='node'?'e10-old-target':{provider:kind,id:'synthetic-old',name:first,rev:'old',size:4};
  await Ultima.tags.tag('e10-metadata-note','e10-metadata-tag');await Ultima.tags.setValue('e10-metadata-note','e10-metadata-tag','accessory',value);
 },{kind,title,first});
 const item=new URL('#/p/e10-metadata-note',base).href;await Promise.all([a.goto(item),z.goto(item)]);
 const remove=p=>p.getByRole('button',{name:kind==='file'?'Remove file from '+title:kind==='node'?'Remove reference from '+title:'Remove '+first+' from '+title,exact:true});
 const read=()=>a.evaluate(async()=> (await Ultima.tags.dataOf('e10-metadata-note')).values['e10-metadata-tag'].accessory);
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected stored state not reached.');}
 await remove(a).waitFor();await remove(z).waitFor();const previous=await read();
 if(mode==='stale'){
  if(kind==='file'){
   const [chooser]=await Promise.all([a.waitForEvent('filechooser'),a.getByRole('button',{name:'Replace file in '+title}).click()]);
   await chooser.setFiles({name:second,mimeType:'text/plain',buffer:Buffer.from('New file fixture')});
  }else if(kind==='node'){
   await remove(a).click();await a.getByRole('button',{name:'Choose page',exact:true}).click();
   await a.locator('.pkrow').filter({hasText:'مرجع جديد'}).click();
  }else{
   await a.evaluate(({kind,second})=>{Ultima.cloudUI.choose=async()=>({provider:kind,id:'synthetic-new',name:second,rev:'new',size:9});},{kind,second});
   await a.getByRole('button',{name:'Replace file in '+title}).click();
  }
  await until(async()=>{const v=await read();return v!=null&&JSON.stringify(v)!==JSON.stringify(previous);});
 }
 const current=await read();await remove(z).click();
 if(process.env.BASELINE==='1'||mode==='fresh')await until(async()=>await read()==null);
 else{
  const dialog=z.getByRole('dialog',{name:'Field changed',exact:true});await dialog.waitFor();
  assert.deepEqual(await read(),current);
  if(process.env.SHOTS&&kind==='file')await z.screenshot({path:process.env.SHOTS+'/item-file-remove-stale.png',animations:'disabled'});
  await dialog.getByRole('button',{name:'OK',exact:true}).click();
  const label=z.getByText(kind==='node'?'مرجع جديد':second,{exact:true});await label.waitFor();
  assert.equal(await label.evaluate(e=>getComputedStyle(e).direction),'rtl');
 }
 console.log(JSON.stringify({kind,mode,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await browser.close();}
