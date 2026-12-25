/* Compare unchanged screen pixels and computed cascade for a small CSS-only cleanup. */
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
const engine=process.env.ENGINE||'chromium',width=Number(process.env.WIDTH||390),touch=width<500;
const browser=await ({chromium,firefox,webkit})[engine].launch(engine==='chromium'?{executablePath:'/usr/bin/google-chrome',args:['--disable-gpu','--disable-lcd-text']}:{});
const compareBaseline=!!process.env.BEFORE;
const bases=[...(compareBaseline?[new URL(process.env.BEFORE)]:[]),new URL(process.env.AFTER||process.env.BASE)];
for(const base of bases)assert.ok(base.hostname==='127.0.0.1'||base.href==='https://hshabaka.github.io/Ultima/');
const expected=[...(compareBaseline?[process.env.BASE_MANIFEST]:[]),process.env.MANIFEST], expanded=process.env.C13_OVERRIDES==='1';
const out={engine,width,entries:[]};
try{
 for(const theme of ['light','dark','oled','night']){
  const results=[];
  for(let i=0;i<bases.length;i++){
   const base=bases[i],ctx=await browser.newContext({locale:'ar-SA',timezoneId:'UTC',viewport:{width,height:820},isMobile:touch&&engine!=='firefox',hasTouch:touch,serviceWorkers:'block',reducedMotion:'reduce'});
   try {
    await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&u.pathname.startsWith(base.pathname)&&r.request().method()==='GET'?r.continue():r.abort();});
    await ctx.addInitScript(theme=>{localStorage.setItem('ultima.theme',theme);localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.autobackup','off');localStorage.setItem('ultima.od.token',JSON.stringify({access:'disposable-fixture',exp:Date.now()+3600000}));window.Notification=class{static permission='denied';};},theme);
    const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(11000);p.on('pageerror',e=>errors.push(e.message));await p.goto(base.href);await p.locator('#signin.on').waitFor();
    assert.equal(await p.evaluate(async()=> (await (await fetch('files.json')).json()).v),expected[i]);
    await p.evaluate(async expanded=>{const U=Ultima;await U.tree.createFromDraft('c13-page',{title:'صفحة العرض (Demo)',cb:1,fl:[{id:'memo',name:'ملخصي (Memo)',type:'text',value:'سطر تجريبي عربي (Arabic value)'}]});
     await U.data.save('/tags/c13-date.json',U.format.encode({id:'c13-date',name:'مواعيد (Dates)',fields:[{id:'due',name:'ميعاد (Due)',type:'date'},...(expanded?[{id:'description',name:'تفاصيل (Detail)',type:'text'}]:[])],views:[{id:'main',name:'List',type:'list'}]}));await U.tags.tag('c13-page','c13-date');await U.tags.setValues('c13-page','c13-date',{due:U.fields.today()+'T09:00','due~r':'at',...(expanded?{description:'عينة غير حقيقية (Fixture detail)'}:{})});await U.alerts.refresh();},expanded);
    const shot=async(name,loc)=>{await loc.waitFor();const path=process.env.SHOTS?`${process.env.SHOTS}/${engine}-${width}-${theme}-${i}-${name}.png`:undefined;return (await loc.screenshot({path,animations:'disabled',caret:'hide'})).toString('base64');};
    const settle=()=>p.evaluate(async()=>{await document.fonts.ready;let prior='',steady=0;for(let i=0;i<60;i++){await new Promise(requestAnimationFrame);const key=JSON.stringify([...document.querySelectorAll('.ofrow.edit.filled,.alr,.gbar')].map(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));steady=key===prior?steady+1:0;prior=key;if(i>=12&&steady>=6)return;}throw new Error('Visible controls did not settle');});
    const styles=async(loc,keys)=>{for(let t=0;t<5;t++){const v=await loc.evaluate((el,keys)=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {style:keys.map(k=>s.getPropertyValue(k)),rect:[r.x,r.y,r.width,r.height]};},keys);if(v.rect[2]>0&&v.rect[3]>0)return v;await p.evaluate(()=>new Promise(requestAnimationFrame));}throw new Error('Control never reached a measured paint');};
    await p.goto(new URL('#/h/nd',base).href);const filled=p.locator('.oitem[data-id="c13-page"] .ofrow.edit.filled').first();await filled.waitFor();await settle();
    const flow={body:await styles(p.locator('body'),['margin','background-color','color','font-family']),field:await styles(filled,['align-items','gap','padding','background-color']),home:await shot('outline',p.locator('#view'))};
    await p.locator('#bellbtn').click();const alerts=p.getByRole('dialog',{name:'Alerts',exact:true});await alerts.locator('.alr').waitFor();await settle();
    flow.alert=await shot('alerts',alerts);flow.alertStyle=await styles(alerts.locator('.alr').first(),['box-sizing','cursor','background-color','font-size']);
    await alerts.getByRole('button',{name:'Close',exact:true}).click();
    await p.goto(new URL('#/graph',base).href);const toolbar=p.locator('.gbar');await toolbar.waitFor();await settle();
    flow.graph=await shot('graph-controls',toolbar);flow.graphStyle=await styles(toolbar,['position','align-items','gap','background-color','flex-wrap']);
    await p.goto(new URL('#/t/c13-date',base).href);const listRow=p.locator('.irow').filter({hasText:'صفحة العرض'}).first();await listRow.waitFor();const arrow=listRow.locator('.arrow');await arrow.waitFor();await settle();
    flow.tag=await shot('tag-row',listRow);flow.arrowStyle=await styles(arrow,['order','margin-left','position','width']);
    if(expanded){
     const capture=async(key,loc,keys)=>{await settle();flow[key]=await shot(key,loc);flow[key+'Style']=await styles(loc,keys);};
     await p.getByRole('button',{name:'Tag settings',exact:true}).first().click();
     await capture('tag-panel',p.locator('.tright'),['position','box-sizing','width','border-radius']);
     await p.goto(new URL('#/p/c13-page',base).href);
     const field=p.locator('.fields textarea.vtxtarea').first();
     await capture('item-fields',p.locator('.fields').filter({has:p.locator('textarea.vtxtarea')}).first(),['padding','display','gap']);
     flow.itemTextStyle=await styles(field,['min-height','padding','width','direction']);
     await p.locator('#signin').click();
     await capture('account',p.getByRole('dialog',{name:'Account',exact:true}),['top','right','bottom','left','transform']);
     await p.keyboard.press('Escape');await p.locator('#pop').waitFor({state:'hidden'});
     await p.evaluate(async()=>{const U=Ultima;void U.outline.pickPage(await U.tree.load(),'c13-page',{home:true,tabs:await U.home.load(),pagesOnly:true,nofocus:true});});
     const picker=p.getByRole('dialog',{name:'Choose a page',exact:true});
     await capture('picker',picker,['position','padding','box-sizing']);
     flow.pickSearchStyle=await styles(picker.locator('.pickq'),['height','padding','width']);
    }
    assert.deepEqual(errors,[]);results.push(flow);
   }finally{await ctx.close();}
  }
  const screen=['home','alert','graph','tag',...(expanded?['tag-panel','item-fields','account','picker']:[])];
  const geometries=results.map(flow=>Object.fromEntries(Object.entries(flow).filter(([k])=>!screen.includes(k))));
  if(!compareBaseline){
   for(const [name,g] of Object.entries(geometries[0]))assert.ok(g.rect[2]>0&&g.rect[3]>0,`${theme} ${name} is visible`);
   out.entries.push({theme,visibleControls:Object.keys(geometries[0])});continue;
  }
  assert.deepEqual(geometries[1],geometries[0],`Changed computed layout for ${engine} ${width} ${theme}`);
  const compare=await browser.newPage();
  try {
   const diffs={};
   for(const k of screen){
    const diff=await compare.evaluate(async images=>{
     const get=async b=>{const im=new Image();im.src='data:image/png;base64,'+b;await im.decode();const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);return {width:im.width,height:im.height,data:x.getImageData(0,0,im.width,im.height).data};};
     const [a,b]=await Promise.all(images.map(get));if(a.width!==b.width||a.height!==b.height)return {dimensions:false};
     let changed=0,max=0,strong=0,squared=0;for(let i=0;i<a.data.length;i+=4){let local=0;for(let j=0;j<4;j++)local=Math.max(local,Math.abs(a.data[i+j]-b.data[i+j]));if(local){changed++;max=Math.max(max,local);squared+=local*local;if(local>=12)strong++;}}
     return {dimensions:true,changed,max,strong,squared,pixels:a.width*a.height};
    },[results[0][k],results[1][k]]);
    // Same-build Chromium touch screenshots have small subpixel noise. Keep a strict count and energy bound as well as exact computed layout above.
    assert.ok(diff.dimensions&&diff.changed<=Math.max(30,diff.pixels*0.0003)&&diff.strong<=4&&diff.squared/diff.pixels<=0.015,`${engine} ${width} ${theme} ${k}: ${JSON.stringify(diff)}`);diffs[k]=diff;
   }
   out.entries.push({theme,diffs});
  }finally{await compare.close();}
 }
 console.log(JSON.stringify(out));
}finally{await browser.close();}
