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

/* B27: date-grouped display. Rows are shaped like buildFrom output, already sorted. */
const row = (id, state, extra = {}) => ({ id, title: id, parent: null, state, done: false, tk: null, due: null, ...extra });
const sectionIds = plan => Object.fromEntries(Array.from(plan.sections, s => [s.key, Array.from(s.entries, r => r.id)]));
const kidIds = (plan, id) => Array.from(plan.children.get(id), r => r.id);

test('B27: overdue child of an upcoming parent moves to Overdue with parent context and badge', () => {
  const { displayPlan } = hub();
  const parent = row('parent', 'later', { title: 'Renew car license' });
  const child = row('child', 'overdue', { title: 'Book inspection appointment', parent: 'parent' });
  const bill = row('bill', 'today');
  const call = row('call', 'later');
  const plan = displayPlan([child, bill, parent, call]);
  assert.deepEqual(sectionIds(plan), { overdue: ['child'], today: ['bill'], later: ['parent', 'call'] });
  assert.equal(plan.sections[0].count, 1);   /* matches the Overdue counter */
  assert.equal(plan.context.get('child'), parent);   /* parent name stays visible on the child */
  assert.equal(plan.badge.get('parent'), 1);
  assert.equal(plan.children.get('parent'), undefined);   /* nothing nested under the parent now */
});

test('B27: same-bucket child stays nested, with no context line or badge noise', () => {
  const { displayPlan } = hub();
  const parent = row('parent', 'overdue');
  const child = row('child', 'overdue', { parent: 'parent' });
  const plan = displayPlan([parent, child]);
  assert.deepEqual(sectionIds(plan), { overdue: ['parent'] });
  assert.equal(plan.sections[0].count, 2);
  assert.deepEqual(kidIds(plan, 'parent'), ['child']);
  assert.equal(plan.context.size, 0);
  assert.equal(plan.badge.size, 0);
});

test('B27: badge counts open overdue subtasks only; completed child regroups to Completed', () => {
  const { displayPlan } = hub();
  const parent = row('parent', 'later');
  const a = row('a', 'overdue', { parent: 'parent' });
  const b = row('b', 'overdue', { parent: 'parent' });
  const doneChild = row('done-child', 'overdue', { parent: 'parent', done: true });
  const plan = displayPlan([a, b, parent, doneChild]);
  assert.deepEqual(sectionIds(plan), { overdue: ['a', 'b'], later: ['parent'], done: ['done-child'] });
  assert.equal(plan.badge.get('parent'), 2);   /* the completed subtask is not counted */
  assert.equal(plan.context.get('done-child'), parent);
});

test('B27: deeper nesting rolls the badge up, and an overdue subtree counts once at the top', () => {
  const { displayPlan } = hub();
  const gp = row('gp', 'later');
  const p = row('p', 'later', { parent: 'gp' });
  const c = row('c', 'overdue', { parent: 'p' });
  let plan = displayPlan([c, gp, p]);
  assert.deepEqual(sectionIds(plan), { overdue: ['c'], later: ['gp'] });
  assert.deepEqual(kidIds(plan, 'gp'), ['p']);
  assert.equal(plan.context.get('c'), p);   /* immediate parent named */
  assert.equal(plan.badge.get('p'), 1);
  assert.equal(plan.badge.get('gp'), 1);
  const pOver = row('p', 'overdue', { parent: 'gp' });
  const cOver = row('c', 'overdue', { parent: 'p' });
  plan = displayPlan([pOver, cOver, gp]);
  assert.deepEqual(sectionIds(plan), { overdue: ['p'], later: ['gp'] });
  assert.deepEqual(kidIds(plan, 'p'), ['c']);
  assert.equal(plan.badge.get('gp'), 1);   /* one detached overdue entry, not two */
  assert.equal(plan.badge.get('p'), undefined);
});

test('B27: no-date and dated tasks regroup by their own bucket in both directions', () => {
  const { displayPlan } = hub();
  const dated = row('dated', 'later');
  const nodateChild = row('nodate-child', 'nodate', { parent: 'dated' });
  const nodate = row('nodate', 'nodate');
  const laterChild = row('later-child', 'later', { parent: 'nodate' });
  const plan = displayPlan([dated, laterChild, nodate, nodateChild]);
  assert.deepEqual(sectionIds(plan), { later: ['dated', 'later-child'], nodate: ['nodate', 'nodate-child'] });
  assert.equal(plan.context.get('nodate-child'), dated);
  assert.equal(plan.context.get('later-child'), nodate);
  assert.equal(plan.badge.size, 0);
});

test('B27: filtered-out parent leaves the overdue child alone, as the Overdue filter does today', () => {
  const { displayPlan } = hub();
  const child = row('child', 'overdue', { parent: 'parent' });
  const plan = displayPlan([child]);
  assert.deepEqual(sectionIds(plan), { overdue: ['child'] });
  assert.equal(plan.context.size, 0);
  assert.equal(plan.badge.size, 0);
});

test('B27: manual hub order is kept within a section and among nested siblings', () => {
  const { displayPlan } = hub();
  const parent = row('parent', 'later', { tk: 1 });
  const child = row('child', 'overdue', { parent: 'parent', tk: 5 });
  const other = row('other', 'overdue', { tk: 2 });
  const kidB = row('kid-b', 'later', { parent: 'parent', tk: 9 });
  const kidA = row('kid-a', 'later', { parent: 'parent', tk: 3 });
  const plan = displayPlan([other, child, parent, kidA, kidB]);
  assert.deepEqual(sectionIds(plan).overdue, ['other', 'child']);   /* tk order, as roots had */
  assert.deepEqual(kidIds(plan, 'parent'), ['kid-a', 'kid-b']);
});
