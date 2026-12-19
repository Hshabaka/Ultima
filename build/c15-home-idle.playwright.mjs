/* C15: Home icon animation loop must idle to ~zero calls when it should stop
   (keyboard open, dialog open, actual Alerts window open from the bell,
   signed out, tab hidden, window unfocused, reduced motion) and resume
   smoothly when Home is visible and active.
   Synthetic sign-in only; counts every rAF callback plus attribute writes
   inside #homebtn (the loop's paint) over a 1s window per state.
   Keyboard is simulated with the app's own signal: body.kbopen, which
   outline-editor toggles from visualViewport when a field is focused
   (headless Chromium has no on-screen keyboard to shrink the viewport). */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const results = {};

async function boot(width, { signedIn = true, reducedMotion = 'no-preference' } = {}) {
  const touch = width < 600;
  const ctx = await browser.newContext({ viewport: { width, height: 823 }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block', reducedMotion });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.addInitScript(signedIn => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    if (signedIn) localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    window.__rafCalls = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(t => { window.__rafCalls++; cb(t); });
  }, signedIn);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base.href);
  await page.locator('#homebtn .geo-network').waitFor();
  await page.evaluate(() => {
    window.__paintWrites = 0;
    new MutationObserver(ms => { window.__paintWrites += ms.length; })
      .observe(document.getElementById('homebtn'), { attributes: true, subtree: true });
  });
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}

async function measure(page, label) {
  await page.waitForTimeout(250); /* let the state change settle */
  const m = await page.evaluate(async () => {
    const raf0 = window.__rafCalls, paint0 = window.__paintWrites;
    await new Promise(r => setTimeout(r, 1000));
    return { raf: window.__rafCalls - raf0, paint: window.__paintWrites - paint0 };
  });
  results[label] = m;
  console.log(`${label}: rAF=${m.raf}/s paintWrites=${m.paint}/s`);
  return m;
}

try {
  for (const width of [1280, 390]) {
    const tag = width === 1280 ? 'desktop1280' : 'mobile390';
    const { ctx, page, errors } = await boot(width);
    await measure(page, `${tag} active`);
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.id = 'c15-kb'; document.body.appendChild(input); input.focus();
    });
    await page.waitForTimeout(400); /* focus scroll settles; place() would clear kbopen */
    await page.evaluate(() => document.body.classList.add('kbopen'));
    await measure(page, `${tag} keyboard-open`);
    await page.evaluate(() => { document.body.classList.remove('kbopen'); document.getElementById('c15-kb').remove(); });
    await measure(page, `${tag} keyboard-closed-resume`);
    await page.evaluate(() => {
      const d = document.createElement('div'); d.textContent = 'C15 synthetic dialog';
      Ultima.modal.open('C15', d);
    });
    await measure(page, `${tag} dialog-open`);
    await page.evaluate(() => Ultima.modal.close());
    await measure(page, `${tag} dialog-closed-resume`);
    /* Actual Alerts window: open via the bell button, close via its × —
       not a synthetic modal. The panel is #alp, appended by alerts.js. */
    await page.locator('#bellbtn').click();
    await page.locator('#alp').waitFor();
    assert.equal(await page.locator('#bellbtn').getAttribute('aria-expanded'), 'true', `${tag} bell expanded while Alerts open`);
    await measure(page, `${tag} alerts-open`);
    await page.locator('#alp .alx[aria-label="Close"]').click();
    await page.locator('#alp').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#bellbtn').getAttribute('aria-expanded'), 'false', `${tag} bell collapsed after Alerts close`);
    await measure(page, `${tag} alerts-closed-resume`);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await measure(page, `${tag} tab-hidden`);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await measure(page, `${tag} tab-visible-resume`);
    await page.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event('blur')); });
    await measure(page, `${tag} window-unfocused`);
    await page.evaluate(() => { delete document.hasFocus; window.dispatchEvent(new Event('focus')); });
    await measure(page, `${tag} window-focused-resume`);
    await page.evaluate(() => {
      localStorage.removeItem('ultima.od.token');
      document.getElementById('signin').classList.remove('on');
    });
    await measure(page, `${tag} after-logout`);
    assert.deepEqual(errors, [], `${tag} page errors`);
    await ctx.close();

    const out = await boot(width, { signedIn: false });
    await measure(out.page, `${tag} signed-out-startup`);
    assert.ok(await out.page.locator('#homebtn .geo-network').count(), 'startup graph still painted');
    assert.deepEqual(out.errors, [], `${tag} signed-out page errors`);
    await out.ctx.close();

    const rm = await boot(width, { reducedMotion: 'reduce' });
    await measure(rm.page, `${tag} reduced-motion`);
    assert.ok(await rm.page.locator('#homebtn .geo-network').count(), 'reduced-motion graph still painted');
    assert.deepEqual(rm.errors, [], `${tag} reduced-motion page errors`);
    await rm.ctx.close();
  }

  for (const [label, m] of Object.entries(results)) {
    if (/active|resume/.test(label)) {
      assert.ok(m.raf >= 20, `${label}: loop should run, got rAF=${m.raf}`);
      assert.ok(m.paint > 20, `${label}: loop should paint, got paint=${m.paint}`);
    } else {
      assert.ok(m.raf <= 2, `${label}: loop should idle, got rAF=${m.raf}`);
      assert.ok(m.paint <= 2, `${label}: loop should not paint, got paint=${m.paint}`);
    }
  }
  console.log('C15 home idle: all states pass');
} finally {
  await browser.close();
}
