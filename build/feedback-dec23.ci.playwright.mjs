/* Regression fixture for the December feedback batch. No real accounts or files. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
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
 const ctx=await browser.newContext({viewport:{width:1080,height:900}});
 await ctx.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
 await ctx.addInitScript(()=>{
  localStorage.setItem('ultima.sync','0'); localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));
 });
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(6500);p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:20000});
 await p.evaluate(async pdf=>{
  const U=Ultima;
  const put=(path,value)=>U.data.save(path,U.format.encode(value));
  const page=(id,opts)=>U.tree.createFromDraft(id,opts);
  const child=(id,opts)=>page(id,{parent:'alpha',...opts});
  await page('alpha',{title:'Alpha'});await page('beta',{title:'Beta',order:1});
  await child('call',{title:'Callout text',order:0,t:'c',plain:true});
  await child('dated',{title:'Dated entry',order:1,plain:true,fl:[{id:'when',name:'When',type:'date',value:'2026-12-23'}]});
  await child('tagfirst',{title:'Tag first',order:2});
  await child('pdf',{title:'Report.pdf',order:3,t:'img',img:'report',plain:true});
  await child('photo',{title:'Photo.png',order:4,t:'img',img:'photo',plain:true});
  await page('other',{title:'Tile fixture',order:2});
  await put('/media/report.json',{id:'report',name:'Report.pdf',mime:'application/pdf',data:'data:application/pdf;base64,'+pdf});
  const c=document.createElement('canvas');c.width=1024;c.height=500;c.getContext('2d').fillRect(0,0,1024,500);
  await put('/media/photo.json',{id:'photo',name:'Photo.png',mime:'image/png',data:c.toDataURL('image/png')});
  await put('/tags/work.json',{id:'work',name:'Task',task:true,fields:[{id:'state',name:'Status',type:'options',options:[{id:'yes',label:'Yes'},{id:'no',label:'No'}]}],views:[
    {id:'list',name:'List',type:'list',groupBy:'state',filters:[{field:'state',op:'eq',value:'yes'}]},
    {id:'tiles',name:'Tiles',type:'tiles',groupBy:null,filters:[]}]});
  await U.tags.tag('tagfirst','work');await U.tags.tag('other','work');await U.go('p/alpha');
 },pdfFixture());
 const item=id=>p.locator('.oitem[data-id="'+id+'"]');
 const row=id=>item(id).locator(':scope > .oline');
 const text=id=>row(id).getByRole('textbox',{name:'Line',exact:true});
 const select=id=>row(id).locator('.seldot').click();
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
 await row('dated').getByRole('button',{name:'Open page'}).click();await p.waitForURL('**/#/p/dated');
 await p.getByRole('textbox',{name:'Page title'}).waitFor();
 await p.evaluate(()=>Ultima.go('p/alpha'));await text('tagfirst').waitFor();
 await text('tagfirst').press('End');await text('tagfirst').press('Space');await text('tagfirst').press('/');
 await listbox.getByRole('option',{name:'Date',exact:true}).waitFor();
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
 await select('photo');
 await p.getByRole('button',{name:'Rename file'}).click();
 const rename=p.getByRole('dialog',{name:'Rename file'});
 await rename.getByRole('textbox',{name:'File name'}).fill('Renamed.png');await rename.getByRole('button',{name:'Rename',exact:true}).click();
 await expectNode('photo',{title:'Renamed.png'});
 await p.getByRole('button',{name:'Image display'}).click();
 await p.getByRole('button',{name:'Small (25%)',exact:true}).click();
 await row('photo').locator('img.media-small').waitFor();
 await p.getByRole('button',{name:'Image display'}).click();
 await p.getByRole('button',{name:'Name only',exact:true}).click();
 await row('photo').getByRole('link',{name:'Renamed.png'}).waitFor();
 assert.equal(await p.evaluate(async()=>JSON.parse(await Ultima.data.read('/media/photo.json')).name),'Photo.png');
 await p.keyboard.press('Escape');
 await p.locator('#dock-add').click();const composer=p.locator('#dock-composer');
 await composer.getByRole('button',{name:/current page: Alpha/}).click();
 await p.getByRole('dialog',{name:'Choose a page'}).getByRole('button',{name:'Beta',exact:true}).click();
 await composer.getByRole('button',{name:/current page: Beta/}).waitFor();
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-composer-target.png'});
 const input=composer.locator('.abin');await input.fill('Filing in Beta');await input.press('Enter');
 await p.waitForFunction(async()=>Object.values((await Ultima.tree.load()).nodes).some(n=>n.title==='Filing in Beta'&&n.parent==='beta'));
 assert.equal(new URL(p.url()).hash,'#/p/alpha');
 await p.evaluate(()=>Ultima.go('p/beta'));
 await p.locator('#dock-add').click();
 await composer.getByRole('button',{name:/current page: Beta/}).waitFor();
 await p.evaluate(()=>Ultima.go('t/work'));
 const filter=p.getByRole('button',{name:'Filter and group',exact:true});
 await filter.locator('xpath=self::*[contains(@class,"filter-active")]').waitFor();
 await filter.click();await p.locator('.tright').waitFor();
 await p.getByRole('button',{name:'Tiles',exact:true}).click();await p.locator('.tright').waitFor({state:'detached'});
 assert.equal(await filter.evaluate(b=>b.classList.contains('filter-active')),false);
 await p.getByText('Tile fixture',{exact:true}).waitFor();
 await p.getByRole('button',{name:'List',exact:true}).click();
 await filter.locator('xpath=self::*[contains(@class,"filter-active")]').waitFor();
 assert.deepEqual(await p.evaluate(async()=> (await Ultima.tags.get('work')).views.map(w=>[w.groupBy,w.filters.length])),[['state',1],[null,0]]);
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
