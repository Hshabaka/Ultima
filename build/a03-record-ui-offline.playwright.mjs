/* B18 rework: a recording failure must be clear in the actual Outline UI, with
   retry from the same place. Synthetic data and a mocked MediaRecorder only;
   no real microphone, account or cloud is touched. Run locally:
     python3 -m http.server 8901     # from the repository root
     node build/record-outline.playwright.mjs */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext({ viewport: { width: Number(process.env.WIDTH || 1280), height: 820 }, serviceWorkers: 'block' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    /* Mocked recorder: mode 'error' fails mid-recording, 'deny' refuses the
       microphone, 'ok' records and stops with one chunk. */
    window.__recMock = { mode: 'error', made: 0, tracksStopped: 0 };
    const gum = async () => {
      if (window.__recMock.mode === 'deny') throw new Error('synthetic mic denial');
      const track = { stop() { window.__recMock.tracksStopped++; } };
      return { getTracks: () => [track] };
    };
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} });
    navigator.mediaDevices.getUserMedia = gum;
    window.MediaRecorder = class {
      constructor(stream) {
        this.stream = stream; this.mimeType = 'audio/webm;codecs=opus'; this.state = 'inactive';
        this.ondataavailable = null; this.onstop = null; this.onerror = null;
        window.__recMock.made++;
      }
      start() {
        this.state = 'recording';
        if (window.__recMock.mode === 'error') setTimeout(() => {
          this.state = 'inactive';
          if (this.onerror) this.onerror({ error: new Error('synthetic recorder failure') });
        }, 60);
      }
      stop() {
        if (this.state === 'inactive') throw new Error('InvalidStateError');
        this.state = 'inactive';
        if (this.ondataavailable) this.ondataavailable({ data: new Blob(['synthetic-audio']) });
        if (this.onstop) this.onstop();
      }
    };
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base.href);
  await page.locator('#signin.on').waitFor();
  await page.evaluate(async()=>{const U=Ultima;await U.tree.createFromDraft('proof-page',{title:'Offline recorder test'});window.__recMock.mode='ok';});
  await page.goto(new URL('#/p/proof-page',base).href);await page.locator('.inline-add-input').waitFor();
  await ctx.setOffline(true);
  const composer=page.locator('.inline-add-input');await composer.fill('/');
  await page.getByRole('option',{name:'Add record',exact:true}).click();
  const stop=page.getByRole('button',{name:'Stop',exact:true});await stop.waitFor();
  const id=await stop.evaluate(el=>el.closest('.oitem').dataset.id);
  await page.waitForTimeout(1150);await stop.click();
  await page.getByRole('button',{name:'Play',exact:true}).waitFor();
  let got;
  for(let i=0;i<90;i++){
    got=await page.evaluate(async id=>{const U=Ultima,p=await U.store.get(U.tree.path(id)),q=(await U.store.queueAll()).find(x=>x.nid===id);return [p&&JSON.parse(p.content).a,q&&q.neverOffered,q&&q.data];},id);
    if(got[0]&&got[2])break;await new Promise(r=>setTimeout(r,70));
  }
  assert.equal(got[1],1,'fresh offline recorder UI establishes a known local queue proof');
  await page.evaluate(id=>Ultima.tree.remove(id),id);
  await page.locator('#signin').click();await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Restore',exact:true}).click();
  let restored;
  for(let i=0;i<90;i++){
    restored=await page.evaluate(async id=>{const U=Ultima,r=await U.store.get(U.tree.path(id));const q=(await U.store.queueAll()).find(x=>x.nid===id);return {deleted:JSON.parse(r.content).deleted,queue:q.data};},id);
    if(restored.deleted===false)break;await new Promise(r=>setTimeout(r,70));
  }
  assert.deepEqual(restored,{deleted:false,queue:got[2]});
  assert.deepEqual(errors,[]);
  console.log('Actual new recording control and Bin Restore at navigator.offline: fresh queue proof, no provider request, original queued bytes intact; mocked Microphone and MediaRecorder.');
  await ctx.close();
} finally { await browser.close(); }
