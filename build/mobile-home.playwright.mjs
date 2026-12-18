/* Launch a static server at the repo root. Real Chromium touch input, local data only. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base = new URL(process.env.BASE || 'http://localhost:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--ignore-certificate-errors'] });
const captures = process.env.MOBILE_SHOTS;
const shots = async (page, name) => { if (captures) await page.screenshot({ path: `${captures}/Ultima-${name}.png` }); };
async function boot(width, zoom = 100, touch = true, height = 820, reducedMotion = 'reduce') {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion });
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
const tool = (p, label) => p.locator('.hts-geo-vertex.hts-tool').filter({ hasText: label });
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
  await p.locator('#homebtn .geo-network[data-corners="6"]').waitFor();
  assert.equal(await p.locator('.home-head, .home-pane, .htabs, .abtarget').and(p.locator(':visible')).count(), 0);
  assert(await p.locator('#signin .ultima-account-mark').isVisible());
  assert(await p.getByRole('button', { name: 'Alerts' }).isVisible());
  const activePath = p.locator('#pathbox a[aria-current=page]');
  assert.equal(await activePath.innerText(), 'Home');
  assert.equal(await activePath.getAttribute('href'), base.pathname + base.search);
  assert.equal(await p.locator('html').evaluate(el => getComputedStyle(el).getPropertyValue('--bg').trim()), '#f3f4f0');
  await p.locator('#signin').tap();
  await p.getByRole('button', { name: 'Settings', exact: true }).waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.getByText('TIMA', { exact: true }).count(), 0);
  const composer = await center(input);
  assert(Math.abs(composer.y - height / 2) < 2, 'Add a line is centered vertically');
  async function assertDock(expected) {
    const b = await home.boundingBox();
    assert(b && Math.abs(height - b.y - b.height - 17) < 2, 'Home uses the lower dock');
    const surface = await p.evaluate(() => ({
      band:getComputedStyle(document.body, '::before').display,
      home:getComputedStyle(document.getElementById('homebtn')).backgroundColor,
      outline:getComputedStyle(document.getElementById('homebtn')).borderColor
    }));
    assert.deepEqual(surface,{band:'none',home:'rgba(0, 0, 0, 0)',outline:'rgba(0, 0, 0, 0)'});
    assert(b.y + b.height <= height, 'Home target is fully in the viewport');
    if (expected) assert(Math.abs(b.y - expected.y) < 1, 'Home holds the same dock position on every route');
    return b;
  }
  const resting = await assertDock();
  if (width === 390 && zoom === 100) await shots(p, 'Home-idle');
  const start = await tap.start();
  const origin = await center(p.locator('.hts-start-dot'));
  const hub = await center(p.locator('.hts-geo-center'));
  assert(Math.hypot(hub.x - origin.x, hub.y - origin.y) < 1.2);
  assert(Math.abs(start.x - width / 2) < 1);
  const cards = dial(p).locator('.hts-choice');
  assert.deepEqual(await cards.allTextContents(), ['Not defined', 'Work', 'Tasks']);
  assert.equal(await dial(p).locator('line.hts-compact-guide').count(), 6);
  async function assertVertices(total) {
    const shapes = await dial(p).evaluate(box => {
      const root=box.getBoundingClientRect();
      const pts=Array.from(box.querySelector('.hts-geo-perimeter').points, p => [root.left+p.x,root.top+p.y]);
      const icons=Array.from(box.querySelectorAll('.hts-geo-vertex .hts-tool-icon'), el => el.getBoundingClientRect().toJSON());
      const labels=Array.from(box.querySelectorAll('.hts-geo-vertex > :is(bdi, span:last-child)'), el => el.getBoundingClientRect().toJSON());
      return {pts,icons,labels,w:innerWidth,h:innerHeight};
    });
    assert.equal(shapes.pts.length,total);
    assert.equal(shapes.icons.length,total);
    shapes.icons.forEach((b,i)=>assert(Math.hypot(b.x+b.width/2-shapes.pts[i][0],b.y+b.height/2-shapes.pts[i][1]) < 2));
    const boxes=[...shapes.icons,...shapes.labels];
    boxes.forEach((a,i)=>{
      assert(a.left>=0 && a.top>=0 && a.right<=shapes.w+.5 && a.bottom<=shapes.h+.5);
      boxes.slice(i+1).forEach(b=>assert(a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1));
    });
  }
  await assertVertices(6);
  assert.equal(await home.locator('.geo-network').getAttribute('data-network-beat'),'1', 'reduced motion freezes the graph');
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
  for (const name of ['Graph', 'Search', 'Tags']) {
    await tap.start();
    await tap.move(tool(p, name));
    assert(await tool(p, name).evaluate(node => node.classList.contains('hot')));
    await tap.release(); await p.waitForURL('**/#/' + name.toLowerCase());
    await dial(p).waitFor({ state: 'hidden' });
    await assertDock(resting);
  }
  await tap.start(); await tap.move(p.locator('.hts-geo-center')); await tap.release();
  await p.waitForURL(u => !u.hash);
  await home.tap(); await p.waitForURL(u => !u.hash); await homeMounted();
  await input.fill('Synthetic line from compact Home'); await input.press('Enter');
  await p.waitForFunction(async () => Object.values((await Ultima.tree.load()).nodes).some(n => n.title === 'Synthetic line from compact Home'));
  await input.fill('Synthetic heading');
  await p.locator('.home-composer .abdot').tap();
  await p.getByRole('option', { name: 'Heading', exact: true }).waitFor();
  assert.equal(new URL(p.url()).hash, '', 'opening Blocks keeps Home active');
  await p.getByRole('option', { name: 'Heading', exact: true }).tap();
  await p.waitForFunction(async () => Object.values((await Ultima.tree.load()).nodes).some(n => n.title === 'Synthetic heading' && n.t === 'h' && !n.parent && !n.tab));
  assert.equal(new URL(p.url()).hash, '', 'saving a block keeps Home active');
  await p.locator('.home-block-line .ltxt.head').waitFor();
  assert.equal(await p.locator('.home-pane .oitem:visible').count(), 1, 'Home shows only its new block editor');
  if (width === 390 && zoom === 100) {
    const before = await p.evaluate(async () => Object.keys((await Ultima.tree.load()).nodes).length);
    await p.locator('.home-block-line .ltxt.head').blur();
    await input.fill('Keep this draft');
    await p.locator('.home-composer .abdot').tap();
    await p.keyboard.press('Escape');
    assert.equal(await input.inputValue(), 'Keep this draft');
    assert.equal(await p.evaluate(async () => Object.keys((await Ultima.tree.load()).nodes).length), before);
    await input.fill('/');
    await p.getByRole('option', { name: 'Text', exact: true }).waitFor();
    await shots(p, 'Home-Blocks');
    await p.getByRole('option', { name: 'Text', exact: true }).tap();
    const fieldName = p.locator('.home-block-line .fn');
    const fieldValue = p.locator('.home-block-line .fv');
    await fieldName.fill('Sample field');
    await fieldValue.fill('Sample value');
    await fieldValue.blur();
    await p.waitForFunction(async () => Object.values((await Ultima.tree.load()).nodes).some(n => !n.parent && !n.tab && n.fl.some(f => f.name === 'Sample field' && f.value === 'Sample value')));
    assert.equal(new URL(p.url()).hash, '');
    await shots(p, 'Home-Block-saved');
    await p.evaluate(async () => {
      await Ultima.tree.patch('project-demo', { title:'Project notes' });
      await Ultima.tree.patch('agenda-demo', { title:'Agenda', parent:'project-demo' });
      await Ultima.tree.patch('meeting-demo', { title:'Notes from the meeting', parent:'project-demo' });
      await Ultima.tree.patch('next-demo', { title:'Next steps', parent:'project-demo' });
    });
    await p.goto(new URL('#/p/project-demo', base).href);
    await p.locator('.ptitle').waitFor();
    await activePath.filter({ hasText: 'Project notes' }).waitFor();
    assert.equal(await activePath.getAttribute('href'), '#/p/project-demo');
    await p.locator('#pathbox').getByRole('link', { name: 'Home', exact: true }).tap();
    await p.waitForURL(u => !u.hash);
    await p.goBack();
    await activePath.filter({ hasText: 'Project notes' }).waitFor();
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
    await assertVertices(8);
    await tap.slide({x: width - 17, y: touch.y});
    await p.waitForFunction(() => document.querySelector('.hts-page').textContent.startsWith('2 / 2'));
    assert.deepEqual(await cards.allTextContents(), ['Review tab 4', 'Review tab 5', 'Tasks']);
    await assertVertices(6);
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
  const desktopMotion = await boot(1280, 100, false, 820, 'no-preference');
  const mp = desktopMotion.page, glyph = mp.locator('#homebtn .geo-network');
  const sample = () => glyph.evaluate(svg => ({
    beat: Number(svg.dataset.networkBeat),
    nodes: Object.fromEntries(Array.from(svg.querySelectorAll('[data-route]'), x => [x.dataset.route,
      ['cx','cy'].map(attr=>Number(x.firstElementChild.getAttribute(attr)))])),
    links: Array.from(svg.querySelectorAll('[data-edge]'), e=>e.dataset.edge).sort()
  }));
  const later = beat => mp.waitForFunction(beat => Number(document.querySelector('#homebtn .geo-network')?.dataset.networkBeat) > beat, beat);
  await later(1);
  const frame1 = await sample();
  await later(frame1.beat + 1);
  const frame2 = await sample();
  const dist = (frame, k) => Math.hypot(frame.nodes[k][0] - frame.nodes.home[0], frame.nodes[k][1] - frame.nodes.home[1]);
  assert(Object.keys(frame1.nodes).filter(k=>Math.abs(dist(frame1,k)-dist(frame2,k)) > .25).length >= 2,
    'desktop nodes move independently rather than rotating one fixed shape');
  assert.notDeepEqual(frame1.links,frame2.links,'desktop links change');
  await mp.locator('#homebtn').hover(); await dial(mp).waitFor();
  const whileOpen = await sample();
  await mp.keyboard.press('Escape'); await dial(mp).waitFor({state:'hidden'});
  await later(whileOpen.beat);
  assert.deepEqual(desktopMotion.errors, []);
  await desktopMotion.ctx.close();
  for (const [width, zoom] of [[1280, 100], [900, 150], [620, 100]]) {
    const { ctx, page:p, errors } = await boot(width, zoom, false);
    const home = p.locator('#homebtn');
    const headerGeometry = () => Promise.all(['#hbar','#bellbtn','#signin'].map(s => p.locator(s).boundingBox()));
    const homeHeader = await headerGeometry();
    const assertNextToBell = async toolbar => {
      const b = await p.locator(toolbar).boundingBox(), bell = await p.locator('#bellbtn').boundingBox();
      assert(b && bell && bell.x - b.x - b.width >= 0 && bell.x - b.x - b.width <= 19,
        'page controls sit alongside the bell without overlap');
    };
    assert.equal(await p.locator('#bbar .rbtn:visible').count(), 1);
    assert.equal(await p.locator('.home-head, .home-pane, .htabs, .abtarget').and(p.locator(':visible')).count(), 0);
    assert(Math.abs((await center(p.locator('.abin'))).y - 410) < 2, 'desktop composer uses the compact Home center');
    await p.evaluate(() => Ultima.data.save('/home-tabs.json', JSON.stringify({v:1, tabs:[
      {id:'nd', name:'Not defined', icon:'hash', order:0},
      {id:'work', name:'Work', icon:'briefcase', tint:'blue', order:1},
    ]})));
    await p.evaluate(() => Ultima.home.load());
    await home.locator('.geo-network[data-corners="6"]').waitFor();
    assert.equal(await home.locator('.geo-network').getAttribute('data-network-beat'),'1','desktop honors reduced motion');
    if (width === 1280) {
      await home.focus(); await p.keyboard.press('ArrowUp'); await dial(p).waitFor();
      assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Not defined');
      await p.keyboard.press('Shift+Tab');
      assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Home');
      await p.keyboard.press('Escape'); await dial(p).waitFor({state:'hidden'});
      assert.equal(await p.evaluate(() => document.activeElement.id), 'homebtn');
      await p.keyboard.press('ArrowUp'); await dial(p).waitFor();
      await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
      await p.waitForURL('**/#/tasks'); await dial(p).waitFor({state:'hidden'});
      assert.equal(await p.evaluate(() => document.activeElement.id), 'homebtn');
      await p.locator('#hbar > .tkbar').waitFor();
      assert.deepEqual(await headerGeometry(), homeHeader);
      await assertNextToBell('#hbar > .tkbar');
      assert.equal(await p.locator('.tkhead').isVisible(), false);
      assert.deepEqual(await p.locator('#pathbox .pseg:visible').allTextContents(), ['Tasks']);
      await p.keyboard.press('Enter'); await p.waitForURL(u => !u.hash);
      await p.locator('#signin').click();
      await p.getByRole('button', {name:'Settings',exact:true}).click();
      await p.locator('#sets').getByRole('button', {name:'View',exact:true}).click();
      await p.locator('#sets').getByText('Home tabs',{exact:true}).waitFor();
      assert.equal(await p.locator('#sets .stabs').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 3);
      assert.equal(await p.locator('#sets .navorder').isVisible(), false);
      await p.keyboard.press('Escape');
    }
    const show = async () => { await p.mouse.move(4,74); await home.hover(); await dial(p).waitFor(); };
    await show();
    const destinations = await dial(p).locator('.hts-geo-vertex').allTextContents();
    assert.deepEqual(destinations, ['Not defined', 'Work', 'Tasks', 'Search', 'Graph', 'Tags']);
    assert.equal(await dial(p).locator('.hts-geo-perimeter').evaluate(el => el.points.length), 6);
    if (width === 1280) await shots(p, 'Desktop-Home-shortcuts');
    await dial(p).getByRole('button',{name:'Work',exact:true}).hover();
    await p.waitForURL('**/#/h/work'); await dial(p).waitFor({state:'hidden'});
    await show(); await dial(p).getByRole('button',{name:'Home',exact:true}).click();
    await p.waitForURL(u=>!u.hash); await dial(p).waitFor({state:'hidden'});
    await show(); await dial(p).getByRole('button',{name:'Search',exact:true}).click();
    await p.waitForURL('**/#/search'); await dial(p).waitFor({state:'hidden'});
    await p.locator('#hbar > .srchfilters').waitFor();
    assert.deepEqual(await headerGeometry(), homeHeader);
    if (width >= 900) await assertNextToBell('#hbar > .srchfilters');
    await show(); await p.keyboard.press('Escape'); await dial(p).waitFor({state:'hidden'});
    assert.equal(new URL(p.url()).hash,'#/search');
    await show(); await home.click(); await p.waitForURL(u=>!u.hash); await dial(p).waitFor({state:'hidden'});
    if (width === 1280) {
      await p.evaluate(() => Ultima.data.save('/home-tabs.json', JSON.stringify({v:1,tabs:
        [{id:'nd',name:'Not defined',icon:'hash',order:0}].concat(
          Array.from({length:6}, (_, i) => ({id:'tab'+i, name:'Review tab '+i, icon:'hash', order:i+1})))
      })));
      await show(); await dial(p).getByRole('button',{name:'More tabs',exact:true}).hover();
      await dial(p).getByText('2 / 2', {exact:false}).waitFor();
      await dial(p).getByRole('button',{name:'Review tab 4',exact:true}).click();
      await p.waitForURL('**/#/h/tab4'); await dial(p).waitFor({state:'hidden'});
    }
    assert.deepEqual(errors, []);
    console.log('PASS desktop shared geometry and mouse routes', width, zoom);
    await ctx.close();
  }
} finally { await browser.close(); }
