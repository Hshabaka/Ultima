/* Exact guarded request behavior with intercepted OneDrive and Dropbox fixture responses. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE);
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const provider of ['od','dbx']){
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await installPostEnrollmentFixture(ctx);
  await installLegacyGenerationStub(ctx);
  let revision='fresh-r1';const mutations=[];
  const item={provider,id:provider==='dbx'?'id:fixture-1':'fixture-1',name:'Reviewed fixture.txt',size:3,rev:'fresh-r1'};
  const reply=(route,json)=>route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
  await ctx.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.origin===base.origin&&url.pathname.startsWith(base.pathname)&&method==='GET')return route.continue();
   /* The fence binds every cloud write to the signed-in OneDrive app folder, so that read is answered
      whichever provider the row is exercising. */
   if(url.origin==='https://graph.microsoft.com'&&method==='GET'&&url.pathname.endsWith('/special/approot'))return reply(route,{id:'root',folder:{}});
   if(provider==='dbx'&&url.origin==='https://api.dropboxapi.com'){
    if(method==='POST'&&url.pathname==='/2/files/get_metadata')return reply(route,{'.tag':'file',id:item.id,name:item.name,rev:revision,size:item.size,path_lower:'/cloud files/reviewed fixture.txt'});
    if(method==='POST'&&url.pathname==='/2/files/delete_v2'){
     mutations.push({method,pin:request.postDataJSON().parent_rev,id:request.postDataJSON().path});return reply(route,{metadata:{id:item.id}});
    }
   }
   if(provider==='od'&&url.origin==='https://graph.microsoft.com'){
    if(method==='GET'&&url.pathname.endsWith('/special/approot'))return reply(route,{id:'root',folder:{}});
    if(method==='GET'&&url.pathname.includes('/items/root:/'))return reply(route,{id:'folder',folder:{}});
    if(url.pathname.endsWith('/items/fixture-1')){
     if(method==='GET')return reply(route,{id:item.id,name:item.name,eTag:revision,size:item.size,file:{},parentReference:{id:'folder'}});
     if(method==='DELETE'){
      mutations.push({method,pin:request.headers()['if-match'],id:item.id});return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}});
     }
    }
   }
   if(/\/ultima-g2-|ultima-g2-/.test(url.pathname))return route.fulfill({status:404,json:{error:{code:'itemNotFound',message:'The resource could not be found.'}},headers:{'Access-Control-Allow-Origin':'*'}});
   return route.abort();
  });
  const p=await ctx.newPage();await p.goto(base.href);await p.waitForFunction(()=>!!window.Ultima?.cloudFiles);
  await p.evaluate(provider=>{
   const R=Ultima.session.get(provider);
   R.auth.signedIn=()=>true;
   R.auth.identity=()=>({id:'fixture-account',email:'fixture@fixture.invalid'});
   /* A real device with a Dropbox backup also has its OneDrive account signed in: the fence binds
      every cloud write to that verified account. */
   const od=Ultima.session.get('od');
   od.auth.signedIn=()=>true;
   od.auth.identity=()=>({id:'fixture-account',email:'fixture@fixture.invalid'});
   /* The fence reads the app folder of that same signed-in OneDrive account, so the fixture supplies
      the throwaway token that read needs. The row's own provider token stub below replaces this one
      when the row is exercising OneDrive. */
   od.auth.token=async()=>'throwaway-mock-token';
   window.guardLive=true;
   window.tokenCalls=0;
   window.stopAt=-1;
   R.auth.token=async()=>{if(++window.tokenCalls===window.stopAt)window.guardLive=false;return 'throwaway-mock-token';};
   window.verifyAccount=()=>{if(!window.guardLive)throw Error('Synthetic account was changed.');};
  },provider);
  await p.evaluate(item=>Ultima.cloudFiles.removeReviewed(item,verifyAccount),item);
  assert.deepEqual(mutations,[{method:provider==='od'?'DELETE':'POST',pin:item.rev,id:item.id}]);
  revision='new-r2';
  await assert.rejects(p.evaluate(item=>Ultima.cloudFiles.removeReviewed(item,verifyAccount),item),/selected cloud file changed/);
  assert.equal(mutations.length,1);
  revision=item.rev;
  await p.evaluate(provider=>{tokenCalls=0;stopAt=provider==='od'?4:2;},provider);
  await assert.rejects(p.evaluate(item=>Ultima.cloudFiles.removeReviewed(item,verifyAccount),item),/account was changed/);
  assert.equal(mutations.length,1);
  console.log(JSON.stringify({provider,approvedRevisionSent:true,newRevisionRefusedBeforeWrite:true,changedAccountDuringTokenReadRefusedBeforeWrite:true}));
  await ctx.close();
 }
 /* A device with only Dropbox connected and no OneDrive sign-in: the fence holds the delete instead of
    sending it. This is a behavior change the reviewer has to judge, so it is asserted, not hidden. */
 const only=await browser.newContext({serviceWorkers:'block'});
 await installPostEnrollmentFixture(only);
 await installLegacyGenerationStub(only);
 const onlyWrites=[];
 const onlyItem={provider:'dbx',id:'id:fixture-1',name:'Reviewed fixture.txt',size:3,rev:'fresh-r1'};
 await only.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),method=request.method();
  if(url.origin===base.origin&&url.pathname.startsWith(base.pathname)&&method==='GET')return route.continue();
  if(url.origin==='https://api.dropboxapi.com'){
   if(method==='POST'&&url.pathname==='/2/files/get_metadata')return route.fulfill({json:{'.tag':'file',id:onlyItem.id,name:onlyItem.name,rev:'fresh-r1',size:onlyItem.size,path_lower:'/cloud files/reviewed fixture.txt'},headers:{'Access-Control-Allow-Origin':'*'}});
   if(method==='POST'&&url.pathname==='/2/files/delete_v2'){onlyWrites.push(request.postDataJSON());return route.fulfill({json:{metadata:{id:onlyItem.id}},headers:{'Access-Control-Allow-Origin':'*'}});}
  }
  return route.abort();
 });
 const onlyPage=await only.newPage();await onlyPage.goto(base.href);await onlyPage.waitForFunction(()=>!!window.Ultima?.cloudFiles);
 await onlyPage.evaluate(()=>{
  const R=Ultima.session.get('dbx');
  R.auth.signedIn=()=>true;
  R.auth.identity=()=>({id:'dropbox-only-account',email:'dropbox-only@fixture.invalid'});
  R.auth.token=async()=>'throwaway-mock-token';
 });
 await assert.rejects(onlyPage.evaluate(item=>Ultima.cloudFiles.removeReviewed(item,()=>{}),onlyItem),/Verify the OneDrive account before opening a cloud workspace/);
 assert.deepEqual(onlyWrites,[]);
 console.log(JSON.stringify({provider:'dbx-only',documentedHold:true,deleteSent:false}));
 await only.close();
}finally{await browser.close();}
