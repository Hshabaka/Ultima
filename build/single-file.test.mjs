import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildSingleFile, extractData, emptyData } from './single-file.mjs';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const clone = v => v === undefined ? undefined : structuredClone(v);
const J = o => JSON.stringify(o);

const sampleData = () => ({
  format: 1, app: 'ultima-single', savedAt: '2026-12-16T18:00:00.000Z',
  files: [
    { path: '/home-tabs.json', content: J({ v: 1, tabs: [{ id: 'nd', name: 'Not defined', order: 0 }] }) },
    { path: '/nodes/a1.json', content: J({ v: 1, id: 'a1', parent: null, title: 'Note </script> tricky', order: 0, deleted: false }) },
    { path: '/nodes/a2.json', content: J({ v: 1, id: 'a2', parent: 'a1', title: 'Child task', order: 0, deleted: false, cb: 1 }) }
  ],
  meta: {}, queue: []
});

test('single file embeds data and extracts it back identical', () => {
  const data = sampleData();
  const html = buildSingleFile(data);
  assert.deepEqual(extractData(html), data);
  assert.ok(html.includes('window.__ULTIMA_SINGLE_FILE__=true'));
});

test('single file has no external references and Microsoft-only network CSP', () => {
  const html = buildSingleFile(emptyData());
  assert.ok(!/<(?:script|link)[^>]+(?:src|href)="(?!data:)/.test(html), 'no external script/link');
  assert.ok(html.includes('connect-src https://login.microsoftonline.com https://graph.microsoft.com')); assert.ok(!html.includes("connect-src 'none'"));
  assert.ok(!html.includes('js/vendor/pdf'), 'pdf.js vendor not inlined');
  assert.ok(html.length < 1024 * 1024, 'under 1MB without pdf.js: ' + html.length);
});

/* The real backup/sync wiring over a fake store, seeded from single-file data:
   export from Tiddy data, import into a fresh web-style store, compare. */
function makeApp(records) {
  const files = new Map(records.map(r => [r.key, clone(r)]));
  const metas = new Map();
  const Ultima = {
    el: () => { throw new Error('no DOM in this test'); },
    store: {
      get: async p => clone(files.get(p.toLowerCase())),
      list: async prefix => [...files.values()].filter(r => r.key.startsWith((prefix || '').toLowerCase())).map(clone),
      mutateFile: async (path, update) => {
        const key = path.toLowerCase();
        const next = update(clone(files.get(key)));
        if (next === null) files.delete(key);
        else if (next !== undefined) { next.key = key; files.set(key, clone(next)); }
        return next;
      },
      dirty: async () => [...files.values()].filter(r => r.dirty).map(clone),
      counts: async () => ({ waiting: 0, conflicts: 0 }),
      getMeta: async k => clone(metas.get(k)),
      setMeta: async (k, v) => { metas.set(k, clone(v)); },
      queueAll: async () => [], addQueue: async () => {}
    },
    session: { active: () => [], signedIn: () => true, changing: false },
    modal: { isOpen: () => false, ask: async () => 'cancel' }
  };
  const ctx = { window: { Ultima }, navigator: {}, console, TextEncoder, TextDecoder, atob, btoa,
    document: { activeElement: null, addEventListener() {} }, setTimeout: () => 0, clearTimeout: () => {} };
  for (const name of ['zip', 'format', 'guard', 'sync', 'backup']) runInNewContext(script(name), ctx);
  return { U: Ultima, files };
}
const rec = f => ({ key: f.path.toLowerCase(), path: f.path, content: f.content,
  revs: {}, sv: {}, v: 1, dirty: false, deleted: false, conflict: null });

test('single-file data round-trips through the existing backup export/import', async () => {
  const data = extractData(buildSingleFile(sampleData()));
  const a = makeApp(data.files.map(rec));
  const built = a.U.backup.build('raw', await a.U.data.snapshot(), new Date(2026, 11, 16, 21, 0));
  const imported = a.U.backup.parseImport(built.bytes);
  assert.equal(J(imported.files.map(f => [f.path, f.content]).sort()),
    J(data.files.map(f => [f.path, f.content]).sort()));

  const b = makeApp([]);
  const report = await b.U.backup.applyImport(imported, 'merge', b.U.data,
    b.U.backup.planImport(imported, await b.U.data.snapshot()));
  assert.equal(report.added, data.files.length);
  const back = [...b.files.values()].map(r => ({ path: r.path, content: r.content })).sort((x, y) => x.path < y.path ? -1 : 1);
  assert.deepEqual(back, [...data.files].sort((x, y) => x.path < y.path ? -1 : 1));

  /* And back into a single file again, identical. */
  const html2 = buildSingleFile({ ...emptyData(), files: back });
  assert.deepEqual(extractData(html2).files, back);
});
