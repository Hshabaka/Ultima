import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const source = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url),'utf8');
const boot = U => {const context={window:{Ultima:U},document:{addEventListener(){}}};
 for (const name of ['format','fields','tree','task-state','page-label']) runInNewContext(source(name), context);
 return context;
};
const U = {}; boot(U);
const label=U.pageLabel;
const json = x => JSON.parse(JSON.stringify(x));
test('explicit placeholder, literal title, whitespace, missing reference and Arabic',()=>{
  assert.deepEqual(json(label.describe({title:''})),{text:'Untitled',status:'empty',source:'placeholder'});
  assert.deepEqual(json(label.describe({title:'Untitled'},[['file','report.pdf']])),{text:'Untitled',status:'named',source:'title'});
  assert.deepEqual(json(label.describe(null)),{text:'Untitled',status:'missing',source:'placeholder'});
  assert.equal(label.title({title:'  '}),'  ');
  assert.equal(label.title({title:'  '},true),'Untitled');
  assert.equal(label.title({title:'  اجتماع ١٢  '}),'  اجتماع ١٢  ');
  assert.equal(label.title({title:'  اجتماع ١٢  '},true),'اجتماع ١٢');
  assert.equal(label.reference(null),'Missing page');
  assert.equal(label.reference({title:'Old name',deleted:true}),'Missing page');
  assert.equal(label.reference(null,''),'');
});
test('Search background attachment enrichment replaces only its own placeholder', async()=>{
 const rows=[{id:'literal',title:'Untitled',img:'one'},{id:'empty',title:'',img:'two'},
  {id:'space',title:'  ',img:'three'},{id:'reference',title:'',ref:'literal',img:'four'}];
 const U={el(){},register(){},store:{list:async()=>rows.map(x=>({path:`/nodes/${x.id}.json`,content:JSON.stringify(x)}))},
  tags:{list:async()=>[]},data:{list:async()=>[],read:async path=>JSON.stringify({name:path.split('/').pop().replace('.json','.pdf')})},
  home:{load:async()=>[]},outline:{attachmentName:()=>'',isRealPage:()=>true}};
 const context=boot(U);
 runInNewContext(source('search').replace('U.searchCore = {','U.searchCore = { build, addMedia,'),context);
 const index=await U.searchCore.build();
 await U.searchCore.addMedia(index,()=>true);
 const labels=Object.fromEntries(index.items.map(i=>[i.id,i.title]));
 assert.deepEqual(labels,{literal:'Untitled',empty:'two.pdf',space:'  ',reference:'Untitled'});
 assert.equal(U.searchCore.run(index,'one.pdf')[0].it.id,'literal');
 assert.equal(U.searchCore.run(index,'two.pdf')[0].it.id,'empty');
});
