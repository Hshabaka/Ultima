import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {bootScripts} from './fixtures/boot-scripts.mjs';
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const {rules,lifecycle}=JSON.parse(read('build/ownership.json'));
test('each unification rule names a live owner, an exception and a maintained check',()=>{
 const ids=rules.map(r=>r.id);
 assert.deepEqual(ids,[...Array.from({length:11},(_,i)=>'R'+String(i+1).padStart(2,'0')),'TASK-01/04']);
 for(const r of rules){
  assert.ok(r.owners.length&&r.checks.length&&r.exception);
  for(const path of r.owners.concat(r.checks))assert.ok(read(path).length,path);
 }
});
test('important literal IDs have owners and explicit lifecycle scopes in their own namespaces',()=>{
 for(const rows of Object.values(lifecycle)){
  assert.equal(new Set(rows.map(row=>row.name)).size,rows.length);
  for(const row of rows){assert.ok(row.scope);for(const p of row.owners){const bytes=read(p);if(row.name==='IndexedDB files, queue, meta')continue;assert.ok(bytes.includes(row.name),`${row.name} in ${p}`);}}
 }
});
test('locks and notification channels keep their wire names and are not migrated as data',()=>{
 for(const row of lifecycle.coordinationLocks){
  for(const path of row.owners) assert.ok(read(path).includes('navigator.locks'),path);
  if(row.name!=='ultima.sync')assert.ok(!lifecycle.devicePreferences.some(p=>p.name===row.name));
 }
 for(const row of lifecycle.coordinationChannels){
  assert.ok(read(row.owners[0]).includes(`new BroadcastChannel('${row.name}')`));
  assert.ok(!lifecycle.workspaceRecords.some(p=>p.name===row.name));
 }
});
test('the new pure decision files keep their shell order and do not access the DOM, stores or provider clients',()=>{
 const html=read('index.html');
 const scripts=bootScripts(html);
 for(const [unit,firstConsumer] of [['js/page-label.js','js/outline-editor.js'],['js/task-state.js','js/search.js'],['js/outline-list-rules.js','js/outline-editor.js'],['js/sync-presentation.js','js/sync.js']]){
  const i=scripts.indexOf(unit);assert.ok(i>0&&i<scripts.indexOf(firstConsumer));
  assert.doesNotMatch(read(unit),/\b(?:document|indexedDB|localStorage|fetch)\b|\bU\.(?:store|session|data|cloudFiles)\b/);
 }
 assert.ok(scripts.indexOf('js/theme.js')<scripts.indexOf('js/store.js'));
});

test('the viewer has its own shell and review files stay off the published allowlist',()=>{
 const viewer=Array.from(read('viewer.html').matchAll(/<script src="([^"]+)"/g),m=>m[1]);
 assert.deepEqual(viewer,['js/file-size-policy.js','js/viewer.js']);
 const files=JSON.parse(read('files.json')).files;
 assert.ok(files.includes('viewer.html'));
 assert.ok(!files.some(path=>path.startsWith('build/')||path.startsWith('docs/')));
});
