/* Defensive attachment rendering parity. Only ordinary raster/text fixtures and a missing record. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
const base = new URL(process.env.BASE || 'http://127.0.0.1:9023/');
assert.equal(base.hostname, '127.0.0.1');
const engine = process.env.ENGINE || 'chromium';
const browser = await ({ chromium, firefox, webkit })[engine].launch(engine === 'chromium' ? { executablePath: '/usr/bin/google-chrome' } : {});
const png = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAaUlEQVR4nGN88e09Ay0BE01Np4cFLJhC1o3JZBt3tH4umggjchxQYjQua+gYB9RyPppRAxHJEJCemkGSQTNnz8AqPvTzwagFI8ACnPkAV7omFdAxiDBLWrIBXUtTRsw6mYYVDi3A0M8HAKt2HzMmP2nQAAAAAElFTkSuQmCC';
const text = Buffer.from('Ordinary fixture, no executable content.\n').toString('base64');
const imageName = 'صورة (Example 21).png', textName = 'مرفق (Example 22).txt';
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block', locale: 'ar-SA', viewport: { width: 390, height: 820 }, acceptDownloads: true });
  const handled = [];
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin === base.origin && r.request().method() === 'GET') return r.continue();
    handled.push([u.origin, r.request().method()]);
    return r.abort();
  });
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', account: { id: 'fixture', email: 'fixture@fixture.invalid' }, exp: Date.now() + 3600000 }));
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(9000);
  await page.goto(base.href); await page.locator('#signin.on').waitFor();
  if (process.env.MANIFEST) assert.equal(await page.evaluate(async () => (await (await fetch('files.json')).json()).v), process.env.MANIFEST);
  await page.evaluate(async ({ imageName, textName, png, text }) => {
    const U = Ultima;
    const examples = [
      ['ordinary-png', imageName, 'image/jpeg', 'data:image/png;base64,' + png],
      ['ordinary-text', textName, 'image/png', 'data:text/plain;charset=utf-8;base64,' + text],
      ['missing-record', 'Unavailable', null, null],
    ];
    for (const [id, name, mime, data] of examples) {
      if (data) await U.data.save('/media/' + id + '.json', JSON.stringify({ v: 1, id, name, mime, data }));
      await U.tree.createFromDraft('line-' + id, { title: name, t: 'img', img: id });
    }
    await U.tree.createFromDraft('fixture-item', { title: 'ملاحظة (Item 22)' });
    await U.data.save('/tags/fixture-files.json', JSON.stringify({ v: 1, id: 'fixture-files', name: 'مرفقات (Files)', fields: examples.map(([id]) => ({ id, name: id, type: 'file' })) }));
    await U.tags.tag('fixture-item', 'fixture-files');
    for (const [id] of examples) await U.tags.setValue('fixture-item', 'fixture-files', id, id);
  }, { imageName, textName, png, text });
  const to = path => page.goto(new URL(path, base).href);
  async function downloaded(link, expectedName, payload) {
    await link.waitFor();
    assert.equal(await link.evaluate(el => getComputedStyle(el).direction), 'rtl');
    assert.equal(await link.getAttribute('download'), expectedName);
    assert.equal(await link.getAttribute('href'), 'data:application/octet-stream;base64,' + payload);
    const [dl] = await Promise.all([page.waitForEvent('download'), link.click()]);
    // Chromium gives Playwright a generic name for baseline data-URL downloads;
    // the native download attribute above still retains the exact original name.
    if (engine !== 'chromium') assert.equal(dl.suggestedFilename(), expectedName);
    const stream = await dl.createReadStream(), parts = [];
    for await (const part of stream) parts.push(part);
    assert.deepEqual(Buffer.concat(parts), Buffer.from(payload, 'base64'));
  }
  await to('#/h/nd');
  const outline = page.locator('.oitem[data-id^="line-"]'); await outline.first().waitFor();
  const picture = outline.getByRole('img', { name: imageName, exact: true });
  await picture.waitFor();
  await page.waitForFunction(name => [...document.images].some(im => im.alt === name && im.complete && im.naturalWidth === 32), imageName);
  await downloaded(outline.getByRole('link', { name: textName, exact: true }), textName, text);
  await outline.getByText('File not found', { exact: true }).waitFor();
  assert.equal(await outline.locator('.imgline img').count(), 1);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-outline.png`, animations: 'disabled' });
  await to('#/p/fixture-item');
  await downloaded(page.getByRole('link', { name: imageName, exact: true }), imageName, png);
  await downloaded(page.getByRole('link', { name: textName, exact: true }), textName, text);
  await page.getByText('File not found', { exact: true }).waitFor();
  assert.equal(await page.locator('.pfile img').count(), 0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${engine}-item.png`, animations: 'disabled' });
  assert.deepEqual(handled, []);
  console.log(engine, 'ordinary image preview, byte-exact ordinary downloads, and neutral missing attachment in both editors');
} finally { await browser.close(); }
