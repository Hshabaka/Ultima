/* Graph motion helpers: time-based easing must land in the same place
   whether frames arrive at 60Hz, 120Hz, or drop. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const Ultima = { el: () => ({}), register() {} };
let reducedFlag = false;
const motionQuery = { get matches() { return reducedFlag; }, media: '(prefers-reduced-motion: reduce)' };
const ctx = { window: { Ultima, matchMedia: () => motionQuery }, document: { addEventListener() {} }, console };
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

/* Isolation: seed + parent chain to Home + descendants (+ their tags, seed reference far ends). */
const ISO = Ultima.graphIsolation;
function fixture() {
  // root - tab Work - a - b - c(leaf); a - d; tab Dump - x; tag #Task on b and x; link x -> c
  const nodes = [
    { key: 'root', kind: 'root' }, { key: 'h/work', kind: 'tab' }, { key: 'h/dump', kind: 'tab' },
    { key: 'na', kind: 'page' }, { key: 'nb', kind: 'page' }, { key: 'nc', kind: 'page' },
    { key: 'nd', kind: 'page' }, { key: 'nx', kind: 'page' }, { key: 'ttask', kind: 'tag' },
  ];
  const at = k => nodes.findIndex(n => n.key === k);
  const edges = [
    { a: at('h/work'), b: at('root'), type: 'parent' }, { a: at('h/dump'), b: at('root'), type: 'parent' },
    { a: at('na'), b: at('h/work'), type: 'parent' }, { a: at('nb'), b: at('na'), type: 'parent' },
    { a: at('nc'), b: at('nb'), type: 'parent' }, { a: at('nd'), b: at('na'), type: 'parent' },
    { a: at('nx'), b: at('h/dump'), type: 'parent' },
    { a: at('nb'), b: at('ttask'), type: 'tag' }, { a: at('nx'), b: at('ttask'), type: 'tag' },
    { a: at('nx'), b: at('nc'), type: 'link' },
  ];
  return { nodes, edges, at };
}
const keysOf = (f, key) => ISO.set(f.nodes, f.edges, key).keys.slice().sort();

test('isolation keeps seed, ancestors to Home, descendants and their tags', () => {
  const f = fixture();
  assert.deepEqual(keysOf(f, 'nb'), ['h/work', 'na', 'nb', 'nc', 'root', 'ttask']);
  assert.deepEqual(keysOf(f, 'na'), ['h/work', 'na', 'nb', 'nc', 'nd', 'root', 'ttask']);
});

test('isolation of a leaf keeps only its chain; Home and a tab keep their whole subtree', () => {
  const f = fixture();
  assert.deepEqual(keysOf(f, 'nc'), ['h/dump', 'h/work', 'na', 'nb', 'nc', 'nx', 'root', 'ttask']); // x references c, so x and its chain stay
  assert.deepEqual(keysOf(f, 'h/dump'), ['h/dump', 'nx', 'root', 'ttask']);
  assert.deepEqual(keysOf(f, 'root'), f.nodes.map(n => n.key).sort());
});

test('isolation of a tag keeps tagged pages with their chains and subtrees', () => {
  const f = fixture();
  assert.deepEqual(keysOf(f, 'ttask'),
    ['h/dump', 'h/work', 'na', 'nb', 'nc', 'nx', 'root', 'ttask']);
});

test('isolation keeps the far end of the seed reference link and its chain', () => {
  const f = fixture();
  // x references c: isolating x also keeps c and c's chain to Home, but not c's siblings.
  assert.deepEqual(keysOf(f, 'nx'),
    ['h/dump', 'h/work', 'na', 'nb', 'nc', 'nx', 'root', 'ttask']);
});

test('isolation edges are exactly those with both ends kept; unknown key is empty', () => {
  const f = fixture();
  const set = ISO.set(f.nodes, f.edges, 'nb');
  const kept = new Set(set.keys);
  f.edges.forEach((e, i) => {
    const both = kept.has(f.nodes[e.a].key) && kept.has(f.nodes[e.b].key);
    assert.equal(set.edges.includes(i), both, 'edge ' + i);
  });
  const none = ISO.set(f.nodes, f.edges, 'nope'); assert.equal(none.keys.length + none.edges.length, 0);
  assert.equal(ISO.zoneHeight, 56);
});

/* B20: the reduced-motion setting is read live, so toggling it applies at once. */
test('reduced motion follows the live media query', () => {
  reducedFlag = false; assert.equal(M.reduced(), false);
  reducedFlag = true; assert.equal(M.reduced(), true);
  reducedFlag = false; assert.equal(M.reduced(), false);
});

/* B21: keyboard travel picks the dot straight ahead, skips hidden dots,
   and reports -1 when nothing lies that way. */
test('spatialNext moves in the pressed direction only', () => {
  const nodes = [
    { x: 0, y: 0 },      // 0 start
    { x: 100, y: 4 },    // 1 straight right
    { x: 30, y: 45 },    // 2 nearer but diagonal
    { x: -80, y: 0 },    // 3 left
    { x: 2, y: -90 },    // 4 up
    { x: 0, y: 70 },     // 5 down
  ];
  assert.equal(M.next(nodes, 0, 1, 0), 1);
  assert.equal(M.next(nodes, 0, -1, 0), 3);
  assert.equal(M.next(nodes, 0, 0, -1), 4);
  assert.equal(M.next(nodes, 0, 0, 1), 5);
  assert.equal(M.next(nodes, 1, 1, 0), -1);
});

test('spatialNext skips dots the visibility filter hides', () => {
  const nodes = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 120, y: 0 }];
  assert.equal(M.next(nodes, 0, 1, 0, i => i !== 1), 2);
  assert.equal(M.next(nodes, 0, 1, 0, () => false), -1);
});
