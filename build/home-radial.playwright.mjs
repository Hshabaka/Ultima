/* Local or live release: take actual browser pointer input on synthetic, isolated data. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
assert(url.hostname === '127.0.0.1' || url.href === 'https://hshabaka.github.io/Ultima/');
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
const themes = ['light','dark','oled','night'];
const center = async node => { const r = await node.boundingBox(); assert(r); return {x:r.x+r.width/2,y:r.y+r.height/2}; };
async function scenario(width, height, touch, theme, zoom = 100) {
  const ctx = await browser.newContext({ignoreHTTPSErrors:url.hostname === 'hshabaka.github.io',viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce',serviceWorkers:'block'});
  try {
    await ctx.route('**/*', r => r.request().method() === 'GET' && new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort());
    await ctx.addInitScript(({theme,zoom}) => {
      localStorage.setItem('ultima.sync','0'); localStorage.setItem('ultima.autobackup','off');
      localStorage.setItem('ultima.theme',theme); localStorage.setItem('ultima.zoom',String(zoom));
      localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));
    },{theme,zoom});
    const p = await ctx.newPage(), errors = [];
    p.setDefaultTimeout(6000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(url.href);
    await p.locator('.home-composer .abin').waitFor();
    const home = p.locator('#homebtn'), dial = p.locator('.hts-dial');
    const node = name => dial.getByRole('button',{name,exact:true});
    const tabs = () => dial.locator('.hts-choice').evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
    const cdp = touch ? await ctx.newCDPSession(p) : null;
    const dispatch = (type,pt) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[pt]:[]});
    let finger;
    async function slide(node) {
      const to = await center(node), from = finger;
      for (let i=1; i<=7; i++) await dispatch('touchMove',{x:from.x+(to.x-from.x)*i/7,y:from.y+(to.y-from.y)*i/7});
      finger = to;
    }
    const select = n => n.click();
    const shortcuts = async () => {
      if (touch) { finger = await center(home); await dispatch('touchStart',finger); }
      else { await p.mouse.move(5,150); await home.hover(); }
      await dial.waitFor();
    };
    const tree = async () => {
      if (touch) { await slide(node('Tabs')); await node('Work').waitFor(); }
      else { await node('Tabs').hover(); await node('Work').waitFor(); }
    };
    const show = async () => { await shortcuts(); await tree(); };
    const closed = () => dial.waitFor({state:'hidden'});
    const location = async (...parts) => { await p.waitForURL(u => u.hash === (parts.length ? '#/'+parts.join('/') : '')); await closed(); };
    const shot = async key => { if(process.env.SHOTS) await p.screenshot({path:`${process.env.SHOTS}/${width}-${zoom}-${theme}-${key}.png`}); };
    async function separated() {
      const problems = await dial.evaluate(el => {
        const rings = [...el.querySelectorAll('.hts-tool-icon')];
        const labels = [...el.querySelectorAll('.hts-node-label')];
        const mask = el.querySelector('#hts-line-space');
        const gaps = [...mask.querySelectorAll('circle')];
        const labelGaps = [...mask.querySelectorAll('rect[fill=black]')];
        const face = el.querySelector('.hts-face').getBoundingClientRect();
        const visible = [...rings,...labels].map(e => ({rect:e.getBoundingClientRect(),name:e.parentElement.ariaLabel}));
        const intersects = (a,b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
        const failures = [];
        rings.forEach((e,i) => {
          const b=e.getBoundingClientRect(), gap=gaps[i];
          if (Math.abs(+gap.getAttribute('cx')-b.left-b.width/2+face.left)>1 ||
              Math.abs(+gap.getAttribute('cy')-b.top-b.height/2+face.top)>1 || +gap.getAttribute('r')<b.width/2+6) failures.push(`No ring clearance for ${e.parentElement.ariaLabel}`);
        });
        labels.forEach((e,i) => {
          const b=e.getBoundingClientRect(), gap=labelGaps[i];
          if (+gap.getAttribute('x')>b.left-face.left-3 || +gap.getAttribute('y')>b.top-face.top-2 ||
              +gap.getAttribute('width')<b.width+6 || +gap.getAttribute('height')<b.height+4) failures.push(`No label clearance for ${e.parentElement.ariaLabel}`);
        });
        visible.forEach(({rect:a,name},i) => {
          if (a.left<0||a.top<0||a.right>innerWidth||a.bottom>innerHeight) failures.push(`Offscreen: ${name}`);
          visible.slice(i+1).forEach(({rect:b,name:other}) => { if(intersects(a,b)) failures.push(`Overlap: ${name} / ${other}`); });
        });
        return failures;
      });
      assert.deepEqual(problems,[]);
    }
    async function sameDock(expected) {
      const now = await home.boundingBox(); assert(now);
      for (const key of ['x','y','width','height']) assert(Math.abs(now[key]-expected[key])<1,`${key}: ${JSON.stringify(now)} vs ${JSON.stringify(expected)}`);
      assert(width-now.x-now.width >= 12 && width-now.x-now.width < 18);
      assert(height-now.y-now.height >= 15 && height-now.y-now.height < 21);
    }
    await p.evaluate(async () => {
      const U = Ultima;
      await U.data.save('/home-tabs.json', JSON.stringify({v:1,tabs:[
        {id:'nd',name:'Not defined',icon:'hash',order:0},{id:'work',name:'Work',icon:'briefcase',order:1,tint:'teal'},
        {id:'notes',name:'Notes',icon:'book',order:2,tint:'purple'}]}));
      for (const name of ['Next action','Note','Project']) await U.tags.create({name});
      await U.tree.createFromDraft('samplepage',{title:'Example page'});
      await U.home.load();
      U.go('tags');
    });
    await p.locator('.tag-list').waitFor();
    await home.locator('.geo-network[data-corners="7"]').waitFor();
    const resting = await home.boundingBox(); await sameDock(resting);
    const mark = await home.locator('.geo-network').evaluate(e => {window.radialNativeHome=e;return e.outerHTML;});
    await shortcuts();
    assert.deepEqual(await dial.locator('.hts-tool').evaluateAll(es=>es.map(e=>e.dataset.route)),['search','tabs','tasks','graph','tags']);
    assert.equal(await home.locator('.geo-network').evaluate(e=>e===window.radialNativeHome&&e.outerHTML),mark);
    const arc = await Promise.all(['Graph','Tasks','Search','Tags','Tabs'].map(name=>center(node(name))));
    const gaps = arc.slice(1).map((q,i)=>{
      assert(q.x>arc[i].x && q.y<arc[i].y,'shortcut sequence rises toward the right along the arc');
      return Math.hypot(q.x-arc[i].x,q.y-arc[i].y);
    });
    assert(Math.max(...gaps)-Math.min(...gaps)<2,'equal spacing along the shortcut arc');
    await sameDock(resting); await separated(); await shot('shortcuts');
    await tree();
    assert.deepEqual(await tabs(),['Not defined','Work','Notes']);
    for (const name of ['Search','Tasks','Graph','Tags']) assert.equal(await node(name).count(),0);
    await sameDock(resting); await separated(); await shot('tree');
    if (touch) { await slide(node('Work')); await dispatch('touchEnd'); }
    else await node('Work').hover();
    await location('h','work'); await sameDock(resting);
    if (touch) await home.tap(); else await home.click();
    await location(); await p.locator('.home-composer .abin').waitFor(); await sameDock(resting);
    if (touch) { await shortcuts(); await dispatch('touchEnd'); await location(); }
    await shortcuts();
    if (touch) { await slide(node('Graph')); await dispatch('touchEnd'); } else await node('Graph').click();
    await location('graph'); await p.locator('.gcv').waitFor(); await sameDock(resting);
    // Tags stays a direct destination in the main petal fan.
    await shortcuts();
    if (touch) { await slide(node('Tags')); await dispatch('touchEnd'); } else await node('Tags').click();
    await location('tags'); await p.locator('.tag-list').waitFor();
    // Tap/click Tabs in the expanded tree to return to the shortcuts.
    await show();
    if (touch) { await slide(node('Tabs')); await dispatch('touchEnd'); await node('Tabs').tap(); }
    else await node('Tabs').click();
    await node('Tags').waitFor(); await p.keyboard.press('Escape'); await closed();
    if (theme === 'night' && zoom === 100) {
      await p.evaluate(() => Ultima.go('p/samplepage')); await p.locator('.ptitle').waitFor(); await sameDock(resting);
      const sets = p.locator('#sets');
      await p.locator('#signin').click();
      await p.locator('#pop').waitFor();
      await select(p.getByRole('button',{name:'Settings',exact:true}));
      await select(sets.getByRole('button',{name:'View',exact:true}));
      for(let i=1;i<=5;i++) {
        await select(sets.getByRole('button',{name:'+ Add a tab',exact:true}));
        await p.waitForFunction(n => document.querySelectorAll('.home-tab-settings .sttabrow').length===n,3+i);
      }
      await sets.locator('.top .x').click(); await sets.waitFor({state:'hidden'}); await show();
      assert.equal((await tabs()).length,7);
      const hub = await center(node('Tabs')), origin = await center(home);
      const points = await dial.locator('.hts-choice').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};}));
      assert(origin.y-hub.y<82&&origin.y-hub.y>39,'Tabs hub stays near Home level');
      assert(points.every(q=>q.x<hub.x-4 && q.y<hub.y-15));
      for (let i=1;i<points.length;i++) assert(points[i].y>points[i-1].y && points[i].x<points[i-1].x,'tab order follows the upper-left fan');
      for (const pt of points) assert(pt.x>22&&pt.x<width-22&&pt.y>22&&pt.y<height-22);
      await separated(); await shot('overflow');
      if (touch) { await slide(node('More tabs')); await dispatch('touchEnd'); }
      else await node('More tabs').hover();
      await node('Previous tabs').waitFor(); assert.deepEqual(await tabs(),['New tab']); await separated();
      await p.keyboard.press('Escape'); await closed();
      await p.locator('#signin').click();
      await p.locator('#pop').waitFor();
      await select(p.getByRole('button',{name:'Settings',exact:true}));
      await select(sets.getByRole('button',{name:'View',exact:true}));
      await select(sets.getByRole('button',{name:'Delete Notes'}));
      await select(p.getByRole('dialog',{name:'Delete tab',exact:true}).getByRole('button',{name:'Delete',exact:true}));
      await sets.getByRole('button',{name:'Delete Notes'}).waitFor({state:'detached'});
      await sets.locator('.top .x').click(); await sets.waitFor({state:'hidden'}); await show();
      assert.equal(await node('Notes').count(),0); assert.equal(await node('More tabs').count(),0);
      if (touch) { await slide(node('Tabs')); await dispatch('touchEnd'); await node('Tabs').tap(); } else await node('Tabs').click();
      if(touch) await node('Tags').tap(); else await node('Tags').click(); await location('tags'); await p.locator('.tag-list').waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',theme,`${width}x${height}`,touch?'touch':'mouse',`${zoom}%`);
  } finally { await ctx.close(); }
}
try {
  const cases = themes.flatMap(t => [[390,844,true,t],[1280,820,false,t]]).concat([[320,640,true,'dark',150],[844,390,true,'oled'],[900,720,false,'light',150]]);
  for (const c of cases) { if (!process.env.CASE || c.join('-').includes(process.env.CASE)) await scenario(...c); }
} finally { await browser.close(); }
