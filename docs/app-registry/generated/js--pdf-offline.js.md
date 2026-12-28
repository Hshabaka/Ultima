# js/pdf-offline.js

Optional local preparation of the pinned PDF renderer, not a document downloader.

Requests service worker preparation and checks the corresponding release pack. Lists and hashes are generated along with the viewer/worker contract.

Source: [js/pdf-offline.js](../../../js/pdf-offline.js) · precache · 3,917 bytes · 17 definitions

Review with: [pdf](../change-guide.md#pdf), [release](../change-guide.md#release), [attachments](../change-guide.md#attachments). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [6:2–81:2](../../../js/pdf-offline.js#L6) | file top level | - | [js/pdf-offline.js:6:1](../../../js/pdf-offline.js#L6) call: immediate invocation (file top level) |
| `key` | [14:13–14:45](../../../js/pdf-offline.js#L14) | immediate invocation | - | [js/pdf-offline.js:15:49](../../../js/pdf-offline.js#L15) call (pointer)<br>[js/pdf-offline.js:29:41](../../../js/pdf-offline.js#L29) call (prepare)<br>[js/pdf-offline.js:33:64](../../../js/pdf-offline.js#L33) call (map argument 1)<br>[js/pdf-offline.js:35:41](../../../js/pdf-offline.js#L35) call (prepare)<br>[js/pdf-offline.js:42:66](../../../js/pdf-offline.js#L42) call (map argument 1)<br>[js/pdf-offline.js:68:61](../../../js/pdf-offline.js#L68) call (prepare) |
| `pointer` | [15:17–15:85](../../../js/pdf-offline.js#L15) | immediate invocation | - | [js/pdf-offline.js:26:58](../../../js/pdf-offline.js#L26) call (prepare)<br>[js/pdf-offline.js:34:50](../../../js/pdf-offline.js#L34) call (prepare)<br>[js/pdf-offline.js:67:22](../../../js/pdf-offline.js#L67) call (prepare)<br>[js/pdf-offline.js:69:25](../../../js/pdf-offline.js#L69) call (prepare) |
| `valid` | [18:1–22:2](../../../js/pdf-offline.js#L18) | immediate invocation | - | [js/pdf-offline.js:43:72](../../../js/pdf-offline.js#L43) call (map argument 1)<br>[js/pdf-offline.js:55:20](../../../js/pdf-offline.js#L55) call (map argument 1)<br>[js/pdf-offline.js:59:22](../../../js/pdf-offline.js#L59) call (map argument 1) |
| `from argument 2` | [21:28–21:64](../../../js/pdf-offline.js#L21) | valid | - | [js/pdf-offline.js:21:10](../../../js/pdf-offline.js#L21) inline callback site: from argument 2 (valid) |
| `prepare` | [24:1–70:2](../../../js/pdf-offline.js#L24) | immediate invocation | - | [js/pdf-offline.js:74:96](../../../js/pdf-offline.js#L74) passed: request argument 2 (preparePdf)<br>[js/pdf-offline.js:74:107](../../../js/pdf-offline.js#L74) call (preparePdf) |
| `every argument 1` | [32:71–32:106](../../../js/pdf-offline.js#L32) | prepare | - | [js/pdf-offline.js:32:56](../../../js/pdf-offline.js#L32) inline callback site: every argument 1 (prepare) |
| `map argument 1` | [33:47–33:71](../../../js/pdf-offline.js#L33) | prepare | - | [js/pdf-offline.js:33:34](../../../js/pdf-offline.js#L33) inline callback site: map argument 1 (prepare) |
| `catch argument 1` | [35:83–35:93](../../../js/pdf-offline.js#L35) | prepare | - | [js/pdf-offline.js:35:23](../../../js/pdf-offline.js#L35) inline callback site: catch argument 1 (prepare) |
| `filter argument 1` | [38:13–38:114](../../../js/pdf-offline.js#L38) | prepare | - | [js/pdf-offline.js:37:17](../../../js/pdf-offline.js#L37) inline callback site: filter argument 1 (prepare) |
| `map argument 1` | [42:50–42:73](../../../js/pdf-offline.js#L42) | prepare | - | [js/pdf-offline.js:42:37](../../../js/pdf-offline.js#L42) inline callback site: map argument 1 (prepare) |
| `map argument 1` | [43:62–43:99](../../../js/pdf-offline.js#L43) | prepare | - | [js/pdf-offline.js:43:52](../../../js/pdf-offline.js#L43) inline callback site: map argument 1 (prepare) |
| `setTimeout argument 1` | [51:32–51:56](../../../js/pdf-offline.js#L51) | prepare | - | [js/pdf-offline.js:51:21](../../../js/pdf-offline.js#L51) inline callback site: setTimeout argument 1 (prepare) |
| `map argument 1` | [53:49–62:8](../../../js/pdf-offline.js#L53) | prepare | - | [js/pdf-offline.js:53:36](../../../js/pdf-offline.js#L53) inline callback site: map argument 1 (prepare) |
| `preparePdf` | [72:1–78:2](../../../js/pdf-offline.js#L72) | immediate invocation | `UltimaPdfOffline.preparePdf` | [js/pdf-offline.js:80:42](../../../js/pdf-offline.js#L80) exposed as: UltimaPdfOffline.preparePdf (immediate invocation)<br>[js/pdf-offline.js:80:42](../../../js/pdf-offline.js#L80) object property: preparePdf (immediate invocation)<br>[js/viewer.js:177:76](../../../js/viewer.js#L177) call (then argument 1)<br>[js/workspace-core-bundle.js:5555:110](../../../js/workspace-core-bundle.js#L5555) call (then argument 1) |
| `catch argument 1` | [75:26–75:37](../../../js/pdf-offline.js#L75) | preparePdf | - | [js/pdf-offline.js:75:15](../../../js/pdf-offline.js#L75) inline callback site: catch argument 1 (preparePdf) |
| `finally argument 1` | [75:47–75:72](../../../js/pdf-offline.js#L75) | preparePdf | - | [js/pdf-offline.js:75:15](../../../js/pdf-offline.js#L75) inline callback site: finally argument 1 (preparePdf) |
