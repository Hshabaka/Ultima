/* C16 accessibility fix checks: named account dialog, aria-expanded,
   dir=auto on user text, 44px header/popover/tab targets, >=24px hit areas
   for the small outline row controls. Synthetic local data only; providers
   are blocked. Run from the repo root:
     node build/c16-accessibility.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

let base = process.env.BASE || '';
let server = null;
if (!base) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p === '/') p = '/index.html';
      const file = join(root, normalize(p));
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ['--ignore-certificate-errors'] });
async function boot(width, height, touch) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === new URL(base).origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.locator('#signin.on').waitFor();
  await page.evaluate(async () => {
    await Ultima.tags.create({ name: 'Tasks', task: true });
    await Ultima.tree.createFromDraft('c16-task', { title: 'Project', cb: 1 });
    await Ultima.tree.createFromDraft('c16-child', { title: 'مشروع Ultima — خطة 2026', parent: 'c16-task', cb: 1 });
    await Ultima.tree.createFromDraft('c16-grand', { title: 'Call أحمد at 09:30', parent: 'c16-child' });
  });
  await page.goto(new URL('#/p/c16-task', base).href);
  await page.locator('.oline .cbx').first().waitFor();
  return { ctx, page, errors };
}
const rect = (page, sel) => page.locator(sel).first().evaluate(el => {
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
});
/* Actual hit area: probe just outside the border box where the extension is. */
const hit = (page, sel, dx, dy) => page.locator(sel).first().evaluate((el, [dx, dy]) => {
  const r = el.getBoundingClientRect();
  const x = dx < 0 ? r.left + dx : dx > 0 ? r.right + dx : r.left + r.width / 2;
  const y = dy < 0 ? r.top + dy : dy > 0 ? r.bottom + dy : r.top + r.height / 2;
  const t = document.elementFromPoint(x, y);
  return t === el || el.contains(t);
}, [dx, dy]);

for (const [w, h, touch, label] of [[390, 844, true, 'mobile390'], [320, 700, true, 'mobile320'], [1280, 800, false, 'desktop1280']]) {
  const { ctx, page, errors } = await boot(w, h, touch);
  for (const sel of ['#signin', '#bellbtn']) {
    const r = await rect(page, sel);
    assert(r.w >= 44 && r.h >= 44, `${label} ${sel} ${r.w}x${r.h} < 44`);
    console.log(label, sel, `${r.w}x${r.h}`);
  }
  const home = await rect(page, '#homebtn');
  assert(home.w >= 44 && home.h >= 44, `${label} #homebtn ${home.w}x${home.h}`);
  console.log(label, '#homebtn', `${home.w}x${home.h}`);

  /* Account dialog: named, not modal (outside click closes it), expanded syncs. */
  assert.equal(await page.locator('#signin').getAttribute('aria-expanded'), 'false');
  await page.locator('#signin').click();
  await page.locator('#pop:not([hidden])').waitFor();
  assert.equal(await page.locator('#signin').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#pop').getAttribute('aria-modal'), null);
  const snap = await page.locator('body').ariaSnapshot();
  assert(/- dialog "Account"/.test(snap), `${label} pop dialog unnamed:\n${snap.split('\n').filter(l => l.includes('dialog')).join('\n')}`);
  const ib = await rect(page, '#pop .ib');
  assert(ib.w >= 44 && ib.h >= 44, `${label} #pop .ib ${ib.w}x${ib.h}`);
  console.log(label, '#pop dialog "Account", .ib', `${ib.w}x${ib.h}`);
  await page.mouse.click(8, h - 120);
  await page.waitForFunction(() => document.getElementById('pop').hidden);
  assert.equal(await page.locator('#signin').getAttribute('aria-expanded'), 'false');

  /* Row controls: border box stays small, hit area reaches 24. */
  for (const [sel, dx, dy] of [['.oline .bul', -0.5, 0], ['.oline .arrowbtn:not(.none)', 0.5, 0], ['.oline .cbx', 0, -1.5], ['.oline .cbx', -1.5, 0]]) {
    const r = await rect(page, sel);
    assert(await hit(page, sel, dx, dy), `${label} ${sel} hit extension (${dx},${dy}) misses; rect ${r.w}x${r.h}`);
    console.log(label, sel, `rect ${r.w}x${r.h}`, `hit@${dx},${dy} ok`);
  }
  const sd = page.locator('.oline .seldot');
  if (await sd.count()) {
    const r = await rect(page, '.oline .seldot');
    assert(await hit(page, '.oline .seldot', 0.5, 0), `${label} seldot hit extension misses`);
    console.log(label, '.oline .seldot', `rect ${r.w}x${r.h}`, 'hit@0.5,0 ok');
  }

  /* dir=auto: Arabic line text computes rtl, frame stays English. */
  const ta = page.locator('.oline textarea.ltxt').first();
  assert.equal(await ta.getAttribute('dir'), 'auto');
  assert.equal(await ta.evaluate(el => getComputedStyle(el).direction), 'rtl');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await page.locator('#pathbox .pseg').first().getAttribute('dir'), 'auto');
  console.log(label, 'dir=auto outline+path ok, html lang=en');
  assert.deepEqual(errors, [], `${label} pageerrors`);
  await ctx.close();
}

/* Tag page view tabs keep their names when labels hide on narrow screens. */
{
  const { ctx, page, errors } = await boot(390, 844, true);
  await page.goto(new URL('#/tags', base).href);
  await page.locator('.tag-grid .hrow').first().click();
  await page.locator('.vtab').first().waitFor();
  const tabs = await page.locator('.vtab').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { name: el.getAttribute('aria-label'), h: Math.round(r.height) };
  }));
  assert(tabs.length >= 2 && tabs.every(t => t.name), `vtab names ${JSON.stringify(tabs)}`);
  assert(tabs.every(t => t.h >= 44), `vtab heights ${JSON.stringify(tabs)}`);
  const snap = await page.locator('body').ariaSnapshot();
  assert(!/^\s*- button\s*$/m.test(snap), 'unnamed button on tag page mobile');
  console.log('mobile390 vtabs', JSON.stringify(tabs));
  assert.deepEqual(errors, []);
  await ctx.close();
}

await browser.close();
if (server) server.close();
console.log('C16 accessibility: all checks passed');
