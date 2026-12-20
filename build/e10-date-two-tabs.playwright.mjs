/* E10 tagged Date cohorts from two live tabs, actual picker, synthetic user records. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8983/');
assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 for(const route of ['outline','item']){
  const c=await b.newContext({serviceWorkers:'block',viewport:{width:390,height:820}});
  try {
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');if(!localStorage.getItem('ultima.od.token'))localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
   const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
   await a.goto(base.href);await a.locator('#signin.on').waitFor();
   await a.evaluate(async()=>{
    const U=Ultima;
    await U.tree.createFromDraft('e10-date',{title:'Synthetic dated Item'});
    await U.data.save('/tags/e10-date-tag.json',JSON.stringify({v:1,id:'e10-date-tag',name:'Synthetic tag',fields:[{id:'due',name:'Fixture date',type:'date'},{id:'detail',name:'Unrelated field',type:'text'}]}));
    await U.tags.tag('e10-date','e10-date-tag');
    await U.tags.setValues('e10-date','e10-date-tag',{due:'2026-12-18T12:35','due~r':'at','due~p':'weekly',detail:'Independent value'});
   });
   const href=new URL(route==='outline'?'#/h/nd':'#/p/e10-date',base).href;
   await Promise.all([a.goto(href),z.goto(href)]);
   const date=p=>p.getByRole('button',{name:'Fixture date',exact:true});
   async function open(p){if(route==='outline'&&await date(p).count()===0) await p.locator('.oitem[data-id="e10-date"]').getByRole('button',{name:'Edit Fixture date',exact:true}).click();await date(p).click();}
   await open(a);await open(z);
   const read=(p)=>p.evaluate(async()=> (await Ultima.tags.dataOf('e10-date')).values['e10-date-tag']);
   async function choose(p,day){const dlg=p.getByRole('dialog',{name:'Date',exact:true});await dlg.getByRole('button',{name:day,exact:true}).click();await dlg.getByRole('button',{name:'Done',exact:true}).click();}
   await choose(a,'2026-12-21');await a.waitForFunction(async()=> (await Ultima.tags.dataOf('e10-date')).values['e10-date-tag'].due==='2026-12-21T12:35');
   await a.evaluate(()=>Ultima.tags.setValue('e10-date','e10-date-tag','detail','Independent newer value'));
   await choose(z,'2026-12-22');
   const stable={due:'2026-12-21T12:35','due~r':'at','due~p':'weekly',detail:'Independent newer value'};
   if(process.env.BASELINE==='1'&&route==='outline') {
    await z.waitForFunction(async()=> (await Ultima.tags.dataOf('e10-date')).values['e10-date-tag'].due==='2026-12-22T12:35');
    assert.deepEqual(await read(a),{...stable,due:'2026-12-22T12:35'});console.log('Outline Date: latest date silently replaced by stale tab before E10 fix.');
   } else {
    await z.locator('#savemsg').getByText(/saved field changed/i).waitFor();assert.deepEqual(await read(a),stable);
    if(route==='outline'){
     await z.getByRole('button',{name:'Review field change',exact:true}).click();const review=z.getByRole('dialog',{name:'Review field change',exact:true});
     await review.getByText('2026-12-21T12:35 | Reminder: on | Repeat: weekly',{exact:true}).waitFor();
     await review.getByText('2026-12-22T12:35 | Reminder: on | Repeat: weekly',{exact:true}).waitFor();
     await review.getByRole('button',{name:'Apply my change',exact:true}).click();
     await z.locator('#savemsg').waitFor({state:'detached'});assert.deepEqual(await read(a),{...stable,due:'2026-12-22T12:35'});
    }
    console.log(`${route}: stale date was refused; reminder/repeat and unrelated edit preserved.`);
   }
  }finally{await c.close();}
 }
}finally{await b.close();}
