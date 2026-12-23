/* C24: Narrow and folded-cover Tasks filters use equal-width columns; wider touch tablets and fine-pointer desktop keep their existing placement. */
// Keep the merged fix covered by the required checks on the final PR head.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE);
assert.ok(base.hostname === '127.0.0.1' || base.href === 'https://hshabaka.github.io/Ultima/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  for (const [width, height, touch, theme] of [
    [320, 800, true, 'light'], [390, 844, true, 'light'], [412, 915, true, 'light'],
    [540, 1150, true, 'light'], [810, 1280, true, 'light'], [810, 1280, false, 'light'], [1280, 800, false, 'light'],
    [320, 800, true, 'night'], [390, 844, true, 'night'], [412, 915, true, 'night'],
    [540, 1150, true, 'night'], [810, 1280, true, 'night'], [810, 1280, false, 'night'], [1280, 800, false, 'night'],
  ]) {
    const context = await browser.newContext({
      serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height },
      hasTouch: touch, isMobile: touch
    });
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      return url.origin === base.origin && url.pathname.startsWith(base.pathname) && request.method() === 'GET'
        ? route.continue() : route.abort();
    });
    await context.addInitScript(themeName => {
      localStorage.setItem('ultima.theme', themeName);
      localStorage.setItem('ultima.sync', '0');
      localStorage.setItem('ultima.autobackup', 'off');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'fixture-token', exp: Date.now() + 3600000 }));
    }, theme);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(base.href);
      await page.locator('#signin.on').waitFor();
      await page.goto(new URL('#/tasks', base).href);
      const bar = page.locator('.tkbar');
      await bar.waitFor();
      await page.locator('.tkbar .tkfbtn').nth(2).waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
      });
      const geometry = await page.evaluate(() => {
        const bar = document.querySelector('.tkbar');
        const barRect = bar.getBoundingClientRect();
        const barStyle = getComputedStyle(bar);
        const buttons = [...bar.querySelectorAll('.tkfbtn')].map(button => {
          const rect = button.getBoundingClientRect();
          const label = button.querySelector('.tkflab');
          return {
            label: label?.textContent?.trim(), x: rect.x, right: rect.right, width: rect.width,
            textWidth: label?.clientWidth, textScrollWidth: label?.scrollWidth
          };
        });
        return { bar: { x: barRect.x, y: barRect.y, right: barRect.right, width: barRect.width }, headerBottom: document.querySelector('#hbar').getBoundingClientRect().bottom, inHeader: bar.parentElement === document.querySelector('#hbar'), display: barStyle.display, buttons };
      });
      assert.deepEqual(geometry.buttons.map(button => button.label), ['Open', 'Any date', 'Everywhere']);
      assert.equal(geometry.buttons.length, 3);
      if (width <= 520 || (touch && width < 600)) {
        assert.equal(geometry.display, 'grid', `${width}px should use the equal-column mobile layout`);
        if (width < 600) {
          assert.equal(geometry.inHeader, false, `${width}px cover-width filters should stay below the top bar`);
          assert.ok(geometry.bar.y >= geometry.headerBottom - 0.5, `${width}px touch filters should stay below the top bar: ${JSON.stringify(geometry)}`);
          assert.ok(geometry.bar.width >= width * 0.85, `${width}px touch filter row should span the mobile width: ${JSON.stringify(geometry)}`);
        } else {
          assert.equal(geometry.inHeader, true, `${width}px touch tablet filters should remain in the header slot`);
          assert.ok(geometry.bar.width >= width * 0.55, `${width}px touch filters should spread across the available header slot: ${JSON.stringify(geometry)}`);
        }
        const widths = geometry.buttons.map(button => button.width);
        assert.ok(Math.max(...widths) - Math.min(...widths) <= 0.5,
          `${width}px filter buttons should be equal width: ${JSON.stringify(geometry)}`);
        const gaps = [
          geometry.buttons[1].x - geometry.buttons[0].right,
          geometry.buttons[2].x - geometry.buttons[1].right
        ];
        assert.ok(gaps.every(gap => gap >= 3.5 && gap <= 4.5),
          `${width}px columns should have consistent gaps: ${JSON.stringify(geometry)}`);
        assert.ok(Math.abs(geometry.buttons[0].x - geometry.bar.x) <= 0.5,
          `${width}px first column should start at the filter row edge: ${JSON.stringify(geometry)}`);
        assert.ok(Math.abs(geometry.buttons[2].right - geometry.bar.right) <= 0.5,
          `${width}px last column should reach the filter row edge: ${JSON.stringify(geometry)}`);
        assert.ok(geometry.buttons.every(button => button.textScrollWidth <= button.textWidth),
          `${width}px labels should remain readable without clipping: ${JSON.stringify(geometry)}`);
      } else {
        assert.equal(geometry.display, 'flex', 'Desktop should retain the existing flex-row filter layout');
      }
      assert.deepEqual(errors, []);
      if (process.env.SHOTS && theme === 'light' && [320, 390, 412, 540, 810, 1280].includes(width)) {
        await page.screenshot({ path: `${process.env.SHOTS}/task-filters-${width}-${touch ? 'coarse' : 'fine'}.png`, animations: 'disabled' });
      }
      console.log(JSON.stringify({ width, touch, theme, geometry }));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
