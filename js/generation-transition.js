/* A create-only OneDrive guard serializes coordinator replacement by immutable item ID. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, journal='generation.coordinator.pending', encoding=new TextEncoder(), decoding=new TextDecoder('utf-8',{fatal:true});
  function fail(message) {throw Error(message);}
  function hash(x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);}
  function id(x) {return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  function equal(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digest(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (x) {return ('0'+x.toString(16)).slice(-2);}).join('');
  }
  async function open(scope,workspace) {
    var account=scope?.account, root=scope?.root, epoch=scope?.epoch, coordinatorId=scope?.coordinator, store=workspace?.store;
    var od=U.session.get('od'), provider=od?.api, locks=globalThis.navigator?.locks;
    if(!id(epoch)||!account||!root||typeof coordinatorId!=='string'||!coordinatorId||typeof store?.changeGenerationDispatch!=='function'||typeof locks?.request!=='function' || !workspace.names?.store ||
      typeof provider?.replaceGuardedGenerationCoordinator!=='function') fail('A durable coordinated OneDrive workspace is required.');
    var path=await U.generationCodec.address(epoch,'control','writer-coordinator'), lockName=workspace.names.store+'.coordinator';
    var expectedScope=[account,root,epoch,coordinatorId];
    function local(s,p) {
      return p===path&&equal([s?.account,s?.root,s?.epoch,s?.coordinator],expectedScope)&&store.workspaceCurrent()&&U.session.get('od')===od;
    }
    async function scopeCurrent(s,p,check) {
      if(!local(s,p)||typeof check!=='function'||await check()!==true||!local(s,p)) fail('The coordinated OneDrive scope changed.');
    }
    function exclusive(action) {
      return locks.request(lockName,{mode:'exclusive',ifAvailable:true},function (lock) {
        if(!lock) fail('Another open tab is checking the OneDrive generation.');
        return action();
      });
    }
    async function read(s,p,check) {
      await scopeCurrent(s,p,check);
      var row=await provider.readGenerationObject(root,p,65536,true);
      await scopeCurrent(s,p,check);
      if(row?.id!==coordinatorId) fail('The designated OneDrive coordinator changed.');
      return row;
    }
    async function update(s,p,expectedRevision,bytes,operation,check,weekly) {
      if(!id(operation)||!expectedRevision||!(bytes instanceof Uint8Array)||JSON.parse(decoding.decode(bytes))?.operation!==operation)
        fail('The coordinated OneDrive transition was not verified.');
      return exclusive(async function () {
        var current=await read(s,p,check);
        if(!current?.id||current.rev!==expectedRevision||await store.getMeta(journal)) fail('A OneDrive transition is unresolved or its revision changed.');
        var expectedHash=await digest(bytes), oldHash=await digest(current.bytes);
        var plan=await digest(encoding.encode(JSON.stringify([expectedScope,p,current.id,current.rev,oldHash,expectedHash,operation])));
        var state=null, shared={v:1,scope:expectedScope,path:p,item:current.id,priorRev:current.rev,priorDigest:oldHash,
          nextDigest:expectedHash,operation:operation,plan:plan};
        async function pin(phase,held) {
          await scopeCurrent(s,p,check);
          var next=phase?Object.assign({},shared,{phase:phase,guard:held||null}):null;
          await store.changeGenerationDispatch(journal,state,next,function () {return local(s,p);});state=next;
        }
        async function checkHeld() {
          await scopeCurrent(s,p,check);
          return equal(await store.getMeta(journal),state);
        }
        await pin('acquire-requested');
        var held;
        var guard={operation:operation,plan:plan};
        if(weekly)guard.weekly={item:shared.item,priorRev:shared.priorRev,priorDigest:shared.priorDigest,nextDigest:shared.nextDigest};
        try {held=await provider.createGenerationGuard(account,root,epoch,guard,checkHeld);}
        catch(e) {if(e.kind==='guard-occupied')await pin(null);throw e;}
        // Exact mutation intent was durably bound to the old version before acquiring the guard.
        // Once held we must re-read it. A conflicting prior update is never overwritten.
        var locked=await read(s,p,check);
        if(locked?.id!==current.id||locked.rev!==current.rev||await digest(locked.bytes)!==oldHash) {
          await pin('no-replacement',held);
          await provider.releaseGenerationGuard(account,root,epoch,held,checkHeld);
          await pin(null);fail('The guarded coordinator changed before replacement.');
        }
        await pin('replacement-requested',held);
        var saved=await provider.replaceGuardedGenerationCoordinator(account,root,epoch,locked,bytes,held,checkHeld);
        if(saved.id!==locked.id||saved.rev===locked.rev) fail('The guarded OneDrive replacement is unconfirmed.');
        var body=await U.generationCodec.unpack(epoch,p,saved.bytes);
        if(body.digest!==expectedHash || JSON.parse(decoding.decode(body.bytes))?.operation!==operation)
          fail('The guarded OneDrive replacement did not match.');
        await pin('replacement-confirmed',held);
        await provider.releaseGenerationGuard(account,root,epoch,held,checkHeld);
        await pin(null);
        return saved;
      });
    }
    function proofKey(operation) {return 'weekly-transition-'+operation;}
    function witness(held,row) {
      return {v:1,scope:expectedScope,guard:held,item:row.id,revision:row.rev};
    }
    async function recoverConfirmedWeekly(s,p,check) {
      return exclusive(async function () {
        await scopeCurrent(s,p,check);
        if(await store.getMeta(journal))fail('Recover the local coordinator request first.');
        async function current() {await scopeCurrent(s,p,check);return !await store.getMeta(journal);}
        var held=await provider.inspectGenerationGuard(account,root,epoch,current), w=held?.body.weekly;
        if(!w)return false;
        var op=held.body.operation, tag=await digest(encoding.encode(JSON.stringify([expectedScope,p,w.item,w.priorRev,w.priorDigest,w.nextDigest,op])));
        if(held.body.plan!==tag||w.item!==coordinatorId)fail('The shared weekly coordinator guard could not be verified.');
        var row=await read(s,p,check);
        async function exact(candidate) {
          if(candidate?.id!==w.item||candidate.rev===w.priorRev) return false;
          var bytes=await U.generationCodec.unpack(epoch,p,candidate.bytes);
          return bytes.digest===w.nextDigest&&JSON.parse(decoding.decode(bytes.bytes))?.operation===op;
        }
        if(!await exact(row))fail('The weekly coordinator outcome is still unknown. The guard was kept.');
        async function pinned() {
          if(!await current())return false;
          var again=await read(s,p,check);
          return again.rev===row.rev&&await exact(again)&&await current();
        }
        var bytes=encoding.encode(JSON.stringify(witness(held,row)));
        await provider.putGenerationStage(root,epoch,'proof',proofKey(op),bytes,async function () {
          return await pinned()&&equal(held,await provider.inspectGenerationGuard(account,root,epoch,current));
        });
        // The exact replacement is already durable. This releases only the old
        // immutable guard item, never a new guard or an unconfirmed operation.
        await provider.releaseGenerationGuard(account,root,epoch,held,pinned);
        return true;
      });
    }
    async function peerConfirmed(pending,pin) {
      if(!pending.guard?.body.weekly||!await pin())return false;
      var key=proofKey(pending.operation), target=await U.generationCodec.address(epoch,'proof',key);
      var row=await provider.readGenerationObject(root,target,65536,true);
      if(!row||row.path!==target||row.root!==root||!row.id||!row.rev)return false;
      var packet=await U.generationCodec.unpack(epoch,target,row.bytes), text=decoding.decode(packet.bytes), stored=JSON.parse(text);
      if(packet.type!=='proof'||packet.path!==key||typeof stored?.revision!=='string'||!stored.revision||stored.revision===pending.priorRev||
        text!==JSON.stringify(witness(pending.guard,{id:pending.item,rev:stored.revision})))return false;
      return await provider.verifyGenerationGuardAbsent(account,root,pending.guard.id,pin)&&await pin();
    }
    async function recover(s,p,check) {
      return exclusive(async function () {
        await scopeCurrent(s,p,check);
        var pending=await store.getMeta(journal);
        if(!pending) return false;
        if(pending.v!==1||!equal(pending.scope,expectedScope)||pending.path!==p||!pending.item||!pending.priorRev||!hash(pending.priorDigest)||
          !hash(pending.nextDigest)||!hash(pending.plan)||!id(pending.operation)||
          !['acquire-requested','no-replacement','replacement-requested','replacement-confirmed'].includes(pending.phase)||
          await digest(encoding.encode(JSON.stringify([expectedScope,p,pending.item,pending.priorRev,pending.priorDigest,pending.nextDigest,pending.operation])))!==pending.plan)
          fail('The pending coordinator operation cannot be verified.');
        async function pinned() {await scopeCurrent(s,p,check);return equal(await store.getMeta(journal),pending);}
        var held=await provider.inspectGenerationGuard(account,root,epoch,pinned);
        if(!held || held.body.operation!==pending.operation || held.body.plan!==pending.plan || pending.guard && !equal(pending.guard,held)) {
          if(['replacement-requested','replacement-confirmed'].includes(pending.phase)&&await peerConfirmed(pending,pinned)) {
            await store.changeGenerationDispatch(journal,pending,null,function () {return local(s,p);});return true;
          }
          if(['no-replacement','replacement-confirmed'].includes(pending.phase)&&pending.guard?.id &&
             held?.id!==pending.guard.id && await provider.verifyGenerationGuardAbsent(account,root,pending.guard.id,pinned)) {
            await store.changeGenerationDispatch(journal,pending,null,function () {return local(s,p);});return true;
          }
          fail('The guard outcome is not confirmed. No mutation was retried.');
        }
        if(pending.phase==='replacement-requested'||pending.phase==='replacement-confirmed') {
          var row=await read(s,p,check);
          if(row?.id!==pending.item||row.rev===pending.priorRev) fail('The OneDrive replacement is still unconfirmed.');
          var file=await U.generationCodec.unpack(epoch,p,row.bytes);
          if(file.digest!==pending.nextDigest||JSON.parse(decoding.decode(file.bytes))?.operation!==pending.operation)
            fail('The OneDrive replacement is still unconfirmed.');
        }
        await provider.releaseGenerationGuard(account,root,epoch,held,pinned);
        await store.changeGenerationDispatch(journal,pending,null,function () {return local(s,p);});
        return true;
      });
    }
    return Object.freeze({read:read,transition:update,recover:recover,recoverConfirmedWeekly:recoverConfirmedWeekly,time:function (s,check) {
      return provider.generationProviderTime(account,root,coordinatorId,async function () {await scopeCurrent(s,path,check);return true;});
    },operation:function () {return crypto.randomUUID().replace(/-/g,'');}});
  }
  U.generationTransition=Object.freeze({open:open});
})();
