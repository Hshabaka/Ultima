/* Graph motion helpers: time-based easing must land in the same place
   whether frames arrive at 60Hz, 120Hz, or drop. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const Ultima = { el: () => ({}), register() {} };
const ctx = { window: { Ultima }, document: { addEventListener() {} }, console };
runInNewContext(readFileSync(new URL('../js/graph.js', import.meta.url), 'utf8'), ctx);
const M = Ultima.graphMotion;

test('physics step is a fixed 1/60s slice', () => {
  assert.ok(Math.abs(M.stepMs - 1000 / 60) < 1e-9);
});

test('easing is frame-rate independent', () => {
  const tau = 110, total = 330;
  const remaining = steps => {
    let left = 1;
    for (let i = 0; i < steps; i++) left *= 1 - M.ease(total / steps, tau);
    return left;
  };
  const at60 = remaining(20), at120 = remaining(40), dropped = remaining(7);
  assert.ok(Math.abs(at60 - at120) < 1e-9);
  assert.ok(Math.abs(at60 - dropped) < 1e-9);
  assert.ok(Math.abs(at60 - Math.exp(-total / tau)) < 1e-9);
});

test('easing starts at 0 and approaches 1', () => {
  assert.equal(M.ease(0, 45), 0);
  assert.ok(M.ease(45, 45) > 0.6 && M.ease(45, 45) < 0.65);
  assert.ok(M.ease(10000, 45) > 0.999);
});
