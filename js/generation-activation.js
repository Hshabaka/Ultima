/* Explicit one-time activation mechanism. No startup, UI, timer or sync code invokes it. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), key='generation.activation.pending';
  function fail() {throw Error('The one-time OneDrive activation could not be verified. No request was retried.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function open(bootstrap) {
    var p=bootstrap?.proposal, od=U.session.get('od'), locks=globalThis.navigator?.locks;
    if(!p||!p.coordinator||bootstrap.authorityChanged!==false||p.coordinator!==bootstrap.coordinator?.id||!bootstrap.coordinator.rev||!bootstrap.coordinator.digest||
       !U.generationFrontier.validAnchor(bootstrap.frontier)||U.generationAuthority.canonical(JSON.stringify(p),p.account,p.root).epoch!==p.epoch||!locks?.request)fail();
    function current() {return !U.session.changing&&U.session.get('od')===od&&od?.auth.signedIn()&&!od.auth.identityUnverified?.()&&od.auth.identity()?.id===p.account;}
    if(!current()||await od.api.reviewRoot()!==p.root)fail();
    var workspace=await U.openGenerationWorkspace({account:p.account,root:p.root,epoch:p.epoch,pointerRevision:bootstrap.coordinator.rev,current:current});
    var store=workspace.store, lock='ultima.authority.'+p.account;
    var identity=JSON.parse(JSON.stringify([p,bootstrap.coordinator,bootstrap.frontier]));
    function exclusive(action) {return locks.request(lock,{ifAvailable:true},function (value) {if(!value)fail();return action();});}
    function local() {return current()&&store.workspaceCurrent();}
    async function record(before,after) {
      if(!local()||!same(await store.changeGenerationDispatch(key,before,after,local),after))fail();
      return after;
    }
    async function recover() {
      var prior=await store.getMeta(key);
      if(!local()||prior?.v!==1||!same(prior.intent,identity)||!['requested','confirmed'].includes(prior.phase))fail();
      var now=await U.generationAuthority.inspect();
      if(now.state!=='generation'||!same(now.record,p)||!now.id||!now.revision||!local()||
        prior.phase==='confirmed'&&!same(prior.pointer,[now.id,now.revision]))fail();
      if(prior.phase==='requested')await record(prior,{v:1,intent:identity,phase:'confirmed',pointer:[now.id,now.revision]});
      return now;
    }
    async function coordinator() {
      var address=await U.generationCodec.address(p.epoch,'control','writer-coordinator');
      var row=await od.api.readGenerationObject(p.root,address,65536,true);
      if(row?.id!==p.coordinator||row.rev!==bootstrap.coordinator.rev||row.root!==p.root||row.path!==address)fail();
      var expected={v:1,scope:[p.account,p.root,p.epoch],seq:0,active:[],tickets:[],retirement:null,liveDigest:p.cutover.liveDigest,frontier:bootstrap.frontier};
      var packed=await U.generationCodec.pack(p.epoch,'control','writer-coordinator',enc.encode(JSON.stringify(expected)));
      var body=await U.generationCodec.unpack(p.epoch,address,row.bytes);
      if(body.digest!==bootstrap.coordinator.digest||packed.bytes.length!==row.bytes.length||!packed.bytes.every(function (n,i) {return n===row.bytes[i];}))fail();
    }
    return Object.freeze({recover:function () {return exclusive(recover);},activate:function (reviewed,staged,approve) {
      return exclusive(async function () {
        if(typeof approve!=='function'||!local()||await store.getMeta(key))fail();
        async function approved(phase) {
          if(!local()||await approve({phase:phase,proposal:identity[0],coordinator:identity[1],frontier:identity[2]})!==true||!local())fail();
          return true;
        }
        async function verify() {
          var exact=await U.generationSeed.prepareActivation(reviewed,staged,function (step) {return approved(step.phase);});
          if(!same(Object.assign({},exact,{coordinator:p.coordinator}),p))fail();
          await coordinator();
          await U.generationFrontier.open(p,bootstrap.frontier,function (path) {return od.api.readGenerationObject(p.root,path,65536,true);},
            function () {return approved('frontier-readback');});
        }
        await verify();await approved('before-activation-intent');
        var prior=await record(null,{v:1,intent:identity,phase:'requested'});
        await od.api.createGenerationAuthority(p.account,p.root,p,async function (phase) {
          if(!same(await store.getMeta(key),prior))fail();
          if(phase==='payload')await verify();
          return approved(phase);
        });
        return recover();
      });
    }});
  }
  async function recoverCurrent() {
    var current=U.data.replaceSession(), p=await U.generationAuthority.inspect(), r=p.record;
    if(p.state!=='generation'||!current())fail();
    var workspace=await U.openGenerationWorkspace(Object.assign({pointerRevision:p.revision,current:current},r));
    var intent=(await workspace.store.getMeta(key))?.intent;
    return intent?(await open({proposal:intent[0],coordinator:intent[1],frontier:intent[2],authorityChanged:false})).recover():p;
  }
  U.generationActivation=Object.freeze({enabled:false,open:open,recoverCurrent:recoverCurrent});
})();
