/* Ultima OneDrive sign-in (PKCE, no secret).
   - Only the public app (client) ID below is used. It is not a secret: it only names the app registered by the owner.
   - The token stays on this device (localStorage). Nothing secret is in the repository.
   - The return address (https://hshabaka.github.io/Ultima/) is registered in the Microsoft Entra portal by the owner,
     as a "single-page application" address. Permissions: Files.ReadWrite.AppFolder (one folder, Apps/<app name>) and offline_access.
   - Microsoft gives a single-page app a refresh token that lasts 24 hours, so OneDrive asks for a new sign-in about once a day.
     Edits made in between wait on the device.
   Exposes U.odAuth (registered as a store in onedrive.js). */
(function () {
  'use strict';
  var U = window.Ultima;
  var CID = '26d479ad-3dea-46c3-9ecb-87e8c58d3728';
  var BASE = 'https://login.microsoftonline.com/common/oauth2/v2.0';
  var SCOPE = 'openid profile email offline_access Files.ReadWrite.AppFolder';
  var TK = 'ultima.od.token', AC = 'ultima.od.account', PV = 'ultima.od.pkce';
  var SPA_LIFETIME = 24 * 60 * 60 * 1000;
  var redirect = location.origin + location.pathname;

  function jget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function b64u(buf) {
    var s = '', a = new Uint8Array(buf);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function rnd(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64u(a); }

  /* The identity inside the id_token (read only: to show who is connected, and for sync's
     account binding). oid is Microsoft's stable id for the account within its tenant (tid);
     sub is the fallback when oid is absent. No Graph /me call: the app has no User.Read. */
  function claims(idt) {
    try {
      var p = idt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var j = JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4)))));
      return {
        id: j.oid ? (j.tid ? j.tid + ':' : '') + j.oid : j.sub ? 'sub:' + j.sub : '',
        name: j.name || '', email: j.email || j.preferred_username || ''
      };
    } catch (e) { return null; }
  }

  async function tokenCall(body) {
    var r;
    try {
      r = await fetch(BASE + '/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body), signal: AbortSignal.timeout(8000)
      });
    } catch (x) { var n = new Error('No connection'); n.kind = 'network'; throw n; }
    if (!r.ok) {
      /* Microsoft refused the sign-in (expired after 24 hours, or revoked): the same message as any other expired login. */
      var bad = r.status === 400 || r.status === 401;
      var e = new Error(bad ? 'OneDrive sign-in expired' : 'token ' + r.status);
      e.kind = bad ? 'auth' : 'server';
      throw e;
    }
    return r.json();
  }
  function tokenAccount(t) {
    return t ? (Object.prototype.hasOwnProperty.call(t, 'account') ? t.account : jget(AC)) : null;
  }
  function unverified(t) {
    return !!(t && Object.prototype.hasOwnProperty.call(t, 'account') && !t.account);
  }
  function save(t, old) {
    var now = Date.now();
    var o = { access: t.access_token, refresh: t.refresh_token || (old && old.refresh), exp: now + (t.expires_in || 3600) * 1000 - 60000 };
    /* Microsoft keeps the original refresh-token deadline on renewal. Legacy sessions have no known start. */
    if (o.refresh && (!old || Number.isFinite(old.signedInAt))) o.signedInAt = old ? old.signedInAt : now;
    /* A new code exchange can be a different account. The new token gets its own
       identity (or an explicit null), never a cached identity from that account.
       Only a refresh response for this same token chain can retain its identity. */
    var c = t.id_token ? claims(t.id_token) : tokenAccount(old);
    var identified = c && (c.id || c.email) ? c : null;
    if (identified || !old || t.id_token || Object.prototype.hasOwnProperty.call(old, 'account')) {
      o.account = identified;
      localStorage.removeItem(AC);     /* clear the previous account for older open clients first */
    }
    /* Keep local editing available, but never give an older open tab usable
       access or refresh credentials for an unidentified new session. */
    if (unverified(o)) o = { account: null };
    localStorage.setItem(TK, JSON.stringify(o));
    if (o.account) localStorage.setItem(AC, JSON.stringify(o.account));
    return o;
  }

  /* A valid access token, refreshed when it is about to expire. force = true refreshes now.
     Parallel callers (the push workers) share one in-flight refresh instead of each starting their own. */
  var refreshing = null;
  async function access(force) {
    var savedToken = localStorage.getItem(TK), t = jget(TK);
    if (!t || unverified(t)) return null;
    if (!force && Date.now() < t.exp) return t.access;
    if (!t.refresh) return null;
    if (!refreshing) refreshing = tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: CID, scope: SCOPE }).then(function (j) {
      if (localStorage.getItem(TK) !== savedToken) return jget(TK);
      return save(j, t);
    }, function (e) {
      if (localStorage.getItem(TK) !== savedToken) return jget(TK);
      throw e;
    }).finally(function () { refreshing = null; });
    var renewed = await refreshing;
    return renewed && !unverified(renewed) ? renewed.access : null;
  }

  U.odAuth = {
    fresh: function () { var t = jget(TK); return !!(t && !unverified(t) && t.access && Number.isFinite(t.exp) && Date.now() < t.exp); },
    signedIn: function () { return !!jget(TK); },
    token: access,
    /* Not a provider-supplied expiry or a promise the sign-in will last. Never use this to block access. */
    renewalEstimate: function () {
      var t = jget(TK);
      if (!t || !t.refresh || !Number.isFinite(t.signedInAt) || t.signedInAt <= 0) return null;
      return { start: t.signedInAt, end: t.signedInAt + SPA_LIFETIME };
    },
    account: function () { return tokenAccount(jget(TK)); },
    identityUnverified: function () { return unverified(jget(TK)); },
    /* Who is signed in, for sync's account binding (see claims above). Sessions saved
       before ids were kept identify by email until the next sign-in records the oid. */
    identity: function () {
      var a = tokenAccount(jget(TK));
      return a && (a.id || a.email) ? { id: a.id || '', email: a.email || '', name: a.name || '' } : null;
    },
    /* Go to Microsoft to sign in. */
    login: async function () {
      var verifier = rnd(48), state = rnd(16);
      var hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      sessionStorage.setItem(PV, JSON.stringify({ v: verifier, s: state }));
      var q = new URLSearchParams({
        client_id: CID, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: SCOPE,
        code_challenge: b64u(hash), code_challenge_method: 'S256', state: state, prompt: 'select_account'
      });
      location.href = BASE + '/authorize?' + q;
    },
    /* The name and email come with the sign-in, so there is nothing to load. */
    loadAccount: async function () { return tokenAccount(jget(TK)); },
    /* Handle the return from Microsoft (?code=...). 'none' when this return was not started here. */
    finishLogin: async function () {
      var p = new URLSearchParams(location.search);
      if (!p.has('code') && !p.has('error')) return 'none';
      var saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(PV)); } catch (e) { /* ignore */ }
      if (!saved || p.get('state') !== saved.s) return 'none';
      sessionStorage.removeItem(PV);
      history.replaceState(null, '', location.pathname);
      if (p.has('error')) return 'failed';
      try {
        save(await tokenCall({
          grant_type: 'authorization_code', code: p.get('code'), client_id: CID, redirect_uri: redirect,
          code_verifier: saved.v, scope: SCOPE
        }));
        return 'ok';
      } catch (e) {
        /* A cancelled or failed renewal must not discard a still usable existing session. */
        return 'failed';
      }
    },
    /* Forget the sign-in on this device. */
    logout: async function () {
      localStorage.removeItem(TK);
      localStorage.removeItem(AC);
      sessionStorage.removeItem(PV);
    }
  };
})();
