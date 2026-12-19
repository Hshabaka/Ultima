/* Local regression using a synthetic browser profile and fake provider responses. Never contacts Microsoft or Dropbox.
   Run from the repo with a local HTTP server: node build/onedrive-countdown.playwright.mjs */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = new URL(process.env.BASE || 'http://localhost:8901/');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Local app only');
const shots = process.env.SHOTS;
const token = 'ultima.od.token';
const start = new Date('2026-12-11T09:30:00+03:00');
const day = 86400000, minute = 60000;
const clock = '#od-clock-ring';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const errors = [];

async function profile({ viewport = { width: 390, height: 760 }, reducedMotion = 'no-preference', theme = 'light', reject = false, unidentified = false } = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion, timezoneId: 'Asia/Riyadh', serviceWorkers: 'block' });
  const calls = [];
  let pending;
  let holdRefresh = false;
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === base.origin) return route.continue();
    if (url.hostname === 'login.microsoftonline.com' && url.pathname.endsWith('/authorize')) {
      return route.fulfill({ status: 302, headers: { Location: new URL('?code=test-renewal&state=' + encodeURIComponent(url.searchParams.get('state')), base).href } });
    }
    if (url.hostname === 'login.microsoftonline.com' && url.pathname.endsWith('/token')) {
      const grant = new URLSearchParams(route.request().postData()).get('grant_type');
      calls.push(grant);
      if (grant === 'refresh_token' && holdRefresh) await new Promise(resolve => { pending = resolve; });
      if (reject) return route.fulfill({ status: 400, body: '{}' });
      const reply = { access_token: 'test-access-' + calls.length, refresh_token: 'test-refresh-' + calls.length, expires_in: 3600 };
      if (grant === 'authorization_code' && !unidentified) {
        // Local identity-only fixture. All auth and Graph requests are intercepted.
        reply.id_token = 'fixture.' + Buffer.from(JSON.stringify({sub:'onedrive-test',name:'Demo',email:'onedrive@example.test'})).toString('base64url') + '.fixture';
      }
      return route.fulfill({ json: reply });
    }
    if (url.hostname === 'graph.microsoft.com' && url.pathname.endsWith('/delta')) {
      return route.fulfill({ json: { value: [], '@odata.deltaLink': url.href } });
    }
    if (url.hostname === 'api.dropboxapi.com' && url.pathname.endsWith('/users/get_current_account')) {
      return route.fulfill({ json: { email: 'test@example.com' } });
    }
    return route.abort();
  });
  await ctx.addInitScript(({ theme, origin }) => {
    if (location.origin !== origin) return;
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.theme', theme);
  }, { theme, origin: base.origin });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.install({ time: start });
  const before = new Date(start.getTime() + 1000);
  await page.clock.pauseAt(before);
  return { ctx, page, calls, hold: () => { holdRefresh = true; }, release: () => pending?.() };
}
async function enter(p, local, url = base.href) {
  await p.addInitScript(({ local, origin }) => {
    if (location.origin !== origin) return;
    if (sessionStorage.getItem('countdown-test-initialized')) return;
    sessionStorage.setItem('countdown-test-initialized', '1');
    for (const [k, v] of Object.entries(local)) {
      const inTab = k.endsWith('.pkce');
      (inTab ? sessionStorage : localStorage).setItem(k, JSON.stringify(v));
    }
  }, { local, origin: base.origin });
  await p.goto(url);
  await p.locator('#signin[aria-label]:not([aria-label="Sign in"])').waitFor();
}
const info = p => p.evaluate(() => window.Ultima.odAuth.renewalEstimate());
const click = (p, selector) => p.locator(selector).click({ force: true });
const visible = async (p, selector) => assert.equal(await p.locator(selector).isVisible(), true, selector);
const text = p => p.locator('#pop .od-renewal span').textContent();

try {
  /* Real app callback path, mocked OAuth. Teal arc shrinks, goes red exactly at 5m, then stops pulsing. */
  {
    const { ctx, page: p, calls } = await profile();
    await enter(p, { 'ultima.od.pkce': { v: 'test-verifier', s: 'test-state' } }, new URL('?code=test-code&state=test-state', base).href);
    await p.waitForSelector('#signin.od-timed', { state: 'attached' });
    const estimate = await info(p);
    assert.equal(estimate.end - estimate.start, day);
    assert.deepEqual(calls, ['authorization_code']);
    await p.clock.fastForward(12 * 60 * minute);
    await click(p, '#signin');
    assert.match(await text(p), /12 Dec 26, 9:30 AM \(12h left\)/);
    assert.equal(await p.locator(clock + ' .remaining').getAttribute('stroke-dasharray'), '50.000 100');
    assert.equal(await p.locator('#signin').evaluate(n => getComputedStyle(n).borderColor), 'rgba(0, 0, 0, 0)');
    if (shots) await p.screenshot({ path: shots + '/ultima-onedrive-normal-mobile.png' });
    await p.evaluate(() => window.Ultima.odAuth.token(true));
    assert.deepEqual(await info(p), estimate);
    assert.deepEqual(calls, ['authorization_code', 'refresh_token']);
    await p.reload();
    assert.deepEqual(await info(p), estimate);
    await click(p, '#signin');
    await p.clock.fastForward(12 * 60 * minute - 5 * minute - 1);
    assert.equal(await p.locator('#signin.od-warning').count(), 0);
    await p.clock.runFor(1);
    assert.equal(await p.locator('#signin.od-warning.od-soon').count(), 1);
    assert.match(await text(p), /\(5m left\)/);
    await visible(p, '#pop .od-renewal button');
    if (shots) await p.screenshot({ path: shots + '/ultima-onedrive-warning-mobile.png' });
    await p.clock.fastForward(5 * minute);
    assert.equal(await p.locator('#signin.od-warning:not(.od-soon)').count(), 1);
    assert.match(await text(p), /may need to sign in again.*Estimated renewal time was/);
    assert.deepEqual(calls, ['authorization_code', 'refresh_token'], 'clock never contacts provider');
    await ctx.close();
  }
  /* Older sessions have no timer; refresh doesn't invent one; Dropbox does not inherit it. */
  {
    const { ctx, page: p } = await profile();
    const legacy = { access: 'test-od', refresh: 'test-r', exp: start.getTime() + 3600000 };
    await enter(p, { [token]: legacy, 'ultima.dbx.token': legacy });
    assert.equal(await info(p), null);
    assert.equal(await p.locator('#signin.od-timed').count(), 0);
    await click(p, '#signin');
    assert.match(await text(p), /No OneDrive estimate yet/);
    await p.evaluate(async () => { await window.Ultima.odAuth.token(true); });
    assert.equal(await info(p), null);
    const second = await ctx.newPage();
    await second.goto(base.href);
    await second.evaluate(() => window.Ultima.odAuth.logout());
    await p.waitForSelector('#pop .od-renewal', { state: 'detached' });
    assert.equal(await p.locator('#signin.on:not(.od-timed)').count(), 1);
    assert.equal(await p.locator('#pop [aria-label="Dropbox: connected"]').count(), 1);
    await ctx.close();
  }
  /* Confirmed provider rejection takes precedence over an apparently healthy estimate. Reduced motion is static. */
  {
    const { ctx, page: p } = await profile({ viewport: { width: 320, height: 700 }, theme: 'oled', reducedMotion: 'reduce', reject: true });
    const old = { access: 'test-od', refresh: 'test-r', exp: 1, signedInAt: start.getTime() - day + 4 * minute };
    await enter(p, { [token]: old });
    await p.waitForSelector('#signin.od-soon', { state: 'attached' });
    assert.equal(await p.locator(clock).evaluate(n => getComputedStyle(n).animationName), 'none');
    await click(p, '#signin');
    if (shots) await p.screenshot({ path: shots + '/ultima-onedrive-warning-oled.png' });
    await p.evaluate(() => window.Ultima.runSync(true));
    assert.match(await text(p), /OneDrive needs sign-in again/);
    await visible(p, '#pop [aria-label="OneDrive: needs sign-in"]');
    assert.equal(await p.locator('#signin').getAttribute('aria-label'), 'Account: OneDrive needs sign-in');
    await ctx.close();
  }
  /* Sign-in again is allowed with committed dirty edits and queued bytes, without clearing either.
     It is held while the microphone is pending and until a debounced outliner edit is saved. */
  {
    const { ctx, page: p, calls } = await profile();
    const recording = 'data:audio/webm;base64,dGVzdC1yZWNvcmRpbmctYnl0ZXM=';
    const nodeId = 'countdown-test-pending';
    const old = { access: 'test-od', refresh: 'test-r', exp: start.getTime() + minute, signedInAt: start.getTime() - day + 4 * minute };
    await enter(p, { [token]: old });
    await p.evaluate(async ({ nodeId, recording }) => {
      const U = window.Ultima;
      await U.tree.create({ id: nodeId, title: 'Saved on this device' });
      await U.store.addQueue({ nid: nodeId, data: recording });
      await U.refresh();
    }, { nodeId, recording });
    /* Compact Home does not mount saved lines. Use the visible full tab so the
       renewal check exercises an editor a signed-in user can actually reach. */
    await p.goto(new URL('#/h/nd', base).href);
    const outline = p.locator('.oitem[data-id="' + nodeId + '"] .ltxt');
    await outline.waitFor({ state: 'visible' });
    await click(p, '#signin');
    await p.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => new Promise((_, reject) => { window.stopTestRequest = reject; });
      window.Ultima.record.start({ id: 'test-mic' }, { fail() {}, redraw() {} });
    });
    await click(p, '#pop .od-renewal button');
    assert.match(await text(p), /Stop the recording/);
    assert.deepEqual(calls, []);
    await p.evaluate(() => window.stopTestRequest());

    /* Programmatic input/click avoid advancing the fake browser clock and keep the edit within its debounce. */
    await outline.evaluate(ta => {
      ta.value = 'Edited just before signing in again';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const [reauth] = await Promise.all([p.waitForRequest(r => new URL(r.url()).pathname.endsWith('/authorize')), click(p, '#pop .od-renewal button')]);
    assert.equal(new URL(reauth.url()).hostname, 'login.microsoftonline.com');
    assert.equal(new URL(reauth.url()).searchParams.get('response_type'), 'code');
    await p.locator('#signin[aria-label="Account, connected"]').waitFor();
    assert.deepEqual(calls, ['authorization_code']);
    const after = await p.evaluate(async nodeId => {
      const U = window.Ultima;
      await U.audio.flush(); // The mock cannot upload; verify that the bytes still wait locally.
      const edit = await U.store.get(U.tree.path(nodeId));
      return { dirty: edit.dirty, title: JSON.parse(edit.content).title, bytes: (await U.store.queueAll()).find(x => x.nid === nodeId)?.data };
    }, nodeId);
    assert.deepEqual(after, { dirty: true, title: 'Edited just before signing in again', bytes: recording });
    assert.ok((await info(p)).start > old.signedInAt, 'fresh sign-in starts a new estimate');
    await ctx.close();
  }
  /* Incomplete new sign-in cannot use a previous account or send any provider request. */
  {
    const { ctx, page: p, calls } = await profile({ unidentified:true });
    const prev={id:'sub:previous',email:'previous@example.test',name:'Previous'};
    await enter(p,{[token]:{access:'old-demo',refresh:'old-refresh',exp:start.getTime()+hour()},'ultima.od.account':prev,
      'ultima.od.pkce':{v:'test-verifier',s:'test-state'}},new URL('?code=test-code&state=test-state',base).href);
    const paused=await p.evaluate(async()=>{
      const U=window.Ultima;
      await U.sync.run();
      return {account:U.odAuth.identity(),guard:U.sync.status.guards[0]?.kind,warning:U.sync.status.guards[0] && U.sync.guardText(U.sync.status.guards[0]),providerToken:await U.odAuth.token()};
    });
    assert.deepEqual(paused,{account:null,guard:'unknown',warning:'OneDrive sync is paused: the signed-in account could not be verified.',providerToken:null});
    assert.deepEqual(calls,['authorization_code']);
    if (process.env.OLD_BASE) {
      const source = new URL(process.env.OLD_BASE), old = await ctx.newPage();
      await old.route('**/*', async r => {
        const u=new URL(r.request().url());
        if (u.origin!==base.origin) return r.abort();
        return r.fulfill({response:await r.fetch({url:new URL(u.pathname,source).href})});
      });
      await old.goto(base.href);
      await old.waitForFunction(()=>window.Ultima?.odAuth);
      const access=await old.evaluate(async()=>({stored:JSON.parse(localStorage.getItem('ultima.od.token')), canUseToken:!!await Ultima.odAuth.token(), canRefresh:!!await Ultima.odAuth.token(true)}));
      assert.deepEqual(access,{stored:{account:null},canUseToken:false,canRefresh:false});
      await old.close();
      console.log('A17 compatibility: an older tab on the same origin cannot read or renew the unidentified credentials.');
    }
    console.log('A17 local: an incomplete sign-in clears the previous identity, pauses with a warning, and cannot start a provider request.');
    await ctx.close();
  }
  /* Failed renewal and an in-flight refresh are safe around an existing sign-in and logout. */
  {
    const { ctx, page: p } = await profile({ reject: true });
    const old = { access: 'test-od', refresh: 'test-r', exp: start.getTime() + 60 * minute, signedInAt: start.getTime() - hour() };
    await enter(p, { [token]: old, 'ultima.od.pkce': { v: 'test-v', s: 'test-s' } }, new URL('?code=test-code&state=test-s', base).href);
    await visible(p, '#pop #msg');
    assert.equal((await info(p)).start, old.signedInAt);
    await ctx.close();
  }
  {
    const { ctx, page: p, calls, hold, release } = await profile();
    await enter(p, { [token]: { access: 'test-od', refresh: 'test-r', exp: 1, signedInAt: start.getTime() - hour() } });
    hold();
    const inflight = p.evaluate(() => window.Ultima.odAuth.token(true));
    for (let attempts = 0; !calls.length && attempts < 100; attempts++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(calls, ['refresh_token']);
    await p.evaluate(() => window.Ultima.odAuth.logout());
    release();
    assert.equal(await inflight, null);
    assert.equal(await info(p), null);
    await ctx.close();
  }
  assert.deepEqual(errors, []);
  console.log('OneDrive countdown: mocked login, refresh, reload, exact boundaries, legacy/Dropbox isolation, cross-tab removal, reduced motion, provider rejection, sign-out race and preserving edits/queued audio across renew passed.');
} finally {
  await browser.close();
}
function hour() { return 60 * minute; }
