/* Local synthetic integration for the shipped adapters, IndexedDB, Sync and Settings. */
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8913/');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const artifactVersion = [ 'b7a1bbd46e', process.env.BRIDGE_VERSION, process.env.DEACT_VERSION, process.env.WRITER_VERSION ];
assert.ok(artifactVersion.every(Boolean));
async function release(index) {
  await writeFile(process.env.SELECTOR,String(index));
  const {v} = await (await fetch(new URL('files.json',base))).json();
  assert.equal(v,artifactVersion[index]);
}
const out = process.env.SHOTS;
const body = '{"v":1,"title":"Fixture note","body":"one"}';
const path = '/notes/sample.json', cloudName = 'notes~sample.json';
const remoteRoot = '/v1.0/me/drive/special/approot';
const odFixture = 'fixture-onedrive', dbFixture = 'fixture-dropbox';
const cardName = /^ultima-device-[0-9a-f]{32}\.device$/;
const audioID = 'fixture-audio-after-reload', audioName = 'records~' + audioID + '.webm', audioPath = '/records/' + audioID + '.webm';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });

async function run({ width = 390, mode = 'fresh', dbx = true, shot = '', phone = width === 390, reload = false, deactivate = '' } = {}) {
  const mobile = width === 390;
  const ctx = await browser.newContext({ ...(mobile ? devices['iPhone 13'] : phone ? {userAgent:devices['iPhone 13'].userAgent} : {}), viewport: { width, height: mobile ? 760 : 860 }, timezoneId: 'Asia/Riyadh', locale: 'en-US', serviceWorkers: 'block' });
  let revision = 0;
  const errors = [], trace = [], removed = [];
  let metaFailure = '', changedAccount = false, removeAtRerun = '';
  const ordinaryReads = () => trace.filter(([op,path])=>op==='read' && path.includes('.device:') && !path.endsWith('/content')).length;
  function removeForFixture() { if (!removeAtRerun) return false; od.delete(removeAtRerun); removeAtRerun=''; return true; }
  const od = new Map([[cloudName,{ rev:'"od-note"', text:body }]]);
  const db = new Map([[path,{ rev:'db-note', text:mode === 'cloud-divergent' ? body + ' ' : body }]]);
  const protect = 'ultima-trash-' + '1'.repeat(64) + '.marker';
  const marker = { rev:'protect-rev', text:'{"v":1,"action":"restore","owner":""}' };
  const other = 'ultima-device-' + '2'.repeat(32) + '.device';
  const otherText = JSON.stringify({schema:1,id:'2'.repeat(32),label:'Computer',lastOk:1700000000000});
  od.set(protect,marker); db.set('/' + protect,marker);
  if (deactivate === 'other') {
    od.set(other,{rev:'other-od',text:otherText}); db.set('/' + other,{rev:'other-db',text:otherText});
  }
  const stage = 'https://fixture.1drv.com/staging/';
  const authOD = 'Bearer od-fixture-token', authDB = 'Bearer dbx-fixture-token';
  const isWrite = req => req.method() === 'DELETE' || req.method() !== 'GET' && /[Uu]pload|delete|staging|\/content$/.test(new URL(req.url()).pathname);
  const val = (rev, text) => ({ name: '', file: {}, eTag: rev, size: Buffer.byteLength(text), lastModifiedDateTime:'2026-12-25T14:00:00.000Z' });
  async function wire(ctx) {
  await ctx.addInitScript(({ mode, dbx, odFixture, dbFixture }) => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.theme', 'light');
    const exp = Date.now() + 3600000;
    if (mode !== 'dbx-only') localStorage.setItem('ultima.od.token', JSON.stringify({access:'od-fixture-token',exp,account:{id:odFixture,name:'Fixture user',email:'sample@example.test'}}));
    if (dbx) {
      localStorage.setItem('ultima.dbx.token', JSON.stringify({access:'dbx-fixture-token', exp}));
      localStorage.setItem('ultima.dbx.account', JSON.stringify({id:dbFixture,name:'Fixture user',email:'sample@example.test'}));
    }
  }, { mode, dbx, odFixture, dbFixture });
  await ctx.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), auth = req.headers().authorization;
    const json = (value, status = 200) => route.fulfill({ json: value, status, ...(status===429||status===503?{headers:{'Retry-After':'.01'}}:{}) });
    if (url.origin === base.origin) {
      if (url.pathname.endsWith('/files.json') && url.searchParams.has('device-check')) {
        trace.push(['release', url.search]);
      }
      return route.continue();
    }
    trace.push([isWrite(req) ? 'write' : 'read', url.pathname]);
    if (url.href.startsWith(stage)) {
      assert.equal(auth, undefined);
      const n = decodeURIComponent(url.pathname.split('/').pop());
      assert.ok(cardName.test(n) || n === audioName); assert.ok(!od.has(n));
      const bytes = req.postDataBuffer(), text = n === audioName ? bytes : bytes.toString(), rev = '"device-' + (++revision) + '"';
      od.set(n, { rev, text }); return json(val(rev,text), 201);
    }
    if (url.hostname === 'graph.microsoft.com') {
      assert.equal(auth, authOD);
      if (url.pathname === remoteRoot && req.method() === 'GET') return json({id:'fixture-root'});
      if (url.pathname === '/v1.0/me/drive/items/fixture-root:/Cloud%20files:') return json({id:'fixture-folder',folder:{}});
      if (url.pathname === '/v1.0/me/drive/items/fixture-folder:/Empty.txt:/content' && req.method() === 'PUT') {
        assert.equal(req.headers()['if-none-match'], '*');
        if (removeForFixture() && mode!=='already-dispatched') return json({},401);
        return json({id:'fixture-attachment',name:'Empty.txt',size:0,eTag:'attachment-rev',file:{}});
      }
      if (url.pathname === remoteRoot + '/children' || url.pathname === remoteRoot + '/delta') {
        if (mode === 'unavailable') return json({ reason:'offline' }, 500);
        if (mode === 'partial-inventory' && url.pathname.endsWith('/children')) return json({ '@odata.nextLink':'https://graph.microsoft.com' + remoteRoot + '/children?next=1' });
        const value = [...od].map(([name, f])=>({...val(f.rev,f.text),name,id:name}));
        return json({value,'@odata.deltaLink':'https://graph.microsoft.com' + remoteRoot + '/delta'});
      }
      const [, raw, action = ''] = url.pathname.slice(remoteRoot.length).match(/^:\/([^:]+):(?:\/(.*))?$/) || [];
      if (!raw) return json({}, 404);
      const n = decodeURIComponent(raw), found = od.get(n);
      if (action === 'createUploadSession') {
        assert.ok(cardName.test(n) || n === audioName); assert.equal(req.postDataJSON().item['@microsoft.graph.conflictBehavior'], 'fail');
        if (mode==='od-upload-chunk') removeForFixture();
        return json({uploadUrl:stage + encodeURIComponent(n)});
      }
      if (action === 'content' && req.method() === 'PUT') {
        if (mode.startsWith('od-update-') && n===cloudName && removeForFixture()) return json({},Number(mode.split('-').at(-1)));
        assert.ok(cardName.test(n) || mode==='volume' && /^notes~volume-\d+\.json$/.test(n)); assert.equal(req.headers()['if-match'],found.rev);
        const text = req.postDataBuffer().toString(), rev = '"device-' + (++revision) + '"';
        od.set(n,{rev,text}); return json(val(rev,text));
      }
      if (req.method() === 'DELETE') {
        if(mode==='od-remove-401' && n===cloudName && removeForFixture()) return json({},401);
        assert.match(n, cardName);
        if (!found) return json({},404);
        if (req.headers()['if-match'] !== found.rev) return json({},412);
        od.delete(n); removed.push(['od',n]);
        return route.fulfill({status:204,body:''});
      }
      if (!found) return json({}, 404);
      if (!action && cardName.test(n) && metaFailure) {
        if (metaFailure === 'scope') {
          metaFailure = ''; changedAccount = true;
          await page.evaluate(() => {
            const t = JSON.parse(localStorage.getItem('ultima.od.token'));
            localStorage.setItem('ultima.od.token',JSON.stringify({...t,account:{id:'different-synthetic-account'}}));
          });
        } else if (metaFailure === 'malformed') return json({});
        else return json({},Number(metaFailure));
      }
      if (action === 'content') return route.fulfill({ body:found.text, contentType:'text/plain' });
      return json(val(found.rev,found.text));
    }
    if (url.hostname.endsWith('dropboxapi.com')) {
      assert.equal(auth, authDB);
      if (url.pathname.endsWith('/users/get_current_account')) return json({account_id:dbFixture,email:'sample@example.test',name:{display_name:'Fixture user'}});
      if (url.pathname.includes('/list_folder')) {
        const entries = [...db].map(([p,f])=>({'.tag':'file',path_display:p,rev:f.rev}));
        return json({entries,cursor:'synthetic',has_more:false});
      }
      const args = req.headers()['dropbox-api-arg'] ? JSON.parse(req.headers()['dropbox-api-arg']) : req.postDataJSON();
      if (mode==='dbx-file-chunk' && url.pathname.endsWith('/get_metadata') && args.path==='/Cloud files') return json({'.tag':'folder'});
      if (mode==='dbx-file-chunk' && url.pathname.endsWith('/upload_session/start')) { removeForFixture(); return json({session_id:'fixture-session'}); }
      const found = db.get(args.path);
      const metadata = rev => ({'.tag':'file',rev});
      if (url.pathname.endsWith('/upload')) {
        if(mode==='backup-401' && cardName.test(args.path.slice(1)) && removeForFixture()) return json({},401);
        if (args.path===path && mode.startsWith('dbx-update-') && removeForFixture()) return mode.endsWith('busy') ? json({error_summary:'too_many_write_operations'},409) : json({},Number(mode.split('-').at(-1)));
        assert.ok(cardName.test(args.path.slice(1)) || args.path === audioPath);
        assert.equal(args.mode['.tag'], found ? 'update' : 'add');
        if (found) assert.equal(args.mode.update, found.rev);
        const text = args.path === audioPath ? req.postDataBuffer() : req.postData(), rev = 'db-' + (++revision);
        db.set(args.path,{rev,text}); return json(metadata(rev));
      }
      if (!found) return json({error_summary:'path/not_found/'},409);
      if (url.pathname.endsWith('/delete_v2')) {
        if (mode==='dbx-remove-401' && args.path===path && removeForFixture()) return json({},401);
        assert.match(args.path.slice(1),cardName);
        assert.equal(args.parent_rev,found.rev);
        db.delete(args.path); removed.push(['dbx',args.path.slice(1)]);
        return json({metadata:metadata(found.rev)});
      }
      if (url.pathname.endsWith('/download')) return route.fulfill({ body:found.text, headers:{'Access-Control-Allow-Origin':base.origin,'Access-Control-Expose-Headers':'Dropbox-API-Result','Dropbox-API-Result':JSON.stringify(metadata(found.rev))} });
      return json(metadata(found.rev));
    }
    errors.push('Unexpected outbound destination');
    return route.abort();
  });
  }
  await wire(ctx);
  const actorContext = await browser.newContext({viewport:{width:1280,height:860},serviceWorkers:'block'});
  await wire(actorContext);
  const page = await ctx.newPage(), actor = await actorContext.newPage();
  const openSync = async p => {
    await p.locator('#signin.on').waitFor();
    await p.locator('#signin.on').click();
    await p.getByRole('button',{name:'Settings',exact:true}).click();
    await p.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
  };
  const sync = p=>p.evaluate(()=>Ultima.sync.run());
  const pause = p=>p.evaluate(()=>{
    const id=Ultima.odAuth.identity()?.id;
    return id ? localStorage.getItem('ultima.device-paused.'+encodeURIComponent(id)) : null;
  });
  const device = p=>p.evaluate(()=>localStorage.getItem('ultima.device-card'));
  const recount = ()=>trace.filter(([op])=>op==='write').length;
  const note = p=>p.evaluate(()=>Ultima.store.get('/notes/sample.json'));
  const rejectAttachment = p=>p.evaluate(async()=>{
    try { await Ultima.cloudFiles.upload('od',new File([], 'Empty.txt')); return false; }
    catch (e) { return e.kind==='device-hold'; }
  });
  try {
    for(const p of [page,actor]) p.on('pageerror',e=>errors.push(e.message));
    await release(0);
    await page.goto(base.href); await openSync(page); await page.bringToFront();
    await page.getByRole('button',{name:'Sync now',exact:true}).click();
    await page.waitForFunction(()=>Ultima.sync.status.lastOk>0);
    const id = await device(page), name='ultima-device-'+id+'.device';
    assert.equal((await note(page)).content,body); assert.ok(od.has(name));
    const heldClip={nid:'held-prior-audio',data:'data:audio/webm;base64,AQID'};
    await page.evaluate(c=>Ultima.store.addQueue(c),heldClip);
    let writes=recount();
    await release(1); await page.reload(); await page.locator('#signin.on').waitFor();
    assert.equal(await device(page),id); assert.equal(await pause(page),null);
    assert.equal(await page.evaluate(()=>localStorage.getItem('ultima.sync')),'0');
    assert.equal((await page.evaluate(()=>Ultima.store.queueAll()))[0].data,heldClip.data);
    assert.equal(await rejectAttachment(page),false,'Auto sync off still admits direct attachment');
    assert.equal(recount(),writes+1);
    await page.evaluate(() => { Ultima.odAuth.token=async ()=>'od-fixture-token'; Ultima.dbxAuth.token=async ()=>'dbx-fixture-token'; });
    if (mode==='scoped-absence') {
      const source=structuredClone(od.get(name));
      const original=await page.evaluate(()=>JSON.parse(localStorage.getItem('ultima.od.token')));
      const setIdentity=account=>page.evaluate(t=>localStorage.setItem('ultima.od.token',JSON.stringify(t)),{...original,account});
      const other={...original.account,id:'fixture-other-onedrive'};
      od.delete(name);
      await setIdentity(other);
      writes=recount(); await sync(page);
      let status=await page.evaluate(()=>Ultima.sync.status);
      assert.equal(status.kind,'device-hold'); assert.match(status.error,/different cloud account setup/);
      assert.equal(await pause(page),null); assert.equal(recount(),writes);
      assert.equal(await page.evaluate(id=>Ultima.store.getMeta('device.enrolled.'+id),id),JSON.stringify([['dbx',dbFixture],['od',odFixture]]));
      await setIdentity(original.account); od.set(name,source);
      assert.equal(await pause(page),null); assert.equal(await rejectAttachment(page),false,'valid A works after returning from absent B');
      od.delete(name); await sync(page);
      assert.equal(await pause(page),id,'confirmed absence in enrolled A is sticky only for A');
      await setIdentity(other); assert.equal(await pause(page),null);
      await setIdentity(original.account); assert.equal(await pause(page),id);
      assert.ok(!od.has(name)); assert.equal((await note(page)).content,body);
      console.log('Scoped absence: unmatched B held without pause or writes, valid A admitted on return, confirmed A absence pauses A only.');
      return;
    }
    if (mode==='backup-401') {
      await page.evaluate(async()=>{for(const c of await Ultima.store.queueAll()) await Ultima.store.queueRemove(c.id);});
      const oldBackup=structuredClone(db.get('/'+name));
      removeAtRerun=name;
      const before=trace.length;
      await page.evaluate(()=>Ultima.sync.run(true));
      const writes=trace.slice(before).filter(([what,path])=>what==='write'&&path.endsWith('/upload'));
      assert.equal(writes.length,1,'Dropbox backup did not retry its mutation after authoritative removal');
      assert.ok(!od.has(name)); assert.deepEqual(db.get('/'+name),oldBackup);
      const reviewed=await page.evaluate(()=>Ultima.devices.note());
      assert.match(reviewed,/Dropbox device backup could not be verified/);
      await sync(page);
      assert.equal(await pause(page),id); assert.ok(!od.has(name));
      assert.deepEqual(db.get('/'+name),oldBackup);
      console.log('Backup 401: authoritative absence suppressed the retry; Dropbox stayed unchanged and next ordinary sync did not resurrect the card.');
      return;
    }
    if (mode==='actual-migration-rollback') {
      await page.evaluate(async()=>{for(const c of await Ultima.store.queueAll()) await Ultima.store.queueRemove(c.id);});
      await release(3); await page.reload(); await page.locator('#signin.on').waitFor(); await page.bringToFront();
      await sync(page);
      const migrated=structuredClone(od.get(name)), backup=structuredClone(db.get('/'+name));
      assert.equal(JSON.parse(migrated.text).schema,2); assert.equal(JSON.parse(migrated.text).id,id);
      assert.deepEqual(JSON.parse(migrated.text).appliedDeletions,[]);
      assert.equal(backup.text,migrated.text);
      await release(1); await page.reload(); await page.locator('#signin.on').waitFor();
      assert.deepEqual((await page.evaluate(()=>Ultima.devices.list())).map(r=>r.id),[id]);
      await page.evaluate(()=>Ultima.sync.run(true));
      assert.deepEqual(od.get(name),migrated); assert.deepEqual(db.get('/'+name),backup);
      assert.equal(await device(page),id); assert.equal(await pause(page),null);
      assert.equal((await note(page)).content,body);
      console.log('Actual writer first sync migrated the same ID; same-origin rollback to guard verified and preserved both exact v2 copies.');
      return;
    }
    if (mode==='volume') {
      for(let i=0;i<24;i++) od.set('notes~volume-'+i+'.json',{rev:'v-'+i,text:body});
      await sync(page);
      await page.evaluate(async()=>{
        for(let i=0;i<24;i++) {
          const path='/notes/volume-'+i+'.json';
          await Ultima.store.mutateFile(path,r=>({...r,content:r.content+' ',dirty:true,v:r.v+1}));
        }
      });
      const before=ordinaryReads(), sent=recount();
      await sync(page);
      assert.ok([...od].filter(([k])=>k.startsWith('notes~volume-')).every(([,v])=>v.text===body+' '));
      const count=ordinaryReads()-before;
      assert.equal( trace.filter(([what,path])=>what==='write'&&path.includes('notes~volume-')).length,24);
      assert.ok(count<=32,'bounded verification reads for a representative 24-file sync: '+count);
      console.log('24-file OneDrive synthetic sync: '+(recount()-sent)+' writes including registry, '+count+' authoritative card metadata reads.');
      return;
    }
    if (mode!=='self' && mode!=='other') {
      writes=recount(); removeAtRerun=name;
      const held = await page.evaluate(async ({mode,path,body,audioPath})=>{
        const U=Ultima;
        try {
          if (mode.startsWith('od-update-')) await U.od.upload(path,body,'"od-note"');
          else if(mode.startsWith('dbx-update-')) await U.dbx.upload(path,body,'db-note');
          else if(mode==='od-remove-401') await U.od.remove(path,'"od-note"');
          else if(mode==='dbx-remove-401') await U.dbx.remove(path,'db-note');
          else if(mode==='od-upload-chunk') await U.od.upload(audioPath,'data:audio/webm;base64,AQID',null);
          else if(mode==='dbx-file-chunk') await U.cloudFiles.upload('dbx',new File(['xx'],'Fixture.txt'));
          else await U.cloudFiles.upload('od',new File([], 'Empty.txt'));
          return false;
        } catch (e) { if (e.kind!=='device-hold') throw e; return true; }
      },{mode,path,body,audioPath});
      assert.equal(held,mode!=='already-dispatched');
      assert.equal(recount(),writes+1,'no second dispatch'); assert.ok(!od.has(name));
      assert.equal(await rejectAttachment(page),true,'later independent write also holds');
      assert.equal(recount(),writes+1); assert.equal(await pause(page),id);
      if (mode==='already-dispatched') console.log('Already dispatched PUT may complete despite record removal; subsequent write held.');
      else console.log(mode+': initial dispatch reached fixture, no retry/new chunk sent after card removal.');
      return;
    }
    for(const failure of ['401','429','500','malformed','scope']) {
      metaFailure=failure; writes=recount();
      assert.equal(await rejectAttachment(page),true);
      assert.equal(await pause(page),null,'unknown failure cannot become sticky deactivation');
      assert.equal(recount(),writes);
      metaFailure='';
      if(changedAccount) {
        changedAccount=false; await page.reload(); await page.locator('#signin.on').waitFor();
      }
    }
    // Exercise exact v2 rollback read compatibility without applying or writing any evidence.
    const saved=structuredClone(od.get(name)), originalBackup=structuredClone(db.get('/'+name));
    const v2=JSON.stringify({...JSON.parse(saved.text),schema:2,appliedDeletions:['a'.repeat(64)]});
    od.set(name,{rev:'synthetic-v2-od',text:v2}); db.set('/'+name,{rev:'synthetic-v2-db',text:v2});
    const rows=await page.evaluate(()=>Ultima.devices.list()); assert.equal(rows[0].id,id);
    await page.evaluate(async()=>{for(const c of await Ultima.store.queueAll()) await Ultima.store.queueRemove(c.id);});
    await page.evaluate(()=>Ultima.sync.run(true));
    assert.equal(od.get(name).rev,'synthetic-v2-od'); assert.equal(db.get('/'+name).rev,'synthetic-v2-db');
    od.set(name,saved); db.set('/'+name,originalBackup);
    // Keep a guard tab warm during the later action, in addition to a fresh rollback load.
    const warm = await ctx.newPage(); await warm.goto(base.href); await warm.locator('#signin.on').waitFor();
    await warm.evaluate(()=>Ultima.devices.requireAdmission());
    await release(2);
    await page.reload(); await openSync(page); await page.bringToFront();
    if(mode==='other') {
      await actor.goto(base.href); await openSync(actor); await actor.bringToFront();
      await actor.getByRole('button',{name:'Sync now',exact:true}).click();
      await actor.waitForFunction(()=>Ultima.sync.status.lastOk>0);
    }
    const source=mode==='other'?actor:page;
    const button = mode==='other'?source.locator('.sync-device').filter({hasText:'Phone'}).getByRole('button',{name:/^Deactivate phone/}):source.getByRole('button',{name:'Deactivate this device',exact:true});
    await button.click(); await source.getByRole('button',{name:'Deactivate device',exact:true}).click();
    await source.getByText('Device deactivated. Local files and recordings were kept.',{exact:true}).waitFor();
    assert.ok(!od.has(name)); assert.ok(!db.has('/'+name));
    writes=recount();
    await release(1);
    assert.equal(await rejectAttachment(warm),true,'warm guard rechecks card'); assert.equal(await pause(warm),id);
    await page.reload(); await openSync(page); await page.bringToFront();
    await page.getByRole('button',{name:'Sync now',exact:true}).click();
    await page.waitForFunction(()=>Ultima.sync.status.deviceHeld);
    assert.equal(await rejectAttachment(page),true);
    assert.equal(await pause(page),id); assert.equal(await device(page),id);
    assert.ok(!od.has(name)); assert.equal(recount(),writes);
    const pending = await page.evaluate(async()=>{
      await Ultima.audio.save('blocked-after-deactivate','data:audio/webm;base64,AQID'); await Ultima.audio.idle();
      return (await Ultima.store.queueAll())[0];
    });
    assert.equal(pending.data,heldClip.data); assert.equal(recount(),writes);
    assert.equal((await note(page)).content,body);
    // Old queued data is intentionally preserved; explicit test-only removal permits deliberate clean rejoin.
    await page.evaluate(async id=>Ultima.store.queueRemove(id),pending.id);
    await release(2);
    await page.reload(); await openSync(page); await page.bringToFront();
    await page.getByRole('button',{name:'Check and rejoin',exact:true}).click();
    await page.getByText('This device rejoined after checking the cloud. Choose Sync now to sync.').waitFor();
    assert.notEqual(await device(page),id); assert.equal(await pause(page),null);
    assert.ok(!od.has(name)); assert.deepEqual(od.get(protect),marker);
    assert.equal((await note(page)).content,body);
    assert.deepEqual(errors,[]);
    console.log('Prior exact build → guard → Deactivate → guard → Deactivate; '+mode+' deactivation survives ordinary sync, direct attachment and audio; deliberate clean forward rejoin allocates a new ID.');
  } catch(e) { console.error({mode,errors,trace:trace.slice(-24),removed,panel:await page.locator('#sets').textContent(),status:await page.evaluate(()=>Ultima.sync.status)}); throw e; }
  finally { await actorContext.close(); await ctx.close(); }
}
try { for(const mode of (process.env.MODES||'self,other,attachment-401,already-dispatched,od-update-401,od-update-429,od-update-503,od-remove-401,dbx-update-401,dbx-update-429,dbx-update-busy,dbx-remove-401,od-upload-chunk,dbx-file-chunk,volume,scoped-absence,backup-401,actual-migration-rollback').split(',')) await run({mode,dbx:mode!=='volume'}); } finally { await browser.close(); }
