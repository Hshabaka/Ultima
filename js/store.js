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
(function () {
  'use strict';
  var U = window.Ultima = window.Ultima || {};

  /* Tiny DOM helper shared by all files: el('div', 'text', 'class'). Text is always set as text, never as HTML. */
  U.el = function (tag, text, cls) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };

  var dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      var req = indexedDB.open('ultima', 1);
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
        var t = db.transaction(storeName, mode);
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
        var out = [], req = db.transaction('files', 'readonly').objectStore('files').openCursor();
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

  /* Keep the read, merge and write in one transaction, including across tabs. */
  async function mutateFile(path, update) {
    var db = await open(), key = keyOf(path);
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('files', 'readwrite'), files = tx.objectStore('files');
      var req = files.get(key), next, fail;
      req.onsuccess = function () {
        try {
          next = update(norm(req.result));
          if (next === null) files.delete(key);
          else if (next !== undefined) { next.key = key; files.put(next); }
        } catch (e) { fail = e; tx.abort(); }
      };
      tx.oncomplete = function () { resolve(next); };
      tx.onabort = function () { reject(fail || tx.error || new Error('File write aborted')); };
    });
  }

  /* Create a note and its tag data together, based on this transaction's
     current tag and sibling order. add() refuses collisions, including tombstones. */
  async function createTaggedPair(tagPath, build) {
    var db = await open();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('files', 'readwrite'), files = tx.objectStore('files');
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

  /* Count and, if asked, clear in the same transaction. Recheck the exact set reviewed
     before discarding; a new edit (including in another tab) must be reviewed again. */
  async function logoutState(reviewed) {
    var db = await open(), clear = reviewed !== undefined;
    var names = ['files', 'queue', 'meta'];
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(names, clear ? 'readwrite' : 'readonly');
      var files = tx.objectStore('files').openCursor();
      var queue = tx.objectStore('queue').getAllKeys();
      var edits = [], state, remaining = 2;
      function done() {
        if (--remaining) return;
        var key = JSON.stringify([edits, queue.result]);
        state = { edits: edits.length, recordings: queue.result.length, key: key, cleared: clear && key === reviewed };
        if (state.cleared) names.forEach(function (name) { tx.objectStore(name).clear(); });
      }
      files.onsuccess = function () {
        var c = files.result;
        if (!c) { done(); return; }
        var r = c.value;
        if (r.dirty) edits.push([c.key, r.v, r.deleted]);
        c.continue();
      };
      queue.onsuccess = done;
      tx.oncomplete = function () { resolve(state); };
      tx.onabort = function () { reject(tx.error || new Error('Storage check failed')); };
    });
  }

  U.store = {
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
    mutateFile: mutateFile,
    createTaggedPair: createTaggedPair,
    logoutState: logoutState,
    dirty: pendingFiles,
    counts: function () {
      return pendingFiles().then(function (files) {
        return { waiting: files.length, conflicts: files.filter(function (r) { return !!r.conflict; }).length };
      });
    },
    dirtyCount: function () { return pendingFiles().then(function (files) { return files.length; }); },
    getMeta: function (k) {
      return run('meta', 'readonly', function (s) { return s.get(k); }).then(function (r) { return r ? r.v : undefined; });
    },
    setMeta: function (k, v) { return run('meta', 'readwrite', function (s) { return s.put({ k: k, v: v }); }); },
    addQueue: function (item) { return run('queue', 'readwrite', function (s) { return s.add(item); }); },
    queueAll: function () { return run('queue', 'readonly', function (s) { return s.getAll(); }); },
    queueRemove: function (id) { return run('queue', 'readwrite', function (s) { return s.delete(id); }); },
    /* Forget everything on this device (used by log out). */
    clear: function () {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var names = ['files', 'queue', 'meta'], t = db.transaction(names, 'readwrite');
          names.forEach(function (n) { t.objectStore(n).clear(); });
          t.oncomplete = function () { resolve(); };
          t.onerror = t.onabort = function () { reject(t.error); };
        });
      });
    },
    /* Ask the browser not to clear our data when space is low. */
    persist: function () {
      return navigator.storage && navigator.storage.persist
        ? navigator.storage.persist().catch(function () { return false; })
        : Promise.resolve(false);
    }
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
    /* Recording type <-> file extension. Chrome/Firefox record WebM/Opus,
       Safari records MP4; the stored name and the playback type must follow
       the actual recording, never assume WebM. Legacy recordings (no type
       recorded) keep the old .webm name. */
    cleanMime: function (mime) {
      var m = String(mime || '').split(';')[0].trim().toLowerCase();
      return /^audio\/[a-z0-9][a-z0-9.+-]*$/.test(m) ? m : '';
    },
    extForMime: function (mime) {
      var m = U.blob.cleanMime(mime);
      var map = {
        'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
        'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
        'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac',
        'audio/flac': 'flac', 'audio/3gpp': '3gp', 'audio/amr': 'amr'
      };
      if (map[m]) return map[m];
      var sub = m.slice('audio/'.length).replace(/^x-/, '');
      return /^[a-z0-9]+$/.test(sub) ? sub : 'webm';
    },
    mimeForExt: function (ext) {
      var map = {
        webm: 'audio/webm', m4a: 'audio/mp4', mp4: 'audio/mp4',
        mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/opus',
        wav: 'audio/wav', aac: 'audio/aac', flac: 'audio/flac',
        '3gp': 'audio/3gpp', amr: 'audio/amr'
      };
      return map[String(ext || '').toLowerCase()] || '';
    },
    /* The MIME type a data URL declares ('' when it declares none). */
    mimeOf: function (dataUrl) {
      var m = /^data:([^;,]*)/.exec(String(dataUrl || ''));
      return m ? U.blob.cleanMime(m[1]) : '';
    },
    /* The MIME type a recording path's extension stands for. */
    mimeForPath: function (path) {
      var m = /\.([a-z0-9]+)$/i.exec(String(path || ''));
      return m ? U.blob.mimeForExt(m[1]) : '';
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
})();
