/* Synthetic provider callbacks only. No request leaves Chromium for any provider. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8901/');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
try {
 const fail=!!process.env.BASELINE;
 const dock=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:820},hasTouch:true});
 await dock.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base.origin&&!u.pathname.endsWith('/home-network-dock.js')?r.continue():r.abort();});
 const p=await dock.newPage(); p.setDefaultTimeout(4000);
 await p.goto(base.href);
 await p.getByRole('heading',{name:'Sign in to Ultima'}).waitFor();
 const nav=p.locator('#bbar');
 if(fail)assert.equal(await nav.isVisible(),false,'signed-out primary navigation is not visible on baseline');
 else await nav.waitFor();
 const home=p.getByRole('button',{name:'Home',exact:true});
 if(fail)assert.equal(await home.locator('svg').count(),0,'no fallback glyph');
 else await home.locator('svg').waitFor();
 if(!fail){
   await p.getByRole('button',{name:'Graph',exact:true}).click();
   await p.waitForURL('**/#/graph');
   await home.click();
   await p.waitForURL(url=>url.hash==='' || url.hash==='#');
 }
 if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/ultima-b05-without-dock.png'});
 await dock.close();
 for(const provider of ['od','dbx']){
   const ctx=await browser.newContext({serviceWorkers:'block'});
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
   await ctx.addInitScript(provider=>{
     sessionStorage.setItem('ultima.'+provider+'.pkce',JSON.stringify({v:'synthetic-verifier',s:'synthetic-state'}));
     const orig=fetch;
     window.fixture=[];
     window.fetch=function(url,opts){
       if(/\/token$/.test(new URL(url,location.href).pathname)){
         window.fixture.push({started:true,signal:!!opts?.signal});
         return new Promise((_,reject)=>opts?.signal?.addEventListener('abort',()=>{
           window.fixture[0].aborted=true; reject(opts.signal.reason);
         },{once:true}));
       }
       return orig.apply(this,arguments);
     };
   },provider);
   const q=await ctx.newPage(); q.setDefaultTimeout(3500);
   const errors=[]; q.on('pageerror',e=>errors.push(e.message));
   const callback=new URL('?code=synthetic-code&state=synthetic-state',base);
   await q.goto(callback.href);
   await q.waitForFunction(()=>window.fixture?.length===1);
   if(fail){
     assert.equal(await q.getByRole('heading',{name:'Sign in to Ultima'}).isVisible(),false);
     assert.equal(await q.evaluate(()=>window.fixture[0].signal),false);
   }else{
     await q.getByRole('heading',{name:'Sign in to Ultima'}).waitFor();
     await q.getByRole('navigation',{name:'Main'}).waitFor();
     assert.deepEqual(await q.evaluate(()=>window.fixture),[{started:true,signal:true}]);
     await q.waitForFunction(()=>window.fixture[0].aborted,undefined,{timeout:13000});
     await q.getByText('Sign-in did not finish. Try again.',{exact:true}).waitFor();
     assert.equal(await q.evaluate(provider=>localStorage.getItem('ultima.'+provider+'.token'),provider),null);
     assert.deepEqual(errors,[]);
   }
   await ctx.close();
 }
 console.log(fail?'B05 baseline: dock blocked leaves Home without a glyph; either hung token callback leaves the shell unavailable.':'B05: blocked dock retains Home/Graph controls; both token callbacks leave shell usable and abort without restoring a session.');
}finally{await browser.close();}
