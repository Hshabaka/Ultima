import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const tabs = [{ id: 'work', name: 'Work' }, { id: 'nd', name: 'Not defined' }, { id: 'other', name: 'تاب آخر' }];
const make = (id, attrs = {}) => ({ id, title: id, v: 1, cb: 1, ...attrs });
async function fixture(rows, home = tabs) {
  const records = rows.map(n => ({ path: '/nodes/' + n.id + '.json', content: JSON.stringify(n) }));
  const U = { el() {}, register() {}, store: { list: async () => records }, tags: { list: async () => [] },
    data: { list: async () => [] }, home: { load: async () => home }, outline: { isRealPage: n => !n.t } };
  const ctx = { window: { Ultima: U }, document: { addEventListener() {} } };
  for (const m of ['format', 'tree', 'fields', 'task-state', 'page-label', 'tasks']) runInNewContext(script(m), ctx);
  // Bind the in-module model builder for the test without adding a production API.
  const graph = script('graph'); assert.ok(graph.includes('U.graphRender = render;'));
  runInNewContext(graph.replace('U.graphRender = render;', 'U.fixtureGraphBuild = build;'), ctx);
  return { U, tree: await U.tree.load() };
}
const plain = value => JSON.parse(JSON.stringify(value));
const capture = make('capture', {tab:'tasks'}), nested = make('nested', {parent:'capture', tab:'work'}), work = make('work-item', {tab:'work'});
const missing = make('missing', {tab:'gone-tab'}), ordinary = make('ordinary');

test('true source follows root ancestry, not child tab flags, task type, or tab order', async () => {
  const { U, tree } = await fixture([capture,nested,work,missing,ordinary]);
  const index = U.tree.locationIndex(tabs);
  assert.deepEqual(plain(index.forNode(tree,'nested')), {path:['capture','nested'],source:{kind:'tasks',id:'tasks',name:'Tasks',route:'tasks'},openRoute:'tasks'});
  assert.equal(index.forNode(tree,'work-item').source.id,'work');
  assert.equal(index.forNode(tree,'ordinary').source.id,'nd');
  assert.equal(U.tree.locationIndex([...tabs].reverse()).forNode(tree,'work-item').source.id,'work');
  assert.equal(index.forNode(tree,'does-not-exist').source,null);
  const hub = U.tasksHub.buildFrom(tree, [], {}, tabs);
  assert.equal(hub.find(x=>x.id==='nested').tab,'Tasks');
  assert.equal(hub.find(x=>x.id==='work-item').tab,'Work');
  assert.equal(hub.find(x=>x.id==='missing').tab,'Unknown tab');
});

test('reader fallback keeps a line reachable, but never claims it belonged to first tab', async () => {
  const { U, tree } = await fixture([ordinary,missing]);
  for(const t of [tabs, [tabs[0]], []]) {
    const index=U.tree.locationIndex(t), loc=index.forNode(tree,'missing');
    assert.deepEqual(plain(loc.source),{kind:'missing-tab',id:'',name:'Unknown tab',route:null});
    assert.equal(loc.openRoute,t.length?'h/work':'home');
  }
  assert.equal(U.tree.locationIndex([tabs[0]]).forNode(tree,'ordinary').source.kind,'default');
});

function edgeSet(graph, type) {
  return new Set(graph.edges.filter(e=>e.type===type).map(e=>graph.nodes[e.a].key+'>'+graph.nodes[e.b].key));
}

test('Graph uses one clickable built-in Tasks branch; unknown tabs attach only to Home', async () => {
  const ref = make('capture-ref',{tab:'tasks',t:'ref',ref:'work-item',cb:0});
  const { U }=await fixture([capture,nested,work,missing,ordinary,ref]);
  const graph=await U.fixtureGraphBuild('all'), parent=edgeSet(graph,'parent'), links=edgeSet(graph,'link');
  for(const key of ['ncapture>tasks','nnested>ncapture','tasks>root','nwork-item>h/work','nordinary>h/nd','nmissing>root']) assert.ok(parent.has(key),key);
  assert.ok(links.has('tasks>nwork-item'));
  assert.equal(graph.nodes.find(n=>n.key==='tasks').link,'tasks');
  assert.equal(graph.nodes.filter(n=>n.key==='tasks').length,1);
  assert.ok(!parent.has('ncapture>h/work'));
  const hidden=await U.fixtureGraphBuild('none');
  assert.ok(!hidden.nodes.some(n=>n.key==='tasks'||n.key==='ncapture'));
  const jump=await U.fixtureGraphBuild('none','p/nested');
  assert.ok(edgeSet(jump,'parent').has('ncapture>tasks'));
});

test('Graph cap keeps the built-in branch and does not attach descendants to a false parent', async () => {
  const many=Array.from({length:310},(_,i)=>make('extra-'+i,{tab:'work'}));
  const { U }=await fixture([capture,nested,work,missing,...many]);
  const graph=await U.fixtureGraphBuild('all');
  assert.ok(graph.nodes.length>300);
  const parent=edgeSet(graph,'parent');
  assert.ok(parent.has('ncapture>tasks'));
  assert.ok(parent.has('nnested>ncapture'));
  assert.ok(parent.has('nmissing>root'));
});
