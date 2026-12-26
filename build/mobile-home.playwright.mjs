/* Launch a static server at the repo root. Real Chromium touch input, local data only. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base = new URL(process.env.BASE || 'http://localhost:8901/');
const manifest = await (await fetch(new URL('files.json', base))).json();
const coreScript = manifest.files.includes('js/app.js') ? 'app' : 'workspace-ui-bundle';
assert.ok(manifest.files.includes(`js/${coreScript}.js`), 'the served manifest must name the actual startup script');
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
  await page.locator('#dock-composer').waitFor();
  return { ctx, page, errors };
}
async function checkDockStartup(script) {
  const { ctx, page, errors } = await boot(1280, 100, false);
  const dock = page.locator('#bbar');
  let reached, resume;
  const waiting = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { resume = resolve; });
  const url = new URL(`js/${script}.js`, base).href;
  await page.route(url, async r => { reached(); await blocked; await r.continue(); }, { times: 1 });
  try {
    const requested = page.waitForRequest(url, { timeout:6000 });
    const reload = page.reload({ waitUntil:'commit' });
    await Promise.all([reload, requested, waiting]);
    await dock.waitFor({state:'attached'});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (script === coreScript) assert.equal(await dock.isVisible(), false, 'No routing until the core app has started');
    else {
      assert.equal(await dock.isVisible(), true, 'Basic routing works without the optional network');
      assert.equal(await dock.locator('.geo-network').count(), 0);
      assert.equal(await dock.locator('.home-fallback').isVisible(), true);
      assert.deepEqual(await dock.locator('button:visible').evaluateAll(buttons => buttons.map(b => b.id)), ['searchbtn','tasksbtn','homebtn','graphbtn','tagsbtn']);
    }
    resume();
    await dock.locator('#homebtn .geo-network').waitFor();
    assert.deepEqual(await dock.locator('button:visible').evaluateAll(buttons => buttons.map(b => b.id)), ['searchbtn','tasksbtn','homebtn','graphbtn','tagsbtn']);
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
    assert.deepEqual(await dock.locator('button:visible').evaluateAll(buttons => buttons.map(b => b.id)), ['searchbtn','tasksbtn','homebtn','graphbtn','tagsbtn']);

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
    await page.getByRole('button',{name:'Move tab New tab up',exact:true}).waitFor();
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
    assert.deepEqual(await page2.locator('#bbar button:visible').evaluateAll(buttons => buttons.map(b => b.id)),
      ['searchbtn','tasksbtn','homebtn','graphbtn','tagsbtn']);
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
  await checkDockStartup(coreScript);
  await checkDockStartup('home-network-dock');
  console.log('PASS basic routing survives the optional network delay with no guessed network shape');
  await checkHomeBar();
  console.log('PASS Home glyph startup, no reload on sync status, and persistent navigation order');
{
  const review = await boot(1280, 100, false), d = review.page;
  await d.evaluate(async () => {
    await Ultima.tags.create({name:'Tasks', task:true});
    await Ultima.tags.create({name:'Personal'});
  });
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
  assert.deepEqual(review.errors, []);
  await review.ctx.close();
}
/* Keep the independent responsive Tasks toolbar and filter checks. */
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
    assert.equal(await tabs.locator('svg').count(),0);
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
  assert.equal(await modal.locator('.pickroot svg').count(),0);
  await shots(p, `${name}-Move-picker`);
  await hit(modal.getByRole('button',{name:'Move to Work',exact:true}));
  await p.waitForFunction(async () => {
    const n = JSON.parse(await Ultima.data.read('/nodes/move-line.json'));
    return n.tab === 'work' && !n.parent;
  });
  assert.equal(await p.evaluate(async () => JSON.parse(await Ultima.data.read('/nodes/move-child.json')).parent),'move-line');

  /* Open Reference through the real Add a line slash menu, then choose a page. */
  await p.locator('#dock-composer').waitFor();
  await p.locator('.addbar .abin').fill('/');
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
  const homeInput=p.locator('.addbar .abin'), blocks=p.locator('.dock-composer-drafts .home-block-line');
  await p.locator('#dock-composer').waitFor();
  await p.locator('.addbar .abgo').click();
  await p.locator('.abpick').getByRole('button',{name:'Work',exact:true}).click();
  async function pick(name) {
    await homeInput.fill('/');
    await p.getByRole('option',{name,exact:true}).click();
  }
  const assertCleanHome = async () => {
    await blocks.first().waitFor({state:'hidden'});
    assert.equal(await p.locator('.dock-composer-drafts .oitem:visible').count(),0);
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
  await p.locator('#dock-composer').waitFor();
  await homeInput.waitFor();
  assert.equal(await p.locator('.dock-composer-drafts .oitem:visible').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS desktop Home slash editing, completion, and saved Work blocks');
  await ctx.close();
}
/* Back and the existing theme changes still work with the centered dock. */
{
  const review = await boot(390, 100, true), p = review.page;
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
  assert.deepEqual(review.errors, []);
  await review.ctx.close();
}
} finally { await browser.close(); }
