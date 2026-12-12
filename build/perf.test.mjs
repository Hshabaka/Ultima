/* Scale regression tests: synthetic nodes only. The old Tree.children scanned
   every node per call, so a page picker over 20k nodes took about a second;
   these budgets are loose on purpose (CI machines vary) but far below that. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function fixture(count) {
  const records = [];
  for (let i = 0; i < count; i++) {
    const page = i % 100 === 0;
    const id = 'n' + i.toString(36).padStart(6, '0');
    const node = { v: 1, id, parent: page ? null : 'n' + (Math.floor(i / 100) * 100).toString(36).padStart(6, '0'),
      title: 'Synthetic ' + i, order: i % 100, deleted: i % 997 === 0 && !page, dt: 1700000000000 };
    records.push({ path: '/nodes/' + id + '.json', content: JSON.stringify(node), deleted: false });
  }
  return records;
}

async function loadTree(count) {
  const Ultima = { el: () => ({}), register() {},
    format: { FMT: 1, version: n => Number(n && n.v) || 0, encode: o => JSON.stringify({ v: 1, ...o }) },
    store: { list: async () => fixture(count) }, data: { save: async () => {}, change: async () => {} } };
  const ctx = { window: { Ultima }, crypto: globalThis.crypto, btoa: globalThis.btoa, console };
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('tree'), ctx);
  return Ultima.tree.load();
}

test('children, bin and subtreeCount stay fast at 20,000 nodes', async () => {
  const tree = await loadTree(20000);
  const start = performance.now();
  let seen = 0;
  for (let i = 0; i < 20000; i += 100) seen += tree.children('n' + i.toString(36).padStart(6, '0')).length;
  assert.ok(seen > 19000, 'children index returns the lines');
  assert.ok(tree.bin().length > 0, 'bin finds deleted groups');
  assert.equal(tree.subtreeCount('n000000'), 100);
  assert.equal(tree.visible('n000001'), true);
  const ms = performance.now() - start;
  assert.ok(ms < 500, `indexed tree queries took ${ms.toFixed(1)}ms (budget 500ms)`);
});

test('orphan and loop chains are recovered, descendants included', async () => {
  const Ultima = { el: () => ({}), register() {},
    format: { FMT: 1, version: n => Number(n && n.v) || 0, encode: o => JSON.stringify({ v: 1, ...o }) },
    store: { list: async () => [
      { path: '/nodes/root.json', content: JSON.stringify({ v: 1, id: 'root', parent: null, title: 'Root' }) },
      { path: '/nodes/kid.json', content: JSON.stringify({ v: 1, id: 'kid', parent: 'root', title: 'Kid' }) },
      { path: '/nodes/orphan.json', content: JSON.stringify({ v: 1, id: 'orphan', parent: 'gone', title: 'Orphan' }) },
      { path: '/nodes/orphankid.json', content: JSON.stringify({ v: 1, id: 'orphankid', parent: 'orphan', title: 'Orphan kid' }) },
      { path: '/nodes/loopa.json', content: JSON.stringify({ v: 1, id: 'loopa', parent: 'loopb', title: 'A' }) },
      { path: '/nodes/loopb.json', content: JSON.stringify({ v: 1, id: 'loopb', parent: 'loopa', title: 'B' }) }
    ] }, data: { save: async () => {}, change: async () => {} } };
  const ctx = { window: { Ultima }, crypto: globalThis.crypto, btoa: globalThis.btoa, console };
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('tree'), ctx);
  const tree = await Ultima.tree.load();
  const rec = Object.fromEntries(tree.recovered().map(r => [r.id, r.reason]));
  assert.equal(rec.orphan, 'missing parent');
  assert.equal(rec.orphankid, 'missing parent');
  assert.equal(rec.loopa, 'loop');
  assert.equal(rec.loopb, 'loop');
  assert.equal(tree.children(null).map(n => n.id).join(','), 'root');
  assert.equal(tree.visible('kid'), true);
  assert.equal(tree.visible('orphan'), false);
});
