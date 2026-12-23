# Ultima UI element dependency matrix

**Baseline:** [`08eba6701720d8669f603e2c155c1abed8b07334`](https://github.com/Hshabaka/Ultima/commit/08eba6701720d8669f603e2c155c1abed8b07334) · build `c673dc7339` · [unchanged rollback branch](https://github.com/Hshabaka/Ultima/tree/rollback-2026-12-23-08eba670). Source review only. This is an inventory for review before any rebuild, not a proposal already applied.

**How to use with Jarvis:** Search the stable row ID or an English app label. For each proposed change, check the setting owner, all consumers in that row, shared helpers vs. separate policy, and each pinned source link. Use `ULTIMA-UI-SOURCE-INDEX.tsv` to find exact class, ID, CSS property, public app symbol or settings path usages. Check a synthetic example in each affected surface before changing behavior. Keep intended presentation variants and existing storage formats unless the user explicitly asks to change them. Do not implement or deploy from this document alone.

**Coverage:** 79 hand-traced element/rule families; 15 tab-icon surface rows. Static index: 1084 symbols, 6140 symbol/file/line references across 50 baseline artifacts, including all 41 first-party JavaScript files listed in the ordinary production manifest. All 61 local release manifest hash entries checked, including PDF assets; the index does not parse vendor code. A row may cover several controls on the same source. The static index is a locator, not proof of runtime reachability: computed class names, Canvas/SVG states, browser-native controls, data-dependent/error branches and separate Android/standalone builds are not exhaustively enumerated or exercised. No user data or credentials were read or included. No source or production changes.

**Legend:** مشترك = shared component/rule · بيانات مشتركة = same data, multiple renderers or adapters · قاعدة متكررة = independently implemented rule · عرض متفرق = independently rendered appearance · اختلاف مقصود = meaningful variant to preserve unless the user asks otherwise.

## Tab icon reverse lookup · TAB-01

The stored glyph/tint still reaches the shared Page picker. It does not reach Settings' editor, Dock Tab dots, tab-page breadcrumbs, Search, Tasks, Graph, or Alerts. First-level Composer destination rows and the nested Choose a page picker are separate surfaces.

| Surface | What renders | Source / condition | Pinned code |
| --- | --- | --- | --- |
| Settings > View > Home tabs | مفيش أيقونة تاب ولا اختيار لون. فيه حقل الاسم وأسهم الترتيب وزر الحذف والإضافة. | الاسم من tabs[].name. الأزرار تستخدم chevu/chevd/trash، مش tabs[].icon. الإضافة تكتب list/gray في السجل حتى لو مش ظاهرين في Settings. | [js/home-tabs-view.js:180-277](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L180-L277) · [js/app.js:497-511](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L497-L511) · [css/app.css:1090-1094](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/app.css#L1090-L1094) |
| Settings > Home shortcut order | أسماء Search وTasks وGraph وTags مع أسهم ترتيب. مش قائمة Home tabs. | dockEntries يقرأ dockOrder وfallback shortcutOrder؛ الأسهم ثابتة. | [js/home-tabs-view.js:127-135](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L127-L135) · [js/home-tabs-view.js:281-330](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L281-L330) |
| Dock > Tabs (قايمة Home) | اسم التاب مع نقطة. تغيير icon أو tint لا يغير النقطة. | renderBranch يقرأ t.id/t.name؛ .dock-tab-dot من CSS. اللون يتبع الـtheme وحالة الاختيار. | [js/home-network-dock.js:211-228](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L211-L228) · [quiet-focus-network.css:280-290](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/quiet-focus-network.css#L280-L290) |
| Home center button / network | رمز Home أو فروع SVG، مش أيقونات التابات المحفوظة. | index فيه الـfallback؛ makeNetwork يقرأ route من shortcutEntries، مش icon/tint. | [index.html:32-47](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L32-L47) · [js/home-network-dock.js:16-60](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L16-L60) · [js/home-network-dock.js:176-202](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L176-L202) · [js/home-tabs-view.js:112-126](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L112-L126) |
| Saved tab page + breadcrumb | اسم التاب في المسار؛ صفحة التاب نفسها تشغل الـoutline. لا ترسم glyph السجل. | renderTab يختار ID/Name ويرسل outline؛ pathbar.parts يبني النص؛ التاب القديم المفقود يعتمد fallback الخاص بالمسار. | [js/home-tabs-view.js:169-176](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L169-L176) · [js/pathbar.js:48-84](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L48-L84) |
| Move: تبويبات اختيار الوجهة | أيقونة محفوظة + اسم لكل Home tab. ينطبق عند فتح Move من Outline أو Tasks selection. | select.doMove ينادي pickPage بـmove:true وtabs محمّلة. pickPage ينادي U.home.ticon(t) لكل صف tab. | [js/select.js:200-229](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L200-L229) · [js/outline-editor.js:246-259](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L246-L259) · [js/home-tabs-view.js:105-110](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L105-L110) · [css/app.css:550-556](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/app.css#L550-L556) |
| Move: زر Move to داخل نفس النافذة | أيقونة التاب الجاري اختياره + Move to … | نفس U.home.ticon لكن استدعاء تاني في selectTab. لازم يراجع لو الحد من الأيقونة في كل النافذة. | [js/outline-editor.js:260-273](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L260-L273) · [css/app.css:557-561](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/app.css#L557-L561) |
| Reference / @ block | الأيقونة والاسم في تبويبات اختيار الصفحة لما picker يكون tabbed. مفيش زر Move to. | doRef يحمّل Home tabs ويمرر groupsOnly:true؛ picker مشترك، لكن بدون move:true. | [js/outline-editor.js:246-275](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L246-L275) · [js/outline-editor.js:2703-2714](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2703-L2714) |
| Item > Link to node | لما يفتح field picker في pageFields، بيعرض نفس تبويبات picker بالأيقونة. الهدف المحفوظ نفسه يعرض اسم الصفحة. | itempage.editor يمرر tabs فقط في سياق pageFields؛ باقي السياقات ممكن تستخدم picker غير tabbed؛ المرجع الموجود يفتح p/:id. | [js/itempage.js:237-266](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L237-L266) · [js/outline-editor.js:108-122](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L108-L122) · [js/outline-editor.js:246-275](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L246-L275) |
| Composer > اختيار Tab | اسم + نقطة، من غير glyph محفوظ. | addbar يقرأ t.name ويعرض .abp-dot. Default محفوظ بالـID، مش الأيقونة. | [js/outline-editor.js:3740-3780](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3740-L3780) · [js/home-tabs-view.js:72-96](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L72-L96) |
| Composer > Choose a page… | لو الأداة متاحة داخل السياق، picker المتداخل يعرض تبويبات Home بالأيقونة. القايمة السابقة بالنقطة لا تتغير. | addbar.choosePage يحمل tree/tabs ويستدعي pickPage؛ initialTab حسب route أو tab العقدة الأصلية. | [js/outline-editor.js:3782-3804](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3782-L3804) · [js/outline-editor.js:246-275](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L246-L275) |
| Search results وSearch in | اسم ونطاق التاب؛ أيقونة Home الثابتة على شريحة Scope مش glyph السجل. | Search يقرأ names/IDs ويضيف Tasks المدمج؛ icon:'home' للـfilter نفسه. نتائج المكان لها fallback منفصل جزئيًا. | [js/search.js:33-85](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L33-L85) · [js/search.js:166-181](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L166-L181) · [js/search.js:369-404](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L369-L404) · [js/search.js:513-532](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L513-L532) |
| Tasks list وفلتر المصدر | اسم التاب أو اسم Tasks المدمج؛ glyph الفلتر إن ظهر يخص نوع الفلتر. | sourceTab داخل buildFrom. ليست قراءة icon/tint، ومع التاب المفقود يستعمل nd أو يتركه فارغًا. | [js/tasks.js:48-80](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L48-L80) · [js/tasks.js:319-381](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L319-L381) · [js/tasks.js:459-481](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L459-L481) |
| Graph الكامل | عقدة tab باسم، وعلامة مرسومة حسب نوع العقدة؛ لا glyph محفوظ. | Graph.build يضيف node kind:'tab'؛ الرسم مش U.home.ticon؛ قاعدة توصيل المصدر موثقة في TAB-07. | [js/graph.js:135-186](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L135-L186) · [js/graph.js:347-461](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L347-L461) |
| Alerts panel | اسم المكان بجانب التنبيه؛ الجرس ليس أيقونة تاب. | itemPlace يقرأ السجل عبر decode ويسمي Tasks المدمج؛ group يرسم محتوى التنبيه. | [index.html:22-25](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L22-L25) · [js/alerts.js:18-21](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L18-L21) · [js/alerts.js:98-103](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L98-L103) · [js/alerts.js:210-237](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L210-L237) |

## Matrix by surface

### Home والتنقل

#### NAV-01 · المسارات، قفل الدخول وحالات التحميل

- **Appears in:** Home وSearch وTasks وGraph وTags؛ صفحات Item وTag وHome tab؛ عرض محلي للقراءة عند الإتاحة
- **Settings / data:** location.hash وU.views وU.session؛ كل مسار يحدد المالك؛ manifest/profile خارج نموذج التاب
- **Renderer / behavior:** U.go/check/render؛ loaders لـGraph وTag وBackup وCloud picker؛ منع نتيجة قديمة من استبدال الصفحة الجديدة
- **Relationship:** مشترك
- **Change check:** راجع الاستدعاءات من dock وbreadcrumbs وSearch وGraph، وحالات offline / signed out والعودة للخلف.
- **Pinned code:** [js/registry.js:60-111](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L60-L111) · [js/registry.js:123-208](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L123-L208) · [js/registry.js:244-372](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L244-L372) · [js/app.js:811-818](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L811-L818)

#### NAV-02 · زر Search وإدخال البحث

- **Appears in:** زر الـDock؛ مدخل Search المرتبط بشريط Path؛ حقل اقتراح الصفحات مختلف
- **Settings / data:** جلسة الواجهة؛ Recent queries في ultima.searchRecent؛ فهرس محلي
- **Renderer / behavior:** app يفتح route؛ pathbar يملك input؛ search يربط القيمة والفلاتر والنتائج؛ لا إرسال للشبكة لبحث المحتوى
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر الدخول من Dock، العودة للبحث، Escape والتعامل مع focus وبطء التحديث.
- **Pinned code:** [index.html:37-40](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L37-L40) · [js/app.js:811-818](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L811-L818) · [js/pathbar.js:31-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L31-L35) · [js/search.js:294-339](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L294-L339) · [js/search.js:445-557](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L445-L557)

#### NAV-03 · رمز التطبيق (favicon/PWA) وعنوانه

- **Appears in:** تبويب المتصفح؛ تثبيت على الهاتف وسطح المكتب؛ أيقونات any وmaskable
- **Settings / data:** manifest.webmanifest ومجلد icons؛ favicon في index؛ لا علاقة بـ tabs[].icon
- **Renderer / behavior:** المتصفح يقرأ link rel وmanifest؛ PWA وservice worker منفصلان
- **Relationship:** اختلاف مقصود
- **Change check:** تغيير branding يحتاج favicon + أحجام manifest؛ لا تغيّر رموز التابات.
- **Pinned code:** [index.html:6-16](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L6-L16) · [manifest.webmanifest:1-28](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/manifest.webmanifest#L1-L28) · [js/pwa.js:96-109](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pwa.js#L96-L109)

#### TAB-01 · أيقونة Home tab ولونها

- **Appears in:** Settings > View؛ Dock > Tabs؛ tab page وbreadcrumb؛ Move؛ Reference؛ Link to node في Item؛ اختيار وجهة الـcomposer؛ Search وTasks وGraph وAlerts (انظر جدول الأيقونة)
- **Settings / data:** /home-tabs.json → tabs[].icon وtabs[].tint؛ U.home.decode يقبل قيمًا قديمة ويضع hash/gray افتراضيًا؛ Settings لا يقدم تعديلًا للحقلين في هذه النسخة
- **Renderer / behavior:** U.home.ticon → U.fields.svg + TINTS؛ picker يرسم الأيقونة في صف التاب وزر Move to. باقي مواضع الاسم لا تمر بنفس قرار العرض
- **Relationship:** عرض متفرق
- **Change check:** لو المطلوب إخفاؤها في كل الأماكن أو توحيدها، راجع كل مسار في جدول الأيقونة. لا تغيّر رمز Home أو رموز الأوامر بالغلط.
- **Pinned code:** [js/home-tabs-view.js:5-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L5-L35) · [js/home-tabs-view.js:105-110](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L105-L110) · [js/outline-editor.js:246-275](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L246-L275) · [css/app.css:550-559](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/app.css#L550-L559)

#### TAB-02 · اسم التاب وID والرابط

- **Appears in:** Settings > View؛ Dock > Tabs؛ صفحة التاب وbreadcrumb؛ Move وReference؛ composer؛ نتائج وفلاتر Search وTasks؛ Graph؛ Alerts
- **Settings / data:** /home-tabs.json → tabs[].name, id؛ الصفحة /h/:id؛ عنوان Tasks المدمج منفصل
- **Renderer / behavior:** Settings.settingsBuild يعدل الاسم بـeditTabs وsaveReviewedName؛ load ينشر القائمة للـDock؛ كل قارئ يختار عرضه
- **Relationship:** بيانات مشتركة
- **Change check:** الاسم من السجل؛ لا تستنتج وجهة الـfallback أو شكل العرض من الاسم وحده.
- **Pinned code:** [js/home-tabs-view.js:18-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L18-L35) · [js/home-tabs-view.js:137-147](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L137-L147) · [js/home-tabs-view.js:169-216](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L169-L216) · [js/pathbar.js:48-81](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L48-L81) · [js/search.js:48-85](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L48-L85) · [js/tasks.js:48-82](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L48-L82) · [js/graph.js:171-181](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L171-L181) · [js/alerts.js:98-103](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L98-L103)

#### TAB-03 · ترتيب التابات وإضافة/حذف تاب

- **Appears in:** Settings > View؛ ترتيب Dock Tabs وpickers ونطاقات Search؛ اختيار أول تاب عند fallback
- **Settings / data:** /home-tabs.json → tabs[].order؛ default Not defined؛ رمزا الأسهم وسلة الحذف ليسا أيقونة التاب
- **Renderer / behavior:** settingsBuild → editTabs أو U.data.deleteHomeTab؛ حذف آخر تاب غير متاح؛ الحذف يطلب مراجعة وجهة السطور
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر ترتيب العرض ووجهة الحذف وfallback؛ لا تخلط ترتيب التابات بترتيب Shortcuts.
- **Pinned code:** [js/home-tabs-view.js:27-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L27-L35) · [js/home-tabs-view.js:54-69](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L54-L69) · [js/home-tabs-view.js:211-277](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L211-L277) · [js/home-network-dock.js:211-227](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L211-L227) · [js/sync.js:868-927](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L868-L927)

#### TAB-04 · Home shortcut order

- **Appears in:** Settings > View؛ ترتيب Search وTasks وGraph وTags حول Home
- **Settings / data:** /home-tabs.json → dockOrder؛ fallback قديم shortcutOrder؛ الفرع الرسومي يقرأ shortcutOrder، مش نفس الـdockOrder
- **Renderer / behavior:** dockEntries، shortcutEntries، moveShortcut؛ placeShortcuts يوزع أول عنصرين على جهة والباقي على الجهة الأخرى
- **Relationship:** اختلاف مقصود
- **Change check:** التابات وموضع Home الثابت مش جزء من هذا الترتيب. افحص الرسم والـDock لو عدلت نموذج الترتيب.
- **Pinned code:** [js/home-tabs-view.js:112-162](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L112-L162) · [js/home-tabs-view.js:281-331](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L281-L331) · [js/home-network-dock.js:256-270](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L256-L270)

#### TAB-05 · زر Home والشبكة المصغرة

- **Appears in:** منتصف شريط التنقل؛ fallback قبل اكتمال التحميل؛ حالات الحساب والتنقل
- **Settings / data:** رمز static مضمّن في index؛ مسارات من shortcutEntries؛ ألوان من quiet-focus-network؛ لا يقرأ icon/tint الخاصة بالتاب
- **Renderer / behavior:** home-network-dock يبني SVG وحالة المسار؛ app يربط زر Home بالتنقل؛ الحركة تتحكم فيها حالة ظهور الشريط
- **Relationship:** اختلاف مقصود
- **Change check:** لا تدمج رسم Home الشبكي مع رمز التاب المحفوظ. اختبر الحالة قبل وبعد تسجيل الدخول والحركة.
- **Pinned code:** [index.html:31-50](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L31-L50) · [js/home-network-dock.js:16-53](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L16-L53) · [js/home-network-dock.js:149-204](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L149-L204) · [js/home-network-dock.js:269-291](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L269-L291) · [js/app.js:811-818](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L811-L818) · [quiet-focus-network.css:220-295](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/quiet-focus-network.css#L220-L295)

#### TAB-06 · زر Tabs والقائمة المنسدلة

- **Appears in:** Dock > Tabs، وحالة التاب الحالي
- **Settings / data:** U.home.load → tabs؛ كل صف id/name؛ علامة نقطة من CSS
- **Renderer / behavior:** renderBranch؛ aria-current، ArrowUp/Down، إغلاق عند تغيير المسار أو النقر خارج القائمة
- **Relationship:** بيانات مشتركة
- **Change check:** تغيير الرمز في ticon لا يغيّر نقطة Dock. حافظ على التركيز والحالة المختارة.
- **Pinned code:** [js/home-network-dock.js:197-255](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L197-L255) · [quiet-focus-network.css:280-290](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/quiet-focus-network.css#L280-L290)

#### TAB-07 · مسار العنصر إلى التاب الأصلي

- **Appears in:** Home tab / Outline؛ Item breadcrumb؛ Search؛ Tasks؛ Alerts؛ Graph؛ Move/Reference tree
- **Settings / data:** /nodes/ → parent وtab للعقدة العليا + /home-tabs.json؛ tasks قيمة مدمجة في السجل
- **Renderer / behavior:** Home وSearch وPathbar عندها أجزاء مشتركة عبر effectiveTab؛ Tasks وAlerts وGraph وpickPage عندهم منطق إضافي/خاص. Graph يصل Tasks-root قابل للرسم بأول Home tab لو tasks غير موجود في tabs
- **Relationship:** قاعدة متكررة
- **Change check:** اختبر نفس العنصر عبر الشاشات: عادي، Tasks root، Child، Not defined، ID قديم غير موجود. غيّر تفسير المكان قبل تغيير الشكل. لا تعرض fallback على إنه نقل بيانات.
- **Pinned code:** [js/home-tabs-view.js:99-103](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L99-L103) · [js/outline-editor.js:144-153](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L144-L153) · [js/outline-editor.js:1354-1377](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1354-L1377) · [js/pathbar.js:54-72](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L54-L72) · [js/search.js:48-85](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L48-L85) · [js/tasks.js:48-56](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L48-L56) · [js/alerts.js:98-103](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L98-L103) · [js/graph.js:135-186](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L135-L186)

#### TAB-08 · وجهة إضافة سطر

- **Appears in:** Composer على Home أو داخل saved tab/item؛ Tabs picker وChoose a page؛ حفظ أو استرداد المسودة
- **Settings / data:** composerDefaultTab محفوظ بالـID؛ عند غيابه تفضيل Dump ثم Default حسب الشروط؛ الوجهة التي اختيرت في الجلسة ومسار الصفحة
- **Renderer / behavior:** composerDefault وcheckComposerTab؛ addbar يعرض تبويبات نصية بنقطة ثم picker للصفحات؛ يتحقق من الحساب والوجهة قبل الحفظ
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر تغيير الاسم، إزالة التاب، تبديل الحساب، مسودة قيد الكتابة، وفرق قائمة التابات عن Choose a page.
- **Pinned code:** [js/home-tabs-view.js:37-50](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L37-L50) · [js/home-tabs-view.js:72-96](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L72-L96) · [js/outline-editor.js:3740-3803](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3740-L3803) · [js/outline-editor.js:3842-3888](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3842-L3888)

#### TAB-09 · Breadcrumb ومساحة العنوان

- **Appears in:** شريط Path في Home / saved tab / Item / Tags؛ Search وGraph وTags عناوين مستقلة؛ قائمة التفاصيل عند ضيق المساحة
- **Settings / data:** المسار الحالي وU.views + tree.path وU.home وU.tags؛ Item يرسل نموذج عنوانه
- **Renderer / behavior:** pathbar.parts وdraw وfitPage؛ render يمرر setHeader؛ شريط Path يملك الإفصاح والحجم
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر عناصر متداخلة، RTL، ضيق العرض وفتح الجزء السابق. مصدر المكان TAB-07 منفصل.
- **Pinned code:** [index.html:20-24](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L20-L24) · [js/pathbar.js:10-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L10-L35) · [js/pathbar.js:48-100](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L48-L100) · [js/pathbar.js:109-207](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L109-L207) · [js/registry.js:188-208](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L188-L208)

### الشكل والحساب

#### SYS-01 · Theme وألوان الواجهة

- **Appears in:** كل المسارات؛ زر Theme داخل قائمة الحساب؛ paint قبل أول frame
- **Settings / data:** ultima.theme على الجهاز؛ data-theme/CSS custom properties؛ prefers-color-scheme يخص meta في shell
- **Renderer / behavior:** theme.js يطبق/يدوّر الوضع؛ app يغير رمز الزر من U.fields.svg؛ app.css ثم quiet-focus-network.css، والـviewer له stylesheet منفصل
- **Relationship:** مشترك
- **Change check:** اختبر جميع الأوضاع والـstartup وحالات focus. تباين Graph canvas والـviewer يحتاج فحصه منفصلًا.
- **Pinned code:** [index.html:13-18](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L13-L18) · [js/theme.js:1-55](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/theme.js#L1-L55) · [js/app.js:576-602](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L576-L602) · [css/app.css:1-60](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/app.css#L1-L60) · [viewer.html:10-16](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/viewer.html#L10-L16)

#### SYS-02 · Zoom

- **Appears in:** Settings > View وأزرار المعاينة؛ تخطيط outline والـdock
- **Settings / data:** ultima.zoom محلي؛ 50 إلى 150، افتراضي 100
- **Renderer / behavior:** theme.js يطبق القيمة أول فتح؛ app.getZoom/setZoom يدير التعديل والمعاينة؛ outline يقرأ تكبير root
- **Relationship:** قاعدة متكررة
- **Change check:** لو عدلت الافتراضي أو الحدود، راجع startup وSettings ومواقع النوافذ العائمة؛ تحقق قبل وبعد إعادة التحميل.
- **Pinned code:** [js/theme.js:30-43](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/theme.js#L30-L43) · [js/app.js:206-257](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L206-L257) · [js/app.js:497-505](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L497-L505) · [js/outline-editor.js:25-30](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L25-L30)

#### SYS-03 · كتالوج SVG والألوان والـmarkers

- **Appears in:** Settings tabs وأوامرها؛ selection؛ fields؛ Date؛ filters؛ cloud providers؛ بعض رموز outline
- **Settings / data:** I وcloud glyphs في fields.js؛ عدة SVG مباشرة في HTML أو الرسم؛ var(--…) وCSS حسب الموضع
- **Renderer / behavior:** U.fields.svg / cloudGlyph / dot / tagMark؛ رموز selection ذات أسماء مختلفة من الأصل؛ الأيقونات المضمّنة لا تقرأ الكتالوج
- **Relationship:** عرض متفرق
- **Change check:** ابحث باسم الرمز في فهرس الكود؛ قرر هل المطلوب رمز مشترك ولا variant للسطح. لا تستبدل كل SVG لمجرد تشابه الشكل.
- **Pinned code:** [js/fields.js:9-48](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L9-L48) · [js/fields.js:130-174](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L130-L174) · [js/select.js:17-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L17-L35) · [js/app.js:550-556](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L550-L556) · [index.html:24-41](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L24-L41)

#### SYS-04 · Modal وConfirm وFocus وEscape

- **Appears in:** Settings؛ Move وReference؛ Field choices؛ dialogs للبن وsync وcloud؛ Date/Clock وAlerts وTabs لها panels
- **Settings / data:** U.layers stack وmodal open/close options؛ النص والأزرار تأتي من المستدعي
- **Renderer / behavior:** modal.js يملك frame/focus/trap/ask؛ registry يوزع Escape على أعلى layer؛ panels الخاصة لا ترسم بالـModal بالضرورة
- **Relationship:** مشترك
- **Change check:** راجع الحوارات داخل حوار، Escape ضغطة واحدة، click خارج، واسترجاع التركيز. لا تدمج خيارات المستدعي مع الـframe.
- **Pinned code:** [js/registry.js:19-58](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L19-L58) · [js/modal.js:39-113](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/modal.js#L39-L113) · [js/modal.js:130-231](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/modal.js#L130-L231) · [js/datepick.js:203-221](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/datepick.js#L203-L221) · [js/home-network-dock.js:231-255](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L231-L255) · [js/alerts.js:320-357](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L320-L357)

#### SYS-05 · حساب وتسجيل دخول وقائمة سريعة

- **Appears in:** زر Sign in؛ Popover؛ Settings > Login؛ علامة الاتصال والـsign-out
- **Settings / data:** U.session/U.remotes وحالة Dropbox/OneDrive؛ تبويب Settings الأخير في الذاكرة؛ لا إعداد في Home tab
- **Renderer / behavior:** HTML زر ثابت؛ app.paint/openPop/menuBar/openSettings؛ provider adapters تستقبل تدفقات الاتصال
- **Relationship:** بيانات مشتركة
- **Change check:** راجع signed-out وsingle/multi provider، التنقل إلى Settings، واستعادة التركيز؛ لا تستبدل حارس تبديل الحساب بزينة UI.
- **Pinned code:** [index.html:23-52](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L23-L52) · [js/app.js:197-205](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L197-L205) · [js/app.js:325-392](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L325-L392) · [js/app.js:534-641](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L534-L641) · [js/app.js:642-753](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L642-L753) · [js/remotes.js:1-102](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/remotes.js#L1-L102)

#### SYS-06 · عداد صلاحية OneDrive، الموجة، وOffline badge

- **Appears in:** زر الحساب بالأعلى وPopover؛ ملاحظة تجديد تسجيل الدخول؛ حالة شبكة الجهاز
- **Settings / data:** وقت انتهاء U.od، حالة sync، navigator.onLine؛ لا يعتمد على لون التاب
- **Renderer / behavior:** app.updateOneDrive/makeOdNote وwaveStart؛ SVG ring/spinner في index؛ علامة Offline منفصلة
- **Relationship:** بيانات مشتركة
- **Change check:** راجع إخفاء العداد عند عدم انطباقه، progress وre-auth والـoffline. المؤشرات ليست دليلًا بأن النسخة السحابية سليمة.
- **Pinned code:** [index.html:24-31](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L24-L31) · [js/app.js:9-19](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L9-L19) · [js/app.js:82-193](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L82-L193) · [js/onedrive-auth.js:57-88](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/onedrive-auth.js#L57-L88)

#### SYS-07 · Settings shell وتاباتها

- **Appears in:** Login, Sync, View, Backup, Delete, Download
- **Settings / data:** SETTINGS في app.js وlastTab؛ لكل تبويب renderer؛ رموز static map فوق U.fields.svg
- **Renderer / behavior:** openSettings يبني القائمة ويفتح U.modal؛ Backup lazy-loaded؛ Delete → U.bin.build
- **Relationship:** مشترك
- **Change check:** تغيير تسمية تبويب Settings مش تغيير اسم Home tab. راجع خرائط الأيقونة والتسمية والحالة النشطة.
- **Pinned code:** [js/app.js:325-346](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L325-L346) · [js/app.js:497-563](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L497-L563)

#### SYS-08 · Download وروابط النسخ

- **Appears in:** Settings > Download: Android APK وStandalone HTML؛ تنزيل viewer أو Backup مختلف
- **Settings / data:** تعريف الروابط والتسمية في buildDownloads؛ manifest للـPWA؛ مصدر نسخة standalone منفصل عن data export
- **Renderer / behavior:** app.buildDownloads يعرض خيارات الصفحة؛ viewer/backup لهم وظائفهم
- **Relationship:** اختلاف مقصود
- **Change check:** لا تعامل تنزيل النسخة مع تصدير البيانات أو الـundo. اختبر كل link/ملف بدل عنوان الزر فقط.
- **Pinned code:** [js/app.js:260-316](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L260-L316) · [index.html:9-14](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L9-L14) · [js/viewer.js:70-86](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/viewer.js#L70-L86) · [js/backup.js:740-801](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L740-L801)

#### SYS-09 · تحديث النسخة وReload notice

- **Appears in:** رسالة التحديث على shell؛ offline cache؛ أصول PDF لها مسار خاص
- **Settings / data:** files.json v/asset list؛ SW registration؛ cache والسجل الخاص بالإصدار
- **Renderer / behavior:** pwa يعرض الحالة ويطلب reload؛ sw.js مسؤول عن موارد الإصدار؛ pdf-offline يحضر viewer pack
- **Relationship:** مشترك
- **Change check:** اختبر أول تشغيل، نسخة قديمة، Offline وملف PDF بدل تعديل الرسالة فقط.
- **Pinned code:** [js/pwa.js:1-109](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pwa.js#L1-L109) · [sw.js:1-85](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/sw.js#L1-L85) · [files.json:1-15](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/files.json#L1-L15) · [js/pdf-offline.js:17-76](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pdf-offline.js#L17-L76)

#### SYS-10 · واجهة رسائل القراءة فقط وحالة البيانات المحلية

- **Appears in:** الدخول بدون workspace نشط في الحالات المسموحة؛ عرض بيانات باقية على الجهاز
- **Settings / data:** حالة الجلسة ونسخة الجهاز؛ registry يرتب signed-out/readonly بناء على ما هو متاح
- **Renderer / behavior:** lazy backup.renderReadOnly مستقل عن محرر Outline؛ لا يتيح كتابة نفس العناصر
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر وجود بيانات محلية أو غيابها، وانتقال تسجيل الدخول. لا تجعل الحماية تبع الرندر فقط.
- **Pinned code:** [js/registry.js:123-168](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L123-L168) · [js/backup.js:1120-1228](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L1120-L1228)

### الكتابة والعناصر

#### OUT-01 · Outline row، العنوان، الحفظ التلقائي

- **Appears in:** Saved Home tab؛ محتوى Item؛ معاينة/توسيع Tag list؛ الـcomposer عند تحويل السطر إلى block
- **Settings / data:** /nodes/:id.json: title, parent, tab, order, formatting؛ مسودات وحفظ على الجهاز
- **Renderer / behavior:** U.outline.mount، P.item، bindText، savePlainTitle؛ tree.save وU.data للكتابة؛ محرر عنوان Item له واجهة أخرى
- **Relationship:** مشترك
- **Change check:** اختبر سطر عادي وعنوان Item وTag expanded row والحفظ عند مغادرة الشاشة. لا تغطّ حالة المسودة بتغيير CSS فقط.
- **Pinned code:** [js/outline-editor.js:1015-1142](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1015-L1142) · [js/outline-editor.js:1241-1337](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1241-L1337) · [js/outline-editor.js:1643-1745](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1643-L1745) · [js/outline-editor.js:2187-2222](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2187-L2222) · [js/home-tabs-view.js:169-176](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L169-L176) · [js/itempage.js:310-435](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L310-L435) · [js/tagpage.js:143-185](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L143-L185)

#### OUT-02 · Bullets، الترقيم، وصلات الشجرة والطي

- **Appears in:** Home tree وItem outline؛ شجرة اختيار الصفحات تشارك drawThreads لكن لها طي مختلف
- **Settings / data:** بيانات ترتيب/أب/شكل السطر؛ ultima.fold محلي؛ picker يستعمل openIds مؤقت
- **Renderer / behavior:** P.item / bindBullet / connectRows؛ drawThreads مشترك بين outline وpicker؛ التركيز والسحب داخل outline
- **Relationship:** بيانات مشتركة
- **Change check:** افصل العلامة المرئية عن طي أبناء الصفحة. تحقق من nested lists وترقيم واستعادة حال الطي.
- **Pinned code:** [js/outline-editor.js:25-49](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L25-L49) · [js/outline-editor.js:144-209](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L144-L209) · [js/outline-editor.js:1506-1619](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1506-L1619) · [js/outline-editor.js:1643-1765](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1643-L1765) · [js/outline-editor.js:3060-3090](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3060-L3090)

#### OUT-03 · تنسيق السطر وslash/@/# menus

- **Appears in:** Home وItem outlines؛ composer؛ قوائم الأنواع والصفحات والتاجات
- **Settings / data:** خيارات P.menuItems والاختصارات من نوع التفعيل وبيانات tags/tree؛ التنسيق محفوظ في سجل العقدة
- **Renderer / behavior:** checkTrigger، renderMenu، menuKey، pickMenu؛ رموز U.fields؛ حركة open/close مربوطة بـlayers
- **Relationship:** مشترك
- **Change check:** اختبر إدخال مباشر والاختيار بالكيبورد والموبايل وتعديل سطر موجود. أسماء menu ليست إعدادات أصلية للسجل.
- **Pinned code:** [js/outline-editor.js:2223-2508](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2223-L2508) · [js/outline-editor.js:2570-2670](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2570-L2670) · [js/outline-editor.js:3579-3623](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3579-L3623)

#### OUT-04 · تحريك سطر وترتيبه وIndent/Outdent

- **Appears in:** اختصارات لوحة المفاتيح؛ selection؛ سحب bullet؛ Tasks Up/Down مخصص للـHub
- **Settings / data:** parent/order/tab في العقدة؛ رتب Tasks في tk منفصل؛ وجهة Move تراجع snapshot
- **Renderer / behavior:** P.onKey، P.move، P.savePosition، drag؛ select.doMove ثم U.data/device transaction
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر السحب والمفاتيح والـbulk؛ لا تغير ترتيب outline عند استخدام رتبة Tasks.
- **Pinned code:** [js/outline-editor.js:2796-2869](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2796-L2869) · [js/outline-editor.js:2923-2990](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2923-L2990) · [js/outline-editor.js:3090-3169](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3090-L3169) · [js/select.js:200-229](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L200-L229) · [js/tasks.js:100-157](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L100-L157) · [js/store.js:212-318](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/store.js#L212-L318)

#### OUT-05 · Selection toolbar وأفعاله

- **Appears in:** Home/Item outlines وTasks hub؛ عداد وعدة أوامر حسب السطح
- **Settings / data:** اختيار مؤقت ومعرفات العقد/الـHub؛ الأزرار في js/select؛ glyphs selection-specific في fields
- **Renderer / behavior:** paint/place يظهران السياق؛ act يوزع Move/Tag/Delete/ترتيب؛ Tasks يسلم adapter للـHub
- **Relationship:** مشترك
- **Change check:** راجع selection أزرارها وحالتها لكل سطح، والإغلاق عند الانتقال والتركيز. لا توحد ترتيب الـHub مع indent.
- **Pinned code:** [js/select.js:13-61](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L13-L61) · [js/select.js:98-131](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L98-L131) · [js/select.js:200-303](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L200-L303) · [js/select.js:304-396](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L304-L396) · [js/fields.js:11-18](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L11-L18) · [js/tasks.js:486-569](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L486-L569)

#### OUT-06 · Move / Reference / Page picker

- **Appears in:** Selection من Outline أو Tasks؛ @ block / Reference؛ Item Link to node؛ Composer Choose a page؛ بعض الحقول تفتح نسخة غير tabbed
- **Settings / data:** tree.children/العقد المتاحة وTabs من /home-tabs.json بحسب opts؛ السجل الفعلي مختلف للحركة عن الـreference
- **Renderer / behavior:** U.outline.pickPage مشترك للشكل، بحث، طي وخيارات؛ select.doMove ينقل؛ outline.doRef وItem editor وaddbar يختارون وجهة مختلفة
- **Relationship:** مشترك
- **Change check:** اختبر استبعاد الصفحة نفسها/الأبناء، البحث، الوجهة الجذرية، وحالة مع/بدون tabs. تفاصيل الأيقونة في TAB-01.
- **Pinned code:** [js/outline-editor.js:89-305](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L89-L305) · [js/select.js:200-229](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L200-L229) · [js/outline-editor.js:2703-2714](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2703-L2714) · [js/itempage.js:237-266](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L237-L266) · [js/outline-editor.js:3782-3804](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3782-L3804)

#### OUT-07 · Page reference وفتح نتيجة سطر

- **Appears in:** Reference block؛ Link to node؛ Graph reference edges؛ Search jumping إلى page أو سطر
- **Settings / data:** /nodes/:id → ref أو حقل node؛ title الهدف؛ isRealPage يميز سطر عادي من صفحة
- **Renderer / behavior:** outline.special/doRef وItem editor؛ Search openItem(U.searchCore.showLine)؛ Graph refEdge يرسم علاقة لا يغير البيانات
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر هدف محذوف، title جديد، سطر في page وفتح من Graph/Search. قرار قابلية الصفحة يتشارك جزئيًا.
- **Pinned code:** [js/outline-editor.js:43-49](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L43-L49) · [js/outline-editor.js:2146-2178](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2146-L2178) · [js/outline-editor.js:2703-2714](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2703-L2714) · [js/itempage.js:237-266](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L237-L266) · [js/search.js:248-269](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L248-L269) · [js/graph.js:141-169](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L141-L169)

#### OUT-08 · عنوان Item، رجوع/Context Graph، صفحات مفقودة

- **Appears in:** Item header داخل Path؛ صفحات الـItem المفتوحة من Outline وSearch وTasks وGraph أو Tag
- **Settings / data:** العقدة وtags وtree.path، حالة ظهور العنصر؛ عنوان Untitled كـfallback
- **Renderer / behavior:** itempage.render وsetHeader؛ outline.saveReviewedName/saveDirectTitle؛ pathbar يوزع عرض المساحة
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر عنوان مختلط الاتجاه، العنصر المحذوف، العودة لمصدر السطر وفتح Graph من سياق item.
- **Pinned code:** [js/itempage.js:310-435](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L310-L435) · [js/outline-editor.js:1045-1142](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1045-L1142) · [js/pathbar.js:19-30](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L19-L30) · [js/pathbar.js:109-167](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js#L109-L167) · [js/registry.js:188-208](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L188-L208)

#### OUT-09 · Draft recovery وحارس الحفظ

- **Appears in:** Home وItem وTag أثناء quota أو تعارض تعديل؛ تنبيهات الحفظ والنسخة القابلة للنسخ
- **Settings / data:** IndexedDB drafts وbinding للحساب؛ الحالات المحفوظة والمعلقة
- **Renderer / behavior:** outline يدير recovery وsave lanes؛ store transactions؛ tagpage/itempage يستعملان واجهات الاسترداد حسب الخانة
- **Relationship:** مشترك
- **Change check:** اختبر تغيير مصدر الحفظ مع فشل quota وتبديل حساب / نافذتين. لا تسترجع تلقائيًا فوق تعديل أحدث.
- **Pinned code:** [js/outline-editor.js:606-843](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L606-L843) · [js/outline-editor.js:844-1044](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L844-L1044) · [js/outline-editor.js:1143-1203](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1143-L1203) · [js/store.js:538-557](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/store.js#L538-L557) · [js/tagpage.js:274-308](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L274-L308)

#### OUT-10 · حقول Inline وشريط إضافة حقل

- **Appears in:** Outline line وItem > Fields؛ قيم tag لها schema منفصل
- **Settings / data:** /nodes/ → fl[] به type/name/value وخيارات التاريخ؛ Fields disclosure محلي ultima.fshade.<id>
- **Renderer / behavior:** Outline inlineEditor/saveInlineField؛ Item يستعمل editor مع سياق مختلف؛ Field type/format من fields.js
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر القيمة في العرضين، اسم الحقل، Checkbox/Date ونسخة من نص مرفوض. لا تخلط inline مع schema التاج.
- **Pinned code:** [js/outline-editor.js:1404-1418](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1404-L1418) · [js/outline-editor.js:3259-3559](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3259-L3559) · [js/itempage.js:121-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L121-L294) · [js/itempage.js:690-753](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L690-L753) · [js/fields.js:254-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L254-L294)

#### OUT-11 · الرابط URL داخل سطر أو حقل

- **Appears in:** Outline block؛ Item/Tag Field؛ Search indexes؛ Graph علاقة Reference مش نفس URL
- **Settings / data:** /nodes/ → url أو قيمة field؛ U.fields.link يحدد العرض حسب القيمة؛ الـURL الخارجي مختلف عن route داخلي
- **Renderer / behavior:** outline.special يعرض النوع؛ Item editor يحرر؛ Search يفهرس url وملحقاته؛ لا ينتج Graph relation إلا للمراجع الداخلية
- **Relationship:** اختلاف مقصود
- **Change check:** تحقق من link داخل التطبيق وخارجه، النص والعنوان المختلف، واختبارات اتجاه الكتابة.
- **Pinned code:** [js/fields.js:230-242](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L230-L242) · [js/outline-editor.js:2146-2178](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2146-L2178) · [js/itempage.js:192-237](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L192-L237) · [js/search.js:35-53](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L35-L53) · [js/graph.js:155-170](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L155-L170)

### التاجات والحقول

#### FLD-01 · Text وNumber fields

- **Appears in:** Tag Field Settings؛ Item/Outline editors؛ Search index؛ Task field summary؛ filter editor
- **Settings / data:** fields[].type مع name؛ القيم داخل /tagdata أو fl[]؛ OPS للنص والرقم في fields.js
- **Renderer / behavior:** Item editor / Outline inlineEditor؛ fields.match وfields.text. النص والرقم يشتركان في نوع input لكن التحويل والفلتر مختلفان.
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر الأرقام الصفرية والفارغة، النص العربي، وfilter comparison قبل تغيير fallback.
- **Pinned code:** [js/fields.js:254-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L254-L294) · [js/fields.js:327-365](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L327-L365) · [js/itempage.js:267-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L267-L294) · [js/outline-editor.js:3400-3559](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3400-L3559) · [js/tagpage.js:790-863](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L790-L863)

#### FLD-02 · Options field واختيار القيم

- **Appears in:** Tag field setup؛ Item Field option picker؛ Outline Tag editor؛ Tag filters/group؛ Search وTasks كنص
- **Settings / data:** fields[].options مع id/label/color؛ القيم تشير إلى ID؛ renderer للصفوف مش نفس قيمة العرض المختصر
- **Renderer / behavior:** Tag page يعدّل الخيارات؛ Item editor يمرر spec إلى U.modal.fieldPicker؛ U.fields.text/match للتفسير المختصر
- **Relationship:** مشترك
- **Change check:** اختبر تغيير label دون تغيير ID، حذف اختيار مستخدم، وgroup filter بعد تغيير اللون.
- **Pinned code:** [js/fields.js:254-293](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L254-L293) · [js/fields.js:327-365](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L327-L365) · [js/itempage.js:121-131](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L121-L131) · [js/modal.js:184-230](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/modal.js#L184-L230) · [js/tagpage.js:631-711](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L631-L711) · [js/tagpage.js:769-863](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L769-L863)

#### FLD-03 · خريطة الأنواع اللي مش Text/Number/Options

- **Appears in:** Tag schema وPickers؛ Item وOutline؛ القيم المشتقة في Search/Tasks
- **Settings / data:** U.fields.TYPES يعرّف Date وCheckbox وLink to node وURL وAttach file وOneDrive وDropbox؛ بعض inline forms تقدم subset
- **Renderer / behavior:** Item editor يجمع أنواعًا متعددة؛ التعديل حسب النوع في الصفوف المتخصصة TIME-01، TASK-04، OUT-07/11 وMED-01/05
- **Relationship:** مشترك
- **Change check:** راجع النوع في schema والتخزين والتحرير والفلتر، مش أيقونته فقط. اختلاف أنواع inline حسب السياق مش إثبات duplication.
- **Pinned code:** [js/fields.js:254-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L254-L294) · [js/itempage.js:17-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L17-L294) · [js/outline-editor.js:3259-3559](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3259-L3559) · [js/tagpage.js:631-673](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L631-L673)

#### TAG-01 · تعريف Tag: الاسم واللون وTask

- **Appears in:** Tags list؛ Tag detail settings؛ chips في Outline/Item/Search/Tasks؛ Graph؛ الاختيار والفلاتر
- **Settings / data:** /tags/:id.json → name/color/task/fields/views؛ /tagdata/:id.json → associations and values؛ tags.parseDef/parseData
- **Renderer / behavior:** Tag detail يعدل التعريف؛ U.tags يملك القراءة/الكتابة. نفس السجل يحصل له أكثر من renderer.
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر تغيير الاسم واللون والتعطيل أو حذف التاج في كل قارئ، لا تغير ID لمجرد إعادة التسمية.
- **Pinned code:** [js/tags.js:23-146](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js#L23-L146) · [js/tagpage.js:507-630](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L507-L630) · [js/tagslist.js:7-55](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagslist.js#L7-L55) · [js/graph.js:168-181](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L168-L181)

#### TAG-02 · Tag chip و# واسم التاج

- **Appears in:** Outline؛ Item؛ Search results؛ Tasks rows؛ graph label؛ Tags list/Tag header/filters هي تنسيقات أخرى
- **Settings / data:** U.tags تعريف اللون والاسم؛ CSS لكل سياق؛ Search وTasks لا يناديان renderer واحد للـchip
- **Renderer / behavior:** Search.tagChip يعزل الاسم في bdi؛ Tasks.tagChip يبني نصًا واحدًا؛ Outline له Chip بأحداث إضافية؛ الرسم البياني علامة مختلفة
- **Relationship:** عرض متفرق
- **Change check:** وحّد بناء الاسم واللون وbidi للـchip أولًا، مع إبقاء Graph marker وTag header variants إن احتاجوا. اختبر عربي + لاتيني.
- **Pinned code:** [js/search.js:287-292](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L287-L292) · [js/search.js:523-528](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L523-L528) · [js/tasks.js:205-210](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L205-L210) · [js/tasks.js:466-473](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L466-L473) · [js/outline-editor.js:1862-1902](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1862-L1902) · [js/itempage.js:546-569](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L546-L569) · [js/tagpage.js:962-977](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L962-L977) · [js/graph.js:175-180](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L175-L180)

#### TAG-03 · اختيار وإضافة/إزالة Tag

- **Appears in:** # trigger وoutline popup؛ اختيار عدة سطور؛ صفحة Item لعرض أو إزالة Tag؛ Tags list لإنشاء التعريف
- **Settings / data:** tags definitions وtagdata الحالية؛ U.tags يراجع association قبل التغيير؛ صفحة جديدة ممكن ترتبط عند إنشائها
- **Renderer / behavior:** outline.addTag/pickMenu؛ select.doTag؛ tags.tagOnLine/tagSelection/untag؛ UI مختلف لنطاق اختيار مختلف
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر إضافة موجود، removal مع قيم، bulk مقابل single، وتغير schema أثناء فتح picker.
- **Pinned code:** [js/tags.js:199-322](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js#L199-L322) · [js/outline-editor.js:2404-2494](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2404-L2494) · [js/select.js:231-278](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L231-L278) · [js/itempage.js:540-608](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L540-L608) · [js/tagslist.js:46-55](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagslist.js#L46-L55)

#### TAG-04 · محرر schema للحقل وأنواعه/الخيارات

- **Appears in:** Tag > Settings؛ Field type picker؛ Item يعرض محررات الحقل؛ Search/Tasks تعرض نصًا مختصرًا
- **Settings / data:** /tags/:id.json fields[] وoptions[]؛ types/default/filter ops في U.fields؛ values منفصلة
- **Renderer / behavior:** tagpage.fieldRow وeditField/editOption؛ modal.fieldPicker؛ itempage.editor؛ fields.text/match
- **Relationship:** مشترك
- **Change check:** حافظ على فاصل definition/value؛ تغيير اسم/نوع/اختيار يستدعي مراجعة أشكال التحرير، نتائج البحث والفلاتر والقيم القديمة.
- **Pinned code:** [js/tagpage.js:507-542](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L507-L542) · [js/tagpage.js:569-711](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L569-L711) · [js/modal.js:184-229](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/modal.js#L184-L229) · [js/itempage.js:121-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L121-L294) · [js/fields.js:254-293](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L254-L293) · [js/fields.js:327-365](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L327-L365)

#### TAG-05 · Views: List / Calendar / Cards / Tiles

- **Appears in:** Tag detail؛ tabs لإضافة وترتيب view؛ Render مستقل حسب النوع
- **Settings / data:** /tags/:id.json views[] → type/name/range/groupBy/filters؛ نفس مجموعة items والـschema
- **Renderer / behavior:** tagpage.renderList/renderCalendar/renderCards؛ addView/bindViewOrder؛ render يختار نوع العرض
- **Relationship:** اختلاف مقصود
- **Change check:** لا تعمل view واحد بدل الأربع. وحّد مطابقة، أسماء ومحتوى الحقل، وافحص التنسيق المستقل لكل view عند التعديل.
- **Pinned code:** [js/tagpage.js:220-273](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L220-L273) · [js/tagpage.js:350-445](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L350-L445) · [js/tagpage.js:446-488](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L446-L488) · [js/tagpage.js:864-945](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L864-L945) · [js/tagpage.js:946-1105](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L946-L1105)

#### TAG-06 · Tag view filters / Group by / option grouping

- **Appears in:** Tag detail sidebar؛ list groups وcalendar range؛ مجموعات ونتائج تتغير حسب view
- **Settings / data:** views[].filters / groupBy / range؛ تعريف النوع وخياراته؛ U.fields.match
- **Renderer / behavior:** tagpage.renderFilter/filterEditor/groupRow؛ groupName/groupColor؛ التصفية لها أنواع خاصة بـTag view
- **Relationship:** بيانات مشتركة
- **Change check:** إذا عدلت semantics للمطابقة راجع fields.match؛ لا تستبدل ترتيب أو هدف فلاتر Search/Tasks تلقائيًا.
- **Pinned code:** [js/fields.js:327-348](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L327-L348) · [js/tagpage.js:109-142](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L109-L142) · [js/tagpage.js:220-273](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L220-L273) · [js/tagpage.js:712-863](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L712-L863) · [js/tagpage.js:990-1073](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L990-L1073)

#### TAG-07 · Tag Items list/create، تعديل العنصر من عرض التاج

- **Appears in:** Tag list وCalendar وCards/Tiles؛ فتح Item؛ inline mini editors وAdd item
- **Settings / data:** النود وقيم الـtag، فلتر view ومجموعة الخيار؛ ترتيب العرض ليس ترتيب Home
- **Renderer / behavior:** tagpage.itemRow/renderList/renderCalendar/renderCards وخط createItem؛ محرر الحقل U.page.editor عند استعماله
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر start in group، قيم افتراضية، تعارض اسم/تاريخ، وفتح Item نفسه بعد الإضافة.
- **Pinned code:** [js/tagpage.js:143-308](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L143-L308) · [js/tagpage.js:309-344](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L309-L344) · [js/tagpage.js:350-488](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L350-L488) · [js/tags.js:466-543](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js#L466-L543) · [js/itempage.js:121-294](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L121-L294)

#### TAG-08 · Color picker وPanel width

- **Appears in:** Tag detail settings؛ لون Tag ولون Options؛ عرض اللوحة على desktop
- **Settings / data:** palette في tagpage؛ لون Tag وoption في schema؛ ultima.panelw محلي
- **Renderer / behavior:** colorModal/colorBtn؛ panel resize يقرأ/يكتب localStorage؛ الرسومات التي تعرض اللون لها مواضعها الخاصة
- **Relationship:** مشترك
- **Change check:** لون التعريف غير لون Theme. اختبر تغيير لون خيار وصغر العرض وإعادة تحميل panel.
- **Pinned code:** [js/tagpage.js:32-92](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L32-L92) · [js/tagpage.js:569-631](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L569-L631) · [js/tagpage.js:671-711](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L671-L711) · [js/tagpage.js:1073-1095](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L1073-L1095)

#### TAG-09 · حذف Tag والتعامل مع العناصر التابعة

- **Appears in:** Tag settings وحالة إعادة المحاولة في Tags list؛ تحذيرات عناصر وقيم متأثرة
- **Settings / data:** /tags و/tagdata؛ مراجعة حذف وتحديث association في U.tags
- **Renderer / behavior:** confirmRemoval/reviewRemoval/removeReviewed؛ Tags list يحصي القيم/المراجع ويعرض retry
- **Relationship:** مشترك
- **Change check:** لا تتعامل مع حذف tag كحذف node. اختبر حفظ القيم المتبقية وإعادة المحاولة بعد انقطاع.
- **Pinned code:** [js/tags.js:358-434](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js#L358-L434) · [js/tagpage.js:569-630](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L569-L630) · [js/tagslist.js:7-46](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagslist.js#L7-L46)

### البحث والمهام

#### FILT-01 · Filter chips وصف خياراتها

- **Appears in:** Search وTasks؛ Graph relations وTasks menu؛ Tag view له محرر filters مختلف
- **Settings / data:** label/icon/active/popup من كل سطح؛ Graph/Tasks/Search لا تشترك في قيم كل الفلاتر
- **Renderer / behavior:** U.fields.filterChip وfilterPickRow مشتركين؛ aria/marker/render متاح من helper
- **Relationship:** مشترك
- **Change check:** تعديل شكل الزر أو الصف يراجع الثلاثة؛ تغيير معنى فلتر لا يُفرض على المستهلكين الآخرين.
- **Pinned code:** [js/fields.js:175-214](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L175-L214) · [js/search.js:369-444](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L369-L444) · [js/tasks.js:319-397](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L319-L397) · [js/graph.js:217-259](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L217-L259) · [js/tagpage.js:723-863](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L723-L863)

#### FILT-02 · فلاتر Search وScope ونوع العنصر

- **Appears in:** Search filter bar؛ Search in؛ Tasks / done؛ Tag؛ نتائج grouped
- **Settings / data:** بيانات الفهرس؛ homeTabs كأسامي؛ scopes إضافية في searchCore؛ حالة مؤقتة للـfilters
- **Renderer / behavior:** scopeOptions، run وgroupResults؛ يطبق النوع والبحث والتصنيف الخاص به؛ filterChip مشترك
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر scope بعد rename/delete، نتائج source tasks، Tags متعدد/عربي، وزمن الفهرسة.
- **Pinned code:** [js/search.js:166-244](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L166-L244) · [js/search.js:369-444](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L369-L444) · [js/search.js:445-557](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L445-L557)

#### FILT-03 · فلاتر Tasks المحفوظة

- **Appears in:** Tasks toolbar؛ Tab / Status / dates / tags بحسب المجموعات؛ قسم النتائج
- **Settings / data:** ultima.tasks.filter.v2 مع fallback نسخة قديمة؛ الأقسام من Tasks dataset
- **Renderer / behavior:** matchesFilter وsaveFilter؛ menu state محلي؛ حذف أو تغير قيمة يراجع حسب خيارات render
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر reset وsaved filter بعد reload وبعد حذف Tag/Tab. لا تربطه تلقائيًا بفلاتر Search أو Graph.
- **Pinned code:** [js/tasks.js:132-157](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L132-L157) · [js/tasks.js:196-204](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L196-L204) · [js/tasks.js:319-428](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L319-L428)

#### SRCH-01 · Search result، highlights، فتح النتيجة

- **Appears in:** Search rows/groups؛ عناصر node وtag؛ روابط مع نصوص، تواريخ وملفات مفهرسة
- **Settings / data:** فهرس محلي من tree/tags/tagdata ومدخلات fields وmedia؛ U.fields.normText
- **Renderer / behavior:** words / run / mark / openItem؛ التصنيف الخاص بالسطر يختار صفحة أو سياق outline؛ pagination في render
- **Relationship:** مشترك
- **Change check:** اختبر بحث عربي جزئي، تعثر الفهرسة الثانوية، المرفقات، وقابلية فتح السطر بعد حذف الأب.
- **Pinned code:** [js/search.js:9-115](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L9-L115) · [js/search.js:116-165](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L116-L165) · [js/search.js:181-199](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L181-L199) · [js/search.js:248-286](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L248-L286) · [js/search.js:445-557](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L445-L557) · [js/fields.js:297-326](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L297-L326)

#### SRCH-02 · Recent searches ومسح الاستعلام

- **Appears in:** Search screen، الاقتراحات قبل إدخال query
- **Settings / data:** ultima.searchRecent، محلي لهذا المتصفح؛ آخر الاستعلامات
- **Renderer / behavior:** recents / remember / removeRecent؛ UI يقرأ ويحدّث الاقتراحات
- **Relationship:** اختلاف مقصود
- **Change check:** لا تحول history المحلي إلى إعداد متزامن من غير قرار صريح؛ اختبر حذف الاستعلام وملء الإدخال.
- **Pinned code:** [js/search.js:294-318](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L294-L318) · [js/search.js:445-507](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L445-L507)

#### TASK-01 · تعريف Task وحالة Done

- **Appears in:** Tasks list؛ Search > Tasks / Status؛ Graph task mode؛ outline/item checkbox وAlerts تستخدم قواعد تخص عرضها
- **Settings / data:** cb, parent/tab, Task tag, وDate tag reminder/repeat؛ U.fields.isDone لبعض المستهلكين
- **Renderer / behavior:** Tasks.buildFrom وSearch.build فيهما نسختان من التصنيف؛ Graph يستدعي Tasks بالفعل. الـcheckbox المرئي ليس تعريف كل Task
- **Relationship:** قاعدة متكررة
- **Change check:** عينة ثابتة لكل حالة ومصفوفة شاشات. راجع قبل تغيير معنى Task أو Done. لم يثبت هذا الفحص اختلافًا للحالات العادية بسبب التكرار وحده.
- **Pinned code:** [js/tasks.js:15-31](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L15-L31) · [js/tasks.js:48-83](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L48-L83) · [js/search.js:64-79](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L64-L79) · [js/search.js:199-243](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L199-L243) · [js/graph.js:109-123](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L109-L123) · [js/fields.js:388-392](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L388-L392) · [js/outline-editor.js:1394-1403](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1394-L1403)

#### TASK-02 · Task row، due dates، حقول إضافية

- **Appears in:** Tasks rows وsections؛ Search تعرض result مختلف؛ Alert يستخرج reminders لا ترتيب Tasks
- **Settings / data:** Task index من U.tree/tags/tagdata/home؛ dueOf يختار تاريخًا؛ fields.text لقيم الحقول
- **Renderer / behavior:** render في Tasks؛ taskDate/dateShade؛ group/rank؛ tags وtab/path في heading والخطوط الأخرى
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر المهمة المؤرخة والمكررة وغير المؤرخة، Done، مع/بدون Tag، والفرق بين due ووقت الإشعار.
- **Pinned code:** [js/tasks.js:15-89](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L15-L89) · [js/tasks.js:167-218](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L167-L218) · [js/tasks.js:433-485](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L433-L485) · [js/alerts.js:90-138](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L90-L138)

#### TASK-03 · Tasks capture والمدخل المدمج

- **Appears in:** Tasks Hub، جذر built-in Tasks؛ قد يظهر في Search/Alerts/Graph كعنصر في الشجرة
- **Settings / data:** عقدة root ذات tab:'tasks'؛ المكان ليس سجل Tab عاديًا. مدخل المهمة داخل Tasks يخضع لسياسة capture الخاصة
- **Renderer / behavior:** Tasks render يربط الإضافة؛ outline عند fit في Home يستبعد Tasks root؛ tags والتحرير يمسان المصدر
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر capture غير مؤرخ ثم إضافة Tag وMove لأحد التابات. Graph يجب ألا ينسبه لتاب غير مرتبط.
- **Pinned code:** [js/tasks.js:61-79](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L61-L79) · [js/tasks.js:223-305](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L223-L305) · [js/outline-editor.js:1354-1377](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1354-L1377) · [js/search.js:33-55](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L33-L55) · [js/graph.js:135-186](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L135-L186)

#### TASK-04 · Checkbox: شكل السطر، Task status، Checkbox field

- **Appears in:** Outline؛ Item header أو field؛ Tasks وSearch حالة مشتقة؛ Tag List يعرض بعض قيم الحقول
- **Settings / data:** node.cb وحالة Task tag؛ قيمة checkbox field؛ U.fields.isDone للتقييم المعني
- **Renderer / behavior:** P.hasCheckbox/P.saveCheckbox؛ Item يستدعي U.tags.setItemDone؛ itempage.editor يعالج Field checkbox؛ Search يعيد بناء Done
- **Relationship:** قاعدة متكررة
- **Change check:** فرّق بين وجود مربع، إكمال task، وقيمة حقل. اختبر الحقول المتعددة وتزامن تحديث السطر في الشاشات.
- **Pinned code:** [js/outline-editor.js:1394-1403](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1394-L1403) · [js/outline-editor.js:1643-1744](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1643-L1744) · [js/outline-editor.js:2991-3027](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2991-L3027) · [js/itempage.js:121-143](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L121-L143) · [js/itempage.js:380-434](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L380-L434) · [js/tags.js:323-341](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js#L323-L341) · [js/fields.js:388-392](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L388-L392) · [js/search.js:64-79](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L64-L79)

#### TASK-05 · ترتيب Tasks وأقسامها وGrouping

- **Appears in:** Tasks hub؛ section groups؛ اختيار عدة سطور Up/Down
- **Settings / data:** tk الخاص بـTasks؛ حالة ready من due/today وdone، وعلاقة parent الحقيقية؛ بيانات الفلتر الحالية
- **Renderer / behavior:** hubCmp / groupsOf / rankStep / sectionState؛ تغير الحفظ عن ترتيب outline؛ U.data/Store يكتب الرتبة
- **Relationship:** اختلاف مقصود
- **Change check:** لا توحّد tk مع order. اختبر مجموعة مفلترة وأب مخفي وترتيب متزامن.
- **Pinned code:** [js/tasks.js:83-186](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L83-L186) · [js/tasks.js:486-569](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L486-L569) · [js/sync.js:660-684](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L660-L684) · [js/store.js:291-318](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/store.js#L291-L318)

### الرسم والتنبيهات

#### GPH-01 · Graph nodes والـedges (Parent / Tag / Link)

- **Appears in:** Graph الكامل؛ context jump من Item؛ Home فيه شبكة مصغرة غير الرسم الكامل
- **Settings / data:** tree, active tag definitions, noderef + Home tab names؛ prefs للفلاتر؛ مسار العنصر المنشأ منه الزيارة
- **Renderer / behavior:** graph.build يكوّن nodes/edges؛ own topKey؛ الرسم في mount؛ U.outline.isRealPage مشترك
- **Relationship:** بيانات مشتركة
- **Change check:** بارز: topKey يراجع TAB-07. اختبر tag/node visibility ومرجع مفقود وأصل السياق، ولا تساوِ Home glyph بالـGraph.
- **Pinned code:** [js/graph.js:102-212](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L102-L212) · [js/graph.js:214-346](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L214-L346) · [js/graph.js:347-444](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L347-L444) · [js/registry.js:267-293](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L267-L293) · [js/home-network-dock.js:31-54](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js#L31-L54)

#### GPH-02 · Graph filters: Tasks and relations

- **Appears in:** أزرار Graph؛ Tasks: All / None / Open؛ relations والـcontext pin
- **Settings / data:** ultima.graph.tasks / ultima.graph.relations؛ U.tasksHub.buildFrom؛ مفاتيح Graph منفصلة
- **Renderer / behavior:** filterChip + filterPickRow مشتركان؛ mode يحدد التخفي، ومسار السياق يحتفظ بالعنصر لو كان مفلترًا
- **Relationship:** مشترك
- **Change check:** تغيير classifier راجع TASK-01؛ اختبر hidden parent وفتح contextual Graph وRecenter.
- **Pinned code:** [js/graph.js:24-30](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L24-L30) · [js/graph.js:94-125](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L94-L125) · [js/graph.js:217-259](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L217-L259) · [js/graph.js:273-345](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L273-L345)

#### GPH-03 · Graph controls والاختيار وRecenter

- **Appears in:** Canvas؛ context controls وnode menu؛ keyboard navigation وstatus
- **Settings / data:** camera / active / isolation state في mount؛ tags/relations dataset؛ reduced-motion preference
- **Renderer / behavior:** graph.mount يملك السحب/الاختيار والـkeyboard/عزل؛ registry lazy-load؛ focus يختلف عن Home SVG
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر mouse/touch والكيبورد وreduced motion وفتح/إغلاق node menu قبل تعديل event handlers.
- **Pinned code:** [js/graph.js:31-92](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L31-L92) · [js/graph.js:271-346](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L271-L346) · [js/graph.js:347-540](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L347-L540) · [js/graph.js:621-890](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js#L621-L890) · [js/registry.js:244-293](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L244-L293)

#### TIME-01 · Date picker / Time / Reminder / Repeat

- **Appears in:** محررات التاريخ في Outline وItem؛ tag dates؛ datepick panel؛ Graph لفلاتر Tasks يقرأ أثر بعض القيم
- **Settings / data:** inline date: value/reminder/repeat؛ Tag field: value و~r و~p؛ الساعة في قيمة التاريخ
- **Renderer / behavior:** U.datepick.open يملك calendar/time/rem/repeat؛ clock.js للساعة desktop؛ الموبايل native time؛ U.fields يقدم مفاتيح/تنسيقًا
- **Relationship:** مشترك
- **Change check:** اختبر تاريخ بلا وقت، reminder، repeat، فرق inline/tag والموبايل. لا تخلط edit controls مع إطلاق الإشعار.
- **Pinned code:** [js/datepick.js:38-169](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/datepick.js#L38-L169) · [js/clock.js:1-197](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/clock.js#L1-L197) · [js/fields.js:366-385](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L366-L385) · [js/fields.js:393-439](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L393-L439) · [js/itempage.js:144-191](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L144-L191) · [js/outline-editor.js:3400-3559](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L3400-L3559)

#### TIME-02 · معنى التاريخ / Due tone / تكرار

- **Appears in:** Tasks due shade؛ Item / Outline date badge؛ Tag calendar/list؛ Alerts due، notifs
- **Settings / data:** قيمة التاريخ، اليوم المحلي، repeat، reminder وdone؛ functions في fields.js
- **Renderer / behavior:** U.fields.nextDay/dateState/outlineDateState؛ tasks.dueOf وalerts.timedDate يختاران تاريخًا حسب الغرض؛ الألوان محلية
- **Relationship:** بيانات مشتركة
- **Change check:** لا توحد موعد المهمة مع شرط الإشعار؛ اختبر غدًا/أمس/اليوم وتكرار الشهر وعند Done.
- **Pinned code:** [js/fields.js:393-439](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L393-L439) · [js/tasks.js:15-31](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L15-L31) · [js/tasks.js:167-195](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js#L167-L195) · [js/itempage.js:144-191](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L144-L191) · [js/tagpage.js:109-116](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js#L109-L116) · [js/alerts.js:90-141](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L90-L141)

#### TIME-03 · جرس Alerts، badge، Panel، dismiss

- **Appears in:** زر الجرس وعداد؛ مجموعات alerts؛ browser notification permission/status
- **Settings / data:** بيانات reminders من node/tag؛ ultima.dismissed وultima.notified محليًا؛ إذن المتصفح؛ اسم المكان من resolver خاص
- **Renderer / behavior:** alerts.collect/draw/group/fill/schedule/open؛ SW/system notification عند الحاجة؛ فتح العنصر من alert
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر dismiss وإعادة التحميل والرفض/القبول؛ لا تساوِ رقم badge بعدد Tasks؛ راجع TAB-07 لو تغير المكان.
- **Pinned code:** [index.html:22-25](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html#L22-L25) · [js/alerts.js:12-20](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L12-L20) · [js/alerts.js:47-79](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L47-L79) · [js/alerts.js:98-239](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L98-L239) · [js/alerts.js:240-395](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js#L240-L395)

### الملفات والصوت

#### MED-01 · Attachment picker وحجم/صيغة الملف

- **Appears in:** Outline attach block؛ Item local File field؛ preview داخل السطر أو العارض الخارجي
- **Settings / data:** /media/:id.json مع metadata/bytes، node.img أو field references؛ حدود التحضير في outline
- **Renderer / behavior:** outline readPicked/loadMedia/mediaLink؛ Item fileEditor يستعمل أجزاء منه؛ CSS خاص بالسطر أو الحقل
- **Relationship:** مشترك
- **Change check:** اختبر اسم عربي، صورة صغيرة وكبيرة، الملف غير المدعوم أو كبير، واعتماد Search على metadata.
- **Pinned code:** [js/outline-editor.js:325-359](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L325-L359) · [js/outline-editor.js:448-562](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L448-L562) · [js/outline-editor.js:2015-2145](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2015-L2145) · [js/outline-editor.js:2715-2740](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2715-L2740) · [js/itempage.js:17-74](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L17-L74) · [js/search.js:38-53](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L38-L53) · [js/search.js:91-115](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L91-L115)

#### MED-02 · نص المرفق وإعادة تسمية/استبدال/إزالة

- **Appears in:** Outline attachment؛ Item file field؛ Search title؛ backup exports
- **Settings / data:** اسم والمرفق بين node/حقل و/media؛ تسمية حسب نوع الاستخدام
- **Renderer / behavior:** outline.attachmentName/renameAttachment/editAttachment؛ itempage.fileEditor callbacks؛ Search يقرأ attachmentName ويحمل metadata الناقصة
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر التسمية المختلطة، تجنب كسر فتح الملف من مصدره أو نقل اسم cloud على local. تحقق من نتائج البحث بعد التعديل.
- **Pinned code:** [js/outline-editor.js:2015-2145](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2015-L2145) · [js/itempage.js:17-74](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L17-L74) · [js/itempage.js:610-689](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L610-L689) · [js/search.js:35-53](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L35-L53) · [js/search.js:91-115](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L91-L115) · [js/backup.js:143-211](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L143-L211)

#### MED-03 · Recorder stop / limit / elapsed

- **Appears in:** Outline slash recording block والـcomposer؛ Item body؛ مؤشرات انتظار الحفظ
- **Settings / data:** حالة MediaRecorder والجهاز؛ node.a metadata؛ audio queue محلي
- **Renderer / behavior:** U.record.start/stop/tick يتولى التسجيل؛ Outline P.doRec وrecRow واجهة؛ Item يستعمل أداء التسجيل/التشغيل المشترك من outline
- **Relationship:** مشترك
- **Change check:** اختبر الوصول للحد/الخلفية وتبديل الحساب والحفظ offline. افصل recorder عن عارض التشغيل.
- **Pinned code:** [js/record.js:12-64](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/record.js#L12-L64) · [js/record.js:76-162](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/record.js#L76-L162) · [js/outline-editor.js:1929-2013](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1929-L2013) · [js/outline-editor.js:2509-2569](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2509-L2569) · [js/itempage.js:436-470](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L436-L470)

#### MED-04 · Playback / seek / duration وحالة audio sync

- **Appears in:** Outline وItem؛ مؤشرات queue والنسخة المحلية؛ Backup export/include recordings
- **Settings / data:** node.a، /records/:id.webm والـqueue؛ U.audio يفحص وجود النسخ
- **Renderer / behavior:** U.record play/seek/position؛ recRow يرسم الشريط؛ U.audio.note وحفظ ونقل نسخ التسجيل؛ Backup خيار منفصل
- **Relationship:** مشترك
- **Change check:** اختبر فتح نفس التسجيل في Outline وItem، seeking، وأوفلاين قبل/بعد sync؛ لا تعتمد على زر Play لإثبات وجود نسخة محفوظة.
- **Pinned code:** [js/record.js:164-222](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/record.js#L164-L222) · [js/outline-editor.js:1929-2013](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L1929-L2013) · [js/itempage.js:436-470](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L436-L470) · [js/audio.js:66-148](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/audio.js#L66-L148) · [js/audio.js:208-289](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/audio.js#L208-L289) · [js/backup.js:759-800](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L759-L800)

#### MED-05 · Cloud file picker، رفع، اختيار Provider

- **Appears in:** Outline cloud block؛ Item field Dropbox/OneDrive؛ popup provider picker
- **Settings / data:** U.session.active وcloud file metadata؛ provider capabilities والمجلد/الملفات الحالية
- **Renderer / behavior:** U.cloudUI.choose وregistry.loadCloudPicker؛ cloud-picker يدير الأسماء والحالة؛ cloudfiles upload حسب المصدر
- **Relationship:** مشترك
- **Change check:** اختبر Browse/Upload/Cancel، تعارض الاسم، التقدم وتغيير الحساب. لا تستبدل private data بالملفات التجريبية إلا في الاختبار.
- **Pinned code:** [js/cloud-ui.js:381-404](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L381-L404) · [js/cloud-picker.js:1-136](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-picker.js#L1-L136) · [js/cloudfiles.js:148-239](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloudfiles.js#L148-L239) · [js/registry.js:339-366](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js#L339-L366) · [js/itempage.js:75-118](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L75-L118) · [js/outline-editor.js:2741-2751](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2741-L2751)

#### MED-06 · Cloud file name وglyph وعرض الرابط

- **Appears in:** Outline cloud line؛ Item cloud field؛ قائمة تنزيلات الجهاز في Delete؛ نتائج Search؛ provider icon في account
- **Settings / data:** metadata: provider/id/name؛ root لكل provider؛ U.fields.cloudGlyph يملك الرسم
- **Renderer / behavior:** cloudUI.line/fileName/icon/openFile؛ Item cloudEditor؛ search يفهرس الاسم ولا يرسم provider UI نفسه
- **Relationship:** بيانات مشتركة
- **Change check:** اختبر rename لنفس الرابط من موضعين، أسماء RTL وفتح الملف المحلي/السحابي؛ لا تغير الأيقونة الخاصة بالتاب.
- **Pinned code:** [js/cloud-ui.js:6-34](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L6-L34) · [js/cloud-ui.js:304-380](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L304-L380) · [js/cloud-ui.js:546-649](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L546-L649) · [js/cloud-ui.js:997-1091](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L997-L1091) · [js/itempage.js:75-118](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L75-L118) · [js/search.js:35-44](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js#L35-L44) · [js/fields.js:130-149](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js#L130-L149)

#### MED-07 · Offline download والتحقق والـDevice copies

- **Appears in:** Cloud line؛ Settings > Delete > Device downloads؛ فتح viewer من cache
- **Settings / data:** حالة provider ونسخة محفوظة مرتبطة بالحساب ومعلومات الملف؛ Cache Storage
- **Renderer / behavior:** cloudUI cacheFile/delLocal/downloads/openDownload؛ U.bin.build يعرض قائمة النسخ؛ تغيير الاسم قد يتطلب تحديث بيانات النسخة
- **Relationship:** مشترك
- **Change check:** اختبر نسخة محلية قبل وبعد logout/rename؛ فرق حذف cache عن حذف cloud وعن حذف السطر.
- **Pinned code:** [js/cloud-ui.js:66-112](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L66-L112) · [js/cloud-ui.js:113-303](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L113-L303) · [js/cloud-ui.js:304-380](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L304-L380) · [js/cloud-ui.js:467-529](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L467-L529) · [js/cloud-ui.js:801-958](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L801-L958) · [js/bin.js:630-702](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L630-L702)

#### MED-08 · Viewer: PDF / Text / Image / Media / download fallback

- **Appears in:** عارض منفصل viewer.html؛ الملفات التي تفتح من cloudUI؛ معاينات داخل Outline مختلفة
- **Settings / data:** اسم ونوع/stream من cloudUI؛ css/viewer.css منفصل؛ PDF assets خارج المجموعة العادية
- **Renderer / behavior:** viewer.js ينظم النوع والـfallback؛ pdf-offline loader؛ cloudUI.showViewer يجهز handoff؛ outline renderer للعرض داخل السطر
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر ملف طويل/ضخم وPDF offline وتعذر معاينة نوع؛ لا تتوقع نتيجة واحدة في inline وخارج الصفحة.
- **Pinned code:** [viewer.html:10-17](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/viewer.html#L10-L17) · [css/viewer.css:1-16](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/viewer.css#L1-L16) · [js/viewer.js:1-90](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/viewer.js#L1-L90) · [js/viewer.js:95-221](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/viewer.js#L95-L221) · [js/cloud-ui.js:1092-1124](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L1092-L1124) · [js/pdf-offline.js:17-80](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pdf-offline.js#L17-L80)

### البيانات والمزامنة

#### DATA-01 · Sync on/off، الفترة، Sync now، Check copy

- **Appears in:** Settings > Sync؛ مؤشر الحساب وحالة الإرسال
- **Settings / data:** ultima.sync / ultima.sync.s محليًا؛ U.sync.status وproviders؛ الحد الأدنى للفترة في app
- **Renderer / behavior:** app.settings يعرض الخيارات ويعيد schedule؛ runSync → U.sync؛ Check copy يستعمل verify للمتصلين
- **Relationship:** بيانات مشتركة
- **Change check:** لو عدلت الإعداد راجع القراءة والكتابة والـscheduler، لا تغيّر sync status بدون المصدر.
- **Pinned code:** [js/app.js:20-35](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L20-L35) · [js/app.js:391-496](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L391-L496) · [js/app.js:755-810](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L755-L810) · [js/sync.js:1730-1812](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L1730-L1812)

#### DATA-02 · Sync conflict ومراجعة paused store

- **Appears in:** Settings > Sync وflows التابعة للحساب؛ Review عند الحاجة
- **Settings / data:** U.sync.status.conflicts/guards؛ سجل provider ونسخ records؛ U.guard
- **Renderer / behavior:** app يعرض الحالة ويدعو لقرار؛ sync يبني review وتطبيقه؛ guard يحتوي قرارات علاقة الحالة بالمصدر
- **Relationship:** مشترك
- **Change check:** اختبر التعارض أو متجر موقوف ثم إغلاق حوار/العودة؛ لا تحوّل زر review إلى تعديل صامت.
- **Pinned code:** [js/app.js:318-324](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L318-L324) · [js/app.js:430-457](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L430-L457) · [js/guard.js:20-83](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/guard.js#L20-L83) · [js/sync.js:1191-1255](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L1191-L1255) · [js/sync.js:1462-1560](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L1462-L1560) · [js/sync.js:1715-1812](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L1715-L1812)

#### DATA-03 · سجل Tree/Tag/Home والتخزين

- **Appears in:** أي سطح يقرأ/يكتب item أو tab أو metadata؛ exports وrecovery
- **Settings / data:** /nodes، /tags، /tagdata، /home-tabs.json؛ IndexedDB عبر store؛ format يحكم version والحقول
- **Renderer / behavior:** U.tree/U.tags/U.home → U.data → U.store؛ Dropbox/OneDrive تحت طبقة sync؛ عرض الواجهة لا يكتب بمفرده
- **Relationship:** مشترك
- **Change check:** حافظ على schema وIDs ومعاني empty/deleted؛ راجع round-trip وoffline والتعديل المتزامن. فهرس المصدر يبين القُرّاء.
- **Pinned code:** [js/tree.js:25-81](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tree.js#L25-L81) · [js/tree.js:197-234](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tree.js#L197-L234) · [js/tags.js:23-146](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js#L23-L146) · [js/home-tabs-view.js:5-69](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js#L5-L69) · [js/format.js:1-77](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/format.js#L1-L77) · [js/store.js:36-100](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/store.js#L36-L100) · [js/sync.js:857-868](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L857-L868)

#### DATA-04 · حذف السطر/العنصر وUndo / استعادة

- **Appears in:** Outline keyboard وselection؛ Item، Tasks selection؛ toast؛ Settings > Delete
- **Settings / data:** soft delete وتوقيت/مجموعة العقد؛ U.bin restore؛ الحذف الدائم منفصل
- **Renderer / behavior:** select.doDelete وP.removeLine وU.tree؛ U.bin.undoToast وrestore؛ عنوان/عدد يعتمد على المراجعة
- **Relationship:** مشترك
- **Change check:** اختبر عنصر بأبناء، bulk، زر Undo والتأكد من ظهور العناصر بعد restore. لا تخلط cloud deletion.
- **Pinned code:** [js/select.js:65-131](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L65-L131) · [js/outline-editor.js:2876-2922](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js#L2876-L2922) · [js/bin.js:152-217](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L152-L217) · [js/bin.js:360-400](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L360-L400) · [js/itempage.js:470-539](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js#L470-L539) · [js/tree.js:196-208](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tree.js#L196-L208)

#### DATA-05 · Delete tab: Trash / recovery / conflicts

- **Appears in:** Settings > Delete؛ قوائم وإجراءات حذف دائم فردي/جماعي وإعادة المحاولة
- **Settings / data:** U.bin يقرأ deleted records وpending jobs / meta؛ ارتباطات audio/cloud كما تنطبق
- **Renderer / behavior:** U.bin.build؛ purge/restore متفاوتان. الحذف الدائم له review مختلف عن Remove/Undo
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر غير متصل، provider unavailable، pending jobs والحذف المؤكد. لا تعدّل التخزين من renderer.
- **Pinned code:** [js/app.js:527-531](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L527-L531) · [js/bin.js:248-359](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L248-L359) · [js/bin.js:385-512](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L385-L512) · [js/bin.js:549-843](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L549-L843)

#### DATA-06 · حذف Cloud / Device / Link only

- **Appears in:** Cloud line menus؛ selection؛ رسائل استئناف العملية وحالة نسخ الجهاز
- **Settings / data:** provider/account + cloud link + سجل device cache؛ jobs في U.store meta
- **Renderer / behavior:** cloudUI.deleteScope وbulkCloudDelete/bulkDeviceDelete؛ outline/selection يدعوان للمراجعة
- **Relationship:** مشترك
- **Change check:** اختبر الإجراءات منفصلة، والتراجع عند انقطاع العمل. لا تعتبر حذف الرابط إذنًا لحذف الملف من السحابة.
- **Pinned code:** [js/cloud-ui.js:650-800](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L650-L800) · [js/cloud-ui.js:801-996](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L801-L996) · [js/cloud-ui.js:997-1091](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L997-L1091) · [js/select.js:98-199](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js#L98-L199)

#### DATA-07 · Export ZIP / Markdown والـRaw snapshot

- **Appears in:** Settings > Backup؛ خيارات تسجيلات وملفات؛ signed-out read-only حسب الحالة
- **Settings / data:** جرد U.data.snapshot؛ أنواع الملفات وformat داخل backup؛ تجميع ZIP مستقل؛ قواعد العرض في markdown export
- **Renderer / behavior:** backup.exportNow وbuild؛ zip.js؛ بعض تنسيق البيانات يصاغ للتصدير وليس عرضًا حيًا
- **Relationship:** اختلاف مقصود
- **Change check:** اختبر round-trip وملفات مسجلة/غير قابلة للوصول. صيغة Markdown ليست واجهة Item نفسها.
- **Pinned code:** [js/backup.js:102-210](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L102-L210) · [js/backup.js:272-507](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L272-L507) · [js/backup.js:520-550](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L520-L550) · [js/backup.js:740-801](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L740-L801) · [js/backup.js:898-918](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L898-L918) · [js/zip.js:1-170](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/zip.js#L1-L170)

#### DATA-08 · Import review / Merge / Replace

- **Appears in:** Settings > Backup ومراجعة قبل التنفيذ؛ recovery paths
- **Settings / data:** أرشيف مختار، schema/format وsnapshot على الجهاز، خيارات الاستبدال أو الدمج
- **Renderer / behavior:** backup.parseImport/planImport/reviewImport؛ applyImport → data/store؛ العرض يوضح التخلي عن خيارات معينة
- **Relationship:** مشترك
- **Change check:** اختبر مخطط غير مدعوم، تعديل أثناء المراجعة، وفرق Merge/Replace وتريث قبل كتابة نسخة.
- **Pinned code:** [js/backup.js:551-739](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L551-L739) · [js/backup.js:810-897](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L810-L897) · [js/backup.js:1023-1068](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L1023-L1068) · [js/sync.js:421-518](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js#L421-L518) · [js/store.js:483-511](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/store.js#L483-L511)

#### DATA-09 · Automatic backups / Saved snapshots

- **Appears in:** Settings > Backup؛ جدول تلقائي، trigger بدء التشغيل، استعادة نسخة محفوظة
- **Settings / data:** /backups/؛ ultima.autobackup وultima.autobackup.last محليان؛ سياسة rotate/keep في backup
- **Renderer / behavior:** settingsBuild & snapshotNow / maybeAutoSnapshot؛ app init يقرر تحميل module عند الحاجة
- **Relationship:** بيانات مشتركة
- **Change check:** لو تغير وضع/فترة الجدول راجع app init وbackup. نسخ البيانات هنا ليست الـGitHub rollback للكود.
- **Pinned code:** [js/backup.js:919-1022](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L919-L1022) · [js/backup.js:1069-1119](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js#L1069-L1119) · [js/app.js:921-933](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L921-L933)

#### DATA-10 · قائمة الملفات المحفوظة على الجهاز

- **Appears in:** Settings > Delete، قسم تنزيلات/ملفات على هذا الجهاز، وأوامر Cloud line
- **Settings / data:** Cloud UI تجمع items الموجودة بالفعل في device cache وتربط الحساب؛ مالك السجل U.cloudUI
- **Renderer / behavior:** U.bin.build يضع section ويستدعي U.cloudUI.downloads/openDownload/delLocal؛ ليس Settings > Download الخاص بالتطبيق
- **Relationship:** مشترك
- **Change check:** فرق بين فتح نسخة على هذا الجهاز وبيانات السحابة. اختبر حذف نسخة الجهاز وفتح الملف بعده.
- **Pinned code:** [js/bin.js:630-702](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js#L630-L702) · [js/cloud-ui.js:244-303](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L244-L303) · [js/cloud-ui.js:315-380](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js#L315-L380) · [js/app.js:260-311](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js#L260-L311)

## Change by setting

| Owner | Setting / key | Start with rows |
| --- | --- | --- |
| Home config file | /home-tabs.json | TAB-01, TAB-02, TAB-03, TAB-04, TAB-06, TAB-07, TAB-08, OUT-06 |
| Node and tag records | /nodes/, /tags/, /tagdata/ | OUT-01, TAG-01, TAG-04, TASK-01, GPH-01, TIME-01, DATA-03 |
| Theme & zoom | ultima.theme, ultima.zoom | SYS-01, SYS-02, SYS-03 |
| Local per-view state | ultima.fold, ultima.fshade.*, ultima.panelw, ultima.searchRecent, ultima.tasks.filter.v2, ultima.graph.tasks, ultima.graph.relations | OUT-02, OUT-10, TAG-08, SRCH-02, FILT-03, GPH-02 |
| Local Alerts & Sync | ultima.notified, ultima.dismissed, ultima.sync, ultima.sync.s | TIME-03, DATA-01 |
| Media / backups | /media/, /records/, /backups/, ultima.autobackup, ultima.autobackup.last | MED-01, MED-03, MED-04, DATA-07, DATA-08, DATA-09 |

## Source coverage

Unmapped rows here are support files covered by the static index or the release manifest check, not an assertion that each exported method is a separate UI element.

| File | Lines | Rows pointing directly here |
| --- | --- | --- |
| [css/app.css](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/app.css) | 1381 | TAB-01, SYS-01 |
| [css/viewer.css](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/css/viewer.css) | 16 | MED-08 |
| [files.json](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/files.json) | 131 | SYS-09 |
| [index.html](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/index.html) | 83 | NAV-02, NAV-03, TAB-05, TAB-09, SYS-01, SYS-03, SYS-05, SYS-06, SYS-08, TIME-03 |
| [js/alerts.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/alerts.js) | 395 | TAB-02, TAB-07, SYS-04, TASK-02, TIME-02, TIME-03 |
| [js/app.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/app.js) | 939 | NAV-01, NAV-02, TAB-05, SYS-01, SYS-02, SYS-03, SYS-05, SYS-06, SYS-07, SYS-08, DATA-01, DATA-02, DATA-05, DATA-09, DATA-10 |
| [js/audio.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/audio.js) | 330 | MED-04 |
| [js/auth.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/auth.js) | 97 | Supporting artifact |
| [js/backup.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/backup.js) | 1234 | SYS-08, SYS-10, MED-02, MED-04, DATA-07, DATA-08, DATA-09 |
| [js/bin.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/bin.js) | 843 | MED-07, DATA-04, DATA-05, DATA-10 |
| [js/clock.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/clock.js) | 197 | TIME-01 |
| [js/cloud-picker.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-picker.js) | 136 | MED-05 |
| [js/cloud-ui.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloud-ui.js) | 1124 | MED-05, MED-06, MED-07, MED-08, DATA-06, DATA-10 |
| [js/cloudfiles.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/cloudfiles.js) | 267 | MED-05 |
| [js/datepick.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/datepick.js) | 224 | SYS-04, TIME-01 |
| [js/dropbox.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/dropbox.js) | 175 | Supporting artifact |
| [js/fields.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/fields.js) | 451 | SYS-03, OUT-05, OUT-10, OUT-11, FLD-01, FLD-02, FLD-03, TAG-04, TAG-06, FILT-01, SRCH-01, TASK-01, TASK-04, TIME-01, TIME-02, MED-06 |
| [js/format.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/format.js) | 77 | DATA-03 |
| [js/graph.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/graph.js) | 895 | TAB-02, TAB-07, OUT-07, OUT-11, TAG-01, TAG-02, FILT-01, TASK-01, TASK-03, GPH-01, GPH-02, GPH-03 |
| [js/guard.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/guard.js) | 114 | DATA-02 |
| [js/home-network-dock.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-network-dock.js) | 291 | TAB-03, TAB-04, TAB-05, TAB-06, SYS-04, GPH-01 |
| [js/home-tabs-view.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/home-tabs-view.js) | 334 | TAB-01, TAB-02, TAB-03, TAB-04, TAB-07, TAB-08, OUT-01, DATA-03 |
| [js/itempage.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/itempage.js) | 760 | OUT-01, OUT-06, OUT-07, OUT-08, OUT-10, OUT-11, FLD-01, FLD-02, FLD-03, TAG-02, TAG-03, TAG-04, TAG-07, TASK-04, TIME-01, TIME-02, MED-01, MED-02, MED-03, MED-04, MED-05, MED-06, DATA-04 |
| [js/modal.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/modal.js) | 234 | SYS-04, FLD-02, TAG-04 |
| [js/onedrive-auth.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/onedrive-auth.js) | 134 | SYS-06 |
| [js/onedrive.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/onedrive.js) | 238 | Supporting artifact |
| [js/outline-editor.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/outline-editor.js) | 4006 | TAB-01, TAB-07, TAB-08, SYS-02, OUT-01, OUT-02, OUT-03, OUT-04, OUT-06, OUT-07, OUT-08, OUT-09, OUT-10, OUT-11, FLD-01, FLD-03, TAG-02, TAG-03, TASK-01, TASK-03, TASK-04, TIME-01, MED-01, MED-02, MED-03, MED-04, MED-05, DATA-04 |
| [js/pathbar.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pathbar.js) | 229 | NAV-02, TAB-02, TAB-07, TAB-09, OUT-08 |
| [js/pdf-offline.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pdf-offline.js) | 80 | SYS-09, MED-08 |
| [js/pdf-pack.json](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pdf-pack.json) | 8 | Supporting artifact |
| [js/pwa.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/pwa.js) | 109 | NAV-03, SYS-09 |
| [js/record.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/record.js) | 223 | MED-03, MED-04 |
| [js/registry.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/registry.js) | 373 | NAV-01, TAB-09, SYS-04, SYS-10, OUT-08, GPH-01, GPH-03, MED-05 |
| [js/remotes.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/remotes.js) | 102 | SYS-05 |
| [js/search.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/search.js) | 560 | NAV-02, TAB-02, TAB-07, OUT-07, OUT-11, TAG-02, FILT-01, FILT-02, SRCH-01, SRCH-02, TASK-01, TASK-03, TASK-04, MED-01, MED-02, MED-06 |
| [js/select.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/select.js) | 397 | SYS-03, OUT-04, OUT-05, OUT-06, TAG-03, DATA-04, DATA-06 |
| [js/store.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/store.js) | 741 | OUT-04, OUT-09, TASK-05, DATA-03, DATA-08 |
| [js/sync.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/sync.js) | 1812 | TAB-03, TASK-05, DATA-01, DATA-02, DATA-03, DATA-08 |
| [js/tagpage.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagpage.js) | 1106 | OUT-01, OUT-09, FLD-01, FLD-02, FLD-03, TAG-01, TAG-02, TAG-04, TAG-05, TAG-06, TAG-07, TAG-08, TAG-09, FILT-01, TIME-02 |
| [js/tags.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tags.js) | 544 | TAG-01, TAG-03, TAG-07, TAG-09, TASK-04, DATA-03 |
| [js/tagslist.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tagslist.js) | 57 | TAG-01, TAG-03, TAG-09 |
| [js/tasks.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tasks.js) | 571 | TAB-02, TAB-07, OUT-04, OUT-05, TAG-02, FILT-01, FILT-03, TASK-01, TASK-02, TASK-03, TASK-05, TIME-02 |
| [js/theme.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/theme.js) | 55 | SYS-01, SYS-02 |
| [js/tree.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/tree.js) | 437 | DATA-03, DATA-04 |
| [js/viewer.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/viewer.js) | 221 | SYS-08, MED-08 |
| [js/zip.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/js/zip.js) | 170 | DATA-07 |
| [manifest.webmanifest](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/manifest.webmanifest) | 31 | NAV-03 |
| [quiet-focus-network.css](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/quiet-focus-network.css) | 589 | TAB-05, TAB-06 |
| [sw.js](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/sw.js) | 626 | SYS-09 |
| [viewer.html](https://github.com/Hshabaka/Ultima/blob/08eba6701720d8669f603e2c155c1abed8b07334/viewer.html) | 17 | SYS-01, MED-08 |

## Suggested review cases

- One saved Home tab, change its name and glyph separately. Compare Settings, Dock, Move (both glyph placements), Reference, Item Link to node and both Composer pickers.
- One tagged task with no normal Home tab, plus one node with an old tab ID. Compare Home, Search, Tasks, breadcrumb, Alerts and Graph. Record labels and edges separately from stored data.
- One Arabic and Latin tag name on the same item in Search, Tasks, Outline and Item. Keep legitimate Graph and filter variants.
- Re-run keyboard/touch behavior and offline paths for every touched component. This document does not report new runtime test coverage.
