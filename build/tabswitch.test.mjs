/* Static guards for the tab-arc haptics: home-network-dock.js is a DOM module
   with no extractable core, so these pin the wiring that matters.
   The first-time hint was removed at the owner's request (Dec 16);
   these also pin that it stays gone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../js/home-network-dock.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

test('haptics: guarded vibrate, perceptible pulses, touch only', () => {
  assert.match(js, /try \{ if \(navigator\.vibrate\) navigator\.vibrate\(ms\); \} catch/);
  assert.match(js, /buzz\(6\);/);
  assert.match(js, /if \(pick && !mouse && Date\.now\(\) - arcOpenedAt > 150\) buzz\(3\);/);
  assert.match(js, /if \(chosen\) \{ buzz\(5\); openFromDial/);
});

test('haptics fire synchronously in the gesture, never after an await', () => {
  assert.match(js, /buzz\(6\);\s*var options;\s*try \{ options = await U\.home\.shortcuts\(\); \}/,
    'arc-open buzz must precede the destinations await');
});

test('first-time hint is gone', () => {
  assert.doesNotMatch(js, /tabArcHintSeen|hts-first-hint|refreshHint|retireHint/);
  assert.doesNotMatch(css, /hts-first-hint|hts-hinting|hts-hint-pulse/);
});
