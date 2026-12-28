# js/viewer.js

Standalone same-origin blob viewer for allowed media and lazy, windowed PDF rendering.

Separate document; loads PDF library plus ordered worker parts and fallback decoder directory. Viewer checks the incoming type independently of Cloud UI.

Source: [js/viewer.js](../../../js/viewer.js) · precache · 10,696 bytes · 29 definitions

Review with: [pdf](../change-guide.md#pdf), [attachments](../change-guide.md#attachments). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [4:2–221:2](../../../js/viewer.js#L4) | file top level | - | [js/viewer.js:4:1](../../../js/viewer.js#L4) call: immediate invocation (file top level) |
| `renderText` | [28:3–64:4](../../../js/viewer.js#L28) | immediate invocation | - | [js/viewer.js:18:32](../../../js/viewer.js#L18) call (immediate invocation) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [36:63–36:77](../../../js/viewer.js#L36) | renderText | - | [js/viewer.js:36:34](../../../js/viewer.js#L36) inline callback site: catch argument 1 (renderText) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [51:37–51:51](../../../js/viewer.js#L51) | renderText | - | [js/viewer.js:51:15](../../../js/viewer.js#L51) inline callback site: catch argument 1 (renderText) |
| `downloadFallback` | [70:3–86:4](../../../js/viewer.js#L70) | immediate invocation | - | [js/viewer.js:62:7](../../../js/viewer.js#L62) call (renderText)<br>[js/viewer.js:152:9](../../../js/viewer.js#L152) call (paintNext)<br>[js/viewer.js:180:7](../../../js/viewer.js#L180) call (renderPdf)<br>[js/viewer.js:219:28](../../../js/viewer.js#L219) call (catch argument 1) |
| `pdfResponse` | [88:3–93:4](../../../js/viewer.js#L88) | immediate invocation | - | [js/viewer.js:195:16](../../../js/viewer.js#L195) call (map argument 1)<br>[js/viewer.js:198:16](../../../js/viewer.js#L198) call (then argument 1) |
| `then argument 1` | [89:28–92:6](../../../js/viewer.js#L89) | pdfResponse | - | [js/viewer.js:89:12](../../../js/viewer.js#L89) inline callback site: then argument 1 (pdfResponse) |
| `layoutPdf` | [95:3–169:4](../../../js/viewer.js#L95) | immediate invocation | - | [js/viewer.js:217:58](../../../js/viewer.js#L217) call (then argument 1) |
| `IntersectionObserver argument 1` | [100:42–107:6](../../../js/viewer.js#L100) | layoutPdf | - | [js/viewer.js:100:17](../../../js/viewer.js#L100) inline callback site: IntersectionObserver argument 1 (layoutPdf) |
| `forEach argument 1` | [101:23–105:8](../../../js/viewer.js#L101) | IntersectionObserver argument 1 | - | [js/viewer.js:101:7](../../../js/viewer.js#L101) inline callback site: forEach argument 1 (IntersectionObserver argument 1) |
| `release` | [108:5–113:6](../../../js/viewer.js#L108) | layoutPdf | - | [js/viewer.js:104:34](../../../js/viewer.js#L104) call (forEach argument 1)<br>[js/viewer.js:119:23](../../../js/viewer.js#L119) passed: forEach argument 1 (closeViewer)<br>[js/viewer.js:147:57](../../../js/viewer.js#L147) call (paintNext) |
| `closeViewer` | [114:5–121:6](../../../js/viewer.js#L114) | layoutPdf | - | [js/viewer.js:151:9](../../../js/viewer.js#L151) call (paintNext)<br>[js/viewer.js:155:82](../../../js/viewer.js#L155) call (addEventListener pagehide)<br>[js/viewer.js:168:23](../../../js/viewer.js#L168) call (layoutPdf) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [120:33–120:47](../../../js/viewer.js#L120) | closeViewer | - | [js/viewer.js:120:12](../../../js/viewer.js#L120) inline callback site: catch argument 1 (closeViewer) |
| `paintNext` | [122:5–154:6](../../../js/viewer.js#L122) | layoutPdf | - | [js/viewer.js:106:27](../../../js/viewer.js#L106) call (IntersectionObserver argument 1) |
| `filter argument 1` | [128:45–128:85](../../../js/viewer.js#L128) | paintNext | - | [js/viewer.js:128:21](../../../js/viewer.js#L128) inline callback site: filter argument 1 (paintNext) |
| `sort argument 1` | [128:92–130:12](../../../js/viewer.js#L128) | paintNext | - | [js/viewer.js:128:21](../../../js/viewer.js#L128) inline callback site: sort argument 1 (paintNext) |
| `addEventListener pagehide` | [155:41–155:98](../../../js/viewer.js#L155) | layoutPdf | - | [js/viewer.js:155:5](../../../js/viewer.js#L155) inline callback site: addEventListener pagehide (layoutPdf) |
| `renderPdf` | [171:3–220:4](../../../js/viewer.js#L171) | immediate invocation | - | [js/viewer.js:17:37](../../../js/viewer.js#L17) call (immediate invocation) |
| `then argument 1` [Exact 105](DUPLICATES.md#exact-105) | [177:55–177:115](../../../js/viewer.js#L177) | renderPdf | - | [js/viewer.js:177:23](../../../js/viewer.js#L177) inline callback site: then argument 1 (renderPdf) |
| `catch argument 1` [Exact 106](DUPLICATES.md#exact-106) | [177:123–177:152](../../../js/viewer.js#L177) | renderPdf | - | [js/viewer.js:177:23](../../../js/viewer.js#L177) inline callback site: catch argument 1 (renderPdf) |
| `setTimeout argument 1` | [185:27–185:59](../../../js/viewer.js#L185) | renderPdf | - | [js/viewer.js:185:16](../../../js/viewer.js#L185) inline callback site: setTimeout argument 1 (renderPdf) |
| `then argument 1` | [191:40–219:6](../../../js/viewer.js#L191) | renderPdf | - | [js/viewer.js:191:5](../../../js/viewer.js#L191) inline callback site: then argument 1 (renderPdf) |
| `map argument 1` | [194:40–196:8](../../../js/viewer.js#L194) | then argument 1 | - | [js/viewer.js:194:26](../../../js/viewer.js#L194) inline callback site: map argument 1 (then argument 1) |
| `then argument 1` | [195:75–195:108](../../../js/viewer.js#L195) | map argument 1 | - | [js/viewer.js:195:16](../../../js/viewer.js#L195) inline callback site: then argument 1 (map argument 1) |
| `then argument 1` | [196:16–199:8](../../../js/viewer.js#L196) | then argument 1 | - | [js/viewer.js:194:14](../../../js/viewer.js#L194) inline callback site: then argument 1 (then argument 1) |
| `then argument 1` | [199:15–199:55](../../../js/viewer.js#L199) | then argument 1 | - | [js/viewer.js:194:14](../../../js/viewer.js#L194) inline callback site: then argument 1 (then argument 1) |
| `then argument 1` | [199:62–218:8](../../../js/viewer.js#L199) | then argument 1 | - | [js/viewer.js:194:14](../../../js/viewer.js#L194) inline callback site: then argument 1 (then argument 1) |
| `then argument 1` | [217:34–217:81](../../../js/viewer.js#L217) | then argument 1 | - | [js/viewer.js:217:16](../../../js/viewer.js#L217) inline callback site: then argument 1 (then argument 1) |
| `catch argument 1` | [219:14–219:81](../../../js/viewer.js#L219) | renderPdf | - | [js/viewer.js:191:5](../../../js/viewer.js#L191) inline callback site: catch argument 1 (renderPdf) |
