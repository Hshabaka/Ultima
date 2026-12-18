# Vendored dependencies

- `pdf.min.js` + `pdf.worker.part1-3.txt`: Mozilla pdf.js **6.5.438**
  (`pdfjs-dist` legacy build, Apache-2.0), pinned. Updated 2026-12-19 (D07)
  from 3.11.174. That version is inside the affected range of
  GHSA-wgrm-67xf-hhpq / CVE-2024-4367 (fixed upstream in 4.2.67; the viewer
  already passed `isEvalSupported: false`, the advisory's workaround), and
  6.5.438 is also past GHSA-hq66-cqwq-w95j / CVE-2026-16633 (affected
  5.6.83 to before 6.2.108). Official sources:
  https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq
  https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j
  https://github.com/mozilla/pdf.js/releases/tag/v6.5.438
  https://mozilla.github.io/pdf.js/
- Upstream now ships ES modules only, so `pdf.min.js` holds the unmodified
  `legacy/build/pdf.min.mjs` and the worker parts hold
  `legacy/build/pdf.worker.min.mjs` split into three text parts (split on
  character boundaries; rejoined they are byte-identical to upstream). The
  historical file names are kept on purpose: the service-worker precache list
  and every static host's JavaScript MIME handling stay unchanged, and
  `js/viewer.js` loads the library with a dynamic `import()` and joins the
  worker parts into a blob: module worker so every part is precached for
  offline use.
- `wasm/openjpeg_nowasm_fallback.js` + `wasm/jbig2_nowasm_fallback.js`
  (with their `LICENSE_*` files): the OpenJPEG (JPEG2000/JPXDecode) and
  JBIG2/CCITT image decoders from the same `pdfjs-dist` release's `wasm/`
  folder, byte-identical to upstream. In 3.11.174 these decoders were plain
  JavaScript inside the worker; upstream later moved them out, so without
  provisioning them those images render blank. `js/viewer.js` passes
  `wasmUrl` (absolute, because the worker runs from a blob:) so pdf.js loads
  them, and the service worker precaches them like every other release file,
  so decoding works offline. Only the `*_nowasm_fallback.js` builds are
  vendored, not the `.wasm` binaries: the viewer CSP deliberately has no
  `wasm-unsafe-eval`, so WebAssembly compilation is refused there and the
  `.wasm` builds could never run (verified: `WebAssembly.instantiate`
  throws a CSP `CompileError`, then pdf.js falls back). `useWasm: false`
  makes pdf.js take the fallback path directly instead of attempting the
  refused compile on every first decode. If the CSP ever gains
  `wasm-unsafe-eval`, vendor the `.wasm` files alongside and drop that flag.
- Not vendored: the optional renderer worker (`pdf.renderer.min.mjs`, only
  used when `GlobalWorkerOptions.rendererSrc` is set), the scripting sandbox
  (this viewer never builds an annotation layer, so embedded PDF scripting
  never runs), and the `cmaps/`, `standard_fonts/` asset folders. Without
  those, CJK CMaps and non-embedded standard fonts beyond system
  substitution may degrade for some files, as with the previous vendoring.
  Also not vendored: `wasm/qcms_bg.wasm` (ICC color-profile conversion).
  Upstream ships it as WebAssembly only, with no `*_nowasm_fallback.js`, so
  under the current CSP it cannot run either; ICCBased images render through
  their alternate color space instead. Provisioning real ICC conversion
  would need a CSP change, which is a separate decision.
- To update: take `legacy/build/pdf.min.mjs` and
  `legacy/build/pdf.worker.min.mjs` from the pinned `pdfjs-dist` release,
  store them under the names above, split the worker into three parts, copy
  `wasm/openjpeg_nowasm_fallback.js`, `wasm/jbig2_nowasm_fallback.js` and
  their licenses into `js/vendor/wasm/`, run `python3 build/files.py`, and
  pass `build/pdf-viewer.playwright.mjs` (plain, JPEG2000 and CCITT dummy
  PDFs render online and offline) plus the UI Playwright PDF checks.
  The viewer page runs under a strict CSP (`viewer.html`: no network, no
  storage). The `isEvalSupported` option was removed upstream along with the
  eval-based glyph path it guarded, so the viewer no longer passes it.

No other third-party code is vendored; the app itself has no build step and
no runtime dependencies.
