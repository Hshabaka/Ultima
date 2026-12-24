/* Synthetic Ultima performance benchmark. No user data: every node is generated here.
   Usage: node build/bench.mjs [5000] [20000] */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { performance } from 'node:perf_hooks';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const sizes = process.argv.slice(2).map(Number).filter(n => n > 0);
const counts = sizes.length ? sizes : [5000, 20000];

function fixture(count) {
  const records = [], nodes = {}, tdata = {};
  const tag = { id: 'task', name: 'Task', color: '#22c55e', task: true,
    fields: [{ id: 'due', name: 'Date', type: 'date' }, { id: 'done', name: 'Done', type: 'checkbox' }] };
  for (let i = 0; i < count; i++) {
    const page = i % 100 === 0;
    const id = 'n' + i.toString(36).padStart(6, '0');
    const parent = page ? null : 'n' + (Math.floor(i / 100) * 100).toString(36).padStart(6, '0');
    const node = { v: 1, id, parent, title: (i % 17 === 0 ? 'مهمة عربية ' : 'Synthetic note ') + i,
      order: i % 100, deleted: false, cb: i % 3 === 0 ? 1 : 0, tab: page ? 'work' : '' };
    records.push({ path: '/nodes/' + id + '.json', content: JSON.stringify(node), deleted: false });
    nodes[id] = { ...node, fl: [] };
    if (i % 10 === 0) tdata[id] = { id, tags: ['task'], values: { task: { due: '2026-12-13T09:00', 'due~r': 'at', done: false } } };
  }
  return { records, nodes, tdata, tag };
}

function loadModules(records) {
  const Ultima = {
    el: () => ({}), register() {},
    format: { FMT: 1, version: n => Number(n && n.v) || 0, encode: o => JSON.stringify({ v: 1, ...o }) },
    store: { list: async () => records },
    data: { save: async () => {}, change: async () => {} }
  };
  const ctx = { window: { Ultima }, crypto: globalThis.crypto, btoa: globalThis.btoa, console };
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('tree'), ctx);
  for (const name of ['task-state', 'page-label', 'tasks-model']) runInNewContext(script(name), ctx);
  return Ultima;
}

async function time(label, fn, rounds = 3) {
  let best = Infinity, value;
  for (let i = 0; i < rounds; i++) {
    const start = performance.now();
    value = await fn();
    best = Math.min(best, performance.now() - start);
  }
  return { label, ms: Number(best.toFixed(2)), value };
}

for (const count of counts) {
  const f = fixture(count), U = loadModules(f.records);
  const loaded = await time('tree.load (parse + validate)', () => U.tree.load());
  const tree = loaded.value;
  const children = await time('children for every page', () => {
    let total = 0;
    for (let i = 0; i < count; i += 100) total += tree.children('n' + i.toString(36).padStart(6, '0')).length;
    return total;
  });
  const tasks = await time('tasks buildFrom', () =>
    U.tasksModel.buildFrom(tree, [f.tag], f.tdata, [{ id: 'work', name: 'Work' }]).length);
  const scan = await time('title scan (search core)', () => {
    let hits = 0;
    for (const id in tree.nodes) if (tree.nodes[id].title.toLowerCase().includes('synthetic note 199')) hits++;
    return hits;
  });
  console.log(JSON.stringify({ nodes: count,
    treeLoadMs: loaded.ms, childrenMs: children.ms, tasksMs: tasks.ms, titleScanMs: scan.ms,
    childrenSeen: children.value, tasksSeen: tasks.value, hits: scan.value }));
}
