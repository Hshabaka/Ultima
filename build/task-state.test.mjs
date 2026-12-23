import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const U = { tree: { tasksSource: { id: 'tasks' } } };
for (const file of ['fields', 'task-state']) runInNewContext(readFileSync(new URL(`../js/${file}.js`, import.meta.url), 'utf8'), {window:{Ultima:U}});
const check = { type: 'checkbox', id: 'done' }, date = { type: 'date', id: 'day' };
const plain = { id: 'plain', fields: [check, date] }, taskTag = { ...plain, id: 'task', task: true };
const state = (node, tags, vals, due = false) => U.taskState.classify(node, tags, vals, due);
const rules = [
  ['an ordinary line', {}, [], {}, false,false,false],
  ['an open checked-style line', {cb:1}, [], {}, true,false,false],
  ['a checked line', {cb:2}, [], {}, true,true,false],
  ['a built-in capture root', {tab:'tasks'}, [], {}, true,false,true],
  ['a nested note with legacy child tab metadata', {tab:'tasks',parent:'x'}, [], {}, false,false,false],
  ['a task tag', {}, [taskTag], {}, true,false,false],
  ['a task with its tag checkbox checked', {}, [taskTag], {task:{done:true}}, true,true,false],
  ['non-task checkbox field keeps Search completion but does not create a task', {}, [plain], {plain:{done:true}}, false,true,false],
  ['a plain date', {}, [plain], {plain:{day:'2026-12-23'}}, false,false,false],
  ['a date-only reminder', {}, [plain], {plain:{day:'2026-12-23','day~r':'at'}}, true,false,false],
  ['repeat on a tagged date', {}, [plain], {plain:{day:'2026-12-23','day~p':'week'}}, true,false,false],
  ['a stale reminder with no date', {}, [plain], {plain:{'day~r':'at'}}, false,false,false],
  ['a malformed non-string date', {}, [plain], {plain:{day:42,'day~r':'at'}}, false,false,false],
  ['a capture with a reminder is not capture-only', {tab:'tasks'}, [plain], {plain:{day:'2026-12-23','day~r':'at'}}, true,false,false],
  ['an inline reminder still has its separate Alerts rule', {fl:[{...date,value:'2026-12-23T10:00',reminder:'at'}]}, [], {}, false,false,false]
];
for (const [what, node, tags, vals, task, done, capture] of rules) test(what, () => {
  for(const withDue of [false,true]) {
    const out=state(node,tags,vals,withDue);
    assert.deepEqual([out.isTask,out.done,out.captureOnly],[task,done,capture]);
  }
});

test('Tasks uses earliest reminder/repeat before a plain date, while Search skips due calculation', () => {
  const dates={id:'twodates',fields:[date,{...date,id:'later'}]};
  const vals={twodates:{day:'2025-01-01',later:'2026-12-25T11:30','later~r':'at'}};
  assert.equal(state({},[dates],vals,true).due.fieldId,'later');
  assert.equal(state({},[dates],vals,true).due.time,'11:30');
  assert.equal(state({},[dates],vals).due,null);
});
