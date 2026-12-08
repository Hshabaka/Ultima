# Ultima

One page app. Live at https://hshabaka.github.io/Ultima/

## How it is built

- One page: `index.html`. Views swap inside it (`#/view-id`), there are no other HTML files.
- Everything works offline. `sw.js` stores every file listed in `files.json` on the device.
  A new version in `files.json` delivers the update; an open page shows an "Update ready" notice.
- Content lives in the owner's Dropbox (app folder), never in this repository. The repo is public
  and holds only the shell.
- Sign-in is Dropbox PKCE with the public app key only. No secret anywhere. The token stays on
  the device. Every view requires sign-in; signed out, a page shows a sign-in card and the
  landing stays blank.
- Sync compares Dropbox revs, never times. Push is conditional on the rev, pull never overwrites
  unsynced edits, conflicts and delete/edit collisions are the user's choice, and no delete is
  silent. Only `.json` files are synced, text only. Voice audio is not synced: it goes straight to the cloud.

## Files

- `index.html` - the page shell (header, menu root, modal root, view root)
- `css/app.css` - all styles, colors as variables
- `js/theme.js` - saved theme before first paint
- `js/store.js` - device store (IndexedDB), one record per Dropbox file
- `js/registry.js` - view registry and router; every view has a parent, no orphans
- `js/modal.js` - the one overlay window (Settings, warnings, choices)
- `js/auth.js` - Dropbox sign-in
- `js/dropbox.js` - Dropbox file layer
- `js/sync.js` - sync engine, the data API views use, and status text
- `js/audio.js` - voice audio: cloud only (upload and check on stop, play from memory, delete there); kept on the device only while it cannot be uploaded
- `js/tree.js` - the tree of user-created pages and folders (/nodes/<id>.json, flat id-based; no screens yet)
- `js/app.js` - header, menu, Settings, sync timer, wave ring
- `js/pwa.js` - offline registration and the update notice
- `sw.js` - offline storage and update delivery
- `build/files.py` - writes `files.json` (every served file plus a version)

## Rules

- Before every publish: `python3 build/files.py`
- Keep local files byte-identical to what gets published (the editor may add a trailing newline).
- No personal data, notes or tokens in this repository.
- Only the Dropbox API hosts in the Content-Security-Policy may be contacted.
- Modules stay small with one job each. New behavior goes in its own module or the module that
  owns the job; views never talk to Dropbox, only to the data API in `js/sync.js`.
- Every JSON file the app writes carries a format version (`v`). Pages and folders the user
  creates are one file each in `/nodes/`, named by a random id, and the tree is built on the
  device (`js/tree.js`); page addresses look like `#/p/<id>`.
