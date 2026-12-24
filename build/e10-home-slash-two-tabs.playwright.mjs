/* Actual Home slash blocks: a deleted tab must not silently receive a newly styled draft. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), route=process.env.ROUTE||'compact', block=process.env.BLOCK||'heading';
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820},locale:'ar-SA'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const old='المصدر (Old)', next='الوجهة (New)', title='مسودة عنوان (Draft)';
 await a.evaluate(async names=>{await Ultima.home.editTabs(t=>t.splice(0,t.length,{id:'block-old',name:names[0],order:0},{id:'block-new',name:names[1],order:1}));},[old,next]);
 const full=new URL('#/h/block-old',base).href;
 await Promise.all([a.goto(full),z.goto(route==='full'?full:base.href)]);
 if(process.env.BASELINE!=='1')await z.locator('#dock-composer').waitFor();
 if(route!=='full'){await z.locator('.abgo').click();await z.getByRole('group',{name:'Choose where the line goes'}).getByRole('button',{name:old,exact:true}).click();}
 const composer=z.getByRole('textbox',{name:route==='full'?'Add a line to this tab':'Add a line to the selected tab'});await composer.fill(title);
 await z.locator('.addbar').getByRole('button',{name:'Blocks',exact:true}).click();
 const option=z.getByRole('option',{name:block==='heading'?'Heading':'Text',exact:true});await option.waitFor();
 await a.locator('#signin.on').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.locator('button[data-tab="view"]').click();
 await a.getByRole('button',{name:'Delete '+old,exact:true}).click();await a.getByRole('dialog',{name:'Delete tab'}).getByRole('button',{name:'Delete',exact:true}).click();
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected storage state not reached.');}
 await until(()=>a.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.every(t=>t.id!=='block-old')));
 await option.click();
 const summarize=n=>[n.tab,block==='heading'?n.t:n.fl?.[0]?.type];
 const expectedBlock=block==='heading'?'h':'text';
 const rows=()=>a.evaluate(async title=>(await Ultima.data.list('/nodes/')).map(r=>JSON.parse(r.content)).filter(n=>n.title===title),title);
 if(process.env.BASELINE==='1'){
  await until(async()=>(await rows()).length===1);assert.deepEqual((await rows()).map(summarize),[['block-old',expectedBlock]]);
 }else{
  const review=z.getByRole('button',{name:'Review Home destination',exact:true});await review.waitFor();assert.deepEqual(await rows(),[]);
  await review.click();const modal=z.getByRole('dialog',{name:'Choose where to save the draft',exact:true});await modal.getByText(title,{exact:true}).waitFor();
  assert.equal(await modal.getByText(title,{exact:true}).evaluate(e=>getComputedStyle(e).direction),'rtl');
  if(process.env.SHOTS)await z.screenshot({path:process.env.SHOTS+`/home-slash-${route}-reassign.png`,animations:'disabled'});
  if(process.env.RENAME==='1'){
   const renamed='وجهة أحدث (Now)', field=a.getByRole('textbox',{name:'Tab name',exact:true});
   await field.fill(renamed);await field.press('Tab');
   await until(()=>a.evaluate(async value=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs[0].name===value,renamed));
   await modal.getByRole('button',{name:next,exact:true}).click();
   await z.getByText('The selected Home tab changed again.',{exact:false}).waitFor();assert.deepEqual(await rows(),[]);
   await review.click();await modal.getByRole('button',{name:renamed,exact:true}).click();
  }else await modal.getByRole('button',{name:next,exact:true}).click();
  await until(async()=>(await rows()).length===1);assert.deepEqual((await rows()).map(summarize),[['block-new',expectedBlock]]);
 }
 console.log(JSON.stringify({route,block,renamed:process.env.RENAME==='1',baseline:process.env.BASELINE==='1',passed:true}));
}finally{await b.close();}
