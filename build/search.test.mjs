import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function core() {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima }, document: { createDocumentFragment: () => ({}) } };
  runInNewContext(script('search'), ctx);
  return Ultima.searchCore;
}

test('Arabic normalization folds hamza, taa marbuta, diacritics, tatweel and digits', () => {
  const { norm } = core();
  assert.equal(norm('أحمد'), norm('احمد'));
  assert.equal(norm('إبراهيم'), norm('ابراهيم'));
  assert.equal(norm('مَدْرَسَة'), norm('مدرسه'));
  assert.equal(norm('مـــدرسة'), norm('مدرسه'));
  assert.equal(norm('على'), norm('علي'));
  assert.equal(norm('مؤمن'), norm('مومن'));
  assert.equal(norm('سائل'), norm('سايل'));
  assert.equal(norm('الساعة ١١'), norm('الساعه 11'));
  assert.equal(norm('Task'), 'task');
});

test('search run matches Arabic variants across title and extra text', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    { id: '1', title: 'أكلم محمود رأفت', extra: [], hay: norm('أكلم محمود رأفت'), hayX: '' },
    { id: '2', title: 'مدرسة الأولاد', extra: ['تطعيم'], hay: norm('مدرسة الأولاد'), hayX: norm('تطعيم') }
  ] };
  assert.equal(run(idx, 'اكلم محمود').length, 1);
  assert.equal(run(idx, 'مدرسه').length, 1);
  assert.equal(run(idx, 'تطعيم').length, 1);
  assert.equal(run(idx, 'غير موجود').length, 0);
});

test('fields normText and nextDay month-end clamp', () => {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima } };
  runInNewContext(script('fields'), ctx);
  assert.equal(Ultima.fields.normText('مَدْرَسَة ١١'), Ultima.fields.normText('مدرسه 11'));
  assert.equal(Ultima.fields.match({ type: 'text' }, { op: 'contains', value: 'اكلم' }, 'أكلم محمود'), true);
  const past = new Date(); past.setDate(past.getDate() - 400);
  const iso = past.toISOString().slice(0, 10);
  assert.ok(Ultima.fields.nextDay(iso, 'month') >= new Date().toISOString().slice(0, 10));
});

function item(norm, id, title, extra = {}) {
  return { id, title, extra: extra.extra || [], hay: norm(title),
    hayTags: norm((extra.tags || []).join(' ')),
    hayX: norm((extra.extra || []).concat(extra.tags || []).join(' ')),
    done: !!extra.done, tabId: extra.tabId || '', order: extra.order || 0 };
}

test('ranking: exact > prefix > substring > tag > extra, done sinks last', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    item(norm, 'extra', 'Groceries', { extra: ['dentist receipt'] }),
    item(norm, 'tag', 'Appointment', { tags: ['Dentist'] }),
    item(norm, 'sub', 'Call the dentist office'),
    item(norm, 'prefix', 'Dentist appointment'),
    item(norm, 'exact', 'Dentist'),
    item(norm, 'doneExact', 'Dentist', { done: true })
  ] };
  assert.equal(run(idx, 'dentist').map(r => r.it.id).join(','),
    'exact,prefix,sub,tag,extra,doneExact');
});

test('one-typo tolerance finds close matches below exact, short words stay exact', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    item(norm, 'mahmoud', 'Call Mahmoud Raafat'),
    item(norm, 'exact', 'Mahmod notes'),
    item(norm, 'car', 'Car check')
  ] };
  const res = run(idx, 'mahmod');
  assert.equal(res[0].it.id, 'exact');
  assert.ok(res.some(r => r.it.id === 'mahmoud'));
  assert.ok(run(idx, 'mhamoud').some(r => r.it.id === 'mahmoud')); /* swapped */
  assert.equal(run(idx, 'cra').length, 0); /* 3 letters: no typo flood */
});

test('filters: openOnly and tabId, #tag still works', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    item(norm, 'a', 'Dentist', { tabId: 'work', tags: ['Health'] }),
    item(norm, 'b', 'Dentist', { tabId: 'home', done: true, tags: ['Health'] })
  ] };
  assert.equal(run(idx, 'dentist', { openOnly: true }).map(r => r.it.id).join(','), 'a');
  assert.equal(run(idx, 'dentist', { tabId: 'home' }).map(r => r.it.id).join(','), 'b');
  assert.equal(run(idx, '#health').length, 2);
  assert.equal(run(idx, '#dentist').length, 0);
});

test('scope drop list is built from live Home tab names, rename included', () => {
  const { scopeOptions } = core();
  const before = scopeOptions([{ id: 'dump', name: 'Dump' }, { id: 'work', name: 'Work' }]);
  assert.equal(before.map(o => o.label).join(','), 'All,Tasks,Dump,Work');
  assert.equal(before.map(o => o.key).join(','), 'all,tasks,dump,work');
  /* Hossam renames Personal on Home: the next render reads the new name,
     keyed by the stable tab id, so filtering keeps working. */
  const after = scopeOptions([{ id: 'personal', name: 'عيلتي' }]);
  assert.equal(after[2].label, 'عيلتي');
  assert.equal(after[2].key, 'personal');
  assert.equal(scopeOptions([]).length, 2); /* All + Tasks always there */
});

test('scope filtering: Tasks page, one Home tab, hide completed', () => {
  const { run, norm } = core();
  const mk = (id, extra) => Object.assign(item(norm, id, 'Dentist ' + id, extra), { isTask: !!extra.isTask });
  const idx = { defs: [], tabs: [], items: [
    mk('taskInWork', { tabId: 'work', isTask: true }),
    mk('noteInWork', { tabId: 'work' }),
    mk('taskInDump', { tabId: 'dump', isTask: true }),
    mk('doneTask', { tabId: 'work', isTask: true, done: true })
  ] };
  const ids = opts => run(idx, 'dentist', opts).map(r => r.it.id).sort().join(',');
  assert.equal(ids({ scope: 'all' }), 'doneTask,noteInWork,taskInDump,taskInWork');
  assert.equal(ids({ scope: 'tasks' }), 'doneTask,taskInDump,taskInWork');
  assert.equal(ids({ scope: 'work' }), 'doneTask,noteInWork,taskInWork');
  assert.equal(ids({ scope: 'dump' }), 'taskInDump');
  assert.equal(ids({ scope: 'tasks', hideCompleted: true }), 'taskInDump,taskInWork');
  assert.equal(ids({ hideCompleted: true }), 'noteInWork,taskInDump,taskInWork');
});

test('group by tag: rank kept inside groups, untagged last, pseudo-results suppressed', () => {
  const { run, norm, groupResults } = core();
  const health = { id: 'h', name: 'Health', color: '#0a0' };
  const money = { id: 'm', name: 'Money', color: '#00a' };
  const mk = (id, title, tags) => Object.assign(
    item(norm, id, title, { tags: tags.map(t => t.name) }), { tags });
  const idx = { defs: [health], tabs: [{ id: 'work', name: 'Dentist' }], items: [
    mk('plain', 'Dentist note', []),
    mk('money1', 'Dentist bill', [money]),
    mk('healthExact', 'Dentist', [health]),
    mk('health2', 'Dentist appointment', [health])
  ] };
  const grouped = run(idx, 'dentist', { group: true });
  assert.ok(grouped.every(r => r.kind === 'item')); /* no tag/tab rows while grouping */
  const groups = groupResults(grouped);
  assert.equal(groups.map(g => g.label).join(','), '# Health,# Money,No tag');
  assert.equal(groups[0].rows.map(r => r.it.id).join(','), 'healthExact,health2');
  assert.equal(groups[2].rows.map(r => r.it.id).join(','), 'plain');
});
