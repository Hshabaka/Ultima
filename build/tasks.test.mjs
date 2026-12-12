import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function hub() {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima } };
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('tasks'), ctx);
  return Ultima.tasksHub;
}

const node = (id, extra = {}) => ({ id, parent: null, title: id, order: 0, deleted: false, cb: 0, tab: '', ...extra });
const treeOf = nodes => ({
  nodes: Object.fromEntries(nodes.map(n => [n.id, n])),
  path(id) {
    const out = [];
    let n = this.nodes[id];
    while (n) { out.unshift(n.id); n = n.parent && this.nodes[n.parent]; }
    return out;
  }
});
const tabs = [{ id: 'nd', name: 'Not defined' }, { id: 'work', name: 'Work' }];
const taskTag = { id: 'tg1', name: 'Task', color: '#34a46c', task: true, fields: [{ id: 'd1', name: 'Date', type: 'date' }] };
const plainTag = { id: 'tg2', name: 'Note', color: '#888888', task: false, fields: [{ id: 'd2', name: 'Date', type: 'date' }] };

test('Tasks hub gathers checkbox, capture-tab, task-tag and reminder lines from anywhere', () => {
  const today = new Date();
  const iso = d => d.toISOString().slice(0, 10);
  const nodes = [
    node('page', { title: 'Work page', tab: 'work' }),
    node('cb-open', { parent: 'page', cb: 1 }),
    node('cb-done', { cb: 2 }),
    node('capture', { tab: 'tasks', cb: 1 }),
    node('tagged', { parent: 'page' }),
    node('reminded', {}),
    node('plain-note', {}),
    node('plain-date', {}),
    node('gone', { cb: 1, deleted: true }),
    node('under-gone', { parent: 'gone', cb: 1 })
  ];
  const tdata = {
    tagged: { id: 'tagged', tags: ['tg1'], values: { tg1: {} } },
    reminded: { id: 'reminded', tags: ['tg2'], values: { tg2: { d2: iso(today), 'd2~r': 'at' } } },
    'plain-date': { id: 'plain-date', tags: ['tg2'], values: { tg2: { d2: iso(today) } } }
  };
  const out = hub().buildFrom(treeOf(nodes), [taskTag, plainTag], tdata, tabs);
  const ids = out.map(x => x.id);
  assert.deepEqual(new Set(ids), new Set(['cb-open', 'cb-done', 'capture', 'tagged', 'reminded']));
  const byId = Object.fromEntries(out.map(x => [x.id, x]));
  assert.equal(byId['cb-open'].tab, 'Work');
  assert.deepEqual(byId['cb-open'].path, ['Work page']);
  assert.equal(byId.capture.tab, 'Tasks');
  assert.equal(byId['cb-done'].done, true);
  assert.equal(byId.reminded.state, 'today');
  assert.equal(ids[ids.length - 1], 'cb-done');   /* completed sorts last */
});

test('moveOrder swaps a task with its neighbour and stops at the ends', () => {
  const sibs = [{ id: 'a', order: 0 }, { id: 'b', order: 10 }, { id: 'c', order: 20 }];
  const { moveOrder } = hub();
  assert.equal(moveOrder(sibs, 'b', -1), -1);        /* before a */
  assert.equal(moveOrder(sibs, 'b', 1), 21);          /* after c */
  assert.equal(moveOrder(sibs, 'c', -1), 5);          /* between a and b */
  assert.equal(moveOrder(sibs, 'a', 1), 15);          /* between b and c */
  assert.equal(moveOrder(sibs, 'a', -1), null);       /* already first */
  assert.equal(moveOrder(sibs, 'c', 1), null);        /* already last */
  assert.equal(moveOrder([{ id: 'a', order: 0 }, { id: 'b', order: 0 }, { id: 'c', order: 0 }], 'c', -1), null); /* too tight: renumber first */
});

test('siblings at the top level stay within the same Home tab', () => {
  const nodes = [
    node('cap1', { tab: 'tasks', order: 2 }),
    node('work1', { tab: 'work', order: 1 }),
    node('cap2', { tab: 'tasks', order: 3 }),
    node('kid1', { parent: 'work1', order: 1 }),
    node('kid2', { parent: 'work1', order: 2 })
  ];
  const tree = treeOf(nodes);
  tree.children = parent => nodes
    .filter(n => (n.parent || null) === (parent || null) && !n.deleted)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  const { siblings } = hub();
  assert.deepEqual(siblings(tree, tree.nodes.cap1).map(s => s.id), ['cap1', 'cap2']);
  assert.deepEqual(siblings(tree, tree.nodes.kid1).map(s => s.id), ['kid1', 'kid2']);
});

test('filter drop list toggles open and closed per button', () => {
  const { menuToggle } = hub();
  assert.equal(menuToggle(null, 'status'), 'status');   /* tap opens */
  assert.equal(menuToggle('status', 'status'), null);   /* same button closes */
  assert.equal(menuToggle('status', 'due'), 'due');     /* another button switches */
});

test('hubSwap trades places with the visible neighbour and stops at the visible ends', () => {
  const { hubSwap } = hub();
  const rows = [{ id: 'a', tk: null }, { id: 'b', tk: null }, { id: 'c', tk: null }];
  /* first move assigns sequential hub order to the visible rows, then swaps */
  assert.equal(JSON.stringify(hubSwap(rows, 'b', -1)),
    JSON.stringify([{ id: 'a', tk: 1 }, { id: 'b', tk: 0 }, { id: 'c', tk: 2 }]));
  assert.equal(JSON.stringify(hubSwap(rows, 'b', 1)),
    JSON.stringify([{ id: 'a', tk: 0 }, { id: 'b', tk: 2 }, { id: 'c', tk: 1 }]));
  assert.equal(hubSwap(rows, 'a', -1), null);
  assert.equal(hubSwap(rows, 'c', 1), null);
  /* once hub order is rising, only the two swapped rows change */
  const moved = [{ id: 'b', tk: 0 }, { id: 'a', tk: 1 }, { id: 'c', tk: 2 }];
  assert.equal(JSON.stringify(hubSwap(moved, 'a', 1)), JSON.stringify([{ id: 'a', tk: 2 }, { id: 'c', tk: 1 }]));
});

test('hub order sorts within a group, after done and due state', () => {
  const nodes = [
    node('plain-early', { cb: 1, order: 0 }),
    node('moved-late', { cb: 1, order: 1, tk: 5 }),
    node('moved-early', { cb: 1, order: 2, tk: 3 }),
    node('done-moved', { cb: 2, order: 3, tk: 0 })
  ];
  const out = hub().buildFrom(treeOf(nodes), [], {}, tabs);
  /* moved tasks keep hub order ahead of never-moved ones; completed still last */
  assert.equal(out.map(x => x.id).join(','), 'moved-early,moved-late,plain-early,done-moved');
});

test('repeat completion advances one occurrence and snooze lands tomorrow', () => {
  const h = hub();
  assert.equal(h.advanceRepeat({ eff: '2026-12-13', rep: 'week', time: '09:00' }), '2026-12-20T09:00');
  assert.equal(h.advanceRepeat({ eff: '2026-12-13', rep: '2:day', time: '' }), '2026-12-15');
  assert.equal(h.advanceRepeat({ eff: '2026-01-31', rep: 'month', time: '' }), '2026-03-03');
  assert.equal(h.advanceRepeat({ eff: '2026-12-13', rep: '', time: '' }), null);
  assert.equal(h.snoozeValue({ eff: '2026-12-10', time: '23:00' }, '2026-12-13'), '2026-12-14T23:00');
  assert.equal(h.snoozeValue({ eff: '2026-12-20', time: '' }, '2026-12-13'), '2026-12-21');
  assert.equal(h.snoozeValue(null, '2026-12-13'), '2026-12-14');
});
