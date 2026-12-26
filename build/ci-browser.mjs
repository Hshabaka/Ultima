// The protected suite keeps its original order and discovers new *.ci.playwright.mjs groups.
// Item 4 runs the separately classified additional groups under the same workflow job.
import { parseArgs } from 'node:util';
import { readFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const scriptName = /^[a-z0-9][a-z0-9.-]*\.mjs$/;
const automaticTest = /^[a-z0-9][a-z0-9-]*\.ci\.playwright\.mjs$/;
const fixedFixtures = ['fixtures/c09-public-310-preclaim.js', 'qualification/item13-device-register.playwright.mjs'];
const sharedFixtures = ['fixtures/item13-post-enrollment.mjs'];

const { values } = parseArgs({ options: {
  source: { type: 'string' }, target: { type: 'string' }, frozen: { type: 'string' }, list: { type: 'boolean' },
  suite: { type: 'string', default: 'protected' }, jobs: { type: 'string', default: '1' }, match: { type: 'string' }, range: { type: 'string' },
} });
if (!values.source || (!values.list && (!values.target || (values.suite === 'protected' && !values.frozen)))) {
  throw new Error('Usage: node build/ci-browser.mjs --source build [--list | --target DIR --frozen DIR] [--suite protected|item4] [--jobs N] [--match REGEXP] [--range FIRST:LAST]');
}
const source = resolve(values.source);
const legacy = JSON.parse(readFileSync(new URL('./ci-browser-legacy.json', import.meta.url), 'utf8'));
if (!Array.isArray(legacy) || !legacy.length || legacy.some(row => !scriptName.test(row.file))) {
  throw new Error('Invalid protected browser group list');
}
const files = readdirSync(source, { withFileTypes: true }).filter(file => file.isFile()).map(file => file.name);
for (const row of legacy) if (!files.includes(row.file)) throw new Error(`Missing protected browser group: ${row.file}`);
const extra = files.filter(file => automaticTest.test(file)).sort();
if (extra.some(file => legacy.some(row => row.file === file))) throw new Error('A newly discovered browser group was listed twice');
const protectedRows = [...legacy, ...extra.map(file => ({ file }))];
const item4 = values.suite === 'item4';
const jobs = Number(values.jobs);
if ((!item4 && values.suite !== 'protected') || !Number.isInteger(jobs) || jobs < 1 || jobs > 4 || (!item4 && (values.match || jobs !== 1))) {
  throw new Error('Invalid browser suite, match filter or concurrency');
}
let rows = protectedRows;
if (item4) {
  const inventory = JSON.parse(readFileSync(new URL('./ci-browser-item4.json', import.meta.url), 'utf8'));
  const protectedNames = new Set(protectedRows.map(row => row.file));
  const tracked = new Set();
  for (const row of inventory.rows) {
    if (!scriptName.test(row.file) || !row.file.endsWith('.playwright.mjs') || protectedNames.has(row.file) || !files.includes(row.file)) {
      throw new Error(`Invalid or duplicate item 4 browser group: ${row.file}`);
    }
    const key = JSON.stringify([row.file, row.env || {}]);
    if (tracked.has(key)) throw new Error(`Repeated item 4 browser execution: ${row.file}`);
    tracked.add(key);
  }
  for (const file of inventory.removed) {
    if (!scriptName.test(file) || files.includes(file)) throw new Error(`Retired browser group still present: ${file}`);
  }
  const assigned = new Set([...protectedNames, ...inventory.rows.map(row => row.file),
    'd09-storage-login-roundtrip.playwright.mjs', 'c13-shell-css.playwright.mjs']);
  const uncovered = files.filter(file => file.endsWith('.playwright.mjs') && !assigned.has(file));
  if (uncovered.length) throw new Error(`Unassigned browser groups: ${uncovered.join(', ')}`);
  const filter = values.match && new RegExp(values.match);
  rows = filter ? inventory.rows.filter(row => filter.test(row.file)) : inventory.rows;
  if (!rows.length) throw new Error('No item 4 browser groups selected');
}
if(values.range) {
  if(process.env.GITHUB_ACTIONS==='true'||values.match)throw new Error('Browser row ranges are only for local qualification, without a name filter');
  const bounds=values.range.match(/^([1-9]\d*):([1-9]\d*)$/);
  if(!bounds||+bounds[1]>+bounds[2]||+bounds[2]>rows.length)throw new Error('Invalid browser row range');
  rows=rows.slice(+bounds[1]-1,+bounds[2]);
}
if (values.list) console.log(JSON.stringify(rows, null, 2));
else {
  const target = resolve(values.target);
  const paths = { '@shots': join(target, 'shots'), '@frozen': resolve(values.frozen || target) };
  for (const file of new Set([...rows.map(row => row.file), ...sharedFixtures, ...(item4 ? [] : fixedFixtures)])) {
    const destination = join(target, 'build', file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(source, file), destination);
  }
  function rowEnv(row) {
    const env = { ...process.env };
    for (const [key, value] of Object.entries(row.env || {})) {
      env[key] = value.startsWith('@item4-fixtures/') ? join(target, value.slice(1)) : paths[value] ?? value;
    }
    return env;
  }
  if (!item4) {
    for (const row of rows) {
      console.log(`Browser group: ${row.file}`);
      const run = spawnSync(process.execPath, [join(target, 'build', row.file)], { env: rowEnv(row), stdio: 'inherit' });
      if (run.error) throw run.error;
      if (run.status !== 0) process.exit(run.status || 1);
    }
  } else {
    const url = new URL(process.env.BASE);
    if (url.origin !== `http://127.0.0.1:${url.port}` || !url.port || url.pathname !== '/' || url.username || url.password) {
      throw new Error('Item 4 browser tests require a disposable HTTP loopback origin');
    }
    const begin = performance.now();
    let cursor = 0, failed = 0;
    await Promise.all(Array.from({ length: jobs }, async () => {
      while (cursor < rows.length) {
        const row = rows[cursor++];
        const start = performance.now();
        const label = `${row.file}${row.env ? ` ${JSON.stringify(row.env)}` : ''}`;
        const result = await new Promise(resolveRun => {
          const run = spawn(process.execPath, [join(target, 'build', row.file)], { env: rowEnv(row), stdio: ['ignore','pipe','pipe'], timeout: 240_000 });
          let output = '';
          for (const stream of [run.stdout, run.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-64_000); });
          run.once('error', error => resolveRun({ code: 1, output: error.message }));
          run.once('close', (code, signal) => resolveRun({ code: code ?? 1, output, signal }));
        });
        console.log(`${result.code ? 'FAIL' : 'PASS'} ${((performance.now()-start)/1000).toFixed(1)}s ${label}${result.signal ? ` ${result.signal}` : ''}`);
        if (result.output.trim()) console.log(result.output.trim());
        if (result.code) failed++;
      }
    }));
    console.log(`Item 4 browser suite: ${rows.length - failed}/${rows.length} passed in ${((performance.now()-begin)/1000).toFixed(1)}s`);
    if (failed) process.exitCode = 1;
  }
}
