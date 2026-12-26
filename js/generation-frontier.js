/* Permanent no-recreation facts. Exact rows stay in shared shards, not per-marker files. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function h(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  function id(s) {return typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);}
  function fail() {throw Error('The permanent generation deletion record could not be verified.');}
  function p(s) {return typeof s==='string'&&/^\/(?!cloud files(?:\/|$))/i.test(s)&&!/\/\.\.?(?:\/|$)|\/\/|[\u0000-\u001f]/.test(s)&&(/\.json$/i.test(s)||/^\/records\/[\w-]+\.webm$/i.test(s));}
  async function hash(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  async function position(path) {if(!p(path))fail();var key=await hash(enc.encode(path.toLowerCase()));return {key:key,part:key.slice(0,2)};}
  function raw(epoch,part,rows) {return enc.encode(JSON.stringify({v:2,epoch:epoch,part:part,rows:rows}));}
  function keyFor(part) {return 'frontier-'+part;}
  async function read(scope,part,source,check,ref) {
    if(await check()!==true)fail();
    // Only the verified immutable directory can attest that a shard is empty.
    if(ref===null)return [];
    var key=ref[0], target=await U.generationCodec.address(scope.epoch,'proof',key), row=await source(target);
    if(row?.root!==scope.root||row.path!==target||row.id!==ref[1]||row.rev!==ref[2])fail();
    var obj=await U.generationCodec.unpack(scope.epoch,target,row.bytes);
    if(obj.type!=='proof'||obj.path!==key||obj.bytes.length>60000||obj.digest!==ref[3])fail();
    var wire=dec.decode(obj.bytes), body=JSON.parse(wire), last='';
    if(!Array.isArray(body?.rows)||wire!==dec.decode(raw(scope.epoch,part,body.rows)))fail();
    for(var entry of body.rows) {
      if(!Array.isArray(entry)||entry.length!==4||!entry.every(h)||!entry[0].startsWith(part)||entry[0]<=last)fail();last=entry[0];
    }
    if(await check()!==true)fail();
    return body.rows;
  }
  function canonical(scope,proof) {
    if(proof.terminal!==undefined&&!h(proof.terminal))fail();
    return {epoch:scope.epoch,subject:proof.subject,origin:proof.origin,components:proof.components.map(function (x) {return x.toLowerCase();}).sort(),
      ...(proof.terminal===undefined?{}:{terminal:proof.terminal})};
  }
  async function plan(scope,frontier,source,check,refs) {
    if(frontier?.epoch!==scope?.epoch||!h(frontier.subject)||!h(frontier.origin)||!Array.isArray(frontier.components)||!frontier.components.length||
      !frontier.components.every(p)||new Set(frontier.components.map(function (x) {return x.toLowerCase();})).size!==frontier.components.length)fail();
    var proof=canonical(scope,frontier), overall=await hash(enc.encode(JSON.stringify(proof))), shards=new Map(), changes=[];
    for(var c of proof.components) {
      var at=await position(c), shard=shards.get(at.part);
      if(!shard) {shard=await read(scope,at.part,source,check,refs[parseInt(at.part,16)]);shards.set(at.part,shard);}
      var fact=[at.key,frontier.subject,frontier.origin,overall], previous=shard.find(function (r) {return r[0]===at.key;});
      if(previous && JSON.stringify(previous)!==JSON.stringify(fact))fail();
      if(!previous)shard.push(fact);
    }
    for(var part of Array.from(shards.keys()).sort()) {
      var next=raw(scope.epoch,part,shards.get(part).sort(function (a,b) {return a[0]<b[0]?-1:a[0]>b[0]?1:0;}));
      if(next.length>60000)fail();
      changes.push({part:part,bytes:next});
    }
    if(await check()!==true)fail();
    return Object.freeze({subject:frontier.subject,origin:frontier.origin,digest:overall,updates:Object.freeze(changes)});
  }
  function partAt(i) {return i.toString(16).padStart(2,'0');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function catalogKey(version) {return 'frontier-directory-'+version;}
  function validAnchor(a) {return id(a?.version)&&typeof a.id==='string'&&!!a.id&&typeof a.rev==='string'&&!!a.rev&&h(a.digest);}
  function catalogValue(scope,version,refs) {
    if(!scope?.account||!scope.root||!id(scope.epoch)||!id(version)||!Array.isArray(refs)||refs.length!==256)fail();
    var names=new Set();
    if(!refs.every(function (r,i) {
      if(r===null)return true;
      if(!Array.isArray(r)||r.length!==4||typeof r[0]!=='string'||!new RegExp('^'+keyFor(partAt(i))+'-[a-f0-9]{32}$').test(r[0])||
         typeof r[1]!=='string'||!r[1]||names.has(r[1])||typeof r[2]!=='string'||!r[2]||!h(r[3]))return false;
      names.add(r[1]);return true;
    }))fail();
    return {v:2,scope:[scope.account,scope.root,scope.epoch],version:version,refs:refs};
  }
  async function directory(scope,version,refs) {
    var bytes=enc.encode(JSON.stringify(catalogValue(scope,version,refs)));
    if(bytes.length>60000)fail();
    return Object.freeze({key:catalogKey(version),bytes:bytes,digest:await hash(bytes)});
  }
  async function open(scope,anchor,source,check) {
    if(!validAnchor(anchor)||typeof source!=='function'||typeof check!=='function'||await check()!==true)fail();
    var key=catalogKey(anchor.version), path=await U.generationCodec.address(scope.epoch,'proof',key), row=await source(path);
    if(row?.root!==scope.root||row.path!==path||row.id!==anchor.id||row.rev!==anchor.rev)fail();
    var item=await U.generationCodec.unpack(scope.epoch,path,row.bytes), raw=dec.decode(item.bytes), body=JSON.parse(raw);
    if(item.type!=='proof'||item.path!==key||item.bytes.length>60000||item.digest!==anchor.digest||
      raw!==JSON.stringify(catalogValue(scope,anchor.version,body?.refs))||await check()!==true)fail();
    return Object.freeze({
      refs:Object.freeze(body.refs.map(function (r) {return r&&Object.freeze(r);})),
      checkWrite:async function (path) {
        var at=await position(path), shard=await read(scope,at.part,source,check,body.refs[parseInt(at.part,16)]);
        if(shard.some(function (r) {return r[0]===at.key;}))
          throw Error('This exact OneDrive note or recording was permanently deleted. It cannot be recreated under its old ID.');
        return true;
      },
      resolve:async function (subject,origin,path) {
        var at=await position(path), shard=await read(scope,at.part,source,check,body.refs[parseInt(at.part,16)]);
        var entry=shard.find(function (r) {return r[0]===at.key&&r[1]===subject&&r[2]===origin;});
        if(!entry||await check()!==true)fail();return entry[3];
      },
      confirm:async function (proof) {
        if(!proof||!Array.isArray(proof.components)||!proof.components.length||!h(proof.subject)||!h(proof.origin)||!h(proof.digest)||
          !proof.components.every(p)||new Set(proof.components.map(function (v) {return v.toLowerCase();})).size!==proof.components.length)fail();
        var value=canonical(scope,proof);
        if(await hash(enc.encode(JSON.stringify(value)))!==proof.digest)fail();
        for(var path of value.components) {
          var at=await position(path), shard=await read(scope,at.part,source,check,body.refs[parseInt(at.part,16)]);
          if(!shard.some(function (r) {return same(r,[at.key,proof.subject,proof.origin,proof.digest]);}))fail();
        }
        return await check()===true;
      }
    });
  }
  async function stage(scope,version,prior,proof,transport,check) {
    if(!id(version)||typeof transport?.source!=='function'||typeof transport?.put!=='function'||typeof check!=='function'||await check()!==true)fail();
    async function exactPut(key,bytes) {
      if(await check()!==true)fail();
      var wire=await U.generationCodec.pack(scope.epoch,'proof',key,bytes), row=await transport.put(key,bytes,check);
      var digest=await hash(bytes), fresh=await transport.source(wire.path);
      if(row?.path!==wire.path||!row.id||!row.rev||fresh?.id!==row.id||fresh.rev!==row.rev||fresh.root!==scope.root||fresh.path!==wire.path)fail();
      var stored=await U.generationCodec.unpack(scope.epoch,wire.path,fresh.bytes);
      if(stored.type!=='proof'||stored.path!==key||stored.digest!==digest||await check()!==true)fail();
      return {id:row.id,rev:row.rev,digest:digest};
    }
    var refs=Array(256).fill(null), result=null;
    if(prior!==null||proof!==null) {
      if(!proof||!validAnchor(prior)||prior.version===version)fail();
      var previous=await open(scope,prior,transport.source,check);
      refs=previous.refs.slice();
      result=await plan(scope,proof,transport.source,check,refs);
      for(var update of result.updates) {
        var k=keyFor(update.part)+'-'+version, written=await exactPut(k,update.bytes);
        refs[parseInt(update.part,16)]=[k,written.id,written.rev,written.digest];
      }
    }
    var next=await directory(scope,version,refs), root=await exactPut(next.key,next.bytes), anchor=Object.freeze(Object.assign({version:version},root));
    var verified=await open(scope,anchor,transport.source,check);
    if(result&&await verified.confirm(Object.assign({},proof,{digest:result.digest}))!==true)fail();
    return Object.freeze({anchor:anchor,prior:prior,subject:result?.subject||null,digest:result?.digest||null});
  }
  U.generationFrontier=Object.freeze({open:open,stage:stage,validAnchor:validAnchor});
})();
