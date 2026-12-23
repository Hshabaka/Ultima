/* The full logout boundary, with synthetic logins and no provider requests. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE);assert.equal(base.hostname,'127.0.0.1');
const engine=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390);
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const opt={viewport:{width,height:820},reducedMotion:'reduce',serviceWorkers:'block'};
const recent='Synthetic A dismissed search';
const typed='Synthetic A current search';
const old='Synthetic A earlier search';
const route=(p,path)=>p.goto(new URL('#/'+path,base).href,{waitUntil:'domcontentloaded'});
const auth=(p,account)=>p.evaluate(id=>{
 const identity={id,email:`${id}@example.invalid`};
 localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:identity,exp:Date.now()+3600000}));
 localStorage.setItem('ultima.od.account',JSON.stringify(identity));
},account);
const settings=async p=>{await p.locator('#signin').click();await p.getByRole('button',{name:'Settings',exact:true}).click();};
const type=(p,text)=>p.evaluate(text=>{const i=Ultima.searchInput;i.value=text;i.dispatchEvent(new Event('input'));},text);
const stored=p=>p.evaluate(()=>({v2:JSON.parse(localStorage.getItem('ultima.tasks.filter.v2')),legacy:JSON.parse(localStorage.getItem('ultima.tasks.filter')),recent:JSON.parse(localStorage.getItem('ultima.searchRecent')),theme:localStorage.getItem('ultima.theme'),zoom:localStorage.getItem('ultima.zoom'),generation:localStorage.getItem('ultima.searchHistoryEpoch')}));
const shot=async(p,label)=>{if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${engine}-${width}-${label}.png`,animations:'disabled'});};
try{
 for(const flavor of (process.env.FLAVORS||'tab,tag,builtin,legacy-only').split(',').filter(Boolean)){
  const c=await browser.newContext(opt);
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  const a=await c.newPage(), b=await c.newPage(), t=await c.newPage();
  for(const p of [a,b,t])p.setDefaultTimeout(18000);
  await a.goto(base.href,{waitUntil:'domcontentloaded'});await auth(a,'account-a-synthetic');
  const current=flavor==='builtin'?'home:tasks':flavor==='tag'?'tag:fixture-shared':'home:fixture-shared';
  await a.evaluate(({current,recent,flavor})=>{
   localStorage.setItem('ultima.theme','night');localStorage.setItem('ultima.zoom','110');
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   if(flavor!=='legacy-only')localStorage.setItem('ultima.tasks.filter.v2',JSON.stringify({status:'open',due:'nodate',source:current}));
   localStorage.setItem('ultima.tasks.filter',JSON.stringify({status:'open',due:'nodate',source:flavor==='legacy-only'?'tab:A private tab':'tag:legacy-fixture'}));
   localStorage.setItem('ultima.searchRecent',JSON.stringify([recent]));
  },{current,recent,flavor});
  await a.reload({waitUntil:'domcontentloaded'});await a.locator('#signin.on').waitFor();
  await a.evaluate(async()=>{
   const U=Ultima, save=(p,x)=>U.data.save(p,U.format.encode(x));
   await save('/home-tabs.json',{tabs:[{id:'fixture-shared',name:'A private tab',order:0}]});
   await save('/nodes/a-fixture.json',{id:'a-fixture',title:'Synthetic A task',tab:'fixture-shared',cb:1});
   await U.store.addQueue({nid:'a-fixture',data:'data:audio/webm;base64,QUJD'});
  });
  // Keep the legacy variant from opening Tasks at all, so its fallback reaches logout untouched.
  if(flavor==='tab'){await route(t,'tasks');await t.getByText('Synthetic A task',{exact:true}).waitFor();}
  await route(b,'search');await b.getByText(recent,{exact:true}).waitFor();
  await type(b,old);assert.equal(await b.evaluate(()=>history.state.searchQuery),old);
  await route(b,'home');await route(b,'search');await b.getByText(recent,{exact:true}).waitFor();await type(b,typed);
  assert.equal(await b.evaluate(()=>history.state.searchQuery),typed);
  await settings(a);await a.getByRole('button',{name:'Log out',exact:true}).click();
  const dialog=a.getByRole('dialog',{name:'Log out',exact:true});await dialog.waitFor();
  assert.match(await dialog.innerText(),/1 recording\(s\)/);
  let before=await stored(a);
  await dialog.getByRole('button',{name:'Stay logged in',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.deepEqual(await stored(a),before);assert.equal(await b.evaluate(()=>Ultima.searchInput.value),typed);
  assert.ok(await a.evaluate(async()=>!!(await Ultima.tree.load()).get('a-fixture')));
  await settings(a);await a.getByRole('button',{name:'Log out',exact:true}).click();
  await dialog.getByRole('button',{name:'Log out anyway',exact:true}).click();
  for(const p of (flavor==='tab'?[a,b,t]:[a,b]))await p.waitForFunction(()=>!Ultima.session.signedIn()&&!document.querySelector('#signin').classList.contains('on'));
  await b.waitForFunction(()=>Ultima.searchInput.value==='');
  assert.equal(await b.getByText(recent,{exact:true}).count(),0);
  await b.goBack({waitUntil:'domcontentloaded'});await b.goBack({waitUntil:'domcontentloaded'});// Browser history across the logout boundary.
  assert.equal(await b.evaluate(()=>Ultima.searchInput?.value), '');
  const after=await stored(a);
  const generic={status:'open',due:'nodate',source:'all'};
  assert.deepEqual(after.v2,flavor==='legacy-only'?null:flavor==='builtin'?{...generic,source:'home:tasks'}:generic);
  assert.deepEqual(after.legacy,generic);assert.equal(after.recent,null);assert.ok(after.generation);
  assert.equal(after.theme,'night');assert.equal(after.zoom,'110');
  assert.equal(await a.evaluate(async()=>!!(await Ultima.tree.load()).get('a-fixture')),false);
  assert.equal(await a.evaluate(async()=>(await Ultima.store.logoutState()).recordings),0);
  if(flavor==='tab'){
   assert.equal(await t.getByText('Synthetic A task',{exact:true}).count(),0);
   await auth(a,'account-b-synthetic');
   await a.evaluate(async()=>{
    const U=Ultima, save=(p,x)=>U.data.save(p,U.format.encode(x));
    await save('/home-tabs.json',{tabs:[{id:'fixture-shared',name:'B reused tab',order:0},{id:'b-other',name:'B other tab',order:1}]});
    await save('/nodes/b-fixture.json',{id:'b-fixture',title:'Synthetic B task',tab:'fixture-shared',cb:1});
    await save('/nodes/b-other.json',{id:'b-other',title:'B unrelated task',tab:'b-other',cb:1});
   });
   await route(a,'tasks');await a.getByText('B unrelated task',{exact:true}).waitFor();
   assert.equal(await a.getByRole('button',{name:'From: Everywhere',exact:true}).count(),1);
   await shot(a,'tasks-after');
   await route(a,'search');await a.waitForFunction(()=>Ultima.searchInput.value==='');
   assert.equal(await a.getByText(recent,{exact:true}).count(),0);await shot(a,'search-after');
  }
  if(flavor==='builtin'){
   await auth(a,'account-b-synthetic');await route(a,'tasks');
   await a.getByRole('button',{name:'From: Tasks',exact:true}).waitFor();
  }
  console.log(JSON.stringify({engine,width,flavor,cancelPreserves:true,fullLogoutClears:true,backNavigationProtects:true,devicePrefsPreserved:true}));
  await c.close();
 }
 if(process.env.SKIP_DISCONNECT!=='1'){
 const c=await browser.newContext(opt);
 let revoke=0;
 await c.route('**/*',r=>{
  const url=new URL(r.request().url());
  if(url.origin===base.origin&&r.request().method()==='GET')return r.continue();
  if(url.hostname==='api.dropboxapi.com'&&url.pathname==='/2/auth/token/revoke'){revoke++;return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'}});}
  return r.abort();
 });
 const a=await c.newPage();await a.goto(base.href,{waitUntil:'domcontentloaded'});await auth(a,'mock-active-onedrive');
 await a.evaluate(recent=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.dbx.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
  localStorage.setItem('ultima.dbx.account',JSON.stringify({id:'mock-disposable',email:'mock@example.invalid'}));
  localStorage.setItem('ultima.tasks.filter.v2',JSON.stringify({status:'all',due:'later',source:'tag:saved-fixture'}));
  localStorage.setItem('ultima.searchRecent',JSON.stringify([recent]));
 },recent);
 await a.reload();await a.locator('#signin.on').waitFor();const state=await stored(a);
 await settings(a);await a.locator('.provider-row').filter({hasText:'Dropbox'}).getByRole('button',{name:'Disconnect',exact:true}).click();
 const confirm=a.getByRole('dialog',{name:/^Disconnect /});if(await confirm.isVisible())await confirm.getByRole('button',{name:'Disconnect',exact:true}).click();
 await a.waitForFunction(()=>Ultima.session.active().length===1);
 assert.deepEqual(await stored(a),state);assert.equal(revoke,1);
 console.log(JSON.stringify({engine,width,singleOfTwoProvidersDisconnectPreserves:true}));
 await c.close();
 }
}finally{await browser.close();}
