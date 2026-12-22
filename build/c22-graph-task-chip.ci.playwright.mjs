/* C22: The outlined Graph Tasks chip stays inside the header and keeps a 44px target. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE);
assert.ok(base.hostname === '127.0.0.1' || base.href === 'https://hshabaka.github.io/Ultima/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  for (const [width, height, touch] of [[320, 800, true], [390, 844, true], [1280, 800, false]]) {
    const context = await browser.newContext({
      serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height },
      hasTouch: touch, isMobile: touch
    });
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      return url.origin === base.origin && url.pathname.startsWith(base.pathname) && request.method() === 'GET'
        ? route.continue() : route.abort();
    });
    await context.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0');
      localStorage.setItem('ultima.autobackup', 'off');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'fixture-token', exp: Date.now() + 3600000 }));
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href);
    await page.locator('#signin.on').waitFor();
    await page.evaluate(async () => {
      await Ultima.tree.createFromDraft('c22-chip-page', { title: 'Graph chip fixture' });
      await Ultima.tree.createFromDraft('c22-chip-task', { title: 'Graph chip task', cb: 1 });
    });
    await page.goto(new URL('#/graph', base).href);
    const chip = page.locator('#hbar .gtask');
    await page.waitForFunction(() => document.querySelector('.gtask')?.disabled === false);
    await chip.focus();
    const geometry = await page.evaluate(() => {
      const bar = document.querySelector('#hbar').getBoundingClientRect();
      const button = document.querySelector('#hbar .gtask');
      const rect = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      return {
        bar: { top: bar.top, bottom: bar.bottom, height: bar.height },
        chip: { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height },
        style: { height: style.height, minHeight: style.minHeight, paddingBlock: style.paddingBlock, boxSizing: style.boxSizing, outlineOffset: style.outlineOffset }
      };
    });
    assert.equal(geometry.chip.height, 44, `${width}px chip target should be 44px: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.chip.top >= geometry.bar.top && geometry.chip.bottom <= geometry.bar.bottom,
      `${width}px Tasks frame must stay inside the header: ${JSON.stringify(geometry)}`);
    assert.equal(geometry.style.boxSizing, 'border-box');
    assert.equal(geometry.style.paddingBlock, '0px');
    assert.equal(geometry.style.outlineOffset, '-2px');
    console.log(JSON.stringify({ width, touch, geometry }));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/graph-task-chip-${width}.png`, animations: 'disabled' });
    if (touch) await chip.tap(); else await chip.click();
    const menu = page.getByRole('menu', { name: 'Tasks in the graph' });
    await menu.waitFor();
    const menuBox = await menu.boundingBox();
    assert.ok(menuBox.y >= geometry.bar.bottom - 4, `${width}px Tasks menu should open below the header`);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, [], `${width}px page errors`);
    await context.close();
  }
} finally {
  await browser.close();
}
