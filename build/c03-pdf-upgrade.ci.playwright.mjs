import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
const build = (cmd, args, opts = {}) => {
  const p = spawnSync(cmd, args, { maxBuffer: 16 * 1024 * 1024, ...opts });
  assert.equal(p.status, 0, String(p.stderr || p.error || 'build failed'));
  return p.stdout;
};
const scratch = mkdtempSync(join(tmpdir(), 'ultima-c03-pdf-upgrade-'));
const previousSource = join(scratch, 'previous-src'); mkdirSync(previousSource);
const roots = ['old', 'next'].map(label => join(scratch, label));
const previous = '4f0f5b6940715cb64669a0fe84cd82d794db53a4'; // Actual published #407
build('tar', ['xf', '-', '-C', previousSource], { input: build('git', ['archive', previous]) });
build('python3', ['build/pages-artifact.py', '--out', roots[0]], { cwd: previousSource });
build('python3', ['build/pages-artifact.py', '--out', roots[1]]);
const count = 24;
function pdfFixture() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({length: count}, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${count} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let i = 0; i < count; i++) {
    const paint = i % 2 ? '0.12 0.3 0.6' : '0.3 0.5 0.14';
    const stream = `BT /F1 24 Tf 50 680 Td (Synthetic PDF page ${i+1} of ${count}) Tj ET\n${paint} rg 45 100 500 450 re f\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+i*2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
  }
  let doc = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const offset = Buffer.byteLength(doc); doc += `${i+1} 0 obj\n${obj}\nendobj\n`; return offset;
  });
  const xref = Buffer.byteLength(doc);
  doc += `xref\n0 ${offsets.length+1}\n0000000000 65535 f \n`;
  doc += offsets.map(n => `${String(n).padStart(10,'0')} 00000 n \n`).join('');
  doc += `trailer\n<< /Size ${offsets.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(doc).toString('base64');
}
const [old, next] = roots.map(root => JSON.parse(readFileSync(join(root,'files.json'))));
assert.equal(old.v,'e8ab49cdbe'); assert.equal(next.pdf.length,6);
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
let current=0, keepOldWorker=false, badPart=false; const hits=[];
const allowed=roots.map((root,i)=>['index.html','files.json','sw.js',...(i?next:old).files,...(i?next.pdf:[])]);
const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'), p=url.pathname.slice(1)||'index.html';
  hits.push([current,p]);
  if(!allowed[current].includes(p)) return res.writeHead(404).end();
  if (badPart && p === next.pdf.at(-1) && url.searchParams.has('pdf-prepare')) {
    return res.writeHead(200,{'Content-Type':'text/plain'}).end('incorrect synthetic asset');
  }
  let b=readFileSync(join(roots[keepOldWorker&&p==='sw.js'?0:current],p));
  if (p==='sw.js' && process.env.FORCE_NO_LOCK==='1') {
    b=Buffer.concat([Buffer.from("Object.defineProperty(self.navigator,'locks',{value:undefined});\n"),b]);
  }
  res.writeHead(200,{'Content-Type':mime[extname(p)]??'text/plain','Cache-Control':'no-store'}).end(b);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/`;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
try {
 for (const order of ['new-worker-first','old-worker-first','fresh-offline-save']) {
  const fresh = order === 'fresh-offline-save';
  current = fresh ? 1 : 0; keepOldWorker = false; badPart = false; hits.length = 0;
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
  const app=await ctx.newPage(); await app.goto(base);
  const pointer=async page=>page.evaluate(async()=>await(await(await caches.open('ult-release-pointer-v2')).match(new URL('__current-release__',location.href)))?.text());
  async function waitForVersion(page,v) {
    const stop=Date.now()+16000;
    while(Date.now()<stop){
      const selected=await pointer(page).catch(()=>null);
      if(selected?.startsWith('ult-release-v2-'+v+'-')&&await page.evaluate(()=>Boolean(navigator.serviceWorker.controller)))return;
      await new Promise(resolve=>setTimeout(resolve,120));
    }
    throw Error('version did not settle: '+v+' '+await pointer(page));
  }
  const b64=pdfFixture();
  const item={provider:'od',id:'synthetic-restart-pdf',name:'already-saved.pdf',rev:'r1',size:Buffer.from(b64,'base64').length};
  const mount=async(site,allowDownload)=>site.evaluate(({item,b64,allowDownload})=>{
    const U=window.Ultima;
    U.session.get=p=>p==='od'?{auth:{signedIn:()=>true,account:()=>({email:'fixture@example.invalid'})}}:null;
    window.fixtureCalls=0;
    U.cloudFiles.download=async()=>{
      window.fixtureCalls++;
      if(!allowDownload) throw Error('Synthetic provider unavailable');
      return {item,blob:new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'application/pdf'})};
    };
    const layer=document.createElement('main'); layer.style.cssText='position:fixed;inset:0;z-index:100000;background:white';
    layer.appendChild(U.cloudUI.line(item)); document.body.appendChild(layer);
  },{item,b64,allowDownload});
  await waitForVersion(app,fresh?next.v:old.v);
  const cachePack=async page=>page.evaluate(async files=>{
    const pointer=await(await caches.open('ult-release-pointer-v2')).match(new URL('__current-release__',location.href));
    const c=await caches.open(await pointer.text());
    return (await Promise.all(files.map(f=>c.match(new URL(f,location.href))))).filter(Boolean).length;
  },next.pdf);
  assert.equal(await cachePack(app),fresh?0:6,'fresh startup defers the pack; the prior release has all six');
  assert.equal(hits.filter(([,p])=>next.pdf.includes(p)).length,fresh?0:6);
  if (fresh) {
    badPart = true;
    const failed = await app.evaluate(async()=> { await import('./js/pdf-offline.js'); return window.UltimaPdfOffline.preparePdf(); });
    assert.equal(failed,false,'wrong bytes never mark the optional pack ready');
    assert.equal(await cachePack(app),0,'no optional assets were committed after bad bytes');
    badPart = false;
  }
  const viewerRequests = hits.filter(([,p])=>p==='viewer.html').length;
  await mount(app,true); await app.getByRole('button',{name:'Download for offline use'}).click();
  await app.getByRole('img',{name:'On this device'}).waitFor();
  assert.equal(await app.evaluate(()=>fixtureCalls),1);
  assert.equal(hits.filter(([,p])=>p==='viewer.html').length,viewerRequests,'no PDF viewer was opened online');
  assert.equal(ctx.pages().length,1,'download does not open a PDF window');
  if (!fresh) {
    const initialPtr=await pointer(app); hits.length=0;
    current=1; keepOldWorker=order==='old-worker-first';
    if (keepOldWorker) await app.evaluate(()=>navigator.serviceWorker.controller.postMessage('check'));
    else await app.evaluate(async()=>(await navigator.serviceWorker.ready).update());
    await waitForVersion(app,next.v);
    assert.notEqual(await pointer(app),initialPtr);
    assert.deepEqual(hits.filter(([,p])=>next.pdf.includes(p)),[],'the upgrade did not re-download PDF assets');
  }
  const after=await cachePack(app);
  assert.equal(after, keepOldWorker?0:6, 'explicit offline download or the new worker prepares the necessary renderer');
  await ctx.setOffline(true);
  const reopened=await ctx.newPage(); await reopened.goto(base); await waitForVersion(reopened,next.v);
  assert.equal(await reopened.evaluate(()=>navigator.onLine),false);
  await mount(reopened,false);
  await reopened.getByRole('img',{name:'On this device'}).waitFor();
  const [viewer]=await Promise.all([ctx.waitForEvent('page'),reopened.getByRole('button',{name:'Open already-saved.pdf'}).click()]);
  try {
    await viewer.waitForFunction(()=>{
      const c=document.querySelector('canvas'); if(!c?.width)return false;
      const p=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
      return p[1]>p[0]+20&&p[1]>p[2]+20&&p[3]===255;
    },null,{timeout:20000});
  } catch(e) {
    throw Error(JSON.stringify({order,old:old.v,new:next.v,previousCached:6,afterUpdateCached:after,duringViewerCached:await cachePack(reopened),visible:(await viewer.locator('body').innerText()).slice(0,250),providerCalls:await reopened.evaluate(()=>fixtureCalls)}));
  }
  const actual=await viewer.evaluate(async()=>Array.from(new Uint8Array(await(await fetch(new URLSearchParams(location.search).get('src'))).arrayBuffer())));
  assert.deepEqual(Buffer.from(actual),Buffer.from(b64,'base64'));
  assert.equal(await reopened.evaluate(()=>fixtureCalls),0);
  console.log(`C03 saved PDF offline, ${order}: renderer ready, original bytes rendered, zero provider requests${process.env.FORCE_NO_LOCK==='1'?' (Web Locks disabled)':''}.`);
  await ctx.close();
 }
} finally {await browser.close();server.close();rmSync(scratch,{recursive:true,force:true});}
