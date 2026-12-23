/* Alerts (B11/B12/B13): synthetic data only, simulated Notification API.
   Loads the real format/tree/fields/alerts modules in a VM with a stub DOM,
   so no real notification is ever sent and no real data is touched. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };

class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {};
    this.className = ''; this._text = ''; this.hidden = false; this.firstChild = null;
    const self = this;
    this.classList = {
      toggle(cls, on) {
        const set = new Set(self.className.split(/\s+/).filter(Boolean));
        if (on) set.add(cls); else set.delete(cls);
        self.className = [...set].join(' ');
      },
      contains: cls => self.className.split(/\s+/).includes(cls)
    };
  }
  set textContent(v) { this._text = v == null ? '' : String(v); if (v === '') this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(v) { this._html = v; this.firstChild = v ? new El('svg') : null; }
  get innerHTML() { return this._html || ''; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  click() { (this.listeners.click || []).forEach(fn => fn({ target: this })); }
  remove() { this.removed = true; }
  contains(node) { return node === this || this.children.some(c => c.contains(node)); }
  find(cls) {
    if (this.classList.contains(cls)) return this;
    for (const c of this.children) { const hit = c.find(cls); if (hit) return hit; }
    return null;
  }
}

/* One demo world: a visible due task, plus a due task under a deleted parent. */
function world({ permission = 'granted', show, dayOffset = 0 } = {}) {
  const today = new Date(); today.setDate(today.getDate() + dayOffset);
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const nodes = [
    { v: 1, id: 'gone-parent', parent: null, title: 'Deleted demo page', order: 0, deleted: true },
    { v: 1, id: 'hidden-task', parent: 'gone-parent', title: 'Hidden demo task', order: 0, deleted: false },
    { v: 1, id: 'visible-task', parent: null, title: 'Visible demo task', order: 1, deleted: false }
  ];
  const tag = { id: 'tg1', name: 'Task', color: '#34a46c', fields: [{ id: 'due', name: 'Due', type: 'date' }] };
  const tdata = ['hidden-task', 'visible-task'].map(id => ({
    path: `/tagdata/${id}.json`,
    content: JSON.stringify({ v: 1, id, tags: ['tg1'], values: { tg1: { due: `${iso}T00:00`, 'due~r': 'at' } } })
  }));

  const shown = [], closed = [], storage = new Map();
  const reg = {
    showNotification(title, opts) {
      if (show) return show(title, opts, shown);
      shown.push({ title, ...opts }); return Promise.resolve();
    },
    getNotifications() {
      return Promise.resolve(shown.map(n => ({ tag: n.tag, close: () => closed.push(n.tag) })));
    }
  };
  class FakeNotification {
    static permission = permission;
    static requestPermission(cb) {
      FakeNotification.permission = 'granted';
      if (cb) cb('granted');
      return Promise.resolve('granted');
    }
    constructor(title, opts) { shown.push({ title, ...opts }); }
  }

  const bell = new El('button'), badge = new El('span'), body = new El('body'), refreshCallbacks = [];
  const Ultima = {
    el: (tag, text, cls) => { const e = new El(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; },
    refresh() { refreshCallbacks.forEach(fn => fn()); },
    onRefresh(fn) { refreshCallbacks.push(fn); },
    go() {},
    layers: { push: () => () => {} },   /* B22 Escape stack: registry.js owns it in the app */
    session: { signedIn: () => true },
    store: { list: async () => nodes.map(n => ({ path: `/nodes/${n.id}.json`, content: JSON.stringify(n) })) },
    data: { list: async () => tdata },
    tags: {
      TDIR: '/tagdata/',
      list: async () => [tag],
      parseData: rec => JSON.parse(rec.content)
    }
  };
  const timers = [];
  const ctx = {
    console,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    navigator: { serviceWorker: { getRegistration: async () => reg, ready: Promise.resolve(reg) } },
    document: {
      body, hidden: false,
      getElementById: id => (id === 'bellbtn' ? bell : badge),
      createElement: tag => new El(tag),
      addEventListener: () => {}
    },
    Notification: FakeNotification
  };
  ctx.window = { Ultima, Notification: FakeNotification, addEventListener: () => {} };
  runInNewContext(script('format'), ctx);
  runInNewContext(script('tree'), ctx);
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('page-label'), ctx);
  runInNewContext(script('alerts'), ctx);
  return { Ultima, bell, badge, body, shown, closed, storage, timers, FakeNotification, refreshCallbacks };
}

test('B11: no alert, badge count, or notification for a task under a deleted page', async () => {
  const w = world();
  await w.Ultima.alerts.refresh();
  await flush();
  assert.equal(w.badge.textContent, '1', 'only the visible task counts');
  assert.deepEqual(w.shown.map(n => n.title), ['Visible demo task']);
});

test('B12: a failed display is not recorded as shown; the retry shows it exactly once', async () => {
  let attempts = 0;
  const w = world({
    show(title, opts, shown) {
      attempts++;
      if (attempts === 1) return Promise.reject(new Error('simulated display failure'));
      shown.push({ title, ...opts });
      return Promise.resolve();
    }
  });
  await w.Ultima.alerts.refresh();
  await flush();
  assert.equal(w.shown.length, 0, 'first display failed');
  assert.equal(w.storage.get('ultima.notified'), undefined, 'failure must not be recorded as shown');
  assert.ok(w.timers.some(t => t.ms === 60000), 'a retry is scheduled after the failure');

  await w.Ultima.alerts.refresh();
  await flush();
  assert.deepEqual(w.shown.map(n => n.title), ['Visible demo task'], 'retry displays it');
  assert.ok(w.storage.get('ultima.notified'), 'success is recorded');

  await w.Ultima.alerts.refresh();
  await flush();
  assert.equal(attempts, 2, 'no third attempt after a successful display');
  assert.equal(w.shown.length, 1, 'shown exactly once');
});

test('B12: overlapping refreshes cannot display the same alert twice', async () => {
  let attempts = 0, release;
  const w = world({
    show(title, opts, shown) {
      attempts++;
      return new Promise(resolve => { release = () => { shown.push({ title, ...opts }); resolve(); }; });
    }
  });
  await w.Ultima.alerts.refresh();
  await flush();
  await w.Ultima.alerts.refresh();
  await flush();
  assert.equal(attempts, 1, 'second refresh waits instead of duplicating');
  release();
  await flush();
  await w.Ultima.alerts.refresh();
  await flush();
  assert.equal(attempts, 1);
  assert.equal(w.shown.length, 1);
});

test('B13: granting permission shows a readable welcome that the next refresh does not close', async () => {
  const w = world({ permission: 'default' });
  w.bell.click();                       /* open the Alerts panel */
  await flush();
  const permBtn = w.body.find('alperm');
  assert.ok(permBtn, 'permission button is in the panel');
  permBtn.click();                      /* simulated grant */
  await flush();
  const welcome = w.shown.find(n => n.tag === 'welcome');
  assert.ok(welcome, 'welcome notification was shown');
  assert.match(welcome.body, /Notifications are on/);
  assert.match(welcome.body, /reminder/i, 'welcome explains what can arrive');
  assert.doesNotMatch(welcome.body, /set time|always|guarantee/i, 'welcome does not promise delivery timing');
  assert.equal(welcome.requireInteraction, true, 'welcome stays until the user dismisses it');

  await w.Ultima.alerts.refresh();
  await flush();
  assert.ok(!w.closed.includes('welcome'), 'refresh must not close the welcome');
});

test('C04: alert refresh shares the read snapshot without reviving a dismissed item', async () => {
  const w = world();
  const now = new Date(), iso = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const k = `visible-task|tg1|due|${iso}T00:00`;
  w.storage.set('ultima.dismissed', JSON.stringify({[k]: now.getTime()}));
  const reads = {nodes:0,tags:0,values:0};
  const active = w.Ultima;
  for (const [obj, method, name] of [[active.tree,'load','nodes'],[active.tags,'list','tags'],[active.data,'list','values']]) {
    const fn=obj[method]; obj[method]=(...args)=>{reads[name]++;return fn(...args);};
  }
  await active.alerts.refresh(); await flush();
  assert.deepEqual(reads, {nodes:1,tags:1,values:1});
  assert.equal(w.shown.length, 0);
  assert.ok(JSON.parse(w.storage.get('ultima.dismissed'))[k]);
  const load=active.tree.load;
  active.tree.load=async()=>{ const t=await load(); t.nodes['visible-task'].cb=2; return t;};
  await active.alerts.refresh(); await flush();
  assert.deepEqual(reads, {nodes:2,tags:2,values:2});
  assert.equal(JSON.parse(w.storage.get('ultima.dismissed'))[k], undefined);
});

test('E11: an open app rechecks distant reminders at local midnight', async () => {
  const w = world({dayOffset: 2});
  const before = w.timers.length;
  const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
  const expected = midnight.getTime() - Date.now() + 500;
  await w.Ultima.alerts.refresh(); await flush();
  const newTimers = w.timers.slice(before);
  assert.equal(newTimers.length, 1, 'one midnight recheck, no far-away individual timer yet');
  assert.ok(Math.abs(newTimers[0].ms - expected) < 1000);
  assert.deepEqual(w.shown, []);
});

test('C14: one refresh listener schedules the existing Alerts debounce', () => {
  const w = world();
  assert.equal(w.refreshCallbacks.length, 1);
  const count = w.timers.filter(t => t.ms === 400).length;
  w.Ultima.refresh();
  assert.equal(w.timers.filter(t => t.ms === 400).length, count + 1);
});

const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const scope = 'https://fixture.invalid/Ultima/';
function workerTap(target, { clientUrls = [], closedWhileNavigating = false, action = '', key } = {}) {
  const handlers = new Map(), events = [];
  const cs = clientUrls.map(url => ({
    url,
    focus() { events.push(['focus', this.url]); },
    async navigate(dest) { events.push(['navigate', dest]); if (closedWhileNavigating) return null; return { focus() { events.push(['focus', dest]); } }; }
  }));
  runInNewContext(worker, {
    URL, Request, Response,
    caches: { open: async name => ({ put: async request => events.push([name, request.url]) }) },
    self: {
      registration: { scope }, addEventListener: (type, fn) => handlers.set(type, fn),
      clients: { matchAll: async () => cs, openWindow: async url => events.push(['open', url]) }
    }
  });
  return new Promise((resolve, reject) => {
    handlers.get('notificationclick')({ action,
      notification: { data: { url: target, key }, close: () => events.push(['close']) },
      waitUntil: p => p.then(() => resolve(events), reject)
    });
  });
}

test('System notification tap focuses the exact open item, navigates another app window, or opens a new one', async () => {
  const hash = '#/p/fixture-item', target = scope + hash;
  assert.deepEqual(await workerTap(hash, {clientUrls: [scope+'#/tasks', target]}), [['close'], ['focus', target]]);
  assert.deepEqual(await workerTap(hash, {clientUrls: [scope+'viewer.html', scope+'#/tasks']}),
    [['close'], ['navigate', target], ['focus', target]]);
  assert.deepEqual(await workerTap(hash, {clientUrls: [scope+'#/tasks'], closedWhileNavigating:true}),
    [['close'], ['navigate', target], ['open', target]]);
  assert.deepEqual(await workerTap(hash), [['close'], ['open', target]]);
  assert.deepEqual(await workerTap('#/bad/value'), [['close'], ['open', scope]]);
});

test('Dismissing a system reminder records the occurrence without opening the app', async () => {
  const key = 'fixture-item|@inline|schedule|2026-12-23T16:00';
  assert.deepEqual(await workerTap('#/p/fixture-item', { action: 'dismiss', key }),
    [['close'], ['dismiss-v1', scope+'__dismiss/'+encodeURIComponent(key)]]);
});
