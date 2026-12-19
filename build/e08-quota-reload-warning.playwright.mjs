/* Actual Outline save and browser unload paths. Synthetic quota and account only. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' });
try {
  const ctx = await browser.newContext({ serviceWorkers:'block', viewport:{width:Number(process.env.WIDTH || 390),height:820} });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin && r.request().method() === 'GET' ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    localStorage.setItem('ultima.sync', '0');
    localStorage.setItem('ultima.autobackup', 'off');
    localStorage.setItem('ultima.od.token', JSON.stringify({ access:'synthetic', exp:Date.now()+3600000 }));
    localStorage.setItem('ultima.od.account', JSON.stringify({ email:'sample@fixture.test' }));
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(9000); await p.goto(base.href);
  await p.locator('#signin.on').waitFor();
  await p.evaluate(async () => {
    for (const [id,parent,title,order] of [['e08-root',null,'Discardable test',0],['e08-one','e08-root','Saved one',10],['e08-two','e08-root','Saved two',20]]) {
      await Ultima.data.save('/nodes/'+id+'.json',JSON.stringify({ id,v:1,title,parent,order }));
    }
  });
  await p.goto(new URL('#/p/e08-root', base).href);
  const edit = id => p.locator(`textarea[data-id="${id}"][aria-label="Line"]`);
  const one = edit('e08-one'), two = edit('e08-two');
  const saved = id => p.evaluate(async id => JSON.parse(await Ultima.data.read('/nodes/'+id+'.json')).title,id);
  const reject = (title,name) => p.evaluate(([title,name]) => { if(name)window.testReject[title]=name;else delete window.testReject[title]; }, [title,name]);
  const status = p.locator('#savemsg'), retry = status.getByRole('button',{name:'Retry',exact:true});
  const warn = status.getByText('Browser storage is full.',{exact:false});
  const dialogs = []; let stay = true;
  p.on('dialog',async d => { dialogs.push(d.type()); if(stay)await d.dismiss();else await d.accept(); });
  async function reload(stillRejected) {
    const before=dialogs.length;
    let out;
    try { out=await p.reload({timeout:8000}); } catch(e){out=e;}
    if(stillRejected){ assert.equal(dialogs.length,before+1);assert.equal(dialogs.at(-1),'beforeunload');assert.ok(out instanceof Error); }
    else { assert.equal(dialogs.length,before);assert.ok(out && !(out instanceof Error)); }
    await one.waitFor();
  }
  function patchRejections() {return p.evaluate(() => {
    const put=IDBObjectStore.prototype.put;
    window.testReject={}; window.testRejectCount={};
    IDBObjectStore.prototype.put=function(r,...args){
      if(this.name==='files'&&r?.path?.startsWith('/nodes/e08-')){
        const title=JSON.parse(r.content).title, name=window.testReject[title];
        if(name){window.testRejectCount[title]=(window.testRejectCount[title]||0)+1;throw new DOMException('Synthetic rejected write',name);}
      }
      return put.call(this,r,...args);
    };
  });}
  await patchRejections(); await one.click();
  await one.fill('Saved normally');await one.blur();await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/e08-one.json')).title==='Saved normally');
  await reload(false);
  await patchRejections(); await one.click();
  await reject('First rejected','QuotaExceededError');await reject('Second rejected','QuotaExceededError');
  await one.fill('First rejected');await one.blur();await warn.waitFor();
  await two.fill('Second rejected');await two.blur();await p.waitForFunction(()=>window.testRejectCount['Second rejected']===3);
  await reload(true);
  assert.deepEqual([await one.inputValue(),await two.inputValue()],['First rejected','Second rejected']);
  assert.deepEqual([await saved('e08-one'),await saved('e08-two')],['Saved normally','Saved two']);
  if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/e08-quota-outstanding.png',animations:'disabled'});
  await reject('First rejected');await retry.click();
  await p.waitForFunction(async()=>JSON.parse(await Ultima.data.read('/nodes/e08-one.json')).title==='First rejected');
  await warn.waitFor();
  await p.locator('#draftmsg').getByText('An Outline draft is kept on this device.',{exact:true}).waitFor();
  await reload(true);
  assert.equal(await two.inputValue(),'Second rejected');assert.equal(await saved('e08-two'),'Saved two');
  await p.evaluate(()=>Ultima.tree.patch('e08-two',{title:'Newer saved title'}));
  await reject('Second rejected');await retry.click();
  const review=p.getByRole('dialog',{name:'Review title'});await review.waitFor();
  await reload(true);
  await review.getByRole('button',{name:'Cancel and reopen',exact:true}).click();
  await status.waitFor({state:'detached'});await reload(false);
  assert.deepEqual([await saved('e08-one'),await saved('e08-two')],['First rejected','Newer saved title']);
  await patchRejections(); await one.click();
  await reject('Unrelated write error','UnknownError'); await one.fill('Unrelated write error');await one.blur();
  await status.getByText('1 change not saved.',{exact:true}).waitFor();assert.equal(await warn.count(),0);
  await reload(false);assert.equal(await one.inputValue(),'First rejected');
  await patchRejections(); await one.click();
  await reject('Stay then recover','QuotaExceededError');await one.fill('Stay then recover');await one.blur();await warn.waitFor();
  await reload(true);await reject('Stay then recover');await retry.click();await status.waitFor({state:'detached'});await reload(false);
  assert.equal(await one.inputValue(),'Stay then recover');
  await patchRejections(); await one.click();
  await reject('Leave discards this','QuotaExceededError');await one.fill('Leave discards this');await one.blur();await warn.waitFor();
  stay=false;const before=dialogs.length;await p.reload();await one.waitFor();
  assert.equal(dialogs.length,before+1);assert.equal(dialogs.at(-1),'beforeunload');assert.equal(await one.inputValue(),'Stay then recover');
  /* The published warning still guards leaving; the text is now also kept as a
     local draft (previewed, never auto-applied) instead of being lost. */
  await p.locator('#draftmsg').getByRole('button',{name:'Review draft: Leave discards this'}).waitFor();
  console.log('E08 warning: no prompt for clean or non-quota state; two rejected edits warned, saving one kept protection for the other, discard/success cleared it, and explicit Leave kept a previewable local draft.');
} finally { await browser.close(); }
