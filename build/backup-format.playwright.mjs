/* B17 rework #6 browser proof: archive export/import keep the real recording
   format in real Chromium. Synthetic bytes only; no account, upload, or delete.
   Serve the repo root at BASE, e.g. BASE=http://127.0.0.1:8941/ */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8941/');
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(base.href);
  const out = await page.evaluate(() => {
    const U = window.Ultima;
    const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 1, 2, 3]); /* ....ftypM4A */
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9]);
    const du = (mime, b) => 'data:' + mime + ';base64,' + btoa(String.fromCharCode(...b));
    const built = U.backup.build('full',
      { files: [{ path: '/nodes/n1.json', content: JSON.stringify({ v: 1, id: 'n1', parent: null, title: 'n1', a: { dur: 3 } }) }],
        queue: [{ nid: 'waitm4a', data: du('audio/mp4', mp4) }, { nid: 'waitwebm', data: du('audio/webm', webm) }] },
      new Date(2026, 11, 19),
      { recordings: [{ id: 'cloudm4a', bytes: mp4 }, { id: 'cloudwebm', bytes: webm }] });
    const names = U.zip.read(built.bytes).map(e => e.name);
    const imported = Object.fromEntries(U.backup.parseImport(built.bytes).queue.map(q => [q.nid, q.data]));
    /* legacy archive: same zip with .m4a entries renamed back to .webm */
    const entries = U.zip.read(built.bytes).map(e => ({ name: e.name.replace(/\.m4a$/, '.webm'), data: e.data }));
    const man = JSON.parse(new TextDecoder().decode(entries[0].data));
    man.raw.queue.forEach(q => { q.entry = q.entry.replace(/\.m4a$/, '.webm'); });
    man.recordings.forEach(r => { r.entry = r.entry.replace(/\.m4a$/, '.webm'); });
    entries[0] = { name: entries[0].name, data: new TextEncoder().encode(JSON.stringify(man)) };
    const legacy = Object.fromEntries(U.backup.parseImport(U.zip.write(entries)).queue.map(q => [q.nid, q.data]));
    const mime = d => d.slice(5, d.indexOf(';'));
    return {
      names,
      manifest: built.manifest.recordings.map(r => r.entry),
      imported: Object.fromEntries(Object.entries(imported).map(([k, v]) => [k, mime(v)])),
      legacy: Object.fromEntries(Object.entries(legacy).map(([k, v]) => [k, mime(v)])),
      canPlayMp4: document.createElement('audio').canPlayType('audio/mp4'),
    };
  });
  for (const name of ['recordings/cloudm4a.m4a', 'recordings/cloudwebm.webm',
      'raw/queue/waitm4a.m4a', 'raw/queue/waitwebm.webm', 'markdown/records/waitm4a.m4a']) {
    assert.ok(out.names.includes(name), name);
  }
  assert.deepEqual(out.manifest, ['recordings/cloudm4a.m4a', 'recordings/cloudwebm.webm']);
  assert.deepEqual(out.imported, { waitm4a: 'audio/mp4', waitwebm: 'audio/webm', cloudm4a: 'audio/mp4', cloudwebm: 'audio/webm' });
  assert.deepEqual(out.legacy, out.imported, 'legacy .webm entries typed by their bytes');
  console.log('B17 archive format browser proof passed; canPlayType(audio/mp4)=', JSON.stringify(out.canPlayMp4));
} finally {
  await browser.close();
}
