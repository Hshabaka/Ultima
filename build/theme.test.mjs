import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/theme.js', import.meta.url), 'utf8');
function boot(saved, blocked = false) {
  const attrs = new Map();
  const root = {
    setAttribute: (name, value) => attrs.set(name, value),
    removeAttribute: name => attrs.delete(name),
    getAttribute: name => attrs.get(name) ?? null,
  };
  const ctx = {
    window: {},
    localStorage: {
      getItem(key) { if (blocked) throw new Error('blocked'); return key === 'ultima.theme' ? saved : null; },
      setItem(key, value) { if (blocked) throw new Error('blocked'); assert.equal(key, 'ultima.theme'); saved = value; },
    },
    document: { documentElement: root, readyState: 'loading', addEventListener() {} },
  };
  vm.runInNewContext(source, ctx);
  return { theme: ctx.window.UltimaTheme, attrs, saved: () => saved };
}

test('saved Night applies immediately and existing saved modes are not remapped', () => {
  for (const value of ['dark', 'oled', 'night']) {
    const { theme, attrs, saved } = boot(value);
    assert.equal(theme.current().id, value);
    assert.equal(attrs.get('data-theme'), value);
    assert.equal(saved(), value);
  }
});

test('theme cycles Light, Dark, OLED, Night and persists each exact mode', () => {
  const { theme, attrs, saved } = boot('invalid');
  assert.equal(theme.current().id, 'light');
  for (const id of ['dark', 'oled', 'night', 'light']) {
    assert.equal(theme.next().id, id);
    assert.equal(attrs.get('data-theme'), id === 'light' ? undefined : id);
    assert.equal(saved(), id);
  }
});

test('blocked preference storage cannot prevent an in-session theme change', () => {
  const { theme, attrs } = boot('night', true);
  assert.equal(theme.current().id, 'light');
  assert.equal(theme.next().id, 'dark');
  assert.equal(attrs.get('data-theme'), 'dark');
});
