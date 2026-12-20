/* Disposable whole browser context. Public static bytes only. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE),b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 const ctx=await b.newContext({serviceWorkers:'block',reducedMotion:'reduce',locale:'ar-SA',viewport:{width:390,height:820}});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3_600_000}));});
 const errors=[],go=(p,s)=>p.goto(new URL(s,base).href), a=await ctx.newPage(),c=await ctx.newPage();
 for(const p of [a,c]){p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));}
 await go(a,'');await a.locator('#signin.on').waitFor();
 const defs=await a.evaluate(async()=>{
  const U=Ultima,n='matrix-note';
  await U.tree.createFromDraft(n,{title:'مسودة المشروع v2',fl:[{id:'status',name:'الحالة',type:'text',value:'في الانتظار'},{id:'who',name:'المسؤول',type:'text',value:'غير محدد'}]});
  const d=await U.tags.create({name:'حالة الفريق'}), q=await U.tags.create({name:'مرحلة التسليم'});
  await U.tags.update(d.id,{fields:[{id:'memo',name:'ملاحظة A',type:'text'},{id:'memo2',name:'ملاحظة B',type:'text'}]});
  for(const id of [d.id,q.id])await U.tags.tag(n,id);
  await U.tags.setValues(n,d.id,{memo:'مسودة A',memo2:'مسودة B'});
  return [d.id,q.id];
 });
 await Promise.all([go(a,'#/h/nd'),go(c,'#/h/nd')]);
 const row=p=>p.locator('.oitem[data-id="matrix-note"]');
 const field=(p,id)=>row(p).locator('[data-inline-field="'+id+'"]').getByRole('textbox',{name:'Field value'});
 const readInline=p=>p.evaluate(async()=>Object.fromEntries(JSON.parse(await Ultima.data.read('/nodes/matrix-note.json')).fl.map(x=>[x.id,x.value])));
 const A=field(a,'status'),C=field(c,'who');
 assert.equal(await A.inputValue(),'في الانتظار');assert.equal(await C.inputValue(),'غير محدد');
 await A.fill('جاهز v3');await A.press('Tab');
 assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const first=await readInline(a);assert.deepEqual(first,{status:'جاهز v3',who:'غير محدد'});
 assert.equal(await field(c,'status').inputValue(),'في الانتظار','the second tab still holds an old copy');
 await C.fill('الفريق B');await C.press('Tab');
 assert.equal(await c.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const second=await readInline(a);console.log(JSON.stringify({first,second}));
 if(process.env.EXPECT_OLD){assert.deepEqual(second,{status:'في الانتظار',who:'الفريق B'});process.exitCode=0;}
 else assert.deepEqual(second,{status:'جاهز v3',who:'الفريق B'});
 if(!process.env.EXPECT_OLD) {
 const edit=async(p,name)=>{await row(p).getByRole('button',{name:'Edit '+name,exact:true}).click();const input=row(p).locator('.ofrow[data-tag-id="'+defs[0]+'"]').getByRole('textbox',{name,exact:true});await input.waitFor();return input;};
 const x=await edit(a,'ملاحظة A'), y=await edit(c,'ملاحظة B');
 assert.equal(await x.inputValue(),'مسودة A');assert.equal(await y.inputValue(),'مسودة B');
 const dir=await x.evaluate(e=>({dir:e.getAttribute('dir'),computed:getComputedStyle(e).direction}));
 await x.fill('القيمة الجديدة v1');await y.fill('نص مستقل v2');await Promise.all([x.press('Tab'),y.press('Tab')]);
 await a.waitForFunction(async d=>{const v=(await Ultima.tags.dataOf('matrix-note')).values[d];return v.memo==='القيمة الجديدة v1'&&v.memo2==='نص مستقل v2';},defs[0]);
 const captured=await c.evaluate(async d=>{const data=await Ultima.tags.dataOf('matrix-note');return [data.values[d],data.tags.length];},defs[0]);
 assert.deepEqual(captured,[{memo:'القيمة الجديدة v1',memo2:'نص مستقل v2'},2]);
 await a.reload();await row(a).getByText('القيمة الجديدة v1',{exact:true}).waitFor();
 assert.deepEqual(await readInline(a),{status:'جاهز v3',who:'الفريق B'});
 await c.reload();await row(c).getByText('القيمة الجديدة v1',{exact:true}).waitFor();
 const name=row(a).locator('[data-inline-field="status"]').getByRole('textbox',{name:'Field name'});
 await name.fill('الحالة الجديدة');await name.press('Tab');assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const staleValue=field(c,'status');assert.equal(await staleValue.inputValue(),'جاهز v3');
 await staleValue.fill('أُغلقت v4');await staleValue.press('Tab');assert.equal(await c.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const same=await a.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/matrix-note.json')).fl.find(f=>f.id==='status'));
 assert.equal(same.name,'الحالة الجديدة');assert.equal(same.value,'أُغلقت v4');
 const retained=await readInline(a);
 await a.evaluate(async()=>Ultima.tree.change('matrix-note',n=>({fl:n.fl.filter(f=>f.id!=='who')})));
 assert.equal(await field(c,'who').inputValue(),'الفريق B');
 await field(c,'who').fill('من تبويب قديم');await field(c,'who').press('Tab');
 assert.equal(await c.evaluate(()=>Ultima.outline.flushAndCheck()),false);
 assert.equal(await c.locator('#savemsg').getByRole('button',{name:'Retry'}).isVisible(),true);
 assert.deepEqual(await readInline(a),{status:'أُغلقت v4'});
 assert.deepEqual(errors,[]);console.log(JSON.stringify({independentInlineFields:retained,sameFieldNameAndValue:same,removedFieldStayedRemoved:true,independentTaggedFields:captured[0],otherTagRetained:captured[1]===2,editorDirection:dir},null,2));
}
}finally{await b.close();}
