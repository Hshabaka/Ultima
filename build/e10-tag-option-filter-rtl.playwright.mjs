/* E10 grouped Tag filters; isolated browser data. Make option direction and date value naming regressions fail explicitly. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE||'https://hshabaka.github.io/Ultima/');
assert(base.href==='https://hshabaka.github.io/Ultima/'||base.hostname==='127.0.0.1');
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||320);
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const labels={tag:'مشروع (Board 27)',option:'أولوية (Phase 24)',date:'تاريخ (Date 27)',active:'فعال (Ready 31)',archive:'Archived 32 أرشيف',a:'الأول (Note 66)',b:'الثاني (Note 77)',c:'الثالث (Note 88)'};
try{
 const c=await browser.newContext({locale:'ar-SA',viewport:{width,height:820},serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>{const u=new URL(r.request().url());return r.request().method()==='GET'&&u.origin===base.origin&&u.pathname.startsWith(base.pathname)?r.continue():r.abort();});
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'isolated',account:{id:'fixture',email:'local@fixture.invalid'},exp:Date.now()+3600000}));});
 const [a,b]=await Promise.all([c.newPage(),c.newPage()]);for(const p of [a,b])p.setDefaultTimeout(9000);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();assert.equal(await a.evaluate(async()=>(await (await fetch('files.json',{cache:'no-store'})).json()).v),process.env.MANIFEST);
 await a.evaluate(async L=>{const U=Ultima;
  await U.data.save('/tags/probe-options.json',JSON.stringify({v:1,id:'probe-options',name:L.tag,color:'#008855',fields:[{id:'select',name:L.option,type:'options',options:[{id:'active',label:L.active,color:'#008855'},{id:'archive',label:L.archive,color:'#884455'}]},{id:'due',name:L.date,type:'date'}],views:[{id:'list',type:'list',name:'List',filters:[]}]}));
  for(const [id,title,value] of [['a',L.a,'active'],['b',L.b,'archive'],['c',L.c,null]]){
   const nid='option-note-'+id;await U.tree.createFromDraft(nid,{title});await U.tags.tag(nid,'probe-options');if(value)await U.tags.setValue(nid,'probe-options','select',value);
  }
 },labels);
 const open=async p=>{await p.goto(new URL('#/t/probe-options',base).href);await p.getByRole('button',{name:'Filter and group',exact:true}).click();};
 await Promise.all([open(a),open(b)]);
 const add=p=>p.getByRole('button',{name:'+ Add filter',exact:true}).click(), field=p=>p.getByRole('combobox',{name:'Filter field',exact:true}), val=p=>p.getByRole('combobox',{name:'Filter value',exact:true});
 await add(b);
 const fields=await field(b).locator('option[value]').evaluateAll(es=>es.filter(e=>e.value).map(e=>[e.textContent,getComputedStyle(e).direction]));
 const fieldDirection=process.env.BASELINE==='1'?'ltr':'rtl';
 assert.deepEqual(fields,[[labels.option,fieldDirection],[labels.date,fieldDirection]]);
 await field(b).selectOption('select');
 if(process.env.SHOTS)await b.screenshot({path:`${process.env.SHOTS}/${engine}-${width}-picker.png`,animations:'disabled'});
 const opted=await val(b).locator('option[value]').evaluateAll(es=>es.filter(e=>e.value).map(e=>[e.textContent,getComputedStyle(e).direction]));
 assert.deepEqual(opted,[[labels.active,process.env.BASELINE==='1'?'ltr':'rtl'],[labels.archive,'ltr']]);
 await a.locator('.growb').getByText(labels.option,{exact:true}).click();
 await a.waitForFunction(async()=> (await Ultima.tags.get('probe-options')).views[0].groupBy==='select');
 await val(b).selectOption('active');
 await b.waitForFunction(async()=>{const v=(await Ultima.tags.get('probe-options')).views[0];return v.groupBy==='select'&&v.filters.some(x=>x.field==='select'&&x.value==='active');});
 const option=b.locator('.frow2 .flval bdi');await option.waitFor();assert.deepEqual(await option.evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[labels.active,'rtl']);
 const groups=b.locator('.grp');await groups.nth(2).waitFor();
 const current=await groups.evaluateAll(nodes=>nodes.map(g=>{const n=g.querySelector('.gname');return [n.textContent,getComputedStyle(n).direction,g.querySelector('.gcount').textContent,[...g.querySelectorAll('.ititle')].map(t=>t.textContent)];}));
 assert.deepEqual(current,[[labels.active,'rtl','(1)',[labels.a]],[labels.archive,'ltr','(0)',[]],['No '+labels.option.toLowerCase(),'ltr','(0)',[]]]);
 if(process.env.SHOTS)await b.screenshot({path:`${process.env.SHOTS}/${engine}-${width}-option.png`,animations:'disabled'});
 await b.getByRole('button',{name:'Remove filter',exact:true}).click();
 await b.waitForFunction(async()=> (await Ultima.tags.get('probe-options')).views[0].filters.length===0);
 await add(b);await field(b).selectOption('due');
 const oper=b.getByRole('combobox',{name:'Filter operator',exact:true});await val(b).waitFor();
 await oper.selectOption('before');const date=b.locator('.feditor input[type="date"]');await date.waitFor();const dateLabel=await date.getAttribute('aria-label');
 const dateFits=await b.locator('.feditor>.flname').evaluate(e=>{
   const range=document.createRange();range.selectNodeContents(e);const box=e.parentElement.getBoundingClientRect();
   return [...range.getClientRects()].every(r=>r.left>=box.left-1&&r.right<=box.right+1);
 });
 if(process.env.BASELINE!=='1')assert.equal(dateFits,true);else if(width===320&&engine==='chromium')assert.equal(dateFits,false);
 if(process.env.SHOTS)await b.screenshot({path:`${process.env.SHOTS}/${engine}-${width}-date-editor.png`,animations:'disabled'});
 await oper.selectOption('within');const range=b.locator('.feditor select').last();assert.deepEqual(await range.locator('option').allTextContents(),['Choose range','next 7 days','next 30 days']);const rangeLabel=await range.getAttribute('aria-label');
 await range.selectOption('30');await b.waitForFunction(async()=> (await Ultima.tags.get('probe-options')).views[0].filters.some(x=>x.field==='due'&&x.op==='within'&&x.value==='30'));
 console.log(JSON.stringify({engine,width,opted,groups:current,dateLabel,rangeLabel,dateFits}));
 assert.deepEqual([dateLabel,rangeLabel],process.env.BASELINE==='1'?[null,null]:['Filter value','Filter value']);
}finally{await browser.close();}
