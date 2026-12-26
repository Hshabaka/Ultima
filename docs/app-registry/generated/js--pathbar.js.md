# js/pathbar.js

Header breadcrumb, source paths and route labels.

Gets active view from registry and actual source via tree/tabs; fallback navigation does not prove source provenance.

Source: [js/pathbar.js](../../../js/pathbar.js) · precache · 11,162 bytes · 28 definitions

Review with: [shell](../change-guide.md#shell), [tree](../change-guide.md#tree), [dock](../change-guide.md#dock), [outline](../change-guide.md#outline). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `immediate invocation` | [6:2–229:2](../../../js/pathbar.js#L6) | file top level | - | [js/pathbar.js:6:1](../../../js/pathbar.js#L6) call: immediate invocation (file top level) |
| `assignment to itemHeader` | [19:18–29:4](../../../js/pathbar.js#L19) | immediate invocation | `Ultima.itemHeader` | [js/registry.js:125:11](../../../js/registry.js#L125) reference (refreshView)<br>[js/registry.js:125:25](../../../js/registry.js#L125) call (refreshView)<br>[js/registry.js:174:13](../../../js/registry.js#L174) reference (swap)<br>[js/registry.js:174:27](../../../js/registry.js#L174) call (swap)<br>[js/registry.js:187:13](../../../js/registry.js#L187) reference (fail)<br>[js/registry.js:187:27](../../../js/registry.js#L187) call (fail)<br>[js/registry.js:201:11](../../../js/registry.js#L201) reference (refreshView)<br>[js/registry.js:201:25](../../../js/registry.js#L201) call (refreshView) |
| `chev` | [37:3–45:4](../../../js/pathbar.js#L37) | immediate invocation | - | [js/pathbar.js:115:33](../../../js/pathbar.js#L115) call (forEach argument 1)<br>[js/pathbar.js:130:63](../../../js/pathbar.js#L130) call (forEach argument 1)<br>[js/pathbar.js:132:24](../../../js/pathbar.js#L132) call (fitPage)<br>[js/pathbar.js:143:40](../../../js/pathbar.js#L143) call (forEach argument 1)<br>[js/pathbar.js:151:42](../../../js/pathbar.js#L151) call (fitPage)<br>[js/pathbar.js:185:30](../../../js/pathbar.js#L185) call (forEach argument 1) |
| `parts` | [48:3–82:4](../../../js/pathbar.js#L48) | immediate invocation | - | [js/pathbar.js:205:24](../../../js/pathbar.js#L205) call (update) |
| `filter argument 1` | [58:30–58:68](../../../js/pathbar.js#L58) | parts | - | [js/pathbar.js:58:18](../../../js/pathbar.js#L58) inline callback site: filter argument 1 (parts) |
| `forEach argument 1` | [72:19–72:114](../../../js/pathbar.js#L72) | parts | - | [js/pathbar.js:72:7](../../../js/pathbar.js#L72) inline callback site: forEach argument 1 (parts) |
| `forEach argument 1` | [79:42–79:103](../../../js/pathbar.js#L79) | parts | - | [js/pathbar.js:79:7](../../../js/pathbar.js#L79) inline callback site: forEach argument 1 (parts) |
| `pathLink` | [84:3–98:4](../../../js/pathbar.js#L84) | immediate invocation | - | [js/pathbar.js:130:89](../../../js/pathbar.js#L130) call (forEach argument 1)<br>[js/pathbar.js:144:33](../../../js/pathbar.js#L144) call (forEach argument 1)<br>[js/pathbar.js:195:13](../../../js/pathbar.js#L195) call (forEach argument 1) |
| `addEventListener click` | [89:38–94:8](../../../js/pathbar.js#L89) | pathLink | - | [js/pathbar.js:89:7](../../../js/pathbar.js#L89) inline callback site: addEventListener click (pathLink) |
| `closeDetails` | [100:3–107:4](../../../js/pathbar.js#L100) | immediate invocation | - | [js/pathbar.js:92:9](../../../js/pathbar.js#L92) call (addEventListener click)<br>[js/pathbar.js:124:25](../../../js/pathbar.js#L124) call (fitPage)<br>[js/pathbar.js:140:34](../../../js/pathbar.js#L140) call (addEventListener click)<br>[js/pathbar.js:162:26](../../../js/pathbar.js#L162) call (addEventListener keydown)<br>[js/pathbar.js:165:103](../../../js/pathbar.js#L165) call (addEventListener pointerdown)<br>[js/pathbar.js:179:21](../../../js/pathbar.js#L179) call (draw) |
| `fitPage` | [109:3–155:4](../../../js/pathbar.js#L109) | immediate invocation | - | [js/pathbar.js:156:78](../../../js/pathbar.js#L156) call (ResizeObserver argument 1)<br>[js/pathbar.js:158:84](../../../js/pathbar.js#L158) call (requestAnimationFrame argument 1)<br>[js/pathbar.js:176:51](../../../js/pathbar.js#L176) call (draw) |
| `forEach argument 1` | [113:22–117:6](../../../js/pathbar.js#L113) | fitPage | - | [js/pathbar.js:113:5](../../../js/pathbar.js#L113) inline callback site: forEach argument 1 (fitPage) |
| `forEach argument 1` | [130:21–130:111](../../../js/pathbar.js#L130) | fitPage | - | [js/pathbar.js:130:5](../../../js/pathbar.js#L130) inline callback site: forEach argument 1 (fitPage) |
| `addEventListener click` | [139:38–148:8](../../../js/pathbar.js#L139) | fitPage | - | [js/pathbar.js:139:7](../../../js/pathbar.js#L139) inline callback site: addEventListener click (fitPage) |
| `forEach argument 1` | [142:26–145:10](../../../js/pathbar.js#L142) | addEventListener click | - | [js/pathbar.js:142:9](../../../js/pathbar.js#L142) inline callback site: forEach argument 1 (addEventListener click) |
| `ResizeObserver argument 1` [Exact 90](DUPLICATES.md#exact-90) | [156:64–156:95](../../../js/pathbar.js#L156) | immediate invocation | - | [js/pathbar.js:156:45](../../../js/pathbar.js#L156) inline callback site: ResizeObserver argument 1 (immediate invocation) |
| `addEventListener focusout` | [157:41–159:4](../../../js/pathbar.js#L157) | immediate invocation | - | [js/pathbar.js:157:3](../../../js/pathbar.js#L157) inline callback site: addEventListener focusout (immediate invocation) |
| `requestAnimationFrame argument 1` [Exact 90](DUPLICATES.md#exact-90) | [158:70–158:101](../../../js/pathbar.js#L158) | addEventListener focusout | - | [js/pathbar.js:158:48](../../../js/pathbar.js#L158) inline callback site: requestAnimationFrame argument 1 (addEventListener focusout) |
| `addEventListener keydown` | [160:40–163:4](../../../js/pathbar.js#L160) | immediate invocation | - | [js/pathbar.js:160:3](../../../js/pathbar.js#L160) inline callback site: addEventListener keydown (immediate invocation) |
| `addEventListener pointerdown` | [164:44–166:4](../../../js/pathbar.js#L164) | immediate invocation | - | [js/pathbar.js:164:3](../../../js/pathbar.js#L164) inline callback site: addEventListener pointerdown (immediate invocation) |
| `draw` | [168:3–200:4](../../../js/pathbar.js#L168) | immediate invocation | - | [js/pathbar.js:191:64](../../../js/pathbar.js#L191) call (addEventListener click)<br>[js/pathbar.js:209:5](../../../js/pathbar.js#L209) call (update) |
| `every argument 1` | [173:80–173:148](../../../js/pathbar.js#L173) | draw | - | [js/pathbar.js:173:65](../../../js/pathbar.js#L173) inline callback site: every argument 1 (draw) |
| `map argument 1` [Exact 91](DUPLICATES.md#exact-91) | [175:28–175:56](../../../js/pathbar.js#L175) | draw | - | [js/pathbar.js:175:19](../../../js/pathbar.js#L175) inline callback site: map argument 1 (draw) |
| `forEach argument 1` | [184:19–198:6](../../../js/pathbar.js#L184) | draw | - | [js/pathbar.js:184:5](../../../js/pathbar.js#L184) inline callback site: forEach argument 1 (draw) |
| `addEventListener click` | [191:37–191:111](../../../js/pathbar.js#L191) | forEach argument 1 | - | [js/pathbar.js:191:9](../../../js/pathbar.js#L191) inline callback site: addEventListener click (forEach argument 1) |
| `map argument 1` [Exact 91](DUPLICATES.md#exact-91) | [199:26–199:54](../../../js/pathbar.js#L199) | draw | - | [js/pathbar.js:199:17](../../../js/pathbar.js#L199) inline callback site: map argument 1 (draw) |
| `update` | [203:3–225:4](../../../js/pathbar.js#L203) | immediate invocation | - | [js/pathbar.js:28:5](../../../js/pathbar.js#L28) call (assignment to itemHeader)<br>[js/pathbar.js:227:15](../../../js/pathbar.js#L227) passed: onRefresh argument 1 (immediate invocation)<br>[js/pathbar.js:228:3](../../../js/pathbar.js#L228) call (immediate invocation) |
| `forEach argument 1` | [221:61–224:6](../../../js/pathbar.js#L221) | update | - | [js/pathbar.js:221:5](../../../js/pathbar.js#L221) inline callback site: forEach argument 1 (update) |
