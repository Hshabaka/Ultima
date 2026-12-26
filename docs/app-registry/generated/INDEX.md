# Published file and function index

Release manifest **e3fdf15e50** · **75 served paths** · **4,493,114 bytes**.

First-party JavaScript: **4098** definitions; vendored JavaScript: **7657** definitions across four logical units; historical Python: **2** definitions. First-party uses: **10893** indexed sites (a conditional site can appear on more than one definition).

The approved set is the union of the production precache, optional PDF pack and explicitly served extras. `./` in the release manifest is the `index.html` file, not another file. View entry points, cross-file impact and definitions by opening each registry row.

| Published file | Role | Functions starting here | Delivery |
| --- | --- | ---: | --- |
| [build/files.py](build--files.py.md) | Historical Python file walker/manifest helper pinned in the served allowlist. | 2 | serve-only |
| [css/app.css](css--app.css.md) | Main app palette, layout, controls and per-surface styles. | 0 | precache |
| [css/viewer.css](css--viewer.css.md) | File viewer document layout, media fit, PDF presentation and fallback styles. | 0 | precache |
| [files.json](files.json.md) | Generated release ID and verifiable offline shell asset list. | 0 | serve-only |
| [icons/ultima-192.png](icons--ultima-192.png.md) | 192px app install icon. | 0 | precache |
| [icons/ultima-512.png](icons--ultima-512.png.md) | 512px standard app icon. | 0 | precache |
| [icons/ultima-maskable-512.png](icons--ultima-maskable-512.png.md) | 512px maskable app icon with a mask-safe area. | 0 | precache |
| [index.html](index.html.md) | Main application shell, startup DOM, early theme, classic script order and lazy integrity attributes. | 0 | serve-only |
| [js/alerts.js](js--alerts.js.md) | Schedules and renders reminders from date-bearing nodes/tags; owns local alert state and notices. | 76 | precache |
| [js/app.js](js--app.js.md) | Main runtime shell, Settings, account/network states, sync timer, recovery prompts and app startup. | 168 | precache |
| [js/audio.js](js--audio.js.md) | Coordinates pending and remote recording bytes, provider/account identity and per-device download/upload cleanup. | 70 | precache |
| [js/auth.js](js--auth.js.md) | Dropbox sign-in lifecycle and account information. | 13 | precache |
| [js/backup.js](js--backup.js.md) | ZIP/light export, verified import, read-only local workspace, and automatic snapshots and retention. | 201 | precache |
| [js/bin.js](js--bin.js.md) | Recycle Bin UI plus local and provider-aware Restore/permanent-delete flows. | 155 | precache |
| [js/clock.js](js--clock.js.md) | Desktop clock face and time entry UI. | 26 | precache |
| [js/cloud-picker.js](js--cloud-picker.js.md) | Lazy file picker for cloud attachments, including provider selection and choices. | 30 | precache |
| [js/cloud-ui.js](js--cloud-ui.js.md) | Attachment links, names, browser file chooser and download state, preview, rename and delete workflows. | 198 | precache |
| [js/cloudfiles.js](js--cloudfiles.js.md) | Direct provider binary file operations for private attachments. | 40 | precache |
| [js/datepick.js](js--datepick.js.md) | Calendar date chooser and Time/Reminder/Repeat switches. | 30 | precache |
| [js/device-registry.js](js--device-registry.js.md) | Owns OneDrive-backed device membership, admission, pause and cloud-first enrollment or rejoin. | 99 | precache |
| [js/dropbox.js](js--dropbox.js.md) | Dropbox listing, metadata, conditional upload/delete and binary recording transport adapter. | 26 | precache |
| [js/fields.js](js--fields.js.md) | Field definitions, normalization, field editors, formatting and shared label/control/notice helpers. | 54 | precache |
| [js/file-size-policy.js](js--file-size-policy.js.md) | Named size ceilings for user data, transport and viewer with specific units. | 1 | precache |
| [js/format.js](js--format.js.md) | Workspace version checks, legacy migrations and shared restore path validation/keys. | 11 | precache |
| [js/graph-model.js](js--graph-model.js.md) | Read-only graph node, edge, source and inclusion model. | 39 | precache |
| [js/graph.js](js--graph.js.md) | Graph canvas drawing, interactions, isolation, motion and accessibility. | 116 | precache |
| [js/guard.js](js--guard.js.md) | Separates account binding and pure sync safety/confirmation decisions. | 14 | precache |
| [js/home-network-dock.js](js--home-network-dock.js.md) | Home/nav dock, Home/Tabs gestures, animated network view, shortcuts and pointer/keyboard interactions. | 101 | precache |
| [js/home-tabs-view.js](js--home-tabs-view.js.md) | Saved tab metadata/order, Home routing, tab editing and shortcut arrangement. | 65 | precache |
| [js/itempage.js](js--itempage.js.md) | Item page route, header, field editor and nested outline; saved edits and recovery UI. | 137 | precache |
| [js/modal.js](js--modal.js.md) | Shared modal, focus and Escape lifecycle, confirmation/acknowledgement and field-command picker. | 33 | precache |
| [js/onedrive-auth.js](js--onedrive-auth.js.md) | OneDrive sign-in lifecycle, expiry and account identity. | 19 | precache |
| [js/onedrive.js](js--onedrive.js.md) | OneDrive workspace file adapter, listing, version-checked writes and transfer handling. | 40 | precache |
| [js/outline-connectors.js](js--outline-connectors.js.md) | Shared SVG connector drawing, thread styling/IDs, coordinate resolution and outline row helpers. | 18 | precache |
| [js/outline-editor.js](js--outline-editor.js.md) | Main outline editing and row/composer UI, menus, location selection, save/recovery, input and drag. | 518 | precache |
| [js/outline-list-rules.js](js--outline-list-rules.js.md) | Shared marker rules for ordered sibling runs. | 3 | precache |
| [js/outline-page-picker.js](js--outline-page-picker.js.md) | Shared picker for Move, Reference and the composer. | 42 | precache |
| [js/page-label.js](js--page-label.js.md) | Shared distinction among stored name, untitled page and missing reference. | 6 | precache |
| [js/pathbar.js](js--pathbar.js.md) | Header breadcrumb, source paths and route labels. | 28 | precache |
| [js/pdf-offline.js](js--pdf-offline.js.md) | Optional local preparation of the pinned PDF renderer, not a document downloader. | 17 | precache |
| [js/pdf-pack.json](js--pdf-pack.json.md) | Generated per-file digest map for the six PDF renderer assets. | 0 | precache |
| [js/pwa.js](js--pwa.js.md) | Browser-side service worker registration, update check/notice and cache repair handoff. | 15 | precache |
| [js/record.js](js--record.js.md) | Recording and playback controls; node recording metadata and recording workflow prompts. | 48 | precache |
| [js/registry.js](js--registry.js.md) | Route/view registry, session guard, render lifecycle, overlay stack and lazy script loader. | 58 | precache |
| [js/remotes.js](js--remotes.js.md) | Session registry across Dropbox/OneDrive, shared retry and auth request helpers, provider-agnostic call surface. | 24 | precache |
| [js/search.js](js--search.js.md) | Local-only workspace search, ranking/results, source scope and personal recent-search state. | 103 | precache |
| [js/select.js](js--select.js.md) | Multi-selection controls and apply plans for move, reorder, delete and tag across surfaces. | 77 | precache |
| [js/store.js](js--store.js.md) | Local IndexedDB, transactions, queue, blobs/metadata, preference/compatibility access, browser persistence and editing coordination. | 328 | precache |
| [js/sync-presentation.js](js--sync-presentation.js.md) | Formats sync counts/state/errors/guards for multiple surfaces. | 11 | precache |
| [js/sync.js](js--sync.js.md) | Workspace pull/push, conflicts, queue transitions/notifications, replication and data interface. | 411 | precache |
| [js/tagpage.js](js--tagpage.js.md) | Lazy Tag Details view plus private read model for filtering, grouping and calendar modes. | 220 | precache |
| [js/tags.js](js--tags.js.md) | Super-tag schemas, memberships, option values and commit/freshness guards. | 95 | precache |
| [js/tagslist.js](js--tagslist.js.md) | List and create entry point for supertags. | 10 | precache |
| [js/task-state.js](js--task-state.js.md) | Pure shared classification of task membership and completion. | 5 | precache |
| [js/tasks-model.js](js--tasks-model.js.md) | Read-only task collection, filter/group behavior and rank planning. | 34 | precache |
| [js/tasks.js](js--tasks.js.md) | Tasks route, filters/presets, hierarchy and editing actions at source. | 65 | precache |
| [js/theme.js](js--theme.js.md) | Applies the saved theme before first paint and exposes theme modes. | 9 | precache |
| [js/tree.js](js--tree.js.md) | Flat versioned node tree, provenance/navigation, transactional structural edits and soft delete. | 54 | precache |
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
| [js/zip.js](js--zip.js.md) | Small ZIP writer/reader and bounded structural inspection used by workspace backups. | 13 | precache |
| [manifest.webmanifest](manifest.webmanifest.md) | PWA install metadata, launch path, icon mapping and app colors. | 0 | precache |
| [quiet-focus-network.css](quiet-focus-network.css.md) | Supplemental theme, network, dock and late UI styling loaded after app.css. | 0 | precache |
| [sw.js](sw.js.md) | Service worker: stage/verify a release, route cached requests and manage the optional PDF cache. | 95 | serve-only |
| [viewer.html](viewer.html.md) | Separate minimal file-viewer document with CSP, viewer layout and script loading. | 0 | precache |

[Read this registry](../README.md) · [Together-change guide](../change-guide.md) · [Resolved and unresolved dynamic wiring](../dispatch.md) · [Duplicate groups](DUPLICATES.md) · [Coverage and hashes](COVERAGE.json)
