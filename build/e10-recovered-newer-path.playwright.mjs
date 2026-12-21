import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';
const base=new URL(process.env.BASE), engine=process.env.ENGINE||'chromium', browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try {
 const ctx=await browser.newContext({locale:'ar-SA',viewport:{width:320,height:800},serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const p=await ctx.newPage();p.setDefaultTimeout(8500);await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const path='/folder/مستندReportABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ (v2).json';
 const doc=JSON.stringify({v:2,title:'بيانات تجربة (Fixture)'});
 await p.evaluate(async ({path,doc})=>Ultima.store.put({path,content:doc,v:1,dirty:false,deleted:false}),{path,doc});
 await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();await p.getByRole('button',{name:'Delete',exact:true}).click();await p.locator('button[data-pane="recovered"]').click();
 const row=p.locator('.brow').filter({hasText:path.slice(1)});await row.waitFor();
 const pane=await p.locator('.spane:visible').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));
 const dir=await row.locator('.bt').evaluate(el=>({text:el.textContent,scroll:el.scrollWidth,client:el.clientWidth,dir:getComputedStyle(el).direction,wrap:getComputedStyle(el).overflowWrap}));
 assert.equal(dir.text,path.slice(1));
 if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/newer-format-list-${engine}.png`});
 await row.getByRole('button',{name:'View newer-format file',exact:true}).click();const title=p.getByRole('heading',{name:path.slice(1),exact:true});await title.waitFor();
 const view=await title.evaluate(el=>({text:el.textContent,scroll:el.scrollWidth,client:el.clientWidth,dir:getComputedStyle(el).direction,wrap:getComputedStyle(el).overflowWrap}));
 if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/newer-format-detail-${engine}.png`});
 const preview=await p.locator('#sets .card').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth,body:el.querySelector('.bview').textContent}));
 assert.equal(await p.evaluate(path=>Ultima.data.read(path),path),doc);assert.match(preview.body,/بيانات تجربة/);
 if(process.env.BASELINE==='1'){assert.ok(dir.scroll>dir.client+1);assert.ok(preview.scroll>preview.client+1);}else{assert.ok(dir.scroll<=dir.client+1);assert.ok(pane.scroll<=pane.client+1);assert.ok(preview.scroll<=preview.client+1);assert.ok(view.client<320);assert.equal(await row.count(),0);}
 console.log(JSON.stringify({engine,dir,pane,view,preview,untouched:true}));
}finally{await browser.close();}
