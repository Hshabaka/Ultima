/* Shipped app + scoped Chromium storage. Every provider request stays on synthetic routes. */
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {chromium,devices} from 'playwright';
const base=new URL(process.env.BASE||'http://127.0.0.1:8926/');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const account='fixture-od',root='fixture-root',coordinator='fixture-coordinator',epoch='a'.repeat(32);
const backupAccount='fixture-backup', backups=new Map();
const node='/nodes/abcdefghijkl.json', fresh='/nodes/zyxwvutsrqpo.json';
const note=(id,title)=>JSON.stringify({v:1,id,title});
const cloud=note('abcdefghijkl','Authoritative OneDrive note');
const U={}, enc=new TextEncoder(), files=new Map(), sends=[];
for(const name of ['generation-codec','generation-directory','generation-frontier','generation-origin']) {
 const code=readFileSync(new URL(`../../js/${name}.js`,import.meta.url),'utf8');
 runInNewContext(code,{window:{Ultima:U},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,DataView});
}
let hiddenInventory=null, seq=0, sync=false, lost=false, lostReceipt=false, returnLost=false, lostDeactivate=false, originalDevice=null;
const scenario=process.env.SYNC_SCENARIO||'success', activationUI=scenario==='activation-ui', activationMode=scenario==='activation'||activationUI, terminalUI=scenario==='terminal-ui', trashUI=scenario==='trash-restore-ui', richTrash=scenario==='trash-rich-restore-ui', compoundUI=scenario==='compound-ui', compoundBackup=scenario==='compound-census-backup', compound=scenario==='compound-census'||compoundUI||compoundBackup, richWriters=scenario==='rich-writers', collisionUI=scenario==='collision-ui', returnPeer=scenario==='return-peer-ui', loseDeactivate=scenario==='return-ui-lost-deactivation', returnUI=scenario==='return-ui'||returnPeer||loseDeactivate, readyTrash=terminalUI||trashUI||richTrash||compound||richWriters||returnUI||collisionUI, terminalMode=scenario==='terminal'||terminalUI||compoundUI, weeklyGuardPeer=scenario==='weekly-guard-peer', weeklyPeer=scenario==='weekly-peer'||weeklyGuardPeer, weeklyRefused=scenario==='weekly-refused', weeklyBackup=scenario==='weekly-backup'||weeklyPeer, weeklyMode=scenario==='weekly'||weeklyRefused||weeklyBackup, terminalReceipt=scenario==='receipt-terminal'||weeklyMode;
const withBackup=weeklyBackup||compoundBackup;
const compoundLoss=process.env.COMPOUND_LOSS||'both', dropHolder=compoundLoss!=='receipt', dropReceipt=compoundLoss!=='holder';
assert.ok(['holder','receipt','both'].includes(compoundLoss));
async function add(mode,key,bytes,rev,scope=epoch,id) {
 const packet=await U.generationCodec.pack(scope,mode,key,bytes), row={...packet,rev,id:id||'fixed-'+(++seq),root};
 files.set(packet.path,row);return row;
}
const live=await add('payload',node,enc.encode(cloud),'note-rev');
const raw=await U.generationCodec.unpack(epoch,live.path,live.bytes);
const rows=[[node,live.path,live.rev,raw.bytes.length,raw.digest]], terminalId='fixturetrash', terminalPath='/nodes/'+terminalId+'.json';
const originDevice='6'.repeat(32), fixtureScope={account,root,epoch,device:originDevice}, fixtureGuard=async()=>true;
const originAPI={readGenerationObject:async(_r,p)=>files.get(p),putGenerationStage:async(_r,_e,t,k,b)=>add(t,k,b,'proof-'+seq)};
async function seedVersion(path,version,data) {
 const raw=data instanceof Uint8Array?data:enc.encode(JSON.stringify(data));
 const saved=await add('versioned-payload',U.generationCodec.versionedKey(path,version),raw,'r-'+seq);
 if(compoundBackup)backups.set(saved.path,{...saved,id:'id:fixture-'+seq,rev:seq.toString(16).padStart(10,'0')});
 const object=await U.generationCodec.unpack(epoch,saved.path,saved.bytes);
 const row={path,target:saved.path,rev:saved.rev,size:raw.length,digest:object.digest,version};
 return {saved,row,raw,first:[version,saved.path,saved.id,saved.rev,object.digest]};
}
async function seedTrash(path,token,original,deleted) {
 const old=await seedVersion(path,'4'.repeat(32),original), latest=await seedVersion(path,'5'.repeat(32),deleted);
 old.row.birth=await U.generationOrigin.stage(fixtureScope,{path,birth:token.repeat(32),prior:null},old.row.version,old.saved,old.row.digest,fixtureGuard,originAPI);
 latest.row.birth=old.row.birth;
 latest.row.history=await U.generationOrigin.stageHistory(fixtureScope,old.row,latest.row,latest.saved,old.first,fixtureGuard,originAPI);
 rows.push(U.generationDirectory.tuple(latest.row));return {old,latest};
}
const childId='fixturevoice', childPath='/nodes/'+childId+'.json', clipPath='/records/'+childId+'.webm';
let compoundFirst;
if(readyTrash) {
 const note={v:1,id:terminalId,title:compound?'Compound deleted group':'Born in this generation'};
 const stamp=compound?{deleted:true,dt:1761000000000,trashGroup:'g'.repeat(12)}:{deleted:true};
 const seeded=await seedTrash(terminalPath,'2',note,{...note,...stamp});
 if(compound) {
  compoundFirst=seeded.old.saved.path;
  const note={v:1,id:childId,parent:terminalId,title:'Deleted voice page',a:{dur:4}};
  const child=await seedTrash(childPath,'3',note,{...note,...stamp}), clip=await seedVersion(clipPath,'4'.repeat(32),Uint8Array.from([26,69,223,163,1,2,3,4]));
  clip.row.birth=await U.generationOrigin.stageComponent(fixtureScope,{path:clipPath,birth:'7'.repeat(32),prior:null,role:'recording',raw:clip.raw},clip.row.version,clip.saved,clip.row.digest,child.old.row,fixtureGuard,originAPI);
  rows.push(U.generationDirectory.tuple(clip.row));
 }
}
const richIds=Object.fromEntries(Object.entries({parent:'p',image:'i',link:'l',voice:'v',old:'o',media:'m',fieldMedia:'f',tag:'t',field:'b',group:'g'}).map(([k,v])=>[k,v.repeat(12)]));
const npath=id=>'/nodes/'+id+'.json', richProof=new Map();
if(richTrash) {
 const z=richIds, stamp={deleted:true,dt:1761000000000,trashGroup:z.group};
 const media=(id,name)=>({v:1,id,name,mime:'image/png',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5ukAAAAASUVORK5CYII='});
 const collection=new Map([
  [npath(z.parent),{v:1,id:z.parent,title:'Rich deleted group',...stamp}],
  [npath(z.image),{v:1,id:z.image,parent:z.parent,title:'Deleted image',t:'img',img:z.media,...stamp}],
  [npath(z.link),{v:1,id:z.link,parent:z.parent,title:'Deleted link',t:'ref',ref:'abcdefghijkl',...stamp}],
  [npath(z.voice),{v:1,id:z.voice,parent:z.parent,title:'Deleted recording',a:{dur:4},...stamp}],
  [npath(z.old),{v:1,id:z.old,parent:z.parent,title:'Separately deleted child',deleted:true,dt:stamp.dt-1000,trashGroup:'s'.repeat(12)}],
  ['/media/'+z.media+'.json',media(z.media,'inline.png')],['/media/'+z.fieldMedia+'.json',media(z.fieldMedia,'field.png')],
  ['/records/'+z.voice+'.webm',Uint8Array.from([26,69,223,163,1,2,3,4])],
  ['/tags/'+z.tag+'.json',{v:1,id:z.tag,name:'Fixture tag',fields:[{id:z.field,name:'File',type:'file'}],views:[]}],
  ['/tagdata/'+z.parent+'.json',{v:1,id:z.parent,tags:[z.tag],values:{[z.tag]:{[z.field]:z.fieldMedia}}}]
 ]);
 for(const [logical,v] of collection) {
  const bytes=v instanceof Uint8Array?v:enc.encode(JSON.stringify(v));
  const row=await add('payload',logical,bytes,'rich-'+richProof.size), decoded=await U.generationCodec.unpack(epoch,row.path,row.bytes);
  rows.push([logical,row.path,row.rev,bytes.length,decoded.digest]);richProof.set(logical,row);
 }
}
const directory=await U.generationDirectory.create(epoch,'live',rows);
for(const index of directory.writes)await add('index',index.key,index.bytes,'index-rev');
const {anchor}=await U.generationFrontier.stage({account,root,epoch},epoch,null,null,{
 source:async p=>files.get(p)||null,put:async(k,b)=>add('proof',k,b,'frontier-rev')
},async()=>true);
await add('control','writer-coordinator',enc.encode(JSON.stringify({v:1,scope:[account,root,epoch],seq:0,active:[],tickets:[],retirement:null,
 liveDigest:directory.digest,frontier:anchor})),'start',epoch,coordinator);
if(!activationMode)await add('control','authoritative-generation',enc.encode(JSON.stringify({v:2,account,root,epoch,commit:'b'.repeat(64),cutover:{mode:'point-in-time',
 baselineDigest:'c'.repeat(64),liveDigest:directory.digest,backupDigest:'d'.repeat(64),backupAccounts:withBackup?[backupAccount]:[],includesAllConcurrentChanges:false},coordinator})),
 'pointer-rev','0'.repeat(32),'authority-id');
const legacyPath='/nodes~abcdefghijkl.json', legacyRow={path:legacyPath,id:'legacy-fixture',rev:'legacy-initial',bytes:Buffer.from(cloud)};
if(activationMode||scenario==='inventory'||terminalMode||weeklyMode)files.set(legacyPath,legacyRow);
const historical='/ultima-trash-'+'e'.repeat(64)+'.marker';
if(scenario==='inventory'||terminalMode||weeklyMode)files.set(historical,{path:historical,id:'historical-fixture',rev:'historical-rev',bytes:Buffer.from('old protection')});
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
const clientOptions={...devices['iPhone 13'],viewport:{width:390,height:760},serviceWorkers:'block',locale:'en-US'};
const ctx=await browser.newContext(clientOptions), peerCtx=returnPeer||weeklyPeer?await browser.newContext(clientOptions):null;
try {
 let allowLost; const heldLost=new Promise(resolve=>{allowLost=resolve;});
 const sessions=new Map(), approot='/v1.0/me/drive/special/approot', writeKinds=[];
 const props=row=>({id:row.id,name:row.path.slice(1),eTag:row.rev,size:row.bytes.length,file:{},parentReference:{id:root}});
 const installToken=async client=>client.addInitScript(({account,withBackup,backupAccount,origin})=>{
  if(window.top!==window||location.origin!==origin)return;
  localStorage.setItem('ultima.sync','0');localStorage.setItem('ultima.theme','light');
  localStorage.setItem('ultima.od.token',JSON.stringify({access:'synthetic-token',exp:Date.now()+3600000,account:{id:account,name:'Fixture device',email:'fixture@example.test'}}));
  if(withBackup) {
   localStorage.setItem('ultima.dbx.token',JSON.stringify({access:'synthetic-dbx',exp:Date.now()+3600000}));
   localStorage.setItem('ultima.dbx.account',JSON.stringify({id:backupAccount,name:'Fixture backup'}));
  }
 },{account,withBackup,backupAccount,origin:base.origin});
 await installToken(ctx);if(peerCtx)await installToken(peerCtx);
 async function providerRoute(route){
  const req=route.request(), url=new URL(req.url()), p=decodeURIComponent(url.pathname), verb=req.method();
  const json=(data,status=200)=>route.fulfill({json:data,status,...(weeklyMode?{headers:{Date:'Sat, 26 Dec 2026 09:00:00 GMT','Access-Control-Expose-Headers':'Date'}}:{})});
  const body=row=>route.fulfill({body:Buffer.from(row.bytes),contentType:'application/octet-stream'});
  if(url.origin===base.origin)return route.continue();
  if(withBackup&&['https://api.dropboxapi.com','https://content.dropboxapi.com'].includes(url.origin)) {
   assert.equal(req.headers().authorization,'Bearer synthetic-dbx');assert.equal(verb,'POST');
   const metadata=b=>({'.tag':'file',id:b.id,path_lower:b.path,path_display:b.path,rev:b.rev,size:b.bytes.length});
   const missing=()=>json({error:{'.tag':'path',path:{'.tag':'not_found'}}},409);
   if(p.endsWith('/get_current_account'))return json({account_id:backupAccount,name:{display_name:'Fixture backup'}});
   if(p.endsWith('/list_folder'))return json({entries:[...backups.values()].filter(row=>!compoundBackup||row.path!==hiddenInventory).map(metadata),has_more:false,cursor:'scoped-backup'});
   if(p.endsWith('/download')) {
    const key=JSON.parse(req.headers()['dropbox-api-arg']).path;
    const b=[...backups.values()].find(x=>'rev:'+x.rev===key);
    return b?route.fulfill({body:Buffer.from(b.bytes),headers:{'Dropbox-API-Result':JSON.stringify(metadata(b)),'Access-Control-Expose-Headers':'Dropbox-API-Result'}}):missing();
   }
   const args=req.postDataJSON(), b=[...backups.values()].find(x=>x.path===args.path||x.id===args.path);
   if(p.endsWith('/get_metadata'))return b?json(metadata(b)):missing();
   assert.ok(p.endsWith('/delete_v2'));assert.ok(b);assert.equal(args.path,b.id);assert.equal(args.parent_rev,b.rev);
   const state=await coordinatorState();assert.ok(state.retirement.frontierDigest);assert.ok(state.weekly.pending.inventory);
   sends.push(['weekly remove',b.path,'dbx']);if(!weeklyPeer||weeklyGuardPeer)backups.delete(b.path);
   if(weeklyGuardPeer)return json({metadata:metadata(b)});
   assert.equal(lost,false);lost=true;return route.abort();
  }
  if(url.origin==='https://fixture.1drv.com') {
   assert.equal(req.headers().authorization,undefined);assert.equal(verb,'PUT');
   const target=sessions.get(p);assert.ok(target);sessions.delete(p);
   if(files.has(target))return json({},409);
   const wireEpoch=target.slice(11,43);
   const packet=await U.generationCodec.unpack(wireEpoch,target,Uint8Array.from(req.postDataBuffer()));
   assert.ok((activationMode?['control','index','proof','archive','payload']:sync?['control','versioned-payload','index','proof',...(terminalMode?['marker']:[]),...(returnUI?['card']:[])]:['card','control']).includes(packet.type));
   const row={path:target,id:'new-'+(++seq),rev:'r-'+seq,bytes:req.postDataBuffer()};
   files.set(target,row);writeKinds.push(packet.type+':'+packet.path);sends.push(['signed',target]);
   if(activationMode&&packet.path==='authoritative-generation'&&!lost){lost=true;if(activationUI)await heldLost;return route.abort();}
   if((terminalUI||compoundUI&&dropReceipt)&&packet.path.startsWith('applied-')&&!lostReceipt){lostReceipt=true;return route.abort();}
   return json(props(row),201);
  }
  if(url.origin!=='https://graph.microsoft.com')return route.abort();
  assert.equal(req.headers().authorization,'Bearer synthetic-token');
  if(p===approot)return json({id:root,folder:{}});
  if(p==='/v1.0/me/drive/items/'+root+'/children') {assert.ok((activationMode||terminalMode||compound||(weeklyMode||['inventory','receipt-terminal'].includes(scenario))));return json({value:[...files.values()].filter(row=>compoundBackup||row.path!==hiddenInventory).map(props)});}
  if(p==='/v1.0/me')return json({id:account,displayName:'Fixture device',mail:'fixture@example.test'});
  if(p===approot+'/children'||p===approot+'/delta') {assert.equal(sync,false,'normal generation Sync must never list legacy OneDrive');return json({value:[]});}
  if(p.startsWith(approot+':')) {
   const [,target,action]=p.slice(approot.length).match(/^:(\/[^:]+):(?:\/(.*))?$/)||[];
   if(!target)return json({},404);
   if(action==='createUploadSession') {
    assert.equal(verb,'POST');assert.equal(req.postDataJSON().item['@microsoft.graph.conflictBehavior'],'fail');
    if(files.has(target))return json({},409);
    const slot='/upload/'+(++seq);sessions.set(slot,target);sends.push(['session',target]);return json({uploadUrl:'https://fixture.1drv.com'+slot});
   }
   assert.equal(verb,'GET');const row=files.get(target);return row?(action==='content'?body(row):json(props(row))):json({},404);
  }
  const [,id,content]=p.match(/^\/v1\.0\/me\/drive\/items\/([^/]+)(\/content)?$/)||[];
  const row=[...files.values()].find(r=>r.id===id);
  if(!row)return json({},404);
  if(verb==='PUT') {
   assert.equal(id,coordinator);assert.equal(content,'/content');assert.ok(writeKinds.at(-1)==='control:dispatch-guard');
   const got=await U.generationCodec.unpack(epoch,row.path,Uint8Array.from(req.postDataBuffer()));
   const next=JSON.parse(new TextDecoder().decode(got.bytes));
   if(returnUI||weeklyPeer)assert.ok(next.active.length<=2);else assert.equal(next.active.length,1);
   const prior=returnUI?(await coordinatorState()).active:[];
   row.bytes=req.postDataBuffer();row.rev='control-'+(++seq);sends.push(['control',row.path]);
   if(loseDeactivate&&originalDevice&&prior.includes(originalDevice)&&!next.active.includes(originalDevice)&&!lostDeactivate){lostDeactivate=true;return route.abort();}
   if(returnUI&&originalDevice&&!prior.includes(originalDevice)&&!next.active.includes(originalDevice)&&next.active.length>prior.length&&!returnLost){returnLost=true;return route.abort();}
   if(weeklyGuardPeer&&next.retirement?.done===1&&!lost){lost=true;return route.abort();}
   if(scenario==='lost-selection'&&next.liveVersion&&!lost){lost=true;return json({},503);}
   return json(props(row));
  }
  if(verb==='DELETE') {
   const got=await U.generationCodec.unpack(epoch,row.path,Uint8Array.from(row.bytes));
   assert.equal(req.headers()['if-match'],row.rev);
   if(terminalMode&&got.type==='versioned-payload') {
     const state=await coordinatorState();assert.ok(state.purge.seal);assert.equal(state.liveVersion,state.purge.id);
     if(compoundUI)assert.ok([terminalPath,childPath,clipPath].includes(got.path.slice(34)));
     else assert.match(got.path,/^v[a-f0-9]{32}:\/nodes\/[A-Za-z0-9_-]{12}\.json$/);
     sends.push(['terminal remove',row.path]);files.delete(row.path);
     if(compoundUI)console.log('provider fixture removed '+got.path.slice(34));
     if(!lost&&(!compoundUI||dropHolder)){lost=true;return route.abort();}
     return route.fulfill({status:204});
   }
   if(weeklyMode&&got.type==='marker') {
     const state=await coordinatorState();assert.ok(state.retirement.frontierDigest);assert.ok(state.weekly.pending.inventory);
     sends.push(['weekly remove',row.path,'od']);
     if(weeklyRefused){lost=true;return json({},412);}
     files.delete(row.path);
     if(!lost){lost=true;return route.abort();}
     return route.fulfill({status:204});
   }
   assert.equal(got.path,'dispatch-guard');
   sends.push(['guard release',row.path]);files.delete(row.path);return route.fulfill({status:204});
  }
  assert.equal(verb,'GET');return content?body(row):json(props(row));
 }
 await ctx.route('**/*',providerRoute);if(peerCtx)await peerCtx.route('**/*',providerRoute);
 const control=()=>[...files.values()].find(r=>r.id===coordinator);
 async function coordinatorState() {return JSON.parse(new TextDecoder().decode((await U.generationCodec.unpack(epoch,control().path,Uint8Array.from(control().bytes))).bytes));}
 const open=async(client=ctx)=>{const p=await client.newPage();await p.goto(base.href);await p.locator('#signin.on').waitFor();return p;};
 const errors=[];
 for(const client of [ctx,peerCtx].filter(Boolean))client.on('page',p=>p.on('pageerror',e=>errors.push(e.stack||e.message)));
 const stale=await open(), page=await open();
 if(terminalUI||compoundUI)page.setDefaultTimeout(45000);
 if(activationUI)await checkActivationUI(page,allowLost);
 else if(activationMode) {await checkActivation(page);}
 else await checkRejoin(stale,page);
 assert.deepEqual(errors,[],'no uncaught callbacks during rejoin and workspace replacement');
 async function checkActivationUI(p,release) {
   const dialog=p.locator('#sets'), openSetup=async()=>{
     await p.locator('#signin.on').click();await p.getByRole('button',{name:'Settings',exact:true}).click();
     await dialog.getByRole('button',{name:'Sync',exact:true}).click();
     await dialog.getByRole('button',{name:'Set up verified OneDrive',exact:true}).click();
   };
   const dispatches=()=>writeKinds.filter(k=>k==='control:authoritative-generation').length;
   await p.waitForFunction(()=>Ultima.generationActivation.enabled===true);
   await openSetup();await dialog.getByRole('heading',{name:'Set up OneDrive'}).waitFor();
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(sends.length,0);
   await openSetup();await dialog.getByRole('button',{name:'Stage copy',exact:true}).click();
   await dialog.getByRole('heading',{name:'Use the verified copy'}).waitFor({timeout:22000});
   assert.equal(dispatches(),0);assert.ok(sends.length>0);
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(dispatches(),0);
   await openSetup();await dialog.getByRole('button',{name:'Stage copy',exact:true}).click();
   await dialog.getByRole('button',{name:'Activate',exact:true}).click({timeout:22000});
   for(let i=0;i<200&&!lost;i++)await new Promise(r=>setTimeout(r,100));assert.equal(lost,true);assert.equal(dispatches(),1);
   await dialog.getByRole('button',{name:'Close activating onedrive',exact:true}).click();release();
   await p.reload();await p.locator('#signin.on').waitFor();
   await openSetup();await p.getByRole('alert').filter({hasText:'OneDrive is active. Choose Check device.'}).waitFor({timeout:14000});
   assert.equal(dispatches(),1);assert.equal(await p.evaluate(()=>Ultima.generationRuntime.selected()),false);
   const exact=await p.evaluate(async()=>{
     const p=await Ultima.generationAuthority.inspect(), r=p.record;
     const w=await Ultima.openGenerationWorkspace({account:r.account,root:r.root,epoch:r.epoch,pointerRevision:p.revision,current:()=>true});
     return {pointer:[p.id,p.revision],journal:await w.store.getMeta('generation.activation.pending')};
   });
   assert.equal(exact.journal.phase,'confirmed');assert.deepEqual(exact.journal.pointer,exact.pointer);
   console.log('Visible setup cancels before staging and before activation, then confirms the exact lost authority response across reload with no repeated payload.');
 }
 async function checkActivation(page) {
   await page.waitForFunction(()=>window.Ultima?.generationActivation);
   const boot=await page.evaluate(async()=>{const reviewed=await Ultima.generationSeed.review(), staged=await Ultima.generationSeed.stage(reviewed,async()=>true);
     const bootstrap=await Ultima.generationSeed.stageCoordinator(reviewed,staged,async()=>true);
     return {reviewed,staged,bootstrap};});
   assert.equal(boot.reviewed.rows.length,1);assert.equal(boot.reviewed.rows[0].entry.path,node);
   assert.equal(writeKinds.filter(k=>k==='control:authoritative-generation').length,0);
   const late=note('abcdefghijkl','Late legacy edit');legacyRow.bytes=Buffer.from(late);legacyRow.rev='after-seed';
   const activate=()=>page.evaluate(async input=>{const once=await Ultima.generationActivation.open(input.bootstrap);return once.activate(input.reviewed,input.staged,async()=>true);},boot);
   await assert.rejects(activate());assert.equal(lost,true);
   await page.reload();await page.waitForFunction(()=>window.Ultima?.generationActivation);
   const recovered=await page.evaluate(async b=>(await Ultima.generationActivation.open(b)).recover(),boot.bootstrap);
   assert.equal(recovered.record.commit,boot.reviewed.commit);
   await assert.rejects(activate());assert.equal(writeKinds.filter(k=>k==='control:authoritative-generation').length,1);
   const result=await page.evaluate(async p=>{const cmp=await Ultima.generationLegacyReview.review();const show=async side=>new TextDecoder().decode(await Ultima.generationLegacyReview.readSelected(cmp,p,side));
     return {old:await show('baseline'),newer:await show('legacy'),changes:cmp.changes};},node);
   assert.equal(result.old,cloud);assert.equal(result.newer,late);assert.equal(result.changes[0].kind,'legacy-edited');
   console.log('One-time synthetic activation preserved the exact old workspace, recovered a lost response after reload, and never sent a second authority payload.');
 }
 async function checkRejoin(stale,page) {
 const old=note('abcdefghijkl','Device edit'), local=note('zyxwvutsrqpo','Device-only note');
 if(!readyTrash)await page.evaluate(async({node,fresh,old,local})=>{
   await Ultima.store.put({path:node,content:old,v:2,dirty:true,deleted:false,revs:{},sv:{}});
   await Ultima.store.put({path:fresh,content:local,v:1,dirty:true,deleted:false,revs:{},sv:{}});
 },{node,fresh,old,local});
 await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
 await page.getByRole('button',{name:'Check device',exact:true}).click();
 if(!readyTrash){
 await page.getByRole('button',{name:'Compare Data',exact:true}).click();
 const compare=page.getByRole('dialog',{name:'Compare Data'});
 await compare.locator('.sync-review-entry').filter({hasText:'Device edit'}).getByRole('button',{name:'Restore',exact:true}).click();
 await compare.locator('.sync-review-entry').filter({hasText:'Device-only note'}).getByRole('button',{name:'Restore as new note',exact:true}).click();
 if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-generation-rejoin-compare.png'});
 await compare.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByText('0 to delete locally · 2 to restore',{exact:true}).waitFor();
 assert.deepEqual(sends,[],'checking and decisions send nothing');
 if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-generation-rejoin-summary.png'});
 }
 const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});
 await page.getByRole('button',{name:'Rejoin device',exact:true}).click();await nav;
 await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
 const actual=await page.evaluate(async({node,fresh})=>{
  const marker=await Ultima.store.getMeta('generation.cloud-first');
  return {selected:localStorage.getItem(Ultima.workspaceChoice),cloud:(await Ultima.store.get(node))?.content,
   fresh:await Ultima.store.get(fresh),all:(await Ultima.store.list()).map(x=>x.path),restore:marker.rejoin.restore,
   old:(await Ultima.legacyStore.get(node))?.content,older:(await Ultima.legacyStore.get(fresh))?.content,
   archive:marker.rejoin.archive&&await Ultima.legacyStore.localArchive(marker.rejoin.archive)};
 },{node,fresh});
 assert.ok(actual.selected);assert.equal(actual.cloud,cloud);assert.equal(actual.fresh,undefined);assert.deepEqual(actual.all.slice().sort(),readyTrash?[node,terminalPath,...(compound?[childPath,clipPath]:[]),...richProof.keys()].sort():[node]);
 if(readyTrash)assert.equal(actual.restore.length,0);
 else {
 assert.equal(actual.old,old);assert.equal(actual.older,local);assert.equal(actual.restore.length,2);
 assert.ok(actual.restore.some(r=>r.kind==='new'&&r.path!==fresh));
 assert.ok(actual.archive.some(r=>r.kind==='file'&&r.value.content===old));
 assert.ok(actual.archive.some(r=>r.kind==='file'&&r.value.content===local));
 }
 assert.deepEqual(sends.map(x=>x[0]),['session','signed','session','signed','control','guard release']);
 assert.deepEqual(writeKinds.map(x=>x.split(':')[0]),['card','control']);
 assert.equal(await stale.evaluate(()=>window.Ultima?.store?.workspaceCurrent()),false);
 await assert.rejects(stale.evaluate(()=>Ultima.store.put({path:'/nodes/stale.json',content:'stale'})),/Reload Ultima/);
 await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
 assert.equal(await page.evaluate(async path=>(await Ultima.store.get(path))?.content,node),cloud);
 console.log(readyTrash?'Trash fixture joined a verified generation without selected restore payloads.':'Chromium verified exact generation Check/Compare/Rejoin and boot: no note uploads; archive is separate; old tab held; fresh-ID plan remains staged.');
 sync=!returnPeer&&!weeklyPeer;
 if(returnUI) {
   const dialog=page.locator('#sets'), openSync=async(client=page)=>{
     const gear=client.getByRole('button',{name:'Settings',exact:true}), sets=client.locator('#sets');
     if(!await sets.getByRole('button',{name:'Sync',exact:true}).isVisible()) {
       if(!await gear.isVisible())await client.locator('#signin.on').click();
       await gear.click();
     }
     await sets.getByRole('button',{name:'Sync',exact:true}).click();
   };
   const olderTab=await open();await olderTab.waitForFunction(()=>Ultima.store.workspaceCurrent());
   const oldChoice=await page.evaluate(()=>localStorage.getItem(Ultima.workspaceChoice));
   originalDevice=(await coordinatorState()).active[0];
   let peer, peerCard;
   if(peerCtx) {
     peer=await open(peerCtx);await openSync(peer);
     await peer.getByRole('button',{name:'Check device',exact:true}).click();
     const nav=peer.waitForEvent('framenavigated',{predicate:f=>f===peer.mainFrame()});
     await peer.getByRole('button',{name:'Rejoin device',exact:true}).click();await nav;
     await peer.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     peerCard=(await coordinatorState()).active.find(k=>k!==originalDevice);assert.ok(peerCard);sync=true;
   }
   const before=await page.evaluate(async()=>{
     await Ultima.tree.patch('abcdefghijkl',{title:'Populated local edit'});
     const draft=await Ultima.tree.createFromDraft(Ultima.tree.rid(),{title:'Populated device-only note'});
     await Ultima.store.addQueue({nid:draft.id,data:'unmatched synthetic queued voice'});
     return {source:draft.id};
   });
   const actor=peer||page, actorDialog=actor.locator('#sets');await openSync(actor);
   const choice=peer?actorDialog.locator('.sync-device').filter({hasText:originalDevice.slice(-8)}).getByRole('button',{name:/Deactivate device /i}):dialog.getByRole('button',{name:'Deactivate this device',exact:true});
   await choice.click();
   const canceled=sends.length;await actorDialog.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(sends.length,canceled);
   await choice.click();
   const deactivation=peer||loseDeactivate?null:page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});
   await actorDialog.getByRole('button',{name:'Deactivate device',exact:true}).click();
   if(peer) {
     await actorDialog.getByText('Device deactivated. Its files and sign-in stayed on that device.',{exact:true}).waitFor();
     assert.deepEqual((await coordinatorState()).active,[peerCard]);
     const holdWrites=sends.length;await page.evaluate(()=>Ultima.runSync(true));
     assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),true);assert.equal(sends.length,holdWrites);
     await page.reload();
   } else if(loseDeactivate) {
     await actorDialog.getByText('This device is deactivated. Its local files and recordings were kept.',{exact:true}).waitFor();
     assert.equal(lostDeactivate,true);await page.reload();
   } else await deactivation;
   assert.deepEqual((await coordinatorState()).active,peer?[peerCard]:[]);
   assert.ok(files.has(await U.generationCodec.address(epoch,'card','device-'+originalDevice)));
   await page.getByText('This device is deactivated for OneDrive. Open Settings and choose Sync to check it.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>Ultima.store.workspaceCurrent()),false);
   const noPayload=()=>writeKinds.filter(k=>k.startsWith('versioned-payload:')).length;
   assert.equal(noPayload(),0);
   await openSync();await dialog.getByRole('button',{name:'Check device',exact:true}).click();
   await dialog.getByRole('button',{name:'Compare Data',exact:true}).click({timeout:45000});
   const compare=page.getByRole('dialog',{name:'Compare Data'}), row=text=>compare.locator('.sync-review-entry').filter({hasText:text});
   await row('Populated local edit').getByRole('button',{name:'Restore',exact:true}).click();
   await row('Populated device-only note').getByRole('button',{name:'Restore as new note',exact:true}).click();
   await row('Born in this generation').getByRole('button',{name:'Delete Local',exact:true}).click();
   if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-populated-return-compare.png'});
   await compare.getByRole('button',{name:'Done',exact:true}).click();
   await dialog.getByRole('button',{name:'Rejoin device',exact:true}).click({timeout:45000});
   try{await dialog.getByRole('button',{name:'Finish pending Rejoin',exact:true}).waitFor({timeout:55000});}catch(e){console.error(await dialog.innerText(),await coordinatorState());throw e;}
   assert.equal(returnLost,true);assert.equal(noPayload(),0);assert.equal(await page.evaluate(()=>localStorage.getItem(Ultima.workspaceChoice)),oldChoice);
   const applied=(await coordinatorState()).active.find(k=>k!==peerCard);assert.notEqual(applied,originalDevice);assert.ok(applied);
   await page.reload();await page.getByText('This device is deactivated for OneDrive. Open Settings and choose Sync to check it.',{exact:true}).waitFor();await openSync();
   const writesBefore=sends.filter(x=>x[0]==='control').length;
   const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});
   await dialog.getByRole('button',{name:'Finish pending Rejoin',exact:true}).click();await nav;
   await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
   assert.equal(noPayload(),0);assert.equal(sends.filter(x=>x[0]==='control').length,writesBefore);
   assert.equal(await olderTab.evaluate(()=>Ultima.store.workspaceCurrent()),false);
   const result=await page.evaluate(async({node,before})=>{
     const chosen=JSON.parse(localStorage.getItem(Ultima.workspaceChoice)), r=await Ultima.generationRuntime.open(), meta=await Ultima.store.getMeta('generation.cloud-first');
     const archive=await Ultima.generationRuntime.archives(meta.rejoin.archive);
     return {chosen,device:r.device,plan:meta.rejoin.restore,cloud:(await Ultima.store.get(node)).content,archived:archive.filter(x=>x.kind==='file').map(x=>x.value.content),audio:archive.find(x=>x.kind==='audio')?.value,unplaced:await Ultima.store.get('/nodes/'+before.source+'.json')};
   },{node,before});
   assert.deepEqual(result.chosen.slice(0,5),JSON.parse(oldChoice));assert.match(result.chosen[5],/^[a-f0-9]{32}$/);
   assert.equal(result.device,applied);assert.equal(result.cloud,cloud);assert.equal(result.unplaced,undefined);
   assert.ok(result.archived.some(x=>x.includes('Populated local edit')));assert.ok(result.archived.some(x=>x.includes('Populated device-only note')));
   assert.equal(result.audio.data,'unmatched synthetic queued voice');
   const planned=result.plan.find(p=>p.kind==='new');assert.notEqual(planned.path,'/nodes/'+before.source+'.json');
   await page.evaluate(()=>Ultima.runSync(true));assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false,JSON.stringify(await page.evaluate(()=>Ultima.sync.status)));
   assert.equal(noPayload(),2);
   assert.match(await page.evaluate(async p=>(await Ultima.store.get(p)).content,node),/Populated local edit/);
   assert.match(await page.evaluate(async p=>(await Ultima.store.get(p)).content,planned.path),/Populated device-only note/);
   if(peer)assert.deepEqual((await coordinatorState()).active,[peerCard,applied]);
   console.log('Visible '+(peer?'peer':loseDeactivate?'lost self':'self')+' deactivation keeps the exact card and archives populated old notes/queue. A lost admission is confirmed after reload in a fresh slot, without reissuing it or sending note data during Rejoin. Only first normal Sync publishes both chosen restores.');return;
 }
 if(collisionUI) {
   const parked=await open();await parked.waitForFunction(()=>Ultima.store.workspaceCurrent());
   const seed=async title=>page.evaluate(async({node,title})=>{
     const row=await Ultima.store.get(node), local=JSON.parse(row.content);local.title=title;
     await Ultima.store.put({...row,content:JSON.stringify(local),dirty:true,revs:{},generationBirth:'7'.repeat(32)});
   },{node,title});
   await seed('Device note with the same ID');
   const start=sends.length, before=await coordinatorState();
   await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
   const sets=page.locator('#sets');await sets.getByRole('button',{name:'Sync',exact:true}).click();
   await sets.getByRole('button',{name:'Sync now',exact:true}).click();
   const select=sets.getByRole('button',{name:'Review notes with the same ID',exact:true}), dialog=page.getByRole('dialog',{name:'Two notes share an ID'});
   await select.click();await dialog.getByText('This device: Device note with the same ID',{exact:true}).waitFor();
   assert.equal(sends.length,start);
   if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-collision-review.png'});
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(sends.length,start);
   await select.click();await dialog.getByRole('button',{name:'Keep both notes',exact:true}).waitFor();
   await seed('Device note edited after review');
   await dialog.getByRole('button',{name:'Keep both notes',exact:true}).click();
   await dialog.getByText('The reviewed copies changed. Review them again before keeping both.',{exact:true}).waitFor();
   assert.equal(sends.length,start);
   assert.match(await page.evaluate(async p=>(await Ultima.store.get(p)).content,node),/edited after review/);
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
   const linked='/nodes/relatedNote1.json';
   await page.evaluate(async p=>Ultima.store.put({path:p,content:JSON.stringify({v:1,id:'relatedNote1',title:'A linked note',t:'ref',ref:'abcdefghijkl'}),revs:{},sv:{},dirty:true,deleted:false,v:1}),linked);
   await select.click();await dialog.getByText('These notes or related files could not be verified. Both copies were kept.',{exact:true}).waitFor();
   assert.equal(await dialog.getByRole('button',{name:'Keep both notes',exact:true}).count(),0);assert.equal(sends.length,start);
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await page.evaluate(async p=>Ultima.store.remove(p),linked);
   await select.click();await dialog.getByText('This device: Device note edited after review',{exact:true}).waitFor();
   const nav=page.waitForEvent('framenavigated',{predicate:f=>f===page.mainFrame()});
   await dialog.getByRole('button',{name:'Keep both notes',exact:true}).click();
   try {await nav;} catch(e) {console.error(await dialog.innerText());throw e;}
   await page.waitForFunction(()=>Ultima.store.workspaceCurrent());
   assert.equal(await parked.evaluate(()=>Ultima.store.workspaceCurrent()),false);
   await assert.rejects(parked.evaluate(()=>Ultima.tree.patch('abcdefghijkl',{title:'stale edit'})),/Reload Ultima/);
   const result=await page.evaluate(async p=>({old:await Ultima.store.get(p),copy:(await Ultima.store.list()).find(r=>r.content.includes('Device note edited after review'))}),node);
   assert.equal(result.old.content,cloud);assert.equal(result.old.dirty,false);assert.ok(result.copy.dirty);assert.notEqual(result.copy.path,node);
   assert.equal(JSON.parse(result.copy.content).id,result.copy.path.slice(7,-5));
   assert.deepEqual(await coordinatorState(),before);assert.equal(sends.length,start);
   await page.evaluate(()=>Ultima.runSync(true));
   assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false,JSON.stringify(await page.evaluate(()=>Ultima.sync.status)));
   assert.deepEqual(writeKinds.filter(k=>k.startsWith('versioned-payload:')).map(k=>k.slice(k.lastIndexOf(':')+1)),[result.copy.path]);
   assert.equal((await page.evaluate(async p=>Ultima.store.get(p),node)).content,cloud);
   console.log('Collision review cancels safely, rejects a changed local copy, preserves OneDrive bytes, fences stale tabs, and saves device bytes under a fresh local ID. Only first normal Sync writes the new payload.');return;
 }
 if(compoundUI) {
   const t0=Date.now(), log=msg=>console.log('compound-ui '+Math.round((Date.now()-t0)/1000)+'s: '+msg);
   const sets=page.locator('#sets'), row=sets.locator('.brow').filter({hasText:'Compound deleted group'}), status=sets.getByRole('status');
   async function openTrash() {
     if(!await sets.getByRole('button',{name:'Delete',exact:true}).isVisible()) {
       await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
     }
     await sets.getByRole('button',{name:'Delete',exact:true}).click();
   }
   await openTrash();log('trash open');const before=sends.length, dialog=sets.getByRole('region',{name:'Review permanent deletion'});
   await row.getByRole('button',{name:'Delete forever',exact:true}).click();
   await dialog.getByText('Permanently delete 2 pages and their verified copies? Their exclusive files will also be deleted.',{exact:true}).waitFor({timeout:45000});
   if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-compound-delete-review.png'});
   log('first review visible');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(sends.length,before);log('cancelled without dispatch');
   await row.getByRole('button',{name:'Delete forever',exact:true}).click();await dialog.getByRole('button',{name:'Delete',exact:true}).click({timeout:45000});log('confirmed');
   async function waitStatus(message) {
     try {await status.filter({hasText:message}).waitFor({timeout:65000});}
     catch(e) {
       const snapshot=await page.evaluate(async()=>{
         const pending=await Ultima.store.getMeta('generation.purge.pending');
         return {status:document.querySelector('#sets [role=status]')?.textContent,pending:pending&&[pending.phase,pending.next,pending.inFlight],controls:[...document.querySelectorAll('#sets button')].map(b=>[b.textContent,b.disabled])};
       });
       const state=await coordinatorState();
       console.error(JSON.stringify({snapshot,state:{seq:state.seq,purge:state.purge?.id,lastPurge:state.lastPurge?.subject},removed:sends.filter(e=>e[0]==='terminal remove').length,lastWrites:writeKinds.slice(-14),lostReceipt}));throw e;
     }
   }
   if(dropHolder) {
     await sets.getByRole('button',{name:'Continue pending deletion',exact:true}).waitFor({timeout:55000});
     assert.equal(sends.filter(e=>e[0]==='terminal remove').length,1);log('lost holder observed');
     await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());await openTrash();
     await sets.getByRole('button',{name:'Continue pending deletion',exact:true}).click();
   }
   if(dropReceipt) {
     await waitStatus(dropHolder?'Cloud deletion is confirmed. Check again to confirm this device.':'Cloud deletion is confirmed. This device has not confirmed it yet.');
     assert.equal(sends.filter(e=>e[0]==='terminal remove').length,5);log('lost receipt observed');
     await sets.getByRole('button',{name:'Check pending deletion',exact:true}).click();
   }
   await waitStatus('Permanent deletion confirmed.');
   assert.equal(sends.filter(e=>e[0]==='terminal remove').length,5);
   assert.equal(writeKinds.filter(k=>k.startsWith('proof:applied-')).length,1);
   assert.equal((await coordinatorState()).purge,null);assert.ok(files.has(legacyPath));assert.ok(files.has(historical));
   for(const path of [terminalPath,childPath,clipPath])assert.equal(await page.evaluate(p=>Ultima.store.get(p),path),undefined);
   assert.equal(await page.evaluate(async p=>(await Ultima.store.get(p)).content,node),cloud);
   console.log('Compound Settings review cancelled without writes; exact '+compoundLoss+' recovery completed without a resend. All five holders are absent and historical legacy files are unchanged.');return;
 }
 if(compound) {
   const review=()=>page.evaluate(async id=>{
     const r=await Ultima.generationRuntime.open(), row=await Ultima.store.get('/nodes/'+id+'.json');
     return Ultima.generationPurgePlan.reviewGroup(r,{note:id,revision:row.revs.od});
   },terminalId);
   const before=sends.length;
   if(process.env.CENSUS_LOSS==='1') {
     hiddenInventory=compoundFirst;
     await assert.rejects(review(),/prior copies could not be verified/);
     assert.ok((compoundBackup?backups:files).has(compoundFirst),'suppressed only in inventory; exact path still reads');
   } else {
     const {basis}=await review();
     assert.deepEqual(basis.members,[terminalPath,childPath].sort());
     assert.deepEqual(basis.components,[terminalPath,childPath,clipPath].sort());
     assert.equal(basis.holders.length,compoundBackup?10:5);assert.equal(basis.births.length,3);
     assert.deepEqual(basis.providers.map(p=>p[0]),compoundBackup?['od','dbx']:['od']);
   }
   assert.equal(sends.length,before);
   console.log('Static Chromium fixture independently checked typed historical group holders and exact relationship/lineage; review sent nothing.');return;
 }
 if(richWriters) {
   const authored=await page.evaluate(async()=>{
     const plain='abcdefghijkl', media=Ultima.tree.rid(), photo=Ultima.tree.rid(), link=Ultima.tree.rid();
     const tag=await Ultima.tags.create({name:'Fixture tag'}), tagged=await Ultima.tags.createItem({tagId:tag.id,title:'Fixture tagged note'});
     await Ultima.tree.createFromDraft(link,{title:'Fixture link',t:'ref',ref:plain});
     const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5ukAAAAASUVORK5CYII=';
     await Ultima.tree.createFromDraft(photo,{title:'Fixture image',t:'img',img:media},null,null,{path:'/media/'+media+'.json',content:Ultima.format.encode({id:media,name:'pixel.png',mime:'image/png',data})});
     const field=Ultima.tree.rid();await Ultima.tags.update(tag.id,{fields:[{id:field,name:'File',type:'file'}]});
     const values=await Ultima.tags.attachFile(tagged.id,tag.id,field,null,{name:'second-pixel.png',mime:'image/png',data},()=>true);
     return {tag:tag.id,tagged:tagged.id,photo,media,link,data,field,fieldMedia:values.values[tag.id][field]};
   });
   await page.evaluate(()=>Ultima.runSync(true));
   assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false,JSON.stringify(await page.evaluate(()=>Ultima.sync.status)));
   const result=await page.evaluate(async ({tag,tagged,photo,media,link,fieldMedia})=>{
     const r=await Ultima.generationRuntime.open(), s=(await r.coordinator.read()).state, rows=await Ultima.generationCloud.list(r,{digest:s.liveDigest,version:s.liveVersion});
     return Promise.all(['/tags/'+tag+'.json','/tagdata/'+tagged+'.json','/nodes/'+tagged+'.json','/nodes/'+photo+'.json','/media/'+media+'.json','/nodes/'+link+'.json','/media/'+fieldMedia+'.json'].map(async path=>{
       const row=rows.find(f=>f.path===path), file=await Ultima.store.get(path);return [path,row?.rev,row?.version,row?.birth,JSON.parse(file.content),file.dirty];
     }));
   },authored);
   assert.ok(result.every(x=>x[1]&&x[2]===result[0][2]&&!x[5]));
   assert.deepEqual(result.map(x=>!!x[3]),[false,true,true,true,true,true,true]);
   const componentProofs=await page.evaluate(async({tagged,photo,media,fieldMedia})=>{
     const r=await Ultima.generationRuntime.open(), s=(await r.coordinator.read()).state, rows=await Ultima.generationCloud.list(r,{digest:s.liveDigest,version:s.liveVersion});
     const byPath=p=>rows.find(f=>f.path===p);
     const fields=['/tagdata/'+tagged+'.json','/media/'+media+'.json','/media/'+fieldMedia+'.json'];
     return Promise.all(fields.map(async p=>{
       const proof=await Ultima.generationOrigin.verifyComponent(r.scope,byPath(p),byPath,r.od.api);
       return [proof.role,proof.owner[0],proof.relations.length];
     }));
   },authored);
   assert.deepEqual(componentProofs,[['tagdata','/nodes/'+authored.tagged+'.json',1],['inline-media','/nodes/'+authored.photo+'.json',1],['field-media','/nodes/'+authored.tagged+'.json',3]]);
   assert.equal(result[4][4].data,authored.data);assert.deepEqual(result[1][4].tags,[authored.tag]);assert.equal(result[5][4].ref,'abcdefghijkl');
   assert.equal(result[6][4].data,authored.data);
   assert.equal(result[1][4].values[authored.tag][authored.field],authored.fieldMedia);
   assert.equal(writeKinds.filter(k=>k.startsWith('versioned-payload:')).length,7);
   const before=sends.length, control=await coordinatorState();
   await page.evaluate(async p=>{
     const old=await Ultima.store.get(p), local=JSON.parse(old.content);local.title='Colliding device-only note';
     await Ultima.store.put({...old,content:JSON.stringify(local),dirty:true,revs:{},generationBirth:'7'.repeat(32)});
   },node);
   await page.evaluate(()=>Ultima.runSync(true));
   assert.match(await page.evaluate(()=>Ultima.sync.status.error),/already used on OneDrive/);
   assert.deepEqual(await coordinatorState(),control);assert.equal(sends.length,before);
   assert.match(await page.evaluate(async p=>(await Ultima.store.get(p)).content,node),/Colliding device-only note/);
   console.log('Scoped writer transaction confirms one catalog selection for linked note, inline image pair, and tagged pair with definition. A colliding local birth is kept without any dispatch.');return;
 }
 if(richTrash) {
   const dialog=page.locator('#sets'), row=dialog.locator('.brow').filter({hasText:'Rich deleted group'}), status=dialog.getByRole('status');
   await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
   await dialog.getByRole('button',{name:'Delete',exact:true}).click();
   await row.getByText('3 under it',{exact:true}).waitFor();
   if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-rich-group-recycle-bin.png'});
   const before=sends.length, prior=await coordinatorState(), missing=richProof.get('/media/'+richIds.fieldMedia+'.json');
   files.delete(missing.path);await row.getByRole('button',{name:'Restore',exact:true}).click();
   await status.filter({hasText:'Nothing was restored.'}).waitFor();
   assert.deepEqual(await coordinatorState(),prior);assert.equal(sends.length,before);
   files.set(missing.path,missing);await row.getByRole('button',{name:'Restore',exact:true}).click();
   await status.filter({hasText:'Pages restored from OneDrive.'}).waitFor({timeout:55000});
   const ids=[richIds.parent,richIds.image,richIds.link,richIds.voice], selected=ids.map(npath).sort();
   assert.deepEqual(writeKinds.filter(k=>k.startsWith('versioned-payload:')).map(k=>k.slice(k.lastIndexOf(':')+1)).sort(),selected);
   assert.equal(sends.slice(before).filter(x=>x[0]==='control').length,3);
   const result=await page.evaluate(async ({ids,old})=>{
     const r=await Ultima.generationRuntime.open(), s=(await r.coordinator.read()).state;
     const index=await Ultima.generationCloud.list(r,{digest:s.liveDigest,version:s.liveVersion}), remote=[], local=[];
     for(const id of [...ids,old]) {
       const path=Ultima.tree.path(id);remote.push(JSON.parse((await Ultima.generationCloud.materialize(r,index.find(f=>f.path===path))).content));
       local.push(JSON.parse((await Ultima.store.get(path)).content));
     }
     return {index,remote,local};
   },{ids,old:richIds.old});
   assert.deepEqual(result.remote,result.local);
   assert.deepEqual(result.remote.map(n=>[n.id,n.deleted]),ids.map(id=>[id,false]).concat([[richIds.old,true]]));
   assert.equal(result.local.find(r=>r.id===richIds.image).img,richIds.media);
   assert.equal(result.local.find(r=>r.id===richIds.link).ref,'abcdefghijkl');
   assert.deepEqual(result.local.find(r=>r.id===richIds.voice).a,{dur:4});
   for(const [logical,typed] of richProof) {
     assert.deepEqual(files.get(typed.path),typed);
     if(!selected.includes(logical))assert.equal(result.index.find(f=>f.path===logical).target,typed.path);
   }
   console.log('Rich group Restore verified four exact deleted notes and dependencies. Missing field media held all four without dispatch; then one catalog selection restored all four, left separately deleted child in Trash, and preserved image/tag/voice bytes.');return;
 }
 if(trashUI) {
   const dialog=page.locator('#sets'), row=dialog.locator('.brow').filter({hasText:'Born in this generation'});
   const dirty=async flag=>page.evaluate(async({node,flag})=>{const old=await Ultima.store.get(node);old.dirty=flag;await Ultima.store.put(old);},{node,flag});
   await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
   await dialog.getByRole('button',{name:'Delete',exact:true}).click();
   await dirty(true);const before=sends.length;
   await row.getByRole('button',{name:'Restore',exact:true}).click();
   await dialog.getByRole('status').filter({hasText:'Nothing was restored.'}).waitFor();
   assert.equal(sends.length,before);
   await dirty(false);
   await row.getByRole('button',{name:'Restore',exact:true}).click();
   await dialog.getByRole('status').filter({hasText:'Page restored from OneDrive.'}).waitFor({timeout:50000});
   const result=await page.evaluate(async p=>{
     const r=await Ultima.generationRuntime.open(), s=(await r.coordinator.read()).state;
     const row=(await Ultima.generationCloud.list(r,{digest:s.liveDigest,version:s.liveVersion})).find(f=>f.path===p), local=await Ultima.store.get(p);
     return {row,remote:(await Ultima.generationCloud.materialize(r,row)).content,local};
   },terminalPath);
   assert.equal(JSON.parse(result.remote).deleted,false);assert.equal(result.local.content,result.remote);
   assert.equal(result.local.dirty,false);assert.equal(result.local.revs.od,result.row.rev);
   assert.ok(result.row.birth);assert.equal(writeKinds.filter(k=>k.startsWith('versioned-payload:')).length,1);
   assert.equal(sends.filter(k=>k[0].includes('remove')).length,0);assert.ok(!writeKinds.some(k=>k.startsWith('marker:')));
   console.log('Visible Restore holds on unrelated dirty work, then publishes one exact catalog-selected note without legacy activity or marker changes.');return;
 }
 if(scenario==='receipt-applied'||scenario==='receipt-absent'||terminalReceipt) {
   let weeklyRecoveryPage;
   if(weeklyPeer) {
     weeklyRecoveryPage=await open(peerCtx);
     await weeklyRecoveryPage.locator('#signin.on').click();
     await weeklyRecoveryPage.getByRole('button',{name:'Settings',exact:true}).click();
     await weeklyRecoveryPage.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
     await weeklyRecoveryPage.getByRole('button',{name:'Check device',exact:true}).click();
     const loading=weeklyRecoveryPage.waitForEvent('framenavigated',{predicate:f=>f===weeklyRecoveryPage.mainFrame()});
     await weeklyRecoveryPage.getByRole('button',{name:'Rejoin device',exact:true}).click();await loading;
     await weeklyRecoveryPage.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     sync=true;
   }
   if(!weeklyBackup&&!weeklyRefused) {await page.evaluate(()=>Ultima.runSync(true));assert.equal(await page.evaluate(()=>Ultima.sync.status.deviceHeld),false);}
   const owner='2'.repeat(32), originKey='/ultima-trash-'+'1'.repeat(64)+'.marker', component='/nodes/receiptlocal.json', components=[component];
   const providerList=[['od',account,root],...(weeklyBackup?[['dbx',backupAccount,backupAccount]]:[])], scope=[account,root,epoch];
   const hash=async x=>Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(x))))).map(n=>n.toString(16).padStart(2,'0')).join('');
   const prior=await coordinatorState(), previousText='exact reviewed local bytes', version='e'.repeat(32);
   const payloadKey=U.generationCodec.versionedKey(component,version), envelope=await U.generationCodec.pack(epoch,'versioned-payload',payloadKey,enc.encode(previousText));
   const holder=[...providerList[0],envelope.path,'removed-predecessor','previous-rev',(await U.generationCodec.unpack(epoch,envelope.path,envelope.bytes)).digest,envelope.bytes.length,payloadKey];
   const holders=[holder,...(weeklyBackup?[[...providerList[1],envelope.path,'id:backup-predecessor','8'.repeat(10),holder[6],holder[7],payloadKey]]:[])];
   const lineageDigest=terminalReceipt?await hash(holders):'8'.repeat(64);
   const body={v:2,scope,owner,lineage:'born-in-generation',components,keys:[originKey],providers:providerList,lineageDigest};
   const originDigest=await hash(body), origin=await add('proof','origin-'+originDigest,enc.encode(JSON.stringify(body)),'origin-rev');
   const markerBody={v:2,epoch,action:'purge',owner,origin:originDigest}, markerRaw=await add('marker',originKey,enc.encode(JSON.stringify(markerBody)),'marker-rev');
   const marker={provider:'od',account,root,epoch,key:originKey,owner,origin:originDigest,id:markerRaw.id,rev:markerRaw.rev,path:markerRaw.path,digest:await hash(markerBody)};
   const markers=[marker];
   if(weeklyBackup) {
     const b={...markerRaw,id:'id:paired-marker',rev:'b'.repeat(10)};backups.set(b.path,b);
     markers.unshift({...marker,provider:'dbx',account:backupAccount,root:backupAccount,id:b.id,rev:b.rev});
   }
   const copies=markers.map(m=>[m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest]), subject=await hash([scope,originDigest,copies]);
   const terminal=terminalReceipt?{v:2,scope,operation:'d'.repeat(32),intent:'e'.repeat(64),cohort:prior.active,subject,origin:originDigest,markers:await hash(copies),providers:providerList,node:component,components,holders,lineageDigest}:null;
   if(terminal)await add('proof','terminal-'+subject,enc.encode(JSON.stringify(terminal)),'terminal-proof-rev');
   const binding=terminal?await hash(terminal):undefined;
   const fenced=await U.generationFrontier.stage({account,root,epoch},'a1'.repeat(16),prior.frontier,{epoch,subject,origin:originDigest,components,...(binding?{terminal:binding}:{})},{
    source:async p=>files.get(p)||null,put:async(k,b)=>add('proof',k,b,'frontier-later')
   },async()=>true);
   const proof={...prior,frontier:fenced.anchor}, replacement=await U.generationCodec.pack(epoch,'control','writer-coordinator',enc.encode(JSON.stringify(proof)));
   control().bytes=replacement.bytes;control().rev='verified-terminal';
   const claim={owner,origin:{id:origin.id,rev:origin.rev,digest:originDigest},markers:markers};
   const payload={component,ctx:{account,root,epoch,providers:providerList},claim,lineageDigest,subject,frontier:fenced.digest,simulateLocal:scenario==='receipt-applied'||terminalReceipt,terminalReceipt};
   const send=()=>page.evaluate(async f=>{
     const r=await Ultima.generationRuntime.open(), row=await r.coordinator.read(), cohort={rev:row.rev,active:row.state.active};
     const localPlan=[{path:f.component,copies:[{rev:'previous-rev',digest:await Ultima.generationPurgePlan.digestText('exact reviewed local bytes')}]}];
     const source={coordinator:r.coordinator.read,proof:path=>r.od.api.readGenerationObject(f.ctx.root,path,8192,true),marker:m=>r.od.api.readGenerationObject(f.ctx.root,m.path,4616,true),
      inventory:async()=>({scope:[f.ctx.account,f.ctx.root,f.ctx.epoch],components:[f.component],providers:f.ctx.providers,lineageDigest:f.lineageDigest,remaining:[]}),
      terminal:async()=>({subject:f.subject,origin:f.claim.origin.digest,revision:row.rev,local:localPlan,owners:['receiptlocal'],frontier:f.frontier})};
     const receipt=await Ultima.generationReceipt.publish(r,f.ctx,cohort,f.claim,f.terminalReceipt?undefined:source);
     const independently=await Ultima.generationRetirementEvidence.verify(f.ctx,cohort,{...f.claim,receipts:[receipt]},f.terminalReceipt?Ultima.generationPurge.source(r):source);
     return {receipt,proof:independently.receipts[0],local:await Ultima.store.get(f.component)};
   },payload);
   if(payload.simulateLocal&&!weeklyMode)await page.evaluate(p=>Ultima.store.put({path:p,content:'exact reviewed local bytes',v:1,dirty:false,deleted:false,revs:{od:'previous-rev'},sv:{od:1}}),component);
   if(weeklyMode) {
     for(const device of prior.active) {
       const receiptBody={v:2,scope,device,subject,origin:originDigest,outcome:'applied',components};
       await add('proof','applied-'+device+'-'+subject,enc.encode(JSON.stringify(receiptBody)),'applied-rev');
     }
     const keepKey='/ultima-trash-'+'4'.repeat(64)+'.marker';
     const keep=await add('marker',keepKey,enc.encode(JSON.stringify({v:2,epoch,action:'purge',owner,origin:'6'.repeat(64)})),'keep-rev');
     const run=()=>page.evaluate(async()=>Ultima.generationWeekly.run(await Ultima.generationRuntime.open()));
     await assert.rejects(run(),error=>{assert.ok(lost,String(error));return true;});assert.equal(sends.filter(x=>x[0]==='weekly remove').length,1);
     if(weeklyRefused) {
       const stopped=await coordinatorState();
       assert.equal(stopped.weekly.pending,null);assert.equal(stopped.retirement,null);assert.equal(stopped.weekly.refused.status,412);
       assert.equal(stopped.weekly.refused.subject,subject);assert.deepEqual(stopped.frontier,structuredClone(fenced.anchor));
       assert.equal(files.get(markerRaw.path).rev,markerRaw.rev);assert.ok(files.has(keep.path));assert.ok(files.has(historical));
       await assert.rejects(run(),/refused an exact removal/);assert.equal(sends.filter(x=>x[0]==='weekly remove').length,1);
       const continued=await page.evaluate(async()=>{
         await Ultima.runSync(true);return {status:Ultima.sync.status,meta:(await Ultima.store.generationSyncState()).state.meta.map(x=>x.k)};
       });
       assert.equal(continued.status.deviceHeld,false,JSON.stringify(continued));
       console.log('Chromium: a witnessed conditional OneDrive refusal plus exact surviving original released the write fence without claiming retirement. Weekly remains paused and never resends.');return;
     }
     assert.equal((await coordinatorState()).weekly.pending.device,prior.active[0]);
     if(weeklyPeer) {
       const held=await coordinatorState();
       assert.ok(held.retirement.shared);assert.equal(held.retirement.inFlight,weeklyGuardPeer?null:0);assert.equal(held.retirement.done,weeklyGuardPeer?1:0);
       await ctx.close();
       const recover=()=>weeklyRecoveryPage.evaluate(async()=>{
         const U=Ultima,r=await U.generationRuntime.open(),row=await r.coordinator.read();
         return U.generationWeekly.recover(r,{rev:row.rev,claim:row.state.weekly.pending.id});
       });
       if(!weeklyGuardPeer) {
         await assert.rejects(recover(),/Nothing was resent/);
         assert.equal(sends.filter(x=>x[0]==='weekly remove').length,1);
         assert.deepEqual(await coordinatorState(),held,'present original marker leaves the whole remote fence intact');
         backups.delete(markerRaw.path); // Same first provider request takes effect later; not a new dispatch.
       }
       await recover();
       const final=await coordinatorState();assert.equal(final.retirement,null);assert.equal(final.weekly.pending,null);
       assert.equal(final.weekly.completed,undefined);assert.equal(final.weekly.recovered.device,prior.active[1]);
       assert.deepEqual(final.frontier,held.frontier);assert.deepEqual(final.active,held.active);
       assert.deepEqual(sends.filter(x=>x[0]==='weekly remove').map(x=>x[2]),['dbx','od']);
       assert.ok(files.has(keep.path));assert.ok(files.has(historical));assert.ok(files.has(legacyPath));
       if(weeklyGuardPeer)assert.equal(writeKinds.filter(x=>x.startsWith('proof:weekly-transition-')).length,1);
       await weeklyRecoveryPage.evaluate(()=>Ultima.runSync(true));
       assert.equal(await weeklyRecoveryPage.evaluate(()=>Ultima.sync.status.deviceHeld),false);
       console.log(weeklyGuardPeer?'Chromium peer recovered the exact committed weekly coordinator update after the original client lost its response and local journal. It released only the old guard, sent the untouched copy once and resumed normal Sync.':'Chromium peer recovery: the original client and its IndexedDB were lost. A present uncertain marker held all fences, later exact absence unblocked the pass without resending it, the untouched OneDrive copy was sent once, and normal Sync resumed.');return;
     }
     await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     assert.equal(await run(),true);assert.deepEqual(sends.filter(x=>x[0]==='weekly remove').map(x=>x[2]),weeklyBackup?['dbx','od']:['od']);
     const final=await coordinatorState();assert.equal(final.weekly.pending,null);assert.equal(final.lastRetired.subject,subject);
     assert.ok(files.has(keep.path));assert.ok(files.has(historical));assert.ok(files.has(legacyPath));
     assert.equal(await run(),false);assert.equal(sends.filter(x=>x[0]==='weekly remove').length,weeklyBackup?2:1);
     console.log('Chromium weekly runner keeps unproved and historical markers, honors provider cadence, and resumes exact eligible removal after a lost reply without reissuing it.');return;
   }
   if(terminalReceipt) {
     const exact=await send();assert.equal(exact.proof[2],'applied');assert.equal(exact.local,undefined);
     console.log('Chromium: built-in terminal proof reader verifies fence binding, holder absence and local byte digest, then publishes and reads back the applied receipt.');return;
   }
   const queue=await page.evaluate(()=>Ultima.store.addQueue({nid:'receiptlocal',data:'a waiting recording copy'}));
   const previousCount=sends.length;
   await assert.rejects(send(),/pending recording/);assert.equal(sends.length,previousCount);
   await page.evaluate(id=>Ultima.store.queueRemove(id),queue);
   const exact=await send();assert.equal(exact.proof[2],payload.simulateLocal?'applied':'verified-absent');assert.equal(exact.local,undefined);
   const firstWrites=sends.length;assert.ok(firstWrites>previousCount);
   assert.deepEqual(await send(),exact);assert.equal(sends.length,firstWrites);
   console.log('Scoped strict IndexedDB and synthetic OneDrive confirm '+exact.proof[2]+' receipt byte identity and read-only replay; pending audio blocks issuance.');return;
 }
 if(scenario==='inventory') {
   const markerKey='/ultima-trash-'+'1'.repeat(64)+'.marker';
   await add('marker',markerKey,enc.encode(JSON.stringify({v:2,epoch,action:'purge',owner:'2'.repeat(32),origin:'3'.repeat(64)})),'marker-revision');
   const prior=await coordinatorState(), weekly='4'.repeat(32);
   const next={...prior,weekly:{last:null,pending:{id:weekly,device:prior.active[0],at:1000,inventory:null}}};
   const replaced=await U.generationCodec.pack(epoch,'control','writer-coordinator',enc.encode(JSON.stringify(next)));
   control().bytes=replaced.bytes;control().rev='frozen-claim';const writes=sends.length;
   const verified=await page.evaluate(async w=>Ultima.generationWeeklyInventory.snapshot(await Ultima.generationRuntime.open(),w),weekly);
   assert.equal(verified.complete,true);assert.deepEqual(verified.markers.map(m=>m.key),[markerKey]);assert.equal(sends.length,writes);
   console.log('Complete scoped typed inventory pins exact marker IDs and excludes unchanged historical markers without a provider write.');return;
 }
 async function syncNow() {
   await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
   await page.locator('#sets').getByRole('button',{name:'Sync',exact:true}).click();
   await page.getByRole('button',{name:'Sync now',exact:true}).click();
   try{await page.waitForFunction(()=>Ultima.sync.status.phase==='error'||!!Ultima.sync.status.lastOk,null,{timeout:65000});}catch(e){console.error(await page.evaluate(()=>({sync:Ultima.sync.status,settings:document.querySelector('#sets')?.textContent})),writeKinds.slice(-12));throw e;}
   return page.evaluate(()=>Ultima.sync.status);
 }
 const newPath=actual.restore.find(r=>r.kind==='new')?.path;
 if(scenario==='changed-local') {
   await page.evaluate(async ({node,cloud})=>{const row=await Ultima.store.get(node);row.content=cloud+' ';row.dirty=true;await Ultima.store.put(row);},{node,cloud});
   const before=sends.length,status=await syncNow();
   assert.equal(status.deviceHeld,true);assert.match(status.error,/selected restores were kept pending/);
   assert.equal(sends.length,before);assert.equal((await coordinatorState()).liveVersion,undefined);
   assert.equal(await page.evaluate(async path=>(await Ultima.store.get(path)).content,node),cloud+' ');
   console.log('Later local edit stops automatic selected restore without a coordinator mutation or payload.');
 } else {
   if(!terminalUI){
   let status=await syncNow();
   if(scenario==='lost-selection') {
     assert.equal(status.deviceHeld,true,JSON.stringify(status));assert.ok(lost);
     const first=await page.evaluate(async p=>({local:(await Ultima.store.get(p))?.content,writer:await Ultima.store.getMeta('generation.coordinator.pending'),catalog:await Ultima.store.getMeta('generation.catalog.pending')}),node);
     assert.equal(first.local,cloud);assert.equal(first.writer.phase,'replacement-requested');assert.equal(first.catalog.phase,'verified');
     assert.equal(first.catalog.plan.version,(await coordinatorState()).liveVersion);
     await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     status=await syncNow();
     assert.equal(writeKinds.filter(t=>t.startsWith('versioned-payload:')).length,2,'no note payload retried after the lost selection response');
     assert.equal(await page.evaluate(()=>Ultima.store.getMeta('generation.coordinator.pending')),undefined);
   }
   assert.equal(status.deviceHeld,false,JSON.stringify(status));assert.ok(status.lastOk);
   const read=await page.evaluate(async ({node,newPath})=>({old:await Ultima.store.get(node),fresh:await Ultima.store.get(newPath),done:await Ultima.store.getMeta('generation.sync.restore'),pending:await Ultima.store.getMeta('generation.catalog.pending')}),{node,newPath});
   assert.equal(read.old.content,old);assert.equal(read.old.dirty,false);assert.equal(JSON.parse(read.fresh.content).title,'Device-only note');
   assert.equal(read.pending,undefined);assert.equal(read.done.version,(await coordinatorState()).liveVersion);
   assert.equal(writeKinds.filter(t=>t.startsWith('versioned-payload:')).length,2);
   if(!terminalMode) {
   const written=sends.length;
   await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
   const again=await syncNow();assert.equal(again.deviceHeld,false,JSON.stringify(again));assert.equal(sends.length,written);
   assert.equal(await page.evaluate(async p=>(await Ultima.store.get(p)).content,newPath),read.fresh.content);
   }
   }
   if(scenario==='recording') {
     const id='abcdefghijkl', recordingPath='/records/'+id+'.webm', data='data:audio/webm;base64,GkXfo6AB';
     const fresh=await page.evaluate(async ({id,data})=>{
       await Ultima.audio.save(id,data,false);
       await Ultima.tree.patch(id,{a:{dur:5}});
       const newId=Ultima.tree.rid();await Ultima.audio.save(newId,data,true);
       await Ultima.tree.createFromDraft(newId,{title:'First recorded page',a:{dur:6}});return newId;
     },{id,data});
     assert.equal(await page.evaluate(()=>Ultima.store.queueCount()),2);
     const count=sends.length;
     await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     const status=await syncNow();assert.equal(status.deviceHeld,false,JSON.stringify(status));
     const checked=await page.evaluate(async ({recordingPath,node,id})=>({waiting:await Ultima.store.queueCount(),record:await Ultima.store.get(recordingPath),associated:JSON.parse((await Ultima.store.get(node)).content),audio:await Ultima.audio.fetchData(id)}),{recordingPath,node,id});
     assert.equal(checked.waiting,0);assert.equal(checked.record.dirty,false);assert.equal(checked.associated.a.dur,5);assert.equal(checked.audio,data);
     const anchors=await page.evaluate(async({recordingPath,fresh})=>{
       const r=await Ultima.generationRuntime.open(), s=(await r.coordinator.read()).state, rows=await Ultima.generationCloud.list(r,{digest:s.liveDigest,version:s.liveVersion});
       const byPath=p=>rows.find(f=>f.path===p);
       const anchor=await Ultima.generationOrigin.verifyComponent(r.scope,byPath('/records/'+fresh+'.webm'),byPath,r.od.api);
       return {inherited:byPath(recordingPath).birth,owner:anchor.owner[0],role:anchor.role};
     },{recordingPath,fresh});
     assert.equal(anchors.inherited,undefined);assert.equal(anchors.owner,'/nodes/'+fresh+'.json');assert.equal(anchors.role,'recording');
     assert.ok(sends.length>count);assert.equal(writeKinds.filter(t=>t.startsWith('versioned-payload:')).length,6);
     console.log('Scoped queued recording and owner note publish together, with exact readback and atomic local queue acknowledgement.');
   }
   if(scenario==='new-birth'||terminalMode) {
     const born=terminalUI?{id:terminalId}:await page.evaluate(async ()=>Ultima.tree.createFromDraft(Ultima.tree.rid(),{title:'Born in this generation'}));
     const bornPath='/nodes/'+born.id+'.json';
     if(!terminalUI){
     const localBirth=await page.evaluate(async p=>(await Ultima.store.get(p)).generationBirth,bornPath);assert.match(localBirth,/^[a-f0-9]{32}$/);
     await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     assert.equal((await syncNow()).deviceHeld,false);
     const checkOrigin=async()=>page.evaluate(async({bornPath,node,newPath})=>{
       const active=await Ultima.generationRuntime.open(), current=(await active.coordinator.read()).state;
       const found=await Ultima.generationCloud.list(active,{digest:current.liveDigest,version:current.liveVersion});
       const row=found.find(r=>r.path===bornPath);
       return {anchor:row.birth,proof:await Ultima.generationOrigin.verify(active.scope,row,active.od.api),legacy:found.find(r=>r.path===node).birth,
         restored:found.find(r=>r.path===newPath)?.birth};
     },{bornPath,node,newPath});
     const origin=await checkOrigin();assert.equal(origin.anchor[0],localBirth);assert.equal(origin.proof.node,bornPath);
     assert.equal(origin.legacy,undefined);assert.equal(origin.restored,undefined);
     assert.equal(writeKinds.filter(t=>t.startsWith('proof:birth-')).length,1);
     if(!terminalMode) {
     await page.evaluate(id=>Ultima.tree.patch(id,{title:'Later edit'}),born.id);
     await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
     assert.equal((await syncNow()).deviceHeld,false);
     assert.deepEqual(await checkOrigin(),origin,'subsequent edits retain the exact first payload and proof anchor');
     assert.equal(writeKinds.filter(t=>t.startsWith('proof:birth-')).length,1);
     console.log('Ordinary note birth has an exact immutable anchored proof, survives editing, and is not inferred for either a seed note or a restore.');
     }
     }
     if(terminalMode) {
       if(!terminalUI){
       await page.evaluate(id=>Ultima.tree.patch(id,{deleted:true}),born.id);
       await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
       assert.equal((await syncNow()).deviceHeld,false);
       }
       const proposal=terminalUI?null:await page.evaluate(async({bornPath,id})=>{
         const r=await Ultima.generationRuntime.open(), file=await Ultima.store.get(bornPath);
         return Ultima.generationPurgePlan.review(r,{note:id,revision:file.revs.od});
       },{bornPath,id:born.id});
       if(!terminalUI)assert.equal(proposal.basis.holders.length,2);
       if(terminalUI) {
         const dialog=page.locator('#sets');
         const openTrash=async()=>{
           if(!await dialog.getByRole('button',{name:'Delete',exact:true}).isVisible()) {
             await page.locator('#signin.on').click();await page.getByRole('button',{name:'Settings',exact:true}).click();
           }
           await dialog.getByRole('button',{name:'Delete',exact:true}).click();
         };
         const row=dialog.locator('.brow').filter({hasText:'Born in this generation'}), button=row.getByRole('button',{name:'Delete forever',exact:true});
         await page.waitForFunction(()=>Ultima.generationActivation.enabled===true);
         console.log('terminal-ui: open and review');
         await openTrash();await button.click();await row.getByText('Sure?',{exact:true}).waitFor();
         if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-terminal-review.png'});
         assert.equal(sends.filter(x=>x[0]==='terminal remove').length,0);
         await dialog.getByRole('button',{name:'Close settings',exact:true}).click();
         assert.equal(sends.filter(x=>x[0]==='terminal remove').length,0);
         console.log('terminal-ui: confirm after dismissal');
         await openTrash();await button.click();await row.getByText('Sure?',{exact:true}).click();
         await dialog.getByRole('button',{name:'Continue pending deletion',exact:true}).waitFor();
         assert.equal(lost,true);assert.equal(sends.filter(x=>x[0]==='terminal remove').length,1);
         await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
         console.log('terminal-ui: resume holder');
         await openTrash();await dialog.getByRole('button',{name:'Continue pending deletion',exact:true}).click();
         try{await dialog.getByRole('button',{name:'Check pending deletion',exact:true}).waitFor({timeout:55000});}catch(e){
           console.error('Pending UI',await dialog.innerText(),sends.slice(-10).map(s=>s[0]),lostReceipt,await page.evaluate(async()=>(await Ultima.store.getMeta('generation.purge.pending'))?.phase));throw e;
         }
         if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/item13-terminal-pending-receipt.png'});
         assert.equal(lostReceipt,true);assert.equal(sends.filter(x=>x[0]==='terminal remove').length,2);
         assert.equal(writeKinds.filter(x=>x.startsWith('proof:applied-')).length,1);
         assert.equal((await coordinatorState()).purge,null);
         assert.equal(await page.evaluate(async p=>(await Ultima.store.get(p))===undefined,bornPath),true);
         await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
         console.log('terminal-ui: confirm receipt');
         await openTrash();await dialog.getByRole('button',{name:'Check pending deletion',exact:true}).click();
         try{await dialog.getByRole('status').filter({hasText:'Permanent deletion confirmed.'}).waitFor();}catch(e){console.error(await dialog.innerText(),await page.evaluate(()=>Ultima.store.getMeta('generation.purge.pending'))?.then(p=>p?.phase));throw e;}
         assert.equal(await page.evaluate(async()=>!!await Ultima.store.getMeta('generation.purge.pending')),false);
         assert.equal(sends.filter(x=>x[0]==='terminal remove').length,2);
         assert.equal(new Set(sends.filter(x=>x[0]==='terminal remove').map(x=>x[1])).size,2);
         assert.equal(writeKinds.filter(x=>x.startsWith('proof:applied-')).length,1);
         assert.ok(files.has(historical));assert.ok(files.has(legacyPath));
         console.log('Visible Delete: dismissing the confirmation writes nothing, lost holder and lost receipt recover across two reloads, no removal or applied proof is repeated.');return;
       }
       await assert.rejects(page.evaluate(async proposal=>Ultima.generationPurge.open(await Ultima.generationRuntime.open()).start(proposal,async()=>true),proposal));
       assert.equal(lost,true);assert.equal(sends.filter(x=>x[0]==='terminal remove').length,1);
       assert.equal(writeKinds.filter(x=>x.startsWith('proof:terminal-')).length,0);
       await page.reload();await page.waitForFunction(()=>window.Ultima?.store?.workspaceCurrent());
       const result=await page.evaluate(async()=>Ultima.generationPurge.open(await Ultima.generationRuntime.open()).resume());
       assert.equal(sends.filter(x=>x[0]==='terminal remove').length,2);
       assert.equal(new Set(sends.filter(x=>x[0]==='terminal remove').map(x=>x[1])).size,2);
       assert.equal(writeKinds.filter(x=>x.startsWith('proof:terminal-')).length,1);
       assert.equal((await coordinatorState()).purge,null);assert.ok(files.has(historical));assert.ok(files.has(legacyPath));
       console.log('Chromium: terminal transition resumed after a lost removal; exactly two once-only deletes; legacy bytes are unchanged.');
       if(process.env.TERMINAL_ONLY)return;
       const applied=await page.evaluate(async({claim,bornPath,account,root,epoch})=>{
         const r=await Ultima.generationRuntime.open(), row=await r.coordinator.read();
         const receipt=await Ultima.generationReceipt.publish(r,{account,root,epoch,providers:[['od',account,root]]},{rev:row.rev,active:row.state.active},claim);
         await Ultima.generationPurge.open(r).acknowledge(receipt);
         return {receipt, remaining:await Ultima.store.get(bornPath)};
       },{claim:result.claim,bornPath,account,root,epoch});
       assert.match(applied.receipt.digest,/^[a-f0-9]{64}$/);assert.equal(applied.remaining,undefined);
       console.log('Chromium terminal controller and receipt use exact real runtime wiring, strict IndexedDB after reload, and local synthetic Graph only. Legacy bytes remain present; the lost holder response was never reissued.');
     }
   }
   console.log('First normal Sync settles existing and fresh-ID restores, reads back exact catalog and bytes, and never resends on reload.');
 }

 }
} finally {if(peerCtx)await peerCtx.close();await ctx.close();await browser.close();}
