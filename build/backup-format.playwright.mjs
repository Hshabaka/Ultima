/* B17 step-1 browser proof: import registers the real recording type (incl. real
   .m4a entries) while export naming stays at the legacy .webm names published #310
   imports, in real Chromium. Synthetic bytes only; no account, upload, or delete.
   Serve the repo root at BASE, e.g. BASE=http://127.0.0.1:8941/ */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8941/');
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(base.href);
  const out = await page.evaluate(async () => {
    const U = window.Ultima;
    if (U.loadBackup) await U.loadBackup(true);
    const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 1, 2, 3]); /* ....ftypM4A */
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9]);
    const du = (mime, b) => 'data:' + mime + ';base64,' + btoa(String.fromCharCode(...b));
    const built = U.backup.build('full',
      { files: [{ path: '/nodes/n1.json', content: JSON.stringify({ v: 1, id: 'n1', parent: null, title: 'n1', a: { dur: 3 } }) },
                /* pre-existing typed stored recording: must not poison the archive
                   for published #310/#313 (B17 rework #8) */
                { path: '/records/old1.m4a', content: du('audio/mp4', mp4) }],
        queue: [{ nid: 'waitm4a', data: du('audio/mp4', mp4) }, { nid: 'waitwebm', data: du('audio/webm', webm) }] },
      new Date(2026, 11, 19),
      { recordings: [{ id: 'cloudm4a', bytes: mp4 }, { id: 'cloudwebm', bytes: webm }] });
    const names = U.zip.read(built.bytes).map(e => e.name);
    const imported = Object.fromEntries(U.backup.parseImport(built.bytes).queue.map(q => [q.nid, q.data]));
    /* real-.m4a archive (step 2 shape): same zip with entries renamed to .m4a */
    const entries = U.zip.read(built.bytes).map(e => ({ name: e.name.replace(/\.webm$/, '.m4a'), data: e.data }));
    const man = JSON.parse(new TextDecoder().decode(entries[0].data));
    man.raw.queue.forEach(q => { q.entry = q.entry.replace(/\.webm$/, '.m4a'); });
    man.raw.files.forEach(f => { f.path = f.path.replace(/\.webm$/, '.m4a'); f.entry = f.entry.replace(/\.webm$/, '.m4a'); delete f.origPath; });
    man.recordings.forEach(r => { r.entry = r.entry.replace(/\.webm$/, '.m4a'); });
    entries[0] = { name: entries[0].name, data: new TextEncoder().encode(JSON.stringify(man)) };
    const legacy = Object.fromEntries(U.backup.parseImport(U.zip.write(entries)).queue.map(q => [q.nid, q.data]));
    const mime = d => d.slice(5, d.indexOf(';'));
    /* B17 rework #9: n1.webm + n1.m4a beside a separate note n1-2 — the AAC
       copy must travel in the queue under nid n1, never as /records/n1-2.webm,
       which published readers bind to the separate note. */
    const clash = U.backup.build('full',
      { files: [{ path: '/nodes/n1.json', content: JSON.stringify({ v: 1, id: 'n1', parent: null, title: 'n1', a: { dur: 3 } }) },
                { path: '/nodes/n1-2.json', content: JSON.stringify({ v: 1, id: 'n1-2', parent: null, title: 'separate' }) },
                { path: '/records/n1.webm', content: du('audio/webm', webm) },
                { path: '/records/n1.m4a', content: du('audio/mp4', mp4) }],
        queue: [] },
      new Date(2026, 11, 19));
    const clashQueue = U.backup.parseImport(clash.bytes).queue
      .map(q => q.nid + ':' + mime(q.data)).sort();
    return {
      names,
      renamed: built.manifest.raw.files.filter(f => f.origPath).map(f => f.origPath + ' -> ' + f.path),
      manifest: built.manifest.recordings.map(r => r.entry),
      imported: Object.fromEntries(Object.entries(imported).map(([k, v]) => [k, mime(v)])),
      typed: Object.fromEntries(Object.entries(legacy).map(([k, v]) => [k, mime(v)])),
      clashNames: U.zip.read(clash.bytes).map(e => e.name),
      clashQueue,
      clashManifestQueue: clash.manifest.raw.queue,
      clashManifestFiles: clash.manifest.raw.files.map(f => f.path),
      canPlayMp4: document.createElement('audio').canPlayType('audio/mp4'),
    };
  });
  for (const name of ['recordings/cloudm4a.webm', 'recordings/cloudwebm.webm',
      'raw/queue/waitm4a.webm', 'raw/queue/waitwebm.webm', 'markdown/records/waitm4a.webm']) {
    assert.ok(out.names.includes(name), name);
  }
  assert.ok(!out.names.some(n => /\.(m4a|ogg|wav|mp3|aac)$/i.test(n)), 'no entry #310 rejects');
  assert.ok(out.names.includes('raw/files/records/old1.webm'), 'stored .m4a exported under legacy name');
  assert.deepEqual(out.renamed, ['/records/old1.m4a -> /records/old1.webm']);
  assert.deepEqual(out.manifest, ['recordings/cloudm4a.webm', 'recordings/cloudwebm.webm']);
  assert.deepEqual(out.imported, { old1: 'audio/mp4', waitm4a: 'audio/mp4', waitwebm: 'audio/webm', cloudm4a: 'audio/mp4', cloudwebm: 'audio/webm' });
  assert.deepEqual(out.typed, out.imported, 'real .m4a entries import as audio/mp4; legacy .webm names typed by bytes');
  assert.ok(!out.clashManifestFiles.includes('/records/n1-2.webm'), 'no fallback name binding to note n1-2');
  assert.ok(!out.clashNames.includes('markdown/records/n1-2.webm'), 'markdown copy not named like note n1-2');
  assert.deepEqual(out.clashQueue, ['n1:audio/mp4', 'n1:audio/webm'], 'both copies bind to n1, real types kept');
  assert.equal(out.clashManifestQueue.length, 1);
  assert.equal(out.clashManifestQueue[0].nid, 'n1');
  assert.equal(out.clashManifestQueue[0].origPath, '/records/n1.m4a');
  assert.equal(out.clashManifestQueue[0].mime, 'audio/mp4');
  console.log('B17 archive format browser proof passed; canPlayType(audio/mp4)=', JSON.stringify(out.canPlayMp4));
} finally {
  await browser.close();
}
