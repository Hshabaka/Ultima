# sw.js

Service worker: stage/verify a release, route cached requests and manage the optional PDF cache.

Registered by pwa.js, handles browser fetch/install/activate/message and release messages; keep wire names and cache lifecycle in step. Separate worker global scope from page scope.

Source: [sw.js](../../../sw.js) · serve-only · 31,394 bytes · 95 definitions

Review with: [release](../change-guide.md#release), [pdf](../change-guide.md#pdf). [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)


| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |
| --- | --- | --- | --- | --- |
| `url` | [42:1–42:69](../../../sw.js#L42) | file top level | - | [sw.js:45:23](../../../sw.js#L45) call (listing)<br>[sw.js:50:125](../../../sw.js#L50) call (every argument 1)<br>[sw.js:69:38](../../../sw.js#L69) call (putVerified)<br>[sw.js:71:25](../../../sw.js#L71) call (putVerified)<br>[sw.js:76:30](../../../sw.js#L76) call (putVerified)<br>[sw.js:79:19](../../../sw.js#L79) call (putVerified)<br>[sw.js:90:20](../../../sw.js#L90) call (claim)<br>[sw.js:142:41](../../../sw.js#L142) call (fallbackClientKey)<br>[sw.js:150:42](../../../sw.js#L150) call (withFallbackCommit argument 2)<br>[sw.js:153:43](../../../sw.js#L153) call (withFallbackCommit argument 2)<br>[sw.js:154:42](../../../sw.js#L154) call (withFallbackCommit argument 2)<br>[sw.js:165:13](../../../sw.js#L165) call (fallbackMigration)<br>[sw.js:177:9](../../../sw.js#L177) call (every argument 1)<br>[sw.js:182:34](../../../sw.js#L182) call (completeAccordingToReceipt)<br>[sw.js:194:14](../../../sw.js#L194) call (fallbackCleanup)<br>[sw.js:214:41](../../../sw.js#L214) call (fallbackCleanup)<br>[sw.js:219:35](../../../sw.js#L219) call (fallbackCleanup)<br>[sw.js:257:35](../../../sw.js#L257) call (readLockedLedger)<br>[sw.js:294:23](../../../sw.js#L294) call (cleanup)<br>[sw.js:317:37](../../../sw.js#L317) call (map argument 1)<br>[sw.js:327:34](../../../sw.js#L327) call (map argument 1)<br>[sw.js:343:62](../../../sw.js#L343) call (store)<br>[sw.js:378:48](../../../sw.js#L378) call (repairOnce)<br>[sw.js:393:45](../../../sw.js#L393) call (refreshOnce)<br>[sw.js:476:26](../../../sw.js#L476) call (map argument 1)<br>[sw.js:515:54](../../../sw.js#L515) call (current)<br>[sw.js:524:29](../../../sw.js#L524) call (current)<br>[sw.js:524:59](../../../sw.js#L524) call (current)<br>[sw.js:524:97](../../../sw.js#L524) call (current)<br>[sw.js:548:38](../../../sw.js#L548) call (map argument 1)<br>[sw.js:555:44](../../../sw.js#L555) call (storePdfAssets)<br>[sw.js:610:43](../../../sw.js#L610) call (immediate invocation)<br>[sw.js:611:29](../../../sw.js#L611) call (immediate invocation)<br>[sw.js:620:38](../../../sw.js#L620) call (immediate invocation) |
| `listing` | [44:1–56:2](../../../sw.js#L44) | file top level | - | [sw.js:377:20](../../../sw.js#L377) call (repairOnce)<br>[sw.js:401:20](../../../sw.js#L401) call (refreshOnce) |
| `every argument 1` | [50:25–50:211](../../../sw.js#L50) | listing | - | [sw.js:50:8](../../../sw.js#L50) inline callback site: every argument 1 (listing) |
| `every argument 1` | [52:18–52:131](../../../sw.js#L52) | listing | - | [sw.js:52:8](../../../sw.js#L52) inline callback site: every argument 1 (listing) |
| `digestHex` | [58:1–61:2](../../../sw.js#L58) | file top level | - | [sw.js:70:24](../../../sw.js#L70) call (putVerified)<br>[sw.js:78:13](../../../sw.js#L78) call (putVerified)<br>[sw.js:183:23](../../../sw.js#L183) call (completeAccordingToReceipt)<br>[sw.js:318:29](../../../sw.js#L318) call (map argument 1)<br>[sw.js:329:17](../../../sw.js#L329) call (map argument 1)<br>[sw.js:549:30](../../../sw.js#L549) call (map argument 1) |
| `from argument 2` [Exact 57](DUPLICATES.md#exact-57) | [60:29–60:85](../../../sw.js#L60) | digestHex | - | [sw.js:60:10](../../../sw.js#L60) inline callback site: from argument 2 (digestHex) |
| `putVerified` | [63:1–80:2](../../../sw.js#L63) | file top level | - | [sw.js:438:97](../../../sw.js#L438) call (map argument 1) |
| `claim` | [87:1–92:2](../../../sw.js#L87) | file top level | - | [sw.js:433:20](../../../sw.js#L433) call (refreshOnce)<br>[sw.js:441:24](../../../sw.js#L441) call (refreshOnce) |
| `commitLocks` | [94:1–97:2](../../../sw.js#L94) | file top level | - | [sw.js:346:15](../../../sw.js#L346) call (repairSameVersion)<br>[sw.js:393:15](../../../sw.js#L393) call (refreshOnce)<br>[sw.js:513:8](../../../sw.js#L513) call (current)<br>[sw.js:529:7](../../../sw.js#L529) call (current)<br>[sw.js:602:10](../../../sw.js#L602) call (immediate invocation) |
| `fallbackDatabase` | [103:1–113:2](../../../sw.js#L103) | file top level | - | [sw.js:146:18](../../../sw.js#L146) call (fallbackNavigation)<br>[sw.js:423:33](../../../sw.js#L423) call (refreshOnce) |
| `Promise argument 1` | [104:22–112:4](../../../sw.js#L104) | fallbackDatabase | - | [sw.js:104:10](../../../sw.js#L104) inline callback site: Promise argument 1 (fallbackDatabase) |
| `assignment to onupgradeneeded` | [107:30–107:84](../../../sw.js#L107) | Promise argument 1 | - | [sw.js:107:7](../../../sw.js#L107) inline callback site: assignment to onupgradeneeded (Promise argument 1) |
| `assignment to onsuccess` | [108:24–108:100](../../../sw.js#L108) | Promise argument 1 | - | [sw.js:108:7](../../../sw.js#L108) inline callback site: assignment to onsuccess (Promise argument 1) |
| `assignment to onerror` [Exact 120](DUPLICATES.md#exact-120) | [109:22–109:52](../../../sw.js#L109) | Promise argument 1 | - | [sw.js:109:7](../../../sw.js#L109) inline callback site: assignment to onerror (Promise argument 1) |
| `assignment to onblocked` | [110:24–110:70](../../../sw.js#L110) | Promise argument 1 | - | [sw.js:110:7](../../../sw.js#L110) inline callback site: assignment to onblocked (Promise argument 1) |
| `withFallbackCommit` | [114:1–135:2](../../../sw.js#L114) | file top level | - | [sw.js:148:10](../../../sw.js#L148) call (fallbackNavigation)<br>[sw.js:493:65](../../../sw.js#L493) call (refreshOnce) |
| `Promise argument 1` | [115:22–134:4](../../../sw.js#L115) | withFallbackCommit | - | [sw.js:115:10](../../../sw.js#L115) inline callback site: Promise argument 1 (withFallbackCommit) |
| `keepAlive` | [120:5–130:6](../../../sw.js#L120) | Promise argument 1 | - | [sw.js:123:9](../../../sw.js#L123) call (assignment to onsuccess)<br>[sw.js:133:5](../../../sw.js#L133) call (Promise argument 1) |
| `assignment to onsuccess` | [121:38–129:8](../../../sw.js#L121) | keepAlive | - | [sw.js:121:7](../../../sw.js#L121) inline callback site: assignment to onsuccess (keepAlive) |
| `then argument 1` | [126:32–126:62](../../../sw.js#L126) | assignment to onsuccess | - | [sw.js:126:9](../../../sw.js#L126) inline callback site: then argument 1 (assignment to onsuccess) |
| `then argument 1` | [126:69–128:10](../../../sw.js#L126) | assignment to onsuccess | - | [sw.js:126:9](../../../sw.js#L126) inline callback site: then argument 1 (assignment to onsuccess) |
| `then argument 2` | [128:12–128:56](../../../sw.js#L128) | assignment to onsuccess | - | [sw.js:126:9](../../../sw.js#L126) inline callback site: then argument 2 (assignment to onsuccess) |
| `assignment to oncomplete` | [131:21–131:96](../../../sw.js#L131) | Promise argument 1 | - | [sw.js:131:5](../../../sw.js#L131) inline callback site: assignment to oncomplete (Promise argument 1) |
| `assignment to onabort` | [132:18–132:131](../../../sw.js#L132) | Promise argument 1 | - | [sw.js:132:5](../../../sw.js#L132) inline callback site: assignment to onabort (Promise argument 1) |
| `fallbackName` | [137:1–139:2](../../../sw.js#L137) | file top level | - | [sw.js:166:35](../../../sw.js#L166) call (fallbackMigration)<br>[sw.js:167:70](../../../sw.js#L167) call (some argument 1)<br>[sw.js:201:35](../../../sw.js#L201) call (filter argument 1)<br>[sw.js:253:106](../../../sw.js#L253) call (lockedName) |
| `fallbackClientKey` | [142:1–142:90](../../../sw.js#L142) | file top level | - | [sw.js:155:32](../../../sw.js#L155) call (withFallbackCommit argument 2)<br>[sw.js:170:32](../../../sw.js#L170) call (map argument 1)<br>[sw.js:213:34](../../../sw.js#L213) call (map argument 1) |
| `fallbackNavigation` | [145:1–159:2](../../../sw.js#L145) | file top level | - | [sw.js:603:30](../../../sw.js#L603) call (immediate invocation) |
| `withFallbackCommit argument 2` | [148:33–158:4](../../../sw.js#L148) | fallbackNavigation | - | [sw.js:126:53](../../../sw.js#L126) conditional argument flow: check actual callback or object receiver (then argument 1)<br>[sw.js:148:10](../../../sw.js#L148) inline callback site: withFallbackCommit argument 2 (fallbackNavigation) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [156:76–156:90](../../../sw.js#L156) | withFallbackCommit argument 2 | - | [sw.js:155:20](../../../sw.js#L155) inline callback site: catch argument 1 (withFallbackCommit argument 2) |
| `fallbackMigration` | [164:1–172:2](../../../sw.js#L164) | file top level | - | [sw.js:483:19](../../../sw.js#L483) call (commit) |
| `some argument 1` | [167:34–167:88](../../../sw.js#L167) | fallbackMigration | - | [sw.js:167:7](../../../sw.js#L167) inline callback site: some argument 1 (fallbackMigration) |
| `filter argument 1` [Exact 184](DUPLICATES.md#exact-184) | [169:26–169:92](../../../sw.js#L169) | fallbackMigration | - | [sw.js:169:13](../../../sw.js#L169) inline callback site: filter argument 1 (fallbackMigration) |
| `map argument 1` [Exact 185](DUPLICATES.md#exact-185) | [170:10–170:58](../../../sw.js#L170) | fallbackMigration | - | [sw.js:169:13](../../../sw.js#L169) inline callback site: map argument 1 (fallbackMigration) |
| `validReceipt` | [173:1–179:2](../../../sw.js#L173) | file top level | - | [sw.js:201:16](../../../sw.js#L201) call (filter argument 1)<br>[sw.js:262:16](../../../sw.js#L262) call (filter argument 1) |
| `every argument 1` | [175:69–178:6](../../../sw.js#L175) | validReceipt | - | [sw.js:175:51](../../../sw.js#L175) inline callback site: every argument 1 (validReceipt) |
| `completeAccordingToReceipt` | [180:1–186:2](../../../sw.js#L180) | file top level | - | [sw.js:207:40](../../../sw.js#L207) call (fallbackCleanup)<br>[sw.js:278:40](../../../sw.js#L278) call (cleanup) |
| `fallbackCleanup` | [193:1–245:2](../../../sw.js#L193) | file top level | - | [sw.js:487:24](../../../sw.js#L487) call (commit) |
| `filter argument 1` | [200:24–202:8](../../../sw.js#L200) | fallbackCleanup | - | [sw.js:200:13](../../../sw.js#L200) inline callback site: filter argument 1 (fallbackCleanup) |
| `filter argument 1` [Exact 184](DUPLICATES.md#exact-184) | [211:40–213:6](../../../sw.js#L211) | fallbackCleanup | - | [sw.js:211:27](../../../sw.js#L211) inline callback site: filter argument 1 (fallbackCleanup) |
| `map argument 1` [Exact 185](DUPLICATES.md#exact-185) | [213:12–213:60](../../../sw.js#L213) | fallbackCleanup | - | [sw.js:211:27](../../../sw.js#L211) inline callback site: map argument 1 (fallbackCleanup) |
| `filter argument 1` | [216:72–216:113](../../../sw.js#L216) | fallbackCleanup | - | [sw.js:216:55](../../../sw.js#L216) inline callback site: filter argument 1 (fallbackCleanup) |
| `some argument 1` | [241:47–241:95](../../../sw.js#L241) | fallbackCleanup | - | [sw.js:241:37](../../../sw.js#L241) inline callback site: some argument 1 (fallbackCleanup) |
| `lockedName` | [252:1–254:2](../../../sw.js#L252) | file top level | - | [sw.js:260:31](../../../sw.js#L260) passed: filter argument 1 (readLockedLedger)<br>[sw.js:262:35](../../../sw.js#L262) call (filter argument 1)<br>[sw.js:272:9](../../../sw.js#L272) call (cleanup) |
| `readLockedLedger` | [255:1–267:2](../../../sw.js#L255) | file top level | - | [sw.js:270:24](../../../sw.js#L270) call (cleanup) |
| `filter argument 1` | [261:67–263:8](../../../sw.js#L261) | readLockedLedger | - | [sw.js:261:47](../../../sw.js#L261) inline callback site: filter argument 1 (readLockedLedger) |
| `cleanup` | [268:1–296:2](../../../sw.js#L268) | file top level | - | [sw.js:486:22](../../../sw.js#L486) call (commit) |
| `filter argument 1` | [291:60–291:120](../../../sw.js#L291) | cleanup | - | [sw.js:291:37](../../../sw.js#L291) inline callback site: filter argument 1 (cleanup) |
| `repairSameVersion` | [312:1–348:2](../../../sw.js#L312) | file top level | - | [sw.js:383:23](../../../sw.js#L383) call (repairOnce)<br>[sw.js:419:25](../../../sw.js#L419) call (refreshOnce) |
| `map argument 1` | [315:68–320:6](../../../sw.js#L315) | repairSameVersion | - | [sw.js:315:37](../../../sw.js#L315) inline callback site: map argument 1 (repairSameVersion) |
| `map argument 1` | [326:69–333:6](../../../sw.js#L326) | repairSameVersion | - | [sw.js:326:42](../../../sw.js#L326) inline callback site: map argument 1 (repairSameVersion) |
| `find argument 1` [Exact 186](DUPLICATES.md#exact-186) | [334:29–334:77](../../../sw.js#L334) | repairSameVersion | - | [sw.js:334:18](../../../sw.js#L334) inline callback site: find argument 1 (repairSameVersion) |
| `map argument 1` | [336:40–336:72](../../../sw.js#L336) | repairSameVersion | - | [sw.js:336:30](../../../sw.js#L336) inline callback site: map argument 1 (repairSameVersion) |
| `store` | [338:3–345:4](../../../sw.js#L338) | repairSameVersion | - | [sw.js:347:50](../../../sw.js#L347) passed: request argument 2 (repairSameVersion)<br>[sw.js:347:59](../../../sw.js#L347) call (repairSameVersion) |
| `repairCheck` | [364:1–374:2](../../../sw.js#L364) | file top level | - | [sw.js:560:40](../../../sw.js#L560) call (addEventListener message) |
| `finally argument 1` | [372:36–372:69](../../../sw.js#L372) | repairCheck | - | [sw.js:372:15](../../../sw.js#L372) inline callback site: finally argument 1 (repairCheck) |
| `repairOnce` | [376:1–385:2](../../../sw.js#L376) | file top level | - | [sw.js:372:15](../../../sw.js#L372) call (repairCheck) |
| `refresh` | [387:1–390:2](../../../sw.js#L387) | file top level | - | [sw.js:504:17](../../../sw.js#L504) call (check)<br>[sw.js:536:15](../../../sw.js#L536) call (addEventListener install) |
| `finally argument 1` [Exact 140](DUPLICATES.md#exact-140) | [388:55–388:89](../../../sw.js#L388) | refresh | - | [sw.js:388:33](../../../sw.js#L388) inline callback site: finally argument 1 (refresh) |
| `refreshOnce` | [392:1–494:2](../../../sw.js#L392) | file top level | - | [sw.js:388:33](../../../sw.js#L388) call (refresh) |
| `map argument 1` | [438:75–438:152](../../../sw.js#L438) | refreshOnce | - | [sw.js:438:44](../../../sw.js#L438) inline callback site: map argument 1 (refreshOnce) |
| `find argument 1` [Exact 186](DUPLICATES.md#exact-186) | [439:31–439:79](../../../sw.js#L439) | refreshOnce | - | [sw.js:439:20](../../../sw.js#L439) inline callback site: find argument 1 (refreshOnce) |
| `then argument 1` | [452:55–454:6](../../../sw.js#L452) | refreshOnce | - | [sw.js:452:11](../../../sw.js#L452) inline callback site: then argument 1 (refreshOnce) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [454:14–454:28](../../../sw.js#L454) | refreshOnce | - | [sw.js:452:11](../../../sw.js#L452) inline callback site: catch argument 1 (refreshOnce) |
| `commit` | [463:3–492:4](../../../sw.js#L463) | refreshOnce | - | [sw.js:126:53](../../../sw.js#L126) conditional argument flow: check actual callback or object receiver (then argument 1)<br>[sw.js:493:50](../../../sw.js#L493) passed: request argument 2 (refreshOnce)<br>[sw.js:493:88](../../../sw.js#L493) passed: withFallbackCommit argument 2 (refreshOnce)<br>[sw.js:493:98](../../../sw.js#L493) call (refreshOnce) |
| `map argument 1` | [475:80–477:6](../../../sw.js#L475) | commit | - | [sw.js:475:65](../../../sw.js#L475) inline callback site: map argument 1 (commit) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [483:72–483:86](../../../sw.js#L483) | commit | - | [sw.js:483:19](../../../sw.js#L483) inline callback site: catch argument 1 (commit) |
| `some argument 1` [Exact 187](DUPLICATES.md#exact-187) | [491:58–491:97](../../../sw.js#L491) | commit | - | [sw.js:491:49](../../../sw.js#L491) inline callback site: some argument 1 (commit) |
| `tell` | [497:1–500:2](../../../sw.js#L497) | file top level | - | [sw.js:505:25](../../../sw.js#L505) call (check)<br>[sw.js:541:60](../../../sw.js#L541) call (then argument 1) |
| `forEach argument 1` | [499:14–499:77](../../../sw.js#L499) | tell | - | [sw.js:499:3](../../../sw.js#L499) inline callback site: forEach argument 1 (tell) |
| `check` | [502:1–506:2](../../../sw.js#L502) | file top level | - | [sw.js:559:39](../../../sw.js#L559) call (addEventListener message) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [503:40–503:54](../../../sw.js#L503) | check | - | [sw.js:503:24](../../../sw.js#L503) inline callback site: catch argument 1 (check) |
| `current` | [512:1–533:2](../../../sw.js#L512) | file top level | - | [sw.js:606:23](../../../sw.js#L606) call (immediate invocation) |
| `filter argument 1` [Exact 187](DUPLICATES.md#exact-187) | [521:48–521:87](../../../sw.js#L521) | current | - | [sw.js:521:19](../../../sw.js#L521) inline callback site: filter argument 1 (current) |
| `match` | [532:19–532:115](../../../sw.js#L532) | current | - | [sw.js:532:3](../../../sw.js#L532) returned object member: match (current) |
| `addEventListener install` | [535:34–538:2](../../../sw.js#L535) | file top level | - | [sw.js:535:1](../../../sw.js#L535) inline callback site: addEventListener install (file top level) |
| `then argument 1` | [536:30–536:82](../../../sw.js#L536) | addEventListener install | - | [sw.js:536:15](../../../sw.js#L536) inline callback site: then argument 1 (addEventListener install) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [537:12–537:26](../../../sw.js#L537) | addEventListener install | - | [sw.js:536:15](../../../sw.js#L536) inline callback site: catch argument 1 (addEventListener install) |
| `then argument 1` | [537:33–537:75](../../../sw.js#L537) | addEventListener install | - | [sw.js:536:15](../../../sw.js#L536) inline callback site: then argument 1 (addEventListener install) |
| `addEventListener activate` | [539:35–543:2](../../../sw.js#L539) | file top level | - | [sw.js:539:1](../../../sw.js#L539) inline callback site: addEventListener activate (file top level) |
| `then argument 1` | [540:41–542:4](../../../sw.js#L540) | addEventListener activate | - | [sw.js:540:15](../../../sw.js#L540) inline callback site: then argument 1 (addEventListener activate) |
| `copyablePdfAssets` | [546:1–552:2](../../../sw.js#L546) | file top level | - | [sw.js:452:11](../../../sw.js#L452) call (refreshOnce) |
| `map argument 1` | [547:42–550:4](../../../sw.js#L547) | copyablePdfAssets | - | [sw.js:547:34](../../../sw.js#L547) inline callback site: map argument 1 (copyablePdfAssets) |
| `storePdfAssets` | [554:1–556:2](../../../sw.js#L554) | file top level | - | [sw.js:453:26](../../../sw.js#L453) call (then argument 1) |
| `addEventListener message` | [558:34–562:2](../../../sw.js#L558) | file top level | - | [sw.js:558:1](../../../sw.js#L558) inline callback site: addEventListener message (file top level) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [559:53–559:67](../../../sw.js#L559) | addEventListener message | - | [sw.js:559:39](../../../sw.js#L559) inline callback site: catch argument 1 (addEventListener message) |
| `catch argument 1` [Exact 20](DUPLICATES.md#exact-20) | [560:60–560:74](../../../sw.js#L560) | addEventListener message | - | [sw.js:560:40](../../../sw.js#L560) inline callback site: catch argument 1 (addEventListener message) |
| `addEventListener notificationclick` | [564:44–595:2](../../../sw.js#L564) | file top level | - | [sw.js:564:1](../../../sw.js#L564) inline callback site: addEventListener notificationclick (file top level) |
| `then argument 1` | [569:56–569:183](../../../sw.js#L569) | addEventListener notificationclick | - | [sw.js:569:25](../../../sw.js#L569) inline callback site: then argument 1 (addEventListener notificationclick) |
| `immediate invocation` | [575:16–594:4](../../../sw.js#L575) | addEventListener notificationclick | - | [sw.js:575:15](../../../sw.js#L575) call: immediate invocation (addEventListener notificationclick) |
| `shell` | [577:5–580:6](../../../sw.js#L577) | immediate invocation | - | [sw.js:581:45](../../../sw.js#L581) call (find argument 1)<br>[sw.js:583:19](../../../sw.js#L583) passed: find argument 1 (immediate invocation) |
| `find argument 1` | [581:23–581:88](../../../sw.js#L581) | immediate invocation | - | [sw.js:581:15](../../../sw.js#L581) inline callback site: find argument 1 (immediate invocation) |
| `addEventListener fetch` | [597:32–626:2](../../../sw.js#L597) | file top level | - | [sw.js:597:1](../../../sw.js#L597) inline callback site: addEventListener fetch (file top level) |
| `immediate invocation` | [601:18–625:4](../../../sw.js#L601) | addEventListener fetch | - | [sw.js:601:17](../../../sw.js#L601) call: immediate invocation (addEventListener fetch) |
| `catch argument 1` [Exact 115](DUPLICATES.md#exact-115) | [603:84–603:112](../../../sw.js#L603) | immediate invocation | - | [sw.js:603:30](../../../sw.js#L603) inline callback site: catch argument 1 (immediate invocation) |
| `catch argument 1` [Exact 115](DUPLICATES.md#exact-115) | [606:39–606:67](../../../sw.js#L606) | immediate invocation | - | [sw.js:606:23](../../../sw.js#L606) inline callback site: catch argument 1 (immediate invocation) |
