import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// C18: build/files.py serves/precaches only an explicit allowlist, with a
// size guard. These tests run the real script in disposable synthetic
// trees; the parity test pins the current 52-entry output on main.

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cwd, args = []) =>
  spawnSync('python3', ['build/files.py', ...args], { cwd, encoding: 'utf8' });

const LEGIT = [
  'index.html', 'viewer.html', 'sw.js', 'manifest.webmanifest',
  'quiet-focus-network.css', 'css/app.css', 'js/app.js',
  'js/vendor/VENDOR.md', 'js/vendor/pdf.min.js', 'js/vendor/pdf.worker.part1.txt'
];
const DUMMY = [
  'stray-dummy.txt', 'secret-dummy.json', 'notes.md', 'random/evil.js',
  'js/evil-dummy.txt', 'css/evil.js', 'js/nested/deep.js', 'icons/icon.png'
];

function tree(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ultima-c18-'));
  mkdirSync(join(root, 'build'), { recursive: true });
  cpSync(join(repo, 'build/files.py'), join(root, 'build/files.py'));
  for (const [rel, body] of Object.entries(extra)) {
    mkdirSync(join(root, dirname(rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}
const bodies = (rels, body = 'x'.repeat(64) + '\n') =>
  Object.fromEntries(rels.map(r => [r, body]));

test('dummy files stay out of files.json while legitimate assets remain', () => {
  const root = tree({ ...bodies(LEGIT), ...bodies(DUMMY),
                      'README.md': 'repo only\n', 'DECISIONS.md': 'repo only\n' });
  symlinkSync(join(root, 'stray-dummy.txt'), join(root, 'js/linked.js'));
  const r = run(root);
  assert.equal(r.status, 0, r.stderr);
  const files = JSON.parse(readFileSync(join(root, 'files.json'), 'utf8')).files;
  assert.deepEqual([...files].sort(), ['./', ...LEGIT].sort());
  for (const d of [...DUMMY, 'js/linked.js', 'README.md', 'DECISIONS.md'])
    assert.ok(!files.includes(d), d + ' must not be served');
  // Unknown files are excluded loudly, known repo-only files silently.
  for (const d of DUMMY) assert.match(r.stderr, new RegExp('not served.*' + d.replace(/[/.]/g, '\\$&')));
  assert.doesNotMatch(r.stderr, /README\.md|DECISIONS\.md/);
  // The CI gate (--check) fails on unknown files instead of passing silently.
  const check = run(root, ['--check']);
  assert.notEqual(check.status, 0);
  assert.match(check.stdout, /outside the allowlist/);
});

test('parity: current main still generates the committed 52 entries byte-for-byte', () => {
  const r = run(repo, ['--check']); // exact-text comparison inside files.py
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /52 entries/);
  const files = JSON.parse(readFileSync(join(repo, 'files.json'), 'utf8')).files;
  assert.deepEqual(files, [
    './', 'index.html', 'manifest.webmanifest', 'quiet-focus-network.css',
    'sw.js', 'viewer.html', 'css/app.css', 'css/viewer.css',
    'js/alerts.js', 'js/app.js', 'js/audio.js', 'js/auth.js', 'js/backup.js',
    'js/bin.js', 'js/clock.js', 'js/cloud-ui.js', 'js/cloudfiles.js',
    'js/datepick.js', 'js/dropbox.js', 'js/fields.js', 'js/format.js',
    'js/graph.js', 'js/guard.js', 'js/home-network-dock.js',
    'js/home-tabs-view.js', 'js/itempage.js', 'js/modal.js',
    'js/onedrive-auth.js', 'js/onedrive.js', 'js/outline-editor.js',
    'js/pathbar.js', 'js/pwa.js', 'js/record.js', 'js/registry.js',
    'js/remotes.js', 'js/search.js', 'js/select.js', 'js/store.js',
    'js/sync.js', 'js/tagpage.js', 'js/tags.js', 'js/tagslist.js',
    'js/tasks.js', 'js/theme.js', 'js/tree.js', 'js/viewer.js', 'js/zip.js',
    'js/vendor/VENDOR.md', 'js/vendor/pdf.min.js',
    'js/vendor/pdf.worker.part1.txt', 'js/vendor/pdf.worker.part2.txt',
    'js/vendor/pdf.worker.part3.txt'
  ]);
});

test('size guard rejects an oversized single served file', () => {
  const root = tree({ ...bodies(LEGIT), 'js/big.js': 'x'.repeat(600 * 1024) });
  const r = run(root, ['--sizes']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /js\/big\.js .* over the .* per-file cap/);
});

test('size guard rejects a served total over the cap', () => {
  const many = Object.fromEntries(
    'abcdefg'.split('').map(c => [`js/${c}.js`, 'x'.repeat(450 * 1024)]));
  const root = tree({ ...bodies(LEGIT), ...many }); // each under per-file cap
  const r = run(root, ['--sizes']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /served total .* over the .* cap/);
  assert.doesNotMatch(r.stderr, /per-file/);
});

test('size guard passes on the current repo', () => {
  const r = run(repo, ['--sizes']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /served size \d+ bytes \(cap 3000000\)/);
});
