/* Launch a static server at the repo root. Real Chromium touch input, local data only. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base = new URL(process.env.BASE || 'http://localhost:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--ignore-certificate-errors'] });
const captures = process.env.MOBILE_SHOTS;
const shots = async (page, name) => { if (captures) await page.screenshot({ path: `${captures}/Ultima-${name}.png` }); };
async function boot(width, zoom = 100, touch = true, height = 820) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.addInitScript(zoom => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.zoom', String(zoom));
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
  }, zoom);
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base.href);
  await page.locator('#signin.on').waitFor();
  await page.locator('.abin').waitFor();
  return { ctx, page, errors };
}
const center = async node => { const r = await node.boundingBox(); assert(r); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
const dial = p => p.locator('.hts-dial');
const tool = (p, label) => p.locator('.hts-tool').filter({ hasText: label });
async function touchp(ctx, p) {
  const cdp = await ctx.newCDPSession(p);
  const dispatch = (type, pt) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pt ? [pt] : [] });
  return {
    start: async () => {
      const home = await center(p.locator('#homebtn'));
      await dispatch('touchStart', home);
      await dial(p).waitFor();
      return home;
    },
    move: node => center(node).then(pt => dispatch('touchMove', pt)),
    release: () => dispatch('touchEnd'),
    cancel: () => dispatch('touchCancel'),
  };
}
async function mobile(width, zoom, height) {
  const { ctx, page:p, errors } = await boot(width, zoom, true, height);
  const home = p.locator('#homebtn'), input = p.locator('.abin');
  const tap = await touchp(ctx, p);
  await p.evaluate(() => Ultima.data.save('/home-tabs.json', JSON.stringify({ v: 1, tabs:[
    { id: 'nd', name: 'Not defined', icon: 'hash', order: 0 },
    { id: 'work', name: 'Work', icon: 'briefcase', tint: 'blue', order: 1 },
  ] })));
  assert.equal(await p.locator('#bbar .rbtn:visible').count(), 1);
  assert.equal(await p.locator('.home-head, .home-pane, .htabs, .abtarget').and(p.locator(':visible')).count(), 0);
  assert(await p.locator('#hbar .ultima-brand').isVisible());
  assert(await p.getByRole('button', { name: 'Alerts' }).isVisible());
  assert.equal(await p.locator('#pathbox').isVisible(), false);
  assert.equal(await p.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--bg').trim()), '#f3f4f0');
  await p.locator('#signin').tap();
  await p.getByRole('button', { name: 'Settings', exact: true }).waitFor();
  await p.keyboard.press('Escape');
  if (width === 390 && zoom === 100) await shots(p, 'Home-idle');
  const start = await tap.start();
  const over = await center(p.locator('.hts-origin'));
  assert(Math.abs(start.x - width / 2) < 1, 'Home is at the physical center of the screen');
  assert.deepEqual(over, start, 'Home does not move from idle to held');
  const choices = await Promise.all(['Tags', 'Graph', 'Search'].map(name => center(tool(p, name))));
  assert(choices[0].x < choices[1].x && choices[1].x < choices[2].x, 'physical left/center/right order');
  assert(Math.abs(choices[1].x - start.x) < 1, 'Graph is under Home');
  for (const target of choices) assert(target.y > start.y && target.y + 28 <= height);
  assert(await p.locator('.hts-choice').first().isVisible());
  if (width === 390 && zoom === 100) await shots(p, 'Home-held');
  await tap.release();
  await dial(p).waitFor({ state: 'hidden' });
  assert.equal(new URL(p.url()).hash, '', 'releasing at Home cancels');
  await tap.start(); await tap.cancel(); await dial(p).waitFor({ state: 'hidden' });
  await tap.start(); await tap.move(p.locator('.hts-choice').first()); await tap.release();
  await p.waitForURL('**/#/h/nd');
  await p.locator('.outline').waitFor({ state: 'attached' });
  await home.tap(); await p.waitForURL(u => !u.hash);
  for (const name of ['Graph', 'Search', 'Tags']) {
    await tap.start(); await tap.move(tool(p, name));
    await p.waitForSelector('.hts-tool.hot');
    assert.equal(await tool(p, name).evaluate(node => node.classList.contains('hot')), true);
    await tap.release(); await p.waitForURL('**/#/' + name.toLowerCase());
    try { await dial(p).waitFor({ state: 'hidden' }); }
    catch (error) { console.error('Dial hung opening', name, p.url(), errors, await p.locator('#view').evaluate(el => el.textContent.slice(0, 180))); throw error; }
  }
  await home.tap(); await p.waitForURL(u => !u.hash);
  await input.fill('Synthetic line from compact Home'); await input.press('Enter');
  await p.waitForFunction(async () => Object.values((await Ultima.tree.load()).nodes).some(n => n.title === 'Synthetic line from compact Home'));
  await input.fill('Synthetic heading');
  await p.getByRole('button', { name: 'Blocks', exact: true }).tap();
  await p.waitForURL('**/#/h/nd');
  await p.getByRole('option', { name: 'Heading', exact: true }).tap();
  await p.waitForFunction(async () => Object.values((await Ultima.tree.load()).nodes).some(n => n.title === 'Synthetic heading' && n.t === 'h'));
  if (width === 390 && zoom === 100) {
    await p.evaluate(async () => {
      await Ultima.tree.patch('project-demo', { title:'Project notes' });
      await Ultima.tree.patch('agenda-demo', { title:'Agenda', parent:'project-demo' });
      await Ultima.tree.patch('meeting-demo', { title:'Notes from the meeting', parent:'project-demo' });
      await Ultima.tree.patch('next-demo', { title:'Next steps', parent:'project-demo' });
    });
    await p.goto(new URL('#/p/project-demo', base).href);
    await p.locator('.ptitle').waitFor();
    for (const [theme, bg, paper] of [['dark', '#151719', '#1d2023'], ['oled', '#000', '#060707']]) {
      await p.locator('#signin').tap();
      await p.getByRole('button', { name:'Theme', exact:true }).tap();
      await p.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('meta[name=theme-color]').getAttribute('content'), bg);
      assert.equal(await p.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--paper').trim()), paper);
      await shots(p, theme);
    }
    await p.reload();
    assert.equal(await p.locator('html').getAttribute('data-theme'), 'oled');
  }
  assert.deepEqual(errors, []);
  console.log('PASS phone', width, zoom, height);
  await ctx.close();
}
try {
  await mobile(390, 100, 820);
  await mobile(320, 150, 640);
  await mobile(390, 50, 720);
  const { ctx, page:p, errors } = await boot(1280, 100, false);
  assert.equal(await p.locator('#bbar .rbtn:visible').count(), 4);
  assert(await p.locator('.home-pane').isVisible());
  await p.locator('#homebtn').hover();
  await dial(p).waitFor();
  assert.equal(await p.locator('.hts-tools').count(), 0);
  await p.locator('.hts-choice').first().click();
  await p.waitForURL('**/#/h/nd');
  assert.deepEqual(errors, []);
  console.log('PASS desktop original dock and mouse tab switching');
  await ctx.close();
} finally { await browser.close(); }
