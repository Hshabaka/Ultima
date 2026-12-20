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
const routeList = p => dial(p).locator('.hts-geo-vertex').evaluateAll(items => items.map(el => el.getAttribute('aria-label')));
async function reviewChanges() {
  const desktop = await boot(1280, 100, false);
  const phone = await boot(390, 100, true);
  const tabs = ['/home-tabs.json', { v:1, showUnknown:'kept', tabs:[
    {id:'nd', name:'Not defined', icon:'hash', order:0},
    {id:'work', name:'Work', icon:'briefcase', order:1},
    {id:'personal', name:'Personal', icon:'heart', order:2}
  ] }];
  async function seed(p, config) {
    await p.evaluate(async ([path, data]) => {
      await Ultima.data.save(path, JSON.stringify(data));
      await Ultima.tags.create({ name:'Tasks', task:true });
      await Ultima.tags.create({ name:'Personal' });
    }, config);
    await p.reload();
    await p.locator('.home-composer .abtarget').waitFor();
  }
  const d = desktop.page, p = phone.page;
  await seed(d, tabs);
  // The Tags name stays in the header; real tag rows and their controls remain available.
  await d.goto(new URL('#/tags', base).href);
  await d.locator('.tag-list').waitFor();
  assert.equal(await d.locator('#pathbox [aria-current=page]').innerText(), 'Tags');
  assert.equal(await d.locator('.tagshome h1').count(), 0);
  assert.deepEqual((await d.locator('.tag-list .hname').allTextContents()).sort(), ['Personal','Tasks']);
  assert(await d.getByRole('button', { name:'New tag' }).isVisible());
  await shots(d, 'review-01-tags-desktop');
  await d.locator('.tag-list .hrow').filter({ hasText:'Personal' }).click();
  await d.waitForURL('**/#/t/*');
  await d.goto(base.href);
  const choose = page => page.locator('.home-composer .abgo');
  const target = page => choose(page).locator('.abtarget');
  assert.equal(await target(d).innerText(), 'Not defined');
  const input = d.locator('.home-composer .abin');
  await input.fill('New draft belongs in Work');
  await choose(d).click(); await d.locator('.abpick').getByRole('button', { name:'Work', exact:true }).click();
  assert.equal(await target(d).innerText(), 'Work');
  assert.equal(await input.inputValue(), 'New draft belongs in Work');
  assert(Math.abs((await center(choose(d))).y - (await center(input)).y) < 1);
  await shots(d, 'review-02-destination-desktop');
  await input.press('Enter');
  await d.waitForFunction(async () => Object.values((await Ultima.tree.load()).nodes)
    .some(n => n.title === 'New draft belongs in Work' && n.tab === 'work' && !n.parent));
  assert.equal(await d.locator('.home-pane .oitem:visible').count(), 0, 'Saving plain text to Work does not show a line on Home');
  // Both touch and mouse use the order written via the same Home settings.
  await d.locator('#signin').click();
  await d.getByRole('button', { name:'Settings', exact:true }).click();
  await d.locator('#sets').getByRole('button', { name:'View', exact:true }).click();
  const rows = d.locator('.shortcut-order .sttabrow');
  const order = ['Not defined', 'Work', 'Tasks', 'Personal', 'Search', 'Tags', 'Graph'];
  await d.getByRole('button', { name:'Move Tasks up', exact:true }).click();
  await d.waitForFunction(() => document.querySelectorAll('.shortcut-label')[2]?.textContent === 'Tasks');
  await d.getByRole('button', { name:'Move Tags up', exact:true }).click();
  await d.waitForFunction(() => document.querySelectorAll('.shortcut-label')[5]?.textContent === 'Tags');
  assert.deepEqual(await rows.locator('.shortcut-label').allTextContents(), order);
  const saved = await d.evaluate(async () => JSON.parse(await Ultima.data.read('/home-tabs.json')));
  assert.equal(saved.showUnknown, 'kept');
  assert.deepEqual(saved.shortcutOrder, ['h/nd', 'h/work', 'tasks', 'h/personal', 'search', 'tags', 'graph']);
  await shots(d, 'review-03-shortcut-settings');
  await d.keyboard.press('Escape');
  await d.reload(); await d.locator('.home-composer .abin').waitFor(); await d.locator('#homebtn').hover(); await dial(d).waitFor();
  assert.deepEqual(await routeList(d), order);
  await shots(d, 'review-04-shortcut-mouse');
  await d.keyboard.press('Escape');
  await seed(p, [tabs[0], saved]);
  await choose(p).tap(); await p.locator('.abpick').getByRole('button', { name:'Personal', exact:true }).tap();
  assert.equal(await target(p).innerText(), 'Personal');
  const touch = await touchp(phone.ctx, p);
  await touch.start(); assert.deepEqual(await routeList(p), order);
  await shots(p, 'review-05-shortcut-touch');
  await touch.move(dial(p).getByRole('button', { name:'Personal', exact:true })); await touch.release();
  await p.waitForURL('**/#/h/personal');
  await Promise.all([desktop.ctx.close(), phone.ctx.close()]);

  for (const [width, height, isTouch, inline, name] of [
    [1280,820,false,true,'desktop'], [1024,768,true,true,'iPad-landscape'], [768,1024,true,true,'iPad-portrait'],
    [600,960,true,true,'compact-tablet'], [390,820,true,false,'phone'], [844,390,true,false,'phone-landscape']
  ]) {
    const test = await boot(width, 100, isTouch, height), page = test.page;
    await page.evaluate(() => Ultima.tree.createFromDraft('task-review', {title:'Review agenda', cb:1}));
    await page.goto(new URL('#/tasks', base).href);
    const bar = page.locator(inline ? '#hbar>.tkbar' : '.tkrow>.tkbar');
    await bar.waitFor();
    const b = await bar.boundingBox(), top = await page.locator('#hbar').boundingBox(), bell = await page.locator('#bellbtn').boundingBox();
    assert.equal(await page.locator('.tkhead').isVisible(), !inline, name);
    if (inline) {
      assert(b.y >= top.y && b.y + b.height <= top.y + top.height, name);
      assert(b.x + b.width <= bell.x && bell.x - b.x - b.width <= 19, name);
    } else assert(b.y >= top.y + top.height, name);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name);
    await bar.getByRole('button',{name:'Due: Any date'}).click();
    const menu = page.getByRole('listbox',{name:'Due'});
    await menu.waitFor();
    const m = await menu.boundingBox();
    assert(m.x >= 0 && m.x + m.width <= width && m.y >= top.y + top.height - 4, JSON.stringify({name, m, top}));
    if (name === 'iPad-portrait' || name === 'phone') await shots(page, 'review-06-tasks-' + name);
    await menu.getByRole('option', {name:'No date'}).click();
    await bar.getByRole('button',{name:'Due: No date'}).waitFor();
    await page.getByText('Review agenda',{exact:true}).waitFor();
    assert.deepEqual(test.errors, []);
    await test.ctx.close();
  }
  assert.deepEqual(desktop.errors.concat(phone.errors), []);
  console.log('PASS four approved review changes, including portrait and landscape tablet/phone');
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
  // A direct file write is not a UI path: load explicitly, as the desktop
  // section below does. (Settings, Home, the dial and sync redraws load too;
  // sign-in button class changes no longer do — see checkHomeBar.)
  await p.evaluate(() => Ultima.home.load());
  assert.equal(await p.locator('#bbar .rbtn:visible').count(), 1);
  await p.locator('#homebtn .geo-network[data-corners="6"]').waitFor();
  assert.equal(await p.locator('.home-head, .home-pane, .htabs').and(p.locator(':visible')).count(), 0);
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
  const composer = p.locator('.addbar:not([hidden])');
  async function assertDock(expected) {
    const b = await home.boundingBox();
    assert(b, 'Home uses the lower dock');
    if (await composer.isVisible()) {
      const a = await composer.boundingBox();
      assert(a.x + a.width < b.x && Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 2 && Math.abs(width - b.x - b.width - 12) < 2, 'Composer and Home share the bottom row');
    } else assert(Math.abs(width / 2 - b.x - b.width / 2) < 2, 'Other routes keep the centered Home dock');
    const surface = await p.evaluate(() => ({
      band:getComputedStyle(document.body, '::before').display,
      home:getComputedStyle(document.getElementById('homebtn')).backgroundColor,
      outline:getComputedStyle(document.getElementById('homebtn')).borderColor
    }));
    assert.deepEqual(surface,{band:'none',home:'rgba(0, 0, 0, 0)',outline:'rgba(0, 0, 0, 0)'});
    assert(b.y + b.height <= height, 'Home target is fully in the viewport');
    if (expected && await composer.isVisible()) assert(Math.abs(b.x - expected.x) < 1 && Math.abs(b.y - expected.y) < 1, 'Composer routes share the same dock position');
    return b;
  }
  const resting = await assertDock();
  if (width === 390 && zoom === 100) await shots(p, 'Home-idle');
  const start = await tap.start();
  const origin = await center(p.locator('.hts-start-dot'));
  const hub = await center(p.locator('.hts-geo-center'));
  assert(Math.hypot(hub.x - origin.x, hub.y - origin.y) < 1.2);
  assert(start.x > width / 2 && Math.abs(hub.x - width / 2) < 1);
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
      await Ultima.tree.createFromDraft('project-demo', { title:'Project notes' });
      await Ultima.tree.createFromDraft('agenda-demo', { title:'Agenda', parent:'project-demo' });
      await Ultima.tree.createFromDraft('meeting-demo', { title:'Notes from the meeting', parent:'project-demo' });
      await Ultima.tree.createFromDraft('next-demo', { title:'Next steps', parent:'project-demo' });
    });
    await p.goto(new URL('#/p/project-demo', base).href);
    await p.locator('.ptitle').waitFor();
    assert.equal(await p.locator('#pathbox .ptitle').inputValue(), 'Project notes');
    assert.equal(new URL(p.url()).hash, '#/p/project-demo');
    await p.locator('#pathbox').getByRole('link', { name: 'Home', exact: true }).tap();
    await p.waitForURL(u => !u.hash);
    await p.goBack();
    await p.waitForFunction(()=>document.querySelector('#pathbox .ptitle')?.value==='Project notes');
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
// The required app boot still gates routing. The optional network never
// gates basic navigation or paints a default shape during signed-in startup.
async function checkDockStartup(script) {
  const { ctx, page, errors } = await boot(1280, 100, false);
  const dock = page.locator('#bbar');
  let reached, resume;
  const waiting = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { resume = resolve; });
  const url = new URL(`js/${script}.js`, base).href;
  await page.route(url, async r => { reached(); await blocked; await r.continue(); }, { times: 1 });
  try {
    const reload = page.reload({ waitUntil:'commit' });
    await Promise.all([reload, waiting]);
    await dock.waitFor({state:'attached'});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (script === 'app') assert.equal(await dock.isVisible(), false, 'No routing until the core app has started');
    else {
      assert.equal(await dock.isVisible(), true, 'Basic routing works without the optional network');
      assert.equal(await dock.locator('.geo-network').count(), 0);
      assert.equal(await dock.locator('.home-fallback').isVisible(), true);
      assert.deepEqual(await dock.locator('.rbtn:visible').evaluateAll(buttons => buttons.map(b => b.id)), ['tagsbtn', 'homebtn', 'graphbtn', 'searchbtn']);
    }
    resume();
    await dock.locator('#homebtn .geo-network').waitFor();
    assert.deepEqual(await dock.locator('.rbtn:visible').evaluateAll(buttons => buttons.map(b => b.id)), ['homebtn']);
    assert.deepEqual(errors, []);
  } finally {
    resume();
    await ctx.close();
  }
}
// B09/B10: a slow Home-tab read must not paint the default network shape,
// and sync/warning class changes on the sign-in button must not reload or
// redraw the tabs. Adding and reordering tabs must still appear, and the
// signed-out bar must still navigate.
async function checkHomeBar() {
  const { ctx, page, errors } = await boot(390, 100, true);
  const dock = page.locator('#bbar');
  try {
    await page.evaluate(() => Ultima.data.save('/home-tabs.json', JSON.stringify({ v:1, tabs:[
      {id:'nd', name:'Not defined', icon:'hash', order:0},
      {id:'work', name:'Work', icon:'briefcase', order:1},
      {id:'personal', name:'Personal', icon:'heart', order:2}
    ] })));
    // Count tab loads and gate them (a slow IndexedDB read) by wrapping
    // Ultima.home.load just before the dock script runs on the next load.
    await page.route(new URL('js/home-network-dock.js', base).href, async r => {
      const orig = await (await r.fetch()).text();
      const wrap = 'window.__tabLoads=0;(function(){var o=Ultima.home.load;'
        + 'Ultima.home.load=async function(){window.__tabLoads++;'
        + 'if(localStorage.getItem("gateTabs")==="1")await new Promise(function(res){window.__releaseTabs=res;});'
        + 'return o.apply(this,arguments);};})();\n';
      await r.fulfill({ contentType:'text/javascript', body:wrap + orig });
    });
    await page.evaluate(() => localStorage.setItem('gateTabs', '1'));
    await page.reload({ waitUntil:'commit' });
    // Startup paint is done and the gated tab read is actually pending:
    // no default 5-corner shape may be visible while the real 7 are loading.
    await page.waitForFunction(() => window.__tabLoads >= 1
      && document.getElementById('signin').classList.contains('on')
      && !document.getElementById('bbar').hidden);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await dock.isVisible(), true, 'Basic navigation remains visible while tabs load');
    assert.equal(await dock.locator('.home-fallback').isVisible(), true);
    await shots(page, 'b09-fallback-pending');
    assert.equal(await dock.locator('#homebtn .geo-network').count(), 0, 'Default network painted while tabs load');
    await page.evaluate(() => { localStorage.removeItem('gateTabs'); window.__releaseTabs(); });
    await dock.locator('#homebtn .geo-network[data-corners="7"]').waitFor();
    assert.equal(await dock.isVisible(), true);
    assert.deepEqual(await dock.locator('.rbtn:visible').evaluateAll(buttons => buttons.map(b => b.id)), ['homebtn']);

    // A sync wave plus OneDrive warnings: no tab read, no redraw.
    await page.evaluate(() => {
      window.__tabLoads = 0;
      window.__graphRef = document.querySelector('#homebtn .geo-network');
      window.__redraws = 0;
      new MutationObserver(() => { window.__redraws++; })
        .observe(document.getElementById('homebtn'), { childList:true });
    });
    await page.evaluate(async () => {
      const btn = document.getElementById('signin');
      for (let i = 0; i < 3; i++) {
        btn.classList.add('sync', 'od-warning', 'od-soon');
        await new Promise(r => setTimeout(r, 120));
        btn.classList.remove('sync', 'od-warning', 'od-soon');
        btn.classList.toggle('od-timed');
        await new Promise(r => setTimeout(r, 120));
      }
    });
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => ({
      loads: window.__tabLoads, redraws: window.__redraws,
      sameGraph: window.__graphRef === document.querySelector('#homebtn .geo-network')
    })), { loads:0, redraws:0, sameGraph:true }, 'Sync/warning classes reloaded or redrew the tabs');

    // Adding a tab and reordering shortcuts in Settings appear in the bar.
    await page.locator('#signin').tap();
    await page.getByRole('button', { name:'Settings', exact:true }).tap();
    await page.locator('#sets').getByRole('button', { name:'View', exact:true }).tap();
    await page.locator('.home-tab-settings').waitFor();
    await page.getByRole('button', { name:'+ Add a tab' }).tap();
    await dock.locator('#homebtn .geo-network[data-corners="8"]').waitFor();
    const rowsBefore = await page.locator('.shortcut-order .shortcut-label').allTextContents();
    await page.getByRole('button', { name:'Move Tasks up', exact:true }).tap();
    await page.waitForFunction(before => {
      const labels = Array.from(document.querySelectorAll('.shortcut-label')).map(x => x.textContent);
      return labels.indexOf('Tasks') === before.indexOf('Tasks') - 1;
    }, rowsBefore);
    await page.keyboard.press('Escape');

    // A tab arriving from another device lands via sync's redraw (U.refresh
    // on Home reloads the tabs), not via the sync wave classes above.
    await page.evaluate(async () => {
      const data = JSON.parse(await Ultima.data.read('/home-tabs.json'));
      data.tabs[data.tabs.length - 1] = { id:'remote', name:'Remote', icon:'star', order:data.tabs.length - 1 };
      delete data.shortcutOrder;
      await Ultima.data.save('/home-tabs.json', JSON.stringify(data));
      Ultima.refresh();
    });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#homebtn .geo-network [data-route]'))
      .some(x => x.dataset.route === 'h/remote'));
    assert.deepEqual(errors, []);
  } finally {
    await page.evaluate(() => { localStorage.removeItem('gateTabs'); if (window.__releaseTabs) window.__releaseTabs(); }).catch(() => {});
    await ctx.close();
  }

  // Signed out: the default bar shows at once and every button navigates.
  const out = await browser.newContext({ viewport:{ width:390, height:820 }, hasTouch:true, isMobile:true, serviceWorkers:'block', reducedMotion:'reduce' });
  await out.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await out.addInitScript(() => { localStorage.setItem('ultima.sync', '0'); localStorage.setItem('ultima.autobackup', 'off'); });
  const page2 = await out.newPage();
  page2.setDefaultTimeout(6000);
  const errors2 = [];
  page2.on('pageerror', error => errors2.push(error.message));
  try {
    await page2.goto(base.href);
    await page2.locator('#bbar').waitFor({ state:'visible' });
    assert.deepEqual(await page2.locator('#bbar .rbtn:visible').evaluateAll(buttons => buttons.map(b => b.id)),
      ['tagsbtn', 'homebtn', 'graphbtn', 'searchbtn']);
    for (const [id, hash] of [['tagsbtn', '#/tags'], ['graphbtn', '#/graph'], ['searchbtn', '#/search'], ['homebtn', '']]) {
      await page2.locator('#' + id).tap();
      await page2.waitForFunction(h => location.hash === h, hash);
      assert.equal(await page2.locator('.gate h1').textContent(), 'Sign in to Ultima');
    }
    assert.deepEqual(errors2, []);
  } finally {
    await out.close();
  }
}
try {
  await checkDockStartup('app');
  await checkDockStartup('home-network-dock');
  console.log('PASS basic routing survives the optional network delay with no guessed network shape');
  await checkHomeBar();
  console.log('PASS home bar: no default shape on slow load, no reload on sync classes, add/reorder and signed-out navigation work');
  await reviewChanges();
  if (!process.env.REVIEW_ONLY) {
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
    assert.equal(await p.locator('.home-head, .home-pane, .htabs').and(p.locator(':visible')).count(), 0);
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
      const tabs = p.locator('#sets .stabs .stab');
      assert.deepEqual(await tabs.allTextContents(), ['Login', 'Sync', 'View', 'Backup', 'Delete', 'Download']);
      const rail = await tabs.evaluateAll(els => els.map(el => {
        const r = el.getBoundingClientRect(); return { x: r.x, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
      }));
      const panel = await p.locator('#sets .spane').boundingBox();
      assert(panel && rail.every((r, i) => r.x === rail[0].x && r.right < panel.x && r.height >= 44 && (!i || r.top >= rail[i - 1].bottom)),
        'Settings tabs are stacked vertically on the left, with a separate panel on the right');
      assert.equal(await p.locator('#sets .shortcut-order').isVisible(), true);
      assert.equal(await p.locator('#sets .navorder').count(), 0);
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
}
/* Phone and desktop use the same picker layouts, and selections still save locally. */
for (const touch of [true, false]) {
  const width = touch ? 390 : 1395, name = touch ? 'Phone' : 'Desktop';
  const {ctx, page:p, errors} = await boot(width, 100, touch);
  const hit = control => touch ? control.tap() : control.click();
  const tag = await p.evaluate(async () => {
    const U = window.Ultima;
    await U.data.save('/home-tabs.json', JSON.stringify({v:1,tabs:[
      {id:'nd',name:'Not defined',icon:'hash',order:0},
      {id:'work',name:'Work',icon:'list',order:1},
      {id:'ideas',name:'Ideas',icon:'star',order:2}
    ]}));
    await U.tree.createFromDraft('move-line', {title:'Sample line to move',order:0});
    await U.tree.createFromDraft('move-child', {title:'Selected line child',parent:'move-line',order:0});
    await U.tree.createFromDraft('nd-target', {title:'Inbox notes',order:1});
    await U.tree.createFromDraft('work-target', {title:'Project notes',tab:'work',order:0});
    await U.tree.createFromDraft('work-child', {title:'Project details',parent:'work-target',order:0});
    const def = await U.tags.create({name:'Sample project'});
    await U.tags.update(def.id, {fields:[{id:'review-type',name:'Status',type:'text'}]});
    return def.id;
  });
  const modal = p.locator('#sets');
  const tabs = modal.getByRole('tablist', {name:'Home tabs'});
  const work = tabs.getByRole('tab', {name:'Work',exact:true});
  const results = modal.getByRole('tabpanel');
  const search = modal.getByRole('textbox', {name:'Search pages'});
  const close = () => hit(modal.getByRole('button',{name:'Close field type',exact:true}));
  const moveLine = p.locator('.oitem[data-id="move-line"] > .oline .seldot');
  const openMove = async () => {
    await hit(moveLine);
    await hit(p.getByRole('button',{name:'Move selected lines',exact:true}));
  };
  const assertTabs = async () => {
    await tabs.waitFor();
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(), ['Not defined','Work','Ideas']);
    assert(await search.evaluate(el => el.nextElementSibling.matches('.picktabs')));
    assert.equal(await tabs.getByRole('tab',{name:'Not defined'}).getAttribute('aria-selected'),'true');
    assert.equal(await results.getByText('Project notes',{exact:true}).count(),0);
    if (touch) await hit(work);
    else {
      await tabs.getByRole('tab',{name:'Not defined'}).focus();
      await p.keyboard.press('ArrowRight');
      assert(await work.evaluate(el => el === document.activeElement));
    }
    assert.equal(await work.getAttribute('aria-selected'),'true');
    await results.getByText('Project details',{exact:true}).waitFor();
    assert.equal(await results.getByText('Inbox notes',{exact:true}).count(),0);
  };
  await p.goto(new URL('#/h/nd',base).href);
  await moveLine.waitFor();
  await openMove();
  await results.getByText('Inbox notes',{exact:true}).waitFor();
  assert.equal(await results.getByText('Sample line to move',{exact:true}).count(),0);
  assert.equal(await results.getByText('Selected line child',{exact:true}).count(),0);
  await assertTabs();
  await modal.getByRole('heading',{name:'Move to',exact:true}).waitFor();
  await shots(p, `${name}-Move-picker`);
  await hit(modal.getByRole('button',{name:'Move to Work',exact:true}));
  await p.waitForFunction(async () => {
    const n = JSON.parse(await Ultima.data.read('/nodes/move-line.json'));
    return n.tab === 'work' && !n.parent;
  });
  assert.equal(await p.evaluate(async () => JSON.parse(await Ultima.data.read('/nodes/move-child.json')).parent),'move-line');

  /* Open Reference through the real Add a line slash menu, then choose a page. */
  await p.locator('.abin').fill('/');
  await hit(p.getByRole('option',{name:'Reference',exact:true}));
  await assertTabs();
  assert.equal(await modal.locator('.pickroot').count(),0);
  await shots(p, `${name}-Reference-picker`);
  await search.fill('Inbox');
  await results.getByText('No pages found.',{exact:true}).waitFor();
  await search.fill('Project details');
  await hit(results.getByRole('button',{name:'Project details Project notes'}));
  await p.waitForFunction(async () => {
    const tree = await Ultima.tree.load();
    return tree.children(null).some(n => n.t === 'ref' && n.ref === 'work-child');
  });

  await p.goto(new URL('#/t/' + tag,base).href);
  await hit(p.getByRole('button',{name:'Tag settings',exact:true}));
  const fieldType = p.getByRole('button',{name:'Field type: Text',exact:true});
  await hit(fieldType);
  const fieldList = modal.locator('.fpkcolumns');
  const geometry = await fieldList.evaluate(el => {
    const [a,b,c] = Array.from(el.children).map(row=>row.getBoundingClientRect());
    return [getComputedStyle(el).gridTemplateColumns.split(' ').length, a.y===b.y, a.x===c.x, b.x>a.x];
  });
  assert.deepEqual(geometry,[2,true,true,true]);
  const expectedTypes = await p.evaluate(() => Ultima.fields.TYPES.map(type => type.label));
  assert.deepEqual(await fieldList.locator('.pkt').allTextContents(),expectedTypes);
  assert.equal(await fieldList.getByRole('button',{name:'Text',exact:true}).getAttribute('aria-current'),'true');
  await shots(p, `${name}-Tag-field-type-picker`);
  if (touch) await close(); else await p.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  assert.equal(await fieldType.getAttribute('aria-expanded'),'false');
  assert(await fieldType.evaluate(el => el === document.activeElement));
  await hit(fieldType);
  await hit(fieldList.getByRole('button',{name:'Number',exact:true}));
  await p.waitForFunction(async id => (await Ultima.tags.get(id)).fields[0].type === 'number',tag);
  await p.getByRole('button',{name:'Field type: Number',exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS',name,'Move tabs, Reference tabs, two-column Field type and saved choices');
  await ctx.close();
}
/* Desktop Home keeps slash-block editors on Home, but stops showing their saved rows. */
{
  const {ctx,page:p,errors}=await boot(1395,100,false,823);
  await p.evaluate(async () => {
    await Ultima.data.save('/home-tabs.json',JSON.stringify({v:1,tabs:[
      {id:'nd',name:'Not defined',icon:'hash',order:0}, {id:'work',name:'Work',icon:'list',order:1}
    ]}));
    await Ultima.tree.createFromDraft('work-reference',{title:'Project notes',tab:'work',order:0});
  });
  await p.reload();
  const homeInput=p.locator('.home-composer .abin'), blocks=p.locator('.home-pane .home-block-line');
  await p.locator('.home-composer .abgo').click();
  await p.locator('.abpick').getByRole('button',{name:'Work',exact:true}).click();
  async function pick(name) {
    await homeInput.fill('/');
    await p.getByRole('option',{name,exact:true}).click();
  }
  const assertCleanHome = async () => {
    await blocks.first().waitFor({state:'hidden'});
    assert.equal(await p.locator('.home-pane .oitem:visible').count(),0);
    assert.equal(new URL(p.url()).hash,'');
    assert.equal(await p.locator('.abtarget').textContent(),'Work');
  };
  await pick('Heading');
  const heading=blocks.getByRole('textbox',{name:'Line',exact:true});
  await heading.fill('Project update');
  assert(await heading.isVisible());
  await shots(p,'Desktop-Home-slash-editing');
  await heading.press('Enter');
  await assertCleanHome();
  assert(await homeInput.evaluate(el=>el===document.activeElement));
  await p.waitForFunction(()=>Ultima.tree.load().then(t=>t.children(null).some(n=>n.tab==='work'&&n.t==='h'&&n.title==='Project update')));

  await pick('Text');
  await blocks.getByRole('textbox',{name:'Field name',exact:true}).fill('Status');
  await blocks.getByRole('textbox',{name:'Field value',exact:true}).fill('Ready to review');
  await homeInput.click();
  await assertCleanHome();
  await p.waitForFunction(()=>Ultima.tree.load().then(t=>t.children(null).some(n=>n.tab==='work'&&n.fl.some(f=>f.name==='Status'&&f.value==='Ready to review'))));

  await pick('Reference');
  const dialog=p.locator('#sets');
  await dialog.getByRole('tab',{name:'Work',exact:true}).click();
  await dialog.getByText('Project notes',{exact:true}).click();
  await assertCleanHome();
  await p.waitForFunction(()=>Ultima.tree.load().then(t=>t.children(null).some(n=>n.tab==='work'&&n.ref==='work-reference')));
  await shots(p,'Desktop-Home-slash-after-save');

  await p.goto(new URL('#/h/work',base).href);
  await p.getByRole('textbox',{name:'Line',exact:true}).filter({visible:true}).first().waitFor();
  const titles=await p.locator('.home textarea.ltxt').evaluateAll(rows=>rows.map(e=>e.value));
  assert.equal(titles.filter(t=>t==='Project update').length,1);
  assert.equal(await p.getByRole('textbox',{name:'Field value',exact:true}).inputValue(),'Ready to review');
  assert.equal(await p.locator('.home .special .refline').filter({hasText:'Project notes'}).count(),1);
  await shots(p,'Desktop-Work-saved-slash-blocks');
  await p.goto(base.href);
  await homeInput.waitFor();
  assert.equal(await p.locator('.home-pane .oitem:visible').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS desktop Home slash editing, completion, and saved Work blocks');
  await ctx.close();
}
} finally { await browser.close(); }
