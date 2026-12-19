import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

/* B14: cloud rename must not leave a stale duplicate device-download copy, and a
   partial failure (cloud renamed, relink refused) must be retryable from the
   same dialog without re-renaming in the cloud or duplicating the copy.
   Synthetic data only: stub Ultima surface, in-memory Cache Storage, mock cloud.

   SIMULATION BOUNDARY (explicit, per review): the cloud provider here is
   FAKE. Simulated: rename/download answers, version (rev) changes, relink
   refusal, download failure/offline. Real: js/cloud-ui.js logic, the
   header/size/SHA-256 checks, and (in cloud-rename.playwright.mjs) real
   Chromium Cache Storage. NOT proven: conditional rename on a real
   provider -- OneDrive's If-Match PATCH acceptance/conflict behaviour, real
   eTag rotation, Dropbox move_v2 (which carries no rev condition at all),
   auth. No real account, file or cloud was touched. CI: this unit file runs
   via `node --test build/*.test.mjs`; the Playwright file is wired into
   .github/workflows/check.yml browser-smoke (cp list + run line) -- if a
   workflow push is blocked (403, as in earlier reworks), Nour needs to
   add cloud-rename.playwright.mjs to that cp list and run lines.
   B14 rework#5: the optional compare step is read-only -- with any copy
   already on the device it fetches cloud bytes only to report same /
   different / version uncertain and overwrites, moves, replaces and
   deletes nothing; pressing it is not consent to replace. Storing is
   only a genuine first download (no copy held, main key empty).
   B14 rework#6: read-only intent is pinned at click time; a held copy
   disappearing during the cloud fetch never turns compare into a write. */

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
  focus() {} select() {}
  addEventListener(type, fn) { (this.listeners = this.listeners || {})[type] = fn; }
  click() { if (this.tagName === 'A') El.lastAnchor = this; if (this.onclick) return this.onclick(); if (this.listeners && this.listeners.click) return this.listeners.click(); }
  querySelector() { return null; }
}
function walk(root, out = []) { out.push(root); root.children.forEach(c => walk(c, out)); return out; }
const byClass = (root, cls) => walk(root).filter(e => e.className.split(' ').includes(cls));

function harness(opts = {}) {
  const state = {
    cloudName: OLD.name, cloudRev: OLD.rev, renameCalls: 0, renameFailures: opts.renameFailures || 0,
    treeFailures: opts.treeFailures || 0, node: { cloud: { ...OLD }, title: OLD.name },
    saved: new Map(), modal: null, closed: 0, downloadCalls: 0, openedBlob: null, viewerUrl: null, win: null, asks: []
  };
  const cacheMap = new Map();
  /* Seeded copies carry the verified marker by default, like downloads stored
     by the current app; legacy pre-marker copies pass verified:false. */
  const seed = (key, item, text, type, verified) => cacheMap.set(key, { text: text == null ? 'pdf' : text, type: type || 'application/pdf', header: encodeURIComponent(JSON.stringify(verified === false ? item : { ...item, verified: 1 })) });
  if (opts.canonical) seed(KEY, opts.canonical.item, opts.canonical.text, opts.canonical.type, opts.canonical.verified);
  else if (!opts.noCanonical) seed(KEY, OLD, null, null, opts.canonicalVerified);
  if (opts.staleDuplicate) seed(STALE_KEY, OLD);
  if (opts.extraDuplicate) seed(KEY + '-extra-copy', OLD);
  if (opts.differingCopy) seed(STALE_KEY, opts.differingCopy.item, opts.differingCopy.text, opts.differingCopy.type, opts.differingCopy.verified);
  if (opts.rawCanonical) cacheMap.set(KEY, { text: opts.rawCanonical.text, type: 'application/pdf', header: opts.rawCanonical.header });
  const seedRaw = (key, item, text, verified) => seed(key, item, text, null, verified);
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
      ask: async (title, message) => { state.asks.push({ title, message }); return true; }
    },
    session: { get: () => ({ auth: { signedIn: () => true, account: () => ({ email: EMAIL }) } }) },
    store: { persist() {} },
    format: { encode: v => JSON.stringify(v) },
    tree: {
      load: async () => ({ nodes: { n1: state.node } }),
      change: async (id, fn) => {
        if (state.treeFailures > 0) { state.treeFailures--; const e = new Error('"nodes/n1.json" was written by a newer Ultima (format v2; this app writes v1), so it is read-only here. Update Ultima to edit it. Nothing was changed.'); e.kind = 'format'; throw e; }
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
      },
      download: async item => {
        state.downloadCalls++;
        if (opts.onDownload) opts.onDownload(seedRaw, key => cacheMap.delete(key));
        if ((opts.downloadFailures || 0) >= state.downloadCalls) { const e = new Error('Could not reach the cloud.'); e.kind = 'network'; throw e; }
        const blob = new Blob([opts.downloadText == null ? 'current-cloud-bytes' : opts.downloadText], { type: 'application/pdf' });
        return { item: opts.downloadItem || { provider: 'od', id: OLD.id, name: state.cloudName, rev: state.cloudRev, size: blob.size }, blob };
      }
    }
  };
  class TestURL extends URL {
    static createObjectURL(blob) { state.openedBlob = blob; return 'blob:test'; }
    static revokeObjectURL() {}
  }
  const context = {
    window: { Ultima: U, caches, open: () => {
      const win = { closed: false, close() { this.closed = true; }, location: { href: 'about:blank', replace(u) { this.href = u; state.viewerUrl = u; } } };
      state.win = win; return win;
    } },
    document: { querySelector: () => null, createElement: t => new El(t), body: new El('body') },
    location: { href: 'https://local.invalid/Ultima/' }, caches, crypto: webcrypto, navigator: { onLine: opts.onLine !== false },
    TextEncoder, Response, Blob, URL: TestURL, URLSearchParams, setInterval, clearInterval, setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 50))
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
  const cacheItems = () => [...cacheMap.entries()].map(([url, e]) => { let item; try { item = JSON.parse(decodeURIComponent(e.header)); } catch { item = { rawHeader: e.header }; } return { url, text: e.text, item }; });
  async function clickLine(item, label) {
    const row = U.cloudUI.line(item, 'Home', null);
    await settle();
    const btn = walk(row).find(e => (e.getAttribute('aria-label') || '') === label);
    assert.ok(btn, label + ' button present');
    await btn.click(); await settle();
    if (state.win) state.win.closed = true;
    await settle();
    return row;
  }
  return { U, state, cacheMap, openRename, cacheItems, settle, context, walk, El, clickLine };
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

/* Nour's second return: the kept old bytes were relabelled with the new cloud
   version, the normal opener then served them as current, the preserved copy
   could not be opened or version-checked in Downloaded on this device, and
   the refusal message still claimed nothing was changed after the cloud
   rename had in fact happened. */
test('B14 rework#2: kept copy keeps its true version, message is honest, preserved copy opens under its exact name', async () => {
  const h = harness({ treeFailures: 1, differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.doesNotMatch(d.msg.textContent, /Nothing was changed/, 'message must not claim nothing changed after a cloud rename');
  assert.match(d.msg.textContent, /Renamed in OneDrive/, 'message says the cloud rename did happen');
  assert.match(d.msg.textContent, /stored link was left unchanged/, 'message scopes the refusal to the stored link');
  assert.match(d.msg.textContent, /kept on this device is New\.pdf, version "v1", 3 bytes/, 'warning states the kept copy true version');
  assert.match(d.msg.textContent, /not relabelled as the new cloud version/);
  let items = h.cacheItems();
  const kept = items.find(i => i.url === KEY);
  assert.equal(kept.item.name, 'New.pdf', 'kept copy follows the new name');
  assert.equal(kept.item.rev, '"v1"', 'kept old bytes keep their true version, not the new cloud version');
  assert.equal(kept.item.size, 3, 'kept copy records its true byte size');
  assert.equal(kept.text, 'pdf');
  /* retry completes; preserved copy opens locally under its exact name/version,
     with no cloud download substituting current bytes */
  await d.save.click(); await h.settle();
  assert.equal(d.save.textContent.trim(), 'Close');
  const downloads = await h.U.cloudUI.downloads();
  const preservedRow = downloads.find(i => i.rev === '"v9"');
  assert.ok(preservedRow && preservedRow.deviceKey, 'preserved row carries its exact device key');
  assert.equal(preservedRow.name, 'Old.pdf');
  assert.equal(preservedRow.size, 12, 'downloads list shows true byte size');
  await h.U.cloudUI.openDownload(preservedRow);
  if (h.state.win) h.state.win.closed = true;
  assert.equal(h.state.downloadCalls, 0, 'opening the preserved copy never downloads current cloud bytes');
  assert.match(decodeURIComponent(h.state.viewerUrl), /name=Old\.pdf/, 'preserved copy opens under its exact preserved name');
  assert.equal(await h.state.openedBlob.text(), 'newest-bytes', 'preserved copy opens its own bytes');
  if (h.state.win) h.state.win.closed = true;
  await h.settle();
  /* canonical download row also opens its local bytes under its listed name/version */
  const keptRow = downloads.find(i => i.rev === '"v1"');
  await h.U.cloudUI.openDownload(keptRow);
  if (h.state.win) h.state.win.closed = true;
  assert.match(decodeURIComponent(h.state.viewerUrl), /name=New\.pdf/);
  assert.equal(await h.state.openedBlob.text(), 'pdf');
  assert.equal(h.state.downloadCalls, 0);
  if (h.state.win) h.state.win.closed = true;
  await h.settle();
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null);
});

test('B14 rework#4/#5: normal open downloads nothing; optional compare is read-only and replaces/moves nothing', async () => {
  const h = harness({ differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  await d.save.click(); await h.settle();   /* Close the preserved-copy warning */
  assert.equal(h.state.modal, null);
  const beforeOpen = JSON.stringify(h.cacheItems());
  /* open through a fresh line carrying the new cloud reference (rev "v2") */
  const fresh = { provider: 'od', id: OLD.id, name: 'New.pdf', rev: h.state.cloudRev, size: OLD.size };
  const row = h.U.cloudUI.line(fresh, 'Home', null);
  await h.settle();
  const open = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Open New.pdf');
  assert.ok(open, 'open button present');
  await open.click(); await h.settle();
  if (h.state.win) h.state.win.closed = true;
  assert.equal(h.state.downloadCalls, 0, 'normal open makes zero provider downloads');
  assert.equal(await h.state.openedBlob.text(), 'pdf', 'device copy opened exactly as held');
  assert.match(decodeURIComponent(h.state.viewerUrl), /name=New\.pdf/);
  const notice = h.state.asks.find(a => a.title === 'Version uncertain');
  assert.ok(notice, 'older device version is not claimed as current');
  assert.match(notice.message, /version is uncertain/);
  assert.match(notice.message, /not claimed to be the current cloud version/);
  assert.match(notice.message, /Compare with cloud \(read-only\) button/);
  assert.match(notice.message, /never replaces/);
  assert.equal(JSON.stringify(h.cacheItems()), beforeOpen, 'main-key bytes and old copies untouched in place by opening');
  /* the optional user step is a read-only comparison, not a download:
     differing cloud bytes are reported, every local byte/key stays put */
  const dl = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(dl && !dl.hidden, 'compare button available and does not promise a download/replacement');
  assert.ok(!h.walk(row).some(e => (e.getAttribute('aria-label') || '') === 'Download for offline use'), 'no Download promise while a copy is held');
  await dl.click(); await h.settle();
  assert.equal(h.state.downloadCalls, 1, 'only the explicit compare fetches the cloud');
  assert.equal(JSON.stringify(h.cacheItems()), beforeOpen, 'compare left every local key, header and byte identical');
  const cmp = h.state.asks.find(a => a.title === 'Cloud comparison');
  assert.ok(cmp, 'comparison result reported');
  assert.match(cmp.message, /read-only/);
  assert.match(cmp.message, /different bytes from the cloud version/);
  assert.match(cmp.message, /Nothing on this device was overwritten, moved, replaced or deleted/);
  assert.match(cmp.message, /not a replacement/);
  if (h.state.win) h.state.win.closed = true;
  await h.settle();
});

test('B14 rework#2: Downloaded on this device shows version and opens the preserved copy', async () => {
  const h = harness({ differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  await d.save.click(); await h.settle();
  h.U.fields = { svg: () => new h.El('svg') };
  h.U.modal = { ask: async () => true };
  h.U.refresh = () => {};
  h.U.tree = { load: async () => ({ bin: () => [] }) };
  h.U.format = { newerIn: () => [] };
  h.U.data = { snapshot: async () => ({ files: [] }) };
  h.U.tags = { tpath: id => '/tags/' + id };
  runInNewContext(readFileSync(new URL('../js/bin.js', import.meta.url), 'utf8'), h.context);
  const box = new h.El('div');
  h.U.bin.build(box, () => {});
  const dataTab = h.walk(box).find(e => e.getAttribute('data-pane') === 'data');
  assert.ok(dataTab, 'Data tab present');
  dataTab.click(); await h.settle();
  const text = box.textContent;
  assert.match(text, /Old\.pdf/, 'preserved copy listed under its exact name');
  assert.match(text, /version "v9"/, 'preserved copy version is shown');
  assert.match(text, /preserved copy/, 'preserved copy is identified as such');
  assert.match(text, /New\.pdf/);
  assert.match(text, /version "v1"/, 'kept copy true version is shown');
  const openBtn = h.walk(box).find(e => (e.getAttribute('aria-label') || '').includes('Old.pdf') && (e.getAttribute('aria-label') || '').includes('"v9"') && /open/i.test(e.getAttribute('aria-label')));
  assert.ok(openBtn, 'preserved copy has an open control naming it and its version');
  await openBtn.click(); await h.settle();
  if (h.state.win) h.state.win.closed = true;
  assert.equal(h.state.downloadCalls, 0, 'Downloads open uses the local preserved bytes only');
  assert.match(decodeURIComponent(h.state.viewerUrl), /name=Old\.pdf/);
  assert.equal(await h.state.openedBlob.text(), 'newest-bytes');
  if (h.state.win) h.state.win.closed = true;
  await h.settle();
});

test('B14 rework#2: non-openable preserved copy downloads under its exact preserved name', async () => {
  const bin = { provider: 'od', id: OLD.id, name: 'Old.bin', rev: '"v9"', size: 12 };
  const h = harness({ differingCopy: { item: bin, text: 'newest-bytes', type: 'application/octet-stream' } });
  const downloads = await h.U.cloudUI.downloads();
  const row = downloads.find(i => i.rev === '"v9"');
  assert.ok(row && row.deviceKey);
  await h.U.cloudUI.openDownload(row);
  assert.equal(h.state.downloadCalls, 0, 'no cloud substitution for a preserved download');
  assert.ok(h.El.lastAnchor, 'a download was triggered');
  assert.equal(h.El.lastAnchor.download, 'Old.bin', 'download uses the exact preserved name');
  assert.equal(await h.state.openedBlob.text(), 'newest-bytes');
});

/* Nour's fourth return + Hossam's decision: a normal open must not download
   a copy from the provider unprompted, replace the bytes in the main key, or
   move an old copy. Old copies stay in place with the same bytes; only a
   copy distinguishable as uncertain-version (size disagrees with its claimed
   version) is marked -- an edit must not mark every unmarked copy. Cloud
   comparison is an optional read-only user step (the Compare button), not a result
   of opening. Offline, a distinguishably uncertain copy opens as held with
   a notice that its version is uncertain, never claimed as current, and a
   download failure never presents unverified bytes as current. */
const LINK_V2 = { provider: 'od', id: OLD.id, name: 'New.pdf', rev: '"v2"', size: 19 };

test('B14 rework#4/#5: size-mismatched copy is the marked one; normal open local, compare read-only despite differing cloud bytes', async () => {
  const h = harness({
    canonical: { item: LINK_V2, text: 'pdf', verified: false },
    differingCopy: { item: NEWEST, text: 'newest-bytes', verified: false },
    downloadItem: LINK_V2
  });
  const before = await h.U.cloudUI.downloads();
  assert.equal(before.find(r => !r.deviceKey).unverified, true, 'distinguishable size-mismatched copy marked unverified');
  assert.equal(before.find(r => !r.deviceKey).sizeMismatch, true, 'header size 19 vs 3 bytes held proves the label wrong');
  assert.equal(before.find(r => !r.deviceKey).size, 3, 'true byte size shown');
  assert.equal(before.find(r => r.deviceKey).unverified, false, 'merely unmarked size-agreeing copy is not marked');
  const snapshot = JSON.stringify(h.cacheItems());
  const row = await h.clickLine(LINK_V2, 'Open New.pdf');
  assert.equal(h.state.downloadCalls, 0, 'normal open: zero provider downloads');
  assert.equal(await h.state.openedBlob.text(), 'pdf', 'held bytes opened as held, not substituted');
  const notice = h.state.asks.find(a => a.title === 'Version uncertain');
  assert.ok(notice && /version is uncertain/.test(notice.message) && /not claimed to be the current/.test(notice.message), 'uncertain copy never presented as current');
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'main-key bytes unchanged and old copy untouched in place');
  assert.ok(!h.cacheItems().some(i => i.url.includes('-preserved-')), 'opening moved nothing to a preserved key');
  /* explicit compare: cloud bytes fetched for comparison only; the main
     key is NOT rewritten and no preserved copy is created by moving bytes */
  await h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)').click();
  await h.settle();
  assert.equal(h.state.downloadCalls, 1, 'explicit compare fetches once');
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'compare left all local keys/headers/bytes identical');
  const cmp = h.state.asks.find(a => a.title === 'Cloud comparison');
  assert.ok(cmp, 'comparison result reported');
  assert.match(cmp.message, /different bytes from the cloud version/);
  assert.match(cmp.message, /version label is uncertain/, 'distinguishable uncertain copy still called uncertain');
  assert.match(cmp.message, /Nothing on this device was overwritten, moved, replaced or deleted/);
});

test('B14 rework#4/#5: same-size unmarked copy not marked; compare reports different/same read-only, header not rewritten', async () => {
  const link = { provider: 'od', id: OLD.id, name: 'New.pdf', rev: '"v2"', size: 3 };
  let h = harness({ canonical: { item: link, text: 'old', verified: false }, downloadText: 'new', downloadItem: link });
  assert.equal((await h.U.cloudUI.downloads())[0].unverified, false, 'indistinguishable unmarked copy not marked');
  const snapshot = JSON.stringify(h.cacheItems());
  const row = await h.clickLine(link, 'Open New.pdf');
  assert.equal(h.state.downloadCalls, 0, 'normal open downloads nothing');
  assert.equal(await h.state.openedBlob.text(), 'old', 'held bytes opened as held');
  assert.equal(h.state.asks.length, 0, 'no uncertain marking/notice for an indistinguishable copy');
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'cache untouched by opening');
  await h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)').click();
  await h.settle();
  assert.equal(h.state.downloadCalls, 1);
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'same-size differing compare changed nothing locally');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /different bytes/);
  assert.doesNotMatch(h.state.asks.find(a => a.title === 'Cloud comparison').message, /uncertain/, 'merely unmarked copy not branded uncertain by compare');
  /* identical bytes: compare reports same and still rewrites nothing --
     in particular the unmarked header is not upgraded in place */
  h = harness({ canonical: { item: link, text: 'new', verified: false }, downloadText: 'new', downloadItem: link });
  const snapSame = JSON.stringify(h.cacheItems());
  const row2 = await h.clickLine(link, 'Open New.pdf');
  assert.equal(h.state.downloadCalls, 0);
  await h.walk(row2).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)').click();
  await h.settle();
  assert.equal(JSON.stringify(h.cacheItems()), snapSame, 'identical compare left the copy byte- and header-identical');
  assert.equal(h.cacheItems()[0].item.verified, undefined, 'compare does not rewrite the header to verified');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /identical bytes to the cloud version/);
});

test('B14 rework#4: offline says version uncertain; download failure never presents unverified bytes as current', async () => {
  /* offline + distinguishably uncertain: opens as held, labelled uncertain */
  let h = harness({ canonical: { item: LINK_V2, text: 'pdf', verified: false }, onLine: false, downloadFailures: 99 });
  const snapshot = JSON.stringify(h.cacheItems());
  await h.clickLine(LINK_V2, 'Open New.pdf');
  assert.equal(h.state.downloadCalls, 0, 'offline normal open attempts no provider download');
  assert.equal(await h.state.openedBlob.text(), 'pdf', 'held bytes available offline');
  const notice = h.state.asks.find(a => a.title === 'Version uncertain');
  assert.ok(notice, 'offline notice shown');
  assert.match(notice.message, /You are offline/);
  assert.match(notice.message, /version is uncertain/);
  assert.match(notice.message, /not claimed to be the current cloud version/);
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'copy left in place unchanged');
  /* it also opens as itself from Downloaded on this device, exact bytes */
  const row = (await h.U.cloudUI.downloads())[0];
  assert.equal(row.unverified, true, 'only the distinguishable copy is marked in Downloads');
  await h.U.cloudUI.openDownload(row);
  if (h.state.win) h.state.win.closed = true;
  assert.equal(await h.state.openedBlob.text(), 'pdf');
  assert.equal(h.state.downloadCalls, 0);
  /* no device copy + download failure: nothing is presented at all */
  h = harness({ noCanonical: true, downloadFailures: 99 });
  await h.clickLine(LINK_V2, 'Open New.pdf');
  assert.equal(h.state.downloadCalls, 1, 'fetch attempted only because no device copy exists');
  assert.equal(h.state.openedBlob, null, 'failure presents no bytes as current');
  assert.ok(h.state.asks.some(a => a.title === 'Could not open file'), 'failure is reported, not hidden');
  assert.equal(h.cacheItems().length, 0, 'failure stores nothing');
  /* explicit compare failure: existing copy untouched, nothing moved */
  const link = { provider: 'od', id: OLD.id, name: 'New.pdf', rev: '"v2"', size: 3 };
  h = harness({ canonical: { item: link, text: 'old', verified: false }, downloadFailures: 99 });
  const snap2 = JSON.stringify(h.cacheItems());
  const line = h.U.cloudUI.line(link, 'Home', null);
  await h.settle();
  await h.walk(line).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)').click();
  await h.settle();
  assert.equal(h.state.downloadCalls, 1);
  assert.equal(JSON.stringify(h.cacheItems()), snap2, 'failed compare leaves the copy in place with same bytes');
  assert.ok(h.state.asks.some(a => a.title === 'Cloud check did not finish'), 'compare failure reported');
});

test('B14 rework#5: compare never replaces differing bytes; verified copy opens locally and compare stays optional', async () => {
  const link = { provider: 'od', id: OLD.id, name: 'New.pdf', rev: '"v2"', size: 3 };
  const h = harness({ canonical: { item: link, text: 'old', verified: false }, downloadText: 'new', downloadItem: link });
  const row = h.U.cloudUI.line(link, 'Home', null);
  await h.settle();
  assert.ok(!h.walk(row).some(e => (e.getAttribute('aria-label') || '').includes('unverified')), 'indistinguishable copy not marked on the line');
  const snapshot = JSON.stringify(h.cacheItems());
  const dl = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(dl && !dl.hidden, 'optional read-only comparison button available');
  await dl.click();
  await h.settle();
  assert.equal(h.state.downloadCalls, 1);
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'compare replaced/moved/deleted nothing');
  assert.equal(h.cacheItems().find(i => i.url === KEY).text, 'old', 'main key still holds the old bytes');
  const v = harness({});
  const vrow = await v.clickLine(OLD, 'Open Old.pdf');
  assert.equal(v.state.downloadCalls, 0, 'verified, size-agreeing copy opens locally');
  assert.equal(await v.state.openedBlob.text(), 'pdf');
  assert.equal(v.state.asks.length, 0, 'no notice for a current copy');
  assert.ok(!v.walk(vrow).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)').hidden, 'read-only compare stays available as the optional user step');
});

test('B14 rework#4: rename/edit marks only the distinguishable uncertain copy, not every unmarked copy', async () => {
  /* merely unmarked, size-agreeing kept copy: no marking, dialog closes */
  let h = harness({ canonicalVerified: false });
  let d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null, 'no unverified warning for an indistinguishable unmarked copy');
  let kept = h.cacheItems().find(i => i.url === KEY);
  assert.equal(kept.item.name, 'New.pdf');
  assert.equal(kept.item.rev, '"v1"', 'true old version kept');
  assert.equal(kept.item.verified, undefined, 'rename does not upgrade a legacy copy to trusted');
  assert.equal((await h.U.cloudUI.downloads())[0].unverified, false, 'Downloads does not mark it');
  /* unmarked differing copy, size agrees: preserved but not marked */
  h = harness({ canonicalVerified: false, differingCopy: { item: NEWEST, text: 'newest-bytes', verified: false } });
  d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.match(d.msg.textContent, /NOT deleted/);
  assert.doesNotMatch(d.msg.textContent, /version unverified/, 'edit marks no merely-unmarked copy');
  assert.ok((await h.U.cloudUI.downloads()).every(r => !r.unverified), 'no copy marked in Downloads');
  await d.save.click(); await h.settle();
  /* distinguishable copy (recorded size disagrees with bytes): that one is marked */
  h = harness({ canonicalVerified: false, differingCopy: { item: { ...NEWEST, size: 99 }, text: 'newest-bytes', verified: false } });
  d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.match(d.msg.textContent, /NOT deleted/);
  assert.match(d.msg.textContent, /"v9" \(version unverified\)/, 'only the distinguishable copy is marked in the warning');
  assert.equal(d.msg.textContent.match(/version unverified/g).length, 1, 'exactly one copy marked');
  const rows = await h.U.cloudUI.downloads();
  assert.equal(rows.find(r => r.rev === '"v9"').unverified, true, 'distinguishable copy marked in Downloads');
  assert.equal(rows.find(r => r.rev === '"v1"').unverified, false, 'kept unmarked copy not marked');
  await d.save.click(); await h.settle();
  /* kept copy itself distinguishable (claims a size its bytes do not have):
     rename warns version-unverified/uncertain and does not claim a cloud check */
  h = harness({ canonical: { item: { ...OLD, size: 19 }, text: 'pdf', verified: false } });
  d = await h.openRename();
  d.input.value = 'New';
  await d.save.click(); await h.settle();
  assert.ok(h.state.modal, 'dialog stays open with the uncertain-version warning');
  assert.match(d.msg.textContent, /version unverified/);
  assert.match(d.msg.textContent, /version is uncertain/);
  assert.match(d.msg.textContent, /Opening the file does not download or compare against the cloud/);
  assert.equal(d.save.textContent.trim(), 'Close');
  kept = h.cacheItems().find(i => i.url === KEY);
  assert.equal(kept.item.rev, '"v1"');
  assert.equal(kept.item.verified, undefined, 'rename does not upgrade it to trusted');
  await d.save.click(); await h.settle();
  assert.equal(h.state.modal, null);
});

/* B14 rework#5 (Nour's return): the button shown as an optional comparison
   rewrote the main key and moved/lost old bytes without explicit consent.
   Comparison is optional and read-only; pressing it is not consent to
   replace; replacing an existing copy is out of scope. */
test('B14 rework#5: genuine first download (no copy at all) is the only storing path', async () => {
  const h = harness({ noCanonical: true });
  const row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  const dl = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Download for offline use');
  assert.ok(dl, 'with no copy held the button honestly offers a first download');
  await dl.click(); await h.settle();
  assert.equal(h.state.downloadCalls, 1);
  const items = h.cacheItems();
  assert.equal(items.length, 1, 'first download stored exactly one copy');
  assert.equal(items[0].url, KEY);
  assert.equal(items[0].text, 'current-cloud-bytes');
  assert.equal(items[0].item.verified, 1, 'stored straight from the provider, verified');
  assert.ok(!h.state.asks.some(a => a.title === 'Cloud comparison'), 'first download is not reported as a comparison');
  /* now a copy exists: the same button becomes read-only compare */
  const cmpBtn = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(cmpBtn, 'button becomes read-only compare once a copy is held');
  const snapshot = JSON.stringify(h.cacheItems());
  await cmpBtn.click(); await h.settle();
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'second press compared read-only, stored nothing new');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /identical bytes/);
});

test('B14 rework#5: preserved-only copy (no main copy) still compares read-only, creates no main copy', async () => {
  const h = harness({ noCanonical: true, differingCopy: { item: NEWEST, text: 'newest-bytes' } });
  const snapshot = JSON.stringify(h.cacheItems());
  const row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  const btn = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(btn, 'a preserved copy counts as a held copy: compare, not download');
  await btn.click(); await h.settle();
  assert.equal(h.state.downloadCalls, 1, 'cloud fetched for comparison');
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'no main copy created, preserved bytes untouched');
  assert.ok(!h.cacheItems().some(i => i.url === KEY), 'main key still empty');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /different bytes/);
});

test('B14 rework#5: unreadable entry at the main key is version-uncertain and never overwritten', async () => {
  const h = harness({ noCanonical: true, rawCanonical: { text: 'mystery-bytes', header: 'not-a-header' } });
  const snapshot = JSON.stringify(h.cacheItems());
  const row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  const btn = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(btn, 'occupied main key means compare, not download');
  await btn.click(); await h.settle();
  assert.equal(h.state.downloadCalls, 1);
  assert.equal(JSON.stringify(h.cacheItems()), snapshot, 'unreadable main-key bytes left exactly as held');
  const cmp = h.state.asks.find(a => a.title === 'Cloud comparison');
  assert.ok(cmp, 'comparison reported');
  assert.match(cmp.message, /cannot be identified/);
  assert.match(cmp.message, /version is uncertain/);
  assert.match(cmp.message, /Nothing on this device was overwritten, moved, replaced or deleted/);
});

test('B14 rework#5: a copy appearing while the cloud fetch runs is compared, never overwritten', async () => {
  let seeded = false;
  const h = harness({
    noCanonical: true,
    onDownload: seed => { if (!seeded) { seeded = true; seed(KEY, OLD, 'appeared-meanwhile', false); } }
  });
  const row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  const dl = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Download for offline use');
  assert.ok(dl, 'starts as a first download: no copy when pressed');
  await dl.click(); await h.settle();
  assert.equal(h.state.downloadCalls, 1);
  const items = h.cacheItems();
  assert.equal(items.length, 1, 'no extra copy stored');
  assert.equal(items[0].text, 'appeared-meanwhile', 'the copy that appeared during the fetch was not overwritten');
  assert.equal(items[0].item.verified, undefined, 'its header was not rewritten');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /different bytes/,
    'recheck after the fetch turned the press into a read-only comparison');
});

/* B14 rework#6 (Nour's return on #317): compare started while a local copy
   existed, but the copy disappeared during the cloud-fetch wait, and the
   request then wrote the cloud copy into the original key. The read-only
   intent must be pinned at click time: a compare request never writes,
   whatever storage does mid-flight. */
test('B14 rework#6: copy disappearing during the compare fetch is never rewritten', async () => {
  /* main copy held at click, gone while the cloud fetch runs */
  let h = harness({ canonical: { item: OLD, text: 'old', verified: false },
    downloadText: 'new', downloadItem: { ...OLD, rev: '"v2"', size: 3 },
    onDownload: (seed, remove) => remove(KEY) });
  let row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  let btn = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(btn, 'starts as read-only compare: a copy is held when pressed');
  await btn.click(); await h.settle();
  assert.equal(h.state.downloadCalls, 1, 'cloud fetched for the comparison');
  assert.equal(h.cacheItems().length, 0, 'compare wrote nothing into the original key after the copy disappeared');
  let cmp = h.state.asks.find(a => a.title === 'Cloud comparison');
  assert.ok(cmp, 'comparison outcome reported');
  assert.match(cmp.message, /no longer on this device|disappeared/, 'honest message: the held copy vanished mid-fetch');
  assert.match(cmp.message, /nothing was stored/i, 'honest message: cloud copy was not stored');
  assert.ok(h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Download for offline use'),
    'afterwards the button honestly offers a first download again');
  /* preserved-only copy held at click, gone during the fetch: still no write */
  h = harness({ noCanonical: true, differingCopy: { item: NEWEST, text: 'newest-bytes' },
    onDownload: (seed, remove) => remove(STALE_KEY) });
  row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  btn = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(btn, 'preserved copy means compare at click time');
  await btn.click(); await h.settle();
  assert.equal(h.cacheItems().length, 0, 'preserved-copy compare stored no main copy after it disappeared');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /nothing was stored/i);
  /* unreadable main-key entry held at click, gone during the fetch: no write */
  h = harness({ noCanonical: true, rawCanonical: { text: 'mystery-bytes', header: 'not-a-header' },
    onDownload: (seed, remove) => remove(KEY) });
  row = h.U.cloudUI.line(OLD, 'Home', null);
  await h.settle();
  btn = h.walk(row).find(e => (e.getAttribute('aria-label') || '') === 'Compare with cloud (read-only)');
  assert.ok(btn, 'occupied main key means compare at click time');
  await btn.click(); await h.settle();
  assert.equal(h.cacheItems().length, 0, 'unreadable-entry compare wrote nothing after it disappeared');
  assert.match(h.state.asks.find(a => a.title === 'Cloud comparison').message, /nothing was stored/i);
});
