/* Prepare only the PDF renderer, never a user's document. Read the expected
   group from the confirmed release cache instead of a network manifest: a
   pre-on-demand worker can confirm this new release, then go offline before
   the new worker takes control. In that case restore the pinned bytes from
   the retained rollback without opening a PDF online first. */
(function () {
'use strict';
const base = new URL('./', location.href);
const metaName = 'ult-release-pointer-v2';
const releaseName = /^ult-release-v2-[a-f0-9]{10}-\d+-[a-f0-9-]+$/;
const pdfFiles = ['js/vendor/pdf.min.js', 'js/vendor/pdf.worker.part1.txt',
  'js/vendor/pdf.worker.part2.txt', 'js/vendor/pdf.worker.part3.txt',
  'js/vendor/wasm/jbig2_nowasm_fallback.js', 'js/vendor/wasm/openjpeg_nowasm_fallback.js'];
const key = path => new URL(path, base).href;
const pointer = async meta => (await meta.match(key('__current-release__')))?.text();
let pending;

async function valid(response, expected) {
  if (!response?.ok) return false;
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') === expected;
}

async function prepare() {
  if (!('caches' in window) || !await caches.has(metaName)) return false;
  const meta = await caches.open(metaName), name = await pointer(meta);
  if (!releaseName.test(name) || !await caches.has(name)) return false;
  const cache = await caches.open(name);
  const pinResponse = await cache.match(key('js/pdf-pack.json'));
  if (!pinResponse) return false;
  const pins = await pinResponse.json();
  if (Object.keys(pins).length !== pdfFiles.length || !pdfFiles.every(f => /^[a-f0-9]{64}$/.test(pins[f]))) return false;
  const have = await Promise.all(pdfFiles.map(f => cache.match(key(f))));
  if (have.every(Boolean)) return name === await pointer(meta);
  const known = await (await meta.match(key('__cleanup-ledger__')))?.json().catch(() => null);
  const names = await caches.keys();
  const prior = [...new Set([...(Array.isArray(known?.known) ? known.known : []), ...names.slice().reverse()])]
    .filter(n => n !== name && releaseName.test(n) && names.includes(n) && !names.includes('ult-installing-' + n));
  let verified;
  for (const previous of prior.slice(0, 2)) {
    const from = await caches.open(previous);
    const group = await Promise.all(pdfFiles.map(f => from.match(key(f))));
    if (group.every(Boolean) && (await Promise.all(group.map((r, i) => valid(r, pins[pdfFiles[i]])))).every(Boolean)) {
      verified = group;
      break;
    }
  }
  if (!verified) {
    if (navigator.onLine === false) return false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 16000);
    try {
      verified = await Promise.all(pdfFiles.map(async (f, i) => {
        let res = have[i];
        if (!await valid(res, pins[f])) {
          // A distinct request bypasses any damaged cached response under the bare URL.
          const uri = new URL(f, base); uri.searchParams.set('pdf-prepare', '1');
          res = await fetch(uri, {cache: 'reload', redirect: 'error', signal: controller.signal});
          if (!await valid(res, pins[f])) throw new Error('PDF asset unavailable');
        }
        return res;
      }));
    } finally {
      clearTimeout(timeout);
    }
  }
  if (name !== await pointer(meta) || !await caches.has(name)) return false;
  for (let i = 0; i < pdfFiles.length; i++) await cache.put(key(pdfFiles[i]), verified[i]);
  return name === await pointer(meta);
}

function preparePdf() {
  if (!pending) {
    const work = navigator.locks?.request ? navigator.locks.request(base.href + 'pdf-prepare', prepare) : prepare();
    pending = work.catch(() => false).finally(() => { pending = null; });
  }
  return pending;
}

window.UltimaPdfOffline = Object.freeze({preparePdf});
})();
