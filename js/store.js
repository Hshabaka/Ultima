/* Ultima device store.
   Everything the app keeps on this device lives in one IndexedDB database called "ultima".

   files  one record per file:
          { key, path, content, revs, sv, pulled, dirty, deleted, conflict, v }
          key      lower-case path (the stores ignore case, so we do too)
          path     the path as the store spells it, relative to the app folder, e.g. "/lists/groceries.json"
          content  the file text
          v        counts content changes here (edits, and files taken from a store)
          revs     per store, the version this copy is based on: { dbx: "...", od: "..." } (missing = the store never had it)
          sv       per store, the value of v that store is known to hold: { dbx: 3 }.
                   A store is behind when sv[store] differs from v, so a change is sent to every store, one by one.
          pulled   the store's modified time at the last pull (for display only, never used to decide)
          dirty    true while any connected store has not received the latest change
          deleted  true while a delete has not reached every store
          conflict null, or per store: { dbx: { rev, modified } or { deleted: true } } when that store has a newer version
   queue  voice audio waiting to be uploaded to the cloud (audio.js)
   meta   small values: the change cursor and listing signature per store, the connected stores, kept backups

   Records written by the first version (one "rev", one "conflict") are converted when they are read.
   All functions return promises. Nothing here talks to a store. */
(function (root,makeStore) {
  'use strict';
  var U = root.Ultima = root.Ultima || {};

  /* Tiny DOM helper shared by all files: el('div', 'text', 'class'). Text is always set as text, never as HTML. */
  U.el = function (tag, text, cls) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };

  /* Binary payloads (voice records) travel as data URLs inside the same file records, so sync treats them like any file. */
  U.blob = {
    /* 'data:...;base64,xxxx' -> Uint8Array */
    toBytes: function (dataUrl) {
      var bin = atob(String(dataUrl).slice(String(dataUrl).indexOf(',') + 1));
      var b = new Uint8Array(bin.length);
      for (var k = 0; k < bin.length; k++) b[k] = bin.charCodeAt(k);
      return b;
    },
    /* Blob -> Promise of a data URL */
    fromBlob: function (blob) {
      return new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onload = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
        r.readAsDataURL(blob);
      });
    }
  };
  var legacy=makeStore(U,{store:'ultima',archive:'ultima-device-recycle-bin',workspace:'ultima.workspace-generation'});
  var choice='ultima.open-generation', selected=localStorage.getItem(choice), active=selected===null?legacy:null;
  function current() {return !!active&&localStorage.getItem(choice)===selected&&active.workspaceCurrent();}
  // A tab can select only at boot, never in the middle of a save or a recording.
  U.legacyStore=legacy;
  U.workspaceChoice=choice;
  U.attachGenerationWorkspace=function (store,selection) {
    if(active||selected===null||selection!==selected||localStorage.getItem(choice)!==selected||!store.workspaceCurrent())throw Error('This tab is not ready to open that workspace. Reload Ultima.');
    active=store;
  };
  U.store=new Proxy(legacy,{get:function (target,field) {
    if(field==='workspaceCurrent')return current;
    if(field==='workspaceKey')return (active||target).workspaceKey;
    var chosen=active;
    return current()?chosen[field]:typeof target[field]!=='function'?undefined:function () {
      throw Error(chosen===legacy&&localStorage.getItem(choice)===selected?'This tab is from the previous workspace. Reopen Ultima before making changes.':'Reload Ultima to verify this workspace. No local data was moved.');
    };
  }});
  U.openGenerationWorkspace = async function (scope) {
    if(!U.generationCodec || typeof scope?.current!=='function' || scope.current()!==true) throw Error('The data generation is not verified.');
    var names = await U.generationCodec.workspaceNames(scope);
    if(scope.current()!==true) throw Error('The data generation changed.');
    return Object.freeze({store:makeStore(U,names,scope.current,Object.freeze([scope.account,scope.root,scope.epoch])),names:names});
  };
})(window,function (U,names,scopeCurrent,generationScope) {
  'use strict';
  var dbPromise = null;
  var workspaceKey = names.workspace, workspace = readWorkspace();
  function readWorkspace() {
    try { return localStorage.getItem(workspaceKey); } catch (e) { return undefined; }
  }
  function workspaceCurrent() { return (!scopeCurrent || scopeCurrent()===true) && readWorkspace() === workspace; }
  function rotateWorkspace() {
    if (!workspaceCurrent()) throw Error('This tab is from the previous workspace. Reopen Ultima before making changes.');
    var next = crypto.randomUUID();
    localStorage.setItem(workspaceKey,next);
    workspace = next;
  }
  function transaction(db, stores, mode, options) {
    if (scopeCurrent && scopeCurrent()!==true) throw Error('The data generation changed. Reopen Ultima.');
    if (mode === 'readwrite' && !workspaceCurrent()) throw Error('This tab is from the previous workspace. Reopen Ultima before making changes.');
    var tx=options ? db.transaction(stores,mode,options) : db.transaction(stores,mode);
    if(scopeCurrent&&mode==='readwrite')tx.addEventListener('success',function (event) {
      // A queued transaction can start after a different tab replaces the logical note ID.
      if(!workspaceCurrent()) {event.stopImmediatePropagation();tx.abort();}
    },true);
    return tx;
  }
  var draftPrefix = 'outline.recovery.';
  function draftKeys() { return IDBKeyRange.bound(draftPrefix, draftPrefix + '\uffff'); }

  function open() {
    if (scopeCurrent && scopeCurrent()!==true) return Promise.reject(Error('The data generation changed. Reopen Ultima.'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      var req = indexedDB.open(names.store, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        db.createObjectStore('files', { keyPath: 'key' });
        db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('meta', { keyPath: 'k' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  /* Run fn(objectStore) in one transaction and resolve with the request result. */
  function run(storeName, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = transaction(db, storeName, mode);
        var out = fn(t.objectStore(storeName));
        t.oncomplete = function () {
          /* fn may batch several requests of one transaction into an array (store.dirty does). */
          resolve(Array.isArray(out) ? out.map(function (r) { return r.result; }) : out && 'result' in out ? out.result : undefined);
        };
        t.onerror = t.onabort = function () { reject(t.error); };
      });
    });
  }

  function keyOf(path) { return String(path).toLowerCase(); }

  /* A record from the first version has one rev and one conflict, all about Dropbox. */
  function norm(r) {
    if (!r || r.revs) return r;
    r.revs = r.rev ? { dbx: r.rev } : {};
    r.sv = { dbx: r.dirty ? -1 : (r.v || 0) };
    if (r.conflict) r.conflict = { dbx: r.conflict };
    delete r.rev;
    return r;
  }

  /* Cursor scan: only dirty records are kept, so counting waiting changes no
     longer clones every file's content (media included) into one array. */
  function pendingFiles() {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var out = [], req = transaction(db, 'files', 'readonly').objectStore('files').openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (!c) { resolve(out); return; }
          if (c.value.dirty) out.push(norm(c.value));
          c.continue();
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  /* Keep the read, merge and write in one transaction, including across tabs.
     An attachment converting an existing blank row commits its bytes with the row. */
  async function mutateFile(path, update, blockTagsPath, addedMedia, draft, linkedPath) {
    var db = await open(), key = keyOf(path);
    return new Promise(function (resolve, reject) {
      var tx = draft ? transaction(db, ['files', 'meta'], 'readwrite', { durability: 'strict' }) : transaction(db, 'files', 'readwrite');
      var files = tx.objectStore('files'), req = files.get(key), next, fail;
      var meta = draft && tx.objectStore('meta'), recovery = meta && meta.get(draftPrefix + draft.key);
      var related = blockTagsPath && {
        tags: files.get(keyOf(blockTagsPath)),
        nodes: files.getAll(IDBKeyRange.bound('/nodes/', '/nodes/\uffff'))
      };
      var multi = Array.isArray(linkedPath);
      var linked = (multi ? linkedPath : linkedPath ? [linkedPath] : []).map(function (p) { return files.get(keyOf(p)); });
      var left = (related ? 3 : 1) + (recovery ? 1 : 0) + linked.length;
      function ready() {
        if (--left) return;
        try {
          if (recovery && (tx.durability !== 'strict' || !draft.check(recovery.result && recovery.result.v))) {
            throw new Error('The recovery copy changed or is no longer available.');
          }
          var witnesses = linked.map(function (read) { return norm(read.result); });
          next = update(norm(req.result), related && { tags: norm(related.tags.result), nodes: related.nodes.result.map(norm) }, multi ? witnesses : witnesses[0]);
          if (next === null) files.delete(key);
          else if (next !== undefined) {
            next.key = key; files.put(next);
            if (addedMedia) { addedMedia.key = keyOf(addedMedia.path); files.add(addedMedia); }
          }
          if (recovery) meta.delete(recovery.result.k);
        } catch (e) { fail = e; tx.abort(); }
      }
      req.onsuccess = ready;
      if (recovery) recovery.onsuccess = ready;
      linked.forEach(function (read) { read.onsuccess = ready; });
      if (related) related.tags.onsuccess = related.nodes.onsuccess = ready;
      tx.oncomplete = function () { resolve(next); };
      tx.onabort = function () { reject(fail || tx.error || new Error('File write aborted')); };
    });
  }

  /* Split one stored line into two records in the same transaction. A refused
     new row (quota, collision or rollback) cannot shorten the first line. */
  async function splitLine(first, second, update) {
    var db = await open(), key = keyOf(first);
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var request = files.get(key), failure;
      request.onsuccess = function () {
        try {
          var pair = update(norm(request.result));
          pair[0].key = key;
          pair[1].key = keyOf(second);
          files.add(pair[1]);
          files.put(pair[0]);
        } catch (e) { failure = e; tx.abort(); }
      };
      tx.oncomplete = function () { resolve(); };
      tx.onabort = function () { reject(failure || tx.error || new Error('Split not saved')); };
    });
  }

  /* Read one tag definition and only the tagdata range, then write the
     confirmed changes in the same transaction. Never touches note/audio stores. */
  async function reviewTagBatch(tagPath, update) {
    var db = await open(), key = keyOf(tagPath);
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var def = files.get(key), rows = files.getAll(IDBKeyRange.bound('/tagdata/', '/tagdata/\uffff'));
      var left = 2, count = 0, error;
      function ready() {
        if (--left) return;
        try {
          var all = (def.result ? [def.result] : []).concat(rows.result).map(norm);
          var edits = update(all);
          edits.forEach(function (r) { r.key = keyOf(r.path); files.put(r); });
          count = edits.length;
        } catch (e) { error = e; tx.abort(); }
      }
      def.onsuccess = rows.onsuccess = ready;
      tx.oncomplete = function () { resolve(count); };
      tx.onabort = function () { reject(error || tx.error || new Error('Tag cleanup aborted')); };
    });
  }

  /* Apply a reviewed Bin operation in one local transaction. */
  async function applyTrashNodes(paths, update, aborted, device) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var checkOnly = device && device.checkOnly, receipt = device && device.receipt;
      var tx = receipt ? transaction(db, ['files', 'meta'], 'readwrite', { durability: 'strict' }) : transaction(db, 'files', checkOnly ? 'readonly' : 'readwrite');
      var files = tx.objectStore('files'), meta = receipt && tx.objectStore('meta');
      var nodes = files.getAll(IDBKeyRange.bound('/nodes/', '/nodes/\uffff'));
      var others = paths.filter(function (path) { return !/^\/nodes\//i.test(path); }).map(function (path) { return files.get(keyOf(path)); });
      var pending = receipt && meta.get(receipt.key);
      var requests = [nodes].concat(others, pending ? [pending] : []), left = requests.length, error;
      function ready() {
        if (--left) return;
        try {
          if (receipt && (tx.durability !== 'strict' || !pending.result || !pending.result.v || pending.result.v.id !== receipt.value.id || pending.result.v.finished)) throw new Error(aborted);
          var current = nodes.result.concat(others.map(function (req) { return req.result; }).filter(Boolean)).map(norm);
          var writes = update(current);
          if (!checkOnly) writes.forEach(function (r) { r.key = keyOf(r.path); files.put(r); });
          if (receipt) meta.put({ k: receipt.key, v: receipt.value });
        } catch (e) { error = e; tx.abort(); }
      }
      requests.forEach(function (req) { req.onsuccess = ready; });
      tx.oncomplete = function () { resolve(); };
      tx.onabort = function () { reject(error || tx.error || new Error(aborted)); };
    });
  }

  /* Read only the source, visible anchors and destination ancestry. Keep
     that validation and the single write in one device-store transaction. */
  async function moveOneOutlineNode(path, anchors, dest, getParent, update, requireUnplaced) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var rows = new Map(), queue = [path].concat(anchors), result, failure;
      function read(key, next) {
        if (rows.has(key)) { next(rows.get(key)); return; }
        var req = files.get(key);
        req.onsuccess = function () {
          try {
            var row = req.result ? norm(req.result) : null;
            rows.set(key, row); next(row);
          } catch (e) { failure = e; tx.abort(); }
        };
      }
      function finish(reachable, unplaced) {
        result = update(rows, reachable, unplaced);
        if (result.record) {
          result.record.key = keyOf(path);
          files.put(result.record);
        }
      }
      function ascend(next, seen, done) {
        if (next === null) { done('reachable'); return; }
        if (next === false) { done('missing'); return; }
        if (!next || seen.size > 1000) { done('unknown'); return; }
        var key = keyOf(next);
        if (seen.has(key)) { done('cycle'); return; }
        seen.add(key);
        read(key, function (row) { ascend(getParent(row), seen, done); });
      }
      function prepare(i) {
        if (i >= queue.length) {
          ascend(dest, new Set([keyOf(path)]), function (destination) {
            if (!requireUnplaced || destination !== 'reachable') { finish(destination === 'reachable', false); return; }
            ascend(getParent(rows.get(keyOf(path))), new Set([keyOf(path)]), function (source) {
              finish(true, source === 'missing' || source === 'cycle');
            });
          });
          return;
        }
        read(keyOf(queue[i]), function () { prepare(i + 1); });
      }
      prepare(0);
      tx.oncomplete = function () { resolve(result); };
      tx.onabort = function () { reject(failure || tx.error || new Error('The line move was not saved')); };
    });
  }

  /* A selected Outline move checks the current node set and writes every moved
     root in one transaction. A failed write must leave all parents as they were. */
  async function moveOutlineNodes(update, tabsPath, noChange) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var request = files.getAll(IDBKeyRange.bound('/nodes/', '/nodes/\uffff'));
      var tabs = tabsPath && files.get(keyOf(tabsPath)), left = tabs ? 2 : 1, result, failure;
      function ready() {
        if (--left) return;
        try {
          result = update(request.result.map(norm), tabs && tabs.result ? norm(tabs.result) : null);
          result.records.forEach(function (r) { files.put(r); });
        } catch (e) { failure = e; tx.abort(); }
      }
      request.onsuccess = ready;
      if (tabs) tabs.onsuccess = ready;
      tx.oncomplete = function () { resolve(result.moves); };
      tx.onabort = function () {
        if (failure && failure.kind === 'move-stale') return reject(failure);
        if (failure && failure.kind === 'format') return reject(new Error(failure.message + (noChange ? ' ' + noChange : ' No selected lines moved.')));
        if (!noChange) return reject(new Error('Could not save the move. No selected lines moved.'));
        var error = new Error('Could not delete the Home tab. ' + noChange);
        error.kind = 'home-delete'; reject(error);
      };
    });
  }

  /* Rebuild the displayed task group from one current snapshot and commit
     its rank changes together. Do not read media or other unrelated files. */
  async function rankTasks(prefixes, tabsPath, update) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var requests = prefixes.map(function (prefix) {
        var key = keyOf(prefix);
        return files.getAll(IDBKeyRange.bound(key, key + '\uffff'));
      });
      var tabs = files.get(keyOf(tabsPath)), left = requests.length + 1, count, failure;
      function ready() {
        if (--left) return;
        try {
          var records = update(requests.map(function (req) { return req.result.map(norm); }), tabs.result ? norm(tabs.result) : null);
          records.forEach(function (record) { files.put(record); });
          count = records.length;
        } catch (e) { failure = e; tx.abort(); }
      }
      requests.forEach(function (req) { req.onsuccess = ready; });
      tabs.onsuccess = ready;
      tx.oncomplete = function () { resolve(count); };
      tx.onabort = function () {
        reject(failure && failure.kind === 'rank-stale' ? failure : new Error('Could not change the task order. No ranks were saved.'));
      };
    });
  }

  /* Stage operation intents in the same transaction that verifies the reviewed
     file identities. No file is changed by this transaction. */
  async function stageTrash(paths, update) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, ['files', 'queue', 'meta'], 'readwrite'), files = tx.objectStore('files'), meta = tx.objectStore('meta');
      var nodes = files.getAll(IDBKeyRange.bound('/nodes/', '/nodes/\uffff'));
      var others = paths.filter(function (path) { return !/^\/nodes\//i.test(path); }).map(function (path) { return files.get(keyOf(path)); });
      var pending = meta.getAll(IDBKeyRange.bound('purge.', 'purge.\uffff'));
      var queue = tx.objectStore('queue').openCursor(), keys = [];
      var requests = [nodes, pending].concat(others), left = requests.length + 1, error;
      function ready() {
        if (--left) return;
        try {
          var records = nodes.result.concat(others.map(function (req) { return req.result; }).filter(Boolean)).map(norm);
          var intents = update(records, pending.result.map(function (r) { return r.v; }).filter(Boolean), keys);
          intents.forEach(function (job) { meta.add({ k: 'purge.' + job.id, v: job }); });
        } catch (e) { error = e; tx.abort(); }
      }
      requests.forEach(function (req) { req.onsuccess = ready; });
      queue.onsuccess = function () {
        var row = queue.result;
        if (!row) { ready(); return; }
        keys.push([row.value.nid, row.value.id]); row.continue();
      };
      tx.oncomplete = resolve;
      tx.onabort = function () { reject(error || tx.error || new Error('The deletion review could not be saved. Nothing was deleted.')); };
    });
  }

  /* A replica only removes its reviewed local copies after read-only cloud proof. */
  async function finishReplicaTrash(key, job, verify) {
    var db = await open(), ids = new Set(job.ids);
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, ['files', 'meta', 'queue'], 'readwrite');
      var files = tx.objectStore('files'), meta = tx.objectStore('meta');
      var journal = meta.get(key), queue = tx.objectStore('queue').openCursor();
      var reads = job.files.map(function (f) { return files.get(keyOf(f.path)); });
      var left = 2 + reads.length, failure;
      function ready() {
        if (--left) return;
        try {
          if (JSON.stringify(journal.result && journal.result.v) !== JSON.stringify(job)) throw new Error('The pending deletion changed. Review it again.');
          verify(reads.map(function (r) { return norm(r.result); }));
          job.files.forEach(function (f) { files.delete(keyOf(f.path)); });
          meta.delete(key);
        } catch (e) { failure = e; tx.abort(); }
      }
      journal.onsuccess = ready;
      reads.forEach(function (req) { req.onsuccess = ready; });
      queue.onsuccess = function () {
        var row = queue.result;
        if (!row) ready();
        else if (!ids.has(row.value.nid)) row.continue();
        else { failure = new Error('A waiting recording was kept on this device.'); tx.abort(); }
      };
      tx.oncomplete = resolve;
      tx.onabort = function () { reject(failure || tx.error || new Error('The pending deletion was kept.')); };
    });
  }

  /* Create a note and its tag data together, based on this transaction's
     current tag and sibling order. add() refuses collisions, including tombstones. */
  async function createTaggedPair(tagPath, build) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var def = files.get(keyOf(tagPath));
      var siblings = files.getAll(IDBKeyRange.bound('/nodes/', '/nodes/\uffff'));
      var left = 2, error;
      function ready() {
        if (--left) return;
        try {
          var pair = build(norm(def.result), siblings.result.map(norm));
          pair.forEach(function (record) { record.key = keyOf(record.path); files.add(record); });
        } catch (e) { error = e; tx.abort(); }
      }
      def.onsuccess = siblings.onsuccess = ready;
      tx.oncomplete = function () { resolve(); };
      tx.onabort = function () { reject(error || tx.error || new Error('Neither file was saved.')); };
    });
  }

  /* Create a definition and apply it to an existing line. The current
     title and tag data are checked in the transaction that writes them. */
  async function addLineTag(nodePath, dataPath, defPath, edit) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var node = files.get(keyOf(nodePath)), tagData = files.get(keyOf(dataPath));
      var existingDef = defPath && files.get(keyOf(defPath)), left = existingDef ? 3 : 2, error;
      function ready() {
        if (--left) return;
        try {
          var changes = edit(norm(node.result), norm(tagData.result), existingDef && norm(existingDef.result));
          changes.slice(0, 2).forEach(function (r) { if (r) { r.key = keyOf(r.path); files.put(r); } });
          var def = changes[2];
          if (def) { def.key = keyOf(def.path); files.add(def); }
        } catch (e) { error = e; tx.abort(); }
      }
      node.onsuccess = tagData.onsuccess = ready;
      if (existingDef) existingDef.onsuccess = ready;
      tx.oncomplete = function () { resolve(); };
      tx.onabort = function () { reject(error || tx.error || new Error('The tag was not applied.')); };
    });
  }

  /* Read only the selected items, their tagdata and the chosen definition.
     The selection is not partially applied when any of those reads refuses. */
  async function tagSelection(nodePaths, dataPaths, defPath, edit) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'files', 'readwrite'), files = tx.objectStore('files');
      var def = files.get(keyOf(defPath)), nodes = nodePaths.map(function (p) { return files.get(keyOf(p)); });
      var data = dataPaths.map(function (p) { return files.get(keyOf(p)); }), left = 1 + nodes.length + data.length, error;
      function read(request) { return norm(request.result); }
      function ready() {
        if (--left) return;
        try {
          edit(read(def), nodes.map(read), data.map(read)).forEach(function (record) {
            record.key = keyOf(record.path); files.put(record);
          });
        } catch (e) { error = e; tx.abort(); }
      }
      [def].concat(nodes, data).forEach(function (req) { req.onsuccess = ready; });
      tx.oncomplete = function () { resolve(); };
      tx.onabort = function () { reject(error || tx.error || new Error('The selection was not tagged.')); };
    });
  }

  // Commit ambiguity before an upload is offered; an interrupted request must
  // never be mistaken for proof that the bytes stayed on this device.
  async function markRecordingOffered(id, nid) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'queue', 'readwrite'), q = tx.objectStore('queue'), req = q.get(id), found = false;
      req.onsuccess = function () {
        var entry = req.result;
        if (!entry || entry.nid !== nid) return;
        found = true;
        if (entry.neverOffered) { delete entry.neverOffered; q.put(entry); }
      };
      tx.oncomplete = function () { resolve(found); };
      tx.onabort = function () { reject(tx.error || new Error('Could not record the attempted upload')); };
    });
  }

  async function removeReviewedQueue(nid, ids) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, 'queue', 'readwrite'), queue = tx.objectStore('queue');
      var req = queue.getAll(), error;
      req.onsuccess = function () {
        try {
          var current = req.result.filter(function (r) { return r.nid === nid; }).map(function (r) { return r.id; }).sort();
          if (JSON.stringify(current) !== JSON.stringify(ids)) throw new Error('The waiting recording changed. It was kept on this device.');
          current.forEach(function (id) { queue.delete(id); });
        } catch (e) { error = e; tx.abort(); }
      };
      tx.oncomplete = resolve;
      tx.onabort = function () { reject(error || tx.error || new Error('The waiting recording was not removed.')); };
    });
  }

  function collectImportedAudio(current, waiting, audio) {
    var kept = current ? current.slice() : [], added = 0, same = 0;
    audio.forEach(function (item) {
      var exists = kept.some(equal) || waiting.some(equal);
      function equal(x) { return x.nid === item.nid && x.data === item.data; }
      if (exists) same++;
      else { kept.push({ nid: item.nid, data: item.data }); added++; }
    });
    return { copies: kept, added: added, same: same };
  }

  /* Import copies never enter the live upload queue. Keeping them in a separate
     store key also prevents an older already-open client from uploading them. */
  async function keepImportedAudio(audio) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, ['queue', 'meta'], 'readwrite'), meta = tx.objectStore('meta');
      var old = meta.get('imported.audio'), queue = tx.objectStore('queue').getAll(), remaining = 2, result, failure;
      function ready() {
        if (--remaining) return;
        try {
          result = collectImportedAudio(old.result && old.result.v, queue.result, audio);
          if (result.added) meta.put({ k: 'imported.audio', v: result.copies, rev: ((old.result && old.result.rev) || 0) + 1 });
        } catch (e) { failure = e; tx.abort(); }
      }
      old.onsuccess = queue.onsuccess = ready;
      tx.oncomplete = function () { resolve(result); };
      tx.onabort = function () { reject(failure || tx.error || new Error('Recording copies could not be preserved')); };
    });
  }

  /* Check the current library and save imported files, recording copies and
     any Replace recovery point in a single IndexedDB transaction. */
  async function commitImport(update) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, ['files', 'queue', 'meta'], 'readwrite');
      var files = tx.objectStore('files'), queue = tx.objectStore('queue'), meta = tx.objectStore('meta');
      var listed = files.getAll(), waiting = queue.getAll(), audio = meta.get('imported.audio'), remaining = 3, result, failure;
      function ready() {
        if (--remaining) return;
        try {
          var out = update({ files: listed.result.map(norm), queue: waiting.result });
          if (out.recovery) meta.put({ k: 'replace.recovery', v: out.recovery });
          out.files.forEach(function (write) {
            if (write.record === null) files.delete(keyOf(write.path));
            else { write.record.key = keyOf(write.path); files.put(write.record); }
          });
          var copies = collectImportedAudio(audio.result && audio.result.v, waiting.result, out.audio);
          if (copies.added) meta.put({ k: 'imported.audio', v: copies.copies, rev: ((audio.result && audio.result.rev) || 0) + 1 });
          result = out.result;
          result.queueAdded = copies.added; result.queueSame = copies.same;
        } catch (e) { failure = e; tx.abort(); }
      }
      listed.onsuccess = waiting.onsuccess = audio.onsuccess = ready;
      tx.oncomplete = function () { resolve(result); };
      tx.onabort = function () { reject(failure || tx.error || new Error('Import transaction aborted')); };
    });
  }

  /* Swap a kept copy with the freshest persisted file in one transaction.
     Other backup-list writes use the same transaction path to avoid racing the swap. */
  async function editBackups(path, update) {
    var db = await open(), key = path == null ? null : keyOf(path);
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, key === null ? 'meta' : ['files', 'meta'], 'readwrite');
      var meta = tx.objectStore('meta'), files = key === null ? null : tx.objectStore('files');
      var backups = meta.get('backups'), file = files && files.get(key), left = files ? 2 : 1, result, failure;
      function ready() {
        if (--left) return;
        try {
          var next = update(backups.result && backups.result.v, file ? norm(file.result) : undefined);
          if (!next) return;
          if (next.backups) meta.put({ k: 'backups', v: next.backups });
          if (file && next.file === null) files.delete(key);
          else if (file && next.file !== undefined) { next.file.key = key; files.put(next.file); }
          result = next.result;
        } catch (e) { failure = e; tx.abort(); }
      }
      backups.onsuccess = ready;
      if (file) file.onsuccess = ready;
      tx.oncomplete = function () { resolve(result); };
      tx.onabort = function () { reject(failure || tx.error || new Error('Recovered copy transaction aborted')); };
    });
  }

  /* Drafts never enter files, sync, or backups. Report durability only after a
     strict transaction completes. Check the current account inside the transaction. */
  async function editOutlineDrafts(edit, strict, scan) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = strict ? transaction(db, 'meta', 'readwrite', { durability: 'strict' }) : transaction(db, 'meta', 'readwrite');
      var meta = tx.objectStore('meta'), result, fail;
      function runEdit(rows) {
        try {
          if (strict && tx.durability !== 'strict') throw new Error('Strict recovery storage is unavailable.');
          result = edit(meta, rows);
        } catch (e) { fail = e; tx.abort(); }
      }
      if (scan) { var req = meta.getAll(draftKeys()); req.onsuccess = function () { runEdit(req.result); }; }
      else { var barrier = meta.get(draftPrefix); barrier.onsuccess = function () { runEdit(); }; }
      tx.oncomplete = function () { resolve(result); };
      tx.onabort = function () { reject(fail || tx.error || new Error('Recovery storage write aborted.')); };
    });
  }

  /* Count and, if asked, clear in the same transaction. Recheck the exact set reviewed
     before discarding; a new edit (including in another tab) must be reviewed again. */
  async function logoutState(reviewed) {
    var db = await open(), clear = reviewed !== undefined;
    var names = ['files', 'queue', 'meta'];
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, names, clear ? 'readwrite' : 'readonly');
      var files = tx.objectStore('files').openCursor();
      var queue = tx.objectStore('queue').getAllKeys();
      var archive = tx.objectStore('meta').get('imported.audio');
      var drafts = tx.objectStore('meta').getAllKeys(draftKeys());
      var edits = [], state, remaining = 4;
      function done() {
        if (--remaining) return;
        var local = archive.result, imported = local ? local.v.length : 0;
        var key = JSON.stringify([edits, queue.result, imported, local && local.rev, drafts.result]);
        state = { edits: edits.length, recordings: queue.result.length, imported: imported, drafts: drafts.result.length, key: key, cleared: clear && key === reviewed };
        if (state.cleared) names.forEach(function (name) { tx.objectStore(name).clear(); });
      }
      files.onsuccess = function () {
        var c = files.result;
        if (!c) { done(); return; }
        var r = c.value;
        if (r.dirty) edits.push([c.key, r.v, r.deleted]);
        c.continue();
      };
      queue.onsuccess = archive.onsuccess = drafts.onsuccess = done;
      tx.oncomplete = function () { resolve(state); };
      tx.onabort = function () { reject(tx.error || new Error('Storage check failed')); };
    });
  }

  // Write a new backup and its upload marker together with the validated snapshot read.
  async function captureBackup(key, prepare) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, ['files', 'queue', 'meta'], 'readwrite');
      var files = tx.objectStore('files'), queue = tx.objectStore('queue'), meta = tx.objectStore('meta');
      var fs = files.getAll(), qs = queue.getAll(), marker = meta.get(key);
      var left = 3, result = null, failure = null;
      function filled() {
        if (--left) return;
        try {
          if (marker.result && marker.result.v) return;
          var next = prepare({ files: fs.result.map(norm), queue: qs.result });
          if (!next) return;
          next.record.key = keyOf(next.record.path);
          files.add(next.record);
          meta.put({ k: key, v: next.marker });
          result = next.record.path;
        } catch (e) { failure = e; tx.abort(); }
      }
      fs.onsuccess = qs.onsuccess = marker.onsuccess = filled;
      tx.oncomplete = function () { resolve(result); };
      tx.onabort = function () { reject(failure || tx.error || new Error('Could not save snapshot')); };
    });
  }

  async function persisted() {
    try {
      var granted = await navigator.storage.persisted();
      return typeof granted === 'boolean' ? granted : null;
    } catch (e) { return null; }
  }

  var persistenceRequest;
  async function requestPersistence() {
    try {
      var key = 'ultima.persistence-requested';
      if (await persisted() !== false || !navigator.storage.persist || localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
      await navigator.storage.persist();
    } catch (e) { /* no permission or preferences available; keep the app usable */ }
  }

  async function enrollmentSnapshot() {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = transaction(db, ['files', 'meta', 'queue'], 'readonly'), m = tx.objectStore('meta');
      var files = tx.objectStore('files').getAll(), queue = tx.objectStore('queue').count();
      var keys = m.getAllKeys(), imported = m.get('imported.audio');
      tx.oncomplete = function () {
        resolve({ files: files.result.map(norm), pending: queue.result > 0 || !!(imported.result && imported.result.v && imported.result.v.length) ||
          keys.result.some(function (k) { return typeof k === 'string' && (k.startsWith(draftPrefix) || k.startsWith('purge.')); }) });
      };
      tx.onabort = function () { reject(tx.error || new Error('Could not check local device files')); };
    });
  }

  var firstSyncKey = 'device.firstSync', enrollmentFence = '/.ultima-first-download.local';
  var archiveOpen, archivePrefix = 'archive.';
  function workspaceMeta(name) {
    return typeof name === 'string' && (/^(?:cursor\.|sig\.|account\.|guard\.|device\.enrolled\.|purge\.|cloudDelete\.|deviceDelete\.|outline\.recovery\.|backup\.)/.test(name) ||
      ['active','cursor','imported.audio','backups','replace.recovery'].includes(name)||scopeCurrent&&['generation.cloud-first','generation.sync.restore'].includes(name));
  }
  function readWorkspaceMeta(ms, done) {
    var keys = ms.getAllKeys();
    keys.onsuccess = function () {
      var selected = keys.result.filter(workspaceMeta);
      if (!selected.length) return done([]);
      var entries = new Array(selected.length), pending = selected.length;
      selected.forEach(function (key, i) {
        var row = ms.get(key);
        row.onsuccess = function () { entries[i] = row.result; if (!--pending) done(entries); };
      });
    };
  }
  function cloudStartSnapshot() {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = transaction(db,['files','queue','meta'],'readonly'), meta;
        var files = tx.objectStore('files').getAll(), queue = tx.objectStore('queue').getAll();
        readWorkspaceMeta(tx.objectStore('meta'),function (rows) { meta = rows; });
        tx.oncomplete = function () {
          resolve({files:files.result.filter(function (r) { return r.key !== enrollmentFence; }),queue:queue.result,meta:meta});
        };
        tx.onabort = function () { reject(tx.error || Error('Could not check the device workspace.')); };
      });
    });
  }
  function archiveDB() {
    if (scopeCurrent && scopeCurrent()!==true) return Promise.reject(Error('The data generation changed. Reopen Ultima.'));
    if (!archiveOpen) archiveOpen = new Promise(function (resolve, reject) {
      var req = indexedDB.open(names.archive,1);
      req.onupgradeneeded = function () { req.result.createObjectStore('private',{keyPath:'k'}); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { archiveOpen = null; reject(req.error); };
    });
    return archiveOpen;
  }
  function archiveTxn(mode, action) {
    return archiveDB().then(function (db) {
      return new Promise(function (resolve,reject) {
        var tx = transaction(db,'private',mode,mode === 'readwrite' ? {durability:'strict'} : undefined), req;
        tx.onabort = function () { reject(tx.error || Error('Device-only archive storage was not confirmed.')); };
        tx.oncomplete = function () { resolve(req && req.result); };
        try {
          if (mode === 'readwrite' && tx.durability !== 'strict') throw Error('This browser could not safely store the local archive. Nothing was moved.');
          req = action(tx.objectStore('private'));
        } catch (e) { tx.abort(); reject(e); }
      });
    });
  }
  function archiveOwner() {
    var od = U.session.get('od');
    return !U.session.changing && od?.auth.signedIn() && !od.auth.identityUnverified?.() && od.auth.identity()?.id || '';
  }
  function journalKey(owner) { return 'journal.' + encodeURIComponent(owner); }
  function ownerArchives(owner) { return archivePrefix + encodeURIComponent(owner) + '|' ; }
  function archiveRange(prefix) { return IDBKeyRange.bound(prefix,prefix+'\uffff'); }
  async function prepareCloudFirst(intent, snapshot, box, guard, generation) {
    var owner = archiveOwner();
    if (!owner || owner !== intent.owner) throw Error('The OneDrive account changed. Nothing was moved.');
    var prefix = box && ownerArchives(owner) + box.id + '.', pending = journalKey(owner) + (generation?'.g2.'+generation:'');
    var summary = box && {id:box.id,created:box.at,counts:{files:snapshot.files.length,queue:snapshot.queue.length}};
    var rows = [];
    if (summary) {
      rows.push({k:prefix+'summary',v:summary});
      snapshot.files.forEach(function (r) { rows.push({k:prefix+'file.'+r.key,v:r}); });
      snapshot.queue.forEach(function (r) { rows.push({k:prefix+'audio.'+r.id,v:r}); });
      snapshot.meta.forEach(function (r) { rows.push({k:prefix+'meta.'+r.k,v:r}); });
    }
    await archiveTxn('readwrite',function (store) {
      guard();
      if (prefix) {
        var exists=store.get(prefix+'summary');
        exists.onsuccess=function () {
          try { if (!exists.result) rows.forEach(function (r) { store.add(r); }); }
          catch (e) { store.transaction.abort(); }
        };
      }
      store.put({k:pending,v:intent});
    });
    var saved = await archiveTxn('readonly',function (store) { return store.get(pending); });
    if (!saved || JSON.stringify(saved.v) !== JSON.stringify(intent)) throw Error('The local recovery record could not be verified. Nothing was moved.');
    if (prefix) {
      var read = await archiveTxn('readonly',function (store) { return store.getAll(archiveRange(prefix)); });
      function value(r) { return r.k===prefix+'summary' ? JSON.stringify([r.v.id,r.v.counts]) : JSON.stringify(r.v); }
      var exact = new Map(read.map(function (r) { return [r.k,value(r)]; }));
      if (exact.size !== rows.length || rows.some(function (r) { return exact.get(r.k) !== value(r); })) throw Error('The device-only copy could not be verified. Nothing was moved.');
    }
    guard();
  }
  function journal() {
    var owner = archiveOwner();
    if (!owner) return Promise.resolve();
    return archiveTxn('readonly',function (store) { return store.get(journalKey(owner)); }).then(function (row) { return row?.v; });
  }
  async function finishJournal(intent) {
    if (archiveOwner() !== intent.owner) return;
    await archiveTxn('readwrite',function (store) {
      var key = journalKey(intent.owner), read = store.get(key);
      read.onsuccess = function () { if (read.result?.v.id === intent.id) store.delete(key); };
    });
  }
  function installedInventory(records) {
    return records.map(function (r) { return [r.key,r.revs.od]; });
  }
  function knownInstalled(snapshot, intent) {
    return snapshot.queue.length === 0 && snapshot.meta.every(function (r) {
      return r.k === 'account.od';
    }) && snapshot.files.every(function (r) {
      return r.v === 1 && r.sv?.od === 1 && !r.dirty && !r.deleted && !r.conflict && !r.uploading;
    }) && JSON.stringify(installedInventory(snapshot.files)) === JSON.stringify(intent.inventory);
  }
  async function installCloudFirst(intent, expected, records, account, guard) {
    var db = await open();
    return new Promise(function (resolve,reject) {
      var tx = transaction(db,['files','queue','meta'],'readwrite',{durability:'strict'});
      var fs = tx.objectStore('files'), qs = tx.objectStore('queue'), ms = tx.objectStore('meta');
      var fileRead = fs.getAll(), audioRead = qs.getAll(), pending = ms.get(firstSyncKey), count = 4, problem, meta;
      function ready() {
        if (--count) return;
        try {
          var current = {files:fileRead.result.filter(function (r) { return r.key !== enrollmentFence; }),queue:audioRead.result,meta:meta};
          if (tx.durability !== 'strict' || pending.result && pending.result.v.id !== intent.id || JSON.stringify(current) !== expected) {
            throw Error('This device changed during the check. The original files were kept. Try again.');
          }
          guard();
          fs.clear(); qs.clear(); meta.forEach(function (row) { ms.delete(row.k); });
          records.forEach(function (r) { fs.add(r); });
          // A legacy app recognizes this as a local tombstone and refuses to
          // issue a first enrollment. No ready card/receipt precedes installation.
          fs.put({key:enrollmentFence,path:enrollmentFence,content:'',v:1,dirty:false,deleted:true,revs:{},sv:{},uploading:'device-first-download-hold'});
          ms.put({k:'account.od',v:account});
          ms.put({k:firstSyncKey,v:intent});
          guard();
        } catch (e) { problem=e; tx.abort(); }
      }
      fileRead.onsuccess = audioRead.onsuccess = pending.onsuccess = ready;
      readWorkspaceMeta(ms,function (rows) { meta=rows; ready(); });
      tx.oncomplete=resolve;
      tx.onabort=function () { reject(problem || tx.error || Error('The OneDrive workspace was not saved. Existing data was kept.')); };
    });
  }
  async function completeCloudFirst(intent, expected, guard) {
    var db=await open();
    return new Promise(function (resolve,reject) {
      var tx=transaction(db,['files','queue','meta'],'readwrite',{durability:'strict'});
      var fs=tx.objectStore('files'), qs=tx.objectStore('queue'), ms=tx.objectStore('meta');
      var files=fs.getAll(), queue=qs.getAll(), pending=ms.get(firstSyncKey), count=4, problem, meta;
      function ready() {
        if (--count) return;
        try {
          var all=files.result, snapshot={files:all.filter(function (r) { return r.key!==enrollmentFence; }),queue:queue.result,meta:meta};
          if (tx.durability!=='strict' || JSON.stringify(pending.result?.v)!==JSON.stringify(intent) ||
              !all.some(function (r) { return r.key===enrollmentFence && r.deleted; }) || !knownInstalled(snapshot,intent) || JSON.stringify(snapshot)!==expected) {
            throw Error('Files changed during setup. They are still on this device. Upload is paused.');
          }
          guard();
          var receipt=intent.restorePlan?.length?JSON.stringify(JSON.parse(intent.scope).concat([['returning-restore',1]])):intent.scope;
          ms.put({k:'device.enrolled.'+intent.id,v:receipt});
          ms.put({k:'device.cloudFirstComplete.'+intent.id,v:{scope:intent.scope,former:intent.former}});
          for (var item of intent.restorePlan || []) {
            var base=snapshot.files.find(function (r) {return r.key===item.key;});
            if (item.kind==='new' ? !!base : !base || base.path!==item.path || base.content!==item.baseText || base.revs?.od!==item.baseRev)
              throw Error('A OneDrive note changed. Upload is still paused.');
            var pendingKey='rejoin.restore.'+intent.id+'.'+item.key;
            ms.add({k:pendingKey,v:Object.assign({},item,{pendingKey:pendingKey,scope:intent.scope,root:intent.reviewRoot,device:intent.id})});
          }
          ms.delete(firstSyncKey);
          fs.delete(enrollmentFence);
          guard();
        } catch (e) { problem=e; tx.abort(); }
      }
      files.onsuccess=queue.onsuccess=pending.onsuccess=ready;
      readWorkspaceMeta(ms,function (rows) { meta=rows; ready(); });
      tx.oncomplete=resolve;
      tx.onabort=function () { reject(problem || tx.error || Error('Could not finish device setup. Upload is still paused.')); };
    });
  }
  async function markReturningRestoreAttempt(item, guard) {
    var db=await open();
    return new Promise(function (resolve,reject) {
      var tx=transaction(db,['meta'],'readwrite',{durability:'strict'}), meta=tx.objectStore('meta'), row=meta.get(item.pendingKey), saved, why;
      row.onsuccess=function () {
        try {
          if (tx.durability!=='strict' || JSON.stringify(row.result?.v)!==JSON.stringify(item)) throw Error('The restore plan changed. Nothing was sent.');
          guard();
          saved=Object.assign({},item,{attempted:true});meta.put({k:item.pendingKey,v:saved});
        } catch (e) {why=e;tx.abort();}
      };
      tx.oncomplete=function () {resolve(saved);};
      tx.onabort=function () {reject(why || tx.error || Error('Could not pin the selected restore. Nothing was sent.'));};
    });
  }
  async function completeReturningRestore(item, next, guard) {
    var db=await open();
    return new Promise(function (resolve,reject) {
      var tx=transaction(db,['files','meta'],'readwrite',{durability:'strict'}), files=tx.objectStore('files'), meta=tx.objectStore('meta'), why;
      var row=files.get(item.key), pending=meta.get(item.pendingKey), waiting=2;
      function ready() {
        if (--waiting) return;
        try {
          var old=row.result;
          guard();
          var fresh=item.kind==='new';
          if (tx.durability!=='strict' || JSON.stringify(pending.result?.v)!==JSON.stringify(item) ||
              (fresh ? !!old : !old || old.path!==item.path || old.deleted || old.dirty || old.uploading || old.conflict ||
               old.detached?.length || old.content!==item.baseText || old.revs?.od!==item.baseRev))
            throw Error('The device copy changed. The restore remains pending.');
          var v=old ? old.v+1 : 1;
          var saved=Object.assign({},old,{key:item.key,path:item.path,content:item.text,v:v,revs:{od:next.rev},sv:{od:v},pulled:next.modified,dirty:false,deleted:false});
          if (fresh) files.add(saved); else files.put(saved);
          meta.delete(item.pendingKey);
          guard();
        } catch (e) { why=e; tx.abort(); }
      }
      row.onsuccess=pending.onsuccess=ready;
      tx.oncomplete=resolve;
      tx.onabort=function () { reject(why || tx.error || Error('Could not confirm the local restore.')); };
    });
  }
  async function localArchives() {
    var owner=archiveOwner();
    if (!owner) return [];
    var prefix=ownerArchives(owner), keys=await archiveTxn('readonly',function (s) { return s.getAllKeys(archiveRange(prefix)); });
    var rows=await Promise.all(keys.filter(function (k) { return /^[a-f0-9]{32}\.summary$/.test(k.slice(prefix.length)); }).map(function (k) {
      return archiveTxn('readonly',function (s) { return s.get(k); });
    }));
    return archiveOwner()===owner ? rows.filter(Boolean).map(function (r) { return r.v; }) : [];
  }
  async function localArchive(id) {
    if (!/^[a-f0-9]{32}$/.test(id)) throw Error('Invalid archive.');
    var owner=archiveOwner();
    if (!owner) throw Error('Verify your OneDrive sign-in before opening a local archive.');
    var prefix=ownerArchives(owner)+id+'.';
    var rows=await archiveTxn('readonly',function (s) { return s.getAll(archiveRange(prefix)); });
    if (archiveOwner()!==owner) throw Error('The OneDrive sign-in changed.');
    return rows.map(function (r) { return {kind:r.k.slice(prefix.length).split('.')[0],value:r.v}; });
  }

  var catalogPending='generation.catalog.pending', restoreDone='generation.sync.restore';
  function watchedGenerationMeta(k) {
    return k==='generation.cloud-first'||k===restoreDone||k==='generation.retirement.pending'||
      /^(?:purge\.|deviceDelete\.|cloudDelete\.|outline\.recovery\.|rejoin\.restore\.|guard\.|imported\.|backup\.|replace\.)/.test(k);
  }
  async function generationSyncState(commit,guard) {
    if(!scopeCurrent||commit&&typeof guard!=='function') throw Error('The selected workspace is not verified.');
    var db=await open();
    return new Promise(function (resolve,reject) {
      var tx=transaction(db,['files','queue','meta'],commit?'readwrite':'readonly',commit?{durability:'strict'}:undefined), problem,result;
      var files=tx.objectStore('files'), meta=tx.objectStore('meta');
      var queue=tx.objectStore('queue'), rows=files.getAll(), jobs=queue.getAll(), info=meta.getAll(), n=3;
      function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
      function ready() {
        if(--n) return;
        try {
          var state={files:rows.result,queue:jobs.result,meta:info.result.filter(function (r) {return watchedGenerationMeta(r.k);})};
          var pending=info.result.find(function (r) {return r.k===catalogPending;})?.v??null;
          if(!commit) {result={state:state,pending:pending};return;}
          if(tx.durability!=='strict'||!workspaceCurrent()||guard()!==true||!same(commit.before,state)||!same(commit.pending,pending)||
            !Array.isArray(commit.rows)||commit.rows.some(function (r) {return !r?.path||r.key!==keyOf(r.path)||!r.revs?.od||r.dirty!==false||r.deleted!==false;}))
            throw Error('The local device changed. No generation sync results were installed.');
          var remove=commit.queue||[];
          if(!Array.isArray(remove)||new Set(remove).size!==remove.length||!remove.every(function (id) {return jobs.result.some(function (r) {return r.id===id;});}))throw Error('The exact recording queue changed.');
          if(commit.collision) {
            var copy=commit.collision, kept=commit.rows[0];
            if(pending||commit.rows.length!==1||remove.length||commit.restored||typeof copy.content!=='string'||copy.key===kept.key||
              !/^\/nodes\/[A-Za-z0-9_-]{12}\.json$/.test(copy.path)||keyOf(copy.path)!==copy.key||copy.dirty!==true||copy.deleted!==false||
              !/^[a-f0-9]{32}$/.test(copy.generationBirth)||state.files.some(function (r) {return r.key===copy.key;}))throw Error('Could not safely save both notes.');
            rotateWorkspace(); // Fence old editors while the exact files transaction owns the write lock.
            files.add(copy);
          }
          commit.rows.forEach(function (r) {files.put(r);});
          remove.forEach(function (id) {queue.delete(id);});
          if(commit.restored) meta.put({k:restoreDone,v:commit.restored});
          if(pending)meta.delete(catalogPending);
          if(!workspaceCurrent()||guard()!==true)throw Error('The selected workspace changed.');
        } catch(e) {problem=e;tx.abort();}
      }
      rows.onsuccess=jobs.onsuccess=info.onsuccess=ready;
      tx.oncomplete=function () {resolve(result);};
      tx.onabort=function () {reject(problem||tx.error||Error('Generation sync did not finish on this device.'));};
    });
  }

  async function queueGenerationRecording(id,data,fresh) {
    if(!scopeCurrent||typeof id!=='string'||!/^[A-Za-z0-9_-]{12}$/.test(id)||typeof data!=='string'||!data.startsWith('data:'))throw Error('The recording workspace was not verified.');
    var db=await open();
    return new Promise(function (resolve,reject) {
      var tx=transaction(db,['files','queue'],'readwrite',{durability:'strict'}), files=tx.objectStore('files'), problem;
      var base=files.get(keyOf('/records/'+id+'.webm')), owner=files.get(keyOf('/nodes/'+id+'.json')), left=2;
      function ready() {
        if(--left)return;
        try {
          if(tx.durability!=='strict'||!workspaceCurrent())throw Error('The exact recording could not be saved on this device.');
          tx.objectStore('queue').add({nid:id,data:data,generation:generationScope,base:base.result?.revs?.od||null,owner:owner.result?.revs?.od||null,fresh:fresh===true&&!owner.result});
        } catch(e) {problem=e;tx.abort();}
      }
      base.onsuccess=owner.onsuccess=ready;
      tx.oncomplete=resolve;tx.onabort=function () {reject(problem||tx.error||Error('The recording queue did not commit.'));};
    });
  }

  var store = {
    generationSyncState: generationSyncState,
    queueGenerationRecording: queueGenerationRecording,
    workspaceKey: workspaceKey,
    workspaceCurrent: workspaceCurrent,
    rotateWorkspace: rotateWorkspace,
    cloudStartSnapshot: cloudStartSnapshot,
    prepareCloudFirst: prepareCloudFirst,
    installCloudFirst: installCloudFirst,
    /* Strict transactional application of exact, independently verified current generation proof. */
    applyGenerationPurge: async function (expected,guard) {
      if(!scopeCurrent||typeof guard!=='function'||!expected||JSON.stringify([expected.account,expected.root,expected.epoch])!==JSON.stringify(generationScope)||typeof expected.device!=='string'||!/^[a-f0-9]{32}$/.test(expected.device)||
        typeof expected.epoch!=='string'||!/^[a-f0-9]{32}$/.test(expected.epoch)||typeof expected.root!=='string'||!expected.root||
        typeof expected.account!=='string'||!expected.account||!['applied','verified-absent'].includes(expected.outcome)||
        ![expected.origin,expected.subject].every(function (x) {return typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);})||
        !Array.isArray(expected.components)||!expected.components.length||expected.components.length>10000||!Array.isArray(expected.ownerIds)||!expected.ownerIds.length)
        throw Error('The exact deletion proof was not prepared.');
      function pathCheck(p) {return typeof p==='string'&&p===keyOf(p)&&p.startsWith('/')&&!/\/\.\.?(?:\/|$)|\/\//.test(p)&&(/\.json$/.test(p)||/^\/records\/[\w-]+\.webm$/.test(p));}
      var pinned=JSON.parse(JSON.stringify(expected)), paths=pinned.components.map(function (v) {return v?.path;});
      if(!paths.every(pathCheck)||new Set(paths).size!==paths.length||!pinned.ownerIds.every(function (x) {return typeof x==='string'&&!!x;})||
        pinned.components.some(function (row) {return !Object.prototype.hasOwnProperty.call(row,'before')||row.before!==null&&row.before.path?.toLowerCase()!==row.path;})||
        (pinned.repeat===true?!pinned.components.every(function (r) {return r.before===null;}):
        (pinned.outcome==='verified-absent')!==pinned.components.every(function (r) {return r.before===null;})))
        throw Error('The exact deletion component set is not verified.');
      var receipt={v:2,scope:[pinned.account,pinned.root,pinned.epoch],device:pinned.device,subject:pinned.subject,origin:pinned.origin,outcome:pinned.outcome,
        components:paths.slice().sort()}, bytes=new TextEncoder().encode(JSON.stringify(receipt));
      var digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),function (n) {return ('0'+n.toString(16)).slice(-2);}).join('');
      var k='generation.applied.'+pinned.device+'.'+pinned.subject, db=await open(), ownerIds=new Set(pinned.ownerIds);
      return new Promise(function (resolve,reject) {
        var tx=transaction(db,['files','queue','meta'],'readwrite',{durability:'strict'}), fail;
        var files=tx.objectStore('files'), meta=tx.objectStore('meta'), queue=tx.objectStore('queue');
        var rows=paths.map(function (path) {return files.get(path);}), jobs=queue.openCursor(), proof=meta.get(k), intents=meta.getAll(), count=rows.length+3;
        function ready() {
          if(--count) return;
          try {
            if(tx.durability!=='strict'||!workspaceCurrent()||guard(pinned)!==true||intents.result.some(function (row) {
              return /^(?:rejoin\.restore\.|purge\.|deviceDelete\.|cloudDelete\.|outline\.recovery\.)/.test(row.k) ||
                row.k==='generation.catalog.pending'||row.k==='generation.coordinator.pending'||row.k==='generation.retirement.pending'||row.k==='generation.purge.pending'&&(row.v?.phase!=='closing'||
                  row.v.selection?.subject!==pinned.subject||row.v.selection?.origin?.digest!==pinned.origin||
                  row.v.basis?.scope?.[4]!==pinned.device||!pinned.binding||row.v.terminal?.digest!==pinned.binding)||
                row.k==='generation.cloud-first'&&row.v?.rejoin?.restore?.length&&
                !intents.result.some(function (it) {return it.k==='generation.sync.restore'&&it.v?.device===pinned.device;});
            })) throw Error('There is pending device work. The deletion proof was not written.');
            if(proof.result) {
              if(rows.some(function (row) {return !!row.result;})||proof.result.v?.digest!==digest||JSON.stringify(proof.result.v?.receipt)!==JSON.stringify(receipt))
                throw Error('The exact existing purge proof or local data changed.');
              return;
            }
            if(pinned.repeat===true)throw Error('The original local purge receipt is missing.');
            for(var i=0;i<rows.length;i++) if(JSON.stringify(norm(rows[i].result)??null)!==JSON.stringify(pinned.components[i].before))
              throw Error('A local deletion component changed. Nothing was removed.');
            paths.forEach(function (p) {files.delete(p);});
            meta.add({k:k,v:{receipt:receipt,digest:digest}});
            if(!workspaceCurrent()||guard(pinned)!==true) throw Error('The generation changed. Nothing was removed.');
          } catch(e) {fail=e;tx.abort();}
        }
        rows.forEach(function (r) {r.onsuccess=ready;});proof.onsuccess=intents.onsuccess=ready;
        jobs.onsuccess=function () {
          var row=jobs.result;
          if(!row) ready();
          else if(ownerIds.has(row.value.nid)||ownerIds.has(row.value.id)) {fail=Error('A pending recording was kept.');tx.abort();}
          else row.continue();
        };
        tx.oncomplete=function () {resolve({receipt:receipt,digest:digest});};
        tx.onabort=function () {reject(fail||tx.error||Error('The exact local deletion was not applied.'));};
      });
    },
    installGenerationCloudFirst: async function (marker,records,guard) {
      if(!scopeCurrent||typeof guard!=='function'||marker?.v!==1||marker.uploads!==false||JSON.stringify([marker.account,marker.root,marker.epoch])!==JSON.stringify(generationScope)||!Array.isArray(records)||!records.length ||
        !Array.isArray(marker.inventory)||JSON.stringify(marker.inventory)!==JSON.stringify(records.map(function (r) {return [r?.path,r?.revs?.od];})) ||
        new Set(records.map(function (r) {return r?.key;})).size!==records.length || records.some(function (r) {
          return typeof r?.path!=='string'||r.key!==keyOf(r.path)||typeof r.content!=='string'||r.dirty!==false||r.deleted!==false||r.v!==1||r.sv?.od!==1||!r.revs?.od;
        })) throw Error('An exact separate OneDrive workspace is required.');
      var db=await open();
      return new Promise(function (resolve,reject) {
        var tx=transaction(db,['files','queue','meta'],'readwrite',{durability:'strict'}), problem;
        var files=tx.objectStore('files'), meta=tx.objectStore('meta'), queue=tx.objectStore('queue');
        var old=files.getAll(), jobs=queue.count(), hints=meta.getAll(), count=3, k='generation.cloud-first';
        function ready() {
          if(--count) return;
          try {
            if(tx.durability!=='strict'||guard()!==true||!workspaceCurrent()) throw Error('The separate OneDrive workspace changed.');
            var other=hints.result.filter(function (entry) {
              return entry.k!=='generation.activation.pending'||entry.v?.phase!=='confirmed'||
                JSON.stringify(entry.v.pointer)!==JSON.stringify([marker.pointerId,marker.pointer])||
                JSON.stringify([entry.v.intent?.[0]?.account,entry.v.intent?.[0]?.root,entry.v.intent?.[0]?.epoch])!==JSON.stringify(generationScope);
            });
            if(jobs.result||old.result.length||other.length) {
              if(!jobs.result&&other.length===1&&other[0].k===k&&JSON.stringify(other[0].v)===JSON.stringify(marker)&&
                 JSON.stringify(old.result)===JSON.stringify(records)) return;
              throw Error('The separate device workspace already has data. Nothing was replaced.');
            }
            records.forEach(function (record) {files.add(record);});
            meta.add({k:k,v:marker});
            if(guard()!==true||!workspaceCurrent()) throw Error('The separate OneDrive workspace changed.');
          } catch(e) {problem=e;tx.abort();}
        }
        old.onsuccess=jobs.onsuccess=hints.onsuccess=ready;
        tx.oncomplete=resolve;
        tx.onabort=function () {reject(problem||tx.error||Error('The separate OneDrive workspace was not installed.'));};
      });
    },
    knownInstalled: knownInstalled,
    archiveOwner: archiveOwner,
    cloudFirstJournal: journal,
    finishCloudFirstJournal: finishJournal,
    completeReturningRestore: completeReturningRestore,
    markReturningRestoreAttempt: markReturningRestoreAttempt,
    completeCloudFirst: completeCloudFirst,
    cloudFirstIntent: function () { return store.getMeta(firstSyncKey); },
    localArchives: localArchives,
    localArchive: localArchive,
    enrollmentSnapshot: enrollmentSnapshot,
    captureBackup: captureBackup,
    get: function (path) { return run('files', 'readonly', function (s) { return s.get(keyOf(path)); }).then(norm); },
    put: function (rec) {
      if (!rec || !rec.path) return Promise.reject(new Error('path required'));
      rec.key = keyOf(rec.path);
      return run('files', 'readwrite', function (s) { return s.put(rec); });
    },
    remove: function (path) {
      var key = keyOf(path);
      return run('files', 'readwrite', function (s) { return s.delete(key); });
    },
    /* All records whose path starts with prefix ('' = all). A prefix reads only that part of the store. */
    list: function (prefix) {
      var k = keyOf(prefix || '');
      var all = !k ? run('files', 'readonly', function (s) { return s.getAll(); })
        : run('files', 'readonly', function (s) { return s.getAll(IDBKeyRange.bound(k, k + '\uffff')); });
      return all.then(function (a) { return a.map(norm); });
    },
    tagSelection: tagSelection,
    mutateFile: mutateFile,
    /* Read the file, both bindings and the review entry in the same transaction as
       any row change. A concurrent tab cannot invalidate this proof before commit. */
    mutateDropboxReview: async function (path, key, decide) {
      var db = await open();
      return new Promise(function (resolve, reject) {
        var tx = transaction(db, ['files','meta'], 'readwrite', {durability:'strict'});
        var files = tx.objectStore('files'), meta = tx.objectStore('meta'), error, result;
        var reads = [files.get(keyOf(path)),meta.get(key),meta.get('account.od'),meta.get('account.dbx'),meta.get('guard.od')];
        var remaining = reads.length;
        tx.onabort = function () { reject(error || tx.error || Error('Dropbox review could not be saved.')); };
        tx.oncomplete = function () { resolve(result); };
        reads.forEach(function (request) { request.onsuccess = function () {
          if (--remaining) return;
          try {
            if (tx.durability !== 'strict') throw Error('This browser cannot safely save Dropbox review.');
            var row = norm(reads[0].result);
            result = decide(row, ...reads.slice(1).map(function (r) { return r.result?.v; }));
            if (result) { result.key = keyOf(path); files.put(result); }
          } catch (e) { error = e; tx.abort(); }
        }; });
      });
    },
    splitLine: splitLine,
    reviewTagBatch: reviewTagBatch,
    restoreTrash: function (paths, update) { return applyTrashNodes(paths, update, 'Restore stopped. No pages were restored.'); },
    softDeleteNodes: function (update, links, device) { return applyTrashNodes(links || [], update, 'Delete stopped. No selected lines moved to the Bin.', device); },
    moveOutlineNodes: moveOutlineNodes,
    rankTasks: rankTasks,
    moveOneOutlineNode: moveOneOutlineNode,
    stageTrash: stageTrash,
    finishReplicaTrash: finishReplicaTrash,
    createTaggedPair: createTaggedPair,
    addLineTag: addLineTag,
    commitImport: commitImport,
    editBackups: editBackups,
    keepImportedAudio: keepImportedAudio,
    logoutState: logoutState,
    readOutlineDrafts: function () {
      return run('meta', 'readonly', function (s) { return s.getAll(draftKeys()); }).then(function (rows) {
        return rows.map(function (row) { return row.v; });
      });
    },
    keepOutlineDraft: function (draft, allowed) {
      return editOutlineDrafts(function (meta) {
        if (!allowed()) throw new Error('The signed-in account changed.');
        meta.add({ k: draftPrefix + draft.key, v: draft });
      }, true, false);
    },
    removeOutlineDrafts: function (shouldRemove, strict) {
      return editOutlineDrafts(function (meta, rows) {
        var count = 0;
        rows.forEach(function (row) { if (shouldRemove(row.v)) { meta.delete(row.k); count++; } });
        return count;
      }, strict, true);
    },
    dirty: pendingFiles,
    counts: function () {
      return pendingFiles().then(function (files) {
        return { waiting: files.length, conflicts: files.filter(function (r) { return !!r.conflict; }).length };
      });
    },
    dirtyCount: function () { return pendingFiles().then(function (files) { return files.length; }); },
    // Generation provider dispatch journals must survive browser/process loss.
    changeGenerationDispatch: async function (k,before,after,guard) {
      if(!scopeCurrent || !['generation.coordinator.pending','generation.retirement.pending','generation.catalog.pending','generation.weekly.pending','generation.activation.pending','generation.purge.pending','generation.rejoin.pending'].includes(k) || typeof guard!=='function')
        throw Error('Generation dispatch storage is not available.');
      var db=await open();
      return new Promise(function (resolve,reject) {
        var tx=transaction(db,['meta'],'readwrite',{durability:'strict'}), m=tx.objectStore('meta'), r=m.get(k), problem;
        r.onsuccess=function () {
          try {
            if(tx.durability!=='strict'||JSON.stringify(r.result?.v??null)!==JSON.stringify(before??null)||guard()!==true||!workspaceCurrent())
              throw Error('The exact generation dispatch journal could not be saved.');
            if(after===null) m.delete(k); else m.put({k:k,v:after});
          } catch(e) {problem=e;tx.abort();}
        };
        tx.oncomplete=function () {resolve(after);};
        tx.onabort=function () {reject(problem||tx.error||Error('The generation dispatch journal is unsettled.'));};
      });
    },
    getMeta: function (k) {
      return run('meta', 'readonly', function (s) { return s.get(k); }).then(function (r) { return r ? r.v : undefined; });
    },
    listMeta: function (prefix) {
      return run('meta', 'readonly', function (s) { return s.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff')); })
        .then(function (rows) { return rows.map(function (r) { return r.v; }).filter(Boolean); });
    },
    setMeta: function (k, v) { return run('meta', 'readwrite', function (s) { return s.put({ k: k, v: v }); }); },
    /* The operation record must survive a close before deleting a device copy or original. */
    setCloudDeleteJob: async function (k, v, guard) {
      var db = await open();
      return new Promise(function (resolve, reject) {
        var tx = transaction(db, 'meta', 'readwrite', { durability: 'strict' }), error;
        tx.oncomplete = function () { resolve(); };
        tx.onabort = function () { reject(error || tx.error || new Error('Deletion status could not be saved.')); };
        try {
          if (tx.durability !== 'strict') throw new Error('This browser cannot safely save deletion status.');
          guard(); tx.objectStore('meta').put({ k: k, v: v });
        } catch (e) { error = e; tx.abort(); }
      });
    },
    removeMeta: function (k) { return run('meta', 'readwrite', function (s) { return s.delete(k); }); },
    addQueue: function (item) { return run('queue', 'readwrite', function (s) { return s.add(item); }); },
    queueAll: function () { return run('queue', 'readonly', function (s) { return s.getAll(); }); },
    queueCount: function () { return run('queue', 'readonly', function (s) { return s.count(); }); },
    removeReviewedQueue: removeReviewedQueue,
    queueGet: function (id) { return run('queue', 'readonly', function (s) { return s.get(id); }); },
    markRecordingOffered: markRecordingOffered,
    queueRemove: function (id) { return run('queue', 'readwrite', function (s) { return s.delete(id); }); },
    /* Forget everything on this device (used by log out). */
    clear: function () {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var names = ['files', 'queue', 'meta'], t = transaction(db, names, 'readwrite');
          names.forEach(function (n) { t.objectStore(n).clear(); });
          t.oncomplete = function () { resolve(); };
          t.onerror = t.onabort = function () { reject(t.error); };
        });
      });
    },
    /* Ask once per browser profile, not on every app open. */
    persist: function () {
      if (!persistenceRequest) {
        persistenceRequest = (navigator.locks && navigator.locks.request
          ? navigator.locks.request('ultima.persistence', requestPersistence) : requestPersistence())
          .catch(function () {}).finally(function () { persistenceRequest = null; });
      }
      return persistenceRequest;
    },
    persistenceStatus: async function () {
      await persistenceRequest;
      return persisted();
    }
  };

  return store;
});
