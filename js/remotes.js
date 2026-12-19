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

  U.session = {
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
      /* E08: no readable Outline draft survives sign-out or an account switch. */
      try {
        Object.keys(localStorage).forEach(function (k) {
          if (k.indexOf('ultima.outlineDraft.v1.') === 0) localStorage.removeItem(k);
        });
      } catch (e) { /* storage unavailable: nothing readable */ }
      if (U.outline && U.outline.clearDrafts) U.outline.clearDrafts();
      var rs = id ? [U.session.get(id)] : list.slice();
      await Promise.all(rs.filter(Boolean).map(function (r) { return r.auth.logout(); }));
    }
  };
})();
