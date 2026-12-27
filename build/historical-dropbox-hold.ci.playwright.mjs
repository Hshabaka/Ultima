/* Test the actual built app, with provider calls strictly routed to synthetic fixtures. */
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { chromium } from 'playwright';
import { installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const root=process.env.ARTIFACT;
const source=new URL(process.env.BASE || 'http://127.0.0.1:8992');
assert.equal(source.hostname,'127.0.0.1');
assert.equal(source.protocol,'http:');
const base=source.origin;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
const missing='/nodes/missing.json',known='/nodes/known.json',cached='/nodes/cached.json',unreadable='/nodes/unreadable.json',race='/nodes/race.json',explicit='/nodes/local.json';
const graph='/v1.0/me/drive/special/approot';
const graphReads=[]; let raceLost=false, graphMode='ordinary', phase='baseline';

try {
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await installLegacyGenerationStub(ctx, 'fixture-approot', { keepReviewRoot: true });
  await ctx.addInitScript(()=>{localStorage.setItem('ultima.sync','0');});
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if (u.origin==='https://graph.microsoft.com') {
      assert.equal(req.method(),'GET'); assert.equal(req.headers().authorization,'Bearer synthetic-historical-od');
      graphReads.push({path:u.pathname,query:u.search});
      const json=(value,status=200)=>route.fulfill({status,headers:{'Access-Control-Allow-Origin':base},json:value});
      if (u.pathname===graph) {
        if (graphMode==='missing-root') return json({},404);
        return json({id:'synthetic-root',folder:{}});
      }
      if (u.pathname===graph+'/children') {
        if (graphMode==='partial') return json({'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/drive/another/children'});
        const additions=phase==='recovered' ? [{name:'nodes~unreadable.json',eTag:'od-unreadable',file:{}},{name:'nodes~missing.json',eTag:'od-recreated',file:{}}] : [];
        return json({value:[...additions,{name:'nodes~known.json',eTag:'od-known',file:{}},...(!raceLost?[{name:'nodes~race.json',eTag:'od-race',file:{}}]:[])]});
      }
      const match=u.pathname.match(/^\/v1\.0\/me\/drive\/special\/approot:\/nodes~([a-z]+)\.json:$/);
      assert.ok(match,'no other Graph endpoint');
      if (match[1]==='unreadable') return phase==='recovered' ? json({eTag:'od-unreadable'}) : json({},403);
      if (match[1]==='missing' && phase==='recovered') return json({eTag:'od-recreated'});
      if (match[1]==='race' && !raceLost) return json({eTag:'od-race'});
      if (match[1]==='known') return json({eTag:'od-known'});
      return json({},404);
    }
    if (u.origin!==base) return route.abort();
    if (req.method()==='POST' && u.pathname==='/fixture-race-lost') { raceLost=true; return route.fulfill({status:204}); }
    if (req.method()!=='GET') return route.abort();
    if (!root) return route.continue();
    const p=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
    if (relative(root,p).startsWith('..') || !(await stat(p).catch(()=>null))?.isFile()) return route.fulfill({status:404});
    return route.fulfill({path:p});
  });
  let page;
  async function open(clear) {
    page=await ctx.newPage(); await page.goto(base);
    await page.waitForFunction(()=>window.Ultima?.sync && Ultima.session?.get('od') && Ultima.session?.get('dbx'));
    await page.evaluate(async ({missing,known,cached,unreadable,race,explicit,clear,phase})=>{
      const U=window.Ultima;
      U.odAuth.token=async()=> 'synthetic-historical-od';
      U.runSync=()=>Promise.resolve();
      if (clear) await U.store.clear();
      Object.assign(U.devices,{ensure:async()=>({lastOk:null}),success:async()=>{window.success++},permit(){},resetNote(){},list:async()=>[]});
      window.success=0; window.trace=[]; window.owner={od:'syn-od',dbx:'syn-dbx',session:'s1'};
      const encode=t=>JSON.stringify({v:1,title:t});
      const db=new Map([[missing,{text:encode('Dropbox-only'),rev:'db-missing'}],[known,{text:encode('Legitimate Dropbox edit'),rev:'db-known-new'}],
        [cached,{text:encode('Old cached Dropbox-only'),rev:'db-cached'}],[unreadable,{text:encode('Unknown'),rev:'db-unknown'}],
        [race,{text:encode('Removed while downloading'),rev:'db-race'}]]);
      const od=new Map([[known,{text:encode('Ordinary prior version'),rev:'od-known'}],[race,{text:encode('Before race'),rev:'od-race'}]]);
      if (phase==='recovered') {
        db.delete(cached); db.delete(race); od.delete(race);
        od.set(unreadable,{text:encode('Unknown'),rev:'od-unreadable'});
        od.set(missing,{text:encode('New legitimate OneDrive copy'),rev:'od-recreated'});
      }
      if (phase==='initial-missing' || phase==='delta-missing' || phase==='disconnected') db.delete(cached);
      for (const id of ['dbx','od']) {
        const R=U.session.get(id), data=id==='od'?od:db;
        Object.assign(R.auth,{signedIn:()=>phase!=='disconnected' || id==='od',identityUnverified:()=>false,identity:()=>({id:window.owner[id]}),fresh:()=>true});
        localStorage.setItem('ultima.'+id+'.token','only-a-synthetic-fixture');
        R.api.list=async cursor=>({entries:cursor && id==='dbx'?(phase==='delta-missing'?[{path:cached,tag:'deleted'}]:[]):[...data].filter(([p])=>id!=='od' || p!==race).map(([path,row])=>({path,tag:'file',rev:row.rev})),cursor:id+'-cursor',full:!cursor});
        if (id==='dbx') {
          R.api.meta=async path=>data.has(path)?{rev:data.get(path).rev}:null;
          R.api.enrollmentList=async()=>({entries:[...data].map(([path,row])=>({path,rev:row.rev,tag:'file'})),full:true,cursor:'review-snapshot'});
        }
        R.api.download=async path=>{
          trace.push(['GET',id,path]); const row=data.get(path);
          if (id==='dbx' && path===race) { od.delete(path); await fetch('/fixture-race-lost',{method:'POST'}); }
          return row;
        };
        R.api.upload=async (path,text,rev)=>{
          trace.push(['PUT',id,path]);
          if ((data.get(path)?.rev||null)!==rev) throw Object.assign(Error('conflict'),{kind:'conflict'});
          const v='written-'+id; data.set(path,{text,rev:v}); return {rev:v};
        };
        R.api.remove=async path=>{trace.push(['DELETE',id,path]); data.delete(path);};
        await U.store.setMeta('account.'+id,{id:window.owner[id]});
      }
      if (clear) {
        await U.store.setMeta('cursor.dbx','old-cursor');
        if (phase==='delta-missing') await U.store.setMeta('dropbox.review-scan-v1.'+JSON.stringify(['syn-od','syn-dbx']),true);
        trace.push(['SEEDED','dbx','old-cursor']);
        await U.store.put({path:known,v:1,revs:{od:'od-known',dbx:'db-known-prior'},sv:{od:1,dbx:1},content:encode('Ordinary prior version')});
        await U.store.put({path:cached,v:2,revs:{dbx:'db-cached'},sv:{dbx:1},dirty:true,content:encode('Existing local edit retained')});
        await U.store.put({path:explicit,v:1,revs:{},sv:{},dirty:true,content:encode('Genuine local-only')});
      }
    },{missing,known,cached,unreadable,race,explicit,clear,phase});
  }
  await open(true);
  await page.evaluate(async ()=>{
    const set=Ultima.store.setCloudDeleteJob;
    Ultima.store.setCloudDeleteJob=(key,...args)=>{
      if (key.startsWith('dropbox.review-v1.') && key.endsWith('/nodes/missing.json')) throw Error('Interrupted review storage');
      return set(key,...args);
    };
    await Ultima.sync.run(true);
    if (await Ultima.store.getMeta('cursor.dbx')!=='old-cursor' || await Ultima.store.get('/nodes/missing.json')) throw Error('Review interruption moved the original cursor or installed payload');
  });
  await page.close();
  raceLost=false; graphReads.length=0;
  await open(true); await page.evaluate(()=>Ultima.sync.run(true));
  const result=await page.evaluate(async ([missing,known,cached,unreadable,race])=>({
    missing:await Ultima.store.get(missing), known:await Ultima.store.get(known), cached:await Ultima.store.get(cached),
    unreadable:await Ultima.store.get(unreadable), race:await Ultima.store.get(race), trace, holds:await Ultima.sync.listDropboxReview(),
    cursor:await Ultima.store.getMeta('cursor.dbx'), status:Ultima.sync.status, success
  }),[missing,known,cached,unreadable,race]);
  assert.equal(result.cursor,'dbx-cursor','review metadata is durable before the Dropbox cursor advances');
  assert.deepEqual(result.holds.map(x=>x.path).sort(),[missing,cached,unreadable,race].sort());
  for (const p of [missing,unreadable,race]) assert.equal(result[p.split('/').at(-1).split('.')[0]],undefined);
  assert.equal(JSON.parse(result.known.content).title,'Legitimate Dropbox edit');
  assert.equal(JSON.parse(result.cached.content).title,'Existing local edit retained');
  assert.ok(result.trace.some(([cmd,id,p])=>cmd==='PUT' && id==='od' && p===known));
  assert.ok(result.trace.some(([cmd,id,p])=>cmd==='PUT' && id==='od' && p===explicit));
  assert.ok(result.trace.some(([cmd,id,p])=>cmd==='GET' && id==='dbx' && p===race));
  assert.equal(result.trace.filter(([cmd,,p])=>[cached,missing,unreadable,race].includes(p) && cmd!=='GET').length,0);
  assert.equal(result.trace.filter(([cmd,,p])=>[cached,missing,unreadable].includes(p) && cmd==='GET').length,0);
  assert.equal(result.success,0,'held imports are not a completed sync');
  assert.equal(result.holds.find(x=>x.path===missing)?.reason,'dropbox-only');
  assert.equal(result.holds.find(x=>x.path===unreadable)?.reason,'unverified');
  assert.equal(result.holds.find(x=>x.path===race)?.reason,'unverified','snapshot/metadata mismatch is not a claim of absence');
  assert.equal(graphReads.filter(x=>x.path===graph+'/children').length,1,'amortizes one full listing in this cycle');
  await page.close(); await open(false);
  assert.deepEqual((await page.evaluate(()=>Ultima.sync.listDropboxReview())).map(x=>x.path).sort(),[missing,cached,unreadable,race].sort());
  if (process.env.SHOTS) {
    for (const width of [390,1120]) {
      await page.setViewportSize({width,height:width===390?820:800});
      if (width===1120) { await page.close(); await open(false); await page.setViewportSize({width,height:800}); }
      await page.locator('#signin').click();
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      await page.getByRole('button',{name:'Sync',exact:true}).click();
      await page.getByRole('button',{name:'Review items',exact:true}).click();
      await page.getByText('4 items waiting. Nothing imported or deleted.',{exact:true}).waitFor();
      await page.getByText('/nodes/missing.json',{exact:true}).waitFor();
      await page.getByRole('heading',{name:'Dropbox review'}).scrollIntoViewIfNeeded();
      await page.screenshot({path:`${process.env.SHOTS}/ultima-dropbox-review-${width}.png`,animations:'disabled'});
    }
  }
  // Same Dropbox revision never reappears in the delta after migration. OneDrive
  // comes back on the same account, and Dropbox has also removed two held files.
  phase='recovered';
  await page.close(); await open(false); await page.evaluate(()=>Ultima.sync.run(true));
  const recovery=await page.evaluate(async paths=>({
    rows:await Ultima.sync.listDropboxReview(), files:await Promise.all(paths.map(p=>Ultima.store.get(p))), trace
  }),[missing,cached,unreadable,race]);
  assert.deepEqual(recovery.rows.map(x=>[x.path,x.reason]).sort(),[[cached,'device-only'],[missing,'dropbox-only']]);
  assert.equal(JSON.parse(recovery.files[0].content).title,'New legitimate OneDrive copy');
  assert.equal(recovery.files[0].revs.dbx,undefined,'a newly paired path does not admit the previously verified Dropbox-only bytes');
  assert.equal(JSON.parse(recovery.files[1].content).title,'Existing local edit retained');
  assert.equal(recovery.files[1].dirty,true);
  assert.equal(recovery.files[2].revs.dbx,'db-unknown','exact equal bytes recover the same unverified backup revision after reload');
  assert.equal(recovery.files[3],undefined,'verified vanished, no cached copy, no resurrection');
  assert.ok(!recovery.trace.some(([op,,p])=>[missing,cached,race].includes(p)&&op!=='GET'));
  await page.evaluate(async p=>{
    await Ultima.store.mutateFile(p,row=>{ row.v++; row.dirty=true; row.content=JSON.stringify({v:1,title:'Ordinary edit after recovery'}); return row; });
    await Ultima.sync.run(true);
  },unreadable);
  const laterWrites=await page.evaluate(p=>trace.filter(([op,,path])=>op==='PUT'&&path===p).map(([,id])=>id).sort(),unreadable);
  assert.deepEqual(laterWrites,['dbx','od'],'normal paired writes resume after a safe recovery');
  for (const deleted of ['initial-missing','delta-missing']) {
    phase=deleted; await page.close(); await open(true);
    // Interrupt the hold write for the missing cached backup. The original
    // revision remains visible until the fence can be stored; retry the same
    // folder omission/delta with the same local database on a new page.
    await page.evaluate(async p=>{
      const set=Ultima.store.setCloudDeleteJob;
      Ultima.store.setCloudDeleteJob=(key,...args)=>{
        if (key.startsWith('dropbox.review-v1.') && key.endsWith(p)) throw Error('Interrupted provenance write');
        return set(key,...args);
      };
      await Ultima.sync.run(true);
      const row=await Ultima.store.get(p);
      if (row.revs.dbx!=='db-cached' || await Ultima.store.getMeta('cursor.dbx')!=='old-cursor' || trace.some(([op,,path])=>op==='PUT'&&path===p)) throw Error('An interrupted provenance write lost protection');
    },cached);
    await page.close(); await open(false); await page.evaluate(()=>Ultima.sync.run(true));
    const vanished=await page.evaluate(async p=>({row:await Ultima.store.get(p),rows:await Ultima.sync.listDropboxReview(),cursor:await Ultima.store.getMeta('cursor.dbx'),trace}),cached);
    assert.equal(vanished.row.revs.dbx,undefined);
    assert.equal(vanished.row.dropboxReviewOnly,true);
    assert.equal(vanished.rows.find(row=>row.path===cached)?.reason,'device-only');
    assert.equal(vanished.cursor,'dbx-cursor');
    assert.ok(!vanished.trace.some(([op,,p])=>['PUT','DELETE'].includes(op)&&p===cached));
    phase='disconnected';
    await page.close(); await open(false);
    await page.evaluate(async p=>{
      await Ultima.sync.forget('dbx');
      await Ultima.store.mutateFile(p,row=>{ row.v++; row.dirty=true; row.content=JSON.stringify({v:1,title:'Edited while disconnected'}); return row; });
      await Ultima.store.put({path:'/nodes/newlocal.json',v:1,revs:{},sv:{},dirty:true,content:JSON.stringify({v:1,title:'New local work'})});
      await Ultima.sync.run(true);
    },cached);
    const offlineBackup=await page.evaluate(async p=>({row:await Ultima.store.get(p),review:await Ultima.sync.listDropboxReview(),trace}),cached);
    assert.deepEqual(offlineBackup.review,[],'pair-scoped rows are no longer visible');
    assert.equal(offlineBackup.row.dropboxReviewOnly,true);
    assert.equal(JSON.parse(offlineBackup.row.content).title,'Edited while disconnected');
    assert.ok(!offlineBackup.trace.some(([op,,p])=>['PUT','DELETE'].includes(op)&&p===cached),'record fence does not depend on the paired review');
    assert.ok(offlineBackup.trace.some(([op,id,p])=>op==='PUT'&&id==='od'&&p==='/nodes/newlocal.json'));
  }
  phase='baseline';
  for (const mode of ['missing-root','partial']) {
    graphMode=mode;
    await page.close(); await open(true); await page.evaluate(()=>Ultima.sync.run(true));
    const rows=await page.evaluate(()=>Ultima.sync.listDropboxReview());
    assert.equal(rows.find(x=>x.path===missing)?.reason,'unverified');
    assert.equal(await page.evaluate(x=>Ultima.store.get(x),missing),undefined);
  }
  await page.evaluate(()=>{window.owner.dbx='other-dbx';});
  assert.deepEqual(await page.evaluate(()=>Ultima.sync.listDropboxReview()),[]);
  console.log('Chromium: held unknown Dropbox files with no payload import or provider write, stopped cached push and disappearance during download, preserved matched edits and genuine local upload, kept pending status and account-scoped holds across reload. No restore/delete action.');
} finally { await browser.close(); }
