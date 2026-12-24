/* Real Chromium touch input and app zoom, with offline synthetic fixtures. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
assert.equal(base.hostname, '127.0.0.1');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  for (const [width, depth] of [[320, 0], [390, 3]]) {
    const context = await browser.newContext({ viewport: { width, height: 820 }, hasTouch: true, isMobile: true,
      serviceWorkers: 'block', reducedMotion: 'reduce' });
    try {
      await context.route('**/*', route => route.request().method() === 'GET' &&
        new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
      await context.addInitScript(() => {
        localStorage.setItem('ultima.zoom', '150'); localStorage.setItem('ultima.theme', 'light');
        localStorage.setItem('ultima.sync', '0'); localStorage.setItem('ultima.autobackup', 'off');
        localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
      });
      const page = await context.newPage(); page.setDefaultTimeout(8000);
      await page.goto(base.href); await page.locator('#signin.on').waitFor();
      await page.evaluate(async depth => {
        const U = Ultima;
        let parent = 'root';
        await U.tree.createFromDraft(parent, { title: 'Attachment test' });
        for (let i = 1; i <= depth; i++) {
          const id = 'nested' + i;
          await U.tree.createFromDraft(id, { title: 'Nested ' + i, parent });
          parent = id;
        }
        const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 300;
        const g = canvas.getContext('2d'), tint = g.createLinearGradient(0, 0, 400, 300);
        tint.addColorStop(0, '#68cbb5'); tint.addColorStop(1, '#34647d');
        g.fillStyle = tint; g.fillRect(0, 0, 400, 300);
        await U.data.save('/media/photo.json', U.format.encode({ id: 'photo', name: 'Sample image.png',
          mime: 'image/png', data: canvas.toDataURL('image/png') }));
        await U.tree.createFromDraft('photo', { title: 'Sample image.png', parent, img: 'photo', t: 'img', plain: true });
        U.go('p/root');
      }, depth);
      const row = page.locator('[data-id="photo"].oitem > .oline'), image = row.locator('img');
      const dot = row.getByRole('button', { name: 'Select line', exact: true });
      const controls = row.locator('.attachment-controls');
      await image.waitFor();
      assert.equal(await page.evaluate(() => Number(getComputedStyle(document.documentElement).zoom)), 1.5);
      assert.equal(await controls.isVisible(), false);
      const unselected = (await image.boundingBox()).width;
      await dot.tap();
      const size = row.getByRole('button', { name: 'Image size: 100%. Change size', exact: true });
      await size.waitFor();
      const preview = await image.boundingBox(), buttons = await controls.boundingBox(), circle = await dot.boundingBox();
      assert.ok(preview && preview.width >= 16 && Math.abs(preview.width - unselected) < 1,
        `${width}px depth ${depth}: 100% preview collapsed on selection (${unselected}px -> ${preview?.width || 0}px)`);
      assert.ok(buttons.y >= preview.y + preview.height, 'controls should wrap below the entire preview');
      assert.ok(buttons.x + buttons.width <= circle.x, 'controls must leave the selection circle clear');
      if (process.env.ZOOM_SHOTS) await page.screenshot({ path: process.env.ZOOM_SHOTS + '/ultima-zoom-' + width + '.png' });
      await size.tap();
      await row.getByRole('link', { name: 'Sample image.png', exact: true }).waitFor();
      assert.equal(await image.count(), 0, 'only Text should remove the preview');
      await dot.tap(); await controls.waitFor({ state: 'hidden' });
      console.log(`${width}px / 150% / depth ${depth}: touch selection preserved the ${preview.width}px preview`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
