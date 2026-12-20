/* Two live local tabs: an old Recovered row must not undo a move or restore a deleted note. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try{
 for(const mode of ['moved','deleted','parent-returned','unchanged']){
  const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
  try{
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
   const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9000);
   await a.goto(base.href);await a.locator('#signin.on').waitFor();
   await a.evaluate(async()=>{const U=Ultima;await U.tree.createFromDraft('recovery-child',{title:'Unplaced synthetic note',parent:'missing-home',order:42});await U.tree.createFromDraft('current-home',{title:'Current destination',order:5});});
   await z.goto(base.href);await z.locator('#signin.on').click();await z.getByRole('button',{name:'Settings',exact:true}).click();await z.locator('button[data-tab="bin"]').click();await z.locator('button[data-pane="recovered"]').click();
   const restore=z.getByRole('button',{name:'Restore to Home',exact:true});await restore.waitFor();
   const read=p=>p.evaluate(async()=>JSON.parse(await Ultima.data.read('/nodes/recovery-child.json')));
   const original=await read(a);assert.equal(original.parent,'missing-home');assert.equal(original.deleted,false);
   await a.evaluate(async mode=>{
    const U=Ultima;
    if(mode==='moved')await U.tree.patch('recovery-child',{parent:'current-home',order:73,title:'Newly edited title'});
    else if(mode==='deleted')await U.tree.remove('recovery-child');
    else if(mode==='parent-returned') await U.tree.createFromDraft('missing-home',{title:'Recovered parent added',order:5});
   },mode);
   const latest=await read(a);assert.equal(await restore.isVisible(),true);await restore.click();
   if(mode==='unchanged') {
    await z.waitForFunction(async()=>{const n=JSON.parse(await Ultima.data.read('/nodes/recovery-child.json'));return n.parent===null&&!n.deleted;});
    const recovered=await read(a);assert.equal(recovered.title,original.title);assert.equal(recovered.order,original.order);console.log('Current unplaced page: restored successfully, title and order unchanged.');
   } else if(process.env.BASELINE==='1'){
    await z.waitForFunction(async()=>{const n=JSON.parse(await Ultima.data.read('/nodes/recovery-child.json'));return n.parent===null&&!n.deleted;});
    assert.notDeepEqual(await read(a),latest);console.log(mode+': stale Recovered control rewrote the current position/state');
   } else {
    const dlg=z.getByRole('dialog',{name:'Page was not moved',exact:true});await dlg.getByText(/saved page or its parent changed/i).waitFor();
    assert.deepEqual(await read(a),latest);
    if(process.env.SHOTS&&mode==='moved') await z.screenshot({path:process.env.SHOTS+'/recovered-stale-move.png',animations:'disabled'});
    await dlg.getByRole('button',{name:'Back to Recovered',exact:true}).click();await restore.waitFor({state:'hidden'});
    console.log(mode+': stale Recovered action refused, exact newer record unchanged');
   }
  }finally{await c.close();}
 }
}finally{await b.close();}
