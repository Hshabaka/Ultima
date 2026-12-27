/* Upload picker, mock provider session and concurrent Home/account changes in two actual tabs. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE), provider=process.env.PROVIDER||'od', mode=process.env.MODE||'destination';
assert.equal(base.hostname,'127.0.0.1');
assert.ok(['od','dbx'].includes(provider));
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820}});
 await installPostEnrollmentFixture(c);
 const profile={id:'upload-fixture',email:'fixture@example.test'}, earlier='وسم سابق (Old)', newer='مكان أحدث (New)', file='مستند (Upload).txt', bytes=Buffer.from('Synthetic upload only.');
 const item={provider,id:(provider==='dbx'?'id:':'')+'upload-not-real',name:file,rev:'fixture-r1',size:bytes.length};
 const writes=[];
 let markGate, resumeGate;
 const reached=new Promise(resolve=>{markGate=resolve;});
 const resume=new Promise(resolve=>{resumeGate=resolve;});
 const reply=(r,json,status=200)=>r.fulfill({json,status,headers:{'Access-Control-Allow-Origin':'*'}});
 async function complete(r){
  if(mode==='completed-account'){markGate();await resume;}
  assert.deepEqual(r.request().postDataBuffer(),bytes);writes.push(r.request().url());
  return provider==='od'?reply(r,{id:item.id,name:file,eTag:item.rev,size:bytes.length,file:{},parentReference:{id:'fixture-folder'}},201):reply(r,{'.tag':'file',id:item.id,name:file,rev:item.rev,size:bytes.length,path_lower:'/cloud files/'+file.toLowerCase()});
 }
 await c.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),m=req.method();
  if(u.origin===base.origin&&m==='GET')return r.continue();
  if(provider==='od'&&u.origin==='https://graph.microsoft.com'){
   if(m==='GET'&&u.pathname.endsWith('/special/approot'))return reply(r,{id:'fixture-root',folder:{}});
   if(m==='GET'&&u.pathname.includes('/items/fixture-root:/'))return reply(r,{id:'fixture-folder',folder:{}});
   if(m==='POST'&&u.pathname.endsWith('/createUploadSession')){
    if(mode!=='completed-account'){markGate();await resume;}
    return reply(r,{uploadUrl:'https://test.1drv.com/upload-fixture'});
   }
  }
  if(provider==='od'&&u.origin==='https://test.1drv.com'&&u.pathname==='/upload-fixture'&&m==='PUT')return complete(r);
  if(provider==='dbx'&&u.origin==='https://api.dropboxapi.com'&&m==='POST'){
   if(u.pathname==='/2/users/get_current_account')return reply(r,{account_id:profile.id,email:profile.email,name:{display_name:'Fixture'}});
   if(u.pathname==='/2/files/get_metadata')return reply(r,{'.tag':'folder',id:'id:folder'});
  }
  if(provider==='dbx'&&u.origin==='https://content.dropboxapi.com'&&m==='POST'){
   if(u.pathname.endsWith('/start')){
    if(mode!=='completed-account'){markGate();await resume;}
    return reply(r,{session_id:'fixture-upload-session'});
   }
   /* Small Dropbox fixture was uploaded in start; finish commits an empty body. */
   if(u.pathname.endsWith('/finish')){
    if(mode==='completed-account'){markGate();await resume;}
    assert.equal((req.postDataBuffer()||Buffer.alloc(0)).length,0);writes.push(req.url());
    return reply(r,{'.tag':'file',id:item.id,name:file,rev:item.rev,size:bytes.length,path_lower:'/cloud files/'+file.toLowerCase()});
   }
  }
  return r.abort();
 });
 await c.addInitScript(({provider,profile})=>{
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
  localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'fixture-mock',account:profile,exp:Date.now()+3600000}));
  localStorage.setItem('ultima.'+provider+'.account',JSON.stringify(profile));
 },{provider,profile});
 const a=await c.newPage(),b=await c.newPage();for(const p of [a,b])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async ({earlier,newer})=>{await Ultima.home.editTabs(t=>t.splice(0,t.length,{id:'upload-old',name:earlier,order:0},{id:'upload-new',name:newer,order:1}));Ultima.cloudFiles.list=async()=>[];},{earlier,newer});
 const href=new URL('#/h/upload-old',base).href;await Promise.all([a.goto(href),b.goto(href)]);
 const title=provider==='od'?'OneDrive':'Dropbox';
 await a.locator('#dock-composer').waitFor();
 await a.locator('.addbar').getByRole('button',{name:'Blocks',exact:true}).click();await a.getByRole('option',{name:title,exact:true}).click();
 const [pick]=await Promise.all([a.waitForEvent('filechooser'),a.getByRole('button',{name:'Upload file',exact:true}).click()]);
 await pick.setFiles({name:file,mimeType:'text/plain',buffer:bytes});
 await reached;
 const modal=a.getByRole('dialog',{name:'Uploading to '+title,exact:true});
 assert.deepEqual(await modal.locator('.cl-current').evaluate(e=>[e.textContent,getComputedStyle(e).direction,e.querySelector('bdi').textContent]),[file,'rtl','.txt']);
 if(process.env.SHOTS&&mode==='destination')await a.screenshot({path:process.env.SHOTS+`/cloud-upload-${provider}-progress.png`,animations:'disabled'});
 const read=()=>b.evaluate(async()=> (await Ultima.data.list('/nodes/')).map(r=>JSON.parse(r.content)));
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected fixture state did not arrive.');}
 if(mode==='destination'){
  await b.locator('#signin').click();await b.getByRole('button',{name:'Settings',exact:true}).click();await b.locator('button[data-tab="view"]').click();
  await b.getByRole('button',{name:'Delete '+earlier,exact:true}).click();await b.getByRole('dialog',{name:'Delete tab'}).getByRole('button',{name:'Delete',exact:true}).click();
  await until(()=>b.evaluate(async()=>JSON.parse(await Ultima.data.read('/home-tabs.json')).tabs.every(t=>t.id!=='upload-old')));
 }else{
  await b.evaluate(provider=>localStorage.setItem('ultima.'+provider+'.token',JSON.stringify({access:'new-fixture-mock',account:{id:'other-fixture',email:'other@example.test'},exp:Date.now()+3600000})),provider);
 }
 resumeGate();
 if(mode==='destination'){
  await a.getByRole('button',{name:'Review Home destination',exact:true}).click();
  const review=a.getByRole('dialog',{name:'Choose where to save the draft',exact:true});await review.getByText(file,{exact:true}).waitFor();
  assert.deepEqual(await read(),[]);assert.equal(writes.length,1);
  await review.getByRole('button',{name:newer,exact:true}).click();
  await until(async()=>(await read()).some(n=>n.cloud?.id===item.id));
  const [n]=await read();assert.deepEqual([n.tab,n.title,n.cloud],['upload-new',file,item]);assert.equal(writes.length,1);
 }else{
  await a.getByRole('dialog',{name:mode==='completed-account'?'Uploaded file not linked':'Upload did not finish',exact:true}).waitFor();
  assert.deepEqual(await read(),[]);assert.equal(writes.length,mode==='completed-account'?1:0);
 }
 console.log(JSON.stringify({provider,mode,commits:writes.length,passed:true,syntheticOnly:true}));
}finally{await browser.close();}
