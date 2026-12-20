/* Exercise the real Home dial and real empty-space mouse/touch, with a local-only fixture. */
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try{
 for(const [theme,touch] of [['night',true],['light',false],['dark',true],['oled',false]]){
  const c=await browser.newContext({viewport:{width:touch?390:1280,height:820},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',serviceWorkers:'block'});
  await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin&&r.request().method()==='GET'?r.continue():r.abort());
  await c.addInitScript(theme=>{localStorage.setItem('ultima.theme',theme);localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',exp:Date.now()+3600000}));localStorage.setItem('ultima.graph.tasks','none');},theme);
  const p=await c.newPage(), errors=[];p.setDefaultTimeout(5600);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base.href);await p.locator('#signin.on').waitFor();
  const leaf='An unusually long task title, shown in full';
  await p.evaluate(async leaf=>{
   const U=Ultima;
   await U.data.save('/home-tabs.json',U.format.encode({tabs:[{id:'nd',name:'Not defined',order:0},{id:'work',name:'Work',order:1}]}));
   await U.data.save('/tags/demo-task-tag.json',U.format.encode({id:'demo-task-tag',name:'Project',task:true,color:'#9379f0',fields:[]}));
   await U.tree.createFromDraft('review-parent',{title:'Campaigns',tab:'work'});
   await U.tree.createFromDraft('review-task',{title:leaf,parent:'review-parent',cb:1});
   await U.tree.createFromDraft('review-child',{title:'Next step',parent:'review-task'});
   await U.tree.createFromDraft('review-unrelated',{title:'Unrelated page'});
   await U.tags.saveData({id:'review-task',tags:['demo-task-tag'],values:{}});
   U.go('p/review-task');
  },leaf);
  await p.locator('#hbar .ptitle').waitFor();
  assert.equal(await p.evaluate(()=>!!Ultima.graphRender),false,'Graph remains lazy before the first dial visit');
  const cd=touch?await c.newCDPSession(p):null;
  const td=(type,point)=>cd.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
  const xy=async l=>{const b=await l.boundingBox();assert(b);return{x:b.x+b.width/2,y:b.y+b.height/2};};
  const home=p.locator('#homebtn'), dial=p.locator('.hts-dial'), choice=dial.getByRole('button',{name:'Graph',exact:true});
  async function viaDial(){
   if(touch){const start=await xy(home);await td('touchStart',start);await choice.waitFor();const end=await xy(choice);for(let i=1;i<=8;i++)await td('touchMove',{x:start.x+(end.x-start.x)*i/8,y:start.y+(end.y-start.y)*i/8});await td('touchEnd');}
   else {await home.hover();await choice.waitFor();await choice.click();}
   await dial.waitFor({state:'hidden'});await p.locator('.gtask:enabled').waitFor();
  }
  await viaDial();
  const cv=p.locator('.gcv');
  await p.waitForFunction(()=>/^Graph, 6 nodes/.test(document.querySelector('.gcv')?.getAttribute('aria-label')));
  assert.equal(await p.locator('.graph-source').count(),0);
  const [canvasTop,wrapTop]=await cv.evaluate(e=>[e.getBoundingClientRect().top,e.parentElement.getBoundingClientRect().top]);
  assert.equal(canvasTop,wrapTop,'Canvas starts at the top of Graph without a blank row');
  const isIso=await cv.getAttribute('aria-label');assert.match(isIso,/^Graph, 6 nodes/);
  assert.equal(await p.getByRole('button',{name:/^(Recenter|Reset)$/i}).count(),0);
  if(process.env.SHOTS&&theme==='night')await p.screenshot({path:`${process.env.SHOTS}/ultima-graph-context-night-390.png`});
  const box=await cv.boundingBox();const empty={x:box.x+20,y:box.y+42};
  assert.equal(await p.evaluate(({x,y})=>document.elementFromPoint(x,y).className,empty),'gcv');
  if(touch){for(let i=0;i<2;i++){await td('touchStart',empty);await td('touchMove',{x:empty.x+6,y:empty.y+3});await td('touchEnd');}}
  else await p.mouse.dblclick(empty.x,empty.y);
  await p.waitForFunction(()=>/^Graph, 7 nodes/.test(document.querySelector('.gcv')?.getAttribute('aria-label')));
  await p.locator('.gtask:enabled').waitFor();
  assert.match(await cv.getAttribute('aria-label'),/^Graph, 7 nodes/); // unrelated returns, hidden task stays hidden
  assert.equal(await p.evaluate(()=>localStorage.getItem('ultima.graph.tasks')),'none');
  if(process.env.SHOTS&&theme==='night')await p.screenshot({path:`${process.env.SHOTS}/ultima-graph-reset-night-390.png`});
  await p.goBack();await p.locator('#hbar .ptitle').waitFor();
  await viaDial();await p.waitForFunction(()=>/^Graph, 6 nodes/.test(document.querySelector('.gcv')?.getAttribute('aria-label')));
  await p.evaluate(()=>Ultima.go('home'));await p.locator('.home-composer .abin').waitFor();
  await viaDial();assert.match(await cv.getAttribute('aria-label'),/^Graph, 7 nodes/);
  assert.deepEqual(errors,[]);console.log({theme,touch,context:true,reset:true,preservedTaskMode:true,ordinaryGraphUnaffected:true});
  await c.close();
 }
}finally{await browser.close();}
