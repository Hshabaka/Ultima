# Ultima item 4: Playwright CI disposition ledger

Inventory started on `main` at `6b1af1b4c40160015cccbd1d829477088df70da8` (manifest `f77ac7d377`), December 25, 2026. Counts in the original accounting below describe that revision. The current candidate adds no shipped files and depends on the separately reviewed recording guard in [PR #436](https://github.com/Hshabaka/Ultima/pull/436). Filenames below are under `build/` and end in `.playwright.mjs`.

## Verified accounting

- 176 tracked Playwright group files. This is a count of scripts, not individual assertions or variants.
- `check/browser-smoke` executes 82 runner rows: 78 unique files, of which 76 match the 176-file pattern. Two nonmatching `e08-split-*.mjs` helpers and four repeated environment variants account for the difference. PR-only `compatibility` adds `d09-storage-login-roundtrip`; manual-only `synthetic-cross-engine-shell` adds `c13-shell-css`, with Firefox and WebKit.
- Therefore 77 run automatically on a PR, one more by dispatch, and 98 have no workflow. If asking specifically about automatic PR coverage, the gap is 99, with the manual cross-engine case accounted for separately.
- Proposal for the 98: 69 CI candidates, 12 CI with explicit setup, 15 CI after test-only adaptation, and 2 removals. Re-run all promoted assertions before the proposed PR; the qualification ran only representative tests and default branches, not every environment variant. No deletion recommended on the basis of a timeout or failure alone.

## Baseline and build plan

- Exact-main [browser-smoke](https://github.com/Hshabaka/Ultima/actions/runs/51696360575/job/159806874771) 16m58s, including 16m47s for the synthetic step. Last five successful main smoke jobs: 15m04s, 15m11s, 15m39s, 15m41s, 16m58s (median 15m39s); 45-minute limit. Separate [PR #428 compatibility job](https://github.com/Hshabaka/Ultima/actions/runs/51694028876/job/159799205960) 20s; the most recent successful [manual shell dispatch](https://github.com/Hshabaka/Ultima/actions/runs/50586157757) was 77s workflow wall time. Compare job and workflow elapsed time separately.
- Reuse the pinned dependency, loopback server, fixture staging and legacy env rows in the [current runner](https://github.com/Hshabaka/Ultima/blob/6b1af1b4c40160015cccbd1d829477088df70da8/build/ci-browser.mjs) and [check workflow](https://github.com/Hshabaka/Ultima/blob/6b1af1b4c40160015cccbd1d829477088df70da8/.github/workflows/check.yml). The name convention already opts in simple groups; share setup for manifests, Chrome executable, local old-artifact fixtures, and explicit meaningful modes. Keep synthetic-only fixtures and retain the specialised cross-version and cross-engine workflow roles.
- One item 4 PR: test code, runner/config, check workflow only if needed, removal/ownership reference cleanup, disposition ledger, timings. Keep protected check names, existing scenarios, read-only permissions and release artifact intact. Add a count/disposition guard with a failure propagation test. Measure a complete path locally; if needed split into bounded parallel groups with separate fixtures/ports under the same required status, then confirm remote job durations and green checks. Never let sharding skip a test or make failures nonblocking.
- [#429](https://github.com/Hshabaka/Ultima/pull/429) landed its own automatically discovered retention group and changes to the already protected A11. Both remain in the protected lane, which now has 83 rows. [#434](https://github.com/Hshabaka/Ultima/pull/434) added a served editor module; item 4 adds no released bytes. Existing workflow roles remain in [compatibility](https://github.com/Hshabaka/Ultima/blob/6b1af1b4c40160015cccbd1d829477088df70da8/.github/workflows/compatibility.yml) and [cross-engine shell](https://github.com/Hshabaka/Ultima/blob/6b1af1b4c40160015cccbd1d829477088df70da8/.github/workflows/cross-engine-shell.yml).

## Qualification on the recording guard

On the original baseline two Chromium tabs could start a recording on the same row. This was an application regression in the editor-to-recorder callback, introduced by [#411](https://github.com/Hshabaka/Ultima/pull/411). The behavior fix belongs to [#436](https://github.com/Hshabaka/Ultima/pull/436), not this PR. The existing recording collision test remains unchanged and is promoted to CI.

On exact main `0fd8b2ee3c69449f48b0150e673cf283606cc2a6`, after #436, #435 and #437 landed, all 96 promoted rows passed in five local synthetic Chromium batches (about 4m24s of runner time). One existing Item field test initially opened the stale picker after the save notice disappeared but before the async redraw finished. The test now waits for the old Item control to detach and still asserts that no stale value was saved, the removed option is absent, and a current replacement saves. The affected batch and two additional targeted runs passed.

The 83 protected execution rows are identical to those on current main. All 280 unit tests passed, along with D09, static/lint, manifest, and the pinned credential scan. The candidate and exact base build byte-identical Pages artifacts (73 paths, 4,374,916 bytes and manifest `006f6d8702`, 84 bytes below the existing cap). The separate compatibility and cross-engine workflows are untouched. The combined protected and promoted workflow must pass on the final PR, and its actual elapsed time must be recorded before acceptance.

## Decisions by group

Disposition is per script, not per environment variant. The required lane runs one row per promoted script with the explicit settings in `ci-browser-item4.json` and the script defaults for everything else. Variants that require other settings remain opt-in unless another workflow already schedules them.

| Group | Disposition | Coverage reason and qualification notes |
|---|---|---|
| `a10-atomic-merge` | CI | ZIP Merge rollback and lock-held atomic write, with truthful UI on failure. |
| `a10-cloud-delete-interruption` | CI | CI runs the default partial-delete interruption on mock OneDrive and checks offline copies and reconciliation. Other modes and Dropbox are opt-in. |
| `a10-cloud-delete-version-guard` | CI | Both mock stores must refuse a stale approved revision or changed account before mutation. |
| `a10-cloud-line-only` | CI setup | Line-only deletion is a distinct local batch with duplicate Saved links; supply current manifest and retain success/failure checks. |
| `a10-device-delete` | CI setup | Device-wide delete includes downloaded copies and a durable reload marker, unlike line-only deletion; supply manifest and isolation. |
| `a10-selected-outline-home-move` | CI | Selected Outline rows move to the configured or default Home root; rollback preserves original grouping. |
| `a10-selected-outline-move-atomic` | CI adapt | Selected-move storage refusal, including without Web Locks; replace hardcoded e23fce8eb1 guard with the current verified local manifest. |
| `a10-selected-outline-move-sync` | CI | Selected Move waits for sync ownership, preserves concurrent title edits, and writes nothing when refused. |
| `a10-selected-soft-delete` | CI | Selected groups soft-delete atomically, with rollback rather than partial trashing. |
| `a10-selected-tasks-move` | CI | Tasks-specific selected-row Move uses the destination and sync lock correctly and can roll back. |
| `a18-sync-majority` | CI | Incoming majority-delete prompts once; pause keeps all, and explicit review differs from ordinary sync. |
| `b19-record-limit` | CI | Synthetic mic covers auto, manual, and resumed recording at the time limit, including one stop and one queued blob. |
| `b29-no-recreate` | CI | Stale tab cannot resurrect a physically purged record; ordinary edit and explicit new draft still work. |
| `c06-backup-on-demand` | CI adapt | Keep cold lazy Backup/ZIP load, stale module refusal, retry and offline export; split out historical request-count comparison. |
| `c06-cloud-picker-on-demand` | CI adapt | Keep lazy picker, mixed text, cancelled listing, account transition and offline use; mock listing and derive old-module fixture locally. |
| `c06-graph-on-demand` | CI adapt | Keep lazy Graph load, wrong build rejection, stale navigation protection and offline deep-link; drop historical startup comparison from the gate. |
| `c06-tag-detail-on-demand` | CI adapt | Keep Tag lazy load, navigation retry, Calendar/Settings, and first offline detail load; isolate optional outage marker per run. |
| `c13-adjacent-cascade` | CI adapt | Keep semantic selector and geometry checks for neighboring CSS across themes; do not block normal PRs on historical pixel equality. |
| `c13-record-metadata` | CI | Proves legacy note metadata is left alone and queued audio retries, uploads and reads back without provider deletes. |
| `c14-cloud-glyphs` | CI adapt | Check seven cloud glyphs and rendered file-row semantics/geometry on current local build; remove two-release exact pixel dependency. |
| `c14-filled-markers` | CI adapt | Check the five tag marker cases and their SVG shape/geometry on current build rather than historic pixel equality. |
| `c14-filter-rows` | CI adapt | Keep selection, keyboard Escape and sizing checks for three filter headers; avoid requiring permanent old markup/pixel equality. |
| `c14-selection-icons` | CI adapt | Keep toolbar accessible names and Move picker open/cancel without reparenting. Convert historical SVG/pixel comparison to current invariants. |
| `c14-shared-visibility` | CI | Tree, Tasks and Graph agree on deleted, orphaned and cyclic rows, including recovered-parent projection. |
| `c16-alerts-bin-touch` | CI adapt | Keep touch targets and mixed-script Alert/Bin labels. Two exact-main probes did not surface the expected reminder; the fixture sets a repeat but no reminder flag required by the current Alerts collector. Reuse the protected reminder fixture style, enable candidate assertions, and isolate any residual app bug. |
| `c16-field-setup` | CI setup | Tag and Item field picker labels, selection and narrow-screen layout; supply current manifest. |
| `c16-graph-controls` | CI setup | Graph filtering, recenter, keyboard navigation, live announcements and RTL controls; supply current manifest. |
| `c16-review-text` | CI setup | Conflict-review dialog with mixed-script title in two-tab editing; supply current manifest. |
| `cache-same-version` | CI setup | Real worker repair after one same-version cache entry is missing; reconnect, cross-tab throttling and offline recovery differ from version-upgrade tests. Pass Chrome path and isolate origin. |
| `d02-import-preflight` | CI | Benign tiny ZIP over tiny test budget stops after manifest read, before preview/data writes, and reports no import. |
| `d03-media-policy` | CI | Ordinary image/text fixture verifies neutral missing attachment handling and byte-exact download across both editors. |
| `e08-item-date-create` | CI | Refused initial Item Date write leaves no partial page and preserves the unsaved draft. |
| `e08-item-double-quota` | CI setup | Two consecutive quota refusals preserve original and temporary copy, and do not claim durable recovery; replace default stale hash/live URL with current local artifact. |
| `e08-item-file-quota` | CI | Refused attachment replacement preserves the prior link and leaves no orphan; reselection recovers once storage is available. |
| `e08-item-predecessor` | CI setup | Frozen predecessor reads the local copy without restoring a field as title, and warns before logout. Stage old and current local artifact with the compatibility fixture pattern. |
| `e08-item-scalar-recovery` | CI | Refused scalar Item edits survive reload exactly without automatic write. |
| `e08-item-text-recovery` | CI setup | Recovered page title requires explicit restore; field text can be copied but not applied as title. Supply current local manifest; remove live default. |
| `e08-new-outline-quota` | CI | First Outline write refusal creates no partial page and preserves exact text in copy-only review after reload. |
| `e08-outline-recovery` | CI | Outline stale preview, browser restart, retry/discard, account transitions and logout are distinct from Item recoveries. |
| `e10-account-guard-rtl` | CI setup | Account switch/paused-store labels and mixed-direction identity text; pass current manifest and retain synthetic provider variants. |
| `e10-backup-replace-two-tabs` | CI | CI runs the default edit-first case and checks that Backup Replace respects the earlier Item edit. The other ordering is opt-in. |
| `e10-bin-single-purge-two-tabs` | CI | A stale individual Bin confirmation cannot purge a concurrently edited page; distinct from replica and bulk purge. |
| `e10-checkbox-two-tabs` | CI | A stale Done control cannot resurrect a removed checkbox or overwrite the concurrent title. |
| `e10-child-composer-two-tabs` | CI | Stale Item composer cannot file text or an attachment beneath a removed parent. |
| `e10-cloud-rename-two-tabs` | CI | CI runs the default stale-rename case on mock OneDrive. Other modes and Dropbox are opt-in. |
| `e10-cloud-single-choice-two-tabs` | CI | CI runs the default fresh single-link choice on mock OneDrive. Stale cases and Dropbox are opt-in. |
| `e10-cloud-upload-two-tabs` | CI | CI runs the default removed-destination case on mock OneDrive. Changed account and Dropbox are opt-in. |
| `e10-date-two-tabs` | CI | Stale Date selection in Item or Outline cannot overwrite the latest value, reminder/repeat or independent edit. |
| `e10-empty-backspace-two-tabs` | CI | Backspace on a stale empty row cannot delete a title saved in another tab. |
| `e10-filter-row-wrap` | CI | Concurrent filter edits survive while mixed-script labels and values still fit, filter and remove correctly. |
| `e10-formatting-two-tabs` | CI | Stale style removal must preserve a newer Callout and unrelated title; include the keyboard path. |
| `e10-home-composer-two-tabs` | CI | CI runs the full Home route composer guard. Compact and other route variants are opt-in. |
| `e10-home-file-two-tabs` | CI | Home attachment bytes and link are not written until the reviewed filing destination is still live. |
| `e10-home-shortcut-settings-two-tabs` | CI | Stale shortcut neighbors in Settings View do not overwrite another ordering change. |
| `e10-home-slash-two-tabs` | CI | Slash block creation with a renamed/deleted Home destination keeps the draft out of the wrong tab. |
| `e10-home-tab-delete-two-tabs` | CI | Home-tab deletion from Settings must recheck the reviewed destination after a concurrent edit. |
| `e10-item-conflict-copy-two-tabs` | CI | CI checks that stale Item input survives as a copy without replay. The explicit memory fallback is opt-in. |
| `e10-item-delete-two-tabs` | CI | Item delete review excludes a child appended after confirmation; distinct from selected/bulk controls. |
| `e10-item-done-two-tabs` | CI | Stale Done must not alter an Item when its supporting task tag changes type/assignment. |
| `e10-item-metadata-two-tabs` | CI | CI runs the default stale file removal case. Link removal and other modes are opt-in. |
| `e10-kept-copy-atomic` | CI | Failed copy application preserves both records; newer-format data stays untouched while supported recovery still works. |
| `e10-move-destination-two-tabs` | CI | Stale plus already-invalid descendant destinations must not create a parent cycle. |
| `e10-position-two-tabs` | CI | Stale root reorder cannot undo the newer move/order, while fresh ordinary drag and independent title edit still work. |
| `e10-record-collision-two-tabs` | CI | CI runs the default two-tab collision with synthetic mics and checks that the second tab cannot overwrite waiting audio. The other guard cases are opt-in. |
| `e10-record-title-two-tabs` | CI | Recording completion preserves another tab's title and queues the captured audio. |
| `e10-recovered-newer-path` | CI | Recognize and show a newer-format record from its recovered path without writing it. |
| `e10-recovered-two-tabs` | CI | Stale Recovered action cannot undo another tab's move/delete; current unplaced item still restores. |
| `e10-removed-option-two-tabs` | CI adapt | Stale picker cannot save a deleted option. Wait for the async Item redraw, then assert the deleted option is absent and a fresh choice saves. |
| `e10-rtl-attachments` | CI | Mixed-direction local/cloud filenames and viewer text use appropriate direction without provider mutation. |
| `e10-rtl-recovered` | CI | Data/Recovered overlays preserve mixed-script note and attachment labels, including Latin filename suffixes. |
| `e10-rtl-workspace` | CI | Workspace routes and overlays preserve exact mixed-script labels and values. |
| `e10-same-field-two-tabs` | CI | Two competing edits to the same field preserve the first save and enable explicit retry; cover tagged and untagged routes. |
| `e10-saved-link-two-tabs` | CI | Saved link cleanup requires the exact reviewed row and must preserve a replacement from the other tab. |
| `e10-settings-names-two-tabs` | CI | Stale rename in Settings cannot silently replace the latest name; Keep redraws newest value. |
| `e10-single-selected-delete-two-tabs` | CI | Single selected Delete in Outline and Tasks rechecks the tree and preserves late child changes. |
| `e10-special-key-delete-two-tabs` | CI | Keyboard Delete on a special row may remove exactly the displayed version, not the changed/moved one. |
| `e10-sync-review-rtl` | CI | Sync review keeps file path readable at 320px and refuses stale review while preserving new local work. |
| `e10-tag-choice-two-tabs` | CI | An open tag picker must still refer to both a live item and a live tag before saving. |
| `e10-tag-create-two-tabs` | CI | Tag creation preserves the draft when group or selected option changes in another tab. |
| `e10-tag-field-schema-two-tabs` | CI | Stale schema editor cannot erase fields changed by another tab after render. |
| `e10-tag-option-filter-rtl` | CI setup | Grouped Tag option direction and date/range names fit with mixed text; require loopback and current manifest instead of live default. |
| `e10-tag-selection-two-tabs` | CI | CI runs the default Outline multi-line selection case when a row disappears. Tasks and other modes are opt-in. |
| `e10-tag-view-settings-two-tabs` | CI | Stale grouping or filter controls preserve the competing setting changed in another tab. |
| `e10-task-rank-two-tabs` | CI | Stale Tasks Up cannot replace a newer ranking. |
| `e10-untag-two-tabs` | CI | CI runs the default stale untag in the Item editor. The Outline editor and other modes are opt-in. |
| `home-radial` | Remove | Two-line alias for center-dock.playwright.mjs; old radial UI was removed, center-dock is already protected, and no other tracked references were found. |
| `item-playback-controls` | CI | Actual Outline and Item WAV playback controls exercise both fixture/native modes without changing the note or writing to a provider. |
| `lifecycle-ownership` | Remove | Historical pre-fix reproducer asserts that private search history and reused account-specific task filter carry across logout. Current main intentionally clears them. Retain the tab flavor and disconnect case in logout-preferences, and remove the stale path from build/ownership.json (ownership unit test requires all listed paths to exist). |
| `logout-preferences` | CI setup | Current post-fix account isolation: logout cancellation, private history/source cleanup, back traversal, cross-tab signout and device preferences. The tab flavor and single-provider disconnect passed; the other opt-in flavors are not part of this candidate gate. |
| `notices-smoke` | CI adapt | Keep default-safe Delete/Cancel, Escape focus, explicit group delete and refresh blockers; migrate to candidate-only synthetic assertions instead of requiring 0800a87c37. |
| `outline-markers-parity` | CI adapt | Keep full, compact and partial Outline marker/caret/record invariants; use current fixture or scope the comparison to a PR's exact base/candidate, not old release 0a19f69b5e forever. |
| `review-breadcrumb` | CI | Checks visible short breadcrumb across widths plus complete path and label semantics. |
| `review-graph-context` | CI | Real mouse/touch opens contextual Graph and resets/preserves task mode appropriately; ordinary Graph stays unaffected. |
| `review-graph-offline` | CI | First Tasks and Graph visits work after release precache offline, including touch context behavior beyond the ordinary Graph offline group. |
| `review-item-header` | CI | Item title/header geometry and controls remain usable across themes and screen sizes. |
| `review-mobile-composer` | CI | Mobile touch, visual keyboard geometry and correct destination across Home, Graph and pages. |
| `review-presentation` | CI | Covers selection rings, connectors, selected dates, Move/Reference, dock, tag counts and scoped search as a UI smoke. |
| `settings-download-label` | CI adapt | Keep Download label fit at three widths and tab/pane geometry. Replace fixed port/8d772700c7 historical comparison with candidate-only invariants or PR base pair. |
