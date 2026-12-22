/* C22: The Graph Tasks filter stays plain text with a 44px target in every state. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE);
assert.ok(base.hostname === '127.0.0.1' || base.href === 'https://hshabaka.github.io/Ultima/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  for (const [width, height, touch, theme] of [
    [320, 800, true, 'light'], [390, 844, true, 'light'], [1280, 800, false, 'light'],
    [320, 800, true, 'night'], [390, 844, true, 'night'], [1280, 800, false, 'night'],
  ]) {
    const context = await browser.newContext({
      serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height },
      hasTouch: touch, isMobile: touch
    });
    const shotBase = `graph-task-chip-${width}${theme === 'night' ? '-night' : ''}`;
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
        style: { height: style.height, minHeight: style.minHeight, paddingBlock: style.paddingBlock, boxSizing: style.boxSizing, outlineStyle: style.outlineStyle }
      };
    });
    assert.equal(geometry.chip.height, 44, `${width}px chip target should be 44px: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.chip.top >= geometry.bar.top && geometry.chip.bottom <= geometry.bar.bottom,
      `${width}px Tasks frame must stay inside the header: ${JSON.stringify(geometry)}`);
    assert.equal(geometry.style.boxSizing, 'border-box');
    assert.equal(geometry.style.paddingBlock, '0px');
    assert.equal(geometry.style.outlineStyle, 'none');
    console.log(JSON.stringify({ width, touch, theme, geometry }));
    if (process.env.SHOTS && theme === 'night' && width === 320) await page.screenshot({ path: `${process.env.SHOTS}/${shotBase}-focus.png`, animations: 'disabled' });
    const noFrame = async state => {
      const style = await chip.evaluate(button => {
        const s = getComputedStyle(button);
        return { borderColor: s.borderTopColor, borderStyle: s.borderTopStyle, borderWidth: s.borderTopWidth, backgroundColor: s.backgroundColor,
          boxShadow: s.boxShadow, outlineStyle: s.outlineStyle };
      });
      const geometry = await chip.evaluate(button => {
        const bar = document.querySelector('#hbar').getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return { bar: { top: bar.top, bottom: bar.bottom }, chip: { top: rect.top, bottom: rect.bottom, height: rect.height } };
      });
      const detail = `${width}px ${state}: ${JSON.stringify({ style, geometry })}`;
      assert.equal(style.borderColor, 'rgba(0, 0, 0, 0)', `${detail}: chip border must be invisible`);
      assert.equal(style.borderStyle, 'none', `${detail}: chip border must be removed`);
      assert.equal(style.borderWidth, '0px', `${detail}: chip must not reserve a frame border`);
      assert.equal(style.backgroundColor, 'rgba(0, 0, 0, 0)', `${detail}: chip background must stay transparent`);
      assert.equal(style.boxShadow, 'none', `${detail}: chip must not draw a shadow frame`);
      assert.equal(style.outlineStyle, 'none', `${detail}: chip must not draw an outline frame`);
      assert.ok(geometry.chip.top >= geometry.bar.top && geometry.chip.bottom <= geometry.bar.bottom,
        `${detail}: chip must stay inside the top bar in every state`);
    };
    await noFrame('focus-visible');
    await chip.evaluate(button => button.blur());
    assert.equal(await chip.locator('.tkflab').textContent(), 'All');
    await noFrame('idle');
    if (process.env.SHOTS && theme === 'night' && width === 320) await page.screenshot({ path: `${process.env.SHOTS}/${shotBase}-idle.png`, animations: 'disabled' });
    await chip.hover();
    await noFrame('hover');
    if (process.env.SHOTS && theme === 'night' && width === 320) await page.screenshot({ path: `${process.env.SHOTS}/${shotBase}-hover.png`, animations: 'disabled' });
    if (touch) await chip.tap(); else await chip.click();
    const menu = page.getByRole('menu', { name: 'Tasks in the graph' });
    await menu.waitFor();
    const menuBox = await menu.boundingBox();
    assert.ok(menuBox.y >= geometry.bar.bottom - 4, `${width}px Tasks menu should open below the header`);
    await noFrame('open');
    if (process.env.SHOTS && theme === 'night' && width === 320) await page.screenshot({ path: `${process.env.SHOTS}/${shotBase}-open.png`, animations: 'disabled' });

    const choices = [
      ['Hide tasks', 'none', 'Tasks in the graph: hidden', 'Hide', true],
      ['Remaining only', 'open', 'Tasks in the graph: remaining only', 'Pending', true],
      ['All tasks', 'all', 'Tasks in the graph: all', 'All', false],
    ];
    let selectedLabel = 'All tasks';
    for (const [label, mode, title, chipLabel, active] of choices) {
      const selected = menu.locator('[aria-checked="true"]');
      assert.equal(await selected.count(), 1, `${width}px ${mode}: exactly one task filter should be selected`);
      assert.equal((await selected.textContent()).trim(), selectedLabel,
        `${width}px ${mode}: current selected menu option should match the saved mode`);
      assert.equal(await menu.getByRole('menuitemradio', { name: label }).getAttribute('aria-checked'), 'false',
        `${width}px ${mode}: the next choice should not be selected before clicking it`);
      if (touch) await menu.getByRole('menuitemradio', { name: label }).tap();
      else await menu.getByRole('menuitemradio', { name: label }).click();
      await page.waitForFunction(({ mode: expectedMode, title: expectedTitle }) => {
        const button = document.querySelector('#hbar .gtask');
        const menuNode = document.querySelector('.gtmenu');
        return button && button.title === expectedTitle && button.getAttribute('aria-expanded') === 'false'
          && menuNode && menuNode.hidden && localStorage.getItem('ultima.graph.tasks') === expectedMode;
      }, { mode, title });
      const currentChip = page.locator('#hbar .gtask');
      assert.equal(await currentChip.locator('.tkflab').textContent(), chipLabel,
        `${width}px ${mode}: chip label should match the selected menu option`);
      assert.equal(await currentChip.evaluate(button => button.classList.contains('on')), active,
        `${width}px ${mode}: active style must match the selected mode`);
      assert.equal(await page.locator('.gtmenu:not([hidden])').count(), 0,
        `${width}px ${mode}: choosing an option must close the menu`);
      await noFrame(`${mode} selected`);
      if (process.env.SHOTS && theme === 'night' && ((width === 320 && mode === 'open') || (width === 1280 && mode === 'open'))) {
        await page.screenshot({ path: `${process.env.SHOTS}/${shotBase}-pending.png`, animations: 'disabled' });
      }
      selectedLabel = label;
      if (mode !== 'all') {
        if (touch) await currentChip.tap(); else await currentChip.click();
        await menu.waitFor();
        await noFrame(`${mode} menu open`);
        const selectedRow = menu.locator('[aria-checked="true"]');
        assert.equal(await selectedRow.count(), 1, `${width}px ${mode}: selected row must be exclusive`);
        assert.equal((await selectedRow.textContent()).trim(), label);
      }
    }
    if (touch) await chip.tap(); else await chip.click();
    await menu.waitFor();
    await noFrame('All tasks menu open');
    assert.equal((await menu.locator('[aria-checked="true"]').textContent()).trim(), 'All tasks');
    if (touch) await menu.getByRole('menuitemradio', { name: 'All tasks' }).tap();
    else await menu.getByRole('menuitemradio', { name: 'All tasks' }).click();
    await page.waitForFunction(() => {
      const button = document.querySelector('#hbar .gtask');
      const menuNode = document.querySelector('.gtmenu');
      return button && button.textContent.trim() === 'All' && button.getAttribute('aria-expanded') === 'false'
        && menuNode && menuNode.hidden && localStorage.getItem('ultima.graph.tasks') === 'all';
    });
    await noFrame('All tasks reselected');
    assert.deepEqual(errors, [], `${width}px page errors`);
    await context.close();
  }
} finally {
  await browser.close();
}
