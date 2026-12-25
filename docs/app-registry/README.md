# Ultima app file and function registry

Start at the [published-file index](generated/INDEX.md). It lists the purpose of every served path, and opens a per-file reference with definitions and where they are called, exposed or handed off.

- **Planning an edit:** Use the file's [review groups](change-guide.md) and its inbound call sites. Follow the owning function in the *caller* column to see which screen or transaction also needs review.
- **Checking duplication:** Start with [the reviewed notes](change-guide.md#where-duplication-is-intentional-historical-or-still-unproven) for overlapping rules and why they are separate. The [exact and similar implementation lists](generated/DUPLICATES.md) locate additional copies; unknown rationale stays unknown.
- **Following a dynamic callback:** Use the [dispatch map](dispatch.md) for routes, provider selection, PDF, lazy modules and browser events. The [unresolved worklist](generated/DYNAMIC.tsv) and [name-only call candidates](generated/MEMBER-CANDIDATES.tsv) are leads, not call-graph edges.
- **Checking freshness:** Compare [coverage, bytes and source hashes](generated/COVERAGE.json) to the checkout's `files.json` and approved path list. The first edition was reviewed on 3a release `09b4a7b16c`, source commit `15fce345c9f92103b6881ee41ac8e8f8158c05a6`. Subsequent generated coverage follows the source bytes, not the docs-only commit ID. No generated registry file is served by Ultima.

## Read a function row

`line:column` is 1-based, columns count UTF-16 code units in JavaScript, and the end position is exclusive. Source line links open the file in the same commit as the docs. On minified vendor files use the column, not just the line or name. The four vendor indexes name locations in the physical files, including worker functions spanning two parts. Python columns follow Python's UTF-8 AST offsets.

- **Call, construct, accessor read:** A static path or lexical binding was found. A matching call still does not prove execution in a particular session.
- **Passed, option supplied, callback assignment or inline callback site:** Shows where a function goes into an API, callback parameter, object, event, Promise or timer, not when or whether it runs.
- **Exposed as, alias, returned, object property, reference:** A binding or data-flow handoff; not a call. A public/named path can be used only by a test, browser lifecycle or dynamic caller.
- **Inferred receiver, conditional dispatch or conditional argument flow:** A bounded match from source (for example a factory return, registered view selected by route, or one of the provider adapters). Verify the actual object, route, browser event and release in the consumer. More than one function can be a candidate at a site.
- **No indexed use:** Not an unused-code finding. Check the handoff, independent repo tests, and actual runtime wiring before removing anything.

### What is covered and what is not

- Scope is the exact Pages allowlist, including precache, optional PDF assets, two historical/reference paths and the release shell/worker/manifest. CSS, icons, metadata and license roles are documented, not treated as callable JavaScript. Build tools and test sources outside that set are linked for follow-up; they do not add to the function count.
- The parser indexes authored declarations, expressions, arrow functions, constructors, explicit methods and accessors (including IIFEs and unnamed callbacks). It indexes the pinned upstream client, joined worker and decoder JS as separate units with internal static references; bound vendor calls outside that scope are described in the dispatch map. It indexes the historical Python declarations with their local source uses. It does not invent an entry for an implicit constructor, browser builtin or function synthesized at runtime.
- This is a static reference, not a runtime trace. It does not solve arbitrary computed dispatch, aliasing through mutations, or application/browser/vendor protocols in general. The duplicate search is exact-body/token grouping plus bounded similarity cues and reviewed overlaps; it does not prove absence of other semantic repeats, identical selector names don't prove duplicate CSS, and a shared helper need not be inlined in all its callers. Vendor packages are upgraded in lockstep, not hand-deduped.

## Keep it current in the same review

1. When a served file is added/removed, update the actual publication list as appropriate and add/remove its row in [`catalog.tsv`](catalog.tsv). Edit that row when the file's purpose, consumer or owning contract changes. For a split, record both where the function moved and whether the old entry point still exports it.
2. If an edit changes an interface, callback route, persistence rule or intentional duplication, update [the change guide](change-guide.md) and [dispatch map](dispatch.md) with the exact consumers, relevant checks and rationale supported by the source. Leave genuinely unknown details marked unknown.
3. If approved app sources changed, regenerate the normal release pins/manifests with the existing build process first. For a docs-only update, do not rewrite app files or publication settings. Then install the existing lock in a temporary directory and generate/check the registry from the repository root (Node 22.13+ or the existing CI Node version, Python 3.10+):

   ```sh
   deps=$(mktemp -d)
   cp build/ci-package.json "$deps/package.json"
   cp build/ci-package-lock.json "$deps/package-lock.json"
   npm --prefix "$deps" ci --ignore-scripts --no-audit --no-fund
   node docs/app-registry/tools/generate.mjs "$deps" --self-test
   node docs/app-registry/tools/generate.mjs "$deps" --self-test --check
   python3 build/release_manifest.py --check
   ```

4. Review the generated changes and verify any conditional/unresolved references touched by the edit. `--check` recomputes bytes for the full registry and fails on stale/additional entries. The published allowlist and generator stay the release authority. Registry checks are local/reviewer commands in this candidate; no CI workflow changes are included.
