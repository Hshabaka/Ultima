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
- Not vendored: the optional renderer worker (`pdf.renderer.min.mjs`, only
  used when `GlobalWorkerOptions.rendererSrc` is set), the scripting sandbox
  (this viewer never builds an annotation layer, so embedded PDF scripting
  never runs), and the `cmaps/`, `standard_fonts/`, `wasm/` asset folders.
  Without those assets, CJK CMaps, non-embedded standard fonts beyond system
  substitution, and JBIG2/JPEG2000/ICC decoding may degrade for some files;
  that matches the previous vendoring except the wasm decoders, which were
  plain JavaScript in 3.11.174. Vendoring them is a separate decision.
- To update: take `legacy/build/pdf.min.mjs` and
  `legacy/build/pdf.worker.min.mjs` from the pinned `pdfjs-dist` release,
  store them under the names above, split the worker into three parts, run
  `python3 build/files.py`, and pass `build/pdf-viewer.playwright.mjs`
  (dummy PDF renders online and offline) plus the UI Playwright PDF checks.
  The viewer page runs under a strict CSP (`viewer.html`: no network, no
  storage). The `isEvalSupported` option was removed upstream along with the
  eval-based glyph path it guarded, so the viewer no longer passes it.

No other third-party code is vendored; the app itself has no build step and
no runtime dependencies.
