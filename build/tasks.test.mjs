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
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

test('thin date lines only accent upcoming-today and overdue one-off reminders', () => {
  const ctx = { window: { Ultima: {} } };
  runInNewContext(script('fields'), ctx);
  const { today, outlineDateState } = ctx.window.Ultima.fields;
  assert.equal(outlineDateState('2000-01-01', true, '', false), 'overdue');
  assert.equal(outlineDateState(today(), true, '', false), 'today');
  assert.equal(outlineDateState('2000-01-01', false, '', false), '');
  assert.equal(outlineDateState('2000-01-01', true, 'week', false), '');
  assert.equal(outlineDateState('2000-01-01', true, '', true), '');
});

test('filter drop list toggles open and closed per button', () => {
  const { menuToggle } = hub();
  assert.equal(menuToggle(null, 'status'), 'status');   /* tap opens */
  assert.equal(menuToggle('status', 'status'), null);   /* same button closes */
  assert.equal(menuToggle('status', 'due'), 'due');     /* another button switches */
});

test('Tasks-only rank moves a selected group past one sibling', () => {
  const { rankStep } = hub();
  const rows = ['a','b','c','d'].map((id, tk) => ({ id, tk, parent: 'page', order: tk + 10 }));
  assert.deepEqual(JSON.parse(JSON.stringify(rankStep(rows, ['b','c'], -1))), [
    {id:'b',tk:0}, {id:'c',tk:1}, {id:'a',tk:2}
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(rankStep(rows, ['b','c'], 1))), [
    {id:'d',tk:1}, {id:'b',tk:2}, {id:'c',tk:3}
  ]);
  assert.equal(rankStep(rows, ['a'], -1).length, 0);
  assert.equal(rows.map(r => r.order).join(','), '10,11,12,13');
});

test('Tasks nesting preserves direct parent, and filtered parents never hide matching children', () => {
  const { groupsOf } = hub();
  const p = {id:'p',parent:null,tk:2}, c = {id:'c',parent:'p',tk:0}, r = {id:'r',parent:null,tk:1};
  assert.equal(groupsOf([p,c,r]).get(null).map(x => x.id).join(','), 'r,p');
  assert.equal(groupsOf([p,c,r]).get('p')[0].id, 'c');
  assert.equal(groupsOf([c,r]).get(null).map(x => x.id).join(','), 'c,r');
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

/* B27 neutral heading (option A): same tree and order, the heading stops
   claiming one bucket for a mixed-date tree. Rows are given in the order
   buildFrom sorts them (done last, then overdue/today/later/nodate). */
const row = (id, state, extra = {}) => ({ id, parent: null, state, done: false, tk: null, ...extra });
const planOf = rows => hub().sectionPlan(rows);
const shape = plan => JSON.parse(JSON.stringify(plan.sections.map(s => [s.key, s.label, s.count, s.roots.map(r => r.id).join(',')])));

test('B27: overdue child under an upcoming parent heads the run Scheduled, tree unchanged', () => {
  const rows = [
    row('child', 'overdue', { parent: 'parent' }),
    row('bill', 'today'),
    row('parent', 'later'),
    row('call', 'later')
  ];
  const plan = planOf(rows);
  assert.deepEqual(shape(plan), [
    ['today', 'Today', 1, 'bill'],
    ['scheduled', 'Scheduled', 3, 'parent,call']   /* count includes the nested child */
  ]);
  assert.equal(plan.sections[1].mixed, true);
  assert.equal(plan.badge.get('parent'), 1);
  assert.equal(plan.badge.has('child'), false);
  /* the child stays nested under its parent, in place */
  assert.equal(hub().groupsOf(rows).get('parent')[0].id, 'child');
  assert.equal(hub().groupsOf(rows).get(null).map(r => r.id).join(','), 'bill,parent,call');
});

test('B27: pure upcoming and pure overdue trees keep their accurate headings, no badge', () => {
  const rows = [
    row('o-parent', 'overdue'), row('o-child', 'overdue', { parent: 'o-parent' }),
    row('u-parent', 'later'), row('u-child', 'later', { parent: 'u-parent' })
  ];
  const plan = planOf(rows);
  assert.deepEqual(shape(plan), [
    ['overdue', 'Overdue', 2, 'o-parent'],
    ['later', 'Upcoming', 2, 'u-parent']
  ]);
  assert.equal(plan.badge.size, 0);
});

test('B27: today parent with overdue child, and dated child under a no-date root, are Scheduled', () => {
  assert.deepEqual(shape(planOf([
    row('c', 'overdue', { parent: 'p' }), row('p', 'today')
  ])), [['scheduled', 'Scheduled', 2, 'p']]);
  assert.deepEqual(shape(planOf([
    row('p', 'nodate'), row('c', 'later', { parent: 'p' })
  ])), [['scheduled', 'Scheduled', 2, 'p']]);
  /* an undated open subtask alone does not make a dated heading false */
  assert.deepEqual(shape(planOf([
    row('p', 'later'), row('c', 'nodate', { parent: 'p' })
  ])), [['later', 'Upcoming', 2, 'p']]);
});

test('B27: completed descendants never mix an open tree; open work under a completed root is not Completed', () => {
  const open = planOf([
    row('p', 'later'), row('c', 'overdue', { parent: 'p', done: true })
  ]);
  assert.deepEqual(shape(open), [['later', 'Upcoming', 2, 'p']]);
  assert.equal(open.badge.size, 0);
  const doneRoot = planOf([
    row('c', 'overdue', { parent: 'p' }), row('p', 'later', { done: true })
  ]);
  assert.deepEqual(shape(doneRoot), [['scheduled', 'Scheduled', 2, 'p']]);
  assert.equal(doneRoot.badge.get('p'), 1);
  assert.deepEqual(shape(planOf([
    row('p', 'later', { done: true }), row('c', 'today', { parent: 'p', done: true })
  ])), [['done', 'Completed', 2, 'p']]);
});

test('B27: overdue badge rolls up to non-overdue ancestors; the Overdue filter view is unchanged', () => {
  const rows = [
    row('c1', 'overdue', { parent: 'mid' }), row('c2', 'overdue', { parent: 'mid' }),
    row('mid', 'today', { parent: 'top' }), row('top', 'later')
  ];
  const plan = planOf(rows);
  assert.equal(plan.badge.get('mid'), 2);
  assert.equal(plan.badge.get('top'), 2);
  assert.equal(plan.badge.has('c1'), false);
  /* Overdue filter: the child alone, Overdue heading, no badge, no parent */
  const filtered = planOf([row('c1', 'overdue', { parent: 'mid' })]);
  assert.deepEqual(shape(filtered), [['overdue', 'Overdue', 1, 'c1']]);
  assert.equal(filtered.badge.size, 0);
});

test('B27: a nested task carries its parent name in its path', () => {
  const nodes = [
    node('parent', { title: 'Renew car license', cb: 1 }),
    node('child', { title: 'Book inspection appointment', parent: 'parent', cb: 1 })
  ];
  const out = hub().buildFrom(treeOf(nodes), [], {}, tabs);
  const child = out.find(x => x.id === 'child');
  assert.deepEqual(JSON.parse(JSON.stringify(child.path)), ['Renew car license']);
});
