/* A local browser recording and a concurrent title edit must both survive. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE);
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
 const c=await browser.newContext({serviceWorkers:'block',locale:'ar-SA',viewport:{width:390,height:820},permissions:['microphone']});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
 const a=await c.newPage(),z=await c.newPage();for(const p of [a,z])p.setDefaultTimeout(9500);
 await a.goto(base.href);await a.locator('#signin.on').waitFor();
 const earlier='تسجيل (Before)', newer='تسجيل أحدث (Newer)';
 await a.evaluate(title=>Ultima.tree.createFromDraft('record-choice',{title}),earlier);
 const item=new URL('#/p/record-choice',base).href;
 await Promise.all([a.goto(new URL('#/h/nd',base).href),z.goto(item)]);
 const row=a.locator('.oitem[data-id="record-choice"]');const title=row.locator('textarea.ltxt');
 assert.equal(await title.evaluate(e=>getComputedStyle(e).direction),'rtl');
 await c.setOffline(true);
 await title.fill(earlier+' /');await a.getByRole('option',{name:'Add record',exact:true}).click();
 const stop=row.getByRole('button',{name:'Stop',exact:true});await stop.waitFor();
 const other=z.getByRole('textbox',{name:'Page title',exact:true});await other.fill(newer);await other.press('Tab');
 const read=()=>z.evaluate(async()=>{const U=Ultima;return {note:JSON.parse(await U.data.read('/nodes/record-choice.json')),waiting:(await U.store.queueAll()).filter(r=>r.nid==='record-choice')};});
 async function until(fn){for(let i=0;i<110;i++){if(await fn())return;await new Promise(r=>setTimeout(r,75));}throw new Error('Expected fixture state did not arrive.');}
 await until(async()=>(await read()).note.title===newer);
 await row.locator('.rectime').getByText('0:01',{exact:true}).waitFor();await stop.click();
 await row.getByRole('button',{name:'Play',exact:true}).waitFor();
 await until(async()=>{const s=await read();return s.note.a?.dur>0&&s.waiting.length===1;});
 const proved=await read();assert.equal(proved.note.title,newer);
 assert.match(proved.waiting[0].data,/^data:audio\/webm[^,]*,GkXf/);
 await row.getByText("Waiting to upload. Kept on this device.",{exact:true}).waitFor();
 await a.waitForFunction(value=>document.querySelector(".oitem[data-id=record-choice] textarea.ltxt")?.value===value,newer);
 assert.equal(await title.evaluate(e=>getComputedStyle(e).direction),"rtl");
 if(process.env.SHOTS)await a.screenshot({path:process.env.SHOTS+'/record-choice-two-tabs.png',animations:'disabled'});
 console.log(JSON.stringify({mode:'synthetic browser input; no provider',duration:proved.note.a.dur,exactNewerTitle:true,waitingCount:proved.waiting.length,passed:true}));
}finally{await browser.close();}
