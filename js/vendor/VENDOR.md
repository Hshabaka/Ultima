# Vendored dependencies

- `pdf.min.js` + `pdf.worker.part1-3.txt`: Mozilla pdf.js **3.11.174**
  (`pdfjs-dist` legacy build, Apache-2.0), pinned. The worker is split into
  three text parts and joined into a blob worker by `js/viewer.js` so every
  part is precached for offline use. Updated 2026-12-12 from 2.4.456 (2020).
  To update: take `legacy/build/pdf.min.js` and `legacy/build/pdf.worker.min.js`
  from the pinned `pdfjs-dist` release, split the worker into three parts,
  run `python3 build/files.py`, and pass the UI Playwright PDF checks.
  The viewer page runs under a strict CSP (`viewer.html`: no network, no
  storage) and pdf.js is opened with `isEvalSupported: false`.

No other third-party code is vendored; the app itself has no build step and
no runtime dependencies.
