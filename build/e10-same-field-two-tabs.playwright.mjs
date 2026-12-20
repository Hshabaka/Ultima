/* E10 same-property edits use two live tabs and synthetic local data only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 for (const route of (process.env.TAGGED==='1'?['outline-tag','item-tag']:['outline','item'])) {
  const c=await b.newContext({serviceWorkers:'block',locale:'ar-SA',reducedMotion:'reduce',viewport:{width:390,height:820}});
  try {
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
   const a=await c.newPage(),z=await c.newPage();a.setDefaultTimeout(9000);z.setDefaultTimeout(9000);
   await a.goto(base.href);await a.locator('#signin.on').waitFor();
   const original='النسخة الأولى (v1)',first='تحرير التبويب الأول (v2)',other='تحرير التبويب الثاني (v3)';
   const outline=route.startsWith('outline'),tagged=route.endsWith('-tag');
   const tag=await a.evaluate(async ({original,tagged})=>{
    const U=Ultima;await U.tree.createFromDraft('e10-same-field',{title:'مستند Sample',fl:tagged?[]:[{id:'field',name:'ملخص A',type:'text',value:original}]});
    if(!tagged)return null;
    const d=await U.tags.create({name:'وسم Sample'});
    await U.tags.update(d.id,{fields:[{id:'field',name:'ملخص A',type:'text'}]});
    await U.tags.tag('e10-same-field',d.id);await U.tags.setValue('e10-same-field',d.id,'field',original);return d.id;
   },{original,tagged});
   const href=new URL(outline?'#/h/nd':'#/p/e10-same-field',base).href;
   await Promise.all([a.goto(href),z.goto(href)]);
   const row=p=>p.locator('.oitem[data-id="e10-same-field"]');
   const edit=p=>outline&&!tagged?row(p).locator('[data-inline-field="field"]').getByRole('textbox',{name:'Field value',exact:true}):p.getByRole('textbox',{name:'ملخص A',exact:true});
   async function openTagged(p){if(outline&&tagged&&await edit(p).count()===0) await row(p).getByRole('button',{name:'Edit ملخص A',exact:true}).click();}
   await openTagged(a);await openTagged(z);
   const save=async(p,value)=>{await openTagged(p);const input=edit(p);await input.fill(value);await input.press('Tab');return p.evaluate(()=>Ultima.outline.flushAndCheck());};
   const read=p=>p.evaluate(async tag=>tag?(await Ultima.tags.dataOf('e10-same-field')).values[tag].field:JSON.parse(await Ultima.data.read('/nodes/e10-same-field.json')).fl[0].value,tag);
   assert.equal(await edit(a).inputValue(),original);assert.equal(await edit(z).inputValue(),original);
   assert.equal(await save(a,first),true);assert.equal(await read(a),first);
   assert.equal(await edit(z).inputValue(),original);
   const accepted=await save(z,other),last=await read(a);
   console.log(JSON.stringify({route,secondSave:accepted,firstEditPreserved:last===first,secondVisibleInEditor:(await edit(z).inputValue())===other}));
   if(process.env.BASELINE==='1'&&outline) {assert.equal(accepted,true);assert.equal(last,other);}
   else {
    assert.equal(accepted,false);assert.equal(last,first);assert.equal(await edit(z).inputValue(),other);await z.locator('#savemsg').getByText(/saved field changed/i).waitFor();
    if(outline) {
     const open=()=>z.getByRole('button',{name:'Review field change',exact:true}).click();
     const dlg=z.getByRole('dialog',{name:'Review field change',exact:true});
     await open();await dlg.getByText(first,{exact:true}).waitFor();await dlg.getByText(other,{exact:true}).waitFor();
     assert.equal(await dlg.getByText(other,{exact:true}).evaluate(e=>getComputedStyle(e).direction),'rtl');
     const newest='تحرير أحدث (v4)';assert.equal(await save(a,newest),true);
     await dlg.getByRole('button',{name:'Apply my change'}).click();assert.equal(await z.evaluate(()=>Ultima.outline.flushAndCheck()),false);assert.equal(await read(a),newest);
     await open();await dlg.getByText(newest,{exact:true}).waitFor();await dlg.getByText(other,{exact:true}).waitFor();
     if(process.env.SHOTS) await z.screenshot({path:process.env.SHOTS+'/field-conflict-rtl.png'});
     await dlg.getByRole('button',{name:'Keep saved value'}).click();await z.locator('#savemsg').waitFor({state:'detached'});assert.equal(await z.evaluate(()=>Ultima.outline.flushAndCheck()),true);await openTagged(z);assert.equal(await edit(z).inputValue(),newest);
     const refreshed='قرار من النسخة الأحدث (v5)';assert.equal(await save(z,refreshed),true);assert.equal(await read(a),refreshed);
     const newPending='اختيار صريح (v6)';assert.equal(await save(a,newPending),false);
     await a.getByRole('button',{name:'Review field change',exact:true}).click();
     await a.getByRole('dialog',{name:'Review field change'}).getByRole('button',{name:'Apply my change'}).click();
     await a.locator('#savemsg').waitFor({state:'detached'});assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);assert.equal(await read(z),newPending);
     console.log('Outline: stale review rejected; Keep redraws newest value; fresh explicit replacement succeeds.');
    }
   }
  } finally {await c.close();}
 }
} finally {await b.close();}
