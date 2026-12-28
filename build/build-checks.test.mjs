// C19 (first slice): the shipped HTML/CSS/manifest structure checks and
// the size snapshot in build/build-checks.mjs. The healthy shipped build
// must pass; a simple deliberately-broken synthetic sample per category
// must fail with a clear [category] message. Broken samples live in temp
// directories only — shipped files are never modified.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { checkCss, checkHtml, checkManifest, checkSizeBudget, runChecks } from './build-checks.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// One PNG chunk with correct length and CRC, so broken-sample variants
// below can be malformed in exactly one way at a time.
const pngCrcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (const b of body) crc = pngCrcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(4 + body.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 4 + body.length);
  return out;
}
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function pngIhdr(width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return ihdr;
}

// A real (tiny, solid) PNG of the requested size, generated in-test so the
// manifest fixture carries no copied assets.
function pngBytes(width, height) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', pngIhdr(width, height)),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const pngDataUri = (width, height) =>
  'data:image/png;base64,' + pngBytes(width, height).toString('base64');

const healthy = () => ({
  'index.html': `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sample</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="stylesheet" href="css/app.css">
</head>
<body>
<main id="view"></main>
<script src="js/app.js"></script>
</body>
</html>
`,
  'css/app.css': ':root{--bg:#fff}\nbody{margin:0;background:var(--bg)}\n@media (max-width:600px){body{margin:4px}}\n',
  'js/app.js': 'console.log("sample");\n',
  'manifest.webmanifest': JSON.stringify({
    name: 'Sample', short_name: 'Sample', id: './', start_url: './', scope: './',
    display: 'standalone', theme_color: '#ffffff', background_color: '#ffffff',
    icons: [
      { src: pngDataUri(192, 192), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: pngDataUri(512, 512), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }),
  'files.json': JSON.stringify({
    v: 'sample', files: ['./', 'manifest.webmanifest', 'css/app.css', 'js/app.js'], sha256: {},
  }),
  'sw.js': 'self.addEventListener("fetch", () => {});\n',
  // Historical evidence paths: in the artifact, not in the precache list.
  'js/vendor/VENDOR.md': 'Vendored sample.\n',
  'build/files.py': '# historical evidence sample\n',
  // The actual artifact list (C18 shape): cache + serve, evidence included.
  'build/published-files.json': JSON.stringify({
    cache: ['manifest.webmanifest', 'css/app.css', 'js/app.js'],
    serve: {
      'index.html': 'index.html', 'sw.js': 'sw.js', 'files.json': 'files.json',
      'js/vendor/VENDOR.md': 'js/vendor/VENDOR.md', 'build/files.py': 'build/files.py',
    },
  }),
});

// Build a temp tree from the healthy sample, apply one break, run checks.
function brokenSample(mutate) {
  const files = healthy();
  mutate(files);
  const root = mkdtempSync(join(tmpdir(), 'ultima-c19-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(root, dirname(name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    return runChecks(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('C19: the current shipped build passes html, css, manifest and size checks', () => {
  const result = runChecks(repoRoot);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.checked.html, ['index.html', 'viewer.html']);
  assert.deepEqual(result.checked.css, ['workspace-shell.css', 'css/viewer.css']);
  assert.deepEqual(result.checked.manifest, ['manifest.webmanifest']);
});

test('C19: the size snapshot covers every artifact file with raw and gzip bytes', () => {
  const result = runChecks(repoRoot);
  const byFile = new Map(result.sizes.map(s => [s.file, s]));
  for (const file of ['index.html', 'viewer.html', 'workspace-shell.css', 'manifest.webmanifest', 'sw.js', 'files.json']) {
    assert.ok(byFile.has(file), `snapshot is missing ${file}`);
    assert.ok(byFile.get(file).bytes > 0 && byFile.get(file).gzip > 0, `${file} has no size`);
  }
  assert.equal(result.totals.files, result.sizes.length);
  assert.equal(result.totals.bytes, result.sizes.reduce((n, s) => n + s.bytes, 0));
  assert.ok(result.totals.gzip < result.totals.bytes);
  // On a C18 tree the snapshot is exactly the artifact list (cache + serve
  // from build/published-files.json), evidence paths included — not the
  // precache list, which drops js/vendor/VENDOR.md and build/files.py.
  const configPath = join(repoRoot, 'build', 'published-files.json');
  if (existsSync(configPath)) {
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    const artifact = [...config.cache, ...(config.pdf ?? []), ...Object.keys(config.serve)];
    assert.deepEqual([...byFile.keys()].sort(), [...artifact].sort());
    assert.ok(byFile.has('js/vendor/VENDOR.md') && byFile.has('build/files.py'),
      'snapshot dropped an evidence path');
  }
});

test('C19: the synthetic snapshot uses the artifact list, evidence paths included', () => {
  const result = brokenSample(() => {});
  assert.deepEqual(result.errors, []);
  // cache (3) + serve (5) = 8; the precache list alone would give 6.
  assert.equal(result.totals.files, 8);
  const files = result.sizes.map(s => s.file);
  assert.ok(files.includes('js/vendor/VENDOR.md') && files.includes('build/files.py'));
});

test('C19: a missing artifact evidence file fails with a [size] message', () => {
  const { errors } = brokenSample(files => { delete files['build/files.py']; });
  assert.deepEqual(errors, ['[size] build/files.py: artifact file is missing']);
});

test('C19: a healthy synthetic sample passes every category', () => {
  assert.deepEqual(brokenSample(() => {}).errors, []);
});

test('C19: broken HTML sample fails with an [html] message', () => {
  const { errors } = brokenSample(files => {
    files['index.html'] = files['index.html'].replace('</main>', '<div>');
  });
  assert.ok(errors.some(e => e.startsWith('[html] index.html:') && /unclosed <div>|closes <main>/.test(e)),
    `expected an [html] unclosed-tag error, got: ${errors.join(' | ')}`);
});

test('C19: broken CSS sample fails with a [css] message', () => {
  const { errors } = brokenSample(files => {
    files['css/app.css'] += '.broken{color:red;\n'; // block never closed
  });
  assert.ok(errors.some(e => e.startsWith('[css] css/app.css:') && /unclosed "\{"/.test(e)),
    `expected a [css] unclosed-block error, got: ${errors.join(' | ')}`);
});

test('C19: broken manifest sample fails with a [manifest] message', () => {
  const { errors } = brokenSample(files => {
    const m = JSON.parse(files['manifest.webmanifest']);
    m.display = 'banana';
    m.icons[0].sizes = '256x256'; // the PNG itself is really 192x192
    files['manifest.webmanifest'] = JSON.stringify(m);
  });
  assert.ok(errors.some(e => e.startsWith('[manifest] manifest.webmanifest:') && /"display" is "banana"/.test(e)),
    `expected a [manifest] display error, got: ${errors.join(' | ')}`);
  assert.ok(errors.some(e => e.startsWith('[manifest]') && /declares sizes "256x256" but the PNG is actually 192x192/.test(e)),
    `expected a [manifest] icon-size error, got: ${errors.join(' | ')}`);
});

test('C19: broken size sample (empty shipped file) fails with a [size] message', () => {
  const { errors } = brokenSample(files => { files['js/app.js'] = ''; });
  assert.deepEqual(errors, ['[size] js/app.js: artifact file is empty (0 bytes)']);
});

test('C19: a non-string icon src fails with a [manifest] message, not an exception', () => {
  for (const src of [123, true, {}, [], null]) {
    const manifest = JSON.stringify({
      name: 'S', start_url: './', scope: './', display: 'standalone',
      icons: [
        { src, sizes: '512x512', type: 'image/png' },
        { src: pngDataUri(512, 512), sizes: '512x512', type: 'image/png' },
      ],
    });
    const errors = checkManifest('x.webmanifest', manifest);
    assert.ok(errors.some(e => e.startsWith('[manifest] x.webmanifest: icons[0] "src" must be a non-empty string')),
      `src=${JSON.stringify(src)}: expected a [manifest] src error, got: ${errors.join(' | ')}`);
  }
});

test('C19: a truncated PNG icon fails with a [manifest] message', () => {
  const full = pngBytes(512, 512);
  const variants = {
    'header only': full.subarray(0, 24),
    'IHDR only, no IDAT/IEND': full.subarray(0, 33),
    'cut mid-IDAT': full.subarray(0, full.length - 20),
    'missing IEND': full.subarray(0, full.length - 12),
  };
  for (const [name, bytes] of Object.entries(variants)) {
    const manifest = JSON.stringify({
      name: 'S', start_url: './', scope: './', display: 'standalone',
      icons: [{ src: 'data:image/png;base64,' + bytes.toString('base64'),
        sizes: '512x512', type: 'image/png' }],
    });
    const errors = checkManifest('x.webmanifest', manifest);
    assert.ok(errors.some(e => e.startsWith('[manifest]') && /does not decode to a complete PNG/.test(e)),
      `${name}: expected a [manifest] truncated-PNG error, got: ${errors.join(' | ')}`);
  }
  // The complete PNG of the same size still passes.
  assert.deepEqual(checkManifest('x.webmanifest', JSON.stringify({
    name: 'S', start_url: './', scope: './', display: 'standalone',
    icons: [{ src: pngDataUri(512, 512), sizes: '512x512', type: 'image/png' }],
  })), []);
});

test('C19: a PNG with a truncated IDAT stream but valid chunk CRCs fails with a [manifest] message', () => {
  // Patterned pixels, so the zlib stream is long enough to truncate
  // meaningfully. The broken variants keep valid chunk lengths, CRCs and
  // IEND — only the IDAT payload is wrong — so chunk framing alone would
  // pass them; the IDAT stream itself must be inflated and measured.
  const raw = Buffer.alloc(512 * (1 + 512 * 4));
  for (let i = 0; i < raw.length; i++) raw[i] = i % 251;
  const compressed = deflateSync(raw);
  const iconManifest = bytes => JSON.stringify({
    name: 'S', start_url: './', scope: './', display: 'standalone',
    icons: [{ src: 'data:image/png;base64,' + bytes.toString('base64'),
      sizes: '512x512', type: 'image/png' }],
  });
  const assemble = idatChunks => Buffer.concat([
    PNG_SIGNATURE, pngChunk('IHDR', pngIhdr(512, 512)),
    ...idatChunks.map(data => pngChunk('IDAT', data)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  const variants = {
    // zlib stream cut in half: inflate never reaches the stream end.
    'truncated IDAT stream, valid CRC': assemble([compressed.subarray(0, compressed.length >> 1)]),
    // Complete zlib stream, but far fewer pixels than the IHDR declares.
    'IDAT inflates to the wrong raw size': assemble([deflateSync(Buffer.alloc(100))]),
  };
  for (const [name, bytes] of Object.entries(variants)) {
    const errors = checkManifest('x.webmanifest', iconManifest(bytes));
    assert.ok(errors.some(e => e.startsWith('[manifest]') && /does not decode to a complete PNG/.test(e)),
      `${name}: expected a [manifest] truncated-PNG error, got: ${errors.join(' | ')}`);
  }
  // The same pixels as one IDAT, and split across two IDAT chunks (the
  // stream is the concatenation), both still pass.
  const half = compressed.length >> 1;
  assert.deepEqual(checkManifest('x.webmanifest', iconManifest(assemble([compressed]))), []);
  assert.deepEqual(checkManifest('x.webmanifest',
    iconManifest(assemble([compressed.subarray(0, half), compressed.subarray(half)]))), []);
});

test('C19: checkers name the category for other structural breaks', () => {
  assert.match(checkHtml('x.html', '<html><body></body></html>').join('\n'), /\[html\] x\.html: missing <!doctype html>/);
  assert.match(checkHtml('x.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="x"><title>t</title></head><body><p id="a"></p><p id="a"></p></body></html>').join('\n'),
    /\[html\] x\.html: duplicate id "a"/);
  assert.match(checkCss('x.css', 'body{color red}').join('\n'), /\[css\] x\.css: malformed declaration/);
  assert.match(checkCss('x.css', '@import "https://example.invalid/x.css";').join('\n'), /\[css\] x\.css: external http/);
  assert.match(checkManifest('x.webmanifest', '{not json').join('\n'), /\[manifest\] x\.webmanifest: invalid JSON/);
  assert.match(checkManifest('x.webmanifest', JSON.stringify({
    name: 'S', start_url: '../outside/', scope: './', display: 'standalone',
    icons: [{ src: pngDataUri(512, 512), sizes: '512x512', type: 'image/png' }],
  })).join('\n'), /\[manifest\] x\.webmanifest: "start_url" .* is outside "scope"/);
});

test('C19: the standalone script exits 0 on the shipped build and 1 on a broken sample', () => {
  const script = join(repoRoot, 'build', 'build-checks.mjs');
  const ok = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /build checks passed/);
  assert.match(ok.stdout, /\[size\] \d+ files, \d+ bytes raw, \d+ bytes gzip/);

  const root = mkdtempSync(join(tmpdir(), 'ultima-c19-cli-'));
  try {
    const files = healthy();
    files['css/app.css'] = 'body{margin:0}}\n'; // stray closing brace
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(root, dirname(name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    const bad = spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /\[css\] css\/app\.css: stray "\}"/);
    assert.match(bad.stderr, /build checks FAILED/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test('C19 size policy accepts exact limits and rejects a one-byte overrun', () => {
  const files = [{ file: 'index.html', gzip: 20 }, { file: 'css/app.css', gzip: 30 }, { file: 'index-worker.js', gzip: 40 }];
  const limits = { artifactGzip: 90, shellGzip: 50, shellFiles: ['index.html', 'css/app.css'] };
  assert.deepEqual(checkSizeBudget(files, limits), []);
  assert.match(checkSizeBudget(files, { ...limits, artifactGzip: 89 })[0], /Pages artifact.*90 gzip bytes.*89 byte limit/);
  assert.match(checkSizeBudget(files, { ...limits, shellGzip: 49 })[0], /startup.*50 gzip bytes.*49 byte limit/);
  assert.match(checkSizeBudget(files, { ...limits, shellFiles: ['missing.css'] })[0], /missing artifact files: missing.css/);
  assert.match(checkSizeBudget(files, { ...limits, shellGzip: NaN })[0], /expected positive/);
  assert.match(checkSizeBudget(files, { ...limits, shellFiles: ['index.html', 'index.html'] })[0], /distinct shellFiles/);
});


test('C19 startup JavaScript ceiling is enforced only when configured', () => {
  const files = [{ file: 'index.html', gzip: 20 }, { file: 'js/a.js', gzip: 30 }, { file: 'js/b.js', gzip: 40 }];
  const base = { artifactGzip: 1000, shellGzip: 50, shellFiles: ['index.html'] };
  assert.deepEqual(checkSizeBudget(files, base), []);
  const limits = { ...base, startupJsFiles: ['js/a.js', 'js/b.js'], startupJsGzip: 70 };
  assert.deepEqual(checkSizeBudget(files, limits), []);
  assert.match(checkSizeBudget(files, { ...limits, startupJsGzip: 69 })[0], /startup JavaScript subset.*70 gzip bytes.*69 byte limit/);
  assert.match(checkSizeBudget(files, { ...limits, startupJsFiles: ['missing.js'] })[0], /missing artifact files: missing.js/);
  assert.match(checkSizeBudget(files, { ...limits, startupJsGzip: 0 })[0], /expected a positive startupJsGzip/);
  assert.match(checkSizeBudget(files, { ...limits, startupJsFiles: ['js/a.js', 'js/a.js'] })[0], /distinct startupJsFiles/);
});

test('C19 size budget CLI fails a synthetic healthy artifact solely for being over budget', () => {
  const root = mkdtempSync(join(tmpdir(), 'ultima-c19-budget-'));
  try {
    const files = { ...healthy(), 'build/size-budget.json': JSON.stringify({ artifactGzip: 1, shellGzip: 100000, shellFiles: ['index.html'] }) };
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(root, dirname(name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    const run = spawnSync(process.execPath, [join(repoRoot, 'build', 'build-checks.mjs'), '--root', root, '--sizes', '--budget'], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /\[budget\] Pages artifact: [0-9]+ gzip bytes exceed the 1 byte limit/);
    assert.doesNotMatch(run.stderr, /\[(?:html|css|manifest|size)\]/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
