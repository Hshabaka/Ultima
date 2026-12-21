import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('./ci-browser.mjs', import.meta.url));
const legacy = JSON.parse(readFileSync(new URL('./ci-browser-legacy.json', import.meta.url), 'utf8'));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ultima-browser-discovery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'source'), target = join(root, 'target'), frozen = join(root, 'frozen');
  mkdirSync(join(source, 'fixtures'), { recursive: true });
  for (const row of legacy) writeFileSync(join(source, row.file), '');
  writeFileSync(join(source, 'fixtures/c09-public-310-preclaim.js'), '');
  const run = (...args) => spawnSync(process.execPath, [script, '--source', source, ...args], { encoding: 'utf8' });
  return { source, target, frozen, run };
}

test('C21: a new opted-in browser group is discovered without editing the workflow or legacy list', t => {
  const { source, run } = fixture(t);
  writeFileSync(join(source, 'synthetic-new.ci.playwright.mjs'), '');
  writeFileSync(join(source, 'unreviewed.playwright.mjs'), '');
  const result = run('--list');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [...legacy, { file: 'synthetic-new.ci.playwright.mjs' }]);
  assert.deepEqual(legacy.filter(row => row.file === 'graph-home-gestures.playwright.mjs').map(row => row.env), [{ HOLD: '1' }, { HOLD: '1', TOUCH: '1' }]);
});

test('C21: a missing previously protected test fails discovery instead of silently dropping it', t => {
  const { source, run } = fixture(t);
  rmSync(join(source, legacy[0].file));
  const result = run('--list');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing protected browser group/);
});

test('C21: an opted-in test actually executes and propagates failure', t => {
  const { source, target, frozen, run } = fixture(t);
  writeFileSync(join(source, 'synthetic-new.ci.playwright.mjs'), 'console.log("C21 synthetic new case ran"); process.exit(12);');
  const result = run('--target', target, '--frozen', frozen);
  assert.equal(result.status, 12, result.stderr);
  assert.match(result.stdout, /C21 synthetic new case ran/);
});
