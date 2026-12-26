/* Verified generation indexes avoid reopening note bodies just to list the workspace. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  var modes=new Set(['live','archive','backup']);
  function err() {return Error('The generation directory could not be verified.');}
  function validHash(d) {return typeof d==='string' && /^[a-f0-9]{64}$/.test(d);}
  function validPart(p) {return typeof p==='string' && /^[a-f0-9]{2}$/.test(p);}
  async function hash(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  function rootKey(mode,version) {
    if(!modes.has(mode)||version!==undefined&&(mode!=='live'||typeof version!=='string'||!/^[a-f0-9]{32}$/.test(version))) throw err();
    return 'directory-'+mode+(version===undefined?'':'-'+version);
  }
  function rowKey(mode,part,version) {if(!validPart(part)) throw err();return rootKey(mode,version)+'-'+part;}
  function type(mode) {return mode==='archive'?'archive':'payload';}
  function birthRef(ref) {return Array.isArray(ref)&&ref.length===4&&typeof ref[0]==='string'&&/^[a-f0-9]{32}$/.test(ref[0])&&
    ref.slice(1,3).every(function (x) {return typeof x==='string'&&x.length>0&&x.length<=256;})&&validHash(ref[3]);}
  function tuple(r) {return [r.path,r.target,r.rev,r.size,r.digest,...(r.version?[r.version]:[]),...(r.birth||r.history?[r.birth||null]:[]),...(r.history?[r.history]:[])];}
  async function checkRow(epoch,mode,row) {
    if(!Array.isArray(row)||row.length!==5&&(mode!=='live'||![6,7,8].includes(row.length))) throw err();
    var path=row[0], target=row[1], rev=row[2], size=row[3], digest=row[4];
    var revision=row[5], born=row[6];
    if(typeof path!=='string'||row.length>5&&!revision||row.length>=7&&(!(/^(?:\/(?:nodes|tagdata|media)\/[A-Za-z0-9_-]{12}\.json|\/records\/[A-Za-z0-9_-]{12}\.webm)$/).test(path)||!birthRef(born)&&!(row.length===8&&born===null)) || row.length===8&&(!birthRef(row[7])||row[7][0]!==revision) || target!==await U.generationCodec.address(epoch,revision?'versioned-payload':type(mode),revision?U.generationCodec.versionedKey(path,revision):path) || typeof rev!=='string'||!rev||rev.length>256||
      !Number.isSafeInteger(size)||size<0||!validHash(digest)) throw err();
    return (await hash(enc.encode(path.toLowerCase()))).slice(0,2);
  }
  async function create(epoch,mode,rows,version) {
    if(!U.generationCodec || !modes.has(mode) || !Array.isArray(rows) || !rows.length) throw err();
    var grouped=new Map(), used=new Set();
    for(var row of rows) {
      var id=await checkRow(epoch,mode,row), key=row[0].toLowerCase(), group=grouped.get(id)||[];
      if(used.has(key)) throw err();
      used.add(key);group.push(row.slice());grouped.set(id,group);
    }
    var writes=[], indexes=[];
    for(var part of Array.from(grouped.keys()).sort()) {
      var logical=rowKey(mode,part,version);
      var items=grouped.get(part).sort(function (a,b) {return a[0].toLowerCase().localeCompare(b[0].toLowerCase());});
      var bytes=enc.encode(JSON.stringify({v:2,epoch:epoch,mode:mode,id:part,items:items}));
      if(bytes.length>60000) throw err();
      var physical=await U.generationCodec.address(epoch,'index',logical);
      indexes.push([part,physical,await hash(bytes)]);writes.push({key:logical,path:physical,bytes:bytes});
    }
    var root=rootKey(mode,version), master=enc.encode(JSON.stringify({v:2,epoch:epoch,mode:mode,...(version===undefined?{}:{version:version}),count:rows.length,parts:indexes}));
    var masterPath=await U.generationCodec.address(epoch,'index',root), digest=await hash(master);
    writes.push({key:root,path:masterPath,bytes:master});
    return {writes:writes,masterPath:masterPath,digest:digest};
  }
  async function verified(epoch,key,digest,read) {
    var path=await U.generationCodec.address(epoch,'index',key), row=await read(path);
    if(!row||row.path!==path || !row.rev) throw err();
    var object=await U.generationCodec.unpack(epoch,path,row.bytes);
    if(object.type!=='index'||object.path!==key||object.digest!==digest) throw err();
    return JSON.parse(dec.decode(object.bytes));
  }
  async function inspect(epoch,mode,digest,read,version) {
    if(!validHash(digest)||typeof read!=='function'||!modes.has(mode)) throw err();
    var master=await verified(epoch,rootKey(mode,version),digest,read);
    if(!master||master.v!==2||master.mode!==mode||master.version!==version||master.epoch!==epoch||!Number.isSafeInteger(master.count)||master.count<=0||
      !Array.isArray(master.parts)||!master.parts.length||master.parts.length>256) throw err();
    var partIDs=new Set(), keys=new Set(), out=[];
    for(var row of master.parts) {
      if(!Array.isArray(row)||row.length!==3||!validPart(row[0])||partIDs.has(row[0])||!validHash(row[2])) throw err();
      var id=row[0], key=rowKey(mode,id,version);
      if(row[1]!==await U.generationCodec.address(epoch,'index',key)) throw err();
      partIDs.add(id);
      var directory=await verified(epoch,key,row[2],read);
      if(!directory||directory.v!==2||directory.epoch!==epoch||directory.mode!==mode||directory.id!==id||!Array.isArray(directory.items)) throw err();
      for(var entry of directory.items) {
        if(await checkRow(epoch,mode,entry)!==id||keys.has(entry[0].toLowerCase())) throw err();
        keys.add(entry[0].toLowerCase());
        out.push(Object.freeze({path:entry[0],target:entry[1],rev:entry[2],size:entry[3],digest:entry[4],...(entry[5]?{version:entry[5]}:{}),...(entry[6]?{birth:Object.freeze(entry[6])}:{}),...(entry[7]?{history:Object.freeze(entry[7])}:{})}));
      }
    }
    if(out.length!==master.count) throw err();
    return Object.freeze(out);
  }
  U.generationDirectory=Object.freeze({create:create,inspect:inspect,tuple:tuple,birthRef:birthRef});
})();
