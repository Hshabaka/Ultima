/* B27 option A (minimal): a mixed-date tree sits under the neutral "Scheduled"
   heading, pure groups keep their titles, and an open overdue task's own date
   is distinguished on its row even with an ordinary date (no reminder).
   No heading counters, breadcrumbs, wrapping change, or ancestor badges.
   Synthetic data only; no account is contacted. Not served.
   Run locally:
     python3 -m http.server 8901     # from the repository root
     node build/b27-neutral-heading.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = (process.env.BASE || 'http://127.0.0.1:8901').replace(/\/$/, '');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const iso = offset => {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

try {
  for (const width of [1280, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    await ctx.route('**/*', r => new URL(r.request().url()).origin === new URL(BASE).origin ? r.continue() : r.abort());
    await ctx.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      localStorage.setItem('ultima.od.account', JSON.stringify({ name: 'Synthetic', email: 'owner@example.test' }));
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(BASE + '/');
    await page.locator('#signin.on').waitFor();
    await page.evaluate(async days => {
      const U = window.Ultima;
      const save = (dir, id, v) => U.data.save(`/${dir}/${id}.json`, JSON.stringify({ ...v, v: 1, id }));
      await save('tags', 'b27dates', { name: 'B27 fixture', task: true, fields: [{ id: 'due', name: 'Due', type: 'date' }] });
      const node = async (id, title, parent, order, day) => {
        await save('nodes', id, { title, parent, order, cb: 1 });
        /* Ordinary date only: no reminder key, no repeat key. */
        await save('tagdata', id, { tags: ['b27dates'], values: { b27dates: { due: day } } });
      };
      await node('b27-parent', 'Mixed parent', null, 0, days.parent);
      await node('b27-daughter', 'Overdue daughter', 'b27-parent', 0, days.daughter);
      await node('b27-pure', 'Pure upcoming', null, 1, days.pure);
      await node('b27-pure-child', 'Pure upcoming child', 'b27-pure', 0, days.pureChild);
      await node('b27-late', 'Pure overdue', null, 2, days.late);
    }, { parent: iso(7), daughter: iso(-2), pure: iso(9), pureChild: iso(10), late: iso(-5) });
    await page.goto(BASE + '/#/tasks');
    await page.locator('.tkitem[data-id="b27-daughter"]').waitFor();

    const headings = await page.locator('.tk-section').allTextContents();
    assert.deepEqual(headings, ['Overdue', 'Scheduled', 'Upcoming'],
      `${width}: mixed tree is neutral, pure groups keep titles, no counters: ${headings}`);

    /* Tree and order unchanged: daughter still nested under her parent. */
    const nested = await page.evaluate(() => {
      const parent = document.querySelector('.tkitem[data-id="b27-parent"]');
      return !!parent.querySelector(':scope > .tknest > .tkitem[data-id="b27-daughter"]');
    });
    assert.equal(nested, true, `${width}: nesting unchanged`);

    /* The overdue daughter's own ordinary date carries the existing distinction;
       her parent's upcoming date and heading line carry no new signal. */
    const daughterDate = page.locator('.tkitem[data-id="b27-daughter"] > .oline .tkdate');
    assert.match(await daughterDate.getAttribute('class'), /\bd-overdue\b/, `${width}: overdue date distinguished`);
    const parentRow = page.locator('.tkitem[data-id="b27-parent"] > .oline');
    assert.doesNotMatch(await parentRow.locator('.tkdate').getAttribute('class'), /\bd-overdue\b/);
    assert.doesNotMatch(await parentRow.innerText(), /overdue inside/i, `${width}: no ancestor badge`);
    const daughterHeading = await page.locator('.tkitem[data-id="b27-daughter"] > .oline .tkheading').innerText();
    assert.doesNotMatch(daughterHeading, /Mixed parent/, `${width}: no added breadcrumb in heading line`);

    /* Folding the parent hides the daughter and adds no signal to the parent row. */
    await parentRow.locator('.arrowbtn').click();
    await page.locator('.tkitem[data-id="b27-daughter"]').waitFor({ state: 'detached' });
    assert.doesNotMatch(await page.locator('.tkitem[data-id="b27-parent"] > .oline').innerText(), /overdue/i,
      `${width}: folded parent shows no new signal`);
    assert.deepEqual(await page.locator('.tk-section').allTextContents(), ['Overdue', 'Scheduled', 'Upcoming']);
    await page.locator('.tkitem[data-id="b27-parent"] > .oline .arrowbtn').click();
    await page.locator('.tkitem[data-id="b27-daughter"]').waitFor();

    /* Overdue filter unchanged: only the two open overdue tasks, one heading. */
    await page.locator('.tkpreset:visible, .tkmini:visible', { hasText: 'Overdue' }).first().click();
    await page.locator('.tkitem[data-id="b27-parent"]').waitFor({ state: 'detached' });
    const shown = await page.locator('.tkitem').evaluateAll(els => els.map(e => e.dataset.id).sort());
    assert.deepEqual(shown, ['b27-daughter', 'b27-late'], `${width}: Overdue filter unchanged`);
    assert.deepEqual(await page.locator('.tk-section').allTextContents(), ['Overdue']);
    assert.deepEqual(errors, [], `${width}: no page errors`);
    console.log(`B27 neutral heading: pass at ${width}px`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
