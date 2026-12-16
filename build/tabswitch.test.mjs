/* Static guards for the tab-arc hint + haptics: tabswitch.js is a DOM
   module with no extractable core, so these pin the wiring that matters. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../js/tabswitch.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

test('haptics: guarded vibrate, open pulse and slide tick, touch only', () => {
  assert.match(js, /navigator\.vibrate/);
  assert.match(js, /if \(!byMouse\) \{ retireHint\(\); arcOpenedAt = Date\.now\(\); buzz\(18\); \}/);
  assert.match(js, /if \(pick && !mouse && Date\.now\(\) - arcOpenedAt > 150\) buzz\(9\);/);
});

test('first-time hint: Arabic, device-local, retired on first arc open', () => {
  assert.match(js, /اضغط مطولًا لاختيار تاب/);
  assert.match(js, /ultima\.tabArcHintSeen/);
  assert.match(js, /localStorage\.setItem\(HINT_KEY, '1'\)/);
  assert.match(js, /\(pointer: coarse\)/);
  assert.match(css, /\.hts-first-hint\{[^}]*pointer-events:none/);
  assert.match(css, /hts-hint-pulse/);
});
