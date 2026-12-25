/* A stale Item field picker must not save a choice removed in another live tab. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const route of ['outline','item']){
  const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
  try{
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
   const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
   await a.goto(base.href);await a.locator('#signin.on').waitFor();
   await a.evaluate(async()=>{
    const U=Ultima;
    await U.tree.createFromDraft('e10-schema-note',{title:'Synthetic note'});
    await U.data.save('/tags/e10-schema-tag.json',JSON.stringify({v:1,id:'e10-schema-tag',name:'Synthetic choices',views:[{id:'fixture-view',type:'list',name:'List',range:'agenda',groupBy:null,filters:[]}],fields:[{id:'choice',name:'Fixture choice',type:'options',options:[{id:'original',label:'Original choice',color:'#34a46c'},{id:'disappearing',label:'Choice removed later',color:'#34a46c'},{id:'replacement',label:'Replacement choice',color:'#34a46c'}]}]}));
    await U.tags.tag('e10-schema-note','e10-schema-tag');await U.tags.setValue('e10-schema-note','e10-schema-tag','choice','original');
   });
   await Promise.all([a.goto(new URL('#/t/e10-schema-tag',base).href),z.goto(new URL(route==='outline'?'#/h/nd':'#/p/e10-schema-note',base).href)]);
   if(route==='outline')await z.locator('.oitem[data-id="e10-schema-note"]').getByRole('button',{name:'Edit Fixture choice',exact:true}).click();
   await z.getByRole('button',{name:'Fixture choice: Original choice',exact:true}).click();
   const choices=z.getByRole('dialog',{name:'Fixture choice',exact:true}), pick=choices.getByRole('button',{name:'Choice removed later',exact:true});
   await pick.waitFor();await a.getByRole('button',{name:'Tag settings',exact:true}).click();
   assert.equal(await a.getByRole('textbox',{name:'Option name',exact:true}).nth(1).inputValue(),'Choice removed later');
   await a.getByRole('button',{name:'Delete option',exact:true}).nth(1).click();
   await a.waitForFunction(async()=> (await Ultima.tags.get('e10-schema-tag')).fields[0].options.length===2);
   assert.equal(await pick.isVisible(),true);await pick.click();await choices.waitFor({state:'hidden'});
   const read=p=>p.evaluate(async()=> (await Ultima.tags.dataOf('e10-schema-note')).values['e10-schema-tag'].choice);
   if(process.env.BASELINE==='1') {
    await z.waitForFunction(async()=> (await Ultima.tags.dataOf('e10-schema-note')).values['e10-schema-tag'].choice==='disappearing');
    console.log(`${route}: stale option chosen even after it was removed from the definition.`);
   } else {
    await z.getByText(/that option was removed/i).waitFor();assert.equal(await read(a),'original');
    // Item renders asynchronously: removing the save notice does not mean the old picker was replaced.
    const oldControl=route==='item'?await z.getByRole('button',{name:'Fixture choice: Original choice',exact:true}).elementHandle():null;
    await z.getByRole('button',{name:'Reopen field',exact:true}).click();
    await z.getByRole('dialog',{name:'Field changed',exact:true}).getByRole('button',{name:'Refresh field',exact:true}).click();
    await z.locator('#savemsg').waitFor({state:'detached'});
    if(oldControl){await z.waitForFunction(control=>!control.isConnected,oldControl);await oldControl.dispose();}
    if(route==='outline')await z.locator('.oitem[data-id="e10-schema-note"]').getByRole('button',{name:'Edit Fixture choice',exact:true}).click();
    await z.getByRole('button',{name:'Fixture choice: Original choice',exact:true}).click();
    assert.equal(await choices.getByRole('button',{name:'Choice removed later',exact:true}).count(),0);
    await choices.getByRole('button',{name:'Replacement choice',exact:true}).click();
    await z.waitForFunction(async()=> (await Ultima.tags.dataOf('e10-schema-note')).values['e10-schema-tag'].choice==='replacement');
    console.log(`${route}: stale option refused; original stayed intact and a fresh available choice saved.`);
   }
  }finally{await c.close();}
 }
}finally{await b.close();}
