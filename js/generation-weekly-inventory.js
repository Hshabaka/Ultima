/* Strict, read-only typed marker census. It does not decide eligibility or change any provider item. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, dec=new TextDecoder('utf-8',{fatal:true}), enc=new TextEncoder();
  function hold() {throw Error('Could not verify the complete scoped marker inventory. No markers were selected for removal.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digest(x) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(x)))),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  async function snapshot(r,claim,preflightRevision) {
    var scope=r?.scope, od=r?.od, dbx=U.session.get('dbx'), backups=scope?.cutover?.backupAccounts;
    if(!U.generationRuntime.mounted(r)||!Array.isArray(backups)||backups.length>1||!(/^[a-f0-9]{32}$/).test(claim||''))hold();
    var providers=[['od',scope.account,scope.root]], backup=backups[0];
    if(backup)providers.push(['dbx',backup,backup]);
    var c=r.coordinator, first=await c.read(), expected=first.state.weekly?.pending;
    var phase=preflightRevision===undefined?expected?.id===claim&&expected.device===r.device&&expected.inventory===null:!expected&&first.rev===preflightRevision;
    if(!phase||first.state.tickets.length||first.state.retirement||first.state.purge||!first.state.active.includes(r.device))hold();
    function local() {
      return U.generationRuntime.mounted(r)&&r.current()&&(!backup||U.session.get('dbx')===dbx&&dbx.auth.signedIn()&&!dbx.auth.identityUnverified?.()&&dbx.auth.identity()?.id===backup);
    }
    async function stable() {
      if(!local()||!same(first,await c.read())||!local())hold();return true;
    }
    async function lists() {
      await stable();
      var found=[await od.api.generationInventory(scope.account,scope.root,scope.epoch,stable)];
      if(backup)found.push(await dbx.api.generationInventory(backup,scope.epoch,stable));
      if(found.some(function (rows) {return !Array.isArray(rows)||rows.length>25000;}))hold();
      await stable();return found;
    }
    var before=await lists(), markers=[];
    for(var i=0;i<providers.length;i++) {
      var provider=providers[i], seen=new Set();
      for(var item of before[i]) {
        if(item.size>4616)continue; // Too large to be an accepted marker (512 payload bytes and the bounded envelope).
        await stable();
        var row=i===0?await od.api.readGenerationObject(scope.root,item.path,4616,true):await dbx.api.readGenerationBackup(backup,item.path,4616,true);
        if(row?.id!==item.id||row.rev!==item.rev||row.path!==item.path||row.root!==provider[2]||row.bytes.length!==item.size)hold();
        var body=await U.generationCodec.unpack(scope.epoch,item.path,row.bytes);
        if(body.type!=='marker')continue;
        var contents=JSON.parse(dec.decode(body.bytes)), exact={provider:provider[0],account:provider[1],root:provider[2],epoch:scope.epoch,
          key:body.path,owner:contents.owner,origin:contents.origin,id:row.id,rev:row.rev,path:row.path,digest:body.digest};
        await U.generationMarker.verify(exact,row);
        if(seen.has(exact.key)||markers.length>=256)hold();
        seen.add(exact.key);markers.push(Object.freeze(exact));
      }
    }
    if(!same(before,await lists()))hold();
    var payload=[providers,scope.epoch,claim,first.rev,first.state.active,before,markers];
    return Object.freeze({complete:true,source:await digest(payload),claim:claim,revision:first.rev,cohort:Object.freeze(first.state.active.slice()),
      providers:Object.freeze(providers.map(Object.freeze)),markers:Object.freeze(markers)});
  }
  function fingerprint(p) {return digest([p.subject,p.origin,p.cohort,p.components,p.copies,p.receipts,p.terminal?.frontier,p.terminal?.binding]);}
  async function decide(r,snapshot,source) {
    if(snapshot.complete!==true)hold();
    var scope=r.scope, ctx={account:scope.account,root:scope.root,epoch:scope.epoch,providers:snapshot.providers},
      cohort={rev:snapshot.revision,active:snapshot.cohort}, groups=new Map(), decisions=[];
    async function stable() {
      var row=await source.coordinator();
      if(!r.current()||row.rev!==cohort.rev||row.state.weekly?.pending?.id!==snapshot.claim||row.state.weekly.pending.inventory!==null||
        !same(row.state.active,cohort.active)||row.state.retirement||row.state.purge||row.state.tickets.length)hold();
    }
    async function ref(key) {
      var address=await U.generationCodec.address(ctx.epoch,'proof',key), row=await source.proof(address);
      if(!row)return null;
      var body=await U.generationCodec.unpack(ctx.epoch,address,row.bytes);
      if(row.path!==address||row.root!==ctx.root||!row.id||!row.rev||body.type!=='proof'||body.path!==key)hold();
      return {id:row.id,rev:row.rev,digest:body.digest};
    }
    for(var marker of snapshot.markers) groups.set(marker.origin,(groups.get(marker.origin)||[]).concat(marker));
    for(var [origin,markers] of groups) {
      await stable();
      var copies=markers.map(function(m){return [m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest];}).sort(function(a,b){return (a[0]+a[3]).localeCompare(b[0]+b[3]);});
      var subject=await digest([[ctx.account,ctx.root,ctx.epoch],origin,copies]), proof=null, claim=null, reason='missing-origin';
      try {
        var originRef=await ref('origin-'+origin);
        if(originRef?.digest===origin) {
          claim={origin:originRef,owner:markers[0].owner,markers:markers,receipts:[]};reason='missing-device-receipt';
          for(var device of cohort.active) {
            var found=await ref('applied-'+device+'-'+subject);
            if(found)claim.receipts.push(Object.assign({device:device},found));
          }
          if(claim.receipts.length===cohort.active.length) {
            reason='verification-held';proof=await U.generationRetirementEvidence.verify(ctx,cohort,claim,source);
            if(proof.subject!==subject||!proof.terminal?.binding)hold();
          }
        }
      } catch(e) {reason='verification-held';proof=null;}
      await stable();
      decisions.push(proof?{subject:subject,kind:'eligible',evidence:await fingerprint(proof),claim:claim,fence:{subject:subject,origin:origin,components:proof.components,digest:proof.terminal.frontier,terminal:proof.terminal.binding}}:{subject:subject,kind:'keep',evidence:await digest([subject,reason,copies]),reason:reason});
    }
    await stable();
    return {complete:true,source:snapshot.source,decisions:decisions.sort(function(a,b){return a.subject<b.subject?-1:a.subject>b.subject?1:0;})};
  }
  U.generationWeeklyInventory=Object.freeze({snapshot:snapshot,decide:decide,fingerprint:fingerprint});
})();
