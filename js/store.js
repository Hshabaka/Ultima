/* Ultima device store (part 1).
   Everything the app keeps on this device lives in one IndexedDB database called "ultima".

   files  one record per Dropbox file:
          { key, path, content, rev, pulled, dirty, deleted, conflict, v }
          key      lower-case path (Dropbox ignores case, so we do too)
          path     the path as Dropbox spells it, relative to the app folder, e.g. "/lists/groceries.json"
          content  the file text
          rev      the Dropbox version this copy is based on (empty if it never reached Dropbox)
          pulled   Dropbox's modified time at the last pull (for display only, never used to decide)
          dirty    true while there are edits Dropbox has not received
          deleted  true while a delete has not reached Dropbox
          conflict set when Dropbox has a newer version than the one this edit started from
          v        counts edits, so a sync can tell if the user edited again while it was uploading
   queue  reserved for later (ordered list of waiting actions)
   meta   small values: the Dropbox change cursor, kept backups

   All functions return promises. Nothing here talks to Dropbox. */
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
        t.oncomplete = function () { resolve(out && 'result' in out ? out.result : undefined); };
        t.onerror = t.onabort = function () { reject(t.error); };
      });
    });
  }

  function keyOf(path) { return String(path).toLowerCase(); }

  U.store = {
    get: function (path) { return run('files', 'readonly', function (s) { return s.get(keyOf(path)); }); },
    put: function (rec) {
      if (!rec || !rec.path) return Promise.reject(new Error('path required'));
      rec.key = keyOf(rec.path);
      return run('files', 'readwrite', function (s) { return s.put(rec); });
    },
    remove: function (path) { return run('files', 'readwrite', function (s) { return s.delete(keyOf(path)); }); },
    /* All records whose path starts with prefix ('' = all). */
    list: function (prefix) {
      var k = keyOf(prefix || '');
      return run('files', 'readonly', function (s) { return s.getAll(); })
        .then(function (all) { return all.filter(function (r) { return r.key.indexOf(k) === 0; }); });
    },
    /* Number of files with edits Dropbox has not received (edits and deletes). */
    dirtyCount: function () {
      return run('files', 'readonly', function (s) { return s.getAll(); })
        .then(function (all) { return all.filter(function (r) { return r.dirty; }).length; });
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
})();
