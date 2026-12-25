// Ultima service worker.
// Rule: everything listed in files.json is stored on the device and the app opens without a connection.
// build/release_manifest.py generates the manifest and PDF list.
// PDF renderer assets are fetched only when a PDF is opened online.
// The app shell is listed once as './'; index.html requests are served that same entry,
// The browser installs this worker independently. Vendor notes are not cached;
// the license notices still travel with the PDF decoders.
// A release becomes current only when all expected assets match their SHA-256 digests.
// Assets whose digest is unchanged are copied from the previous release cache (after
// re-checking that digest), so a one-file release downloads only that file + files.json.
// After a successful install, keep the new current cache and an offline rollback.
// Web Locks can coordinate cleanup of the historical cache layout. Without them,
// an IndexedDB commit mutex retires only the fallback worker's proven commits,
// preserving active windows' shell caches, old unowned caches and all uncertain state.
// The commit lock preserves a coherent pointer. Installing workers claim
// their staging caches for older workers that still check the heartbeat.
// Recent or old, a claim alone is not a receipt for a committed cache.
// Only a cache recorded as confirmed and superseded can be retired, never
// unknown staging, legacy caches, or an active claim based on age alone.
// The confirmed current release also heals itself: if one of its entries
// is missing or no longer matches the manifest digest, the next online
// check (or a bounded 'repair' ask on reconnect, which the page sends
// even inside the full-check throttle window) downloads exactly the
// needed entries from that same version,
// verifies each SHA-256 before storing any of them, and stores them
// under the commit lock after re-checking the pointer. The pointer
// never moves for a repair, so a failed or wrong-bytes download changes
// nothing at all — surviving entries, the complete rollback and any
// still-loading install cache all stay exactly as they were.
// When a download replaced an older version, every open page hears { type: 'update-ready', v }
// and shows a notice. Nothing is posted on the first install or a repair.
'use strict';
var PREFIX = 'ult-release-v2-', META = 'ult-release-pointer-v2';
var CLAIM = 'ult-installing-';
var LEGACY = /^ultima-[a-f0-9]{10}$/;
var refreshing = null, repairing = null, lastRepairAttempt = null, currentName = null;
var REPAIR_EVERY_MS = 30 * 1000;
var PDF = ['js/vendor/pdf.min.js', 'js/vendor/pdf.worker.part1.txt',
  'js/vendor/pdf.worker.part2.txt', 'js/vendor/pdf.worker.part3.txt',
  'js/vendor/wasm/jbig2_nowasm_fallback.js', 'js/vendor/wasm/openjpeg_nowasm_fallback.js'];

function url(p) { return new URL(p, self.registration.scope).href; }

async function listing() {
  var r = await fetch(url('files.json'), { cache: 'no-store' });
  if (!r.ok) throw new Error('files.json ' + r.status);
  var list = await r.json();
  if (!/^[a-f0-9]{10}$/.test(list.v) || !Array.isArray(list.files) || !list.sha256) throw new Error('Invalid release manifest');
  if (!list.files.includes('./')) throw new Error('Missing app shell');
  if (!list.files.every(function (f) { return typeof f === 'string' && (f === './' || /^[\w.-]+(?:\/[\w.-]+)*$/.test(f)) && url(f).startsWith(self.registration.scope) && /^[a-f0-9]{64}$/.test(list.sha256[f]); })) throw new Error('Invalid release entry');
  if (list.pdf !== undefined && (!Array.isArray(list.pdf) || list.pdf.length !== PDF.length ||
      !PDF.every(function (f) { return list.pdf.includes(f) && !list.files.includes(f) && /^[a-f0-9]{64}$/.test(list.sha256[f]); }))) {
    throw new Error('Invalid PDF asset group');
  }
  return list;
}

async function digestHex(response) {
  var digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
  return Array.from(digest, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

async function putVerified(cache, path, expected, previous) {
  /* Reuse the previous release's copy when it already matches the new
     manifest digest; a missing/damaged entry (or any copy error) falls
     through to a download, so reuse can never smuggle in wrong bytes. */
  if (previous) {
    try {
      var hit = await previous.match(url(path));
      if (hit && await digestHex(hit.clone()) === expected) {
        await cache.put(url(path), hit);
        return;
      }
    } catch (e) { /* fall through to download */ }
  }
  var response = await fetch(url(path), { cache: 'reload', redirect: 'error' });
  if (!response.ok) throw new Error(path + ' ' + response.status);
  if (await digestHex(response.clone()) !== expected) throw new Error('Release file changed: ' + path);
  await cache.put(url(path), response);
}

/* A loading install claims its staging cache before creating it and
   refreshes the heartbeat after every batch for older workers which
   still use one. The claim is best-effort: if it cannot be written, the
   commit-time pointer/cache re-check below is the backstop that keeps
   the pointer from ever naming a missing cache. */
async function claim(name) {
  try {
    var held = await caches.open(CLAIM + name);
    await held.put(url('__installing__'), new Response(String(Date.now())));
  } catch (e) { /* commit re-check still protects the pointer */ }
}

function commitLocks() {
  var locks = self.navigator && self.navigator.locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

/* The no-Web-Locks worker uses a separate, origin-scoped IndexedDB
   transaction as a mutex. Only the short local commit/cleanup is inside
   it, never network downloads. An ended worker releases its transaction.
   If we cannot establish a mutex, keep caches rather than guessing. */
function fallbackDatabase() {
  return new Promise(function (resolve) {
    try {
      var open = indexedDB.open('ultima-offline-commit-v1:' + self.registration.scope, 1), blocked = false;
      open.onupgradeneeded = function () { open.result.createObjectStore('gate'); };
      open.onsuccess = function () { if (blocked) open.result.close(); else resolve(open.result); };
      open.onerror = function () { resolve(null); };
      open.onblocked = function () { blocked = true; resolve(null); };
    } catch (e) { resolve(null); }
  });
}
function withFallbackCommit(db, work) {
  return new Promise(function (resolve, reject) {
    var tx;
    try { tx = db.transaction('gate', 'readwrite'); }
    catch (e) { db.close(); reject(e); return; }
    var gate = tx.objectStore('gate'), began = false, finished = false, result, error;
    function keepAlive() {
      gate.get('commit').onsuccess = function () {
        if (finished) return;
        keepAlive();
        if (began) return;
        began = true;
        Promise.resolve().then(function () { return work(); }).then(function (value) {
          result = value; finished = true;
        }, function (e) { error = e; finished = true; });
      };
    }
    tx.oncomplete = function () { db.close(); if (error) reject(error); else resolve(result); };
    tx.onabort = function () { db.close(); reject(error || tx.error || new Error('The cache commit could not be coordinated.')); };
    keepAlive();
  });
}

function fallbackName(name) {
  return /^ult-release-v2-[a-f0-9]{10}-[0-9]+-c09f-[a-f0-9-]{36}$/.test(name);
}
var FALLBACK_LEGACY = '__fallback-legacy-windows-v1__';
var FALLBACK_CLIENTS = '__fallback-client-v1__/', FALLBACK_PIN_GRACE = 5 * 60 * 1000;
function fallbackClientKey(id) { return url(FALLBACK_CLIENTS + encodeURIComponent(id)); }
/* A navigation records the exact shell it uses under the commit mutex.
   Unclassified pre-upgrade windows keep the conservative retirement hold. */
async function fallbackNavigation(req, u, id) {
  var db = await fallbackDatabase();
  if (!db) return null;
  return withFallbackCommit(db, async function () {
    var pointer = await caches.open(META);
    var identified = await pointer.match(url('__current-release__'));
    var name = identified && await identified.text();
    if (!name || !name.startsWith(PREFIX)) return null;
    var index = u.origin + u.pathname === url('index.html');
    var hit = await caches.match(index ? url('./') : req, { cacheName: name, ignoreSearch: true });
    if (hit) await pointer.put(fallbackClientKey(id),
      new Response(JSON.stringify({ cache: name, at: Date.now() }))).catch(function () {});
    return hit;
  });
}
/* Before the very first owned release is selected, current windows can
   only have loaded older, unowned shells. Keeping all unowned caches lets
   those exact windows stay open without retaining every new owned release.
   If any other owned cache exists, do not infer migration history. */
async function fallbackMigration(pointer, name, previousName) {
  var key = url(FALLBACK_LEGACY);
  if (await pointer.match(key) || fallbackName(previousName || '')) return;
  if ((await caches.keys()).some(function (k) { return k !== name && fallbackName(k); })) return;
  var pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  var ids = pages.filter(function (p) { return p.url.startsWith(self.registration.scope); })
    .map(function (p) { return fallbackClientKey(p.id); });
  await pointer.put(key, new Response(JSON.stringify(ids)));
}
function validReceipt(entry) {
  return entry && typeof entry.name === 'string' && Array.isArray(entry.files) &&
    entry.files.includes('./') && entry.sha256 && entry.files.every(function (f) {
      return typeof f === 'string' && (f === './' || /^[\w.-]+(?:\/[\w.-]+)*$/.test(f)) &&
        url(f).startsWith(self.registration.scope) && /^[a-f0-9]{64}$/.test(entry.sha256[f]);
    });
}
async function completeAccordingToReceipt(entry) {
  for (var file of entry.files) {
    var hit = await caches.match(url(file), { cacheName: entry.name });
    if (!hit || await digestHex(hit) !== entry.sha256[file]) return false;
  }
  return true;
}
/* Only a previously confirmed fallback release can be retired here.
   Legacy, older-worker and unfinished caches are never classified by age.
   Keep a proven window's shell without pinning every release after it.
   An unclassified window defers retirement, and a brief pin grace covers
   a navigation which has not yet been exposed by clients.matchAll().
   Keep the newest fully verified rollback even if a newer one is damaged. */
async function fallbackCleanup(pointer, key, name, previousName, list) {
  var path = url('__fallback-confirmed-v1__'), old = [];
  try {
    var stored = await pointer.match(path);
    if (stored) {
      old = JSON.parse(await stored.text());
      if (!Array.isArray(old)) return;
      old = old.filter(function (e) {
        return validReceipt(e) && fallbackName(e.name);
      });
    }
    var current = { name: name, files: list.files, sha256: list.sha256 };
    var keep = [current], rollback;
    for (var entry of old) {
      if (entry.name !== name && await completeAccordingToReceipt(entry)) { rollback = entry; break; }
    }
    if (rollback) keep.push(rollback);
    var pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    var present = new Set(pages.filter(function (p) {
      return p.url.startsWith(self.registration.scope);
    }).map(function (p) { return fallbackClientKey(p.id); }));
    var wasLegacy = await pointer.match(url(FALLBACK_LEGACY));
    var legacyIds = wasLegacy && await wasLegacy.json();
    var observed = new Set(Array.isArray(legacyIds) ? legacyIds.filter(function (id) { return present.has(id); }) : []);
    var pinned = new Set();
    for (var request of await pointer.keys()) {
      if (!request.url.startsWith(url(FALLBACK_CLIENTS))) continue;
      var pin = await pointer.match(request);
      var record = pin && await pin.json();
      if (!record || typeof record.cache !== 'string' || !record.cache.startsWith(PREFIX) ||
          !Number.isFinite(record.at)) continue;
      if (present.has(request.url) && await caches.has(record.cache)) observed.add(request.url);
      if (present.has(request.url) || Date.now() - record.at < FALLBACK_PIN_GRACE) pinned.add(record.cache);
      else await pointer.delete(request);
    }
    var stillCurrent = await pointer.match(key);
    if (observed.size === present.size && rollback && stillCurrent && await stillCurrent.text() === name) {
      for (var row of old) {
        if (row.name === name || row.name === rollback.name) continue;
        var latest = await pointer.match(key);
        if (row.name === previousName || pinned.has(row.name) || !latest || await latest.text() !== name ||
            await caches.has(CLAIM + row.name)) {
          keep.push(row); continue;
        }
        if (await caches.delete(row.name)) continue;
        if (await caches.has(row.name)) keep.push(row);
      }
    } else {
      for (var pending of old) if (!keep.some(function (x) { return x.name === pending.name; })) keep.push(pending);
    }
    await pointer.put(path, new Response(JSON.stringify(keep)));
  } catch (e) { /* Uncertain classification keeps caches, and the verified publish remains usable. */ }
}

/* Web Locks use the commit ledger, never a cache-name search as evidence
   of ownership. A prior version's known list records confirmed commits;
   its first-sight "seen" list is only historical and never authorizes
   deletion. Leave fallback-owned names, legacy caches, missing receipts,
   and all claimed staging untouched, including stale-looking claims. */
function lockedName(name) {
  return typeof name === 'string' && /^ult-release-v2-[a-f0-9]{10}-[0-9]+-[a-f0-9-]{36}$/.test(name) && !fallbackName(name);
}
async function readLockedLedger(pointer) {
  try {
    var hit = await pointer.match(url('__cleanup-ledger__'));
    var row = hit && await hit.json();
    if (row && Array.isArray(row.known)) return {
      known: row.known.filter(lockedName),
      verified: Array.isArray(row.verified) ? row.verified.filter(function (r) {
        return validReceipt(r) && lockedName(r.name);
      }) : []
    };
  } catch (e) { /* Unreadable evidence cannot authorize cleanup. */ }
  return { known: [], verified: [] };
}
async function cleanup(pointer, key, name, previousName, list) {
  try {
    var ledger = await readLockedLedger(pointer);
    var keep = new Set([name]);
    if (lockedName(previousName) && await caches.has(previousName)) keep.add(previousName);
    /* If the newest predecessor is damaged, keep the latest fully
       verifiable rollback as well. On migration, the previous confirmed
       pointer is still protected even before it has a digest receipt. */
    var rollback = null;
    for (var entry of ledger.verified) {
      if (entry.name !== name && await completeAccordingToReceipt(entry)) {
        rollback = entry.name; keep.add(rollback); break;
      }
    }
    for (var old of ledger.known) {
      if (keep.has(old) || !await caches.has(old)) continue;
      var latest = await pointer.match(key);
      if (!rollback || !latest || await latest.text() !== name || await caches.has(CLAIM + old) || !await caches.delete(old)) {
        keep.add(old);
      }
    }
    var known = Array.from(keep);
    var receipt = { name: name, files: list.files, sha256: list.sha256 };
    var verified = [receipt].concat(ledger.verified.filter(function (r) { return r.name !== name && keep.has(r.name); }));
    /* Keep the old schema readable. Do not carry its time-only ownership
       guesses forward, even when an older worker can still run. */
    await pointer.put(url('__cleanup-ledger__'), new Response(JSON.stringify({ known: known, seen: {}, verified: verified })));
  } catch (e) { /* Publication is already complete. On uncertainty keep remaining caches. */ }
}

/* Same-version self-heal for the confirmed current cache. Completeness
   is presence plus the manifest digest, so a missing or damaged entry
   is restored from the same version and nothing is considered valid
   until its SHA-256 matches. All needed entries are downloaded and
   verified before any is stored (all-or-nothing: a fetch failure or
   hash mismatch stores nothing), and the store itself runs under the
   same cross-worker commit lock as an install commit, after
   re-checking that the pointer still names this cache — if another
   worker confirmed a newer release meanwhile, the repair stands down
   and stores nothing. The pointer is never written here, no staging
   cache is created and cleanup does not run, so the rollback and any
   still-loading install (cache + claim) are untouched either way.
   Without Web Locks the pointer/cache re-check still runs immediately
   before storing; only verified bytes are ever put. */
async function repairSameVersion(list, pointer, key, name) {
  var cache = await caches.open(name), needed = [];
  for (var i = 0; i < list.files.length; i += 8) {
    var checked = await Promise.all(list.files.slice(i, i + 8).map(async function (f) {
      try {
        var hit = await cache.match(url(f));
        return hit && await digestHex(hit) === list.sha256[f] ? null : f;
      } catch (e) { return f; }
    }));
    needed = needed.concat(checked.filter(Boolean));
  }
  if (!needed.length) return name;
  var fetched = [];
  for (var j = 0; j < needed.length; j += 8) {
    var batch = await Promise.allSettled(needed.slice(j, j + 8).map(async function (f) {
      var response = await fetch(url(f), { cache: 'reload', redirect: 'error' });
      if (!response.ok) throw new Error(f + ' ' + response.status);
      if (await digestHex(response.clone()) !== list.sha256[f]) {
        throw new Error('Release file changed: ' + f);
      }
      return [f, response];
    }));
    var failed = batch.find(function (r) { return r.status === 'rejected'; });
    if (failed) throw failed.reason;  /* nothing stored yet */
    fetched = fetched.concat(batch.map(function (r) { return r.value; }));
  }
  async function store() {
    var confirmed = await pointer.match(key);
    var confirmedName = confirmed ? await confirmed.text() : null;
    if (confirmedName !== name) return confirmedName;  /* superseded: stand down */
    if (!await caches.has(name)) return confirmedName;  /* never recreate a removed cache */
    for (var k = 0; k < fetched.length; k++) await cache.put(url(fetched[k][0]), fetched[k][1]);
    return name;
  }
  var locks = commitLocks();
  return locks ? locks.request(META + '-commit', store) : store();
}

/* Bounded reconnect repair, separate from the full update check: it
   fetches only files.json plus any missing/damaged entries, and only
   when the manifest still names the version already confirmed. A
   newer manifest is left for the next full check (its throttle is
   unchanged), nothing is installed here and no notice is posted.
   Concurrent asks coalesce, a full check already running covers it,
   and every bounded attempt that actually starts — successful or
   failed — suppresses repeats for REPAIR_EVERY_MS across pages, so a
   tab whose reconnect arrives just after a failed attempt cannot
   start a second manifest/entry round; the next genuine reconnect
   after the interval retries. Coalesced or suppressed asks start no
   attempt and do not extend the window. A full check does not
   consume this allowance either: reconnecting right after one may
   still need to restore an entry deleted since. */
function repairCheck() {
  if (refreshing) return refreshing;
  if (repairing) return repairing;
  var now = Date.now();
  if (lastRepairAttempt !== null && now >= lastRepairAttempt && now - lastRepairAttempt < REPAIR_EVERY_MS) {
    return Promise.resolve();
  }
  lastRepairAttempt = now;
  repairing = repairOnce().finally(function () { repairing = null; });
  return repairing;
}

async function repairOnce() {
  var list = await listing(), release = PREFIX + list.v + '-';
  var pointer = await caches.open(META), key = url('__current-release__');
  var previous = await pointer.match(key), previousName = previous && await previous.text();
  if (!previousName || !previousName.startsWith(release) || !await caches.has(previousName)) {
    return;  /* first install or newer version: the full check owns it */
  }
  var serving = await repairSameVersion(list, pointer, key, previousName);
  if (serving && serving.startsWith(PREFIX) && await caches.has(serving)) currentName = serving;
}

function refresh() {
  if (!refreshing) refreshing = refreshOnce().finally(function () { refreshing = null; });
  return refreshing;
}

async function refreshOnce() {
  var locks = commitLocks(), pointer, key = url('__current-release__'), previous, previousName;
  /* On the fallback path the observed pointer must precede the manifest
     request, not its response. A slow older listing must not claim the
     already-published newer release as its starting point. */
  if (!locks) {
    pointer = await caches.open(META);
    previous = await pointer.match(key); previousName = previous && await previous.text();
  }
  var list = await listing(), release = PREFIX + list.v + '-';
  if (locks) {
    pointer = await caches.open(META);
    previous = await pointer.match(key); previousName = previous && await previous.text();
  }
  if (!locks) {
    var nowConfirmed = await pointer.match(key);
    var nowName = nowConfirmed ? await nowConfirmed.text() : null;
    if (nowName !== (previousName || null)) {
      if (nowName && nowName.startsWith(PREFIX) && await caches.has(nowName)) currentName = nowName;
      return { v: list.v, replaced: false };
    }
  }
  if (previousName && previousName.startsWith(release) && await caches.has(previousName)) {
    /* Same version already confirmed: verify it is still complete and
       heal any missing/damaged entry in place instead of assuming the
       cache's existence means every file survived. A repair is not an
       update, so replaced stays false and no notice is posted. */
    var serving = await repairSameVersion(list, pointer, key, previousName);
    if (serving && serving.startsWith(PREFIX) && await caches.has(serving)) currentName = serving;
    return { v: list.v, replaced: false };
  }
  var db = locks ? null : await fallbackDatabase();
  var old = await caches.keys();
  /* Only the pointed-to previous release is a reuse source; uncommitted
     staging caches are never read. The pointer still moves only after
     the new cache is complete (below), so a failed update leaves the
     previous release serving. */
  var previousCache = previousName && previousName.startsWith(PREFIX) && await caches.has(previousName)
    ? await caches.open(previousName) : null;
  var started = Date.now();
  var name = release + started + '-' + (db ? 'c09f-' : '') + crypto.randomUUID();
  if (locks) await claim(name);  /* claim before the staging cache exists */
  var cache;
  try {
    cache = await caches.open(name);
    for (var i = 0; i < list.files.length; i += 8) {
      var batch = await Promise.allSettled(list.files.slice(i, i + 8).map(function (f) { return putVerified(cache, f, list.sha256[f], previousCache); }));
      var failed = batch.find(function (r) { return r.status === 'rejected'; });
      if (failed) throw failed.reason;
      if (locks) await claim(name);  /* heartbeat: still loading, do not clean up */
    }
  } catch (e) {
    if (db) db.close();
    await caches.delete(name);
    await caches.delete(CLAIM + name);
    throw e;
  }
  /* A release that keeps the same PDF renderer can preserve already prepared
     offline viewing. Check every digest and never download PDF bytes here. */
  if (list.pdf && previousCache) {
    await copyablePdfAssets(previousCache, list).then(function (copies) {
      if (copies) return storePdfAssets(cache, copies);
    }).catch(function () {});
  }
  /* Commit + cleanup are one coordinated step across workers. Inside
     the lock, re-read the pointer: if another worker confirmed a
     release while this one was loading, this older install stands
     down instead of replacing it (the next check installs the newest
     manifest from that confirmed base). Also verify the staging
     cache still exists complete, so the pointer can never be set to
     a cache cleanup already removed. */
  async function commit() {
    var confirmed = await pointer.match(key);
    var confirmedName = confirmed ? await confirmed.text() : null;
    if (confirmedName !== (previousName || null)) {
      if (confirmedName && confirmedName.startsWith(PREFIX) && await caches.has(confirmedName)) {
        currentName = confirmedName;
      }
      await caches.delete(name);
      await caches.delete(CLAIM + name);
      var parts = (confirmedName || '').split('-');
      return { v: /^[a-f0-9]{10}$/.test(parts[3] || '') ? parts[3] : list.v, replaced: false };
    }
    var complete = await caches.has(name) && (await Promise.all(list.files.map(function (f) {
      return cache.match(url(f));
    }))).every(Boolean);
    if (!complete) {
      await caches.delete(name);
      await caches.delete(CLAIM + name);
      throw new Error('Release staging cache was removed before commit');
    }
    if (db) await fallbackMigration(pointer, name, previousName).catch(function () {});
    await pointer.put(key, new Response(name));  /* this is the only commit point */
    currentName = name;
    if (locks) await cleanup(pointer, key, name, previousName, list);
    else if (db) await fallbackCleanup(pointer, key, name, previousName, list);
    /* With neither mutex, allow a verified install but never retire a
       prior cache based on an uncoordinated snapshot. */
    await caches.delete(CLAIM + name);
    return { v: list.v, replaced: !!previous || old.some(function (k) { return LEGACY.test(k); }) };
  }
  return locks ? locks.request(META + '-commit', commit) : db ? withFallbackCommit(db, commit) : commit();
}

// Tell every open page that a new version is ready.
async function tell(v) {
  var cs = await self.clients.matchAll({ type: 'window' });
  cs.forEach(function (c) { c.postMessage({ type: 'update-ready', v: v }); });
}

async function check() {
  if (repairing) await repairing.catch(function () {});  /* never overlap a repair */
  var r = await refresh();
  if (r.replaced) await tell(r.v);
}

// A version downloaded while this worker was installing is announced on activate.
var pending = null;

// Never pick an uncommitted staging cache. During migration, an old release can keep serving offline.
async function current() {
  if (!commitLocks()) currentName = null;
  if (!currentName) {
    var last = await (await caches.open(META)).match(url('__current-release__'));
    if (last) {
      var selected = await last.text();
      if (selected.startsWith(PREFIX) && await caches.has(selected)) currentName = selected;
    }
    if (!currentName) {
      var found = (await caches.keys()).filter(function (k) { return LEGACY.test(k); }).reverse();
      for (var key of found) {
        var old = await caches.open(key);
        if (await old.match(url('./')) && await old.match(url('index.html')) && await old.match(url('js/app.js'))) return old;
      }
    }
  }
  if (!currentName) return null;
  if (commitLocks()) return caches.open(currentName);
  var name = currentName;
  /* Never recreate a retired name by opening a missing Cache object. */
  return { match: function (req, opts) { return caches.match(req, Object.assign({}, opts, { cacheName: name })); } };
}

self.addEventListener('install', function (e) {
  e.waitUntil(refresh().then(function (r) { if (r && r.replaced) pending = r.v; })
    .catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(self.clients.claim().then(function () {
    if (pending) { var v = pending; pending = null; return tell(v); }
  }));
});
/* Read only the previous release and carry the pack forward only if the
   entire set matches the new release. Preparing fresh PDFs is not startup work. */
async function copyablePdfAssets(cache, list) {
  var copies = await Promise.all(PDF.map(async function (path) {
    var response = await cache.match(url(path));
    return response && await digestHex(response.clone()) === list.sha256[path] ? [path, response] : null;
  }));
  return copies.every(Boolean) ? copies : null;
}

async function storePdfAssets(cache, copies) {
  for (var copy of copies) await cache.put(url(copy[0]), copy[1]);
}

self.addEventListener('message', function (e) {
  if (e.data === 'check') e.waitUntil(check().catch(function () {}));
  if (e.data === 'repair') e.waitUntil(repairCheck().catch(function () {}));

});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  if (e.action === 'dismiss') {
    /* Seen: remember it on this device (the page reads this cache), do not open the app. */
    var dk = e.notification.data && e.notification.data.key;
    if (dk) e.waitUntil(caches.open('dismiss-v1').then(function (c) { return c.put(new Request(self.registration.scope + '__dismiss/' + encodeURIComponent(dk)), new Response('1')); }));
    return;
  }
  var target = e.notification.data && e.notification.data.url;
  var hash = typeof target === 'string' && /^#\/p\/[\w-]+$/.test(target) ? target : '';
  var home = new URL(self.registration.scope);
  e.waitUntil((async function () {
    var cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    function shell(c) {
      var u = new URL(c.url);
      return u.origin === home.origin && (u.pathname === home.pathname || u.pathname === home.pathname + 'index.html');
    }
    var win = cs.find(function (c) { return shell(c) && new URL(c.url).hash === hash; });
    if (win) return win.focus();
    win = cs.find(shell);
    if (win) {
      try {
        var dest = new URL(win.url);
        dest.hash = hash;
        var next = await win.navigate(dest.href);
        if (next) return next.focus();
      } catch (err) { /* If the app closed meanwhile, open the link instead. */ }
    }
    home.hash = hash;
    return self.clients.openWindow(home.href);
  })());
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  var u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith((async function () {
    if (!commitLocks() && req.mode === 'navigate' && req.url.startsWith(self.registration.scope) && e.resultingClientId) {
      var navigation = await fallbackNavigation(req, u, e.resultingClientId).catch(function () { return null; });
      if (navigation) return navigation;
    }
    var cache = await current().catch(function () { return null; });
    var opts = { ignoreSearch: req.mode === 'navigate' };
    if (cache) {
      /* index.html is not precached separately: './' is the same document. */
      var hit = u.origin + u.pathname === url('index.html')
        ? await cache.match(url('./'), { ignoreSearch: true })
        : await cache.match(req, opts);
      if (hit) return hit;
    }
    try {
      var res = await fetch(req);
      return res;
    } catch (err) {
      if (req.mode === 'navigate' && cache) {
        var home = await cache.match(url('./'), { ignoreSearch: true });
        if (home) return home;
      }
      throw err;
    }
  })());
});
