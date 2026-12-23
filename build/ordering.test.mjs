import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const U={}; const ctx={window:{Ultima:U}};
for(const m of ['format','tree','fields','home-tabs-view']) runInNewContext(readFileSync(new URL(`../js/${m}.js`,import.meta.url),'utf8'),ctx);
const routes=rows=>Array.from(rows,r=>r.route);
test('the stable tree rank is numeric first, then ID; equal IDs and ranks return zero',()=>{
 const rows=[{order:10,id:'0'},{order:2,id:'2'},{order:2,id:'2'},{order:2,id:'10'},{order:3,id:'ع'},{order:3,id:'b'}];
 assert.deepEqual(rows.slice().sort(U.tree.byOrder).map(r=>r.id),['10','2','2','b','ع','0']);
 assert.equal(U.tree.byOrder(rows[1],rows[2]),0);
});
test('dock and shortcut orders share migration mechanics but keep separate route sets',()=>{
 const data={tabs:[{id:'work',name:'عمل'},{id:'two',name:'2'},{id:'ten',name:'10'}],shortcutOrder:['tags','h/two','tasks','unknown','tags','h/ten']};
 const before=JSON.stringify(data);
 assert.deepEqual(routes(U.home.shortcutEntries(data)),['tags','h/two','tasks','h/ten','h/work','search','graph']);
 assert.deepEqual(routes(U.home.dockEntries(data)),['tags','tasks','search','graph']);
 assert.equal(JSON.stringify(data),before);
 data.dockOrder=['graph','h/ten','graph','home','search'];
 assert.deepEqual(routes(U.home.dockEntries(data)),['graph','search','tasks','tags']);
 assert.deepEqual(routes(U.home.shortcutEntries(data)),['tags','h/two','tasks','h/ten','h/work','search','graph']);
 data.dockOrder=[];
 assert.deepEqual(routes(U.home.dockEntries(data)),['search','tasks','graph','tags']);
});
test('display-name ordering stays current-locale, distinct from stored rank',()=>{
 const values=['عمل ١٠','ملف ٢','File 2','File 10','file','ملف ١٠','File 2'];
 const old=values.slice().sort((a,b)=>a.localeCompare(b));
 assert.deepEqual(values.slice().sort(U.fields.compareDisplayName),old);
 assert.equal(U.fields.compareDisplayName('عمل','عمل'),0);
});
