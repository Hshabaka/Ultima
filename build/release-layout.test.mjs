import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const configPath = 'build/published-files.json';
const manifestPath = 'files.json';
const generator = 'build/release_manifest.py';
const pages = 'build/pages-artifact.py';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const paths = json(join(root, configPath));
function sample(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ultima-release-layout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const source of new Set([...paths.cache, ...paths.pdf, ...Object.values(paths.serve), configPath, generator, pages])) {
    mkdirSync(dirname(join(dir, source)), { recursive: true });
    copyFileSync(join(root, source), join(dir, source));
  }
  return dir;
}
function run(dir, ...args) {
  const result = spawnSync('python3', args, { cwd: dir, encoding: 'utf8' });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}
function check(result, status = 0, message) {
  assert.equal(result.status, status, result.output);
  if (message) assert.match(result.output, message);
}
function editJson(dir, name, edit) {
  const path = join(dir, name);
  const data = json(path);
  edit(data);
  writeFileSync(path, JSON.stringify(data, null, 1) + '\n');
}

test('release lists: a clean build and exact allowlisted artifact agree', t => {
  const dir = sample(t);
  check(run(dir, generator, '--check'));
  check(run(dir, pages, '--out', 'out'));
  for (const name of ['build/files.py', 'js/vendor/VENDOR.md']) {
    assert.deepEqual(readFileSync(join(dir, 'out', name)), readFileSync(join(root, name)));
  }
});

test('release lists: drift in generated files.json fails both gates before writing an artifact', t => {
  const dir = sample(t);
  editJson(dir, manifestPath, data => {
    const omitted = data.files.find(f => f === 'js/clock.js');
    assert.ok(omitted);
    data.files = data.files.filter(f => f !== omitted);
    delete data.sha256[omitted];
  });
  check(run(dir, generator, '--check'), 1, /files\.json is out of date/);
  check(run(dir, pages, '--out', 'out'), 1, /does not match the approved precache/);
  assert.ok(!existsSync(join(dir, 'out')));
});

test('release lists: a regenerated artifact cannot omit a shell dependency', t => {
  const dir = sample(t);
  for (const dependency of ['js/clock.js', 'js/backup.js']) {
    editJson(dir, configPath, data => { data.cache = paths.cache.filter(f => f !== dependency); });
    check(run(dir, generator));
    check(run(dir, generator, '--check'));
    const bad = run(dir, pages, '--out', 'out');
    check(bad, 1, /missing from the approved precache/);
    assert.ok(bad.output.includes(dependency));
    assert.ok(!existsSync(join(dir, 'out')));
  }
});

test('release lists: a regenerated artifact cannot omit a linked webmanifest icon', t => {
  const dir = sample(t);
  const icon = 'icons/ultima-maskable-512.png';
  assert.ok(paths.cache.includes(icon));
  editJson(dir, configPath, data => { data.cache = paths.cache.filter(f => f !== icon); });
  check(run(dir, generator));
  check(run(dir, generator, '--check'));
  check(run(dir, pages, '--out', 'out'), 1,
    /manifest\.webmanifest references 'icons\/ultima-maskable-512\.png', missing from the approved precache/);
  assert.ok(!existsSync(join(dir, 'out')));
});

test('release lists: incomplete or substituted PDF assets are rejected before generation', t => {
  const dir = sample(t);
  for (const substitute of [false, true]) {
    editJson(dir, configPath, data => {
      data.pdf = paths.pdf.slice();
      if (substitute) data.pdf[2] = 'js/clock.js'; else data.pdf.splice(2, 1);
    });
    check(run(dir, generator), 1, /Approved PDF group does not match/);
  }
  assert.deepEqual(readFileSync(join(dir, manifestPath)), readFileSync(join(root, manifestPath)));
});

test('release lists: each runtime PDF list is checked and restored by the generator', t => {
  const dir = sample(t);
  const pdfPath = paths.pdf[2];
  for (const name of ['sw.js', 'js/pdf-offline.js']) {
    const path = join(dir, name);
    const original = readFileSync(path, 'utf8');
    assert.ok(original.includes(pdfPath));
    writeFileSync(path, original.replace(pdfPath, 'js/synthetic-asset.js'));
    check(run(dir, generator, '--check'), 1, /Generated PDF list is stale/);
    check(run(dir, pages, '--out', 'out'), 1, /Generated PDF list is stale/);
    check(run(dir, generator));
    assert.equal(readFileSync(path, 'utf8'), original);
    check(run(dir, generator, '--check'));
    assert.ok(!existsSync(join(dir, 'out')));
  }
});


test('device release matches the loaded shell and rotates for any published app byte', t => {
  const dir = sample(t), shell = join(dir, 'index.html'), app = join(dir, 'js/clock.js');
  const before = json(join(dir, manifestPath)).deviceRelease;
  const readTag = () => readFileSync(shell, 'utf8').match(/data-device-release="([a-f0-9]{64})"/)[1];
  assert.match(before, /^[a-f0-9]{64}$/);
  assert.equal(readTag(), before);
  writeFileSync(app, readFileSync(app, 'utf8') + '\n/* Fixture-only changed release. */\n');
  check(run(dir, generator, '--check'), 1, /Device release tag is stale/);
  check(run(dir, generator));
  const after = json(join(dir, manifestPath)).deviceRelease;
  assert.notEqual(after, before);
  assert.equal(readTag(), after);
  check(run(dir, generator, '--check'));
  writeFileSync(shell, readFileSync(shell, 'utf8').replace(after, 'bad'));
  check(run(dir, generator), 1, /hexadecimal device release tag/);
});
