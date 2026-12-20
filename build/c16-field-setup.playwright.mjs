/* Tag field and option accessibility, synthetic data in a disposable app profile. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE), engine=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390), touch=width<500;
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
assert.equal((await (await fetch(new URL('files.json',base),{cache:'no-store'})).json()).v,process.env.MANIFEST);
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
try{
 const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width,height:850},hasTouch:touch,isMobile:touch&&engine!=='firefox',locale:'ar-SA'});
 await ctx.route('**/*',r=>{const req=r.request(),u=new URL(req.url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&req.method()==='GET'?r.continue():r.abort();});
 await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture-token',exp:Date.now()+3600000}));});
 const p=await ctx.newPage(), errors=[];p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));
 const names={tag:'مشروع Review',field:'الحالة (Review 2026)',other:'Notes ملاحظات',first:'مفتوح (Inbox 2)',second:'Done (تم 3)',value:'ملاحظات (Draft 4)'};
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 await p.evaluate(async n=>{
  const U=Ultima;
  await U.data.save('/tags/c16-field-tag.json',U.format.encode({id:'c16-field-tag',name:n.tag,color:'#0f766e',fields:[{id:'status',name:n.field,type:'options',options:[{id:'open',label:n.first,color:'#2563eb'},{id:'done',label:n.second,color:'#0f766e'}]},{id:'memo',name:n.other,type:'text'}],views:[{id:'list',name:'List',type:'list'}],keepFuture:'untouched'}));
  await U.tree.createFromDraft('c16-field-page',{title:'Sample note'});
  await U.tags.saveData({id:'c16-field-page',tags:['c16-field-tag'],values:{'c16-field-tag':{status:'open',memo:n.value}}});
 },names);
 const stats=el=>el.evaluate(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {dir:e.getAttribute('dir'),direction:s.direction,width:Math.round(r.width),height:Math.round(r.height),centerHits:e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};});
 const shot=async name=>{if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${name}-${engine}-${width}.png`,animations:'disabled'});};
 await p.goto(new URL('#/t/c16-field-tag',base).href);await p.getByRole('button',{name:'Tag settings',exact:true}).first().click();
 const row=p.locator('.fwrap').first(), field=row.getByRole('textbox',{name:'Field name',exact:true});
 const optionA=row.getByRole('textbox',{name:'Option name',exact:true}).first(), optionB=row.getByRole('textbox',{name:'Option name',exact:true}).nth(1);
 const swatch=row.getByRole('button',{name:'Choose color',exact:true}).first(), trash=row.getByRole('button',{name:'Delete option',exact:true}).first(), type=row.getByRole('button',{name:/^Field type/}).first();
 await field.waitFor();assert.equal(await field.inputValue(),names.field);assert.equal(await optionA.inputValue(),names.first);
 const tagData={field:await stats(field),optionA:await stats(optionA),optionB:await stats(optionB),swatch:await stats(swatch),trash:await stats(trash),type:await stats(type)};
 await shot('tag-fields');
 if(!process.env.BASELINE){
  assert.equal(tagData.field.direction,'rtl');assert.equal(tagData.optionA.direction,'rtl');assert.equal(tagData.optionB.direction,'ltr');
  if(touch){
   for(const key of ['swatch','trash','type'])assert.ok(tagData[key].height>=44&&tagData[key].width>=44&&tagData[key].centerHits,JSON.stringify(tagData[key]));
   const fits=await field.evaluate(e=>{const s=getComputedStyle(e),ctx=document.createElement('canvas').getContext('2d');ctx.font=`${s.fontSize} ${s.fontFamily}`;return e.clientWidth>=Math.ceil(ctx.measureText(e.value).width)+parseFloat(s.paddingLeft)+parseFloat(s.paddingRight);});
   if(width<=430)assert.ok(fits,'the reviewed field name must fit at the narrow test width');
   const deleteField=row.getByRole('button',{name:'Delete field',exact:true});
   const [fieldBox,typeBox,deleteBox]=await Promise.all([field.boundingBox(),type.boundingBox(),deleteField.boundingBox()]);
   if(width<=430){assert.ok(fieldBox.y+fieldBox.height<=typeBox.y);assert.ok(typeBox.x+typeBox.width<=deleteBox.x);}
   await field.focus();await p.keyboard.press('Tab');assert.equal(await type.evaluate(e=>document.activeElement===e),true);
   await p.keyboard.press('Tab');assert.equal(await deleteField.evaluate(e=>document.activeElement===e),true);
   const box=await swatch.boundingBox();await p.touchscreen.tap(box.x+3,box.y+box.height/2);
  }else await swatch.click();
  const color=p.getByRole('dialog',{name:'Color',exact:true});await color.waitFor();await p.keyboard.press('Escape');await color.waitFor({state:'hidden'});
  assert.equal(await swatch.evaluate(e=>document.activeElement===e),true);
 }
 await p.goto(new URL('#/p/c16-field-page',base).href);
 const value=p.getByRole('textbox',{name:names.other,exact:true});await value.waitFor();
 const pick=p.getByRole('button',{name:`${names.field}: ${names.first}`,exact:true});await pick.waitFor();
 const fieldLabel=p.locator('.pfname span').filter({hasText:names.field});
 const itemData={label:await stats(fieldLabel),option:await stats(pick.locator('.pkt')),editor:await stats(value)};
 await shot('field-value');
 if(touch)await pick.tap();else await pick.click();
 const options=p.getByRole('dialog',{name:names.field,exact:true});await options.waitFor();
 const second=options.getByRole('button',{name:names.second,exact:true}), first=options.getByRole('button',{name:names.first,exact:true});
 const picker={heading:await stats(options.getByRole('heading',{name:names.field,exact:true})),first:await stats(first.locator('.pkt')),second:await stats(second.locator('.pkt')),hit:await stats(second)};
 await shot('option-picker');
 assert.equal(await p.locator('html').getAttribute('lang'),'en');
 let horizontal=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 assert.ok(horizontal<=1,{width,horizontal});
 if(!process.env.BASELINE){
  assert.equal(itemData.label.direction,'rtl');assert.equal(itemData.option.direction,'rtl');assert.equal(itemData.editor.direction,'rtl');
  assert.equal(picker.heading.direction,'rtl');assert.equal(picker.first.direction,'rtl');assert.equal(picker.second.direction,'ltr');
  if(touch)assert.ok(picker.hit.height>=44&&picker.hit.width>=44);
  assert.equal(await first.getAttribute('aria-current'),'true');
  await p.keyboard.press('Escape');await options.waitFor({state:'hidden'});assert.equal(await pick.evaluate(e=>document.activeElement===e),true);
  if(touch)await pick.tap();else await pick.click();
  if(touch)await second.tap();else await second.click();
  await p.getByRole('button',{name:`${names.field}: ${names.second}`,exact:true}).waitFor();
  const saved=await p.evaluate(async()=>({v:(await Ultima.tags.dataOf('c16-field-page')).values['c16-field-tag'],def:JSON.parse(await Ultima.data.read('/tags/c16-field-tag.json'))}));
  assert.deepEqual(saved.v,{status:'done',memo:names.value});assert.equal(saved.def.keepFuture,'untouched');
 }else{
  assert.equal(tagData.field.direction,'ltr');assert.equal(tagData.optionA.direction,'ltr');
  assert.equal(itemData.label.direction,'ltr');assert.equal(itemData.option.direction,'ltr');assert.equal(picker.heading.direction,'ltr');
  if(touch)assert.ok(tagData.swatch.width<24&&tagData.swatch.height<24);
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({baseline:!!process.env.BASELINE,manifest:process.env.MANIFEST,engine,width,touch,horizontal,tagData,itemData,picker}));
}finally{await browser.close();}
