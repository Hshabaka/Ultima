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
  mkdirSync(join(source, 'qualification'), { recursive: true });
  for (const row of legacy) writeFileSync(join(source, row.file), '');
  writeFileSync(join(source, 'fixtures/c09-public-310-preclaim.js'), '');
  writeFileSync(join(source, 'fixtures/item13-post-enrollment.mjs'), '');
  writeFileSync(join(source, 'qualification/item13-device-register.playwright.mjs'), '');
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

const item4Inventory = JSON.parse(readFileSync(new URL('./ci-browser-item4.json', import.meta.url), 'utf8'));
function item4Fixture(t) {
  const f = fixture(t);
  for (const row of item4Inventory.rows) writeFileSync(join(f.source, row.file), '');
  return f;
}

test('item 4 discovers all classified scripts without changing the protected lane', t => {
  const { source, run } = item4Fixture(t);
  writeFileSync(join(source, 'future-protected.ci.playwright.mjs'), '');
  const protectedList = run('--list');
  assert.equal(protectedList.status, 0, protectedList.stderr);
  assert.deepEqual(JSON.parse(protectedList.stdout), [...legacy, {file:'future-protected.ci.playwright.mjs'}]);
  const additional = run('--suite', 'item4', '--list');
  assert.equal(additional.status, 0, additional.stderr);
  assert.deepEqual(JSON.parse(additional.stdout), item4Inventory.rows);
  writeFileSync(join(source, 'forgot-to-classify.playwright.mjs'), '');
  assert.match(run('--suite', 'item4', '--list').stderr, /Unassigned browser groups: forgot-to-classify/);
});

test('item 4 fails if a classified group is missing or a retired group returns', t => {
  const { source, run } = item4Fixture(t);
  const file = item4Inventory.rows[0].file;
  rmSync(join(source, file));
  assert.match(run('--suite', 'item4', '--list').stderr, /Invalid or duplicate item 4 browser group/);
  writeFileSync(join(source, file), '');
  writeFileSync(join(source, item4Inventory.removed[0]), '');
  assert.match(run('--suite', 'item4', '--list').stderr, /Retired browser group still present/);
});

test('item 4 execution reports failures and exits nonzero even while other groups pass', t => {
  const { source, target } = item4Fixture(t);
  const [first, second] = item4Inventory.rows;
  writeFileSync(join(source, first.file), 'process.exit(4);');
  writeFileSync(join(source, second.file), 'console.log("qualified fixture ran");');
  const exact = [first.file, second.file].map(file => file.replaceAll('.', '\\.')).join('|');
  const result = spawnSync(process.execPath, [script, '--source', source, '--target', target, '--suite', 'item4', '--jobs', '2', '--match', `^(?:${exact})$`], {
    encoding:'utf8', env:{...process.env, BASE:'http://127.0.0.1:8901'}
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /qualified fixture ran/);
  assert.match(result.stdout, /Item 4 browser suite: 1\/2 passed/);
});

test('local qualification ranges keep the exact order and environment of selected rows',t=>{
  const {source}=fixture(t);
  const range=(actions,value)=>spawnSync(process.execPath,[script,'--source',source,'--list','--range',value],{
    encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:actions}
  });
  const partial=range('false','2:3');
  assert.equal(partial.status,0,partial.stderr);
  assert.deepEqual(JSON.parse(partial.stdout),legacy.slice(1,3));
  assert.match(range('false','0:2').stderr,/Invalid browser row range/);
  const hosted=range('true','2:3');
  assert.equal(hosted.status,1);
  assert.match(hosted.stderr,/Browser row ranges are only for local qualification/);
});
