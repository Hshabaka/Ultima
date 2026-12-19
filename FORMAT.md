# Ultima file format specification

This is the written contract for the user's data. The app shell is replaceable;
these files are the product. A reader that follows this document can load,
export and migrate everything Ultima stores without reading the app code.
Golden examples of every file type live in `build/fixtures/` and are round-trip
tested by `build/format.test.mjs`.

Current format version: **v1** (`FMT` in `js/format.js`, the single source).

## Where files live

Content lives in the owner's Dropbox and/or OneDrive **app folder**, never in
this repository. Paths below are logical paths relative to that app folder.

| Logical path | Contents | Synced |
|---|---|---|
| `/nodes/<id>.json` | one page/folder/line (node) | yes |
| `/tags/<id>.json` | one tag (supertag) definition | yes |
| `/tagdata/<nodeId>.json` | the tags and field values of one node | yes |
| `/home-tabs.json` | the Home tab list | yes |
| `/media/<id>.json` | one attached image/file, base64 inside | yes |
| `/cloud-links/<provider>-<sha256>.json` | one saved cloud-file link | yes |
| `/records/<nodeId>.webm` | voice audio for one node (readers also accept supported typed extensions, see below) | **no** — cloud only, see below |
| `/cloud files/…` | the user's own uploaded cloud files | **no** — never app data |

Sync carries **only `.json` files, as text**, and never anything under
`/cloud files/`. Any other `.json` path found in the app folder is carried
verbatim by sync and export even if this build does not know what it is; that
is deliberate, so a future file type survives an older client.

### Dropbox layout

Logical paths are real paths inside the app folder: `/nodes/<id>.json` is a
file `nodes/<id>.json` in the app folder.

### OneDrive flattening

OneDrive files all sit flat in the app folder (Graph `approot`). The logical
path becomes one file name:

- drop the leading `/`;
- replace each of `"` `*` `:` `<` `>` `?` `\` `|` `%` `~` `#` and control
  characters U+0000–U+001F with `%XX` (uppercase hex of the character code);
- replace each remaining `/` with `~`;
- if the name would start with a space or `.`, percent-encode that first
  character the same way.

Example: `/nodes/abc.json` → `nodes~abc.json`; `/home-tabs.json` →
`home-tabs.json`. Decoding reverses it: `~` → `/`, then `%XX` → the character.
Because `%` and `~` themselves are encoded, the mapping is unambiguous.
Voice audio flattens the same way: `/records/<id>.m4a` → `records~<id>.m4a`.

## Versioning: `v` and never-downgrade

Every JSON file the app writes carries `"v"`: the format version **of that
file**, an integer. All file types currently share one version counter, so a
breaking change to any of them bumps `v` for all.

- `v` absent or not a positive number = **v0**, written before versions
  existed. It loads with v1 rules and is stamped `v:1` on its next edit.
- `v` equal to the app's `FMT` = current. Loads, edits, rewrites at `FMT`.
- `v` **newer** than `FMT` = written by a newer Ultima. **Never downgrade:**
  the file is read-only in this build. It is read best-effort, shown in place,
  listed in Settings → Delete → Recovered, synced and exported exactly as
  stored — but no edit, delete, conflict resolution ("use mine"), restore of
  an older copy, or import-replace may rewrite or delete it. The refusal is
  enforced in the data API (`js/sync.js` `changeFile`, via
  `js/format.js` `assertWritable`), the one door every view writes through,
  and says so in plain language. Writing a newer file **verbatim** over an
  older or absent one is allowed: that is import/restore bringing a
  quarantined file in untouched, after which the same rule protects it.
- Import follows the same rule: newer files in an export restore exactly as
  stored and stay read-only (with a warning); Replace refuses up front if it
  would overwrite or delete a newer-format file already on the device.
- An unreadable (corrupt) file is never overwritten by an edit either: nodes,
  tagdata and home-tabs refuse and keep the possibly-repairable original.
  (Saved cloud links are a regenerable cache and are the one exception.)

### Unknown keys

Unknown keys are preserved and written back, at every level the app rebuilds:
node top level, node `fl[]` entries, node `a{}`, tag definition top level,
its `fields[]`, field `options[]`, its `views[]`, tagdata top level (and
`values` wholesale), home-tabs top level and per-tab, cloud-link top level.
This is a safety net, not a licence to edit newer files: a known key whose
*meaning* changed in a newer version cannot be preserved by copying it, which
is exactly why newer files are read-only instead.

Known keys with values outside the v1 vocabulary are normalized on rewrite
(the file is v1, so this is repairing invalid data, not downgrading):
`cb` outside {1,2} → absent; unknown `fl[].type` / tag field `type` → `text`;
unknown view `type` → `list`, `range` → `agenda`; invalid tag/option `color`
→ `#34a46c`; unknown tab `icon` → `hash`, `tint` → `gray`; `plain:1` → `true`;
node `t:"rec"` → absent (legacy recording line, see migrations).

### Bumping the version (checklist for the future)

1. Bump `FMT` in `js/format.js` only; everything else reads it from there.
2. Add a migration row below and a fixture of the old shape; the old fixture
   must still load, and load → encode must produce the new shape.
3. Add a fixture of the new shape with a round-trip test.
4. Update this document in the same commit. If the export zip shape changes,
   bump the export manifest version too (it is a separate counter).

### Migrations so far

| From | Change | How |
|---|---|---|
| v0 (no `v`) | versions introduced | loads as v1; stamped `v:1` on next edit |
| v0/v1 node `t:"rec"` | recording lines became plain lines carrying `a` | `t` dropped on rewrite |
| v0/v1 node `a.tx` / `a.hide` | transcription feature removed | stripped on load (never on a newer-format node) and never written back |
| v0/v1 node `plain:1` | boolean spelling | rewritten as `plain:true` |
| repeat `"week"` | repeat gained a count | reads as `"1:week"`; written in counted form |

## Ids

- Node, tag, field, view, option and media ids: 9 random bytes, base64url
  without padding — 12 characters from `A–Z a–z 0–9 - _` (e.g. `k3Q9x1Ab2zR8`).
  An id is made once and never changes; for nodes/tags/media/tagdata the file
  name is the id, and the `id` field inside repeats it. If the field is
  missing, the file name is the identity.
- Home tab ids: the built-in `nd` ("Not defined"), or `tab` + a random id as
  above. A root node with no `tab` (or `tab:""`) belongs to `nd`; `tab:"tasks"`
  is the built-in Tasks hub, not a stored tab.
- Cloud-link file name: `<provider>-<sha256 hex of the provider item id>`,
  provider `od` (OneDrive) or `dbx` (Dropbox).
- A recording's cloud file name is its node's id plus `.webm` (reader-first gate,
  see Voice records); readers also accept the supported typed extensions
  (`.m4a`, `.ogg`, …) so a later writer step needs no reader change.

## Node — `/nodes/<id>.json`

One file per page, folder or line. The tree is built on the device from
`parent` links; file names carry no hierarchy.

```json
{"v":1,"id":"nodeaaa1","parent":null,"title":"Call Mahmoud","order":2,
 "deleted":false,"cb":1,"tab":"work","tk":3}
```

| Field | Type | Meaning |
|---|---|---|
| `v` | int | format version |
| `id` | string | node id, also the file name |
| `parent` | string \| null | parent node id; null = top level (a root line) |
| `title` | string | the line's text |
| `order` | number | position among siblings; ties break by id |
| `deleted` | bool | soft delete (Recycle Bin); the file stays so every device learns |
| `cb` | 1 \| 2, absent = none | line checkbox: 1 open, 2 done |
| `t` | string, absent = text line | line kind: `h` heading, `c` callout, `ref` reference, `link`, `img`, `cloud` |
| `ref` | string | `ref` lines: the node id pointed at |
| `url` | string | `link` lines: the address |
| `img` | string | `img` lines: media id in `/media/` |
| `cloud` | object | `cloud` lines: a cloud item reference (shape below) |
| `fl` | array | fields typed on the line itself: `{id, name, type, value}`, type one of `text`, `date`, `number`, `url`; a date value uses the date encoding below |
| `a` | object | voice recording on the line: `{dur, mime}` duration in seconds and the recorded MIME type (absent on legacy recordings, whose real format is recovered from the bytes); audio is `/records/<id>.webm` in the cloud under the reader-first gate |
| `lk` | true, absent = unlocked | page lock: content of this page is not editable |
| `dt` | number | when deleted, ms since epoch; pages deleted together share it. Only meaningful with `deleted:true` |
| `tab` | string | root lines: Home tab id; absent/`""` = Not defined, `"tasks"` = Tasks hub |
| `tk` | number | Tasks hub order; absent = never moved there |

Optional fields are omitted when empty/false/null rather than written as
defaults. A node whose parent chain is missing or loops, or whose file is
unreadable, is not hidden: it appears under Recovered.

## Tag definition — `/tags/<id>.json`

```json
{"v":1,"id":"tagaaa1","name":"Task","color":"#34a46c","task":true,"order":0,
 "deleted":false,
 "fields":[{"id":"due","name":"Due","type":"date"}],
 "views":[{"id":"view1","type":"list","name":"List","range":"agenda",
           "groupBy":null,"filters":[]}]}
```

| Field | Type | Meaning |
|---|---|---|
| `v`, `id` | int, string | version; tag id, also the file name |
| `name` | string | display name |
| `color` | string | `#rrggbb` hex |
| `fields` | array | `{id, name, type, options?}`; type one of `text`, `number`, `date`, `options`, `checkbox`, `node`, `url`, `file`, `od`, `dbx`; `options` (options type only) is `[{id, label, color}]` |
| `views` | array | `{id, type, name, range, groupBy, filters}`; type `list`/`calendar`/`cards`/`tiles`; range `agenda`/`week`/`month` (calendar); `groupBy` a field id or null; `filters` is `[{field, op, value}]` with op by field type: text/url `contains`; number `is`/`over`/`under`; date `within`/`before`/`after`/`is`; options/checkbox `is` |
| `order` | number | position among tags; ties break by id |
| `task` | bool | task tag: its items are tasks (checkbox, dates, reminders) |
| `deleted` | bool | soft delete; items keep their pages |

## Item tag data — `/tagdata/<nodeId>.json`

```json
{"v":1,"id":"nodeaaa1","tags":["tagaaa1"],
 "values":{"tagaaa1":{"due":"2027-01-06T09:00","due~r":"at","due~p":"1:year"}}}
```

`id` is the node id (also the file name), `tags` the tag ids the node
carries, `values` maps tag id → field id → value. The file is removed when
the node carries no tags. Value shapes by field type:

| Type | Value |
|---|---|
| `text`, `url` | string (`""` = empty) |
| `number` | number or null |
| `date` | date encoding below (`""` = empty) |
| `options` | an option id, or null |
| `checkbox` | bool |
| `node` | a node id, or null |
| `file` | a media id, or null |
| `od`, `dbx` | a cloud item reference (below), or null |

### Dates, reminders, repeats

A date value is a local calendar day, never a timestamp, so it means the same
day in every timezone:

- `"2027-01-06"` — a day;
- `"2027-01-06T09:00"` — a day with a local time (`HH:MM`, 24-hour).

Two sibling keys sit next to the field's key in the same values object:

- `<fieldId>~r` = `"at"` — reminder on (absent = off). The reminder fires at
  the date/time while the app is open or recently used.
- `<fieldId>~p` = `"<count>:<unit>"` — repeat every count units, unit one of
  `day`, `week`, `month`, `year`, count 1–999 (absent = no repeat). The
  stored day stays the anchor; the effective day is the anchor advanced by
  the repeat until it is today or later. Legacy bare `"week"` reads as
  `"1:week"`.

## Home tabs — `/home-tabs.json`

```json
{"v":1,"tabs":[{"id":"nd","name":"Not defined","icon":"hash","tint":"gray","order":0},
               {"id":"work","name":"Work","icon":"briefcase","tint":"blue","order":1}]}
```

`tabs` is the ordered tab list; each tab is `{id, name, icon, tint, order}`.
`icon` is an icon name from the app's set, `tint` a color name (`dark`,
`gray`, `blue`, `teal`, `green`, `yellow`, `orange`, `red`, `pink`,
`purple`). The last tab cannot be deleted; deleting a tab moves its root
lines to another tab. A missing file means just the `nd` tab. The Tasks hub
is a view, never a stored tab.

## Media — `/media/<id>.json`

```json
{"v":1,"id":"media1","name":"photo.jpg","mime":"image/jpeg",
 "data":"data:image/jpeg;base64,…"}
```

One attached image/file per file: original `name`, `mime`, and `data` as a
base64 data URL. Images (except GIF/SVG) are shrunk to at most 1280px and
re-encoded as JPEG on attach; the stored file is capped at about 2 MB of
data URL. Media is referenced by node `img` and by `file` field values.
Media files are created and deleted, never edited in place.

## Cloud item references and saved links

A cloud item reference points at a file in the user's own cloud (uploaded
through the app into `/cloud files/`, or linked from the app folder):

```json
{"provider":"od","id":"…","name":"Report.pdf","rev":"…","size":123}
```

`provider` is `od` or `dbx`; `id` is the provider's stable item id (≤256
chars); `rev` is the provider revision the reference was last verified
against; `size` is bytes. This object appears as node `cloud` and as `od`/
`dbx` field values. Uploaded names that end in `.json` (or already end with
the marker) get a `.ultima-file` suffix in the cloud so an older client can
never mistake a user file for app data; the display name strips it.

A saved link — `/cloud-links/<provider>-<sha256>.json` — remembers a cloud
file after its line is removed:

```json
{"v":1,"item":{…cloud item reference…},"place":"Home"}
```

`place` is where the line last lived (a breadcrumb, ≤280 chars), shown in the
Saved links list.

## Voice records — `/records/<nodeId>.webm` (reader-first)

Raw audio bytes in the format the recording browser produced (WebM/Opus where
available, MP4 on Safari), one per node that carries `a:{dur, mime}`. This is
the one content type with no `v`: it is opaque bytes, and its metadata
(duration, type) lives in the node file. Audio is **not synced** through the
device store: it uploads straight to every connected store's app folder and
is fetched into memory to play. Until an upload is verified, the audio waits
on the device (a device-local queue, exported under `queue/` in a raw
export). Older versions kept waiting audio as `/records/<id>.<ext>` records
in the device store with base64 data-URL content; those migrate into the
waiting queue (a valid data URL preserved exactly as stored) and are still
accepted on import.

Format transition, reader-first (compatibility gate D09 — previous/next
version tested before merge). The pre-B17 live version only ever looks for
`/records/<id>.webm` and only imports `.webm` archive entries, so writing
typed paths (`.m4a`, …) first would break rollback and mixed-version use.
Step 1 (this format): readers accept every supported audio extension
(`webm m4a mp4 ogg opus mp3 wav aac flac 3gp amr` — recovery never tries
anything else) and recover the real type from `a.mime`, the data URL, the
manifest `mime`, or the bytes themselves (old archives and legacy `.webm`
files can hold AAC/MP4 with no type stored). Writers keep the legacy
`.webm` cloud path and `.webm` archive entry names, carrying the actual
type in `a.mime` / the manifest `mime` field, which older versions ignore;
existing bytes are never renamed or relabeled in bulk. A verified write
deletes any stale copy of the same recording under the other known name
(typed vs legacy) in that store, and readers prefer the typed name across
stores, so an old copy never shadows a new write; at most one known-name
copy per store is the invariant that lets deletion with a known `a.mime`
cost one direct DELETE (the other known name is tried only on notfound,
proving absence in at most two requests). Only a line that lost its type
falls back to metadata discovery over the remaining supported extensions.
Step 2, only in a
later release once the step-1 reader is live everywhere the data may be
opened: flip the writer gate (`WRITE_TYPED_PATHS` in `js/audio.js`, and the
archive entry naming in `js/backup.js`) so new recordings get their typed
extension; readers already handle both, and rollback past step 2 is then no
longer supported for recordings written after the flip.

## Export zip and manifest

Export (Settings → Backup) writes a zip whose first entry is
`ultima-export.json`, the manifest:

```json
{"app":"ultima","kind":"full","format":1,"v":1,"created":"2026-12-12T21:00:00.000Z",
 "raw":{"files":[{"path":"/nodes/…","entry":"raw/files/nodes/…","size":123,"crc32":"…"}],
        "queue":[{"nid":"…","entry":"raw/queue/….webm","size":123,"crc32":"…","mime":"audio/mp4"}],
        "counts":{…}},
 "markdown":{"counts":{…}},"notes":[…]}
```

- `kind` is `full` (raw + readable Markdown), `raw`, or `markdown`.
- `format` and `v` carry the **export** format version (currently 1, a
  separate counter from the data `v`; `v` mirrors `format` so the manifest
  follows the same every-file-carries-`v` rule). An export whose manifest
  version is newer than the app supports is refused whole, before anything
  is touched. Manifests written before `v` existed (only `format`) still
  import.
- `raw/files…` entries are the local files **exactly as stored** (newer-format
  and unreadable files included, byte for byte); pending deletions are counted
  in `counts`, not included, so they stay deleted. `raw/queue/…` holds
  waiting recordings as real audio files, named with their format's extension. In a `raw`-only zip the `raw/`
  prefix is dropped and `files`/`queue`/`counts` also sit at the top level.
  Queue and `recordings/` entries keep `.webm` names under the reader-first
  gate and carry the recording's actual type in a manifest `mime` field;
  import derives the type from the bytes first (old archives stored none),
  then `mime`, then a supported entry extension, and refuses recording
  entries with unsupported extensions.
- `markdown/…` is a readable copy (index/tags/deleted pages, media and
  on-device recordings as real files); it is not importable. Cloud-only audio
  and cloud files are named in the Markdown, never included.
- Every raw entry is listed with `size` and `crc32` (8 hex digits); import
  validates the manifest, every checksum and every path before touching
  anything, and refuses entries the manifest does not list.
- Tokens, sync revisions, cursors, account bindings and device settings are
  never exported.

## Not part of this format

Device-local state is not user data and carries no `v` contract: sign-in
tokens and account identity (localStorage), theme/zoom/folds, alert
bookkeeping, the IndexedDB record envelope (`path`, `content`, local version
counter, per-store revs, dirty/conflict flags), sync cursors, account
bindings, paused-store guards, kept conflict copies (5 days, device only),
the waiting-audio queue, and downloaded cloud-file copies. The served
`files.json` `v` is a build hash, and `manifest.webmanifest` is the PWA
manifest; neither is data.
