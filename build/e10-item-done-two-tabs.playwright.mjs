/* Two live browser tabs, Item's Done control when its supporting task tag changes. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE),mode=process.env.MODE||'retype', editor=process.env.EDITOR||'item';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async()=>{
  await Ultima.tree.createFromDraft('e10-task-item',{title:'Fixture task'});
  await Ultima.data.save('/tags/e10-task-definition.json',JSON.stringify({v:1,id:'e10-task-definition',name:'متابعة Task',task:true,fields:[],views:[{id:'main',type:'list',name:'List'}]}));
  await Ultima.tags.tag('e10-task-item','e10-task-definition');
 });
 const item=new URL('#/p/e10-task-item',base).href;
 const box=editor==='item'?z.getByRole('checkbox',{name:'Done',exact:true}):z.locator('.oitem[data-id="e10-task-item"]').getByRole('checkbox',{name:'Done',exact:true});
 await z.goto(editor==='item'?item:new URL('#/h/nd',base).href);await box.waitFor();
 async function until(fn){for(let i=0;i<115;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected stored state not reached.');}
 const stored=()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/e10-task-item.json')));
 if(mode==='retype'){
  await a.goto(new URL('#/t/e10-task-definition',base).href);await a.getByRole('button',{name:'Tag settings',exact:true}).first().click();
  await a.getByRole('checkbox',{name:'Task tag'}).uncheck();
  await until(()=>a.evaluate(async()=>!(await Ultima.tags.get('e10-task-definition')).task));
 }else if(mode==='remove'){
  await a.goto(item);await a.locator('.pchiprow .chip').hover();await a.getByRole('button',{name:'Remove tag from item',exact:true}).click();
  await until(()=>a.evaluate(async()=>!(await Ultima.tags.dataOf('e10-task-item')).tags.length));
 }else if(mode==='title'){
  await a.goto(item);const field=a.getByRole('textbox',{name:'Page title',exact:true});await field.fill('مهمة Newer title');await field.press('Tab');
  await until(async()=>(await stored()).title==='مهمة Newer title');
 }
 if(editor==='toolbar'){
  await z.locator('.oitem[data-id="e10-task-item"] textarea.ltxt').focus();
  await z.getByRole('toolbar',{name:'Line actions',exact:true}).getByRole('button',{name:'Checkbox',exact:true}).click();
 }else await box.click();
 if(process.env.BASELINE==='1'||mode==='title'){
  await until(async()=>(await stored()).cb===2);
  if(mode==='title')assert.equal((await stored()).title,'مهمة Newer title');
 }else{
  const note=z.getByRole('dialog',{name:'Task status changed',exact:true});await note.waitFor();
  assert.equal((await stored()).cb??0,0);
  if(process.env.SHOTS&&mode==='retype')await z.screenshot({path:process.env.SHOTS+`/${editor}-done-stale-task.png`,animations:'disabled'});
  await note.getByRole('button',{name:'OK',exact:true}).click();await box.waitFor({state:'hidden'});
 }
 console.log(JSON.stringify({mode,editor,baseline:process.env.BASELINE==='1',passed:true}));
}finally{await b.close();}
