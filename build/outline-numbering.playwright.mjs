/* C05: actual numbered Outline rendering, keyboard edits, and cached offline use.
   COMPARE_BASE runs the same fixture against a local unmodified build for timing. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const compare = process.env.COMPARE_BASE && new URL(process.env.COMPARE_BASE);
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const group = 'c05-synthetic-list', size = Number(process.env.ROWS || 850);
const rowId = idx => 'c05-list-' + String(idx).padStart(4, '0');

async function fixture(root, candidate) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.route('**/*', route => new URL(route.request().url()).origin === root.origin ? route.continue() : route.abort());
    await ctx.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0');
      localStorage.setItem('ultima.autobackup', 'off');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(root.href);
    await page.locator('#signin.on').waitFor();
    await page.evaluate(async ({ group, size }) => {
      await Ultima.tree.createFromDraft(group, { title: 'C05 synthetic list', order: 0 });
      for (let i = 0; i < size; i += 25) {
        await Promise.all(Array.from({length: Math.min(25, size - i)}, (_, j) => {
          const idx = i + j;
          return Ultima.tree.createFromDraft('c05-list-' + String(idx).padStart(4, '0'),
            { parent: group, order: idx, title: idx === 3 ? 'Separator' : `Item ${idx + 1}`, t: idx === 3 ? '' : 'ol', plain: idx !== 3 });
        }));
      }
      await Ultima.tree.createFromDraft('c05-child', { parent: 'c05-list-0000', order: 0, title: 'Child list', t: 'ol', plain: true });
    }, { group, size });
    const url = new URL('#/p/' + group, root).href;
    await page.goto(url);
    const row = id => page.locator(`.oitem[data-id="${id}"] > .oline`);
    const marker = id => row(id).locator('.bul.num');
    const waitForMarker = (id, want) => page.waitForFunction(({ id, want }) =>
      document.querySelector(`.oitem[data-id="${id}"] > .oline .bul.num`)?.textContent === want, { id, want });
    await waitForMarker(rowId(size - 1), `${size - 4}.`);
    assert.equal(await page.locator('.bul.num').count(), size, 'all but the separator are numbered, plus one numbered child');
    await waitForMarker(rowId(2), '3.');
    assert.equal(await marker(rowId(3)).count(), 0, 'separator not numbered');
    await waitForMarker(rowId(4), '1.');
    await waitForMarker('c05-child', '1.');
    const perf = await page.evaluate(group => {
      const o = Ultima.outline.current, rawKids = o.kids;
      let rootReads = 0;
      o.kids = function (parent) { if (parent === group) rootReads++; return rawKids.call(this, parent); };
      try {
        const rounds = [];
        for (let j = 0; j < 8; j++) {
          rootReads = 0;
          const start = performance.now(); o.draw(); const elapsed = performance.now() - start;
          if (j >= 3) rounds.push({ ms: Math.round(elapsed * 10) / 10, rootReads });
        }
        return { rounds, medianMs: rounds.map(r => r.ms).sort((a, b) => a - b)[2], rootReads: rounds[0].rootReads };
      } finally { o.kids = rawKids; }
    }, group);
    console.log(JSON.stringify({ build: candidate ? 'candidate' : 'control', siblings: size, ...perf }));
    if (!candidate && !process.env.FULL_CONTROL) return;
    if (candidate) assert.equal(perf.rootReads, 1, 'one sibling-list pass for the numbered group');
    const first = row(rowId(0));
    const fold = first.getByRole('button', { name: 'Fields and sub pages shown' });
    await fold.click(); // redrawing one numbered row and its nested list
    await waitForMarker(rowId(0), '1.');
    await waitForMarker('c05-child', '1.');
    const second = row(rowId(1)).getByRole('textbox', { name: 'Line', exact: true });
    await second.press('Alt+ArrowDown');
    await waitForMarker(rowId(2), '2.');
    await waitForMarker(rowId(1), '3.');
    await second.press('Home');
    await second.press('ArrowRight');
    await second.press('Enter');
    await waitForMarker(rowId(1), '3.');
    await page.waitForFunction(() => document.activeElement?.value === 'tem 2');
    const activeNumber = () => page.evaluate(() => {
      const t = document.activeElement;
      return { id: t.dataset.id, value: t.value, marker: t.closest('.oline')?.querySelector('.bul.num')?.textContent, cursor: t.selectionStart };
    });
    const split = await activeNumber();
    assert.deepEqual({ value: split.value, marker: split.marker, cursor: split.cursor }, { value: 'tem 2', marker: '4.', cursor: 0 }, 'split keeps numbering and focus');
    if (!process.env.BEFORE_SAVE_CONTROL) assert.equal(await page.evaluate(() => Ultima.outline.flushAndCheck()), true, 'app save queue settled');
    const before = await page.evaluate(async id => (await Ultima.tree.load()).nodes[id]?.title ?? null, split.id);
    console.log('split row in committed local store before reload:', before);
    if (!process.env.BEFORE_SAVE_CONTROL) assert.equal(before, 'tem 2');
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    let cached = false;
    for (let i = 0; i < 50 && !cached; i++) {
      cached = await page.evaluate(async () => {
        if (!navigator.serviceWorker.controller || !await caches.has('ult-release-pointer-v2')) return false;
        const ptr = await (await caches.open('ult-release-pointer-v2')).match(new URL('__current-release__', location.href));
        return !!ptr && (await ptr.text()).startsWith('ult-release-v2-');
      });
      if (!cached) await page.waitForTimeout(150);
    }
    assert.ok(cached, 'a complete release is available offline');
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    try { await waitForMarker(split.id, '4.'); }
    catch (e) {
      console.log('offline diagnostic', await page.evaluate(async ({ group, id }) => {
        const o = window.Ultima?.outline?.current;
        const t = window.Ultima && await Ultima.tree.load();
        return { route: location.hash, renderRoot: o?.root, markers: document.querySelectorAll('.bul.num').length,
          entry: t?.nodes[id] && { title: t.nodes[id].title, type: t.nodes[id].t, order: t.nodes[id].order },
          nearby: t?.children(group).slice(0, 6).map(n => ({ title: n.title, type: n.t, order: n.order })) };
      }, { group, id: split.id }), errors);
      throw e;
    }
    await waitForMarker(rowId(2), '2.');
    await waitForMarker(rowId(4), '1.');
    assert.equal(await row(split.id).getByRole('textbox', { name: 'Line', exact: true }).inputValue(), 'tem 2');
    assert.deepEqual(errors, []);
    console.log('PASS: long numbered runs, restart at separator, nested/partial redraw, real move and split, caret, and fresh cached offline reload.');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  } finally { await ctx.close(); }
}

try { if (compare) await fixture(compare, false); if (!process.env.CONTROL_ONLY) await fixture(base, true); }
finally { await browser.close(); }
