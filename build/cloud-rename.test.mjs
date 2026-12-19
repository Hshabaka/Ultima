import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

/* B14: cloud rename must not leave a stale duplicate device-download copy, and a
   partial failure (cloud renamed, relink refused) must be retryable from the
   same dialog without re-renaming in the cloud or duplicating the copy.
   Synthetic data only: stub Ultima surface, in-memory Cache Storage, mock cloud. */

const OLD = { provider: 'od', id: 'od-file-1', name: 'Old.pdf', rev: '"v1"', size: 3 };
const EMAIL = 'a@b.c';
const hex = s => Array.from(new TextEncoder().encode(s)).map(b => b.toString(16).padStart(2, '0')).join('');
const KEY = 'https://local.invalid/Ultima/__device-files/od/' + hex(EMAIL) + '/' + hex(OLD.id);
const STALE_KEY = KEY + '-stale-copy';

class El {
  constructor(tag, text, cls) {
    this.tagName = String(tag).toUpperCase(); this.children = []; this.className = cls || '';
    this._text = text == null ? '' : String(text); this.attrs = {}; this.hidden = false;
    this.disabled = false; this.value = ''; this.title = ''; this.parent = null;
    const self = this;
    this.classList = {
      add: c => { if (!self.className.split(' ').includes(c)) self.className += (self.className ? ' ' : '') + c; },
      toggle: (c, on) => { const parts = self.className.split(' ').filter(x => x && x !== c); if (on) parts.push(c); self.className = parts.join(' '); },
      contains: c => self.className.split(' ').includes(c)
    };
  }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this._text = String(v == null ? '' : v); this.children = []; }
  set innerHTML(v) { this._html = v; const s = new El('svg'); this.children = [s]; }
  get firstElementChild() { return this.children[0] || null; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  prepend(c) { c.parent = this; this.children.unshift(c); return c; }
  replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  focus() {} select() {} click() { if (this.onclick) return this.onclick(); }
  querySelector() { return null; }
}
function walk(root, out = []) { out.push(root); root.children.forEach(c => walk(c, out)); return out; }
const byClass = (root, cls) => walk(root).filter(e => e.className.split(' ').includes(cls));

function harness(opts = {}) {
  const state = {
    cloudName: OLD.name, cloudRev: OLD.rev, renameCalls: 0, renameFailures: opts.renameFailures || 0,
    treeFailures: opts.treeFailures || 0, node: { cloud: { ...OLD }, title: OLD.name },
    saved: new Map(), modal: null, closed: 0
  };
  const cacheMap = new Map();
  const seed = (key, item, text) => cacheMap.set(key, { text: text == null ? 'pdf' : text, type: 'application/pdf', header: encodeURIComponent(JSON.stringify(item)) });
  seed(KEY, OLD);
  if (opts.staleDuplicate) seed(STALE_KEY, OLD);
  if (opts.extraDuplicate) seed(KEY + '-extra-copy', OLD);
  if (opts.differingCopy) seed(STALE_KEY, opts.differingCopy.item, opts.differingCopy.text);
  const cache = {
    async match(k) { const e = cacheMap.get(k.url || k); return e ? new Response(e.text, { headers: { 'X-Ultima-File': e.header, 'Content-Type': e.type } }) : undefined; },
    async put(k, v) { cacheMap.set(k.url || k, { text: await v.text(), type: v.headers.get('Content-Type'), header: v.headers.get('X-Ultima-File') }); },
    async delete(k) { return cacheMap.delete(k.url || k); },
    async keys() { return [...cacheMap.keys()].map(url => ({ url })); }
  };
  const caches = { async has() { return true; }, async open() { return cache; }, async delete() { cacheMap.clear(); return true; } };
  const U = {
    el: (tag, text, cls) => new El(tag, text, cls),
    fields: { svg: () => new El('svg') },
    modal: {
      open(title, body, o) { state.modal = { title, body, onClose: o && o.onClose }; },
      close() { state.closed++; const m = state.modal; state.modal = null; if (m && m.onClose) m.onClose(); },
      ask: async () => true
    },
    session: { get: () => ({ auth: { signedIn: () => true, account: () => ({ email: EMAIL }) } }) },
    store: { persist() {} },
    format: { encode: v => JSON.stringify(v) },
    tree: {
      load: async () => ({ nodes: { n1: state.node } }),
      change: async (id, fn) => {
        if (state.treeFailures > 0) { state.treeFailures--; const e = new Error('Newer format refused'); e.kind = 'format'; throw e; }
        const patch = fn(state.node); if (patch) Object.assign(state.node, patch);
      }
    },
    data: {
      list: async () => [],
      change: async (path, fn) => { const out = fn(state.saved.get(path) || ''); if (out !== undefined) state.saved.set(path, out); },
      remove: async path => { state.saved.delete(path); }
    },
    cloudFiles: {
      splitName(name) { const d = name.lastIndexOf('.'); return d <= 0 ? { base: name, ext: '' } : { base: name.slice(0, d), ext: name.slice(d + 1) }; },
      rename: async (item, name) => {
        state.renameCalls++;
        if (state.renameFailures > 0) { state.renameFailures--; const e = new Error('Could not reach the cloud.'); e.kind = 'network'; throw e; }
        if (name !== state.cloudName) { state.cloudName = name; state.cloudRev = '"v' + (state.renameCalls + 1) + '"'; }
        return { provider: 'od', id: OLD.id, name: state.cloudName, rev: state.cloudRev, size: OLD.size };
      }
    }
  };
  const context = {
    window: { Ultima: U, caches }, document: { querySelector: () => null, createElement: t => new El(t) },
    location: { href: 'https://local.invalid/Ultima/' }, caches, crypto: webcrypto,
    TextEncoder, Response, Blob, URL, URLSearchParams, setInterval, clearInterval, setTimeout
  };
  runInNewContext(readFileSync(new URL('../js/cloud-ui.js', import.meta.url), 'utf8'), context);
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
  async function openRename(item) {
    const row = U.cloudUI.line(item || OLD, 'Home', null);
    await settle();
    const rn = walk(row).find(e => (e.getAttribute('aria-label') || '').startsWith('Rename '));
    assert.ok(rn, 'rename button present');
    rn.click(); await settle();
    assert.ok(state.modal, 'rename dialog open');
    const body = state.modal.body;
    return {
      body,
      input: byClass(body, 'cl-rename').find(e => !e.className.includes('cl-renext')),
      save: walk(body).find(e => e.tagName === 'BUTTON' && /^(Rename|Retry)$/.test(e.textContent.trim())),
      msg: byClass(body, 'cl-error')[0]
    };
  }
  const cacheItems = () => [...cacheMap.entries()].map(([url, e]) => ({ url, text: e.text, item: JSON.parse(decodeURIComponent(e.header)) }));
  return { U, state, cacheMap, openRename, cacheItems, settle };
}

test('B14 successful rename cleans the stale duplicate download copy, leaving exactly one', async () => {
  const h = harness({ staleDuplicate: true });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null, 'dialog closed');
  assert.equal(h.state.renameCalls, 1);
  const items = h.cacheItems();
  assert.equal(items.length, 1, 'exactly one device copy, got ' + JSON.stringify(items.map(i => i.url)));
  assert.equal(items[0].url, KEY);
  assert.equal(items[0].item.name, 'New.pdf');
  assert.equal(h.state.node.cloud.name, 'New.pdf');
  assert.equal(h.state.node.title, 'New.pdf');
});

test('B14 partial failure retries from the same dialog without re-renaming or duplicating', async () => {
  const h = harness({ staleDuplicate: true, treeFailures: 1 });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog stays open after partial failure');
  assert.equal(h.state.renameCalls, 1, 'cloud rename happened once');
  assert.equal(d.save.textContent.trim(), 'Retry', 'same dialog offers retry');
  assert.match(d.msg.textContent, /renamed/i);
  assert.equal(d.msg.hidden, false);
  /* the device copy is already migrated and cleaned even though relink refused */
  let items = h.cacheItems();
  assert.equal(items.length, 1, 'no duplicate after partial failure');
  assert.equal(items[0].item.name, 'New.pdf', 'device copy follows the new name');
  /* retry completes the relink; the cloud is not renamed again */
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null, 'dialog closed after retry');
  assert.equal(h.state.renameCalls, 1, 'retry does not re-rename in the cloud');
  assert.equal(h.state.node.cloud.name, 'New.pdf');
  items = h.cacheItems();
  assert.equal(items.length, 1, 'exactly one device copy after retry');
  /* idempotent: renaming to the same name again leaves exactly one copy */
  const fresh = { ...OLD, name: 'New.pdf', rev: h.state.cloudRev };
  const d2 = await h.openRename(fresh);
  d2.input.value = 'New';
  await d2.save.click(); await h.settle();
  assert.equal(h.state.modal, null);
  assert.equal(h.cacheItems().length, 1, 'second same-name rename leaves one copy');
  assert.equal(h.cacheItems()[0].item.name, 'New.pdf');
});

test('B14 persistent relink refusal still cleans the copy and keeps a retry in the dialog', async () => {
  const h = harness({ staleDuplicate: true, treeFailures: 99 });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog still open for another retry');
  assert.equal(d.save.textContent.trim(), 'Retry');
  assert.equal(h.state.renameCalls, 1, 'cloud renamed only once across retries');
  const items = h.cacheItems();
  assert.equal(items.length, 1, 'stale duplicate cleaned despite refusal');
  assert.equal(items[0].item.name, 'New.pdf');
});

test('B14 cloud rename failure itself is retryable and creates no duplicate', async () => {
  const h = harness({ staleDuplicate: true, renameFailures: 1 });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog stays open');
  assert.equal(d.save.textContent.trim(), 'Rename', 'not yet renamed: plain retry of the rename');
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null, 'dialog closed after successful retry');
  assert.equal(h.state.renameCalls, 2);
  assert.equal(h.cacheItems().length, 1);
  assert.equal(h.cacheItems()[0].item.name, 'New.pdf');
});

/* Nour's return: a browser test confirmed the newest bytes were lost when the
   copies differed and relink was refused, because every non-canonical copy was
   deleted unconditionally. Only proven duplicates (identical bytes AND
   version) may be cleaned; differing copies and their versions are preserved
   and the dialog warns precisely. */
const NEWEST = { provider: 'od', id: OLD.id, name: 'Old.pdf', rev: '"v9"', size: 12 };

test('B14 rework: relink refusal preserves a differing newest copy, warns precisely, retry keeps it', async () => {
  const h = harness({ treeFailures: 1, differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog stays open after partial failure');
  assert.equal(d.save.textContent.trim(), 'Retry');
  assert.match(d.msg.textContent, /NOT deleted/, 'precise warning says the differing copy was not deleted');
  assert.match(d.msg.textContent, /Old\.pdf/, 'warning names the preserved copy');
  assert.match(d.msg.textContent, /"v9"/, 'warning gives the preserved version');
  assert.match(d.msg.textContent, /12 bytes/, 'warning gives the preserved size');
  let items = h.cacheItems();
  assert.equal(items.length, 2, 'differing copy preserved alongside the canonical copy');
  const stale = items.find(i => i.url === STALE_KEY);
  assert.equal(stale.text, 'newest-bytes', 'newest bytes survive relink refusal');
  assert.equal(stale.item.rev, '"v9"', 'preserved copy keeps its own version');
  assert.equal(stale.item.name, 'Old.pdf', 'preserved copy keeps its old name');
  assert.equal(items.find(i => i.url === KEY).item.name, 'New.pdf', 'canonical copy follows the rename');
  /* retry finishes the relink, does not re-rename, and still must not delete
     or silently hide the differing copy: the dialog warns and offers Close */
  await d.save.click(); await h.settle();
  assert.equal(h.state.renameCalls, 1, 'retry does not re-rename in the cloud');
  assert.equal(h.state.node.cloud.name, 'New.pdf', 'relink completed on retry');
  assert.ok(h.state.modal, 'dialog stays open to show the preserved-copy warning');
  assert.match(d.msg.textContent, /NOT deleted/);
  assert.equal(d.save.textContent.trim(), 'Close');
  items = h.cacheItems();
  assert.equal(items.length, 2, 'retry neither deletes nor duplicates the differing copy');
  assert.equal(items.find(i => i.url === STALE_KEY).text, 'newest-bytes');
  /* the preserved copy is visible and individually deletable, not stranded */
  const downloads = await h.U.cloudUI.downloads();
  assert.equal(downloads.length, 2, 'both copies listed as downloads');
  const preservedRow = downloads.find(i => i.rev === '"v9"');
  assert.ok(preservedRow, 'preserved copy listed under its old version');
  await h.U.cloudUI.delLocal(preservedRow);
  items = h.cacheItems();
  assert.equal(items.length, 1, 'deleting the preserved row removes only that copy');
  assert.equal(items[0].url, KEY, 'canonical copy survives preserved-row deletion');
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null, 'Close closes the dialog');
});

test('B14 rework: successful rename with a differing copy warns instead of silently closing', async () => {
  const h = harness({ differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog stays open with the warning');
  assert.match(d.msg.textContent, /NOT deleted/);
  assert.match(d.msg.textContent, /different or newer contents/);
  assert.equal(d.save.textContent.trim(), 'Close');
  assert.equal(h.cacheItems().length, 2);
  assert.equal(h.cacheItems().find(i => i.url === STALE_KEY).text, 'newest-bytes');
});

test('B14 rework: only proven duplicates are cleaned (same bytes+version), others preserved', async () => {
  /* identical bytes and version: cleaned, even with several duplicates */
  let h = harness({ staleDuplicate: true, extraDuplicate: true });
  let d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null, 'proven duplicates clean silently and dialog closes');
  assert.equal(h.cacheItems().length, 1, 'all proven duplicates removed');
  /* same bytes, different version: preserved */
  h = harness({ differingCopy: { item: { ...OLD, rev: '"v2"' }, text: 'pdf' } });
  d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.equal(h.cacheItems().length, 2, 'same bytes but different version is preserved');
  assert.match(d.msg.textContent, /NOT deleted/);
  /* same version, different bytes: preserved */
  h = harness({ differingCopy: { item: { ...OLD, size: 5 }, text: 'other' } });
  d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.equal(h.cacheItems().length, 2, 'same version but different bytes is preserved');
  assert.equal(h.cacheItems().find(i => i.url === STALE_KEY).text, 'other');
  assert.match(d.msg.textContent, /NOT deleted/);
});

test('B14 rework: persistent relink refusal never deletes the differing copy across retries', async () => {
  const h = harness({ treeFailures: 99, differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  await d.save.click(); await h.settle();
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog still open for another retry');
  assert.equal(d.save.textContent.trim(), 'Retry');
  assert.match(d.msg.textContent, /NOT deleted/);
  assert.equal(h.state.renameCalls, 1, 'cloud renamed only once across retries');
  const items = h.cacheItems();
  assert.equal(items.length, 2, 'no copy lost or duplicated across retries');
  assert.equal(items.find(i => i.url === STALE_KEY).text, 'newest-bytes', 'newest bytes still intact');
});
