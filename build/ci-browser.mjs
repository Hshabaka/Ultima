// Keep the current protected suite order and options in one place; opt-in new
// disposable browser groups via build/<name>.ci.playwright.mjs. No YAML edits.
import { parseArgs } from 'node:util';
import { readFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';

const scriptName = /^[a-z0-9][a-z0-9.-]*\.mjs$/;
const automaticTest = /^[a-z0-9][a-z0-9-]*\.ci\.playwright\.mjs$/;
const fixedFixtures = ['fixtures/c09-public-310-preclaim.js'];

const { values } = parseArgs({ options: {
  source: { type: 'string' }, target: { type: 'string' }, frozen: { type: 'string' }, list: { type: 'boolean' },
} });
if (!values.source || (!values.list && (!values.target || !values.frozen))) {
  throw new Error('Usage: node build/ci-browser.mjs --source build [--list | --target DIR --frozen DIR]');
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
const rows = [...legacy, ...extra.map(file => ({ file }))];
if (values.list) console.log(JSON.stringify(rows, null, 2));
else {
  const target = resolve(values.target);
  const paths = { '@shots': join(target, 'shots'), '@frozen': resolve(values.frozen) };
  for (const file of new Set([...rows.map(row => row.file), ...fixedFixtures])) {
    const destination = join(target, 'build', file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(source, file), destination);
  }
  for (const row of rows) {
    const env = { ...process.env };
    for (const [key, value] of Object.entries(row.env || {})) env[key] = paths[value] ?? value;
    console.log(`Browser group: ${row.file}`);
    const run = spawnSync(process.execPath, [join(target, 'build', row.file)], { env, stdio: 'inherit' });
    if (run.error) throw run.error;
    if (run.status !== 0) process.exit(run.status || 1);
  }
}
