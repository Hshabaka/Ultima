/* Real Ultima UI and local store. Only synthetic records; all non-app requests are blocked. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
const shots = process.env.SEARCH_SHOTS;
const title = 'Search';
try {
  for (const mobile of [false, true]) {
    const ctx = await browser.newContext({
      viewport: mobile ? { width: 390, height: 820 } : { width: 1440, height: 850 },
      isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block'
    });
    await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
    await ctx.addInitScript(() => {
      localStorage.setItem('ultima.sync', '0');
      localStorage.setItem('ultima.od.token', JSON.stringify({ access: 'synthetic', exp: Date.now() + 3600000 }));
    });
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(8000);
    await p.goto(base.href);
    await p.locator('#signin.on').waitFor();
    const tag = await p.evaluate(async () => {
      const U = window.Ultima;
      await U.data.save('/home-tabs.json', JSON.stringify({ v: 1, tabs: [
        { id: 'nd', name: 'Not defined', order: 0 }, { id: 'trip', name: 'Orchard Travel', order: 1 },
        { id: 'work', name: 'Orchard Work', order: 2 }
      ] }));
      const d = await U.tags.create({ name: 'Orchard Planning' });
      await U.tags.update(d.id, { task: true, fields: [
        { id: 'memo', name: 'Internal memo', type: 'text' },
        { id: 'status', name: 'Travel status', type: 'options', options: [{ id: 'ok', label: 'Ready to book' }] },
        { id: 'due', name: 'Target date', type: 'date' },
        { id: 'cloud', name: 'Travel docs', type: 'od' },
        { id: 'proof', name: 'Attachment', type: 'file' },
        { id: 'contact', name: 'Contact', type: 'node' }
      ] });
      const rows = {
        folder: { tab: 'trip', title: 'Orchard Itinerary' },
        triptask: { parent: 'folder', title: 'Confirm hotel', cb: 1 },
        completed: { tab: 'work', title: 'Orchard Receipts', cb: 2 },
        captured: { tab: 'tasks', title: 'Orchard Follow-up' },
        arabic: { tab: 'work', title: 'مَدْرَسَة أحمد' },
        mappedArabic: { tab: 'work', title: 'İ 🧭 مَدْرَسَة ١١' },
        link: { parent: 'folder', t: 'link', url: 'https://example.test/boarding-check' },
        field: { tab: 'work', plain: true, fl: [{id:'f', type:'text', name:'Badge', value:'Altimeter access code'}] },
        ref: { parent: 'folder', t: 'ref', ref: 'arabic' },
        img: { parent: 'folder', t:'img', img:'pic' },
        deleted: { tab: 'trip', title: 'Hidden result', deleted: true },
        childdeleted: { parent: 'deleted', title: 'Hidden result child' },
        orphan: { parent: 'none', title: 'Hidden result orphan' }
      };
      for (const [id, data] of Object.entries(rows)) await U.tree.createFromDraft(id, data);
      for (const [id, name] of [['pic','Snowfield.png'],['paper','Voucher.pdf']]) {
        await U.data.save('/media/'+id+'.json', JSON.stringify({v:1, id, name, mime:'text/plain', data:'data:text/plain;base64,dGVzdA=='}));
      }
      await U.tags.tag('triptask', d.id);
      for (const [id, value] of Object.entries({memo:'Airport shuttle', status:'ok', due:'2027-01-08T13:40',
        cloud:{ provider:'od', id:'cloud-proof', name:'Reservation itinerary.docx'}, proof:'paper', contact:'arabic'})) {
        await U.tags.setValue('triptask', d.id, id, value);
      }
      await Promise.all(Array.from({ length: 105 }, (_, i) => U.tree.createFromDraft('long'+i, {title:'Overflow record '+i})));
      return d.id;
    });
    const search = p.getByRole('textbox', { name: title, exact: true }), results = p.locator('.srow');
    const finger = mobile && await ctx.newCDPSession(p);
    const choose = async name => {
      if (!mobile) {
        await p.mouse.move(4, 74);
        await p.locator('#homebtn').hover();
        await p.locator('#home-tab-dial').getByRole('button', {name, exact:true}).click();
        await p.locator('#home-tab-dial').waitFor({state:'hidden'});
        return;
      }
      const home = await p.locator('#homebtn').boundingBox();
      const x = home.x + home.width/2, y = home.y + home.height/2;
      await finger.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ x, y }] });
      const choice = p.locator('.hts-tool').filter({ hasText:name });
      await choice.waitFor();
      const vertex = await choice.boundingBox();
      await finger.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{ x:vertex.x + vertex.width/2, y:vertex.y + vertex.height/2 }] });
      await choice.and(p.locator('.hot')).waitFor();
      await finger.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
      await p.locator('#home-tab-dial').waitFor({ state:'hidden' });
    };
    const go = async () => { await choose('Search'); await p.locator('.srch').waitFor(); };
    const hit = (value, path) => results.filter({ has: p.locator('.stitle', { hasText: value }) }).filter({ hasText: path || value });
    async function query(text, value, path) { await search.fill(text); const row = hit(value, path).first(); await row.waitFor(); return row; }
    async function open(text, value, path, hash, target) {
      const row = await query(text, value, path); await row.click();
      await p.waitForURL(new URL(hash, base).href); await target.waitFor();
      await p.goBack(); await search.waitFor();
      await p.waitForFunction(value => document.querySelector('.psearch').value === value, text);
      await row.waitFor();
    }
    await go();
    await p.locator('.srchnote').waitFor({state:'hidden'});
    if (shots) await p.screenshot({path:`${shots}/ultima-global-search-empty-${mobile ? 'mobile' : 'desktop'}.png`});
    await query('orchard', 'Orchard Travel');
    await hit('#Orchard Planning').waitFor();
    await hit('Orchard Itinerary').waitFor();
    await hit('Orchard Follow-up').waitFor();
    await hit('Orchard Receipts').waitFor();
    if (shots) await p.screenshot({path:`${shots}/ultima-global-search-${mobile ? 'mobile' : 'desktop'}.png`});
    await open('Orchard Travel', 'Orchard Travel', 'Home tab', '#/h/trip', p.locator('.oitem[data-id="folder"]'));
    await open('Tasks', 'Tasks', 'Home tab', '#/tasks', p.locator('.tkbar'));
    await open('Orchard Itinerary', 'Orchard Itinerary', 'Home', '#/p/folder', p.getByRole('textbox',{name:'Page title'}));
    await open('Orchard Itinerary Confirm hotel', 'Confirm hotel', 'Orchard Travel', '#/p/triptask', p.getByRole('textbox',{name:'Page title'}));
    await open('Orchard Receipts', 'Orchard Receipts', 'Orchard Work', '#/p/completed', p.getByRole('textbox',{name:'Page title'}));
    await open('Orchard Follow-up', 'Orchard Follow-up', 'Tasks', '#/p/captured', p.getByRole('textbox',{name:'Page title'}));
    await open('# Orchard Planning', '#Orchard Planning', 'Tag', '#/t/'+tag, p.locator('.tname'));
    await open('boarding-check', 'boarding-check', 'Orchard Itinerary', '#/p/folder', p.locator('.oitem[data-id="link"] > .oline:focus'));
    await open('altimeter', 'Badge', 'Orchard Work', '#/h/work', p.locator('.oitem[data-id="field"] > .oline:focus'));
    await open('snowfield', 'Snowfield.png', 'Orchard Itinerary', '#/p/folder', p.locator('.oitem[data-id="img"] > .oline:focus'));
    for (const word of ['Airport shuttle','Ready to book','2027-01-08','Reservation itinerary.docx','Voucher.pdf', 'Confirm hotel مدرسه احمد']) {
      await query(word, 'Confirm hotel', 'Orchard Travel');
    }
    await query('مدرسه احمد', 'مَدْرَسَة أحمد', 'Orchard Work');
    await hit('مَدْرَسَة أحمد', 'Orchard Itinerary').waitFor();
    const mapped = await query('مدرسه 11', 'İ 🧭 مَدْرَسَة ١١', 'Orchard Work');
    assert.deepEqual(await mapped.locator('.stitle mark').allTextContents(), ['مَدْرَسَة', '١١']);
    assert.equal(await mapped.locator('.stitle').textContent(), 'İ 🧭 مَدْرَسَة ١١');
    if (shots) await p.screenshot({path:`${shots}/c04-arabic-highlights-${mobile ? 'mobile' : 'desktop'}.png`});

    await search.fill('Hidden result'); await p.getByText('No results.', {exact:true}).waitFor(); assert.equal(await results.count(), 0);
    await query('overflow record', 'Overflow record');
    const more = p.getByRole('button', {name:'Show more results'});
    assert.equal(await results.count(), 50); await more.click();
    assert.equal(await results.count(), 100); await more.click();
    assert.equal(await results.count(), 105); assert.equal(await more.isVisible(), false);
    await search.press('Escape'); await p.locator('.srchnote').waitFor({state:'hidden'});
    assert.equal(await search.inputValue(), '');
    // Escape clears query results but keeps recent searches available as suggestions.
    assert.equal(await p.locator('.srow:not(.srecent)').count(), 0);
    assert(await p.locator('.srecent').count() > 0);
    const saved = await p.evaluate(async () => {
      const U = window.Ultima, actual = U.tree.load;
      U.tree.load = async function () { const data = await actual(); await new Promise(r => setTimeout(r, 250)); return data; };
      return (await U.data.snapshot()).files.map(x => x.path+':'+x.content).sort();
    });
    if (mobile) {
      await p.locator('#homebtn').tap();
    } else {
      const home = p.locator('#homebtn'), dial = p.locator('#home-tab-dial');
      await home.hover();
      await dial.waitFor({state:'visible'});
      assert.equal(new URL(p.url()).hash, '#/search');
      await dial.getByRole('button', {name:'Tabs', exact:true}).hover();
      const target = dial.getByRole('button', {name:'Orchard Work', exact:true});
      await target.waitFor();
      const hb = await home.boundingBox(), tb = await target.boundingBox();
      const hx = hb.x + hb.width/2, hy = hb.y + hb.height/2;
      const tx = tb.x + tb.width/2, ty = tb.y + tb.height/2;
      // Approach from inside the shape. The label below the icon is also a hover target.
      const caption = await target.locator('bdi').boundingBox();
      const below = Math.max(tb.y + tb.height, caption.y + caption.height) + 10;
      await p.mouse.move(hx, below, {steps:12});
      await p.mouse.move(tx, below, {steps:12});
      assert.equal(new URL(p.url()).hash, '#/search');
      await p.mouse.move(tx, ty);
      assert(await target.evaluate(b => b.matches(':hover')));
      await p.waitForTimeout(140);
      await p.mouse.move(tx, below);
      assert(await target.evaluate(b => !b.matches(':hover')), 'the pointer actually left the tab');
      await p.waitForTimeout(400);
      assert.equal(new URL(p.url()).hash, '#/search', 'passing over a tab does not navigate');
      await p.mouse.move(tx, ty);
      await p.waitForTimeout(120);
      assert.equal(new URL(p.url()).hash, '#/search', 'hovering briefly does not navigate');
      await p.waitForURL(new URL('#/h/work', base).href);
      const wash = p.locator('.hts-wash');
      assert.equal(await p.locator('#view .srchnote').isVisible(), false, 'the removed Search explanation stays hidden during delayed navigation');
      assert.equal(await dial.isVisible(), true, 'the dial must not vanish while the old view is mounted');
      assert.equal(await dial.evaluate(el => el.inert && !el.classList.contains('hts-reveal')), true);
      assert.equal(await wash.evaluate(el => getComputedStyle(el).opacity), '1');
      await p.locator('.oitem[data-id="completed"]').waitFor();
      await dial.waitFor({state:'hidden'});
      await p.locator('.hts-wash').waitFor({state:'hidden'});
      await home.hover();
      await dial.waitFor({state:'visible'});
      await p.mouse.click(hx, hy);
      await p.waitForURL(url => !url.hash);
      assert.equal(await dial.isVisible(), true, 'Home click keeps the handoff covered until Home has rendered');
      await p.locator('#view .home-composer .abin').waitFor();
      await dial.waitFor({state:'hidden'});
      await p.waitForTimeout(350);
      assert.equal(await dial.isVisible(), false, 'a stationary pointer must not reopen the shortcuts after clicking Home');
    }
    await p.waitForURL(url => !url.hash);
    await choose('Search'); await search.fill('orchard');
    await choose('Graph'); await p.waitForURL(new URL('#/graph',base).href);
    await choose('Search'); await query('Confirm hotel', 'Confirm hotel');
    await ctx.setOffline(true);
    await open('orchard', 'Orchard Travel', 'Home tab', '#/h/trip', p.locator('.oitem[data-id="folder"]'));
    assert.deepEqual(await p.evaluate(async () => (await Ultima.data.snapshot()).files.map(x=>x.path+':'+x.content).sort()), saved);
    // A slow Home read must not take the composer from a newer page. No provider writes.
    await p.evaluate(() => {
      const read = Ultima.data.read;
      let hold = true;
      Ultima.data.read = function (...args) {
        if (hold && args[0] === '/home-tabs.json') {
          hold = false;
          return new Promise(resolve => {
            window.finishDelayedHome = () => {
              Ultima.data.read = read;
              resolve(read.apply(this, args));
            };
          });
        }
        return read.apply(this, args);
      };
      Ultima.go('home');
    });
    await p.waitForFunction(() => typeof window.finishDelayedHome === 'function');
    await p.evaluate(() => Ultima.go('p/folder'));
    await p.locator('.ptitle').waitFor();
    await p.locator('.addbar').waitFor();
    await p.evaluate(() => window.finishDelayedHome());
    await p.waitForTimeout(1000); // covers the composer’s scheduled synchronization
    assert.equal(await p.evaluate(() => Ultima.outline.current.host.isConnected), true);
    assert(await p.locator('.addbar').isVisible());
    const blocks = p.getByRole('button', {name:'Blocks', exact:true});
    await blocks.focus(); await p.keyboard.press('Enter');
    const listbox = p.getByRole('listbox', {name:'Blocks', exact:true});
    await listbox.waitFor();
    const selected = listbox.locator('[aria-selected="true"]');
    const first = await selected.innerText();
    await p.keyboard.press('ArrowDown');
    assert.notEqual(await selected.innerText(), first);
    await p.keyboard.press('Escape');
    await listbox.waitFor({state:'detached'});
    assert(await blocks.evaluate(b => b === document.activeElement));
    assert.deepEqual(await p.evaluate(async () => (await Ultima.data.snapshot()).files.map(x=>x.path+':'+x.content).sort()), saved);
    assert.deepEqual(errors, []);
    console.log(`${mobile ? 'Mobile' : 'Desktop'}: global matches, destinations, back, pagination, concurrent navigation and offline reads passed.`);
    await ctx.close();
  }
} finally { await browser.close(); }
