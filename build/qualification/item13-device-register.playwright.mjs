/* Local synthetic integration for the shipped adapters, IndexedDB, Sync and Settings. */
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8913/');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const manifest = await (await fetch(new URL('files.json', base))).json();
const out = process.env.SHOTS;
const rollbackGeneration = process.env.ROLLBACK_GENERATION_TREE;
const rollback = rollbackGeneration || process.env.ROLLBACK_TREE, reconnect = process.env.ROLLBACK_RECONNECT;
const parityTree=process.env.LEGACY_PARITY_TREE;
if(parityTree)assert.equal(JSON.parse(await readFile(resolve(parityTree,'files.json'),'utf8')).v,'e3fdf15e50','exact #449 required for legacy parity');
if (rollback) assert.ok(isAbsolute(rollback));
if (rollbackGeneration) assert.equal(JSON.parse(await readFile(resolve(rollback,'files.json'),'utf8')).v,'e3fdf15e50','expected released #449 manifest');
const body = '{"v":1,"title":"Fixture note","body":"one"}';
const path = '/notes/sample.json', cloudName = 'notes~sample.json';
const remoteRoot = '/v1.0/me/drive/special/approot';
const odFixture = 'fixture-onedrive', dbFixture = 'fixture-dropbox';
const cardName = /^ultima-device-[0-9a-f]{32}\.device$/;
const audioID = 'fixture-audio-after-reload', audioName = 'records~' + audioID + '.webm', audioPath = '/records/' + audioID + '.webm';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
async function selectCloudVersion(page) {
  await page.getByRole('button',{name:/^Check (device|again)$/}).click();
  await page.getByRole('button',{name:'Delete all local and use cloud version',exact:true}).click();
  return page.getByRole('button',{name:'Rejoin device',exact:true});
}


async function run({ width = 390, mode = 'fresh', dbx = true, shot = '', phone = width === 390, reload = false, deactivate = '', deletion = '', audioPurge = '', authorityFault = '404', parityOld = false } = {}) {
  const mobile = width === 390;
  const ctx = await browser.newContext({ ...(mobile ? devices['iPhone 13'] : phone ? {userAgent:devices['iPhone 13'].userAgent} : {}), viewport: { width, height: mobile ? 760 : 860 }, timezoneId: 'Asia/Riyadh', locale: 'en-US', serviceWorkers: 'block' });
  let revision = 0, serveRollback = parityOld, injected=0;
  const wire=[];
  const errors = [], trace = [], removed = [];
  let changeOnDelete = false, suppressDelete = false, deletedCard, deletedName, dbDeleteAttempts = 0, backupSold = false, rejoinRace = false;
  let loseReadback=false, failedReadbackName='', flipAuthority=null;
  const targetPath='/nodes/delete-fixture.json', targetName='nodes~delete-fixture.json';
  const restorePath='/nodes/abcdefghijkl.json', restoreName='nodes~abcdefghijkl.json';
  const heldPath='/nodes/zyxwvutsrqpo.json', restoreText=title=>JSON.stringify({v:1,id:'abcdefghijkl',title});
  const targetText=title=>JSON.stringify({v:1,id:'delete-fixture',title,parent:null,order:0});
  const providerEdits=[]; let createdCopy=null, dbDeleted=false, audioRemoved=false, missingAudioReads=0;
  const audioWrites=[];
  const od = new Map([[cloudName,{ rev:'"od-note"', text:body }]]);
  const db = new Map([[path,{ rev:'db-note', text:mode === 'cloud-divergent' ? body + ' ' : body }]]);
  if (mode.startsWith('returning-notes')) od.set(restoreName,{rev:'note-base-rev',text:restoreText('Cloud version')});
  if (deletion) { od.set(targetName,{rev:'delete-od',text:targetText('Original')}); db.set(targetPath,{rev:'delete-db',text:targetText('Original')}); }
  if (audioPurge) { od.set(audioName,{rev:'audio-od',text:Buffer.from([1,2,3])}); db.set(audioPath,{rev:'audio-db',text:Buffer.from([1,2,3])}); }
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
  const isWrite = req => req.method() === 'DELETE' || req.method() !== 'GET' && /upload|delete|staging|\/content$/i.test(new URL(req.url()).pathname);
  const val = (rev, text) => ({ name: '', file: {}, eTag: rev, size: Buffer.byteLength(text), createdDateTime:'2026-12-25T12:00:00.000Z', lastModifiedDateTime:'2026-12-25T14:00:00.000Z' });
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
    const json = (value, status = 200) => route.fulfill({ json: value, status });
    if (url.origin === base.origin) {
      if (serveRollback) {
        const tree=parityOld?parityTree:rollback;
        const p=resolve(tree,'.'+(url.pathname==='/'?'/index.html':url.pathname));
        const local=relative(tree,p);
        if (!local || local.startsWith('..') || isAbsolute(local) || !(await stat(p).catch(()=>null))?.isFile()) return route.fulfill({status:404,body:'Not in the rollback artifact'});
        return route.fulfill({path:p});
      }
      if (url.pathname.endsWith('/files.json') && url.searchParams.has('device-check')) {
        trace.push(['release', url.search]);
        if (mode === 'account-switch' && trace.filter(([op]) => op === 'release').length === 2) {
          await page.evaluate(() => {
            const token = JSON.parse(localStorage.getItem('ultima.od.token'));
            localStorage.setItem('ultima.od.token', JSON.stringify({...token,account:{ id:'changed-fixture-id' }}));
          });
        }
        return json(mode === 'stale-release' ? { ...manifest, deviceRelease:'f'.repeat(64) } : manifest);
      }
      return route.continue();
    }
    trace.push([isWrite(req) ? 'write' : 'read', url.pathname]);
    if(mode==='authority-off'||mode==='authority-hold') {
      wire.push([req.method(),url.hostname,url.pathname,req.headers()['if-match']||null,req.headers()['if-none-match']||null]);
      if(/ultima-g2-|\.u2data/i.test(url.pathname)) {
        injected++;
        if(authorityFault==='abort')return route.abort();
        if(authorityFault==='malformed')return route.fulfill({status:200,body:'malformed'});
        return json({},Number(authorityFault));
      }
    }
    if (url.href.startsWith(stage)) {
      assert.equal(auth, undefined);
      const n = decodeURIComponent(url.pathname.split('/').pop());
      var isNew=mode==='returning-notes-new' && /^nodes~[A-Za-z0-9_-]{12}\.json$/.test(n);
      assert.ok(cardName.test(n) || n === audioName || isNew); assert.ok(!od.has(n));
      if(isNew) { assert.notEqual(n,heldPath.replace('/nodes/','nodes~'));createdCopy=n;providerEdits.push('new-note'); }
      const bytes = req.postDataBuffer(), text = n === audioName ? bytes : bytes.toString(), rev = '"device-' + (++revision) + '"';
      od.set(n, { rev, text });
      if (loseReadback && cardName.test(n)) { failedReadbackName=n; loseReadback=false; }
      if(rejoinRace && deactivate==='rejoin-inflight') { od.set(deletedName,{...deletedCard,rev:'recreated-inflight'}); rejoinRace=false; }
      return json({...val(rev,text),name:n,parentReference:{id:'fixture-root'}}, 201);
    }
    if (url.hostname === 'graph.microsoft.com') {
      assert.equal(auth, authOD);
      if (url.pathname === remoteRoot && req.method() === 'GET') return json({id:'fixture-root',folder:{}});
      if (url.pathname === '/v1.0/me/drive/items/fixture-root:/Cloud%20files:') return json({id:'fixture-folder',folder:{}});
      if (url.pathname === '/v1.0/me/drive/items/fixture-folder:/Empty.txt:/content' && req.method() === 'PUT') {
        assert.equal(req.headers()['if-none-match'], '*');
        return json({id:'fixture-attachment',name:'Empty.txt',size:0,eTag:'attachment-rev',file:{}});
      }
      if (url.pathname === remoteRoot + '/children' || url.pathname === remoteRoot + '/delta' || mode==='generation-authority' && url.pathname==='/v1.0/me/drive/items/fixture-root/children') {
        if (backupSold && deactivate==='backup-success-unknown') return json({},500);
        if (backupSold && deactivate==='panel-returned') { od.set(deletedName,{...deletedCard,rev:'recreated-in-panel'}); backupSold=false; }
        if (rejoinRace && deactivate==='rejoin-inventory' && !url.searchParams.get('$select').includes('size')) {
          od.set(deletedName,{...deletedCard,rev:'recreated-in-inventory'}); rejoinRace=false;
        }
        if (mode === 'unavailable') return json({ reason:'offline' }, 500);
        if (mode === 'partial-inventory' && url.pathname.endsWith('/children')) return json({ '@odata.nextLink':'https://graph.microsoft.com' + remoteRoot + '/children?next=1' });
        const value = [...od].map(([name, f])=>({...val(f.rev,f.text),name,id:name,parentReference:{id:'fixture-root'}}));
        return json({value,'@odata.deltaLink':'https://graph.microsoft.com' + remoteRoot + '/delta'});
      }
      if(mode==='generation-authority' && url.pathname.startsWith('/v1.0/me/drive/items/')) {
        const [,id,action]=url.pathname.match(/^\/v1\.0\/me\/drive\/items\/([^/]+)(\/content)?$/)||[];
        const name=id&&decodeURIComponent(id), f=od.get(name);
        if(!f)return json({},404);
        assert.equal(req.method(),'GET');
        return action?route.fulfill({body:f.text,contentType:'application/octet-stream'}):json({...val(f.rev,f.text),name,id:name,parentReference:{id:'fixture-root'}});
      }
      const [, raw, action = ''] = url.pathname.slice(remoteRoot.length).match(/^:\/([^:]+):(?:\/(.*))?$/) || [];
      if (!raw) return json({}, 404);
      const n = decodeURIComponent(raw);
      if (audioPurge==='reappeared' && n===audioName && audioRemoved && req.method()==='GET' && !action && ++missingAudioReads===2) od.set(n,{rev:'returned-od',text:Buffer.from([3,2,1])});
      const found = od.get(n);
      if (n===failedReadbackName && req.method()==='GET' && !action) { failedReadbackName=''; return json({},500); }
      if (action === 'createUploadSession') {
        if (flipAuthority && n===audioName) {
          od.set(flipAuthority.name,{rev:'pointer-r1',text:Buffer.from(flipAuthority.bytes)});
          return json({uploadUrl:stage+encodeURIComponent(n)});
        }
        assert.ok(cardName.test(n) || n === audioName || mode==='returning-notes-new' && /^nodes~[A-Za-z0-9_-]{12}\.json$/.test(n)); assert.equal(req.postDataJSON().item['@microsoft.graph.conflictBehavior'], 'fail');
        if(rejoinRace && deactivate==='rejoin-session') { od.set(deletedName,{...deletedCard,rev:'recreated-in-session'}); rejoinRace=false; }
        return json({uploadUrl:stage + encodeURIComponent(n)});
      }
      if (action === 'content' && req.method() === 'PUT') {
        assert.ok(cardName.test(n) || n===targetName || n===restoreName && mode.startsWith('returning-notes') || n===cloudName&&mode==='authority-off'); assert.equal(req.headers()['if-match'],found.rev);
        if(n===restoreName) providerEdits.push('restore');
        if(n===targetName) providerEdits.push('od');
        const text = req.postDataBuffer().toString(), rev = '"device-' + (++revision) + '"';
        od.set(n,{rev,text}); return json({...val(rev,text),name:n,parentReference:{id:'fixture-root'}});
      }
      if (req.method() === 'DELETE') {
        if (n===audioName && audioPurge) {
          audioWrites.push('od'); assert.equal(req.headers()['if-match'],found.rev);
          if (audioPurge==='failed') return json({},500);
          od.delete(n); audioRemoved=true; return route.fulfill({status:204,body:''});
        }
        assert.match(n, cardName);
        if (!found) return json({},404);
        if (changeOnDelete) { changeOnDelete = false; found.rev = 'od-card-changed'; }
        if (req.headers()['if-match'] !== found.rev) return json({},412);
        if (suppressDelete) { suppressDelete = false; return route.fulfill({status:204,body:''}); }
        deletedCard=structuredClone(found); deletedName=n; od.delete(n); removed.push(['od',n]);
        return route.fulfill({status:204,body:''});
      }
      if (backupSold && deactivate==='backup-success-unknown' && n===deletedName) return json({},500);
      if (!found) return json({}, 404);
      if (action === 'content') return route.fulfill({ body:found.text, contentType:'text/plain' });
      return json({...val(found.rev,found.text),name:n,id:n,parentReference:{id:'fixture-root'}});
    }
    if (url.hostname.endsWith('dropboxapi.com')) {
      assert.equal(auth, authDB);
      if (url.pathname.endsWith('/auth/token/revoke')) return route.fulfill({status:204,body:''});
      if (url.pathname.endsWith('/users/get_current_account')) return json({account_id:dbFixture,email:'sample@example.test',name:{display_name:'Fixture user'}});
      if (url.pathname.includes('/list_folder')) {
        const entries = [...db].map(([p,f])=>({'.tag':'file',path_display:p,rev:f.rev}));
        if(dbDeleted) entries.push({'.tag':'deleted',path_display:targetPath});
        return json({entries,cursor:'synthetic',has_more:false});
      }
      const args = req.headers()['dropbox-api-arg'] ? JSON.parse(req.headers()['dropbox-api-arg']) : req.postDataJSON();
      const found = db.get(args.path);
      const metadata = rev => ({'.tag':'file',rev,path_lower:args.path.toLowerCase(),path_display:args.path});
      if (url.pathname.endsWith('/upload')) {
        assert.ok(cardName.test(args.path.slice(1)) || args.path === audioPath || args.path===targetPath);
        if(args.path===targetPath) providerEdits.push('dbx');
        assert.equal(args.mode['.tag'], found ? 'update' : 'add');
        if (found) assert.equal(args.mode.update, found.rev);
        if (!serveRollback && !found && args.path === targetPath) {
          assert.equal(args.strict_conflict, true, 'creating Dropbox content must reject an existing identical file');
        } else {
          assert.equal(Object.hasOwn(args, 'strict_conflict'), false, 'device and audio writes, revision updates and rollback retain existing transport');
        }
        const text = args.path === audioPath ? req.postDataBuffer() : req.postData(), rev = 'db-' + (++revision);
        db.set(args.path,{rev,text}); return json(metadata(rev));
      }
      if (!found) return json({error_summary:'path/not_found/'},409);
      if (url.pathname.endsWith('/delete_v2')) {
        if (args.path===audioPath && audioPurge) {
          audioWrites.push('dbx'); assert.equal(args.parent_rev,found.rev);
          db.delete(args.path); return json({metadata:metadata(found.rev)});
        }
        dbDeleteAttempts++;
        if(deactivate==='backup-resurrection' && dbDeleteAttempts===1) {
          od.set(args.path.slice(1),{...deletedCard,rev:'synthetic-recreated-card'}); return json({},401);
        }
        assert.match(args.path.slice(1),cardName);
        assert.equal(args.parent_rev,found.rev);
        db.delete(args.path); removed.push(['dbx',args.path.slice(1)]); backupSold=true;
        if(deactivate==='backup-success-resurrection') od.set(deletedName,{...deletedCard,rev:'recreated-on-backup-success'});
        return json({metadata:metadata(found.rev)});
      }
      if (url.pathname.endsWith('/download')) return route.fulfill({ body:found.text, headers:{'Access-Control-Allow-Origin':base.origin,'Access-Control-Expose-Headers':'Dropbox-API-Result','Dropbox-API-Result':JSON.stringify(metadata(found.rev))} });
      return json(metadata(found.rev));
    }
    errors.push('Unexpected outbound destination');
    return route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5500);
  try {
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href);
    await page.locator('#signin.on').waitFor();
    if (mode === 'matching' || mode === 'dirty' || mode === 'trash') {
      await page.evaluate(async ({ path, content, mode }) => {
        await Ultima.store.put({path, content:mode === 'dirty' ? content + ' ' : content, v:1, dirty:mode === 'dirty', deleted:mode === 'trash', revs:{od:'"od-note"',dbx:'db-note'},sv:{od:1,dbx:1}});
      }, {path,content:body,mode});
    }
    if (['quota','readback-recovery','rollback-readback','primary-abort','primary-abort-changed'].includes(mode)) await page.evaluate(() => Ultima.store.put({path:'/notes/old-local.json',content:'local-before-failure',v:1,dirty:true,deleted:false,revs:{},sv:{}}));
    if (mode === 'queue') await page.evaluate(() => Ultima.store.addQueue({ nid:'fixture-audio', data:'data:audio/webm;base64,AAAA' }));
    if (mode.startsWith('returning-notes')) await page.evaluate(async ({restorePath,heldPath,body})=>{
      await Ultima.store.put({path:restorePath,content:body,v:2,dirty:true,deleted:false,revs:{},sv:{}});
      await Ultima.store.put({path:heldPath,content:JSON.stringify({v:1,id:'zyxwvutsrqpo',title:'Unproved device copy'}),v:1,dirty:true,deleted:false,revs:{},sv:{}});
    },{restorePath,heldPath,body:restoreText('Device version')});
    const baseline = await page.evaluate(() => Ultima.store.enrollmentSnapshot());
    await page.locator('#signin.on').click();
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
    await page.getByRole('button',{name:'Sync now',exact:true}).click();
    if(mode==='authority-hold') {
      await page.waitForFunction(()=>Ultima.sync.status.deviceHeld===true,{timeout:15000});
      const status=await page.evaluate(()=>Ultima.sync.status);
      assert.deepEqual(errors,[]);
      return {held:status.deviceHeld===true,error:String(status.error||''),writes:wire.filter(([m])=>m!=='GET')};
    }
    if(mode==='authority-off') {
      await page.waitForFunction(()=>Ultima.sync.status.lastOk&&!Ultima.sync.status.deviceHeld);
      const flagOn=await page.evaluate(()=>Ultima.generationActivation?.enabled===true);
      const result=await page.evaluate(async({path,audioPath,content})=>{
        const U=Ultima;
        await U.store.put({...await U.store.get(path),content,v:2,dirty:true});
        await U.runSync(true);
        const status=U.sync.status;
        await U.od.upload(audioPath,'data:audio/webm;base64,AQID',null);
        await U.dbx.upload(audioPath,'data:audio/webm;base64,AQID',null);
        await U.cloudFiles.upload('od',new File([],'Empty.txt'));
        const record=await U.store.get(path);
        return {held:status.deviceHeld,phase:status.phase,error:status.error,dirty:record.dirty,content:record.content};
      },{path,audioPath,content:body.replace('one','two')});
      assert.equal(result.held,false);assert.equal(result.phase,'idle');assert.equal(result.error,null);
      assert.equal(result.content,body.replace('one','two'));
      assert.equal(od.get(cloudName).text,result.content,'OneDrive received the note edit');
      assert.deepEqual(errors,[]);
      const normalize=s=>s.replace(/ultima-device-[a-f0-9]{32}\.device/g,'<card>');
      function all(map) {return [...map].map(([k,v])=>[normalize(k),Buffer.isBuffer(v.text)?Array.from(v.text):cardName.test(k.replace(/^\//,''))?JSON.parse(v.text).schema:v.text]);}
      return {result,od:all(od),db:all(db),writes:wire.filter(([m])=>m!=='GET').map(row=>row.map(v=>typeof v==='string'?normalize(v):v)),probe:{flagOn,typed:wire.map(row=>row[2]).filter(path=>/ultima-g2-|\.u2data/i.test(path))}};
    }
    if (mode==='generation-authority' || mode==='generation-rollback') {
      await page.waitForFunction(()=>Ultima.sync.status.lastOk && !Ultima.sync.status.deviceHeld);
      const registration=[...od].find(([name])=>cardName.test(name));
      assert.ok(registration);
      flipAuthority=await page.evaluate(async ({account,path,body})=>{
        const bytes=new TextEncoder().encode(body), epoch='a'.repeat(32), C=Ultima.generationCodec;
        const archive=await C.pack(epoch,'archive',path,bytes), metadata=await C.unpack(epoch,archive.path,archive.bytes);
        const directory=await Ultima.generationDirectory.create(epoch,'archive',[[path,archive.path,'baseline-archive',bytes.length,metadata.digest]]);
        const packed=await Promise.all(directory.writes.map(piece=>C.pack(epoch,'index',piece.key,piece.bytes)));
        const cutover={mode:'point-in-time',baselineDigest:directory.digest,liveDigest:'c'.repeat(64),backupDigest:'d'.repeat(64),backupAccounts:['fixture-dropbox'],includesAllConcurrentChanges:false};
        const record={v:2,account,root:'fixture-root',epoch:'a'.repeat(32),commit:'e'.repeat(64),cutover,coordinator:'fixture-coordinator'};
        const packet=await Ultima.generationCodec.pack('0'.repeat(32),'control','authoritative-generation',new TextEncoder().encode(JSON.stringify(record)));
        const payload=await Ultima.generationCodec.pack(record.epoch,'payload','/records/fixture-audio-after-reload.webm',Uint8Array.of(9,8,7));
        return {name:packet.path.slice(1),bytes:[...packet.bytes],stored:{name:payload.path.slice(1),bytes:[...payload.bytes]},
          archive:{name:archive.path.slice(1),bytes:[...archive.bytes]},indexes:packed.map(d=>({name:d.path.slice(1),bytes:[...d.bytes]}))};
      },{account:odFixture,path,body});
      if (mode==='generation-rollback') {
        const typed={rev:'typed-record-before',text:Buffer.from(flipAuthority.stored.bytes)};
        od.set(flipAuthority.stored.name,structuredClone(typed));
        db.set('/'+flipAuthority.stored.name,structuredClone(typed));
        const priorCloudCount=od.size, priorBackupCount=db.size;
        serveRollback=true;
        await page.reload(); await page.locator('#signin.on').waitFor();
        assert.equal(await page.evaluate(()=>typeof Ultima.generationRuntime),'undefined','the exact older shell was loaded, not the updated router');
        const start=trace.length;
        const answer=await page.evaluate(path=>Ultima.od.upload(path,'data:audio/webm;base64,AQID',null),audioPath);
        assert.ok(answer.rev);
        const backup=await page.evaluate(path=>Ultima.dbx.upload(path,'data:audio/webm;base64,AQID',null),audioPath);
        assert.ok(backup.rev);
        assert.deepEqual(db.get(audioPath).text,Buffer.from([1,2,3]),'the old Dropbox mirror writes only the legacy path');
        assert.deepEqual(od.get(audioName).text,Buffer.from([1,2,3]),'an old signed request can finish in the old namespace');
        assert.deepEqual(od.get(flipAuthority.name),{rev:'pointer-r1',text:Buffer.from(flipAuthority.bytes)});
        assert.deepEqual(Buffer.from(od.get(flipAuthority.stored.name).text),typed.text);
        assert.deepEqual(Buffer.from(db.get('/'+flipAuthority.stored.name).text),typed.text);
        assert.equal(od.get(flipAuthority.stored.name).rev,typed.rev);
        assert.equal(db.get('/'+flipAuthority.stored.name).rev,typed.rev);
        assert.equal(od.size,priorCloudCount+2,'only the synthetic cutover pointer and old recording were added');
        assert.equal(db.size,priorBackupCount+1);
        assert.deepEqual(trace.slice(start).filter(([op])=>op==='write').map(([,p])=>p), [
          remoteRoot+':/'+encodeURIComponent(audioName)+':/createUploadSession',new URL(stage).pathname+encodeURIComponent(audioName),'/2/files/upload'
        ]);
        assert.deepEqual(errors,[]);
        console.log('Exact older app: legacy preissued recording session completed after simulated cutover, and old Dropbox wrote only its legacy path, leaving the typed pointer and same-logical-ID typed OneDrive and Dropbox bytes unchanged.');
        return;
      }
      const countWrites=()=>trace.filter(([op])=>op==='write').length;
      const before=countWrites();
      const held=await page.evaluate(async path=>{
        try {await Ultima.od.upload(path,'data:audio/webm;base64,AQID',null);return null;}
        catch(e){return [e.kind,e.message];}
      },audioPath);
      assert.equal(held[0],'device-hold');assert.match(held[1],/old untrusted/);
      assert.equal(countWrites(),before+1,'the session was opened before cutover; its signed payload was not sent');
      assert.ok(!od.has(audioName));
      let readFrom=trace.length;
      const result=await page.evaluate(async()=>{
        const U=Ultima, before=await U.store.enrollmentSnapshot();
        await U.runSync(true);
        const errors=[];
        for(const f of [()=>U.cloudFiles.upload('od',new File([],'Empty.txt')),()=>U.dbx.upload('/nodes/held.json','{}',null),()=>U.devices.rejoin()]){
          try {await f();}catch(e){errors.push(e.kind);}
        }
        return {held:U.sync.status.deviceHeld,message:U.sync.status.error,before,after:await U.store.enrollmentSnapshot(),errors};
      });
      assert.equal(result.held,true);assert.match(result.message,/old untrusted/);
      assert.deepEqual(result.errors,['device-hold','device-hold','device-hold']);
      assert.deepEqual(result.before,result.after,'the old device copy was not modified by Sync or failed Rejoin');
      assert.equal(countWrites(),before+1);
      assert.ok(!trace.slice(readFrom).some(([,path])=>path.endsWith('/delta')),'legacy sync did not pull');
      od.set(flipAuthority.archive.name,{rev:'baseline-archive',text:Buffer.from(flipAuthority.archive.bytes)});
      for(const idx of flipAuthority.indexes)od.set(idx.name,{rev:'baseline-index',text:Buffer.from(idx.bytes)});
      od.set(cloudName,{rev:'old-late',text:'{"v":1,"title":"Late old OneDrive edit","body":"Only in the old folder."}'});
      await page.getByRole('button',{name:'Compare old OneDrive',exact:true}).click();
      const old=page.getByRole('dialog',{name:'Compare old OneDrive'});
      await old.getByText('Changed in old OneDrive',{exact:true}).waitFor();
      await old.getByRole('button',{name:'View old OneDrive copy',exact:true}).click();
      await old.locator('pre').filter({hasText:'Late old OneDrive edit'}).waitFor();
      await old.getByRole('button',{name:'View saved baseline',exact:true}).click();
      await old.locator('pre').filter({hasText:body}).waitFor();
      if(out)await page.screenshot({path:out+'/item13-old-onedrive-compare-'+width+'.png'});
      od.set(cloudName,{rev:'old-later',text:'{"title":"Later edit must be rechecked"}'});
      await old.getByRole('button',{name:'View old OneDrive copy',exact:true}).click();
      await old.getByText('Could not verify this copy. Close and check again.',{exact:true}).waitFor();
      assert.equal(await old.locator('pre').filter({hasText:'Later edit'}).count(),0);
      await old.getByRole('button',{name:'Close',exact:true}).click();
      assert.equal(countWrites(),before+1,'old OneDrive Compare is read-only');
      assert.deepEqual(await page.evaluate(()=>Ultima.store.enrollmentSnapshot()),result.after,'old OneDrive Compare does not touch local notes');
      od.delete(flipAuthority.name);flipAuthority=null;
      await page.reload();await page.locator('#signin.on').waitFor();
      const missing=await page.evaluate(async()=>{await Ultima.runSync(true);return Ultima.sync.status.error;});
      assert.match(missing,/previously verified/);assert.equal(countWrites(),before+1);
      assert.deepEqual(od.get(registration[0]),registration[1]);
      assert.deepEqual(errors,[]);
      console.log('Generation authority: active Sync, Rejoin, Dropbox and direct attachments hold; issued legacy session sends no payload; missing authority stays held. Old OneDrive Compare verifies both synthetic copies read-only and rejects a later revision.');
      return;
    }
    if (mode.startsWith('returning-notes')) {
      await page.waitForFunction(()=>Ultima.sync.status.deviceHeld);
      const startWrites=trace.filter(([op])=>op==='write').length;
      await page.getByRole('button',{name:'Check device',exact:true}).click();
      await page.getByRole('button',{name:'Compare Data',exact:true}).click();
      const popup=page.getByRole('dialog',{name:'Compare Data'}), done=popup.getByRole('button',{name:'Done',exact:true});
      assert.ok(await done.isDisabled());
      const diff=popup.locator('.sync-review-entry').filter({hasText:'Device version'}), held=popup.locator('.sync-review-entry').filter({hasText:'Unproved device copy'});
      assert.ok(await held.getByRole('button',{name:'Restore as new note',exact:true}).isEnabled());
      assert.equal(await held.getByRole('button',{name:'Restore',exact:true}).count(),0);
      if(out)await page.screenshot({path:out+'/item13-v5-popup-390.png'});
      await diff.getByRole('button',{name:mode.endsWith('-new')?'Delete Local':'Restore',exact:true}).click();
      assert.ok(await done.isDisabled());
      await held.getByRole('button',{name:mode.endsWith('-new')?'Restore as new note':'Delete Local',exact:true}).click();
      await done.click();
      await page.getByText('1 to delete locally · 1 to restore',{exact:true}).waitFor();
      assert.equal(trace.filter(([op])=>op==='write').length,startWrites);
      if(out)await page.screenshot({path:out+'/item13-v5-rejoin-390.png'});
      await page.getByRole('button',{name:'Rejoin device',exact:true}).click();
      await page.getByText('The first OneDrive download is complete.',{exact:true}).waitFor();
      assert.deepEqual(providerEdits,[],'Rejoin wrote no selected note payload');
      assert.equal(od.get(restoreName).text,restoreText('Cloud version'));
      assert.equal(await page.evaluate(path=>Ultima.store.get(path),heldPath),undefined);
      assert.equal(await page.evaluate(()=>Ultima.store.listMeta('rejoin.restore.').then(rows=>rows.length)),1);
      if(mode.endsWith('-new')) {
        const getPlan=()=>page.evaluate(()=>Ultima.store.listMeta('rejoin.restore.'));
        const before=await getPlan();
        assert.equal(before[0].sourceKey,heldPath);assert.notEqual(before[0].path,heldPath);
        assert.equal(await page.evaluate(path=>Ultima.store.get(path),before[0].path),undefined);
        await page.reload();await page.locator('#signin.on').waitFor();
        assert.deepEqual(await getPlan(),before,'restore ID and bytes survive reload');
        assert.deepEqual(providerEdits,[],'reload with Auto sync off does not send a note');
      }
      if(mode.endsWith('-race'))od.set(restoreName,{rev:'external-revision',text:restoreText('Later change')});
      await page.evaluate(()=>Ultima.sync.run(true));
      if(mode.endsWith('-race')){
        assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),true);
        assert.deepEqual(providerEdits,[]);assert.equal(od.get(restoreName).text,restoreText('Later change'));
        assert.equal(await page.evaluate(()=>Ultima.store.listMeta('rejoin.restore.').then(rows=>rows.length)),1);
      } else if(mode.endsWith('-new')) {
        assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false);
        assert.deepEqual(providerEdits,['new-note']);assert.equal(od.get(restoreName).text,restoreText('Cloud version'));
        const created=JSON.parse(od.get(createdCopy).text);
        assert.equal(created.title,'Unproved device copy');assert.equal(createdCopy,'nodes~'+created.id+'.json');assert.notEqual(created.id,'zyxwvutsrqpo');
        assert.ok(!od.has('nodes~zyxwvutsrqpo.json'));
        assert.equal(await page.evaluate(()=>Ultima.store.listMeta('rejoin.restore.').then(rows=>rows.length)),0);
      } else {
        assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false);
        assert.deepEqual(providerEdits,['restore']);assert.equal(od.get(restoreName).text,restoreText('Device version'));
        assert.equal(await page.evaluate(()=>Ultima.store.listMeta('rejoin.restore.').then(rows=>rows.length)),0);
      }
      assert.deepEqual(errors,[]);console.log(mode+': v5 choices, conditional first-sync Restore, review-only holds');return;
    }
    if (mode === 'cloud-divergent') {
      await page.waitForFunction(() => Ultima.sync.status.phase === 'idle' && !Ultima.sync.running && Ultima.sync.status.lastOk);
      assert.equal((await page.evaluate(() => Ultima.store.get('/notes/sample.json'))).content,body);
      assert.equal(db.get(path).text,body+' ');
      assert.equal(trace.some(([,url])=>url.includes('/list_folder')),false,'first download does not read Dropbox workspace');
      assert.equal(od.get(cloudName).text,body);
      console.log('Divergent Dropbox data cannot supply or alter first OneDrive download.');
      return;
    }
    if (['quota','readback-recovery','rollback-readback','primary-abort','primary-abort-changed'].includes(mode)) {
      await page.waitForFunction(() => Ultima.sync.status.deviceHeld);
      const begin = await selectCloudVersion(page);
      await begin.waitFor();
      if (mode === 'quota' || mode.startsWith('primary-abort')) await page.evaluate(({mode,path}) => {
        const add=IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add=function (row,...args) {
          const blocked=mode==='quota' ? row?.k?.startsWith('archive.') : this.transaction.db.name==='ultima' && this.name==='files' && row.key===path;
          if(blocked) throw new DOMException('Synthetic quota failure','QuotaExceededError');
          return add.call(this,row,...args);
        };
      },{mode,path});
      else loseReadback=true;
      await begin.click();
      await page.getByRole('status').filter({hasText:/Could not confirm the device change/}).waitFor();
      const read = () => page.evaluate(async () => ({active:await Ultima.store.get('/notes/old-local.json'),pending:await Ultima.store.cloudFirstIntent(),archives:await Ultima.store.localArchives()}));
      const first=await read();
      if (mode==='quota') {
        assert.equal(first.active.content,'local-before-failure'); assert.equal(first.pending,undefined); assert.deepEqual(first.archives,[]);
        assert.equal([...od.keys()].filter(n=>cardName.test(n)).length,0);
      } else if (mode.startsWith('primary-abort')) {
        assert.equal(first.active.content,'local-before-failure'); assert.equal(first.pending,undefined);
        assert.equal(first.archives.length,1); assert.equal([...od.keys()].filter(n=>cardName.test(n)).length,0);
        const prepared=await page.evaluate(()=>Ultima.store.cloudFirstJournal());
        assert.equal(prepared.preparedArchive,first.archives[0].id);
        await page.reload(); await page.locator('#signin.on').waitFor();
        if (mode==='primary-abort-changed') await page.evaluate(async () => {
          const row=await Ultima.store.get('/notes/old-local.json');
          await Ultima.store.put({...row,content:'local changed after aborted install',v:row.v+1});
        });
        await page.locator('#signin.on').click(); await page.getByRole('button',{name:'Settings',exact:true}).click();
        await page.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
        await (await selectCloudVersion(page)).click();
        await page.getByText('The first OneDrive download is complete.',{exact:false}).waitFor();
        const recovered=await read(), changed=mode==='primary-abort-changed';
        assert.equal(recovered.archives.length,changed?2:1);
        assert.deepEqual(recovered.archives.find(row=>row.id===first.archives[0].id),first.archives[0]);
        const contents=await page.evaluate(async ids=>(await Promise.all(ids.map(id=>Ultima.store.localArchive(id)))).map(rows=>rows.find(row=>row.value.path==='/notes/old-local.json').value.content).sort(),recovered.archives.map(item=>item.id));
        assert.deepEqual(contents,changed?['local changed after aborted install','local-before-failure']:['local-before-failure']);
        assert.equal(await page.evaluate(()=>localStorage.getItem('ultima.device-card')),prepared.id);
        assert.ok(!db.has('/notes/old-local.json'));
      } else {
        assert.equal(first.active,undefined); assert.equal(first.archives.length,1); assert.ok(first.pending);
        assert.equal([...od.keys()].filter(n=>cardName.test(n)).length,1);
        if (mode==='rollback-readback') {
          const count=trace.filter(r=>r[0]==='write').length;
          const pendingID=first.pending.id;
          assert.equal((await page.evaluate(() => Ultima.store.get('/notes/sample.json'))).content,body,'first OneDrive download was installed before any card creation');
          serveRollback=true;
          await page.reload(); await page.locator('#signin.on').waitFor();
          await page.evaluate(() => Ultima.sync.run(true));
          assert.equal(await page.evaluate(() => Ultima.sync.status.deviceHeld),true,'literal old artifact holds when the first-return receipt is pending');
          assert.equal(trace.filter(r=>r[0]==='write').length,count,'rollback dispatched no cloud writes');
          const earlierSignIn=await page.evaluate(()=>['ultima.od.token','ultima.dbx.token','ultima.od.account','ultima.dbx.account'].map(k=>[k,localStorage.getItem(k)]));
          await page.locator('#signin.on').click();
          await page.getByRole('button',{name:'Settings',exact:true}).click();
          await page.locator('#sets').getByRole('button',{name:'Login',exact:true}).click();
          await page.getByRole('button',{name:'Log out',exact:true}).click();
          await page.waitForFunction(() => !Ultima.session.signedIn());
          assert.equal((await page.evaluate(()=>Ultima.store.enrollmentSnapshot())).files.length,0,'older logout actively emptied main IndexedDB');
          if (reconnect) {
            await page.evaluate(rows=>rows.forEach(([k,v])=>{ if(v) localStorage.setItem(k,v); }),earlierSignIn);
            await page.evaluate(()=>Ultima.sync.run(true));
            assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false,'person explicitly reconnects and uses the older app after logout');
            assert.equal((await page.evaluate(()=>Ultima.store.get('/notes/sample.json'))).content,body);
            assert.ok(!db.has('/notes/old-local.json'));
            if (reconnect==='dirty') await page.evaluate(()=>Ultima.store.put({path:'/notes/older-unpushed.json',content:'kept after old sign-in',v:1,dirty:true,deleted:false,revs:{},sv:{}}));
          }
          serveRollback=false;
          await page.reload(); await page.locator('#signin.on').waitFor();
          const afterLogout=await read();
          assert.equal(afterLogout.archives.length,1,'older logout did not clear separate local archive');
          assert.equal(afterLogout.pending,undefined,'older logout cleared only the primary DB intent');
          assert.equal((await page.evaluate(()=>Ultima.store.cloudFirstJournal())).id,pendingID,'separate recovery journal survived');
          const copies=await page.evaluate(id=>Ultima.store.localArchive(id),afterLogout.archives[0].id);
          assert.ok(copies.some(r=>r.value.content==='local-before-failure'));
          const wrongAccount=await page.evaluate(async id=>{
            const key='ultima.od.token', saved=localStorage.getItem(key), token=JSON.parse(saved);
            localStorage.setItem(key,JSON.stringify({...token,account:{...token.account,id:'unrelated-archive-fixture'}}));
            try { return {visible:await Ultima.store.localArchives(),direct:await Ultima.store.localArchive(id)}; }
            finally { localStorage.setItem(key,saved); }
          },afterLogout.archives[0].id);
          assert.deepEqual(wrongAccount,{visible:[],direct:[]},'a different OneDrive account cannot read the surviving archive');
          await page.evaluate(() => Ultima.sync.run(true));
          if (reconnect==='dirty') {
            assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),true,'unverified legacy local edits still require review');
            await page.locator('#signin.on').click(); await page.getByRole('button',{name:'Settings',exact:true}).click();
            await page.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
            await (await selectCloudVersion(page)).click();
            await page.getByText('The first OneDrive download is complete.',{exact:false}).waitFor();
            const archived=await read(); assert.equal(archived.archives.length,2);
            const added=archived.archives.find(row=>row.id!==afterLogout.archives[0].id);
            assert.ok((await page.evaluate(id=>Ultima.store.localArchive(id),added.id)).some(row=>row.value.content==='kept after old sign-in'));
            assert.ok(!db.has('/notes/older-unpushed.json')); assert.ok(!od.has('notes~older-unpushed.json'));
          } else {
            assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false);
            assert.equal((await read()).archives.length,1,'no new archive for a verified clean legacy workspace');
          }
          assert.equal((await page.evaluate(()=>Ultima.store.get('/notes/sample.json'))).content,body);
          assert.equal(await page.evaluate(()=>Ultima.store.cloudFirstIntent()),undefined);
          assert.equal(await page.evaluate(()=>Ultima.store.cloudFirstJournal()),undefined);
          assert.equal(await page.evaluate(()=>localStorage.getItem('ultima.device-card')),pendingID);
          assert.ok(!db.has('/notes/old-local.json'));
          assert.equal([...od.keys()].filter(n=>cardName.test(n)).length,1);
          assert.deepEqual(errors,[]);
          console.log('Feature rollback '+(reconnect || 'direct')+': old signed-in Sync held, archive survived logout, and forward verification safely reused the same OneDrive card.');
          return;
        }
        await page.evaluate(() => Ultima.store.put({path:'/notes/extra-local.json',content:'written while paused',v:1,dirty:true,deleted:false,revs:{},sv:{}}));
        await page.evaluate(() => Ultima.sync.run(true));
        assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),true);
        await (await selectCloudVersion(page)).click();
        await page.getByText('The first OneDrive download is complete.',{exact:false}).waitFor();
        const recovered=await read(); assert.equal(recovered.archives.length,2); assert.equal(recovered.pending,undefined);
        assert.deepEqual(await page.evaluate(()=>Ultima.store.list('').then(rows=>rows.map(x=>x.path))),[path]);
        assert.equal([...od.keys()].filter(n=>cardName.test(n)).length,1);
        assert.ok(!db.has('/notes/extra-local.json'));
        for (const item of recovered.archives) assert.ok((await page.evaluate(id=>Ultima.store.localArchive(id),item.id)).some(x=>x.value.content==='local-before-failure'||x.value.content==='written while paused'));
      }
      assert.deepEqual(errors,[]);
      console.log('Archive '+mode+': original bytes preserved and no unsafe writes.');
      return;
    }
    const success = mode === 'fresh' || mode === 'matching';
    if (mode === 'matching') {
      await page.waitForFunction(() => Ultima.sync.status.deviceHeld);
      await (await selectCloudVersion(page)).click();
      await page.getByText('The first OneDrive download is complete.',{exact:false}).waitFor();
      await page.getByRole('button',{name:'Sync now',exact:true}).click();
    }
    if (success) {
      const ownRow = page.locator('.sync-device').filter({hasText:'This device'});
      await ownRow.getByText('This device',{exact:true}).waitFor();
      await ownRow.getByText(/^Last sync:/).waitFor();
      await ownRow.getByText(/^Joined:/).waitFor();
      assert.match(await ownRow.locator('strong').textContent(), phone ? /Phone/ : /Computer/);
      const snapshot = await page.evaluate(() => Ultima.store.get('/notes/sample.json'));
      assert.equal(snapshot.content,body,'fresh profile pulls real app data');
      const created = [...od].find(([n])=>cardName.test(n) && n!==other);
      assert.ok(created); assert.equal([...od].filter(([n])=>cardName.test(n)).length,deactivate === 'other' ? 2 : 1);
      assert.ok(JSON.parse(created[1].text).lastOk > 0);
      if (dbx) assert.equal(db.get('/' + created[0]).text,created[1].text);
      assert.ok(trace.filter(([op])=>op==='release').length>=2);
      await page.evaluate(async () => { await Ultima.sync.running; await Ultima.sync.run(); });
      const writes = trace.filter(([op]) => op === 'write').length;
      await page.evaluate(() => Ultima.sync.run());
      assert.equal(trace.filter(([op])=>op==='write').length, writes, 'watcher or timer no-op must not echo registry writes');
      assert.equal(await page.locator('#sets').getByRole('button',{name:/disconnect|cleanup/i}).count(),0);
      const rects = await page.locator('.sync-manual').evaluate(row => [row.getBoundingClientRect().toJSON(), ...[...row.children].map(n=>n.getBoundingClientRect().toJSON())]);
      assert.ok(rects[1].right <= rects[2].left && rects[2].right <= rects[0].right + 2);
    } else {
      await page.waitForFunction(() => Ultima.sync.status.kind === 'device-hold');
      assert.equal(trace.some(([op])=>op==='write'),false,JSON.stringify(trace));
      const after = await page.evaluate(async () => {
        const result = await Ultima.store.enrollmentSnapshot();
        try { await (Ultima.odAuth.signedIn() ? Ultima.od : Ultima.dbx).upload('/blocked.json','{}','prior'); return { result, rejected:false }; }
        catch (e) { return { result, rejected:e.kind==='device-hold' }; }
      });
      assert.equal(after.rejected,true);
      assert.deepEqual(after.result,baseline);
      assert.equal(trace.some(([op])=>op==='write'),false);
    }
    if (audioPurge) {
      const outcome=await page.evaluate(async id => {
        const verify=()=>Ultima.devices.requireAdmission();
        const review=await Ultima.audio.reviewPurge(id,['dbx','od'],verify);
        try { await Ultima.audio.removeReviewedPurge(review,verify); return 'done'; }
        catch(e) { return e.kind || e.message; }
      },audioID);
      if (audioPurge==='success') {
        assert.equal(outcome,'done'); assert.deepEqual(audioWrites,['od','dbx']);
        assert.equal(od.has(audioName),false); assert.equal(db.has(audioPath),false);
      } else {
        assert.notEqual(outcome,'done'); assert.deepEqual(audioWrites,['od']);
        assert.equal(od.has(audioName),true); assert.equal(db.has(audioPath),true);
      }
      assert.deepEqual(errors,[]);
      console.log('Recording purge '+audioPurge+': OneDrive checked and removed before any allowed Dropbox delete.');
      return;
    }
    if (deletion) {
      const snapshot = () => page.evaluate(p => Ultima.store.get(p),targetPath);
      const readTitle = file => JSON.parse(file.content).title;
      const sig = await page.evaluate(() => localStorage.getItem('ultima.od.token'));
      assert.equal(readTitle(await snapshot()),'Original');
      if (deletion === 'website') {
        db.delete(targetPath); dbDeleted=true;
        await page.evaluate(() => Ultima.sync.run());
        assert.equal(readTitle(await snapshot()),'Original');
        assert.equal(od.get(targetName).text,targetText('Original'));
        assert.equal(db.has(targetPath),false);
        assert.deepEqual(providerEdits,[]);
      } else {
        await page.evaluate(() => localStorage.removeItem('ultima.od.token'));
        await page.evaluate(() => Ultima.tree.patch('delete-fixture',Ultima.tree.trashPatch()));
        await page.evaluate(() => Ultima.sync.run(true));
        assert.equal(await page.evaluate(() => Ultima.sync.status.deviceHeld),true);
        assert.equal(JSON.parse((await snapshot()).content).deleted,true);
        assert.equal(db.get(targetPath).text,targetText('Original'));
        assert.deepEqual(providerEdits,[]);
        if (deletion === 'changed') od.set(targetName,{rev:'one-edit',text:targetText('Changed on OneDrive')});
        await page.evaluate(token => localStorage.setItem('ultima.od.token',token),sig);
        await page.evaluate(() => Ultima.sync.run(true));
        if (deletion === 'changed') {
          assert.equal((await snapshot()).conflict.od.rev,'one-edit');
          assert.equal(od.get(targetName).text,targetText('Changed on OneDrive'));
          assert.equal(db.get(targetPath).text,targetText('Original'));
          assert.deepEqual(providerEdits,[]);
        } else {
          assert.equal(JSON.parse(od.get(targetName).text).deleted,true);
          assert.equal(JSON.parse(db.get(targetPath).text).deleted,true);
          assert.deepEqual(providerEdits,['od','dbx']);
        }
      }
      console.log('Delete '+deletion+': verified on staged candidate with actual adapters.');
      assert.deepEqual(errors,[]);
      return;
    }
    if (shot && out) await page.screenshot({path:out + '/' + shot});
    if (deactivate) {
      const mine = [...od.keys()].find(n=>cardName.test(n) && n!==other);
      const target = deactivate === 'other' ? other : mine;
      const choose = () => page.getByRole('button',{name:deactivate === 'other' ? /^Deactivate computer,/ : /^Deactivate this device$/});
      const confirm = page.getByRole('button',{name:'Deactivate device',exact:true});
      const rejoin = page.getByRole('button',{name:/^Check (device|again)$/});
      const initial = await page.evaluate(() => Ultima.store.enrollmentSnapshot());
      const openSync = async p => {
        await p.locator('#signin.on').waitFor();
        await p.locator('#signin.on').click();
        await p.getByRole('button',{name:'Settings',exact:true}).click();
        await p.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
      };
      let sameProfile;
      if (deactivate === 'self') {
        sameProfile = await ctx.newPage();
        await sameProfile.goto(base.href);
        await sameProfile.evaluate(() => Ultima.devices.requireAdmission());
        await page.bringToFront();
      }
      await choose().click();
      assert.match(await page.locator('.sync-device-actions').first().textContent(),/Older app versions may still sync/);
      if (out && (deactivate === 'self' || deactivate === 'other')) await page.screenshot({path:out + '/deactivate-confirm-' + width + '.png'});
      await page.locator('.sync-device-actions').getByRole('button',{name:'Cancel'}).click();
      assert.ok(od.has(target)); assert.deepEqual(removed,[]);
      if (deactivate === 'conflict') changeOnDelete = true;
      if (deactivate === 'readback') suppressDelete = true;
      if (deactivate === 'mismatch') db.get('/' + target).text += ' ';
      await choose().click();
      if(deactivate==='backup-resurrection') await page.evaluate(()=>{ Ultima.dbxAuth.token=async ()=>'dbx-fixture-token'; });
      await confirm.click();
      if(deactivate==='backup-resurrection') {
        await page.getByText('The OneDrive device record returned. It is still active.',{exact:true}).waitFor();
        assert.equal(dbDeleteAttempts,1); assert.ok(db.has('/'+target)); assert.ok(od.has(target));
        assert.deepEqual(removed,[['od',target]]);
        assert.deepEqual(await page.evaluate(()=>Ultima.store.enrollmentSnapshot()),initial);
        assert.deepEqual(od.get(protect),marker);
        console.log('Backup delete 401: reappeared authoritative card stopped retry and UI did not report inactive.');
        return;
      }
      if(['backup-success-resurrection','backup-success-unknown','panel-returned'].includes(deactivate)) {
        if(deactivate==='backup-success-unknown') {
          await page.getByText('Could not confirm deactivation on OneDrive. The Dropbox backup may have changed.',{exact:true}).waitFor();
          await page.getByText('Could not verify devices on OneDrive.',{exact:true}).waitFor();
        } else {
          await page.getByText('The OneDrive device record returned. It is still active. Its Dropbox backup was removed.',{exact:true}).waitFor();
          await page.locator('.sync-device').filter({hasText:'This device'}).waitFor();
          assert.ok(od.has(target));
        }
        assert.equal(await page.getByRole('status').filter({hasText:/Device deactivated/}).count(),0);
        assert.ok(!db.has('/'+target));
        assert.deepEqual(await page.evaluate(()=>Ultima.store.enrollmentSnapshot()),initial);
        console.log(deactivate+': no inactive claim when authoritative state returned or became unknown after backup work.');
        return;
      }
      const outcome = page.getByRole('status').filter({hasText:/Device deactivated|device record changed|OneDrive did not confirm deactivation/i});
      await outcome.waitFor();
      if (deactivate === 'conflict' || deactivate === 'readback') {
        if (deactivate === 'readback') {
          assert.match(await outcome.textContent(),/OneDrive did not confirm deactivation/);
          assert.equal(await page.locator('.sync-device').filter({hasText:'This device'}).count(),1);
        }
        assert.ok(od.has(target)); assert.ok(db.has('/' + target)); assert.deepEqual(removed,[]);
        await rejoin.click();
        await page.getByText('Check failed. Download only.',{exact:true}).waitFor();
        await choose().click(); await confirm.click();
        await page.getByText('Device deactivated. Local files and recordings were kept.').waitFor();
      }
      assert.equal(od.has(target),false);
      if (deactivate === 'mismatch') {
        assert.ok(db.has('/' + target));
        assert.match(await outcome.textContent(),/Dropbox backup could not be safely removed/);
        assert.deepEqual(removed,[['od',target]]);
      } else {
        assert.equal(db.has('/' + target),false);
        assert.deepEqual(removed,[['od',target],['dbx',target]]);
      }
      assert.deepEqual(od.get(protect),marker); assert.deepEqual(db.get('/' + protect),marker);
      assert.deepEqual(await page.evaluate(() => Ultima.store.enrollmentSnapshot()),initial);
      if (deactivate === 'other') {
        await page.evaluate(() => Ultima.devices.requireAdmission());
        assert.ok(od.has(mine)); assert.equal(await rejoin.count(),0);
      } else {
        await rejoin.waitFor();
        if (out && deactivate === 'self') await page.screenshot({path:out + '/deactivated-' + width + '.png'});
        const writes = trace.filter(([op]) => op === 'write').length;
        const reject = async p => assert.equal(await p.evaluate(async () => {
          try { await Ultima.cloudFiles.upload('od', new File([], 'Empty.txt')); return false; }
          catch (e) { return e.kind === 'device-hold'; }
        }),true);
        if (sameProfile) { await reject(sameProfile); await page.bringToFront(); }
        await page.getByRole('button',{name:'Sync now',exact:true}).click();
        await page.waitForFunction(() => Ultima.sync.status.deviceHeld);
        await page.reload(); await openSync(page); await reject(page);
        assert.equal(od.has(mine),false);
        assert.equal(trace.filter(([op]) => op === 'write').length,writes,'blocked sync/attachment/reload issued no write');
        const before = await page.evaluate(() => Ultima.store.localArchives());
        await page.evaluate(async () => {
          await Ultima.store.put({path:'/notes/old-local.json',content:'local-only-content',v:1,dirty:true,deleted:false,revs:{},sv:{}});
          await Ultima.store.addQueue({nid:'local-only-queue', data:'data:audio/webm;base64,AQID'});
          await Ultima.store.setMeta('outline.recovery.synthetic',{body:'unpublished-draft'});
        });
        const begin = await selectCloudVersion(page);
        await begin.waitFor();
        if (sameProfile) {
          await sameProfile.evaluate(() => new Promise(resolve => {
            navigator.locks.request('ultima.workspace.capture',{mode:'shared'},() => new Promise(done => {
              window.fixtureStopRecording=done; resolve();
            }));
          }));
          await begin.click();
          await page.getByText('Finish recording in all tabs before starting this device again. Nothing was moved.',{exact:true}).waitFor();
          assert.equal((await page.evaluate(()=>Ultima.store.get('/notes/old-local.json'))).content,'local-only-content');
          assert.equal(await page.evaluate(()=>Ultima.store.cloudFirstIntent()),undefined);
          await sameProfile.evaluate(() => window.fixtureStopRecording());
          await selectCloudVersion(page); await begin.waitFor();
        }
        if (deactivate.startsWith('rejoin-')) rejoinRace = true;
        await begin.click();
        if (deactivate.startsWith('rejoin-')) {
          await page.getByText('The earlier device record is still on OneDrive. Setup remains paused.',{exact:true}).waitFor();
          await reject(page); assert.ok(od.has(target));
          const records=[...od.keys()].filter(n=>cardName.test(n));
          assert.equal(records.length,deactivate==='rejoin-inflight'?2:1);
          assert.deepEqual(removed,[['od',target],['dbx',target]]);
          assert.deepEqual(od.get(protect),marker);
          const data = await page.evaluate(async () => {
            const local = await Ultima.store.get('/notes/old-local.json'), all = await Ultima.store.localArchives();
            const row = all.find(x=>x.counts.queue===1);
            return {local:local?.content, archived:row ? await Ultima.store.localArchive(row.id) : []};
          });
          assert.ok(data.local === 'local-only-content' || data.archived.some(r => r.value.content === 'local-only-content'));
          assert.equal(await page.getByText(/first OneDrive download is complete/).count(),0);
          console.log(deactivate+': authoritative old card return held admission; old data survived locally or in archive.');
          return;
        }
        await page.getByText('The first OneDrive download is complete.',{exact:false}).waitFor();
        const registered = [...od.keys()].filter(n=>cardName.test(n));
        assert.equal(registered.length,1); assert.notEqual(registered[0],mine);
        const result = await page.evaluate(async () => {
          const all = await Ultima.store.localArchives();
          const row = all.find(x=>x.counts.queue === 1);
          return {all, archive:await Ultima.store.localArchive(row.id), current:await Ultima.store.list(''), queue:await Ultima.store.queueAll()};
        });
        assert.equal(result.all.length,before.length+1);
        assert.deepEqual(result.current.map(r=>[r.path,r.content]),[[path,body]]);
        assert.deepEqual(result.queue,[]);
        assert.ok(result.archive.some(r => r.value.content === 'local-only-content'));
        assert.ok(result.archive.some(r => r.value.data === 'data:audio/webm;base64,AQID'));
        assert.ok(result.archive.some(r => r.value.v?.body === 'unpublished-draft'));
        assert.equal([...od.keys()].some(n=>n.includes('old-local')),false);
        assert.equal(db.has('/notes/old-local.json'),false);
        if (sameProfile) {
          await sameProfile.getByText(/previous workspace and can no longer save or sync/).waitFor();
          const held = await sameProfile.evaluate(async () => {
            let local, cloud;
            try { await Ultima.store.put({path:'/notes/stale-tab-write.json',content:'stale'}); } catch (e) { local = e.message; }
            try { await Ultima.cloudFiles.upload('od',new File([], 'Empty.txt')); } catch (e) { cloud = e.kind; }
            return {local,cloud};
          });
          assert.match(held.local,/previous workspace/); assert.equal(held.cloud,'device-hold');
          assert.equal(od.has('notes~stale-tab-write.json'),false);
          await sameProfile.reload();
          await sameProfile.evaluate(() => Ultima.devices.requireAdmission());
          await page.bringToFront();
          console.log('Same-browser old tab: capture lock stops cutover; after rejoin, stale local and cloud writes fail until reload.');
        }
        if (out && deactivate === 'self') await page.screenshot({path:out+'/archive-'+width+'.png'});
        const [download] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download local copy',exact:true}).first().click()]);
        assert.equal(download.suggestedFilename(),'Ultima-local-archive-'+result.all.find(x=>x.counts.queue===1).id+'.json');
        await page.reload();
        assert.equal(await page.evaluate(async () => (await Ultima.store.localArchives()).some(x=>x.counts.queue===1)),true);
      }
      console.log(`Deactivate ${deactivate}: conditional record removal, guarded local work, and protection markers kept`);
    }
    if (reload) {
      const record = [...od].find(([n]) => cardName.test(n));
      const priorTime = trace.filter(([op]) => op === 'release').length;
      await page.reload();
      await page.locator('#signin.on').waitFor();
      const audio = await page.evaluate(async id => {
        const U = Ultima, before = U.sync.status.lastOk;
        await U.audio.save(id, 'data:audio/webm;base64,AQID');
        await U.audio.idle();
        return { count:await U.store.queueCount(), before, after:U.sync.status.lastOk, auto:localStorage.getItem('ultima.sync') };
      }, audioID);
      assert.deepEqual(audio,{count:0,before:null,after:null,auto:'0'});
      assert.deepEqual(od.get(audioName).text,Buffer.from([1,2,3]));
      assert.deepEqual(db.get(audioPath).text,Buffer.from([1,2,3]));
      await page.reload();
      await page.locator('#signin.on').waitFor();
      const file = await page.evaluate(() => Ultima.cloudFiles.upload('od', new File([], 'Empty.txt')));
      assert.equal(file.id,'fixture-attachment');
      assert.equal(trace.filter(([op]) => op === 'release').length,priorTime,'restoration does not re-enroll');
      assert.deepEqual(od.get(record[0]),record[1],'reload only reads the previously registered device');
      od.delete(record[0]);
      const attemptsBefore = trace.filter(([op]) => op === 'write').length;
      const warmTabBlocked = await page.evaluate(async () => {
        try { await Ultima.cloudFiles.upload('od', new File([], 'Empty.txt')); return false; }
        catch (e) { return e.kind === 'device-hold' && Ultima.devices.paused(); }
      });
      assert.equal(warmTabBlocked,true,'an already-admitted tab rechecks register on the next write');
      assert.equal(trace.filter(([op]) => op === 'write').length,attemptsBefore);
      await page.reload();
      await page.locator('#signin.on').waitFor();
      const writes = trace.filter(([op]) => op === 'write').length;
      const held = await page.evaluate(async id => {
        await Ultima.audio.save(id, 'data:audio/webm;base64,AQID');
        await Ultima.audio.idle();
        const queue = await Ultima.store.queueAll();
        return queue[0]?.data;
      }, audioID);
      assert.equal(held,'data:audio/webm;base64,AQID');
      assert.equal(trace.filter(([op]) => op === 'write').length,writes);
      console.log('Reload with Auto sync off: verified receipt permits recording and direct attachment writes; missing OneDrive card keeps newly recorded bytes queued.');
    }
    assert.deepEqual(errors,[]);
    console.log(`${mode} ${width}px: ${success?'enrolled and verified':'read-only hold'}`);
  } catch (e) {
    console.error({ mode, errors, trace, status:await page.evaluate(() => Ultima.sync.status), panel:await page.locator('#sets').textContent(), od:[...od], db:[...db] });
    throw e;
  } finally { await ctx.close(); }
}
async function qualifyOffParity() {
  assert.ok(parityTree,'supply the exact #449 artifact');
  /* The control pointer is the only typed object an enabled build may read before a generation exists. */
  const controlPointer=/^\/v1\.0\/me\/drive\/special\/approot:\/ultima-g2-0{32}-[a-f0-9]{64}\.u2data:$/;
  const old=await run({mode:'authority-off',parityOld:true});
  assert.equal(old.probe.flagOn,false,'the #449 baseline is the flags-off release');
  assert.equal(old.probe.typed.length,0,'the flags-off release never reads typed authority');
  const shipped=await run({mode:'authority-off'});
  assert.equal(shipped.probe.flagOn,true,'the shipped build enables generation');
  assert.ok(shipped.probe.typed.length>0,'the enabled build reads the typed control pointer');
  assert.ok(shipped.probe.typed.every(path=>controlPointer.test(path)),'typed reads stay on the exact control pointer');
  assert.deepEqual({result:shipped.result,od:shipped.od,db:shipped.db,writes:shipped.writes},
    {result:old.result,od:old.od,db:old.db,writes:old.writes},'with no generation authority the legacy path matches #449');
  console.log('Shipped enabled build without authority: legacy result, provider state and writes match #449; typed reads confined to the control pointer.');
  /* 429 and 503 keep the transport retrying; a refusal, an abort and a malformed body must hold visibly. */
  for(const authorityFault of ['403','abort','malformed']) {
    const held=await run({mode:'authority-hold',authorityFault});
    assert.equal(held.held,true,authorityFault+' authority fault must hold visibly');
    assert.match(held.error,/OneDrive workspace could not be verified/);
    assert.ok(held.writes.every(([, , path])=>path==='/2/users/get_current_account'),authorityFault+' authority fault must not write provider content');
    console.log('Enabled build, '+authorityFault+' authority fault: visible hold, no provider content write.');
  }
}
try {
  if(process.env.ONLY_OFF_PARITY)await qualifyOffParity();
  else if (rollbackGeneration) await run({mode:'generation-rollback'});
  else if (process.env.ONLY_GENERATION_ROUTING) {await run({mode:'generation-authority'});await run({mode:'generation-authority',width:1280});}
  else if (process.env.ONLY_RETURNING) {for(const mode of ['returning-notes','returning-notes-race','returning-notes-new']) await run({mode,dbx:false});}
  else if (rollback) await run({mode:'rollback-readback'});
  else {
  if (!process.env.SKIP_DELETE) {
    for (const deletion of ['website','unchanged','changed']) await run({deletion});
    for (const audioPurge of ['failed','reappeared','success']) await run({audioPurge});
  }
  if (!process.env.ONLY_DELETE) {
  for (const mode of ['returning-notes','returning-notes-race','returning-notes-new']) await run({mode,dbx:false});
  for (const mode of ['quota','primary-abort','primary-abort-changed','readback-recovery']) await run({mode});
  await run({ mode:'matching', shot:'item13-sync-devices-390.png' });
  await run({ width:1280, mode:'matching', phone:true, shot:'item13-sync-devices-1280.png' });
  await run({ width:1280, mode:'fresh', reload:true });
  if(parityTree)await qualifyOffParity();else await run({mode:'authority-off'});
  await run({ mode:'matching', deactivate:'self' });
  await run({ width:1280,mode:'matching',deactivate:'other' });
  for (const deactivate of ['conflict','readback','mismatch','backup-resurrection','backup-success-resurrection','backup-success-unknown','panel-returned','rejoin-inventory','rejoin-session','rejoin-inflight']) await run({mode:'matching',deactivate});
  await run({ mode:'dirty',shot:'item13-sync-devices-held-390.png' });
  for (const mode of ['trash','queue','cloud-divergent','dbx-only','stale-release','unavailable','partial-inventory','account-switch']) await run({mode});
  }
  }
} finally { await browser.close(); }
