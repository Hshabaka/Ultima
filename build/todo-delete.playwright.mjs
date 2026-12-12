/* Synthetic fixtures only. All nonlocal network requests are blocked or mocked. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://localhost:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const viewport = process.env.TODO_DESKTOP ? { width: 1440, height: 900 } : { width: 412, height: 860 };
const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
let remote = new Map();
for (const [id, title] of [['a','Same title'], ['b','Same title'], ['c','Provider-only fixture'], ['d','Provider failure fixture'], ['e','Child-page fixture']]) {
  remote.set(id, { id, title, status: 'notStarted', lastModifiedDateTime: '2026-11-11T10:00:00Z' });
}
const calls = [];
await context.route('**/*', async r => {
  const u = new URL(r.request().url());
  if (u.origin === base.origin) return r.continue();
  if (u.origin !== 'https://graph.microsoft.com') return r.abort();
  const json = (data, status = 200) => r.fulfill({ status, json: data });
  if (u.pathname === '/v1.0/me/todo/lists') return json({ value: [{ id: 'fixture-list', wellknownListName: 'defaultList' }] });
  if (u.pathname === '/v1.0/me/todo/lists/fixture-list/tasks' && r.request().method() === 'GET') return json({ value: [...remote.values()] });
  const match = u.pathname.match(/\/fixture-list\/tasks\/([^/]+)$/);
  if (match && r.request().method() === 'DELETE') {
    const id = match[1]; calls.push(id);
    if (id === 'd') return json({ error: 'Synthetic failure' }, 500);
    if (!remote.delete(id)) return json({ error: 'Not found' }, 404);
    return r.fulfill({ status: 204 });
  }
  throw new Error('Unexpected Graph request');
});
await context.addInitScript(() => {
  localStorage.setItem('ultima.sync', '0');
  localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
  localStorage.setItem('ultima.od.account', JSON.stringify({ name: 'Fixture', email: 'owner@example.test' }));
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const shot = async name => {
  if (!process.env.TODO_SHOTS) return;
  await mkdir(process.env.TODO_SHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.TODO_SHOTS}/${name}.png` });
};
const button = name => page.locator('#sets').getByRole('button', { name, exact: true });
const heading = name => page.locator('#sets').getByRole('heading', { name, exact: true });
const go = async route => { await page.evaluate(x => Ultima.go(x), route); };
const tree = ids => page.evaluate(async ids => {
  const t = await Ultima.tree.load();
  return Object.fromEntries(ids.map(id => [id, t.get(id)]));
}, ids);
const expectNodes = async (live, removed) => {
  const snapshot = await tree([...live, ...removed]);
  for (const id of live) assert.equal(snapshot[id]?.deleted, false, id);
  for (const id of removed) assert.equal(snapshot[id]?.deleted, true, id);
};
const refresh = () => page.evaluate(() => Ultima.refresh());
const taskRow = title => page.locator('.tdrow').filter({ hasText: title });
const selectTask = title => taskRow(title).locator('.seldot').click();
const selectNoteLine = id => page.locator(`.oitem[data-id="${id}"] .seldot`).click();
const del = () => page.locator('#seldel').click();
try {
  await page.goto(base.href);
  await go('tasks');
  await taskRow('Provider-only fixture').waitFor();
  const f = await page.evaluate(async () => {
    const store = Ultima.data, T = Ultima.tree;
    const map = JSON.parse(await store.read('/todo-links.json'));
    const byTask = key => Object.keys(map).find(id => map[id].taskId === 'fixture-list/' + key);
    const a = byTask('a'), b = byTask('b'), c = byTask('c'), d = byTask('d'), e = byTask('e');
    const note1 = (await T.create({ title: 'Fixture note one' })).id;
    const note2 = (await T.create({ title: 'Fixture note two' })).id;
    await T.update(a, { parent: note1 });
    const child = (await T.create({ parent: e, title: 'Keep this child page' })).id;
    const oldA = (await T.create({ title: 'Historical title for A' })).id;
    const oldB = (await T.create({ title: 'Same title' })).id;
    const unknown = (await T.create({ title: 'Same title' })).id;
    for (const id of [oldA, oldB, unknown]) await T.patch(id, { deleted: true, dt: Date.now() });
    await store.change('/todo-links.json', txt => {
      const next = JSON.parse(txt);
      next[oldA] = { taskId: 'fixture-list/a', m: 0 };
      next[oldB] = { taskId: 'fixture-list/b', m: 0 };
      return JSON.stringify(next);
    });
    const ref = async (parent, target) => (await T.create({ parent, t: 'ref', ref: target })).id;
    return { a,b,c,d,e,note1,note2,child,oldA,oldB,unknown,
      refA: await ref(note2,a), alsoA: await ref(note1,a), staleA: await ref(note2,oldA),
      refB: await ref(note2,b), staleB: await ref(note1,oldB), unrelated: await ref(note2,unknown) };
  });
  await go('p/' + f.note1);
  await selectNoteLine(f.alsoA); await del(); await heading('Delete lines').waitFor(); await button('Delete').click();
  assert.deepEqual(calls, []); await expectNodes([f.a, f.refA, f.note1], [f.alsoA]);
  await selectNoteLine(f.a); await del(); await heading('Delete linked task').waitFor();
  await shot('01-note-delete-choices');
  await button('Cancel').click(); await expectNodes([f.a, f.refA], []);
  await del(); await button('Remove from page only').click();
  await page.locator(`.oitem[data-id="${f.a}"]`).waitFor({ state: 'detached' });
  assert.deepEqual(calls, []);
  await go('tasks'); await taskRow('Provider-only fixture').waitFor();
  await page.waitForFunction(async old => {
    const links = JSON.parse(await Ultima.data.read('/todo-links.json')), t = await Ultima.tree.load();
    return Object.keys(links).some(id => id !== old && links[id].taskId === 'fixture-list/a' && !t.get(id)?.deleted);
  }, f.a);
  await selectTask('Provider-only fixture'); await del();
  await heading('Delete from Microsoft To Do?').waitFor();
  assert.equal(await button('Remove from page only').count(), 0);
  await shot('02-tasks-microsoft-delete-confirmation');
  await button('Cancel').click(); assert.deepEqual(calls, []);
  await del(); await button('Delete everywhere').click();
  await taskRow('Provider-only fixture').waitFor({ state: 'detached' });
  assert.deepEqual(calls, ['c']); assert(!remote.has('c'));
  await shot('03-tasks-after-confirmed-delete');
  // Click by the verified stable node ID, never the duplicate title.
  let newA = await page.evaluate(async old => {
    const links = JSON.parse(await Ultima.data.read('/todo-links.json'));
    return Object.keys(links).find(id => id !== old && links[id].taskId === 'fixture-list/a' && links[id].m > 0);
  }, f.a);
  await page.locator(`.tdrow .seldot[data-id="${newA}"]`).click();
  await selectTask('Provider failure fixture'); await del(); await button('Delete everywhere').click();
  await heading('Not everything was deleted').waitFor(); await button('OK').click();
  assert.deepEqual(calls, ['c','a','d']);
  assert(!remote.has('a')); assert(remote.has('b') && remote.has('d'));
  await expectNodes([f.note1, f.note2, f.b, f.refB, f.staleB, f.unrelated, f.d], [newA, f.a, f.refA, f.staleA]);
  assert.equal(remote.get('b').title, 'Same title');
  // Closing the warning starts an async redraw; wait for the deleted ID to leave.
  await page.locator(`.tdrow .seldot[data-id="${newA}"]`).waitFor({ state: 'detached' });
  await page.locator(`.tdrow .seldot[data-id="${f.b}"]`).waitFor();
  assert.equal(await taskRow('Same title').count(), 1);
  console.log('Duplicate title result: Graph deleted A, kept B and B references; unverified legacy ref stayed.');
  await shot('04-duplicate-title-one-remains');
  await selectTask('Child-page fixture'); await del(); await button('Delete everywhere').click();
  await heading('Not everything was deleted').waitFor(); await button('OK').click();
  assert.deepEqual(calls, ['c','a','d']); assert(remote.has('e'));
  await expectNodes([f.e, f.child], []);
  await refresh();
  assert.deepEqual(errors, []);
  console.log('Passed: note reference-only/remove/cancel, direct Microsoft-only Tasks delete, exact stale refs, duplicate titles, partial Graph failure, containing and child pages preserved.');
} finally { await browser.close(); }
