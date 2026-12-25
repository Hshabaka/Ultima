/* C16 remaining Alerts and Bin: synthetic mixed-direction titles and real touch targets. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE);assert.equal(base.hostname,'127.0.0.1');
const engineName=process.env.ENGINE||'chromium', e={chromium,firefox,webkit}[engineName];
const browser=await e.launch(engineName==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const label='مشروع Ultima خطة';
const deleted='مسودة Ultima محفوظة';
try{
 for(const width of [320,390,1280]){
  const touch=width<600;
  const ctx=await browser.newContext({viewport:{width,height:820},hasTouch:touch,isMobile:touch&&engineName!=='firefox',serviceWorkers:'block',reducedMotion:'reduce'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await ctx.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'c16-fixture',exp:Date.now()+3600000}));
   window.Notification=class{static permission='default';static requestPermission(){throw Error('Test does not request OS permission');}};
  });
  const p=await ctx.newPage();p.setDefaultTimeout(8000);await p.goto(base.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(async({label,deleted})=>{
   const U=Ultima;const add=(dir,id,doc)=>U.data.save('/'+dir+'/'+id+'.json',U.format.encode({id,...doc}));
   await add('nodes','c16-alert',{title:label,cb:1,order:1});
   await add('nodes','c16-trash',{title:deleted,order:2});
   await U.tree.remove('c16-trash');
   await add('tags','c16-dates',{name:'فريق Team',fields:[{id:'due',name:'ميعاد Due',type:'date'}]});
   await add('tagdata','c16-alert',{tags:['c16-dates'],values:{'c16-dates':{due:U.fields.today()+'T09:00','due~r':'at','due~p':'day'}}});
   await U.alerts.refresh();
  },{label,deleted});
  const bell=p.locator('#bellbtn');await bell.click();
  const dialog=p.getByRole('dialog',{name:'Alerts',exact:true});await dialog.waitFor();
  await dialog.locator('.alr .alt b').filter({hasText:label}).waitFor();
  await p.evaluate(()=>Ultima.alerts.refresh());
  await dialog.locator('.alo').waitFor({state:'visible'});
  const getDir=loc=>loc.evaluate(el=>[el.getAttribute('dir'),getComputedStyle(el).direction]);
  const measure=loc=>loc.evaluate(el=>{const r=el.getBoundingClientRect();return {width:r.width,height:r.height,scroll:document.documentElement.scrollWidth,view:document.documentElement.clientWidth};});
  const alerts=await dialog.evaluate(el=>{
   const find=sel=>el.querySelector(sel), measure=el=>{
    const r=el.getBoundingClientRect();return {width:r.width,height:r.height,scroll:document.documentElement.scrollWidth,view:document.documentElement.clientWidth};
   };
   const title=find('.alr .alt b');
   return {alertTitleDir:[title.getAttribute('dir'),getComputedStyle(title).direction],openRect:measure(find('.alo')),
    dismissRect:measure(find('.ald')),closeRect:measure(find('.alx:not(.alperm)')),tooltip:el.querySelectorAll('.alt bdi').length};
  });
  const {alertTitleDir,openRect,dismissRect,closeRect,tooltip}=alerts;
  if(process.env.SHOTS&&width===390)await p.screenshot({path:process.env.SHOTS+'/c16-alerts-'+engineName+(process.env.CANDIDATE?'-candidate':'-baseline')+'.png'});
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();
  await p.getByRole('button',{name:'Delete',exact:true}).click();
  const row=p.locator('.brow').filter({hasText:deleted});await row.waitFor();
  const restore=row.getByRole('button',{name:'Restore',exact:true});
  const trashDir=await getDir(row.locator('.bt'));
  const restoreRect=await measure(restore);
  const removeRect=await measure(row.getByRole('button',{name:'Delete forever',exact:true}));
  const restoreDescription=await restore.evaluate(el=>document.getElementById(el.getAttribute('aria-describedby'))?.textContent||null);
  if(process.env.SHOTS&&width===390)await p.screenshot({path:process.env.SHOTS+'/c16-bin-'+engineName+(process.env.CANDIDATE?'-candidate':'-baseline')+'.png'});
  console.log(JSON.stringify({engineName,width,touch,alertTitleDir,openRect,dismissRect,closeRect,tooltip,trashDir,restoreRect,removeRect,restoreDescription}));
  if(process.env.CANDIDATE){
   assert.deepEqual(alertTitleDir,['auto','rtl']);assert.equal(tooltip,2);
   assert.deepEqual(trashDir,['auto','rtl']);assert.equal(restoreDescription,deleted);
   if(touch)for(const r of [openRect,dismissRect,closeRect,restoreRect,removeRect]){assert.ok(r.width>=44&&r.height>=44);assert.equal(r.scroll,r.view);}
   if(touch)await restore.tap();else await restore.click();
   await p.waitForFunction(async()=>!JSON.parse(await Ultima.data.read('/nodes/c16-trash.json')).deleted);
  }
  await ctx.close();
 }
}finally{await browser.close();}
