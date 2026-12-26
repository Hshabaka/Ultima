/* Stage copy-on-write changes. Only the exact coordinator transition selects a catalog. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  function hold() {throw Error('The exact OneDrive catalog change was not verified.');}
  function id(s) {return typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);}
  function h(s) {return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);}
  async function stage(scope,base,version,edits,check) {
    var od=U.session.get('od'), dbx=U.session.get('dbx'), backed=scope?.backup;
    if(!scope||!scope.account||!scope.root||!id(scope.epoch)||!id(version)||!h(base?.digest)||typeof check!=='function'||
      !Array.isArray(edits)||!edits.length||edits.length>128) hold();
    async function guard(action) {
      if(U.session.changing||U.session.get('od')!==od||od?.auth.identityUnverified?.()||od?.auth.identity()?.id!==scope.account||
         await od.api.reviewRoot()!==scope.root||await check(action)!==true||U.session.changing||U.session.get('od')!==od||od.auth.identity()?.id!==scope.account||
         backed&&(U.session.get('dbx')!==dbx||dbx?.auth.identityUnverified?.()||dbx?.auth.identity()?.id!==backed)) hold();
      return true;
    }
    var epoch=scope.epoch;
    var frontier=await U.generationFrontier.open(scope,base.frontier,function (path) {
      return od.api.readGenerationObject(scope.root,path,65536,true);
    },function () {return guard({stage:'frontier-directory'});});
    async function read(p) {
      await guard({stage:'read',path:p});var row=await od.api.readGenerationObject(scope.root,p);
      if(!row||row.root!==scope.root) hold();return row;
    }
    var current=await U.generationDirectory.inspect(epoch,'live',base.digest,read,base.version), rows=new Map();
    for(var r of current) rows.set(r.path.toLowerCase(),U.generationDirectory.tuple(r));
    var previousRows=new Map(rows), seen=new Set(), births=new Set();
    for(var edit of edits) {
      if(typeof edit?.path!=='string'||!(edit.raw instanceof Uint8Array)) hold();
      var lower=edit.path.toLowerCase(), old=rows.get(lower);
      if(seen.has(lower)||edit.prior!==(old?old[2]:null)||old&&old[0]!==edit.path||
         edit.birth&&(old||births.has(edit.birth)||!id(edit.birth)||!id(scope.device))) hold();
      seen.add(lower);if(edit.birth)births.add(edit.birth);
      await frontier.checkWrite(edit.path);
    }
    var components=[], histories=[];
    for(var change of edits) {
      var key=U.generationCodec.versionedKey(change.path,version);
      var packed=await U.generationCodec.pack(epoch,'versioned-payload',key,change.raw), entry=await U.generationCodec.unpack(epoch,packed.path,packed.bytes);
      var proposed=await od.api.putGenerationStage(scope.root,epoch,'versioned-payload',key,entry.bytes,guard);
      if(!proposed?.rev||proposed.path!==packed.path)hold();
      if(backed) {
        var backup=await dbx.api.putGenerationBackup(backed,epoch,'versioned-payload',key,entry.bytes,guard);
        if(backup?.path!==packed.path||!backup.rev)hold();
      }
      var prior=rows.get(change.path.toLowerCase()), birth=prior&&prior[6];
      if(change.component)components.push({edit:change,saved:proposed,digest:entry.digest});
      else if(change.birth)birth=await U.generationOrigin.stage(scope,change,version,proposed,entry.digest,guard,od.api);
      rows.set(change.path.toLowerCase(),[change.path,packed.path,proposed.rev,entry.bytes.length,entry.digest,version,...(birth?[birth]:[])]);
      if(prior?.[6]||!birth&&!change.component&&/^\/(?:nodes|tagdata)\/[A-Za-z0-9_-]{12}\.json$/.test(change.path))histories.push({path:change.path,saved:proposed});
    }
    function described(path,source) {
      var t=source.get(path.toLowerCase());if(t?.[0]!==path)hold();
      return {path:t[0],target:t[1],rev:t[2],size:t[3],digest:t[4],version:t[5],birth:t[6],history:t[7]};
    }
    function prospective(path) {return described(path,rows);}
    function baseRow(path) {return described(path,previousRows);}
    for(var component of components) {
      var edit=component.edit, claim=edit.component, owner=prospective(claim[1]);
      var birth=await U.generationOrigin.stageComponent(scope,Object.assign({},edit,{role:claim[0],relationship:claim.slice(2).map(prospective)}),
        version,component.saved,component.digest,owner,guard,od.api);
      rows.get(edit.path.toLowerCase()).push(birth);
    }
    for(var entry of histories) {
      var now=prospective(entry.path), prior=previousRows.has(entry.path.toLowerCase())?baseRow(entry.path):null;
      var born=prior?.birth&&!prior.history?(entry.path.startsWith('/nodes/')?await U.generationOrigin.verify(scope,prior,od.api):await U.generationOrigin.verifyComponent(scope,prior,baseRow,od.api)):null;
      var history=await U.generationOrigin.stageHistory(scope,prior,now,entry.saved,born?.first,guard,od.api);
      if(history) {var tuple=rows.get(entry.path.toLowerCase());if(!now.birth)tuple.push(null);tuple.push(history);}
    }
    var directory=await U.generationDirectory.create(epoch,'live',Array.from(rows.values()),version);
    for(var piece of directory.writes) {
      var saved=await od.api.putGenerationStage(scope.root,epoch,'index',piece.key,piece.bytes,guard);
      if(saved?.path!==piece.path||!saved.rev)hold();
    }
    var verified=await U.generationDirectory.inspect(epoch,'live',directory.digest,read,version);
    if(verified.length!==rows.size||!verified.every(function (row) {
      var expected=rows.get(row.path.toLowerCase());
      return expected&&JSON.stringify(expected)===JSON.stringify(U.generationDirectory.tuple(row));
    })) hold();
    await guard({stage:'staged',digest:directory.digest});
    return Object.freeze({prior:base.digest,directory:directory.digest,version:version,authorityChanged:false});
  }
  U.generationCatalogStage=Object.freeze({stage:stage});
})();
