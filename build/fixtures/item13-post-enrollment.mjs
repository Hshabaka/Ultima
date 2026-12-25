/* Existing feature tests start after registration. They exercise the downstream
   code with synthetic accounts; the separate item 13 fixture covers actual enrollment. */
export async function installPostEnrollmentFixture(context) {
  await context.addInitScript(() => {
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return;
    document.addEventListener('load', event => {
      const script = event.target;
      if (!(script instanceof HTMLScriptElement) || !script.src.endsWith('/js/device-registry.js')) return;
      const devices = window.Ultima.devices;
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
