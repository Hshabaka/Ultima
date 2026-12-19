import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try{
 const ctx=await b.newContext({serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
 await ctx.addInitScript(()=>{window.trace=[];document.addEventListener('keydown',e=>{if(e.key==='Escape')window.trace.push({repeat:e.repeat,composing:e.isComposing,target:e.target.tagName,trusted:e.isTrusted});},true);});
 const p=await ctx.newPage();await p.goto(base.href);await p.waitForFunction(()=>window.Ultima?.modal && Ultima.datepick);
 const state=()=>p.evaluate(()=>[Ultima.modal.isOpen(),Ultima.datepick.isOpen()]);
 await p.evaluate(()=>{
  const opener=document.createElement('button');opener.style.cssText='position:fixed;top:80px;left:80px';opener.textContent='Date';document.body.appendChild(opener);
  Ultima.datepick.open(opener,{d:'2026-12-20',t:'09:30',rem:false,rep:''},()=>{},()=>{});
  const node=document.createElement('div');node.textContent='Normal nested panel';Ultima.modal.open('Top layer',node);
 });
 assert.deepEqual(await state(),[true,true]);
 await p.keyboard.down('Escape'); const first=await state();
 await p.keyboard.down('Escape'); const repeat=await state();
 await p.keyboard.up('Escape');
 assert.deepEqual(first,[false,true]);
 const trace=await p.evaluate(()=>window.trace);
 assert.deepEqual(trace.map(e=>e.repeat),[false,true]);
 assert.ok(trace.every(e=>e.trusted));assert.deepEqual(repeat,[false,true]);
 await p.keyboard.press('Escape');assert.deepEqual(await state(),[false,false]);
 await p.evaluate(()=>{
  Ultima.modal.open('Native choice fixture',(()=>{const select=document.createElement('select');select.id='native-choice';select.innerHTML='<option>First</option><option>Second</option>';return select;})());
 });
 await p.locator('#native-choice').click();
 const nativeWasOpen=await p.locator('#native-choice').evaluate(el=>el.matches(':open'));
 if(nativeWasOpen){
  await p.keyboard.press('Escape');
  assert.deepEqual(await state(),[true,false]);
  assert.equal(await p.locator('#native-choice').evaluate(el=>el.matches(':open')),false);
 }
 console.log(JSON.stringify({first,repeat,trace,nativeWasOpen,nativeEscapeState:nativeWasOpen?await state():null}));
}finally{await b.close();}
