# Published file and function index

Release manifest **b560ce5e31** · **43 served paths** · **4,789,714 bytes**.

First-party JavaScript: **5126** definitions; vendored JavaScript: **7657** definitions across four logical units; historical Python: **2** definitions. First-party uses: **13830** indexed sites (a conditional site can appear on more than one definition).

The approved set is the union of the production precache, optional PDF pack and explicitly served extras. `./` in the release manifest is the `index.html` file, not another file. View entry points, cross-file impact and definitions by opening each registry row.

| Published file | Role | Functions starting here | Delivery |
| --- | --- | ---: | --- |
| [build/files.py](build--files.py.md) | Historical Python file walker/manifest helper pinned in the served allowlist. | 2 | serve-only |
| [css/viewer.css](css--viewer.css.md) | File viewer document layout, media fit, PDF presentation and fallback styles. | 0 | precache |
| [files.json](files.json.md) | Generated release ID and verifiable offline shell asset list. | 0 | serve-only |
| [icons/ultima-192.png](icons--ultima-192.png.md) | 192px app install icon. | 0 | precache |
| [icons/ultima-512.webp](icons--ultima-512.webp.md) | 512px standard app icon, WebP. | 0 | precache |
| [icons/ultima-maskable-512.png](icons--ultima-maskable-512.png.md) | 512px maskable app icon with a mask-safe area. | 0 | precache |
| [index.html](index.html.md) | Main application shell, startup DOM, early theme, classic script order and lazy integrity attributes. | 0 | serve-only |
| [js/backup.js](js--backup.js.md) | ZIP/light export, verified import, read-only local workspace, and automatic snapshots and retention. | 201 | precache |
| [js/cloud-picker.js](js--cloud-picker.js.md) | Lazy file picker for cloud attachments, including provider selection and choices. | 30 | precache |
| [js/device-registry.js](js--device-registry.js.md) | Owns OneDrive-backed device membership, admission, pause and cloud-first enrollment or rejoin. | 149 | precache |
| [js/file-size-policy.js](js--file-size-policy.js.md) | Named size ceilings for user data, transport and viewer with specific units. | 1 | precache |
| [js/generation-bundle.js](js--generation-bundle.js.md) | Generated bundle: the OneDrive provider plus the verified-generation modules (authority, codec, runtime, device register, coordinator, fence, purge, weekly retirement). | 823 | precache |
| [js/graph-model.js](js--graph-model.js.md) | Read-only graph node, edge, source and inclusion model. | 39 | precache |
| [js/graph.js](js--graph.js.md) | Graph canvas drawing, interactions, isolation, motion and accessibility. | 116 | precache |
| [js/home-network-dock.js](js--home-network-dock.js.md) | Home/nav dock, Home/Tabs gestures, animated network view, shortcuts and pointer/keyboard interactions. | 101 | precache |
| [js/pdf-offline.js](js--pdf-offline.js.md) | Optional local preparation of the pinned PDF renderer, not a document downloader. | 17 | precache |
| [js/pdf-pack.json](js--pdf-pack.json.md) | Generated per-file digest map for the six PDF renderer assets. | 0 | precache |
| [js/pwa.js](js--pwa.js.md) | Browser-side service worker registration, update check/notice and cache repair handoff. | 15 | precache |
| [js/registry.js](js--registry.js.md) | Route/view registry, session guard, render lifecycle, overlay stack and lazy script loader. | 58 | precache |
| [js/store.js](js--store.js.md) | Local IndexedDB, transactions, queue, blobs/metadata, preference/compatibility access, browser persistence and editing coordination. | 398 | precache |
| [js/tagpage.js](js--tagpage.js.md) | Lazy Tag Details view plus private read model for filtering, grouping and calendar modes. | 220 | precache |
| [js/tasks-model.js](js--tasks-model.js.md) | Read-only task collection, filter/group behavior and rank planning. | 34 | precache |
| [js/theme.js](js--theme.js.md) | Applies the saved theme before first paint and exposes theme modes. | 9 | precache |
| [js/vendor/VENDOR.md](js--vendor--VENDOR.md.md) | Published PDF.js provenance, version, packaging and upgrade notes. | 0 | serve-only |
| [js/vendor/pdf.min.js](js--vendor--pdf.min.js.md) | Pinned upstream PDF.js legacy ES module for the PDF client API. | 3065 | PDF pack |
| [js/vendor/pdf.worker.part1.txt](js--vendor--pdf.worker.part1.txt.md) | First text fragment of the pinned PDF.js legacy worker module. | 1258 | PDF pack |
| [js/vendor/pdf.worker.part2.txt](js--vendor--pdf.worker.part2.txt.md) | Second text fragment of the pinned PDF.js legacy worker module. | 745 | PDF pack |
| [js/vendor/pdf.worker.part3.txt](js--vendor--pdf.worker.part3.txt.md) | Third text fragment of the pinned PDF.js legacy worker module. | 2133 | PDF pack |
| [js/vendor/wasm/LICENSE_JBIG2](js--vendor--wasm--LICENSE_JBIG2.md) | Upstream copyright/license terms for the JBIG2 decoder package. | 0 | precache |
| [js/vendor/wasm/LICENSE_OPENJPEG](js--vendor--wasm--LICENSE_OPENJPEG.md) | Upstream copyright/license terms for OpenJPEG. | 0 | precache |
| [js/vendor/wasm/LICENSE_PDFJS_JBIG2](js--vendor--wasm--LICENSE_PDFJS_JBIG2.md) | PDF.js distribution notice for the JBIG2 integration. | 0 | precache |
| [js/vendor/wasm/LICENSE_PDFJS_OPENJPEG](js--vendor--wasm--LICENSE_PDFJS_OPENJPEG.md) | PDF.js distribution notice for the OpenJPEG integration. | 0 | precache |
| [js/vendor/wasm/jbig2_nowasm_fallback.js](js--vendor--wasm--jbig2_nowasm_fallback.js.md) | Pinned JS fallback for JBIG2/CCITT decoding. | 234 | PDF pack |
| [js/vendor/wasm/openjpeg_nowasm_fallback.js](js--vendor--wasm--openjpeg_nowasm_fallback.js.md) | Pinned JS fallback for OpenJPEG JPEG2000/JPX decoding. | 222 | PDF pack |
| [js/viewer.js](js--viewer.js.md) | Standalone same-origin blob viewer for allowed media and lazy, windowed PDF rendering. | 29 | precache |
| [js/workspace-core-bundle.js](js--workspace-core-bundle.js.md) | Generated bundle: cloud files, format, guard, sync presentation, sync, tree, fields, task state, page label, cloud UI, audio, record and tags modules. | 1030 | precache |
| [js/workspace-transport-bundle.js](js--workspace-transport-bundle.js.md) | Generated bundle: modal, shared provider transport, Dropbox, OneDrive auth and the OneDrive file layer, concatenated in the approved order. | 150 | precache |
| [js/workspace-ui-bundle.js](js--workspace-ui-bundle.js.md) | Generated bundle: app shell and screens (outline rules, connectors, page picker, editor, selection, item page, alerts, graph, search, tasks, settings, views). | 1598 | precache |
| [js/zip.js](js--zip.js.md) | Small ZIP writer/reader and bounded structural inspection used by workspace backups. | 13 | precache |
| [manifest.webmanifest](manifest.webmanifest.md) | PWA install metadata, launch path, icon mapping and app colors. | 0 | precache |
| [sw.js](sw.js.md) | Service worker: stage/verify a release, route cached requests and manage the optional PDF cache. | 95 | serve-only |
| [viewer.html](viewer.html.md) | Separate minimal file-viewer document with CSP, viewer layout and script loading. | 0 | precache |
| [workspace-shell.css](workspace-shell.css.md) | Generated shell stylesheet: css/app.css and quiet-focus-network.css concatenated inside one cascade layer. | 0 | precache |

[Read this registry](../README.md) · [Together-change guide](../change-guide.md) · [Resolved and unresolved dynamic wiring](../dispatch.md) · [Duplicate groups](DUPLICATES.md) · [Coverage and hashes](COVERAGE.json)
