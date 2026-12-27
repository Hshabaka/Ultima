/* Same-origin tabs and intercepted provider replies; no real account or service is used. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), provider=process.env.PROVIDER||'od', mode=process.env.MODE||'stale';
assert.equal(base.hostname,'127.0.0.1');
assert.ok(['od','dbx'].includes(provider));
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:840}});
 await installPostEnrollmentFixture(c);
 await installLegacyGenerationStub(c);
 const profile={id:'rename-collision-fixture',email:'fixture@example.test'}, point='rename-not-real';
 const old='مستند (Before).txt', first='تسمية أولى (First).txt', second='تسمية ثانية (Second).txt', ownTitle='عنوان مستقل (Own title)';
 const id=provider==='dbx'?'id:'+point:point;
 const state={name:old,rev:'fixture-r1',writes:[]};
 const reply=(r,json)=>r.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
 const metadata=()=>provider==='dbx'?{'.tag':'file',id,name:state.name,size:3,rev:state.rev,path_lower:'/cloud files/'+state.name.toLowerCase()}:{id,name:state.name,size:3,eTag:state.rev,file:{},parentReference:{id:'fixture-folder'}};
 function write(name,pin){state.writes.push({name,pin});state.name=name;state.rev='fixture-r'+(state.writes.length+1);}
 await c.route('**/*',r=>{
  const req=r.request(), u=new URL(req.url()), m=req.method();
  if(u.origin===base.origin&&m==='GET')return r.continue();
  if(provider==='od'&&u.origin==='https://graph.microsoft.com'){
   if(m==='GET'&&u.pathname.endsWith('/special/approot'))return reply(r,{id:'fixture-root',folder:{}});
   if(m==='GET'&&u.pathname.includes('/items/fixture-root:/'))return reply(r,{id:'fixture-folder',folder:{}});
   if(u.pathname.endsWith('/items/'+point)){
    if(m==='GET')return reply(r,metadata());
    if(m==='PATCH'){
     const rev=req.headers()['if-match'];
     if(rev!==state.rev)return r.fulfill({status:412,json:{error:{code:'preconditionFailed'}},headers:{'Access-Control-Allow-Origin':'*'}});
     write(req.postDataJSON().name,rev);return reply(r,metadata());
    }
   }
  }
  if(provider==='dbx'&&u.origin==='https://api.dropboxapi.com'&&m==='POST'){
   if(u.pathname==='/2/users/get_current_account')return reply(r,{account_id:profile.id,email:profile.email,name:{display_name:'Fixture'}});
   if(u.pathname==='/2/files/get_metadata')return reply(r,metadata());
   if(u.pathname==='/2/files/move_v2'){
    const x=req.postDataJSON();assert.equal(x.from_path,id);assert.equal(x.autorename,false);
    write(x.to_path.split('/').at(-1),null);return reply(r,{metadata:metadata()});
   }
  }
  return r.abort();
 });
 await c.addInitScript(({provider,profile})=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'mock-fixture',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(profile));
 },{provider,profile});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async item=>{
  const U=Ultima;await U.tree.createFromDraft('rename-collision',{title:item.name,t:'cloud',cloud:item});await U.cloudUI.remember(item,'Fixture Home');
  // A bare cloud attachment is an outline line; a live tag makes this fixture
  // a real page with an editable title for the independent-title assertion.
  await U.data.save('/tags/rename-fixture.json',U.format.encode({id:'rename-fixture',name:'Fixture',fields:[]}));
  await U.tags.saveData({id:'rename-collision',tags:['rename-fixture'],values:{}});
 },{provider,id,name:old,rev:'older-local-metadata',size:3});
 const home=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(home),b.goto(new URL('#/p/rename-collision',base).href)]);
 if(mode!=='same'){const itemTitle=b.getByRole('textbox',{name:'Page title',exact:true});await itemTitle.fill(ownTitle);await itemTitle.press('Tab');}
 const read=()=>a.evaluate(async()=>{const U=Ultima;return {node:JSON.parse(await U.data.read('/nodes/rename-collision.json')),saved:(await U.data.list('/cloud-links/')).map(r=>JSON.parse(r.content).item)};});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,70));}throw new Error('Expected fixture state did not arrive.');}
 await until(async()=>(await read()).node.title===(mode==='same'?old:ownTitle));await b.goto(home);
 const menu=p=>p.getByRole('dialog',{name:'Rename file',exact:true});
 for(const p of [a,b]){await p.getByRole('button',{name:'Rename '+old,exact:true}).click();await menu(p).waitFor();}
 const input=p=>menu(p).getByRole('textbox',{name:'File name',exact:true});
 await input(a).fill(first.slice(0,-4));await input(b).fill((mode==='same'?first:second).slice(0,-4));
 if(mode==='account'){
  await b.evaluate(provider=>localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'other-fixture',account:{id:'other-fixture',email:'other@example.test'},exp:Date.now()+3600000})),provider);
  await menu(a).getByRole('button',{name:'Rename',exact:true}).click();
  await menu(a).getByText('The cloud account changed.',{exact:false}).waitFor();
  assert.deepEqual(state.writes,[]);assert.equal((await read()).node.cloud.name,old);
  console.log(JSON.stringify({mode,provider,writes:0,passed:true,syntheticOnly:true}));
 }else{
 if(mode==='same'){
  await Promise.all([a,b].map(async p=>{await menu(p).getByRole('button',{name:'Rename',exact:true}).click();await menu(p).waitFor({state:'hidden'});}));
  await until(async()=>(await read()).node.cloud.name===first);
 }else{
  await menu(a).getByRole('button',{name:'Rename',exact:true}).click();await menu(a).waitFor({state:'hidden'});
  await until(async()=>(await read()).node.cloud.name===first);
  await menu(b).getByRole('button',{name:'Rename',exact:true}).click();
  const review=menu(b).getByRole('button',{name:'Review current name',exact:true});await review.waitFor();
  const shown=menu(b).locator('.cl-error > bdi');
  assert.deepEqual(await shown.evaluate(e=>[e.textContent,getComputedStyle(e).direction,e.querySelector('bdi').textContent,getComputedStyle(e.querySelector('bdi')).direction]),[first,'rtl','.txt','ltr']);
  assert.equal(state.writes.length,1);assert.equal((await read()).node.cloud.name,first);
  if(process.env.SHOTS)await b.screenshot({path:process.env.SHOTS+`/rename-collision-${provider}.png`,animations:'disabled'});
  await review.click();assert.equal(await input(b).inputValue(),second.slice(0,-4));
  await menu(b).getByText('Your typed name is still here.',{exact:false}).waitFor();
  if(process.env.SHOTS)await b.screenshot({path:process.env.SHOTS+`/rename-reviewed-${provider}.png`,animations:'disabled'});
  await menu(b).getByRole('button',{name:'Rename',exact:true}).click();await menu(b).waitFor({state:'hidden'});
  await until(async()=>(await read()).node.cloud.name===second);
 }
 const final=await read();assert.equal(final.node.title,mode==='same'?state.name:ownTitle);assert.equal(final.node.cloud.name,state.name);assert.equal(final.saved[0].name,state.name);
 assert.deepEqual(state.writes.map(w=>w.pin),mode==='same'?[provider==='od'?'fixture-r1':null]:provider==='od'?['fixture-r1','fixture-r2']:[null,null]);
 console.log(JSON.stringify({mode,provider,writes:state.writes.length,passed:true,syntheticOnly:true}));
 }
}finally{await browser.close();}
