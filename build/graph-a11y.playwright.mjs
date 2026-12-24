/* Graph accessibility checks (B20 reduced motion, B21 keyboard/screen reader).
   Synthetic local data only; providers are blocked. Run from the repo root:
     node build/graph-a11y.playwright.mjs
   Serves the repo itself unless BASE points at an already-running server.
   SHOTS=/path/to/dir also writes screenshots there. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHOTS = process.env.SHOTS || '';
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
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png') }); };

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ['--ignore-certificate-errors'] });
async function boot(reducedMotion) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block', reducedMotion });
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
  await page.locator('#dock-composer').waitFor();
  await page.evaluate(async () => {
    const seed = [
      ['project-demo', 'Project notes', null], ['agenda-demo', 'Agenda', 'project-demo'],
      ['meeting-demo', 'Meeting notes', 'project-demo'], ['next-demo', 'Next steps', 'project-demo'],
      ['alpha-demo', 'Alpha page', null], ['beta-demo', 'Beta page', 'alpha-demo'],
      ['gamma-demo', 'Gamma page', 'alpha-demo'], ['delta-demo', 'Delta page', null],
      ['epsilon-demo', 'Epsilon page', 'delta-demo'], ['zeta-demo', 'Zeta page', 'delta-demo'],
    ];
    for (const [id, title, parent] of seed) await Ultima.tree.createFromDraft(id, parent ? { title, parent } : { title });
  });
  await page.goto(new URL('#/graph', base).href);
  await page.locator('canvas.gcv').waitFor();
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas.gcv');
    return c && c.width > 100 && !document.querySelector('.gcap:not([hidden])');
  });
  return { ctx, page, errors };
}
const canvasHash = page => page.evaluate(() => {
  const c = document.querySelector('canvas.gcv');
  const s = c.toDataURL();
  let h = 0; for (let i = 0; i < s.length; i += 97) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h + ':' + s.length;
});

/* B20: with reduced motion the settled graph must not keep moving by itself,
   while direct mouse drag (pan) and wheel zoom still work. */
{
  const { ctx, page, errors } = await boot('reduce');
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  await page.waitForTimeout(350);
  const a = await canvasHash(page);
  await shot(page, 'graph-reduced-motion');
  await page.waitForTimeout(900);
  const b = await canvasHash(page);
  assert.equal(b, a, 'reduced motion: canvas pixels must stay still without input');
  /* Dragging a dot itself also works, and letting go starts no coasting/spring motion:
     find a dot by sweeping synthetic hovers until the cursor turns to a pointer. */
  const dot = await page.evaluate(() => {
    const c = document.querySelector('canvas.gcv'), r = c.getBoundingClientRect();
    for (let y = 30; y < r.height - 30; y += 6) for (let x = 30; x < r.width - 30; x += 6) {
      c.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + x, clientY: r.top + y, pointerType: 'mouse', buttons: 0 }));
      if (c.style.cursor === 'pointer') return { x: r.left + x, y: r.top + y };
    }
    return null;
  });
  assert(dot, 'hover sweep finds a dot to drag');
  const beforeDrag = await canvasHash(page);
  await page.mouse.move(dot.x, dot.y);
  await page.mouse.down();
  await page.mouse.move(dot.x + 130, dot.y + 90, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const afterDrag = await canvasHash(page);
  assert.notEqual(afterDrag, beforeDrag, 'reduced motion: dragging a dot moves it');
  await page.waitForTimeout(700);
  assert.equal(await canvasHash(page), afterDrag, 'reduced motion: no coasting or spring-back after release');
  const box = await page.locator('canvas.gcv').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 190, box.y + 150, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  const c = await canvasHash(page);
  assert.notEqual(c, afterDrag, 'reduced motion: mouse drag still pans the graph');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(120);
  assert.notEqual(await canvasHash(page), c, 'reduced motion: wheel zoom still works');
  await shot(page, 'graph-reduced-motion-dragged');
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('PASS B20 reduced motion still, drag+zoom work');
}

/* B21: canvas has a role/name, Tab reaches it, arrows and ] move the selection
   (announced in the live region), Enter opens the selected node. */
{
  const { ctx, page, errors } = await boot('no-preference');
  const cv = page.locator('canvas.gcv');
  assert.equal(await cv.getAttribute('role'), 'application', 'graph canvas role');
  assert.match(await cv.getAttribute('aria-label') || '', /Graph/, 'graph canvas accessible name');
  assert.equal(await cv.getAttribute('tabindex'), '0', 'graph canvas is in the tab order');
  let focused = false;
  for (let i = 0; i < 40 && !focused; i++) {
    await page.keyboard.press('Tab');
    focused = await page.evaluate(() => document.activeElement?.classList.contains('gcv'));
  }
  assert(focused, 'Tab alone reaches the graph canvas');
  const live = page.locator('.glive');
  await page.waitForFunction(() => document.querySelector('.glive')?.textContent.length > 0);
  const first = await live.textContent();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(60);
  const moved = await live.textContent();
  assert.notEqual(moved, first, 'ArrowRight moves the keyboard selection: ' + first + ' -> ' + moved);
  for (let i = 0; i < 40 && !(await live.textContent()).includes('Project notes'); i++) {
    await page.keyboard.press(']');
    await page.waitForTimeout(30);
  }
  assert.match(await live.textContent(), /Project notes/, 'keyboard selection reaches Project notes');
  await shot(page, 'graph-keyboard-selected');
  const zoomBefore = await canvasHash(page);
  await page.keyboard.press('+');
  await page.waitForTimeout(500);
  assert.notEqual(await canvasHash(page), zoomBefore, 'keyboard + zooms');
  await page.keyboard.press('0');
  await page.waitForTimeout(500);
  const totalOf = async () => Number((await live.textContent()).match(/of (\d+)/)[1]);
  const allTotal = await totalOf();
  await page.keyboard.press('i');
  await page.waitForTimeout(500);
  assert(await totalOf() < allTotal, 'keyboard i isolates the selected node');
  await shot(page, 'graph-keyboard-isolated');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  assert.equal(await totalOf(), allTotal, 'Escape clears keyboard isolation');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/#/p/project-demo');
  await page.locator('.ptitle').waitFor();
  assert.equal(await page.locator('#pathbox .ptitle').inputValue(), 'Project notes');
  await shot(page, 'graph-keyboard-opened');
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('PASS B21 keyboard reaches and opens a node');
}

await browser.close();
if (server) server.close();
console.log('PASS graph-a11y');
