/* Historical baseline only: point BASE at preview f8f6a1c6e5 to reproduce pre-fix behavior. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE);assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
const shots=process.env.SHOTS;
try{
 for(const collision of [false,true]){
  const c=await browser.newContext({viewport:{width:390,height:820},reducedMotion:'reduce',serviceWorkers:'block'});
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(13000);
  await a.goto(base.href);await a.evaluate(()=>{
   const identity={id:'account-a-synthetic',email:'afake@example.invalid'};
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'a-fake',account:identity,exp:Date.now()+3600000}));
   localStorage.setItem('ultima.od.account',JSON.stringify(identity));
   localStorage.setItem('ultima.theme','night');localStorage.setItem('ultima.zoom','110');
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
   localStorage.setItem('ultima.tasks.filter.v2',JSON.stringify({status:'open',due:'all',source:'home:fixture-shared'}));
   localStorage.setItem('ultima.searchRecent',JSON.stringify(['A private sample query']));
  });
  await a.reload({waitUntil:'domcontentloaded'});await a.locator('#signin.on').waitFor();
  await a.evaluate(async()=>{
   const U=Ultima;
   const save=(path,x)=>U.data.save(path,U.format.encode(x));
   await save('/home-tabs.json',{tabs:[{id:'fixture-shared',name:'A private tab',order:0}]});
   await save('/nodes/a-fixture.json',{id:'a-fixture',title:'Synthetic A task',tab:'fixture-shared',cb:1});
   await U.store.addQueue({nid:'a-fixture',data:'data:audio/webm;base64,QUJD'});
  });
  await b.goto(new URL('#/tasks',base).href);await b.getByText('Synthetic A task',{exact:true}).waitFor();
  await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();
  await a.getByRole('button',{name:'Log out',exact:true}).click();const dialog=a.getByRole('dialog',{name:'Log out',exact:true});await dialog.waitFor();
  assert.match(await dialog.innerText(),/1 recording\(s\)/);
  await dialog.getByRole('button',{name:'Stay logged in',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.ok(await a.evaluate(async()=>!!(await Ultima.tree.load()).get('a-fixture')));
  await a.locator('#signin').click();await a.getByRole('button',{name:'Settings',exact:true}).click();await a.getByRole('button',{name:'Log out',exact:true}).click();
  await dialog.getByRole('button',{name:'Log out anyway',exact:true}).click();
  for(const p of [a,b]) await p.waitForFunction(()=>!Ultima.session.signedIn()&&!document.querySelector('#signin').classList.contains('on'));
  assert.equal(await b.getByText('Synthetic A task',{exact:true}).count(),0);
  const state=await a.evaluate(async()=>{const U=Ultima;return {a:!!(await U.tree.load()).get('a-fixture'),queued:(await U.store.logoutState()).recordings,theme:localStorage.getItem('ultima.theme'),zoom:localStorage.getItem('ultima.zoom'),recent:JSON.parse(localStorage.getItem('ultima.searchRecent'))};});
  assert.deepEqual(state,{a:false,queued:0,theme:'night',zoom:'110',recent:['A private sample query']});
  await a.evaluate(async collision=>{
   const U=Ultima,identity={id:'account-b-synthetic',email:'bfake@example.invalid'};
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'b-fake',account:identity,exp:Date.now()+3600000}));
   localStorage.setItem('ultima.od.account',JSON.stringify(identity));
   const id=collision?'fixture-shared':'fixture-b';
   await U.data.save('/home-tabs.json',U.format.encode({tabs:[{id,name:'B current tab',order:0},{id:'b-other',name:'B other tab',order:1}]}));
   await U.data.save('/nodes/b-fixture.json',U.format.encode({id:'b-fixture',title:'Synthetic B task',tab:id,cb:1}));
   await U.data.save('/nodes/b-other.json',U.format.encode({id:'b-other',title:'B unrelated task',tab:'b-other',cb:1}));
  },collision);
  await a.goto(new URL('#/tasks',base).href);await a.getByText('Synthetic B task',{exact:true}).waitFor();
  assert.equal(await a.getByText('B unrelated task',{exact:true}).count(),collision?0:1);
  assert.equal(await a.getByRole('button',{name:collision?'From: B current tab':'From: Everywhere',exact:true}).count(),1);
  if(shots&&collision)await a.screenshot({path:shots+'/account-b-reused-source.png',animations:'disabled'});
  await a.goto(new URL('#/search',base).href);await a.getByText('A private sample query',{exact:true}).waitFor();
  if(shots&&collision)await a.screenshot({path:shots+'/account-b-search-recents.png',animations:'disabled'});
  console.log(JSON.stringify({collision,workspaceAndRecordingCleared:true,otherTabSignOut:true,preferencePreserved:true,searchHistoryCarries:true,sourceCarries:collision}));await c.close();
 }
}finally{await browser.close();}
