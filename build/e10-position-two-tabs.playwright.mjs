/* E10 same line moved/reordered by two connected local tabs; unrelated title edit must survive. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const engine=process.env.ENGINE||'chromium';
const b=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 await a.evaluate(async()=>{
  const U=Ultima;
  await U.tree.createFromDraft('move-a',{title:'Root A',order:10});
  await U.tree.createFromDraft('move-b',{title:'Root B',order:20});
  await U.tree.createFromDraft('move-c',{title:'Moving line',order:30});
  await U.tree.createFromDraft('move-d',{title:'Existing child',parent:'move-b',order:100});
 });
 const href=new URL('#/h/nd',base).href;
 await Promise.all([a.goto(href),z.goto(href)]);
 const item=p=>p.locator('.oitem[data-id="move-c"]');
 const line=p=>item(p).locator('textarea[data-id="move-c"]');
 await line(a).waitFor();await line(z).waitFor();
 const read=p=>p.evaluate(async()=>{const n=JSON.parse(await Ultima.data.read('/nodes/move-c.json'));return {parent:n.parent,order:n.order,title:n.title};});
 const initial=await read(a);assert.deepEqual(initial,{parent:null,order:30,title:'Moving line'});
 await line(a).press('Tab');assert.equal(await a.evaluate(()=>Ultima.outline.flushAndCheck()),true);
 const moved=await read(a);assert.equal(moved.parent,'move-b');assert.ok(moved.order>100);
 assert.equal(await line(z).inputValue(),'Moving line');
 await line(z).fill('New title from stale structure tab');await line(z).press('Alt+ArrowUp');
 await z.evaluate(()=>Ultima.outline.flushAndCheck());
 const state=await read(a);
 if(process.env.BASELINE==='1') {
  assert.equal(state.parent,moved.parent);assert.notEqual(state.order,moved.order);assert.equal(state.title,'New title from stale structure tab');
  console.log('Baseline: stale root reorder overwrote the newer row order inside a different parent.');
 } else {
  await z.getByText(/position changed in another tab/i).waitFor();
  assert.deepEqual(state,{...moved,title:'New title from stale structure tab'});
  assert.equal(await item(z).evaluate(e=>e.parentElement.closest('.oitem')?.dataset.id),'move-b');
  console.log('Stale root reorder was refused; newer parent/order and independent title both survived.');
  await a.evaluate(async()=>{await Ultima.tree.createFromDraft('drag-target',{title:'Drag target',order:1000});await Ultima.tree.createFromDraft('drag-source',{title:'Drag source',order:2000});});
  await a.reload({waitUntil:'domcontentloaded'});
  const from=a.locator('.oitem[data-id="drag-source"] > .oline .bul'),target=a.locator('.oitem[data-id="drag-target"] > .oline');
  await from.scrollIntoViewIfNeeded();await target.waitFor();
  const f=await from.boundingBox(),t=await target.boundingBox();assert.ok(f&&t);
  const x=f.x+f.width/2,y=f.y+f.height/2;
  await a.mouse.move(x,y);await a.mouse.down();await a.locator('.oline.dragging').waitFor();
  await a.mouse.move(x+80,t.y+t.height-2,{steps:8});await a.locator('.dropmark').waitFor();await a.mouse.up();
  await a.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/drag-source.json')).parent==='drag-target');
  console.log('Fresh ordinary drag still moves the line into its visible destination.');
 }
}finally{await b.close();}
