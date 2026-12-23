# Ultima unification: where each rule lives

`build/ownership.json` maps the review rules to the files and checks that own them. It is a maintenance record, not a runtime registry. Update it when a rule moves. Tests in `build/ownership.test.mjs` guard file anchors, the different lifecycle namespaces, and the load order of the shared rules.

| Review | Owner and consumers | Keep separate |
| --- | --- | --- |
| R01: Theme | CSS owns the palette; `theme.js` applies it before paint and Settings changes the selection. | Intentional theme variants and Android/theme packaging. |
| R02: Source | Tree supplies true page source to Search, Tasks, Graph, Alerts and page paths. | Legacy navigation may fall back to a displayed route without claiming it as provenance. |
| R03: Labels | Page label rules distinguish a real name, no name, and a missing reference. Search, Tasks, Graph, Alerts, path and references render that result for their surface. | The stored title, attachment name and cloud-file name are distinct. |
| R04: Rename | Fields own shared inputs. Outline, tabs and cloud own their review, validation and commits. | Never treat rename, relink, and Retry as one transaction across remote and local stores. |
| R05: Tags and tabs | Fields and Tags own the shared text/color presentation. Home Tabs owns the saved glyph palette; the tag editor owns option-color suggestions. | Dots in Dock and composer, glyphs in page pickers, and text in Settings are intentional. |
| R06: Lifecycle | See the device preference, local UI, workspace, legacy, lock, notification channel and static cache sections of the registry. | A lock or channel is not a storage record, even if its name resembles one. |
| R07: Sync status | Sync owns status and last successful time; Sync Presentation formats that state for the account menu and Settings. | Recovered records show their own timestamps, not the last overall sync. |
| R08: Limits | File Size Policy owns named limits for the app, viewer, import/recovery and provider transfer. | Count UTF-8 bytes, Data URL characters, and upload chunks in the units each path needs. |
| R09: Order | Tree owns stored rank; Home Tabs owns route order; Fields owns reader-facing name sort. | Keep Search relevance, due dates, revision ties and sync paths separate. |
| R10: Notices | Modal owns acknowledgements and delete confirmation; Fields owns live notice semantics. | Update banner, inline editor warning, and reviewed modal have different jobs. |
| R11: Shell | Registry owns navigation and lazy feature loads; the release manifest owns their pins and offline paths. Outline List Rules owns ordered sibling markers for full, nested and partial rendering. | This map and test code are not shipped. Native APK and standalone HTML have separate build and release gates. |
| Tasks | Task State owns task inclusion and completion shared by Search and Tasks; Graph reads the Tasks result. | Timed Alerts and explicit Outline checkboxes stay narrower; no data repair runs when rules are read. |

## Lifecycle boundaries

- Theme, zoom, sync options, and generic Task filters are device preferences. Search recents and custom Task sources are browser-local but can carry account-related text or IDs. A full logout clears Search recents and invalidates earlier Search restoration in app tabs. It resets custom Home tab and tag sources (including old saved source names), while preserving the built-in Tasks source and generic filters. Fold state, also browser-local, was documented, not changed.
- Provider authentication belongs to `js/auth.js` and `js/onedrive-auth.js`, coordinated by `js/remotes.js`. Full logout runs only after the app's save/record/backup checks and the reviewed IndexedDB transaction. Disconnecting one of multiple providers leaves the workspace and UI preferences in place and clears only that provider's downloaded copies.
- A workspace backup or restore changes the actual workspace records. It does not change device preferences, compatibility aliases, service worker release cache, named locks or transient notification channels. Do not reuse those names as data keys.
- `index.html` applies the theme before storage rendering and loads shared decision rules before their consumers. Graph, tag pages, picker, and backup/ZIP load on demand from pinned paths. `viewer.html` loads the size policy and viewer only. `files.json` covers the explicit web allowlist and its matching shell, service worker, and PDF pack, not every repository file.

## Review checks

Run `node --test --test-concurrency=4 build/*.test.mjs` and `python3 build/release_manifest.py --check`. For web changes, also test both cached shell addresses and an offline restart with a real service worker. Use clean browser contexts and synthetic workspaces for account transitions; use mocked providers. Do not use a synchronized account to compare two versions. Validate Android on an Android device and standalone HTML as its own product before claiming release readiness.
