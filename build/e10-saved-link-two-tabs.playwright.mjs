/* Saved-link cleanup is conditional on the exact row reviewed in the live picker. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE), provider=process.env.PROVIDER||'od', mode=process.env.MODE||'stale';
assert.equal(base.hostname,'127.0.0.1');
assert.ok(['od','dbx'].includes(provider));
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 const who={id:'saved-pick-fixture',email:'fixture@example.test'};
 await c.route('**/*',r=>{const p=r.request(),u=new URL(p.url());if(u.origin===base.origin&&p.method()==='GET')return r.continue();
  if(provider==='dbx'&&u.origin==='https://api.dropboxapi.com'&&u.pathname==='/2/users/get_current_account'&&p.method()==='POST')return r.fulfill({json:{account_id:who.id,email:who.email,name:{display_name:'Fixture'}},headers:{'Access-Control-Allow-Origin':'*'}});
  return r.abort();});
 await c.addInitScript(({provider,who})=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'mock-fixture',account:who,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(who));
 },{provider,who});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const item={provider,id:(provider==='dbx'?'id:':'')+'saved-link-not-real',name:'مستند (Link 12).txt',size:3,rev:'fixture-version'};
 const place='مجلد سابق (Earlier)', newer='مجلد أحدث (Newer)';
 await a.evaluate(async ({item,place,newer,mode})=>{
  const U=Ultima;
  await U.tree.createFromDraft('saved-pick-plain',{title:'Fixture text'});
  await U.tree.createFromDraft('saved-pick-parent',{title:newer});
  await U.tree.createFromDraft('saved-pick-new',{title:item.name,parent:'saved-pick-parent',t:'cloud',cloud:item});
  await U.cloudUI.remember(item,place);
  U.cloudFiles.list=async()=>[];
  U.cloudFiles.metadata=async (file,check)=>{
   check();
   if(mode==='stale')await new Promise(resolve=>{window.pickWaiting=true;window.releasePick=resolve;});
   check();
   if(mode==='link')return file;
   const err=Error('Fixture not found');err.kind='notfound';throw err;
  };
 },{item,place,newer,mode});
 const name=provider==='dbx'?'Dropbox':'OneDrive', home=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(home),b.goto(new URL('#/p/saved-pick-parent',base).href)]);
 const text=a.locator('.oitem[data-id="saved-pick-plain"] textarea.ltxt');
 await text.fill('Fixture text /');await a.getByRole('option',{name,exact:true}).click();
 const pick=a.getByRole('dialog',{name,exact:true});
 await pick.getByRole('button',{name:'Saved links',exact:true}).click();
 const button=pick.getByRole('button',{name:item.name+' Last linked in '+place,exact:true});await button.waitFor();
 assert.deepEqual(await button.locator('.cl-detail bdi').evaluate(e=>[e.textContent,getComputedStyle(e).direction]),[place,'rtl']);
 assert.deepEqual(await button.locator('.cl-label').evaluate(e=>[e.textContent,getComputedStyle(e).direction,e.querySelector('bdi').textContent,getComputedStyle(e.querySelector('bdi')).direction]),[item.name,'rtl','.txt','ltr']);
 const read=()=>a.evaluate(async()=> (await Ultima.data.list('/cloud-links/')).map(r=>({version:r.v,content:JSON.parse(r.content)})));
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected fixture state did not arrive.');}
 await button.click();
 if(mode==='stale'){
  await a.waitForFunction(()=>window.pickWaiting===true);
  await b.locator('.seldot[data-id="saved-pick-new"]').click();await b.getByRole('button',{name:'Delete selected lines',exact:true}).click();
  await b.getByRole('dialog',{name:'Delete cloud file',exact:true}).getByRole('button',{name:/Remove line only/}).click();
  await until(async()=>(await read())[0].content.place.includes(newer));
  const latest=await read();await a.evaluate(()=>window.releasePick());
  await pick.getByText('The saved link changed and was kept.',{exact:false}).waitFor();assert.deepEqual(await read(),latest);
  if(process.env.SHOTS)await a.screenshot({path:`${process.env.SHOTS}/saved-pick-${provider}-stale.png`,animations:'disabled'});
 }else if(mode==='fresh-notfound'){
  await pick.getByText('Cloud file not found. The saved link was removed.',{exact:true}).waitFor();assert.deepEqual(await read(),[]);
 }else{
  await pick.waitFor({state:'hidden'});
  await a.getByRole('button',{name:'Open '+item.name,exact:true}).waitFor();
  assert.equal((await read())[0].content.item.id,item.id);
 }
 console.log(JSON.stringify({provider,mode,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
