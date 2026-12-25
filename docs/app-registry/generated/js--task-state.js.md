# js/task-state.js

Pure shared classification of task membership and completion.

Search and Tasks use it; graph reads the Tasks model's result. The presence of a reminder or generic checkbox implies a different contract.

Source: [js/task-state.js](../../../js/task-state.js) · precache · 1,640 bytes · 5 definitions

Review with: [tasks](../change-guide.md#tasks), [tree](../change-guide.md#tree), [tags](../change-guide.md#tags). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [3:2–32:2](../../../js/task-state.js#L3) | file top level | - | [js/task-state.js:3:1](../../../js/task-state.js#L3) call: immediate invocation (file top level) |
| `classify` | [6:3–30:4](../../../js/task-state.js#L6) | immediate invocation | `Ultima.taskState.classify` | [js/search.js:62:20](../../../js/search.js#L62) call (forEach argument 1)<br>[js/task-state.js:31:19](../../../js/task-state.js#L31) exposed as: Ultima.taskState.classify (immediate invocation)<br>[js/task-state.js:31:29](../../../js/task-state.js#L31) object property: classify (immediate invocation)<br>[js/tasks-model.js:31:20](../../../js/tasks-model.js#L31) call (forEach argument 1) |
| `some argument 1` | [9:29–9:66](../../../js/task-state.js#L9) | classify | - | [js/task-state.js:9:19](../../../js/task-state.js#L9) inline callback site: some argument 1 (classify) |
| `forEach argument 1` | [11:18–27:6](../../../js/task-state.js#L11) | classify | - | [js/task-state.js:11:5](../../../js/task-state.js#L11) inline callback site: forEach argument 1 (classify) |
| `forEach argument 1` | [15:34–26:8](../../../js/task-state.js#L15) | forEach argument 1 | - | [js/task-state.js:15:7](../../../js/task-state.js#L15) inline callback site: forEach argument 1 (forEach argument 1) |
