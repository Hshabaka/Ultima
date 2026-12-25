/* Compare actual full, compact and partial Outline rendering on two exact localhost artifacts. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||390);
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome'}:{});
const browsers=[];
try{
 for(const [name,href] of [['before',process.env.BEFORE],['after',process.env.AFTER||process.env.BASE]].filter(([,url])=>url)){
  const base=new URL(href);assert.equal(base.hostname,'127.0.0.1');
  const c=await browser.newContext({locale:'ar-SA',viewport:{width,height:820},hasTouch:width<600,reducedMotion:'reduce',serviceWorkers:'block'});
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(()=>{
   localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.theme','night');
   localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'synthetic-outline'},exp:Date.now()+3600000}));
  });
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(18000);
  await p.goto(base.href,{waitUntil:'domcontentloaded'});await p.locator('#signin.on').waitFor();
  const build=await p.evaluate(async()=> (await (await fetch('files.json')).json()).v);
  assert.equal(build,name==='before'?'0a19f69b5e':(process.env.AFTER_VERSION||process.env.MANIFEST));
  await p.evaluate(async()=>{
   const tr=Ultima.tree;await tr.createFromDraft('r11-root',{title:'Outline | قائمة'});
   for(const [i,t,title] of [[0,'ol','أول بند'],[1,'ol','Item 2'],[2,'ul','Separator | فاصل'],[3,'ol','بداية جديدة'],[4,'ol','Item 5'],[5,'','Plain break'],[6,'ol','শেষ item']])
    await tr.createFromDraft(`r11-${i}`,{parent:'r11-root',order:i,title,t,plain:true});
   for(const i of [0,1])await tr.createFromDraft(`r11-n${i}`,{parent:'r11-0',order:i,title:`Nested ${i+1}`,t:'ol',plain:true});
  });
  await p.goto(new URL('#/p/r11-root',base).href,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('.oitem[data-id="r11-6"] .bul.num')?.textContent==='1.');
  const snapshot=()=>p.evaluate(()=>Array.from(document.querySelectorAll('.oitem'),e=>{
   const row=e.querySelector(':scope > .oline'),b=row.querySelector('.bul'),r=b.getBoundingClientRect();
   return {id:e.dataset.id,marker:b.textContent,label:b.getAttribute('aria-label'),class:b.className,outlineWidth:row.offsetWidth,x:r.x,y:r.y,w:r.width,h:r.height};
  }));
  const read=()=>p.evaluate(async()=> (await Ultima.tree.load()).children('r11-root').map(n=>({id:n.id,title:n.title,order:n.order,t:n.t})));
  const records=await read();
  const full=await snapshot();assert.deepEqual(full.map(r=>[r.id,r.marker]),[['r11-0','1.'],['r11-n0','1.'],['r11-n1','2.'],['r11-1','2.'],['r11-2',''],['r11-3','1.'],['r11-4','2.'],['r11-5',''],['r11-6','1.']]);
  await p.evaluate(()=>{const o=Ultima.outline.current;const row=o.rowOf('r11-4');const input=row.querySelector('textarea');input.focus();input.setSelectionRange(2,2);o.redrawRow('r11-4');});
  const caret=await p.evaluate(()=>({id:document.activeElement.dataset.id,at:document.activeElement.selectionStart}));
  assert.deepEqual(caret,{id:'r11-4',at:2});
  const partial=await snapshot();assert.deepEqual(partial,full);
  const compact=await p.evaluate(()=>{
   const o=Ultima.outline.current,host=document.createElement('div');
   o.appendItems(host,o.kids(o.root),n=>n.id==='r11-1'||n.id==='r11-4');
   return Array.from(host.children,e=>[e.dataset.id,e.querySelector(':scope > .oline .bul').textContent]);
  });
  assert.deepEqual(compact,[['r11-1','2.'],['r11-4','2.']]);
  assert.deepEqual(await read(),records);assert.deepEqual(errors,[]);
  await p.evaluate(async()=>{document.activeElement.blur();await document.fonts.ready;for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);});
  await p.mouse.move(width-2,4);
  if(process.env.SHOTS)await p.screenshot({path:`${process.env.SHOTS}/${engine}-${width}-${name}.png`,animations:'disabled'});
  browsers.push({name,build,full,partial,compact,records,caret});await c.close();
 }
 const comparable=x=>{const {name,build,...result}=x;return result;};
 if(browsers.length===2)assert.deepEqual(comparable(browsers[0]),comparable(browsers[1]));
 console.log(JSON.stringify({engine,width,identical:browsers.length===2,before:browsers.length===2?browsers[0].build:undefined,after:browsers.at(-1).build,domMarkersAndBounds:browsers.at(-1).full,compact:browsers.at(-1).compact,caret:browsers.at(-1).caret}));
}finally{await browser.close();}
