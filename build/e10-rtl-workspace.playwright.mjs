/* E10 mixed-script direction and byte preservation, app routes and local overlays. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||390);
const b=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const c=await b.newContext({serviceWorkers:'block',locale:'ar-SA',reducedMotion:'reduce',viewport:{width,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token')&&!localStorage.getItem('e10.signed-out'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const p=await c.newPage();p.setDefaultTimeout(9500);const go=hash=>p.goto(new URL(hash,base).href,{waitUntil:'domcontentloaded'});
 await go('');await p.locator('#signin.on').waitFor();
 const tx={tab:'تبويب (Work 23)',parent:'البداية Home v2',child:'عنوان خليط (Beta 42)',tag:'تصنيف (Project 24)',field:'ملاحظة (Field 25)',value:'تجربة (Mixed 26)',deleted:'مسودة محذوفة (Old 27)',latin:'English ثم العربية (28)'};
 await p.evaluate(async t=>{
  const U=Ultima;await U.data.save('/home-tabs.json',JSON.stringify({v:1,tabs:[{id:'rtlhome',name:t.tab,icon:'list',tint:'gray',order:0}]}));
  await U.tree.createFromDraft('e10-parent',{title:t.parent,tab:'rtlhome'});
  await U.tree.createFromDraft('e10-child',{title:t.child,parent:'e10-parent',tab:'rtlhome',cb:1,fl:[{id:'inline',name:t.field,type:'text',value:t.value}]});
  await U.tree.createFromDraft('e10-latin',{title:t.latin,tab:'rtlhome'});
  await U.data.save('/nodes/e10-deleted.json',JSON.stringify({v:1,id:'e10-deleted',title:t.deleted,deleted:true,dt:Date.now()}));
  await U.data.save('/tags/e10-tag.json',JSON.stringify({v:1,id:'e10-tag',name:t.tag,color:'#34a46c',task:true,order:0,deleted:false,views:[['e10view','list','List'],['e10cards','cards','بطاقات Cards'],['e10tiles','tiles','بلاط Tiles'],['e10cal','calendar','تقويم Calendar']].map(([id,type,name])=>({id,type,name,range:'agenda',groupBy:null,filters:[]})),fields:[{id:'tag-text',name:t.field,type:'text'},{id:'due',name:'موعد (UTC)',type:'date'}]}));
  await U.tags.tag('e10-child','e10-tag');
  await U.tags.setValues('e10-child','e10-tag',{'tag-text':t.value,due:U.fields.today()});
 },tx);
 const checks=[];
 async function check(screen,loc,text,want='rtl') {
  await loc.waitFor();
  const v=await loc.evaluate(e=>({value:e.matches('input,textarea')?e.value:e.textContent,dir:getComputedStyle(e).direction,tag:e.tagName,connected:e.getBoundingClientRect().width>0}));
  assert.equal(v.value,text,screen);assert.equal(v.connected,true,screen);
  checks.push({screen,expected:want,actual:v.dir});
 }
 async function shot(name){if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/rtl-${name}-${engine}-${width}.png`,animations:'disabled'});}
 const saved=()=>p.evaluate(async()=>Promise.all(['/home-tabs.json','/nodes/e10-parent.json','/nodes/e10-child.json','/nodes/e10-latin.json','/nodes/e10-deleted.json','/tags/e10-tag.json','/tagdata/e10-child.json'].map(path=>Ultima.data.read(path))));
 const original=await saved();
 await p.reload({waitUntil:'domcontentloaded'});if(process.env.BASELINE!=='1')await p.locator('#dock-composer').waitFor();
 await go('#/h/rtlhome');
 await check('Home composer destination',p.locator('.abtarget').filter({hasText:tx.tab}),tx.tab);
 await p.locator('.abgo').click();await check('Home composer picker row',p.locator('.abpick .abp-lab').filter({hasText:tx.tab}),tx.tab);await p.keyboard.press('Escape');
 await go('#/h/rtlhome');await check('Home tab breadcrumb',p.locator('#pathbox .pcur').filter({hasText:tx.tab}),tx.tab);
 const root=p.locator('.oitem[data-id="e10-parent"]');await check('Outline title',root.locator('textarea[data-id="e10-parent"]'),tx.parent);
 const row=p.locator('.oitem[data-id="e10-child"]');await check('Outline field name',row.getByRole('textbox',{name:'Field name',exact:true}),tx.field);
 await check('Outline field value',row.getByRole('textbox',{name:'Field value',exact:true}),tx.value);
 await check('LTR-first mixed Outline title',p.locator('.oitem[data-id="e10-latin"]').getByRole('textbox',{name:'Line',exact:true}),tx.latin,'ltr');await shot('outline');
 await go('#/p/e10-child');await check('Item title',p.getByRole('textbox',{name:'Page title',exact:true}),tx.child);
 await check('Item tagged value',p.getByRole('textbox',{name:tx.field,exact:true}).first(),tx.value);await shot('item');
 await go('#/tags');await check('Tags index',p.locator('.tag-list .hname').filter({hasText:tx.tag}),tx.tag);await shot('tags');
 await go('#/t/e10-tag');await check('Tag detail title',p.locator('.tname'),tx.tag);
 await check('Tag list row',p.locator('.irow .ititle').filter({hasText:tx.child}),tx.child);
 await p.getByRole('button',{name:'Expand',exact:true}).click();
 const detail=p.locator('.isub .iline').filter({hasText:tx.value});await detail.waitFor();
 const isolated=detail.locator('bdi').filter({hasText:tx.value});
 if(await isolated.count()) await check('Tag expanded field value',isolated,tx.value);
 else {assert.match(await detail.innerText(),/تجربة/);checks.push({screen:'Tag expanded field value',expected:'rtl',actual:'not isolated'});}
 await p.getByRole('button',{name:'بطاقات Cards',exact:true}).click();await check('Tag Cards title',p.locator('.cardgrid .ctitle'),tx.child);
 await check('Tag Cards field label',p.locator('.cardgrid .cl1').filter({hasText:tx.field}),tx.field);
 await check('Tag Cards field value',p.locator('.cardgrid .cl2').filter({hasText:tx.value}),tx.value);await shot('tag-cards');
 await p.getByRole('button',{name:'بلاط Tiles',exact:true}).click();await check('Tag Tiles title',p.locator('.tilegrid .ctitle'),tx.child);
 await p.getByRole('button',{name:'تقويم Calendar',exact:true}).click();await check('Tag Calendar event',p.locator('.calchip').getByText(tx.child,{exact:true}),tx.child);
 await p.getByRole('button',{name:'Filter and group',exact:true}).click();await check('Tag group field',p.locator('.growb .flname').filter({hasText:tx.field}),tx.field);
 await go('#/search');const search=p.getByRole('textbox',{name:'Search',exact:true});await search.fill('خليط');await check('Search input',search,'خليط');
 const result=p.locator('.srow').filter({hasText:tx.child});await check('Search highlighted title',result.locator('.stitle'),tx.child);
 const segment=result.locator('.spath bdi').filter({hasText:tx.parent});
 if(await segment.count()) await check('Search breadcrumb parent',segment,tx.parent);
 else {assert.match(await result.locator('.spath').innerText(),/البداية Home v2/);checks.push({screen:'Search breadcrumb parent',expected:'rtl',actual:'not isolated'});}
 await shot('search');
 await go('#/tasks');await check('Tasks title',p.getByRole('button',{name:tx.child,exact:true}),tx.child);
 await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();
 await p.locator('button[data-tab="view"]').click();await check('Settings tab name',p.locator('input.sttabin').first(),tx.tab);await shot('settings');
 await p.locator('button[data-tab="bin"]').click();await p.locator('button[data-pane="pages"]').click();
 await check('Deleted Pages title',p.locator('.bpage .bt').filter({hasText:tx.deleted}),tx.deleted);await shot('bin');
 assert.deepEqual(await saved(),original,'direction-only navigation must not change stored bytes');
 await p.evaluate(()=>{localStorage.setItem('e10.signed-out','1');localStorage.removeItem('ultima.od.token');});await p.reload({waitUntil:'domcontentloaded'});
 const ro=p.locator('.ro-tree .ro-title').filter({hasText:tx.child});await p.locator('.ro').waitFor();
 if(await ro.count()) await check('Signed-out read-only title',ro,'☐ '+tx.child);
 else {assert.match(await p.locator('.ro-tree').first().innerText(),/عنوان خليط/);checks.push({screen:'Signed-out read-only title',expected:'rtl',actual:'not isolated'});}
 await shot('read-only');
 const failures=checks.filter(v=>v.expected!==v.actual);
 console.log(JSON.stringify({engine,width,checks,failures},null,2));
 if(process.env.BASELINE==='1') assert.ok(failures.length>0);else assert.deepEqual(failures,[]);
}finally{await b.close();}
