/* Sync wording and display choices. Inputs are snapshots; this never runs sync. */
(function () {
  'use strict';
  var U = window.Ultima;

  /* One short sentence for a paused store, shown in Settings and the sync status. */
  function guardText(g) {
    if (g.kind === 'account') return g.name + ' sync is paused: a different account is signed in.';
    if (g.kind === 'unknown') return g.name + ' sync is paused: the signed-in account could not be verified.';
    if (g.kind === 'empty') return g.name + ' sync is paused: its app folder came back empty while ' + g.known + (g.known === 1 ? ' file is' : ' files are') + ' known here.';
    return g.name + ' sync is paused: ' + g.deleting + ' of ' + g.known + ' known files would be deleted at once.';
  }

  function multipleProviderText(problems) {
    var reasons = { network: 'no connection', auth: 'sign-in expired', scope: 'no permission for files', limit: 'asked to slow down', 'empty-file': 'empty file pending' };
    return problems.map(function (p) { return p.name + ': ' + (reasons[p.kind] || 'sync failed'); }).join(' \u00b7 ') + '.';
  }

  /* Same event and clock source, with a deliberate short form for the account
     menu. Recovery dates and OneDrive sign-in estimates describe other events. */
  function syncTime(value, compact) {
    var stamp = new Date(value);
    return compact ? stamp.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) : stamp.toLocaleTimeString();
  }

  /* The Settings sentence always names paused stores that need a decision. */
  function statusDetails(s, settings) {
    var n, base;
    if (s.phase === 'syncing') base = s.progress && s.progress.total ? 'Syncing ' + s.progress.done + ' of ' + s.progress.total : 'Syncing';
    else {
      var extra = '';
      if (s.dropboxReview) extra += ' \u00b7 Dropbox items waiting for review in Settings';
      if (s.waiting) { n = s.waiting; extra += ' \u00b7 ' + n + (n === 1 ? ' edit' : ' edits') + ' waiting'; }
      if (s.conflicts) { n = s.conflicts; extra += ' \u00b7 ' + n + (n === 1 ? ' file needs' : ' files need') + ' your choice'; }
      if (s.phase === 'error' || s.phase === 'offline') {
        var nm = s.store || 'Dropbox';
        var m = {
          'device-hold': s.error,
          network: (s.store ? 'No connection to ' + s.store + '.' : 'No connection.') + ' Your edits stay on this device and sync later.',
          auth: nm + ' sign-in expired. Log out and sign in again.',
          scope: 'The ' + nm + ' app has no permission for files.' + (nm === 'Dropbox' ? ' Check its permissions in the Dropbox console.' : ''),
          limit: nm + ' asked to slow down. Trying again soon.',
          'empty-file': 'Empty file still waiting for ' + nm + '.',
          'quota-backup': 'Not enough browser storage to keep both versions. Free space, then review the conflict again.'
        }[s.kind] || 'Sync failed. Trying again soon.';
        base = (s.providerErrors.length > 1 ? multipleProviderText(s.providerErrors) : m) + extra;
      } else if (s.lastOk && s.audioWaiting === 0) base = (settings ? 'Last synced at ' : 'Synced ') + syncTime(s.lastOk, settings) + extra;
      else base = extra ? extra.slice(3) : '';
    }
    if (s.audioWaiting === null || s.audioWaiting > 0) {
      var audio = s.audioWaiting === null ? 'Could not check waiting recordings.' :
        s.audioWaiting + (s.audioWaiting === 1 ? ' recording waiting to upload' : ' recordings waiting to upload');
      base = base ? base + ' \u00b7 ' + audio : audio;
    }
    if (s.guards && s.guards.length) {
      var warn = s.guards.map(function (g) { return guardText(g); }).join(' ') + ' Review it in Settings.';
      return base ? warn + ' ' + base : warn;
    }
    return base;
  }

  function present(s) {
    return {
      get details() { return statusDetails(s); },
      get settings() { return statusDetails(s, true); },
      get compact() { return s.lastOk ? 'last synced ' + syncTime(s.lastOk, true) : 'not synced yet'; },
      syncing: s.phase === 'syncing',
      needsReview: !!s.conflicts,
      hasPausedStores: !!(s.guards && s.guards.length)
    };
  }
  U.syncPresentation = { details: statusDetails, present: present, guardText: guardText };
})();
