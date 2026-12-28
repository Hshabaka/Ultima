# js/pwa.js

Browser-side service worker registration, update check/notice and cache repair handoff.

The page sends/receives named worker messages. Service worker owns actual version and cache changes; app save guards precede refresh.

Source: [js/pwa.js](../../../js/pwa.js) · precache · 4,821 bytes · 15 definitions

Review with: [release](../change-guide.md#release), [shell](../change-guide.md#shell), [sync](../change-guide.md#sync). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [8:2–108:2](../../../js/pwa.js#L8) | file top level | - | [js/pwa.js:8:1](../../../js/pwa.js#L8) call: immediate invocation (file top level) |
| `post` | [22:3–26:4](../../../js/pwa.js#L22) | immediate invocation | - | [js/pwa.js:32:5](../../../js/pwa.js#L32) call (ask)<br>[js/pwa.js:62:7](../../../js/pwa.js#L62) call (setTimeout argument 1) |
| `then argument 1` | [23:40–25:6](../../../js/pwa.js#L23) | post | - | [js/pwa.js:23:5](../../../js/pwa.js#L23) inline callback site: then argument 1 (post) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [25:14–25:49](../../../js/pwa.js#L25) | post | - | [js/pwa.js:23:5](../../../js/pwa.js#L23) inline callback site: catch argument 1 (post) |
| `ask` | [27:3–34:4](../../../js/pwa.js#L27) | immediate invocation | - | [js/pwa.js:53:9](../../../js/pwa.js#L53) call (onOnline)<br>[js/pwa.js:60:11](../../../js/pwa.js#L60) call (setTimeout argument 1)<br>[js/pwa.js:103:52](../../../js/pwa.js#L103) passed: then argument 1 (addEventListener load)<br>[js/pwa.js:107:85](../../../js/pwa.js#L107) call (addEventListener visibilitychange) |
| `cancelRepair` | [49:3–51:4](../../../js/pwa.js#L49) | immediate invocation | - | [js/pwa.js:53:18](../../../js/pwa.js#L53) call (onOnline)<br>[js/pwa.js:106:31](../../../js/pwa.js#L106) passed: addEventListener offline (immediate invocation) |
| `onOnline` | [52:3–64:4](../../../js/pwa.js#L52) | immediate invocation | - | [js/pwa.js:105:30](../../../js/pwa.js#L105) passed: addEventListener online (immediate invocation) |
| `setTimeout argument 1` | [57:30–63:6](../../../js/pwa.js#L57) | onOnline | - | [js/pwa.js:57:19](../../../js/pwa.js#L57) inline callback site: setTimeout argument 1 (onOnline) |
| `notice` | [66:3–96:4](../../../js/pwa.js#L66) | immediate invocation | - | [js/pwa.js:99:51](../../../js/pwa.js#L99) call (addEventListener message) |
| `assignment to onclick` | [76:18–87:6](../../../js/pwa.js#L76) | notice | `Ultima.el().onclick` | [js/pwa.js:76:5](../../../js/pwa.js#L76) inline callback site: assignment to onclick (notice) |
| `assignment to onclick` | [92:17–92:61](../../../js/pwa.js#L92) | notice | `Ultima.el().onclick` | [js/pwa.js:92:5](../../../js/pwa.js#L92) inline callback site: assignment to onclick (notice) |
| `addEventListener message` | [98:55–100:4](../../../js/pwa.js#L98) | immediate invocation | - | [js/pwa.js:98:3](../../../js/pwa.js#L98) inline callback site: addEventListener message (immediate invocation) |
| `addEventListener load` | [102:28–104:4](../../../js/pwa.js#L102) | immediate invocation | - | [js/pwa.js:102:3](../../../js/pwa.js#L102) inline callback site: addEventListener load (immediate invocation) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [103:63–103:102](../../../js/pwa.js#L103) | addEventListener load | - | [js/pwa.js:103:5](../../../js/pwa.js#L103) inline callback site: catch argument 1 (addEventListener load) |
| `addEventListener visibilitychange` | [107:49–107:93](../../../js/pwa.js#L107) | immediate invocation | - | [js/pwa.js:107:3](../../../js/pwa.js#L107) inline callback site: addEventListener visibilitychange (immediate invocation) |
