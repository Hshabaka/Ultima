/* Generated in order by build/release_manifest.py; edit the source modules. */
;
/* js/modal.js */
/* Ultima modal: the one overlay window used by Settings, the log out warning and the sync choice dialog.
   It draws into <div id="sets">. Only one is open at a time. Closes with the x, a tap outside, or Esc.
   This is app chrome, not a page component; page components (lists, cards, forms) come later. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var box = document.getElementById('sets');
  var onClose = null;
  var releaseLayer = null;   /* B22: this dialog's place in the Escape stack */
  var opener = null;   /* element focus returns to when the dialog closes */

  /* The on-screen keyboard shrinks the visible part of the page, not the fixed overlay. Pinning the
     overlay to the visual viewport keeps the card (and its field and buttons) above the keyboard. */
  var vv = window.visualViewport || null;
  function pin() {
    if (!vv || box.hidden) return;
    /* Visual viewport measurements are screen CSS pixels. The overlay sits under Ultima's
       root CSS zoom, so convert those measurements back to layout pixels. */
    var z = parseFloat(document.documentElement.style.zoom) || 1;
    box.style.inset = 'auto';
    box.style.top = vv.offsetTop / z + 'px';
    box.style.left = vv.offsetLeft / z + 'px';
    box.style.width = vv.width / z + 'px';
    box.style.height = vv.height / z + 'px';
  }
  function unpin() {
    if (vv) { vv.removeEventListener('resize', pin); vv.removeEventListener('scroll', pin); }
    box.style.inset = ''; box.style.top = ''; box.style.left = ''; box.style.width = ''; box.style.height = '';
  }

  /* Keyboard focus: Tab/Shift+Tab cycle inside the open dialog instead of
     escaping to the page behind it, and closing hands focus back to the
     element that opened the dialog. When that opener is gone, disabled or
     hidden, focus falls back to the Home button, then to any visible
     control outside the dialog, then to the main view, so it never rests
     on the body with no accessible place. */
  var FOCUSABLE = 'a[href],area[href],button,input,select,textarea,summary,' +
    'audio[controls],video[controls],[tabindex],[contenteditable]:not([contenteditable="false"])';
  function shown(e) {
    if (!e || !e.isConnected || e.matches(':disabled') || e.type === 'hidden') return false;
    if (e.closest('[hidden],[inert]')) return false;
    if (e.checkVisibility) return e.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    var r = e.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }
  function tabbables() {
    var list = Array.prototype.filter.call(box.querySelectorAll(FOCUSABLE), function (e) {
      return e.tabIndex >= 0 && e.type !== 'hidden' && shown(e);
    });
    /* A radio group is a single Tab stop: the checked radio, or the first. */
    var keepRadio = Object.create(null);
    list.forEach(function (e) {
      if (e.type === 'radio' && e.name && (!(e.name in keepRadio) || e.checked)) keepRadio[e.name] = e;
    });
    list = list.filter(function (e) {
      return e.type !== 'radio' || !e.name || keepRadio[e.name] === e;
    });
    /* Sequential order: positive tabindex first, then DOM order. */
    return list.map(function (e, i) { return [e, i]; }).sort(function (a, b) {
      var pa = a[0].tabIndex > 0 ? a[0].tabIndex : Infinity;
      var pb = b[0].tabIndex > 0 ? b[0].tabIndex : Infinity;
      return pa !== pb ? pa - pb : a[1] - b[1];
    }).map(function (p) { return p[0]; });
  }
  function trapTab(e) {
    if (box.hidden || e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    var list = tabbables();
    e.preventDefault();
    if (!list.length) {
      /* Nothing tabbable (not even the close button): hold focus on the card. */
      if (box.firstElementChild) box.firstElementChild.focus();
      return;
    }
    var i = list.indexOf(document.activeElement);
    if (i >= 0) {
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
      return;
    }
    /* Focus is outside the dialog, or on a non-tabbable element inside it:
       re-enter at the end Tab is heading for, honouring DOM position when
       the current element is inside. */
    var cur = document.activeElement, target = null;
    if (cur && box.contains(cur)) {
      for (var j = 0; j < list.length; j++) {
        var pos = cur.compareDocumentPosition(list[j]);
        if (!e.shiftKey && (pos & Node.DOCUMENT_POSITION_FOLLOWING)) { target = list[j]; break; }
        if (e.shiftKey && (pos & Node.DOCUMENT_POSITION_PRECEDING)) target = list[j];
      }
    }
    (target || list[e.shiftKey ? list.length - 1 : 0]).focus();
  }
  function restoreFocus(target) {
    var candidates = [target, document.getElementById('homebtn')];
    var outside = document.querySelectorAll(FOCUSABLE);
    for (var i = 0; i < outside.length; i++) {
      if (!box.contains(outside[i]) && outside[i].tabIndex >= 0) candidates.push(outside[i]);
    }
    for (var j = 0; j < candidates.length; j++) {
      var c = candidates[j];
      if (!shown(c)) continue;
      c.focus();
      if (document.activeElement === c) return;
    }
    var view = document.getElementById('view');
    if (view) { view.tabIndex = -1; view.focus(); }
  }

  function close() {
    if (box.hidden) return;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    unpin();
    box.hidden = true;
    box.textContent = '';
    var f = onClose, target = opener;
    onClose = null;
    try {
      if (f) f();
    } finally {
      /* A replacement opened from onClose owns focus (and the opener) now;
         focus deliberately placed outside the dialog is left where it is. */
      if (box.hidden) {
        opener = null;
        var ae = document.activeElement;
        if (!ae || ae === document.body || box.contains(ae)) restoreFocus(target);
      }
    }
  }

  /* open(title, bodyNode, { onClose }) */
  function open(title, body, opts) {
    var previous = opener;
    close();
    /* Replacing an open dialog inherits its opener: the element that opened
       the replacement sat inside the old dialog and is about to be removed,
       while close() above has already handed focus back to the real opener. */
    var ae = document.activeElement;
    opener = ae && ae !== document.body && !box.contains(ae) ? ae : previous;
    box.textContent = '';
    var card = el('div', null, 'card'), top = el('div', null, 'top');
    card.tabIndex = -1;
    var heading = el('h2', title);
    if (opts && opts.userTitle) heading.dir = 'auto';
    if (opts && opts.subject) heading.appendChild(el('bdi', opts.subject));
    top.appendChild(heading);
    var x = el('button', '\u00d7', 'x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close ' + heading.textContent.toLowerCase());
    x.onclick = close;
    top.appendChild(x);
    card.appendChild(top);
    card.appendChild(body);
    box.appendChild(card);
    box.setAttribute('aria-label', heading.textContent);
    box.className = (opts && opts.cls) || '';
    box.hidden = false;
    releaseLayer = U.layers.push(close, { isOpen: function () { return !box.hidden; } });
    onClose = opts && opts.onClose;
    if (vv) { vv.addEventListener('resize', pin); vv.addEventListener('scroll', pin); pin(); }
    x.focus();
  }

  /* ask(title, text or a locally built detail fragment, buttons, valueIfClosed) -> chosen value. */
  function ask(title, text, buttons, valueIfClosed, cls) {
    return new Promise(function (resolve) {
      var body = el('div'), bar = el('div', null, 'bar'), done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      var structured = text instanceof DocumentFragment;
      var detail = el('p', structured ? null : text, 'ptext');
      if (structured) detail.appendChild(text.cloneNode(true));
      body.appendChild(detail);
      buttons.forEach(function (b) {
        var e = el('button', b.userLabel ? null : b.label, 'ubtn' + (b.primary ? ' pri' : ''));
        if (b.userLabel) e.appendChild(el('bdi', b.label));
        e.type = 'button';
        e.onclick = function () { finish(b.value); close(); };
        bar.appendChild(e);
      });
      body.appendChild(bar);
      open(title, body, { cls: cls, onClose: function () { finish(valueIfClosed); } });
    });
  }

  /* A notice only acknowledges. A delete review only accepts the explicit
     Delete click; Esc, backdrop, and the close button always cancel it. */
  function acknowledge(title, text) {
    return ask(title, text, [{ label: 'OK', value: true, primary: true }], true);
  }
  function confirmDelete(title, details, opts) {
    opts = opts || {};
    return ask(title, details, [
      { label: 'Cancel', value: false, primary: !opts.primaryDelete },
      { label: 'Delete', value: true, primary: !!opts.primaryDelete }
    ], false, opts.cls);
  }

  /* A field value or type picker, using the same card and rows as Move. */
  function fieldPicker(cls, title, choices, value, onPick, opts) {
    var trigger = el('button', null, cls + ' fieldpickbtn');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    var current = choices.find(function (o) { return o.id === value; });
    var text = current ? current.label : '';
    trigger.setAttribute('aria-label', text ? title + ': ' + text : title);
    function caption(text) {
      var label = el('span', text, 'pkt');
      if (opts && opts.userLabels) label.dir = 'auto';
      return label;
    }
    trigger.appendChild(caption(text));
    trigger.appendChild(U.fields.svg('chevd', 'fpkicon'));
    trigger.addEventListener('click', function () {
      var list = el('div', null, 'picklist fpklist' + (opts && opts.columns ? ' fpkcolumns' : '')), active;
      choices.forEach(function (o) {
        var row = el('button', null, 'pkrow fpkrow');
        row.type = 'button';
        if ((o.id === 'od' || o.id === 'dbx') && U.cloudUI) {   /* brand mark beside the cloud field types */
          var bd = el('span', null, 'fpkbrand');
          bd.appendChild(U.cloudUI.icon(o.id));
          row.appendChild(bd);
        }
        row.appendChild(caption(o.label));
        if (o === current) {
          row.setAttribute('aria-current', 'true');
          row.appendChild(U.fields.svg('check', 'fpkicon'));
          active = row;
        }
        row.addEventListener('click', function () {
          close();
          if (trigger.isConnected && o.id !== value) onPick(o.id);
        });
        list.appendChild(row);
      });
      open(title, list, { cls: 'pick', userTitle: opts && opts.userLabels, onClose: function () {
        trigger.setAttribute('aria-expanded', 'false');
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
      } });
      trigger.setAttribute('aria-expanded', 'true');
      if (active) active.focus();
    });
    return trigger;
  }

  U.modal = { open: open, close: close, ask: ask, acknowledge: acknowledge, confirmDelete: confirmDelete, fieldPicker: fieldPicker, isOpen: function () { return !box.hidden; } };
  box.addEventListener('click', function (e) { if (e.target === box) close(); });
  document.addEventListener('keydown', trapTab);
})();
;
/* js/remotes.js */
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
;
/* js/auth.js */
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

  var jget = U.session.readAuthJson, tokenCall = U.session.authExchange('https://api.dropboxapi.com/oauth2/token', 'Dropbox sign-in expired');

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
      var pending = await U.session.beginAuth(PV);
      var q = new URLSearchParams({
        client_id: KEY, response_type: 'code', redirect_uri: redirect, code_challenge: pending.challenge,
        code_challenge_method: 'S256', token_access_type: 'offline', state: pending.state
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
      var callback = U.session.takeAuthReturn(PV);
      if (!callback) return 'none';
      if (callback.failed) return 'failed';
      try {
        var credentials = await tokenCall({ grant_type: 'authorization_code', code: callback.code, client_id: KEY, redirect_uri: redirect, code_verifier: callback.verifier });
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
;
/* js/dropbox.js */
/* Ultima Dropbox file layer. One of the stores (see remotes.js).
   Small functions over the Dropbox HTTP API. No library. Used only by sync.js.
   Paths are relative to the app folder ("/lists/groceries.json"). The Dropbox key is app-folder only,
   so the app folder is Dropbox's root for us.
   Only ".json" files are synced. Audio (".webm") is read and written by audio.js through download and upload, never listed.

   Every call goes through call(), which:
   - refreshes the token once on a 401,
   - waits and retries when Dropbox says "too many requests" (429),
   - turns failures into an Error with a .kind: network, auth, scope, limit, conflict, notfound, reset, api, server. */
(function () {
  'use strict';
  var U = window.Ultima;
  var ROOT = '';

  var { fail, sleep, retryAfter } = U.remoteTransport;
  function isSynced(path) { return !/^\/cloud files(?:\/|$)/i.test(path) && /\.json$/i.test(path); }
  function isBin(path) { return /\.webm$/i.test(path); }

  /* The Dropbox-API-Arg header must be plain ASCII: escape everything else. */
  function argHeader(o) {
    return JSON.stringify(o).replace(/[\u007f-\uffff]/g, function (c) {
      return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4);
    });
  }

  /* make(token) returns a fetch promise. Resolves with the Response when it is ok. */
  var pauseUntil = 0;                                        /* set when the store says slow down: every request waits, not only the one that was told */
  async function call(make, noRetry) {
    for (var attempt = 0; attempt < 4; attempt++) {
      var hold = pauseUntil - Date.now();
      if (hold > 0) await sleep(hold);
      var tok = await U.dbxAuth.token(attempt > 0);
      if (!tok) throw fail('auth', 'Not signed in');
      var r;
      try { r = await make(tok); } catch (e) { if (e.kind === 'device-hold') throw e; throw fail('network', 'No connection'); }
      if (r.ok) return r;
      var body = '';
      try { body = await r.text(); } catch (e) { /* ignore */ }
      if (r.status === 401) {
        if (/missing_scope/.test(body)) throw fail('scope', 'The Dropbox app has no permission for files');
        if (!noRetry && attempt === 0) continue;                       /* try once more with a fresh token */
        throw fail('auth', 'Dropbox sign-in expired');
      }
      if (r.status === 429) {
        if(noRetry) throw fail('limit','The Dropbox marker request is unsettled.');
        var wait = retryAfter(r);
        if (wait > 60) throw fail('limit', 'Dropbox asked to slow down');
        pauseUntil = Math.max(pauseUntil, Date.now() + wait * 1000);
        await sleep(wait * 1000);
        continue;
      }
      if (!noRetry && r.status === 409 && /too_many_write_operations/.test(body)) {   /* several writes at once in one folder: wait a moment and retry */
        pauseUntil = Math.max(pauseUntil, Date.now() + 1000);
        continue;
      }
      if (r.status === 409) {
        var kind = /reset/.test(body) ? 'reset' : /conflict/.test(body) ? 'conflict' : /not_found/.test(body) ? 'notfound' : 'api';
        throw fail(kind, body.slice(0, 200));
      }
      throw fail('server', 'Dropbox error ' + r.status);
    }
    throw fail('limit', 'Dropbox asked to slow down');
  }

  function rpc(endpoint, arg, check, noRetry) {
    return call(async function (t) {
      if (check) await check();
      return fetch('https://api.dropboxapi.com/2/' + endpoint, {
        method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(arg)
      });
    },noRetry).then(function (r) { return r.json(); });
  }

  function syncWriteGuard(extra) {
    var check = U.devices.dispatchGuard();
    if (!extra) return check;
    return async function () { await check(); await extra(); check.assertScope(); };
  }

  U.dbx = {
    root: ROOT,
    isSynced: isSynced,

    /* Changes since cursor (everything when cursor is empty).
       -> { entries: [{ path, tag: 'file'|'deleted'|'shadow', folder, rev, modified }], cursor, full }
       A DeletedMetadata entry covers its own path and any descendants if it was a folder.
       A FolderMetadata at a file-shaped path replaces the file, not the folder's children. */
    enrollmentList: function () { return U.dbx.list(null, true); },
    list: async function (cursor, enrollment) {
      var j;
      try {
        j = cursor ? await rpc('files/list_folder/continue', { cursor: cursor })
                   : await rpc('files/list_folder', { path: ROOT, recursive: true, include_deleted: !enrollment });
      } catch (e) {
        if (!enrollment && e.kind === 'notfound' && !cursor) return { entries: [], cursor: null, full: true };
        throw e;
      }
      var all = [], visited = new Set();
      for (;;) {
        if (!Array.isArray(j.entries) || !j.cursor) throw fail('server', 'Incomplete Dropbox change listing');
        if (enrollment && (typeof j.has_more !== 'boolean' || visited.size >= 32)) throw fail('server', 'Incomplete Dropbox listing');
        if (j.has_more && visited.has(j.cursor)) throw fail('server', 'Dropbox repeated a listing page');
        j.entries.forEach(function (entry) { all.push(entry); });
        if (!j.has_more) break;
        visited.add(j.cursor);
        j = await rpc('files/list_folder/continue', { cursor: j.cursor });
      }
      var entries = [];
      all.forEach(function (e) {
        var path = e.path_display || e.path_lower;
        if (!path || /^\/(?:cloud files(?:\/|$)|ultima-device-[a-f0-9]{32}\.device$)/i.test(path)) return;
        if (e['.tag'] === 'file') entries.push(isSynced(path)
          ? { path: path, tag: 'file', rev: e.rev, modified: e.server_modified }
          : { path: path, tag: 'shadow' });  // non-app file can still replace a folder
        else if (e['.tag'] === 'deleted') entries.push({ path: path, tag: 'deleted', folder: true });
        else if (e['.tag'] === 'folder' && isSynced(path)) entries.push({ path: path, tag: 'deleted', folder: false });
      });
      return { entries: entries, cursor: j.cursor, full: !cursor };
    },

    /* Dropbox's change channel: one hanging request that answers the moment something under the root
       changes (or after `timeout` seconds). The documented replacement for rapid polling, and the only
       call that takes no token. -> { changes: bool, backoff?: seconds } */
    longpoll: async function (cursor, timeout, signal) {
      var r;
      try {
        r = await fetch('https://notify.dropboxapi.com/2/files/list_folder/longpoll', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal,
          body: JSON.stringify({ cursor: cursor, timeout: timeout || 120 })
        });
      } catch (e) { throw fail('network', 'No connection'); }
      if (!r.ok) throw fail(r.status === 429 ? 'limit' : 'server', 'longpoll failed: ' + r.status);
      return r.json();
    },

    /* -> { text, rev, modified } */
    download: async function (path) {
      var r = await call(function (t) {
        return fetch('https://content.dropboxapi.com/2/files/download', {
          method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': argHeader({ path: ROOT + path }) }
        });
      });
      var m = JSON.parse(r.headers.get('Dropbox-API-Result') || '{}');
      if (isBin(path)) return { text: await U.blob.fromBlob(new Blob([await r.arrayBuffer()], { type: 'audio/webm' })), rev: m.rev, modified: m.server_modified };
      return { text: await r.text(), rev: m.rev, modified: m.server_modified };
    },

    /* Write only if the file is still at rev (rev empty = only if it does not exist yet).
       Dropbox refuses with kind 'conflict' instead of overwriting. -> { rev, modified } */
    upload: async function (path, text, rev, extra) {
      return upload(path, text, rev, syncWriteGuard(extra));
    },
    writeDevice: function (path, text, rev, check) {
      if (!/^\/ultima-device-[a-f0-9]{32}\.device$/.test(path)) throw fail('scope', 'Invalid device path');
      return upload(path, text, rev, check);
    },

    removeDevice: async function (path, rev, check) {
      if (!/^\/ultima-device-[a-f0-9]{32}\.device$/.test(path) || !rev) throw fail('scope', 'Invalid device removal');
      return remove(path, rev, check);
    },

    /* Generation data is a backup target only. These helpers cannot set OneDrive authority. */
    readGenerationBackup: async function (account,path,maximum,immutableId) {
      if(!account || !generationPath(path) || !Number.isSafeInteger(maximum) || maximum<8 || maximum>268435456)
        throw fail('scope','The Dropbox generation object was not verified.');
      function stable() {
        if(U.session.changing || !U.dbxAuth.signedIn() || U.dbxAuth.identityUnverified?.() || U.dbxAuth.identity()?.id!==account)
          throw fail('device-hold','The Dropbox backup account changed.');
      }
      stable();
      var before=await generationMeta(path,maximum,stable);
      if(!before) {stable();return null;}
      var response=await generationTransfer('download',{path:'rev:'+before.rev},null,stable);
      var receipt=JSON.parse(response.headers.get('Dropbox-API-Result')||'null');
      if(!exactGenerationItem(receipt,path,maximum) || receipt.rev!==before.rev || receipt.id!==before.id || receipt.size!==before.size)
        throw fail('protocol','The Dropbox backup byte source was not verified.');
      var reader=response.body?.getReader(), bytes=new Uint8Array(before.size), at=0;
      if(!reader) throw fail('protocol','The Dropbox generation bytes could not be read.');
      for(;;) {
        var read=await reader.read();if(read.done) break;
        if(at+read.value.length>bytes.length) {await reader.cancel();throw fail('protocol','The Dropbox backup size changed.');}
        bytes.set(read.value,at);at+=read.value.length;
      }
      var after=await generationMeta(path,maximum,stable);stable();
      if(at!==bytes.length || after?.rev!==before.rev || after.id!==before.id || after.size!==before.size)
        throw fail('conflict','The Dropbox generation backup changed while reading.');
      return {root:account,path:path,rev:after.rev,bytes:bytes,...(immutableId?{id:after.id}:{})};
    },
    generationInventory: async function (account,epoch,check) {
      if(!account||typeof epoch!=='string'||!(/^[a-f0-9]{32}$/).test(epoch)||typeof check!=='function')throw fail('scope','The exact Dropbox generation inventory was not verified.');
      function stable() {
        if(U.session.changing||!U.dbxAuth.signedIn()||U.dbxAuth.identityUnverified?.()||U.dbxAuth.identity()?.id!==account)
          throw fail('device-hold','The Dropbox inventory account changed.');
      }
      async function guard() {stable();if(await check()!==true)throw fail('device-hold','The scoped inventory changed.');stable();}
      var seen=new Set(), ids=new Set(), names=new Set(), rows=[], prefix='/ultima-g2-'+epoch+'-';
      var cursor=null;
      for(;;) {
        await guard();
        var j=cursor?await rpc('files/list_folder/continue',{cursor:cursor},guard):await rpc('files/list_folder',{path:ROOT,recursive:false,include_deleted:false},guard);
        if(!Array.isArray(j?.entries)||typeof j.has_more!=='boolean'||typeof j.cursor!=='string'||!j.cursor||j.has_more&&seen.has(j.cursor)||seen.size>=1000)
          throw fail('protocol','The Dropbox generation inventory was incomplete.');
        for(var raw of j.entries) {
          if(!raw||typeof raw.path_lower!=='string'||!raw.path_lower.startsWith('/'))throw fail('protocol','A Dropbox item could not be listed exactly.');
          if(!raw.path_lower.startsWith(prefix))continue;
          var path=raw.path_lower;
          if(raw['.tag']!=='file'||!new RegExp('^'+prefix+'[a-f0-9]{64}\\.u2data$').test(path)||!exactGenerationItem(raw,path,268435456)||ids.has(raw.id)||names.has(path))
            throw fail('protocol','A Dropbox generation item could not be listed exactly.');
          ids.add(raw.id);names.add(path);rows.push({path:path,id:raw.id,rev:raw.rev,size:raw.size});
        }
        if(!j.has_more)break;
        seen.add(j.cursor);cursor=j.cursor;
      }
      await guard();return rows.sort(function (a,b) {return a.path.localeCompare(b.path);});
    },
    confirmGenerationMarkerAbsent: async function (expected,check) {
      var pinned=markerGuard(expected,check);
      if(expected.path!==await U.generationCodec.address(expected.epoch,'marker',expected.key)) throw fail('scope','The exact Dropbox marker path changed.');
      return exactAbsence(expected,pinned);
    },
    retireGenerationPurgeMarker: async function (expected,check) {
      var pinned=markerGuard(expected,check);
      await pinned('before');
      var exact=await U.dbx.readGenerationBackup(expected.account,expected.path,4616,true);
      await U.generationMarker.verify(expected,exact);
      var answer=await rpc('files/delete_v2',{path:expected.id,parent_rev:expected.rev},function () {return pinned('delete');},true), item=answer?.metadata;
      if(item?.['.tag']!=='file'||!exactGenerationItem(item,expected.path,4616)||item.id!==expected.id||item.rev!==expected.rev||
        !await U.dbx.confirmGenerationMarkerAbsent(expected,check)) throw fail('protocol','The exact Dropbox marker delete was not confirmed.');
      return {path:expected.path,id:expected.id,rev:expected.rev,digest:expected.digest,removed:true};
    },
    confirmGenerationHolderAbsent: async function (item,check) {
      await U.generationPurgePlan.checkHolder(item);
      return exactAbsence(item,holderGuard(item,check));
    },
    purgeGenerationHolder: async function (item,check) {
      var pin=holderGuard(item,check);
      await pin('before');
      await U.generationPurgePlan.checkHolder(item,await U.dbx.readGenerationBackup(item.account,item.path,item.size,true));
      var answer=await rpc('files/delete_v2',{path:item.id,parent_rev:item.rev},function () {return pin('delete');},true), row=answer?.metadata;
      if(row?.['.tag']!=='file'||!exactGenerationItem(row,item.path,item.size)||row.id!==item.id||row.rev!==item.rev||row.size!==item.size||
         !await U.dbx.confirmGenerationHolderAbsent(item,check))throw fail('protocol','The exact Dropbox holder removal was not confirmed.');
      return true;
    },
    putGenerationBackup: async function (account,epoch,type,path,bytes,check) {
      if(!account || !U.generationCodec || !['payload','versioned-payload','index'].includes(type)&&!(type==='marker'&&/^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(path)&&bytes?.length<=512) || !(bytes instanceof Uint8Array) || typeof check!=='function')
        throw fail('scope','The Dropbox generation backup was not verified.');
      var packed=await U.generationCodec.pack(epoch,type,path,bytes), data=packed.bytes, target=packed.path;
      function stable() {
        if(U.session.changing || !U.dbxAuth.signedIn() || U.dbxAuth.identityUnverified?.() || U.dbxAuth.identity()?.id!==account)
          throw fail('device-hold','The Dropbox backup account changed.');
      }
      async function guard(stage) {
        stable();
        if(await check({stage:stage,epoch:epoch,type:type,path:path,target:target})!==true) throw fail('device-hold','The reviewed Dropbox backup permission changed.');
        stable();
      }
      var exact=function (row) {return row && row.bytes.length===data.length && row.bytes.every(function (n,i) {return n===data[i];});};
      await guard('before');
      var found=await U.dbx.readGenerationBackup(account,target,data.length,true);
      if(found) {await guard('readback');if(!exact(found)) throw fail('conflict','The Dropbox generation backup path is occupied. It was kept.');return found;}
      var step=4*1024*1024;
      var first=await (await generationTransfer('upload_session/start',{close:false},data.subarray(0,step),function () {return guard('session');})).json();
      if(typeof first?.session_id!=='string' || !first.session_id) throw fail('protocol','The Dropbox upload session was not verified.');
      var offset=Math.min(step,data.length), cursor=function () {return {session_id:first.session_id,offset:offset};};
      while(offset+step<data.length) {
        await generationTransfer('upload_session/append_v2',{cursor:cursor(),close:false},data.subarray(offset,offset+step),function () {return guard('payload');});
        offset+=step;
      }
      var commit={path:target,mode:{'.tag':'add'},autorename:false,mute:true,strict_conflict:true};
      var accepted=await (await generationTransfer('upload_session/finish',{cursor:cursor(),commit:commit},data.subarray(offset),function () {return guard('commit');})).json();
      if(!exactGenerationItem(accepted,target,data.length) || accepted.size!==data.length) throw fail('protocol','The Dropbox backup write was not verified.');
      found=await U.dbx.readGenerationBackup(account,target,data.length,true);
      await guard('readback');
      if(!exact(found) || found.rev!==accepted.rev || found.id!==accepted.id) throw fail('protocol','Could not verify the exact Dropbox generation backup bytes.');
      return found;
    },
    /* Delete only if the file is still at rev. */
    remove: async function (path, rev, extra) { return remove(path, rev, syncWriteGuard(extra)); },

    /* -> { rev, modified }, or null when the file does not exist. */
    meta: async function (path) {
      try {
        var m = await rpc('files/get_metadata', { path: ROOT + path });
        return m['.tag'] === 'file' ? { rev: m.rev, modified: m.server_modified } : null;
      } catch (e) {
        if (e.kind === 'notfound') return null;
        throw e;
      }
    }
  };

  function holderGuard(item,check) {
    if(typeof check!=='function'||item?.provider!=='dbx'||item.root!==item.account||!/^id:.+/.test(item.id)||!(/^[a-f0-9]{9,128}$/).test(item.rev))
      throw fail('scope','The exact Dropbox generation item was not verified.');
    function stable() {
      if(U.session.changing||!U.dbxAuth.signedIn()||U.dbxAuth.identityUnverified?.()||U.dbxAuth.identity()?.id!==item.account)
        throw fail('device-hold','The Dropbox generation account changed.');
    }
    return async function (stage) {stable();if(await check(item,stage)!==true)throw fail('device-hold','The exact generation fence changed.');stable();};
  }
  function markerGuard(expected,check) {
    U.generationMarker.valid(expected);return holderGuard(expected,check);
  }
  async function exactAbsence(expected,pinned) {
    async function absent(path) {
      try {await rpc('files/get_metadata',{path:path,include_deleted:false},function () {return pinned('readback');});return false;}
      catch(e) {
        if(e.kind!=='notfound')throw e;
        var body;try {body=JSON.parse(e.message);}catch(parseError) {throw e;}
        if(body.error?.['.tag']!=='path'||body.error.path?.['.tag']!=='not_found')throw e;
        return true;
      }
    }
    await pinned('readback');
    if(!await absent(expected.id)||!await absent(expected.path))return false;
    await pinned('readback');return true;
  }
  function generationPath(path) {return typeof path==='string' && /^\/ultima-g2-[a-f0-9]{32}-[a-f0-9]{64}\.u2data$/.test(path);}
  function exactGenerationItem(row,path,maximum) {
    return row && (!row['.tag'] || row['.tag']==='file') && row.path_lower===path && typeof row.id==='string' && !!row.id &&
      typeof row.rev==='string' && !!row.rev && Number.isSafeInteger(row.size) && row.size>=8 && row.size<=maximum;
  }
  async function generationMeta(path,maximum,check) {
    var row;
    try {row=await rpc('files/get_metadata',{path:path,include_deleted:false},check);}
    catch(e) {if(e.kind==='notfound') return null;throw e;}
    if(row?.['.tag']!=='file' || !exactGenerationItem(row,path,maximum)) throw fail('protocol','The Dropbox backup path or account was not verified.');
    return row;
  }
  function generationTransfer(action,arg,body,check) {
    return call(async function (token) {
      await check();
      return fetch('https://content.dropboxapi.com/2/files/'+action,{method:'POST',redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream','Dropbox-API-Arg':argHeader(arg)},body:body||undefined});
    });
  }
  async function assertLegacyPath(path) {
    if(typeof path!=='string'||/\.u2data$/i.test(path)) throw fail('device-hold','A generation object cannot be written through the old workspace.');
    if(!U.generationRuntime.usesGeneration())return;
    var account=U.dbxAuth.identity?.()?.id;
    await U.generationRuntime.requireLegacy();
    if(U.session.changing||U.dbxAuth.identity?.()?.id!==account)
      throw fail('device-hold','The Dropbox account changed. Nothing else was sent.');
  }
  function remove(path, rev, check) {
    var a = { path: ROOT + path };
    if (rev) a.parent_rev = rev;
    return rpc('files/delete_v2', a, async function () {await check();await assertLegacyPath(path);});
  }

  async function upload(path, text, rev, check) {
    var arg = { path: ROOT + path, mode: rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' }, autorename: false, mute: true };
    /* Content uploads must distinguish a new create from an existing identical
       file. Keep deletion-marker, device-record and audio transport unchanged. */
    var content = isSynced(path);
    if (!rev && content) arg.strict_conflict = true;
    var r = await call(async function (t) {
      await check();
      await assertLegacyPath(path);
      return fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': argHeader(arg), 'Content-Type': 'application/octet-stream' },
        body: isBin(path) ? U.blob.toBytes(text) : text
      });
    });
    var m = await r.json();
    var ack = { rev: m.rev, modified: m.server_modified, hash: m.content_hash || null };
    if (content) {
      /* Verify that the provider stored this content at the exact requested path. */
      ack.path = typeof m.path_lower === 'string' ? m.path_lower : null;
      ack.pathExact = !!ack.path && ack.path.toLowerCase() === String(arg.path).toLowerCase();
    }
    return ack;
  }

  U.session.add({ id: 'dbx', name: 'Dropbox', auth: U.dbxAuth, api: U.dbx });
})();
;
/* js/onedrive-auth.js */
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

  var jget = U.session.readAuthJson, tokenCall = U.session.authExchange(BASE + '/token', 'OneDrive sign-in expired');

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
      var pending = await U.session.beginAuth(PV);
      var q = new URLSearchParams({
        client_id: CID, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: SCOPE,
        code_challenge: pending.challenge, code_challenge_method: 'S256', state: pending.state, prompt: 'select_account'
      });
      location.href = BASE + '/authorize?' + q;
    },
    /* The name and email come with the sign-in, so there is nothing to load. */
    loadAccount: async function () { return tokenAccount(jget(TK)); },
    /* Handle the return from Microsoft (?code=...). 'none' when this return was not started here. */
    finishLogin: async function () {
      var callback = U.session.takeAuthReturn(PV);
      if (!callback) return 'none';
      if (callback.failed) return 'failed';
      try {
        save(await tokenCall({
          grant_type: 'authorization_code', code: callback.code, client_id: CID, redirect_uri: redirect,
          code_verifier: callback.verifier, scope: SCOPE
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
