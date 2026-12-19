/* B17 rework #5 browser proof: playback/export copy choice in real Chromium.
   Synthetic stores/queue only; no account, upload, or delete (fakes throw).
   Serve the repo root at BASE, e.g. BASE=http://127.0.0.1:8940/ */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8940/');
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(base.href);
  await page.addScriptTag({ url: new URL('js/store.js', base).href });
  await page.addScriptTag({ url: new URL('js/audio.js', base).href });
  const out = await page.evaluate(async () => {
    const U = window.Ultima;
    const du = (mime, text) => 'data:' + mime + ';base64,' + btoa(text);
    const mp4 = '\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00M4A mp42NEW-AAC';
    let queue = [], stores = [];
    U.store.queueAll = async () => queue;
    U.session = { changing: false, signedIn: () => true, active: () => stores };
    U.sync = { isPaused: () => false, recountAudio: async () => {} };
    const store = (id, copy) => ({ id, api: {
      download: async () => { if (!copy) throw Object.assign(new Error('nf'), { kind: 'notfound' }); return copy; },
      remove: async () => { throw new Error('playback/export must not delete'); },
      upload: async () => { throw new Error('playback/export must not upload'); },
    }});
    /* Capture the playback blob at creation: the app CSP rightly blocks
       fetch(blob:) (connect-src), while media-src allows blob: playback. */
    let lastBlob = null;
    const realCreate = URL.createObjectURL.bind(URL);
    URL.createObjectURL = b => { lastBlob = b; return realCreate(b); };
    async function probe(id) {
      lastBlob = null;
      const url = await U.audio.url(id);
      let played = null;
      if (url) { played = { type: lastBlob.type, text: await lastBlob.text() }; URL.revokeObjectURL(url); }
      return { played, exported: await U.audio.fetchData(id), note: U.audio.note(id) };
    }
    const R = {};
    stores = [store('dbx', { text: du('audio/webm', 'OLD'), modified: '2026-12-19T01:00:00Z' }),
              store('od', { text: du('audio/webm', 'NEW'), modified: '2026-12-19T02:00:00Z' })];
    R.newerSecond = await probe('r1');
    stores = [store('dbx', { text: du('audio/webm', 'AAA'), modified: '2026-12-19T01:00:00Z' }),
              store('od', { text: du('audio/webm', 'BBB'), modified: '2026-12-19T01:00:00Z' })];
    R.equalModified = await probe('r2');
    queue = [{ id: 1, nid: 'r3', data: du('audio/webm', 'WAIT-OLD') }, { id: 2, nid: 'r3', data: du('audio/webm', 'WAIT-NEW') }];
    stores = [store('dbx', { text: du('audio/webm', 'CLOUD'), modified: '2026-12-19T03:00:00Z' })];
    R.waitingDup = await probe('r3');
    queue = []; stores = [store('dbx', { text: du('audio/webm', mp4), modified: '2026-12-19T01:00:00Z' })];
    R.mp4 = await probe('r4');
    return R;
  });
  assert.equal(out.newerSecond.played.text, 'NEW');
  assert.equal(out.newerSecond.exported, 'data:audio/webm;base64,TkVX');
  assert.equal(out.equalModified.played, null);
  assert.equal(out.equalModified.exported, null);
  assert.match(out.equalModified.note, /Two different copies/);
  assert.equal(out.waitingDup.played.text, 'WAIT-NEW');
  assert.equal(out.mp4.played.type, 'audio/mp4');
  assert.match(out.mp4.exported, /^data:audio\/mp4;base64,/);
  console.log('audio-copy browser proof: 4/4 scenarios pass', JSON.stringify(out));
} finally {
  await browser.close();
}
