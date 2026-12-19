/* Ultima data-safety guard: the pure decisions behind sync's circuit breakers.
   No store, no network, no DOM here, so build/guard.test.mjs can test every rule directly.
   sync.js owns the state (bound account and paused guard per store, in the device store meta)
   and the dialogs; this module only answers three questions:
     1. Is the signed-in account the account this store was bound to?
     2. Would this pull delete so much at once that a person must confirm it first?
     3. Which conflict backups are still inside their keeping window? */
(function () {
  'use strict';
  var U = window.Ultima;

  /* A pull that would delete more than 10 known files and more than a fifth of everything
     the store is known to hold stops for explicit confirmation. Both halves matter:
     11 deletions in a 1,000-file store is routine. A small library still stops if at
     least two known live files would be removed and they are more than half. The
     separate empty-folder guard still takes priority over both checks. */
  var MASS_MIN = 10, MASS_SHARE = 0.2;
  var BACKUP_MS = 5 * 864e5;                 /* conflict backups are kept 5 days, as the dialog promises */

  function normEmail(e) { return String(e || '').trim().toLowerCase(); }
  function normId(id) { return String(id || '').trim(); }

  /* An identity is { id, email, name }: id is the provider's stable account id when the
     provider gives one (Dropbox account_id, Microsoft oid), email is the fallback for
     sessions saved before ids were recorded. Either one alone identifies an account. */
  function knownIdentity(a) { return !!a && !!(normId(a.id) || normEmail(a.email)); }

  /* bound = the identity recorded for this store (null when never bound),
     current = the identity signed in now (null when the provider gave neither id nor email).
     -> 'unbound' (nothing recorded yet), 'ok', 'mismatch', or 'unknown' (bound, but the
        current sign-in cannot be identified, so it cannot be verified as the same account).
     Ids decide when both sides have one; email only decides when an id is missing on a side,
     so recording an id later for the same account never reads as a different account. */
  function compareIdentity(bound, current) {
    if (!knownIdentity(bound)) return 'unbound';
    if (!knownIdentity(current)) return 'unknown';
    var bid = normId(bound.id), cid = normId(current.id);
    if (bid && cid) return bid === cid ? 'ok' : 'mismatch';
    var be = normEmail(bound.email), ce = normEmail(current.email);
    if (be && ce) return be === ce ? 'ok' : 'mismatch';
    return 'unknown';
  }

  /* The identity to record after a verified pull: the current one, keeping any field the
     current sign-in did not supply (an email-only session must not erase a recorded id). */
  function mergeIdentity(bound, current) {
    if (!knownIdentity(current)) return bound || null;
    return {
      id: normId(current.id) || normId(bound && bound.id),
      email: normEmail(current.email) || normEmail(bound && bound.email),
      name: String(current.name || (bound && bound.name) || '')
    };
  }

  /* Would applying this pull delete too much at once?
     full         the listing claims to be the whole app folder (not a delta)
     listed       files the listing shows
     known        live files this store is known to hold (recorded revs)
     deletingPaths live known files this pull would delete here
     approvedPaths deletions the user already confirmed for this exact situation
     unboundDisjoint initial full listing overlaps none of the device's known files;
                    the new majority check must not shadow the account guard
     -> { action: 'ok' } or { action: 'empty' | 'mass-delete', known, deleting }
     An empty folder while known files exist is never read as a mass deletion: it is the
     wrong-account / emptied-folder signature, and it stops even for a single file.
     A first connection to an empty store (known = 0) is not suspicious: local files push up. */
  function assessPull(o) {
    var deleting = o.deletingPaths || [], approved = {};
    (o.approvedPaths || []).forEach(function (p) { approved[String(p).toLowerCase()] = 1; });
    var unapproved = deleting.filter(function (p) { return !approved[String(p).toLowerCase()]; });
    if (!unapproved.length) return { action: 'ok', known: o.known, deleting: deleting.length };
    if (o.full && !o.listed && o.known > 0) return { action: 'empty', known: o.known, deleting: deleting.length };
    var many = deleting.length > MASS_MIN && deleting.length > o.known * MASS_SHARE;
    var majority = !o.unboundDisjoint && deleting.length >= 2 && deleting.length > o.known / 2;
    if (many || majority) {
      return { action: 'mass-delete', known: o.known, deleting: deleting.length };
    }
    return { action: 'ok', known: o.known, deleting: deleting.length };
  }

  /* Conflict backups inside their 5-day window. There is deliberately no count cap:
     resolving many conflicts in one review must not evict the earliest losing copies
     before their 5 days are up. */
  function pruneBackups(list, now) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (b) {
      return b && b.path && isFinite(+b.ts) && now - b.ts < BACKUP_MS;
    });
  }

  /* What to call a backup in the Recovered list: the page title when the kept copy is a
     node, else the file name. A kept deletion has no content to title. */
  function backupTitle(b) {
    if (b && !b.deleted && b.content) {
      try {
        var n = JSON.parse(b.content);
        if (n && (n.title || n.url)) return String(n.title || n.url);
      } catch (e) { /* not JSON: fall through to the path */ }
    }
    return String((b && b.path) || '').replace(/^\//, '');
  }

  /* A stable key for one paused situation, so the same warning is asked once per app open
     and a changed situation (more deletions, another account) is asked again. */
  function fingerprint(parts) {
    return (parts || []).map(function (p) { return String(p); }).sort().join('\n');
  }

  U.guard = {
    MASS_MIN: MASS_MIN, MASS_SHARE: MASS_SHARE, BACKUP_MS: BACKUP_MS,
    knownIdentity: knownIdentity, compareIdentity: compareIdentity, mergeIdentity: mergeIdentity,
    assessPull: assessPull, pruneBackups: pruneBackups, backupTitle: backupTitle, fingerprint: fingerprint
  };
})();
