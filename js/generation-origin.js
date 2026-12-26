/* A birth anchor is selected with the exact first payload. Imports and restores cannot issue it. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function digest(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function str(x) {return typeof x==='string'&&x.length>0&&x.length<=256;}
  function stop() {throw Error('The exact new-generation note origin could not be verified.');}
  function scope(r) {return [r.account,r.root,r.epoch];}
  function valid(p) {return typeof p==='string'&&/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(p);}
  async function stage(r,edit,version,saved,hash,guard,api) {
    if(!id(r.device)||!id(edit.birth)||!id(version)||!valid(edit.path)||edit.prior!==null||!str(saved?.id)||!str(saved?.rev)||!digest(hash)||
      saved.root!==r.root||saved.path!==await U.generationCodec.address(r.epoch,'versioned-payload',U.generationCodec.versionedKey(edit.path,version)))stop();
    var key='birth-'+edit.birth, value={v:2,scope:scope(r),kind:'generation-birth',token:edit.birth,device:r.device,node:edit.path,
      first:[version,saved.path,saved.id,saved.rev,hash]};
    var bytes=enc.encode(JSON.stringify(value)), proof=await api.putGenerationStage(r.root,r.epoch,'proof',key,bytes,guard);
    if(!str(proof?.id)||!str(proof?.rev)||proof.root!==r.root||proof.path!==await U.generationCodec.address(r.epoch,'proof',key))stop();
    var decoded=await U.generationCodec.unpack(r.epoch,proof.path,proof.bytes);
    if(decoded.type!=='proof'||decoded.path!==key||dec.decode(decoded.bytes)!==JSON.stringify(value))stop();
    return [edit.birth,proof.id,proof.rev,decoded.digest];
  }
  async function verify(r,row,api) {
    if(!valid(row.path)||!U.generationDirectory.birthRef(row.birth)||!id(row.version))stop();
    var [token,proofId,proofRev,hash]=row.birth, key='birth-'+token, address=await U.generationCodec.address(r.epoch,'proof',key);
    var proof=await api.readGenerationObject(r.root,address,8192,true);
    if(proof?.id!==proofId||proof.rev!==proofRev||proof.root!==r.root||proof.path!==address)stop();
    var decProof=await U.generationCodec.unpack(r.epoch,address,proof.bytes), text=dec.decode(decProof.bytes), entry=JSON.parse(text);
    if(decProof.type!=='proof'||decProof.path!==key||decProof.digest!==hash||JSON.stringify(entry)!==text||entry?.v!==2||entry.kind!=='generation-birth'||
      JSON.stringify(entry.scope)!==JSON.stringify(scope(r))||entry.token!==token||!id(entry.device)||entry.node!==row.path||!Array.isArray(entry.first)||entry.first.length!==5)stop();
    var [version,first,firstId,firstRev,firstHash]=entry.first;
    if(!id(version)||!str(firstId)||!str(firstRev)||!digest(firstHash)||first!==await U.generationCodec.address(r.epoch,'versioned-payload',U.generationCodec.versionedKey(row.path,version))||
       version===row.version&&(row.target!==first||row.rev!==firstRev||row.digest!==firstHash))stop();
    var saved=await api.readGenerationObject(r.root,first,268435456,true);
    if(saved?.id!==firstId||saved.rev!==firstRev||saved.root!==r.root||saved.path!==first)stop();
    var payload=await U.generationCodec.unpack(r.epoch,first,saved.bytes);
    if(payload.type!=='versioned-payload'||payload.path!==U.generationCodec.versionedKey(row.path,version)||payload.digest!==firstHash)stop();
    return Object.freeze(entry);
  }
  function owns(path,role,node) {
    if(!valid(node)||typeof path!=='string')return false;
    var nid=node.slice(7,-5);
    if(role==='recording')return path==='/records/'+nid+'.webm';
    if(role==='tagdata')return path==='/tagdata/'+nid+'.json';
    return ['inline-media','field-media'].includes(role)&&/^\/media\/[A-Za-z0-9_-]{12}\.json$/.test(path);
  }
  async function componentFirst(r,ref,api,latest) {
    if(!Array.isArray(ref)||ref.length!==5)stop();
    var [version,path,savedId,rev,hash]=ref;
    if(!id(version)||!str(savedId)||!str(rev)||!digest(hash))stop();
    var logical=U.generationCodec.versionedKey(latest.path,version);
    if(path!==await U.generationCodec.address(r.epoch,'versioned-payload',logical)||
       version===latest.version&&(latest.target!==path||latest.rev!==rev||latest.digest!==hash))stop();
    var saved=await api.readGenerationObject(r.root,path,268435456,true);
    if(saved?.id!==savedId||saved.rev!==rev||saved.root!==r.root||saved.path!==path)stop();
    var payload=await U.generationCodec.unpack(r.epoch,path,saved.bytes);
    if(payload.type!=='versioned-payload'||payload.path!==logical||payload.digest!==hash)stop();
    return payload;
  }
  async function readRelation(r,ref,api) {
    if(!Array.isArray(ref)||ref.length!==6)stop();
    var [path,version,target,remoteId,rev,hash]=ref;
    if(!str(remoteId)||!str(rev)||!digest(hash)||version!==null&&!id(version))stop();
    var logical=version?U.generationCodec.versionedKey(path,version):path, type=version?'versioned-payload':'payload';
    if(target!==await U.generationCodec.address(r.epoch,type,logical))stop();
    var row=await api.readGenerationObject(r.root,target,268435456,true);
    if(row?.id!==remoteId||row.rev!==rev||row.root!==r.root||row.path!==target)stop();
    var object=await U.generationCodec.unpack(r.epoch,target,row.bytes), data=JSON.parse(dec.decode(object.bytes));
    if(object.type!==type||object.path!==logical||object.digest!==hash||!data||Array.isArray(data)||typeof data!=='object')stop();
    return data;
  }
  async function relationRef(r,row,api) {
    var item=await api.readGenerationObject(r.root,row.target,268435456,true);
    if(!str(item?.id))stop();
    return [row.path,row.version||null,row.target,item.id,row.rev,row.digest];
  }
  async function ownership(r,role,path,owner,refs,bytes,api) {
    var field=role==='field-media';
    if(!Array.isArray(refs)||refs.length!==(field?3:1)||refs[0]?.[0]!==owner)stop();
    var note=await readRelation(r,refs[0],api), nid=owner.slice(7,-5);
    if(note.id!==nid||note.deleted||note.v!==1)stop();
    if(role==='recording') {if(!note.a||!(note.a.dur>0)||!bytes.length)stop();return;}
    var component=JSON.parse(dec.decode(bytes)), componentId=path.split('/').at(-1).slice(0,-5);
    if(!component||component.id!==componentId||component.v!==1)stop();
    if(role==='tagdata') {
      if(!Array.isArray(component.tags)||!component.values||typeof component.values!=='object'||Array.isArray(component.values))stop();return;
    }
    if(typeof component.data!=='string')stop();
    if(role==='inline-media') {if(note.img!==componentId)stop();return;}
    if(refs[1]?.[0]!=='/tagdata/'+nid+'.json'||!/^\/tags\/[A-Za-z0-9_-]{12}\.json$/.test(refs[2]?.[0]||''))stop();
    var tags=await readRelation(r,refs[1],api), def=await readRelation(r,refs[2],api), tag=refs[2][0].slice(6,-5);
    if(tags.id!==nid||tags.v!==1||!Array.isArray(tags.tags)||!tags.tags.includes(tag)||def.id!==tag||def.v!==1||def.deleted||!Array.isArray(def.fields))stop();
    var fields=def.fields.filter(function (f) {return f?.type==='file'&&tags.values?.[tag]?.[f.id]===componentId;});
    if(fields.length!==1||!/^[A-Za-z0-9_-]{12}$/.test(fields[0].id))stop();
  }
  /* Only a new typed component with an already-verified node birth can receive this claim.
     A relationship discovered in a later catalog never grants a birth. */
  async function stageComponent(r,edit,version,saved,hash,owner,guard,api) {
    if(!id(r.device)||!id(edit?.birth)||!id(version)||edit.prior!==null||!(edit.raw instanceof Uint8Array)||!owns(edit.path,edit.role,owner?.path)||
       typeof guard!=='function'||await guard()!==true)stop();
    var root=await verify(r,owner,api), first=[version,saved?.path,saved?.id,saved?.rev,hash];
    var latest={path:edit.path,version:version,target:saved?.path,rev:saved?.rev,digest:hash};
    if(saved?.root!==r.root)stop();
    var payload=await componentFirst(r,first,api,latest);
    if(payload.bytes.length!==edit.raw.length||!payload.bytes.every(function (n,i) {return n===edit.raw[i];}))stop();
    var ref=[owner.path,root.token,owner.birth[1],owner.birth[2],owner.birth[3]], key='birth-'+edit.birth;
    var relations=[await relationRef(r,owner,api)];
    for(var row of edit.relationship||[])relations.push(await relationRef(r,row,api));
    await ownership(r,edit.role,edit.path,owner.path,relations,payload.bytes,api);
    var value={v:3,scope:scope(r),kind:'generation-component-birth',token:edit.birth,device:r.device,path:edit.path,role:edit.role,owner:ref,first:first,relations:relations};
    var bytes=enc.encode(JSON.stringify(value));
    if(await guard()!==true)stop();
    var proof=await api.putGenerationStage(r.root,r.epoch,'proof',key,bytes,guard);
    if(!str(proof?.id)||!str(proof?.rev)||proof.root!==r.root||proof.path!==await U.generationCodec.address(r.epoch,'proof',key))stop();
    var refOut=[edit.birth,proof.id,proof.rev,await hashProof(r,proof,key,value)];
    await verifyComponent(r,Object.assign({birth:refOut},latest),owner,api);
    if(await guard()!==true)stop();return Object.freeze(refOut);
  }
  async function hashProof(r,proof,key,expected) {
    var obj=await U.generationCodec.unpack(r.epoch,proof.path,proof.bytes);
    if(obj.type!=='proof'||obj.path!==key||dec.decode(obj.bytes)!==JSON.stringify(expected))stop();
    return obj.digest;
  }
  async function verifyComponent(r,row,owner,api) {
    if(!id(row?.version)||!U.generationDirectory.birthRef(row.birth))stop();
    var [token,proofId,proofRev,hash]=row.birth, key='birth-'+token, address=await U.generationCodec.address(r.epoch,'proof',key);
    var proof=await api.readGenerationObject(r.root,address,8192,true);
    if(proof?.id!==proofId||proof.rev!==proofRev||proof.root!==r.root||proof.path!==address)stop();
    var doc=await U.generationCodec.unpack(r.epoch,address,proof.bytes), text=dec.decode(doc.bytes), entry=JSON.parse(text);
    if(doc.type!=='proof'||doc.path!==key||doc.digest!==hash||entry?.v!==3||entry.kind!=='generation-component-birth'||entry.token!==token||
       !id(entry.device)||entry.path!==row.path||!owns(row.path,entry.role,entry.owner?.[0]))stop();
    if(typeof owner==='function')owner=owner(entry.owner[0]);
    if(owner?.path!==entry.owner[0])stop();
    var root=await verify(r,owner,api), ref=[owner.path,root.token,owner.birth[1],owner.birth[2],owner.birth[3]];
    var expected={v:3,scope:scope(r),kind:entry.kind,token:token,device:entry.device,path:row.path,role:entry.role,owner:ref,first:entry.first,relations:entry.relations};
    if(text!==JSON.stringify(expected))stop();
    var payload=await componentFirst(r,entry.first,api,row);
    await ownership(r,entry.role,row.path,owner.path,entry.relations,payload.bytes,api);return Object.freeze(expected);
  }
  async function historyKey(version,path) {
    var hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(path))),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
    return 'history-'+version+'-'+hash;
  }
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function holderRef(f) {return Array.isArray(f)&&f.length===5&&(f[0]===null||id(f[0]))&&str(f[1])&&str(f[2])&&str(f[3])&&digest(f[4]);}
  async function holderPath(r,path,version) {
    return U.generationCodec.address(r.epoch,version?'versioned-payload':'payload',version?U.generationCodec.versionedKey(path,version):path);
  }
  function wireRefs(row,ref) {return (row.version||null)===ref[0]&&ref[1]===row.target&&ref[3]===row.rev&&ref[4]===row.digest;}
  async function baseHolder(r,row,api) {
    var address=await holderPath(r,row.path,null), item=await api.readGenerationObject(r.root,address,268435456,true);
    if(row.version||row.target!==address||item?.path!==address||item.root!==r.root||item.rev!==row.rev||!str(item.id))stop();
    var object=await U.generationCodec.unpack(r.epoch,address,item.bytes);
    if(object.type!=='payload'||object.path!==row.path||object.digest!==row.digest||object.bytes.length!==row.size)stop();
    return [null,address,item.id,item.rev,row.digest];
  }
  async function verifyHistory(r,row,first,api) {
    var born=row.birth||null;
    if(born&&(!id(row.version)||!U.generationDirectory.birthRef(born)||!holderRef(first)||!id(first[0])||first[1]!==await holderPath(r,row.path,first[0])))stop();
    if(!row.history) {
      if(!born&&!row.version)return [await baseHolder(r,row,api)];
      if(!born||!wireRefs(row,first))stop();return [first];
    }
    var ref=row.history, seen=new Set(born?[first[0]]:[]), chain=[];
    while(ref!==null) {
      if(chain.length>=127||!U.generationDirectory.birthRef(ref)||seen.has(ref[0]))stop();
      seen.add(ref[0]);
      var key=await historyKey(ref[0],row.path), address=await U.generationCodec.address(r.epoch,'proof',key), proof=await api.readGenerationObject(r.root,address,8192,true);
      if(proof?.path!==address||proof.id!==ref[1]||proof.rev!==ref[2]||proof.root!==r.root)stop();
      var object=await U.generationCodec.unpack(r.epoch,address,proof.bytes), text=dec.decode(object.bytes), doc=JSON.parse(text);
      if(doc?.v!==1||doc.kind!=='generation-version-lineage'||!same(doc.scope,scope(r))||doc.path!==row.path||!same(doc.birth,born)||
         object.type!=='proof'||object.path!==key||object.digest!==ref[3]||JSON.stringify(doc)!==text||
         !holderRef(doc.version)||doc.version[0]!==ref[0]||(!chain.length&&!wireRefs(row,doc.version))||
         doc.version[1]!==await holderPath(r,row.path,ref[0]))stop();
      chain.push(doc.version);ref=doc.previous;
      if(!born&&ref===null&&doc.base!==null) {
        if(!holderRef(doc.base)||doc.base[0]!==null||doc.base[1]!==await holderPath(r,row.path,null))stop();
        chain.push(doc.base);
      } else if(doc.base!==undefined&&!(doc.base===null&&!born&&ref===null))stop();
    }
    return born?chain.concat([first]):chain;
  }
  async function stageHistory(r,prior,latest,saved,first,guard,api) {
    var birth=latest.birth||null;
    if(prior&&(prior.path!==latest.path||latest.version===prior.version||!same(prior.birth||null,birth))||!id(latest.version)||!str(saved?.id)||saved.root!==r.root||
       saved.path!==latest.target||saved.rev!==latest.rev||typeof guard!=='function'||await guard()!==true)stop();
    var previous=prior?.history||null, base;
    if(previous&&(!U.generationDirectory.birthRef(previous)||previous[0]!==prior.version))stop();
    if(!previous) {
      if(birth) {if(!first||!wireRefs(prior,first))return null;}
      else if(prior?.version)return null; // Never invent a chain over a preexisting gap.
      else base=prior?await baseHolder(r,prior,api):null;
    }
    var key=await historyKey(latest.version,latest.path), value={v:1,scope:scope(r),kind:'generation-version-lineage',path:latest.path,birth:birth,
      version:[latest.version,latest.target,saved.id,latest.rev,latest.digest],previous:previous,...(base===undefined?{}:{base:base})};
    if(await guard()!==true)stop();
    var row=await api.putGenerationStage(r.root,r.epoch,'proof',key,enc.encode(JSON.stringify(value)),guard);
    if(!str(row?.id)||!str(row?.rev)||row.root!==r.root||row.path!==await U.generationCodec.address(r.epoch,'proof',key))stop();
    return [latest.version,row.id,row.rev,await hashProof(r,row,key,value)];
  }
  U.generationOrigin=Object.freeze({stage:stage,verify:verify,owns:owns,stageComponent:stageComponent,verifyComponent:verifyComponent,stageHistory:stageHistory,verifyHistory:verifyHistory});
})();
