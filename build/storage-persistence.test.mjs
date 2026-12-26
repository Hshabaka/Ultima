import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../js/store.js', import.meta.url), 'utf8');

function store(storage, saved = new Map()) {
  const window = {};
  runInNewContext(source, {
    window, navigator: { storage },
    localStorage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  });
  return window.Ultima.store;
}

for (const granted of [true, false]) {
  test(`item 12: a ${granted ? 'granted' : 'denied'} request is read accurately and only attempted once per profile`, async () => {
    let count = 0, state = false;
    const saved = new Map();
    const storage = {
      persisted: async () => state,
      persist: async () => { count++; state = granted; return granted; }
    };
    const a = store(storage, saved);
    await Promise.all([a.persist(), a.persist()]);
    assert.equal(await a.persistenceStatus(), granted);
    const b = store(storage, saved);
    await b.persist();
    assert.equal(await b.persistenceStatus(), granted);
    assert.equal(count, 1);
    state = !state;
    assert.equal(await b.persistenceStatus(), !granted, 'show the current browser status, not cached permission');
  });
}

test('item 12: unsupported and failing status checks do not claim protection', async () => {
  for (const storage of [undefined, {}, { persisted: async () => { throw new Error('unavailable'); } }]) {
    const a = store(storage);
    await a.persist();
    assert.equal(await a.persistenceStatus(), null);
  }
});
