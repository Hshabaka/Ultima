import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const entries=[new URL(process.env.PRIOR),new URL(process.env.BASE)];
assert.ok(entries.every(u=>u.hostname==='127.0.0.1'));
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'});
try {
 for(const width of [390,1280]) for(const theme of ['light','dark','oled']) {
  const pixels=[];
  for(const [i,base] of entries.entries()) {
   const c=await b.newContext({viewport:{width,height:760},hasTouch:width<500,isMobile:width<500,serviceWorkers:'block',reducedMotion:'reduce'});
   await c.addInitScript(theme=>{localStorage.setItem('ultima.theme',theme);localStorage.setItem('ultima.sync','0');},theme);
   await c.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
   const p=await c.newPage();await p.goto(base.href);await p.getByRole('heading',{name:'Sign in to Ultima'}).waitFor();await p.evaluate(()=>document.fonts.ready);
   const path=process.env.SHOTS?`${process.env.SHOTS}/shell-${width}-${theme}-${i?'combined':'prior'}.png`:undefined;
   pixels.push(await p.screenshot({path,animations:'disabled',caret:'hide'}));await c.close();
  }
  assert.ok(pixels[0].equals(pixels[1]),`${theme} ${width}px signed-out startup pixels changed`);
 }
 console.log('Exact signed-out startup screenshot equality for three themes, at phone and desktop widths.');
} finally {await b.close();}
