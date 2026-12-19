/* B27 date-grouped Tasks display (Playwright): an overdue subtask of an
   upcoming parent sits in the Overdue section naming its parent, the parent
   stays in Upcoming with an overdue-subtask badge, and the Overdue filter
   still shows the child alone. Synthetic data only; never a real account.
   Run locally:
     python3 -m http.server 8901     # from the repository root
     node build/b27-date-grouped-tasks.playwright.mjs
   SHOTS=/tmp also saves screenshots. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const iso = offset => {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

try {
  for (const [name, width, height] of [['desktop', 1280, 800], ['mobile', 390, 820]]) {
    const ctx = await browser.newContext({
      viewport: { width, height }, serviceWorkers: 'block',
      isMobile: width <= 440, hasTouch: width <= 440
    });
    await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    await ctx.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      localStorage.setItem('ultima.od.account', JSON.stringify({ name: 'Synthetic', email: 'owner@example.test' }));
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base.href);
    await page.locator('#signin.on').waitFor();
    await page.evaluate(async dates => {
      const U = window.Ultima;
      await U.data.save('/tags/b27task.json', JSON.stringify({
        id: 'b27task', v: 1, name: 'Task', task: true, color: '#34a46c',
        fields: [{ id: 'due', name: 'Date', type: 'date' }]
      }));
      const seed = async (id, title, parent, due) => {
        await U.tree.patch(id, { title, cb: 1, parent });
        await U.tags.saveData({ id, tags: ['b27task'], values: { b27task: { due } } });
      };
      await seed('b27-parent', 'Renew car license', null, dates.parent);
      await seed('b27-child', 'Book inspection appointment', 'b27-parent', dates.child);
      await seed('b27-bill', 'Pay electricity bill', null, dates.bill);
      await seed('b27-call', 'Call bank about card', null, dates.call);
    }, { parent: iso(3), child: iso(-1), bill: iso(0), call: iso(5) });
    await page.goto(new URL('#/tasks', base).href);
    await page.locator('.tkitem[data-id="b27-child"]').waitFor();

    const view = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('.tklist > .tk-section, .tklist > .tkitem').forEach(node => {
        if (node.classList.contains('tk-section')) out.push('section:' + node.dataset.state + ':' + node.textContent.trim());
        else out.push('item:' + node.dataset.id);
      });
      const child = document.querySelector('.tkitem[data-id="b27-child"]');
      const parent = document.querySelector('.tkitem[data-id="b27-parent"]');
      return {
        order: out,
        childCtx: child.querySelector('.tkctx')?.textContent || '',
        childNested: !!child.closest('.tknest'),
        parentBadge: parent.querySelector('.tkbadge')?.textContent || '',
        overduePreset: [...document.querySelectorAll('.tkpreset')].map(b => b.textContent.trim())
      };
    });
    assert.deepEqual(view.order, [
      'section:overdue:Overdue1', 'item:b27-child',
      'section:today:Today1', 'item:b27-bill',
      'section:later:Upcoming2', 'item:b27-parent', 'item:b27-call'
    ], `${name}: each task under its own date section`);
    assert.equal(view.childNested, false, `${name}: overdue child is not nested under the upcoming parent`);
    assert.match(view.childCtx, /↳ in Renew car license · parent due /, `${name}: parent named on the child`);
    assert.equal(view.parentBadge, '1 subtask overdue ↑', `${name}: parent badge`);
    assert.ok(view.overduePreset.includes('Overdue 1'), `${name}: Overdue counter matches the section`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/b27-${name}.png` });

    /* The Overdue filter still shows the overdue child alone. */
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('.tkpreset, .tkmini')]
        .find(x => x.offsetParent && (x.textContent.includes('Overdue') || x.getAttribute('aria-label')?.startsWith('Overdue')));
      b.click();
    });
    await page.waitForFunction(() => !document.querySelector('.tkitem[data-id="b27-parent"]'));
    const filtered = await page.evaluate(() => ({
      items: [...document.querySelectorAll('.tklist > .tkitem')].map(n => n.dataset.id),
      ctx: document.querySelector('.tkctx')?.textContent || '',
      badge: document.querySelector('.tkbadge')?.textContent || ''
    }));
    assert.deepEqual(filtered, { items: ['b27-child'], ctx: '', badge: '' },
      `${name}: Overdue filter shows the child alone, unchanged`);
    assert.deepEqual(errors, [], `${name}: no page errors`);
    console.log(`B27 ${name}: date-grouped sections, parent context, badge, Overdue filter unchanged.`);
    await ctx.close();
  }
} finally { await browser.close(); }
