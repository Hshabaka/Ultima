/* Ultima Dropbox sign-in (PKCE, no secret).
   - Only the public app key below is used, only for this sign-in.
   - The token stays on this device (localStorage). Nothing secret is in the repository.
   - The return address (https://hshabaka.github.io/Ultima/) is registered in the Dropbox console by the owner.
   Exposes U.dbxAuth (registered as a store in dropbox.js). */
(function () {
  'use strict';
  var U = window.Ultima;
  var KEY = '60sznlksqen9nlm';
  var TK = 'ultima.dbx.token', AC = 'ultima.dbx.account', PV = 'ultima.dbx.pkce';
  var redirect = location.origin + location.pathname;

  function jget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function b64u(buf) {
    var s = '', a = new Uint8Array(buf);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function rnd(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64u(a); }

  async function tokenCall(body) {
    var r;
    try {
      r = await fetch('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body), signal: AbortSignal.timeout(8000)
      });
    } catch (x) { var n = new Error('No connection'); n.kind = 'network'; throw n; }
    if (!r.ok) {
      /* Dropbox refused the sign-in (revoked or expired): the same message as any other expired login. */
      var e = new Error(r.status === 400 || r.status === 401 ? 'Dropbox sign-in expired' : 'token ' + r.status);
      e.kind = r.status === 400 || r.status === 401 ? 'auth' : 'server';
      throw e;
    }
    return r.json();
  }
  function save(t, old) {
    var o = { access: t.access_token, refresh: t.refresh_token || (old && old.refresh), exp: Date.now() + (t.expires_in || 14400) * 1000 - 60000 };
    localStorage.setItem(TK, JSON.stringify(o));
    return o;
  }

  /* A valid access token, refreshed when it is about to expire. force = true refreshes now.
     Parallel callers (the push workers) share one in-flight refresh instead of each starting their own. */
  var refreshing = null;
  async function access(force) {
    var savedToken = localStorage.getItem(TK), t = jget(TK);
    if (!t) return null;
    if (!force && Date.now() < t.exp) return t.access;
    if (!t.refresh) return null;
    if (!refreshing) refreshing = tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: KEY }).then(function (j) {
      if (localStorage.getItem(TK) !== savedToken) return jget(TK);
      return save(j, t);
    }).finally(function () { refreshing = null; });
    var renewed = await refreshing;
    return renewed ? renewed.access : null;
  }

  U.dbxAuth = {
    fresh: function () { var t = jget(TK); return !!(t && t.access && Number.isFinite(t.exp) && Date.now() < t.exp); },
    signedIn: function () { return !!jget(TK); },
    token: access,
    account: function () { return jget(AC); },
    /* Who is signed in, for sync's account binding: Dropbox's stable account_id when the
       account lookup recorded one, else the email (sessions saved before ids were kept). */
    identity: function () {
      var a = jget(AC);
      return a && (a.id || a.email) ? { id: a.id || '', email: a.email || '', name: a.name || '' } : null;
    },
    /* Go to Dropbox to sign in. */
    login: async function () {
      var verifier = rnd(48), state = rnd(16);
      var hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      sessionStorage.setItem(PV, JSON.stringify({ v: verifier, s: state }));
      var q = new URLSearchParams({
        client_id: KEY, response_type: 'code', redirect_uri: redirect, code_challenge: b64u(hash),
        code_challenge_method: 'S256', token_access_type: 'offline', state: state
      });
      location.href = 'https://www.dropbox.com/oauth2/authorize?' + q;
    },
    /* Name and email of the connected Dropbox account (cached, shown in the menu). */
    loadAccount: async function () {
      var a = await access();
      if (!a) return null;
      var r = await fetch('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST', headers: { Authorization: 'Bearer ' + a }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('account ' + r.status);
      var j = await r.json();
      if (jget(TK)?.access !== a) return null; // Do not publish the old account after a concurrent sign-in.
      var o = { id: j.account_id || '', name: (j.name && j.name.display_name) || '', email: j.email || '' };
      localStorage.setItem(AC, JSON.stringify(o));
      return o;
    },
    /* Handle the return from Dropbox (?code=...). Returns 'none', 'ok' or 'failed'. */
    finishLogin: async function () {
      var p = new URLSearchParams(location.search);
      if (!p.has('code') && !p.has('error')) return 'none';
      var saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(PV)); } catch (e) { /* ignore */ }
      if (!saved || p.get('state') !== saved.s) return 'none';   /* not our return: another store started it */
      sessionStorage.removeItem(PV);
      history.replaceState(null, '', location.pathname);
      if (p.has('error')) return 'failed';
      try {
        var credentials = await tokenCall({ grant_type: 'authorization_code', code: p.get('code'), client_id: KEY, redirect_uri: redirect, code_verifier: saved.v });
        localStorage.removeItem(AC); // The new token must not inherit the old account while lookup is pending.
        save(credentials);
        await U.dbxAuth.loadAccount();
        return 'ok';
      } catch (e) {
        localStorage.removeItem(TK);
        localStorage.removeItem(AC);
        return 'failed';
      }
    },
    /* Forget the sign-in on this device and tell Dropbox to cancel the token. */
    logout: async function () {
      var t = jget(TK);
      localStorage.removeItem(TK);
      localStorage.removeItem(AC);
      sessionStorage.removeItem(PV);
      try {
        if (t && t.access) await fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + t.access } });
      } catch (e) { /* best effort */ }
    }
  };
})();
