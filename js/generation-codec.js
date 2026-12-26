/* Binary generation objects. This module has no storage or network rights. */
(function () {
  'use strict';
  var U = window.Ultima = window.Ultima || {};
  var kinds = new Set(['payload','versioned-payload','archive','card','marker','proof','index','control']);
  var magic = Uint8Array.of(0x55,0x4c,0x54,0x02), headerLimit=4096;
  var encoder = new TextEncoder(), decoder = new TextDecoder('utf-8',{fatal:true});
  function generation(v) { return typeof v==='string' && /^[a-f0-9]{32}$/.test(v); }
  function mismatch() { return Error('Generation object scope or bytes could not be verified.'); }
  function same(a,b) { return a.length===b.length && a.every(function (n,i) { return n===b[i]; }); }
  async function digest(bytes) {
    var data = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(data,function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function payloadPath(path) {
    return typeof path==='string' && path.startsWith('/')&&!/[\\\u0000-\u001f]|\/\.\.?(?:\/|$)|\/\//.test(path)&&!/^\/cloud files(?:\/|$)/i.test(path)&&
      (/\.json$/i.test(path)||/^\/records\/[\w-]+\.webm$/i.test(path));
  }
  function versionedKey(path,version) {
    if(!payloadPath(path)||!generation(version)) throw mismatch();
    return 'v'+version+':'+path;
  }
  async function address(epoch,type,key) {
    if(!generation(epoch)||!kinds.has(type)||typeof key!=='string'||!key||/[\\\u0000-\u001f]/.test(key)) throw mismatch();
    if((type==='payload'||type==='archive') && !payloadPath(key)) throw mismatch();
    if(type==='versioned-payload') {
      var match=/^v([a-f0-9]{32}):(.*)$/.exec(key);
      if(!match||!payloadPath(match[2])) throw mismatch();
    }
    return '/ultima-g2-'+epoch+'-'+await digest(encoder.encode(JSON.stringify([type,key.toLowerCase()])))+'.u2data';
  }
  function metadata(epoch,type,path,bytes,hash) {return {v:2,epoch:epoch,type:type,path:path,bytes:bytes.length,sha256:hash};}
  async function pack(epoch,type,path,input) {
    if(!(input instanceof Uint8Array)) throw mismatch();
    var bytes=new Uint8Array(input), target=await address(epoch,type,path);
    var header=encoder.encode(JSON.stringify(metadata(epoch,type,path,bytes,await digest(bytes))));
    if(header.length>headerLimit) throw mismatch();
    var packed=new Uint8Array(8+header.length+bytes.length);
    packed.set(magic);new DataView(packed.buffer).setUint32(4,header.length);
    packed.set(header,8);packed.set(bytes,8+header.length);
    return {path:target,bytes:packed};
  }
  async function unpack(epoch,path,input) {
    if(!(input instanceof Uint8Array)) throw mismatch();
    var bytes=new Uint8Array(input);
    if(bytes.length<8||!same(bytes.subarray(0,4),magic)) throw mismatch();
    var count=new DataView(bytes.buffer).getUint32(4), end=8+count;
    if(!count||count>headerLimit||end>bytes.length) throw mismatch();
    var header=bytes.subarray(8,end), payload=bytes.subarray(end), listed;
    try {listed=JSON.parse(decoder.decode(header));} catch(e) { throw mismatch(); }
    if(!listed||listed.epoch!==epoch||typeof listed.type!=='string'||typeof listed.path!=='string') throw mismatch();
    var actual=await digest(payload), encoded=encoder.encode(JSON.stringify(metadata(epoch,listed.type,listed.path,payload,actual)));
    if(!same(encoded,header)||await address(epoch,listed.type,listed.path)!==path) throw mismatch();
    return {type:listed.type,path:listed.path,bytes:payload,digest:actual};
  }
  async function workspaceNames(scope) {
    if(!scope||!generation(scope.epoch)||typeof scope.account!=='string'||!scope.account||typeof scope.root!=='string'||!scope.root||
       typeof scope.pointerRevision!=='string'||!scope.pointerRevision) throw mismatch();
    // Pointer revision is required evidence, but unrelated pointer metadata cannot create a different database.
    var tag=await digest(encoder.encode(JSON.stringify([scope.epoch,scope.account,scope.root]))), base='ultima-g2-'+tag;
    if(scope.slot!=null&&!generation(scope.slot))throw mismatch();
    var store=scope.slot?base+'-return-'+scope.slot:base;
    return Object.freeze({store:store,archive:base+'-archive',workspace:store+'.workspace',device:store+'.device-card',pause:store+'.device-paused'});
  }
  U.generationCodec = Object.freeze({address:address,pack:pack,unpack:unpack,workspaceNames:workspaceNames,versionedKey:versionedKey});
})();
