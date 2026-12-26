import assert from 'node:assert/strict';
import {bootScripts} from './fixtures/boot-scripts.mjs';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const U={};runInNewContext(read('js/outline-list-rules.js'),{window:{Ultima:U}});
const {next,forRow}=U.outlineListRules;
const group=(...types)=>types.map((t,i)=>Object.freeze({id:`row-${i}`,t}));
function full(siblings,visible=()=>true){
 let n=0;
 return siblings.flatMap((row,i)=>{n=next(n,row.t);return visible(row,i)?[n]:[];});
}
test('full, nested and single-row numbering agree, restarting after each separator',()=>{
 const rows=Object.freeze(group('ol','ol','ul','ol','', 'ol','ol','ref','ol',null));
 const nums=[1,2,0,1,0,1,2,0,1,0];
 assert.deepEqual(full(rows),nums);
 assert.deepEqual(rows.map(row=>forRow(rows,row)),nums);
 assert.deepEqual(full(group('ol','ol')), [1,2]);
});
test('a compact projection still counts invisible siblings and separators',()=>{
 const rows=group('ol','ol','ol','ul','ol','ol');
 assert.deepEqual(full(rows,(_,i)=>[2,5].includes(i)),[3,2]);
 assert.equal(forRow(rows,rows[2]),3);
 assert.equal(forRow(rows,rows[5]),2);
});
test('when a redraw row is outside the supplied siblings, keep the existing trailing-run fallback',()=>{
 assert.equal(forRow(group('ol','ul','ol','ol'),{id:'missing',t:'ol'}),3);
 assert.equal(forRow([], {id:'missing',t:'ol'}),1);
 assert.equal(forRow(group('ol'),{id:'missing',t:'ul'}),0);
});
test('web shell and precache include the shared rules before the Outline without touching the separate viewer',()=>{
 const include='js/outline-list-rules.js', scripts=bootScripts(read('index.html'));
 assert.ok(scripts.includes(include)&&scripts.indexOf(include)<scripts.indexOf('js/outline-editor.js'));
 assert.ok(JSON.parse(read('files.json')).files.includes('js/workspace-ui-bundle.js'));
 assert.ok(!bootScripts(read('viewer.html')).includes(include));
});
