# js/sync-presentation.js

Formats sync counts/state/errors/guards for multiple surfaces.

Reads sync snapshots, including provider-specific pending errors, and never performs network or storage operations. Keep app header and Settings status semantics aligned.

Source: [js/sync-presentation.js](../../../js/sync-presentation.js) · precache · 4,021 bytes · 10 definitions

Review with: [sync](../change-guide.md#sync), [shell](../change-guide.md#shell). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [2:2–70:2](../../../js/sync-presentation.js#L2) | file top level | - | [js/sync-presentation.js:2:1](../../../js/sync-presentation.js#L2) call: immediate invocation (file top level) |
| `guardText` | [7:3–12:4](../../../js/sync-presentation.js#L7) | immediate invocation | `Ultima.sync.guardText`<br>`Ultima.syncPresentation.guardText` | [js/app.js:329:47](../../../js/app.js#L329) call (forEach argument 1)<br>[js/sync-presentation.js:54:53](../../../js/sync-presentation.js#L54) call (map argument 1)<br>[js/sync-presentation.js:69:68](../../../js/sync-presentation.js#L69) exposed as: Ultima.syncPresentation.guardText (immediate invocation)<br>[js/sync-presentation.js:69:79](../../../js/sync-presentation.js#L69) object property: guardText (immediate invocation)<br>[js/sync.js:60:3](../../../js/sync.js#L60) exposed as: Ultima.sync.guardText (immediate invocation)<br>[js/sync.js:60:17](../../../js/sync.js#L60) reference (immediate invocation)<br>[js/sync.js:1296:23](../../../js/sync.js#L1296) call (pauseGuard) |
| `multipleProviderText` | [14:3–17:4](../../../js/sync-presentation.js#L14) | immediate invocation | - | [js/sync-presentation.js:44:47](../../../js/sync-presentation.js#L44) call (statusDetails) |
| `map argument 1` | [16:25–16:100](../../../js/sync-presentation.js#L16) | multipleProviderText | - | [js/sync-presentation.js:16:12](../../../js/sync-presentation.js#L16) inline callback site: map argument 1 (multipleProviderText) |
| `syncTime` | [21:3–24:4](../../../js/sync-presentation.js#L21) | immediate invocation | - | [js/sync-presentation.js:45:71](../../../js/sync-presentation.js#L45) call (statusDetails)<br>[js/sync-presentation.js:63:58](../../../js/sync-presentation.js#L63) call (compact) |
| `statusDetails` | [27:3–58:4](../../../js/sync-presentation.js#L27) | immediate invocation | `Ultima.syncPresentation.details` | [js/sync-presentation.js:62:30](../../../js/sync-presentation.js#L62) call (details)<br>[js/sync-presentation.js:69:26](../../../js/sync-presentation.js#L69) exposed as: Ultima.syncPresentation.details (immediate invocation)<br>[js/sync-presentation.js:69:35](../../../js/sync-presentation.js#L69) object property: details (immediate invocation)<br>[js/sync.js:93:33](../../../js/sync.js#L93) call (assignment to text) |
| `map argument 1` | [54:31–54:68](../../../js/sync-presentation.js#L54) | statusDetails | - | [js/sync-presentation.js:54:18](../../../js/sync-presentation.js#L54) inline callback site: map argument 1 (statusDetails) |
| `present` | [60:3–68:4](../../../js/sync-presentation.js#L60) | immediate invocation | `Ultima.syncPresentation.present` | [js/sync-presentation.js:69:50](../../../js/sync-presentation.js#L69) exposed as: Ultima.syncPresentation.present (immediate invocation)<br>[js/sync-presentation.js:69:59](../../../js/sync-presentation.js#L69) object property: present (immediate invocation)<br>[js/sync.js:92:48](../../../js/sync.js#L92) call (assignment to presentStatus) |
| `details` | [62:18–62:49](../../../js/sync-presentation.js#L62) | present | `Ultima.syncPresentation.present().details` | [js/sync-presentation.js:61:5](../../../js/sync-presentation.js#L61) returned object member: details (present) |
| `compact` | [63:18–63:104](../../../js/sync-presentation.js#L63) | present | `Ultima.syncPresentation.present().compact` | [js/sync-presentation.js:61:5](../../../js/sync-presentation.js#L61) returned object member: compact (present) |
