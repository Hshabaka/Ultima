# js/theme.js

Applies the saved theme before first paint and exposes theme modes.

Loads before the main namespace; app Settings consumes it and CSS applies the actual palette.

Source: [js/theme.js](../../../js/theme.js) · precache · 2,445 bytes · 9 definitions

Review with: [shell](../change-guide.md#shell), [release](../change-guide.md#release). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [2:2–29:2](../../../js/theme.js#L2) | file top level | - | [js/theme.js:2:1](../../../js/theme.js#L2) call: immediate invocation (file top level) |
| `index` | [10:3–13:4](../../../js/theme.js#L10) | immediate invocation | - | [js/theme.js:15:22](../../../js/theme.js#L15) call (apply)<br>[js/theme.js:19:37](../../../js/theme.js#L19) call (current)<br>[js/theme.js:23:31](../../../js/theme.js#L23) call (next) |
| `findIndex argument 1` | [11:29–11:71](../../../js/theme.js#L11) | index | - | [js/theme.js:11:13](../../../js/theme.js#L11) inline callback site: findIndex argument 1 (index) |
| `apply` | [14:3–18:4](../../../js/theme.js#L14) | immediate invocation | - | [js/theme.js:23:18](../../../js/theme.js#L23) call (next)<br>[js/theme.js:28:9](../../../js/theme.js#L28) call (immediate invocation) |
| `current` | [19:3–19:79](../../../js/theme.js#L19) | immediate invocation | `UltimaTheme.current` | [js/theme.js:21:5](../../../js/theme.js#L21) exposed as: UltimaTheme.current (immediate invocation)<br>[js/theme.js:21:14](../../../js/theme.js#L21) object property: current (immediate invocation)<br>[js/theme.js:23:37](../../../js/theme.js#L23) call (next)<br>[js/workspace-ui-bundle.js:9608:70](../../../js/workspace-ui-bundle.js#L9608) call (menuBar)<br>[js/workspace-ui-bundle.js:9610:30](../../../js/workspace-ui-bundle.js#L9610) call (describeTheme)<br>[js/workspace-ui-bundle.js:9611:63](../../../js/workspace-ui-bundle.js#L9611) call (describeTheme) |
| `next` | [22:11–26:6](../../../js/theme.js#L22) | immediate invocation | `UltimaTheme.next` | [js/workspace-ui-bundle.js:9616:39](../../../js/workspace-ui-bundle.js#L9616) call (assignment to onclick) |
| `immediate invocation` | [39:2–55:2](../../../js/theme.js#L39) | file top level | - | [js/theme.js:39:1](../../../js/theme.js#L39) call: immediate invocation (file top level) |
| `paint` | [40:3–49:4](../../../js/theme.js#L40) | immediate invocation | - | [js/theme.js:51:5](../../../js/theme.js#L51) call (start)<br>[js/theme.js:52:26](../../../js/theme.js#L52) passed: MutationObserver argument 1 (start) |
| `start` | [50:3–53:4](../../../js/theme.js#L50) | immediate invocation | - | [js/theme.js:54:88](../../../js/theme.js#L54) passed: addEventListener DOMContentLoaded (immediate invocation)<br>[js/theme.js:54:101](../../../js/theme.js#L54) call (immediate invocation) |
