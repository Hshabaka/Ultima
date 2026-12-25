/* Verify a narrowly scoped Settings label change against a byte-exact prior release. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium', scale=process.env.SHOTS, origin='http://127.0.0.1:8996/';
const candidate=process.env.BASE?new URL(process.env.BASE):new URL('candidate/',origin), prior=process.env.BASE?null:new URL('prior/',origin);
const widths=[320,390,1280], keys=['login','sync','view','backup','bin','download'];
const names=['Login','Sync','View','Backup','Delete','Download'];
const b=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'}:{});
try{
 for(const width of widths){
  const reports=[];
  for(const site of [prior,candidate].filter(Boolean)){
   const c=await b.newContext({viewport:{width,height:820},locale:'en-US',serviceWorkers:'block',reducedMotion:'reduce'});
   await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===site.origin&&u.pathname.startsWith(site.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
   await c.addInitScript(()=>{localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'fixture',account:{id:'fixture',email:'fixture@fixture.invalid'},exp:Date.now()+3600000}));});
   const p=await c.newPage();p.setDefaultTimeout(9000);await p.goto(site.href);const manifest=await p.evaluate(async()=> (await(await fetch('files.json')).json()).v);
   assert.equal(manifest,site===prior?'8d772700c7':(process.env.MANIFEST||process.env.CANDIDATE));
   const open=async()=>{await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();};
   await open();await p.evaluate(()=>document.fonts.ready);const settings=p.getByRole('dialog',{name:'Settings',exact:true});
   const rail=settings.locator('.stabs'), pane=settings.locator('.spane'), buttons=rail.getByRole('button'); const geometry=[];
   assert.deepEqual(await buttons.allTextContents(),names);
   for(const [i,name] of names.entries()){
    const tab=rail.getByRole('button',{name,exact:true});await tab.focus();await tab.press('Enter');assert.equal(await tab.getAttribute('aria-pressed'),'true');assert.equal(await pane.getAttribute('data-tab'),keys[i]);
    if(keys[i]==='backup')await pane.getByRole('button',{name:'Restore snapshot',exact:true}).waitFor({state:'attached'});
    else if(keys[i]==='download')await pane.getByRole('button',{name:'Download standalone HTML',exact:true}).waitFor();
    else if(keys[i]==='view')await pane.getByText('Home tabs',{exact:true}).waitFor();
    await pane.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(e.isConnected)))));
    const m=await tab.evaluate(btn=>{
     const rect=e=>{const {x,y,width,height}=e.getBoundingClientRect();return {x,y,width,height};};
     const label=btn.querySelector('span'), rail=btn.parentElement,panel=rail.nextElementSibling,card=btn.closest('.card'), icon=btn.querySelector('svg');
     const t=rect(btn), rr=rect(rail), pr=rect(panel), cr=rect(card), lr=rect(label), ir=rect(icon), chars=[];const range=new Range();
     for(let n=0;n<label.firstChild.length;n++){range.setStart(label.firstChild,n);range.setEnd(label.firstChild,n+1);const {left,right,top,bottom}=range.getBoundingClientRect();chars.push({left,right,top,bottom});}
     const font=getComputedStyle(label);const box=document.createElement('canvas').getContext('2d');box.font=`${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
     const fits=chars.every(q=>q.left>=t.x-.7&&q.right<=t.x+t.width+.7&&q.top>=t.y-.7&&q.bottom<=t.y+t.height+.7);
     return {t,rr,pr,cr,lr,ir,fits,expectedWidth:box.measureText(label.textContent).width,wrap:font.whiteSpace,lines:new Set(chars.map(q=>Math.round(q.top))).size,railScroll:rail.scrollWidth,railWidth:rail.clientWidth,paneScroll:panel.scrollWidth,paneWidth:panel.clientWidth,pageWidth:innerWidth,pageScroll:document.documentElement.scrollWidth};
    });
    assert.ok(m.rr.x<m.pr.x && m.rr.x+m.rr.width<=m.pr.x+1 && m.pr.x+m.pr.width<=m.cr.x+m.cr.width+1,`${engine}/${width}/${name}: left rail and right pane`);
    assert.ok(m.pr.width>0&&m.pr.height>0&&m.t.height>=44&&m.railScroll<=m.railWidth+1&&m.pageScroll<=m.pageWidth+1,`${engine}/${width}/${name} pane, rail, tap and page bounds ${JSON.stringify(m)}`);
    if(site===candidate && name==='Download'){
     assert.equal(m.lines,1);assert.ok(m.fits);assert.ok(m.lr.width+.8>=m.expectedWidth,JSON.stringify(m));
     if(width<420)assert.ok(m.lr.y>=m.ir.y+m.ir.height-1,'both icon and text fit in the same vertical cell');
    }
    geometry.push(m);
    if(scale&&(width===1280||name==='Download'))await settings.locator('.card').screenshot({path:`${scale}/${site===prior?'before':'after'}-${engine}-${width}-${keys[i]}.png`,animations:'disabled'});
   }
   await settings.locator('.top .x').click();await settings.waitFor({state:'hidden'});await open();assert.equal(await rail.getByRole('button',{name:'Download',exact:true}).getAttribute('aria-pressed'),'true');
   reports.push(geometry);await c.close();
  }
  if(prior)for(let i=0;i<keys.length;i++){
   const [a,z]=reports.map(r=>r[i]);
   for(const k of ['t','rr','pr','cr']) for(const prop of ['x','y','width','height']) assert.ok(Math.abs(a[k][prop]-z[k][prop])<1,`${engine}/${width}/${keys[i]} changed ${k}.${prop}: ${a[k][prop]} vs ${z[k][prop]}`);
   assert.equal(z.paneScroll,a.paneScroll,`${engine}/${width}/${keys[i]}: panel intrinsic overflow changed`);
   if(width===1280||keys[i]!=='download')assert.deepEqual([z.lr,z.ir],[a.lr,a.ir]);
  }
  const last=reports.at(-1).at(-1);console.log(JSON.stringify({engine,width,eachTabAndPanel:6,sameRailAndPaneGeometry:!!prior,downloadLines:last.lines,downloadTextFits:last.fits,downloadFitsPx:[last.lr.width,last.expectedWidth],existingPaneOverflow:reports.at(-1).map((m,i)=>({tab:keys[i],client:m.paneWidth,scroll:m.paneScroll})).filter(m=>m.scroll>m.client+1)}));
 }
}finally{await b.close();}
