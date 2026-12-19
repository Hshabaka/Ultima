import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const text={};for(const name of ['format','tree'])text[name]=readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
function fixture(n){
 const records=Array.from({length:n},(_,i)=>({path:`/nodes/pg${i}.json`,content:JSON.stringify({v:1,id:`pg${i}`,parent:i?'pg0':null,title:`Page ${i}`,deleted:false})}));
 const U={store:{list:async()=>records}},writes=[];
 for(const program of Object.values(text))runInNewContext(program,{window:{Ultima:U},localStorage:{getItem:()=>null}});
 U.tree.patch=async (id,patch)=>writes.push({id,...patch});return {tree:U.tree,writes,records};
}
test('B30: an over-limit subtree is rejected before any write',async()=>{
 const {tree,writes}=fixture(10001);assert.equal(await tree.count('pg0'),10001);
 await assert.rejects(tree.remove('pg0'),{kind:'soft-delete-limit'});assert.equal(writes.length,0);
});
test('B30: exactly 10,000 pages remain eligible',async()=>{
 const {tree,writes}=fixture(10000);
 assert.equal(await tree.remove('pg0'),10000);assert.equal(new Set(writes.map(x=>x.id)).size,10000);
 assert.equal(writes.every(x=>x.deleted&&x.dt===writes[0].dt), true);
});

test('B30: the write path rechecks the cap after a stale count',async()=>{
 const {tree,writes,records}=fixture(10000);
 assert.equal(await tree.count('pg0'),10000);
 records.push({path:'/nodes/late.json',content:JSON.stringify({v:1,id:'late',parent:'pg0',title:'Arrived later'})});
 await assert.rejects(tree.remove('pg0'),{kind:'soft-delete-limit'});assert.equal(writes.length,0);
});
