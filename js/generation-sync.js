/* Normal Sync for a mounted generation. No legacy reads, writes or deletion fallback. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
  function hold(message) {throw U.remoteTransport.fail('device-hold',message||'The exact OneDrive sync is still pending. Local files were kept.');}
  function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
  async function digest(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
  }
  function baseline(row) {
    var s=row.state;
    return {digest:s.liveDigest,version:s.liveVersion||null,frontier:s.frontier};
  }
  function meta(state,key) {return state.meta.find(function (r) {return r.k===key;})?.v;}
  function editable(r) {return r&&typeof r.content==='string'&&!r.deleted&&!r.uploading&&!r.conflict&&!r.detached?.length&&!r.dropboxReviewOnly;}
  function note(p,raw,previous) {
    var parsed=U.tree.parse({path:p,content:raw}).node;
    if(!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(p)||!parsed||U.tree.path(parsed.id)!==p)hold('Only verified notes can upload in this workspace. Pending changes were kept.');
    U.format.assertWritable(p,previous,raw);
  }
  async function run(r,trash,collision) {
    var runtime=U.generationRuntime, store=r?.workspace?.store, c=r?.coordinator;
    function mounted() {return runtime.mounted(r)&&r.current();}
    if(!mounted()||document.hidden||!navigator.onLine)hold('Reopen the verified OneDrive workspace before syncing.');
    async function admitted() {
      if(!mounted()||document.hidden||!navigator.onLine||U.record?.isBusy()||await r.stillReviewed()!==true||!mounted()||
         !same(await r.requireAdmission(),r.registration))hold('The verified workspace or device changed. Sync was held.');
    }
    async function idle() {
      await admitted();
      var row=await c.read();
      if(row.state.tickets.length||row.state.retirement||row.state.purge||row.state.weekly?.pending||!U.generationFrontier.validAnchor(row.state.frontier))hold();
      return row;
    }
    async function stable(row) {
      if(!same(row,await idle()))hold('OneDrive changed during Sync. No local files were replaced.');
    }
    function index(row) {return {digest:row.state.liveDigest,version:row.state.liveVersion};}
    function catalog(row) {return U.generationCloud.list(r,index(row));}
    function hashState(state) {return digest(enc.encode(JSON.stringify(state)));}
    function validateState(state) {
      if(state.meta.some(function (entry) {
        return !['generation.cloud-first','generation.sync.restore'].includes(entry.k);
      }))hold('This device has pending recordings, drafts or other work. Nothing was removed.');
      var marker=meta(state,'generation.cloud-first'), done=meta(state,'generation.sync.restore');
      if(!marker||marker.rejoin?.device!==r.device||marker.uploads!==false||!Array.isArray(marker.rejoin.restore)||
        done&&(done.device!==r.device||typeof done.version!=='string'||!/^[a-f0-9]{32}$/.test(done.version)))hold();
      return done?[]:marker.rejoin.restore;
    }
    function expected(state, entries) {
      var local=new Map(state.files.map(function (row) {return [row.key,row];})), remote=new Map(entries.map(function (row) {return [row.path.toLowerCase(),row];}));
      if(local.size!==state.files.length||remote.size!==entries.length||state.files.some(function (row) {return !editable(row)||row.path.toLowerCase()!==row.key;}))hold('Some local changes need a separate review. None were removed.');
      return {local:local,remote:remote};
    }
    function recordingPlans(state,maps) {
      var seen=new Set(), out=[];
      for(var entry of state.queue) {
        if(!Number.isSafeInteger(entry.id)||entry.id<1||typeof entry.nid!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(entry.nid)||
          !same(entry.generation,[r.scope.account,r.scope.root,r.scope.epoch])||seen.has(entry.nid.toLowerCase())||typeof entry.fresh!=='boolean'||(!entry.owner&&!entry.fresh))
          hold('A waiting recording could not be matched to a verified note. The copy was kept.');
        seen.add(entry.nid.toLowerCase());
        var node='/nodes/'+entry.nid+'.json', path='/records/'+entry.nid+'.webm', key=path.toLowerCase();
        var owner=maps.local.get(node.toLowerCase()), old=maps.local.get(key), note=owner&&U.tree.parse(owner).node;
        if(!note||note.id!==entry.nid||note.deleted||!note.a?.dur||owner.path!==node||(owner.revs?.od||null)!==entry.owner||
          entry.fresh&&!/^[a-f0-9]{32}$/.test(owner.generationBirth||'')||old||entry.base!==null||typeof entry.data!=='string'||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(entry.data))
          hold('A waiting recording or its note changed. The recording was kept.');
        var bytes=U.blob.toBytes(entry.data);
        if(!bytes.length||bytes.length>67108864)hold('A waiting recording is too large to check here. It was kept.');
        out.push({id:entry.id,path:path,prior:entry.base,owner:node,ownerPrior:entry.owner,fresh:entry.fresh,raw:bytes});
      }
      return out;
    }
    function metadata(rec,prior) {
      var path=rec.path, parsed=JSON.parse(rec.content), label=/^\/(tags|tagdata|media)\/([A-Za-z0-9_-]{12})\.json$/.exec(path);
      function blocked() {hold('An attached file or tag could not be matched to its verified page. Pending changes were kept.');}
      if(!label||!parsed||Array.isArray(parsed)||parsed.id!==label[2]||U.format.isNewer(rec.content))blocked();
      var kind=label[1], id=label[2];
      if(kind==='media') {
        if(prior||!['inline-media','field-media'].includes(rec.generationNew)||typeof parsed.name!=='string'||typeof parsed.mime!=='string'||
          typeof parsed.data!=='string'||parsed.data.length>U.fileSizePolicy.attachmentDataUrlChars||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(parsed.data))blocked();
      } else if(kind==='tags') {
        if(!prior&&rec.generationNew!=='tag'||typeof parsed.name!=='string'||!Array.isArray(parsed.fields)||!Array.isArray(parsed.views))blocked();
      } else if(!prior&&rec.generationNew!=='tagdata'||!Array.isArray(parsed.tags)||new Set(parsed.tags).size!==parsed.tags.length||
        !parsed.tags.every(function (tag) {return typeof tag==='string'&&/^[A-Za-z0-9_-]{12}$/.test(tag);})||!parsed.values||typeof parsed.values!=='object'||Array.isArray(parsed.values))blocked();
      return {path:path,kind:kind,id:id,row:parsed,source:rec.generationNew,blocked:blocked};
    }
    function ownComponent(maps,edits,change,claim) {
      var owner=claim[1].toLowerCase();
      if(change.prior===null&&(maps.remote.get(owner)?.birth||edits.get(owner)?.birth)) {
        change.component=claim;change.birth=crypto.randomUUID().replace(/-/g,'');
      }
    }
    async function verifyRelations(maps,edits,metaEdits) {
      async function text(path) {
        var key=path.toLowerCase(), local=maps.local.get(key), remote=maps.remote.get(key);
        var edit=edits.get(key);
        if(edit?.path===path)return dec.decode(edit.raw);
        if(edit||!local||local.path!==path||!remote||remote.path!==path||local.revs?.od!==remote.rev||local.dirty)hold();
        var verified=await U.generationCloud.materialize(r,remote);
        if(local.content!==verified.content)hold();return verified.content;
      }
      var inline=new Map(), fields=new Map();
      async function requireMedia(id,refs,claim) {
        if(typeof id!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(id))hold();
        var media='/media/'+id+'.json', found=JSON.parse(await text(media));
        if(found.id!==id||typeof found.data!=='string')hold();
        if(!refs.has(media))refs.set(media,[]);refs.get(media).push(claim);
      }
      for(var edit of edits.values()) {
        if(!/^\/nodes\//.test(edit.path))continue;
        var n=U.tree.parse({path:edit.path,content:dec.decode(edit.raw)}).node;
        if(!n.deleted&&n.ref) {
          if(!/^[A-Za-z0-9_-]{12}$/.test(n.ref)||n.ref===n.id)hold();
          var target=U.tree.path(n.ref), linked=U.tree.parse({path:target,content:await text(target)}).node;
          if(!linked||linked.id!==n.ref||linked.deleted)hold();
        }
        if(n.img)await requireMedia(n.img,inline,n.fmt===1&&!n.deleted?['inline-media',edit.path]:null);
      }
      for(var info of metaEdits) {
        if(info.kind==='tagdata') {
          var path=U.tree.path(info.id), node=U.tree.parse({path:path,content:await text(path)}).node;
          if(!node||node.id!==info.id||node.deleted)info.blocked();
          if(info.row.v===1&&node.fmt===1)ownComponent(maps,edits,edits.get(info.path.toLowerCase()),['tagdata',path]);
          for(var tag of info.row.tags) {
            var defText=await text(U.tags.path(tag)), rawDef=JSON.parse(defText), def=U.tags.parseDef({content:defText});
            if(!def||def.id!==tag||def.deleted)info.blocked();
            var values=info.row.values[tag];
            if(values&& (typeof values!=='object'||Array.isArray(values)))info.blocked();
            for(var field of def.fields) {
              if(field.type==='file'&&values?.[field.id])await requireMedia(values[field.id],fields,info.row.v===1&&node.fmt===1&&rawDef.v===1&&
                rawDef.fields?.filter(function (f) {return f?.id===field.id&&f.type==='file';}).length===1?['field-media',path,info.path,U.tags.path(tag)]:null);
            }
          }
        }
      }
      for(var info of metaEdits) if(info.kind==='media') {
        var refs=(info.source==='inline-media'?inline:fields).get(info.path);
        if(!refs)info.blocked();
        if(refs[0]&&(inline.get(info.path)?.length||0)+(fields.get(info.path)?.length||0)===1)ownComponent(maps,edits,edits.get(info.path.toLowerCase()),refs[0]);
      }
    }
    async function collect(state,entries) {
      var restores=validateState(state), maps=expected(state,entries), edits=new Map(), metaEdits=[];
      for(var item of restores) {
        var local=maps.local.get(item.key), remote=maps.remote.get(item.key), fresh=item.kind==='new';
        if(typeof item.path!=='string'||item.key!==item.path.toLowerCase()||!['new','replace'].includes(item.kind)||edits.has(item.key)||
          (fresh?local||remote||item.baseText!==null||item.baseRev!==null||item.sourceKey===item.key||!/^\/nodes\/[a-z0-9_-]{12}\.json$/.test(item.sourceKey):
            !local||local.path!==item.path||local.dirty||local.revs?.od!==item.baseRev||local.content!==item.baseText||
            !remote||remote.path!==item.path||remote.rev!==item.baseRev||(await U.generationCloud.materialize(r,remote)).content!==item.baseText))
          hold('OneDrive or the device copy changed. The selected restores were kept pending.');
        note(item.path,item.text,item.baseText);
        edits.set(item.key,{path:item.path,prior:item.baseRev,raw:enc.encode(item.text)});
      }
      for(var rec of state.files) {
        var target=maps.remote.get(rec.key);
        if(!target&&rec.dirty&&!rec.revs?.od&&/^[a-f0-9]{32}$/.test(rec.generationBirth||'')&&!edits.has(rec.key)) {
          note(rec.path,rec.content,null);
          if(U.tree.parse(rec).node.deleted)hold('A new note already in Trash was kept for review.');
          edits.set(rec.key,{path:rec.path,prior:null,raw:enc.encode(rec.content),birth:rec.generationBirth});continue;
        }
        if(rec.dirty&&!edits.has(rec.key)&&/^\/(?:tags|tagdata|media)\//.test(rec.path)) {
          if(target&&(rec.path!==target.path||rec.revs?.od!==target.rev)||!target&&rec.revs?.od)hold('An attachment or tag changed on OneDrive. The local copy was kept.');
          var info=metadata(rec,target), prior=target?(await U.generationCloud.materialize(r,target)).content:null;
          U.format.assertWritable(rec.path,prior,rec.content);
          metaEdits.push(info);edits.set(rec.key,{path:rec.path,prior:target?.rev||null,raw:enc.encode(rec.content)});continue;
        }
        if(target&&rec.dirty&&!rec.revs?.od&&rec.generationBirth) {
          var error=U.remoteTransport.fail('device-hold','A new note ID is already used on OneDrive. Both notes were kept.');
          error.generationCollision=rec.path;throw error;
        }
        if(!target||target.path!==rec.path)hold('A device file is missing from the verified OneDrive inventory. It was kept for review.');
        if(!rec.dirty)continue;
        if(edits.has(rec.key)||!rec.revs?.od||rec.revs.od!==target.rev)hold('This edit does not match the latest OneDrive revision. It was kept for review.');
        var base=await U.generationCloud.materialize(r,target);
        note(rec.path,rec.content,base.content);
        edits.set(rec.key,{path:rec.path,prior:target.rev,raw:enc.encode(rec.content)});
      }
      await verifyRelations(maps,edits,metaEdits);
      for(var rec of recordingPlans(state,maps)) {
        var current=maps.remote.get(rec.path.toLowerCase()), source=maps.remote.get(rec.owner.toLowerCase());
        var validOwner=rec.fresh?!source&&!!edits.get(rec.owner.toLowerCase())?.birth:source?.path===rec.owner&&source.rev===rec.ownerPrior;
        if((current?.rev||null)!==rec.prior||current&&current.path!==rec.path||!validOwner||edits.has(rec.path.toLowerCase()))
          hold('OneDrive changed the recording or note. The device copy was kept.');
        ownComponent(maps,edits,rec,['recording',rec.owner]);
        edits.set(rec.path.toLowerCase(),rec);
      }
      return {edits:Array.from(edits.values()),restores:restores};
    }
    async function checkCollision(row,state,entries) {
      function paused() {hold('These notes or related files could not be verified. Both copies were kept.');}
      var path=collision.path, maps=expected(state,entries), key=path.toLowerCase(), old=maps.local.get(key), cloud=maps.remote.get(key);
      if(!collision.current()||validateState(state).length||state.queue.length||!old?.dirty||Object.values(old.revs||{}).some(Boolean)||
         !/^[a-f0-9]{32}$/.test(old.generationBirth||'')||!cloud||old.path!==path||cloud.path!==path)paused();
      function plain(text) {
        var n=JSON.parse(text), allowed={v:1,id:1,title:1,parent:1,order:1,deleted:1,cb:1,t:1,lk:1,plain:1};
        if(!n||Object.keys(n).some(function (k) {return !Object.hasOwn(allowed,k);})||n.id!==path.slice(7,-5)||typeof n.title!=='string'||
           n.parent!=null||n.deleted||n.t&&n.t!=='text'||n.v!==1)paused();
        return n;
      }
      var local=plain(old.content), checked=await U.generationCloud.materialize(r,cloud), remote=plain(checked.content), id=local.id.toLowerCase();
      for(var file of state.files.concat(entries)) {
        if(file.path===path)continue;
        if(file.path.toLowerCase().split('/').at(-1).split('.')[0]===id)paused();
      }
      for(var file of state.files) {
        if(file.path===path||!/^\/nodes\//.test(file.path))continue;
        var other=U.tree.parse(file).node;
        if(!other||other.parent?.toLowerCase()===id||other.ref?.toLowerCase()===id)paused();
      }
      var proof=await hashState([r.selection,r.device,row,await hashState(state),cloud]);
      await stable(row);
      if(!collision.current())paused();
      if(!collision.proof)return Object.freeze({proof:proof,device:local.title,oneDrive:remote.title});
      if(proof!==collision.proof)hold('The reviewed copies changed. Review them again before keeping both.');
      var freshId=U.tree.rid(), freshPath=U.tree.path(freshId), freshKey=freshPath.toLowerCase();
      if(!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(freshPath)||maps.local.has(freshKey)||maps.remote.has(freshKey))paused();
      var frontier=await U.generationFrontier.open(r.scope,row.state.frontier,function (p) {
        return r.od.api.readGenerationObject(r.scope.root,p,65536,true);
      },async function () {await stable(row);return collision.current();});
      if(!await frontier.checkWrite(freshPath))paused();
      local.id=freshId;
      var fresh={key:freshKey,path:freshPath,content:JSON.stringify(local),revs:{},sv:{},dirty:true,deleted:false,v:1,generationBirth:crypto.randomUUID().replace(/-/g,'')};
      var cloudVersion=(old.v||0)+1, restore=Object.assign({},checked,{v:cloudVersion,sv:{od:cloudVersion}});
      await stable(row);
      function current() {return r.current()&&collision.current()&&!document.hidden&&navigator.onLine&&!U.record?.isBusy();}
      if(!mounted()||!current())paused();
      // Rotate the actual mounted store binding, not the temporary read-only verifier.
      await U.store.generationSyncState({before:state,pending:null,rows:[restore],collision:fresh},current);
      return freshId;
    }
    async function trashPlan(state,entries) {
      function moved() {hold('This deleted page or its related data changed. Nothing was restored.');}
      function id(v) {return typeof v==='string'&&/^[A-Za-z0-9_-]{12}$/.test(v);}
      var maps=expected(state,entries), nodes=new Map(), kids=new Map(), checked=new Map();
      if(!trash.current()||validateState(state).length||state.queue.length||state.files.some(function (f) {return f.dirty;}))moved();
      function local(path) {
        var key=path.toLowerCase(), a=maps.local.get(key), b=maps.remote.get(key);
        if(a?.path!==path||b?.path!==path||a.revs?.od!==b.rev||!b.rev)moved();
        return {local:a,remote:b};
      }
      async function verify(path) {
        if(checked.has(path))return checked.get(path);
        var f=local(path), exact;
        try {exact=await U.generationCloud.materialize(r,f.remote);} catch(e) {moved();}
        if(exact.content!==f.local.content)moved();checked.set(path,exact.content);return exact.content;
      }
      function optional(path) {return maps.remote.has(path.toLowerCase())||maps.local.has(path.toLowerCase());}
      // Compare full node membership to the exact catalog. Use catalog digests for unrelated nodes;
      // then re-read the affected group and every dependency byte-for-byte from the provider.
      if(state.files.filter(function (f) {return /^\/nodes\//i.test(f.path);}).length!==entries.filter(function (f) {return /^\/nodes\//i.test(f.path);}).length)moved();
      for(var row of entries) {
        if(!/^\/nodes\//i.test(row.path))continue;
        var f=local(row.path), bytes=enc.encode(f.local.content), n=U.tree.parse(f.local).node;
        if(!n||!id(n.id)||U.tree.path(n.id)!==row.path||bytes.length!==row.size||await digest(bytes)!==row.digest)moved();
        nodes.set(n.id,n);
        if(n.parent) {
          if(!kids.has(n.parent))kids.set(n.parent,[]);
          kids.get(n.parent).push(n);
        }
      }
      var root=nodes.get(trash.id), group=[], seen=new Set(), stack=root?[root]:[];
      if(!root?.deleted||root.parent&&nodes.get(root.parent)?.deleted&&nodes.get(root.parent).dt===root.dt)moved();
      function openParent(parent) {
        var visited=new Set();
        while(parent) {
          var n=nodes.get(parent);
          if(!n||n.deleted||visited.has(parent))moved();
          visited.add(parent);parent=n.parent;
        }
      }
      openParent(root.parent);
      while(stack.length) {
        var n=stack.pop();
        if(seen.has(n.id)||n._x?.trashGroup!==root._x?.trashGroup)moved();
        seen.add(n.id);group.push(n);
        for(var child of kids.get(n.id)||[]) {
          if(!child.deleted)moved();
          if(child.dt===root.dt)stack.push(child);
        }
      }
      if(group.length>1&&(!id(root._x?.trashGroup)||!Number.isSafeInteger(root.dt)||root.dt<=0)||
        !same(group.slice().sort(byId).map(U.tree.encode),trash.notes))moved();
      function byId(a,b) {return a.id<b.id?-1:a.id>b.id?1:0;}
      async function media(idValue) {
        if(!id(idValue))moved();
        var raw=await verify('/media/'+idValue+'.json'), m=JSON.parse(raw);
        if(m?.id!==idValue||U.format.isNewer(raw)||typeof m.data!=='string'||!/^data:[^,]*;base64,[A-Za-z0-9+/]+=*$/i.test(m.data))moved();
      }
      async function tags(n) {
        var p=U.tags.tpath(n.id);
        if(!optional(p))return;
        var text=await verify(p), data=JSON.parse(text);
        if(data?.id!==n.id||U.format.isNewer(text)||!Array.isArray(data.tags)||!data.tags.every(id)||new Set(data.tags).size!==data.tags.length||
          !data.values||typeof data.values!=='object'||Array.isArray(data.values)||Object.keys(data).some(function (k) {return !['id','v','tags','values'].includes(k);})||
          Object.keys(data.values).some(function (tag) {return !data.tags.includes(tag);}))moved();
        for(var tag of data.tags) {
          var raw=await verify(U.tags.path(tag)), def=JSON.parse(raw), values=Object.hasOwn(data.values,tag)?data.values[tag]:{};
          if(def?.id!==tag||def.deleted||U.format.isNewer(raw)||!Array.isArray(def.fields)||!values||typeof values!=='object'||Array.isArray(values)||
            !def.fields.every(function (f) {return id(f?.id)&&U.fields.def(f.type).id===f.type;})||new Set(def.fields.map(function (f) {return f.id;})).size!==def.fields.length||
            Object.keys(values).some(function (key) {return !def.fields.some(function (f) {return f.id===key;});}))moved();
          for(var f of def.fields)if(f.type==='file'&&Object.hasOwn(values,f.id)&&values[f.id])await media(values[f.id]);
        }
      }
      var edits=[];
      for(var n of group) {
        var path=U.tree.path(n.id), text=await verify(path), raw=JSON.parse(text), audio='/records/'+n.id+'.webm';
        if(n.cloud||raw.cloud||U.format.isNewer(text)||n.t&&!['text','h','c','ref','link','img'].includes(n.t)||
          Object.keys(n._x||{}).some(function (k) {return k!=='trashGroup';})||n.t==='ref'&&!n.ref||n.t==='img'&&!n.img||!!raw.a!==!!n.a)moved();
        if(n.ref) {
          var linked=nodes.get(n.ref);
          if(!id(n.ref)||!linked||n.ref===n.id||linked.deleted&&!seen.has(n.ref))moved();
          if(!seen.has(n.ref))openParent(linked.parent);
          await verify(U.tree.path(n.ref));
        }
        if(n.img)await media(n.img);
        if(n.a) {
          if(!(await verify(audio)).includes(';base64,'))moved();
        } else if(optional(audio))moved();
        await tags(n);
        raw.deleted=false;delete raw.dt;delete raw.trashGroup;
        var next=JSON.stringify(raw);note(path,next,text);
        edits.push({path:path,prior:local(path).remote.rev,raw:enc.encode(next)});
      }
      return {edits:edits,restores:[]};
    }
    async function apply(state,entries,selected,checkedBirths) {
      var maps=expected(state,entries), changes=[];
      for(var local of state.files) {
        var row=maps.remote.get(local.key);
        if(!row||row.path!==local.path||local.dirty&&!selected.has(local.key))hold();
      }
      for(var item of entries) {
        var key=item.path.toLowerCase(), before=maps.local.get(key);
        if(before?.revs?.od===item.rev&&!selected.has(key)) continue;
        if(item.birth&&!checkedBirths?.has(key)) {
          if(/^\/nodes\//.test(item.path))await U.generationOrigin.verify(r.scope,item,r.od.api);
          else await U.generationOrigin.verifyComponent(r.scope,item,function (p) {return maps.remote.get(p.toLowerCase());},r.od.api);
        }
        var checked=await U.generationCloud.materialize(r,item), v=before?before.v+(before.content===checked.content?0:1):1;
        changes.push(Object.assign({},checked,{v:v,sv:{od:v}}));
      }
      return changes;
    }
    async function finish(pending,row) {
      var read=await store.generationSyncState(), state=read.state, plan=pending.plan, restores=validateState(state);
      if(!same(read.pending,pending)||await hashState(state)!==plan.snapshot||!same(row,await idle()))hold();
      var entries=await catalog(row), maps=expected(state,entries), selected=new Set(), checkedBirths=new Set();
      for(var spec of plan.edits) {
        var key=spec[0].toLowerCase(), file=maps.remote.get(key);
        if(!file||file.path!==spec[0]||file.version!==plan.version||file.target!==spec[2]||file.size!==spec[3]||file.digest!==spec[4]||spec[5]&&file.birth?.[0]!==spec[5]||selected.has(key))hold();
        if(spec[6]) {
          var claim=spec[6], proof=await U.generationOrigin.verifyComponent(r.scope,file,maps.remote.get(claim[1].toLowerCase()),r.od.api);
          if(proof.role!==claim[0]||!same(proof.relations.slice(1).map(function (relation) {return relation[0];}),claim.slice(2)))hold();
          checkedBirths.add(key);
        }
        selected.add(key);
      }
      if(!plan.edits.length||restores.some(function (item) {return !selected.has(item.key);}))hold();
      var queue=recordingPlans(state,maps);
      for(var rec of queue) {
        var written=plan.edits.find(function (s) {return s[0]===rec.path;});
        if(!written||written[1]!==rec.prior||written[4]!==await digest(rec.raw))hold();
      }
      var changes=await apply(state,entries,selected,checkedBirths);
      await stable(row);
      await store.generationSyncState({before:state,pending:pending,rows:changes,
        restored:restores.length?{device:r.device,version:plan.version}:null,queue:queue.map(function (r) {return r.id;})},mounted);
      U.audio.syncApplied(queue.map(function (entry) {return entry.path.slice(9,-5);}));
      return true;
    }
    await admitted();
    if(trash||collision) {
      if(collision&&(!U.generationActivation?.enabled||!/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(collision.path)||!collision.current())||trash&&(typeof trash.current!=='function'||!trash.current()||!/^[A-Za-z0-9_-]{12}$/.test(trash.id)||!Array.isArray(trash.notes)||!trash.notes.length)||
        await store.getMeta('generation.coordinator.pending')||await store.getMeta('generation.purge.pending'))hold();
    } else {
      if(await store.getMeta('generation.coordinator.pending'))await c.recover();
      if(await r.catalog.recover(finish))return;
    }
    var row=await idle(), read=await store.generationSyncState(), state=read.state;
    if(read.pending)hold(trash?'Another OneDrive change is pending. Choose Sync now to check it before restoring.':null);
    var files=await catalog(row);
    if(collision)return checkCollision(row,state,files);
    var planned=trash?await trashPlan(state,files):await collect(state,files);
    await stable(row);
    if(planned.edits.length) {
      var snapshot=await hashState(state);
      await r.catalog.persist(planned.edits,async function () {
        if(!mounted()||trash&&!trash.current()||document.hidden||!navigator.onLine||U.record?.isBusy()||!same(await r.requireAdmission(),r.registration))return false;
        return mounted()&&await hashState((await store.generationSyncState()).state)===snapshot;
      },{base:baseline(row),snapshot:snapshot,finish:finish});
    } else {
      var changes=await apply(state,files,new Set());
      await stable(row);
      if(changes.length)await store.generationSyncState({before:state,pending:null,rows:changes},mounted);
    }
  }
  function reviewCollision(path,proof,current) {
    if(!navigator.locks?.request||typeof current!=='function')hold();
    return navigator.locks.request('ultima.workspace.capture',{ifAvailable:true},function (capture) {
      if(!capture)hold('Finish the recording before reviewing these notes.');
      return navigator.locks.request('ultima.sync',async function () {
        return run(await U.generationRuntime.open(),null,{path:path,proof:proof,current:current});
      });
    });
  }
  U.generationSync=Object.freeze({run:run,reviewCollision:reviewCollision});
})();
