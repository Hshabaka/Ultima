# js/sync-presentation.js

Formats sync counts/state/errors/guards for multiple surfaces.

Reads sync snapshots, including provider-specific pending errors, and never performs network or storage operations. Keep app header and Settings status semantics aligned.

Source: [js/sync-presentation.js](../../../js/sync-presentation.js) · precache · 4,250 bytes · 11 definitions

Review with: [sync](../change-guide.md#sync), [shell](../change-guide.md#shell). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [2:2–73:2](../../../js/sync-presentation.js#L2) | file top level | - | [js/sync-presentation.js:2:1](../../../js/sync-presentation.js#L2) call: immediate invocation (file top level) |
| `guardText` | [7:3–12:4](../../../js/sync-presentation.js#L7) | immediate invocation | `Ultima.sync.guardText`<br>`Ultima.syncPresentation.guardText` | [js/app.js:329:47](../../../js/app.js#L329) call (forEach argument 1)<br>[js/sync-presentation.js:56:53](../../../js/sync-presentation.js#L56) call (map argument 1)<br>[js/sync-presentation.js:72:68](../../../js/sync-presentation.js#L72) exposed as: Ultima.syncPresentation.guardText (immediate invocation)<br>[js/sync-presentation.js:72:79](../../../js/sync-presentation.js#L72) object property: guardText (immediate invocation)<br>[js/sync.js:60:3](../../../js/sync.js#L60) exposed as: Ultima.sync.guardText (immediate invocation)<br>[js/sync.js:60:17](../../../js/sync.js#L60) reference (immediate invocation)<br>[js/sync.js:1536:23](../../../js/sync.js#L1536) call (pauseGuard) |
| `multipleProviderText` | [14:3–17:4](../../../js/sync-presentation.js#L14) | immediate invocation | - | [js/sync-presentation.js:46:47](../../../js/sync-presentation.js#L46) call (statusDetails) |
| `map argument 1` | [16:25–16:100](../../../js/sync-presentation.js#L16) | multipleProviderText | - | [js/sync-presentation.js:16:12](../../../js/sync-presentation.js#L16) inline callback site: map argument 1 (multipleProviderText) |
| `syncTime` | [21:3–24:4](../../../js/sync-presentation.js#L21) | immediate invocation | - | [js/sync-presentation.js:47:104](../../../js/sync-presentation.js#L47) call (statusDetails)<br>[js/sync-presentation.js:66:58](../../../js/sync-presentation.js#L66) call (compact) |
| `statusDetails` | [27:3–60:4](../../../js/sync-presentation.js#L27) | immediate invocation | `Ultima.syncPresentation.details` | [js/sync-presentation.js:64:30](../../../js/sync-presentation.js#L64) call (details)<br>[js/sync-presentation.js:65:31](../../../js/sync-presentation.js#L65) call (settings)<br>[js/sync-presentation.js:72:26](../../../js/sync-presentation.js#L72) exposed as: Ultima.syncPresentation.details (immediate invocation)<br>[js/sync-presentation.js:72:35](../../../js/sync-presentation.js#L72) object property: details (immediate invocation)<br>[js/sync.js:94:33](../../../js/sync.js#L94) call (assignment to text) |
| `map argument 1` | [56:31–56:68](../../../js/sync-presentation.js#L56) | statusDetails | - | [js/sync-presentation.js:56:18](../../../js/sync-presentation.js#L56) inline callback site: map argument 1 (statusDetails) |
| `present` | [62:3–71:4](../../../js/sync-presentation.js#L62) | immediate invocation | `Ultima.syncPresentation.present` | [js/sync-presentation.js:72:50](../../../js/sync-presentation.js#L72) exposed as: Ultima.syncPresentation.present (immediate invocation)<br>[js/sync-presentation.js:72:59](../../../js/sync-presentation.js#L72) object property: present (immediate invocation)<br>[js/sync.js:93:48](../../../js/sync.js#L93) call (assignment to presentStatus) |
| `details` | [64:18–64:49](../../../js/sync-presentation.js#L64) | present | `Ultima.syncPresentation.present().details` | [js/sync-presentation.js:63:5](../../../js/sync-presentation.js#L63) returned object member: details (present) |
| `settings` | [65:19–65:56](../../../js/sync-presentation.js#L65) | present | `Ultima.syncPresentation.present().settings` | [js/sync-presentation.js:63:5](../../../js/sync-presentation.js#L63) returned object member: settings (present) |
| `compact` | [66:18–66:104](../../../js/sync-presentation.js#L66) | present | `Ultima.syncPresentation.present().compact` | [js/sync-presentation.js:63:5](../../../js/sync-presentation.js#L63) returned object member: compact (present) |
