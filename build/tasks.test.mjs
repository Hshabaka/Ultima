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
