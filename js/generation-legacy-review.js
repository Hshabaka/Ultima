/* Read-only access to the reviewed baseline and the old OneDrive app workspace. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  function hold() {throw Error('The original OneDrive copies could not be verified.');}
  async function sha(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function exact(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function binding() {
    if(!U.generationAuthority || !U.generationDirectory) hold();
    var pointer=await U.generationAuthority.inspect(), record=pointer.record, od=U.session.get('od');
    if(pointer.state!=='generation'||record?.cutover?.mode!=='point-in-time'||record.cutover.includesAllConcurrentChanges!==false||
      od?.id!=='od'||!od.auth.signedIn()||od.auth.identity()?.id!==record.account) hold();
    return {record:record,od:od,id:pointer.id,revision:pointer.revision};
  }
  async function stable(c) {
    var now=await binding();
    if(now.od!==c.od || !exact(now.record,c.record) || now.id!==c.id || now.revision!==c.revision) hold();
  }
  async function loadBaseline(c) {
    var r=c.record;
    return U.generationDirectory.inspect(r.epoch,'archive',r.cutover.baselineDigest,async function (path) {
      var file=await c.od.api.readGenerationObject(r.root,path);
      if(file?.root!==r.root) hold();
      return file;
    });
  }
  async function openLegacy(c,entry) {
    var r=c.record, raw=await c.od.api.legacySeedRead(r.account,r.root,entry);
    if(!raw || raw.path!==entry.path||raw.id!==entry.id||raw.rev!==entry.rev||raw.root!==r.root||!(raw.bytes instanceof Uint8Array)||raw.bytes.length!==entry.size) hold();
    return raw.bytes;
  }
  async function review() {
    var c=await binding(), r=c.record, baseline=await loadBaseline(c);
    var before=new Map(baseline.map(function (x) {return [x.path.toLowerCase(),x];}));
    var first=await c.od.api.legacySeedInventory(r.account,r.root), seen=new Set(), changes=[];
    if(first?.root!==r.root || !Array.isArray(first.files)) hold();
    for(var entry of first.files) {
      var key=entry.path.toLowerCase(), old=before.get(key), digest=await sha(await openLegacy(c,entry));
      if(seen.has(key)) hold();seen.add(key);
      if(!old || old.digest!==digest || old.path!==entry.path || old.size!==entry.size)
        changes.push(Object.freeze({path:entry.path,kind:old?'legacy-edited':'legacy-added',decision:'review-only',entry:Object.freeze(Object.assign({},entry)),digest:digest}));
    }
    for(var row of baseline) if(!seen.has(row.path.toLowerCase()))
      changes.push(Object.freeze({path:row.path,kind:'legacy-missing',decision:'read-only-baseline',digest:row.digest}));
    var after=await c.od.api.legacySeedInventory(r.account,r.root);
    if(after?.root!==r.root||!exact(after.files,first.files)) hold();
    await stable(c);
    return Object.freeze({scope:Object.freeze({account:r.account,root:r.root,epoch:r.epoch,baseline:r.cutover.baselineDigest}),
      pointerId:c.id,pointerRevision:c.revision,baseline:baseline,changes:Object.freeze(changes.sort(function (a,b) {return a.path.localeCompare(b.path); })),uploads:false});
  }
  async function readSelected(result,path,kind) {
    var c=await binding(), r=c.record;
    if(!result||result.pointerId!==c.id||result.pointerRevision!==c.revision||!exact(result.scope,{account:r.account,root:r.root,epoch:r.epoch,baseline:r.cutover.baselineDigest})) hold();
    var bytes;
    if(kind==='legacy') {
      var changed=result.changes?.find(function (x) {return x.path===path&&x.decision==='review-only';});
      if(!changed) hold();
      bytes=await openLegacy(c,changed.entry);if(await sha(bytes)!==changed.digest) hold();
    } else if(kind==='baseline') {
      var listed=(await loadBaseline(c)).find(function (x) {return x.path===path;});
      if(!listed || listed.size>268431352) hold();
      var stored=await c.od.api.readGenerationObject(r.root,listed.target,listed.size+4104);
      if(stored?.rev!==listed.rev || stored.path!==listed.target || stored.root!==r.root) hold();
      var file=await U.generationCodec.unpack(r.epoch,listed.target,stored.bytes);
      if(file.type!=='archive'||file.path!==path||file.bytes.length!==listed.size||file.digest!==listed.digest) hold();
      bytes=file.bytes;
    } else hold();
    await stable(c);return bytes;
  }
  U.generationLegacyReview=Object.freeze({review:review,readSelected:readSelected});
})();
