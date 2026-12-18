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
  let last;
  async function slide(pt) {
    const from = last;
    for (let i = 1; i <= 6; i++) await dispatch('touchMove', { x:from.x + (pt.x - from.x)*i/6, y:from.y + (pt.y - from.y)*i/6 });
    last = pt;
  }
  return {
    start: async (offset = 0) => {
      const trigger = p.locator('#homebtn');
      // Wait through route swaps and layout before capturing coordinates for CDP.
      await p.waitForFunction(offset => {
        const trigger = document.getElementById('homebtn');
        const r = trigger.getBoundingClientRect();
        return trigger.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2 + offset));
      }, offset);
      const home = await center(trigger);
      home.y += offset;
      await dispatch('touchStart', home);
      last = home;
      await dial(p).waitFor();
      return home;
    },
    move: node => center(node).then(slide),
    slide,
    release: () => dispatch('touchEnd'),
    cancel: () => dispatch('touchCancel'),
  };
}
async function mobile(width, zoom, height) {
  const { ctx, page:p, errors } = await boot(width, zoom, true, height);
  const home = p.locator('#homebtn'), input = p.locator('.abin');
  const homeMounted = () => p.locator('#view > .home-overview .abin').waitFor();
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
  assert.equal(await p.locator('#hbar .ultima-brand').innerText(), 'TIMA');
  assert.equal(await p.locator('#hbar .ultima-brand').getAttribute('aria-label'), 'Ultima');
  const composer = await center(input);
  assert(Math.abs(composer.y - height / 2) < 2, 'Add a line is centered vertically');
  async function assertDock(expected) {
    const b = await home.boundingBox();
    assert(b && Math.abs(height - b.y - b.height - 17) < 2, 'Home uses the lower dock');
    const band = await p.evaluate(() => {
      const css = getComputedStyle(document.body, '::before');
      return css.display === 'none' ? 0 : parseFloat(css.height) * (Number(document.documentElement.style.zoom) || 1);
    });
    assert(b.y >= height - band - 1 && b.y + b.height <= height, 'Home fits inside the visible bottom bar');
    if (expected) assert(Math.abs(b.y - expected.y) < 1, 'Home holds the same dock position on every route');
    return b;
  }
  const resting = await assertDock();
  if (width === 390 && zoom === 100) await shots(p, 'Home-idle');
  const start = await tap.start();
  const origin = await center(p.locator('.hts-start-dot'));
  const panel = await center(p.locator('.hts-compact-panel'));
  assert(Math.hypot(panel.x - origin.x, panel.y - origin.y) < 1.2, 'visible dot sits in the center of the panel');
  const apex = await center(p.locator('.hts-home-choice'));
  assert(Math.abs(start.x - width / 2) < 1, 'Home is at the physical center of the screen');
  assert(Math.abs(apex.x - origin.x) < 1 && apex.y < origin.y && origin.y < start.y, 'Home at the apex; visible origin is separate');
  const choices = await Promise.all(['Tags', 'Graph', 'Search'].map(name => center(tool(p, name).locator('.hts-tool-icon'))));
  assert(choices[0].x < choices[1].x && choices[1].x < choices[2].x, 'physical left/center/right order');
  assert(Math.abs(choices[1].x - origin.x) < 1, 'Graph is under the visible origin');
  for (const target of choices) assert(target.y > origin.y && target.y + 28 <= height);
  const cards = dial(p).locator('.hts-choice');
  assert.deepEqual(await cards.allTextContents(), ['Not defined', 'Work', 'Tasks']);
  assert.equal(await dial(p).locator('line.hts-compact-guide').count(), 7);
  const tabCenters = await Promise.all((await cards.all()).map(center));
  assert(tabCenters[0].x < apex.x && apex.x < tabCenters[1].x && tabCenters[1].x < tabCenters[2].x);
  if (width === 390 && zoom === 100) await shots(p, 'Home-held');
  await tap.release();
  await dial(p).waitFor({ state: 'hidden' });
  assert.equal(new URL(p.url()).hash, '', 'releasing without moving cancels');
  await tap.start(); await tap.cancel(); await dial(p).waitFor({ state: 'hidden' });
  for (const [index, hash] of ['h/nd', 'h/work', 'tasks'].entries()) {
    await tap.start(); await tap.move(cards.nth(index)); await tap.release();
    await p.waitForURL('**/#/'+hash);
    await dial(p).waitFor({ state: 'hidden' });
    await assertDock(resting);
    await home.tap(); await p.waitForURL(u => !u.hash); await homeMounted();
  }
  for (const [name, dx] of [['Graph', 0], ['Search', 56], ['Tags', -56]]) {
    const touch = await tap.start();
    const endY = touch.y + 12;
    assert(endY <= height - 12, 'the entire stroke stays away from the bottom edge');
    await tap.slide({ x: touch.x + dx, y:endY });
    assert.equal(await tool(p, name).evaluate(node => node.classList.contains('hot')), true);
    await tap.release(); await p.waitForURL('**/#/' + name.toLowerCase());
    await dial(p).waitFor({ state: 'hidden' });
    await assertDock(resting);
  }
  await tap.start(); await tap.move(p.locator('.hts-home-choice')); await tap.release();
  await p.waitForURL(u => !u.hash);
  await home.tap(); await p.waitForURL(u => !u.hash); await homeMounted();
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
    await assertDock(resting);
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
    await home.tap(); await p.waitForURL(u => !u.hash); await homeMounted();
    await p.evaluate(() => Ultima.data.save('/home-tabs.json', JSON.stringify({v:1, tabs:
      [{id:'nd', name:'Not defined', icon:'hash', order:0}].concat(
        Array.from({length:6}, (_, i) => ({id:'tab'+i, name:'Review tab '+i, icon:'hash', order:i+1})))
    })));
    const touch = await tap.start();
    assert.equal(await cards.count(), 5);
    await tap.slide({x: width - 17, y: touch.y});
    await p.waitForFunction(() => document.querySelector('.hts-page').textContent.startsWith('2 / 2'));
    assert.deepEqual(await cards.allTextContents(), ['Review tab 4', 'Review tab 5', 'Tasks']);
    await tap.move(cards.nth(0)); await tap.release();
    await p.waitForURL('**/#/h/tab4');
    await dial(p).waitFor({ state: 'hidden' });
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
