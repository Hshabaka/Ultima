/* Exact retirement eligibility. It never opens a weekly pass or calls a remove endpoint. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function h(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  function stop() {throw Error('The exact source and active-device purge evidence was not verified. The markers were kept.');}
  async function hash(value) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(value)))),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  function uniq(list) {return Array.isArray(list)&&list.length>0&&new Set(list).size===list.length;}
  function contentPath(x) {return typeof x==='string'&&x===x.toLowerCase()&&/^\/(?!cloud files(?:\/|$))/.test(x)&&!/\/\.\.?(?:\/|$)|\/\/|[\u0000-\u001f]/.test(x)&&(/\.json$/.test(x)||/^\/records\/[\w-]+\.webm$/.test(x));}
  async function row(ctx,kind,key,ref,read) {
    var path=await U.generationCodec.address(ctx.epoch,kind,key), record=await read(path);
    if(!ref?.id||!ref?.rev||!h(ref.digest)||record?.path!==path||record.root!==ctx.root||record.id!==ref.id||record.rev!==ref.rev) stop();
    var blob=await U.generationCodec.unpack(ctx.epoch,path,record.bytes);
    if(blob.type!==kind||blob.path!==key||blob.digest!==ref.digest) stop();
    var text=dec.decode(blob.bytes), value=JSON.parse(text);
    if(!value||JSON.stringify(value)!==text) stop();
    return value;
  }
  async function readSubject(ctx,cohort,claim,source,issue) {
    if(!id(ctx?.epoch)||!ctx.account||!ctx.root||!uniq(cohort?.active)||!cohort.active.every(id)||!cohort.rev||
       !Array.isArray(ctx.providers)||!ctx.providers.length||ctx.providers.length>2||
       !ctx.providers.every(function (v) {return Array.isArray(v)&&v.length===3&&['od','dbx'].includes(v[0])&&v[1]&&v[2];})||
       new Set(ctx.providers.map(function (v) {return v[0];})).size!==ctx.providers.length||
       !ctx.providers.some(function (v) {return same(v,['od',ctx.account,ctx.root]);})||!id(claim?.owner)||!h(claim.origin?.digest)||
       !Array.isArray(claim.markers)||!claim.markers.length||claim.markers.length>256||
       typeof source?.coordinator!=='function'||typeof source.proof!=='function'||typeof source.marker!=='function'||typeof source.inventory!=='function') stop();
    async function relevant() {
      var live=await source.coordinator();
      if(live?.rev!==cohort.rev||!same(live.state?.active,cohort.active)||live.state?.retirement!==null||live.state.purge||!Array.isArray(live.state?.tickets)||live.state.tickets.length||issue&&live.state.weekly?.pending) stop();
    }
    await relevant();
    var scope=[ctx.account,ctx.root,ctx.epoch], origin=await row(ctx,'proof','origin-'+claim.origin.digest,claim.origin,source.proof);
    if(![2,3].includes(origin.v)||!same(origin.scope,scope)||origin.owner!==claim.owner||origin.lineage!==(origin.v===2?'born-in-generation':'born-in-generation-compound')||
       !uniq(origin.components)||!origin.components.every(contentPath)||!same(origin.components,origin.components.slice().sort())||
       !uniq(origin.keys)||!origin.keys.every(function (k) {return /^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(k);})||
       !same(origin.providers,ctx.providers)||claim.markers.length!==origin.keys.length*ctx.providers.length) stop();
    var exact=[], seen=new Set();
    for(var m of claim.markers) {
      var part=m.provider+'\n'+m.key;
      if(seen.has(part)||!origin.keys.includes(m.key)||m.epoch!==ctx.epoch||m.owner!==origin.owner||m.origin!==claim.origin.digest||
         !ctx.providers.some(function (x) {return same(x,[m.provider,m.account,m.root]);})) stop();
      seen.add(part);
      await U.generationMarker.verify(m,await source.marker(m));
      exact.push([m.provider,m.account,m.root,m.key,m.path,m.id,m.rev,m.digest]);
    }
    exact.sort(function (a,b) {var aa=a[0]+a[3],bb=b[0]+b[3];return aa<bb?-1:aa>bb?1:0;});
    var subject=await hash([scope,claim.origin.digest,exact]);
    var facts={subject:subject,origin:claim.origin.digest,record:origin,rev:cohort.rev,cohort:Object.freeze(cohort.active.slice()),components:Object.freeze(origin.components.slice()),
      copies:Object.freeze(exact.map(Object.freeze))};
    var all=await source.inventory(origin.components,facts);
    if(origin.v===3&&!all?.terminal?.binding)stop();
    // All prior stores, not just the active directory, must be independently enumerated before reporting this inventory.
    if(!all||!same(all.providers,ctx.providers)||!same(all.components,origin.components)||!same(all.scope,scope)||
      !h(all.lineageDigest)||all.lineageDigest!==origin.lineageDigest||!Array.isArray(all.remaining)||all.remaining.length) stop();
    await relevant();
    return Object.freeze(Object.assign(facts,all.terminal?{terminal:all.terminal}:{}));
  }
  async function verify(ctx,cohort,claim,source) {
    if(!Array.isArray(claim?.receipts)||claim.receipts.length!==cohort?.active?.length)stop();
    var checked=await readSubject(ctx,cohort,claim,source), scope=[ctx.account,ctx.root,ctx.epoch], verified=[], devices=new Set();
    for(var ref of claim.receipts) {
      if(!checked.cohort.includes(ref.device)||devices.has(ref.device)) stop();devices.add(ref.device);
      var d=await row(ctx,'proof','applied-'+ref.device+'-'+checked.subject,ref,source.proof);
      if(d.v!==2||!same(d.scope,scope)||d.subject!==checked.subject||d.device!==ref.device||d.origin!==checked.origin||
          !['applied','verified-absent'].includes(d.outcome)||!same(d.components,checked.components)) stop();
      verified.push(Object.freeze([d.device,ref.digest,d.outcome]));
    }
    var final=await source.coordinator();
    if(final?.rev!==checked.rev||final.state?.tickets?.length||final.state?.retirement!==null||final.state.purge||!same(final.state?.active,checked.cohort))stop();
    return Object.freeze({subject:checked.subject,origin:checked.origin,rev:checked.rev,cohort:checked.cohort,components:checked.components,
      receipts:Object.freeze(verified),copies:checked.copies,...(checked.terminal?{terminal:checked.terminal}:{})});
  }
  U.generationRetirementEvidence=Object.freeze({verify:verify,readSubject:readSubject});
})();
