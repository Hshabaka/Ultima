/* E10 mixed-direction local/cloud labels and text viewer. All file data and cloud results are synthetic. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({locale:'ar-SA',viewport:{width:390,height:820},serviceWorkers:'block'});
 await installPostEnrollmentFixture(c);
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const p=await c.newPage();p.setDefaultTimeout(9500);
 await p.goto(base.href,{waitUntil:'domcontentloaded'});await p.locator('#signin.on').waitFor();
 const name='مستند (Example 12).txt', file='مرفق (Local 34).txt', text='نص عربي (Text 12)\nAnother line (مثال 34)';
 const cloud={provider:'od',id:'fixture-cloud',name,rev:'test-rev',size:Buffer.byteLength(text)};
 await p.evaluate(async ({cloud,file,text})=>{
  const U=Ultima;
  U.cloudFiles.list=async()=>[cloud];U.cloudFiles.download=async item=>({item,blob:new Blob([text],{type:'text/plain'})});
  window.renameCalls=0;U.cloudFiles.rename=async()=>{window.renameCalls++;throw Error('fixture never writes to cloud');};
  await U.tree.createFromDraft('rtl-cloud',{title:cloud.name,t:'cloud',cloud});
  await U.tree.createFromDraft('rtl-file-item',{title:'مرفقات (Files)'});
  await U.data.save('/tags/rtl-file-tag.json',JSON.stringify({v:1,id:'rtl-file-tag',name:'مرفقات (Tag)',fields:[{id:'local',name:'Local attachment',type:'file'},{id:'remote',name:'Cloud file',type:'od'}]}));
  await U.data.save('/media/rtl-media.json',JSON.stringify({v:1,id:'rtl-media',name:file,mime:'text/plain',data:'data:text/plain;base64,ZXhhbXBsZQ=='}));
  await U.tags.tag('rtl-file-item','rtl-file-tag');await U.tags.setValue('rtl-file-item','rtl-file-tag','local','rtl-media');
 },{cloud,file,text});
 const checks=[];
 async function check(surface,loc,expected,direction='rtl'){
  await loc.waitFor();const value=await loc.evaluate(e=>[e.matches('input')?e.value:e.textContent,getComputedStyle(e).direction,e.querySelector('bdi')?.textContent||null,e.querySelector('bdi')?getComputedStyle(e.querySelector('bdi')).direction:null]);assert.equal(value[0],expected);checks.push({surface,expected:direction,actual:value[1]});
  if(!process.env.BASELINE&&expected.endsWith('.txt')) {assert.equal(value[2],'.txt',surface);assert.equal(value[3],'ltr',surface);}
 }
 const go=hash=>p.goto(new URL(hash,base).href,{waitUntil:'domcontentloaded'});
 await go('#/p/rtl-file-item');await check('Local attachment link',p.getByRole('link',{name:file,exact:true}),file);
 await p.getByRole('button',{name:'Choose file for Cloud file',exact:true}).click();
 const choose=p.getByRole('dialog',{name:'OneDrive',exact:true});await check('Cloud folder filename',choose.locator('.cl-label').filter({hasText:name}),name);
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/rtl-cloud-picker.png'});
 await choose.getByRole('button',{name:name+' Link file',exact:true}).click();await choose.waitFor({state:'hidden'});
 await check('Item linked cloud filename',p.locator('.pcl .pfilename').filter({hasText:name}),name);
 await go('#/h/nd');const row=p.locator('.oitem[data-id="rtl-cloud"]');await check('Cloud line filename',row.locator('.cl-label'),name);
 await row.getByRole('button',{name:'Rename '+name,exact:true}).click();const rename=p.getByRole('dialog',{name:'Rename file',exact:true});
 await check('Cloud rename basename',rename.getByRole('textbox',{name:'File name',exact:true}),'مستند (Example 12)');
 await check('Cloud rename extension',rename.getByRole('textbox',{name:'File extension',exact:true}),'txt','ltr');
 await p.keyboard.press('Escape');await rename.waitFor({state:'hidden'});
 assert.equal(await p.evaluate(()=>window.renameCalls),0);
 const popup=c.waitForEvent('page');await row.getByRole('button',{name:'Open '+name,exact:true}).click();
 const view=await popup;await view.waitForURL('**/viewer.html?*');const pre=view.locator('.textview');
 await pre.waitFor();assert.equal(await view.title(),name);assert.equal(await pre.textContent(),text);assert.equal(await pre.evaluate(e=>getComputedStyle(e).unicodeBidi),'plaintext');
 if(process.env.SHOTS)await view.screenshot({path:process.env.SHOTS+'/rtl-text-viewer.png'});
 const failure=checks.filter(c=>c.expected!==c.actual);console.log(JSON.stringify({checks,failure,viewerTextDirection:'per paragraph',exactViewerTitle:true,cloudMutations:0},null,2));
 if(process.env.BASELINE==='1') assert.ok(failure.length>0);else assert.deepEqual(failure,[]);
}finally{await b.close();}
