import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function core() {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima }, document: { createDocumentFragment: () => ({}) } };
  runInNewContext(script('fields'), ctx);
  runInNewContext(script('task-state'), ctx);
  runInNewContext(script('page-label'), ctx);
  runInNewContext(script('search'), ctx);
  return Ultima.searchCore;
}

test('Arabic normalization folds hamza, taa marbuta, diacritics, tatweel and digits', () => {
  const { norm } = core();
  assert.equal(norm('أحمد'), norm('احمد'));
  assert.equal(norm('إبراهيم'), norm('ابراهيم'));
  assert.equal(norm('مَدْرَسَة'), norm('مدرسه'));
  assert.equal(norm('مـــدرسة'), norm('مدرسه'));
  assert.equal(norm('على'), norm('علي'));
  assert.equal(norm('مؤمن'), norm('مومن'));
  assert.equal(norm('سائل'), norm('سايل'));
  assert.equal(norm('الساعة ١١'), norm('الساعه 11'));
  assert.equal(norm('Task'), 'task');
});

test('search run matches Arabic variants across title and extra text', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    { id: '1', title: 'أكلم محمود رأفت', extra: [], hay: norm('أكلم محمود رأفت'), hayX: '' },
    { id: '2', title: 'مدرسة الأولاد', extra: ['تطعيم'], hay: norm('مدرسة الأولاد'), hayX: norm('تطعيم') }
  ] };
  assert.equal(run(idx, 'اكلم محمود').length, 1);
  assert.equal(run(idx, 'مدرسه').length, 1);
  assert.equal(run(idx, 'تطعيم').length, 1);
  assert.equal(run(idx, 'غير موجود').length, 0);
});

test('fields normText and nextDay month-end clamp', () => {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima } };
  runInNewContext(script('fields'), ctx);
  assert.equal(Ultima.fields.normText('مَدْرَسَة ١١'), Ultima.fields.normText('مدرسه 11'));
  assert.equal(Ultima.fields.match({ type: 'text' }, { op: 'contains', value: 'اكلم' }, 'أكلم محمود'), true);
  const past = new Date(); past.setDate(past.getDate() - 400);
  const iso = past.toISOString().slice(0, 10);
  assert.ok(Ultima.fields.nextDay(iso, 'month') >= new Date().toISOString().slice(0, 10));
});

function item(norm, id, title, extra = {}) {
  return { id, title, extra: extra.extra || [], hay: norm(title),
    hayTags: norm((extra.tags || []).join(' ')),
    hayX: norm((extra.extra || []).concat(extra.tags || []).join(' ')),
    done: !!extra.done, tabId: extra.tabId || '', order: extra.order || 0 };
}

test('ranking: exact > prefix > substring > tag > extra, done sinks last', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    item(norm, 'extra', 'Groceries', { extra: ['dentist receipt'] }),
    item(norm, 'tag', 'Appointment', { tags: ['Dentist'] }),
    item(norm, 'sub', 'Call the dentist office'),
    item(norm, 'prefix', 'Dentist appointment'),
    item(norm, 'exact', 'Dentist'),
    item(norm, 'doneExact', 'Dentist', { done: true })
  ] };
  assert.equal(run(idx, 'dentist').map(r => r.it.id).join(','),
    'exact,prefix,sub,tag,extra,doneExact');
});

test('one-typo tolerance finds close matches below exact, short words stay exact', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    item(norm, 'mahmoud', 'Call Mahmoud Raafat'),
    item(norm, 'exact', 'Mahmod notes'),
    item(norm, 'car', 'Car check')
  ] };
  const res = run(idx, 'mahmod');
  assert.equal(res[0].it.id, 'exact');
  assert.ok(res.some(r => r.it.id === 'mahmoud'));
  assert.ok(run(idx, 'mhamoud').some(r => r.it.id === 'mahmoud')); /* swapped */
  assert.equal(run(idx, 'cra').length, 0); /* 3 letters: no typo flood */
});

test('filters: openOnly and tabId, #tag still works', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    item(norm, 'a', 'Dentist', { tabId: 'work', tags: ['Health'] }),
    item(norm, 'b', 'Dentist', { tabId: 'home', done: true, tags: ['Health'] })
  ] };
  assert.equal(run(idx, 'dentist', { openOnly: true }).map(r => r.it.id).join(','), 'a');
  assert.equal(run(idx, 'dentist', { tabId: 'home' }).map(r => r.it.id).join(','), 'b');
  assert.equal(run(idx, '#health').length, 2);
  assert.equal(run(idx, '#dentist').length, 0);
});

test('scope drop list is built from live Home tab names, rename included', () => {
  const { scopeOptions } = core();
  const before = scopeOptions([{ id: 'dump', name: 'Dump' }, { id: 'work', name: 'Work' }]);
  assert.equal(before.map(o => o.label).join(','), 'All,Tasks,Dump,Work');
  assert.equal(before.map(o => o.key).join(','), 'all,tasks,dump,work');
  /* Hossam renames Personal on Home: the next render reads the new name,
     keyed by the stable tab id, so filtering keeps working. */
  const after = scopeOptions([{ id: 'personal', name: 'عيلتي' }]);
  assert.equal(after[2].label, 'عيلتي');
  assert.equal(after[2].key, 'personal');
  assert.equal(scopeOptions([]).length, 2); /* All + Tasks always there */
});

test('scope filtering: Tasks page, one Home tab, hide completed', () => {
  const { run, norm } = core();
  const mk = (id, extra) => Object.assign(item(norm, id, 'Dentist ' + id, extra), { isTask: !!extra.isTask });
  const idx = { defs: [], tabs: [], items: [
    mk('taskInWork', { tabId: 'work', isTask: true }),
    mk('noteInWork', { tabId: 'work' }),
    mk('taskInDump', { tabId: 'dump', isTask: true }),
    mk('doneTask', { tabId: 'work', isTask: true, done: true })
  ] };
  const ids = opts => run(idx, 'dentist', opts).map(r => r.it.id).sort().join(',');
  assert.equal(ids({ scope: 'all' }), 'doneTask,noteInWork,taskInDump,taskInWork');
  assert.equal(ids({ scope: 'tasks' }), 'doneTask,taskInDump,taskInWork');
  assert.equal(ids({ scope: 'work' }), 'doneTask,noteInWork,taskInWork');
  assert.equal(ids({ scope: 'dump' }), 'taskInDump');
  assert.equal(ids({ scope: 'tasks', hideCompleted: true }), 'taskInDump,taskInWork');
  assert.equal(ids({ hideCompleted: true }), 'noteInWork,taskInDump,taskInWork');
});

test('group by tag: rank kept inside groups, untagged last, pseudo-results suppressed', () => {
  const { run, norm, groupResults } = core();
  const health = { id: 'h', name: 'Health', color: '#0a0' };
  const money = { id: 'm', name: 'Money', color: '#00a' };
  const mk = (id, title, tags) => Object.assign(
    item(norm, id, title, { tags: tags.map(t => t.name) }), { tags });
  const idx = { defs: [health], tabs: [{ id: 'work', name: 'Dentist' }], items: [
    mk('plain', 'Dentist note', []),
    mk('money1', 'Dentist bill', [money]),
    mk('healthExact', 'Dentist', [health]),
    mk('health2', 'Dentist appointment', [health])
  ] };
  const grouped = run(idx, 'dentist', { group: true });
  assert.ok(grouped.every(r => r.kind === 'item')); /* no tag/tab rows while grouping */
  const groups = groupResults(grouped);
  assert.equal(groups.map(g => g.label).join(','), '# Health,# Money,No tag');
  assert.equal(groups[0].rows.map(r => r.it.id).join(','), 'healthExact,health2');
  assert.equal(groups[2].rows.map(r => r.it.id).join(','), 'plain');
});

/* Minimal DOM just faithful enough to render the search view and count the
   listeners it leaves on document/window/the shared search input. */
class El {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parentNode = null;
    this.className = ''; this._text = ''; this.attrs = {}; this.listeners = new Map();
    this.style = { setProperty() {} }; this.hidden = false; this.value = '';
  }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this._text = v == null ? '' : String(v); this.children.forEach(c => { c.parentNode = null; }); this.children = []; }
  appendChild(c) {
    if (c.isFragment) { [...c.children].forEach(x => this.appendChild(x)); return c; }
    if (c.parentNode) c.remove();
    c.parentNode = this; this.children.push(c); return c;
  }
  insertBefore(c, ref) {
    if (c.parentNode) c.remove();
    const i = ref ? this.children.indexOf(ref) : -1;
    c.parentNode = this;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    return c;
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(type, fn, opts) {
    if (opts && opts.signal) {
      if (opts.signal.aborted) return;
      opts.signal.addEventListener('abort', () => this.removeEventListener(type, fn), { once: true });
    }
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { const s = this.listeners.get(type); if (s) s.delete(fn); }
  listenerCount() { let n = 0; this.listeners.forEach(s => { n += s.size; }); return n; }
  fire(type, props = {}) {
    const e = Object.assign({ type, target: this, stopPropagation() {}, preventDefault() {} }, props);
    if (typeof this['on' + type] === 'function') this['on' + type](e);
    [...(this.listeners.get(type) || [])].forEach(fn => fn(e));
    return e;
  }
  matches(sel) {
    return sel.split(',').some(s => {
      s = s.trim();
      if (s[0] === '.') return this.className.split(/\s+/).includes(s.slice(1));
      if (s[0] === '[') return s.slice(1, -1) in this.attrs;
      return this.tagName === s;
    });
  }
  closest(sel) { for (let n = this; n; n = n.parentNode) if (n.matches && n.matches(sel)) return n; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = n => n.children.forEach(c => { if (c.matches(sel)) out.push(c); walk(c); });
    walk(this); return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { this.focused = true; }
}

function searchView() {
  const hbar = new El('div'), hright = new El('div');
  hbar.appendChild(hright);
  const document = new El('#document');
  document.getElementById = id => ({ hbar, hright })[id] || null;
  document.createElement = tag => new El(tag);
  document.createDocumentFragment = () => { const f = new El('#fragment'); f.isFragment = true; return f; };
  document.createTextNode = text => { const t = new El('#text'); t._text = String(text); return t; };
  const win = new El('#window');
  const inp = new El('input');
  let view = null;
  const Ultima = {
    el: (tag, text, cls) => { const e = new El(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; },
    register: v => { view = v; },
    _renderSeq: 0, current: 'search', searchInput: inp, go() {},
    tree: { load: async () => ({
      nodes: { a: { title: 'Dentist', tab: 'work' }, b: { title: 'Dentist done', tab: 'work', cb: 2 } },
      path: id => [id], visible: () => true }) },
    tags: { list: async () => [], TDIR: '/tags/', parseData: r => r },
    data: { list: async () => [], read: async () => { throw new Error('none'); } },
    home: { load: async () => [{ id: 'work', name: 'Work' }],
      effectiveTab: (tabs, id) => tabs.find(t => t.id === id) || tabs[0] },
    outline: { isRealPage: () => true },
    fields: { svg: () => new El('svg'), text: (f, v) => (v == null ? '' : String(v)) }
  };
  const escapeStack = [];
  Ultima.layers = {
    push(close, opts) {
      const entry = { close, isOpen: opts && opts.isOpen };
      escapeStack.push(entry);
      return () => { const i = escapeStack.indexOf(entry); if (i >= 0) escapeStack.splice(i, 1); };
    }
  };
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.repeat) return;
    while (escapeStack.length) {
      const top = escapeStack[escapeStack.length - 1];
      if (top.isOpen && !top.isOpen()) { escapeStack.pop(); continue; }
      escapeStack.pop(); top.close(); return;
    }
  });
  const location = { hash: '#/search' };
  const ctx = {
    window: Object.assign(win, { Ultima }), document, location,
    history: { state: {}, replaceState(s) { this.state = s; } },
    localStorage: { getItem: () => null, setItem() {} },
    AbortController, setTimeout, clearTimeout
  };
  const { svg, text } = Ultima.fields;
  const loadTree = Ultima.tree.load;
  runInNewContext(script('format'), ctx);
  runInNewContext(script('tree'), ctx);
  Ultima.tree.load = loadTree;
  runInNewContext(script('fields'), ctx);
  Object.assign(Ultima.fields, { svg, text });
  runInNewContext(script('task-state'), ctx);
  runInNewContext(script('page-label'), ctx);
  runInNewContext(script('search'), ctx);
  const counts = () => ({
    document: document.listenerCount(), window: win.listenerCount(), input: inp.listenerCount()
  });
  async function enter() {
    location.hash = '#/search'; Ultima.current = 'search'; Ultima._renderSeq++;
    const box = new El('div');
    await view.render(box);
    return box;
  }
  function leave() {
    location.hash = '#/home'; Ultima.current = 'home'; Ultima._renderSeq++;
    win.fire('hashchange');
  }
  return { Ultima, document, win, inp, hbar, counts, enter, leave };
}

test('C02: 100 enter/leave cycles return global listener counts to baseline', async () => {
  const s = searchView();
  const baseline = s.counts();
  assert.deepEqual(baseline, { document: 1, window: 0, input: 0 }); /* the one B22 Escape listener */
  for (let i = 0; i < 100; i++) {
    await s.enter();
    assert.deepEqual(s.counts(), { document: 2, window: 1, input: 2 }, 'cycle ' + i + ' entered');
    s.leave();
    assert.deepEqual(s.counts(), baseline, 'cycle ' + i + ' left');
  }
  /* A refresh re-render of the same view must not stack a second set either. */
  await s.enter(); await s.enter();
  assert.deepEqual(s.counts(), { document: 2, window: 1, input: 2 }, 're-render');
  s.leave();
  assert.deepEqual(s.counts(), baseline, 'after re-render leave');
});

test('C02: filters and Escape still work while in search, and go quiet after leaving', async () => {
  const s = searchView();
  const box = await s.enter();
  const rows = () => box.querySelectorAll('.srow').length;
  const filterBtns = () => s.hbar.querySelectorAll('.tkfbtn');
  s.inp.value = 'dentist';
  s.inp.fire('input');
  await new Promise(r => setTimeout(r, 150)); /* the view debounces typing by 100ms */
  assert.equal(rows(), 2);
  filterBtns()[2].fire('click'); /* Done toggle: hide completed */
  assert.equal(rows(), 1);
  filterBtns()[2].fire('click');
  assert.equal(rows(), 2);
  filterBtns()[0].fire('click'); /* scope drop list */
  assert.equal(s.hbar.querySelectorAll('.abp-row').length, 3); /* All, Tasks, Work */
  s.document.fire('keydown', { key: 'Escape' }); /* closes the menu, focus back to its button */
  assert.equal(s.hbar.querySelector('.srchmenu'), null);
  assert.equal(filterBtns()[0].focused, true);
  filterBtns()[0].fire('click');
  s.hbar.querySelectorAll('.abp-row')[2].fire('click'); /* scope = Work */
  assert.equal(s.hbar.querySelector('.srchmenu'), null);
  assert.match(filterBtns()[0].title, /Work/);
  assert.equal(rows(), 2);
  filterBtns()[0].fire('click');
  s.document.fire('click', { target: new El('div') }); /* outside tap closes the menu */
  assert.equal(s.hbar.querySelector('.srchmenu'), null);
  s.inp.fire('keydown', { key: 'Escape' }); /* clears the query */
  assert.equal(s.inp.value, '');
  s.leave();
  assert.deepEqual(s.counts(), { document: 1, window: 0, input: 0 });
  s.document.fire('keydown', { key: 'Escape' }); /* nothing left to react, nothing throws */
  s.inp.value = 'dentist';
  s.inp.fire('input');
  await new Promise(r => setTimeout(r, 150));
  assert.equal(box.querySelectorAll('.srow').length, 0); /* stale input handler is gone */
});

test('shared folding maps original Arabic, case expansions and supplementary code points without shifting offsets', () => {
  const { norm } = core();
  const raw = 'İ — 🧭 مَدْرَسَة ١١ ΟΣ';
  const n = norm(raw, true);
  assert.equal(n.text, norm(raw));
  for (const [query, shown] of [['i\u0307', 'İ'], ['🧭', '🧭'], ['مدرسه', 'مَدْرَسَة'], ['11', '١١'], ['ος', 'ΟΣ']]) {
    const hit = n.text.indexOf(query);
    assert.ok(hit >= 0, query);
    assert.equal(raw.slice(n.from[hit], n.to[hit + query.length - 1]), shown);
  }
});
