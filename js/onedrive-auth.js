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
  /* Local single file in ANY non-hosted context: file:// on desktop, but
     also content:// when Android opens the downloaded HTML from Files/
     WhatsApp (Hossam's phone, 2026-12-16: Settings showed Connect with no
     paste box because this check demanded file:). Hosted http(s) keeps
     the normal SPA redirect; the Android app shell uses the bridge. */
  var isFile = !bridge && !!window.__ULTIMA_SINGLE_FILE__ &&
    location.protocol !== 'http:' && location.protocol !== 'https:';
  /* Pending manual sign-in (file:// paste flow). Kept in localStorage (sessionStorage
     fallback/migration) so switching tabs, closing the dialog, reloading, or Android
     dropping a content:// tab session never loses the paste step: a persistent banner
     offers the way back until it completes, is cancelled, or goes stale. The verifier
     never enters the data block or the saved file. */
  var PMK = 'ultima.od.manual', PENDING_TTL = 30 * 60 * 1000;
  var pendingManual = null, pendingWaiter = null, pendingPromise = null;
  var pasteDialogOpen = false, pasteField = null, pendingBanner = null;
  function savePending() {
    var raw = pendingManual ? JSON.stringify(pendingManual) : null, stored = false;
    try { if (raw) { localStorage.setItem(PMK, raw); stored = true; } else localStorage.removeItem(PMK); } catch (e) {}
    try {
      if (raw && !stored) sessionStorage.setItem(PMK, raw);
      else if (!raw) sessionStorage.removeItem(PMK);
    } catch (e) {}
    paintPendingBanner();
  }
  function loadPending() {
    if (pendingManual && Date.now() - pendingManual.at < PENDING_TTL) return pendingManual;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(PMK)); } catch (e) {}
    if (!saved) { try { saved = JSON.parse(sessionStorage.getItem(PMK)); } catch (e) {} }
    if (saved && saved.verifier && saved.state && saved.url && Date.now() - saved.at < PENDING_TTL) {
      pendingManual = saved;
      savePending(); /* migrate any sessionStorage copy into localStorage */
    } else {
      pendingManual = null;
      try { localStorage.removeItem(PMK); } catch (e) {}
      try { sessionStorage.removeItem(PMK); } catch (e) {}
    }
    return pendingManual;
  }
  function clearPending() { pendingManual = null; savePending(); }
  function paintPendingBanner() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!pendingBanner) {
      pendingBanner = document.createElement('button');
      pendingBanner.type = 'button';
      pendingBanner.id = 'ultima-od-pending';
      pendingBanner.textContent = 'أكمل ربط OneDrive — الصق الرابط هنا';
      pendingBanner.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:59;' +
        'background:#16a34a;color:#fff;border:0;border-radius:999px;padding:14px 22px;font:inherit;font-weight:600;' +
        'font-size:16px;box-shadow:0 8px 24px rgba(0,0,0,.35);cursor:pointer;max-width:92vw';
      pendingBanner.onclick = function () { if (loadPending()) manualLoginDialog(pendingManual.url); };
      document.body.appendChild(pendingBanner);
    }
    pendingBanner.hidden = !(isFile && pendingManual && !pasteDialogOpen);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || !isFile || !loadPending()) return;
      if (pasteDialogOpen && pasteField) pasteField.focus();
      else paintPendingBanner();
    });
    window.addEventListener('focus', function () {
      if (!isFile || !loadPending()) return;
      if (pasteDialogOpen && pasteField) pasteField.focus();
      else paintPendingBanner();
    });
  }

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
      /* Keep Microsoft's own error codes: collapsing every 400 into "sign-in
         expired" hid the real cause (code already redeemed, ~1-minute code
         expiry, PKCE verifier mismatch, app-registration config). Only the
         OAuth error name + AADSTS code are kept/shown, never descriptions
         with ids, codes, or tokens. */
      var info = null;
      try { info = await r.json(); } catch (x) {}
      var desc = info && info.error_description ? String(info.error_description) : '';
      var m = desc.match(/AADSTS\d+/);
      var bad = r.status === 400 || r.status === 401;
      var e = new Error(bad ? 'OneDrive sign-in expired' : 'token ' + r.status);
      e.kind = bad ? 'auth' : 'server';
      e.oauth = info && info.error ? String(info.error) : '';
      e.msCode = m ? m[0] : (info && info.error_codes && info.error_codes[0] ? 'AADSTS' + info.error_codes[0] : '');
      e.status = r.status;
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

  /* Parse what the user pasted back, tolerantly: full localhost address,
     address without scheme, bare query string, code=...&state=... fragment,
     or a paste that lost its prefix but still carries code+state. Phone
     copy/paste truncates and wraps, so whitespace inside is dropped and
     parameters are found wherever they are. A state is always checked
     against the pending attempt by the caller; nothing here trusts it.
     Returns {code,state} / {error} / {bad:'empty'|'no-code'|'truncated'}. */
  function parsePasted(text) {
    var t = String(text || '').replace(/\s+/g, '').replace(/^["'<]+|["'>]+$/g, '');
    if (!t) return { bad: 'empty' };
    function param(name) {
      var m = t.match(new RegExp('(?:^|[?&#])' + name + '=([^&#]+)'));
      if (!m) return null;
      try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
    }
    var err = param('error');
    if (err) return { error: err };
    var code = param('code'), state = param('state');
    if (code) return { code: code, state: state };
    /* No code= label. A fragment ending in &state=... whose head looks like
       a Microsoft code (contains * or !) but is far shorter than a real
       code (~700 chars) was truncated at the start: unrecoverable, and
       sending it would only burn the attempt with a vague Microsoft error. */
    var si = t.indexOf('&state=');
    if (si > 0) {
      var head = t.slice(0, si);
      if (/^[A-Za-z0-9._~+\/*!-]{20,}$/.test(head)) {
        if (head.length < 250 && /[*!]/.test(head)) return { bad: 'truncated', state: param('state') };
        return { code: head, state: param('state') };
      }
      return { bad: 'no-code' };
    }
    if (/^[A-Za-z0-9._~+\/*!-]{20,}$/.test(t)) {
      if (t.length < 250 && /[*!]/.test(t)) return { bad: 'truncated', state: null };
      return { code: t, state: null };
    }
    return { bad: 'no-code' };
  }
  function manualError(kind, message, detail) {
    var e = new Error(message + (detail ? ' [رمز الخطأ: ' + detail + ']' : ''));
    e.kind = kind; e.detail = detail || '';
    return e;
  }
  /* Microsoft authorization codes live about a minute and redeem once.
     Fingerprint (never store) each code we send, so re-pasting the same
     address gets a precise local answer instead of a second doomed call. */
  function codeFingerprint(code) {
    var h = 5381;
    for (var i = 0; i < code.length; i++) h = ((h << 5) + h + code.charCodeAt(i)) >>> 0;
    return code.length + ':' + h.toString(36);
  }
  async function completeManual(text) {
    if (!loadPending()) throw manualError('no-pending', 'لسه ما بدأتش الربط: دوس Connect الأول، سجّل دخولك عند Microsoft، وبعدين الصق العنوان هنا على طول.', 'NO-PENDING');
    var got = parsePasted(text);
    if (got.bad === 'empty') throw manualError('paste-empty', 'خانة اللصق فاضية: الصق عنوان صفحة الخطأ كله هنا ودوس «إكمال الربط».', 'PASTE-EMPTY');
    if (got.bad === 'truncated') throw manualError('paste-truncated', 'اللي لصقته ناقص أوله، فالكود مش كامل. ارجع لتبويب localhost، دوس شريط العنوان واختار نسخ، والصق من جديد. ولو عدّت دقيقة، افتح تسجيل دخول Microsoft من جديد والصق العنوان الجديد فورًا.', 'PASTE-TRUNCATED');
    if (got.bad) throw manualError('paste-no-code', 'اللي لصقته مش فيه كود الربط. انسخ عنوان صفحة خطأ localhost كله من شريط العنوان والصقه هنا.', 'PASTE-NO-CODE');
    if (got.error) throw manualError('ms-denied', 'Microsoft ما كمّلتش تسجيل الدخول (' + got.error + '). افتح تسجيل دخول Microsoft من جديد ووافق، وبعدين الصق العنوان الجديد فورًا.', got.error);
    if (got.state && got.state !== pendingManual.state) throw manualError('state-mismatch', 'العنوان ده من محاولة ربط تانية أو قديمة، فمش هينفع مع المحاولة الحالية. افتح تسجيل دخول Microsoft من الزرار اللي هنا، وبعد الموافقة انسخ العنوان الجديد والصقه فورًا.', 'STATE-MISMATCH');
    var pend = pendingManual, fp = codeFingerprint(got.code);
    if (pend.tried === fp) throw manualError('code-used', 'الكود ده اتبعت قبل كده، وكود Microsoft بيشتغل مرة واحدة بس. افتح تسجيل دخول Microsoft من جديد، وبعد الموافقة انسخ العنوان الجديد والصقه فورًا (الكود عمره حوالي دقيقة).', 'CODE-USED');
    pend.tried = fp; savePending();
    try {
      save(await tokenCall({
        grant_type: 'authorization_code', code: got.code, client_id: CID, redirect_uri: FILE_REDIRECT,
        code_verifier: pend.verifier, scope: SCOPE
      }));
    } catch (e) {
      var detail = e.msCode || e.oauth || ('HTTP-' + (e.status || '?'));
      if (e.kind === 'network') throw manualError('network', 'مفيش اتصال بـMicrosoft دلوقتي. شغّل النت وافتح تسجيل دخول Microsoft من جديد والصق عنوانًا جديدًا، لأن الكود القديم ممكن يكون اتحرق.', 'NETWORK');
      if (e.msCode === 'AADSTS54005') throw manualError('code-used', 'Microsoft قالت إن الكود ده اتستخدم قبل كده، وهو بيشتغل مرة واحدة بس. افتح تسجيل دخول Microsoft من جديد والصق العنوان الجديد فورًا.', detail);
      if (e.msCode === 'AADSTS50148' || e.msCode === 'AADSTS501481') throw manualError('verifier-mismatch', 'الكود ده مش من محاولة الربط الحالية (غالبًا من تبويب أو نسخة ملف تانية). افتح تسجيل دخول Microsoft من الزرار اللي هنا في نفس التبويب، والصق العنوان الجديد فورًا.', detail);
      if (e.oauth === 'invalid_grant') throw manualError('code-expired', 'Microsoft رفضت الكود: غالبًا انتهى (عمره حوالي دقيقة) أو اتستخدم. افتح تسجيل دخول Microsoft من جديد، وبعد الموافقة انسخ العنوان والصقه فورًا من غير ما تستنى.', detail);
      if (e.oauth === 'invalid_request' || e.msCode === 'AADSTS7000218' || e.msCode === 'AADSTS9002327' || e.msCode === 'AADSTS70002') throw manualError('ms-config', 'Microsoft رفضت طلب الربط نفسه، دي مشكلة إعدادات تسجيل التطبيق مش اللصق. ابعت صورة الرسالة دي لجارفس.', detail);
      throw manualError('ms-rejected', 'Microsoft رفضت إكمال الربط. افتح تسجيل دخول Microsoft من جديد والصق عنوانًا جديدًا فورًا، ولو اتكررت ابعت صورة الرسالة دي لجارفس.', detail);
    }
    clearPending();
    try { sessionStorage.removeItem(PV); } catch (e) {}
  }
  /* The paste dialog. Closing it (x, outside tap, Esc) does NOT cancel the
     sign-in: the banner stays on screen as the way back, with the same
     verifier/state, so the address already copied still works. Only the
     explicit cancel button abandons the attempt. */
  function manualLoginDialog(url) {
    var el = U.el, body = el('div'), settled = false;
    body.appendChild(el('p', '١) دوس «فتح تسجيل دخول Microsoft» وسجّل دخولك في التبويب الجديد.\n٢) بعد الموافقة هيظهر خطأ «تعذر الوصول إلى هذه الصفحة» على عنوان localhost — ده طبيعي ومقصود، مفيش خادم شغال.\n٣) انسخ العنوان كله من شريط العنوان، وارجع للتبويب ده والصقه في المربع اللي تحت ودوس «إكمال الربط» فورًا — الكود عمره حوالي دقيقة وبيشتغل مرة واحدة.\nلو قفلت النافذة دي أو بدّلت التبويب، هتلاقي زرار أخضر تحت «أكمل ربط OneDrive» يرجّعك هنا.', 'ptext'));
    var open = el('button', 'فتح تسجيل دخول Microsoft', 'ubtn pri'); open.type = 'button';
    open.onclick = function () { window.open(url, '_blank'); };
    body.appendChild(open);
    var lab = el('p', 'الصق الرابط هنا:', 'ptext');
    lab.style.cssText = 'margin-top:14px;font-weight:700;font-size:16px';
    body.appendChild(lab);
    var ta = el('textarea', null, 'vtxtarea');
    ta.rows = 3; ta.placeholder = 'الصق العنوان هنا: http://localhost/ultima-auth?code=...';
    ta.style.cssText = 'width:100%;margin-top:6px;direction:ltr;text-align:left;border:2px solid #16a34a;border-radius:10px;padding:10px;box-sizing:border-box';
    ta.setAttribute('aria-label', 'الصق رابط تسجيل دخول Microsoft هنا');
    body.appendChild(ta);
    var msg = el('div', '', 'note'); msg.setAttribute('aria-live', 'polite'); body.appendChild(msg);
    var bar = el('div', null, 'bar');
    var cancel = el('button', 'إلغاء الربط', 'ubtn'); cancel.type = 'button';
    cancel.onclick = function () {
      settled = true; clearPending();
      var w = pendingWaiter; pendingWaiter = null; pendingPromise = null;
      U.modal.close();
      if (w) w.reject(new Error('OneDrive sign-in cancelled'));
    };
    var go = el('button', 'إكمال الربط', 'ubtn pri'); go.type = 'button';
    go.onclick = async function () {
      go.disabled = true; msg.textContent = 'جارٍ إكمال الربط…';
      try {
        await completeManual(ta.value);
        settled = true;
        var w = pendingWaiter; pendingWaiter = null; pendingPromise = null;
        U.modal.close();
        if (w) w.resolve();
        else if (U.runSync) U.runSync(true).then(function () { if (U.refresh) U.refresh(); });
      } catch (e) { msg.textContent = 'ما كملش: ' + (e && e.message || e); go.disabled = false; }
    };
    bar.appendChild(cancel); bar.appendChild(go); body.appendChild(bar);
    pasteDialogOpen = true; pasteField = ta; paintPendingBanner();
    U.modal.open('ربط OneDrive من الملف المحلي', body, { onClose: function () {
      pasteDialogOpen = false; pasteField = null;
      if (!settled) paintPendingBanner();   /* dismissed, not cancelled: banner is the way back */
    } });
    ta.focus();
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
        if (!loadPending()) {
          var fv = rnd(48), fs = rnd(16);
          var fh = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fv));
          pendingManual = { verifier: fv, state: fs, url: authorizeUrl(b64u(fh), fs, FILE_REDIRECT), at: Date.now() };
          savePending();
        }
        if (!pendingPromise) {
          pendingPromise = new Promise(function (resolve, reject) { pendingWaiter = { resolve: resolve, reject: reject }; });
        }
        manualLoginDialog(pendingManual.url);
        return pendingPromise;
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
    /* Single-file Settings paste box: the always-findable completion path.
       It completes the SAME pending attempt Connect started; it never
       regenerates verifier/state, so an address already copied stays valid. */
    manualMode: function () { return isFile; },
    hasPendingManual: function () { return isFile && !!loadPending(); },
    pendingManualUrl: function () { return isFile && loadPending() ? pendingManual.url : null; },
    completeManualPaste: async function (text) {
      await completeManual(text);
      var w = pendingWaiter; pendingWaiter = null; pendingPromise = null;
      if (w) w.resolve();
    },
    cancelManual: function () {
      clearPending();
      var w = pendingWaiter; pendingWaiter = null; pendingPromise = null;
      if (w) w.reject(new Error('OneDrive sign-in cancelled'));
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
      clearPending();
    }
  };
  if (isFile && loadPending()) {
    if (typeof document !== 'undefined' && document.body) paintPendingBanner();
    else if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', paintPendingBanner);
  }
  U.odAuth._test = { authorizeUrl: authorizeUrl, parseRedirect: parseRedirect, ANDROID_REDIRECT: ANDROID_REDIRECT, FILE_REDIRECT: FILE_REDIRECT, parsePasted: parsePasted, completeManual: completeManual, setPending: function (v, s, url) { pendingManual = { verifier: v, state: s, url: url || 'https://example.test/auth', at: Date.now() }; savePending(); }, loadPending: loadPending, clearPending: clearPending, PENDING_TTL: PENDING_TTL, pendingKey: PMK };
})();
