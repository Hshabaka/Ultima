import { test } from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {bootScripts} from './fixtures/boot-scripts.mjs';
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
  for (const source of new Set([...paths.cache, ...paths.pdf, ...paths.generation_bundle, ...(paths.shell_styles||[]), ...paths.startup_bundles.flatMap(g=>g.sources), ...Object.values(paths.serve), configPath, generator, pages])) {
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
    const omitted = data.files.find(f => f === 'js/workspace-ui-bundle.js');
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
  for (const dependency of ['js/home-network-dock.js', 'js/backup.js']) {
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
      if (substitute) data.pdf[2] = 'js/home-network-dock.js'; else data.pdf.splice(2, 1);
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
  const dir = sample(t), shell = join(dir, 'index.html'), app = join(dir, 'js/app.js');
  const before = json(join(dir, manifestPath)).deviceRelease;
  const readTag = () => readFileSync(shell, 'utf8').match(/data-device-release="([a-f0-9]{64})"/)[1];
  assert.match(before, /^[a-f0-9]{64}$/);
  assert.equal(readTag(), before);
  writeFileSync(app, readFileSync(app, 'utf8') + '\n/* Fixture-only changed release. */\n');
  check(run(dir, generator, '--check'), 1, /Startup bundle is stale/);
  check(run(dir, generator));
  const after = json(join(dir, manifestPath)).deviceRelease;
  assert.notEqual(after, before);
  assert.equal(readTag(), after);
  check(run(dir, generator, '--check'));
  writeFileSync(shell, readFileSync(shell, 'utf8').replace(after, 'bad'));
  check(run(dir, generator), 1, /hexadecimal device release tag/);
});


test('generation bundle includes all sources in order and is the only served generation script', t => {
  const dir = sample(t), bundle = 'js/generation-bundle.js', sources = paths.generation_bundle;
  const generated = readFileSync(join(root, bundle), 'utf8');
  let prior = -1;
  for (const source of sources) {
    const next = generated.indexOf(`/* ${source} */`);
    assert.ok(next > prior); prior = next;
    assert.ok(generated.includes(readFileSync(join(dir, source), 'utf8')));
  }
  check(run(dir, pages, '--out', 'out'));
  const independentlyAssembled='/* Generated in order by build/release_manifest.py; edit the source modules. */\n'+
    sources.map(p=>{const raw=readFileSync(join(dir,p),'utf8');return `;\n/* ${p} */\n${raw}${raw.endsWith('\n')?'':'\n'}`;}).join('');
  assert.equal(readFileSync(join(dir,'out',bundle),'utf8'),independentlyAssembled);
  const shell=join(dir,'index.html'), html=readFileSync(shell,'utf8');
  writeFileSync(shell,html.replace('</head>','<link rel=preload as=script href=./js/onedrive.js></head>'));
  check(run(dir,generator),1,/duplicate generation bundle source/);
  writeFileSync(shell,html);
  for (const source of sources) assert.ok(!existsSync(join(dir, 'out', source)));
  const source = join(dir, sources[0]);
  writeFileSync(source, readFileSync(source, 'utf8') + '\n/* Changed synthetic source copy. */\n');
  check(run(dir, generator, '--check'), 1, /Generation bundle is stale/);
  check(run(dir, pages, '--out', 'stale'), 1, /Generation bundle is stale/);
  assert.ok(!existsSync(join(dir, 'stale')));
  check(run(dir, generator));
  check(run(dir, generator, '--check'));
  assert.ok(readFileSync(join(dir, bundle), 'utf8').includes('Changed synthetic source copy'));
});


test('startup bundles are exact, only served once and preserve the approved source order',t=>{
  const dir=sample(t), shell=join(dir,'index.html');
  const before=readFileSync(shell,'utf8');
  const prebundleOrder='2d7be60645b2ced9ce53ca47f64f8ea0a1b0a9f22c740009d7f04e3af6db9d29';
  assert.equal(createHash('sha256').update(bootScripts(before).join('\n')+'\n').digest('hex'),prebundleOrder);
  check(run(dir,pages,'--out','out'));
  for(const g of paths.startup_bundles) {
    const parts=g.sources.map(p=>({p,raw:readFileSync(join(dir,p),'utf8')}));
    const independentlyAssembled='/* Generated in order by build/release_manifest.py; edit the source modules. */\n'+
      parts.map(r=>`;\n/* ${r.p} */\n${r.raw}${r.raw.endsWith('\n')?'':'\n'}`).join('');
    assert.equal(readFileSync(join(dir,'out',g.path),'utf8'),independentlyAssembled);
    assert.ok(g.sources.every(p=>!existsSync(join(dir,'out',p))));
    const source=g.sources[0], file=join(dir,source);
    writeFileSync(file,parts[0].raw+'\n/* Source drift. */\n');
    check(run(dir,generator,'--check'),1,/Startup bundle is stale/);
    check(run(dir,pages,'--out','stale'),1,/Startup bundle is stale/);
    writeFileSync(file,parts[0].raw);
    writeFileSync(shell,before.replace('</head>',`<link rel=preload as=script href=./${source}></head>`));
    check(run(dir,generator),1,/duplicate startup bundle/);
    writeFileSync(shell,before.replace('</body>',`<script src="${g.path}"></script></body>`));
    check(run(dir,generator),1,/duplicate startup bundle/);
    writeFileSync(shell,before);
    editJson(dir,configPath,c=>{c.serve[source]=source;});
    check(run(dir,pages,'--out','duplicate'),1,/duplicate startup bundle/);
    editJson(dir,configPath,c=>{delete c.serve[source];});
    check(run(dir,generator,'--check'));
  }
});


test('combined shell styles exactly preserve both source sheets in order and can neither drift nor serve twice',t=>{
  const dir=sample(t), parts=paths.shell_styles, output='workspace-shell.css';
  const expected=Buffer.concat(parts.flatMap(p=>[readFileSync(join(dir,p)),Buffer.from('\n')]));
  check(run(dir,pages,'--out','out'));
  assert.deepEqual(readFileSync(join(dir,'out',output)),expected);
  assert.ok(parts.every(p=>!existsSync(join(dir,'out',p))));
  const source=join(dir,parts[1]), old=readFileSync(source,'utf8');
  writeFileSync(source,old+'\n/* fixture drift */');check(run(dir,generator,'--check'),1,/stylesheet bundle is stale/);
  writeFileSync(source,old+'body { background-image:url(../altered.png); }');check(run(dir,generator),1,/relative URL/);
  writeFileSync(source,old);
  editJson(dir,configPath,c=>{c.serve[parts[1]]=parts[1];});check(run(dir,pages,'--out','other'),1,/duplicate shell stylesheet/);
});
