# js/clock.js

Desktop clock face and time entry UI.

Opened by Date Picker; mobile fallback and saved field values remain datepick/fields concerns.

Source: [js/clock.js](../../../js/clock.js) · precache · 9,243 bytes · 26 definitions

Review with: [dates](../change-guide.md#dates). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [5:2–197:2](../../../js/clock.js#L5) | file top level | - | [js/clock.js:5:1](../../../js/clock.js#L5) call: immediate invocation (file top level) |
| `svg` | [9:3–14:4](../../../js/clock.js#L9) | immediate invocation | - | [js/clock.js:80:16](../../../js/clock.js#L80) call (open)<br>[js/clock.js:81:17](../../../js/clock.js#L81) call (open)<br>[js/clock.js:81:38](../../../js/clock.js#L81) call (open)<br>[js/clock.js:81:59](../../../js/clock.js#L81) call (open)<br>[js/clock.js:105:16](../../../js/clock.js#L105) call (open)<br>[js/clock.js:106:15](../../../js/clock.js#L106) call (open)<br>[js/clock.js:107:16](../../../js/clock.js#L107) call (open)<br>[js/clock.js:116:25](../../../js/clock.js#L116) call (paintStat)<br>[js/clock.js:122:29](../../../js/clock.js#L122) call (paintStat)<br>[js/clock.js:127:17](../../../js/clock.js#L127) call (paintStat) |
| `pad` [Exact 18](DUPLICATES.md#exact-18) | [15:3–15:50](../../../js/clock.js#L15) | immediate invocation | - | [js/clock.js:94:14](../../../js/clock.js#L94) call (assignment to onclick)<br>[js/clock.js:94:54](../../../js/clock.js#L94) call (assignment to onclick)<br>[js/clock.js:127:103](../../../js/clock.js#L127) call (paintStat)<br>[js/clock.js:136:77](../../../js/clock.js#L136) call (paintDyn) |
| `open` | [17:3–194:4](../../../js/clock.js#L17) | immediate invocation | `Ultima.clock.open` | [js/clock.js:196:15](../../../js/clock.js#L196) exposed as: Ultima.clock.open (immediate invocation)<br>[js/clock.js:196:21](../../../js/clock.js#L196) object property: open (immediate invocation)<br>[js/datepick.js:121:13](../../../js/datepick.js#L121) call (addEventListener click) |
| `finish` | [23:5–23:75](../../../js/clock.js#L23) | open | - | [js/clock.js:88:36](../../../js/clock.js#L88) call (assignment to onclick)<br>[js/clock.js:94:7](../../../js/clock.js#L94) call (assignment to onclick) |
| `commit` | [36:5–45:6](../../../js/clock.js#L36) | open | - | [js/clock.js:52:52](../../../js/clock.js#L52) call (addEventListener change)<br>[js/clock.js:56:32](../../../js/clock.js#L56) call (addEventListener blur)<br>[js/clock.js:59:58](../../../js/clock.js#L59) call (addEventListener keydown)<br>[js/clock.js:92:71](../../../js/clock.js#L92) call (assignment to onclick)<br>[js/clock.js:93:71](../../../js/clock.js#L93) call (assignment to onclick) |
| `wire` | [46:5–69:6](../../../js/clock.js#L46) | open | - | [js/clock.js:70:5](../../../js/clock.js#L70) call (open)<br>[js/clock.js:70:20](../../../js/clock.js#L70) call (open) |
| `addEventListener focus` | [47:37–50:8](../../../js/clock.js#L47) | wire | - | [js/clock.js:47:7](../../../js/clock.js#L47) inline callback site: addEventListener focus (wire) |
| `addEventListener input` | [51:37–51:114](../../../js/clock.js#L51) | wire | - | [js/clock.js:51:7](../../../js/clock.js#L51) inline callback site: addEventListener input (wire) |
| `addEventListener change` | [52:38–52:72](../../../js/clock.js#L52) | wire | - | [js/clock.js:52:7](../../../js/clock.js#L52) inline callback site: addEventListener change (wire) |
| `addEventListener blur` | [53:36–57:8](../../../js/clock.js#L53) | wire | - | [js/clock.js:53:7](../../../js/clock.js#L53) inline callback site: addEventListener blur (wire) |
| `addEventListener keydown` | [58:39–68:8](../../../js/clock.js#L58) | wire | - | [js/clock.js:58:7](../../../js/clock.js#L58) inline callback site: addEventListener keydown (wire) |
| `assignment to onclick` | [74:18–74:59](../../../js/clock.js#L74) | open | `Ultima.el().onclick` | [js/clock.js:74:5](../../../js/clock.js#L74) inline callback site: assignment to onclick (open) |
| `assignment to onclick` | [75:18–75:58](../../../js/clock.js#L75) | open | `Ultima.el().onclick` | [js/clock.js:75:5](../../../js/clock.js#L75) inline callback site: assignment to onclick (open) |
| `assignment to onclick` [Exact 35](DUPLICATES.md#exact-35) | [88:22–88:51](../../../js/clock.js#L88) | open | `Ultima.el().onclick` | [js/clock.js:88:5](../../../js/clock.js#L88) inline callback site: assignment to onclick (open) |
| `assignment to onclick` | [89:18–95:6](../../../js/clock.js#L89) | open | `Ultima.el().onclick` | [js/clock.js:89:5](../../../js/clock.js#L89) inline callback site: assignment to onclick (open) |
| `pos` | [99:5–102:6](../../../js/clock.js#L99) | open | - | [js/clock.js:120:15](../../../js/clock.js#L120) call (paintStat)<br>[js/clock.js:121:15](../../../js/clock.js#L121) call (paintStat)<br>[js/clock.js:126:13](../../../js/clock.js#L126) call (paintStat)<br>[js/clock.js:144:16](../../../js/clock.js#L144) call (paintDyn) |
| `paintStat` | [112:5–131:6](../../../js/clock.js#L112) | open | - | [js/clock.js:152:24](../../../js/clock.js#L152) call (paint) |
| `paintDyn` | [134:5–150:6](../../../js/clock.js#L134) | open | - | [js/clock.js:43:7](../../../js/clock.js#L43) call (commit)<br>[js/clock.js:66:11](../../../js/clock.js#L66) call (addEventListener keydown)<br>[js/clock.js:74:46](../../../js/clock.js#L74) call (assignment to onclick)<br>[js/clock.js:75:45](../../../js/clock.js#L75) call (assignment to onclick)<br>[js/clock.js:152:37](../../../js/clock.js#L152) call (paint)<br>[js/clock.js:174:9](../../../js/clock.js#L174) call (pick)<br>[js/clock.js:176:60](../../../js/clock.js#L176) call (requestAnimationFrame argument 1) |
| `paint` | [152:5–152:50](../../../js/clock.js#L152) | open | - | [js/clock.js:48:47](../../../js/clock.js#L48) call (addEventListener focus)<br>[js/clock.js:169:9](../../../js/clock.js#L169) call (pick)<br>[js/clock.js:193:5](../../../js/clock.js#L193) call (open) |
| `pick` | [157:5–178:6](../../../js/clock.js#L157) | open | - | [js/clock.js:183:7](../../../js/clock.js#L183) call (addEventListener pointerdown)<br>[js/clock.js:185:67](../../../js/clock.js#L185) call (addEventListener pointermove)<br>[js/clock.js:189:7](../../../js/clock.js#L189) call (addEventListener pointerup) |
| `requestAnimationFrame argument 1` | [176:37–176:73](../../../js/clock.js#L176) | pick | - | [js/clock.js:176:15](../../../js/clock.js#L176) inline callback site: requestAnimationFrame argument 1 (pick) |
| `addEventListener pointerdown` | [179:42–184:6](../../../js/clock.js#L179) | open | - | [js/clock.js:179:5](../../../js/clock.js#L179) inline callback site: addEventListener pointerdown (open) |
| `addEventListener pointermove` | [185:42–185:84](../../../js/clock.js#L185) | open | - | [js/clock.js:185:5](../../../js/clock.js#L185) inline callback site: addEventListener pointermove (open) |
| `addEventListener pointerup` | [186:40–191:6](../../../js/clock.js#L186) | open | - | [js/clock.js:186:5](../../../js/clock.js#L186) inline callback site: addEventListener pointerup (open) |
| `addEventListener pointercancel` | [192:44–192:135](../../../js/clock.js#L192) | open | - | [js/clock.js:192:5](../../../js/clock.js#L192) inline callback site: addEventListener pointercancel (open) |
