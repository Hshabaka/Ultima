/* Existing feature tests start after registration. They exercise the downstream
   code with synthetic accounts; the separate item 13 fixture covers actual enrollment. */
export async function installPostEnrollmentFixture(context) {
  await context.addInitScript(() => {
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return;
    const nativeFetch = window.fetch;
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (/ultima-g2-|\.u2data/.test(url))
        return Promise.resolve(new Response(JSON.stringify({error:{code:'itemNotFound',message:'The resource could not be found.'}}), {status:404, headers:{'Content-Type':'application/json'}}));
      return nativeFetch.apply(this, arguments);
    };
    document.addEventListener('load', event => {
      const script = event.target;
      if (!(script instanceof HTMLScriptElement) || !script.src.endsWith('/js/device-registry.js')) return;
      const devices = window.Ultima.devices;
      /* These legacy feature tests run against a provider that holds no generation objects: the typed
         control read answers like Graph does for a missing item, so the build stays enabled and takes
         the legacy path exactly as it would on an account that was never activated. */
      const od = window.Ultima.session.get('od');
      if (od?.auth && !od.auth.identity?.()?.id) {
        /* Only fill a missing account id on a session the row itself established. A row that signs
           out, expires or switches account keeps exactly the identity it set, and a session with no
           identity at all stays signed out. */
        const original = od.auth.identity;
        od.auth.originalIdentity = original;
        /* The synthetic id agrees with the account the row itself bound, so a row that declares its
           own account keeps comparing against it. */
        let boundId = null;
        Promise.resolve().then(() => window.Ultima.store?.getMeta?.('account.' + od.id)).then(m => {
          if (m && typeof m.id === 'string' && m.id) boundId = m.id;
        }).catch(() => {});
        od.auth.identity = function () {
          const who = original.call(od.auth);
          if (who && who.id) return who;
          /* A session this row signed in keeps a synthetic account; a signed-out session, or one the
             row marked as an unidentified sign-in, keeps exactly its own state. */
          if (!who && !(od.auth.signedIn?.() && !od.auth.identityUnverified?.())) return who;
          return {id:boundId || 'fixture-account',email:who?.email || 'fixture@fixture.invalid',name:who?.name || ''};
        };
      }
      Object.assign(devices, {
        ensure: async () => ({}),
        requireAdmission: async () => {},
        permit() {},
        dispatchGuard() { return Object.assign(async () => {}, {assertScope() {}}); },
        success: async () => {},
      });
    }, true);
  });
}

/* Legacy rows stub the provider API method by method, so they never answer the enabled generation
   detection, which asks the store itself for the app folder id and for the typed control object.
   This answers both the way an account that was never activated does: a stable app folder id and no
   control object. It adds no assertion and changes none; it only lets the row take the legacy path
   that a real never-activated account takes. */
export async function installLegacyGenerationStub(context, root = 'fixture-approot', options = {}) {
  await context.addInitScript(({ root, keepReviewRoot }) => {
    const apply = () => {
      const od = window.Ultima?.session?.get?.('od');
      if (!od?.api) return false;
      const answer = api => {
        if (!api) return api;
        /* A row that drives the app folder itself keeps its own reviewRoot; only an api that has none
           gets the fixture answer. An api that still holds the product's reviewRoot keeps it, but a
           row's own route refuses every provider request it does not answer, so that read is answered
           from the fixture app folder instead of failing the fence. A row that assigns its own
           reviewRoot later replaces this wrapper and keeps exactly its own behavior. */
        if (!keepReviewRoot && !api.fixtureReviewRoot) {
          var realRoot = typeof api.reviewRoot === 'function' ? api.reviewRoot : null;
          api.reviewRoot = async function () {
            if (realRoot) { try { return await realRoot.call(api); } catch (e) { /* the row refuses provider traffic */ } }
            return root;
          };
          api.fixtureReviewRoot = true;
        }
        api.readGenerationObject = async () => null;
        return api;
      };
      /* A row that swaps the provider api object later keeps the same answer. */
      let current = answer(od.api);
      Object.defineProperty(od, 'api', { configurable: true, get: () => current, set: value => { current = answer(value); } });
      return true;
    };
    if (apply()) return;
    const timer = setInterval(() => { if (apply()) clearInterval(timer); }, 5);
    setTimeout(() => clearInterval(timer), 20000);
  }, { root, keepReviewRoot: options.keepReviewRoot === true });
}
