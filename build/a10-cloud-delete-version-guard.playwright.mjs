/* Exact guarded request behavior with intercepted OneDrive and Dropbox fixture responses. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installPostEnrollmentFixture } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE);
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const provider of ['od','dbx']){
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await installPostEnrollmentFixture(ctx);
  let revision='fresh-r1';const mutations=[];
  const item={provider,id:provider==='dbx'?'id:fixture-1':'fixture-1',name:'Reviewed fixture.txt',size:3,rev:'fresh-r1'};
  const reply=(route,json)=>route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
  await ctx.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.origin===base.origin&&url.pathname.startsWith(base.pathname)&&method==='GET')return route.continue();
   if(provider==='dbx'&&url.origin==='https://api.dropboxapi.com'){
    if(method==='POST'&&url.pathname==='/2/files/get_metadata')return reply(route,{'.tag':'file',id:item.id,name:item.name,rev:revision,size:item.size,path_lower:'/cloud files/reviewed fixture.txt'});
    if(method==='POST'&&url.pathname==='/2/files/delete_v2'){
     mutations.push({method,pin:request.postDataJSON().parent_rev,id:request.postDataJSON().path});return reply(route,{metadata:{id:item.id}});
    }
   }
   if(provider==='od'&&url.origin==='https://graph.microsoft.com'){
    if(method==='GET'&&url.pathname.endsWith('/special/approot'))return reply(route,{id:'root'});
    if(method==='GET'&&url.pathname.includes('/items/root:/'))return reply(route,{id:'folder',folder:{}});
    if(url.pathname.endsWith('/items/fixture-1')){
     if(method==='GET')return reply(route,{id:item.id,name:item.name,eTag:revision,size:item.size,file:{},parentReference:{id:'folder'}});
     if(method==='DELETE'){
      mutations.push({method,pin:request.headers()['if-match'],id:item.id});return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*'}});
     }
    }
   }
   return route.abort();
  });
  const p=await ctx.newPage();await p.goto(base.href);await p.waitForFunction(()=>!!window.Ultima?.cloudFiles);
  await p.evaluate(provider=>{
   const R=Ultima.session.get(provider);
   R.auth.signedIn=()=>true;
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
}finally{await browser.close();}
