/* OneDrive is the only source of authority. Missing state grants no generation writes. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{};
  var controlEpoch='00000000000000000000000000000000', key='authoritative-generation';
  var digest=function (d) { return typeof d==='string' && /^[a-f0-9]{64}$/.test(d); };
  var epoch=function (e) { return typeof e==='string' && /^[a-f0-9]{32}$/.test(e) && e!==controlEpoch; };
  function hold() {throw Error('The OneDrive data generation could not be verified.');}
  function parse(text,owner,root) {
    var row;
    try {row=JSON.parse(text);} catch(e) {hold();}
    if(!row || row.v!==2 || row.account!==owner || row.root!==root || !epoch(row.epoch) || !digest(row.commit)) hold();
    var result={v:2,account:owner,root:root,epoch:row.epoch,commit:row.commit};
    if(row.cutover!==undefined) {
      var c=row.cutover;
      if(!c || c.mode!=='point-in-time' || c.includesAllConcurrentChanges!==false || !digest(c.baselineDigest) || !digest(c.liveDigest) ||
         !digest(c.backupDigest) || !Array.isArray(c.backupAccounts) || new Set(c.backupAccounts).size!==c.backupAccounts.length ||
         c.backupAccounts.some(function (a) {return typeof a!=='string'||!a;})) hold();
      result.cutover=Object.freeze({mode:'point-in-time',baselineDigest:c.baselineDigest,liveDigest:c.liveDigest,backupDigest:c.backupDigest,
        backupAccounts:Object.freeze(c.backupAccounts.slice()),includesAllConcurrentChanges:false});
      if(row.coordinator!==undefined) {
        if(typeof row.coordinator!=='string'||!row.coordinator||row.coordinator.length>256) hold();
        result.coordinator=row.coordinator;
      }
    }
    if(JSON.stringify(result)!==text) hold();
    return Object.freeze(result);
  }
  function owner(store) {
    var identity=store?.auth?.identity();
    return !U.session?.changing && store?.id==='od' && store.auth.signedIn() && !store.auth.identityUnverified?.() &&
      typeof identity?.id==='string' && identity.id || '';
  }
  async function inspect() {
    var store=U.session.get('od'), account=owner(store);
    if(!account || !U.generationCodec || typeof store.api.readGenerationObject!=='function') hold();
    function stable() {if(U.session.get('od')!==store || owner(store)!==account) hold();}
    var root=await store.api.reviewRoot(); stable(); if(!root) hold();
    var path=await U.generationCodec.address(controlEpoch,'control',key);stable();
    var row=await store.api.readGenerationObject(root,path,65536,true);stable();
    if(row===null) return Object.freeze({state:'not-established',account:account,root:root});
    if(!row || row.path!==path || row.root!==root || !row.rev || !row.id) hold();
    var content=await U.generationCodec.unpack(controlEpoch,path,row.bytes);stable();
    if(content.type!=='control'||content.path!==key) hold();
    var authority=parse(new TextDecoder('utf-8',{fatal:true}).decode(content.bytes),account,root);
    if(await store.api.reviewRoot()!==root) hold();stable();
    return Object.freeze({state:'generation',revision:row.rev,id:row.id,record:authority});
  }
  U.generationAuthority=Object.freeze({inspect:inspect,canonical:parse});
})();
