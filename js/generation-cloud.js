/* OneDrive read-only, exact cloud-first landing. No acquired account or card is changed. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, dec=new TextDecoder('utf-8',{fatal:true}), enc=new TextEncoder();
  function fail(text) {throw Error(text);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function digest(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  function bytesEqual(a,b) {return a.length===b.length&&a.every(function (n,i) {return n===b[i];});}
  async function bound() {
    var pointer=await U.generationAuthority.inspect(), r=pointer.record, od=U.session.get('od');
    if(pointer.state!=='generation'||!r?.coordinator||r.cutover?.mode!=='point-in-time'||od?.id!=='od'||od.auth.identity()?.id!==r.account)
      fail('Verify the current OneDrive generation before downloading.');
    function current() {return !U.session.changing&&U.session.get('od')===od&&od.auth.signedIn()&&!od.auth.identityUnverified?.()&&od.auth.identity()?.id===r.account;}
    if(!current()) fail('The current OneDrive account changed.');
    return {pointer:pointer,scope:r,od:od,current:current};
  }
  async function indexVersion(c) {
    var r=c.scope, p=await U.generationCodec.address(r.epoch,'control','writer-coordinator');
    var coordinator=await c.od.api.readGenerationObject(r.root,p,65536,true);
    if(coordinator?.id!==r.coordinator||coordinator.root!==r.root||coordinator.path!==p||!coordinator.rev||!c.current()) fail('The OneDrive workspace is not ready.');
    var decoded=await U.generationCodec.unpack(r.epoch,p,coordinator.bytes), row=JSON.parse(dec.decode(decoded.bytes));
    if(decoded.type!=='control'||decoded.path!=='writer-coordinator'||row?.v!==1||!same(row.scope,[r.account,r.root,r.epoch])||
       !Number.isSafeInteger(row.seq)||row.seq<0||!digest(row.liveDigest)||(row.liveVersion===undefined?row.liveDigest!==r.cutover.liveDigest:typeof row.liveVersion!=='string'||!/^[a-f0-9]{32}$/.test(row.liveVersion))||
       !Array.isArray(row.tickets)||row.tickets.length||row.retirement!==null||row.purge||row.weekly?.pending||!U.generationFrontier?.validAnchor(row.frontier))
      fail('The OneDrive workspace changed or is checking another operation.');
    return {rev:coordinator.rev,digest:row.liveDigest,coordinatorDigest:decoded.digest,...(row.liveVersion?{version:row.liveVersion}:{})};
  }
  async function exact(c,prior) {
    var now=await bound();
    if(now.od!==c.od||now.pointer.id!==c.pointer.id||now.pointer.revision!==c.pointer.revision||!same(now.scope,c.scope)||!same(prior,await indexVersion(c)))
      fail('OneDrive changed during the check. The device workspace was kept.');
  }
  async function materialize(c,row) {
    if(row.size+4104>268435456) fail('A OneDrive file is larger than this device can verify.');
    var r=c.scope, remote=await c.od.api.readGenerationObject(r.root,row.target,row.size+4104,true);
    if(remote?.path!==row.target||remote.root!==r.root||remote.rev!==row.rev||!c.current()) fail('A OneDrive file changed. Nothing was moved.');
    var object=await U.generationCodec.unpack(r.epoch,row.target,remote.bytes), text;
    if(object.type!==(row.version?'versioned-payload':'payload')||object.path!==(row.version?U.generationCodec.versionedKey(row.path,row.version):row.path)||object.digest!==row.digest||object.bytes.length!==row.size)
      fail('A OneDrive file could not be verified. Nothing was moved.');
    if(/\.webm$/i.test(row.path)) text=await U.blob.fromBlob(new Blob([object.bytes],{type:'audio/webm'}));
    else {
      text=dec.decode(object.bytes);
      if(!bytesEqual(enc.encode(text),object.bytes)) fail('A OneDrive file could not be opened without changing its bytes.');
      var note=JSON.parse(text);
      if(!note||typeof note!=='object') fail('A OneDrive file is not ready to open. The original was kept.');
    }
    if(typeof text!=='string') fail('A OneDrive file could not be opened on this device.');
    return Object.freeze({key:row.path.toLowerCase(),path:row.path,content:text,revs:Object.freeze({od:row.rev}),sv:Object.freeze({od:1}),dirty:false,deleted:false,v:1});
  }
  async function list(c,index) {
    var r=c.scope, files=await U.generationDirectory.inspect(r.epoch,'live',index.digest,async function (p) {
      var remote=await c.od.api.readGenerationObject(r.root,p);
      if(!remote||remote.root!==r.root||!c.current()) fail('The OneDrive folder changed.');
      return remote;
    },index.version);
    return files;
  }
  async function download(c,index) {
    var files=await list(c,index), contents=[];
    for(var f of files) contents.push(await materialize(c,f));
    contents.sort(function (a,b) {return a.key<b.key?-1:a.key>b.key?1:0;});
    if(!contents.length) fail('OneDrive did not verify a non-empty workspace.');
    await exact(c,index);
    return contents;
  }
  async function review(read) {
    var c=await bound(), idx=await indexVersion(c), contents=await download(c,idx);
    if(typeof read==='function')await read(contents);
    await exact(c,idx);
    return Object.freeze({source:c.scope,pointerId:c.pointer.id,revision:c.pointer.revision,coordinator:Object.freeze(idx),inventory:Object.freeze(contents.map(function (x) {return Object.freeze([x.path,x.revs.od]);})),uploads:false});
  }
  async function install(reviewed,check,options,target) {
    var c=await bound(), idx=await indexVersion(c), scope=c.scope;
    if(!reviewed||typeof check!=='function'||reviewed.uploads!==false||reviewed.pointerId!==c.pointer.id||reviewed.revision!==c.pointer.revision||!same(reviewed.source,scope)||!same(reviewed.coordinator,idx))
      fail('The reviewed OneDrive download changed. Nothing was moved.');
    if(await check(reviewed)!==true) fail('The reviewed OneDrive download was not approved.');
    var contents=await download(c,idx);
    var marker=Object.freeze({v:1,account:scope.account,root:scope.root,epoch:scope.epoch,pointerId:c.pointer.id,pointer:c.pointer.revision,coordinator:idx.coordinatorDigest,
      directory:idx.digest,inventory:contents.map(function (x) {return [x.path,x.revs.od];}),uploads:false,...(options?{rejoin:options}:{})});
    if(!same(reviewed.inventory,marker.inventory)) fail('The reviewed OneDrive download changed. Nothing was moved.');
    if(target&&(typeof target.current!=='function'||!/^[a-f0-9]{32}$/.test(target.slot)))fail('The returning workspace was not verified.');
    function current() {return c.current()&&(!target||target.current()===true);}
    var open=await U.openGenerationWorkspace({epoch:scope.epoch,account:scope.account,root:scope.root,pointerRevision:c.pointer.revision,slot:target?.slot,current:current});
    await exact(c,idx);
    if(await check(reviewed)!==true||!c.current()) fail('The reviewed OneDrive download changed. Nothing was moved.');
    await open.store.installGenerationCloudFirst(marker,contents,current);
    await exact(c,idx);
    return Object.freeze({store:open.store,names:open.names,installed:marker,cloudFirst:true,uploads:false});
  }
  U.generationCloud=Object.freeze({review:review,install:install,list:list,materialize:materialize});
})();
