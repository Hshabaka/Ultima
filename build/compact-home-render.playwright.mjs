/* C01: compare idle compact Home against a seeded full tab in real Chromium. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  for (const [width, touch] of [[1395, false], [390, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 823 }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
      await ctx.addInitScript(() => {
        localStorage.setItem('ultima.sync', '0');
        localStorage.setItem('ultima.autobackup', 'off');
        localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      });
      await page.goto(base.href);
      const go = page.locator('.addbar .abgo'), o = page.locator('.dock-composer-drafts .outline');
      if (await page.locator('#dock-add').isVisible()) await page.locator('#dock-add').click();
      await go.waitFor();
      await page.evaluate(async () => {
        await Ultima.data.save('/home-tabs.json', JSON.stringify({v:1,tabs:[{id:'nd',name:'Not defined',icon:'hash',order:0},{id:'work',name:'Work',icon:'list',order:1}]}));
        for (let i = 0; i < 41; i++) await Ultima.tree.createFromDraft('c01-default-' + i, { title: 'Default row ' + i, order: i });
        for (let i = 0; i < 9; i++) await Ultima.tree.createFromDraft('c01-work-' + i, { title: 'Work row ' + i, order: i, tab: 'work' });
      });
      await page.reload();
      if (await page.locator('#dock-add').isVisible()) await page.locator('#dock-add').click();
      await go.waitFor();
      const plain0 = await o.locator('.oitem').count();
      const hidden0 = await o.locator('.oitem:visible').count();
      assert.equal(hidden0, 0);
      console.log(`${width}px on Home: ${plain0} rows mounted, ${hidden0} visible`);
      if (process.env.C01_CONTROL) { assert.equal(plain0, 41); continue; }
      assert.equal(plain0, 0, 'compact view does not construct saved rows');
      const savedCache = await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        const v = (await (await fetch('files.json')).json()).v;
        for (let i = 0; i < 90; i++) {
          if (navigator.serviceWorker.controller && await caches.has('ult-release-pointer-v2')) {
            const ptr = await (await caches.open('ult-release-pointer-v2')).match(new URL('__current-release__', location.href));
            if (ptr && (await ptr.text()).startsWith('ult-release-v2-' + v + '-')) return true;
          }
          await new Promise(resolve => setTimeout(resolve, 150));
        }
        return false;
      });
      assert.ok(savedCache, 'the current build is cached before offline editing');
      await ctx.setOffline(true);
      await go.click();
      await page.getByRole('button', { name: 'Work', exact: true }).click();
      assert.equal(await go.locator('.abtarget').textContent(), 'Work');
      assert.equal(await o.locator('.oitem').count(), 0);
      const input = page.getByRole('textbox', { name: 'Add a line to the selected tab' });
      await input.fill('/');
      await page.getByRole('option', { name: 'Heading', exact: true }).waitFor();
      const selected = page.getByRole('listbox', { name: 'Blocks' }).getByRole('option', { selected: true });
      const initial = await selected.textContent();
      await input.press('ArrowDown');
      assert.notEqual(await selected.textContent(), initial, 'ArrowDown moves the selected slash menu shortcut');
      await page.getByRole('option', { name: 'Heading', exact: true }).click();
      const heading = o.getByRole('textbox', { name: 'Line', exact: true });
      assert.equal(await o.locator('.oitem').count(), 1, 'only the new block is mounted');
      await heading.fill('Offline C01 heading');
      assert.equal(await heading.evaluate(e => e === document.activeElement), true);
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/compact-edit-' + width + '.png' });
      if (!touch) {
        await heading.press('Enter');
        await o.locator('.oitem').waitFor({ state: 'detached' });
        assert.equal(await input.evaluate(e => e === document.activeElement), true, 'desktop save returns focus to composer');
      } else await heading.blur();
      assert.equal(await page.evaluate(() => Ultima.outline.flushAndCheck()), true);
      const saved = () => page.evaluate(async () => (await Ultima.tree.load()).children(null).filter(n => n.tab === 'work' && n.t === 'h' && n.title === 'Offline C01 heading').map(n => n.id));
      assert.equal((await saved()).length, 1);
      await page.goto(new URL('#/h/work', base).href);
      const all = page.locator('#view .outline > .oitem');
      await page.locator('.oitem[data-id="c01-work-8"]').waitFor();
      assert.equal(await all.count(), 10, 'full Work tab renders all nine seeded rows and the offline edit');
      if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/full-tab-' + width + '.png' });
      await page.reload({waitUntil:'domcontentloaded'});
      await page.locator('.oitem[data-id="c01-work-8"]').waitFor();
      assert.equal(await all.count(), 10);
      assert.equal((await saved()).length, 1);
      await page.goto(base.href);
      if (await page.locator('#dock-add').isVisible()) await page.locator('#dock-add').click();
      await go.waitFor();
      assert.equal(await o.locator('.oitem').count(), 0, 'fresh Home reload still does not build saved rows');
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}px: keyboard menu and active editor, offline save once to selected tab, cached full-tab reload, and compact Home stays empty`);
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); }
