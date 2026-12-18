/* Ultima date/time picker checks (Playwright): B07 (panel + Done reachable at every
   screen edge, narrow width and 150% zoom), B24 (panel closes on page change / Back,
   without leaving focus in the removed panel), B25 (keyboard time entry rejects
   invalid values such as 25:99; double-confirm finishes/saves once).
   Synthetic anchors and state only; never a real account or real data. Not served.
   Run locally:
     python3 -m http.server 8901     # from the repository root
     node build/datetime.playwright.mjs
   SHOTS=/tmp also saves screenshots. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = (process.env.BASE || 'http://127.0.0.1:8901').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || '';
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });

async function page(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', isMobile: w <= 440, hasTouch: w <= 440 });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === new URL(BASE).origin ? r.continue() : r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => { throw e; });
  await p.goto(BASE + '/');
  await p.waitForFunction(() => window.Ultima && Ultima.datepick && Ultima.clock);
  return [ctx, p];
}

/* Open the picker from a synthetic anchor pinned to a screen edge; report geometry. */
function openAt(p, pos, zoom) {
  return p.evaluate(({ pos, zoom }) => {
    document.documentElement.style.zoom = zoom || '';
    document.querySelectorAll('.probe-anchor').forEach(e => e.remove());
    const a = document.createElement('button');
    a.className = 'probe-anchor'; a.textContent = 'Date';
    a.style.cssText = 'position:fixed;z-index:10;width:90px;height:36px;' + pos;
    document.body.appendChild(a);
    window.__changes = []; window.__closes = 0;
    Ultima.datepick.open(a, { d: '2026-12-20', t: '09:30', rem: true, rep: '1:week' },
      s => window.__changes.push({ ...s }), () => window.__closes++);
    const box = document.querySelector('.dpanel'), done = box.querySelector('.ddone');
    const br = box.getBoundingClientRect(), dr = done.getBoundingClientRect();
    return {
      panel: { l: br.left, t: br.top, r: br.right, b: br.bottom },
      done: { l: dr.left, t: dr.top, r: dr.right, b: dr.bottom },
      vw: innerWidth, vh: innerHeight,
      scrollW: box.scrollWidth, clientW: box.clientWidth
    };
  }, { pos, zoom });
}

function assertReachable(name, g) {
  assert.ok(g.panel.l >= 0 && g.panel.t >= 0 && g.panel.r <= g.vw && g.panel.b <= g.vh,
    `${name}: panel inside viewport ${JSON.stringify(g)}`);
  assert.ok(g.done.l >= g.panel.l && g.done.t >= g.panel.t && g.done.r <= g.panel.r && g.done.b <= g.panel.b,
    `${name}: Done inside panel ${JSON.stringify(g)}`);
  assert.ok(g.done.t >= 0 && g.done.b <= g.vh && g.done.l >= 0 && g.done.r <= g.vw,
    `${name}: Done inside viewport ${JSON.stringify(g)}`);
  assert.ok(g.scrollW <= g.clientW + 1, `${name}: no horizontal clipping ${JSON.stringify(g)}`);
}

/* B07: every desktop edge, mobile, narrow + zoom/enlarged, desktop zoom at the bottom. */
for (const [name, pos] of [['bottom-right', 'bottom:8px;right:8px'], ['bottom-left', 'bottom:8px;left:8px'],
  ['top-right', 'top:8px;right:8px'], ['top-left', 'top:8px;left:8px']]) {
  const [ctx, p] = await page(900, 600);
  assertReachable('edge-' + name, await openAt(p, pos));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/datetime-edge-${name}.png` });
  await ctx.close();
}
for (const [name, w, h, zoom] of [['mobile', 360, 640, ''], ['mobile-zoom150', 360, 640, '1.5'],
  ['narrow-short-zoom150', 320, 480, '1.5'], ['desktop-zoom150-bottom', 900, 600, '1.5']]) {
  const [ctx, p] = await page(w, h);
  assertReachable(name, await openAt(p, 'bottom:8px;right:8px', zoom));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/datetime-${name}.png` });
  await ctx.close();
}

/* B07: shrinking the window while open re-fits the panel instead of stranding Done. */
{
  const [ctx, p] = await page(900, 700);
  await openAt(p, 'bottom:8px;right:8px');
  await p.setViewportSize({ width: 640, height: 420 });
  await p.waitForTimeout(200);
  const g = await p.evaluate(() => {
    const box = document.querySelector('.dpanel'), done = box.querySelector('.ddone');
    const br = box.getBoundingClientRect(), dr = done.getBoundingClientRect();
    return { panel: { l: br.left, t: br.top, r: br.right, b: br.bottom },
      done: { l: dr.left, t: dr.top, r: dr.right, b: dr.bottom },
      vw: innerWidth, vh: innerHeight, scrollW: box.scrollWidth, clientW: box.clientWidth };
  });
  assertReachable('resize-while-open', g);
  await ctx.close();
}

/* B24: hash change and browser Back both close the panel; focus is not left inside it. */
{
  const [ctx, p] = await page(900, 600);
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.waitForTimeout(300);
  await openAt(p, 'top:80px;left:80px');
  await p.evaluate(() => { document.querySelector('.ddone').focus(); location.hash = '#/tasks'; });
  await p.waitForTimeout(500);
  let r = await p.evaluate(() => ({ panel: !!document.querySelector('.dpanel'),
    activeInPanel: !!document.querySelector('.dpanel')?.contains(document.activeElement),
    active: document.activeElement?.className, closes: window.__closes }));
  assert.equal(r.panel, false, 'hashchange closes the panel');
  assert.equal(r.activeInPanel, false, 'focus not left in removed panel');
  assert.equal(r.closes, 1, 'onClose ran once');
  /* A further navigation must not re-fire the removed listeners. */
  await p.evaluate(() => { location.hash = '#/home'; });
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => window.__closes), 1, 'no dangling nav listener');
  /* Reopen, then Back. */
  await p.evaluate(() => { location.hash = '#/tasks'; });
  await p.waitForTimeout(300);
  await openAt(p, 'top:80px;left:80px');
  await p.goBack();
  await p.waitForTimeout(500);
  r = await p.evaluate(() => ({ panel: !!document.querySelector('.dpanel'), closes: window.__closes }));
  assert.equal(r.panel, false, 'Back closes the panel');
  assert.equal(r.closes, 1, 'Back onClose ran once');
  await ctx.close();
}

/* B25: keyboard entry, invalid rejection, double-confirm. */
{
  const [ctx, p] = await page(900, 700);
  await openAt(p, 'top:60px;left:60px');
  await p.click('.dtime');
  await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => document.querySelector('.tc-h').tagName), 'INPUT', 'hour is keyboard-editable');
  assert.equal(await p.evaluate(() => document.querySelector('.tc-m').tagName), 'INPUT', 'minutes are keyboard-editable');
  /* Arrow keys adjust. */
  await p.focus('.tc-m');
  await p.keyboard.press('ArrowUp');
  assert.equal(await p.inputValue('.tc-m'), '31', 'ArrowUp adds a minute');
  await p.keyboard.press('ArrowDown');
  assert.equal(await p.inputValue('.tc-m'), '30', 'ArrowDown removes a minute');
  /* 25 and 99 are rejected and marked; OK then saves nothing and stays open. */
  await p.fill('.tc-h', '25');
  await p.fill('.tc-m', '99');
  await p.keyboard.press('Enter');
  let r = await p.evaluate(() => ({ h: document.querySelector('.tc-h').value,
    m: document.querySelector('.tc-m').value,
    hInvalid: document.querySelector('.tc-h').getAttribute('aria-invalid'),
    mInvalid: document.querySelector('.tc-m').getAttribute('aria-invalid') }));
  assert.deepEqual(r, { h: '25', m: '99', hInvalid: 'true', mInvalid: 'true' }, '25:99 marked invalid');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/datetime-clock-invalid.png` });
  await p.click('.tc-foot .ddone');
  await p.waitForTimeout(200);
  r = await p.evaluate(() => ({ saves: window.__changes.length, clock: !!document.querySelector('.tc-face') }));
  assert.deepEqual(r, { saves: 0, clock: true }, 'OK with invalid time saves nothing and stays open');
  /* Fix both values; a double OK then saves exactly once, with the typed time. */
  await p.fill('.tc-h', '11');
  await p.fill('.tc-m', '45');
  await p.keyboard.press('Enter');
  r = await p.evaluate(() => {
    const ok = document.querySelector('.tc-foot .ddone');
    ok.click(); ok.click();
    return { saves: window.__changes.length, last: window.__changes[window.__changes.length - 1] || null };
  });
  assert.equal(r.saves, 1, 'double OK saves once');
  assert.equal(r.last.t, '11:45', 'typed time is the saved time');
  await ctx.close();
}

/* B25: an invalid seed time never comes back out; double Done closes once. */
{
  const [ctx, p] = await page(900, 700);
  const r = await p.evaluate(() => {
    const box = document.createElement('div');
    box.className = 'dpanel'; document.body.appendChild(box);
    const done = [];
    Ultima.clock.open(box, '25:99', v => done.push(v));
    const ok = [...box.querySelectorAll('button')].find(e => e.textContent === 'OK');
    ok.click(); ok.click();
    box.remove();
    return done;
  });
  assert.deepEqual(r, ['09:00'], '25:99 seed falls back, double OK finishes once');
  await openAt(p, 'top:60px;left:60px');
  const d = await p.evaluate(() => {
    const done = document.querySelector('.ddone');
    done.click(); done.click();
    return { closes: window.__closes, panel: !!document.querySelector('.dpanel') };
  });
  assert.deepEqual(d, { closes: 1, panel: false }, 'double Done closes once');
  await ctx.close();
}

await browser.close();
console.log('datetime: all B07/B24/B25 checks passed');
