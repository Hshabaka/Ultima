/* Ultima stores and sign-in, in one place.
   A "store" is a cloud place the app syncs with (Dropbox, OneDrive). Each one registers itself here with:
     id    short name used in saved data ("dbx", "od")
     name  the name shown to the user
     auth  { signedIn, token, account, identity, login, loadAccount, finishLogin, logout }
           identity() is { id, email, name } for the signed-in account (stable provider id
           where available), or null; sync binds each store to it (see guard.js).
     api   { list, download, upload, remove, meta }   (the file calls, see dropbox.js)
   U.session is the view of all stores together: connected means at least one store is signed in.
   Adding a store means adding one file that calls U.session.add(...). Nothing else changes. */
(function () {
  'use strict';
  var U = window.Ultima;
  var list = [];
  U.remotes = list;

  function fail(kind, msg) { var e = new Error(msg || kind); e.kind = kind; return e; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function retryAfter(r) { return +r.headers.get('Retry-After') || 5; }
  U.remoteTransport = { fail: fail, sleep: sleep, retryAfter: retryAfter };

  /* Shared form encoding and error shape; providers own identity, expiry,
     refresh races and the decision to save or discard their sessions. */
  function authExchange(url, expiredMessage) {
    return async function (body) {
      var response;
      try {
        response = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(body), signal: AbortSignal.timeout(8000)
        });
      } catch (e) { throw fail('network', 'No connection'); }
      if (!response.ok) {
        var expired = response.status === 400 || response.status === 401;
        throw fail(expired ? 'auth' : 'server', expired ? expiredMessage : 'token ' + response.status);
      }
      return response.json();
    };
  }
  function readAuthJson(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }

  // Both providers already use the same Web Crypto PKCE steps and storage shape.
  function b64u(buf) {
    var s = '', a = new Uint8Array(buf);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function authRandom(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64u(a); }
  async function beginAuth(key) {
    var verifier = authRandom(48), state = authRandom(16);
    var hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(key, JSON.stringify({ v: verifier, s: state }));
    return { challenge: b64u(hash), state: state };
  }
  function takeAuthReturn(key) {
    var p = new URLSearchParams(location.search);
    if (!p.has('code') && !p.has('error')) return null;
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(key)); } catch (e) { /* ignore */ }
    if (!saved || p.get('state') !== saved.s) return null;
    sessionStorage.removeItem(key);
    history.replaceState(null, '', location.pathname);
    return { failed: p.has('error'), code: p.get('code'), verifier: saved.v };
  }

  U.session = {
    authExchange: authExchange, readAuthJson: readAuthJson, beginAuth: beginAuth, takeAuthReturn: takeAuthReturn,
    add: function (r) { list.push(r); },
    get: function (id) { return list.filter(function (r) { return r.id === id; })[0] || null; },
    /* The stores that are signed in on this device. */
    active: function () { return list.filter(function (r) { return r.auth.signedIn(); }); },
    signedIn: function () { return U.session.active().length > 0; },
    /* Name and email of a connected account (the first connected store when no id is given). */
    account: function (id) {
      var r = id ? U.session.get(id) : U.session.active()[0];
      return r ? r.auth.account() : null;
    },
    login: function (id) {
      var r = U.session.get(id || list[0].id);
      return r.auth.login();
    },
    /* Look up the account name of every connected store (cached for the menu). */
    loadAccount: async function () {
      var rs = U.session.active();
      for (var i = 0; i < rs.length; i++) await rs[i].auth.loadAccount();
    },
    /* Handle the return from a store's sign-in page (?code=...). Returns 'none', 'ok' or 'failed'.
       Each store only answers for a return it started itself. */
    finishLogin: async function () {
      var p = new URLSearchParams(location.search);
      if (!p.has('code') && !p.has('error')) return 'none';
      for (var i = 0; i < list.length; i++) {
        var res = await list[i].auth.finishLogin();
        if (res !== 'none') return res;
      }
      history.replaceState(null, '', location.pathname);   /* nobody started this return: ignore it */
      return 'failed';
    },
    /* Forget the sign-in on this device. One store (id) or all of them. */
    logout: async function (id) {
      var rs = id ? [U.session.get(id)] : list.slice();
      await Promise.all(rs.filter(Boolean).map(function (r) { return r.auth.logout(); }));
    }
  };
})();
