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
  /* Android app shell: sign-in and tokens are native (system browser + PKCE,
     redirect msauth://<package>/<signature hash>, tokens encrypted in
     app-private storage with an Android Keystore key). JS only ever receives
     a short-lived access token to call Graph; the refresh token never enters
     the WebView, the data block, or any export. */
  var bridge = (window.UltimaAndroid && window.UltimaAndroid.odLogin) ? window.UltimaAndroid : null;
  var ANDROID_REDIRECT = 'msauth://com.hshabaka.ultima/%2FEUaIqnsj2Q%2FHh7aXytMRAW7qj0%3D';
  /* Desktop single file (file://): no hosted redirect and no local server.
     Microsoft returns to this loopback address, the browser shows a
     "can't reach this page" error, and the user copies the full address
     (it carries ?code=...&state=...) back into Ultima. The code is useless
     without the PKCE verifier kept only in this tab. Register this exact
     URI under "Mobile and desktop applications" in Entra. Device-code flow
     was spiked 2026-12-16: the app registration is not marked public-client
     (AADSTS70002) and the devicecode endpoint sends no CORS header, so a
     file:// page cannot read its response; token + Graph endpoints do send
     Access-Control-Allow-Origin: *, which is what makes this route work. */
  var FILE_REDIRECT = 'http://localhost/ultima-auth';
  var isFile = !bridge && !!window.__ULTIMA_SINGLE_FILE__ && location.protocol === 'file:';
  var pendingManual = null;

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

  function bridgeAccount() {
    try { return JSON.parse(bridge.odAccount() || 'null'); } catch (e) { return null; }
  }
  /* Build the authorize URL the native side opens in the system browser.
     Pure given verifier/state/challenge, so tests can pin its shape. */
  function authorizeUrl(verifierChallenge, state, redirectUri) {
    var q = new URLSearchParams({
      client_id: CID, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query', scope: SCOPE,
      code_challenge: verifierChallenge, code_challenge_method: 'S256', state: state, prompt: 'select_account'
    });
    return BASE + '/authorize?' + q;
  }
  /* Parse the msauth:// redirect the native side received. Returns
     {code, state} / {error} / null when it is not our redirect. */
  function parseRedirect(url) {
    try {
      var u = new URL(url);
      if (u.protocol !== 'msauth:' || u.host !== 'com.hshabaka.ultima') return null;
      var p = u.searchParams;
      if (p.has('error')) return { error: p.get('error') };
      if (!p.has('code')) return null;
      return { code: p.get('code'), state: p.get('state') };
    } catch (e) { return null; }
  }

  async function tokenCall(body) {
    var r;
    try {
      r = await fetch(BASE + '/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body)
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
  function save(t, old) {
    var now = Date.now();
    var o = { access: t.access_token, refresh: t.refresh_token || (old && old.refresh), exp: now + (t.expires_in || 3600) * 1000 - 60000 };
    /* Microsoft keeps the original refresh-token deadline on renewal. Legacy sessions have no known start. */
    if (o.refresh && (!old || Number.isFinite(old.signedInAt))) o.signedInAt = old ? old.signedInAt : now;
    localStorage.setItem(TK, JSON.stringify(o));
    if (t.id_token) { var c = claims(t.id_token); if (c) localStorage.setItem(AC, JSON.stringify(c)); }
    return o;
  }

  /* Parse what the user pasted back: the full localhost address, a bare
     query string, or just the code. Returns {code,state} / {error} / null. */
  function parsePasted(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    try {
      var u = new URL(t);
      if (u.protocol !== 'http:' || u.hostname !== 'localhost' || u.pathname !== '/ultima-auth') return null;
      var p = u.searchParams;
      if (p.has('error')) return { error: p.get('error') };
      if (!p.has('code')) return null;
      return { code: p.get('code'), state: p.get('state') };
    } catch (e) { /* not a URL: fall through */ }
    if (/^[A-Za-z0-9._~+\/-]{20,}$/.test(t) && t.indexOf('=') < 0) return { code: t, state: null };
    return null;
  }
  async function completeManual(text) {
    if (!pendingManual) throw new Error('Start sign-in again');
    var got = parsePasted(text);
    if (!got) throw new Error('That does not look like the copied address');
    if (got.error) throw new Error('Microsoft sign-in was not completed (' + got.error + ')');
    if (got.state && got.state !== pendingManual.state) throw new Error('That address is from an older sign-in attempt; start again');
    var pend = pendingManual;
    save(await tokenCall({
      grant_type: 'authorization_code', code: got.code, client_id: CID, redirect_uri: FILE_REDIRECT,
      code_verifier: pend.verifier, scope: SCOPE
    }));
    pendingManual = null;
    try { sessionStorage.removeItem(PV); } catch (e) {}
  }
  function manualLoginDialog(url) {
    return new Promise(function (resolve, reject) {
      var el = U.el, body = el('div'), done = false;
      function finish(fn, v) { if (!done) { done = true; fn(v); } }
      body.appendChild(el('p', '١) دوس «فتح تسجيل دخول Microsoft» وسجّل دخولك في التبويب الجديد. ٢) بعد الموافقة هيظهر خطأ «تعذر الوصول إلى هذه الصفحة» على عنوان localhost — ده طبيعي ومقصود، مفيش خادم شغال. ٣) انسخ العنوان كله من شريط العنوان والصقه هنا ودوس «إكمال الربط».', 'ptext'));
      var open = el('button', 'فتح تسجيل دخول Microsoft', 'ubtn pri'); open.type = 'button';
      open.onclick = function () { window.open(url, '_blank'); };
      body.appendChild(open);
      var ta = el('textarea', null, 'vtxtarea');
      ta.rows = 3; ta.placeholder = 'الصق العنوان هنا: http://localhost/ultima-auth?code=...';
      ta.style.cssText = 'width:100%;margin-top:10px;direction:ltr;text-align:left';
      ta.setAttribute('aria-label', 'Copied Microsoft sign-in address');
      body.appendChild(ta);
      var msg = el('div', '', 'note'); msg.setAttribute('aria-live', 'polite'); body.appendChild(msg);
      var bar = el('div', null, 'bar');
      var cancel = el('button', 'إلغاء', 'ubtn'); cancel.type = 'button';
      cancel.onclick = function () { pendingManual = null; U.modal.close(); };
      var go = el('button', 'إكمال الربط', 'ubtn pri'); go.type = 'button';
      go.onclick = async function () {
        go.disabled = true; msg.textContent = 'جارٍ إكمال الربط…';
        try { await completeManual(ta.value); finish(resolve); U.modal.close(); }
        catch (e) { msg.textContent = 'ما كملش: ' + (e && e.message || e) + ' — اتأكد إنك نسخت العنوان كله بعد الموافقة.'; go.disabled = false; }
      };
      bar.appendChild(cancel); bar.appendChild(go); body.appendChild(bar);
      U.modal.open('ربط OneDrive من الملف المحلي', body, { onClose: function () { finish(reject, new Error('OneDrive sign-in cancelled')); } });
    });
  }

  /* A valid access token, refreshed when it is about to expire. force = true refreshes now.
     Parallel callers (the push workers) share one in-flight refresh instead of each starting their own. */
  var refreshing = null;
  async function access(force) {
    if (bridge) {
      var tok = bridge.odAccessToken(!!force);
      return tok || null;
    }
    var savedToken = localStorage.getItem(TK), t = jget(TK);
    if (!t) return null;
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
    return renewed ? renewed.access : null;
  }

  U.odAuth = {
    signedIn: function () { return bridge ? !!bridge.odSignedIn() : !!jget(TK); },
    token: access,
    /* Not a provider-supplied expiry or a promise the sign-in will last. Never use this to block access. */
    renewalEstimate: function () {
      if (bridge || isFile) return null;   /* native/file refresh tokens are not on the SPA 24h clock */
      var t = jget(TK);
      if (!t || !t.refresh || !Number.isFinite(t.signedInAt) || t.signedInAt <= 0) return null;
      return { start: t.signedInAt, end: t.signedInAt + SPA_LIFETIME };
    },
    account: function () { return bridge ? bridgeAccount() : jget(AC); },
    /* Who is signed in, for sync's account binding (see claims above). Sessions saved
       before ids were kept identify by email until the next sign-in records the oid. */
    identity: function () {
      var a = bridge ? bridgeAccount() : jget(AC);
      return a && (a.id || a.email) ? { id: a.id || '', email: a.email || '', name: a.name || '' } : null;
    },
    /* Go to Microsoft to sign in. */
    login: async function () {
      if (bridge) {
        /* First sync must not upload the untouched welcome seed. */
        if (U.singleFile && U.singleFile.dropUntouchedSeed) U.singleFile.dropUntouchedSeed();
        var v2 = rnd(48), s2 = rnd(16);
        var h2 = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v2));
        return new Promise(function (resolve, reject) {
          window.__ultimaOdAuthDone = function (ok, message) {
            delete window.__ultimaOdAuthDone;
            if (ok) resolve(); else reject(new Error(message || 'OneDrive sign-in did not finish'));
          };
          bridge.odLogin(authorizeUrl(b64u(h2), s2, ANDROID_REDIRECT), v2, s2, ANDROID_REDIRECT);
        });
      }
      if (isFile) {
        if (U.singleFile && U.singleFile.dropUntouchedSeed) U.singleFile.dropUntouchedSeed();
        var fv = rnd(48), fs = rnd(16);
        var fh = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fv));
        pendingManual = { verifier: fv, state: fs };
        return manualLoginDialog(authorizeUrl(b64u(fh), fs, FILE_REDIRECT));
      }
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
    loadAccount: async function () { return bridge ? bridgeAccount() : jget(AC); },
    /* Handle the return from Microsoft (?code=...). 'none' when this return was not started here. */
    finishLogin: async function () {
      if (bridge) return 'none';   /* the native side completes sign-in and calls back */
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
      if (bridge) { bridge.odLogout(); return; }
      localStorage.removeItem(TK);
      localStorage.removeItem(AC);
      sessionStorage.removeItem(PV);
    }
  };
  U.odAuth._test = { authorizeUrl: authorizeUrl, parseRedirect: parseRedirect, ANDROID_REDIRECT: ANDROID_REDIRECT, FILE_REDIRECT: FILE_REDIRECT, parsePasted: parsePasted, completeManual: completeManual, setPending: function (v, s) { pendingManual = { verifier: v, state: s }; } };
})();
