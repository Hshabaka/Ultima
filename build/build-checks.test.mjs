// C19 (first slice): the shipped HTML/CSS/manifest structure checks and
// the size snapshot in build/build-checks.mjs. The healthy shipped build
// must pass; a simple deliberately-broken synthetic sample per category
// must fail with a clear [category] message. Broken samples live in temp
// directories only — shipped files are never modified.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { checkCss, checkHtml, checkManifest, runChecks } from './build-checks.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// A real (tiny, solid) PNG of the requested size, generated in-test so the
// manifest fixture carries no copied assets.
function pngDataUri(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let crc = 0xffffffff;
    for (const b of body) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
    const out = Buffer.alloc(8 + body.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + body.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc(height * (1 + width * 4));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
  return 'data:image/png;base64,' + png.toString('base64');
}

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
  assert.deepEqual(result.checked.css, ['quiet-focus-network.css', 'css/app.css', 'css/viewer.css']);
  assert.deepEqual(result.checked.manifest, ['manifest.webmanifest']);
});

test('C19: the size snapshot covers every shipped file with raw and gzip bytes', () => {
  const result = runChecks(repoRoot);
  const byFile = new Map(result.sizes.map(s => [s.file, s]));
  for (const file of ['index.html', 'viewer.html', 'css/app.css', 'manifest.webmanifest', 'sw.js', 'files.json']) {
    assert.ok(byFile.has(file), `snapshot is missing ${file}`);
    assert.ok(byFile.get(file).bytes > 0 && byFile.get(file).gzip > 0, `${file} has no size`);
  }
  assert.equal(result.totals.files, result.sizes.length);
  assert.equal(result.totals.bytes, result.sizes.reduce((n, s) => n + s.bytes, 0));
  assert.ok(result.totals.gzip < result.totals.bytes);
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
  assert.deepEqual(errors, ['[size] js/app.js: shipped file is empty (0 bytes)']);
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
