/* Built app + real IndexedDB, with synthetic provider traffic only. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {installPostEnrollmentFixture, installLegacyGenerationStub} from './fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE);
assert.equal(base.hostname,'127.0.0.1');
const SHOTS=process.env.SHOTS;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
const path='/nodes/local-review.json', historical='/nodes/historical.json', a='fixture-od', b='fixture-dbx';
const text=title=>JSON.stringify({v:1,id:'local-review',title,parent:null,order:0});
const original=text('Local original'), foreign=text('Foreign Dropbox bytes');
let context, wire=[], between=null, collision=false, lose=false, remoteDoc=null, ackMode='exact', metaMissing=false;
const fileName='nodes~local-review.json';
async function interrupt(p, race) {
  await p.evaluate(async ({race,path})=>{
    const U=Ultima;
    if(race==='edit'||race==='bytes') await U.store.mutateFile(path,row=>{
      if(race==='edit') row.v++;
      row.content=row.content.replace('Local original','Newly edited');return row;
    });
    if(race==='account') localStorage.setItem('account-switch-od','different-account');
    if(race==='dbx-account') localStorage.setItem('account-switch-dbx','different-account');
    if(race==='root') window.reviewRootId='different-root';
    if(race==='hold') await U.store.setMeta(holdKey,{path,od:'fixture-od',dbx:'fixture-dbx',rev:'newly-held-revision',reason:'unverified'});
  },{race,path});
}
async function realOneDrive(p, {before=null,after=null,exists=false,explicit=false,lost=false,recover=false,ack='exact'}={}) {
  collision=exists;lose=lost;ackMode=ack;
  if(recover) await p.exposeFunction('syntheticOneDriveMeta',()=>remoteDoc?.rev || null);
  between=after?()=>interrupt(p,after):null;
  if(before) await p.exposeFunction('beforeRealUpload',()=>interrupt(p,before));
  await p.evaluate(({before,explicit,path,a,recover,ack})=>{
    const U=Ultima,R=U.session.get('od');
    U.odAuth.token=async()=> 'synthetic-review-od';
    window.reviewRootId='synthetic-root';
    R.api.reviewRoot=U.od.reviewRoot;
    if(recover || ack==='bare' || ack==='bare-foreign') {
      R.api.meta=U.od.meta;R.api.download=U.od.download;R.api.remove=U.od.remove;
    }
    if(recover) {
      R.api.list=async ()=>{
        const rev=await window.syntheticOneDriveMeta();
        return {entries:window.reportOneDriveDelete?[{path,tag:'deleted'}]:rev?[{path,rev,tag:'file'}]:[],full:false,cursor:window.oneDriveReplayCursor || 'od-next'};
      };
    }
    const ordinary=R.api.upload;
    R.api.upload=async (...args)=>{
      if(args[0]!==path) return ordinary(...args);
      if(explicit) {
        const stored=await U.store.get(path);
        if(stored.reviewOneDrive?.od!==a || !stored.reviewOneDrive.assertedAt) throw Error('Missing durable assertion');
      }
      if(before) await window.beforeRealUpload();
      return U.od.upload(...args);
    };
  },{before,explicit,path,a,recover,ack});
}
async function open(reload=false) {
  if (!reload) {
    if(context) await context.close();
    context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
    await installPostEnrollmentFixture(context);
    await installLegacyGenerationStub(context);
    await context.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');});
    wire=[]; between=null; collision=false; lose=false; remoteDoc=null; ackMode='exact'; metaMissing=false;
    await context.route('**/*',async r=>{
      const q=r.request(),url=new URL(q.url());
      if(url.origin===base.origin) return r.continue();
      if(url.origin==='https://graph.microsoft.com' && url.pathname==='/v1.0/me/drive/special/approot' && url.searchParams.get('$select')==='id,folder') {
        return r.fulfill({json:{id:await q.frame().page().evaluate(()=>window.reviewRootId),folder:{}}});
      }
      const item='/v1.0/me/drive/special/approot:/nodes~local-review.json:';
      if(url.origin==='https://graph.microsoft.com' && url.pathname===item) {
        if(q.method()==='DELETE') {
          assert.equal(q.headers()['if-match'],remoteDoc?.rev);wire.push('revision-guarded delete');remoteDoc=null;
          return r.fulfill({status:204});
        }
        return remoteDoc && !metaMissing ? r.fulfill({json:{eTag:remoteDoc.rev,name:fileName,parentReference:{id:'synthetic-root'}}}) : r.fulfill({status:404});
      }
      if(url.origin==='https://graph.microsoft.com' && url.pathname===item+'/content') {
        if(q.method()==='GET') {wire.push('verified read');return r.fulfill({body:remoteDoc.content});}
        assert.equal(q.method(),'PUT');assert.equal(q.headers()['if-match'],remoteDoc.rev);
        wire.push('revision-guarded edit');remoteDoc={rev:'confirmed-edit',content:q.postData()};
        return r.fulfill({json:{eTag:remoteDoc.rev,name:fileName,parentReference:{id:'synthetic-root'}}});
      }
      if(url.origin==='https://graph.microsoft.com' && url.pathname.endsWith('/createUploadSession')) {
        assert.equal(url.pathname,'/v1.0/me/drive/special/approot:/nodes~local-review.json:/createUploadSession');
        assert.equal(q.headers().authorization,'Bearer synthetic-review-od');
        assert.equal(q.headers()['if-match'],undefined);
        assert.equal(q.postDataJSON().item['@microsoft.graph.conflictBehavior'],'fail');
        wire.push('conditional create');
        if(between) await between();
        if(collision) return r.fulfill({status:409,body:'Already present'});
        return r.fulfill({json:{uploadUrl:'https://fixture.1drv.com/upload'}});
      }
      if(url.href==='https://fixture.1drv.com/upload') {
        assert.equal(q.method(),'PUT');assert.equal(q.postData(),original);assert.equal(q.headers().authorization,undefined);
        wire.push('exact bytes');
        if(ackMode==='final-refusal') {
          remoteDoc={rev:'refusing-existing',content:foreign};
          return r.fulfill({status:409,body:'Already present'});
        }
        remoteDoc={rev:'one-confirmed',content:q.postData()};
        if(lose) return r.abort('failed');
        const ack={eTag:remoteDoc.rev,name:fileName,parentReference:{id:'synthetic-root'}};
        if(ackMode==='bad-name') {ack.eTag='foreign-ack';ack.name='not-the-requested-file.json';}
        if(ackMode==='bad-root') {ack.eTag='foreign-ack';ack.parentReference.id='not-the-requested-root';}
        if(ackMode==='bare'||ackMode==='bare-foreign') {
          delete ack.name;delete ack.parentReference;
          if(ackMode==='bare-foreign') ack.eTag='foreign-ack';
        }
        return r.fulfill({json:ack});
      }
      return r.abort();
    });
  }
  const p=await context.newPage();
  await p.goto(base.href,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.Ultima?.sync);
  await p.evaluate(async ({reload,path,historical,a,b,original})=>{
    const U=Ultima;
    window.calls=[];window.fi={drop:'actual',od:'healthy',seed:0};
    window.holdKey='dropbox.review-v1.'+JSON.stringify([a,b])+'.'+path;
    function R(id) {
      const account=id==='od'?a:b;
      const auth={signedIn:()=>true,identity:()=>({id:localStorage.getItem('account-switch-'+id)||account}),fresh:()=>true};
      localStorage.setItem('ultima.'+id+'.token','test-session');
      /* The provider holds no generation objects: the typed control read answers like Graph does. */
      const api={reviewRoot:async()=> 'synthetic-root',readGenerationObject:async()=>null,meta:async p=>p===historical?{rev:'legacy-remote'}:(id==='dbx' && fi.drop==='present' && p===path?{rev:'remote-ambiguous'}:null),
        enrollmentList:async()=>({entries:[],full:true,cursor:'inventory'}),
        list:async cursor=>{calls.push(['LIST',id,cursor]);return {entries:id!=='dbx' ? [] : fi.drop==='actual' ? [{path,tag:'deleted'}] : fi.drop==='present' ? [{path,tag:'file',rev:'remote-ambiguous'}] : [],full:false,cursor:id+'-next'};},
        download:async p=>{calls.push(['GET',id,p]);throw Object.assign(Error('unexpected payload download'),{kind:'notfound'});},
        remove:async p=>{calls.push(['DELETE',id,p]);throw Error('Unexpected remove');},
        upload:async(p,content,rev,guard)=>{
          await guard?.();
          calls.push(['PUT',id,p,content,rev]);
          if(id!=='od' && fi.dbx==='ordinary-edit-allowed') return {rev:'later-dbx-backup',pathExact:true};
          if(id!=='od') throw Error('Unexpected Dropbox write');
          if(fi.od==='exists') throw Object.assign(Error('Already present'),{kind:'conflict'});
          if(fi.od==='error') throw Object.assign(Error('No connection'),{kind:'network'});
          /* Graph's own reply shape: the exact file name and its app folder parent. */
          return {rev:'one-confirmed',name:p.split('/').pop(),parentReference:{id:'synthetic-root'}};
        }};
      return {id,name:id,auth,api};
    }
    const od=R('od'),dbx=R('dbx');
    U.runSync=()=>Promise.resolve();
    U.session.active=()=>[dbx,od];U.session.get=id=>id==='od'?od:dbx;
    if (reload) return;
    await U.store.clear();
    for(const [id,account] of [['od',a],['dbx',b]]) {
      await U.store.setMeta('account.'+id,{id:account});
      await U.store.setMeta('cursor.'+id,id+'-start');
    }
    await U.store.setMeta('dropbox.review-scan-v1.'+JSON.stringify([a,b]),true);
    await U.store.put({path,key:path,v:1,revs:{dbx:'strict-rev'},sv:{dbx:1},localOrigin:'strict-rev',pulled:'acknowledged',dirty:true,content:original});
  },{reload,path,historical,a,b,original});
  return p;
}
async function row(p) {
  return p.evaluate(async path=>({local:await Ultima.store.get(path),entry:await Ultima.store.getMeta(holdKey),cursor:await Ultima.store.getMeta('cursor.dbx'),calls}),path);
}
async function mutate(p,mode) {
  await p.evaluate(async ({path,mode,a,b,historical,foreign})=>{
    const U=Ultima;
    const put=async (p,rev,reason)=>U.store.setMeta('dropbox.review-v1.'+JSON.stringify([a,b])+'.'+p,{path:p,rev,reason,od:a,dbx:b});
    if(mode==='hold'||mode==='button') await put(path,'foreign-rev','unverified');
    if(mode==='button') {
      fi.drop='none';
      await put(historical,'legacy-remote','dropbox-only');
      const od=U.session.get('od');
      window.foreignDropboxBytes=foreign;
      const upload=od.api.upload;
      od.api.upload=async (...args)=>{
        const stored=await U.store.get(path);
        if(stored.reviewOneDrive?.od!==a || !stored.reviewOneDrive.assertedAt) throw Error('Missing durable assertion');
        return upload(...args);
      };
    }
    if(mode==='legacy'||mode==='revision'||mode==='edit'||mode==='conflict'||mode==='fence'||mode==='detached'||mode==='app-delete') await U.store.mutateFile(path,row=>{
      if(mode==='legacy') delete row.localOrigin;
      if(mode==='revision') row.localOrigin='different-revision';
      if(mode==='edit') row.v++;
      if(mode==='conflict') row.conflict={od:{rev:'conflict'}};
      if(mode==='fence') row.dropboxReviewOnly=true;
      if(mode==='detached') row.detached=[{provider:'dbx',rev:'old'}];
      if(mode==='app-delete') row.deleted=true;
      return row;
    });
    if(mode==='race-edit'||mode==='race-account') {
      const originalTxn=U.store.mutateDropboxReview;
      let once=true;
      U.store.mutateDropboxReview=async (...args)=>{
        if(once) {
          once=false;
          if(mode==='race-edit') await U.store.mutateFile(path,row=>{row.v++;return row;});
          else localStorage.setItem('account-switch-od','different-account');
        }
        return originalTxn(...args);
      };
    }
  },{path,mode,a,b,historical,foreign});
}
try {
  let p=await open();await realOneDrive(p);
  await p.evaluate(()=>Ultima.sync.run(true));
  let result=await row(p);
  assert.equal(result.local.content,original);assert.deepEqual(result.local.revs,{od:'one-confirmed'});
  assert.equal(result.local.sv.dbx,1);assert.equal(result.local.dropboxReviewOnly,undefined);
  assert.equal(result.entry,undefined);assert.equal(result.cursor,'dbx-next');
  assert.deepEqual(wire,['conditional create','exact bytes']);
  assert.ok(result.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])));
  await p.evaluate(async path=>{
    fi.dbx='ordinary-edit-allowed';
    Ultima.session.get('od').api.upload=async (_path,content,rev)=>{calls.push(['PUT','od',_path,content,rev]);return {rev:'later-od-edit'};};
    await Ultima.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.content=row.content.replace('Local original','Later ordinary edit');return row;});
    calls.length=0;await Ultima.sync.run(true);
  },path);
  result=await row(p);
  assert.deepEqual(result.calls.filter(x=>x[0]==='PUT'),[
    ['PUT','od',path,text('Later ordinary edit'),'one-confirmed'],['PUT','dbx',path,text('Later ordinary edit'),null]
  ]);
  assert.deepEqual(result.local.revs,{od:'later-od-edit',dbx:'later-dbx-backup'});
  for(const mode of ['hold','legacy','revision','edit','conflict','fence','detached','race-edit','race-account','app-delete']) {
    p=await open();await mutate(p,mode);await p.evaluate(()=>Ultima.sync.run(true));
    result=await row(p);
    assert.ok(result.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])),mode);
    if(mode==='app-delete') { assert.equal(result.local?.revs.dbx,undefined);assert.equal(result.entry,undefined);continue; }
    assert.equal(result.local.content,original,mode);
    if(mode.startsWith('race-')) {
      assert.equal(result.local.revs.dbx,'strict-rev',mode);assert.equal(result.cursor,'dbx-start',mode);
      await p.close();p=await open(true);await p.evaluate(()=>Ultima.sync.run(true));
      result=await row(p);assert.equal(result.local.content,original,mode);
      if(mode==='race-account') { assert.equal(result.local.revs.dbx,'strict-rev');assert.equal(result.cursor,'dbx-start'); }
      else { assert.equal(result.local.dropboxReviewOnly,true);assert.equal(result.local.revs.dbx,undefined); }
    } else {
      assert.equal(result.local.dropboxReviewOnly,true,mode);assert.equal(result.local.revs.dbx,undefined,mode);
      assert.equal(result.entry?.rev,mode==='hold'?'foreign-rev':'strict-rev',mode);
    }
  }
  p=await open();
  await p.evaluate(async path=>{
    fi.drop='present';
    await Ultima.store.mutateFile(path,row=>{
      row.revs={};row.sv={};row.uploading='dbx';row.reviewLocalAttempt=true;
      delete row.localOrigin;delete row.pulled;return row;
    });
  },path);
  await p.evaluate(()=>Ultima.sync.run(true));
  let ambiguous=await row(p);
  assert.equal(ambiguous.local.content,original);assert.deepEqual(ambiguous.local.revs,{});
  assert.equal(ambiguous.entry.rev,'remote-ambiguous');
  assert.ok(ambiguous.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])));
  let copy=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies())[0]);
  assert.equal(copy.version,1,'lost acknowledgement offers an explicit local-copy choice');
  await p.close();p=await open(true);
  await p.evaluate(()=>{fi.drop='present';return Ultima.sync.run(true);});
  ambiguous=await row(p);assert.equal(ambiguous.entry.rev,'remote-ambiguous');assert.deepEqual(ambiguous.local.revs,{});
  for(const mode of ['explicit','automatic']) for(const timing of ['before','after']) {
    for(const race of ['edit','bytes','account','dbx-account','hold','root']) {
      p=await open();
      const explicit=mode==='explicit';
      if(explicit) await mutate(p,'button');
      const exposed=explicit ? await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.version!==null)) : null;
      await realOneDrive(p,{[timing]:race,explicit});
      if(explicit) await assert.rejects(p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),exposed),/changed|accounts/);
      else await p.evaluate(()=>Ultima.sync.run(true));
      const withheld=await row(p), label=[mode,timing,race].join(' ');
      if(process.env.TRACE_REVIEW) console.log(JSON.stringify({label,wire,withheld,phase:await p.evaluate(()=>({phase:Ultima.sync.phase,detail:Ultima.sync.detail,error:Ultima.sync.error}))}));
      assert.deepEqual(wire,timing==='before'?[]:['conditional create'],label);
      assert.equal(withheld.local.revs.od,undefined,label);
      assert.equal(withheld.local.revs.dbx,explicit?'strict-rev':undefined,label);
      assert.equal(withheld.local.content,['edit','bytes'].includes(race)?text('Newly edited'):original,label);
      assert.equal(withheld.entry?.rev,race==='hold'?'newly-held-revision':explicit?'foreign-rev':['edit','bytes'].includes(race)?'strict-rev':undefined,label);
      assert.equal(withheld.cursor,explicit?'dbx-start':'dbx-next',label);
      assert.ok(withheld.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])),label);
      if(!explicit && ['edit','bytes'].includes(race) && timing==='after') {
        await p.close();p=await open(true);await realOneDrive(p);
        await p.evaluate(()=>Ultima.sync.run(true));
        const later=await row(p);assert.equal(later.local.dropboxReviewOnly,true,label);
        assert.equal(later.entry?.rev,'strict-rev',label);assert.deepEqual(wire,['conditional create'],label);
      }
    }
  }
  for(const explicit of [false,true]) for(const ack of ['bad-name','bad-root','bare','bare-foreign']) {
    p=await open();
    if(explicit) await mutate(p,'button');
    await realOneDrive(p,{explicit,ack});
    const label=[explicit?'explicit':'case C',ack].join(' ');
    if(explicit) {
      const selected=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.copy));
      const act=p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),selected);
      if(ack==='bare') await act;
      else await assert.rejects(act,/different file or app folder|did not confirm/,label);
    } else await p.evaluate(()=>Ultima.sync.run(true));
    result=await row(p);
    assert.equal(result.local.revs.od,ack==='bare'?'one-confirmed':undefined,label);
    assert.deepEqual(wire,ack==='bare'?['conditional create','exact bytes','verified read']:['conditional create','exact bytes'],label);
    assert.equal(result.local.content,original,label);
    assert.equal(result.local.revs.dbx,explicit?'strict-rev':undefined,label);
    if(ack==='bare-foreign') {
      const proof=explicit?'reviewOneDrive':'reviewBackupRemoval';
      assert.equal(result.local[proof].ackRev,'foreign-ack',label);
      await p.close();p=await open(true);await realOneDrive(p,{recover:true});wire.length=0;
      await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
      await p.evaluate(()=>Ultima.sync.run(true));
      result=await row(p);
      assert.equal(result.local.revs.od,undefined,label);
      assert.equal(result.local[proof].ackRev,'foreign-ack',label);
      assert.deepEqual(wire,[],label);assert.equal(result.local.content,original,label);
    }
    if(ack.startsWith('bad')) {
      assert.equal((explicit?result.local.reviewOneDrive:result.local.reviewBackupRemoval).refused,true,label);
      await p.close();p=await open(true);await realOneDrive(p,{recover:true});wire.length=0;
      await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
      assert.equal((await row(p)).local.revs.od,undefined,label);assert.deepEqual(wire,[],label);
    }
  }
  for(const scenario of ['known-same-root','known-new-root','lost-same-root']) {
    p=await open();await mutate(p,'button');
    const lost=scenario.startsWith('lost'), changedRoot=scenario.endsWith('new-root');
    await realOneDrive(p,{explicit:true,ack:'bare',lost});
    metaMissing=true;
    const selected=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.copy));
    await assert.rejects(p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),selected),lost?/No connection/:/did not confirm/);
    const intent=(await row(p)).local.reviewOneDrive;
    assert.equal(intent.dispatched,true,scenario);assert.equal(intent.ackRev,lost?undefined:'one-confirmed',scenario);
    assert.equal(intent.root,'synthetic-root',scenario);
    await p.close();p=await open(true);await realOneDrive(p,{recover:true});wire.length=0;
    if(changedRoot) await p.evaluate(()=>{window.reviewRootId='different-root';});
    await p.locator('#signin').click();
    await p.getByRole('button',{name:'Settings',exact:true}).click();
    await p.getByRole('button',{name:'Sync',exact:true}).click();
    await p.getByRole('button',{name:'Review items',exact:true}).click();
    const retry=p.getByRole('button',{name:'Check OneDrive copy',exact:true});
    collision=scenario==='known-same-root'; // An unsafe retry would hit a collision and lose the valid ACK.
    assert.equal(await p.getByRole('button',{name:'Put my copy in OneDrive',exact:true}).count(),0,scenario);
    await retry.click();
    await p.getByText(changedRoot?'The OneDrive app folder changed. The original save is still unconfirmed.':
      'The previous OneDrive save is still unconfirmed. Nothing was sent again.',{exact:true}).waitFor();
    if(SHOTS && !lost) await p.screenshot({path:SHOTS+'/ultima-review-retry-'+(changedRoot?'changed-root':'pending')+'-390.png',animations:'disabled'});
    result=await row(p);
    assert.deepEqual(wire,[],scenario);assert.deepEqual(result.local.reviewOneDrive,intent,scenario);
    assert.equal(result.local.revs.od,undefined,scenario);assert.equal(result.entry.rev,'foreign-rev',scenario);
    metaMissing=false;
    if(changedRoot) await p.evaluate(()=>{window.reviewRootId='synthetic-root';});
    if(scenario==='known-same-root') {
      await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
      const saved=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.review.path==='/nodes/local-review.json').saved);
      assert.equal(saved,true);
    } else {
      await retry.click();
      await p.getByText('Local copy in OneDrive',{exact:true}).waitFor();
    }
    assert.deepEqual(wire,['verified read'],scenario);
    result=await row(p);
    assert.equal(result.local.reviewOneDrive.attempt,intent.attempt,scenario);
    assert.equal(result.local.reviewOneDrive.root,intent.root,scenario);
    assert.equal(result.local.revs.od,'one-confirmed',scenario);
    assert.equal(result.entry.rev,'foreign-rev',scenario);
  }
  for(const replacement of ['gone','different-attempt']) {
    p=await open();await mutate(p,'button');await realOneDrive(p,{lost:true,explicit:true});
    const started=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.copy));
    await assert.rejects(p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),started),/No connection/);
    wire.length=0;
    await p.locator('#signin').click();
    await p.getByRole('button',{name:'Settings',exact:true}).click();
    await p.getByRole('button',{name:'Sync',exact:true}).click();
    await p.getByRole('button',{name:'Review items',exact:true}).click();
    const oldCheck=p.getByRole('button',{name:'Check OneDrive copy',exact:true});
    await oldCheck.waitFor();
    await p.evaluate(async ({path,replacement})=>Ultima.store.mutateFile(path,row=>{
      if(replacement==='gone') delete row.reviewOneDrive;
      else row.reviewOneDrive.attempt='replacement-attempt';
      return row;
    }),{path,replacement});
    await oldCheck.click();
    await p.getByText('This OneDrive attempt changed. Nothing was sent.',{exact:true}).waitFor();
    result=await row(p);
    assert.deepEqual(wire,[],replacement);assert.equal(result.local.revs.od,undefined,replacement);
    assert.equal(result.local.content,original,replacement);assert.equal(result.local.v,1,replacement);
    if(replacement==='gone') await p.getByRole('button',{name:'Put my copy in OneDrive',exact:true}).waitFor();
  }
  for(const ack of ['final-refusal','bad-root']) {
    p=await open();await mutate(p,'button');await realOneDrive(p,{explicit:true,ack});
    await p.locator('#signin').click();
    await p.getByRole('button',{name:'Settings',exact:true}).click();
    await p.getByRole('button',{name:'Sync',exact:true}).click();
    await p.getByRole('button',{name:'Review items',exact:true}).click();
    await p.getByRole('button',{name:'Put my copy in OneDrive',exact:true}).click();
    const finalRefusal=ack==='final-refusal';
    const status=finalRefusal?'OneDrive refused the save':'OneDrive reply not verified';
    await p.getByText(status,{exact:true}).waitFor();
    assert.equal(await p.getByRole('button',{name:'Check OneDrive copy',exact:true}).count(),0,ack);
    assert.equal(await p.getByRole('button',{name:'Put my copy in OneDrive',exact:true}).count(),0,ack);
    result=await row(p);
    assert.equal(result.local.reviewOneDrive.refusal,finalRefusal?'conflict':'protocol',ack);
    assert.equal(result.local.reviewOneDrive.dispatched,true,ack);assert.equal(result.local.revs.od,undefined,ack);
    assert.deepEqual(wire,['conditional create','exact bytes'],ack);assert.equal(result.entry.rev,'foreign-rev',ack);
    if(SHOTS) await p.screenshot({path:SHOTS+'/ultima-review-'+(finalRefusal?'terminal-conflict':'uncertain-response')+'-390.png',animations:'disabled'});
    wire.length=0;
    await p.close();p=await open(true);await realOneDrive(p,{recover:true});
    await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
    const shown=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.review.path==='/nodes/local-review.json'));
    assert.equal(shown.terminal,finalRefusal?'conflict':'protocol');assert.equal(shown.pending,false);assert.equal(shown.saved,false);
    assert.equal(shown.copy,null);assert.equal(shown.check,null);assert.deepEqual(wire,[],ack);
  }
  p=await open();await mutate(p,'button');await realOneDrive(p,{explicit:true});
  const selectedForRoot=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.copy));
  await p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),selectedForRoot);
  await p.close();p=await open(true);await realOneDrive(p,{recover:true});
  remoteDoc={rev:'replacement-root-rev',content:text('Different replacement-root content')};wire.length=0;
  await p.evaluate(async ()=>{
    fi.drop='none';fi.dbx='ordinary-edit-allowed';window.reviewRootId='different-root';
    const path='/nodes/unrelated.json';
    await Ultima.store.put({path,key:path,v:2,revs:{od:'unrelated-od',dbx:'unrelated-dbx'},sv:{od:1,dbx:1},dirty:true,content:'unrelated valid edit'});
    await Ultima.sync.run(true);
  });
  result=await row(p);
  assert.equal(result.local.content,original);assert.equal(result.local.revs.od,'one-confirmed');
  assert.ok(result.calls.some(x=>x[0]==='PUT'&&x[1]==='od'&&x[2]==='/nodes/unrelated.json'));
  assert.deepEqual(wire,[]);assert.equal(result.entry.rev,'foreign-rev');
  assert.equal(await p.evaluate(()=>Ultima.store.getMeta('cursor.od')),'od-start');
  assert.equal(await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.review.path==='/nodes/local-review.json').saved),false);
  await p.evaluate(async path=>{
    await Ultima.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.content=row.content.replace('Local original','New edit remains local');return row;});
    window.reportOneDriveDelete=true;
    await Ultima.sync.run(true);
  },path);
  result=await row(p);
  assert.equal(result.local.content,text('New edit remains local'));assert.equal(result.local.revs.od,'one-confirmed');
  assert.equal(result.local.deleted,undefined);assert.deepEqual(wire,[]);
  assert.equal(remoteDoc.content,text('Different replacement-root content'));
  remoteDoc={rev:'one-confirmed',content:original};
  await p.evaluate(()=>{window.reviewRootId='synthetic-root';window.reportOneDriveDelete=false;return Ultima.sync.run(true);});
  assert.deepEqual(wire,['revision-guarded edit']);
  assert.equal(remoteDoc.content,text('New edit remains local'));
  assert.equal((await row(p)).local.revs.od,'confirmed-edit');
  wire.length=0;
  await p.evaluate(async path=>{
    const U=Ultima,R=U.session.get('od');
    await U.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.deleted=true;return row;});
    R.api.remove=async (...args)=>{window.reviewRootId='different-root';return U.od.remove(...args);};
    await U.sync.run(true);
  },path);
  assert.deepEqual(wire,[],'late root switch blocks the real conditional remove');
  assert.equal((await row(p)).local.revs.od,'confirmed-edit');
  assert.equal(remoteDoc.content,text('New edit remains local'));
  for(const reconnect of ['identical','other-detachments','newer-clean','newer-dirty']) {
    const extraDetached=reconnect==='other-detachments', dirty=reconnect==='newer-dirty', newer=reconnect.startsWith('newer');
    p=await open();await mutate(p,'button');await realOneDrive(p,{explicit:true});
    const selected=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.copy));
    await p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),selected);
    await p.evaluate(async ({path,extraDetached})=>{
      await Ultima.sync.forget('od');
      if(extraDetached) await Ultima.store.mutateFile(path,row=>{
        row.detached.push({provider:'od',account:{id:'unrelated-former-od'},rev:'unrelated-detached-od',sv:1},
          {provider:'dbx',account:{id:'unrelated-former-dbx'},rev:'unrelated-detached-dbx',sv:1});
        return row;
      });
    },{path,extraDetached});
    if(dirty) await p.evaluate(async path=>{
      await Ultima.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.content=row.content.replace('Local original','Local reconnect edit');return row;});
    },path);
    const detached=(await row(p)).local.detached;
    assert.equal(detached[0].reviewRoot,'synthetic-root');assert.equal(detached[0].rev,'one-confirmed');
    await p.close();p=await open(true);await realOneDrive(p,{recover:true});wire.length=0;
    remoteDoc={rev:'replacement-root-rev',content:text('Different replacement-root content')};
    await p.evaluate(()=>{fi.drop='none';window.reviewRootId='different-root';return Ultima.sync.run(true);});
    result=await row(p);
    assert.equal(result.local.revs.od,undefined);assert.deepEqual(result.local.detached,detached);assert.deepEqual(wire,[]);
    remoteDoc=newer?{rev:'newer-original-root',content:text('Ordinary original-root update')}:{rev:'one-confirmed',content:original};
    await p.evaluate(()=>{window.reviewRootId='synthetic-root';return Ultima.sync.run(true);});
    result=await row(p);
    assert.deepEqual(wire,['verified read'],reconnect);
    assert.equal(result.local.revs.od,newer&&!dirty?'newer-original-root':'one-confirmed',reconnect);
    assert.deepEqual(result.local.detached,extraDetached?detached.slice(1):undefined,reconnect);
    assert.equal(result.local.content,dirty?text('Local reconnect edit'):newer?text('Ordinary original-root update'):original,reconnect);
    assert.equal(result.local.sv.od,newer&&!dirty?result.local.v:1,reconnect);
    assert.equal(result.local.conflict?.od?.rev,dirty?'newer-original-root':undefined,reconnect);
    const item=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.review.path==='/nodes/local-review.json'));
    assert.equal(item.saved,!dirty,reconnect);assert.equal(result.entry.rev,'foreign-rev',reconnect);
  }
  for(const scenario of ['wrong-root','same-root','different','refused']) {
    p=await open();
    const refused=scenario==='refused';
    await realOneDrive(p,{lost:!refused,exists:refused});
    await p.evaluate(()=>Ultima.sync.run(true));
    const originalProof=(await row(p)).local.reviewBackupRemoval;
    assert.equal(originalProof.root,'synthetic-root',scenario);
    assert.equal(originalProof.dispatched,!refused||undefined,scenario);
    assert.equal(originalProof.refused,refused||undefined,scenario);
    if(refused) remoteDoc={rev:'unrelated-existing-copy',content:original};
    if(scenario==='wrong-root') remoteDoc={rev:'unrelated-root-copy',content:original};
    if(scenario==='different') remoteDoc={rev:'different-copy',content:text('Unrelated OneDrive bytes')};
    await p.close();p=await open(true);await realOneDrive(p,{recover:true});
    if(scenario==='wrong-root') await p.evaluate(()=>{window.reviewRootId='different-root';});
    await p.evaluate(()=>{window.oneDriveReplayCursor='od-recovery-next';});
    wire.length=0;
    await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
    result=await row(p);
    if(scenario==='same-root') {
      assert.deepEqual(wire,['verified read'],scenario);
      assert.deepEqual(result.local.revs,{od:'one-confirmed'},scenario);
      assert.equal(result.local.reviewBackupRemoval,undefined,scenario);
      assert.equal(result.local.sv.dbx,1,scenario);
      assert.equal(result.entry,undefined,scenario);
      assert.equal(await p.evaluate(()=>Ultima.store.getMeta('cursor.od')),'od-recovery-next',scenario);
    } else {
      assert.deepEqual(wire,scenario==='different'?['verified read']:[],scenario);
      assert.deepEqual(result.local.revs,{},scenario);
      assert.deepEqual(result.local.reviewBackupRemoval,originalProof,scenario);
      assert.equal(await p.evaluate(()=>Ultima.store.getMeta('cursor.od')),'od-next',scenario);
      assert.equal(result.local.content,original,scenario);
      const initial=wire.length;
      await p.evaluate(()=>Ultima.sync.run(true));
      assert.equal(wire.length,initial+(scenario==='different'?1:0),scenario);
      assert.equal((await row(p)).local.revs.od,undefined,scenario);
      if(scenario==='wrong-root') {
        remoteDoc={rev:'one-confirmed',content:original};
        await p.evaluate(()=>{window.reviewRootId='synthetic-root';return Ultima.sync.run(true);});
        assert.deepEqual(wire,['verified read']);
        assert.equal((await row(p)).local.revs.od,'one-confirmed');
      }
    }
    assert.ok(result.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])),scenario);
  }
  p=await open();await mutate(p,'button');await realOneDrive(p,{explicit:true});
  await p.locator('#signin').click();
  await p.getByRole('button',{name:'Settings',exact:true}).click();
  await p.getByRole('button',{name:'Sync',exact:true}).click();
  await p.getByRole('button',{name:'Review items',exact:true}).click();
  await p.getByText('Local copy: Local original',{exact:true}).waitFor();
  await interrupt(p,'bytes');
  await p.getByRole('button',{name:'Put my copy in OneDrive',exact:true}).click();
  await p.getByText('The local copy changed. Review it again before sending.',{exact:true}).waitFor();
  await p.getByText('Local copy: Newly edited',{exact:true}).waitFor();
  result=await row(p);
  assert.equal(result.local.v,1);assert.equal(result.local.content,text('Newly edited'));
  assert.equal(result.local.reviewOneDrive,undefined);assert.equal(result.local.revs.od,undefined);
  assert.deepEqual(wire,[]);assert.equal(result.entry.rev,'foreign-rev');
  for(const scenario of ['lost','lost-then-edit','different','wrong-root','refused']) {
    p=await open();await mutate(p,'button');
    let selected=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.version!==null));
    const refused=scenario==='refused';
    await realOneDrive(p,{lost:!refused,exists:refused,explicit:true});
    await assert.rejects(p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),selected),refused?/Already present/:/No connection/);
    result=await row(p);
    assert.equal(result.local.revs.od,undefined,scenario);
    assert.equal(result.local.reviewOneDrive.dispatched,!refused||undefined,scenario);
    assert.equal(result.local.reviewOneDrive.refused,refused||undefined,scenario);
    if(refused) remoteDoc={rev:'confirmed-existing',content:original};
    if(scenario==='different') remoteDoc={rev:'different-revision',content:text('Different OneDrive bytes')};
    await p.close();p=await open(true);await realOneDrive(p,{recover:true});
    if(scenario==='wrong-root') await p.evaluate(()=>{window.reviewRootId='different-root';});
    if(SHOTS && scenario==='lost') {
      await p.locator('#signin').click();
      await p.getByRole('button',{name:'Settings',exact:true}).click();
      await p.getByRole('button',{name:'Sync',exact:true}).click();
      await p.getByRole('button',{name:'Review items',exact:true}).click();
      await p.getByText('OneDrive copy not confirmed',{exact:true}).waitFor();
      await p.screenshot({path:SHOTS+'/ultima-review-pending-390.png',animations:'disabled'});
    }
    if(scenario==='lost-then-edit') await p.evaluate(async path=>{
      await Ultima.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.content=row.content.replace('Local original','Later legitimate edit');return row;});
    },path);
    wire.length=0;
    await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
    result=await row(p);
    const shown=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.review.path==='/nodes/local-review.json'));
    if(scenario.startsWith('lost')) {
      assert.deepEqual(wire,scenario==='lost'?['verified read']:['verified read','revision-guarded edit'],scenario);
      assert.equal(result.local.revs.od,scenario==='lost'?'one-confirmed':'confirmed-edit',scenario);
      assert.equal(result.local.reviewOneDrive.rev,'one-confirmed',scenario);
      assert.equal(shown.saved,true,scenario);
      if(scenario==='lost') {
        await p.evaluate(async path=>{
          await Ultima.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.content=row.content.replace('Local original','Later legitimate edit');return row;});
          return Ultima.sync.run(true);
        },path);
        assert.deepEqual(wire,['verified read','revision-guarded edit']);
      }
      assert.equal(remoteDoc.content,text('Later legitimate edit'),scenario);
    } else {
      assert.deepEqual(wire,scenario==='different'?['verified read']:[],scenario);
      assert.equal(result.local.revs.od,undefined,scenario);assert.equal(shown.saved,false,scenario);
      assert.equal(shown.version,1,scenario);
    }
    assert.equal(result.entry.rev,'foreign-rev',scenario);
    assert.ok(result.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])),scenario);
  }
  p=await open();await mutate(p,'button');
  const copies=()=>p.evaluate(()=>Ultima.sync.reviewDropboxCopies());
  let items=await copies();
  assert.equal(items.find(i=>i.review.path===historical).version,null,'no button for a historical Dropbox-only file');
  let selected=items.find(i=>i.review.path===path);
  await realOneDrive(p,{exists:true,explicit:true});
  await assert.rejects(p.evaluate(i=>Ultima.sync.putDropboxReviewCopyInOneDrive(i.review,i.copy),selected),/Already present/);
  result=await row(p);assert.equal(result.local.revs.od,undefined);assert.equal(result.local.content,original);
  assert.deepEqual(wire,['conditional create']);
  p=await open();await mutate(p,'button');
  await realOneDrive(p,{explicit:true});
  await p.locator('#signin').click();
  await p.getByRole('button',{name:'Settings',exact:true}).click();
  await p.getByRole('button',{name:'Sync',exact:true}).click();
  await p.getByRole('button',{name:'Review items',exact:true}).click();
  const send=p.getByRole('button',{name:'Put my copy in OneDrive',exact:true});
  await send.waitFor();
  if(SHOTS) {
    await p.screenshot({path:process.env.SHOTS+'/ultima-review-action-390.png',animations:'disabled'});
    await p.setViewportSize({width:1120,height:820});
    await p.screenshot({path:process.env.SHOTS+'/ultima-review-action-1120.png',animations:'disabled'});
    await p.setViewportSize({width:390,height:820});
  }
  await send.click();
  await p.getByText('Local copy in OneDrive',{exact:true}).waitFor();
  if(SHOTS) await p.screenshot({path:process.env.SHOTS+'/ultima-review-resolution-390.png',animations:'disabled'});
  result=await row(p);
  assert.deepEqual(result.calls,[]);
  assert.deepEqual(wire,['conditional create','exact bytes']);
  assert.deepEqual(result.local.revs,{dbx:'strict-rev',od:'one-confirmed'});
  assert.equal(result.entry.rev,'foreign-rev');assert.equal(result.local.reviewOneDrive.rev,'one-confirmed');
  assert.equal(result.local.reviewOneDrive.version,1);assert.ok(result.local.reviewOneDrive.assertedAt);
  items=await copies();assert.equal(items.find(i=>i.review.path===historical).version,null);
  await p.close();p=await open(true);await p.evaluate(()=>{fi.drop='none';return Ultima.sync.run(true);});
  result=await row(p);assert.equal(result.local.content,original);assert.equal(result.entry.rev,'foreign-rev');
  assert.ok(result.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])));
  await realOneDrive(p,{recover:true});
  wire.length=0;
  await p.evaluate(async path=>{
    await Ultima.store.mutateFile(path,row=>{row.v++;row.dirty=true;row.content=row.content.replace('Local original','Later local edit');return row;});
    calls.length=0;
    return Ultima.sync.run(true);
  },path);
  result=await row(p);
  assert.ok(result.calls.every(x=>!['PUT','DELETE','GET'].includes(x[0])));
  assert.deepEqual(wire,['revision-guarded edit']);
  assert.equal(remoteDoc.content,text('Later local edit'));
  assert.equal(result.entry.rev,'foreign-rev');
  remoteDoc=null;
  await p.evaluate(()=>{fi.drop='none';window.reportOneDriveDelete=true;return Ultima.sync.run(true);});
  await p.evaluate(()=>Ultima.sync.run(true));
  result=await row(p);
  assert.equal(result.local.deleted,true);
  assert.equal(result.local.revs.od,undefined);
  assert.equal(result.local.reviewOneDrive.rev,'one-confirmed','keep verified historical assertion');
  assert.equal(result.entry.rev,'foreign-rev');
  const removed=await p.evaluate(async ()=> (await Ultima.sync.reviewDropboxCopies()).find(i=>i.review.path==='/nodes/local-review.json'));
  assert.equal(removed.saved,false);assert.equal(removed.version,null);
  if(SHOTS) {
    await p.locator('#signin').click();
    await p.getByRole('button',{name:'Settings',exact:true}).click();
    await p.getByRole('button',{name:'Sync',exact:true}).click();
    await p.getByRole('button',{name:'Review items',exact:true}).click();
    await p.getByText('/nodes/local-review.json',{exact:true}).waitFor();
    assert.equal(await p.getByText('Local copy in OneDrive',{exact:true}).count(),0);
    await p.screenshot({path:SHOTS+'/ultima-review-removed-390.png',animations:'disabled'});
  }
  console.log('Dropbox review: strict website-removal bypass and stale gates; exact bytes, conditional action, untouched Dropbox and durable replay.');
} finally {await context?.close();await browser.close();}
