/* Point-in-time seed orchestration. Never installs authority or changes original OneDrive files. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  var encoder=new TextEncoder();
  function fail(s) {return Error(s);}
  async function sha(value) {
    var data=new Uint8Array(await crypto.subtle.digest('SHA-256',value));
    return Array.from(data,function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function strictId(account) {return typeof account==='string'&&!!account;}
  function verified(provider, store) {
    var id=store?.auth?.identity()?.id;
    return !U.session.changing && store?.id===provider && store.auth.signedIn() && !store.auth.identityUnverified?.() && strictId(id) && id || '';
  }
  async function bound() {
    var od=U.session.get('od'), dbx=U.session.get('dbx'), account=verified('od',od), backup=verified('dbx',dbx);
    if(!account || dbx?.auth.signedIn() && !backup) throw fail('Verify the original cloud accounts before reviewing the seed.');
    var root=await od.api.reviewRoot();
    function stable() {
      if(!root || U.session.get('od')!==od || verified('od',od)!==account || U.session.get('dbx')!==dbx || verified('dbx',dbx)!==backup)
        throw fail('The cloud accounts changed. The seed was not activated.');
    }
    stable();
    return {od:od,dbx:dbx,scope:Object.freeze({account:account,root:root,backup:backup||null}),stable:stable};
  }
  async function read(context,entry) {
    context.stable();
    var scope=context.scope, row=await context.od.api.legacySeedRead(scope.account,scope.root,entry);
    if(!row || row.root!==scope.root || row.id!==entry.id || row.path!==entry.path || row.name!==entry.name || row.rev!==entry.rev ||
       !(row.bytes instanceof Uint8Array) || row.bytes.length!==entry.size) throw fail('The legacy OneDrive bytes changed. The original was kept.');
    context.stable();return row.bytes;
  }
  function rowsKey(rows) {return JSON.stringify(rows);}
  async function reviewUsing(context,epoch) {
    var scope=context.scope, first=await context.od.api.legacySeedInventory(scope.account,scope.root), proved=[];
    context.stable();
    if(first?.root!==scope.root || !Array.isArray(first.files) || !first.files.length) throw fail('Could not verify a complete, non-empty OneDrive source.');
    for(var entry of first.files) {
      // Validate that every source can be represented. A file is never omitted silently.
      var target=await U.generationCodec.address(epoch,'payload',entry.path);
      var archive=await U.generationCodec.address(epoch,'archive',entry.path);
      var digest=await sha(await read(context,entry));
      proved.push(Object.freeze({entry:Object.freeze(Object.assign({},entry)),target:target,archive:archive,digest:digest}));
    }
    var after=await context.od.api.legacySeedInventory(scope.account,scope.root);
    context.stable();
    if(after?.root!==scope.root || rowsKey(first.files)!==rowsKey(after.files)) throw fail('The OneDrive source changed during review. Check again.');
    var value={mode:'point-in-time',epoch:epoch,scope:scope,rows:Object.freeze(proved)};
    return Object.freeze(Object.assign({},value,{commit:await sha(encoder.encode(JSON.stringify(value)))}));
  }
  async function review() {
    var context=await bound(), epoch=crypto.randomUUID().replace(/-/g,'');
    return reviewUsing(context,epoch);
  }
  async function stage(reviewed,check) {
    var context=await bound(), scope=context.scope;
    if(!reviewed || reviewed.mode!=='point-in-time' || typeof check!=='function' || JSON.stringify(reviewed.scope)!==JSON.stringify(scope) ||
       !U.generationDirectory || !/^[a-f0-9]{32}$/.test(reviewed.epoch) || !Array.isArray(reviewed.rows) || !reviewed.rows.length) throw fail('The OneDrive seed review was not verified.');
    var value={mode:reviewed.mode,epoch:reviewed.epoch,scope:reviewed.scope,rows:reviewed.rows};
    var commit=await sha(encoder.encode(JSON.stringify(value)));
    if(commit!==reviewed.commit) throw fail('The OneDrive seed review changed.');
    async function guard(next) {
      context.stable();
      if(await check(Object.assign({review:commit,scope:scope,epoch:reviewed.epoch},next))!==true) throw fail('The reviewed seed has not been approved for staging.');
      context.stable();return true;
    }
    await guard({stage:'reviewed'});
    var result=[];
    for(var row of reviewed.rows) {
      var entry=row.entry, path=entry.path, bytes=await read(context,entry);
      if(await sha(bytes)!==row.digest || await U.generationCodec.address(reviewed.epoch,'payload',path)!==row.target ||
         await U.generationCodec.address(reviewed.epoch,'archive',path)!==row.archive) throw fail('OneDrive bytes or staging path changed after review.');
      var archived=await context.od.api.putGenerationStage(scope.root,reviewed.epoch,'archive',path,bytes,guard);
      var live=await context.od.api.putGenerationStage(scope.root,reviewed.epoch,'payload',path,bytes,guard);
      var copy=scope.backup && await context.dbx.api.putGenerationBackup(scope.backup,reviewed.epoch,'payload',path,bytes,guard);
      if(archived?.path!==row.archive || !archived.rev || live?.path!==row.target || !live.rev ||
         scope.backup && (copy?.path!==row.target || !copy.rev)) throw fail('The exact staged copies could not be verified.');
      result.push(Object.freeze({path:path,target:row.target,archive:row.archive,type:'payload',digest:row.digest,bytes:bytes.length,archiveRev:archived.rev,liveRev:live.rev,backupRev:copy?.rev||null}));
    }
    async function directory(mode) {
      var backup=mode==='backup', archive=mode==='archive';
      var entries=result.map(function (r) {return [r.path,archive?r.archive:r.target,backup?r.backupRev:archive?r.archiveRev:r.liveRev,r.bytes,r.digest];});
      var plan=await U.generationDirectory.create(reviewed.epoch,mode,entries);
      for(var piece of plan.writes) {
        var checked=backup?await context.dbx.api.putGenerationBackup(scope.backup,reviewed.epoch,'index',piece.key,piece.bytes,guard):
          await context.od.api.putGenerationStage(scope.root,reviewed.epoch,'index',piece.key,piece.bytes,guard);
        if(checked?.path!==piece.path || !checked.rev) throw fail('The staged generation directory could not be verified.');
      }
      return plan.digest;
    }
    var baselineDigest=await directory('archive'), liveDigest=await directory('live');
    var backupDigest=scope.backup?await directory('backup'):await sha(encoder.encode('no-dropbox-backup'));
    await guard({stage:'staged'});
    return Object.freeze({mode:'point-in-time',scope:scope,epoch:reviewed.epoch,sourceCommit:commit,copies:Object.freeze(result),
      baselineDigest:baselineDigest,liveDigest:liveDigest,backupDigest:backupDigest,includesAllConcurrentChanges:false,authorityChanged:false});
  }
  async function prepareActivation(reviewed,staged,check) {
    var context=await bound(), scope=context.scope;
    if(!reviewed || !staged || typeof check!=='function' || !U.generationAuthority || !U.generationLegacyReview ||
      staged.mode!=='point-in-time' || staged.includesAllConcurrentChanges!==false || staged.authorityChanged!==false ||
      staged.sourceCommit!==reviewed.commit || staged.epoch!==reviewed.epoch || rowsKey(staged.scope)!==rowsKey(scope) ||
      rowsKey(reviewed.scope)!==rowsKey(scope) || !Array.isArray(staged.copies) || staged.copies.length!==reviewed.rows?.length) throw fail('The exact staged seed could not be verified.');
    var reviewValue={mode:reviewed.mode,epoch:reviewed.epoch,scope:reviewed.scope,rows:reviewed.rows};
    if(await sha(encoder.encode(JSON.stringify(reviewValue)))!==reviewed.commit) throw fail('The staged review lost its exact manifest.');
    async function guard(action) {
      context.stable();if(await check({phase:action,scope:scope,epoch:staged.epoch,review:reviewed.commit})!==true) throw fail('The reviewed generation changed.');
      context.stable();
    }
    await guard('verify');
    var current=await U.generationAuthority.inspect();
    if(current.state!=='not-established'||current.account!==scope.account||current.root!==scope.root) throw fail('OneDrive already has another authority state.');
    async function readIndexed(mode,digest,backup) {
      return U.generationDirectory.inspect(staged.epoch,mode,digest,async function (p) {
        return backup?context.dbx.api.readGenerationBackup(scope.backup,p,65536):context.od.api.readGenerationObject(scope.root,p);
      });
    }
    var baseline=await readIndexed('archive',staged.baselineDigest), live=await readIndexed('live',staged.liveDigest);
    var backup=scope.backup?await readIndexed('backup',staged.backupDigest,true):[];
    var directories={archive:new Map(baseline.map(function (r) {return [r.path,r];})),payload:new Map(live.map(function (r) {return [r.path,r];})),
      backup:new Map(backup.map(function (r) {return [r.path,r];}))};
    if(baseline.length!==reviewed.rows.length||live.length!==reviewed.rows.length||scope.backup&&backup.length!==reviewed.rows.length)
      throw fail('The staged directories do not cover all reviewed OneDrive files.');
    async function exactPayload(type,row,reported,prior,backupMode) {
      var path=row.entry.path, target=type==='archive'?row.archive:row.target, max=row.entry.size+4104;
      if(!reported||reported.path!==path||reported.target!==target||reported.digest!==row.digest||reported.size!==row.entry.size||reported.rev!==prior||max>268435456)
        throw fail('The staged directory does not match the exact seed.');
      var stored=backupMode?await context.dbx.api.readGenerationBackup(scope.backup,target,max):await context.od.api.readGenerationObject(scope.root,target,max);
      if(!stored||stored.rev!==prior||stored.path!==target||stored.root!==(backupMode?scope.backup:scope.root)) throw fail('A staged generation object changed.');
      var decoded=await U.generationCodec.unpack(staged.epoch,target,stored.bytes);
      if(decoded.type!==type||decoded.path!==path||decoded.digest!==row.digest||decoded.bytes.length!==row.entry.size) throw fail('Staged generation bytes differ.');
    }
    for(var i=0;i<reviewed.rows.length;i++) {
      var r=reviewed.rows[i], copy=staged.copies[i], p=r.entry.path;
      if(copy?.path!==p||copy.digest!==r.digest) throw fail('The staged source review changed.');
      await exactPayload('archive',r,directories.archive.get(p),copy.archiveRev,false);
      await exactPayload('payload',r,directories.payload.get(p),copy.liveRev,false);
      if(scope.backup) await exactPayload('payload',r,directories.backup.get(p),copy.backupRev,true);
      await guard('readback');
    }
    var retained=await context.od.api.legacySeedInventory(scope.account,scope.root);
    if(retained?.root!==scope.root||!Array.isArray(retained.files)) throw fail('The original OneDrive workspace could not be reached.');
    await guard('legacy-read-only');
    if((await U.generationAuthority.inspect()).state!=='not-established') throw fail('The OneDrive authority changed.');
    await guard('no-activation');
    return Object.freeze({v:2,account:scope.account,root:scope.root,epoch:staged.epoch,commit:reviewed.commit,
      cutover:Object.freeze({mode:'point-in-time',baselineDigest:staged.baselineDigest,liveDigest:staged.liveDigest,backupDigest:staged.backupDigest,
        backupAccounts:Object.freeze(scope.backup?[scope.backup]:[]),includesAllConcurrentChanges:false})});
  }
  async function stageCoordinator(reviewed,staged,check) {
    var proposal=await prepareActivation(reviewed,staged,check), context=await bound(), scope=context.scope;
    var epoch=proposal.epoch, liveDigest=proposal.cutover.liveDigest;
    if(proposal.account!==scope.account||proposal.root!==scope.root) throw fail('The reviewed coordinator scope changed.');
    async function exact(stage) {
      context.stable();
      var authority=await U.generationAuthority.inspect();
      if(authority.state!=='not-established'||authority.account!==scope.account||authority.root!==scope.root||
        await check({phase:'prepare-coordinator:'+stage,scope:scope,epoch:epoch,review:proposal.commit})!==true) throw fail('The reviewed coordinator staging changed.');
      context.stable();return true;
    }
    var stagedFrontier=await U.generationFrontier.stage({account:scope.account,root:scope.root,epoch:epoch},epoch,null,null,{
      source:function (p) {return context.od.api.readGenerationObject(scope.root,p,65536,true);},
      put:function (key,bytes,guard) {return context.od.api.putGenerationStage(scope.root,epoch,'proof',key,bytes,guard);}
    },function () {return exact('frontier');}), frontier=stagedFrontier.anchor;
    var row=await context.od.api.stageGenerationCoordinator(scope.account,scope.root,epoch,liveDigest,frontier,exact);
    var opened=await U.generationCodec.unpack(epoch,row.path,row.bytes);
    var expected={v:1,scope:[scope.account,scope.root,epoch],seq:0,active:[],tickets:[],retirement:null,liveDigest:liveDigest,frontier:frontier};
    if(row.root!==scope.root||!row.id||!row.rev||opened.type!=='control'||opened.path!=='writer-coordinator'||
      new TextDecoder('utf-8',{fatal:true}).decode(opened.bytes)!==JSON.stringify(expected)) throw fail('The prepared coordinator does not match the reviewed directory.');
    await exact('complete');
    return Object.freeze({proposal:Object.freeze(Object.assign({},proposal,{coordinator:row.id})),coordinator:Object.freeze({id:row.id,rev:row.rev,digest:opened.digest}),frontier:frontier,authorityChanged:false});
  }
  U.generationSeed=Object.freeze({review:review,stage:stage,prepareActivation:prepareActivation,stageCoordinator:stageCoordinator});
})();
