import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), e=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390), mode=process.env.MODE||'cards';
assert.equal(base.hostname,'127.0.0.1');
const b=await ({chromium,firefox,webkit}[e]).launch(e==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
const ctx=await b.newContext({locale:'ar-SA',viewport:{width,height:820},serviceWorkers:'block',reducedMotion:'reduce'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'synthetic',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
const [a,z]=await Promise.all([ctx.newPage(),ctx.newPage()]);for(const p of [a,z])p.setDefaultTimeout(8500);
const labels={field1:'تعليق (Comment 21)',field2:'كمية (Count 42)',tag:'شغل (Work 11)',view:'لوحة (Board)',a:'ألف (Both 01)',b:'باء (Text 02)',c:'جيم (Number 03)',text:'متابعة (Mixed 34)'};
await a.goto(base.href);await a.locator('#signin.on').waitFor();
await a.evaluate(async({labels,mode})=>{const U=Ultima;await U.data.save('/tags/e10-filter.json',JSON.stringify({v:1,id:'e10-filter',name:labels.tag,color:'#008855',fields:[{id:'notes',name:labels.field1,type:'text'},{id:'amount',name:labels.field2,type:'number'}],views:[{id:'board',name:labels.view,type:mode,filters:[]}]}));for(const [key,title,notes,amount] of [['both',labels.a,labels.text,45],['text',labels.b,labels.text,2],['number',labels.c,'another value',45]]){await U.tree.createFromDraft('filter-'+key,{title});await U.tags.tag('filter-'+key,'e10-filter');await U.tags.setValues('filter-'+key,'e10-filter',{notes,amount});}}, {labels,mode});
const route=new URL('#/t/e10-filter',base).href;
for(const p of [a,z]) {await p.goto(route);await p.getByRole('button',{name:'Filter and group',exact:true}).click();}
const add=async(p,f,op)=>{await p.getByRole('button',{name:'+ Add filter',exact:true}).click();await p.getByRole('combobox',{name:'Filter field'}).selectOption(f);if(op)await p.getByRole('combobox',{name:'Filter operator'}).selectOption(op);return p.getByLabel('Filter value',{exact:true});};
const targetA=await add(a,'notes'), targetZ=await add(z,'amount','over');
await targetZ.fill('20');await targetA.fill(labels.text); assert.equal(await targetA.evaluate(el=>getComputedStyle(el).direction),'rtl');
await targetA.press('Tab');await a.waitForFunction(async()=>(await Ultima.tags.get('e10-filter')).views[0].filters.some(x=>x.field==='notes'));
await targetZ.press('Tab');await z.waitForFunction(async()=>(await Ultima.tags.get('e10-filter')).views[0].filters.length===2);
const state=()=>a.evaluate(async()=> (await Ultima.tags.get('e10-filter')).views[0].filters);
assert.deepEqual((await state()).map(x=>[x.field,x.op,x.value]).sort(),[['amount','over','20'],['notes','contains',labels.text]]);
const getTitles=p=>p.locator('.ctitle');await z.waitForFunction(t=>[...document.querySelectorAll('.ctitle')].map(e=>e.textContent).join(',')===t,labels.a);
assert.deepEqual(await getTitles(z).allTextContents(),[labels.a]);
const mixed=z.locator('.frow2').filter({hasText:labels.field1});await mixed.waitFor();
assert.deepEqual(await mixed.locator('.flval bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[labels.text,'rtl']);
const geometry=await mixed.evaluate(row=>{
 const bounds=el=>{const r=el.getBoundingClientRect();return [r.left,r.right];};
 function boundsOfText(el){const r=new Range();r.selectNodeContents(el);return [...r.getClientRects()].map(x=>[x.left,x.right]);}
 const field=row.querySelector('.flname'), value=row.querySelector('.flval'), icon=row.querySelector('svg.ic'), button=row.querySelector('button');
 return {row:bounds(row),field:bounds(field),value:bounds(value),icon:bounds(icon),button:bounds(button),fieldText:boundsOfText(field),valueText:boundsOfText(value),panelScroll:row.closest('.tright').scrollWidth,panelWidth:row.closest('.tright').clientWidth};
});
const within=([l,r],[a,b])=>l>=a-1&&r<=b+1;
const fits=geometry.fieldText.every(t=>within(t,geometry.field)&&t[0]>=geometry.icon[1]-1)&&geometry.valueText.every(t=>within(t,geometry.value)&&t[1]<=geometry.button[0]+1);
if(process.env.BASELINE==='1')assert.equal(fits,false,JSON.stringify(geometry));else {assert.equal(fits,true,JSON.stringify(geometry));assert.ok(geometry.panelScroll<=geometry.panelWidth+1,JSON.stringify(geometry));}
if(process.env.SHOTS)await z.screenshot({path:`${process.env.SHOTS}/tag-mixed-multi-filter-${mode}-${e}-${width}.png`,animations:'disabled'});
await z.locator('.frow2').filter({hasText:labels.field2}).getByRole('button',{name:'Remove filter',exact:true}).click();
await z.waitForFunction(async()=>(await Ultima.tags.get('e10-filter')).views[0].filters.length===1);
assert.equal((await state())[0].field,'notes');
await z.waitForFunction(ts=>[...document.querySelectorAll('.ctitle')].map(e=>e.textContent).sort().join(',')===ts.sort().join(','),[labels.a,labels.b]);
assert.deepEqual((await getTitles(z).allTextContents()).sort(),[labels.a,labels.b].sort());
console.log(JSON.stringify({engine:e,width,mode,concurrentFiltersPreserved:true,correctResultAndRemoval:true,mixedDirection:true,labelAndValueFit:fits,geometry}));
}finally{await b.close();}
