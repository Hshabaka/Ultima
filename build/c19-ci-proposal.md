# C19 first slice — proposed CI step (for review only)

`build/c19-ci-proposal.patch` is a proposal, **not applied**. The shared
workflow, GitHub/Pages settings, and every publish file are untouched by
this branch, per the C19 assignment scope.

## What this slice adds

- `build/build-checks.mjs` — standalone, dependency-free, no network.
  It reads the HTML/CSS/manifest set from `files.json` (the same list the
  service worker precaches) and checks:
  - `[html]` structure of the shipped HTML (`index.html` via `./`, plus
    `viewer.html`): doctype, single html/head/body, lang, charset within
    the first 1024 bytes, viewport, title, tag balance, duplicate ids,
    no inline script/style/handlers the shipped CSP would block, and
    local script/style/manifest references exist.
  - `[css]` structure of the shipped CSS (3 files): balanced delimiters
    outside comments/strings, no unterminated comment/string, rules have
    selectors, declarations are `property: value`, no external http(s)
    resources.
  - `[manifest]` structure of `manifest.webmanifest`: valid JSON, name,
    start_url inside scope, valid display/orientation/colors, icons with
    valid sizes/type/purpose and a string `src`, data-URI icons really
    decode to complete PNGs (truncated icons are rejected, not just
    header-checked) of the declared dimensions, at least one 512px icon.
  - `[size]` a size snapshot of the actual Pages artifact (raw + gzip
    bytes) for tracking: the `cache` paths plus every `serve` destination
    in `build/published-files.json` (C18) — 59 files, including the two
    historical evidence paths `js/vendor/VENDOR.md` and `build/files.py`
    that the precache list alone drops. It fails only on a missing or
    empty artifact file; there is deliberately no size budget yet.
- `build/build-checks.test.mjs` — 13 tests: the current shipped build
  passes, the snapshot is exactly the artifact list, and deliberately
  broken synthetic samples per category (html/css/manifest/size —
  including a non-string icon `src`, truncated PNG icons, and a missing
  artifact evidence file) fail with a clear `[category]` message.
  Broken samples live in temp directories only.
  Because CI already runs `node --test build/*.test.mjs`, these tests
  would run in CI as soon as this branch is merged, with no workflow
  change at all.

Run manually any time:

```sh
node build/build-checks.mjs           # checks + size totals
node build/build-checks.mjs --sizes   # + full per-file snapshot
node build/build-checks.mjs --json    # machine-readable
```

## The proposed patch

It adds one explicit step to the `check` job in
`.github/workflows/check.yml`, right after the unit tests:

```yaml
- name: shipped HTML/CSS/manifest structure and size snapshot (C19)
  run: node build/build-checks.mjs --sizes
```

Value over the tests alone: the per-file size snapshot lands in every CI
log, so size drift is visible run over run, and a structural break fails
with its `[category]` message even if the test file is ever excluded.
Updated to the C18 base (the workflow step after the unit tests is now
`python3 build/release_manifest.py --check`) and verified with
`git apply --check` against `.github/workflows/check.yml` on main
`1f6a396` (C18 in `9a0fe34`); still **not applied**. Apply with
`git apply build/c19-ci-proposal.patch` when approved.

## Still open in C19 (not this slice)

- A size budget / growth gate (needs an agreed threshold first).
- JS structure checks beyond the existing `node --check` + eslint steps.
- Deeper asset-graph checks (e.g. every precached file referenced, icon
  files on disk vs data URIs, screenshots/shortcuts validation).
- Wiring the snapshot into a tracked artifact or trend report.
