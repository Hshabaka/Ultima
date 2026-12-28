# js/graph-model.js

Read-only graph node, edge, source and inclusion model.

Lazy; consumes tree and the Tasks model. Keep node/edge descriptors synchronized with graph.js, not the canvas mechanics.

Source: [js/graph-model.js](../../../js/graph-model.js) · precache · 6,873 bytes · 39 definitions

Review with: [graph](../change-guide.md#graph), [tree](../change-guide.md#tree), [tasks](../change-guide.md#tasks), [release](../change-guide.md#release). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [2:2–125:2](../../../js/graph-model.js#L2) | file top level | - | [js/graph-model.js:2:1](../../../js/graph-model.js#L2) call: immediate invocation (file top level) |
| `build` | [6:3–12:4](../../../js/graph-model.js#L6) | immediate invocation | `Ultima.graphModel.build` | [js/graph-model.js:124:20](../../../js/graph-model.js#L124) exposed as: Ultima.graphModel.build (immediate invocation)<br>[js/graph-model.js:124:27](../../../js/graph-model.js#L124) object property: build (immediate invocation)<br>[js/graph.js:193:25](../../../js/graph.js#L193) call (setTimeout argument 1) |
| `forEach argument 1` [Exact 68](DUPLICATES.md#exact-68) | [10:18–10:80](../../../js/graph-model.js#L10) | build | - | [js/graph-model.js:10:5](../../../js/graph-model.js#L10) inline callback site: forEach argument 1 (build) |
| `buildFrom` | [14:3–122:4](../../../js/graph-model.js#L14) | immediate invocation | `Ultima.graphModel.buildFrom` | [js/graph-model.js:11:12](../../../js/graph-model.js#L11) call (build)<br>[js/graph-model.js:124:34](../../../js/graph-model.js#L124) exposed as: Ultima.graphModel.buildFrom (immediate invocation)<br>[js/graph-model.js:124:45](../../../js/graph-model.js#L124) object property: buildFrom (immediate invocation) |
| `forEach argument 1` [Exact 69](DUPLICATES.md#exact-69) | [16:18–16:51](../../../js/graph-model.js#L16) | buildFrom | - | [js/graph-model.js:16:5](../../../js/graph-model.js#L16) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [18:37–20:6](../../../js/graph-model.js#L18) | buildFrom | - | [js/graph-model.js:18:5](../../../js/graph-model.js#L18) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [23:63–25:8](../../../js/graph-model.js#L23) | buildFrom | - | [js/graph-model.js:23:7](../../../js/graph-model.js#L23) inline callback site: forEach argument 1 (buildFrom) |
| `par` | [37:5–37:83](../../../js/graph-model.js#L37) | buildFrom | - | [js/graph-model.js:41:15](../../../js/graph-model.js#L41) call (forEach argument 1)<br>[js/graph-model.js:61:31](../../../js/graph-model.js#L61) call (forEach argument 1)<br>[js/graph-model.js:95:15](../../../js/graph-model.js#L95) call (forEach argument 1)<br>[js/graph-model.js:112:15](../../../js/graph-model.js#L112) call (forEach argument 1) |
| `orphan` | [38:5–38:78](../../../js/graph-model.js#L38) | buildFrom | - | [js/graph-model.js:65:19](../../../js/graph-model.js#L65) call (forEach argument 1)<br>[js/graph-model.js:97:23](../../../js/graph-model.js#L97) call (forEach argument 1)<br>[js/graph-model.js:114:23](../../../js/graph-model.js#L114) call (forEach argument 1) |
| `forEach argument 1` | [39:31–43:6](../../../js/graph-model.js#L39) | buildFrom | - | [js/graph-model.js:39:5](../../../js/graph-model.js#L39) inline callback site: forEach argument 1 (buildFrom) |
| `topKey` | [45:5–45:75](../../../js/graph-model.js#L45) | buildFrom | - | [js/graph-model.js:65:39](../../../js/graph-model.js#L65) call (forEach argument 1)<br>[js/graph-model.js:85:75](../../../js/graph-model.js#L85) call (some argument 1)<br>[js/graph-model.js:97:73](../../../js/graph-model.js#L97) call (forEach argument 1)<br>[js/graph-model.js:114:66](../../../js/graph-model.js#L114) call (forEach argument 1)<br>[js/graph-model.js:114:127](../../../js/graph-model.js#L114) call (forEach argument 1) |
| `page` | [47:5–50:6](../../../js/graph-model.js#L47) | buildFrom | - | [js/graph-model.js:62:45](../../../js/graph-model.js#L62) call (forEach argument 1)<br>[js/graph-model.js:90:82](../../../js/graph-model.js#L90) call (forEach argument 1) |
| `some argument 1` | [49:64–49:99](../../../js/graph-model.js#L49) | page | - | [js/graph-model.js:49:51](../../../js/graph-model.js#L49) inline callback site: some argument 1 (page) |
| `refEdge` | [51:5–58:6](../../../js/graph-model.js#L51) | buildFrom | - | [js/graph-model.js:64:20](../../../js/graph-model.js#L64) call (forEach argument 1)<br>[js/graph-model.js:65:31](../../../js/graph-model.js#L65) call (forEach argument 1)<br>[js/graph-model.js:75:80](../../../js/graph-model.js#L75) call (forEach argument 1) |
| `forEach argument 1` | [59:31–78:6](../../../js/graph-model.js#L59) | buildFrom | - | [js/graph-model.js:59:5](../../../js/graph-model.js#L59) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [68:31–77:8](../../../js/graph-model.js#L68) | forEach argument 1 | - | [js/graph-model.js:68:15](../../../js/graph-model.js#L68) inline callback site: forEach argument 1 (forEach argument 1) |
| `forEach argument 1` | [73:28–76:10](../../../js/graph-model.js#L73) | forEach argument 1 | - | [js/graph-model.js:73:9](../../../js/graph-model.js#L73) inline callback site: forEach argument 1 (forEach argument 1) |
| `add` | [80:5–80:77](../../../js/graph-model.js#L80) | buildFrom | - | [js/graph-model.js:81:5](../../../js/graph-model.js#L81) call (buildFrom)<br>[js/graph-model.js:87:36](../../../js/graph-model.js#L87) call (forEach argument 1)<br>[js/graph-model.js:90:7](../../../js/graph-model.js#L90) call (forEach argument 1)<br>[js/graph-model.js:92:33](../../../js/graph-model.js#L92) call (forEach argument 1) |
| `filter argument 1` | [82:31–82:86](../../../js/graph-model.js#L82) | buildFrom | - | [js/graph-model.js:82:19](../../../js/graph-model.js#L82) inline callback site: filter argument 1 (buildFrom) |
| `map argument 1` | [82:92–84:6](../../../js/graph-model.js#L82) | buildFrom | - | [js/graph-model.js:82:19](../../../js/graph-model.js#L82) inline callback site: map argument 1 (buildFrom) |
| `some argument 1` | [85:32–85:107](../../../js/graph-model.js#L85) | buildFrom | - | [js/graph-model.js:85:9](../../../js/graph-model.js#L85) inline callback site: some argument 1 (buildFrom) |
| `some argument 1` | [86:20–86:62](../../../js/graph-model.js#L86) | buildFrom | - | [js/graph-model.js:86:9](../../../js/graph-model.js#L86) inline callback site: some argument 1 (buildFrom) |
| `forEach argument 1` | [87:21–87:113](../../../js/graph-model.js#L87) | buildFrom | - | [js/graph-model.js:87:5](../../../js/graph-model.js#L87) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [88:31–91:6](../../../js/graph-model.js#L88) | buildFrom | - | [js/graph-model.js:88:5](../../../js/graph-model.js#L88) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [92:18–92:139](../../../js/graph-model.js#L92) | buildFrom | - | [js/graph-model.js:92:5](../../../js/graph-model.js#L92) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [94:31–98:6](../../../js/graph-model.js#L94) | buildFrom | - | [js/graph-model.js:94:5](../../../js/graph-model.js#L94) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [99:21–99:102](../../../js/graph-model.js#L99) | buildFrom | - | [js/graph-model.js:99:5](../../../js/graph-model.js#L99) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [100:19–100:93](../../../js/graph-model.js#L100) | buildFrom | - | [js/graph-model.js:100:5](../../../js/graph-model.js#L100) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [101:22–101:107](../../../js/graph-model.js#L101) | buildFrom | - | [js/graph-model.js:101:5](../../../js/graph-model.js#L101) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` [Exact 70](DUPLICATES.md#exact-70) | [102:19–102:71](../../../js/graph-model.js#L102) | buildFrom | - | [js/graph-model.js:102:5](../../../js/graph-model.js#L102) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [105:19–105:116](../../../js/graph-model.js#L105) | buildFrom | - | [js/graph-model.js:105:5](../../../js/graph-model.js#L105) inline callback site: forEach argument 1 (buildFrom) |
| `sort argument 1` | [106:19–106:60](../../../js/graph-model.js#L106) | buildFrom | - | [js/graph-model.js:106:5](../../../js/graph-model.js#L106) inline callback site: sort argument 1 (buildFrom) |
| `forEach argument 1` | [109:33–109:68](../../../js/graph-model.js#L109) | buildFrom | - | [js/graph-model.js:109:19](../../../js/graph-model.js#L109) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [111:31–115:6](../../../js/graph-model.js#L111) | buildFrom | - | [js/graph-model.js:111:5](../../../js/graph-model.js#L111) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [116:21–116:124](../../../js/graph-model.js#L116) | buildFrom | - | [js/graph-model.js:116:5](../../../js/graph-model.js#L116) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [117:19–117:133](../../../js/graph-model.js#L117) | buildFrom | - | [js/graph-model.js:117:5](../../../js/graph-model.js#L117) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [118:22–118:159](../../../js/graph-model.js#L118) | buildFrom | - | [js/graph-model.js:118:5](../../../js/graph-model.js#L118) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` | [119:19–119:46](../../../js/graph-model.js#L119) | buildFrom | - | [js/graph-model.js:119:5](../../../js/graph-model.js#L119) inline callback site: forEach argument 1 (buildFrom) |
| `forEach argument 1` [Exact 70](DUPLICATES.md#exact-70) | [120:15–120:67](../../../js/graph-model.js#L120) | buildFrom | - | [js/graph-model.js:120:5](../../../js/graph-model.js#L120) inline callback site: forEach argument 1 (buildFrom) |
