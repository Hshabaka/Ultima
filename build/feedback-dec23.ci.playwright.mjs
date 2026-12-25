/* Regression fixture for the December feedback batch. No real accounts or files. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE || 'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
function pdfFixture() {
 const stream='0.2 0.6 0.1 rg 0 0 72 72 re f\n';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Contents 4 0 R >>',
  `<< /Length ${stream.length} >>\nstream\n${stream}endstream`];
 let doc='%PDF-1.4\n';
 const offsets=objects.map((object,i)=>{const offset=doc.length;doc+=`${i+1} 0 obj\n${object}\nendobj\n`;return offset;});
 const xref=doc.length;
 doc+=`xref\n0 5\n0000000000 65535 f \n${offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(doc).toString('base64');
}
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
try {
 const touch=process.env.TOUCH==='1';
 const ctx=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1080,height:900},
  isMobile:touch,hasTouch:touch,reducedMotion:'reduce'});
 await installPostEnrollmentFixture(ctx);
 await ctx.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  if(!localStorage.getItem('ultima.theme'))localStorage.setItem('ultima.theme','oled');
  localStorage.setItem('ultima.sync','0'); localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
 });
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(6500);p.on('pageerror',e=>errors.push(e.message));
 if(process.env.THEME)await ctx.addInitScript(theme=>localStorage.setItem('ultima.theme',theme),process.env.THEME);
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
 await p.evaluate(async pdf=>{
  const U=Ultima;
  const put=(path,value)=>U.data.save(path,U.format.encode(value));
  const page=(id,opts)=>U.tree.createFromDraft(id,opts);
  const child=(id,opts)=>page(id,{parent:'alpha',...opts});
  await U.home.editTabs(tabs=>tabs.push({id:'dump',name:'Dump',order:1},{id:'archive',name:'Archive',order:2}));
  await page('alpha',{title:'Alpha',tab:'dump'});await page('beta',{title:'Beta',order:1,tab:'dump'});
  await child('call',{title:'Callout text',order:0,t:'c',plain:true});
  await child('dated',{title:'Dated entry',order:1,plain:true,fl:[{id:'when',name:'When',type:'date',value:'2026-12-23'}]});
  await child('tagfirst',{title:'Tag first',order:2});
  await child('slashcheckbox',{title:'Only a checkbox',cb:1,plain:true,order:5});
  await child('bullets',{title:'First bullet',order:6});
  await child('split',{title:'Left right',t:'ol',plain:true,order:7});
  await child('pdf',{title:'Report.pdf',order:3,t:'img',img:'report',plain:true});
  await child('photo',{title:'Photo.png',order:4,t:'img',img:'photo',plain:true});
  await page('other',{title:'Tile fixture',order:2});
  await put('/media/report.json',{id:'report',name:'Report.pdf',mime:'application/pdf',data:'data:application/pdf;base64,'+pdf});
  const c=document.createElement('canvas');c.width=1024;c.height=500;const g=c.getContext('2d');const gradient=g.createLinearGradient(0,0,1024,500);
  gradient.addColorStop(0,'#81cbbc');gradient.addColorStop(1,'#2c678a');g.fillStyle=gradient;g.fillRect(0,0,1024,500);
  g.fillStyle='#ffffff';g.font='64px sans-serif';g.fillText('Sample image',64,280);
  await put('/media/photo.json',{id:'photo',name:'Photo.png',mime:'image/png',data:c.toDataURL('image/png')});
  await put('/tags/work.json',{id:'work',name:'Task',task:true,fields:[{id:'state',name:'Status',type:'options',options:[{id:'yes',label:'Yes'},{id:'no',label:'No'}]}],views:[
    {id:'list',name:'List',type:'list',groupBy:'state',filters:[{field:'state',op:'eq',value:'yes'}]},
    {id:'tiles',name:'Tiles',type:'tiles',groupBy:null,filters:[]}]});
  await put('/tags/other.json',{id:'other',name:'Other',views:[{id:'a',name:'List',type:'list'},{id:'b',name:'Tiles',type:'tiles'}]});
  await U.tags.tag('tagfirst','work');await U.tags.tag('other','work');await U.go('p/alpha');
 },pdfFixture());
 const item=id=>p.locator('.oitem[data-id="'+id+'"]');
 const row=id=>item(id).locator(':scope > .oline');
 const text=id=>row(id).getByRole('textbox',{name:'Line',exact:true});
 const select=id=>row(id).locator('.seldot').click();
 // The URL changes before the previous outline is swapped out. Wait for the new page title.
 const pageReady=async (id,title)=>{
  await p.waitForURL('**/#/p/'+id);
  await p.waitForFunction(({id,title})=>Ultima.current==='p/'+id&&document.querySelector('[aria-label="Page title"]')?.value===title,{id,title});
 };
 const listbox=p.getByRole('listbox',{name:'Blocks'});
 const expectNode=(id,check)=>p.waitForFunction(async ({id,check})=>{
  const t=await Ultima.tree.load(),n=t.get(id);return n&&Object.entries(check).every(([k,v])=>n[k]===v);
 },{id,check});
 await text('call').press('End');await text('call').press('Enter');
 const next=item('call').locator('xpath=following-sibling::*[1]').locator('textarea.call');
 await next.fill('Second callout');await next.press('Enter');
 await p.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='Second callout'&&n.t==='c'&&n.plain));
 await text('dated').fill('Dated entry #Task');
 await p.getByRole('listbox',{name:'Super tags'}).getByRole('option',{name:'Task',exact:true}).click();
 await row('dated').getByRole('button',{name:'Open page'}).waitFor();
 await p.waitForFunction(()=>!document.querySelector('.oitem[data-id="dated"] .bul').classList.contains('noopen'));
 await select('dated');
 assert.equal(await p.locator('#selbar').evaluate(e=>e.previousElementSibling.classList.contains('ofields')),true);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-field-selection.png'});
 await row('dated').getByRole('button',{name:'Open page'}).click();await pageReady('dated','Dated entry');
 await p.evaluate(()=>Ultima.go('p/alpha'));await pageReady('alpha','Alpha');
 await text('tagfirst').press('End');await text('tagfirst').press('Space');await text('tagfirst').press('/');
 await listbox.getByRole('option',{name:'Date',exact:true}).waitFor();
 const kinds={Heading:{t:'h'},'Bullet list':{t:'ul'},Numbering:{t:'ol'},Callout:{t:'c'},Checkbox:{cb:1},
  Text:{fl:[{type:'text'}]},Date:{fl:[{type:'date'}]},Number:{fl:[{type:'number'}]},Url:{fl:[{type:'url'}]},
  Reference:{t:'ref'},'Add record':{a:{dur:2}},'Image / file':{t:'img'},OneDrive:{t:'cloud'},Dropbox:{t:'cloud'}};
 for(const [kind,data] of Object.entries(kinds)){
  await listbox.getByRole('option',{name:kind,exact:true}).waitFor();
  assert.deepEqual(await p.evaluate(data=>{
   const node={...data,title:'Slash fixture',plain:true};
   return [Ultima.outline.isRealPage(node,false),Ultima.outline.isRealPage(node,true)];
  },data),[false,true],kind);
 }
 assert.equal(await listbox.locator(':scope > button[role=option]').count(),14);
 assert.equal(await listbox.getByRole('group').count(),0);
 assert.equal(await listbox.evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),2);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-inline-slash.png'});
 await listbox.getByRole('option',{name:'Date',exact:true}).click();
 assert.equal(await row('tagfirst').locator('.bul').evaluate(b=>b.classList.contains('noopen')),false);
 await row('tagfirst').getByRole('checkbox',{name:'Done'}).waitFor();
 async function viewPdf() {
  const popup=p.waitForEvent('popup');await row('pdf').getByRole('button',{name:'Report.pdf'}).click();
  const viewer=await popup;await viewer.waitForURL(u=>u.pathname.endsWith('/viewer.html'));
  assert.equal(new URL(viewer.url()).searchParams.get('type'),'application/pdf');
  await viewer.waitForFunction(()=>{
   const c=document.querySelector('.pdfwrap canvas');
   if(!c?.width)return false;
   const pixel=c.getContext('2d').getImageData(c.width>>1,c.height>>1,1,1).data;
   return pixel[1]>140&&pixel[0]<75&&pixel[3]===255;
  },{},{timeout:20000});
  await viewer.close();
 }
 await viewPdf();await ctx.setOffline(true);await viewPdf();await ctx.setOffline(false);
 const photo=row('photo'), pdf=row('pdf');
 const photoRename=photo.getByRole('button',{name:'Rename image'}), pdfRename=pdf.getByRole('button',{name:'Rename file'});
 const photoSize=mode=>photo.getByRole('button',{name:'Image size: '+mode+'. Change size',exact:true});
 await photo.locator('img').waitFor();
 assert.equal(await photoRename.count(),0);assert.equal(await pdfRename.count(),0);assert.equal(await photoSize('100%').count(),0);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-attachment-default.png'});
 await select('photo');await photoRename.waitFor();assert.equal(await pdfRename.count(),0);
 await photoRename.click();
 const rename=p.getByRole('dialog',{name:'Rename file'}), name=rename.getByRole('textbox',{name:'File name'});
 assert.equal(await name.inputValue(),'Photo.png');
 assert.equal(await name.evaluate(e=>e.closest('label').innerText),'File name');
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-rename.png'});
 await name.fill('Cancelled.png');await rename.getByRole('button',{name:'Cancel',exact:true}).click();await expectNode('photo',{title:'Photo.png'});
 await photoRename.click();await name.fill('Renamed.png');await name.press('Enter');
 await expectNode('photo',{title:'Renamed.png'});
 for(const [from,to] of [['100%','Text'],['Text','20%'],['20%','40%'],['40%','60%'],['60%','80%'],['80%','100%']]){
  await photoSize(from).click();
  await photoSize(to).waitFor();
  if(to==='Text'){
   assert.equal(await photo.locator('img').count(),0);
   await photo.getByRole('link',{name:'Renamed.png',exact:true}).waitFor();
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-attachment-text.png'});
  }else assert.equal(await photo.locator('img').evaluate(img=>img.style.maxWidth),to);
  assert.equal(await p.getByRole('dialog').count(),0);
  if(to==='60%' && process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-attachment-actions.png'});
 }
 await photoSize('100%').click();await photoSize('Text').waitFor();
 await p.reload();await pageReady('alpha','Alpha');
 await photo.getByRole('link',{name:'Renamed.png',exact:true}).waitFor();
 assert.equal(await photo.locator('img').count(),0);assert.equal(await photoSize('Text').count(),0);
 await select('pdf');assert.equal(await photoRename.count(),0);
 await pdfRename.click();
 await name.fill('Renamed.pdf');await rename.getByRole('button',{name:'Rename',exact:true}).click();
 await pdf.getByRole('button',{name:'Renamed.pdf',exact:true}).waitFor();
 assert.equal(await p.locator('#selbar').getByRole('button',{name:/Rename|Image size/}).count(),0);
 assert.equal(await p.evaluate(async()=>JSON.parse(await Ultima.data.read('/media/photo.json')).name),'Photo.png');
 await select('pdf');assert.equal(await pdfRename.count(),0);
 await p.locator('#dock-composer').waitFor();const composer=p.locator('#dock-composer');
 const picker=composer.getByRole('group',{name:'Choose where the line goes'});
 await composer.getByRole('button',{name:/current page: Alpha/}).click();
 await picker.getByRole('button',{name:'Choose a page…'}).click();
 await p.getByRole('dialog',{name:'Choose a page'}).getByRole('button',{name:'Beta',exact:true}).click();
 await composer.getByRole('button',{name:/current page: Beta/}).waitFor();
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-composer-target.png'});
 const input=composer.locator('.abin');await input.fill('Filing in Beta');await input.press('Enter');
 await p.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='Filing in Beta'&&n.parent==='beta'));
 assert.equal(new URL(p.url()).hash,'#/p/alpha');
 await p.evaluate(()=>Ultima.go('p/beta'));
 await p.locator('#dock-composer').waitFor();
 await composer.getByRole('button',{name:/current page: Beta/}).waitFor();
 await p.evaluate(()=>Ultima.go('home'));await p.locator('#dock-composer').waitFor();
 await composer.getByRole('button',{name:/current tab: Dump/}).waitFor();
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-home-dump.png'});
 const savedTo=(title,tab)=>p.waitForFunction(async ({title,tab})=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title===title&&n.tab===tab),{title,tab});
 const add=async title=>{await input.fill(title);await input.press('Enter');};
 await add('Home to Dump');await savedTo('Home to Dump','dump');
 await composer.getByRole('button',{name:/current tab: Dump/}).click();
 await picker.getByRole('button',{name:'Archive',exact:true}).click();
 await add('Home to Archive');await savedTo('Home to Archive','archive');
 await p.evaluate(async()=>{ await Ultima.home.editTabs(tabs=>{tabs.find(t=>t.id==='dump').name='Inbox';}); Ultima.go('h/archive'); });
 await p.waitForURL('**/#/h/archive');await p.evaluate(()=>Ultima.go('home'));
 await p.locator('#dock-composer').waitFor();await composer.getByRole('button',{name:/current tab: Inbox/}).waitFor();
 await add('Home to renamed Dump');await savedTo('Home to renamed Dump','dump');
 await p.waitForFunction(()=>document.querySelector('#dock-composer .abin').value==='');
 await p.evaluate(()=>Ultima.go('h/dump'));await p.locator('#dock-composer').waitFor();
 await composer.getByRole('button',{name:/current tab: Inbox/}).waitFor();
 await add('In renamed tab');await savedTo('In renamed tab','dump');
 await composer.getByRole('button',{name:/current tab: Inbox/}).click();
 await picker.getByRole('button',{name:'Archive',exact:true}).click();
 await add('From Inbox to Archive');await savedTo('From Inbox to Archive','archive');
 assert.equal(new URL(p.url()).hash,'#/h/dump');
 await p.evaluate(()=>Ultima.go('p/alpha'));await pageReady('alpha','Alpha');
 await text('bullets').press('End');await text('bullets').press('Space');await text('bullets').press('/');
 await listbox.getByRole('option',{name:'Bullet list',exact:true}).click();
 await row('bullets').getByRole('button',{name:'Line marker'}).waitFor();
 for(const title of ['Second bullet','Third bullet']){
  await p.keyboard.press('End');await p.keyboard.press('Enter');await p.keyboard.type(title);
  await p.waitForFunction(async title=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title===title&&n.t==='ul'&&n.plain),title);
 }
 await text('split').evaluate(el=>{el.focus();el.setSelectionRange(4,4);});await text('split').press('Enter');
 await p.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title===' right'&&n.t==='ol'&&n.plain));
 await p.evaluate(()=>Ultima.go('p/slashcheckbox'));await p.waitForURL('**/#/p/alpha');
 await p.evaluate(()=>Ultima.go('tasks'));await p.getByText('Only a checkbox',{exact:true}).waitFor();
 assert.equal(await row('slashcheckbox').getByRole('button',{name:/Only a checkbox|Open page/}).count(),0);
 await p.getByText('Only a checkbox',{exact:true}).click();assert.equal(new URL(p.url()).hash,'#/tasks');
 await p.evaluate(async()=>{await Ultima.tags.tag('slashcheckbox','work');Ultima.refresh();});
 await row('slashcheckbox').getByRole('button',{name:'Only a checkbox',exact:true}).click();
 await p.waitForURL('**/#/p/slashcheckbox');await p.getByRole('textbox',{name:'Page title'}).waitFor();
 await p.evaluate(async()=>{
  await Ultima.home.editTabs(tabs=>{tabs.find(t=>t.id==='dump').name='';});
  Ultima.go('home');
 });
 await p.locator('#dock-composer').waitFor();await composer.getByRole('button',{name:/current tab: Default/}).waitFor();
 await add('To Default');
 await p.waitForFunction(async()=> (await Ultima.home.load()).some(t=>t.name==='Default'));
 const defaultId=await p.evaluate(async()=> (await Ultima.home.load()).find(t=>t.name==='Default').id);
 await savedTo('To Default',defaultId);
 await p.evaluate(()=>Ultima.go('t/work'));
 const filter=p.getByRole('button',{name:'Filter and group',exact:true});
 await filter.locator('xpath=self::*[contains(@class,"filter-active")]').waitFor();
 await filter.click();await p.locator('.tright').waitFor();
 if(touch){await p.getByRole('button',{name:'Close panel',exact:true}).click();await p.locator('.tright').waitFor({state:'detached'});}
 await p.getByRole('button',{name:'Tiles',exact:true}).click();await p.locator('.tright').waitFor({state:'detached'});
 await p.getByRole('button',{name:'Tiles',pressed:true,exact:true}).waitFor();
 assert.equal(await filter.evaluate(b=>b.classList.contains('filter-active')),false);
 await p.getByText('Tile fixture',{exact:true}).waitFor();
 await p.getByRole('button',{name:'List',exact:true}).click();
 await filter.locator('xpath=self::*[contains(@class,"filter-active")]').waitFor();
 assert.deepEqual(await p.evaluate(async()=> (await Ultima.tags.get('work')).views.map(w=>[w.groupBy,w.filters.length])),[['state',1],[null,0]]);
 const viewTabs=p.locator('.vtabs');
 const li=await viewTabs.getByRole('button',{name:'List',exact:true}).boundingBox();
 const ti=await viewTabs.getByRole('button',{name:'Tiles',exact:true}).boundingBox();
 const x1=ti.x+ti.width/2, y1=ti.y+ti.height/2, x2=li.x+li.width/2;
 if(touch){
  const cdp=await ctx.newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x1,y:y1}]});
  for(let step=1;step<=12;step++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x1+(x2-x1)*step/12,y:y1}]});
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-touch-view-drag.png'});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 }else{
  await p.mouse.move(x1,y1);await p.mouse.down();
  await p.mouse.move(x2,li.y+li.height/2,{steps:12});
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-view-drag.png'});
  await p.mouse.up();
 }
 await p.waitForFunction(async()=> (await Ultima.tags.get('work')).views[0].id==='tiles');
 await p.waitForFunction(()=> document.querySelector('.vtabs [data-view-id]').dataset.viewId==='tiles');
 assert.deepEqual(await p.evaluate(async()=> (await Ultima.tags.get('work')).views.map(w=>[w.id,w.groupBy,w.filters.length])),[['tiles',null,0],['list','state',1]]);
 assert.deepEqual(await p.evaluate(async()=> (await Ultima.tags.get('other')).views.map(w=>w.id)),['a','b']);
 assert.equal(await viewTabs.getByRole('button',{name:'List',exact:true}).getAttribute('aria-pressed'),'true');
 await viewTabs.getByRole('button',{name:'List',exact:true}).press('Alt+ArrowLeft');
 await p.waitForFunction(async()=> (await Ultima.tags.get('work')).views[0].id==='list');
 await p.evaluate(()=>Ultima.go('tasks'));await p.getByText('Dated entry',{exact:true}).waitFor();
 await p.evaluate(async()=>{
  const U=Ultima;
  await U.tree.createFromDraft('local-bin',{title:'Local bin fixture'});await U.tree.remove('local-bin');
  await U.tree.createFromDraft('cloud-bin',{title:'Cloud bin fixture'});await U.tree.remove('cloud-bin');
  const path='/nodes/cloud-bin.json';
  await U.store.mutateFile(path,r=>{r.revs.od='base';r.sv.od=r.v;return r;});
  const R=U.session.get('od'), markers=new Map();
  R.auth.identity=()=>({id:'fixture',email:'fixture@fixture.invalid'});
  await U.store.setMeta('account.od',{id:'fixture',email:'fixture@fixture.invalid'});
  R.api.meta=async path=>markers.has(path)?{rev:'r1'}:null;
  R.api.upload=async(path,text)=>{markers.set(path,text);return {rev:'r1'};};
  R.api.download=async path=>({rev:'r1',text:markers.get(path)});
  U.sync.run=()=>new Promise(resolve=>{window.finishFeedbackSync=async()=>{await U.store.mutateFile(path,()=>null);resolve();};});
 });
 await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();
 await p.getByRole('button',{name:'Delete',exact:true}).click();
 const inBin=title=>p.locator('.brow').filter({hasText:title});
 await inBin('Local bin fixture').getByRole('button',{name:'Restore',exact:true}).click();
 await expectNode('local-bin',{deleted:false});
 await inBin('Cloud bin fixture').getByRole('button',{name:'Delete forever',exact:true}).click();
 await inBin('Cloud bin fixture').getByRole('button',{name:'Delete forever',exact:true}).click();
 await inBin('Cloud bin fixture').getByText('Deleted on this device. Confirming cloud deletion…',{exact:true}).waitFor();
 assert.equal(await inBin('Cloud bin fixture').getByRole('button',{name:'Retry deletion'}).isEnabled(),false);
 assert.equal(await p.evaluate(()=>Ultima.data.read('/nodes/cloud-bin.json')),null);
 await p.evaluate(()=>window.finishFeedbackSync());
 await p.getByText('Permanent deletion confirmed.',{exact:true}).waitFor();
 await inBin('Cloud bin fixture').waitFor({state:'detached'});
 assert.deepEqual(errors,[]);console.log('December feedback editor, media, filing, and views passed');
}finally{await browser.close();}
