import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { legacyRoute } from './fixtures/legacy-runtime.mjs';
const D=4*1024*1024, O=12*327680;
const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'Content-Type':'application/json'}});
const md=(ext={})=>({'.tag':'file',id:'id:doc1',name:'Plan.pdf',size:15,rev:'abc123abc123',path_lower:'/cloud files/plan.pdf',...ext});
const mo=(ext={})=>({id:'od-file-1',name:'Plan.pdf',size:15,eTag:'"v1"',file:{},parentReference:{id:'od-folder'},...ext});
const empty=()=>new Response(null,{status:204});
const root='/v1.0/me/drive';
function harness(handler, providers=['od','dbx']) {
  const calls=[], tokens=[], U={ generationRuntime:legacyRoute, dbxAuth:{}, odAuth:{}, devices:{ requireAdmission:async()=>{}, permit() {}, dispatchGuard() { return Object.assign(async () => {}, {assertScope() {}}); } } };
  const context={window:{Ultima:U},fetch:async (url,opts)=>{const u=new URL(url), h=new Headers(opts.headers); const call={u,h,m:opts.method||'GET',b:opts.body}; calls.push(call); const r=handler(call); assert.ok(r,`Unexpected mock request: ${call.m} ${u.origin}${u.pathname}`); return r;},Headers,Response,TextEncoder,Blob,URL,DOMException,setTimeout};
  const load = p => runInNewContext(readFileSync(new URL('../js/'+p+'.js',import.meta.url),'utf8'),context);
  load('remotes');
  U.session.get = id => providers.includes(id) ? {auth:{signedIn:()=>true,token:async refresh=>{tokens.push([id,refresh]);return 'sample-'+id;}}} : null;
  for(const p of ['dropbox','file-size-policy','onedrive','cloudfiles']) load(p);
  return {U,api:U.cloudFiles,calls,tokens};
}
function odStructure({u,m}) {
  if (u.hostname!=='graph.microsoft.com') return;
  if (u.pathname===root+'/special/approot') return json({id:'od-root'});
  if (u.pathname===root+'/items/od-root:/Cloud%20files:' && m==='GET') return json({id:'od-folder',folder:{}});
}
function mockFile(size,name='Plan.pdf') { return new File([new Uint8Array(size)],name,{type:'application/octet-stream'}); }
const plain=x=>JSON.parse(JSON.stringify(x));
const isKind=kind=>e=>e.kind===kind;

test('Dropbox streams sequential chunks, keeps UTF-8 metadata and quarantines .json from older sync', async()=>{
  const f=mockFile(D*2+23,'ملف.json'); const p=[];
  const {api,calls}=harness(({u,h,b})=>{
    assert.equal(h.get('Authorization'),'Bearer sample-dbx');
    const path=u.pathname;
    if(path.endsWith('/get_metadata')) return json({error_summary:'path/not_found'},409);
    if(path.endsWith('/create_folder_v2')) return json({metadata:{id:'id:folder'}});
    const arg=JSON.parse(h.get('Dropbox-API-Arg'));
    assert.equal(h.get('Content-Type'),'application/octet-stream');
    if(path.endsWith('/start')) {assert.equal(b.size,D);return json({session_id:'sample-id'});}
    if(path.endsWith('/append_v2')) {assert.equal(arg.cursor.offset,D);assert.equal(b.size,D);return empty();}
    if(path.endsWith('/finish')) {assert.equal(arg.cursor.offset,D*2);assert.equal(b.size,23);assert.equal(arg.commit.path,'/Cloud files/ملف.json.ultima-file'); assert.equal(arg.commit.mode['.tag'],'add');assert.equal(arg.commit.autorename,false);return json(md({name:'ملف.json.ultima-file',size:f.size}));}
  });
  assert.deepEqual(plain(await api.upload('dbx',f,n=>p.push(n))),{provider:'dbx',id:'id:doc1',name:'ملف.json',size:f.size,rev:'abc123abc123'});
  assert.deepEqual(p,[D,D*2,f.size]); assert.equal(calls.length,5);
});
test('OneDrive uses private session, aligned ranges, and no cloud token on the signed URL',async()=>{
  const f=mockFile(O*2+85);const p=[];
  const {api,calls}=harness(c=>{
    if(c.u.pathname.endsWith('/createUploadSession')) {assert.equal(c.m,'POST');assert.equal(JSON.parse(c.b).item['@microsoft.graph.conflictBehavior'],'fail'); assert.equal(c.h.get('Authorization'),'Bearer sample-od');return json({uploadUrl:'https://test.1drv.com/upload'});}
    if(c.u.pathname==='/upload') {assert.equal(c.m,'PUT');assert.equal(c.h.get('Authorization'),null);const [,a,b,n]=c.h.get('Content-Range').match(/^bytes (\d+)-(\d+)\/(\d+)$/).map(Number);assert.equal(n,f.size);assert.equal(b-a+1,c.b.size);assert.ok(a%327680===0);return b+1===n?json(mo({size:n}),201):json({nextExpectedRanges:[`${b+1}-`]},202);}
    return odStructure(c);
  });
  assert.deepEqual(plain(await api.upload('od',f,n=>p.push(n))),{provider:'od',id:'od-file-1',name:'Plan.pdf',size:f.size,rev:'"v1"'});
  assert.deepEqual(p,[O,O*2,f.size]);assert.equal(calls.filter(x=>x.u.pathname==='/upload').length,3);
});
test('Provider lists read private metadata only, page results, and find no pre-existing cloud folder',async()=>{
  const h=harness(({u,b})=>{
    if(u.pathname.endsWith('/get_metadata')) return json({id:'id:folder','.tag':'folder'});
    if(u.pathname.endsWith('/list_folder')) {assert.equal(JSON.parse(b).path,'/Cloud files');return json({entries:[md(),md({id:'id:not-contained',path_lower:'/other/file.pdf'})],cursor:'next',has_more:true});}
    if(u.pathname.endsWith('/continue')) {assert.equal(JSON.parse(b).cursor,'next');return json({entries:[md({id:'id:doc2',name:'Second.pdf'})],has_more:false});}
    if(u.pathname===root+'/special/approot') return json({id:'od-root'});
    if(u.pathname.endsWith('/Cloud%20files:')) return json({},404);
  });
  assert.deepEqual(plain((await h.api.list('dbx')).map(m=>m.id)),['id:doc1','id:doc2']);
  assert.deepEqual(plain(await h.api.list('od')),[]);
  assert.equal(h.calls.length,5);
});
test('OneDrive rejects a cross-host pagination URL before transmitting credentials',async()=>{
 const {api,calls}=harness(c=>c.u.pathname.endsWith('/children')?json({value:[mo()],'@odata.nextLink':'https://example.invalid/'}):odStructure(c));
 await assert.rejects(api.list('od'),isKind('cloud'));assert.equal(calls.length,3);
});
test('Dropbox and OneDrive catch file-scope errors, a stale delete, and never call the other provider',async()=>{
 const d=harness(c=>c.u.pathname.endsWith('/get_metadata')?json(md({path_lower:'/media/notes.json'})):null);
 await assert.rejects(d.api.remove({provider:'dbx',id:'id:doc1',rev:'abc123abc123'}),isKind('scope'));assert.equal(d.calls.length,1);
 const o=harness(c=>{
   if(c.u.pathname.endsWith('/od-file-1')&&c.m==='DELETE'){assert.equal(c.h.get('If-Match'),'"v2"');return new Response(null,{status:204});}
   return c.u.pathname.endsWith('/od-file-1')?json(mo({eTag:'"v2"'})):odStructure(c);
 });
 await o.api.remove({provider:'od',id:'od-file-1',rev:'"v1"'});assert.ok(o.calls.some(c=>c.m==='DELETE')&&o.calls.every(c=>c.u.hostname==='graph.microsoft.com'));
});
test('Dropbox downloads bytes by checked revision, and rejects a short response',async()=>{
 let tooShort=false;
 const {api}=harness(c=>{
   if(c.u.pathname.endsWith('/get_metadata')) return json(md());
   assert.equal(JSON.parse(c.h.get('Dropbox-API-Arg')).path,'rev:abc123abc123');
   return new Response(tooShort?'short':'123456789012345');
 });
 const item={provider:'dbx',id:'id:doc1'};
 const d=await api.download(item);assert.equal(d.blob.size,15);assert.equal(await d.blob.text(),'123456789012345');
 tooShort=true;await assert.rejects(api.download(item),isKind('cloud'));
});
test('Upload fails safely on unexpected OneDrive URL, provider conflict and cancellation',async()=>{
 const o=harness(c=>c.u.pathname.endsWith('/createUploadSession')?json({uploadUrl:'https://not-microsoft.invalid'}):odStructure(c));
 await assert.rejects(o.api.upload('od',mockFile(9)),isKind('cloud'));assert.equal(o.calls.length,3);
 const d=harness(c=>c.u.pathname.endsWith('/get_metadata')?json({id:'id:folder','.tag':'folder'}):c.u.pathname.endsWith('/start')?json({session_id:'sample-id'}):json({error_summary:'path/conflict/file'},409));
 await assert.rejects(d.api.upload('dbx',mockFile(13)),isKind('conflict'));assert.equal(d.calls.length,3);
 const ctl=new AbortController();ctl.abort();await assert.rejects(o.api.upload('od',mockFile(9),null,ctl.signal),e=>e.name==='AbortError');assert.equal(o.calls.length,3);
});
test('Upload account changes stop before the next body or commit is sent',async()=>{
 let allowed=true;
 const guard=()=>{if(!allowed)throw Error('Fixture account changed');};
 const o=harness(c=>{
   if(c.u.pathname.endsWith('/createUploadSession')) {allowed=false;return json({uploadUrl:'https://test.1drv.com/upload'});}
   return odStructure(c);
 });
 await assert.rejects(o.api.upload('od',mockFile(9),null,null,guard),/account changed/);
 assert.equal(o.calls.filter(c=>c.m==='PUT').length,0);
 allowed=true;
 const d=harness(c=>{
   if(c.u.pathname.endsWith('/get_metadata'))return json({id:'id:folder','.tag':'folder'});
   if(c.u.pathname.endsWith('/start')){allowed=false;return json({session_id:'mock-session'});}
 });
 await assert.rejects(d.api.upload('dbx',mockFile(9),null,null,guard),/account changed/);
 assert.ok(!d.calls.some(c=>c.u.pathname.endsWith('/finish')));
});
test('Sync filters cloud namespace but allows existing Ultima notes and similarly named folders',()=>{
 const {U}=harness(()=>null);
 for(const p of [U.dbx,U.od]) {assert.equal(p.isSynced('/Cloud files/notes.json'),false);assert.equal(p.isSynced('/nodes/cloud.json'),true);assert.equal(p.isSynced('/cloud files (old)/test.json'),true);}
});
test('OneDrive zero-byte upload uses a conditional, non-overwriting simple upload',async()=>{
 const {api}=harness(c=>{if(c.m!=='PUT') return odStructure(c);assert.equal(c.h.get('If-None-Match'),'*');assert.equal(c.u.searchParams.get('@microsoft.graph.conflictBehavior'),'fail');assert.equal(c.b.size,0);return json(mo({size:0}));});
 assert.equal((await api.upload('od',mockFile(0))).size,0);
});
test('Missed cloud sign-in fails without any provider requests',async()=>{
 const {api,calls}=harness(()=>null,[]);
 await assert.rejects(api.list('od'),isKind('auth'));await assert.rejects(api.list('dbx'),isKind('auth'));assert.equal(calls.length,0);
});
test('OneDrive download reads the full item for its address and never sends the token to the file host',async()=>{
  const {api}=harness(c=>{
    if(c.u.hostname==='test.1drv.com') {assert.equal(c.h.get('Authorization'),null);return new Response('123456789012345',{headers:{'Content-Type':'text/plain'}});}
    if(c.u.pathname===root+'/items/od-file-1'&&c.m==='GET'){
      assert.equal(c.h.get('Authorization'),'Bearer sample-od');
      if(c.u.searchParams.has('$select')) return json(mo());                       // the metadata check still selects
      return json({...mo(),'@microsoft.graph.downloadUrl':'https://test.1drv.com/dl'});   // only the full answer carries the address
    }
    return odStructure(c);
  });
  const d=await api.download({provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15});
  assert.equal(await d.blob.text(),'123456789012345');
});
test('OneDrive download falls back to Graph content when no address is returned',async()=>{
  const {api}=harness(c=>{
    if(c.u.pathname===root+'/items/od-file-1/content') {assert.equal(c.h.get('Authorization'),'Bearer sample-od');return new Response('123456789012345');}
    if(c.u.pathname===root+'/items/od-file-1'&&c.m==='GET') return json(mo());
    return odStructure(c);
  });
  const d=await api.download({provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15});
  assert.equal(await d.blob.text(),'123456789012345');
});
test('OneDrive rename patches the name against the fresh version and reports the new reference',async()=>{
  const {api}=harness(c=>{
    if(c.u.pathname===root+'/items/od-file-1'&&c.m==='PATCH'){
      assert.equal(c.h.get('If-Match'),'"v1"');assert.equal(c.h.get('Authorization'),'Bearer sample-od');
      assert.deepEqual(JSON.parse(c.b),{name:'New name.pdf'});
      return json(mo({name:'New name.pdf',eTag:'"v2"'}));
    }
    if(c.u.pathname===root+'/items/od-file-1') return json(mo());
    return odStructure(c);
  });
  assert.deepEqual(plain(await api.rename({provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15},'New name.pdf')),{provider:'od',id:'od-file-1',name:'New name.pdf',size:15,rev:'"v2"'});
});
test('Renames refuse a stale version and a taken name, keep the same name local, and Dropbox renames by move',async()=>{
  /* A link whose stored version no longer matches still renames: the PATCH goes against the
     just-read version (OneDrive rotates eTags on its own metadata updates; the old gate blocked
     every old link). A taken name still conflicts at the provider. */
  const stale=harness(c=>{
    if(c.u.pathname===root+'/items/od-file-1'&&c.m==='PATCH'){assert.equal(c.h.get('If-Match'),'"v2"');return json(mo({name:'Other.pdf',eTag:'"v3"'}));}
    return c.u.pathname===root+'/items/od-file-1'?json(mo({eTag:'"v2"'})):odStructure(c);
  });
  assert.deepEqual(plain(await stale.api.rename({provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15},'Other.pdf')),{provider:'od',id:'od-file-1',name:'Other.pdf',size:15,rev:'"v3"'});
  const taken=harness(c=>{
    if(c.u.pathname===root+'/items/od-file-1'&&c.m==='PATCH') return json({error:{code:'nameAlreadyExists'}},409);
    if(c.u.pathname===root+'/items/od-file-1') return json(mo());
    return odStructure(c);
  });
  await assert.rejects(taken.api.rename({provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15},'Other.pdf'),isKind('conflict'));
  const same=harness(c=>c.u.pathname===root+'/items/od-file-1'?json(mo()):odStructure(c));
  assert.deepEqual(plain(await same.api.rename({provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15},'Plan.pdf')),{provider:'od',id:'od-file-1',name:'Plan.pdf',size:15,rev:'"v1"'});
  const d=harness(c=>{
    if(c.u.pathname.endsWith('/get_metadata')) return json(md());
    if(c.u.pathname.endsWith('/move_v2')) {const arg=JSON.parse(c.b);assert.equal(arg.from_path,'id:doc1');assert.equal(arg.to_path,'/Cloud files/Better.pdf');assert.equal(arg.autorename,false);return json({metadata:md({name:'Better.pdf',rev:'def456def456',path_lower:'/cloud files/better.pdf'})});}
  });
  assert.deepEqual(plain(await d.api.rename({provider:'dbx',id:'id:doc1',name:'Plan.pdf',rev:'abc123abc123',size:15},'Better.pdf')),{provider:'dbx',id:'id:doc1',name:'Better.pdf',size:15,rev:'def456def456'});
});
test('Rename holds when either provider reports a different current name, but the same desired name needs no write', async()=>{
  const od=harness(c=>c.u.pathname===root+'/items/od-file-1'?json(mo({name:'Current.pdf',eTag:'"v2"'})):odStructure(c));
  const one={provider:'od',id:'od-file-1',name:'Plan.pdf',rev:'"v1"',size:15};
  await assert.rejects(od.api.rename(one,'Another.pdf'),e=>e.kind==='rename-stale'&&e.current.name==='Current.pdf');
  assert.equal((await od.api.rename(one,'Current.pdf')).name,'Current.pdf');
  const dbx=harness(c=>{assert.ok(c.u.pathname.endsWith('/get_metadata'));return json(md({name:'Current.pdf',path_lower:'/cloud files/current.pdf'}));});
  const two={provider:'dbx',id:'id:doc1',name:'Plan.pdf',rev:'abc123abc123',size:15};
  await assert.rejects(dbx.api.rename(two,'Another.pdf'),e=>e.kind==='rename-stale'&&e.current.name==='Current.pdf');
  assert.equal((await dbx.api.rename(two,'Current.pdf')).name,'Current.pdf');
});
test('Rename splits the editable base from the extension, keeping dot edge cases whole',()=>{
  const {api}=harness(()=>null);
  const split=x=>plain(api.splitName(x));
  assert.deepEqual(split('Plan.pdf'),{base:'Plan',ext:'pdf'});
  assert.deepEqual(split('archive.tar.gz'),{base:'archive.tar',ext:'gz'});
  assert.deepEqual(split('README'),{base:'README',ext:''});
  assert.deepEqual(split('.gitignore'),{base:'.gitignore',ext:''});
  assert.deepEqual(split('notes.'),{base:'notes.',ext:''});
  assert.deepEqual(split('a.b.c'),{base:'a.b',ext:'c'});
});
