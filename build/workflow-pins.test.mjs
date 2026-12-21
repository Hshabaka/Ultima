/* CI workflow policy: external actions use immutable refs and each current
   workflow declares a least-privilege baseline and finite job timeouts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const folder=new URL('../.github/workflows/',import.meta.url);
function errors(text){
 const missing=[];
 if(!/^permissions:\s*\n\s+contents:\s*read\b/m.test(text))missing.push('missing explicit read-only contents baseline');
 for(const line of text.split('\n')){
  const value=/^\s*(?:-\s*)?uses:\s*(['"]?)([^\s'"]+)\1/.exec(line)?.[2];
  if(value&&!value.startsWith('./')&&!/^[^@]+@[0-9a-f]{40}$/i.test(value))missing.push('mutable external action reference');
 }
 const jobs=text.split(/^jobs:[ \t]*$/m)[1]||'';
 const jobHeaders=[...jobs.matchAll(/^  ([a-zA-Z0-9_-]+):[ \t]*$/gm)];
 if(!jobHeaders.length)missing.push('no jobs found');
 jobHeaders.forEach((hit,i)=>{
  const job=jobs.slice(hit.index,jobHeaders[i+1]?.index??jobs.length);
  const timeout=/^    timeout-minutes:\s*([1-9][0-9]*)(?:[ \t]*(?:#.*)?)?$/m.exec(job)?.[1];
  if(!timeout||Number(timeout)>60)missing.push(`job ${hit[1]} lacks a bounded timeout`);
 });
 return missing;
}
test('C21 protected repository workflows use pinned actions and bounded jobs',()=>{
 const files=readdirSync(folder).filter(name=>/\.ya?ml$/.test(name));assert.ok(files.length);
 for(const f of files)assert.deepEqual(errors(readFileSync(new URL(f,folder),'utf8')),[],f);
});
test('C21 synthetic unpinned action and missing job timeout fail independently',()=>{
 const base='permissions:\n  contents: read\njobs:\n  test:\n    timeout-minutes: 15\n    steps:\n      - uses: fixture/action@0123456789abcdef0123456789abcdef01234567\n';
 assert.deepEqual(errors(base),[]);
 assert.deepEqual(errors(base.replace(/@[0-9a-f]+/,'@v4')),['mutable external action reference']);
 assert.deepEqual(errors(base.replace('    timeout-minutes: 15\n','')),['job test lacks a bounded timeout']);
 assert.deepEqual(errors(base.replace('contents: read','contents: write')),['missing explicit read-only contents baseline']);
});
