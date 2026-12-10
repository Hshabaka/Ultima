/* Ultima device store (part 1).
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

  /* Keys of the files with changes a store has not received. It is read from the device once, then kept up to date by
     put, remove and clear below, so counting or finding the waiting files never reads every file (and image) again. */
  var dirtySet = null;
  function dirtyKeys() {
    if (!dirtySet) {
      dirtySet = run('files', 'readonly', function (s) { return s.getAll(); }).then(function (all) {
        var set = {};
        all.forEach(function (r) { if (r.dirty) set[r.key] = r.conflict ? 2 : 1; });
        return set;
      });
      dirtySet.catch(function () { dirtySet = null; });
    }
    return dirtySet;
  }
  function track(key, isDirty, inConflict) {
    if (!dirtySet) return;
    dirtySet.then(function (set) { if (isDirty) set[key] = inConflict ? 2 : 1; else delete set[key]; });
  }

  U.store = {
    get: function (path) { return run('files', 'readonly', function (s) { return s.get(keyOf(path)); }).then(norm); },
    put: function (rec) {
      if (!rec || !rec.path) return Promise.reject(new Error('path required'));
      rec.key = keyOf(rec.path);
      var key = rec.key, d = !!rec.dirty, c = !!rec.conflict;
      return run('files', 'readwrite', function (s) { return s.put(rec); }).then(function (x) { track(key, d, c); return x; });
    },
    remove: function (path) {
      var key = keyOf(path);
      return run('files', 'readwrite', function (s) { return s.delete(key); }).then(function (x) { track(key, false); return x; });
    },
    /* All records whose path starts with prefix ('' = all). A prefix reads only that part of the store. */
    list: function (prefix) {
      var k = keyOf(prefix || '');
      var all = !k ? run('files', 'readonly', function (s) { return s.getAll(); })
        : run('files', 'readonly', function (s) { return s.getAll(IDBKeyRange.bound(k, k + '\uffff')); });
      return all.then(function (a) { return a.map(norm); });
    },
    /* The records with changes a connected store has not received (edits and deletes; a file in conflict is one of them). */
    dirty: function () {
      return dirtyKeys().then(function (set) {
        var ks = Object.keys(set);
        /* All the waiting files in one transaction instead of one transaction per file. */
        return run('files', 'readonly', function (s) { return ks.map(function (key) { return s.get(key); }); })
          .then(function (a) { return (a || []).map(norm).filter(function (r) { return r && r.dirty; }); });
      });
    },
    /* { waiting, conflicts }: how many files have changes a store has not received, and how many of those are in conflict. */
    counts: function () {
      return dirtyKeys().then(function (set) {
        var ks = Object.keys(set), c = 0;
        ks.forEach(function (k) { if (set[k] === 2) c++; });
        return { waiting: ks.length, conflicts: c };
      });
    },
    /* Number of files with changes a store has not received (edits and deletes). */
    dirtyCount: function () {
      return dirtyKeys().then(function (set) { return Object.keys(set).length; });
    },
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
          t.oncomplete = function () { dirtySet = null; resolve(); };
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
