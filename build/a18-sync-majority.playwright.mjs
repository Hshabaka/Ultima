/* A18: UI confirmation for incoming sync against disposable browser profiles and fake adapters only. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import { installPostEnrollmentFixture, installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base=new URL(process.env.BASE||'http://127.0.0.1:8918/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium', width=Number(process.env.WIDTH||390);
const browser=await ({chromium,firefox,webkit}[engine]).launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
const control=process.env.BASELINE==='1';
try{
 for(const id of ['dbx','od']){
  for(const deleting of [2,3]){
   const label=id==='dbx'?'Dropbox':'OneDrive';
   const c=await browser.newContext({serviceWorkers:'block',viewport:{width,height:840}});
   await installPostEnrollmentFixture(c);
   await installLegacyGenerationStub(c);
   await c.route('**/*',r=>{
    const u=new URL(r.request().url());
    /* The enabled build verifies the OneDrive app folder before it lists or writes: answer that one
       read the way Graph does, and keep every other provider request refused. */
    if(u.origin==='https://graph.microsoft.com'&&u.pathname.endsWith('/special/approot'))
     return r.fulfill({json:{id:'fixture-approot',folder:{}},headers:{'Access-Control-Allow-Origin':'*'}});
    return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();
   });
   await c.addInitScript(id=>{
    localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');
    const principal={id:'a18-disposable-'+id,email:'sync@example.test'};
    localStorage.setItem('ultima.'+id+'.token',JSON.stringify({access:'a18-synthetic-no-provider',account:principal,exp:Date.now()+3600000}));
    localStorage.setItem('ultima.'+id+'.account',JSON.stringify(principal));
   },id);
   const p=await c.newPage();p.setDefaultTimeout(9000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base.href);await p.locator('#signin.on').waitFor();
   await p.evaluate(async({id,deleting})=>{
    const U=Ultima, principal={id:'a18-disposable-'+id,email:'sync@example.test'}, provider=U.session.get(id);
    await U.store.setMeta('account.'+id,principal);
    await U.store.setMeta('cursor.'+id,'synthetic-existing-cursor');
    for(let i=1;i<=5;i++){
     const nid='a18-note-'+i,path='/nodes/'+nid+'.json';
     await U.tree.createFromDraft(nid,{title:'Local fixture '+i});
     await U.store.mutateFile(path,r=>{r.revs=i<=4?{[id]:'r'+i}:{};r.sv=i<=4?{[id]:r.v}:{};r.dirty=false;return r;});
    }
    const remote=i=>({path:'/nodes/a18-note-'+i+'.json',tag:'file',rev:'r'+i});
    const full=Array.from({length:4-deleting},(_,i)=>remote(1+deleting+i));
    const delta=Array.from({length:deleting},(_,i)=>({...remote(i+1),tag:'deleted'}));
    window.a18={list:[],mutations:[],prompts:[]};
    provider.api.list=async cursor=>{a18.list.push(cursor??null);return {entries:cursor?delta:full,cursor:'synthetic-next-cursor',full:!cursor};};
    for(const op of ['upload','download','remove'])provider.api[op]=async(...args)=>{
      a18.mutations.push([op,args[0]]);
      /* A normal push may upload the unrelated local-only fixture after the pause ends. */
      if(op==='upload'&&args[0]==='/nodes/a18-note-5.json')return {rev:'r5'};
      throw new Error('Unexpected synthetic provider '+op);
    };
    const ask=U.modal.ask;
    U.modal.ask=(...args)=>{a18.prompts.push(args[0]);return ask.apply(U.modal,args);};
   },{id,deleting});
   const state=()=>p.evaluate(async()=>({files:(await Ultima.store.list('/nodes/')).filter(x=>!x.deleted&&x.path.includes('a18-note')).map(x=>x.path).sort(),guards:Ultima.sync.status.guards.map(x=>({kind:x.kind,known:x.known,deleting:x.deleting})),...a18}));
   if(deleting===2||control)await p.evaluate(()=>Ultima.runSync(true));
   else await p.evaluate(()=>{void Ultima.runSync(true);});
   const review=p.getByRole('dialog',{name:label+' sync paused',exact:true});
   if(deleting===2||control){
    await p.waitForFunction(async expected=>(await Ultima.store.list('/nodes/')).filter(x=>!x.deleted&&x.path.includes('a18-note')).length===expected,id==='dbx'&&!control?5:5-deleting);
    const allowed=await state();assert.deepEqual(allowed.guards,[]);assert.deepEqual(allowed.prompts,[]);
    assert.ok(allowed.mutations.every(([op,path])=>op==='upload'&&path==='/nodes/a18-note-5.json'),'only normal local-only upload may occur');
    console.log(JSON.stringify({engine,width,id,deleting,control,result:'no pause',files:allowed.files.length}));
   }else{
    await review.getByText(`${label} reports that 3 of the 4 files`,{exact:false}).waitFor();
    const before=await state();assert.equal(before.files.length,5);assert.deepEqual(before.guards,[{kind:'mass-delete',known:4,deleting:3}]);
    assert.deepEqual(before.prompts,[label+' sync paused']);assert.deepEqual(before.mutations,[]);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth),true);
    if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/a18-${id}-${engine}-${width}.png`,animations:'disabled'});
    await review.getByRole('button',{name:'Keep paused',exact:true}).click();await review.waitFor({state:'hidden'});
    await p.evaluate(()=>Ultima.runSync(true));
    const paused=await state();assert.deepEqual(paused.files,before.files);assert.deepEqual(paused.prompts,before.prompts);assert.deepEqual(paused.mutations,[]);
    await p.evaluate(()=>{void Ultima.sync.reviewGuards(true);});
    await review.getByRole('button',{name:id==='dbx'?'Leave the backups missing':'Accept the deletions',exact:true}).click();
    const expectedFiles=id==='dbx'?before.files:['/nodes/a18-note-4.json','/nodes/a18-note-5.json'];
    let after;
    for(let i=0;i<100;i++){
      after=await state();
      if(!after.guards.length&&JSON.stringify(after.files)===JSON.stringify(expectedFiles))break;
      await p.waitForTimeout(40);
    }
    assert.deepEqual(after.files,expectedFiles,JSON.stringify(after));assert.deepEqual(after.guards,[]);
    assert.deepEqual(after.prompts,[label+' sync paused',label+' sync paused']);
    assert.ok(after.mutations.every(([op,path])=>op==='upload'&&path==='/nodes/a18-note-5.json'),'only normal local-only upload may resume');
    assert.ok(after.list.includes(null),'approval forced full provider recheck');
    console.log(JSON.stringify({engine,width,id,deleting,control,result:'one prompt; Keep paused retained all; explicit Review and Accept affected only reviewed files',known:4,unboundLocalStayed:true,noProviderWritesBeforeApproval:true,noSourceProviderDeletes:true}));
   }
   assert.deepEqual(errors,[]);await c.close();
  }
 }
}finally{await browser.close();}
