# Ultima

One page app. Live at https://hshabaka.github.io/Ultima/

## How it is built

- One page: `index.html`. Views swap inside it (`#/view-id`), there are no other HTML files.
- Everything works offline. `sw.js` stores every file listed in `files.json` on the device.
  A new version in `files.json` delivers the update; an open page shows an "Update ready" notice.
- Content lives in the owner's Dropbox or OneDrive (app folder), never in this repository. The repo is public
  and holds only the shell.
- Sign-in is Dropbox or OneDrive PKCE with the public app key only. No secret anywhere. The token stays on
  the device. Editing requires sign-in; signed out, a local copy on the device stays readable and
  exportable read-only (no edits are queued), and with nothing stored a page shows a sign-in card.
- Settings > Backup exports one zip with both halves: the raw local files exactly as stored
  (restorable by Import, merge by default, replace only when confirmed) and a readable Markdown
  copy with media and on-device recordings as real files. Uploaded voice audio and cloud files
  stay in the cloud and are named in the Markdown, not included. Tokens and sync state are
  never exported.
- Sync compares store revs, never times. Push is conditional on the rev, pull never overwrites
  unsynced edits, conflicts and delete/edit collisions are the user's choice, and no delete is
  silent. Each store is bound to the account it first synced with: a different account, an empty
  app folder, or a pull deleting a large share of known files pauses that store for an explicit
  decision instead of propagating deletions. Resolving a conflict either way keeps the losing
  copy for 5 days in Settings > Delete > Recovered. Only `.json` files are synced, text only.
  Voice audio is not synced: it goes straight to the cloud.

## Reminders

- Reminder times follow the device's local date and time, not a fixed instant shared across devices. A date with no time uses 09:00 local.
- Monthly repeats keep the original day when possible and use the last day of shorter months. A completed task stays complete; it only resumes reminding if unchecked.
- An open app checks at local midnight and when it regains focus. For a reminder that became due earlier today, opening or returning to the app can show it. Device notification permission is required. A browser or phone can suspend an open app in the background. Delivery while suspended is not guaranteed. The app does not schedule new reminders while fully closed, and missed reminders from earlier days do not replay as notifications.

## Files

- `index.html` - the page shell (header, menu root, modal root, view root)
- `css/app.css` - all styles, colors as variables
- `js/theme.js` - saved theme before first paint
- `js/store.js` - device store (IndexedDB), one record per file
- `js/registry.js` - view registry and router; every view has a parent, no orphans
- `js/modal.js` - the one overlay window (Settings, warnings, choices)
- `js/remotes.js` - the stores (Dropbox, OneDrive) and sign-in, in one place
- `js/auth.js` - Dropbox sign-in
- `js/dropbox.js` - Dropbox file layer
- `js/onedrive-auth.js` - OneDrive sign-in
- `js/onedrive.js` - OneDrive file layer (same calls as dropbox.js)
- `js/format.js` - file format versioning: the version this build writes and the never-downgrade rule (see `FORMAT.md`)
- `js/guard.js` - pure data-safety decisions: account identity comparison, empty-folder and mass-delete thresholds, conflict-backup keeping window
- `js/sync.js` - sync engine, the data API views use, status text, paused-store decisions and conflict backups
- `js/tree.js` - the tree of user-created pages and folders (/nodes/<id>.json, flat id-based)
- `js/outline-editor.js` - the list of lines used by Home and by the items of every page
- `js/home-tabs-view.js` - the landing when signed in
- `js/itempage.js` - the screen a bullet opens (#/p/<id>)
- `js/search.js` - one box that looks through everything at once
- `js/tasks.js` - the Tasks hub (#/tasks): every task in the app, with filters; captures filed under tab "tasks" land here
- `js/graph.js` - a map of how things connect (read only)
- `js/select.js` - multi-select: a small dot at the right of every line selects it
- `js/pathbar.js` - the path box at the top left of the header (Home > Work > ...)
- `js/bin.js` - Recycle Bin and Recovered: deleted pages, kept conflict copies, unplaced pages and newer-format files (read-only) stay stored and viewable
- `js/tags.js` - tags data layer (supertags)
- `js/zip.js` - minimal zip writer/reader (store method, CRC-32, no dependencies)
- `js/backup.js` - export (raw + readable Markdown), import, signed-out read-only view
- `js/fields.js` - field types for tags
- `js/tagpage.js` - the tag page: the tag builder screen
- `js/tagslist.js` - the Tags page (#/tags): every tag and "+ New tag"
- `js/datepick.js` - the date panel a Date field opens (calendar, Time, Reminder, Repeat)
- `js/clock.js` - the desktop time picker (clock face, hour then minutes)
- `js/alerts.js` - the bell, its count badge, the Alerts list, reminder notifications
- `js/audio.js` - voice audio: cloud only (upload and check on stop, play from memory, delete there); kept on the device only while it cannot be uploaded
- `js/record.js` - voice recording: a line carries a recording, audio kept in the cloud (audio.js)
- `js/app.js` - header, menu, Settings, sync timer, wave ring
- `js/pwa.js` - offline registration and the update notice
- `sw.js` - offline storage and update delivery
- `build/published-files.json` - approved release paths, grouped by when they are needed
- `build/release_manifest.py` - generates `files.json`, PDF lists and integrity pins from that configuration
- `build/pages-artifact.py` - verifies the approved Pages files, shell links, hashes and size limits
- `build/files.py` - historical evidence only; not the current release generator

## Rules

- Before every publish: `python3 build/release_manifest.py`
- Keep local files byte-identical to what gets published (the editor may add a trailing newline).
- No personal data, notes or tokens in this repository.
- Only the store API hosts (Dropbox, Microsoft) and the exact public GitHub path for the
  standalone HTML download are allowed in the Content-Security-Policy. The HTML request
  never sends cloud credentials or opens the downloaded code in the web app.
- Edit the owning CSS rule instead of appending an override that matches the same state. Keep
  theme, viewport and interaction differences explicit, and check computed styles and screenshots
  before and after moving rules between cascade positions.
- Modules stay small with one job each. New behavior goes in its own module or the module that
  owns the job; views never talk to a store, only to the data API in `js/sync.js`.
- Every JSON file the app writes carries a format version (`v`), specified in `FORMAT.md`
  with golden fixtures in `build/fixtures/`. A file from a newer Ultima is read-only here,
  never rewritten at an older version. Pages and folders the user creates are one file each
  in `/nodes/`, named by a random id, and the tree is built on the device (`js/tree.js`);
  page addresses look like `#/p/<id>`.

## Settings > Download

- The stable HTML destination is `build/Ultima.html` on `standalone-download`. Replace it
  only when the owner asks to prepare a new standalone version, not on a routine web release.
  Keep the matching OneDrive bundle available to the launcher, but do not link to a bundle in Settings.
- Android uses the `Ultima.apk` asset of the fixed `android-download` release. Verify the
  APK and download URL before enabling the link. Replace that asset only when the owner
  requests a new Android release; do not change the release tag or the asset name.

## Backups, deletion and tombstones

- Settings > Backup exports a zip (raw + readable Markdown). Tick "Include cloud
  voice recordings" to fetch uploaded audio into the zip too; waiting recordings
  are always included. Tokens are never exported.
- Automatic snapshot (Settings > Backup, weekly by default) writes one dated JSON
  file under `/backups/` in the connected app folder while Ultima is open, keeping
  the newest 5 within a combined 512 MiB of UTF-8 snapshot JSON. The oldest copies
  are removed only after every connected store confirms the replacement. The limit
  can be temporarily exceeded while upload or cleanup is pending. A new snapshot
  that exceeds the limit on its own is skipped without removing older copies; use
  the manual export in that case. If the newest backup cannot be verified or a
  newer-format copy prevents safe cleanup, automatic captures pause without deleting
  those copies and resume when safe. Older ordinary copies may rotate out after
  a verified newer copy is saved. Backup shows the last cloud-confirmed snapshot and
  any pending work or failure. Snapshots hold library text and embedded media, not
  cloud attachment bytes, tokens, or sync state; they never nest inside exports.
- Deleting a page is soft: it stays in Settings > Delete > Pages with everything
  under it until permanently deleted there. An Undo bar offers one-tap restore
  right after deleting. Conflict losers are kept 5 days in Recovered.
- File tombstones (a delete not yet received by every connected store) are kept
  until each connected store acknowledges the delete; only then is the local
  record dropped. Nothing is compacted away while a store is paused or offline,
  so a delete can never silently resurrect from a store that never heard of it.

## Security notes

- Sign-in is OAuth PKCE with the public app key only; there is no client secret
  anywhere in this repo. Access/refresh tokens stay on the device
  (`localStorage`, keys `ultima.dbx.token` / `ultima.od.token`) because a static
  page has no server to hold them; the PKCE verifier lives in `sessionStorage`
  for the sign-in round trip only. Tokens are never exported, snapshotted, or
  synced. Logging out clears the device copy after review.
- OneDrive decodes selected `id_token` claims without validating the token as
  proof of identity. They are account labels for display and local account
  matching: they help pause sync on an account change, keep pending actions tied
  to the expected account, and select the matching device-copy area. These are
  local safety checks, not an authorization boundary. Do not use these claims
  to grant access, choose roles or scopes, or send them as credentials.
  Microsoft Graph receives only the OAuth access token as a bearer credential
  and decides whether the request is allowed. A valid-looking account label
  cannot replace a missing access token or override a provider refusal.
- Both pages carry a restrictive CSP meta tag (GitHub Pages cannot set headers):
  scripts/styles only from this site, network only to Dropbox/Microsoft store
  hosts. The file viewer is stricter still: no network, no storage, blob only.
- Vendored code is pinned and listed in `js/vendor/VENDOR.md`.
