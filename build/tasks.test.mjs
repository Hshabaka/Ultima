import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function hub() {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima } };
  runInNewContext(script('format'), ctx);
  runInNewContext(script('tree'), ctx);
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('task-state'), ctx);
  runInNewContext(script('page-label'), ctx);
  runInNewContext(script('tasks-model'), ctx);
  runInNewContext(script('tasks'), ctx);
  return { ...Ultima.tasksModel, ...Ultima.tasksHub };
}

const node = (id, extra = {}) => ({ id, parent: null, title: id, order: 0, deleted: false, cb: 0, tab: '', ...extra });
/* Use the same loaded Tree as the app, including the canonical visible/path methods. */
const treeOf = nodes => {
  const records = nodes.map(n => ({ path: '/nodes/' + n.id + '.json', content: JSON.stringify({ v: 1, ...n }) }));
  const Ultima = { store: { list: async () => records } };
  const ctx = { window: { Ultima } };
  runInNewContext(script('format'), ctx);
  runInNewContext(script('tree'), ctx);
  return Ultima.tree.load();
};
const tabs = [{ id: 'nd', name: 'Not defined' }, { id: 'work', name: 'Work' }];
const taskTag = { id: 'tg1', name: 'Task', color: '#34a46c', task: true, fields: [{ id: 'd1', name: 'Date', type: 'date' }] };
const plainTag = { id: 'tg2', name: 'Note', color: '#888888', task: false, fields: [{ id: 'd2', name: 'Date', type: 'date' }] };

test('Tasks hub gathers checkbox, capture-tab, task-tag and reminder lines from anywhere', async () => {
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
  const out = hub().buildFrom(await treeOf(nodes), [taskTag, plainTag], tdata, tabs);
  const ids = out.map(x => x.id);
  assert.deepEqual(new Set(ids), new Set(['cb-open', 'cb-done', 'capture', 'tagged', 'reminded']));
  const byId = Object.fromEntries(out.map(x => [x.id, x]));
  assert.equal(byId['cb-open'].tab, 'Work');
  assert.deepEqual(Array.from(byId["cb-open"].path), ['Work page']);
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

test('B27: mixed-date trees get the neutral section, pure groups keep their title', () => {
  const { groupsOf, sectionState } = hub();
  const row = (id, parent, state, done = false) => ({ id, parent, state, done, tk: null });
  const section = rows => sectionState(rows[0], groupsOf(rows));
  /* Upcoming parent over an overdue daughter (even a granddaughter): neutral. */
  assert.equal(section([row('p', null, 'later'), row('c', 'p', 'overdue')]), 'scheduled');
  assert.equal(section([row('p', null, 'later'), row('c', 'p', 'nodate'), row('g', 'c', 'overdue')]), 'scheduled');
  assert.equal(section([row('p', null, 'overdue'), row('c', 'p', 'later')]), 'scheduled');
  assert.equal(section([row('p', null, 'today'), row('c', 'p', 'later')]), 'scheduled');
  assert.equal(section([row('p', null, 'nodate'), row('c', 'p', 'overdue')]), 'scheduled');
  assert.equal(section([row('p', null, 'done', true), row('c', 'p', 'overdue')]), 'scheduled');
  /* Pure groups keep their existing titles. */
  assert.equal(section([row('p', null, 'later'), row('c', 'p', 'later')]), 'later');
  assert.equal(section([row('p', null, 'overdue'), row('c', 'p', 'overdue')]), 'overdue');
  assert.equal(section([row('p', null, 'today')]), 'today');
  assert.equal(section([row('p', null, 'nodate'), row('c', 'p', 'nodate')]), 'nodate');
  assert.equal(section([row('p', null, 'done', true), row('c', 'p', 'overdue', true)]), 'done');
  /* Dateless or done descendants alone do not make a group mixed. */
  assert.equal(section([row('p', null, 'later'), row('c', 'p', 'nodate')]), 'later');
  assert.equal(section([row('p', null, 'later'), row('c', 'p', 'overdue', true)]), 'later');
  /* Tree and order are untouched: grouping still nests by direct parent. */
  const rows = [row('p', null, 'later'), row('c', 'p', 'overdue'), row('r', null, 'later')];
  assert.equal(groupsOf(rows).get(null).map(x => x.id).join(','), 'p,r');
  assert.equal(groupsOf(rows).get('p')[0].id, 'c');
});

test('B27: an open overdue date is distinguished on its own row without a reminder', () => {
  const { dateShade } = hub();
  const ctx = { window: { Ultima: {} } };
  runInNewContext(script('fields'), ctx);
  const today = ctx.window.Ultima.fields.today();
  const it = (state, due, done = false) => ({ state, due, done });
  /* Ordinary overdue date, no reminder, no repeat: now distinguished. */
  assert.equal(dateShade(it('overdue', { day: '2000-01-01', rem: false, rep: '' })), 'overdue');
  assert.equal(dateShade(it('overdue', { day: '2000-01-01', rem: true, rep: '' })), 'overdue');
  /* Done overdue, upcoming ordinary, and dateless rows gain no new signal. */
  assert.equal(dateShade(it('overdue', { day: '2000-01-01', rem: false, rep: '' }, true)), '');
  assert.equal(dateShade(it('later', { day: '2999-01-01', rem: false, rep: '' })), '');
  assert.equal(dateShade(it('nodate', null)), '');
  /* Existing accents are preserved: today with a one-off reminder only. */
  assert.equal(dateShade(it('today', { day: today, rem: true, rep: '' })), 'today');
  assert.equal(dateShade(it('today', { day: today, rem: false, rep: '' })), '');
});

test('B27: Overdue filtering still selects by the task own state, unchanged', async () => {
  const past = '2000-01-01', future = '2999-01-01';
  const nodes = [
    node('parent', { cb: 1, order: 0 }),
    node('daughter', { parent: 'parent', cb: 1, order: 0 }),
    node('plain-later', { cb: 1, order: 1 })
  ];
  const tdata = {
    parent: { id: 'parent', tags: ['tg1'], values: { tg1: { d1: future } } },
    daughter: { id: 'daughter', tags: ['tg1'], values: { tg1: { d1: past } } },
    'plain-later': { id: 'plain-later', tags: ['tg1'], values: { tg1: { d1: future } } }
  };
  const out = hub().buildFrom(await treeOf(nodes), [taskTag], tdata, tabs);
  const byId = Object.fromEntries(out.map(x => [x.id, x]));
  assert.equal(byId.parent.state, 'later');
  assert.equal(byId.daughter.state, 'overdue');   /* ordinary date, no reminder */
  assert.equal(byId.daughter.due.rem, false);
  /* The Overdue preset/filter predicate (open + state overdue) picks only her. */
  assert.equal(out.filter(x => !x.done && x.state === 'overdue').map(x => x.id).join(','), 'daughter');
});

test('hub order sorts within a group, after done and due state', async () => {
  const nodes = [
    node('plain-early', { cb: 1, order: 0 }),
    node('moved-late', { cb: 1, order: 1, tk: 5 }),
    node('moved-early', { cb: 1, order: 2, tk: 3 }),
    node('done-moved', { cb: 2, order: 3, tk: 0 })
  ];
  const out = hub().buildFrom(await treeOf(nodes), [], {}, tabs);
  /* moved tasks keep hub order ahead of never-moved ones; completed still last */
  assert.equal(out.map(x => x.id).join(','), 'moved-early,moved-late,plain-early,done-moved');
});
