/* Use two exact build artifacts and a real Chromium service worker. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';

const previous = '265b48272de1d02bdf83fcb89c1012f5735358d3'; // Published #443.
const tmp = mkdtempSync(join(tmpdir(), 'ultima-c20-release-'));
let server, browser;
function local(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { maxBuffer: 16 * 1024 * 1024, ...opts });
  assert.equal(r.status, 0, String(r.stderr || r.error || 'local build command failed'));
  return r.stdout;
}
try {
  const old = join(tmp, 'old'); mkdirSync(old);
  local('tar', ['xf', '-', '-C', old], { input: local('git', ['archive', previous]) });
  const roots = [join(tmp, 'old-artifact'), join(tmp, 'new-artifact')];
  local('python3', ['build/pages-artifact.py', '--out', roots[0]], { cwd: old });
  local('python3', ['build/pages-artifact.py', '--out', roots[1]]);
  const manifests = roots.map(root => JSON.parse(readFileSync(join(root, 'files.json'), 'utf8')));
  assert.equal(manifests[0].v, 'b7a1bbd46e');
  assert.notEqual(manifests[0].v, manifests[1].v);
  const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json', '.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'};
  let served = 0;
  server = createServer((req,res)=>{
    const p = new URL(req.url, 'http://127.0.0.1').pathname.slice(1) || 'index.html';
    if (req.method !== 'GET' || !['index.html','files.json','sw.js',...manifests[served].files].includes(p)) { res.writeHead(404).end(); return; }
    try {
      const bytes = readFileSync(join(roots[served],p));
      res.writeHead(200,{'Content-Type':mime[extname(p)] || 'application/octet-stream','Cache-Control':'no-store'}).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome'});
  const ctx = await browser.newContext({viewport:{width:390,height:820}});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin&&r.request().method()==='GET'?r.continue():r.abort());
  await ctx.addInitScript(()=>{
    localStorage.setItem('ultima.sync','0'); localStorage.setItem('ultima.autobackup','off');
    if (!localStorage.getItem('ultima.device-card')) localStorage.setItem('ultima.device-card','5'.repeat(32));
    localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic',account:{id:'offline-release-sample'},exp:Date.now()+3600000}));
  });
  const pointer = (page,v) => page.waitForFunction(async version=>{
    if (!navigator.serviceWorker.controller || !await caches.has('ult-release-pointer-v2')) return false;
    const meta=await caches.open('ult-release-pointer-v2');
    const r=await meta.match(new URL('__current-release__',location.href));
    return (await r?.text())?.startsWith('ult-release-v2-'+version+'-');
  },v,{timeout:25000});
  const a=await ctx.newPage(); await a.goto(base); await a.locator('#signin.on').waitFor(); await pointer(a,manifests[0].v);
  const sample='c20-two-build-disposable', initial='Before the exact release', edited='Kept through the exact release';
  await a.evaluate(async ({sample,initial})=>{await Ultima.tree.createFromDraft(sample,{title:initial});window.oldReleaseStillOpen=true;},{sample,initial});
  await a.goto(base+'#/p/'+sample);
  const oldTitle=a.getByRole('textbox',{name:'Page title',exact:true});
  await oldTitle.fill(edited);
  served=1;
  const second=await ctx.newPage(); await second.goto(base); await second.locator('#signin.on').waitFor(); await pointer(second,manifests[1].v);
  assert.equal(await a.evaluate(()=>window.oldReleaseStillOpen),true);
  assert.equal(await second.evaluate(()=>localStorage.getItem('ultima.device-card')),'5'.repeat(32));
  assert.equal(await second.evaluate(()=>localStorage.getItem('ultima.sync')),'0');
  assert.equal(await oldTitle.inputValue(),edited); await oldTitle.press('Enter');
  await a.waitForFunction(async ({sample,edited})=>(await Ultima.tree.load()).get(sample)?.title===edited,{sample,edited});
  await ctx.setOffline(true);
  await second.goto(base+'#/p/'+sample); await second.reload(); await pointer(second,manifests[1].v);
  const nextTitle=second.getByRole('textbox',{name:'Page title',exact:true});
  await nextTitle.waitFor(); assert.equal(await nextTitle.inputValue(),edited);
  await ctx.close();
  console.log(`Item 13 Chromium: real worker ${manifests[0].v} -> ${manifests[1].v}; old tab draft saved and new release reopened offline.`);
} finally {
  if (browser) await browser.close();
  if (server) await new Promise(r=>server.close(r));
  rmSync(tmp,{recursive:true,force:true});
}
