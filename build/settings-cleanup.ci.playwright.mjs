/* Settings: verify the timer, Sync layout, clean View controls and Backup actions. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installLegacyGenerationStub } from './fixtures/item13-post-enrollment.mjs';
const base = new URL(process.env.BASE);
assert.ok(base.hostname === '127.0.0.1' || base.href === 'https://hshabaka.github.io/Ultima/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  for (const [width, saved] of [[320, null], [540, '90'], [1280, null]]) {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height: 900 },
      isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce' });
    await installLegacyGenerationStub(context);
    await context.route('**/*', route => {
      const request = route.request();
      return new URL(request.url()).origin === base.origin && request.method() === 'GET' ? route.continue() : route.abort();
    });
    await context.addInitScript(seconds => {
      localStorage.setItem('ultima.autobackup', 'off');
      /* A signed-in device carries a verified account on each provider. */
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'fixture', exp: Date.now() + 3600000, account: { id: 'fixture-od', email: 'od@fixture.invalid' } }));
      localStorage.setItem('ultima.dbx.token', JSON.stringify({ access: 'fixture', exp: Date.now() + 3600000, account: { id: 'fixture-dbx', email: 'dbx@fixture.invalid' } }));
      if (seconds) {
        localStorage.setItem('ultima.sync.s', seconds);
        localStorage.setItem('ultima.sync', '0');
      }
      /* Use the production interval and tick callback, but advance only that interval in this fixture. */
      const real = window.setInterval;
      window.setInterval = (tick, ms, ...args) => {
        if (ms === 60000 || ms === 90000 || ms === 300000) window.testSyncTimer = { tick, ms };
        return real(tick, ms, ...args);
      };
    }, saved);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href);
    await page.locator('#signin.on').click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.locator('#sets');
    const open = name => settings.getByRole('button', { name, exact: true }).click();
    await open('Sync');
    const sync = settings.locator('.spane[data-tab=sync]');
    const ctl = sync.getByRole('spinbutton', {name:'Sync interval'});
    const auto = sync.getByRole('checkbox');
    assert.equal(await ctl.inputValue(), saved ? '90' : '5');
    assert.equal(await sync.getByRole('combobox').inputValue(), saved ? '1' : '60');
    assert.equal(await auto.isChecked(), !saved);
    if (!saved) {
      await page.waitForFunction(() => window.testSyncTimer?.ms === 300000);
      await page.evaluate(async () => {
        const U = Ultima;
        // This timer/layout fixture isolates the existing settings after device enrollment.
        U.devices.ensure = async () => ({});
        U.devices.success = async () => {};
        for (const name of ['dbx', 'od']) {
          const api = U.session.get(name).api;
          api.list = async () => ({ entries: [], cursor: 'fixture-cursor', full: false });
          if (name === 'dbx') api.waitChanges = () => new Promise(() => {});
        }
        await U.sync.run();
        const run = U.runSync;
        window.timerRuns = 0;
        U.runSync = (...args) => { window.timerRuns++; return run(...args); };
        window.testSyncTimer.tick();
      });
      assert.equal(await page.evaluate(() => window.timerRuns), 1);
      await sync.locator('.sync-status').filter({hasText:/^Last synced at /}).waitFor();
      const geo = await sync.evaluate(pane => {
        const status = pane.querySelector('.sync-status').getBoundingClientRect();
        const controls = pane.querySelector('.ival').getBoundingClientRect();
        const manual = pane.querySelector('.sync-manual button').getBoundingClientRect();
        return { statusTop: status.top, statusRight: status.right, controlsBottom: controls.bottom,
          manualLeft: manual.left, manualRight: manual.right, controlsRight: controls.right };
      });
      assert.ok(geo.statusTop >= geo.controlsBottom && geo.manualLeft >= geo.statusRight, JSON.stringify(geo));
      assert.ok(Math.abs(geo.manualRight - geo.controlsRight) < 2, JSON.stringify(geo));
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/settings-sync-${width}.png` });
    } else {
      assert.equal(await page.evaluate(() => localStorage.getItem('ultima.sync.s')), '90');
      assert.ok(await ctl.isDisabled());
    }
    await open('View');
    const tabs = settings.locator('.home-tab-settings');
    const shortcuts = settings.locator('.shortcut-order');
    await shortcuts.getByText('Search', {exact:true}).waitFor();
    await shortcuts.getByText('Graph', {exact:true}).waitFor();
    assert.equal(await settings.locator('.stico, .icogrid, .icocols').count(), 0);
    assert.equal(await tabs.locator('.sttabrow > button').count(), 3);
    assert.equal(await shortcuts.locator('.sttabrow > button').count(), 8);
    if (process.env.SHOTS && width === 540) await page.screenshot({ path: `${process.env.SHOTS}/settings-view-540.png` });
    await open('Backup');
    const backup = settings.locator('.spane[data-tab=backup]');
    await backup.getByText('Raw files and readable Markdown.').waitFor();
    assert.equal(await backup.getByRole('button', { name: 'Export', exact: true }).count(), 3);
    assert.equal(await backup.getByRole('button', { name: 'Restore snapshot' }).count(), 1);
    await backup.getByRole('button', { name: /Choose file/ }).waitFor();
    if (process.env.SHOTS && width !== 1280) await page.screenshot({ path: `${process.env.SHOTS}/settings-backup-${width}.png` });
    assert.deepEqual(errors, []);
    await context.close();
  }
} finally {
  await browser.close();
}
