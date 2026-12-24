/* Tag Details parity, with a disposable local workspace and no provider traffic. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const candidate = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const baseline = process.env.TAG_BASELINE && new URL(process.env.TAG_BASELINE);
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const tag = 'مشروع Sample project';
const fixed = new Date('2026-12-25T12:00:00Z');
async function checkLazy(base) {
  assert.equal(base.hostname, '127.0.0.1');
  const c = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const scripts = [], p = await c.newPage();
    await c.route('**/*', r => r.request().method() === 'GET' && new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    await c.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0'); localStorage.setItem('ultima.autobackup', 'off');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'fixture', account: { id: 'fixture', email: 'fixture@fixture.invalid' }, exp: Date.now() + 3600000 }));
    });
    p.on('request', r => { if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname); });
    await p.goto(base.href);
    await p.locator('#signin.on').waitFor();
    assert.ok(!scripts.includes('/js/tagpage.js'));
    const before = scripts.length;
    await p.goto(new URL('#/t/disposable-missing-tag', base).href);
    await p.getByText('This tag does not exist.', { exact: true }).waitFor();
    assert.deepEqual(scripts.slice(before), ['/js/tagpage.js']);
  } finally { await c.close(); }
}
async function exercise(base, name, width) {
  assert.equal(base.hostname, '127.0.0.1');
  const c = await browser.newContext({ viewport: { width, height: 850 }, timezoneId: 'UTC', reducedMotion: 'reduce' });
  try {
    await c.route('**/*', r => r.request().method() === 'GET' && new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    await c.addInitScript(() => {
      localStorage.setItem('ultima.theme', 'light');
      localStorage.setItem('ultima.sync', '0'); localStorage.setItem('ultima.autobackup', 'off');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'fixture', account: { id: 'fixture', email: 'fixture@fixture.invalid' }, exp: Date.now() + 3600000 }));
    });
    const p = await c.newPage(), errors = [], pixels = [];
    p.setDefaultTimeout(9000);
    p.on('pageerror', e => errors.push(e.message));
    await p.clock.setFixedTime(fixed);
    await p.goto(base.href);
    await p.locator('#signin.on').waitFor();
    await p.waitForFunction(async () => !!navigator.serviceWorker.controller);
    assert.equal(await p.evaluate(() => typeof Ultima.tagpage), 'undefined');
    await p.evaluate(async name => {
      const U = Ultima, id = 'sample-project', save = (path, value) => U.data.save(path, U.format.encode(value));
      const fields = [
        { id: 'status', name: 'Status', type: 'options', options: [{ id: 'active', label: 'جاهز Ready', color: '#008855' }, { id: 'spare', label: 'Later', color: '#884455' }] },
        { id: 'due', name: 'Due', type: 'date' }, { id: 'notes', name: 'Notes', type: 'text' }, { id: 'web', name: 'Web', type: 'url' }
      ];
      const views = [
        { id: 'list', name: 'List', type: 'list', groupBy: 'status', filters: [{ field: 'old-field', op: 'eq', value: 'ignored' }] },
        { id: 'calendar', name: 'Calendar', type: 'calendar', range: 'agenda' },
        { id: 'cards', name: 'Cards', type: 'cards' }, { id: 'tiles', name: 'Tiles', type: 'tiles' }
      ];
      await save(`/tags/${id}.json`, { id, name, color: '#008855', fields, views, futureField: 'preserve me' });
      for (const [suffix, title, vals] of [
        ['z', 'Zebra', { status: 'active', due: '2026-12-23T13:45', 'due~p': 'day' }],
        ['a', 'alpha', { status: 'active', due: '2026-12-20', 'due~r': 'at', notes: 'Sample note', web: 'https://example.invalid/project' }],
        ['b', 'Beta', {}], ['d', 'Missing page', {}], ['n', 'Not tagged', {}]
      ]) {
        const nid = 'fixture-' + suffix;
        if (suffix !== 'd') await U.tree.createFromDraft(nid, { title });
        if (suffix !== 'n') await save(`${U.tags.TDIR}${nid}.json`, { id: nid, tags: [id], values: { [id]: vals } });
      }
      await save('/tags/no-calendar-date.json', { id: 'no-calendar-date', name: 'No date demo', fields: [], views: [{ id: 'calendar', name: 'Calendar', type: 'calendar' }] });
    }, tag);
    const records = () => p.evaluate(async () => {
      const U = Ultima;
      const rows = (await U.data.list('/tags/')).concat(await U.data.list(U.tags.TDIR));
      return rows.map(r => [r.path, r.content]).sort(([a], [b]) => a.localeCompare(b));
    });
    const original = await records();
    const open = id => p.goto(new URL('#/t/' + id, base).href);
    const button = (label, scope = p) => scope.getByRole('button', { name: label, exact: true });
    const tab = label => button(label, p.locator('.vtabs'));
    const shot = async state => {
      if (!baseline && !process.env.SHOTS) return;
      pixels.push(await p.locator('.tsplit').screenshot({ animations: 'disabled', caret: 'hide',
        path: process.env.SHOTS && `${process.env.SHOTS}/tag-${name}-${width}-${state}.png` }));
    };
    await open('sample-project'); await p.locator('.tname').filter({ hasText: tag }).waitFor();
    assert.equal(await p.evaluate(() => typeof Ultima.tagpage.render), 'function');
    assert.deepEqual(await p.locator('.gname').allTextContents(), ['جاهز Ready', 'Later', 'No status']);
    assert.deepEqual(await p.locator('.gcount').allTextContents(), ['(2)', '(0)', '(1)']);
    assert.deepEqual(await p.locator('.ititle').allTextContents(), ['alpha', 'Zebra', 'Beta']);
    assert.equal(await p.locator('.rdate.d-overdue').count(), 1);
    assert.match(await p.locator('.rdate.d-today').textContent(), /1:45 PM/);
    await button('Expand').first().click(); await p.getByText('Sample note', { exact: true }).waitFor();
    await shot('list');
    await p.locator('.ghead2').first().click(); await p.locator('.ititle').first().filter({ hasText: 'Beta' }).waitFor();
    await p.locator('.ghead2').first().click(); await p.getByText('Sample note', { exact: true }).waitFor();
    await tab('Cards').click(); await p.locator('.card2').first().waitFor();
    assert.deepEqual(await p.locator('.ctitle').allTextContents(), ['alpha', 'Beta', 'Zebra']);
    assert.equal(await p.getByRole('link', { name: 'https://example.invalid/project', exact: true }).getAttribute('href'), 'https://example.invalid/project');
    await shot('cards');
    await tab('Tiles').click(); await p.locator('.tile').first().waitFor();
    assert.deepEqual(await p.locator('.ctitle').allTextContents(), ['alpha', 'Beta', 'Zebra']);
    assert.match(await p.locator('.tile .d-today').textContent(), /1:45 PM/);
    await shot('tiles');
    await tab('Calendar').click(); await p.locator('.agsep').waitFor();
    assert.deepEqual(await p.locator('.calchip').allTextContents(), ['Zebra', 'alpha']);
    assert.equal(await p.locator('.agday.today .calchip.d-today').textContent(), 'Zebra');
    await shot('agenda');
    assert.deepEqual(await records(), original, 'reading and changing between views must not edit stored records');
    await button('Week').click(); await p.locator('.calgrid.weekgrid').waitFor();
    assert.equal(await p.locator('.calcell').count(), 7);
    await shot('week');
    await button('Next').click(); await p.locator('.calcell.today').waitFor({ state: 'detached' });
    await button('Previous').click(); await p.locator('.calcell.today').waitFor();
    await button('Month').click(); await p.locator('.calgrid:not(.weekgrid)').waitFor();
    assert.equal(await p.locator('.calcell').count(), 35);
    assert.equal(await p.locator('.calcell.off').count(), 4);
    await shot('month');
    await open('no-calendar-date'); await p.getByText('Add a Date field to see items here.', { exact: true }).waitFor();
    await open('sample-project'); await p.getByText('Sample note', { exact: true }).waitFor({ state: 'detached' });
    await p.locator('.gname').first().waitFor();
    await button('Filter and group').click(); await p.locator('.tright .growb').first().waitFor();
    await shot('filters');
    await button('+ Add filter').click();
    await p.getByRole('combobox', { name: 'Filter field' }).selectOption('status');
    await p.getByRole('combobox', { name: 'Filter value' }).selectOption('active');
    await p.locator('.flval bdi').getByText('جاهز Ready', { exact: true }).waitFor();
    assert.deepEqual(await p.locator('.ititle').allTextContents(), ['alpha', 'Zebra']);
    await button('Remove filter').click(); await p.locator('.ititle').filter({ hasText: /^Beta$/ }).waitFor();
    await button('Tag settings', p.locator('.tright')).click(); const nameInput = p.getByRole('textbox', { name: 'Tag name', exact: true });
    await nameInput.waitFor(); await shot('settings');
    await nameInput.fill('Renamed fixture'); await nameInput.press('Enter');
    await p.locator('.tname').filter({ hasText: /^Renamed fixture$/ }).waitFor();
    const final = await records();
    const oldTag = original.find(([path]) => path === '/tags/sample-project.json');
    const newTag = final.find(([path]) => path === oldTag[0]);
    assert.deepEqual(final.filter(([path]) => path !== oldTag[0]), original.filter(([path]) => path !== oldTag[0]));
    assert.equal(JSON.parse(newTag[1]).futureField, 'preserve me');
    assert.equal(JSON.parse(newTag[1]).views.find(v => v.id === 'calendar').range, 'month');
    assert.deepEqual(JSON.parse(newTag[1]).views.find(v => v.id === 'list').filters, JSON.parse(oldTag[1]).views[0].filters);
    await c.setOffline(true);
    for (const path of ['', 'index.html']) {
      const offline = await c.newPage(); await offline.clock.setFixedTime(fixed);
      await offline.goto(new URL(path + '#/t/sample-project', base).href);
      await offline.locator('.tname').filter({ hasText: /^Renamed fixture$/ }).waitFor();
      assert.equal(await offline.evaluate(() => navigator.onLine), false);
      assert.deepEqual(await offline.locator('.ititle').allTextContents(), ['alpha', 'Zebra', 'Beta']);
      await offline.close();
    }
    assert.deepEqual(errors, []);
    return pixels;
  } finally { await c.close(); }
}
try {
  await checkLazy(candidate);
  if (baseline) await checkLazy(baseline);
  for (const width of baseline ? [390, 1280] : [390]) {
    const actual = await exercise(candidate, 'candidate', width);
    if (baseline) assert.deepEqual(actual, await exercise(baseline, 'baseline', width), `${width}px screenshots changed`);
    console.log(`Tag Details ${width}px: list, cards, tiles, calendar, filters, settings, data preservation, lazy request count, and offline shell paths verified${baseline ? '; eight screenshots match baseline exactly' : ''}.`);
  }
} finally { await browser.close(); }
