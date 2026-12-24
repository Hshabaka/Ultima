/* Run exact current app; compare real loaded records with a separate synthetic tree projection. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE); assert.equal(base.hostname,'127.0.0.1');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 const c=await b.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'c14-fixture',exp:Date.now()+3600000}));});
 const p=await c.newPage();p.setDefaultTimeout(7000); const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(base.href);await p.locator('#signin.on').waitFor();
 const matrix=await p.evaluate(async()=>{
  const U=Ultima;
  const rows=[['root','Visible test root',null,false],['child','Visible test child','root',false],['deleted','Deleted test root',null,true],['under-deleted','Under deleted test root','deleted',false],['orphan','Orphan test root','missing',false],['under-orphan','Under orphan test root','orphan',false],['loop-a','Loop test A','loop-b',false],['loop-b','Loop test B','loop-a',false]];
  for(const [id,title,parent,deleted] of rows)await U.data.save('/nodes/'+id+'.json',U.format.encode({id,title,parent,deleted,cb:1}));
  const t=await U.tree.load(), tasks=await (await U.loadTasksModel()).build();
  return {tree:Object.fromEntries(rows.map(([id])=>[id,t.visible(id)])), tasks:tasks.items.map(x=>x.id).sort(),recovered:t.recovered().map(r=>r.id).sort()};
 });
 assert.deepEqual(matrix,{tree:{root:true,child:true,deleted:false,'under-deleted':false,orphan:false,'under-orphan':false,'loop-a':false,'loop-b':false},tasks:['child','root'],recovered:['loop-a','loop-b','orphan','under-orphan']});
 async function graph(){
  await p.evaluate(()=>Ultima.go('graph'));
  const cv=p.locator('canvas.gcv');await cv.waitFor();await p.waitForFunction(()=>!document.querySelector('.gcap:not([hidden])'));
  await cv.focus();await cv.press('Home');const live=p.locator('.glive');
  const first=await live.textContent(); const n=Number(first.match(/of (\d+)/)?.[1]); assert.ok(n>2);
  const labels=[];
  for(let i=0;i<n;i++){labels.push((await live.textContent()).split(', ')[0]);await cv.press(']');}
  assert.equal(new Set(labels).size,n);return labels;
 }
 const actual=await graph();
 assert.ok(actual.includes('Visible test root')&&actual.includes('Visible test child'));
 for(const label of ['Deleted test root','Under deleted test root','Orphan test root','Under orphan test root','Loop test A','Loop test B'])assert.ok(!actual.includes(label));
 await p.evaluate(()=>Ultima.go('home'));await p.waitForURL('**/#');
 const projection=await p.evaluate(async()=>{
  const U=Ultima, load=U.tree.load;
  U.tree.load=async()=>{const t=await load();t.nodes['under-orphan'].parent='orphan';delete t.nodes['under-orphan']._recovered;return t;};
  const t=await U.tree.load();return {childVisible:t.visible('under-orphan'),parentRecovered:t.nodes.orphan._recovered};
 });
 assert.deepEqual(projection,{childVisible:false,parentRecovered:true});
 const projected=await graph();
 const mismatch=projected.includes('Under orphan test root');
 assert.equal(mismatch,process.env.BASELINE==='1');
 console.log(JSON.stringify({matrix,actual,projection,projected,mismatch,scope:'The recovered-parent projection was synthetic; ordinary stored records did not diverge.'}));
 assert.deepEqual(errors,[]);
}finally{await b.close();}
