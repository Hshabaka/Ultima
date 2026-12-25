/* Local synthetic integration for the shipped adapters, IndexedDB, Sync and Settings. */
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8913/');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const manifest = await (await fetch(new URL('files.json', base))).json();
const out = process.env.SHOTS;
const body = '{"v":1,"title":"Fixture note","body":"one"}';
const path = '/notes/sample.json', cloudName = 'notes~sample.json';
const remoteRoot = '/v1.0/me/drive/special/approot';
const odFixture = 'fixture-onedrive', dbFixture = 'fixture-dropbox';
const cardName = /^ultima-device-[0-9a-f]{32}\.device$/;
const audioID = 'fixture-audio-after-reload', audioName = 'records~' + audioID + '.webm', audioPath = '/records/' + audioID + '.webm';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });

async function run({ width = 390, mode = 'fresh', dbx = true, shot = '', phone = width === 390, reload = false } = {}) {
  const mobile = width === 390;
  const ctx = await browser.newContext({ ...(mobile ? devices['iPhone 13'] : phone ? {userAgent:devices['iPhone 13'].userAgent} : {}), viewport: { width, height: mobile ? 760 : 860 }, timezoneId: 'Asia/Riyadh', locale: 'en-US', serviceWorkers: 'block' });
  let revision = 0;
  const errors = [], trace = [];
  const od = new Map([[cloudName,{ rev:'"od-note"', text:body }]]);
  const db = new Map([[path,{ rev:'db-note', text:mode === 'cloud-divergent' ? body + ' ' : body }]]);
  const stage = 'https://fixture.1drv.com/staging/';
  const authOD = 'Bearer od-fixture-token', authDB = 'Bearer dbx-fixture-token';
  const isWrite = req => req.method() !== 'GET' && /upload|delete|staging|\/content$/.test(new URL(req.url()).pathname);
  const val = (rev, text) => ({ name: '', file: {}, eTag: rev, size: Buffer.byteLength(text), lastModifiedDateTime:'2026-12-25T14:00:00.000Z' });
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
        return json({uploadUrl:stage + encodeURIComponent(n)});
      }
      if (action === 'content' && req.method() === 'PUT') {
        assert.match(n, cardName); assert.equal(req.headers()['if-match'],found.rev);
        const text = req.postDataBuffer().toString(), rev = '"device-' + (++revision) + '"';
        od.set(n,{rev,text}); return json(val(rev,text));
      }
      if (!found) return json({}, 404);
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
      const found = db.get(args.path);
      const metadata = rev => ({'.tag':'file',rev});
      if (url.pathname.endsWith('/upload')) {
        assert.ok(cardName.test(args.path.slice(1)) || args.path === audioPath);
        assert.equal(args.mode['.tag'], found ? 'update' : 'add');
        if (found) assert.equal(args.mode.update, found.rev);
        const text = args.path === audioPath ? req.postDataBuffer() : req.postData(), rev = 'db-' + (++revision);
        db.set(args.path,{rev,text}); return json(metadata(rev));
      }
      if (!found) return json({error_summary:'path/not_found/'},409);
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
    if (mode === 'queue') await page.evaluate(() => Ultima.store.addQueue({ nid:'fixture-audio', data:'data:audio/webm;base64,AAAA' }));
    const baseline = await page.evaluate(() => Ultima.store.enrollmentSnapshot());
    await page.locator('#signin.on').click();
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
    await page.getByRole('button',{name:'Sync now',exact:true}).click();
    const success = mode === 'fresh' || mode === 'matching';
    if (success) {
      await page.locator('.sync-device').getByText('This device',{exact:true}).waitFor();
      await page.locator('.sync-device').getByText(/^Last sync:/).waitFor();
      assert.match(await page.locator('.sync-device strong').textContent(), phone ? /Phone/ : /Computer/);
      const snapshot = await page.evaluate(() => Ultima.store.get('/notes/sample.json'));
      assert.equal(snapshot.content,body,'fresh profile pulls real app data');
      const created = [...od].find(([n])=>cardName.test(n));
      assert.ok(created); assert.equal([...od].filter(([n])=>cardName.test(n)).length,1);
      assert.ok(JSON.parse(created[1].text).lastOk > 0);
      if (dbx) assert.equal(db.get('/' + created[0]).text,created[1].text);
      assert.ok(trace.filter(([op])=>op==='release').length>=2);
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
    if (shot && out) await page.screenshot({path:out + '/' + shot});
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
try {
  await run({ mode:'matching', shot:'item13-sync-devices-390.png' });
  await run({ width:1280, mode:'matching', phone:true, shot:'item13-sync-devices-1280.png' });
  await run({ width:1280, mode:'fresh', reload:true });
  await run({ mode:'dirty',shot:'item13-sync-devices-held-390.png' });
  for (const mode of ['trash','queue','cloud-divergent','dbx-only','stale-release','unavailable','partial-inventory','account-switch']) await run({mode});
} finally { await browser.close(); }
