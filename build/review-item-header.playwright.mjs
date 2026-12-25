/* Local synthetic data only; all provider requests blocked. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 for(const [theme,width] of [['night',390],['night',320],['light',390],['dark',390],['oled',390],['night',1200]]) {
  const ctx=await browser.newContext({viewport:{width,height:820},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await ctx.addInitScript(theme=>{localStorage.setItem('ultima.theme',theme);localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));localStorage.setItem('ultima.fshade.demo-task','0');},theme);
  const p=await ctx.newPage(), errors=[];p.setDefaultTimeout(5500);p.on('pageerror',err=>errors.push(err.message));
  await p.goto(base.href);await p.locator('#signin.on').waitFor();
  await p.evaluate(async()=>{
   const U=Ultima;
   await U.data.save('/home-tabs.json',U.format.encode({tabs:[{id:'nd',name:'Not defined',order:0},{id:'work',name:'Work',order:1}]}));
   await U.data.save('/tags/demo-project.json',U.format.encode({id:'demo-project',name:'Project',color:'#9574e0',task:true,fields:[{id:'note',name:'Notes',type:'text'}],views:[{id:'list',name:'List',type:'list'}]}));
   await U.data.save('/tags/demo-client.json',U.format.encode({id:'demo-client',name:'Client',color:'#549f8b',fields:[]}));
   await U.tree.createFromDraft('demo-parent',{title:'Campaigns',tab:'work'});
   await U.tree.createFromDraft('demo-task',{title:'Launch plan',parent:'demo-parent',cb:1});
   await U.tree.createFromDraft('demo-child',{title:'Draft the announcement',parent:'demo-task'});
   await U.tree.createFromDraft('demo-leaf',{title:'Outline the key dates',parent:'demo-child'});
   await U.tags.saveData({id:'demo-task',tags:['demo-project'],values:{'demo-project':{note:'Confirm timing with the team.'}}});
   U.go('p/demo-parent');
  });
  await p.waitForURL('**/#/p/demo-parent');await p.locator('.ptitle').waitFor();
  await p.evaluate(()=>Ultima.go('p/demo-task'));
  await p.waitForURL('**/#/p/demo-task');await p.getByRole('textbox',{name:'Page title'}).waitFor();
  const header=p.locator('#hbar'), title=header.getByRole('textbox',{name:'Page title'}), fields=header.getByRole('button',{name:'Fields',exact:true});
  await fields.waitFor();
  assert.equal(await title.inputValue(),'Launch plan');
  const body=p.locator('.ipbody'), first=body.locator('.plabel');
  assert.equal(await body.getByRole('textbox',{name:'Page title'}).count(),0);
  assert.equal(await header.getByRole('checkbox',{name:'Done'}).count(),1);
  for(const name of ['Back','Delete page','Add tag','Alerts'])await header.getByRole('button',{name,exact:true}).first().waitFor();
  await header.locator('#signin.on').waitFor();
  assert.equal(await fields.getAttribute('aria-expanded'),'false');
  assert.equal(await body.getByRole('textbox',{name:'Notes',exact:true}).isVisible(),false);
  const geo=await header.evaluate(h=>{const s=e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,!!e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))]};return {header:s(h),title:s(h.querySelector('.ptitle')),actions:[...h.querySelectorAll('.item-actions button,.addtag,#hright button')].map(s),theme:document.documentElement.dataset.theme,titleFits:(()=>{const e=h.querySelector('.ptitle'),s=getComputedStyle(e),c=document.createElement('canvas').getContext('2d');c.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;return [e.clientWidth,c.measureText(e.value).width,parseFloat(s.paddingLeft)+parseFloat(s.paddingRight),c.font];})()};});
  assert.equal(geo.theme||'light',theme);assert.ok(geo.actions.every(a=>a[4]&&a[0]>=0&&a[2]<=width));
  assert.ok(Math.round(geo.title[2]-geo.title[0])>=(width===320?40:54),JSON.stringify(geo));
  assert.ok(geo.titleFits[0]>=Math.ceil(geo.titleFits[1]+geo.titleFits[2]),JSON.stringify(geo));
  if(width<500){
   assert.equal(geo.header[3],78);
   assert.ok(geo.actions.slice(0,-2).every(rect=>rect[1]>=44));
   assert.ok(geo.actions.slice(-2).every(rect=>rect[1]===0&&rect[3]===44));
  }
  if(process.env.SHOTS&&((theme==='night'&&width!==320)||theme==='light'))await p.screenshot({path:`${process.env.SHOTS}/ultima-header-${theme}-${width}-closed.png`});
  const account=header.locator('#signin');
  const target=await account.boundingBox(), face=await account.locator('.account-face').boundingBox();
  assert.equal(target.width,44);assert.equal(target.height,44);assert.ok(face.width>=24&&face.width<=target.width&&face.height<=target.height);
  assert.equal(await account.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.left+3,r.top+r.height/2));}),true);
  const click=el=>width<500?el.tap():el.click();
  await click(fields);assert.equal(await fields.getAttribute('aria-expanded'),'true');
  const edit=body.getByRole('textbox',{name:'Notes',exact:true});await edit.waitFor();
  assert.ok((await edit.boundingBox()).y<(await first.boundingBox()).y);
  if(process.env.SHOTS&&theme==='night'&&width===390)await p.screenshot({path:`${process.env.SHOTS}/ultima-header-${theme}-${width}-open.png`});
  await edit.fill('Local fixture edit');await edit.press('Tab');
  await p.waitForFunction(async()=> (await Ultima.tags.dataOf('demo-task')).values['demo-project'].note==='Local fixture edit');
  await title.fill('Edited launch plan');await title.press('Enter');
  await p.waitForFunction(async()=> (await Ultima.tree.load()).get('demo-task').title==='Edited launch plan');
  await click(header.getByRole('checkbox',{name:'Done'}));
  await p.waitForFunction(async()=> (await Ultima.tree.load()).get('demo-task').cb===2);
  await click(header.getByRole('button',{name:'Delete page',exact:true}));
  await p.getByRole('dialog',{name:'Delete page'}).getByRole('button',{name:'Cancel',exact:true}).click();
  assert.ok(await p.evaluate(async()=> !(await Ultima.tree.load()).get('demo-task').deleted));
  await click(header.getByRole('button',{name:'Back',exact:true}));
  await p.waitForURL('**/#/p/demo-parent');
  await p.waitForFunction(()=>document.querySelector('#hbar .ptitle')?.value==='Campaigns');
  assert.equal(await header.getByRole('checkbox',{name:'Done'}).count(),0);
  await p.evaluate(()=>Ultima.go('search'));await p.locator('#pathbox input[aria-label="Search"]').waitFor();
  await header.locator('.item-tools').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);console.log({theme,width,title:geo.title,header:geo.header});
  await ctx.close();
 }
}finally{await browser.close();}
