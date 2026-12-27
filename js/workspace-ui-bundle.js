/* Generated in order by build/release_manifest.py; edit the source modules. */
;
/* js/outline-list-rules.js */
/* Outline list markers count ordered sibling runs, not rendered rows. */
(function () {
  'use strict';
  var U = window.Ultima;
  function next(ordinal, type) { return type === 'ol' ? ordinal + 1 : 0; }
  function forRow(siblings, row) {
    if (row.t !== 'ol') return 0;
    var ordinal = 0;
    for (var i = 0; i < siblings.length && siblings[i].id !== row.id; i++) {
      ordinal = next(ordinal, siblings[i].t);
    }
    return next(ordinal, row.t);
  }
  U.outlineListRules = { next: next, forRow: forRow };
})();
;
/* js/outline-connectors.js */
/* Shared SVG connectors for the outline, page pickers, and Tasks. */
(function () {
  'use strict';
  window.Ultima.outlineConnectors = function (Zf) {
    // Tasks retains its own row connectors. The thread layer never takes pointer input.
    var threadSeq = 0;
    function threadLayer(svg, center, group) {
      var ns = svg.namespaceURI, defs = document.createElementNS(ns, 'defs');
      var id = 'outline-thread-' + (++threadSeq) + '-', i = 0;
      svg.classList.add('reference-thread');
      svg.appendChild(defs);
      function point(item) {
        var b = group.dot(item);
        return b && b.getClientRects().length ? center(b) : null;
      }
      function draw(kind, d, a, b, color, start, middle, end) {
        var g = document.createElementNS(ns, 'linearGradient'), key = id + (++i);
        g.id = key;
        g.setAttribute('gradientUnits', 'userSpaceOnUse');
        Object.entries({ x1: a.x, x2: b.x, y1: a.y, y2: b.y }).forEach(function (v) { g.setAttribute(v[0], v[1]); });
        [start, middle, end].forEach(function (opacity, j) {
          var stop = document.createElementNS(ns, 'stop');
          stop.setAttribute('offset', j / 2);
          stop.setAttribute('stop-color', color);
          stop.setAttribute('stop-opacity', opacity);
          g.appendChild(stop);
        });
        defs.appendChild(g);
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('class', kind);
        path.setAttribute('d', d);
        path.setAttribute('stroke', 'url(#' + key + ')');
        svg.appendChild(path);
      }
      function ends(rows) {
        var a = 0, z = rows.length - 1, first, last;
        while (a <= z && !(first = point(rows[a]))) a++;
        while (z > a && !(last = point(rows[z]))) z--;
        return first ? [first, last || first] : [];
      }
      var roots = group.rootSpine ? ends(group.roots) : [];
      if (roots[0] !== roots[1]) {
        var a = roots[0], z = roots[1];
        draw('thread-spine', 'M' + a.x + ' ' + a.y + 'V' + z.y, a, z, 'var(--outline-spine)', .41, .21, .34);
      }
      group.rows.forEach(function (item) {
        var kids = ends(group.children(item));
        if (!kids.length) return;
        var a = point(item);
        if (!a) return;
        var b = kids[0], z = kids[1];
        var color = group.dot(item).style.getPropertyValue('--c').trim() || 'var(--muted)';
        var start = { x: a.x, y: a.y + 3.4 }, dir = Math.sign(b.x - a.x);
        var r = Math.max(0, Math.min(13, Math.abs(b.x - a.x) * .59, (b.y - start.y) * .63));
        var d = 'M' + a.x + ' ' + start.y + 'V' + (b.y - r) + 'C' + a.x + ' ' + (b.y - r * .39) + ' ' +
          (a.x + dir * r * .46) + ' ' + b.y + ' ' + (a.x + dir * r) + ' ' + b.y + 'H' + b.x;
        draw('thread-elbow', d, start, b, color, .23, .11, .23);
        if (b !== z) draw('thread-siblings', 'M' + b.x + ' ' + b.y + 'V' + z.y, b, z, color, .18, .14, .038);
      });
      return i > 0;
    }
    function connectorCanvas(wrap) {
      var old = wrap.querySelector(':scope > svg.conn');
      if (old) old.remove();
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'conn');
      svg.setAttribute('aria-hidden', 'true');
      var w0 = wrap.getBoundingClientRect(), zoom = Zf();
      function center(dot) {
        var rect = dot.getBoundingClientRect();
        return { x: (rect.left + rect.width / 2 - w0.left) / zoom, y: (rect.top + rect.height / 2 - w0.top) / zoom };
      }
      return { svg: svg, center: center };
    }
    function drawThreads(wrap, group) {
      if (!wrap.isConnected) return;
      var layer = connectorCanvas(wrap);
      if (threadLayer(layer.svg, layer.center, group)) wrap.prepend(layer.svg);
    }
    function connectRows(wrap) {
      if (!wrap || !wrap.isConnected) return;
      if (wrap.classList.contains('outline')) {
        drawThreads(wrap, {
          rows: wrap.querySelectorAll('.oitem'), roots: wrap.querySelectorAll(':scope > .oitem'),
          dot: function (row) { return row.querySelector(':scope > .oline > .bul'); },
          children: function (row) { return row.querySelectorAll(':scope > .ochildren > .oitem'); },
          rootSpine: true
        });
        return;
      }
      var layer = connectorCanvas(wrap), svg = layer.svg, ctr = layer.center, any = false;
      Array.prototype.forEach.call(wrap.querySelectorAll('.oitem'), function (it) {
        var box = it.querySelector(':scope > .ochildren');
        if (!box) return;
        var pb = it.querySelector(':scope > .oline > .bul');
        var kids = Array.prototype.filter.call(box.children, function (c) { return c.classList.contains('oitem'); });
        if (!pb || !kids.length) return;
        var P0 = ctr(pb), color = pb.style.getPropertyValue('--c') || '#9aa0a6', d = '', last = null;
        var y0 = P0.y + 6.5;
        kids.forEach(function (k) {
          var cb = k.querySelector(':scope > .oline > .bul');
          if (!cb) return;
          var c = ctr(cb), tip = c.x - 6.5, R = Math.max(2, Math.min(7, tip - P0.x - 5));
          d += 'M' + P0.x + ' ' + (c.y - R) + 'Q' + P0.x + ' ' + c.y + ' ' + (P0.x + R) + ' ' + c.y + 'L' + tip + ' ' + c.y;
          d += 'M' + (tip - 4.5) + ' ' + (c.y - 3.2) + 'L' + tip + ' ' + c.y + 'L' + (tip - 4.5) + ' ' + (c.y + 3.2);
          last = { y: c.y - R, R: R };
        });
        if (!last) return;
        d = 'M' + P0.x + ' ' + y0 + 'L' + P0.x + ' ' + last.y + d;
        var path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', d);
        path.setAttribute('stroke', color.trim());
        svg.appendChild(path);
        any = true;
      });
      if (any) wrap.insertBefore(svg, wrap.firstChild);
    }

    return { drawThreads: drawThreads, connectRows: connectRows };
  };
})();
;
/* js/outline-page-picker.js */
/* Shared Move, Reference, and composer page picker. */
window.Ultima.makeOutlinePagePicker = function (isRealPage, icon, drawThreads) {
  'use strict';
  var U = window.Ultima, el = U.el;

  /* Choose one page from a list (search box on top). Resolves with the node id, or null. */
  async function pickPage(tree, excludeId, opts) {
    opts = opts || {};
    var tagged = new Set();
    if (opts.pagesOnly) {
      var binding = U.data.replaceSession();
      var parts = await Promise.all([U.tags.list(), U.data.list(U.tags.TDIR)]);
      if (!binding() || opts.stillHere && !opts.stillHere()) return null;
      var tags = new Set(parts[0].map(function (d) { return d.id; }));
      parts[1].forEach(function (rec) {
        var data = U.tags.parseData(rec);
        if (data.tags.some(function (id) { return tags.has(id); })) tagged.add(data.id);
      });
    }
    return new Promise(function (resolve) {
      var body = el('div'), done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      var q = el('input');
      q.type = 'text';
      q.className = 'pickq';
      q.placeholder = 'Search pages';
      q.setAttribute('aria-label', 'Search pages');
      var list = el('div', null, 'picklist');
      /* Move and Reference share the same Home tabs on desktop and mobile. */
      var tabbed = opts.home && opts.tabs && opts.tabs.length;
      var tabIds = tabbed ? new Set(opts.tabs.map(function (t) { return t.id; })) : null;
      var activeTab = tabbed ? (tabIds.has(opts.initialTab) ? opts.initialTab : opts.tabs[0].id) : null;
      var tabsBar, moveRoot, moveLabel;
      function choose(id) { finish(id); U.modal.close(); }
      body.appendChild(q);
      if (tabbed) {
        tabsBar = el('div', null, 'picktabs');
        tabsBar.setAttribute('role', 'tablist');
        tabsBar.setAttribute('aria-label', 'Home tabs');
        list.id = 'pick-pages';
        list.setAttribute('role', 'tabpanel');
        list.tabIndex = 0;
        body.appendChild(tabsBar);
        if (opts.move) {
          moveRoot = el('button', null, 'pickroot');
          moveRoot.type = 'button';
          moveLabel = el('span');
          moveRoot.appendChild(moveLabel);
          moveRoot.addEventListener('click', function () { choose('__tab:' + activeTab); });
          body.appendChild(moveRoot);
        }
      }
      body.appendChild(list);
      var all = [];
      if (opts.home && !tabbed && !opts.groupsOnly) all.push({ id: '__home', title: 'Home', trail: '', label: 'Home' });
      (function walk(parent, trail, tabId) {
        tree.children(parent).forEach(function (n) {
          if (opts.block && opts.block.indexOf(n.id) >= 0) return;   /* a blocked page hides with everything under it */
          if (opts.pagesOnly && (!isRealPage(n, tagged.has(n.id)) || n._new)) return;               /* slash-made lines are not pages */
          var t = U.pageLabel.title(n);
          var group = parent === null && tabbed ? tabKey(n) : tabId;
          if (n.id !== excludeId) all.push({ id: n.id, title: t, trail: trail, label: trail + ' ' + t, tab: group });
          walk(n.id, trail ? trail + ' \u203a ' + t : t, group);
        });
      })(null, '');
      /* With nothing typed the list is the real page tree: indent per level, chevrons to open and close.
         Blocked pages and the page being moved (with everything under them) are not shown. */
      var openIds = {}, total = 0, pickerObserver, treeRoot, treeRows;
      function kidsOf(parent, tabId) {
        return tree.children(parent).filter(function (n) {
          return !(opts.block && opts.block.indexOf(n.id) >= 0) && (opts.groupsOnly || n.id !== excludeId) &&
            !(opts.pagesOnly && (!isRealPage(n, tagged.has(n.id)) || n._new));
        }).filter(function (n) { return tabId == null || tabKey(n) === tabId; });
      }
      /* which Home tab a top-level page belongs to: its tab field ('' = Not defined), or the first tab if that tab is gone */
      function tabKey(n) {
        var k = n.tab ? n.tab : 'nd';
        return tabIds.has(k) ? k : opts.tabs[0].id;
      }
      (function count(parent) { kidsOf(parent).forEach(function (n) { total++; count(n.id); }); })(null);
      (function expand(parent, depth) {
        kidsOf(parent).forEach(function (n) { if (total <= 60 || depth < 1) openIds[n.id] = true; expand(n.id, depth + 1); });
      })(null, 0);
      function treeRow(id, title, depth, isHome, hasKids) {
        var b = el('div', null, 'pkrow pktree');
        var canPick = id !== excludeId && (!opts.groupsOnly || !isHome);
        if (canPick) { b.setAttribute('role', 'button'); b.tabIndex = 0; }
        b.dataset.depth = String(depth);
        b.style.setProperty('--pkdepth', String(Math.min(depth, 8)));
        b.classList.toggle('pkchild', depth > (tabbed || !opts.home ? 0 : 1));
        var ch = el('button', null, 'pkchev' + (hasKids ? '' : ' none'));
        ch.type = 'button';
        ch.setAttribute('aria-label', hasKids ? (openIds[id] ? 'Collapse' : 'Expand') : '');
        if (hasKids) {
          ch.appendChild(icon(openIds[id] ? 'chevd' : 'chevr'));
          ch.addEventListener('click', function (e) { e.stopPropagation(); openIds[id] = !openIds[id]; draw(); });
        } else ch.disabled = true;
        b.appendChild(ch);
        if (isHome) b.appendChild(icon('home', 'pkhome'));
        else b.appendChild(el('span', null, 'pkdot'));
        b.appendChild(el('span', title, 'pkt'));
        if (canPick) {
          var go = function () { choose(id); };
          b.addEventListener('click', go);
          b.addEventListener('keydown', function (e) { if (e.target === b && e.key === 'Enter') { e.preventDefault(); go(); } });
        } else if (hasKids) {
          b.addEventListener('click', function () { ch.click(); });
        }
        return b;
      }
      function addPages(parent, depth, tabId) {
        kidsOf(parent, tabId).forEach(function (n) {
          var kids = kidsOf(n.id);
          if (n.id === excludeId && !kids.length) return;
          var row = treeRow(n.id, U.pageLabel.title(n), depth, false, kids.length > 0);
          if (!treeRows.has(parent)) treeRows.set(parent, []);
          treeRows.get(parent).push(row);
          row.pageId = n.id;
          treeRoot.appendChild(row);
          if (kids.length && openIds[n.id]) addPages(n.id, depth + 1);
        });
      }
      function drawTree() {
        treeRoot = el('div', null, 'picktree-root'); treeRows = new Map();
        if (tabbed) addPages(null, 0, activeTab);
        else {
          if (opts.home) treeRoot.appendChild(treeRow('__home', 'Home', 0, true, false));
          addPages(null, opts.home ? 1 : 0);
        }
        if (!treeRoot.firstChild) {
          list.appendChild(el('p', tabbed ? 'No pages in this tab.' : 'No pages found.', 'ptext'));
          return;
        }
        list.appendChild(treeRoot);
        var current = treeRoot, rows = treeRows;
        function drawLines() {
          drawThreads(current, {
            rows: current.querySelectorAll('.pktree'), roots: rows.get(null) || [],
            dot: function (row) { return row.querySelector('.pkdot'); },
            children: function (row) { return rows.get(row.pageId) || []; },
            rootSpine: true
          });
        }
        if (window.ResizeObserver) { pickerObserver = new ResizeObserver(drawLines); pickerObserver.observe(current); }
        else requestAnimationFrame(drawLines);
      }
      function draw() {
        if (pickerObserver) { pickerObserver.disconnect(); pickerObserver = null; }
        list.textContent = '';
        var t = q.value.trim().toLowerCase(), n = 0;
        if (!t) { list.classList.add('tree'); drawTree(); return; }
        list.classList.remove('tree');
        all.forEach(function (p) {
          if (tabbed && p.tab !== activeTab) return;
          if (p.label.toLowerCase().indexOf(t) < 0) return;
          if (++n > 60) return;
          var b = el('button', null, 'pkrow');
          b.type = 'button';
          b.appendChild(el('span', p.title, 'pkt'));
          if (p.trail) b.appendChild(el('span', p.trail, 'pkp'));
          b.addEventListener('click', function () { choose(p.id); });
          list.appendChild(b);
        });
        if (!n) list.appendChild(el('p', 'No pages found.', 'ptext'));
      }
      if (tabbed) {
        var buttons = opts.tabs.map(function (t, i) {
          var b = el('button', null, 'picktab');
          b.type = 'button';
          b.id = 'pick-tab-' + i;
          b.setAttribute('role', 'tab');
          b.setAttribute('aria-controls', list.id);
          b.appendChild(el('bdi', t.name));
          b.addEventListener('click', function () { selectTab(i); });
          tabsBar.appendChild(b);
          return b;
        });
        function selectTab(i) {
          var tab = opts.tabs[i];
          activeTab = tab.id;
          if (moveRoot) moveLabel.replaceChildren('Move to ', el('bdi', tab.name));
          buttons.forEach(function (b, k) {
            b.setAttribute('aria-selected', String(i === k));
            b.tabIndex = i === k ? 0 : -1;
          });
          list.setAttribute('aria-labelledby', buttons[i].id);
          list.scrollTop = 0;
          draw();
        }
        tabsBar.addEventListener('keydown', function (e) {
          var i = buttons.indexOf(e.target), key = e.key;
          if (i < 0) return;
          if (key === 'ArrowLeft') i = (i + buttons.length - 1) % buttons.length;
          else if (key === 'ArrowRight') i = (i + 1) % buttons.length;
          else if (key === 'Home') i = 0;
          else if (key === 'End') i = buttons.length - 1;
          else return;
          e.preventDefault();
          selectTab(i);
          buttons[i].focus();
        });
        selectTab(opts.tabs.findIndex(function (t) { return t.id === activeTab; }));
      } else draw();
      q.addEventListener('input', function () { list.scrollTop = 0; draw(); });
      U.modal.open(moveRoot ? 'Move to' : 'Choose a page', body, { cls: opts.selectPick ? 'pick selectpick movepick' : 'pick', onClose: function () { if (pickerObserver) pickerObserver.disconnect(); finish(null); } });
      if (!opts.nofocus && !matchMedia('(pointer: coarse)').matches) q.focus();
    });
  }

  return pickPage;
};
;
/* js/outline-editor.js */
/* Ultima outline: the list of lines used by Home and by the Items of every page.

   One line = one node of the tree (see tree.js). Slash blocks open as pages only when tagged.
   What a line can do:
   - the bullet opens the page; it always glows (tag color, or gray with no tag); a long press on it
     starts drag and drop (the glow stays, the line lifts);
   - Task-type tags (tag setting "Task") put a checkbox after the bullet; "/" adds a plain checkbox;
   - "#" opens the tag picker, chips show the tags (hover shows an orange x, "Remove tag from item");
   - "/" opens the block menu: Field (Plain, Date, Number, Url), Reference, Image / file, Heading,
     Checkbox, Bullet list, Callout, Numbering;
   - Tab puts the line under the line above (the parent gets the expand toggle), Shift+Tab moves it back;
   - on a phone, the actions bar shows while a line is edited: above the keyboard when the keyboard is
     open, above the bottom icon bar when it is closed.
   How it works: the screen keeps the nodes in memory and draws from them at once (so the keyboard never
   closes), then saves the changed fields in the background through U.tree.patch / U.tags.setValue.
   Fields of a tag template show under the line only when they have a value. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  var CK = 'ultima.fold';
  var HINT = 'Type, / for blocks, # for tags';

  /* ---------- small helpers ---------- */
  function icon(n, cls) { return U.fields.svg(n, cls); }
  function isNarrow() { return window.innerWidth <= 600; }
  /* page zoom (View tab): measured screen pixels are Z times the layout pixels, so positions are divided by Z */
  function Zf() { return parseFloat(document.documentElement.style.zoom) || 1; }
  var { drawThreads, connectRows } = U.outlineConnectors(Zf);
  function touchy() { return isNarrow() || matchMedia('(pointer: coarse)').matches; }

  function loadCollapsed() { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch (e) { return {}; } }
  /* Fold state of a line: 0 = down (fields with data and sub pages), 1 = right (sub pages only), 2 = up (all hidden). */
  var folds = loadCollapsed();
  function fold(id) { return folds[id] || 0; }
  function setFold(id, v) {
    if (v) folds[id] = v; else delete folds[id];
    try { localStorage.setItem(CK, JSON.stringify(folds)); } catch (e) { /* storage blocked */ }
  }

  /* The slash marker is persistent. Old list continuations could miss it, so recognize
     their stored block styles. A checkbox alone is not provenance: older task pages
     may also carry a checkbox. */
  function isPlain(n) {
    return !!(n.plain || n.a || ['h', 'c', 'ol', 'ul', 'ref', 'link', 'img', 'cloud'].includes(n.t) ||
      (!String(n.title || '').trim() && n.fl && n.fl.length));
  }
  function isRealPage(n, tagged) { return !!tagged || !isPlain(n); }

  function continuation(n, isTask) {
    return { cb: n.cb > 0 && !isTask ? 1 : 0,
      t: ['ul', 'ol', 'c'].includes(n.t) ? n.t : '', plain: isPlain(n) };
  }

  /* One hidden span, shared by every field row, that measures a label's exact text width. */
  var fnSizer = null;
  function measureFn(text) {
    if (!fnSizer) { fnSizer = el('span', null, 'fn'); fnSizer.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;padding:0;border:0;height:auto;width:auto'; document.body.appendChild(fnSizer); }
    fnSizer.textContent = text;
    return Math.ceil(fnSizer.getBoundingClientRect().width);
  }

  function setColor(node, color) {
    U.fields.tagAppearance(node, color, true);
  }

  /* ---------- menus (slash, hash) and the page picker ---------- */
  /* Stable item IDs and actions, visually grouped by what they add. */
  var SLASH = [
    { id: 'h', label: 'Heading', icon: 'head' },
    { id: 'bl', label: 'Bullet list', icon: 'bull' },
    { id: 'ol', label: 'Numbering', icon: 'olist' },
    { id: 'c', label: 'Callout', icon: 'call' },
    { id: 'cb', label: 'Checkbox', icon: 'checkbox' },
    { id: 'text', label: 'Text', icon: 'text', field: true },
    { id: 'date', label: 'Date', icon: 'date', field: true },
    { id: 'number', label: 'Number', icon: 'number', field: true },
    { id: 'url', label: 'Url', icon: 'url', field: true },
    { id: 'ref', label: 'Reference', icon: 'node' },
    { id: 'rec', label: 'Add record', icon: 'mic' },
    { id: 'img', label: 'Image / file', icon: 'img' },
    { id: 'od', label: 'OneDrive', provider: 'od' },
    { id: 'dbx', label: 'Dropbox', provider: 'dbx' }
  ];

  var pickPage = U.makeOutlinePagePicker(isRealPage, icon, drawThreads);

  /* Attachments are kept as data URLs of at most this many characters. The
     size is checked before FileReader starts (B26): reading a huge file
     whole just to refuse it afterwards spikes memory for nothing. */
  var MEDIA_LIMIT = U.fileSizePolicy.attachmentDataUrlChars;
  var SHRINK_MAX = 1280;   /* longest side kept when an image is shrunk */
  /* The legacy fallback below is the one path that must hold the whole
     file in memory as a data URL (the page CSP allows img-src data:
     only, so no blob: object URL), so its whole-file read needs a bound
     decided before FileReader starts. That bound is measured from the
     image itself, not a blanket input cap: only a header slice is read
     first, the dimensions and format are parsed from it, and the file
     may be at most as large as those pixels can encode in that format
     (BMP: header offset + row stride x height exactly; PNG: the raw
     scanlines deflate cannot exceed, by bit depth and channels;
     JPEG/WebP/AVIF: 4 bytes per pixel), plus a metadata allowance for
     profiles/EXIF/palette. A 1920x1500 BMP (8,640,054 bytes) therefore
     still downscales through the fallback, while a 500 MiB file whose
     header claims a small image is refused after the header slice,
     with no full read. The decoded bitmap is bounded too: at most
     8192x8192 pixels (256 MiB of RGBA) in the fallback. Both bounds
     apply only when a downscale is actually needed, i.e. the file is
     over the stored limit: a file that already fits is kept
     byte-for-byte with no decode and no dimension refusal, however
     wide it is (a valid 70000x23 PNG can compress to a few KB). The
     createImageBitmap path is unchanged and has neither bound. */
  var HEADER_SLICE = 65536;
  var MAX_DECODE_PIXELS = 8192 * 8192;
  var MAX_DECODE_DIM = 65535;
  var META_ALLOWANCE = 1048576;
  function mediaTooBig() {
    var e = new Error('Files up to about 2 MB can be kept. This one is bigger.');
    e.code = 'MEDIA_TOO_BIG';
    return e;
  }
  /* Exact length of the data URL FileReader would produce for this file:
     the "data:<type>;base64," prefix plus 4 base64 chars per 3 bytes. */
  function dataUrlLength(file) {
    return ('data:' + (file.type || 'application/octet-stream') + ';base64,').length + 4 * Math.ceil(file.size / 3);
  }
  function readAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('read failed')); };
      fr.onload = function () { resolve(String(fr.result)); };
      fr.readAsDataURL(file);
    });
  }

  /* Read only [start, end) of the file (the header gate). Blob.arrayBuffer
     where available; older browsers fall back to a FileReader on the
     slice, never on the whole file. */
  function readSlice(file, start, end) {
    var blob = file.slice(start, end);
    if (blob.arrayBuffer) return blob.arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('read failed')); };
      fr.onload = function () { resolve(new Uint8Array(fr.result)); };
      fr.readAsArrayBuffer(blob);
    });
  }

  /* Parse dimensions and the dimension-derived byte bound from a header
     slice. Returns { w, h, maxBytes } or null when the header is not a
     format parsed here (BMP, PNG, JPEG, WebP, AVIF/HEIF ispe). */
  async function imageHeader(file) {
    var head = await readSlice(file, 0, Math.min(file.size, HEADER_SLICE));
    var dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
    function ascii(at, n) { var t = ''; for (var i = 0; i < n; i++) t += String.fromCharCode(head[at + i]); return t; }
    /* BMP: bound is the exact uncompressed size the header describes. */
    if (head.length >= 26 && ascii(0, 2) === 'BM') {
      var offset = dv.getUint32(10, true), dib = dv.getUint32(14, true), w, h, bpp;
      if (dib === 12) { w = dv.getUint16(18, true); h = dv.getUint16(20, true); bpp = dv.getUint16(24, true); }
      else if (dib >= 40 && head.length >= 30) {
        w = dv.getInt32(18, true); h = Math.abs(dv.getInt32(22, true)); bpp = dv.getUint16(28, true);
      } else return null;
      if (w <= 0 || h <= 0 || [1, 4, 8, 16, 24, 32].indexOf(bpp) < 0) return null;
      var stride = Math.floor((bpp * w + 31) / 32) * 4;
      return { w: w, h: h, maxBytes: Math.min(offset, META_ALLOWANCE) + stride * h + 65536 };   /* a claimed huge offset cannot inflate the bound */
    }
    /* PNG: IHDR is always the first chunk; bound is the raw scanline
       size (deflate output cannot meaningfully exceed it) + allowance. */
    if (head.length >= 29 && head[0] === 0x89 && ascii(1, 3) === 'PNG' && ascii(12, 4) === 'IHDR') {
      var pw = dv.getUint32(16), ph = dv.getUint32(20), depth = head[24];
      var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head[25]];
      if (!pw || !ph || !channels || [1, 2, 4, 8, 16].indexOf(depth) < 0) return null;
      var raw = ph * (1 + Math.ceil(pw * channels * depth / 8));
      return { w: pw, h: ph, maxBytes: Math.ceil(raw * 1.02) + META_ALLOWANCE };
    }
    /* WebP: dimensions sit in the first chunk (VP8X / VP8L / VP8 ). */
    if (head.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      var kind = ascii(12, 4), ww, wh;
      if (kind === 'VP8X') {
        ww = 1 + (head[24] | (head[25] << 8) | (head[26] << 16));
        wh = 1 + (head[27] | (head[28] << 8) | (head[29] << 16));
      } else if (kind === 'VP8L' && head[20] === 0x2f) {
        var bits = dv.getUint32(21, true);
        ww = 1 + (bits & 0x3fff); wh = 1 + ((bits >> 14) & 0x3fff);
      } else if (kind === 'VP8 ' && head[23] === 0x9d && head[24] === 0x01 && head[25] === 0x2a) {
        ww = dv.getUint16(26, true) & 0x3fff; wh = dv.getUint16(28, true) & 0x3fff;
      } else return null;
      if (!ww || !wh) return null;
      return { w: ww, h: wh, maxBytes: Math.ceil(ww * wh * 4 * 1.02) + META_ALLOWANCE };
    }
    /* JPEG: walk segment headers (skipping payloads by length, reading
       further bounded slices only if SOF sits past the first slice)
       until a start-of-frame segment gives the dimensions. */
    if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) {
      var at = 2;
      for (var seg = 0; seg < 1024 && at + 4 <= file.size; seg++) {
        var b = at + 9 <= head.length ? head.subarray(at, at + 9) : await readSlice(file, at, Math.min(file.size, at + 9));
        if (b.length < 4 || b[0] !== 0xff) return null;
        var marker = b[1];
        if (marker === 0xff) { at += 1; continue; }   /* fill byte */
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
          if (marker === 0xd9) return null;
          at += 2; continue;
        }
        if (marker === 0xda) return null;   /* scan data before any SOF */
        var len = (b[2] << 8) | b[3];
        if (len < 2) return null;
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].indexOf(marker) >= 0) {
          if (b.length < 9) return null;
          var jh = (b[5] << 8) | b[6], jw = (b[7] << 8) | b[8];
          if (!jw || !jh) return null;
          return { w: jw, h: jh, maxBytes: jw * jh * 4 + META_ALLOWANCE };
        }
        at += 2 + len;
      }
      return null;
    }
    /* AVIF/HEIF: an ispe box in the header slice carries the size. */
    if (head.length >= 16 && ascii(4, 4) === 'ftyp') {
      for (var i = 8; i + 16 <= head.length; i++) {
        if (ascii(i, 4) === 'ispe') {
          var aw = dv.getUint32(i + 8), ah = dv.getUint32(i + 12);
          if (aw && ah) return { w: aw, h: ah, maxBytes: aw * ah * 4 + META_ALLOWANCE };
          return null;
        }
      }
    }
    return null;
  }

  /* Legacy shrink path, for when createImageBitmap is absent or rejects
     an image the HTML image decoder can still handle (e.g. BMP). A file
     that already fits the stored limit needs no downscale, so it is
     kept byte-for-byte as picked: no header gate, no decode, and no
     refusal for its dimensions. Only an over-limit file is gated on
     the header slice, then read as a data URL and shrunk through an
     <img>; one whose header cannot be parsed, or that turns out
     undecodable here, is refused over the limit. */
  async function readPickedLegacy(file) {
    if (dataUrlLength(file) <= MEDIA_LIMIT) {
      return { name: file.name, mime: file.type, data: await readAsDataUrl(file) };
    }
    var info;
    try { info = await imageHeader(file); } catch (e) { info = null; }
    if (!info) throw mediaTooBig();
    if (info.w > MAX_DECODE_DIM || info.h > MAX_DECODE_DIM || info.w * info.h > MAX_DECODE_PIXELS) throw mediaTooBig();
    if (file.size > info.maxBytes) throw mediaTooBig();
    var url = await readAsDataUrl(file);
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onerror = function () { reject(mediaTooBig()); };
      im.onload = function () {
        try {
          var w = im.naturalWidth, h = im.naturalHeight, k = Math.min(1, SHRINK_MAX / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * k));
          c.height = Math.max(1, Math.round(h * k));
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          var out = c.toDataURL('image/jpeg', 0.82);
          resolve({ name: file.name, mime: 'image/jpeg', data: out.length < url.length ? out : url });
        } catch (e) {
          reject(new Error('read failed'));
        }
      };
      im.src = url;
    });
  }

  /* Read a file picked by the user into a JSON-safe object. Images are shrunk. */
  async function readPicked(file) {
    var shrinkable = /^image\//.test(file.type) && file.type !== 'image/gif' && file.type !== 'image/svg+xml';
    if (!shrinkable) {
      /* Kept exactly as picked, so an over-limit file is refused unread. */
      if (dataUrlLength(file) > MEDIA_LIMIT) throw mediaTooBig();
      return { name: file.name, mime: file.type || 'application/octet-stream', data: await readAsDataUrl(file) };
    }
    /* A shrinkable image may start over the limit and fit once shrunk, so it
       is decoded directly from the file (createImageBitmap; an object URL
       would be blocked by the page CSP) instead of a whole-file data URL.
       The original bytes are read only when they are the smaller result and
       are already known to fit, which bounds that read by the same limit. */
    if (typeof createImageBitmap === 'function') {
      var bm;
      try {
        try { bm = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
        catch (e) {
          if (!(e instanceof TypeError)) throw e;   /* options unsupported: retry plain; a decode failure is not retried */
          bm = await createImageBitmap(file);
        }
      } catch (e) {
        /* Native decode unavailable for this image is not a refusal: the
           legacy path may still downscale it, behind its pre-read gate. */
        return readPickedLegacy(file);
      }
      var out;
      try {
        var w = bm.width, h = bm.height, k = Math.min(1, SHRINK_MAX / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * k));
        c.height = Math.max(1, Math.round(h * k));
        c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', 0.82);
      } catch (e) {
        throw new Error('read failed');
      } finally {
        if (bm.close) bm.close();
      }
      if (out.length < dataUrlLength(file)) return { name: file.name, mime: 'image/jpeg', data: out };
      if (dataUrlLength(file) > MEDIA_LIMIT) throw mediaTooBig();
      return { name: file.name, mime: 'image/jpeg', data: await readAsDataUrl(file) };
    }
    /* No createImageBitmap (older browsers): the gated legacy path. */
    return readPickedLegacy(file);
  }

  function readMedia(file) {
    return readPicked(file).then(function (m) {
      if (m.data.length > MEDIA_LIMIT) throw mediaTooBig();   /* backstop; the pre-read check is the gate */
      return m;
    });
  }
  function mediaRecord(id, m) {
    return { path: '/media/' + id + '.json', content: U.format.encode({ id: id, name: m.name, mime: m.mime, data: m.data }) };
  }

  /* Stored and imported attachments share one local source policy. Validate before either
     editor creates a DOM URL. Older records may have a stale metadata MIME; use the
     validated data envelope and raster signature, not that hint, for inline preview. */
  async function loadMedia(id) {
    if (typeof id !== 'string' || !/^[a-z0-9_-]+$/i.test(id)) return null;
    var record;
    try { record = JSON.parse(await U.data.read('/media/' + id + '.json') || 'null'); }
    catch (e) { return null; }
    if (!record || record.id !== id || typeof record.data !== 'string') return null;
    var comma = record.data.indexOf(',');
    if (comma < 0) return null;
    var header = /^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?(?:;[a-z0-9!#$&^_.+-]+=[^\s;,]+)*;base64$/i.exec(record.data.slice(0, comma));
    var data = record.data.slice(comma + 1);
    if (!header || data.length % 4 || !/^[a-z0-9+/]*={0,2}$/i.test(data)) return null;
    var type = (header[1] || '').toLowerCase(), preview = null;
    if (record.data.length <= MEDIA_LIMIT && /^image\//.test(type)) {
      var head = atob(data.slice(0, 32));
      var matches =
        type === 'image/png' && head.slice(0, 8) === '\x89PNG\r\n\x1a\n' ||
        type === 'image/jpeg' && head.slice(0, 3) === '\xff\xd8\xff' ||
        type === 'image/gif' && /^GIF8[79]a/.test(head) ||
        type === 'image/webp' && head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP' ||
        type === 'image/bmp' && head.slice(0, 2) === 'BM' ||
        type === 'image/avif' && head.slice(4, 8) === 'ftyp' && /^(avif|avis)$/.test(head.slice(8, 12)) ||
        (type === 'image/x-icon' || type === 'image/vnd.microsoft.icon') && head.slice(0, 4) === '\x00\x00\x01\x00';
      if (matches) preview = 'data:' + type + ';base64,' + data;
    }
    var pdf = record.data.length <= MEDIA_LIMIT && (type === 'application/pdf' || type === 'application/octet-stream' || !type) &&
      /^%PDF-[0-9]\.[0-9]/.test(atob(data.slice(0, 16)));
    return { name: typeof record.name === 'string' ? record.name : '', download: 'data:application/octet-stream;base64,' + data,
      preview: preview, pdf: pdf ? data : null };
  }

  /* ============ The outline ============ */
  function Outline(host, rootId) {
    this.host = host;
    this.root = rootId || null;
    this.nodes = {};      // id -> node (live, edited in place)
    this.tdata = {};      // nodeId -> { id, tags, values }
    this.defs = {};       // tagId -> definition
    this.defList = [];
    this.timers = {};     // id -> pending title save
    this.sel = null;      // selected line (actions bar)
    this.pendingAct = null;
    this.menu = null;
    this.drag = null;
    this.media = {};
  }
  var P = Outline.prototype;

  P.load = async function () {
    var parts = await Promise.all([U.tree.load(), U.data.list(U.tags.TDIR), U.tags.list()]);
    this.recoveryOwner = outlineOwner();
    this.recoverySession = this.recoveryOwner ? null : titleAccountSnapshot();
    this.tree = parts[0];
    this.nodes = parts[0].nodes;
    for (var key in this.nodes) this.nodes[key]._storedTitle = this.nodes[key].title;
    var td = {}, defs = {};
    parts[1].forEach(function (r) { var d = U.tags.parseData(r); td[d.id] = d; });
    this.tdata = td;
    parts[2].forEach(function (d) { defs[d.id] = d; });
    this.defs = defs;
    this.defList = parts[2];
  };

  /* Failed saves are kept per lane. Unrelated saves can go on; later changes to the
     same record wait, so retrying an older edit cannot overwrite a newer one. */
  var queue = Promise.resolve(), failures = new Map(), unsavedSplitText = new Map();
  var quotaLeaveGuard = false, quotaRejected = new WeakSet(), itemConflictRejected = new WeakSet();
  /* Recovery is local to the current account. Durable ownership comes from
     the same provider bindings as sync, never from a token value. */
  function outlineOwner() {
    var active = U.session.active().map(function (r) {
      var who = r.auth.identity && r.auth.identity();
      var normalized = U.guard.mergeIdentity(null, who);
      return { provider: r.id, who: normalized ? { id: normalized.id, email: normalized.email } : null };
    });
    return active.length && active.every(function (r) { return r.who; }) ? active : null;
  }
  function sameOwner(expected, actual) {
    return !!expected && !!actual && expected.length === actual.length && expected.every(function (r) {
      var current = actual.find(function (a) { return a.provider === r.provider; });
      return current && U.guard.compareIdentity(r.who, current.who) === 'ok';
    });
  }
  function switchedAccount(expected, actual) {
    return expected.some(function (r) {
      var current = actual.find(function (a) { return a.provider === r.provider; });
      return current && U.guard.compareIdentity(r.who, current.who) === 'mismatch';
    });
  }
  function allowedDraft(draft) { return !!draft && sameOwner(draft.owner, outlineOwner()); }
  function sameDraft(expected, actual) {
    return !!actual && actual.key === expected.key && actual.id === expected.id &&
      actual.from === expected.from && actual.text === expected.text && actual.kind === expected.kind &&
      actual.label === expected.label && allowedDraft(actual);
  }
  var durableCount = 0, recoveryScope = null, recoveryScan = 0, recoveryDialog = null, quotaTitleReview, activeFieldReview;
  var draftChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('ultima.outline.recovery') : null;
  var memoryDrafts = new Map();
  function changedDrafts() {
    if (draftChannel) draftChannel.postMessage(null);  // A notification, never draft contents or identity.
    return syncRecovery(true);
  }
  function clearRecoveryDialog() {
    if (recoveryDialog && recoveryDialog.isConnected) U.modal.close();
    recoveryDialog = null;
  }
  function syncRecovery(force) {
    if (addbar && addbar.binding && !itemRecoveryCurrent(addbar.binding)) addbar.reset();
    var workspaceReady=U.store.workspaceCurrent();
    var owner = outlineOwner(), snapshot = JSON.stringify([workspaceReady,owner]);
    if (!force && recoveryScope === snapshot) return;
    if (recoveryScope !== snapshot) { durableCount = 0; saveMsg(); }
    recoveryScope = snapshot;
    var scan = ++recoveryScan;
    if (memoryDrafts.size) {
      var removed = false;
      memoryDrafts.forEach(function (entry, key) {
        if (sameOwner(entry.draft.owner, owner) || (!entry.draft.owner && entry.visible())) return;
        // Never leave rejected text in an old editor, even during an unidentified sign-in.
        entry.redact(true);
        if (owner || !U.session.signedIn()) { forgetMemoryDraft(key, false); removed = true; }
      });
      if (removed) saveMsg();
    }
    if (recoveryDialog && !recoveryDialog.canShow()) clearRecoveryDialog();
    if (quotaTitleReview && !quotaTitleReview() && document.querySelector('#sets.outline-quota-title:not([hidden])')) U.modal.close();
    if (activeFieldReview && !activeFieldReview() && document.querySelector('#sets.outline-field-review:not([hidden])')) U.modal.close();
    if (!workspaceReady || !owner || U.session.changing) {
      durableCount = 0;
      saveMsg();
      return;
    }
    return U.store.readOutlineDrafts().then(function (rows) {
      if (!U.store.workspaceCurrent() || scan !== recoveryScan || !sameOwner(owner, outlineOwner()) || U.session.changing) return;
      var count = rows.filter(function (row) { return sameOwner(row.owner, owner); }).length;
      if (count !== durableCount) { durableCount = count; saveMsg(); }
      if (recoveryDialog && recoveryDialog.recoveryKey && !memoryDrafts.has(recoveryDialog.recoveryKey) &&
          !rows.some(function (r) { return r.key === recoveryDialog.recoveryKey && sameOwner(r.owner, owner); })) clearRecoveryDialog();
      // An identified account switch removes the old account's copies. A missing
      // identity (including renewal in progress) must not delete another copy.
      if (rows.some(function (row) { return switchedAccount(row.owner, owner); })) return U.store.removeOutlineDrafts(function (row) {
        return !U.session.changing && sameOwner(owner, outlineOwner()) && switchedAccount(row.owner, owner);
      }, true);
    }).catch(function () { /* No readable copy is advertised when IndexedDB cannot confirm it. */
      if (scan === recoveryScan) { durableCount = 0; saveMsg(); }
    });
  }
  function forgetMemoryDraft(key, update) {
    var entry = memoryDrafts.get(key);
    if (!entry) return;
    memoryDrafts.delete(key);
    entry.drop();
    var lane = failures.get(entry.lane);
    if (lane && !lane.running) {
      var wasFirst = lane.jobs[0] === entry.job;
      lane.jobs = lane.jobs.filter(function (job) { return job !== entry.job; });
      if (!lane.jobs.length) failures.delete(entry.lane);
      else if (wasFirst) { lane.review = null; lane.note = ''; }
    }
    if (update) {
      entry.redact(false);
      saveMsg();
    }
  }
  function sameDraftAfterRead(expected, rows) { return rows.some(function (row) { return sameDraft(expected, row); }); }
  async function keepRejectedText(job, key) {
    var entry = job.outlineText;
    if (!entry || entry.keeping || entry.kept || (!entry.draft.owner && !entry.visible())) return;
    if (entry.draft.owner && !allowedDraft(entry.draft)) return;
    entry.lane = key; entry.job = job;
    memoryDrafts.set(entry.draft.key, entry);
    entry.keeping = true;
    saveMsg();
    try {
      if (!allowedDraft(entry.draft)) return;
      await U.store.keepOutlineDraft(entry.draft, function () {
        return !U.session.changing && allowedDraft(entry.draft);
      });
      entry.kept = true;  // keepOutlineDraft resolves only after strict transaction completion.
      await changedDrafts();
    } catch (e) { /* Quota may refuse the recovery transaction too. Leave the text in the original tab. */ }
    finally { entry.keeping = false; saveMsg(); }
  }
  function recoveryButton(text, operation, primary) {
    var button = U.el('button', text, 'ubtn' + (primary ? ' pri' : ''));
    button.type = 'button'; button.onclick = operation;
    return button;
  }
  function openRecoveryDialog(title, body, canShow, key) {
    U.modal.open(title, body, { cls: 'outline-recovery reference-title-review', onClose: function () {
      if (recoveryDialog === body) recoveryDialog = null;
    } });
    body.canShow = canShow;
    body.recoveryKey = key;
    recoveryDialog = body;
  }
  async function availableRecovery() {
    var owner = outlineOwner(), rows = [];
    try { if (owner) rows = await U.store.readOutlineDrafts(); } catch (e) { /* Memory copy remains available in its tab. */ }
    if (U.session.changing || (owner && !sameOwner(owner, outlineOwner()))) return [];
    var eligible = new Map();
    rows.forEach(function (row) { if (sameOwner(row.owner, owner)) eligible.set(row.key, { draft: row, durable: true }); });
    memoryDrafts.forEach(function (entry, key) {
      if (!entry.kept && !eligible.has(key) && (sameOwner(entry.draft.owner, outlineOwner()) || (!entry.draft.owner && entry.visible() && U.session.signedIn()))) {
        eligible.set(key, { draft: entry.draft, durable: false });
      }
    });
    return Array.from(eligible.values()).reverse();
  }
  function itemDraft(draft) { return draft.kind === 'item-title' || draft.kind === 'copy-item-field'; }
  function copyOnlyDraft(draft) { return draft.kind === 'copy-item-field' || draft.kind === 'copy-outline-text'; }
  async function reviewRecovery() {
    var owner = outlineOwner(), ephemeral = titleAccountSnapshot();
    var choices = await availableRecovery();
    function canShow() {
      return !U.session.changing && (owner ? sameOwner(owner, outlineOwner()) : ephemeral && ephemeral === titleAccountSnapshot());
    }
    if (!canShow() || !choices.length) { syncRecovery(true); return; }
    var body = U.el('div', null, 'outline-recovery-list');
    body.appendChild(U.el('p', 'Review each edit before restoring, copying or discarding it.', 'ptext'));
    choices.forEach(function (choice) {
      var excerpt = choice.draft.text.trim().slice(0, 72) || '(empty text)';
      body.appendChild(recoveryButton(excerpt, function () { previewRecovery(choice.draft.key); }));
    });
    var itemEdits = choices.filter(function (choice) { return itemDraft(choice.draft); }).length;
    openRecoveryDialog(!itemEdits ? 'Review unsaved Outline text' : itemEdits === choices.length ? 'Review unsaved Item edits' : 'Review unsaved text', body, canShow);
  }
  async function previewRecovery(key) {
    var item = (await availableRecovery()).find(function (choice) { return choice.draft.key === key; });
    if (!item) { clearRecoveryDialog(); syncRecovery(true); return; }
    var draft = item.draft, current;
    try {
      var text = copyOnlyDraft(draft) ? null : await U.data.read(U.tree.path(draft.id));
      var parsed = text !== null && U.tree.parse({ path: U.tree.path(draft.id), content: text });
      current = parsed && parsed.node;
    } catch (e) { /* Cannot check the line: copy only. */ }
    function mayUse() {
      var live = memoryDrafts.get(key);
      return !U.session.changing && (allowedDraft(draft) || (!draft.owner && live && live.visible() && U.session.signedIn()));
    }
    if (!mayUse()) return;
    var available = !!current && !current.deleted, title = available ? current.title : null;
    var copyOnly = copyOnlyDraft(draft);
    var canRestore = !copyOnly && available && (title === draft.from || title === draft.text) && !!draft.owner;
    var body = U.el('div'), controls = U.el('div', null, 'bar'), status = U.el('p', '', 'ptext');
    status.setAttribute('role', 'status');
    var field = U.el('textarea', null, 'outline-recovery-text');
    field.setAttribute('aria-label', itemDraft(draft) ? 'Unsaved Item text' : 'Unsaved Outline text'); field.readOnly = true; field.dir = 'auto'; field.value = draft.text;
    var detail = U.el('p', '', 'ptext');
    if (copyOnly) detail.append('Copy-only recovery for ', U.el('bdi', draft.label), '. It will not change anything saved.');
    else detail.textContent = available ? 'Saved text: ' + (title || '(empty text)') : 'The saved line is not available.';
    body.append(U.el('p', item.durable ? 'A copy is saved on this browser only.' : 'No recovery copy is confirmed. Keep this tab open and copy the text to a safe place.', 'ptext'),
      detail, field,
      U.el('p', available && !canRestore && draft.owner ? 'The saved text has changed. Restore will not replace it. Copy your text to keep it.' : '', 'ptext'),
      status, controls);
    controls.appendChild(recoveryButton('Copy text', async function () {
      if (!mayUse()) { clearRecoveryDialog(); return; }
      try {
        if (!navigator.clipboard) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(draft.text);
        status.textContent = 'Copied. Paste into a safe place before leaving.';
      } catch (e) {
        if (!mayUse()) return;
        field.focus(); field.select();
        status.textContent = 'Text selected. Copy it using your browser or keyboard, then paste it into a safe place.';
      }
    }));
    function changingDraft() {
      var entry = memoryDrafts.get(key), lane = entry && failures.get(entry.lane);
      return entry && (entry.keeping || (lane && lane.running));
    }
    function completed() {
      clearRecoveryDialog(); forgetMemoryDraft(key, true); changedDrafts();
      if (!failures.size) U.refresh();
    }
    controls.appendChild(recoveryButton('Discard text', async function () {
      if (!mayUse() || changingDraft()) return;
      try {
        if (item.durable) {
          if (!await U.store.removeOutlineDrafts(function (row) { return mayUse() && sameDraft(draft, row); }, true)) throw new Error('Recovery copy changed');
        }
        completed();
      } catch (e) { status.textContent = 'Discard could not be confirmed. Reopen the review and try again.'; }
    }));
    if (canRestore) controls.appendChild(recoveryButton(!item.durable ? 'Retry saving' : title === draft.text ? 'Finish recovery' : 'Restore text', async function () {
      if (!mayUse() || changingDraft()) return;
      try {
        var removal = item.durable ? { key: key, check: function (row) { return mayUse() && sameDraft(draft, row); } } : null;
        var saved = await U.tree.restoreOutlineTitle(draft.id, function (latest) {
          if (!mayUse() || latest.deleted || latest.title !== title) throw new Error('The saved line changed.');
          if (latest.title !== draft.text) return { title: draft.text };
        }, removal);
        if (!saved) throw new Error('The saved line is unavailable.');
        completed();
      } catch (e) {
        status.textContent = 'Not restored. The saved text may have changed or storage may still be full. Copy your text or review again before retrying.';
      }
    }, true));
    openRecoveryDialog(itemDraft(draft) ? 'Preview unsaved Item text' : 'Preview unsaved Outline text', body, mayUse, key);
  }
  if (draftChannel) draftChannel.onmessage = function () { clearRecoveryDialog(); syncRecovery(true); };
  addEventListener('storage', function (e) {
    if (!e.key || /^ultima\.(dbx|od)\.(token|account)$/.test(e.key)) syncRecovery(true);
  });
  addEventListener('focus', function () { syncRecovery(true); });
  addEventListener('pageshow', function () { syncRecovery(true); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) syncRecovery(true); });

  function warnBeforeLeavingQuota(e) {
    e.preventDefault();
    e.returnValue = true;
  }
  function syncQuotaLeaveGuard() {
    var needed = Array.from(failures.values()).some(function (lane) {
      return lane.jobs.some(function (job) {
        return quotaRejected.has(job) || (itemConflictRejected.has(job) && !job.outlineText.kept);
      });
    });
    if (needed === quotaLeaveGuard) return;
    quotaLeaveGuard = needed;
    if (needed) window.addEventListener('beforeunload', warnBeforeLeavingQuota);
    else window.removeEventListener('beforeunload', warnBeforeLeavingQuota);
  }
  function copyOnlyLane(lane) {
    var job = lane.jobs[0];
    return !!job && !!job.outlineText && job.outlineText.draft.kind === 'copy-item-field' &&
      (quotaRejected.has(job) || itemConflictRejected.has(job));
  }
  function saveMsg() {
    syncQuotaLeaveGuard();
    var m = document.getElementById('savemsg');
    var canReviewText = !!durableCount || Array.from(memoryDrafts.values()).some(function (entry) {
      return allowedDraft(entry.draft) || (!entry.draft.owner && entry.visible() && U.session.signedIn());
    });
    if (!failures.size && !canReviewText) { if (m) m.remove(); return; }
    if (!m) {
      m = U.el('div', null, 'upd');
      m.id = 'savemsg';
      m.setAttribute('role', 'status');
      document.body.appendChild(m);
    }
    var count = 0, ready = false, note = '', reviewing = false, itemConflict = false;
    failures.forEach(function (lane) {
      count += lane.jobs.length;
      reviewing = reviewing || lane.reviewing;
      ready = ready || (!lane.running && !lane.review && !copyOnlyLane(lane));
      if (lane.note) note = lane.note;
      if (itemConflictRejected.has(lane.jobs[0])) itemConflict = true;
    });
    m.classList.toggle('item-conflict-copy', itemConflict);
    m.hidden = !!reviewing;
    if (reviewing) return;
    m.textContent = '';
    m.appendChild(U.el('span', note || (quotaLeaveGuard ? (!ready && canReviewText ? 'Browser storage is full. Review and copy your unsaved text before leaving.' : 'Browser storage is full. Stay on this tab, copy your changes or free space and retry.') :
      count ? count + (count === 1 ? ' change not saved.' : ' changes not saved.') : 'Unsaved text found on this browser.')));
    if (canReviewText) {
      var recovery = recoveryButton('Review text', reviewRecovery);
      recovery.classList.add('recovery-trigger');
      m.appendChild(recovery);
    }
    if (ready) {
      var b = U.el('button', 'Retry');
      b.type = 'button';
      b.addEventListener('click', function () {
        failures.forEach(function (lane, key) {
          if (!lane.running && !lane.review && !copyOnlyLane(lane)) restartLane(key, lane);
        });
        saveMsg();
      });
      m.appendChild(b);
    }
    failures.forEach(function (lane, key) {
      if (lane.running || !lane.review) return;
      var label = lane.review.label || 'Review title';
      var btn = U.el('button', label);
      btn.type = 'button';
      btn.onclick = async function () {
        lane.running = lane.reviewing = true; saveMsg();
        var resume;
        try { resume = await lane.review(); }
        catch (e) { lane.note = 'Could not check the saved change. Try ' + label + ' again.'; }
        lane.running = lane.reviewing = false;
        if (!resume) { saveMsg(); return; }
        if (resume === 'cancel') {
          var droppedJob = lane.jobs.shift(), dropped = droppedJob.inlineField;
          if (droppedJob.outlineText) memoryDrafts.delete(droppedJob.outlineText.draft.key);
          if (!droppedJob.preserveQueued && dropped !== undefined) lane.jobs = lane.jobs.filter(function (job) { return job.inlineField !== dropped; });
          if (!lane.jobs.length && lane.review.reconcilesOnCancel) {
            failures.delete(key);
            saveMsg();
            return;
          }
        }
        lane.review = null;
        restartLane(key, lane);
        saveMsg();
      };
      m.appendChild(btn);
      var review = lane.review;
      if (review.auto && !review.offered) setTimeout(function () {
        if (lane.review !== review || lane.running || review.offered || U.session.changing || U.modal.isOpen() || !review.auto()) return;
        review.offered = true;
        btn.click();
      }, 0);
    });
  }

  async function recordLaneError(lane, job, key) {
    var err = lastSaveError;
    lane.note = err && (err.kind === 'format' || err.kind === 'inline-field-state') ? err.message : '';
    lane.review = err && err.review;
    if (err && err.keepItemConflict && job.outlineText && job.outlineText.draft.kind === 'copy-item-field') {
      // Keep the exact rejected values for review, never for replay. A freshly
      // opened editor can save from a new baseline without waiting on this lane.
      failures.delete(key);
      var otherJobs = [];
      for (var itemJob of lane.jobs) {
        if (!itemJob.outlineText || itemJob.outlineText.draft.kind !== 'copy-item-field') { otherJobs.push(itemJob); continue; }
        var itemKey = itemJob.outlineText.draft.key;
        itemConflictRejected.add(itemJob);
        itemJob.outlineText.reviewDetached = true;
        failures.set(itemKey, { jobs: [itemJob], running: false,
          note: 'The saved field changed. Review your unsaved edit, or reopen the Item to make a fresh change.' });
        await keepRejectedText(itemJob, itemKey);
      }
      if (otherJobs.length) failures.set(key, { jobs: otherJobs, running: false });
      return;
    }
    if (err && err.name === 'QuotaExceededError') {
      if (job.outlineText && job.outlineText.draft.kind === 'copy-item-field') {
        // Recovery copies are never queued for replay, including older edits
        // that were already waiting behind the failed write.
        failures.delete(key);
        for (var pending of lane.jobs) {
          var copyKey = pending.outlineText.draft.key;
          quotaRejected.add(pending);
          failures.set(copyKey, { jobs: [pending], running: false });
          await keepRejectedText(pending, copyKey);
        }
        return;
      }
      quotaRejected.add(job);
      saveMsg();
      await keepRejectedText(job, key);
    }
  }
  function restartLane(key, lane) {
    lane.running = true;
    append(async function () {
      try {
        while (lane.jobs.length) {
          if (!await trySave(lane.jobs[0])) { await recordLaneError(lane, lane.jobs[0], key); return; }
          lane.jobs.shift();
        }
        failures.delete(key);
        if (!failures.size && !document.activeElement?.matches('input, textarea, [contenteditable=true]')) U.refresh();
      } finally { lane.running = false; saveMsg(); }
    });
  }

  function append(fn) {
    var work = queue.then(fn);
    queue = work.catch(function (e) { console.error(e); });
    return work;
  }
  var lastSaveError = null;
  async function trySave(fn) {
    for (var i = 1; i <= 3; i++) {
      try { await fn(); lastSaveError = null; return true; }
      catch (e) {
        console.error(e);
        lastSaveError = e;
        if (e && (e.kind === 'format' || e.kind === 'inline-field-state' ||
            (fn.outlineText && e.name === 'QuotaExceededError'))) return false;   /* review, or capture a quota rejection now */
      }
      if (i < 3) await new Promise(function (r) { setTimeout(r, 800 * i); });
    }
    return false;
  }
  function saveTask(key, fn, retryPending) {
    return append(async function () {
      var lane = failures.get(key);
      /* A fresh date edit is an explicit retry. Drain in order so an older
         failed edit cannot run after the newer one or affect a different page. */
      if (lane && retryPending && !lane.running && !lane.review) {
        while (lane.jobs.length && await trySave(lane.jobs[0])) lane.jobs.shift();
        if (lane.jobs.length) await recordLaneError(lane, lane.jobs[0], key);
        if (failures.get(key) !== lane) lane = null;
        else if (!lane.jobs.length) { failures.delete(key); saveMsg(); lane = null; }
      }
      if (!lane && await trySave(fn)) return true;
      if (!lane) {
        lane = { jobs: [fn], running: false }; failures.set(key, lane);
        await recordLaneError(lane, fn, key);
      } else {
        lane.jobs.push(fn);
        if (fn.outlineText && lane.jobs.some(function (job) { return quotaRejected.has(job); })) {
          quotaRejected.add(fn);
          await keepRejectedText(fn, key);
        }
      }
      saveMsg();
      return false;
    });
  }
  /* Title writes compare against the editor's displayed baseline within the
     same transaction as the write. Normal actions on other fields stay in
     their own save lane. Consecutive edits from this editor can follow its
     own confirmed title write without treating it as another tab's change. */
  function titleAccountSnapshot() {
    if (!U.session.signedIn()) return null;
    return JSON.stringify(U.session.active().map(function (r) {
      var who = r.auth.identity && r.auth.identity();
      return [r.id, who && (who.id || who.email) || localStorage.getItem('ultima.' + r.id + '.token')];
    }).sort());
  }
  /* UI-only: keep the English labels outside each user title's direction. */
  function titleReviewDetails(current, pending, extra) {
    var detail = document.createDocumentFragment();
    if (!current) {
      detail.append('This line is no longer available.');
      return detail;
    }
    function pair(label, value) {
      if (detail.childNodes.length) detail.append('\n');
      var line = U.el('span', label + ': ', 'review-title-line');
      var text = U.el('bdi', value || '(untitled)', 'review-title-value');
      text.dir = 'auto'; line.appendChild(text); detail.appendChild(line);
    }
    pair('Saved title', current.title);
    pair('Your pending title', pending);
    if (extra && extra.tag) pair('Tag to create', extra.tag);
    if (extra && extra.recording) {
      detail.append('\n', U.el('span', 'Your recording is already saved on this line.', 'review-title-note'));
    }
    return detail;
  }
  function saveDirectTitle(state, id, original, pending, onResolved, visible, outline) {
    var prior = state.tail;
    if (prior && prior.pending === pending) return prior.promise;
    if (!prior && original === pending) return Promise.resolve(true);
    var credentials = titleAccountSnapshot(), job = state.tail = { pending: pending }, reviewed;
    var draft = outline && (outline.owner || (credentials && outline.session === credentials)) && { key: U.tree.rid(), id: id, owner: outline.owner, from: original, text: pending };
    if (draft && outline.item) draft.kind = 'item-title';
    function sameSession() {
      return draft && draft.owner ? allowedDraft(draft) : !!credentials && titleAccountSnapshot() === credentials;
    }
    function finish(value, committed) {
      job.committed = committed;
      if (state.tail === job) state.tail = null;
      onResolved(value, pending);
    }
    async function review() {
      if (!sameSession()) { finish(original, false); return 'cancel'; }
      var current = (await U.tree.load()).get(id), present = !!current;
      if (!sameSession()) { finish(original, false); return 'cancel'; }
      var choice = [{ label: 'Cancel and reopen', value: 'cancel' }];
      if (present && !quotaRejected.has(writeTitle)) choice.push({ label: 'Keep saved title', value: 'keep', primary: true });
      var detail = titleReviewDetails(present && current, pending);
      var failedQuota = draft && quotaRejected.has(writeTitle);
      if (failedQuota) quotaTitleReview = sameSession;
      var answer = await U.modal.ask('Review title', detail, choice, 'cancel',
        'inline-field-review reference-title-review' + (failedQuota ? ' outline-quota-title' : ''));
      if (failedQuota) quotaTitleReview = null;
      if (!answer) return;
      if (answer === 'keep' && present) {
        var again = await U.modal.ask('Apply your pending title?', detail, [
          { label: 'Keep saved title', value: 'cancel' }, { label: 'Apply pending title', value: 'apply', primary: true }
        ], 'cancel', 'inline-field-review reference-title-review');
        if (again === 'apply') { reviewed = current.title; return 'retry'; }
      }
      var latest = sameSession() && (await U.tree.load()).get(id);
      finish(latest ? latest.title : original, false);
      return 'cancel';
    }
    review.auto = visible;
    async function writeTitle() {
      if (!sameSession()) throw inlineStateError('The account changed. Reopen the line to edit the title.', review);
      var from = reviewed !== undefined ? reviewed : prior && prior.committed ? prior.pending : original;
      var kept = draft && writeTitle.outlineText.kept;
      function edit(latest) {
        if (!sameSession()) throw inlineStateError('The account changed. Reopen the line to edit the title.', review);
        // A soft-deleted line still exists; saving its title must not restore it.
        if (draft && quotaRejected.has(writeTitle) && latest.deleted) throw inlineStateError('This line is no longer available.', review);
        if (latest.title === pending) return;
        if (latest.title !== from) throw inlineStateError('The title changed in another tab. Your title was not saved.', review);
        if (draft && !kept && !memoryDrafts.has(draft.key)) draft.from = from;
        return { title: pending };
      }
      var saved = kept ? await U.tree.restoreOutlineTitle(id, edit, { key: draft.key, check: function (row) {
        if (!sameDraft(draft, row)) throw inlineStateError('This recovery copy is no longer available.', review);
        return true;
      } }) : await U.tree.change(id, edit);
      if (!saved) throw inlineStateError('This line is no longer available.', review);
      if (draft) memoryDrafts.delete(draft.key);
      if (kept) changedDrafts();
      finish(saved.title, true);
    }
    if (draft) writeTitle.outlineText = {
      draft: draft, visible: function () { return visible() && sameSession(); },
      redact: function (accountChanged) { outline.redact(pending, accountChanged); },
      drop: function () { if (state.tail === job) state.tail = null; }
    };
    job.promise = saveTask(state, writeTitle);
    return job.promise;
  }

  function itemRecoveryContext() {
    var owner = outlineOwner();
    return { owner: owner, session: owner ? null : titleAccountSnapshot() };
  }
  function itemRecoveryCurrent(binding) {
    return !U.session.changing && (binding.owner ? sameOwner(binding.owner, outlineOwner()) :
      !!binding.session && binding.session === titleAccountSnapshot());
  }
  function checkItemRecoveryAccount(binding) {
    if (!itemRecoveryCurrent(binding)) {
      var error = new Error('The account changed. Reopen the Item before editing.');
      error.kind = 'inline-field-state'; throw error;
    }
  }
  function itemCopyEntry(binding, field, key, kind) {
    // Legacy versions can read this copy, but any matching stored title would
    // already equal the copied text, so their recovery cannot write a title.
    var entry = {
      draft: { key: key, id: '', owner: binding.owner, from: null, text: field.text, kind: kind || 'copy-item-field', label: field.label },
      visible: function () { return itemRecoveryCurrent(binding) && (entry.reviewDetached || field.visible()); },
      redact: field.redact,
      drop: function () {}
    };
    return entry;
  }
  function saveCopyableItemField(binding, field, write) {
    if (!itemRecoveryCurrent(binding)) return Promise.resolve(false);
    function check() { checkItemRecoveryAccount(binding); }
    function run() { check(); return write(check); }
    var key = U.tree.rid();
    run.outlineText = itemCopyEntry(binding, field, key);
    return saveTask(field.lane || key, run, field.retry);
  }
  function keepItemCopyAfterQuota(binding, field, refusal) {
    if (!refusal || refusal.name !== 'QuotaExceededError' || !itemRecoveryCurrent(binding)) return Promise.resolve(false);
    return append(async function () {
      if (!itemRecoveryCurrent(binding)) return false;
      var key = U.tree.rid();
      function neverRetry() { throw refusal; }
      neverRetry.outlineText = itemCopyEntry(binding, field, key);
      failures.set(key, { jobs: [neverRetry], running: false });
      quotaRejected.add(neverRetry);
      await keepRejectedText(neverRetry, key);
      return true;
    });
  }

  async function flushAndCheck(allowRecovery) {
    flushCurrent();
    var last;
    do { last = queue; await last; } while (last !== queue);
    if (unsavedSplitText.size) return false;
    if (!failures.size) return true;
    if (!allowRecovery) return false;
    var rows;
    try { rows = await U.store.readOutlineDrafts(); } catch (e) { return false; }
    return Array.from(failures.values()).every(function (lane) {
      return lane.jobs.every(function (job) {
        return job.outlineText && job.outlineText.kept && sameDraftAfterRead(job.outlineText.draft, rows);
      });
    });
  }
  P.bg = function (fn, key) {
    return saveTask(key === undefined ? this : key, fn);
  };

  /* Reassigning a draft is a separate choice. Never let a missing tab silently
     become the view's first tab, even when the original flavor was a block. */
  function reviewHomeDraft(n, check, approve, fromParent) {
    async function review() {
      check();
      var tabs = await U.home.load();
      check();
      var distinct = tabs.filter(function (tab) {
        return tabs.filter(function (other) { return other.name === tab.name; }).length === 1;
      });
      var detail = document.createDocumentFragment();
      detail.append(document.createTextNode(distinct.length ? (fromParent ? 'The parent page is no longer available. Choose a current Home tab to keep this draft. Keep this browser tab open until it saves.' :
        'This draft is not saved. Choose a current Home tab. Keep this browser tab open until it saves.') :
        'No current Home tab can be identified by a unique name. Keep this browser tab open and give the tabs distinct names in Settings before trying again.'));
      if (n.title) {
        var label = el('bdi', n.title);
        if ((n.img || n.cloud) && U.cloudUI && U.cloudUI.fileName) U.cloudUI.fileName(label, n.title);
        detail.append(document.createElement('br'), label);
      }
      var choices = distinct.map(function (tab, i) { return { label: tab.name, value: i, userLabel: true }; });
      choices.push({ label: 'Keep draft here', value: null });
      var picked = await U.modal.ask('Choose where to save the draft', detail, choices, null, 'inline-field-review');
      check();
      if (picked === null || !distinct[picked]) return;
      approve(distinct[picked]);
      return 'retry';
    }
    review.label = 'Review Home destination';
    return review;
  }

  /* Save some fields of a line. A line that was never saved is written in full the first time. */
  P.save = function (id, fields, homeComposer, media) {
    var n = this.nodes[id];
    if (!n) return;
    var patch = {}, firstWrite = !!n._new;
    if (firstWrite) { fields = ['title', 'parent', 'order', 'cb', 't', 'ref', 'url', 'img', 'fl', 'a', 'cloud', 'plain', 'tab']; delete n._new; }
    fields.forEach(function (k) { if (n[k] !== undefined) patch[k] = structuredClone(n[k]); });
    var me = this, binding = { owner: me.recoveryOwner, session: me.recoverySession };
    var homeLine = firstWrite && !patch.parent && typeof patch.tab === 'string' && patch.tab !== 'tasks';
    var childLine = firstWrite && !!patch.parent, reviewedName = me.opts && me.opts.dockComposer ? me.opts.tabName : undefined;
    function check() { checkItemRecoveryAccount(binding); }
    var review = (homeLine || childLine) && !homeComposer && reviewHomeDraft(n, check, function (t) {
      patch.parent = null; patch.tab = t.id === 'nd' ? '' : t.id;
      reviewedName = t.name; homeLine = true;
    }, childLine);
    var protect = (firstWrite || n._storedTitle === undefined) && typeof patch.title === 'string' && !!patch.title && itemRecoveryCurrent(binding);
    async function write() {
      if (protect || homeLine || childLine) check();
      var saved;
      function checkHome(record) { U.home.checkComposerTab(record, patch.tab, reviewedName); }
      try {
        saved = await (firstWrite ? U.tree.createFromDraft(id, patch, protect || homeLine || childLine ? check : null, homeLine && checkHome, media, childLine && !homeLine) : U.tree.patch(id, patch, protect ? check : null));
      } catch (e) {
        if (e.kind !== 'home-composer-stale' && e.kind !== 'parent-composer-stale') throw e;
        if (review) throw inlineStateError(e.message + ' The draft was not saved.', review);
        if (!homeComposer) throw e;
        delete me.nodes[id]; homeComposer(e.message); return;
      }
      if (homeLine && saved) { n.tab = saved.tab; n.parent = saved.parent; }
      if (saved && patch.title !== undefined) {
        n._storedTitle = saved.title;
        if (n.title === saved.title) unsavedSplitText.delete(n);
      }
      var entry = write.outlineText;
      if (entry && memoryDrafts.has(entry.draft.key)) {
        memoryDrafts.delete(entry.draft.key);
        if (entry.kept) {
          try { await U.store.removeOutlineDrafts(function (row) { return sameDraft(entry.draft, row); }, true); }
          catch (e) { /* A confirmed write must not be treated as a failed create. */ }
          changedDrafts();
        }
      }
    }
    if (protect) write.outlineText = itemCopyEntry(binding, {
      label: 'new Outline line', text: patch.title,
      visible: function () { return outlineVisible(me); },
      redact: function (accountChanged) {
        var ta = me.taOf(id);
        if (accountChanged || n.title === patch.title) n.title = n._storedTitle || '';
        if (ta && (accountChanged || ta.value === patch.title)) {
          ta.value = n._storedTitle || ''; ta.parentNode.setAttribute('data-v', ta.value + ' ');
        }
      }
    }, U.tree.rid(), 'copy-outline-text');
    return this.bg(write, id);
  };

  P.savePlainTitle = function (id) {
    var n = this.nodes[id], me = this;
    if (!n) return;
    // A locally created draft may not have finished its first write yet.
    if (n._new || n._storedTitle === undefined) return this.save(id, ['title']);
    var state = n._directTitle || (n._directTitle = {});
    return saveDirectTitle(state, id, n._storedTitle, n.title, function (saved, pending) {
      n._storedTitle = saved;
      if (n.title !== pending) return;
      n.title = saved;
      unsavedSplitText.delete(n);
      var ta = me.taOf(id);
      if (ta && ta.value === pending && ta.value !== saved) {
        ta.value = saved;
        ta.parentNode.setAttribute('data-v', saved + ' ');
      }
    }, function () { return outlineVisible(me); }, {
      owner: me.recoveryOwner, session: me.recoverySession,
      redact: function (pending, accountChanged) {
        var ta = me.taOf(id);
        if (accountChanged || n.title === pending) n.title = n._storedTitle;
        if (ta && (accountChanged || ta.value === pending)) {
          ta.value = n._storedTitle; ta.parentNode.setAttribute('data-v', ta.value + ' ');
        }
      }
    });
  };

  P.flush = function (id) {
    /* A still-open tag menu holds provisional text. Keep the timer entry
       until a tag is chosen or the literal text is left in the editor. */
    if (this.menu && this.menu.kind === 'hash' && this.menu.id === id && this.nodes[id] && !this.nodes[id]._new) return;
    if (this.timers[id]) {
      clearTimeout(this.timers[id]);
      delete this.timers[id];
      var n = this.nodes[id];
      if (n && !n._pendingBlock && !(this.menu && this.menu.kind === 'slash' && this.menu.id === id) && (n.title !== '' || !n._new)) this.savePlainTitle(id);
    }
  };
  P.flushAll = function () { for (var id in this.timers) this.flush(id); };

  /* Desktop Home shows an editor for new slash blocks, not a second copy of saved lines. */
  P.hideSavedHomeBlock = async function (n) {
    if (!n._homeBlock || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    this.flush(n.id);
    await queue;
    var row = this.rowOf(n.id), item = row && row.parentNode;
    if (n._fromBar || n._pendingBlock || failures.has(n.id) || (item && item.contains(document.activeElement))) return;
    delete n._homeBlock;
    if (item) {
      if (this.opts && this.opts.compactHome) item.remove();
      else item.classList.remove('home-block-line');
      this.connect();
    }
  };

  /* ---------- tree reads on the in-memory nodes ---------- */
  P.kids = function (parent) {
    var p = parent || null, idx = this._kidx;
    var out;
    if (idx) out = (idx[p] || []).slice();   /* while a page is drawn, children come from one index built once */
    else {
      out = [];
      var nodes = this.nodes;
      for (var id in nodes) {
        var n = nodes[id];
        if (n.parent === p && !n.deleted && !n._recovered) out.push(n);
      }
      out.sort(U.tree.byOrder);
    }
    /* a Home tab page shows only the root lines that belong to its tab ('' belongs to Not defined) */
    if (p === null && this.opts && this.opts.tab != null) {
      var tid = this.opts.tab, tabs = this.opts.homeTabs, locations = tabs && U.tree.locationIndex(tabs);
      out = out.filter(function (n) {
        if (n.tab === 'tasks') return tid === 'tasks';   /* captures live in the Tasks hub, not in a stored tab */
        var tab = locations && locations.homePlacement(n.tab);
        return (tab ? tab.id === 'nd' ? '' : tab.id : n.tab || '') === tid;
      });
    }
    return out;
  };
  P.indexKids = function () {
    var idx = {}, nodes = this.nodes;
    for (var id in nodes) {
      var n = nodes[id];
      if (n.deleted || n._recovered) continue;
      (idx[n.parent || null] || (idx[n.parent || null] = [])).push(n);
    }
    for (var k in idx) idx[k].sort(U.tree.byOrder);
    return idx;
  };
  P.inSubtree = function (id, ancestor) {
    var n = this.nodes[id], g = 0;
    while (n && g++ < 1000) { if (n.id === ancestor) return true; n = n.parent && this.nodes[n.parent]; }
    return false;
  };
  P.tagsOf = function (id) {
    var d = this.tdata[id], out = [], me = this;
    if (!d) return out;
    d.tags.forEach(function (t) { if (me.defs[t]) out.push(me.defs[t]); });
    return out;
  };
  P.isTask = function (id) { return this.tagsOf(id).some(function (d) { return d.task; }); };
  P.hasCheckbox = function (n) { return n.cb > 0 || this.isTask(n.id); };

  /* Filled fields of a line: tag template values and the fields typed on the line. */
  P.fieldRows = function (n) {
    var rows = [], me = this;
    this.tagsOf(n.id).forEach(function (def) {
      var vals = (me.tdata[n.id].values || {})[def.id] || {};
      def.fields.forEach(function (f) {
        var v = vals[f.id];
        if (v == null || v === '' || v === false || f.type === 'file') return;
        rows.push({ type: f.type, name: f.name, def: f, value: v, tag: def.id });
      });
    });
    (n.fl || []).forEach(function (f) { rows.push({ type: f.type, name: f.name, value: f.value, inline: f.id, always: true }); });
    return rows;
  };

  /* Order number that puts a node right after `after` (null = first) among the children of `parent`. */
  P.orderAfter = function (parent, after, excludeId, noReindex) {
    var sibs = this.kids(parent).filter(function (s) { return s.id !== excludeId; });
    var i = after ? sibs.findIndex(function (s) { return s.id === after; }) : -1;
    var a = i >= 0 ? sibs[i].order : null, b = i + 1 < sibs.length ? sibs[i + 1].order : null;
    if (a != null && b != null && b - a < 1e-7) {
      if (noReindex) {
        var middle = a + (b - a) / 2;
        return a < middle && middle < b ? middle : NaN;
      }
      var me = this;
      sibs.forEach(function (s, k) { if (s.order !== k) { s.order = k; me.save(s.id, ['order']); } });
      return this.orderAfter(parent, after, excludeId);
    }
    if (a == null && b == null) return 0;
    if (a == null) return b - 1;
    if (b == null) return a + 1;
    return (a + b) / 2;
  };

  /* ---------- drawing ---------- */

  /* Count the actual sibling run before applying any compact-view filter. */
  P.appendItems = function (host, siblings, visible) {
    var me = this, ordinal = 0;
    siblings.forEach(function (n) {
      ordinal = U.outlineListRules.next(ordinal, n.t);
      if (!visible || visible(n)) host.appendChild(me.item(n, ordinal));
    });
  };
  P.draw = function (focus) {
    var me = this, host = this.host, active = document.activeElement, spec = focus;
    if (!spec && active && active.classList && active.classList.contains('ltxt') && host.contains(active) && active.dataset.id) {
      spec = { id: active.dataset.id, pos: active.selectionStart };
    }
    this.closeMenu();
    host.textContent = '';
    var wrap = el('div', null, 'outline');
    this.wrap = wrap;
    this._kidx = this.indexKids();
    try {
      var rows = this.kids(this.root);
      /* Keep the real sibling model for numbering, order and destinations. Only slash
         block editors belong in compact Home's DOM. A full tab renders all. */
      this.appendItems(wrap, rows, this.opts && this.opts.compactHome ? function (n) { return n._homeBlock; } : null);
    } finally { this._kidx = null; }
    host.appendChild(wrap);
    this.connect();
    if (this.ro) this.ro.disconnect();
    if (window.ResizeObserver) { this.ro = new ResizeObserver(function () { if (wrap.offsetWidth + 'x' + wrap.offsetHeight !== me._cs) me.connect(); }); this.ro.observe(wrap); }
    if (spec) this.focusLine(spec.id, spec.pos);
    if (this.sel) { var r = this.rowOf(this.sel); if (r) r.classList.add('sel'); }
    if (U.select && U.select.place) U.select.place();   /* the inline select bar rides along with the redrawn rows */
  };

  /* One row changed (check, fold, tag, field): rebuild only that row's subtree in place instead of the whole
     page. The connectors are redone only when the page size actually moved. Falls back to a full draw when the
     row is not on screen. */
  P.redrawRow = function (id) {
    var n = this.nodes[id], old = id ? this.host.querySelector('.oitem[data-id="' + id + '"]') : null;
    if (!n || !old || !this.wrap || !this.wrap.isConnected) { this.draw(); return; }
    var active = document.activeElement, spec = null;
    if (active && old.contains(active) && active.classList && active.classList.contains('ltxt') && active.dataset.id) {
      spec = { id: active.dataset.id, pos: active.selectionStart };
    }
    this.closeMenu();
    this._kidx = this.indexKids();
    try {
      var ordinal = n.t === 'ol' ? U.outlineListRules.forRow(this.kids(n.parent), n) : 0;
      old.replaceWith(this.item(n, ordinal));
    } finally { this._kidx = null; }
    var wrap = this.wrap;
    if (wrap.offsetWidth + 'x' + wrap.offsetHeight !== this._cs) this.connect();
    if (spec) this.focusLine(spec.id, spec.pos);
    if (this.sel) { var r = this.rowOf(this.sel); if (r) r.classList.add('sel'); }
    if (U.select && U.select.place) U.select.place();   /* keep the inline select bar under its line */
  };

  /* The Outline and the page pickers share the same thin branch geometry. */
  P.connect = function () {
    if (!this.wrap || !this.wrap.isConnected) return;
    this._cs = this.wrap.offsetWidth + 'x' + this.wrap.offsetHeight;
    connectRows(this.wrap);
  };

  P.rowOf = function (id) { return this.host.querySelector('.oitem[data-id="' + id + '"] > .oline'); };
  P.taOf = function (id) { return this.host.querySelector('.oitem[data-id="' + id + '"] > .oline textarea.ltxt'); };

  P.focusLine = function (id, pos) {
    var ta = this.taOf(id);
    if (!ta) { var r = this.rowOf(id); if (r) r.focus(); return; }
    ta.focus();
    var p = pos == null ? ta.value.length : Math.min(pos, ta.value.length);
    try { ta.setSelectionRange(p, p); } catch (e) { /* not focusable */ }
  };

  P.newNode = function (parent, after, title, extra) {
    var n = {
      id: U.tree.rid(), parent: parent || null, title: title || '', order: this.orderAfter(parent || null, after, null),
      deleted: false, cb: 0, t: '', ref: '', url: '', img: '', fl: [], _x: {}, _new: true
    };
    /* a root line typed under a Home tab belongs to that tab ('' = Not defined) */
    if (!n.parent && this.opts && this.opts.tab != null) n.tab = this.opts.tab || '';
    if (extra) for (var k in extra) n[k] = extra[k];
    this.nodes[n.id] = n;
    return n;
  };

  P.item = function (n, ordinal) {
    var me = this, item = el('div', null, 'oitem');
    item.dataset.id = n.id;
    if (n._homeBlock && (!n._fromBar || (U.record && U.record.recording() === n.id))) {
      item.classList.add('home-block-line');
      item.addEventListener('blur', function (e) {
        if (item.contains(e.relatedTarget) || (me.menu && me.menu.id === n.id)) return;
        /* Let field change handlers finish queuing the value save and repaint before checking focus. */
        requestAnimationFrame(function () { me.hideSavedHomeBlock(n); });
      }, true);
    }
    var line = el('div', null, 'oline');
    line.tabIndex = -1;
    var tags = this.tagsOf(n.id), rows = this.fieldRows(n), kids = this.kids(n.id);
    var hasBody = kids.length > 0 || rows.length > 0;
    /* plain: made from the slash menu, the dot opens nothing. bare: a plain line with no title text,
       so the field rows sit on the line itself next to the dot (no empty title row above them). */
    var plain = !isRealPage(n, tags.length), bare = plain && !String(n.title || '').trim() && (n.fl || []).length > 0;
    if (bare) line.classList.add('plain');

    /* expand / collapse toggle: left on desktop, right on phone (CSS). Always there so lines stay aligned.
       Input lines (bare field lines, voice, image/file, reference, link) never get the toggle. */
    var inputRow = plain && (bare || n.t === 'ref' || n.t === 'link' || n.t === 'img' || n.t === 'cloud' || !!n.a);
    if (inputRow) line.classList.add('wide');   /* boxes on these lines run to the row's right edge, under the toggle and the select dot */
    var canFold = hasBody && !inputRow, ar = el('button', null, 'arrowbtn' + (canFold ? '' : ' none'));
    ar.type = 'button';
    /* three states (down, right, up) only when the line has a sub page; otherwise just down and right */
    var cyc = kids.length ? 3 : 2, fs = fold(n.id);
    if (fs >= cyc) fs = cyc - 1;
    ar.setAttribute('aria-label', fs === 0 ? 'Fields and sub pages shown' : fs === 1 ? 'Only sub pages shown' : 'Everything hidden');
    ar.dataset.fold = String(fs);
    if (canFold) ar.appendChild(icon(fs === 0 ? 'chevd' : fs === 1 ? 'chevr' : 'chevu'));
    ar.addEventListener('click', function () {
      setFold(n.id, (Math.min(fold(n.id), cyc - 1) + 1) % cyc);
      me.redrawRow(n.id);
    });
    line.appendChild(ar);
    if (U.select) line.appendChild(U.select.dot(n.id));

    /* bullet: opens the page; long press = drag. List lines show a plain dot or a number instead. */
    var bul = el('button', null, 'bul' + (tags.length ? '' : ' ggray'));
    bul.type = 'button';
    bul.setAttribute('aria-label', plain ? 'Line marker' : 'Open page');
    if (n.t === 'ol') {
      bul.classList.add('num');
      bul.textContent = ordinal + '.';
    } else if (n.t === 'ul') bul.classList.add('lit');
    setColor(bul, tags.length ? tags[0].color : '#9aa0a6');
    if (plain) bul.classList.add('noopen');
    this.bindBullet(bul, item, plain);
    line.appendChild(bul);

    /* checkbox after the bullet: tasks always, others when the line has one */
    if (this.hasCheckbox(n)) {
      var cb = el('button', null, 'cbx' + (n.cb === 2 ? ' on' : ''));
      cb.type = 'button';
      cb.setAttribute('role', 'checkbox');
      cb.setAttribute('aria-checked', n.cb === 2 ? 'true' : 'false');
      cb.setAttribute('aria-label', 'Done');
      cb.appendChild(icon('check'));
      cb.addEventListener('click', function () {
        var before = n.cb;
        n.cb = n.cb === 2 ? 1 : 2;
        Promise.resolve(me.saveCheckbox(n, before, false)).then(function () { if (U.alerts) U.alerts.refresh(); });
        me.redrawRow(n.id);
      });
      line.appendChild(cb);
    }

    var main = el('div', null, tags.length ? 'lmain tagged' : 'lmain');
    if (n.t === 'cloud') {
      var place = ['Home'].concat(this.tree.path(n.parent || '').map(function (id) { return U.pageLabel.title(me.nodes[id]); })).join(' › ');
      if (!n.parent && n.tab && me.opts && me.opts.tabName) place += ' › ' + me.opts.tabName;
      main.appendChild(U.cloudUI.line(n.cloud, place, async function (fresh) {
        /* Relink kept any independent title edit. Read that state instead of
           assigning the filename to the line title from this stale editor. */
        var current = (await U.tree.load()).get(n.id);
        if (!me.host.isConnected || !current || current.deleted || current.t !== 'cloud' ||
            !current.cloud || current.cloud.id !== fresh.id || current.cloud.provider !== fresh.provider) return;
        n.cloud = current.cloud; n.title = n._storedTitle = current.title;
        me.redrawRow(n.id);
      }));
    } else if (n.t === 'ref' || n.t === 'link' || n.t === 'img') main.appendChild(this.special(n));
    else if (bare) { /* no title row: the fields below ARE the line */ }
    else {
      var style = n.t === 'h' ? ' head' : n.t === 'c' ? ' call' : '';
      if (style === ' head') line.classList.add('head-line');
      var grow = el('div', null, 'agrow' + style);
      grow.setAttribute('data-v', n.title + ' ');
      var ta = el('textarea', null, 'ltxt' + style + (n.cb === 2 ? ' done' : ''));
      ta.rows = 1;
      ta.value = n.title;
      ta.dataset.id = n.id;
      ta.placeholder = n.a ? U.pageLabel.untitled : HINT;
      ta.setAttribute('aria-label', 'Line');
      ta.dir = 'auto';
      ta.spellcheck = false;
      this.bindText(ta, grow, item);
      grow.appendChild(ta);
      main.appendChild(grow);
    }
    tags.forEach(function (d) { main.appendChild(me.chip(n, d)); });
    if (n.a || n._recError || (U.record && U.record.recording() === n.id)) main.appendChild(this.recrow(n));
    main.addEventListener('click', function (e) {
      if (e.target === main) { var t = main.querySelector('.ltxt'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
    });
    if (!bare || main.childNodes.length) line.appendChild(main);   /* a bare plain line skips an empty title area so its fields take the line */
    if (bare && fold(n.id) === 0) {
      var infl = el('div', null, 'ofields inrow inlinefields');
      rows.forEach(function (r) { infl.appendChild(me.fieldRow(n, r)); });
      line.appendChild(infl);
    }
    line.addEventListener('click', function (e) {
      if (e.target.closest('button, a, textarea, input')) return;
      me.select(n.id);
    });
    item.appendChild(line);

    if (hasBody && fold(n.id) < 2) {
      var box = el('div', null, 'ochildren');
      if (rows.length && fold(n.id) === 0 && !bare) {
        var fl = el('div', null, 'ofields inlinefields');
        /* Tag-template fields collapse to one thin line "value1 | value2 | value3" under the title;
           slash-menu (inline) fields keep their own Label | value rows. */
        var tagVals = [], inl = [];
        rows.forEach(function (r) { (r.tag ? tagVals : inl).push(r); });
        if (tagVals.length) {
          var tl = el('div', null, 'tvals'), icons = [], active = null;
          function tagEdit(row, content, cls) {
            var trigger = el('button', content, cls + ' tvedit');
            trigger.type = 'button';
            trigger.setAttribute('aria-label', 'Edit ' + (row.name || 'tag field'));
            trigger.setAttribute('aria-expanded', 'false');
            trigger.dataset.tagId = row.tag;
            trigger.dataset.fieldId = row.def.id;
            trigger.addEventListener('click', function (e) {
              e.stopPropagation();
              if (active) {
                active.editor.remove();
                active.trigger.setAttribute('aria-expanded', 'false');
                var same = active.trigger === trigger;
                active = null;
                if (same) {
                  me.redrawRow(n.id);
                  var item = me.rowOf(n.id);
                  var reopened = item && Array.from(item.parentElement.querySelectorAll(':scope > .ochildren > .ofields > .tvals > .tvedit')).find(function (t) {
                    return t.dataset.tagId === row.tag && t.dataset.fieldId === row.def.id;
                  });
                  if (reopened) reopened.focus();
                  return;
                }
              }
              var actual = (me.tdata[n.id] && me.tdata[n.id].values[row.tag]) || {};
              var editor = me.tagEditor(n, Object.assign({}, row, { value: actual[row.def.id] }));
              tl.after(editor);
              active = { trigger: trigger, editor: editor };
              trigger.setAttribute('aria-expanded', 'true');
              var control = editor.querySelector('textarea, input, button');
              if (control && !control.disabled) control.focus();
            });
            return trigger;
          }
          tagVals.forEach(function (r, i) {
            if (i) tl.appendChild(el('span', ' | ', 'tvsep'));
            var opt = r.def && r.def.options && r.def.options.filter(function (o) { return o.id === r.value; })[0];
            var txt = r.type === 'date' ? U.fields.dateTimeText(String(r.value)) : String(opt ? opt.label : r.value);
            if (r.type === 'node') {
              var target = me.nodes[r.value];
              txt = U.pageLabel.reference(target);
            }
            /* a cloud tag shows the linked file name, never the stored reference object */
            if ((r.type === 'od' || r.type === 'dbx') && r.value && typeof r.value === 'object') txt = String(r.value.name || '');
            if (r.type === 'url') {
              /* a URL field shows as its field name plus a small link icon, never the raw address;
                 tapping it opens the link */
              var uv = String(r.value || '').trim();
              if (!/^https?:\/\//i.test(uv)) uv = /^[\w-]+(\.[\w-]+)+/.test(uv) ? 'https://' + uv : '';
              var ua = document.createElement('a');
              ua.className = 'tv tvurl';
              if (uv) { ua.href = uv; ua.target = '_blank'; ua.rel = 'noopener noreferrer'; ua.title = String(r.value); }
              ua.appendChild(el('span', r.name || 'Link'));
              ua.appendChild(U.fields.svg('node', 'tvli'));
              ua.addEventListener('click', function (e) { e.stopPropagation(); });
              tl.appendChild(ua);
              var edit = tagEdit(r, '\u270e', 'tv');
              tl.appendChild(edit);
              return;
            }
            var tcls = 'tv';
            if (r.type === 'date') {
              tcls += ' item-date';
              var tvv = (me.tdata[n.id] && me.tdata[n.id].values[r.tag]) || {};
              var trem = tvv[U.fields.remKey(r.def)] === 'at', trep = tvv[U.fields.repKey(r.def)] || '';
              /* overdue red wins for the date text, like the item page */
              var ttd = me.tagsOf(n.id).filter(function (g) { return g.id === r.tag; })[0];
              var tsh = ttd ? U.fields.outlineDateState(U.fields.dpart(String(r.value)), trem, trep, U.fields.isDone(ttd, tvv, n)) : '';
              if (tsh) tcls += ' d-' + tsh;
              icons.push(['clock', !!U.fields.tpart(String(r.value))], ['bell', trem], ['repeat', !!trep]);
            }
            tl.appendChild(tagEdit(r, txt, tcls));
          });
          /* lit icons take the line's own first tag color (like the tag chip) */
          var ptag = me.tagsOf(n.id);
          if (ptag.length) setColor(tl, ptag[0].color);
          /* date icons sit at the very end of the thin line, lit per state like the item page */
          if (icons.length) {
            var tic = el('span', null, 'tvicons');
            icons.forEach(function (x) { tic.appendChild(U.fields.svg(x[0], 'tvi' + (x[1] ? ' on' : ''))); });
            tl.appendChild(tic);
          }
          fl.appendChild(tl);
        }
        inl.forEach(function (r) { fl.appendChild(me.fieldRow(n, r)); });
        box.appendChild(fl);
      }
      this.appendItems(box, kids);
      item.appendChild(box);
    }
    return item;
  };

  P.chip = function (n, def) {
    var me = this, c = U.fields.tagChip(def, { interactive: true, strong: true });
    c.appendChild(el('span', 'Remove tag from item', 'tip'));
    var x = el('button', '\u00d7', 'cx');
    x.type = 'button';
    x.setAttribute('aria-label', 'Remove tag from item');
    x.addEventListener('click', async function (e) {
      e.stopPropagation();
      var d = me.tdata[n.id]; if (!d) return;
      var shown = structuredClone(d.values[def.id] || {}), result;
      var binding = { owner: me.recoveryOwner, session: me.recoverySession };
      x.disabled = true;
      var saved = await me.bg(async function () {
        result = await U.tags.untag(n.id, def.id, shown, function () { checkItemRecoveryAccount(binding); });
      }, n.id);
      x.disabled = false;
      if (!saved || !me.host.isConnected || !itemRecoveryCurrent(binding)) return;
      if (!result) {
        await U.modal.ask('Tag changed', 'This line or its tagged values changed in another tab. The tag was not removed.',
          [{ label: 'OK', value: true, primary: true }], true);
        if (me.host.isConnected && itemRecoveryCurrent(binding)) U.refresh();
        return;
      }
      d = me.tdata[n.id];
      if (d) {
        d.tags = d.tags.filter(function (t) { return t !== def.id; });
        delete d.values[def.id];
        if (!d.tags.length) delete me.tdata[n.id];
      }
      me.redrawRow(n.id);
    });
    c.appendChild(x);
    var nm = U.fields.tagLabel(el('button', null, 'cname'), def.name);
    nm.type = 'button';
    nm.addEventListener('click', function (e) { e.stopPropagation(); U.go('t/' + def.id); });
    c.appendChild(nm);
    c.addEventListener('click', function () { c.classList.toggle('open'); });   /* touch: tap the chip to show its x */
    return c;
  };

  P.fieldRow = function (n, r) {
    /* Bind each rendered row to its actual source, never the mixed field-list index. */
    if (r.inline) return this.inlineEditor(n, r.inline);
    if (r.tag && r.def && r.type !== 'file') return this.tagEditor(n, r);
    var row = el('div', null, 'ofrow');
    var nm = el('span', null, 'ofname');
    nm.appendChild(icon(r.type === 'options' ? 'options' : r.type === 'checkbox' ? 'checkbox' : r.type === 'node' ? 'node' : r.type, 'ic'));
    nm.appendChild(el('span', r.name || 'Field'));
    row.appendChild(nm);
    var v = el('span', null, 'ofval');
    if (r.type === 'url') v.appendChild(U.fields.link(r.value));
    else if (r.type === 'node') {
      var t = this.nodes[r.value];
      v.textContent = U.pageLabel.reference(t);
    } else {
      v.textContent = U.fields.text(r.def || { type: r.type }, r.value);
      if (r.type === 'text') v.classList.add('wrap');   /* long text shows in full, wrapping over as many lines as it needs */
    }
    row.appendChild(v);
    row.addEventListener('click', function (e) { if (!e.target.closest('a') && isRealPage(n, me.tagsOf(n.id).length)) U.go('p/' + n.id); });
    return row;
  };

  /* A voice record under its line: audio row (play, bar, time) and the note when the audio is not in the cloud yet.
     No per-row delete: the line and its record go to the Bin together from the far-right circle (select mode). */

  function recRow(me, n) {
    var w = el('div', null, 'recwrap');
    var a = n.a || { dur: 0 };
    var recId = U.record.recording();

    function iconBtn(name, label, fn) {
      var b = el('button', null, 'recbtn');
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.title = label;
      b.appendChild(icon(name, 'ic'));
      b.addEventListener('click', fn);
      return b;
    }

    if (recId === n.id) {
      var r0 = el('div', null, 'recline');
      r0.appendChild(el('span', null, 'recdot'));
      var tm = el('span', '0:00', 'rectime');
      tm.id = 'rectime-' + n.id;
      r0.appendChild(tm);
      var st = iconBtn('stop', 'Stop', function () { U.record.stop(); });
      st.classList.add('recstop');
      r0.appendChild(st);
      w.appendChild(r0);
      return w;
    }

    /* A failed recording stays on its line until retried or dismissed: the
       failure is stated where the recording was, with Retry in the same place
       (B18: silently restoring the line left the user no way to know or retry). */
    if (n._recError) {
      var fr = el('div', null, 'recline recfail' + (typeof n._recError === 'string' ? ' recguard' : ''));
      var msg = el('span', typeof n._recError === 'string' ? n._recError : 'Recording failed. You can try again.', 'recerr');
      msg.setAttribute('role', 'alert');
      fr.appendChild(msg);
      var retry = el('button', 'Retry', 'recretry');
      retry.type = 'button';
      retry.setAttribute('aria-label', 'Retry recording');
      retry.addEventListener('click', function () { me.doRec(n.id); });
      fr.appendChild(retry);
      var dismiss = el('button', 'Dismiss', 'recretry');
      dismiss.type = 'button';
      dismiss.setAttribute('aria-label', 'Dismiss recording error');
      dismiss.addEventListener('click', function () {
        delete n._recError;
        if (me.emptyDraft(n)) me.finishBlock(n.id, false);
        else me.redrawRow(n.id);
      });
      fr.appendChild(dismiss);
      w.appendChild(fr);
    }

    if (a.dur) {
      var row = el('div', null, 'recline');
      var playing = U.record.playing() === n.id;
      row.appendChild(iconBtn(playing ? 'stop' : 'play', playing ? 'Stop' : 'Play', function () { U.record.play(n, { redraw: function () { me.redrawRow(n.id); } }); }));
      var bar = el('div', null, 'recbar');
      bar.setAttribute('data-rb', n.id);
      bar.setAttribute('role', 'slider');
      bar.setAttribute('aria-label', 'Seek');
      var fill = el('i');
      bar.appendChild(fill);
      var cur = playing ? U.record.position(n.id) : 0;
      fill.style.width = (100 * Math.min(1, cur / a.dur)) + '%';
      bar.addEventListener('click', function (e) {
        var rc = bar.getBoundingClientRect(), f = (e.clientX - rc.left) / rc.width;
        if (getComputedStyle(bar).direction === 'rtl') f = 1 - f;
        var sec = Math.max(0, Math.min(1, f)) * a.dur;
        if (U.record.playing() === n.id) U.record.seek(n.id, sec);
        else U.record.play(n, { redraw: function () { me.redrawRow(n.id); } }, sec);
      });
      row.appendChild(bar);
      var tt = el('span', U.record.fmt(cur) + ' / ' + U.record.fmt(a.dur), 'rectime');
      tt.setAttribute('data-rt', n.id);
      row.appendChild(tt);
      w.appendChild(row);
    }

    var note = a.dur ? U.audio.note(n.id) : '';
    if (note) { var nt = el('div', note, 'recerr'); nt.setAttribute('data-an', n.id); w.appendChild(nt); }

    return w;
  }
  P.recrow = function (n) { return recRow(this, n); };

  function mediaLink(media, cls) {
    var name = media.name || 'File';
    var link = el(media.pdf ? 'button' : 'a', name, cls || 'ulink');
    link.dir = 'auto';
    if (U.cloudUI && U.cloudUI.fileName) U.cloudUI.fileName(link, name);
    if (media.pdf) {
      link.type = 'button';
      link.title = 'Open ' + name;
      link.addEventListener('click', function () {
        var win = window.open('', '_blank');
        if (!win || win.closed) {
          U.modal.ask('Could not open PDF', 'Allow pop-ups for Ultima to open the file viewer.', [{ label: 'OK', value: 'ok', primary: true }], 'ok');
          return;
        }
        var data = atob(media.pdf), bytes = new Uint8Array(data.length);
        for (var i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
        U.cloudUI.showViewer(win, new Blob([bytes], { type: 'application/pdf' }), name, 'application/pdf');
      });
    } else {
      link.href = media.download;
      link.download = media.name || 'file';
    }
    return link;
  }

  function attachmentName(n, fallback) {
    var settings = n._x && n._x.inlineAttachment;
    return settings && settings.id === n.img && typeof settings.name === 'string' && settings.name.trim() ? settings.name : fallback;
  }
  var attachmentSizes = [20, 40, 60, 80, 100, 'name'];  /* Keep the stored name-only value compatible. */
  function attachmentSize(n) {
    var settings = n._x && n._x.inlineAttachment;
    if (!settings || settings.id !== n.img) return 100;
    if (attachmentSizes.includes(settings.size)) return settings.size;
    return settings.size === 'small' ? 20 : settings.size === 'medium' ? 40 : 100;
  }
  async function editAttachment(n, media, action, stillHere) {
    var binding = itemRecoveryContext(), id = n.id, mediaId = n.img;
    var name = attachmentName(n, media.name), size = attachmentSize(n), rename = action === 'rename';
    var choice = rename ? await U.fields.renameText({ title: 'Rename file', label: 'File name', value: name, maxLength: 200 }) : attachmentSizes[(attachmentSizes.indexOf(size) + 1) % attachmentSizes.length];
    if (choice === null || !stillHere() || !itemRecoveryCurrent(binding)) return null;
    if (rename && (!choice || /[\x00-\x1f\x7f/\\]/.test(choice) || choice === '.' || choice === '..')) {
      throw new Error('Enter a file name without slashes or control characters.');
    }
    if (rename && choice === name) return null;
    var saved = await U.tree.change(id, function (current) {
      checkItemRecoveryAccount(binding);
      if (!stillHere() || current.deleted || current.t !== 'img' || current.img !== mediaId ||
          (rename ? attachmentName(current, media.name) !== name : attachmentSize(current) !== size)) {
        throw new Error('This attachment changed. Reopen the line before making changes.');
      }
      var settings = { id: mediaId, name: attachmentName(current, media.name), size: attachmentSize(current) };
      settings[rename ? 'name' : 'size'] = choice;
      current._x.inlineAttachment = settings;
      /* Keep the filename-derived title in sync without replacing an independent title. */
      return rename && current.title === name ? { title: choice } : {};
    });
    if (!saved) throw new Error('This attachment is no longer available.');
    return saved;
  }

  function attachmentContent(n, updateTitle, inOutline) {
    var box = el('div', null, 'imgline' + (inOutline ? ' in-outline' : ''));
    var route = location.hash, binding = itemRecoveryContext();
    function stillHere() { return route === location.hash && itemRecoveryCurrent(binding) && box.isConnected; }
    loadMedia(n.img).then(function (media) {
      if (!media) { box.appendChild(el('span', n._storedTitle === undefined ? 'File not saved yet' : 'File not found', 'dim')); return; }
      var content = el('div', null, 'attachment-content'), controls = el('div', null, 'attachment-controls');
      var zoom, sizeLabel;
      if (media.preview) box.classList.add('image-attachment');
      function renderMedia() {
        var name = attachmentName(n, media.name), size = attachmentSize(n), shown = Object.assign({}, media, { name: name });
        if (zoom) {
          var mode = size === 'name' ? 'Text' : size + '%';
          sizeLabel.textContent = mode;
          var label = 'Image size: ' + mode + '. Change size';
          zoom.setAttribute('aria-label', label); zoom.title = label;
        }
        if (!media.preview || size === 'name') { content.replaceChildren(mediaLink(shown)); return; }
        var im = document.createElement('img');
        im.alt = name || 'Image';
        im.style.maxWidth = size + '%'; im.style.maxHeight = (280 * size / 100) + 'px';
        im.addEventListener('error', function () { im.replaceWith(mediaLink(shown)); }, { once: true });
        im.src = media.preview;
        content.replaceChildren(im);
      }
      function control(action, glyph, label) {
        var button = el('button', null, 'attachment-control');
        button.type = 'button'; button.title = label;
        button.setAttribute('aria-label', label); button.appendChild(icon(glyph));
        button.onclick = async function () {
          if (!stillHere() || controls.inert) return;
          controls.inert = true;
          try {
            var saved = await editAttachment(n, media, action, stillHere);
            if (saved && stillHere()) {
              var before = n.title;
              n._x = saved._x; n.title = n._storedTitle = saved.title;
              if (updateTitle) updateTitle(before, saved.title);
              renderMedia();
            }
          } catch (e) {
            if (stillHere()) await U.modal.ask('Could not change attachment', e.message, [{ label: 'OK', value: true, primary: true }], true);
          } finally {
            controls.inert = false;
            if (stillHere() && document.activeElement === document.body) button.focus({ preventScroll: true });
          }
        };
        controls.appendChild(button);
        return button;
      }
      control('rename', 'pencil', media.preview ? 'Rename image' : 'Rename file');
      if (media.preview) {
        zoom = control('size', 'imagezoom', 'Change image size');
        sizeLabel = el('span'); zoom.appendChild(sizeLabel); zoom.classList.add('image-size');
      }
      renderMedia(); box.append(content, controls);
    });
    return box;
  }

  /* reference, link and image lines: the whole line goes to the Bin from the far-right circle (select mode); there is no per-input X */
  P.special = function (n) {
    var me = this, w = el('div', null, 'special');
    w.tabIndex = 0;
    if (n.t === 'ref') {
      var t = this.nodes[n.ref];
      var a = el('button', null, 'refline');
      a.type = 'button';
      a.appendChild(icon('node', 'ic'));
      var refLabel = el('span', U.pageLabel.reference(t));
      refLabel.dir = 'auto'; a.appendChild(refLabel);
      a.addEventListener('click', function () { if (t && !t.deleted) U.go('p/' + t.id); });
      w.appendChild(a);
    } else if (n.t === 'link') {
      var l = U.fields.link(n.url);
      l.textContent = n.title || n.url; l.dir = 'auto';
      l.classList.add('linkline');
      w.appendChild(l);
    } else {
      w.appendChild(attachmentContent(n, null, true));
    }
    w.addEventListener('keydown', function (e) {
      if (e.target.closest('.attachment-control') || e.key !== 'Backspace' && e.key !== 'Delete') return;
      e.preventDefault();
      if (n._new) { me.removeLine(n.id); return; }
      if (me.kids(n.id).length) {
        me.keyboardDeleteNotice('This line has child pages. Use Select and Delete to review them.'); return;
      }
      me.removeKeyboardLine(n, { id: n.id, parent: n.parent, type: n.t, snapshot: U.tree.encode(n) });
    });
    return w;
  };

  /* ---------- editing a line ---------- */
  P.select = function (id) {
    if (this.sel && this.sel !== id) { var o = this.rowOf(this.sel); if (o) o.classList.remove('sel'); }
    this.sel = id;
    var r = this.rowOf(id);
    if (r) r.classList.add('sel');
    if (this.pendingAct) { var a = this.pendingAct; this.pendingAct = null; U.outline.tool.setPending(null); this.act(a); }
  };

  P.bindText = function (ta, grow, item) {
    var me = this;
    function idOf() { return item.dataset.id; }
    ta.addEventListener('focus', function () {
      me.select(idOf());
    });
    ta.addEventListener('blur', function () {
      var id = idOf();
      me.flush(id);
      var n = me.nodes[id];
      if (n && me.emptyDraft(n) && !n._fromBar) {
        setTimeout(function () {
          var cur = me.nodes[id];
          if (!cur || !me.emptyDraft(cur) || cur._fromBar || !me.host.isConnected) return;
          if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('ltxt') && me.host.contains(document.activeElement)) {
            if (document.activeElement.dataset.id === id) return;
          }
          delete me.nodes[id];
          me.draw();
        }, 400);
      }
    });
    ta.addEventListener('input', function () {
      var id = idOf(), n = me.nodes[id];
      if (!n) return;
      n.title = ta.value;
      grow.setAttribute('data-v', ta.value + ' ');
      clearTimeout(me.timers[id]);
      me.timers[id] = setTimeout(function () { me.flush(id); }, 400);
      me.checkTrigger(ta, n);
      if (n._new && n.title !== '' && !(me.menu && me.menu.kind === 'slash' && me.menu.id === id)) me.save(id, ['title']);
    });
    ta.addEventListener('keydown', function (e) { me.onKey(e, ta, idOf()); });
  };

  /* Open or close the "/" and "#" menus while typing. */
  P.checkTrigger = function (ta, n) {
    var pos = ta.selectionStart, v = ta.value, i, ch = null;
    for (i = pos - 1; i >= 0; i--) {
      var c = v.charAt(i);
      if (/\s/.test(c)) break;
      if (c === '/' || c === '#') { if (i === 0 || /\s/.test(v.charAt(i - 1))) ch = c; break; }
    }
    if (!ch) { this.closeMenu(); return; }
    var q = v.slice(i + 1, pos);
    if (this.menu && this.menu.kind === (ch === '/' ? 'slash' : 'hash') && this.menu.id === n.id) {
      this.menu.start = i; this.menu.query = q; this.menu.index = 0;
      this.renderMenu();
    } else this.openMenu(ch === '/' ? 'slash' : 'hash', n.id, ta, i, q);
  };

  P.closeMenu = function (switchingOrChoosing) {
    var m = this.menu;
    this.menu = null;
    if (!m) return;
    if (m.releaseLayer) { m.releaseLayer(); m.releaseLayer = null; }   /* B22 */
    if (m.control) m.control.setAttribute('aria-expanded', 'false');
    if (m.el) m.el.remove();
    if (m.kind === 'hash' && !switchingOrChoosing) this.flush(m.id);
  };

  P.menuItems = function () {
    var m = this.menu, q = m.query.toLowerCase();
    if (m.kind === 'slash') {
      return SLASH.filter(function (it) { return !q || it.label.toLowerCase().indexOf(q) >= 0; });
    }
    var out = [];
    this.defList.forEach(function (d) {
      if (!q || d.name.toLowerCase().indexOf(q) >= 0) out.push({ id: d.id, label: d.name, color: d.color });
    });
    var exact = this.defList.some(function (d) { return d.name.toLowerCase() === q; });
    if (q && !exact) out.push({ id: '+new', label: 'Create tag "' + m.query + '"', create: true });
    return out;
  };

  P.openMenu = function (kind, id, ta, start, query, anchor) {
    this.closeMenu(true);
    this.menu = { kind: kind, id: id, ta: ta, start: start, query: query, index: 0, el: null, anchor: anchor || null };
    this.renderMenu();
    if (this.menu) {
      var me = this, opened = this.menu;
      opened.releaseLayer = U.layers.push(function () { me.dismissMenu(); },
        { isOpen: function () { return me.menu === opened; } });
    }
    /* On a phone the blocks menu needs the whole screen: close the keyboard; picking a block brings it back. */
    if (kind === 'slash' && touchy()) ta.blur();
  };

  P.renderMenu = function () {
    var me = this, m = this.menu;
    if (!m) return;
    var items = this.menuItems();
    if (!items.length) { this.closeMenu(); return; }
    if (m.index >= items.length) m.index = items.length - 1;
    var box = m.el || (m.el = el('div', null, 'omenu' + (m.kind === 'slash' ? ' two' : '')));
    box.textContent = '';
    box.setAttribute('role', 'listbox');
    box.setAttribute('aria-label', m.kind === 'slash' ? 'Blocks' : 'Super tags');
    items.forEach(function (it, i) {
      var b = el('button', null, 'mi' + (i === m.index ? ' hot' : ''));
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === m.index));
      if (it.color) { var d = el('span', null, 'mdot'); setColor(d, it.color); b.appendChild(d); }
      else if (it.create) b.appendChild(icon('plus', 'ic'));
      else if (it.provider) b.appendChild(U.cloudUI.icon(it.provider));
      else b.appendChild(icon(it.icon || 'text', 'ic'));
      b.appendChild(el('span', it.label, 'ml'));
      b.addEventListener('click', function () { m.index = i; me.pickMenu(it); });
      box.appendChild(b);
    });
    if (!box.parentNode) {
      box.addEventListener('mousedown', function (e) { e.preventDefault(); });
      document.body.appendChild(box);
    }
    this.placeMenu();
  };

  P.placeMenu = function () {
    var m = this.menu;
    if (!m || !m.el || !m.el.isConnected) return;
    var box = m.el, r = m.anchor || this.rowOf(m.id) || m.ta;
    if (!r.isConnected) return;
    var rect = r.getBoundingClientRect();
    var Z = Zf(), rt = { left: rect.left / Z, top: rect.top / Z, bottom: rect.bottom / Z };
    var left = Math.max(8, Math.min(rt.left + (m.anchor ? 0 : 28), window.innerWidth / Z - box.offsetWidth - 8));
    var vv = window.visualViewport, lo = (vv ? vv.offsetTop : 0) / Z, hi = (vv ? vv.offsetTop + vv.height : window.innerHeight) / Z;
    box.style.maxHeight = Math.max(120, hi - lo - 16) + 'px';
    var top = rt.bottom + 6, h = box.offsetHeight;
    if (top + h > hi - 8 && rt.top - h - 6 > lo + 8) top = rt.top - h - 6;
    top = Math.max(lo + 8, Math.min(top, hi - h - 8));
    box.style.left = left + 'px';
    box.style.top = top + 'px';
  };

  P.menuKey = function (e) {
    var m = this.menu, items = this.menuItems();
    if (!items.length || !m.el) { this.closeMenu(); return false; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (m.el.querySelectorAll('.mi').length !== items.length) this.renderMenu();
      var buttons = m.el.querySelectorAll('.mi'), previous = buttons[m.index];
      var step = e.key === 'ArrowDown' ? 1 : -1;
      m.index = (m.index + step + items.length) % items.length;
      var next = buttons[m.index];
      previous.classList.remove('hot'); previous.setAttribute('aria-selected', 'false');
      next.classList.add('hot'); next.setAttribute('aria-selected', 'true');
      var bounds = m.el.getBoundingClientRect(), row = next.getBoundingClientRect();
      if (row.top < bounds.top) m.el.scrollTop -= (bounds.top - row.top) / Zf();
      else if (row.bottom > bounds.bottom) m.el.scrollTop += (row.bottom - bounds.bottom) / Zf();
      return true;
    }
    if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) this.dismissMenu(); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      if (items[m.index]) this.pickMenu(items[m.index]);
      return true;
    }
    return false;
  };

  /* Take the typed "/word" or "#word" out of the line text. */
  P.stripTrigger = function () {
    var m = this.menu, n = this.nodes[m.id], v = m.ta.value;
    var left = v.slice(0, m.start), right = v.slice(m.start + 1 + m.query.length);
    if (right === '') left = left.replace(/ +$/, '');
    n.title = left + right;
    return n;
  };

  P.dismissMenu = function () {
    var m = this.menu;
    if (!m) return;
    if (m.kind === 'slash') this.stripTrigger()._hadTrigger = true;
    this.closeMenu();
    if (m.kind === 'slash') this.finishBlock(m.id, false);
  };

  P.emptyDraft = function (n) {
    return n._new && !n._pendingBlock && !n._recError && !n.title.trim() && !n.t && !n.cb && !n.ref && !n.url && !n.img && !n.a &&
      !(n.fl && n.fl.length) && !this.tagsOf(n.id).length && !this.kids(n.id).length;
  };

  /* A picker opens on a draft, not on a saved blank page. Keep existing lines and restore add-bar input on cancel. */
  P.finishBlock = function (id, picked) {
    var n = this.nodes[id];
    if (!n) return;
    var fromBar = n._fromBar, hadTrigger = n._hadTrigger, input = n._composerInput;
    delete n._composerInput;
    delete n._fromBar;
    delete n._pendingBlock;
    delete n._hadTrigger;
    if (picked) return;
    if (((fromBar && n._new) || this.emptyDraft(n)) && !n._recError) {   /* a failed recording keeps its line: the error and Retry live there */
      if (fromBar && input && input.isConnected && this.host.isConnected && !input.value) input.value = n.title;
      delete this.nodes[id];
      var row = this.rowOf(id);
      if (row) row.parentNode.remove();
      if (this.sel === id) this.sel = null;
      this.connect();
      return;
    }
    if (hadTrigger && !fromBar) {
      clearTimeout(this.timers[id]); delete this.timers[id];
      if (n._new) this.save(id, ['title']);
      else if (n.title !== n._storedTitle) this.saveBlockChoice(n, null);
    }
    var ta = this.taOf(id);
    if (ta && ta.value !== n.title) {
      ta.value = n.title;
      ta.parentNode.setAttribute('data-v', n.title + ' ');
    }
    if (this.host.isConnected && !touchy() && !fromBar && !U.modal.isOpen()) this.focusLine(id);
  };

  P.markPlain = function (n) { if (n && !n.plain) n.plain = 1; };

  P.pickMenu = function (it) {
    var m = this.menu;
    var id = m.id, kind = m.kind;
    var n = this.stripTrigger();
    this.closeMenu(true);
    if (kind === 'hash') {
      clearTimeout(this.timers[id]); delete this.timers[id];
      if (!n._new && n._storedTitle !== undefined) {
        var tag = this.defs[it.id];
        if (it.create) this.applyImmediateChoice(n, { verb: 'create tag', createTag: m.query.trim() });
        else if (tag) this.applyImmediateChoice(n, { verb: 'add tag', tag: tag.id });
        return;
      }
      this.save(id, ['title']);
      var def;
      if (it.create) {
        var q = m.query.trim();
        def = U.tags.build({ name: q, color: ['#34a46c', '#d6455b', '#e5603b', '#e0a526', '#3fbf9a', '#5b8def', '#a35bdc', '#d65bb0'][this.defList.length % 8], task: q.toLowerCase() === 'task' }, this.defList);
        this.defs[def.id] = def;
        this.defList.push(def);
        this.bg(function () { return U.tags.saveDef(def); }, id);
      } else def = this.defs[it.id];
      this.addTag(id, def);
      this.draw({ id: id, pos: n.title.length });
      return;
    }
    if (it.id === 'ref' || it.id === 'img' || it.id === 'rec' || it.provider) {
      n._hadTrigger = true;
      if (it.id === 'ref') this.doRef(id);
      else if (it.id === 'img') this.doFile(id);
      else if (it.provider) this.doCloud(id, it.provider);
      else this.doRec(id);
      return;
    }
    this.finishBlock(id, true);
    if (it.field) {
      this.markPlain(n);   /* a field item lands on this line: the line becomes plain, its dot opens no page */
      var field = { id: U.tree.rid(), name: '', type: it.id, value: '' };
      n.fl = (n.fl || []).concat([field]);
      clearTimeout(this.timers[id]); delete this.timers[id];
      if (n._new) this.save(id, ['title', 'fl', 'plain']);
      else this.appendInlineField(n, field);
      this.redrawRow(id);
      var inp = this.host.querySelector('.oitem[data-id="' + id + '"] .inlinefields .fn');
      if (inp) inp.focus();
      return;
    }
    var writing = { h: 'h', c: 'c', bl: 'ul', ol: 'ol' };
    if (!n._new && n._storedTitle !== undefined && (writing[it.id] || it.id === 'cb')) {
      var isCheckbox = it.id === 'cb', mode = writing[it.id];
      var seen = isCheckbox ? n.cb : n.t;
      var selected = isCheckbox ? (seen ? 0 : 1) : (seen === mode ? '' : mode);
      this.applyImmediateChoice(n, {
        verb: (selected ? 'apply ' : 'remove ') + it.label,
        styleGuard: function (current) {
          var value = isCheckbox ? current.cb : current.t;
          return value === seen || value === selected;
        },
        change: function (current) {
          /* The menu edits one kind of styling, not a snapshot of both. */
          var type = isCheckbox ? current.t : selected, checkbox = isCheckbox ? selected : current.cb;
          var patch = isCheckbox ? { cb: checkbox } : { t: type };
          patch.plain = !!(type || checkbox || isPlain(current));
          return patch;
        }
      });
      return;
    }
    switch (it.id) {
      case 'h': n.t = n.t === 'h' ? '' : 'h'; break;
      case 'c': n.t = n.t === 'c' ? '' : 'c'; break;
      case 'cb': n.cb = n.cb ? 0 : 1; break;
      case 'bl': n.t = n.t === 'ul' ? '' : 'ul'; break;
      case 'ol': n.t = n.t === 'ol' ? '' : 'ol'; break;
    }
    /* Block items (heading, checkbox, lists, callout) change this line itself: the dot opens no page.
       Taking off formatting does not promote a block to a page. */
    this.markPlain(n);
    this.save(id, ['title', 't', 'cb', 'plain']);
    this.draw({ id: id, pos: n.title.length });
  };

  P.addTag = function (nodeId, def) {
    var d = this.tdata[nodeId] || (this.tdata[nodeId] = { id: nodeId, tags: [], values: {} });
    if (d.tags.indexOf(def.id) < 0) d.tags.push(def.id);
    if (!d.values[def.id]) d.values[def.id] = {};
    def.fields.forEach(function (f) { if (d.values[def.id][f.id] === undefined) d.values[def.id][f.id] = U.fields.empty(f.type); });
    this.bg(function () { return U.tags.tag(nodeId, def.id); }, nodeId);
  };

  /* Make a special line in place when the line is empty, else right after it. */
  P.specialLineIsEmpty = function (n) {
    return !n.title.trim() && !n.t && !n.cb && !n.a && !(n.fl || []).length && !this.tagsOf(n.id).length && !this.kids(n.id).length;
  };
  P.special_at = function (id, fields) {
    var n = this.nodes[id], target = n;
    if (!this.specialLineIsEmpty(n)) {
      if (n._hadTrigger || n._new) this.save(id, ['title']);
      target = this.newNode(n.parent, id, '', n._homeBlock ? { _homeBlock: true } : null);
    }
    for (var k in fields) target[k] = fields[k];
    return target;
  };

  /* A voice record line: start recording right away; the audio file is saved when recording stops. */
  P.doRec = function (id) {
    var me = this, t = this.nodes[id];
    if (!t) return;
    if (t.a && t.a.dur) { this.finishBlock(id, false); return; }   /* a line holds one record; delete its audio first */
    delete t._recError;   /* a fresh attempt (or Retry) clears the failure row */
    var binding = { owner: me.recoveryOwner, session: me.recoverySession };
    function stillHere() { return me.host.isConnected && me.nodes[id] === t && itemRecoveryCurrent(binding); }
    t._pendingBlock = true;
    this.draw();
    U.record.start(t, {
      stillHere: stillHere,
      prepare: async function () {
        if (!stillHere()) return 'The recording location changed. Open the line again.';
        var record = await U.store.get(U.tree.path(id));
        var latest = record && !record.deleted && U.tree.parse(record).node;
        if (!stillHere() || !t._new && (!latest || latest.deleted)) return 'This line is no longer available for recording.';
        if (latest && latest.a && latest.a.dur || (await U.store.queueAll()).some(function (entry) { return entry.nid === id; })) {
          return 'This line already has a recording or a waiting audio copy. Add a new line to keep both.';
        }
        if (!stillHere()) return 'The recording location changed. Open the line again.';
      },
      redraw: function () { me.redrawRow(t.id); },
      done: function (a) {
        t.a = { dur: a.dur };
        me.markPlain(t);
        var editedTitle = t.title !== t._storedTitle, isNew = t._new, shownTitle = t.title;
        var binding = { owner: me.recoveryOwner, session: me.recoverySession };
        clearTimeout(me.timers[id]); delete me.timers[id];
        me.finishBlock(id, true);
        var saved = me.save(t.id, isNew ? ['title', 'a', 'plain'] : ['a', 'plain']);
        if (!isNew && editedTitle) me.saveBlockChoice(t, null, true);
        if (me.host.isConnected) me.redrawRow(t.id);
        me.hideSavedHomeBlock(t);
        if (isNew || editedTitle) return saved;
        /* Recording changes audio only. Bring the visible title forward after
           saving, unless this tab has typed anything since the recording ended. */
        return saved.then(async function (ok) {
          function current() {
            return me.host.isConnected && me.nodes[id] === t && itemRecoveryCurrent(binding) &&
              t.title === shownTitle && t._storedTitle === shownTitle && !me.timers[id];
          }
          if (!ok || !current()) return;
          var record;
          try { record = await U.store.get(U.tree.path(id)); } catch (e) { return; }
          if (!record || record.deleted || !current()) return;
          var latest = U.tree.parse(record).node, ta = me.taOf(id);
          if (!latest || latest.deleted || latest.title === shownTitle || ta && ta.value !== shownTitle) return;
          t.title = t._storedTitle = latest.title;
          if (ta) { ta.value = latest.title; ta.parentNode.setAttribute('data-v', latest.title + ' '); }
        });
      },
      fail: function (reason) {
        t._recError = reason || true;   /* shown on the line with Retry; finishBlock keeps the line for it */
        me.finishBlock(id, false);
        if (me.nodes[id] && me.host.isConnected) me.redrawRow(id);
      }   /* no microphone or recording failed: say so on the line, retryable in place */
    });
  };

  /* A picker removes a slash trigger, not an existing title. The shared
     review is for a genuine typed title, never for an untouched snapshot. */
  P.applyImmediateChoice = function (n, action) {
    clearTimeout(this.timers[n.id]); delete this.timers[n.id];
    return this.saveBlockChoice(n, action);
  };

  P.saveBlockChoice = function (n, block, recordingSaved) {
    var me = this, original = n._storedTitle, title = n.title, editTitle = title !== original;
    var reviewed, target, savedTitle, styling, styleRefused, createdTag, replacement, homeReview, titleOnly = false;
    var binding = { owner: me.recoveryOwner, session: me.recoverySession };
    var immediate = block && block.verb;
    async function review() {
      var current = (await U.tree.load()).get(n.id), available = current && !current.deleted;
      var choices = [{ label: 'Cancel and reopen', value: 'cancel' }];
      if (available) choices.push({ label: block ? 'Keep saved title and ' + (immediate || 'add ' + block.label) : 'Keep saved title', value: 'keep', primary: true });
      var detail = titleReviewDetails(available && current, title, { tag: block && block.createTag, recording: recordingSaved });
      var answer = await U.modal.ask(block && !immediate ? 'Review title before adding ' + block.label : 'Review title', detail, choices, null, 'inline-field-review reference-title-review');
      if (answer === 'keep') { reviewed = current.title; return 'retry'; }
      if (answer === 'cancel') {
        if (target && target._new) delete me.nodes[target.id];
        if (available && n.title === title) n.title = n._storedTitle = current.title;
        if (me.host.isConnected) me.redrawRow(n.id);
        return 'cancel';
      }
    }
    return this.bg(async function () {
      function checked(latest) {
        if (!latest || latest.deleted) throw inlineStateError('This line is no longer available.', review);
        var conflict = reviewed !== undefined ? latest.title !== reviewed : editTitle && latest.title !== original && latest.title !== title;
        if (conflict) throw inlineStateError('The title changed in another tab. ' + (immediate ? 'Your choice was not applied.' : block ? 'The ' + block.label + ' was not added.' : 'Your title was not saved.'), review);
        styleRefused = immediate && block.styleGuard && !block.styleGuard(latest);
        styling = immediate && block.change && !styleRefused ? block.change(latest) : null;
        var changes = Object.assign({}, styling);
        if (reviewed === undefined && editTitle && latest.title !== title) changes.title = title;
        if (Object.keys(changes).length) return changes;
      }
      var saved;
      if (immediate && block.createTag) {
        if (!createdTag) {
          var known = await U.tags.list(), name = block.createTag;
          createdTag = U.tags.build({ name: name, color: ['#34a46c', '#d6455b', '#e5603b', '#e0a526', '#3fbf9a', '#a35bdc', '#d65bb0'][known.length % 7], task: name.toLowerCase() === 'task' }, known);
        }
        saved = await U.tags.createOnLine(n.id, createdTag, checked);
        me.defs[createdTag.id] = createdTag;
        if (!me.defList.some(function (def) { return def.id === createdTag.id; })) me.defList.push(createdTag);
        me.tdata[n.id] = await U.tags.dataOf(n.id);
      } else if (immediate && block.tag && !titleOnly) {
        try { saved = await U.tags.tagOnLine(n.id, block.tag, checked, function () { checkItemRecoveryAccount(binding); }); }
        catch (e) {
          if (e.kind !== 'tag-choice-stale') throw e;
          var tagReview = async function () {
            var options = [{ label: editTitle ? 'Keep editing' : 'OK', value: 'cancel' }];
            if (editTitle) options.push({ label: 'Save title only', value: 'title', primary: true });
            var choice = await U.modal.ask('Tag not added', e.message + (editTitle ? ' The typed title was not saved.' : ''), options, 'cancel');
            if (choice === 'title') { titleOnly = true; return 'retry'; }
            if (editTitle && me.host.isConnected) me.focusLine(n.id);
            return 'cancel';
          };
          tagReview.label = 'Review tag choice';
          tagReview.auto = function () { return me.host.isConnected; };
          throw inlineStateError(e.message, tagReview);
        }
        me.tdata[n.id] = await U.tags.dataOf(n.id);
      } else saved = await U.tree.change(n.id, checked);
      if (!saved) throw inlineStateError('This line is no longer available.', review);
      savedTitle = saved.title;
      if (styling || styleRefused) Object.assign(n, { t:saved.t, cb:saved.cb, plain:saved.plain });
      if (block && !immediate) {
        if (!target) target = me.newNode(n.parent, n.id, '', n._homeBlock ? { _homeBlock: true } : null);
        var patch = Object.assign({ title: '', parent: target.parent, order: target.order, tab: target.tab, plain: true }, block.fields);
        var home = target._new && (replacement || !patch.parent && typeof patch.tab === 'string' && patch.tab !== 'tasks');
        if (target._new && replacement) { patch.parent = null; patch.tab = replacement.id === 'nd' ? '' : replacement.id; }
        function check() { checkItemRecoveryAccount(binding); }
        function verifyHome(record) { U.home.checkComposerTab(record, patch.tab, replacement ? replacement.name : undefined); }
        try {
          if (target._new) await U.tree.createFromDraft(target.id, patch, check, home && verifyHome, block.media, !!patch.parent);
          else await U.tree.patch(target.id, patch, check);
        } catch (e) {
          if (e.kind !== 'home-composer-stale' && e.kind !== 'parent-composer-stale') throw e;
          if (!homeReview) homeReview = reviewHomeDraft({ title: patch.title || 'New ' + block.label, img: patch.img, cloud: patch.cloud }, check, function (tab) { replacement = tab; }, e.kind === 'parent-composer-stale');
          throw inlineStateError(e.message + ' The draft was not saved.', homeReview);
        }
        Object.assign(target, patch);
        delete target._new;
      }
      if (n.title === title) n.title = n._storedTitle = savedTitle;
    }, n.id).then(async function (saved) {
      if (!saved || !me.host.isConnected) return;
      if (immediate) {
        me.draw({ id:n.id, pos:n.title.length });
        if (styleRefused) {
          var note = el('p', 'The formatting changed in another tab. Your style change was not applied.', 'split-status');
          note.setAttribute('role', 'alert'); me.host.prepend(note);
        }
        return;
      }
      await me.hideSavedHomeBlock(n);
      if (target) await me.hideSavedHomeBlock(target);
      me.draw();
    });
  };

  P.savePickedBlock = async function (n, block) {
    var id = n.id;
    clearTimeout(this.timers[id]); delete this.timers[id];
    if (!n._new) {
      this.finishBlock(id, true);
      if (!this.specialLineIsEmpty(n)) { await this.saveBlockChoice(n, block); return; }
      var me = this, shown = { id: id, title: n.title, parent: n.parent, order: n.order, tab: n.tab || '' };
      var converted = false;
      await this.bg(async function () {
        try { await U.tree.convertEmptyBlock(shown, block); }
        catch (e) {
          if (e.kind !== 'block-line-changed') throw e;
          if (me.host.isConnected) U.modal.ask(block.label.charAt(0).toUpperCase() + block.label.slice(1) + ' not added', e.message, [
            { label: 'OK', value: true, primary: true }
          ], true).then(function () { if (me.host.isConnected) U.refresh(); });
          return;
        }
        converted = true;
        Object.assign(n, block.fields); me.markPlain(n);
      }, id);
      if (converted && this.host.isConnected) this.draw();
      return;
    }
    var t = this.special_at(id, block.fields);
    this.finishBlock(id, true);
    this.markPlain(t);
    this.save(t.id, ['title', 't', 'ref', 'img', 'cloud', 'parent', 'order', 'plain'], null, block.media);
    await this.hideSavedHomeBlock(n);
    if (n !== t) await this.hideSavedHomeBlock(t);
    this.draw();
  };

  P.doRef = async function (id) {
    var n = this.nodes[id];
    if (!n) return;
    n._pendingBlock = true;
    var tabs = await U.home.load();
    if (!this.host.isConnected) { this.finishBlock(id, false); return; }
    var pick = await pickPage(this.tree, id, { home: true, tabs: tabs, pagesOnly: true, groupsOnly: true, nofocus: true });
    if (this.nodes[id] !== n) return;
    if (!pick) { this.finishBlock(id, false); return; }
    await this.savePickedBlock(n, { label: 'reference', fields: {t: 'ref', ref: pick} });
  };

  P.doFile = function (id) {
    var me = this, n = this.nodes[id];
    if (!n) return;
    n._pendingBlock = true;
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.className = 'filein';
    document.body.appendChild(inp);
    inp.addEventListener('change', async function () {
      var f = inp.files && inp.files[0];
      inp.remove();
      if (!f) { me.finishBlock(id, false); return; }
      try {
        var m = await readMedia(f);
        if (me.nodes[id] !== n) return;
        var mid = U.tree.rid();
        await me.savePickedBlock(n, { label: 'file', fields: { t: 'img', img: mid, title: m.name }, media: mediaRecord(mid, m) });
      } catch (e) {
        if (e.code === 'MEDIA_TOO_BIG') await U.modal.ask('File too big', e.message, [{ label: 'OK', value: 'ok', primary: true }], 'ok');
        me.finishBlock(id, false);
      }
    });
    inp.addEventListener('cancel', function () { inp.remove(); me.finishBlock(id, false); });
    inp.click();
  };

  P.doCloud = async function (id, provider) {
    var n = this.nodes[id];
    if (!n) return;
    n._pendingBlock = true;
    var me = this;
    var value = await U.cloudUI.choose(provider, function () { return me.host.isConnected && me.nodes[id] === n && !n.deleted; });
    if (!value || !this.host.isConnected || this.nodes[id] !== n || n.deleted) { this.finishBlock(id, false); return; }
    await this.savePickedBlock(n, { label: 'cloud link', fields: { t: 'cloud', cloud: value, title: value.name } });
  };

  /* ---------- keyboard ---------- */
  P.splitStoredLine = function (n, ta, before, after) {
    var me = this, id = n.id, tokens;
    var source = { id: id, parent: n.parent, order: n.order, t: n.t, cb: n.cb, tab: n.tab, plain: !!n.plain };
    function showing() { return outlineVisible(me); }
    function credentialSnapshot() { return JSON.stringify([localStorage.getItem('ultima.dbx.token'), localStorage.getItem('ultima.od.token')]); }
    function say(message) {
      if (!showing()) return;
      U.fields.replaceInlineAlert(me.host, '.split-status', message, 'split-status');
    }
    function unresolvedTitle() { return n._directTitle && (n._directTitle.tail || failures.has(n._directTitle)); }
    if (unresolvedTitle()) { say('The line was not split. Finish saving or reviewing the title first.'); return; }
    try { tokens = credentialSnapshot(); } catch (e) { say('The line was not split. Check that you are signed in.'); return; }
    clearTimeout(this.timers[id]); delete this.timers[id];
    n._splitting = true; ta.readOnly = true; say('');
    append(async function () {
      try {
        if (unresolvedTitle() || failures.has(id) || n._storedTitle === undefined || credentialSnapshot() !== tokens) throw new Error('Previous edit not saved');
        if (Object.keys(source).some(function (key) { return (key === 'plain' ? !!n.plain : n[key]) !== source[key]; })) throw new Error('Line moved');
        var siblings = me.kids(n.parent), index = siblings.findIndex(function (s) { return s.id === id; });
        var next = siblings[index + 1], order = next ? (n.order + next.order) / 2 : n.order + 1;
        if (index < 0 || order <= n.order || (next && order >= next.order)) throw new Error('Line order changed');
        var child = Object.assign({ id: U.tree.rid(), parent: n.parent, order: order, title: after,
          _storedTitle: after, tab: !n.parent ? n.tab : undefined }, continuation(n, me.isTask(id)));
        if (n._homeBlock) child._homeBlock = true;
        await U.tree.splitLine(source, n._storedTitle, before, child,
          function () { return credentialSnapshot() === tokens; });
        n.title = n._storedTitle = before;
        unsavedSplitText.delete(n);
        me.nodes[child.id] = child;
        if (showing()) me.draw(document.activeElement === ta ? { id: child.id, pos: 0 } : null);
      } catch (err) {
        if (showing() && n.title !== n._storedTitle) unsavedSplitText.set(n, me);
        say(err && err.name === 'QuotaExceededError' ? 'Not enough storage to split this line. The saved line was not shortened. Free space, then press Enter to try again.' :
          'The line was not split. The saved line was not shortened. Check for a newer edit or try again.');
      } finally { delete n._splitting; ta.readOnly = false; }
    });
  };

  P.onKey = function (e, ta, id) {
    if (e.isComposing) return;
    if (this.menu && this.menu.id === id && this.menuKey(e)) return;
    var n = this.nodes[id];
    if (!n) return;
    if (n._splitting) { e.preventDefault(); return; }
    var pos = ta.selectionStart, end = ta.selectionEnd;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (n.t !== 'c' && n._homeBlock && !n._fromBar && matchMedia('(hover:hover) and (pointer:fine)').matches && this === addbar.outline) {
        n.title = ta.value;
        this.flush(id);
        this.savePlainTitle(id);
        addbar.inp.focus({ preventScroll: true });
        this.hideSavedHomeBlock(n);
        return;
      }
      var before = ta.value.slice(0, pos), after = ta.value.slice(end);
      if (after && !n._new) { this.splitStoredLine(n, ta, before, after); return; }
      n.title = before;
      this.flush(id);
      this.savePlainTitle(id);
      var kids = this.kids(id);
      var nn;
      if (n.t !== 'c' && kids.length && fold(id) < 2 && after === '' && pos === ta.value.length) nn = this.newNode(id, null, '');
      else nn = this.newNode(n.parent, id, after);
      if (n._homeBlock) nn._homeBlock = true;
      Object.assign(nn, continuation(n, this.isTask(id)));
      if (nn.title !== '') this.save(nn.id, ['title']);
      this.draw({ id: nn.id, pos: 0 });
      return;
    }
    if (e.key === 'Tab') { e.preventDefault(); this.move(id, e.shiftKey ? 'out' : 'in'); return; }
    if (e.key === 'Backspace' && pos === 0 && end === 0) {
      if (n.t || n.cb) {
        e.preventDefault();
        if (!n._new && n._storedTitle !== undefined) {
          var seenStyle = n.t, seenCheckbox = n.cb;
          this.applyImmediateChoice(n, {
            verb: 'remove formatting',
            styleGuard: function (current) {
              return (current.t === seenStyle && current.cb === seenCheckbox) || (!current.t && !current.cb);
            },
            change: function (current) { return { t: '', cb: 0, plain: isPlain(current) }; }
          });
          return;
        }
        n.t = ''; n.cb = 0;
        this.markPlain(n);
        this.save(id, ['t', 'cb', 'plain']);
        this.draw({ id: id, pos: 0 });
        return;
      }
      if (ta.value === '' && !this.kids(id).length && !this.tagsOf(id).length && !(n.fl && n.fl.length) && !n.a) {
        e.preventDefault();
        var prev = this.prevLine(id);
        if (n._new) this.removeLine(id, prev);
        else this.removeKeyboardLine(n, { id: n.id, parent: n.parent, type: n.t, tab: n.tab || '', order: n.order, blank: true }, prev, ta);
      }
      return;
    }
    if (e.key === 'ArrowUp' && e.altKey) { e.preventDefault(); this.move(id, 'up'); return; }
    if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); this.move(id, 'down'); return; }
    if (e.key === 'ArrowUp' && pos === 0 && !e.shiftKey) {
      var p = this.prevLine(id);
      if (p) { e.preventDefault(); this.focusLine(p); }
    }
    if (e.key === 'ArrowDown' && pos === ta.value.length && !e.shiftKey) {
      var nx = this.nextLine(id);
      if (nx) { e.preventDefault(); this.focusLine(nx, 0); }
    }
    if (e.key === 'Escape' && !e.repeat) ta.blur();
  };

  P.lineIds = function () {
    return Array.prototype.map.call(this.host.querySelectorAll('.oitem > .oline textarea.ltxt'), function (t) { return t.dataset.id; });
  };
  P.prevLine = function (id) { var l = this.lineIds(), i = l.indexOf(id); return i > 0 ? l[i - 1] : null; };
  P.nextLine = function (id) { var l = this.lineIds(), i = l.indexOf(id); return i >= 0 && i + 1 < l.length ? l[i + 1] : null; };

  P.keyboardDeleteNotice = function (message) {
    U.fields.replaceInlineAlert(this.host, '.keyboard-delete-status', message, 'split-status keyboard-delete-status');
  };

  P.removeKeyboardLine = function (n, expected, focusId, input) {
    if (n._removingKey) return;
    var me = this, binding = { owner: me.recoveryOwner, session: me.recoverySession };
    function visible() { return outlineVisible(me) && itemRecoveryCurrent(binding); }
    n._removingKey = true;
    append(async function () {
      try {
        await U.data.softDeleteSelected([[expected]], function () {
          return visible() && !failures.has(n.id) && (expected.blank ? n.title === '' : U.tree.encode(n) === expected.snapshot);
        });
        n.deleted = true;
        if (me.sel === n.id) me.sel = null;
        if (visible()) me.draw(focusId && document.activeElement === input ? { id: focusId } : null);
      } catch (e) {
        if (!visible()) return;
        me.keyboardDeleteNotice(e.kind === 'trash-stale' ? 'The line changed in another tab. It was not deleted.' : 'The line could not be moved to the Bin.');
      } finally { delete n._removingKey; }
    });
  };

  P.removeLine = function (id, focusId) {
    var me = this, n = this.nodes[id];
    if (!n) return;
    var ids = [];
    (function walk(x) { ids.push(x); me.kids(x).forEach(function (k) { walk(k.id); }); })(id);
    var trash = U.tree.trashPatch();
    ids.forEach(function (x) {
      var m = me.nodes[x];
      if (!m) return;
      var isNew = !!m._new;
      m.deleted = true;
      /* Its tags, fields and image stay stored (hidden) until it is deleted for good from the Recycle Bin. */
      if (me.tdata[x]) delete me.tdata[x];
      if (!isNew) me.bg(function () { return U.tree.patch(x, trash); }, x);
      delete me.timers[x];
    });
    if (this.sel === id) this.sel = null;
    this.draw(focusId ? { id: focusId } : null);
  };

  /* A move is computed from the position the person saw, not from a
     different parent or order that arrived after this Outline was drawn. */
  function shownPosition(n) { return { id: n.id, parent: n.parent, order: n.order, tab: n.tab }; }
  P.savePosition = function (n, previous, moveParent, anchors) {
    var me = this, parent = n.parent, order = n.order, binding = { owner: me.recoveryOwner, session: me.recoverySession };
    function notice(text) {
      U.fields.replaceInlineAlert(me.host, '.position-status', text, 'split-status position-status');
    }
    if (!Number.isFinite(order)) {
      n.parent = previous.parent; n.order = previous.order;
      queueMicrotask(function () { if (me.host.isConnected) notice('The lines at that position are too close together. No move was saved. Try another position.'); });
      return Promise.resolve(false);
    }
    if (n._new || n._storedTitle === undefined) return this.save(n.id, moveParent ? ['parent', 'order'] : ['order']);
    return this.bg(async function () {
      var result = await U.data.moveOneOutlineNode(n.id, previous, parent, order, anchors, function () { return itemRecoveryCurrent(binding); });
      var current = result.current;
      if (result.applied || !me.host.isConnected || !itemRecoveryCurrent(binding)) return;
      if (n.parent === parent && n.order === order) {
        if (!current || current.deleted) n.deleted = true;
        else { n.parent = current.parent; n.order = current.order; n.tab = current.tab; }
        me.draw();
      }
      notice('The line position changed in another tab. Your move was not applied. Refresh the outline before trying again.');
    }, n.id);
  };

  /* Structural moves: in (Tab), out (Shift+Tab), up, down. */
  P.move = function (id, how) {
    var n = this.nodes[id];
    if (!n) return;
    var previous = shownPosition(n), anchors = [];
    var sibs = this.kids(n.parent), i = sibs.findIndex(function (s) { return s.id === id; });
    this.flush(id);
    if (how === 'in') {
      if (i <= 0) return;
      var up = sibs[i - 1];
      var last = this.kids(up.id).pop();
      anchors.push(shownPosition(up)); if (last) anchors.push(shownPosition(last));
      n.order = this.orderAfter(up.id, last ? last.id : null, id, true);
      n.parent = up.id;
      if (fold(up.id) === 2) setFold(up.id, 0);
    } else if (how === 'out') {
      if (!n.parent || n.parent === this.root) return;
      var par = this.nodes[n.parent];
      if (!par) return;
      anchors.push(shownPosition(par));
      n.order = this.orderAfter(par.parent, par.id, id, true);
      n.parent = par.parent;
    } else if (how === 'up') {
      if (i <= 0) return;
      anchors.push(shownPosition(sibs[i - 1])); if (i >= 2) anchors.push(shownPosition(sibs[i - 2]));
      n.order = this.orderAfter(n.parent, i >= 2 ? sibs[i - 2].id : null, id, true);
    } else if (how === 'down') {
      if (i < 0 || i >= sibs.length - 1) return;
      anchors.push(shownPosition(sibs[i + 1]));
      n.order = this.orderAfter(n.parent, sibs[i + 1].id, id, true);
    } else return;
    /* flush() handles an actual title edit. The outline snapshot may have an
       old title (or, for a reorder, an old parent) written by another tab. */
    this.savePosition(n, previous, how === 'in' || how === 'out', anchors);
    if (U.select && U.select.on()) { this.draw(); return; }   /* select mode: no focus, so no keyboard */
    var pos = null, ta = this.taOf(id);
    if (ta && document.activeElement === ta) pos = ta.selectionStart;
    this.draw({ id: id, pos: pos == null ? undefined : pos });
    if (pos == null) { var r = this.rowOf(id); if (r) r.classList.add('sel'); }
  };

  P.saveCheckbox = function (n, before, style) {
    if (n._new || n._storedTitle === undefined) return this.save(n.id, style ? ['cb', 'plain'] : ['cb']);
    var me = this, desired = n.cb, binding = { owner: me.recoveryOwner, session: me.recoverySession };
    var taskTags = !before && !style ? this.tagsOf(n.id).filter(function (d) { return d.task; }).map(function (d) { return d.id; }) : [];
    if (taskTags.length) {
      var current;
      return this.bg(async function () {
        current = await U.tags.setItemDone(n.id, taskTags, before, desired, function () { checkItemRecoveryAccount(binding); });
      }, n.id).then(async function (saved) {
        if (!saved || current || !me.host.isConnected || !itemRecoveryCurrent(binding)) return;
        if (n.cb === desired) { n.cb = before; me.redrawRow(n.id); }
        await U.modal.ask('Task status changed', 'This line or its task tag changed in another tab. The checkbox was not updated.',
          [{ label: 'OK', value: true, primary: true }], true);
        if (me.host.isConnected && itemRecoveryCurrent(binding)) U.refresh();
      });
    }
    return this.bg(async function () {
      var refused = false;
      var current = await U.tree.change(n.id, function (latest) {
        if (!itemRecoveryCurrent(binding) || latest.deleted || (latest.cb !== before && latest.cb !== desired)) { refused = true; return; }
        if (latest.cb === desired) return;
        var patch = { cb: desired };
        if (style) patch.plain = !!(desired || isPlain(latest));
        return patch;
      });
      if ((!refused && current) || !me.host.isConnected || !itemRecoveryCurrent(binding)) return;
      if (n.cb === desired) {
        if (!current || current.deleted) { n.deleted = true; me.draw(); }
        else { n.cb = current.cb; n.plain = current.plain; me.redrawRow(n.id); }
      }
      U.fields.replaceInlineAlert(me.host, '.checkbox-status', 'The checkbox changed in another tab. Your change was not applied.', 'split-status checkbox-status');
    }, n.id);
  };

  /* Action of the phone actions bar, on the selected line. */
  P.act = function (name) {
    var id = this.sel;
    if (!id || !this.nodes[id] || this.nodes[id].deleted) { this.pendingAct = name; U.outline.tool.setPending(name); return; }
    var n = this.nodes[id];
    if (name === 'chk') {
      var before = n.cb, task = this.isTask(id);
      if (task) n.cb = n.cb === 2 ? 1 : 2;
      else {
        n.cb = n.cb ? 0 : 1;
        /* As with the slash menu, removing the mark does not turn the line into a page. */
        this.markPlain(n);
      }
      Promise.resolve(this.saveCheckbox(n, before, !task)).then(function () { if (U.alerts) U.alerts.refresh(); });
      this.draw({ id: id });
    } else if (name === 'in') this.move(id, 'in');
    else if (name === 'out') this.move(id, 'out');
    else if (name === 'up') this.move(id, 'up');
    else if (name === 'down') this.move(id, 'down');
    else if (name === 'hash' || name === 'slash') {
      var ta = this.taOf(id);
      if (!ta) return;
      ta.focus();
      var pos = ta.selectionStart, v = ta.value, add = (pos > 0 && !/\s/.test(v.charAt(pos - 1)) ? ' ' : '') + (name === 'slash' ? '/' : '#');
      ta.value = v.slice(0, pos) + add + v.slice(pos);
      var np = pos + add.length;
      ta.setSelectionRange(np, np);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (name === 'at') this.doRef(id);
    else if (name === 'attach') this.doFile(id);
  };

  /* ---------- bullet: open page, or long press to drag ---------- */
  P.bindBullet = function (bul, item, noopen) {
    var me = this, timer = 0, sx = 0, sy = 0, dragging = false, pid = null;
    function idOf() { return item.dataset.id; }
    bul.addEventListener('pointerdown', function (e) {
      if (e.button && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY; dragging = false; pid = e.pointerId;
      clearTimeout(timer);
      timer = setTimeout(function () {
        dragging = true;
        try { bul.setPointerCapture(pid); } catch (x) { /* ignore */ }
        me.startDrag(idOf(), item, bul, sx, sy);
      }, 380);
    });
    bul.addEventListener('pointermove', function (e) {
      if (dragging) { e.preventDefault(); me.dragTo(e.clientX, e.clientY); return; }
      if (timer && (Math.abs(e.clientX - sx) > 9 || Math.abs(e.clientY - sy) > 9)) { clearTimeout(timer); timer = 0; }
    });
    function up(e) {
      clearTimeout(timer);
      var was = timer;
      timer = 0;
      if (dragging) { dragging = false; me.endDrag(e.type !== 'pointercancel'); return; }
      if (e.type === 'pointerup' && was && !noopen) { U.go('p/' + idOf()); }
    }
    bul.addEventListener('pointerup', up);
    bul.addEventListener('pointercancel', up);
    bul.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    bul.addEventListener('click', function (e) { if (e.detail === 0 && !noopen) U.go('p/' + idOf()); });   /* keyboard */
  };

  P.startDrag = function (id, item, bul, x, y) {
    var line = item.firstChild;
    this.drag = { id: id, item: item, x0: x, y0: y, bul: bul, mark: el('div', null, 'dropmark'), to: null };
    line.classList.add('dragging');
    bul.classList.add('big');
    document.body.classList.add('dragmode');
    document.body.appendChild(this.drag.mark);
    if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* ignore */ }
    this.dragNow(x, y);
  };

  /* the finger can move many times per frame: the drop spot is worked out once per frame */
  P.dragTo = function (x, y) {
    var d = this.drag, me = this;
    if (!d) return;
    d.px = x; d.py = y;
    if (!d.raf) d.raf = requestAnimationFrame(function () { d.raf = 0; if (me.drag === d) me.dragNow(d.px, d.py); });
  };

  P.dragNow = function (x, y) {
    var d = this.drag;
    if (!d) return;
    var line = d.item.firstChild;
    line.style.setProperty('--dy', (y - d.y0) + 'px');
    var rows = Array.prototype.filter.call(this.host.querySelectorAll('.oitem'), function (it) {
      return !d.item.contains(it);
    });
    var hit = null, where = 'after';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i].firstChild.getBoundingClientRect();
      if (y < r.top + r.height / 2) { hit = rows[i]; where = 'before'; break; }
      if (y < r.bottom || i === rows.length - 1) { hit = rows[i]; where = 'after'; if (y < r.bottom) break; }
    }
    d.to = null;
    if (!hit) { d.mark.style.display = 'none'; return; }
    var hid = hit.dataset.id, hr = hit.firstChild.getBoundingClientRect();
    var mode = where === 'before' ? 'before' : 'after';
    if (mode === 'after' && this.kids(hid).length && fold(hid) < 2) mode = 'first';
    if (mode === 'after' && x - d.x0 > 32) mode = 'child';
    d.to = { id: hid, mode: mode };
    var top = where === 'before' ? hr.top : hr.bottom, left = hr.left + (mode === 'child' || mode === 'first' ? 34 : 6);
    d.mark.style.display = 'block';
    var Zd = Zf();
    d.mark.style.top = top / Zd + 'px';
    d.mark.style.left = left / Zd + 'px';
    d.mark.style.width = Math.max(40, (hr.right - left) / Zd) + 'px';
  };

  P.endDrag = function (apply) {
    var d = this.drag;
    if (!d) return;
    if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; this.dragNow(d.px, d.py); }
    this.drag = null;
    d.mark.remove();
    document.body.classList.remove('dragmode');
    var n = this.nodes[d.id], to = d.to;
    if (apply && to && n) {
      var t = this.nodes[to.id];
      if (t && !this.inSubtree(to.id, d.id)) {
        var previous = shownPosition(n), anchors = [shownPosition(t)];
        if (to.mode === 'child') {
          var last = this.kids(t.id).filter(function (child) { return child.id !== n.id; }).pop();
          if (last) anchors.push(shownPosition(last));
          n.order = this.orderAfter(t.id, last ? last.id : null, d.id, true); n.parent = t.id;
          if (fold(t.id) === 2) setFold(t.id, 0);
        }
        else if (to.mode === 'first') { n.order = this.orderAfter(t.id, null, d.id, true); n.parent = t.id; }
        else if (to.mode === 'after') { n.order = this.orderAfter(t.parent, t.id, d.id, true); n.parent = t.parent; }
        else {
          var sibs = this.kids(t.parent).filter(function (s) { return s.id !== d.id; });
          var i = sibs.findIndex(function (s) { return s.id === t.id; });
          if (i > 0) anchors.push(shownPosition(sibs[i - 1]));
          n.order = this.orderAfter(t.parent, i > 0 ? sibs[i - 1].id : null, d.id, true);
          n.parent = t.parent;
        }
        this.savePosition(n, previous, true, anchors);
      }
    }
    this.draw();
  };

  /* ---------- lifecycle ---------- */

  function outlineVisible(o) {
    return o.host.isConnected && (U.outline.current === o || !!(addbar && addbar.outline === o));
  }

  function retireOutline(o) {
    if (!o) return;
    /* Failures after a split do not carry text into another page or sign-in.
       The committed original was never shortened; the broader draft journal
       is separate work. While editing this line, renewal must still wait. */
    unsavedSplitText.forEach(function (owner, n) { if (owner === o) unsavedSplitText.delete(n); });
    o.flushAll();
    o.closeMenu();
    if (o.ro) o.ro.disconnect();
  }

  /* Pending title saves are written when the page is hidden or closed: one listener for the page that is on screen
     (each page used to add its own, and they were never removed). */
  function flushCurrent() {
    var o = U.outline && U.outline.current;
    if (o) o.flushAll();
    if (addbar && addbar.outline) addbar.outline.flushAll();
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) flushCurrent(); });
  addEventListener('pagehide', function () {
    var o = U.outline && U.outline.current;
    if (o && o.menu && o.menu.kind === 'hash') o.closeMenu();
    flushCurrent();
  });

  /* A tag field with data, edited in place on the line. */
  P.tagEditor = function (n, row) {
    var me = this, r = el('div', null, 'ofrow edit');
    r.dataset.tagId = row.tag;
    r.dataset.fieldId = row.def.id;
    var nm = el('span', null, 'ofname');
    nm.appendChild(icon(row.type, 'ic'));
    nm.appendChild(el('span', row.name || 'Field'));
    r.appendChild(nm);
    var v = el('span', null, 'ofval');
    var tv = (me.tdata[n.id] && me.tdata[n.id].values[row.tag]) || {};
    var td = me.tagsOf(n.id).filter(function (g) { return g.id === row.tag; })[0];
    /* lit date icons take the owning tag's color */
    if (td && td.color) setColor(r, td.color);
    var dn = !!td && U.fields.isDone(td, tv, n);
    function set(values, retryPending) {
      var d = me.tdata[n.id];
      if (!d || d.tags.indexOf(row.tag) < 0) return false;
      var local = d.values[row.tag] || (d.values[row.tag] = {}), previous = {};
      var keys = Object.keys(values), snapshot = structuredClone(values);
      keys.forEach(function (id) { previous[id] = local[id]; local[id] = values[id]; });
      function field(data) { return data.tags.indexOf(row.tag) >= 0 ? data.values[row.tag] || {} : null; }
      function describe(fields) {
        var value = fields[row.def.id];
        if (row.type === 'checkbox') return value ? 'Checked' : 'Unchecked';
        if (row.type === 'options') {
          var o = (row.def.options || []).find(function (option) { return option.id === value; });
          return o ? o.label : value ? 'Selected option' : 'Not set';
        }
        if (row.type === 'node') {
          var node = value && me.nodes[value];
          return node ? node.title || 'Untitled page' : value ? 'Selected page' : 'Not set';
        }
        if (row.type === 'date') return (value || 'No date') + ' | Reminder: ' + (fields[U.fields.remKey(row.def)] === 'at' ? 'on' : 'off') + ' | Repeat: ' + (fields[U.fields.repKey(row.def)] || 'none');
        if (value && typeof value === 'object') return value.name || 'Selected file';
        return value == null ? '' : String(value);
      }
      var check = checkFieldChange({ owner: me.recoveryOwner, session: me.recoverySession }, async function () { return field(await U.tags.dataOf(n.id)); }, previous, snapshot, function (saved) {
        if (saved) keys.forEach(function (id) { if (sameFieldValue(local[id], snapshot[id])) local[id] = saved[id]; });
        else if (me.tdata[n.id] === d) { d.tags = d.tags.filter(function (id) { return id !== row.tag; }); delete d.values[row.tag]; }
        if (me.host.isConnected) me.redrawRow(n.id);
      }, describe);
      return saveTask(n.id, async function () {
        await U.tags.setValues(n.id, row.tag, snapshot, function (latest) { check(field(latest)); }, row.def);
        if (U.alerts) U.alerts.refresh();
      }, retryPending);
    }
    function date(value, reminder, repeat) {
      return set({ [row.def.id]: value, [U.fields.remKey(row.def)]: reminder, [U.fields.repKey(row.def)]: repeat }, true);
    }
    var ctl = U.page.editor(row.def, row.value, n.id, function (val) { return set({ [row.def.id]: val }); },
      function () { me.redrawRow(n.id); }, { vals: tv, done: dn, hasDate: !!td && td.fields.some(function (g) { return g.type === 'date'; }), setDate: date });
    if (ctl) { if (row.type === 'date') ctl.classList.add('item-date'); v.appendChild(ctl); }
    r.appendChild(v);
    return r;
  };

  P.appendInlineField = function (n, field) {
    var initialTitle = n._storedTitle, title = n.title, editTitle = title !== initialTitle;
    var entry = structuredClone(field), reviewedTitle;
    var me = this;
    async function review() {
      var current = (await U.tree.load()).get(n.id);
      var latest = current && !current.deleted;
      var choices = latest ? [
        { label: 'Cancel and reopen', value: 'cancel' },
        { label: 'Keep saved title and add field', value: 'keep', primary: true }
      ] : [{ label: 'Cancel and reopen', value: 'cancel', primary: true }];
      var detail = titleReviewDetails(latest && current, title);
      var choice = await U.modal.ask('Review title before adding field', detail, choices, null, 'inline-field-review');
      if (choice === 'keep') { reviewedTitle = current.title; return 'retry'; }
      if (choice === 'cancel') {
        n.fl = n.fl.filter(function (f) { return f.id !== entry.id; });
        if (latest && n.title === title) n.title = n._storedTitle = current.title;
        if (me.host.isConnected) me.redrawRow(n.id);
        return 'cancel';
      }
    }
    async function add() {
      var saved = await U.tree.change(n.id, function (latest) {
        if (latest.deleted) throw inlineStateError('This line is no longer available.', review);
        if (latest.fl.some(function (f) { return f.id === entry.id; })) return;
        var conflict = reviewedTitle !== undefined ? latest.title !== reviewedTitle :
          editTitle && latest.title !== initialTitle && latest.title !== title;
        if (conflict) throw inlineStateError('The title changed in another tab. The new field was not saved.', review);
        return { title: reviewedTitle === undefined && editTitle ? title : undefined, fl: latest.fl.concat([entry]), plain: true };
      });
      if (!saved) throw inlineStateError('This line is no longer available.', review);
      if (editTitle) n._storedTitle = saved.title;
    }
    add.inlineField = field.id;
    return this.bg(add, n.id);
  };

  function inlineStateError(message, review) {
    var err = new Error(message); err.kind = 'inline-field-state'; err.review = review; return err;
  }

  function sameFieldValue(a, b) {
    return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
  }
  function checkFieldChange(binding, load, expected, pending, onCancel, describe) {
    var keys = Object.keys(pending);
    var now = function () { return itemRecoveryCurrent(binding); };
    var approved = false;
    function details(saved) {
      var detail = document.createDocumentFragment();
      if (!saved) detail.append('This field is no longer available.');
      function line(label, value) {
        if (detail.childNodes.length) detail.append('\n');
        var row = U.el('span', label + ': ', 'review-title-line');
        var text = U.el('bdi', value || '(empty)', 'review-title-value');
        text.dir = 'auto'; row.appendChild(text); detail.appendChild(row);
      }
      if (saved) line('Saved value', describe(saved));
      line('Your pending change', describe(pending));
      return detail;
    }
    async function review() {
      if (!now()) return 'cancel';
      var saved = await load();
      if (!now()) return 'cancel';
      var choices = [{ label: saved ? 'Keep saved value' : 'Close without saving', value: 'cancel', primary: true }];
      if (saved) choices.push({ label: 'Apply my change', value: 'replace' });
      var allowed = function () { return now(); };
      activeFieldReview = allowed;
      try {
        var choice = await U.modal.ask('Review field change', details(saved), choices, null, 'inline-field-review outline-field-review');
        if (!now()) return 'cancel';
        if (choice === 'replace') { expected = saved; approved = true; return 'retry'; }
        if (choice === 'cancel') {
          var current = await load();
          if (now()) onCancel(current);
          return 'cancel';
        }
      } finally { if (activeFieldReview === allowed) activeFieldReview = null; }
    }
    review.label = 'Review field change'; review.reconcilesOnCancel = true;
    return function (current) {
      if (!now()) throw inlineStateError('The account changed. Reopen the page before editing.', review);
      if (!current) throw inlineStateError('This field is no longer available.', review);
      if (!keys.every(function (k) { return sameFieldValue(current[k], expected[k]) || (!approved && sameFieldValue(current[k], pending[k])); })) {
        throw inlineStateError('The saved field changed in another tab. Your change was not saved.', review);
      }
    };
  }

  async function saveReviewedName(binding, before, pending, load, write) {
    var check = checkFieldChange(binding, async function () {
      var current = await load();
      return current == null ? null : { value: current };
    }, { value: before }, { value: pending }, function () {}, function (x) { return x.value; });
    // A choice is valid only against the very value shown in its review.
    for (;;) {
      try {
        await write(function (value) { check(value == null ? null : { value: value }); });
        return true;
      } catch (e) {
        if (!e || !e.review) throw e;
        if (await e.review() !== 'retry') return false;
      }
    }
  }

  P.saveInlineField = function (n, fid, type, edit, previous) {
    if (n._new) return this.save(n.id, ['fl']);
    var me = this;
    function field(latest) {
      return latest && !latest.deleted && latest.fl.find(function (f) { return f.id === fid && f.type === type; });
    }
    function view(f) { return f && type === 'date' && 'value' in edit ? U.fields.inlineDate(f) : f; }
    function display(f) {
      if (type === 'date' && 'value' in edit) return (f.value || 'No date') + ' | Reminder: ' + (f.reminder === 'at' ? 'on' : 'off') + ' | Repeat: ' + (f.repeat || 'none');
      var k = Object.keys(edit)[0]; return f[k] == null ? '' : String(f[k]);
    }
    var check = checkFieldChange({ owner: me.recoveryOwner, session: me.recoverySession }, async function () { return view(field((await U.tree.load()).get(n.id))); }, previous, edit, function (current) {
      var local = field(n);
      if (current && local) Object.keys(edit).forEach(function (k) { if (local[k] === edit[k]) local[k] = current[k]; });
      if (!current && local) n.fl = n.fl.filter(function (f) { return f !== local; });
      if (me.host.isConnected) me.redrawRow(n.id);
    }, display);
    // Save only the edited property of the current field. A stale outline
    // must not replace other fields, or recreate a removed field or page.
    async function update() {
      var saved = await U.tree.change(n.id, function (latest) {
        var current = field(latest);
        if (!current) throw inlineStateError('This field is no longer available.');
        check(view(current));
        return { fl: latest.fl.map(function (f) { return f === current ? Object.assign({}, f, edit) : f; }) };
      });
      if (!saved) throw inlineStateError('This field is no longer available.');
      if (type === 'date' && U.alerts) U.alerts.refresh();
    }
    update.inlineField = fid;
    update.preserveQueued = true;
    return this.bg(update, n.id);
  };

  P.inlineEditor = function (n, fid) {
    var me = this, f = n.fl.filter(function (x) { return x.id === fid; })[0];
    var row = el('div', null, 'ofrow edit');
    row.dataset.inlineField = fid;
    /* A field with a value drops its type icon and reads as one plain line "Label | value", the label in the
       parent line's first tag color. Empty fields keep the normal boxed look. */
    var filled = f.value != null && String(f.value).trim() !== '';
    if (filled) row.classList.add('filled');
    if (filled) { var pn = me.nodes[n.parent], pt = pn ? me.tagsOf(pn.id) : []; if (pt.length) setColor(row, pt[0].color); }
    var nm = el('span', null, 'ofname');
    nm.appendChild(icon(f.type, 'ic'));
    var fn = el('input');
    fn.type = 'text';
    fn.className = 'fn';
    fn.value = f.name;
    fn.placeholder = 'Name';
    fn.setAttribute('aria-label', 'Field name'); fn.dir = 'auto';
    fn.addEventListener('change', function () {
      var before = f.name; f.name = fn.value.trim();
      me.saveInlineField(n, fid, f.type, { name: f.name }, { name: before });
    });
    /* The label hugs its text pixel-exact (measured by the shared mirror span, not guessed), so the
       bar sits one space after it. The row is detached while it is built, so the first measure runs after it lands. */
    var fitName = function () { if (filled) fn.style.width = measureFn(fn.value || '') + 4 + 'px'; };
    setTimeout(fitName, 0);
    fn.addEventListener('input', fitName);
    nm.appendChild(fn);
    fitName();
    row.appendChild(nm);
    if (filled) row.appendChild(el('span', ' | ', 'fsep'));
    var v = el('span', null, 'ofval');
    if (f.type === 'text') {
      /* Free text: a box that grows with its content, every line visible, no cropping. */
      var ta = el('textarea');
      ta.className = 'fv fvt';
      ta.rows = 1;
      ta.value = f.value == null ? '' : f.value;
      ta.placeholder = 'Empty';
      ta.setAttribute('aria-label', 'Field value'); ta.dir = 'auto';
      var grow = function () { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
      ta.addEventListener('input', grow);
      ta.addEventListener('change', function () {
        var before = f.value; f.value = ta.value;
        me.saveInlineField(n, fid, f.type, { value: f.value }, { value: before });
        if ((f.value.trim() !== '') !== filled) me.redrawRow(n.id);
      });
      v.appendChild(ta);
      setTimeout(grow, 0);
    } else if (f.type === 'date') {
      var F = U.fields;
      var dateCtx = F.inlineDateContext(f, function (value, reminder, repeat) {
        var before = F.inlineDate(f), pending = F.inlineDate({ value: value, reminder: reminder, repeat: repeat });
        if (sameFieldValue(before, pending)) return true;
        Object.assign(f, pending);
        return me.saveInlineField(n, fid, f.type, pending, before);
      }, n.cb === 2);
      var date = U.page.editor(f, f.value, n.id, null, function () { me.redrawRow(n.id); }, dateCtx);
      date.classList.add('item-date');
      v.appendChild(date);
    } else {
      var inp = el('input');
      inp.type = f.type === 'number' ? 'number' : 'text';
      inp.className = 'fv';
      inp.value = f.value == null ? '' : f.value;
      inp.placeholder = f.type === 'url' ? 'https://' : 'Empty';
      inp.setAttribute('aria-label', 'Field value');
      inp.addEventListener('change', function () {
        var before = f.value; f.value = f.type === 'number' && inp.value !== '' ? +inp.value : inp.value;
        me.saveInlineField(n, fid, f.type, { value: f.value }, { value: before });
        var now = f.value != null && String(f.value).trim() !== '';
        if (now !== filled) me.redrawRow(n.id);
      });
      v.appendChild(inp);
    }
    row.appendChild(v);
    return row;
  };

  /* ============ Actions bar (phone) ============ */
  var tool = {
    el: null, pending: null, on: false,
    ACTIONS: [
      ['chk', 'checkbox', 'Checkbox'], ['out', 'outd', 'Outdent'], ['in', 'ind', 'Indent'], ['up', 'up', 'Move up'],
      ['down', 'down', 'Move down'], ['hash', null, 'Tag'], ['slash', null, 'Blocks'], ['at', null, 'Reference'], ['attach', 'attach', 'Attach']
    ],
    build: function () {
      var bar = el('div', null, 'otool');
      bar.hidden = true;
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Line actions');
      tool.ACTIONS.forEach(function (a) {
        var b = el('button', null, 'kt');
        b.type = 'button';
        b.dataset.act = a[0];
        b.setAttribute('aria-label', a[2]);
        if (a[1]) b.appendChild(icon(a[1])); else b.appendChild(el('span', a[0] === 'hash' ? '#' : a[0] === 'slash' ? '/' : '@'));
        b.addEventListener('mousedown', function (e) { e.preventDefault(); });
        b.addEventListener('click', function () {
          if (U.select && U.select.on()) { U.select.act(a[0]); return; }
          var o = U.outline.current;
          if (o && o.host.isConnected) o.act(a[0]);
        });
        bar.appendChild(b);
      });
      document.body.appendChild(bar);
      tool.el = bar;
      if (window.visualViewport) {
        visualViewport.addEventListener('resize', tool.place);
        visualViewport.addEventListener('scroll', tool.place);
      }
      addEventListener('resize', tool.place);
    },
    /* Height of the on-screen keyboard (0 when closed). */
    kbHeight: function () {
      var vv = window.visualViewport;
      if (!vv) return 0;
      /* no text field has focus, so no keyboard is open: the viewport still reports the old keyboard for a moment after select mode closes it */
      var ae = document.activeElement;
      if (!ae || !(ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))) return 0;
      var h = window.innerHeight - vv.height - vv.offsetTop;
      return h > 120 ? h : 0;
    },
    place: function () {
      var kb = tool.kbHeight(), bb = document.getElementById('bbar');
      document.body.classList.toggle('kbopen', kb > 0);
      if (!tool.el) return;
      var bottom = kb > 0 ? kb / Zf() : ((bb && bb.offsetHeight) || 54) + 16 + 10;
      tool.el.style.bottom = bottom + 'px';
    },
    show: function () {
      if (!tool.el) tool.build();
      tool.el.hidden = false;
      tool.on = true;
      tool.place();
    },
    hide: function () { if (tool.el) tool.el.hidden = true; tool.on = false; tool.setPending(null); },
    setPending: function (a) {
      tool.pending = a;
      if (!tool.el) return;
      Array.prototype.forEach.call(tool.el.querySelectorAll('.kt'), function (b) { b.classList.toggle('wait', b.dataset.act === a); });
      tool.el.classList.toggle('waiting', !!a);
    }
  };

  /* The bar shows while a line is being edited (touch screens and narrow screens) and hides on leaving the lines. */
  (function () {
    document.addEventListener('focusin', function (e) {
      var o = U.outline.current;
      if (!o || !o.host.isConnected || !touchy()) return;
      if (e.target.classList && e.target.classList.contains('ltxt') && o.host.contains(e.target) && !e.target.readOnly) tool.show();
    });
    document.addEventListener('focusout', function () {
      setTimeout(function () {
        var a = document.activeElement;
        var o = U.outline.current;
        if (a && a.classList && a.classList.contains('ltxt') && o && o.host.contains(a)) return;
        tool.hide();
      }, 60);
    });
  })();

  /* The page outline and the dock's provisional outline have independent drafts. */
  function activeMenu() {
    var o = U.outline.current;
    if (o && o.menu) return o;
    return addbar.outline && addbar.outline.menu ? addbar.outline : null;
  }
  function placeActiveMenu() { var o = activeMenu(); if (o && o.host.isConnected) o.placeMenu(); }
  if (window.visualViewport) visualViewport.addEventListener('resize', placeActiveMenu);
  addEventListener('resize', placeActiveMenu);
  document.addEventListener('keydown', function (e) {
    var o = activeMenu();
    if (o && o.menu.anchor && (document.activeElement === document.body || e.target === o.menu.anchor || e.target === o.menu.control)) o.menuKey(e);
  }, true);
  document.addEventListener('pointerdown', function (e) {
    var o = activeMenu();
    if (o && o.menu.el && !o.menu.el.contains(e.target)) o.dismissMenu();
  }, true);

  function lastChild(o) { var kids = o.kids(o.root); return kids.length ? kids[kids.length - 1].id : null; }
  function openBlocks(o, input, control, compact) {
    var v = input.value, restore = control && control === document.activeElement;
    input.value = '';
    input.blur();
    var n = o.newNode(o.root, lastChild(o), v, { _fromBar: true, _homeBlock: compact, _composerInput: input });
    o.draw();
    var ta = o.taOf(n.id);
    if (!ta) return;
    ta.value = v + '/';
    o.openMenu('slash', n.id, ta, v.length, '', input);
    if (o.menu && control) {
      o.menu.control = control; control.setAttribute('aria-expanded', 'true');
      if (restore) control.focus({preventScroll:true});
    }
  }

  function lineInput(className, label, add, blocks) {
    var input = el('input', null, className);
    input.type = 'text'; input.placeholder = 'Add a line'; input.dir = 'auto';
    input.setAttribute('aria-label', label); input.autocomplete = 'off'; input.enterKeyHint = 'done';
    input.addEventListener('keydown', function (e) {
      if (!e.defaultPrevented && !e.isComposing && e.key === 'Enter') { e.preventDefault(); add(input); }
    });
    input.addEventListener('input', function (e) {
      if (!e.isComposing && input.value.trim() === '/') { input.value = ''; blocks(input); }
    });
    return input;
  }
  function blockButton(className, click) {
    var b = el('button', null, className);
    b.type = 'button'; b.setAttribute('aria-label', 'Blocks'); b.setAttribute('aria-expanded', 'false');
    b.appendChild(el('span', '/', 'abslash')).setAttribute('aria-hidden', 'true');
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function () { click(b); });
    return b;
  }

  var addbar = {
    el: null, inp: null, outline: null, binding: null,
    entryRoute: null, entryDrafts: new Map(),
    build: function () {
      var bar = el('div', null, 'addbar');
      bar.id = 'dock-composer'; bar.hidden = true;
      bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Add a line');
      var blocks = blockButton('abdot', addbar.blocks);
      var inp = lineInput('abin', 'Add a line to the selected tab', addbar.add, function () { addbar.blocks(); });
      var go = el('button', null, 'abgo');
      go.type = 'button'; go.setAttribute('aria-expanded','false');
      var label = el('bdi', 'Default', 'abtarget');
      go.append(label, U.fields.svg('chevd'));
      go.onclick = addbar.togglePicker;
      var note = el('div', null, 'home-composer-status');
      note.hidden = true; note.setAttribute('role', 'status');
      var drafts = el('div', null, 'dock-composer-drafts');
      drafts.setAttribute('aria-label', 'Block drafts for the selected tab');
      bar.append(blocks, inp, go, note);
      document.getElementById('bbar').before(bar, drafts);
      addbar.el = bar; addbar.inp = inp; addbar.go = go; addbar.label = label;
      addbar.note = note; addbar.drafts = drafts; addbar.blockButton = blocks;
      addbar.showTarget();
      inp.addEventListener('input', function () {
        if (!addbar.defaultReview && inp.value && !addbar.contextual && !addbar.target) addbar.defaultReview = addbar.defaultTarget;
        if (!inp.value && !addbar.preparing) { addbar.defaultReview = null; addbar.showTarget(); }
      });
      bar.addEventListener('focusout', function (e) { if (!bar.contains(e.relatedTarget)) addbar.closePicker(false); });
      if (window.visualViewport) {
        visualViewport.addEventListener('resize', addbar.place);
        visualViewport.addEventListener('scroll', addbar.place);
      }
      addEventListener('resize', addbar.place);
    },
    previewDefault: function (tab) {
      if (!addbar.binding || !addbar.el) return;
      addbar.defaultTarget = tab || { name:'Default' };
      if (!addbar.defaultReview) addbar.showTarget();
    },
    say: function (text) { addbar.note.textContent = text; addbar.note.hidden = !text; },
    showTarget: function () {
      var page = addbar.pageTarget || addbar.localTarget, tab = addbar.target;
      var target = tab || page || (!addbar.contextual && (addbar.defaultReview || addbar.defaultTarget)), type = !tab && addbar.entryRoute && addbar.entryRoute.startsWith('p/') ? 'page' : 'tab';
      addbar.label.textContent = target ? target.name || 'Untitled' : 'Choose destination';
      addbar.go.setAttribute('aria-label', target ? 'Choose where the line goes (current ' + type + ': ' + addbar.label.textContent + ')' : 'Choose where the line goes');
    },
    context: function (route) {
      var page = U.outline.current;
      return page && page.composerRoute === route && page.composerSeq === U._renderSeq && outlineVisible(page) ? page : null;
    },
    syncEntry: function () {
      var route = U.current, contextual = /^[hp]\//.test(route);
      addbar.contextual = contextual;
      if (route !== addbar.entryRoute) {
        var menu = activeMenu();
        if (menu && menu.menu.anchor === addbar.inp) menu.dismissMenu();
        if (addbar.entryRoute !== null) {
          if (addbar.inp.value) addbar.entryDrafts.set(addbar.entryRoute, {text:addbar.inp.value, reviewed:addbar.defaultReview, target:addbar.target, page:addbar.pageTarget});
          else addbar.entryDrafts.delete(addbar.entryRoute);
        }
        if (tool.on) tool.hide();
        addbar.entryRoute = route;
        var draft = addbar.entryDrafts.get(route);
        addbar.pageTarget = draft && draft.page; addbar.target = draft && draft.target;
        addbar.defaultReview = draft && draft.reviewed;
        ++addbar.pageRequest;
        addbar.inp.value = draft ? draft.text : '';
        addbar.say(''); addbar.closePicker(false);
      }
      var page = contextual && addbar.context(route), root = page && page.root && page.nodes[page.root];
      var name = page ? (root ? U.pageLabel.title(root) : page.opts && page.opts.tabName) : '';
      addbar.localTarget = page ? { name: name } : null;
      addbar.inp.disabled = addbar.blockButton.disabled = addbar.go.disabled = !addbar.binding || (contextual && !page);
      addbar.inp.setAttribute('aria-label', contextual ? (route[0] === 'h' ? 'Add a line to this tab' : 'Add a child line to this item') : 'Add a line to the selected tab');
      addbar.showTarget();
      return contextual ? route : '';
    },
    hasBlockDraft: function () { return !!addbar.drafts.querySelector('.home-block-line'); },
    closePicker: function (focus) {
      ++addbar.request;
      if (!addbar.pick) return;
      var pick = addbar.pick; addbar.pick = null; pick.remove();
      if (addbar.releaseLayer) { addbar.releaseLayer(); addbar.releaseLayer = null; }
      addbar.go.setAttribute('aria-expanded','false');
      if (focus) addbar.go.focus({preventScroll:true});
    },
    request: 0, pageRequest: 0,
    togglePicker: async function () {
      if (addbar.pick) { addbar.closePicker(true); return; }
      if (!addbar.binding || addbar.committing) return;
      var route = addbar.syncEntry();
      var here = route && addbar.context(route);
      if (route && !here || addbar.preparing) return;
      if (addbar.drafts.querySelector('.home-block-line') || here && here.menu && here.menu.anchor === addbar.inp) {
        addbar.say('Finish or cancel the open block before changing destinations.'); return;
      }
      var request = ++addbar.request, seq = U._renderSeq, binding = addbar.binding, tabs;
      try { tabs = await U.home.load(); checkItemRecoveryAccount(binding); }
      catch (e) { if (request === addbar.request) addbar.say('Could not load the saved tabs. Try again.'); return; }
      if (request !== addbar.request || seq !== U._renderSeq || addbar.el.hidden) return;
      var pick = el('div', null, 'abpick');
      pick.setAttribute('role','group'); pick.setAttribute('aria-label','Choose where the line goes');
      function option(name, on, chosen) {
        var row = el('button', null, 'abp-row' + (on ? ' on' : ''));
        row.type = 'button'; row.setAttribute('aria-pressed', String(on));
        row.append(U.home.composerTabDot(), el('bdi', name, 'abp-lab'));
        row.onclick = function () {
          if (!itemRecoveryCurrent(binding)) { addbar.reset(); return; }
          addbar.closePicker(true); addbar.say(''); addbar.defaultReview = null; chosen();
          addbar.showTarget();
        };
        pick.appendChild(row);
      }
      var itemRoute = route.startsWith('p/'), tabId = route.startsWith('h/') && route.slice(2);
      if (itemRoute) option(U.pageLabel.title(here.nodes[here.root]), !addbar.pageTarget && !addbar.target, function () {
        addbar.target = addbar.pageTarget = null;
      });
      tabs.forEach(function (t) {
        if (!t.name.trim() || tabs.filter(function (tab) { return tab.id === t.id; }).length !== 1) return;
        var selected = addbar.target || (!route && addbar.defaultTarget);
        var on = selected ? selected.id === t.id : t.id === tabId;
        option(t.name, on, function () {
          addbar.pageTarget = null;
          addbar.target = t.id === tabId ? null : { id:t.id, name:t.name };
        });
      });
      if (here) option('Choose a page…', !!addbar.pageTarget, function () { addbar.choosePage(route); });
      if (!pick.firstElementChild) { addbar.say('No saved tabs are available.'); return; }
      addbar.pick = pick;
      addbar.el.appendChild(pick);
      addbar.releaseLayer = U.layers.push(function () { addbar.closePicker(true); }, {isOpen:function () { return !!addbar.pick; }});
      addbar.go.setAttribute('aria-expanded','true');
      (pick.querySelector('.on') || pick.firstElementChild).focus({preventScroll:true});
    },
    choosePage: async function (route) {
      var here = addbar.context(route), binding = addbar.binding, seq = U._renderSeq, request = ++addbar.pageRequest;
      if (!here || addbar.el.hidden || U.modal.isOpen()) return;
      if (addbar.drafts.querySelector('.home-block-line') || here.menu && here.menu.anchor === addbar.inp) {
        addbar.say('Finish or cancel the open block before changing pages.'); return;
      }
      function valid() { return request === addbar.pageRequest && seq === U._renderSeq && route === addbar.entryRoute && itemRecoveryCurrent(binding) && !addbar.el.hidden; }
      try {
        var loaded = await Promise.all([U.tree.load(), U.home.load()]);
        if (!valid()) return;
        var tree = loaded[0], top = here.root && tree.get(tree.path(here.root)[0]);
        var activeTab = route.startsWith('h/') ? route.slice(2) : top && top.tab || 'nd';
        var chosen = await pickPage(tree, null, { home: true, tabs: loaded[1], initialTab: activeTab, pagesOnly: true, groupsOnly: true, stillHere: valid });
        if (!chosen || !valid() || !loaded[0].visible(chosen)) return;
        addbar.target = null;
        addbar.pageTarget = chosen === here.root ? null : { id: chosen, name: U.pageLabel.title(loaded[0].get(chosen)) };
        addbar.syncEntry(); addbar.say('');
      } catch (e) { if (valid()) addbar.say('Could not open the page picker. Try again.'); }
    },
    prepareDestination: async function (route) {
      if (!route || addbar.target) return addbar.prepareSelectedTab();
      if (!addbar.pageTarget) return addbar.context(route);
      var target = addbar.pageTarget, binding = addbar.binding, seq = U._renderSeq;
      var existing = addbar.outline;
      if (existing && addbar.hasBlockDraft()) {
        if (existing.root === target.id) return existing;
        addbar.say('Finish or cancel the open block before changing pages.'); return null;
      }
      var chosen = new Outline(addbar.drafts, target.id);
      var homeTabs;
      try {
        homeTabs = await U.home.load(); await chosen.load(); checkItemRecoveryAccount(binding);
      } catch (e) { if (seq === U._renderSeq) addbar.say('Could not check the destination. Your text is still here.'); return null; }
      if (target !== addbar.pageTarget || seq !== U._renderSeq) return null;
      var node = chosen.tree.get(target.id);
      if (!node || !chosen.tree.visible(node.id) || !isRealPage(node, chosen.tagsOf(node.id).length) || U.pageLabel.title(node) !== target.name) {
        addbar.pageTarget = null; addbar.syncEntry();
        addbar.say('The chosen page changed or was removed. Your text is still here. Choose a page again.'); return null;
      }
      chosen.opts = { compactHome: true, homeTabs: homeTabs };
      addbar.outline = chosen;
      return chosen;
    },
    reset: function () {
      addbar.closePicker(false);
      if (addbar.outline) {
        /* The account no longer owns these provisional editors. Do not flush their rows into it. */
        var old = addbar.outline;
        Object.keys(old.timers).forEach(function (id) { clearTimeout(old.timers[id]); });
        old.closeMenu();
        if (old.ro) old.ro.disconnect();
        addbar.outline = null; addbar.drafts.replaceChildren();
      }
      ++addbar.pageRequest;
      addbar.binding = null; addbar.target = addbar.defaultTarget = addbar.defaultReview = addbar.localTarget = null; addbar.draftRoute = null; addbar.pageTarget = null; addbar.entryDrafts.clear(); addbar.entryRoute = null;
      if (addbar.inp) { addbar.inp.value = ''; addbar.say(''); addbar.showTarget(); }
    },
    prepareSelectedTab: async function () {
      if (!addbar.binding || addbar.committing) return null;
      var binding = addbar.binding, target = addbar.target, seq = U._renderSeq;
      if (addbar.hasBlockDraft()) {
        addbar.say('Finish or cancel the open block before adding another line.'); return null;
      }
      var o = new Outline(addbar.drafts, null);
      function check() {
        checkItemRecoveryAccount(binding);
        if (seq !== U._renderSeq) throw new Error('The composer route changed.');
      }
      try {
        check();
        if (!target) target = await U.home.composerDefault(check, addbar.defaultReview || addbar.defaultTarget);
        await o.load();
        var tabs = await U.home.load();
        check();
        var matches = tabs.filter(function (t) { return t.id === target.id && t.name === target.name; });
        if (matches.length !== 1 || tabs.filter(function (t) { return t.id === target.id; }).length !== 1) {
          addbar.target = null; addbar.showTarget();
          addbar.say('The chosen tab changed or was removed. Your text is still here. Choose a saved tab again.');
          return null;
        }
        o.opts = { tab: target.id === 'nd' ? '' : target.id, tabName:target.name, homeTabs:tabs, compactHome:true, dockComposer:true };
        addbar.outline = o;
        return o;
      } catch (e) {
        if (binding === addbar.binding && seq === U._renderSeq) {
          if (e && e.kind === 'home-composer-stale') {
            addbar.defaultReview = null; addbar.showTarget();
            addbar.say('The default tab changed. Your text is still here. Check the destination before saving.');
          } else addbar.say('Could not check the selected tab. Your text is still here. Try again.');
        }
        return null;
      }
    },
    add: async function () {
      if (!addbar.binding || addbar.committing || addbar.preparing) return;
      var route = addbar.syncEntry(), entry = addbar.entryRoute, v = addbar.inp.value, seq = U._renderSeq, binding = addbar.binding;
      if (!v.trim() || addbar.inp.disabled) return;
      addbar.preparing = true;
      var o;
      try { o = await addbar.prepareDestination(route); }
      finally { addbar.preparing = false; }
      if (!o || seq !== U._renderSeq || !itemRecoveryCurrent(binding) || addbar.inp.value !== v || addbar.el.hidden) return;
      var n = o.newNode(o.root, lastChild(o), v), moved, ok;
      addbar.committing = true; addbar.inp.readOnly = true;
      var override = route && (addbar.pageTarget || addbar.target);
      var staleSelected = route && !override ? null : function (message) { moved = message; };
      try { ok = await o.save(n.id, ['title'], staleSelected); }
      finally { addbar.committing = false; addbar.inp.readOnly = false; }
      if (binding !== addbar.binding || !itemRecoveryCurrent(binding)) return;
      var stillHere = entry === addbar.entryRoute;
      if (moved) {
        if (stillHere) { addbar.pageTarget = addbar.target = null; addbar.syncEntry(); }
        if (stillHere) addbar.say(moved + ' Your text is still here. Choose a destination again.');
        return;
      }
      if (stillHere && addbar.inp.value === v) { addbar.inp.value = ''; addbar.defaultReview = null; addbar.showTarget(); }
      var draft = addbar.entryDrafts.get(entry);
      if (draft && draft.text === v) addbar.entryDrafts.delete(entry);
      if (stillHere) addbar.say(ok ? '' : 'The line did not save. Check the save warning.');
      if (!route || override || !outlineVisible(o)) return;
      o.draw();
      var row = o.rowOf(n.id);
      if (row) row.scrollIntoView({block:'nearest'});
    },
    blocks: async function (control) {
      if (addbar.blockButton.getAttribute('aria-expanded') === 'true') {
        var open = activeMenu();
        if (open) { open.dismissMenu(); return; }
      }
      if (!addbar.binding || addbar.preparing || addbar.committing) return;
      var route = addbar.syncEntry(), entry = addbar.entryRoute, v = addbar.inp.value, seq = U._renderSeq, binding = addbar.binding;
      if (addbar.inp.disabled) return;
      addbar.preparing = true;
      var o;
      try { o = await addbar.prepareDestination(route); }
      finally { addbar.preparing = false; }
      if (o && seq === U._renderSeq && itemRecoveryCurrent(binding) && !addbar.el.hidden && v === addbar.inp.value) {
        addbar.say(''); addbar.defaultReview = null; addbar.showTarget();
        if (o === addbar.outline) { addbar.draftRoute = entry; addbar.drafts.hidden = false; }
        openBlocks(o, addbar.inp, control, !route || !!(addbar.pageTarget || addbar.target));
      }
    },
    place: function () {
      if (!addbar.el) return;
      var kb = tool.kbHeight();
      document.body.classList.toggle('kbopen', kb > 0);
      if (kb > 0) {
        var bottom = kb / Zf() + 8;
        addbar.el.style.bottom = bottom + 'px';
        addbar.drafts.style.setProperty('--draft-bottom', (bottom + 52) + 'px');
      } else {
        addbar.el.style.removeProperty('bottom');
        addbar.drafts.style.removeProperty('--draft-bottom');
      }
      placeActiveMenu();
    },
    sync: function () {
      if (!addbar.el) addbar.build();
      if (addbar.binding && !itemRecoveryCurrent(addbar.binding)) addbar.reset();
      var signedIn = U.session.signedIn() && !U.session.changing;
      if (signedIn && !addbar.binding) addbar.binding = itemRecoveryContext();
      var readOnlyRoute = /^(tags|search|tasks|graph)$/.test(U.current);
      if (signedIn) {
        var entering = addbar.entryRoute !== U.current;
        addbar.syncEntry();
        if (!readOnlyRoute && !addbar.contextual && entering) U.home.load().catch(function () {});
      }
      /* These four views do not create new lines. Keep the navigation usable
         while direct entry is visible; the mobile line toolbar may still take its place. */
      var show = signedIn && !readOnlyRoute && !(tool.on && tool.el && !tool.el.hidden);
      addbar.el.hidden = !show;
      addbar.drafts.hidden = !show || addbar.draftRoute !== addbar.entryRoute;
      if (!show && addbar.pick) addbar.closePicker(false);
      addbar.place();
    }
  };
  document.addEventListener('focusin', function () { setTimeout(addbar.sync, 90); });
  document.addEventListener('focusout', function () { setTimeout(addbar.sync, 120); });

  U.outline = {
    current: null,
    connectRows: connectRows,
    saveTask: saveTask,
    saveDirectTitle: saveDirectTitle,
    recoveryContext: itemRecoveryContext,
    saveReviewedName: saveReviewedName,
    saveCopyableItemField: saveCopyableItemField,
    keepItemCopyAfterQuota: keepItemCopyAfterQuota,
    checkRecoveryAccount: checkItemRecoveryAccount,
    flushAndCheck: flushAndCheck,
    syncRecovery: syncRecovery,
    finishRecoveryLogout: async function () {
      clearRecoveryDialog();
      // A writer already queued in another tab may have raced the first clear, before auth was removed.
      await U.store.removeOutlineDrafts(function () { return !U.session.signedIn(); });
      await changedDrafts();
    },
    addbar: addbar,
    tool: tool,
    retireConnected: function () {
      var o = U.outline.current;
      if (!o || !o.host.isConnected) return;
      retireOutline(o); U.outline.current = null;
    },
    mount: async function (host, rootId, opts, seq) {
      if (seq !== U._renderSeq) return null;
      var o = new Outline(host, rootId);
      o.opts = opts || null;
      o.composerRoute = U.current; o.composerSeq = seq;
      await o.load();
      if (seq !== U._renderSeq) return null;
      retireOutline(U.outline.current);
      U.outline.current = o;
      tool.hide();
      o.draw();
      addbar.sync();
      return o;
    },
    isRealPage: isRealPage,
    pickPage: pickPage,
    readMedia: readMedia,
    loadMedia: loadMedia,
    attachmentContent: attachmentContent,
    attachmentName: attachmentName,
    mediaLink: mediaLink,
    recRow: recRow
  };
})();
;
/* js/select.js */
/* Ultima multi-select: a small dot at the right of every line selects it.
   While one or more lines are selected, the action bar (Move, Delete, Tag and the four arrows)
   appears inline under the last-tapped line, pushing the content below it down - the same
   placement as the Tasks page action bar. The bottom icon bar never changes or hides.
   This file holds the selection and the inline bar. The actions are added step by step (see ACTIONS).
   It never changes data by itself; leaving the page or deselecting the last dot removes the bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var sel = Object.create(null), taskView = null, busy = false, anchor = null;   /* anchor: the line the bar sits under (the last one tapped) */
  var releaseLayer = null;   /* B22: Escape stack entry while lines are selected */
  var bar = el('div', null, 'selbar');
  bar.id = 'selbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Selected lines');
  /* Actions: order on the bar is Move, Delete, Tag. Each gets the list of selected line ids. */
  var ACTIONS = [
    { id: 'sel_out', icon: 'selectionLeft', cls: 'sm', label: 'Outdent', run: function () { return act('out'); } },
    { id: 'sel_in', icon: 'selectionRight', cls: 'sm', label: 'Indent', run: function () { return act('in'); } },
    { id: 'selmove', icon: 'selectionMove', label: 'Move selected lines', run: function (ids) { return doMove(ids); } },
    { id: 'seldel', icon: 'selectionTrash', label: 'Delete selected lines', run: function (ids) { return doDelete(ids); } },
    { id: 'seltag', icon: 'selectionTag', label: 'Tag selected lines', run: function (ids) { return doTag(ids); } },
    { id: 'sel_up', icon: 'selectionUp', cls: 'sm', label: 'Move up', run: function () { return act('up'); } },
    { id: 'sel_down', icon: 'selectionDown', cls: 'sm', label: 'Move down', run: function () { return act('down'); } }
  ];

  var hierarchy = [];
  ACTIONS.forEach(function (a) {
    var b = el('button', null, 'rbtn selb' + (a.cls ? ' ' + a.cls : ''));
    b.type = 'button'; b.id = a.id; b.setAttribute('aria-label', a.label); b.title = a.label;
    b.appendChild(U.fields.svg(a.icon));
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', async function () {
      if (busy) return;
      busy = true;
      try { await a.run(ids()); }
      catch (e) { note('Could not finish', (e && e.message) || 'Try again.'); }
      finally { busy = false; }
    });
    if (a.id === 'sel_out' || a.id === 'sel_in') hierarchy.push(b);
    bar.appendChild(b);
  });


  /* ---- helpers on the page's outline ---- */
  function cur() {
    var o = U.current === 'tasks' ? taskView : U.outline && U.outline.current;
    return o && o.host.isConnected ? o : null;
  }
  /* selected lines in page order; a line whose parent is also selected is left out (it travels with it) */
  function chosen(o, includeChildren) {
    var order = o.host.querySelectorAll('.oitem'), out = [];
    var set = Object.create(null); ids().forEach(function (x) { set[x] = 1; });
    Array.prototype.forEach.call(order, function (it) {
      var id = it.dataset.id; if (!set[id] || !o.nodes[id]) return;
      var up = false, n = o.nodes[id], g = 0;
      while (n && n.parent && g++ < 1000) { if (set[n.parent]) { up = true; break; } n = o.nodes[n.parent]; }
      if (up && !includeChildren) return;
      out.push(id);
    });
    return { ids: out };
  }
  function note(title, text) { return U.modal.acknowledge(title, text); }

  function reviewTrashGroups(o, ids) {
    var seen = new Set(), byParent = new Map();
    Object.keys(o.nodes).forEach(function (id) {
      var row = o.nodes[id];
      if (!row.parent || row.deleted || row._recovered) return;
      if (!byParent.has(row.parent)) byParent.set(row.parent, []);
      byParent.get(row.parent).push(id);
    });
    return ids.map(function (id) {
      var group = [], stack = [id];
      while (stack.length) {
        var key = stack.pop(), row = o.nodes[key];
        if (!row || row.deleted || seen.has(key)) throw new Error('The selected lines changed. Open Delete again. No selected lines moved to the Bin.');
        seen.add(key); group.push({ id: key, parent: row.parent || null, type: row.t || '', draft: !!row._new });
        var children = byParent.get(key) || [];
        for (var i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      return group;
    });
  }
  async function saveTrashGroups(o, groups, stillHere, links) {
    await showTrashGroups(o, await U.data.softDeleteSelected(groups, stillHere, links), stillHere);
  }
  async function showTrashGroups(o, removed, stillHere) {
    if (!stillHere()) return;
    if (!o.hub) removed.forEach(function (id) {
      if (o.nodes[id]) o.nodes[id].deleted = true;
      if (o.tdata && o.tdata[id]) delete o.tdata[id];
      if (o.timers) delete o.timers[id];
      if (o.sel === id) o.sel = null;
    });
    await o.draw();
  }
  async function doDelete() {
    var o = cur(); if (!o) return;
    var c = chosen(o); if (!c.ids.length) return;
    /* Cloud file lines in the selection: Delete first asks what happens to their files. */
    var cloudIds = U.cloudUI ? c.ids.filter(function (id) { return o.nodes[id].t === 'cloud' && U.cloudUI.valid(o.nodes[id].cloud); }) : [];
    if (cloudIds.length) return doDeleteCloud(o, c, cloudIds);
    var sameSession = U.data.replaceSession();
    function stillHere() { return cur() === o && sameSession(); }
    var n = c.ids.length;
    if (!o.hub && !await U.outline.flushAndCheck()) throw new Error('Save pending edits and open Delete again. No selected lines moved to the Bin.');
    if (!stillHere()) return;
    var groups = reviewTrashGroups(o, c.ids), kids = groups.reduce(function (total, group) { return total + group.length - 1; }, 0);
    var extra = kids ? ' and the ' + kids + ' line' + (kids === 1 ? '' : 's') + ' under ' + (n === 1 ? 'it' : 'them') + '?' : '?';
    var bin = ' They go to the Bin in Settings, where you can restore them.';
    var detail = 'Delete these ' + n + ' lines' + extra + bin;
    if (n === 1) {
      var root = groups[0][0], title = o.nodes[root.id].title || '';
      root.title = title;
      detail = document.createDocumentFragment();
      detail.append(document.createTextNode('Delete '), el('bdi', title || 'this line'), document.createTextNode(extra + bin));
    }
    var v = await U.modal.confirmDelete('Delete lines', detail, { primaryDelete: true, cls: o.hub ? 'selectpick' : '' });
    if (!v || !stillHere()) return;
    try { await saveTrashGroups(o, groups, stillHere); }
    catch (e) {
      if (e.kind !== 'trash-stale') throw e;
      if (stillHere()) await note('Could not finish', e.message);
      if (stillHere()) { sel = Object.create(null); U.refresh(); }
      return;
    }
    sel = Object.create(null); paint();
  }

  /* The selection holds cloud file lines: pick a scope (line only / this device / the cloud), then delete.
     Only "from the cloud" is final: the file is gone, so the line does not go to Deleted pages - it is removed for good. */
  async function doDeleteCloud(o, c, cloudIds) {
    var plainIds = c.ids.filter(function (id) { return cloudIds.indexOf(id) < 0; });
    var sameSession = U.data.replaceSession(), groups = [];
    function stillHere() { return cur() === o && sameSession() && !U.session.changing; }
    function assertHere() { if (!lineReviewCurrent()) throw new Error('The selection or cloud account changed. Open Delete again.'); }
    if (!o.hub && !await U.outline.flushAndCheck()) throw new Error('Save pending edits and open Delete again.');
    if (!stillHere()) return;
    if (plainIds.length) groups = reviewTrashGroups(o, plainIds);
    var i;
    for (i = 0; i < cloudIds.length; i++) {
      if (o.kids(cloudIds[i]).length) { note('Not yet', 'Move the child pages out of the file line first.'); return; }
    }
    function placeOf(id) {
      var n = o.nodes[id];
      var p = ['Home'].concat(o.tree.path(n.parent || '').map(function (x) { return U.pageLabel.title(o.nodes[x]); })).join(' › ');
      if (!n.parent && n.tab && o.opts && o.opts.tabName) p += ' › ' + o.opts.tabName;
      return p;
    }
    var entries = cloudIds.map(function (id) { return { id: id, parent: o.nodes[id].parent || null, item: U.cloudUI.valid(o.nodes[id].cloud), place: placeOf(id) }; });
    var lineGroups = groups.concat(reviewTrashGroups(o, cloudIds)), device = U.cloudUI.deviceReview(entries);
    var lineOnly = U.cloudUI.lineOnlyReview(entries);
    function lineReviewCurrent() {
      return stillHere() && JSON.stringify(chosen(o).ids) === JSON.stringify(c.ids);
    }
    var pick;
    try { pick = await U.cloudUI.deleteScope(entries, plainIds.length, o.hub ? 'selectpick' : '', assertHere); }
    catch (e) { note('Could not delete', (e && e.message) || 'Try again.'); return; }
    if (!pick) return;
    if (pick.scope === 'line') {
      if (!lineReviewCurrent() || !o.hub && !await U.outline.flushAndCheck()) {
        throw new Error('The selection changed or edits could not be saved. Open Delete again. No selected lines moved to the Bin.');
      }
      await lineOnly(function (links, validReview) { return saveTrashGroups(o, lineGroups, validReview, links); }, lineReviewCurrent);
      if (stillHere()) { sel = Object.create(null); paint(); }
      return;
    }
    if (pick.scope === 'device') {
      if (!lineReviewCurrent() || !o.hub && !await U.outline.flushAndCheck()) {
        throw new Error('The selection changed or edits could not be saved. Open Delete again. No selected lines moved to the Bin.');
      }
      var deviceResult = await U.cloudUI.bulkDeviceDelete(entries, lineGroups, device, pick.copies, lineReviewCurrent);
      if (!stillHere()) return;
      if (deviceResult.complete) {
        await showTrashGroups(o, deviceResult.moved, stillHere);
        sel = Object.create(null); paint();
      } else {
        var detail = deviceResult.results.map(function (row) { return row.name + ': ' + row.label; }).join('\n');
        await note('Device deletion paused', (detail ? detail + '\n' : '') + 'No selected lines moved to the Bin. Check the report in Settings, Delete, then Data. Checking status does not remove downloads.');
        U.refresh();
      }
      return;
    }
    if (pick.scope === 'cloud') {
      var result = await U.cloudUI.bulkDelete(entries, pick.items || [], lineReviewCurrent, sameSession);
      if (!stillHere()) return;
      sel = Object.create(null); paint();
      if (!result.complete) {
        var detail = result.results.map(function (row) { return row.name + ': ' + row.label; }).join('\n');
        await note('Cloud deletion paused', detail + (plainIds.length ? '\nOther selected lines were not moved to the Bin.' : '') + '\nCheck this deletion in Settings, Delete, then Data. Checking status will not retry deleting originals.');
      } else if (groups.length) {
        try { await saveTrashGroups(o, groups, stillHere); }
        catch (e) { await note('Cloud files removed', 'The other selected lines were not moved to the Bin. Open Delete again to review them.'); }
      }
      U.refresh();
    }
  }

  async function doMove() {
    var o = cur(); if (!o) return;
    var c = chosen(o); if (!c.ids.length) return;
    var sameSession = U.data.replaceSession();
    var expected = c.ids.map(function (id) {
      var n = o.nodes[id]; return { id: id, parent: n.parent || null, order: n.order, tab: n.tab || '' };
    });
    /* a page cannot go into itself or anything under it: those pages are not offered */
    var tabs = U.home && U.home.load ? await U.home.load() : [];
    var pick = await U.outline.pickPage(o.tree, null, { block: c.ids, home: true, tabs: tabs, pagesOnly: true, nofocus: true, move: true, selectPick: o.hub });
    if (!pick) return;
    var tabId = pick.indexOf('__tab:') === 0 ? pick.slice(6) : null;
    var tab = tabId && tabs.find(function (t) { return t.id === tabId; });
    var dest = pick === '__home' || tabId ? null : pick;
    function stillHere() { return cur() === o && sameSession(); }
    if (o.hub) {
      if ((tabId && !tab) || !stillHere()) throw new Error('The selected tasks or destination changed. Open Move again. No selected lines moved.');
      await o.moveTo(expected, dest, tab, stillHere);
      if (stillHere()) clear();
      return;
    }
    if (c.ids.some(function (id) { return dest && o.inSubtree(dest, id); })) { note('Not possible', 'A page cannot move into itself or into a page under it.'); return; }
    if ((tabId && !tab) || !stillHere() || !await U.outline.flushAndCheck()) throw new Error('Save pending edits and open Move again. No selected lines moved.');
    var moved = await U.data.moveSelectedNodes(expected, dest, stillHere, tab);
    if (!stillHere()) return;
    moved.forEach(function (m) {
      var n = o.nodes[m.id]; if (n) { n.parent = m.parent; n.order = m.order; n.tab = m.tab; }
    });
    sel = Object.create(null); o.draw(); paint();
  }

  async function doTag() {
    var o = cur(); if (!o) return;
    var c = chosen(o, true); if (!c.ids.length) return;
    var sameSession = U.data.replaceSession();
    function stillHere() { return cur() === o && sameSession() && !U.session.changing; }
    function sameSelection() {
      return stillHere() && JSON.stringify(chosen(o, true).ids) === JSON.stringify(c.ids);
    }
    var defs = o.defList || [];
    if (!defs.length) { note('No tags', 'There are no tags yet. Make one on the Tags page.'); return; }
    var pick = await new Promise(function (resolve) {
      var body = el('div'), list = el('div', null, 'picklist tgl'), done = false;
      function fin(v) { if (!done) { done = true; resolve(v); } }
      defs.forEach(function (d) {
        var b = el('button', null, 'pkrow tgrow'); b.type = 'button';
        var col = /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : '#9aa0a6';
        b.style.setProperty('--c', col); b.style.setProperty('--cs', col + '2e'); b.style.setProperty('--cb', col + '22');
        b.appendChild(el('span', null, 'tgdot'));
        var chip = el('span', null, 'chip tgchip');
        chip.append(document.createTextNode('# '), el('bdi', d.name));
        b.appendChild(chip);
        b.addEventListener('click', function () { fin(d); U.modal.close(); });
        list.appendChild(b);
      });
      body.appendChild(list);
      U.modal.open('Tag', body, { cls: o.hub ? 'pick selectpick' : 'pick', onClose: function () { fin(null); } });
    });
    if (!pick || !stillHere()) return;
    if (!await U.outline.flushAndCheck()) throw new Error('Save the pending edits and then open Tag again. No selected lines were tagged.');
    try { await U.tags.tagSelection(c.ids, pick.id, sameSelection); }
    catch (e) {
      if (e.kind !== 'tag-choice-stale') throw e;
      var message = e.reason === 'item' ? 'One of the selected lines is no longer available. Choose the lines again.' : e.message;
      if (stillHere()) await note('Tag not added', message + ' No selected lines were tagged.');
      if (stillHere()) { clear(); U.refresh(); }
      return;
    }
    if (!stillHere()) return;
    if (o.tdata) {
      var values = await Promise.all(c.ids.map(U.tags.dataOf));
      if (!stillHere()) return;
      c.ids.forEach(function (id, i) { o.tdata[id] = values[i]; });
    }
    sel = Object.create(null);
    if (U.alerts) U.alerts.refresh();
    await o.draw(); paint();
  }

  /* the line actions bar, applied to every selected line */
  function act(name) {
    var o = cur(); if (!o) return;
    if (name === 'hash') return doTag();
    if (o.hub) return o.arrow(name, chosen(o).ids);
    if (name === 'slash' || name === 'at' || name === 'attach') return;   /* these work on one line */
    var c = chosen(o), list = c.ids.slice();
    if (!list.length) return;
    if (name === 'chk') {
      /* lines without a checkbox get one first; when all have one, done is toggled for the whole group */
      var plain = list.filter(function (id) { return !o.hasCheckbox(o.nodes[id]); });
      if (plain.length) plain.forEach(function (id) { o.nodes[id].cb = 1; o.save(id, ['cb']); });
      else {
        var allDone = list.every(function (id) { return o.nodes[id].cb === 2; });
        list.forEach(function (id) { o.nodes[id].cb = allDone ? 1 : 2; o.save(id, ['cb']); });
      }
      if (U.alerts) U.alerts.refresh();
      o.draw(); paint();
      return;
    }
    if (name === 'down' || name === 'out') list.reverse();   /* keeps the group in its order */
    list.forEach(function (id) { o.sel = id; o.move(id, name); });
    o.sel = null;
    paint();
  }
  function ids() { return Object.keys(sel); }
  function count() { return ids().length; }

  /* Put the bar under the anchor line of the current outline (or take it away).
     Called by paint() and by the outline after every draw/redrawRow, because a
     redraw rebuilds the rows and detaches the bar. */
  function place() {
    if (!count()) {
      if (bar.parentNode) bar.remove();
      document.body.classList.remove('selmode');
      if (U.current === 'tasks' && taskView) U.outline.connectRows(taskView.host);
      return;
    }
    document.body.classList.add('selmode');
    var o = cur();
    if (!o) { if (bar.parentNode) bar.remove(); return; }
    /* the anchor first, then any selected line that is on this page */
    var cand = anchor && sel[anchor] ? [anchor].concat(ids()) : ids();
    var item = null;
    var rows = o.host.querySelectorAll('.oitem[data-id]');
    for (var i = 0; i < cand.length; i++) {
      var it = Array.prototype.find.call(rows, function (row) { return row.dataset.id === cand[i]; });
      if (it) { item = it; break; }
    }
    if (!item) { if (bar.parentNode) bar.remove(); return; }
    var line = item.querySelector(':scope > .oline');
    if (!line) { if (bar.parentNode) bar.remove(); return; }
    var fields = item.querySelector(':scope > .ochildren > .ofields');
    var below = fields || line;
    if (bar.parentNode !== below.parentNode || bar.previousSibling !== below) below.insertAdjacentElement('afterend', bar);
    if (o.hub) {
      hierarchy.forEach(function (b) { b.remove(); });
      o.refreshButtons(bar, chosen(o).ids);
      U.outline.connectRows(o.host);
    } else {
      if (!hierarchy[0].parentNode) bar.prepend(hierarchy[0], hierarchy[1]);
      Array.prototype.forEach.call(bar.querySelectorAll('button:disabled'), function (b) { b.disabled = false; });
    }
  }

  /* The dots in view follow the selection without redrawing the page. */
  function paint() {
    if (count() && !releaseLayer) {
      releaseLayer = U.layers.push(clear, {
        isOpen: function () { return count() > 0; },
        canDismiss: function () { return !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || ''); }
      });
    } else if (!count() && releaseLayer) { releaseLayer(); releaseLayer = null; }
    Array.prototype.forEach.call(document.querySelectorAll('.oline > .seldot'), function (d) {
      var on = !!sel[d.dataset.id];
      d.classList.toggle('on', on);
      d.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var n = count();
    /* leaving select mode also lifts the "current line" marker: the gray wash is part of picking, not of the line */
    if (!n) { var co = cur(); if (co && !co.hub && co.sel) { var cr = co.rowOf(co.sel); if (cr) cr.classList.remove('sel'); co.sel = null; } }
    place();
    if (U.outline && U.outline.addbar) { U.outline.addbar.sync(); setTimeout(U.outline.addbar.sync, 0); }   /* the add bar is placed in the same frame, then once more after the redraw */
  }

  /* the keyboard never opens in select mode: a text box that has focus is released when a line is selected */
  function release() { var a = document.activeElement; if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName)) a.blur(); }
  function toggle(id) {
    if (sel[id]) {
      delete sel[id];
      if (anchor === id) { var rest = ids(); anchor = rest.length ? rest[rest.length - 1] : null; }
    } else { sel[id] = 1; anchor = id; release(); }
    paint();
  }
  function clear() { if (!count()) return; sel = Object.create(null); anchor = null; paint(); }

  U.select = {
    has: function (id) { return !!sel[id]; },
    on: function () { return count() > 0; },
    setTaskView: function (view) { taskView = view; },
    ids: ids, count: count, act: act, toggle: toggle, clear: clear, paint: paint, place: place,
    /* the dot a line carries; outline.js calls this for every line */
    dot: function (id) {
      var d = el('button', null, 'seldot' + (sel[id] ? ' on' : ''));
      d.type = 'button'; d.dataset.id = id;
      d.setAttribute('aria-label', 'Select line'); d.setAttribute('aria-pressed', sel[id] ? 'true' : 'false');
      d.addEventListener('click', function (e) { e.stopPropagation(); toggle(id); });
      return d;
    }
  };

  addEventListener('hashchange', clear);
  document.addEventListener('click', function (e) {
    if (!count()) return;
    var t = e.target;
    if (t && t.closest && t.closest('.oitem, .seldot, .selbar, #bbar, #hbar, #sets, #pop, button, a, input, textarea, select, [contenteditable=true]')) return;
    clear();
  });
})();
;
/* js/itempage.js */
/* Ultima item page: the screen a bullet opens (#/p/<id>).
   A page is a tree node. Its editable title, tags and actions live in the shared header.
   The body begins with the editable fields drawer, then its outline.
   Under ITEMS: the lines inside the page, the same outline as Home (outline.js).
   Field editors include page links and tag attachments. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  function icon(n, cls) { return U.fields.svg(n, cls); }
  function fileEditor(f, value, onSet, redraw, attachFile) {
    var w = el('span', null, 'pfile');
    var action = el('button', value ? 'Replace' : 'Choose file', 'pfilebtn');
    action.type = 'button';
    action.setAttribute('aria-label', (value ? 'Replace file in ' : 'Choose file for ') + (f.name || 'Attach file'));
    function showError(message) {
      return U.modal.ask('Attachment', message, [{ label: 'OK', value: 'ok', primary: true }], 'ok');
    }
    if (value) {
      var filename = el('span', 'Loading file…', 'pfilename');
      w.appendChild(filename);
      var remove = el('button', 'Remove', 'pfilebtn');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove file from ' + (f.name || 'Attach file'));
      remove.addEventListener('click', async function () {
        action.disabled = remove.disabled = true;
        try { if (await onSet(null) !== false) redraw(); }
        catch (e) { await showError('The attachment could not be removed.'); }
        finally { action.disabled = remove.disabled = false; }
      });
      w.appendChild(remove);
      U.outline.loadMedia(value).then(function (media) {
        if (!media) { filename.textContent = 'File not found'; return; }
        filename.replaceWith(U.outline.mediaLink(media, 'pfilename'));
      }).catch(function () { filename.textContent = 'File not found'; });
    }
    w.appendChild(action);
    var picker = el('input', null, 'filein');
    picker.type = 'file';
    picker.tabIndex = -1;
    picker.setAttribute('aria-label', f.name || 'Attach file');
    w.appendChild(picker);
    action.addEventListener('click', function () { picker.click(); });
    picker.addEventListener('change', async function () {
      var file = picker.files && picker.files[0];
      picker.value = '';
      if (!file) return;
      action.disabled = true;
      if (remove) remove.disabled = true;
      try {
        var m = await U.outline.readMedia(file);
        if (!w.isConnected) return;
        await attachFile(m);
        redraw();
      } catch (e) {
        if (!w.isConnected) return;
        await showError(e.name === 'QuotaExceededError' ? 'Not enough browser storage. The attachment was not changed. Keep the original file, free up space, then choose it again.' :
          e.code === 'MEDIA_TOO_BIG' || e.kind === 'inline-field-state' ? e.message : 'The file could not be attached. Nothing was changed.');
      } finally {
        action.disabled = false;
        if (remove) remove.disabled = false;
      }
    });
    return w;
  }

  /* OneDrive / Dropbox field: the value is the picked cloud item {provider, id, name, rev, size}.
     Choose and Replace open that provider's own file window (app folder, saved links, upload); Remove only clears the field. */
  function cloudEditor(f, value, onSet, redraw) {
    var provider = f.type, w = el('span', null, 'pfile pcl');
    var item = U.cloudUI && U.cloudUI.valid(value);
    function pick(btn) {
      if (!U.cloudUI) return;
      btn.disabled = true;
      U.cloudUI.choose(provider, function () { return btn.isConnected; }).then(function (picked) {
        btn.disabled = false;
        if (!picked) return;
        Promise.resolve(onSet(picked)).then(function (ok) { if (ok !== false) redraw(); });
      });
    }
    if (item) {
      var ico = el('span', null, 'pcl-ico');
      ico.appendChild(U.cloudUI.icon(provider));
      w.appendChild(ico);
      var label = el('span', item.name, 'pfilename'); label.dir = 'auto';
      if (U.cloudUI.fileName) U.cloudUI.fileName(label, item.name);
      w.appendChild(label);
      var remove = el('button', 'Remove', 'pfilebtn');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + item.name + ' from ' + (f.name || U.cloudUI.names[provider]));
      remove.addEventListener('click', async function () {
        remove.disabled = true;
        try { if (await onSet(null) !== false) redraw(); }
        catch (e) { /* Keep the previous field visible if its writer rejects. */ }
        finally { remove.disabled = false; }
      });
      w.appendChild(remove);
      var replace = el('button', 'Replace', 'pfilebtn');
      replace.type = 'button';
      replace.setAttribute('aria-label', 'Replace file in ' + (f.name || U.cloudUI.names[provider]));
      replace.addEventListener('click', function () { pick(replace); });
      w.appendChild(replace);
      return w;
    }
    var action = el('button', 'Choose file', 'pfilebtn');
    action.type = 'button';
    action.setAttribute('aria-label', 'Choose file for ' + (f.name || (U.cloudUI ? U.cloudUI.names[provider] : 'cloud file')));
    if (!U.cloudUI) action.disabled = true;
    action.addEventListener('click', function () { pick(action); });
    w.appendChild(action);
    return w;
  }

  /* One editor. onSet(value) saves it; redraw = call after a change that changes how the page looks. */
  function editor(f, value, nodeId, onSet, redraw, ctx) {
    var ctl, v = value;
    if (f.type === 'options') {
      var choices = [{ id: '', label: 'Not set' }].concat(f.options || []);
      return U.modal.fieldPicker('vctl', f.name || 'Options', choices, v || '', function (id) {
        Promise.resolve(onSet(id || null)).then(function (ok) { if (ok !== false) redraw(); });
      }, { userLabels: true });
    }
    if (f.type === 'checkbox') {
      ctl = el('input', null, 'vctl vcheck');
      ctl.type = 'checkbox';
      ctl.setAttribute('aria-label', f.name || 'Checkbox');
      ctl.checked = !!v;
      ctl.addEventListener('change', function () {
        var p = Promise.resolve(onSet(ctl.checked));
        if (ctx && ctx.hasDate) p.then(function (ok) { if (ok !== false) redraw(); });               /* a done page loses its overdue color at once */
      });
      return ctl;
    }
    if (f.type === 'date') {
      var vals0 = (ctx && ctx.vals) || {}, F = U.fields;
      var stt = { d: F.dpart(v), t: F.tpart(v), rem: vals0[F.remKey(f)] === 'at', rep: vals0[F.repKey(f)] || '' };
      var btn = el('button', null, 'vctl vdate');
      btn.type = 'button';
      btn.setAttribute('aria-label', f.name || 'Date');
      var chain = Promise.resolve(), saveError = false;
      function paint() {
        btn.textContent = '';
        var nxt = stt.rep && stt.d ? F.nextDay(stt.d, stt.rep) : stt.d;
        var sh = ctx && stt.rem && !stt.rep ? F.dateState(nxt, ctx.done) : '';
        btn.className = 'vctl vdate' + (sh ? ' d-' + sh : '');
        btn.appendChild(el('span', stt.d ? F.dateTimeText(stt.d + (stt.t ? 'T' + stt.t : '')) : 'Empty', stt.d ? 'vtxt' : 'vtxt dim'));
        var ic = el('span', null, 'vicons');
        [['clock', !!stt.t], ['bell', stt.rem], ['repeat', !!stt.rep]].forEach(function (x) {
          if (stt.d) ic.appendChild(F.svg(x[0], 'vi' + (x[1] ? ' on' : '')));
        });
        btn.appendChild(ic);
        if (saveError) {
          var msg = el('span', 'Date change not saved. Try again.', 'note');
          msg.setAttribute('role', 'status');
          btn.appendChild(msg);
        }
      }
      paint();
      var dirty = false;
      btn.addEventListener('click', function () {
        if (U.datepick.isOpen()) { U.datepick.close(); return; }
        U.datepick.open(btn, stt, function (n) {
          stt = n; dirty = true; paint();
          var edit = Object.assign({}, n);
          chain = chain.then(async function () {
            var value = edit.d ? edit.d + (edit.t ? 'T' + edit.t : '') : null;
            var reminder = edit.d && edit.rem ? 'at' : null, repeat = edit.d && edit.rep ? edit.rep : null;
            var good;
            if (ctx && ctx.setDate) good = (await ctx.setDate(value, reminder, repeat)) !== false;
            else {
              good = (await onSet(value)) !== false;
              if (ctx && ctx.set) {
                good = (await ctx.set(F.remKey(f), reminder)) !== false && good;
                good = (await ctx.set(F.repKey(f), repeat)) !== false && good;
              }
            }
            saveError = !good;
            paint();
            return good;
          }).catch(function () {
            saveError = true; paint(); return false;
          });
        }, function () {
          if (dirty) chain.then(function (ok) {
            if (!ok) return;
            redraw(); if (U.alerts) U.alerts.refresh();
          });
        });
      });
      return btn;
    }
    if (f.type === 'number') {
      ctl = el('input', null, 'vctl');
      ctl.type = 'number';
      ctl.placeholder = 'Empty';
      ctl.value = v == null ? '' : String(v);
      ctl.addEventListener('change', function () { onSet(ctl.value === '' ? null : +ctl.value); });
      return ctl;
    }
    if (f.type === 'url') {
      var wrap = el('div', null, 'vctl vurl');
      var showLink = function () {
        wrap.textContent = '';
        if (v) {
          wrap.appendChild(U.fields.link(v));
          var pb = el('button', null, 'gbtn pen');
          pb.type = 'button';
          pb.setAttribute('aria-label', 'Edit link');
          pb.appendChild(icon('pencil'));
          pb.addEventListener('click', showInput);
          wrap.appendChild(pb);
        } else showInput(true);
      };
      var showInput = function (quiet) {
        wrap.textContent = '';
        var i = el('input', null, 'vin');
        i.type = 'text';
        i.placeholder = 'Add link';
        i.value = v || '';
        i.setAttribute('aria-label', f.name || 'Link');
        wrap.appendChild(i);
        if (quiet !== true) i.focus();
        i.addEventListener('change', function () { v = i.value.trim(); onSet(v); });
        i.addEventListener('blur', function () { v = i.value.trim(); if (v) showLink(); });
        i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
      };
      showLink();
      return wrap;
    }
    if (f.type === 'node') {
      ctl = el('button', null, 'vctl nodelink');
      ctl.type = 'button';
      ctl.appendChild(icon('node', 'ic'));
      var referenceLabel = el('span', v ? '' : 'Choose page', 'nlt'); referenceLabel.dir = 'auto';
      ctl.appendChild(referenceLabel);
      if (v) {
        U.tree.load().then(function (t) {
          var n = t.get(v);
          var title = U.pageLabel.reference(n);
          ctl.querySelector('.nlt').textContent = title;
          ctl.title = title;
          ctl.disabled = !n || n.deleted;
        });
      }
      ctl.addEventListener('click', async function () {
        if (v) { U.go('p/' + v); return; }
        var t = await U.tree.load();
        var opts = ctx && ctx.pageFields ? { home: true, tabs: await U.home.load(), pagesOnly: true, groupsOnly: true, nofocus: true } : undefined;
        var pick = await U.outline.pickPage(t, nodeId, opts);
        if (pick) { Promise.resolve(onSet(pick)).then(function (ok) { if (ok !== false) redraw(); }); }
      });
      var nw = el('span', null, 'nlwrap');
      nw.appendChild(ctl);
      if (v) {
        var unlink = el('button', null, 'pfilebtn pfunlink');
        unlink.type = 'button';
        unlink.appendChild(icon('x', 'ic'));
        unlink.title = 'Remove reference';
        unlink.setAttribute('aria-label', 'Remove reference from ' + (f.name || 'Link to node'));
        unlink.addEventListener('click', async function () {
          unlink.disabled = true;
          var wasDisabled = ctl.disabled;
          ctl.disabled = true;
          try { if (await onSet(null) !== false) redraw(); }
          catch (e) {
            await U.modal.ask('Reference', 'The reference could not be removed.', [{ label: 'OK', value: 'ok', primary: true }], 'ok');
          } finally { ctl.disabled = wasDisabled; unlink.disabled = false; }
        });
        nw.appendChild(unlink);
      }
      return nw;
    }
    if (f.type === 'file') return ctx && ctx.attachFile ? fileEditor(f, v, onSet, redraw, ctx.attachFile) : null;
    if (f.type === 'od' || f.type === 'dbx') return cloudEditor(f, v, onSet, redraw);
    /* Text: a box that grows with its content, every line visible, no cropping (same as the outline's text fields). */
    ctl = el('textarea', null, 'vctl vtxtarea');
    ctl.rows = 1;
    ctl.placeholder = 'Add text';
    ctl.dir = 'auto';
    ctl.value = v == null ? '' : v;
    ctl.setAttribute('aria-label', f.name || 'Text');
    var growT = function () { ctl.style.height = 'auto'; ctl.style.height = ctl.scrollHeight + 'px'; };
    ctl.addEventListener('input', growT);
    ctl.addEventListener('change', function () { onSet(ctl.value); });
    setTimeout(growT, 0);
    return ctl;
  }

  function frow(f, ctl, extra, color) {
    var row = el('div', null, 'pfrow');
    var nm = el('span', null, 'pfname');
    if (/^#[0-9a-f]{6}$/i.test(color || '')) nm.style.setProperty('--field-tag', color);
    nm.appendChild(icon(f.type, 'ic'));
    var caption = el('span', f.name || 'Field'); caption.dir = 'auto';
    nm.appendChild(caption);
    row.appendChild(nm);
    var val = el('span', null, 'pfval');
    val.appendChild(ctl);
    row.appendChild(val);
    if (extra) row.appendChild(extra);
    return row;
  }

  async function render(box, ctx) {
    var tree = await U.tree.load();
    var node = tree.get(ctx.id);
    if (!node || node.deleted) {
      box.appendChild(el('p', 'This page does not exist.', 'gate'));
      return;
    }
    var data = await U.tags.dataOf(node.id);
    var defs = [];
    for (var i = 0; i < data.tags.length; i++) {
      var d0 = await U.tags.get(data.tags[i]);
      if (d0) defs.push(d0);
    }
    if (!U.outline.isRealPage(node, defs.length)) {
      var parts = await Promise.all([U.home.load(), U.tags.list(), U.data.list(U.tags.TDIR)]);
      if (ctx.seq !== U._renderSeq) return;
      var liveTags = new Set(parts[1].map(function (d) { return d.id; })), tagged = new Set();
      parts[2].forEach(function (record) {
        if (record.deleted) return;
        var d = U.tags.parseData(record);
        if (d.tags.some(function (id) { return liveTags.has(id); })) tagged.add(d.id);
      });
      var loc = U.tree.locationIndex(parts[0]).forNode(tree, node.id);
      var container = loc.path.slice(0, -1).reverse().find(function (id) { return U.outline.isRealPage(tree.get(id), tagged.has(id)); });
      U.searchCore.showLine({ id: node.id, line: true, route: container ? 'p/' + container : loc.openRoute }, true);
      return;
    }
    var redraw = function () { U.refresh(); }, recoveryContext = U.outline.recoveryContext();
    var lane = function (fn, retryPending) { return U.outline.saveTask(node.id, fn, retryPending); };
    function scalarText(value, type) {
      return type === 'checkbox' ? value ? 'Checked' : 'Unchecked' : value == null ? '' : String(value);
    }
    function compareItemText(latest, baseline, pending, type) {
      var current = scalarText(latest, type);
      if (current === baseline || current === pending) return;
      var error = new Error('The saved field changed. Reopen the Item before replacing it.');
      error.kind = 'inline-field-state';
      error.keepItemConflict = true;
      throw error;
    }
    function dateCopy(value, reminder, repeat) {
      return 'Date: ' + (value || 'none') + '\nReminder: ' + (reminder === 'at' ? 'on' : 'none') + '\nRepeat: ' + (repeat || 'none');
    }
    function saveCopyableDate(key, field, element, text, write) {
      return U.outline.saveCopyableItemField(recoveryContext, {
        lane: key, retry: true, label: field.name || 'Date field', text: text,
        visible: function () { return !!(element && element.isConnected); },
        redact: function (accountChanged) {
          if (accountChanged && element) { element.textContent = ''; element.disabled = true; }
        }
      }, write);
    }
    function saveCopyableText(key, field, element, value, saved, write, copyText) {
      var started = false, expected;
      return U.outline.saveCopyableItemField(recoveryContext, {
        lane: key, label: field.name || 'Text field', text: copyText === undefined ? value : copyText,
        visible: function () { return !!(element && element.isConnected); },
        redact: function (accountChanged) {
          if (!element) return;
          if (field.type === 'checkbox') {
            if (accountChanged || scalarText(element.checked, field.type) === value) element.checked = saved() === 'Checked';
          } else if (field.type === 'url' || field.type === 'options') {
            if (accountChanged) { element.textContent = ''; element.disabled = true; }
          } else if (accountChanged || element.value === value) element.value = saved();
        }
      }, function (check) {
        if (!started) { expected = saved(); started = true; }
        return write(check, expected);
      });
    }
    function patchPage(patch) { return lane(function () { return U.tree.change(node.id, function () { return patch; }); }); }
    /* The path owns the single editable title. Item actions are mounted with this route. */
    var header = el('div', null, 'item-tools');
    var actions = el('div', null, 'item-actions');
    var title = U.fields.nameInput({ cls: 'ptitle pseg pcur', label: 'Page title', value: node.title, dir: 'auto' });
    title.placeholder = U.pageLabel.untitled;
    title.setAttribute('aria-current', 'page');
    var taskTags = defs.filter(function (d) { return d.task; }).map(function (d) { return d.id; });
    if (taskTags.length) {
      /* Only task pages have a completion control. */
      var cbx = el('button', null, 'cbx' + (node.cb === 2 ? ' on' : ''));
      cbx.type = 'button';
      cbx.setAttribute('role', 'checkbox');
      cbx.setAttribute('aria-checked', node.cb === 2 ? 'true' : 'false');
      cbx.setAttribute('aria-label', 'Done');
      cbx.appendChild(icon('check'));
      cbx.addEventListener('click', async function () {
        var before = node.cb, desired = before === 2 ? 1 : 2, current;
        cbx.disabled = true;
        var saved = await lane(async function () {
          current = await U.tags.setItemDone(node.id, taskTags, before, desired, function () { U.outline.checkRecoveryAccount(recoveryContext); });
        });
        if (!cbx.isConnected) return;
        cbx.disabled = false;
        if (!saved) return;
        if (!current) {
          await U.modal.ask('Task status changed', 'This item or its task tag changed in another tab. The checkbox was not updated.',
            [{ label: 'OK', value: true, primary: true }], true);
        } else if (U.alerts) U.alerts.refresh();
        if (cbx.isConnected) redraw();
      });
      actions.appendChild(cbx);
    }
    title.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } });
    var titleState = {};
    title.addEventListener('change', function () {
      var v = title.value.replace(/\n/g, ' ').trim();
      U.outline.saveDirectTitle(titleState, node.id, node.title, v, function (saved, pending) {
        node.title = saved;
        if (title.value.replace(/\n/g, ' ').trim() !== pending) return;
        title.value = saved;
      }, function () { return title.isConnected; }, {
        owner: recoveryContext.owner, session: recoveryContext.session, item: true,
        redact: function (pending, accountChanged) {
          if (!accountChanged && title.value.replace(/\n/g, ' ').trim() !== pending) return;
          title.value = node.title;
        }
      });
    });
    var recording = null;
    if (node.a || (U.record && U.record.recording() === node.id)) {
      /* Keep recording playback in the body; it is not a route action. */
      var timer = null;
      function redrawRecording() {
        if (!timer) timer = setTimeout(function () { timer = null; redraw(); }, 250);
      }
      var rec = U.outline.recRow({
        save: function () { return patchPage({ a: structuredClone(node.a) }); },
        draw: redrawRecording,
        redrawRow: redrawRecording
      }, node);
      rec.classList.add('phrec');
      recording = rec;
    }
    var back = el('button', null, 'backbtn');
    back.type = 'button';
    back.title = 'Back';
    back.setAttribute('aria-label', 'Back');
    back.appendChild(icon('chevl'));
    back.addEventListener('click', function () {
      /* back only within the app's own steps (registry marks them); anything else would leave the app */
      var st = history.state;
      if (st && st.u && st.n > 0) history.back(); else U.go(node.parent ? 'p/' + node.parent : 'home');
    });
    actions.appendChild(back);
    var del = el('button', null, 'backbtn delpage');
    del.type = 'button';
    del.title = 'Delete page';
    del.setAttribute('aria-label', 'Delete page');
    del.appendChild(icon('trash'));
    del.addEventListener('click', async function () {
      var sameSession = U.data.replaceSession();
      function stillHere() { return del.isConnected && sameSession(); }
      async function notice(message) {
        if (stillHere()) await U.modal.acknowledge('Delete page', message);
      }
      try {
        if (!await U.outline.flushAndCheck()) { await notice('Save pending edits and open Delete again. Nothing moved to the Bin.'); return; }
        var review = await U.tree.reviewDeleteGroup(node.id);
        if (!stillHere()) return;
        if (!review) { await notice('This page is no longer available. Nothing moved to the Bin.'); return; }
        var details = document.createDocumentFragment(), kids = review.entries.length - 1;
        details.append(document.createTextNode('Delete '), el('bdi', U.pageLabel.title(review.root)),
          document.createTextNode(kids ? ' and ' + kids + ' under it?' : '?'));
        var answer = await U.modal.confirmDelete('Delete page', details);
        if (!answer || !stillHere()) return;
        await U.data.softDeleteSelected([review.entries], stillHere);
        if (!stillHere()) return;
        U.go(review.root.parent ? 'p/' + review.root.parent : 'home');
        if (U.bin && U.bin.undoToast) U.bin.undoToast(review.root.id, review.root.title || '');
      } catch (e) {
        await notice(e.kind === 'soft-delete-limit' || e.kind === 'format' ? e.message :
          e.kind === 'trash-stale' ? 'This page or its child lines changed. Open Delete to review them again. Nothing moved to the Bin.' :
          'The page could not be moved to the Recycle Bin. Try again.');
        if (stillHere() && e.kind === 'trash-stale') redraw();
      }
    });
    actions.appendChild(del);

    /* Tag chips */
    var tagTools = el('div', null, 'item-tags');
    var chips = el('div', null, 'pchiprow');
    defs.forEach(function (d) {
      var c = U.fields.tagChip(d, { interactive: true });
      var x = el('button', '\u00d7', 'cx');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove tag from item');
      x.addEventListener('click', async function (e) {
        e.stopPropagation(); x.disabled = true;
        var shown = structuredClone(data.values[d.id] || {}), result;
        var saved = await lane(async function () {
          result = await U.tags.untag(node.id, d.id, shown, function () { U.outline.checkRecoveryAccount(recoveryContext); });
        });
        if (!x.isConnected) return;
        x.disabled = false;
        if (!saved) return;
        if (!result) await U.modal.ask('Tag changed', 'This item or its tagged values changed in another tab. The tag was not removed.',
          [{ label: 'OK', value: true, primary: true }], true);
        if (x.isConnected) redraw();
      });
      c.appendChild(el('span', 'Remove tag from item', 'tip')); c.appendChild(x);
      var nm = U.fields.tagLabel(el('button', null, 'cname'), d.name);
      nm.type = 'button';
      nm.addEventListener('click', function (e) { e.stopPropagation(); U.go('t/' + d.id); });
      c.appendChild(nm);
      c.addEventListener('click', function () { c.classList.toggle('open'); });
      chips.appendChild(c);
    });
    if (chips.firstChild) tagTools.appendChild(chips);
    var allTags = await U.tags.list();
    var missing = allTags.filter(function (d) { return data.tags.indexOf(d.id) < 0; });
    if (missing.length) {
      var at = el('button', null, 'addtag');
      at.type = 'button';
      at.setAttribute('aria-label', 'Add tag');
      at.appendChild(icon('plus'));
      at.appendChild(el('span', 'Tag'));
      at.addEventListener('click', function () {
        var body = el('div');
        missing.forEach(function (d) {
          var b = el('button', null, 'ubtn tagpick');
          b.type = 'button';
          b.appendChild(U.fields.dot(d.color, 'dotsvg'));
          b.appendChild(el('bdi', d.name));
          b.addEventListener('click', async function () {
            U.modal.close();
            var refused, saved = await lane(async function () {
              try { await U.tags.tag(node.id, d.id, function () { U.outline.checkRecoveryAccount(recoveryContext); }); }
              catch (e) { if (e.kind !== 'tag-choice-stale') throw e; refused = e.message; }
            });
            if (!saved || !at.isConnected) return;
            if (refused) await U.modal.ask('Tag not added', refused, [{ label: 'OK', value: true, primary: true }], true);
            if (at.isConnected) redraw();
          });
          body.appendChild(b);
        });
        U.modal.open('Add tag', body);
      });
      tagTools.appendChild(at);
    }
    if (tagTools.firstChild) header.appendChild(tagTools);
    header.appendChild(actions);

    var wrap = el('div', null, 'ipbody');
    var fields = el('div', null, 'fields');

    /* Every field of every tag: filled or empty */
    defs.forEach(function (d) {
      var vals = data.values[d.id] || (data.values[d.id] = {});
      var cx = { pageFields: true, done: U.fields.isDone(d, vals, node), hasDate: d.fields.some(function (g) { return g.type === 'date'; }), vals: vals };
      d.fields.forEach(function (f) {
        var fieldKey = JSON.stringify(['item-field', node.id, d.id, f.id]);
        var savedText = scalarText(vals[f.id], f.type);
        var dateCommitted = f.type === 'date' ? [vals[f.id], vals[U.fields.remKey(f)], vals[U.fields.repKey(f)]] : null;
        function saveTag(val) {
          var snapshot = structuredClone(val);
          if (['text', 'url', 'number', 'checkbox', 'options'].indexOf(f.type) < 0) {
            var refused = false;
            function comparable(value) { return JSON.stringify(value == null || value === '' ? null : value); }
            return U.outline.saveTask(fieldKey, async function () {
              await U.tags.setValue(node.id, d.id, f.id, snapshot, function (latest) {
                U.outline.checkRecoveryAccount(recoveryContext);
                var current = latest.values[d.id] && latest.values[d.id][f.id];
                if (latest.tags.indexOf(d.id) < 0 || (comparable(current) !== comparable(vals[f.id]) && comparable(current) !== comparable(snapshot))) {
                  refused = true; return false;
                }
                if (comparable(current) === comparable(snapshot)) return false;
              }, f);
            }).then(async function (saved) {
              if (!saved) return false;
              if (!refused) { vals[f.id] = snapshot; return true; }
              if (ctl && ctl.isConnected) {
                await U.modal.ask('Field changed', 'The saved file or reference changed in another tab. Your change was not saved.',
                  [{ label: 'OK', value: true, primary: true }], true);
                if (ctl.isConnected) redraw();
              }
              return false;
            });
          }
          var pending = scalarText(val, f.type), display;
          if (f.type === 'options') {
            var option = (f.options || []).find(function (o) { return o.id === pending; });
            display = option ? option.label : pending || 'Not set';
          }
          return saveCopyableText(fieldKey, f, ctl, pending, function () { return savedText; }, async function (check, before) {
            await U.tags.setValue(node.id, d.id, f.id, snapshot, function (latest) {
              check();
              compareItemText(latest.values[d.id] && latest.values[d.id][f.id], before, pending, f.type);
            }, f);
            savedText = pending; vals[f.id] = snapshot;
          }, display);
        }
        var fieldContext = Object.assign({}, cx, { attachFile: function (media) {
          return U.tags.attachFile(node.id, d.id, f.id, vals[f.id], media, function () {
            U.outline.checkRecoveryAccount(recoveryContext);
          });
        }, setDate: function (value, reminder, repeat) {
          var patch = Object.create(null);
          patch[f.id] = value; patch[U.fields.remKey(f)] = reminder; patch[U.fields.repKey(f)] = repeat;
          var attempt, expected;
          return saveCopyableDate(fieldKey, f, ctl, dateCopy(value, reminder, repeat), async function (check) {
            if (!attempt) { expected = dateCommitted; attempt = true; }
            await U.tags.setValues(node.id, d.id, patch, function (latest) {
              check();
              var current = latest.values[d.id] || {};
              compareItemText(current[f.id], expected[0] == null ? '' : String(expected[0]), value == null ? '' : String(value));
              compareItemText(current[U.fields.remKey(f)], expected[1] || '', reminder || '');
              compareItemText(current[U.fields.repKey(f)], expected[2] || '', repeat || '');
            }, f);
            dateCommitted = [value, reminder, repeat]; Object.assign(vals, patch);
          });
        } });
        var ctl = editor(f, vals[f.id], node.id, saveTag, redraw, fieldContext);
        /* lit date icons take the owning tag's color (the same color the field's label gets) */
        if (ctl) ctl.style.setProperty('--c', d.color);
        if (ctl) fields.appendChild(frow(f, ctl, null, d.color));
      });
    });
    /* Fields typed on the line itself */
    (node.fl || []).forEach(function (f) {
      var ctl, fieldKey = JSON.stringify(['item-inline', node.id, f.id]);
      if (f.type === 'text') {
        /* Line Text fields hold multiple lines: a growing box like the outline's, never a single-line input
           (an <input> cannot keep line breaks; editing there would silently drop them). */
        ctl = el('textarea', null, 'vctl vtxtarea');
        ctl.rows = 1;
        ctl.value = f.value == null ? '' : f.value;
        ctl.placeholder = 'Add text';
        ctl.setAttribute('aria-label', f.name || 'Text');
        var grow2 = function () { ctl.style.height = 'auto'; ctl.style.height = ctl.scrollHeight + 'px'; };
        ctl.addEventListener('input', grow2);
        var savedText = ctl.value;
        ctl.addEventListener('change', function () {
          var value = ctl.value;
          saveCopyableText(fieldKey, f, ctl, value, function () { return savedText; }, async function (check, before) {
            var saved = await U.tree.change(node.id, function (latest) {
              check();
              var current = latest.fl.find(function (x) { return x.id === f.id && x.type === 'text'; });
              if (latest.deleted || !current) throw new Error('This field is no longer available.');
              compareItemText(current.value, before, value);
              return { fl: latest.fl.map(function (x) { return x.id === f.id ? Object.assign({}, x, { value: value }) : x; }) };
            });
            if (!saved) throw new Error('This field is no longer available.');
            savedText = value;
          });
        });
        setTimeout(grow2, 0);
      } else if (f.type === 'date') {
        var F = U.fields, committedDate = F.inlineDate(f);
        var dateCtx = F.inlineDateContext(f, function (value, reminder, repeat) {
          var attempt, expected, pending = F.inlineDate({ value: value, reminder: reminder, repeat: repeat });
          return saveCopyableDate(fieldKey, f, ctl, dateCopy(pending.value, pending.reminder, pending.repeat), async function (check) {
            if (!attempt) { expected = committedDate; attempt = true; }
            var saved = await U.tree.change(node.id, function (latest) {
              check();
              var current = latest.fl.find(function (x) { return x.id === f.id && x.type === 'date'; });
              if (latest.deleted || !current) throw new Error('This date field is no longer available.');
              var before = F.inlineDate(current);
              Object.keys(pending).forEach(function (key) { compareItemText(before[key], expected[key], pending[key]); });
              return { fl: latest.fl.map(function (x) { return x === current ? Object.assign({}, x, pending) : x; }) };
            });
            if (!saved) throw new Error('This date field is no longer available.');
            committedDate = pending;
          });
        }, node.cb === 2);
        ctl = editor(f, f.value, node.id, null, redraw, dateCtx);
      } else {
        var scalarCommitted = scalarText(f.value, f.type);
        ctl = editor(f, f.value, node.id, function (val) {
          var pendingText = scalarText(val, f.type);
          return saveCopyableText(fieldKey, f, ctl, pendingText, function () { return scalarCommitted; }, async function (check, expected) {
            var saved = await U.tree.change(node.id, function (latest) {
              check();
              var current = latest.fl.find(function (x) { return x.id === f.id && x.type === f.type; });
              if (latest.deleted || !current) throw new Error('This field is no longer available.');
              compareItemText(current.value, expected, pendingText, f.type);
              return { fl: latest.fl.map(function (x) { return x === current ? Object.assign({}, x, { value: val == null ? '' : val }) : x; }) };
            });
            if (!saved) throw new Error('This field is no longer available.');
            scalarCommitted = pendingText;
          });
        }, redraw);
      }
      if (ctl) fields.appendChild(frow(f, ctl));
    });
    if (fields.firstChild) {
      /* The fields shade opens from a round arrow between Back and Delete (down = closed, up = open).
         Open by default. Closing it is remembered for that page on this device (key per page id), like the theme and the zoom. */
      var skey = 'ultima.fshade.' + node.id;
      var open = localStorage.getItem(skey) !== '0';
      var fbtn = el('button', null, 'backbtn');
      fbtn.type = 'button';
      fbtn.title = 'Fields';
      fbtn.setAttribute('aria-label', 'Fields');
      fbtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      var paintF = function () { fbtn.textContent = ''; fbtn.appendChild(icon(open ? 'chevu' : 'chevd')); };
      paintF();
      var shade = el('div', null, 'fshade' + (open ? ' open' : ''));
      var sin = el('div', null, 'fsin');
      sin.appendChild(fields);
      shade.appendChild(sin);
      /* the fields are a normal section of the page: opening pushes everything below it down, and it can stay open */
      var setOpen = function (v) {
        open = v;
        localStorage.setItem(skey, v ? '1' : '0');
        shade.classList.toggle('open', v);
        fbtn.setAttribute('aria-expanded', v ? 'true' : 'false');
        paintF();
        /* Text fields grow to fit their text; while the shade was closed their height measured 0, so re-fit them once it is open. */
        if (v) [100, 260].forEach(function (ms) {
          setTimeout(function () {
            shade.querySelectorAll('textarea.vtxtarea').forEach(function (t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
          }, ms);
        });
      };
      fbtn.addEventListener('click', function () { setOpen(!open); });
      actions.insertBefore(fbtn, del);
      wrap.appendChild(shade);
    }

    if (node.t === 'img' && node.img) wrap.appendChild(U.outline.attachmentContent(node, function (before, name) {
      if (title.value === before) title.value = name;
    }));
    if (node.t === 'cloud' && node.cloud) wrap.appendChild(U.cloudUI.line(node.cloud, node.title, redraw));
    if (node.t === 'link') wrap.appendChild(U.fields.link(node.url));
    if (node.t === 'ref' && tree.visible(node.ref)) {
      var target = el('button', U.pageLabel.title(tree.get(node.ref)), 'refline');
      target.type = 'button'; target.dir = 'auto';
      target.addEventListener('click', function () { U.go('p/' + node.ref); });
      wrap.appendChild(target);
    }
    if (recording) wrap.appendChild(recording);
    wrap.appendChild(el('div', 'Sub Pages', 'plabel'));
    var olbox = el('div', null, 'pitems');
    wrap.appendChild(olbox);
    box.appendChild(wrap);
    await U.outline.mount(olbox, node.id, null, ctx.seq);
    ctx.setHeader({ route: 'p/' + node.id, title: title, tools: header, tint: defs.length ? defs[0].color : null });
  }

  U.page = { render: render, editor: editor };
})();
;
/* js/tagslist.js */
/* Ultima Tags page (#/tags): every tag, each opening its tag page, and "+ New tag".
   Opened by the hash icon in the bottom bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  async function render(box) {
    var wrap = el('div', null, 'home tagshome');
    var data = await Promise.all([U.tags.list(true), U.data.list(U.tags.TDIR), U.tree.load()]);
    var tags = data[0], tree = data[2], affected = new Set();
    /* One pass over the tagdata counts every tag (used() per tag would scan all of it once per tag). */
    var counts = Object.create(null);
    data[1].forEach(function (r) {
      if (r.deleted) return;
      var saved = U.tags.parseData(r);
      new Set(saved.tags).forEach(function (t) {
        if (tree.visible(saved.id)) counts[t] = (counts[t] || 0) + 1;
        affected.add(t);
      });
      Object.keys(saved.values).forEach(function (t) { affected.add(t); });
    });
    var list = el('div', null, 'tag-list');
    tags.forEach(function (d) {
      if (d.deleted) return;
      var row = el('button', null, 'hrow');
      row.type = 'button';
      var dw = el('span', null, 'gdotw');
      dw.appendChild(U.fields.dot(d.color, 'dotsvg'));
      row.appendChild(dw);
      row.appendChild(el('bdi', d.name, 'hname'));
      row.appendChild(el('span', String(counts[d.id] || 0), 'hcount'));
      row.addEventListener('click', function () { U.go('t/' + d.id); });
      list.appendChild(row);
    });
    wrap.appendChild(list);
    tags.forEach(function (d) {
      if (!d.deleted || !affected.has(d.id)) return;
      var retry = el('button', 'Finish cleanup: ' + d.name, 'dangerbtn');
      retry.type = 'button';
      retry.addEventListener('click', async function () {
        if (await U.tags.confirmRemoval(d.id)) U.refresh();
      });
      wrap.appendChild(retry);
    });
    var add = el('button', null, 'newitem');
    add.append(U.fields.svg('plus'), el('span', 'New tag'));
    add.type = 'button';
    add.addEventListener('click', async function () {
      var d = await U.tags.create({});
      U.go('t/' + d.id);
    });
    wrap.appendChild(add);
    box.appendChild(wrap);
  }

  U.register({ id: 'tags', title: 'Tags', parent: 'home', render: render });
})();
;
/* js/bin.js */
/* Ultima Recycle Bin: a trash icon in Settings that opens the list. A deleted page stays stored, hidden, with everything that belongs to it
   (tags, fields, image, the pages under it). Restore brings it back whole. Delete here is the only permanent delete.
   The Delete tab has three panes: Pages (deleted pages, above), Data (cloud files downloaded on this device; removing one
   frees space only - the line, the link and the cloud original stay), and Recovered (the losing copies of resolved
   conflicts, kept 5 days either way, plus pages whose parent chain is broken; both viewable and restorable,
   plus files written by a newer Ultima: read-only here, viewable, never rewritten older). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  function norm(id) { return '/nodes/' + id + '.json'; }

  var PURGE = 'purge.';
  function purgeLock(fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.purge', fn) : fn();
  }
  function pendingPurges() { return U.store.listMeta(PURGE); }
  function pendingError() {
    return new Error('Permanent deletion is still in progress. Retry from Deleted pages; this group cannot be restored meanwhile.');
  }

  /* Claim each deleted member, not only the root: another device can see a
     surviving child as a new Bin root after the original root disappears.
     Keys include the deletion date, so a later soft-delete has its own claim.
     Marker files have no .json extension and carry no titles or note contents. */
  async function markerPath(id, dt) {
    var bytes = new TextEncoder().encode(JSON.stringify([id, dt]));
    var hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return '/ultima-trash-' + Array.from(hash, function (n) { return n.toString(16).padStart(2, '0'); }).join('') + '.marker';
  }
  function unverifiedError() {
    return new Error('The cloud status of these deleted pages could not be verified. Reconnect the original accounts and retry. Nothing more was changed.');
  }
  function restoreClaimError() {
    var e = new Error('Restore was requested on another device. Finish Restore there, then review any new deletion. No additional files were deleted.');
    e.kind = 'remote-restore'; return e;
  }
  function foreignPurgeError() {
    var e = new Error('This group was marked for permanent deletion. Check the deletion status on the device that started it.');
    e.kind = 'remote-purge'; return e;
  }
  function decodeMarker(raw) {
    try {
      var m = JSON.parse(raw);
      if (m && m.v === 1 && (m.action === 'restore' && m.owner === '' || m.action === 'purge' && typeof m.owner === 'string' && /^[a-f0-9]{32}$/.test(m.owner))) return m;
    } catch (e) { /* malformed marker never means absent */ }
    throw unverifiedError();
  }
  async function readMarker(R, path) {
    var m = await R.api.meta(path);
    if (!m) return null;
    var found = await R.api.download(path, m);
    var mark = decodeMarker(found.text);
    if (!m.rev || !found.rev || m.rev !== found.rev) throw unverifiedError();
    return { action: mark.action, owner: mark.owner, rev: found.rev };
  }
  /* Both operations reserve the same key with create-if-absent. A read-only
     availability check would race with a delete starting on another device.
     Keep the claim after completion to protect stale replicas. Multiple
     restore attempts may share the restore claim, but purge retries must own it. */
  async function verifyClaims(bound, keys, action, owner, missing) {
    var body = JSON.stringify({ v: 1, action: action, owner: owner });
    for (var entry of bound) {
      var R = U.session.get(entry.provider);
      for (var key of keys) {
        await assertAccounts(bound);
        var current;
        try {
          current = missing && missing.has(entry.provider + key) ? null : await readMarker(R, key);
          if (!current) {
            try { await R.api.upload(key, body, null); }
            catch (e) { if (e.kind !== 'conflict' && e.kind !== 'network') throw e; }
            current = await readMarker(R, key);
            if (!current) throw unverifiedError();
          }
        } catch (e) { if (e && e.kind === 'device-hold') throw e; throw unverifiedError(); }
        await assertAccounts(bound);
        if (current.action !== action || current.owner !== owner) {
          if (current.action === 'purge') throw foreignPurgeError();
          throw restoreClaimError();
        }
      }
    }
  }
  /* This journal has never changed a component. When a Restore won, cancel
     only our unused claims with their exact revisions. Unknown or failed
     cancellation stays visible and cannot authorize deletion. */
  async function cancelOwnUnstartedClaims(job) {
    try {
      for (var a of job.accounts) {
        var R = U.session.get(a.provider);
        for (var key of job.keys) {
          await assertAccounts(job.accounts);
          var mark = await readMarker(R, key);
          if (!mark || mark.action !== 'purge' || mark.owner !== job.owner) continue;
          await R.api.remove(key, mark.rev);
          var after = await readMarker(R, key);
          if (after && after.action === 'purge' && after.owner === job.owner) return false;
        }
      }
      return true;
    } catch (e) { return false; }
  }
  function recordSnapshot(r) {
    return r ? JSON.stringify([r.v, r.deleted, r.revs, r.sv, r.conflict, r.detached, r.uploading]) : null;
  }
  function reviewedChanged() {
    return new Error('The deleted pages changed. Review them before continuing. Nothing was deleted.');
  }
  function pendingStamp(pending) {
    return JSON.stringify(pending.map(function (j) { return [j.id, j.owner, j.started, j.ids]; })
      .sort(function (a, b) { return a[0].localeCompare(b[0]); }));
  }
  async function stagePreparedJobs(jobs, reviews, bulk, stillHere) {
    var paths = new Set(), ids = jobs.flatMap(function (job) { return job.ids; });
    reviews.forEach(function (r) { r.files.forEach(function (file) { paths.add(file.path); }); });
    /* An already-deleted line cannot start a new capture. Check for ones
       that began earlier; the transaction still rechecks the deleted group. */
    await U.record.assertNoCapture(ids);
    return U.store.stageTrash(Array.from(paths), function (records, pending, queue) {
      if (!U.session.signedIn() || U.session.changing || !stillHere()) throw unverifiedError();
      if (bulk && bulk.pendingStamp !== pendingStamp(pending)) throw reviewedChanged();
      var protectedIds = new Set(pending.flatMap(function (j) { return j.ids; }));
      var byPath = new Map(), inReview = new Set(), reviewedDates = new Map(), byAudio = new Map();
      queue.forEach(function (row) {
        if (!byAudio.has(row[0])) byAudio.set(row[0], []);
        byAudio.get(row[0]).push(row[1]);
      });
      for (var j of jobs) j.ids.forEach(function (id) { inReview.add(id); reviewedDates.set(id, j.dt); });
      if (pending.some(function (j) { return j.ids.some(function (id) { return inReview.has(id); }); })) throw pendingError();
      for (var rec of records) {
        byPath.set(rec.path.toLowerCase(), rec);
        if (!rec.deleted && rec.path.indexOf(U.tree.DIR) === 0) {
          var node = U.tree.parse(rec).node;
          if (node && node.deleted && !inReview.has(node.id) && (bulk && !protectedIds.has(node.id) || reviewedDates.has(node.parent) && reviewedDates.get(node.parent) === node.dt)) throw reviewedChanged();
        }
      }
      for (var review of reviews) for (var file of review.files) {
        var stored = byPath.get(file.path.toLowerCase());
        if (recordSnapshot(stored) !== file.view || (stored && !stored.deleted ? stored.content : null) !== file.content || (stored && stored.conflict && Object.keys(stored.conflict).length)) throw reviewedChanged();
      }
      for (var job of jobs) {
        var reviewedClips = new Set(job.audio.map(function (clip) { return clip.id; }));
        if (job.ids.some(function (id) { return byAudio.has(id) && !reviewedClips.has(id); })) {
          throw new Error('A waiting recording is not linked to its line yet. The recording and pages were kept.');
        }
        for (var clip of job.audio) if (clip.queue && JSON.stringify((byAudio.get(clip.id) || []).sort()) !== JSON.stringify(clip.queue)) throw reviewedChanged();
      }
      return jobs;
    });
  }
  async function groupParts(t, ids, restoreProof) {
    var wanted = new Set(), audio = [], markerIds = new Map();
    for (var id of ids) {
      var n = t.get(id);
      wanted.add(U.tags.tpath(id));
      if (n.img) wanted.add('/media/' + n.img + '.json');
      if (n.a) audio.push(id);
      var group = n._x && n._x.trashGroup;
      var mark = typeof group === 'string' && /^[A-Za-z0-9_-]{12}$/.test(group) ? 'group:' + group : id;
      markerIds.set(JSON.stringify([mark, n.dt]), [mark, n.dt]);
    }
    ids.slice().reverse().forEach(function (id) { wanted.add(norm(id)); });
    var files = [], holders = new Set();
    await Promise.all(Array.from(wanted, async function (path) {
      var r = await U.store.get(path);
      if (r) {
        if (r.detached && r.detached.length) throw unverifiedError();
        Object.keys(r.revs || {}).forEach(function (provider) { if (r.revs[provider]) holders.add(provider); });
        if (r.uploading) holders.add(r.uploading);
      }
      return { path: path, version: r && (r.v || 0), content: r && !r.deleted ? r.content : null, view: recordSnapshot(r) };
    })).then(function (read) { files = read; });
    var audioNeedsVerification = audio.some(function (id) { return !restoreProof || !restoreProof.has(id); });
    var bound = holders.size || audioNeedsVerification ? accounts() : [];
    if ((audioNeedsVerification && !bound.length) || Array.from(holders).some(function (provider) { return !bound.some(function (a) { return a.provider === provider; }); })) throw unverifiedError();
    var keys = [];
    if (bound.length) for (var marker of markerIds.values()) keys.push(await markerPath(marker[0], marker[1]));
    return { files: files, keys: keys.sort(), accounts: bound, audio: audio };
  }
  function sortedIds(ids) { return ids.slice().sort().join('|'); }
  async function stillSameGroup(id, before, parts) {
    var t = await U.tree.load();
    if (sortedIds(t.group(id)) !== sortedIds(before)) throw new Error('Deleted pages changed. Review them again before continuing.');
    await Promise.all(parts.files.map(async function (f) {
      var now = await U.store.get(f.path);
      if ((now && (now.v || 0)) !== f.version || (now && !now.deleted ? now.content : null) !== f.content || now && now.conflict && Object.keys(now.conflict).length) {
        throw new Error('Deleted page data changed. Review it again before continuing.');
      }
    }));
  }
  function restore(id,reviewed) {
    if(U.generationRuntime.selected())return purgeLock(function () {
      if(!U.generationActivation?.enabled||!navigator.locks?.request||!reviewed?.current())throw unverifiedError();
      return navigator.locks.request('ultima.sync',async function () {
        return U.generationSync.run(await U.generationRuntime.open(),Object.assign({id:id},reviewed));
      });
    });
    return purgeLock(function () {
      if (!navigator.locks || !navigator.locks.request) throw unverifiedError();
      return navigator.locks.request('ultima.sync', async function () {
        var t = await U.tree.load(), ids = t.group(id), root = t.get(id);
        var pending = await pendingPurges();
        if (pending.some(function (job) { return job.ids.some(function (x) { return x === id || ids.indexOf(x) >= 0; }); })) throw pendingError();
        if (!root || !ids.length) return;
        if (ids.some(function (key) { return t.get(key)._x.cloudDeletePending; })) throw new Error('A removed cloud file cannot be restored. Check cloud deletion in the Data tab.');
        var mediaIds = ids.filter(function (x) { return t.get(x).a; });
        await U.audio.withRestoreProof(mediaIds, async function (proof, proofStillValid) {
          var parts = await groupParts(t, ids, proof);
          var sessionIsSame = U.data.replaceSession();
          await stillSameGroup(id, ids, parts);
          await verifyClaims(parts.accounts, parts.keys, 'restore', '');
          await stillSameGroup(id, ids, parts);
          var up = root.parent && t.get(root.parent);
          var parent = up && !up.deleted ? root.parent : null;
          await U.data.restoreReviewedTrash(id, ids, root.dt, parent, parts.files, function () {
            return sessionIsSame() && (parts.accounts.length || !mediaIds.length || proofStillValid());
          });
        });
      });
    });
  }

  function accounts() {
    return U.session.active().map(function (r) {
      var a = r.auth.identity();
      return { provider: r.id, identity: a && { id: a.id, email: a.email } };
    }).sort(function (a, b) { return a.provider.localeCompare(b.provider); });
  }

  async function assertAccounts(expected) {
    if (!expected.length) return;  // no component ever reached a provider
    await U.devices.requireAdmission();
    var live = accounts();
    if (!live.length || U.session.changing || live.length !== expected.length) throw new Error('Reconnect the original cloud accounts before retrying.');
    for (var i = 0; i < live.length; i++) {
      var a = live[i], before = expected[i];
      var bound = await U.store.getMeta('account.' + a.provider);
      var guard = await U.store.getMeta('guard.' + a.provider);
      if (a.provider !== before.provider || U.guard.compareIdentity(before.identity, a.identity) !== 'ok' ||
          U.guard.compareIdentity(bound, a.identity) !== 'ok' || U.sync.isPaused(a.provider) || guard && guard.state !== 'approved') {
        throw new Error('Verify and resume sync with the original cloud accounts before retrying.');
      }
    }
  }

  async function checkFileStates(job) {
    for (var i = 0; i < job.files.length; i++) {
      var f = job.files[i], r = await U.store.get(f.path);
      if (r && (r.conflict || (!r.deleted && (r.v || 0) !== f.version))) {
        throw new Error('A file changed during permanent deletion. Nothing more was removed.');
      }
    }
  }

  /* Discover foreign claims before reserving anything on any provider. A
     losing create-if-absent race does not enter the read-only retry path. */
  async function existingClaims(job, check) {
    var entries = [];
    try {
      for (var account of job.accounts) for (var key of job.keys) {
        await check();
        var R = U.session.get(account.provider);
        entries.push({ provider: account.provider, api: R.api, key: key, mark: await readMarker(R, key) });
      }
      await check();
    } catch (e) { throw unverifiedError(); }
    return entries;
  }
  /* Only preexisting claims from another device can prove its purge. The
     read-only retry requires each claim and reviewed component to be verified. */
  async function reconcileReplica(job, claims, check, stillHere) {
    var other = foreignPurgeError();
    if (job.started || !claims.length || job.cloudMarker || claims.some(function (r) {
      return !r.mark || r.mark.action !== 'purge' || r.mark.owner === job.owner;
    })) throw other;
    var snapshot = await Promise.all(job.files.map(function (f) { return U.store.get(f.path); }));
    var ids = new Set(job.ids), providers = job.accounts.map(function (a) { return a.provider; });
    try {
      for (var provider of providers) {
        await check();
        var R = U.session.get(provider);
        for (var i = 0; i < job.files.length; i += 4) {
          await check();
          var found = await Promise.all(job.files.slice(i, i + 4).map(function (f) { return R.api.meta(f.path); }));
          if (found.some(function (m) { return m !== null; })) throw other;
        }
      }
      for (var clip of job.audio) {
        var proof = await U.audio.reviewPurge(clip.id, providers, check);
        if (proof.queue.length || proof.stores.some(function (r) { return r.rev !== null; })) throw other;
      }
      for (var entry of claims) {
        await check();
        var current = await entry.api.meta(entry.key);
        if (!current || current.rev !== entry.mark.rev) throw other;
      }
    } catch (e) { throw e === other ? other : unverifiedError(); }
    await check();
    await U.record.assertNoCapture(job.ids);
    await U.store.finishReplicaTrash(PURGE + job.id, job, function (records) {
      if (!stillHere() || U.session.changing) throw unverifiedError();
      records.forEach(function (r, i) {
        if (!r) return;
        var f = job.files[i], path = f.path;
        if (!snapshot[i] || recordSnapshot(r) !== recordSnapshot(snapshot[i]) || r.content !== snapshot[i].content ||
            r.conflict || r.uploading || r.detached && r.detached.length || !r.deleted && r.v !== f.version) throw reviewedChanged();
        if (!r.deleted) {
          U.format.assertWritable(path, r.content, null);
          if (path.indexOf(U.tree.DIR) === 0) {
            var n = U.tree.parse(r).node;
            if (!n || !n.deleted || n.dt !== job.dt || !ids.has(n.id)) throw reviewedChanged();
          }
        }
      });
    });
  }

  async function reviewPurgeGroup(t, id, other) {
    var ids = t.group(id), root = t.get(id);
    if (!ids.length || !root) return null;
    if (other.some(function (job) { return job.ids.some(function (x) { return ids.indexOf(x) >= 0; }); })) throw pendingError();
    var parts = await groupParts(t, ids);
    await assertAccounts(parts.accounts);
    var nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    for (var file of parts.files) if (file.content !== null) U.format.assertWritable(file.path, file.content, null);
    var audio = [];
    function verifyOrigin() { return assertAccounts(parts.accounts); }
    for (var audioId of parts.audio) audio.push(await U.audio.reviewPurge(audioId, parts.accounts.map(function (entry) { return entry.provider; }), verifyOrigin));
    var job = { id: id, ids: ids, dt: root.dt, title: root.title || 'Untitled', keys: parts.keys, owner: nonce, accounts: parts.accounts, audio: audio,
      files: parts.files.map(function (f) { return { path: f.path, version: f.version }; }) };
    if (root._x.cloudDeletePending) job.cloudMarker = root._x.cloudDeletePending;
    return { job: job, parts: parts };
  }
  async function preparePurge(id) {
    var stillHere = U.data.replaceSession();
    var entry = await reviewPurgeGroup(await U.tree.load(), id, await pendingPurges());
    if (!entry) return null;
    await stagePreparedJobs([entry.job], [entry.parts], null, stillHere);
    return entry.job;
  }
  async function previewBulkPurge() {
    var stillHere = U.data.replaceSession();
    var t = await U.tree.load(), pending = await pendingPurges(), entries = [];
    var protectedIds = new Set(pending.flatMap(function (j) { return j.ids; }));
    for (var item of t.bin()) if (!protectedIds.has(item.id) && !t.get(item.id)._x.cloudDeletePending) {
      var entry = await reviewPurgeGroup(t, item.id, pending);
      if (entry) entries.push(entry);
    }
    return { entries: entries, stillHere: stillHere, pendingStamp: pendingStamp(pending) };
  }
  function stageBulkPurge(review) {
    if (!navigator.locks || !navigator.locks.request) throw unverifiedError();
    return purgeLock(function () {
      return navigator.locks.request('ultima.sync', async function () {
        for (var entry of review.entries) await assertAccounts(entry.job.accounts);
        await stagePreparedJobs(review.entries.map(function (r) { return r.job; }), review.entries.map(function (r) { return r.parts; }), review, review.stillHere);
      });
    });
  }

  function purge(id, reviewedOwner, cloudMarker, cloudGuard, singleReview, progress) {
    if(U.generationRuntime.selected())return Promise.reject(unverifiedError());
    if (!navigator.locks || !navigator.locks.request) return Promise.reject(new Error('Permanent deletion is unavailable in this browser.'));
    return purgeLock(async function () {
      var job, replicaDone = false, stillHere = U.data.replaceSession();
      await navigator.locks.request('ultima.sync', async function () {
        if (cloudGuard) cloudGuard();
        job = await U.store.getMeta(PURGE + id);
        if (singleReview) {
          var entry = singleReview.entry;
          if (job || entry.job.id !== id) throw reviewedChanged();
          await assertAccounts(entry.job.accounts);
          await stagePreparedJobs([entry.job], [entry.parts], null, singleReview.stillHere);
          job = entry.job;
        } else if (reviewedOwner) {
          if (!job || job.owner !== reviewedOwner) throw reviewedChanged();
        } else if (!job) {
          if (cloudMarker) {
            var line = (await U.tree.load()).get(id);
            if (!line) return;
            if (line._x.cloudDeletePending !== cloudMarker) throw reviewedChanged();
            if (cloudGuard) cloudGuard();
          }
          job = await preparePurge(id);
        }
        if (!job) return;
        if (progress) progress('verifying');
        if (cloudMarker && job.cloudMarker !== cloudMarker) throw reviewedChanged();
        if (cloudGuard) cloudGuard();
        await U.record.assertNoCapture(job.ids);
        await assertAccounts(job.accounts);
        await checkFileStates(job);
        if (!job.keys || !job.owner) throw unverifiedError();
        async function sameAccounts() {
          if (!stillHere() || U.session.changing || !U.session.signedIn()) throw unverifiedError();
          await assertAccounts(job.accounts);
          if (!stillHere()) throw unverifiedError();
        }
        var claims = await existingClaims(job, sameAccounts);
        if (claims.some(function (r) { return r.mark && r.mark.action === 'purge' && r.mark.owner !== job.owner; })) {
          await reconcileReplica(job, claims, sameAccounts, stillHere);
          replicaDone = true;
          return;
        }
        try {
          if (claims.some(function (r) { return r.mark && r.mark.action === 'restore'; })) throw restoreClaimError();
          var missing = new Set(claims.filter(function (r) { return !r.mark; }).map(function (r) { return r.provider + r.key; }));
          await verifyClaims(job.accounts, job.keys, 'purge', job.owner, missing);
        } catch (e) {
          if (!job.started && (e.kind === 'remote-restore' || e.kind === 'remote-purge')) {
            var canceled = await cancelOwnUnstartedClaims(job);
            if (e.kind === 'remote-restore' && canceled) await U.store.removeMeta(PURGE + id);
          }
          throw e;
        }
        await checkFileStates(job);
        if (cloudGuard) cloudGuard();
        if (!job.started) { job.started = true; await U.store.setMeta(PURGE + id, job); }
        while (job.audio.length) {
          await assertAccounts(job.accounts);
          await U.audio.removeReviewedPurge(job.audio[0], function () { return assertAccounts(job.accounts); });
          job.audio.shift();
          await U.store.setMeta(PURGE + id, job);
        }
        for (var i = 0; i < job.files.length; i++) {
          if (cloudGuard) cloudGuard();
          var f = job.files[i];
          await U.data.removeReviewed(f.path, f.version);
        }
      });
      if (!job || replicaDone) return;
      if (cloudGuard) cloudGuard();
      if (job.accounts.length) {
        if (progress) progress('local');
        await U.sync.running;
        await U.sync.run();
      }
      await assertAccounts(job.accounts);
      for (var f of job.files) {
        if (await U.store.get(f.path)) throw new Error('Some components are still waiting for cloud confirmation.');
      }
      await U.store.removeMeta(PURGE + id);
    });
  }

  /* A short Undo bar after a soft delete, so a mistaken delete is one tap back
     instead of a trip to Settings > Delete. The page stays in the Bin either way. */
  var undoBar = null, undoTimer = 0;
  function undoToast(id, title) {
    if (undoBar) undoBar.remove();
    clearTimeout(undoTimer);
    var bar = el('div', null, 'upd undobar');
    bar.setAttribute('role', 'status');
    var summary = el('span', 'Deleted');
    if (title) summary.append(document.createTextNode(' “'), el('bdi', title), document.createTextNode('”'));
    bar.appendChild(summary);
    var b = el('button', 'Undo');
    b.type = 'button';
    b.addEventListener('click', async function () {
      b.disabled = true;
      try { await restore(id); U.refresh(); } catch (e) { await U.modal.ask('Restore paused', e.message, [{ label: 'OK', value: true, primary: true }], true); }
      bar.remove(); if (undoBar === bar) undoBar = null;
    });
    bar.appendChild(b);
    document.body.appendChild(bar);
    undoBar = bar;
    undoTimer = setTimeout(function () { bar.remove(); if (undoBar === bar) undoBar = null; }, 8000);
  }

  U.bin = { purge: purge, restore: restore, undoToast: undoToast };

  var lastPane = 'pages';   /* remembered across the rebuild after a dialog */

  function fmtSize(b) {
    if (b >= 1048576) return Math.round(b / 1048576) + ' MB';
    if (b >= 1024) return Math.round(b / 1024) + ' KB';
    return b + ' B';
  }

  function delAllButton(onTap) {
    var all = el('button', 'Delete all', 'ubtn ball');
    all.type = 'button';
    all.addEventListener('click', onTap);
    return all;
  }

  /* The Delete tab: Pages and Data panes. again() reopens this tab after a dialog has replaced the window. */
  U.bin.selectData = function () { lastPane = 'data'; };
  U.bin.build = function (box, again) {
    var h = box.querySelector('h3');
    if (h) h.remove();
    var tabs = el('div', null, 'btabs'), body = el('div', null, 'bbody');
    box.appendChild(tabs);
    box.appendChild(body);
    var panes = { pages: pagesPane, data: dataPane, recovered: recoveredPane }, current = '';
    function show(name) {
      current = name;
      lastPane = name;
      tabs.classList.toggle('btabs-recovered', name === 'recovered');
      Array.prototype.forEach.call(tabs.children, function (b) {
        var on = b.getAttribute('data-pane') === name;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      body.textContent = '';
      panes[name](body);
    }
    ['pages', 'data', 'recovered'].forEach(function (name) {
      var b = el('button', name === 'pages' ? 'Pages' : name === 'data' ? 'Data' : 'Recovered', 'btab');
      b.type = 'button';
      b.setAttribute('data-pane', name);
      b.addEventListener('click', function () { if (current !== name) show(name); });
      tabs.appendChild(b);
    });
    show(lastPane);

    /* Pages: every deleted page with Restore and the permanent delete, Delete all on top. */
    function pagesPane(pane) {
      var result = el('div', null, 'note'); result.setAttribute('role', 'status');
      var top = el('div', null, 'btop'), list = el('div', null, 'binlist');
      pane.appendChild(el('div', 'Deleted pages', 'blab'));
      pane.appendChild(top);
      pane.appendChild(list);
      if(!U.generationRuntime.selected())pane.appendChild(el('div', 'Delete all permanently clears deleted pages.', 'note'));
      pane.appendChild(result);
      var restoring = new Set(), deleting = new Map(), drawGeneration = 0;
      async function receipt(r,controller,finished) {
        var state=await r.coordinator.read(), s=r.scope, providers=finished.claim.markers.slice().reverse().map(function (m) {return [m.provider,m.account,m.root];});
        await controller.acknowledge(await U.generationReceipt.publish(r,{account:s.account,root:s.root,epoch:s.epoch,providers:providers},
          {rev:state.rev,active:state.state.active},finished.claim));
      }
      async function draw() {
        var drawId = ++drawGeneration, data = await Promise.all([U.tree.load(), pendingPurges()]);
        if (drawId !== drawGeneration) return;
        var t = data[0], pending = data[1];
        var protectedIds = new Set(pending.flatMap(function (job) { return job.ids; }));
        var items = t.bin().filter(function (item) { return !protectedIds.has(item.id) && !t.get(item.id)._x.cloudDeletePending; });
        list.textContent = '';
        pending.forEach(function (job) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          var title = el('span', job.title, 'bt'); title.dir = 'auto'; txt.appendChild(title);
          var phase = deleting.get(job.id);
          var status = phase === 'local' ? 'Deleted on this device. Confirming cloud deletion…' : phase ?
            'Checking cloud status. Restore is unavailable.' : 'Permanent deletion pending. Restore is unavailable.';
          txt.appendChild(el('span', status, 'bs'));
          row.appendChild(txt);
          var retry = el('button', 'Retry deletion', 'ubtn'); retry.type = 'button';
          retry.disabled = !!phase;
          retry.addEventListener('click', function () { deleteGroup(job.id); });
          row.appendChild(retry); list.appendChild(row);
        });
        top.textContent = '';
        if(U.generationActivation?.enabled&&U.generationRuntime.selected()) {
          try {
            var r=await U.generationRuntime.open(), controller=U.generationPurge.open(r), intent=await controller.pending();
          } catch(e) {if(!result.textContent)result.textContent=e.message;}
          if(drawId!==drawGeneration)return;
          if(intent) {
            var check=el('button',intent.phase==='closing'?'Check pending deletion':'Continue pending deletion','ubtn');check.type='button';top.appendChild(check);
            check.onclick=async function () {
              check.disabled=true;
              var confirmed;
              try {confirmed=await controller.resume(intent.id);await receipt(r,controller,confirmed);result.textContent='Permanent deletion confirmed.';}
              catch(e) {result.textContent=confirmed?'Cloud deletion is confirmed. Check again to confirm this device.':e.message;}
              await draw();U.refresh();
            };
          }
        }
        if (!items.length) { if (!pending.length&&!intent) list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        if(!U.generationRuntime.selected())top.appendChild(delAllButton(async function (event) {
          var trigger = event.currentTarget;
          trigger.disabled = true;
          try {
            var review = await previewBulkPurge();
            var count = review.entries.reduce(function (sum, e) { return sum + e.job.ids.length; }, 0);
            if (!count) { await draw(); return; }
            var shown = document.createDocumentFragment();
            shown.append('Delete ' + count + (count === 1 ? ' page' : ' pages') + ' forever from these groups: ');
            review.entries.slice(0, 6).forEach(function (entry, i) {
              if (i) shown.append(', ');
              shown.appendChild(el('bdi', entry.job.title));
            });
            if (review.entries.length > 6) shown.append(' and ' + (review.entries.length - 6) + ' more groups');
            shown.append('? This cannot be undone.');
            var yes = await U.modal.ask('Delete all', shown,
              [{ label: 'Cancel', value: false }, { label: 'Delete all', value: true, primary: true }], false);
            if (!yes) { again(); return; }
            await stageBulkPurge(review);
            var completed = 0;
            for (var entry of review.entries) {
              try { await purge(entry.job.id, entry.job.owner); completed++; } catch (e) { /* failed staged groups remain visible */ }
            }
            if (completed !== review.entries.length) {
              await U.modal.ask('Deletion not fully confirmed', 'Some reviewed groups were not confirmed. See the remaining and pending groups in Deleted pages.',
                [{ label: 'OK', value: true, primary: true }], true);
            }
            U.refresh();
          } catch (e) {
            await U.modal.ask('Review Deleted pages', e.message, [{ label: 'OK', value: true, primary: true }], true);
          } finally { trigger.disabled = false; }
          again();
        }));
        items.forEach(function (it, index) {
          var row = el('div', null, 'brow bpage');
          var txt = el('div', null, 'btxt');
          var title = el('span', it.title || 'Untitled', 'bt');
          title.dir = 'auto';
          title.id = 'bin-page-title-' + index;
          txt.appendChild(title);
          if (it.count > 1) txt.appendChild(el('span', it.count - 1 + ' under it', 'bs'));
          row.appendChild(txt);
          var rb = el('button', null, 'bbtn bres');
          rb.type = 'button';
          rb.title = 'Restore';
          rb.setAttribute('aria-label', 'Restore');
          rb.setAttribute('aria-describedby', title.id);
          rb.appendChild(U.fields.svg('undo'));
          rb.disabled = restoring.has(it.id) || deleting.has(it.id);
          rb.addEventListener('click', async function () {
            if (restoring.has(it.id) || deleting.has(it.id)) return;
            restoring.add(it.id); rb.disabled = db.disabled = true;
            var status = el('span', 'Restoring…', 'bs'); txt.appendChild(status);
            result.textContent = 'Restoring page. If it is on another device, its status is checked first.';
            try {
              var generation=U.generationRuntime.selected();
              await restore(it.id,generation?{notes:t.group(it.id).slice().sort().map(function (id) {return U.tree.encode(t.get(id));}),current:function () {return rb.isConnected;}}:null);
              result.textContent=generation?(it.count>1?'Pages restored from OneDrive.':'Page restored from OneDrive.'):'Page restored on this device.';
            }
            catch (e) { result.textContent = e.message; }
            finally { restoring.delete(it.id); }
            await draw(); U.refresh();
          });
          row.appendChild(rb);
          var db = el('button', null, 'bbtn bdel');
          db.type = 'button';
          db.title = 'Delete forever';
          db.setAttribute('aria-label', 'Delete forever');
          db.setAttribute('aria-describedby', title.id);
          db.appendChild(U.fields.svg('trash'));
          var reviewed;
          db.disabled = rb.disabled;
          db.addEventListener('click', async function () {
            if (restoring.has(it.id) || deleting.has(it.id)) return;
            db.disabled = true;
            if(U.generationRuntime.selected()) {
              async function apply(r,controller,pending,proof,approve) {
                var finished;
                try {
                  finished=pending?await controller.resume(pending.id):await controller.start(proof,approve);
                  result.textContent='Cloud deletion confirmed. Checking this device…';
                  await receipt(r,controller,finished);
                  result.textContent='Permanent deletion confirmed.';
                } catch(e) {result.textContent=finished?'Cloud deletion is confirmed. This device has not confirmed it yet.':e.message;}
                await draw();U.refresh();
              }
              try {
                if(!U.generationActivation.enabled)throw unverifiedError();
                var r=await U.generationRuntime.open(), controller=U.generationPurge.open(r), pending=await controller.pending(), path=norm(it.id);
                if(pending&&pending.basis.node!==path)throw pendingError();
                if(pending||reviewed) {
                  await apply(r,controller,pending,reviewed,async function () {return db.isConnected;});return;
                }
                var file=await U.store.get(path), note=t.get(it.id), selection={note:it.id,revision:file?.revs?.od};
                var group=it.count>1||note.a||note.img||note.ref||note.t&&note.t!=='text'||note.fl?.length||await U.store.get(U.tags.tpath(it.id));
                if(!group) {
                  reviewed=await U.generationPurgePlan.review(r,selection);
                  if(!db.isConnected)return;
                  db.classList.add('sure');db.textContent='Sure?';db.disabled=false;return;
                }
                var compound=await U.generationPurgePlan.reviewGroup(r,selection), basis=compound.basis;
                async function sameGroup() {
                  var now=await U.tree.load();
                  return db.isConnected&&sortedIds(now.group(it.id).map(function (id) {return norm(id).toLowerCase();}))===sortedIds(basis.members);
                }
                if(!await sameGroup()||basis.members.length!==it.count)throw reviewedChanged();
                var text='Permanently delete '+basis.members.length+(basis.members.length===1?' page':' pages')+' and their verified copies?';
                if(basis.components.length>basis.members.length)text+=' Their exclusive files will also be deleted.';
                if(basis.retained.length)text+=' '+basis.retained.length+(basis.retained.length===1?' shared file stays.':' shared files stay.');
                var confirmation=el('section',null,'bconfirm'), description=el('p',text,'note');
                confirmation.setAttribute('aria-label','Review permanent deletion');
                description.id=title.id+'-permanent';
                var cancel=el('button','Cancel','ubtn pri'), yes=el('button','Delete','ubtn');
                cancel.type=yes.type='button';yes.setAttribute('aria-describedby',description.id);
                cancel.onclick=function () {confirmation.remove();rb.disabled=db.disabled=false;db.focus();};
                yes.onclick=async function () {
                  cancel.disabled=yes.disabled=true;
                  await apply(r,controller,null,compound,sameGroup);
                };
                confirmation.append(description,cancel,yes);rb.disabled=true;row.after(confirmation);cancel.focus();
              } catch(e) {result.textContent=e.message;await draw();U.refresh();}
              return;
            }
            if (!reviewed) {
              try {
                var sameSession = U.data.replaceSession();
                var entry = await reviewPurgeGroup(await U.tree.load(), it.id, await pendingPurges());
                if (!db.isConnected) return;
                if (!entry || entry.job.title !== (it.title || 'Untitled') || entry.job.ids.length !== it.count) throw reviewedChanged();
                reviewed = { entry: entry, stillHere: function () { return db.isConnected && sameSession(); } };
                db.classList.add('sure'); db.textContent = 'Sure?'; db.disabled = false;
              } catch (e) { result.textContent = e.message; await draw(); }
              return;
            }
            rb.disabled = true;
            deleteGroup(it.id, reviewed);
          });
          row.appendChild(db);
          list.appendChild(row);
        });
      }
      async function deleteGroup(id, reviewed) {
        if (deleting.has(id) || restoring.has(id)) return;
        deleting.set(id, 'starting'); result.textContent = 'Starting permanent deletion…';
        try {
          await purge(id, null, null, null, reviewed, function (phase) {
            deleting.set(id, phase);
            result.textContent = phase === 'local' ? 'Deleted on this device. Cloud sync is still running.' : 'Checking deletion with the original accounts…';
            draw();
            if (phase === 'local') U.refresh();
          });
          result.textContent = 'Permanent deletion confirmed.';
        } catch (e) { result.textContent = e.message; }
        finally { deleting.delete(id); await draw(); U.refresh(); }
      }
      draw();
    }

    /* Data: cloud files downloaded on this device. Removing one frees space only. */
    function dataPane(pane) {
      var top = el('div', null, 'btop'), list = el('div', null, 'binlist'), jobs = el('div'), deviceViews = new Map();
      pane.appendChild(jobs);
      pane.appendChild(el('div', 'Downloaded on this device', 'blab'));
      pane.appendChild(top);
      pane.appendChild(list);
      pane.appendChild(el('div', 'Frees space. Keeps links and cloud files.', 'note'));
      if (!U.cloudUI) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
      function resultRow(parent, file) {
        var entry = el('span', null, 'bs'), name = el('bdi');
        U.cloudUI.fileName(name, file.name);
        entry.append(name, ': ' + file.label); parent.appendChild(entry);
      }
      function deviceReport(job) {
        var row = el('div', null, 'brow'), body = el('div', null, 'btxt');
        row.appendChild(body); jobs.appendChild(row);
        if (!U.cloudUI.deviceAccountsMatch(job)) {
          deviceViews.delete(job.id);
          body.appendChild(el('span', 'Connect the original accounts to check a device deletion.', 'bs'));
          return;
        }
        var checks = deviceViews.get(job.id);
        (checks ? checks.results : U.cloudUI.deviceResult(job)).forEach(function (f) { resultRow(body, f); });
        body.appendChild(el('span', job.finished ? 'The reviewed lines moved to the Bin.' : 'Checking status does not remove any downloads.', 'bs'));
        if (checks && !checks.ready && !job.finished) body.appendChild(el('span', 'To try deleting again, dismiss this report and review Delete again.', 'bs'));
        var actions = el('div', null, 'btop device-delete-actions'); body.appendChild(actions);
        function action(label, run) {
          var btn = el('button', label, 'ubtn'); btn.type = 'button'; actions.appendChild(btn);
          btn.addEventListener('click', async function () {
            Array.from(actions.children).forEach(function (b) { b.disabled = true; });
            try { await run(); }
            catch (e) { await U.modal.ask('Device deletion status', e.message, [{ label: 'OK', value: true, primary: true }], true); again(); return; }
            await draw(); U.refresh();
          });
        }
        if (!job.finished) action('Check status', async function () { deviceViews.set(job.id, await U.cloudUI.checkDeviceDelete(job.id)); });
        if (!job.finished && checks && checks.ready) action('Move reviewed lines to Bin', async function () {
          await U.cloudUI.finishDeviceDelete(job.id); deviceViews.delete(job.id);
        });
        action('Dismiss report', async function () { await U.cloudUI.dismissDeviceDelete(job.id); deviceViews.delete(job.id); });
      }
      async function draw() {
        var pending = await U.cloudUI.pendingDeletes(), device = await U.cloudUI.pendingDeviceDeletes();
        jobs.textContent = '';
        if (pending.length) jobs.appendChild(el('div', 'Cloud deletion status', 'blab'));
        pending.forEach(function (job) {
          var row = el('div', null, 'brow'), text = el('div', null, 'btxt');
          row.appendChild(text);
          if (!U.cloudUI.deleteAccountsMatch(job.entries)) {
            text.appendChild(el('span', 'Connect the original accounts to check a cloud deletion.', 'bs'));
          } else {
            U.cloudUI.deleteResult(job).forEach(function (file) { resultRow(text, file); });
            var needsCheck = job.entries.some(function (entry) { return entry.state === 'checking' || entry.state === 'removed'; });
            var button = el('button', needsCheck ? 'Check status' : 'Dismiss report', 'ubtn');
            button.type = 'button'; row.appendChild(button);
            button.addEventListener('click', async function () {
              button.disabled = true;
              try {
                if (needsCheck) await U.cloudUI.checkDeletion(job.id);
                else await U.cloudUI.dismissDeletion(job.id);
              } catch (e) {
                await U.modal.ask('Cloud deletion status', e.message, [{ label: 'OK', value: true, primary: true }], true);
                again(); return;
              }
              await draw(); U.refresh();
            });
          }
          jobs.appendChild(row);
        });
        if (device.length) jobs.appendChild(el('div', 'Device deletion status', 'blab'));
        device.forEach(deviceReport);
        var items = await U.cloudUI.downloads();
        list.textContent = '';
        top.textContent = '';
        if (!items.length) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        var bytes = 0;
        items.forEach(function (it) { bytes += it.size; });
        /* Delete all: scoped to this device's downloads; links and cloud originals stay. */
        top.appendChild(delAllButton(async function () {
          var yes = await U.modal.ask('Delete all',
            'Delete all ' + items.length + (items.length === 1 ? ' download' : ' downloads') + ' (' + fmtSize(bytes) + ') from this device? Lines, links and cloud files stay.',
            [{ label: 'Cancel', value: false }, { label: 'Delete all', value: true, primary: true }], false);
          if (yes) {
            try { await U.cloudUI.clear(); } catch (e) { /* shown again by the list */ }
            U.refresh();
          }
          again();
        }));
        items.forEach(function (it) {
          var row = el('div', null, 'brow');
          var ico = el('span', null, 'bico');
          ico.appendChild(U.cloudUI.icon(it.provider));
          row.appendChild(ico);
          var txt = el('div', null, 'btxt');
          var name = el('span', it.name, 'bt'); name.dir = 'auto';
          if (U.cloudUI.fileName) U.cloudUI.fileName(name, it.name);
          txt.appendChild(name);
          /* Version shown so copies of one file can be told apart; a preserved
             differing copy (exact device key) is named as such. Only a copy
             distinguishable as uncertain-version (its size disagrees with
             its label) is marked version-unverified; a merely unmarked
             copy is not. Opening a copy never downloads from the cloud. */
          txt.appendChild(el('span', U.cloudUI.names[it.provider] + ' · ' + fmtSize(it.size) + ' · version ' + it.rev + (it.unverified ? ' · version unverified' : '') + (it.deviceKey ? ' · preserved copy' : ''), 'bs'));
          row.appendChild(txt);
          var ob = el('button', null, 'bbtn bres');
          ob.type = 'button';
          ob.title = 'Open this copy';
          ob.setAttribute('aria-label', 'Open ' + it.name + ' version ' + it.rev + ' from this device');
          ob.appendChild(U.fields.svg('eye'));
          ob.addEventListener('click', async function () {
            ob.disabled = true;
            try { await U.cloudUI.openDownload(it); }
            catch (e) {
              await U.modal.ask('Could not open file', (e && e.message) || 'This downloaded copy is not available.',
                [{ label: 'OK', value: true, primary: true }], false);
              await draw();
            }
            ob.disabled = false;
          });
          row.appendChild(ob);
          var db = el('button', null, 'bbtn bdel');
          db.type = 'button';
          db.title = 'Delete from this device';
          db.setAttribute('aria-label', 'Delete ' + it.name + ' from this device');
          db.appendChild(U.fields.svg('trash'));
          db.addEventListener('click', async function () {
            db.disabled = true;
            try { await U.cloudUI.delLocal(it); } catch (e) { /* shown again by the list */ }
            await draw();
            U.refresh();
          });
          row.appendChild(db);
          list.appendChild(row);
        });
      }
      draw();
    }

    /* Recovered: conflict backups in both directions, and pages the tree could not place.
       Backups come from the sync data API; restoring one syncs like an edit and keeps the
       copy it replaces, so the restore itself can be undone here. */
    function recoveredPane(pane) {
      var list = el('div', null, 'binlist');
      pane.appendChild(el('div', 'Kept copies and unplaced pages', 'blab'));
      pane.appendChild(list);
      pane.appendChild(el('div', 'Conflict copies are kept on this device for 5 days, whichever version won. Restoring keeps the copy it replaces. Files from a newer Ultima are read-only here until the app is updated.', 'note'));

      function iconButton(icon, label, cls, onTap) {
        var b = el('button', null, 'bbtn ' + cls);
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        b.appendChild(U.fields.svg(icon));
        b.addEventListener('click', onTap);
        return b;
      }
      function viewCopy(title, text, newerFile) {
        var body = el('div');
        body.appendChild(el('div', text, 'bview'));
        var bar = el('div', null, 'bar');
        var back = el('button', 'Back to Recovered', 'ubtn pri');
        back.type = 'button';
        back.addEventListener('click', function () { again(); });
        bar.appendChild(back);
        body.appendChild(bar);
        U.modal.open(title, body, { userTitle: true, cls: newerFile ? 'recovered-file-view' : '' });
      }
      function backupText(b) {
        if (b.deleted) return 'This kept copy is a deletion: restoring it deletes the file again.';
        try {
          var n = JSON.parse(b.content);
          if (n && typeof n === 'object') {
            var lines = [];
            if (n.title) lines.push(String(n.title));
            if (n.url) lines.push(String(n.url));
            lines.push('', JSON.stringify(n, null, 1));
            return lines.join('\n');
          }
        } catch (e) { /* plain text below */ }
        return String(b.content || '');
      }
      function keptLabel(b) {
        var when = new Date(b.ts).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
        var whose = b.kept === 'theirs' ? (b.storeName || 'Store') + ' version' :
          b.kept === 'replaced' ? 'Replaced by a restore' : 'Your version';
        return whose + (b.deleted ? ' (deleted)' : '') + ' \u00b7 ' + when;
      }

      async function draw() {
        var backups = (await U.sync.backups()).slice().sort(function (a, b) { return b.ts - a.ts; });
        var t = await U.tree.load();
        /* Newer-format files of every kind, from the snapshot; the tree's own
           newer-format entries are the same nodes, so they are not listed twice. */
        var newer = U.format.newerIn((await U.data.snapshot()).files);
        var orphans = t.recovered().filter(function (o) { return o.reason !== 'newer-format'; });
        list.textContent = '';
        if (!backups.length && !orphans.length && !newer.length) { list.appendChild(el('div', 'Nothing here.', 'note')); return; }
        backups.forEach(function (b) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          var title = el('span', U.guard.backupTitle(b) || 'Untitled', 'bt'); title.dir = 'auto'; txt.appendChild(title);
          txt.appendChild(el('span', keptLabel(b), 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View kept copy', 'bres', function () {
            viewCopy(U.guard.backupTitle(b) || 'Kept copy', backupText(b));
          }));
          row.appendChild(iconButton('undo', 'Restore kept copy', 'bres', async function () {
            try {
              if (!await U.sync.restoreBackup(b)) throw new Error('This kept copy no longer exists.');
            } catch (e) {
              await U.modal.ask('Kept copy not restored', e && e.kind === 'quota-backup' ?
                'There is not enough browser storage to preserve the current version. Free space and try again. Neither version was changed.' :
                'The copy is no longer available or could not be restored. Review Recovered before trying again.',
              [{ label: 'Back to Recovered', value: true, primary: true }], true);
              again(); return;
            }
            await draw();
            U.refresh();
          }));
          var db = iconButton('trash', 'Delete kept copy', 'bdel', async function () {
            if (!db.classList.contains('sure')) { db.classList.add('sure'); db.textContent = 'Sure?'; return; }
            db.disabled = true;
            try { await U.sync.deleteBackup(b); } catch (e) { /* shown again by the list */ }
            await draw();
          });
          row.appendChild(db);
          list.appendChild(row);
        });
        orphans.forEach(function (o) {
          var node = t.get(o.id), row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          var title = el('span', (node && (node.title || node.url)) || o.id, 'bt'); title.dir = 'auto'; txt.appendChild(title);
          txt.appendChild(el('span', o.reason === 'unreadable' ? 'Unreadable file' :
            o.reason === 'loop' ? 'Parent chain loops' : 'Parent page is missing', 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View page file', 'bres', async function () {
            var raw = await U.data.read(norm(o.id));
            viewCopy((node && node.title) || o.id, raw == null ? 'The file is no longer on this device.' : backupText({ content: raw, deleted: false }));
          }));
          if (node && !node.deleted) {
            var expected = { parent: node.parent, order: node.order, tab: node.tab };
            var binding = U.outline.recoveryContext();
            row.appendChild(iconButton('undo', 'Restore to Home', 'bres', async function () {
              function stillHere() {
                try { U.outline.checkRecoveryAccount(binding); return row.isConnected; }
                catch (e) { return false; }
              }
              var result;
              try { result = await U.data.moveOneOutlineNode(o.id, expected, null, node.order, [], stillHere, true); }
              catch (e) { /* No unconditional recovery write after a failed check. */ }
              if (!stillHere()) return;
              if (!result || !result.applied) {
                await U.modal.ask('Page was not moved', result ? 'The saved page or its parent changed since this list opened. Nothing was changed.' : 'The page could not be moved. Nothing was changed.',
                  [{ label: 'Back to Recovered', value: true, primary: true }], true);
                if (U.session.signedIn()) again();
                return;
              }
              await draw();
              U.refresh();
            }));
          }
          list.appendChild(row);
        });
        newer.forEach(function (f) {
          var row = el('div', null, 'brow'), txt = el('div', null, 'btxt');
          txt.appendChild(el('bdi', f.path.replace(/^\//, ''), 'bt recovered-file-path'));
          txt.appendChild(el('span', 'Newer format v' + f.v + ' \u2014 read-only, update Ultima to edit it', 'bs'));
          row.appendChild(txt);
          row.appendChild(iconButton('eye', 'View newer-format file', 'bres', async function () {
            var raw = await U.data.read(f.path);
            viewCopy(f.path.replace(/^\//, ''), raw == null ? 'The file is no longer on this device.' : backupText({ content: raw, deleted: false }), true);
          }));
          list.appendChild(row);
        });
      }
      draw();
    }
  };
})();
;
/* js/search.js */
/* Global search of Ultima's on-device workspace, without writing data or contacting a provider. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var PAGE = 50;

  var norm = U.fields.normText;

  async function build() {
    var parts = await Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR), U.home.load()]);
    var tree = parts[0], defs = parts[1], homeTabs = parts[3].slice(), tabs = homeTabs.slice(), items = [];
    var byTag = new Map(defs.map(function (d) { return [d.id, d]; }));
    var tdata = new Map(), ids = Object.keys(tree.nodes).filter(function (id) { return tree.visible(id); });
    parts[2].forEach(function (r) { if (!r.deleted) { var d = U.tags.parseData(r); tdata.set(d.id, d); } });
    function namesFor(f, v) {
      var target = f.type === 'node' && typeof v === 'string' && tree.nodes[v] && tree.visible(v) ? tree.nodes[v] : null;
      if (f.type === 'file') return '';
      if (f.type === 'options' && Array.isArray(v)) {
        return v.map(function (x) { return U.fields.text(f, x); }).filter(Boolean).join(' ');
      }
      if (f.type === 'checkbox' && v === false) return 'Unchecked';
      if (v && typeof v === 'object' && f.type !== 'od' && f.type !== 'dbx') return '';
      var display = U.fields.text(f, v, target && U.pageLabel.title(target));
      return f.type === 'date' && typeof v === 'string' && v !== display ? display + ' ' + v : display;
    }
    function eachField(td, fn) {
      if (!td) return;
      td.tags.forEach(function (tid) {
        var d = byTag.get(tid);
        if (!d) return;
        var vals = td.values[tid] || {};
        d.fields.forEach(function (f) { fn(f, vals[f.id]); });
      });
    }
    var locations = U.tree.locationIndex(homeTabs), tasks = U.tree.tasksSource;
    tabs.push(tasks);
    ids.forEach(function (id) {
      var n = tree.nodes[id], td = tdata.get(id), tags = [], extra = [];
      if (td) td.tags.forEach(function (tid) { if (byTag.has(tid)) tags.push(byTag.get(tid)); });
      var ref = n.ref && tree.nodes[n.ref] && tree.visible(n.ref) ? tree.nodes[n.ref].title : '';
      var filename = n.img ? U.outline.attachmentName(n, '') : n.cloud && typeof n.cloud.name === 'string' ? n.cloud.name : '';
      var mediaIds = n.img && !filename ? [n.img] : [];
      if (n.url) extra.push(n.url);
      if (filename) extra.push(filename);
      if (ref) extra.push(ref);
      function include(f, v) {
        if (f.name) extra.push(f.name);
        if (f.type === 'file' && typeof v === 'string' && v) mediaIds.push(v);
        var text = namesFor(f, v);
        if (text) extra.push(text);
      }
      (n.fl || []).forEach(function (f) { include(f, f.value); });
      eachField(td, include);
      var loc = locations.forNode(tree, id), path = loc.path, tab = loc.source;
      var parents = path.slice(0, -1).map(function (x) { return U.pageLabel.title(tree.nodes[x]); });
      var label = U.pageLabel.describe(n, [['reference', ref], ['file', filename], ['url', n.url], ['field', extra[0]]]);
      var showLine = !U.outline.isRealPage(n, tags.length);
      var shelf = showLine && path.slice(0, -1).reverse().find(function (pid) {
        var data = tdata.get(pid);
        return U.outline.isRealPage(tree.nodes[pid], data && data.tags.some(function (tid) { return byTag.has(tid); }));
      });
      var status = U.taskState.classify(n, tags, td && td.values, false);
      items.push({
        id: id, title: label.text, titleSource: label.source, tags: tags, extra: extra, mediaIds: mediaIds,
        hay: norm(label.text), hayTags: norm(tags.map(function (d) { return d.name; }).join(' ')),
        hayX: norm(extra.concat(tab ? tab.name : '', parents, tags.map(function (d) { return d.name; })).join(' ')),
        tab: tab ? tab.name : '', tabId: tab ? tab.id : '', done: status.done, isTask: status.isTask, order: n.order || 0, path: parents, line: showLine,
        route: !showLine ? 'p/' + id : shelf ? 'p/' + shelf : loc.openRoute
      });
    });
    return { items: items, defs: defs, tabs: tabs, homeTabs: homeTabs };
  }

  /* Read attachment names and bytes once per record, with bounded background concurrency. */
  async function addMedia(idx, current) {
    var rows = new Map();
    idx.items.forEach(function (it) {
      it.mediaIds.forEach(function (id) {
        if (!rows.has(id)) rows.set(id, new Set());
        rows.get(id).add(it);
      });
    });
    var ids = Array.from(rows.keys()), next = 0;
    async function read() {
      while (next < ids.length && current()) {
        var id = ids[next++], record;
        try { record = JSON.parse(await U.data.read('/media/' + id + '.json')); }
        catch (e) { continue; }
        if (!record || typeof record.name !== 'string' || !record.name) continue;
        rows.get(id).forEach(function (it) {
          it.extra.push(record.name);
          it.hayX += ' ' + norm(record.name);
          if (it.titleSource === 'placeholder') { it.title = record.name; it.titleSource = 'file'; it.hay = norm(record.name); }
        });
      }
    }
    await Promise.all(Array.from({ length: Math.min(ids.length, 4) }, read));
  }

  /* Query rules consume a prepared index, with no view, history or storage. */
  var ranking = (function (norm) {
    function words(q) { return norm(q).replace(/#\s+(?=\S)/g, '#').split(/\s+/).filter(function (x) { return x && x !== '#'; }); }

    /* One-typo tolerance: a word of 4+ letters matches a token one edit away
       (missing, extra, substituted or swapped letter). Short words stay exact
       so results do not flood. */
    function oneEdit(a, b) {
      var la = a.length, lb = b.length;
      if (Math.abs(la - lb) > 1) return false;
      var i = 0, j = 0, edits = 0;
      while (i < la && j < lb) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++edits > 1) return false;
        if (la === lb) {
          if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; }  /* swapped pair */
          else { i++; j++; }
        } else if (la > lb) i++; else j++;
      }
      return edits + (la - i) + (lb - j) <= 1;
    }
    function typoIn(hay, x) {
      if (x.length < 4) return false;
      var toks = hay.split(/[^\p{L}\p{N}#]+/u);
      for (var i = 0; i < toks.length; i++) if (toks[i] && oneEdit(x, toks[i])) return true;
      return false;
    }
    /* Per-word score: exact title > title prefix > title substring > tag > extra;
       a typo match scores below every exact match. */
    function wordScore(it, x) {
      if (x[0] === '#') {
        var tag = x.slice(1);
        if ((it.hayTags || '').split(' ').includes(tag)) return 45;
        if ((it.hayTags || '').includes(tag)) return 40;
        return typoIn(it.hayTags || '', tag) ? 8 : 0;
      }
      if (it.hay === x) return 100;
      if (it.hay.startsWith(x)) return 80;
      if (it.hay.split(/[^\p{L}\p{N}]+/u).some(function (t) { return t.startsWith(x); })) return 65;
      if (it.hay.includes(x)) return 55;
      if ((it.hayTags || '').includes(x)) return 40;
      if (it.hayX.includes(x)) return 20;
      if (typoIn(it.hay, x)) return 12;
      if (typoIn(it.hayTags || '', x) || typoIn(it.hayX, x)) return 6;
      return 0;
    }

    function run(idx, q, opts) {
      opts = opts || {};
      var scope = opts.scope || (opts.tabId ? opts.tabId : 'all');
      var hideCompleted = !!(opts.hideCompleted || opts.openOnly);
      var w = words(q), out = [];
      if (!w.length) return out;
      var plain = w.map(function (x) { return x.replace(/^#/, ''); }).join(' ');
      if (scope === 'all' && !opts.group) {
        idx.defs.forEach(function (d) {
          var title = norm(d.name);
          var fields = (d.fields || []).flatMap(function (f) { return [f.name].concat((f.options || []).map(function (o) { return o.label; })); });
          var all = norm([d.name].concat(fields).join(' '));
          if (w.every(function (x) { return (x[0] === '#' ? title : all).includes(x.replace(/^#/, '')); })) {
            out.push({ kind: 'tag', def: d, score: title === plain ? 95 : w.every(function (x) { return title.includes(x.replace(/^#/, '')); }) ? 70 : 25, done: false, ord: 0, key: 'tag:' + d.id });
          }
        });
        idx.tabs.forEach(function (t) {
          var h = norm(t.name);
          if (w.every(function (x) { return h.includes(x); })) out.push({ kind: 'tab', tab: t, score: h === plain ? 95 : 70, done: false, ord: 0, key: 'tab:' + t.id });
        });
      }
      idx.items.forEach(function (it) {
        if (hideCompleted && it.done) return;
        if (scope === 'tasks' && !it.isTask) return;
        if (scope !== 'all' && scope !== 'tasks' && it.tabId !== scope) return;
        var score = 0, ok = true;
        for (var i = 0; i < w.length; i++) {
          var s = wordScore(it, w[i]);
          if (!s) { ok = false; break; }
          score += s;
        }
        if (!ok) return;
        if (it.hay === plain) score += 50;
        else if (w.length > 1 && it.hay.startsWith(plain)) score += 30;
        /* Mild recency: capture order values are epoch seconds; sibling orders are
           small. Only the epoch-like ones count, capped so it never outranks a
           better textual match. */
        if (it.order > 1e9) score += Math.min(5, Math.max(0, (it.order - 1.7e9) / 1e8));
        out.push({ kind: 'item', it: it, score: score, done: !!it.done, ord: it.order || 0, key: 'item:' + it.id });
      });
      /* Done items sink below open ones; then score; then deterministic ties. */
      return out.sort(function (a, b) {
        return (a.done - b.done) || (b.score - a.score) || (b.ord - a.ord) ||
          (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      });
    }
    return { words: words, run: run };
  })(norm);

  /* Build scope from the fixed Tasks page and live Home tab names. */
  function scopeOptions(homeTabs) {
    var opts = [
      { key: 'all', label: 'All', hint: 'Everywhere' },
      { key: 'tasks', label: 'Tasks', hint: 'Tasks page' }
    ];
    (homeTabs || []).forEach(function (t) {
      if (t && t.id && t.id !== 'tasks') opts.push({ key: t.id, label: t.name || 'Untitled', hint: 'Home tab' });
    });
    return opts;
  }

  /* Group by first tag (untagged last), preserving rank inside each group. */
  function groupResults(res) {
    var groups = [], byKey = new Map();
    res.forEach(function (r) {
      var tag = r.kind === 'item' && r.it.tags && r.it.tags.length ? r.it.tags[0] : null;
      var key = tag ? 'tag:' + tag.id : 'untagged';
      var g = byKey.get(key);
      if (!g) {
        g = { key: key, label: tag ? '# ' + tag.name : 'No tag', color: tag ? tag.color : '', rows: [] };
        byKey.set(key, g); groups.push(g);
      }
      g.rows.push(r);
    });
    return groups.sort(function (a, b) {
      if ((a.key === 'untagged') !== (b.key === 'untagged')) return a.key === 'untagged' ? 1 : -1;
      return 0; /* stable: first-appearance order = best-result order */
    });
  }

  /* A slash-made line has no page of its own. Open its containing outline and show that line,
     rather than opening an empty page for a link, file, reference or field-only line. */
  function openItem(it, replace) {
    if (!it.line) { U.go(it.route); return; }
    var view = document.getElementById('view');
    var expected = '#/' + it.route, watch, timer;
    function done() { watch.disconnect(); clearTimeout(timer); removeEventListener('hashchange', leave); }
    function find() {
      if (location.hash !== expected || U.current !== it.route) return;
      var row = view.querySelector('.oitem[data-id="' + CSS.escape(it.id) + '"] > .oline');
      if (!row) return;
      done();
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center' });
    }
    function leave() { if (location.hash !== expected) done(); }
    watch = new MutationObserver(find);
    watch.observe(view, { childList: true, subtree: true });
    addEventListener('hashchange', leave);
    timer = setTimeout(done, 4000);
    if (replace) { history.replaceState(history.state, '', expected); U.refresh(); }
    else { U.go(it.route); find(); }
  }

  function mark(text, w) {
    var box = document.createDocumentFragment(), nm = norm(text, true), low = nm.text, i = 0, pos = 0;
    while (i < low.length) {
      var best = -1, bl = 0;
      w.forEach(function (x) { var p = low.indexOf(x, i); if (p >= 0 && (best < 0 || p < best)) { best = p; bl = x.length; } });
      if (best < 0) break;
      var start = Math.max(pos, nm.from[best]), end = nm.to[best + bl - 1];
      i = best + bl;
      if (end <= pos) continue;    /* two folded units may be one original character */
      if (start > pos) box.appendChild(document.createTextNode(text.slice(pos, start)));
      box.appendChild(el('mark', text.slice(start, end)));
      pos = end;
    }
    if (pos < text.length) box.appendChild(document.createTextNode(text.slice(pos)));
    return box;
  }

  var RKEY = 'ultima.searchRecent';
  var SEARCH_EPOCH = 'ultima.searchHistoryEpoch';
  function historyEpoch() {
    try { return localStorage.getItem(SEARCH_EPOCH); } catch (e) { return null; }
  }
  function clearQueryHere() {
    leave();
    if (U.searchInput) U.searchInput.value = '';
    if (history.state && 'searchQuery' in history.state) {
      var next = Object.assign({}, history.state);
      delete next.searchQuery;
      delete next.searchEpoch;
      history.replaceState(next, '');
    }
  }
  function clearHistory() {
    localStorage.removeItem(RKEY);
    // Invalidate Search restoration from Back/Forward entries in every tab.
    localStorage.setItem(SEARCH_EPOCH, String(Date.now()) + ':' + String(Math.random()));
    clearQueryHere();
  }
  function recents() {
    try { var r = JSON.parse(localStorage.getItem(RKEY) || '[]'); return Array.isArray(r) ? r.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 8) : []; }
    catch (e) { return []; }
  }
  function remember(q) {
    q = String(q || '').trim();
    if (q.length < 2) return;
    var r = recents().filter(function (x) { return norm(x) !== norm(q); });
    r.unshift(q);
    try { localStorage.setItem(RKEY, JSON.stringify(r.slice(0, 8))); } catch (e) { /* storage blocked */ }
  }

  function removeRecent(query) {
    var history = recents().filter(function (entry) { return entry !== query; });
    try { localStorage.setItem(RKEY, JSON.stringify(history)); return true; }
    catch (e) { return false; }
  }

  /* Retire all Search listeners together on navigation, refresh or logout. */
  var renderAbort = null;
  function leave() {
    if (renderAbort) renderAbort.abort();
    renderAbort = null;
  }

  async function render(box) {
    leave(); /* a re-render (refresh) replaces the previous render's listeners */
    renderAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var sig = renderAbort ? { signal: renderAbort.signal } : undefined;
    var mine = renderAbort;
    function retire() {
      if (mine) mine.abort();
      if (renderAbort === mine) renderAbort = null;
    }
    if (mine) window.addEventListener('hashchange', function () {
      if (location.hash !== '#/search') retire();
    }, sig);
    var seq = U._renderSeq;
    var wrap = el('div', null, 'srch');
    var inp = U.searchInput || el('input');
    var epoch = historyEpoch();
    function currentHistory() { return epoch === historyEpoch(); }
    function rememberCurrent(q) { if (currentHistory()) remember(q); }
    var nav = history.state;
    inp.value = nav && (nav.searchEpoch || null) === epoch ? nav.searchQuery || '' : '';
    var list = el('div', null, 'srchres');
    var note = el('p', null, 'srchnote');
    note.hidden = true;
    var filters = el('div', null, 'srchfilters');
    var menuSlot = el('div', null, 'srchmenuslot');
    wrap.appendChild(menuSlot); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    /* The filter chips ride in the top bar, next to the search box, like the
       Tasks counts; the path bar drops them again once the view changes. */
    var hbarEl = document.getElementById('hbar'), hright = document.getElementById('hright');
    if (hbarEl && hright) {
      var oldFilters = hbarEl.querySelector('.srchfilters');
      if (oldFilters) oldFilters.remove();
      hbarEl.insertBefore(filters, hright);
    } else {
      wrap.insertBefore(filters, menuSlot);
    }
    var idx = await build(), t = 0;
    /* The router swaps the detached view after render; use its generation to check for staleness. */
    if (seq !== U._renderSeq) return;
    var more = el('button', 'Show more results', 'ubtn');
    more.type = 'button'; more.hidden = true;
    wrap.appendChild(more);
    var limit = PAGE, loadingFiles = idx.items.some(function (it) { return it.mediaIds.length; });
    /* Scope reads the current Home tab names. */
    var scope = 'all', group = 'none', completed = 'show', openMenu = null;
    var releaseMenuLayer = null;   /* B22: Escape stack entry while the filter list is open */
    /* Chip names stay short (All, Group, Done); the drop list keeps the full wording. */
    function filterGroups() {
      return [
        { key: 'scope', label: 'Search in', icon: 'home', value: scope, opts: scopeOptions(idx.homeTabs) },
        { key: 'group', label: 'Group', short: 'Group', icon: 'hash', value: group, toggle: true, opts: [
          { key: 'none', label: 'No grouping', hint: 'Ranked' },
          { key: 'tag', label: 'Group by tag', hint: 'Group' } ] },
        { key: 'completed', label: 'Completed', short: 'Done', icon: 'checkbox', value: completed, toggle: true, opts: [
          { key: 'show', label: 'Show completed', hint: 'Completed' },
          { key: 'hide', label: 'Hide completed', hint: 'Completed' } ] }
      ];
    }
    function setFilter(key, value) {
      if (key === 'scope') scope = value;
      else if (key === 'group') group = value;
      else completed = value;
    }
    function drawFilters() {
      if (openMenu && !releaseMenuLayer) {
        releaseMenuLayer = U.layers.push(function () {
          openMenu = null; drawFilters();
          var scopeButton = filters.querySelector('[aria-haspopup]');
          if (scopeButton) scopeButton.focus();
        }, { isOpen: function () { return !!openMenu && seq === U._renderSeq; } });
      } else if (!openMenu && releaseMenuLayer) { releaseMenuLayer(); releaseMenuLayer = null; }
      filters.textContent = '';
      filterGroups().forEach(function (g) {
        var cur = g.opts.filter(function (o) { return o.key === g.value; })[0] || g.opts[0];
        var b = U.fields.filterChip({ active: g.value !== g.opts[0].key, label: g.label + ': ' + cur.label,
          text: g.short || cur.label, icon: g.icon, popup: g.toggle ? null : 'listbox', expanded: openMenu === g.key });
        if (g.toggle) {
          /* Two-option filters toggle in place; the first choice is the default. */
          b.addEventListener('click', function (e) {
            e.stopPropagation();
            openMenu = null;
            setFilter(g.key, g.value === g.opts[0].key ? g.opts[1].key : g.opts[0].key);
            limit = PAGE;
            drawFilters(); draw();
          });
        } else {
          b.addEventListener('click', function (e) {
            e.stopPropagation();
            openMenu = openMenu === g.key ? null : g.key;
            drawFilters();
          });
        }
        if (g.toggle) filters.appendChild(b);
        else {
          var anchor = el('div', null, 'tool-anchor');
          anchor.appendChild(b);
          if (hbarEl && hright) anchor.appendChild(menuSlot);
          filters.appendChild(anchor);
        }
      });
      menuSlot.textContent = '';
      var g = filterGroups().filter(function (x) { return x.key === openMenu; })[0];
      if (!g) return;
      var menu = el('div', null, 'abpick srchmenu');
      menu.style.display = 'block';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', g.label);
      g.opts.forEach(function (o) {
        var r = U.fields.filterPickRow({ label: o.label, hint: o.hint, selected: g.value === o.key, autoDir: true });
        r.addEventListener('click', function (e) {
          e.stopPropagation();
          setFilter(g.key, o.key); openMenu = null; limit = PAGE;
          drawFilters(); draw();
        });
        menu.appendChild(r);
      });
      menuSlot.appendChild(menu);
    }
    document.addEventListener('click', function (e) {
      /* Left without an address change (e.g. sign-out): retire on first use. */
      if (seq !== U._renderSeq) { retire(); return; }
      if (!openMenu) return;
      if (e.target && e.target.closest && e.target.closest('.srchfilters, .srchmenu')) return;
      openMenu = null; drawFilters();
    }, sig);
    drawFilters();
    function draw() {
      if (seq !== U._renderSeq || !currentHistory()) return;
      more.hidden = true;
      list.textContent = '';
      var q = inp.value, w = ranking.words(q);
      if (!w.length) {
        note.hidden = true;
        recents().forEach(function (r, index) {
          var pair = el('div', null, 'srecent-entry');
          var row = el('button', null, 'srow srecent');
          row.type = 'button';
          row.appendChild(el('span', '↺', 'srecent-ico'));
          var main = el('span', null, 'smain');
          main.appendChild(el('span', r, 'stitle'));
          row.appendChild(main);
          row.addEventListener('click', function () { inp.value = r; limit = PAGE; saveQuery(); draw(); });
          var remove = el('button', null, 'srecent-remove');
          remove.type = 'button'; remove.setAttribute('aria-label', 'Remove search from history: ' + r);
          remove.appendChild(U.fields.svg('x'));
          remove.addEventListener('click', function () {
            if (!removeRecent(r)) { note.textContent = 'Could not remove this search from history.'; note.hidden = false; return; }
            draw();
            var remaining = list.querySelectorAll('.srecent-remove');
            if (remaining.length) remaining[Math.min(index, remaining.length - 1)].focus({ preventScroll: true });
          });
          pair.append(row, remove); list.appendChild(pair);
        });
        return;
      }
      var res = ranking.run(idx, q, { scope: scope, hideCompleted: completed === 'hide', group: group === 'tag' });
      note.hidden = res.length > 0;
      if (!res.length) { note.textContent = loadingFiles ? 'Checking attachment names…' : 'No results.'; return; }
      var shown = res.slice(0, limit);
      var blocks = group === 'tag' ? groupResults(shown)
        : [{ key: 'all', label: '', color: '', rows: shown }];
      blocks.forEach(function (blk) {
        if (blk.label) {
          var head = el('div', null, 'sgroup');
          var hd = el('span', null, 'sgroup-dot');
          if (blk.color) hd.style.setProperty('--c', blk.color);
          head.appendChild(hd);
          var hl = el('span', blk.label, 'sgroup-lab'); hl.dir = 'auto';
          head.appendChild(hl);
          head.appendChild(el('span', String(blk.rows.length), 'sgroup-count'));
          list.appendChild(head);
        }
        blk.rows.forEach(function (r) {
        var row = el('button', null, 'srow' + (r.done ? ' sdone' : ''));
        row.type = 'button';
        var dot = el('span', null, 'sdot');
        var main = el('span', null, 'smain');
        var title = el('span', null, 'stitle');
        if (r.kind === 'tag') {
          dot.style.setProperty('--c', r.def.color);
          title.appendChild(mark('#' + r.def.name, w.map(function (x) { return x.replace(/^#/, ''); })));
          main.appendChild(title); main.appendChild(el('span', 'Tag', 'spath'));
          row.addEventListener('click', function () { rememberCurrent(q); U.go('t/' + r.def.id); });
        } else if (r.kind === 'tab') {
          title.appendChild(mark(r.tab.name, w));
          main.appendChild(title); main.appendChild(el('span', 'Home tab', 'spath'));
          row.addEventListener('click', function () { rememberCurrent(q); U.go(r.tab.route || 'h/' + r.tab.id); });
        } else {
          var it = r.it;
          dot.style.setProperty('--c', it.tags.length ? it.tags[0].color : '#9aa0a6');
          title.appendChild(it.title ? mark(it.title, w) : document.createTextNode(U.pageLabel.untitled));
          main.appendChild(title);
          var sub = el('span', null, 'spath');
          ['Home'].concat(it.tab ? [it.tab] : [], it.path).forEach(function (part, i) {
            if (i) sub.appendChild(document.createTextNode(' > '));
            sub.appendChild(el('bdi', part));
          });
          main.appendChild(sub);
          var extraHit = it.extra.filter(function (x) { return w.some(function (y) { return norm(x).indexOf(y) >= 0; }) && !(it.hay.indexOf(w[0]) >= 0 && w.length === 1); })[0];
          if (extraHit) { var ex = el('span', null, 'sextra'); ex.dir = 'auto'; ex.appendChild(mark(extraHit.length > 90 ? extraHit.slice(0, 90) + '\u2026' : extraHit, w)); main.appendChild(ex); }
          if (it.tags.length) { var tr = el('span', null, 'stags'); it.tags.forEach(function (d) { tr.appendChild(U.fields.tagChip(d)); }); main.appendChild(tr); }
          row.addEventListener('click', function () { rememberCurrent(q); openItem(it); });
        }
        title.dir = 'auto';
        row.appendChild(dot); row.appendChild(main);
        list.appendChild(row);
        });
      });
      more.hidden = limit >= res.length;
    }
    more.addEventListener('click', function () { limit += PAGE; draw(); });
    function saveQuery() {
      if (currentHistory()) history.replaceState(Object.assign({}, history.state, { searchQuery: inp.value, searchEpoch: epoch }), '');
    }
    /* Retire path-bar input listeners with the view. Older browsers replace property handlers. */
    function onInput() { limit = PAGE; saveQuery(); clearTimeout(t); t = setTimeout(draw, 100); }
    function onKeydown(e) { if (e.key === 'Enter') rememberCurrent(inp.value); if (e.key === 'Escape' && !e.repeat) { inp.value = ''; limit = PAGE; saveQuery(); clearTimeout(t); draw(); } }
    if (mine) {
      inp.addEventListener('input', onInput, sig);
      inp.addEventListener('keydown', onKeydown, sig);
    } else {
      inp.oninput = onInput;
      inp.onkeydown = onKeydown;
    }
    saveQuery(); draw();
    if (loadingFiles) addMedia(idx, function () { return seq === U._renderSeq; }).then(function () {
      loadingFiles = false;
      if (inp.value) draw();
    });
    /* no auto focus: the keyboard opens only when the path bar is tapped */
  }

  U.searchCore = { norm: norm, words: ranking.words, run: ranking.run, scopeOptions: scopeOptions, groupResults: groupResults, showLine: openItem, clearHistory: clearHistory,
    clearQueryHere: clearQueryHere, isHistoryReset: function (key) { return key === SEARCH_EPOCH; } };
  U.register({ id: 'search', title: 'Search', parent: 'home', render: render });
})();
;
/* js/tasks.js */
/* Tasks reads shared Task State rules. Reorder changes Tasks rank only; Move, tag and delete act at the source. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  /* Which filter drop list a tap leaves open: tapping the open one closes it. */
  function menuToggle(open, key) { return open === key ? null : key; }

  /* B27: an open overdue task's own date is distinguished on its row even when
     the date is ordinary (no one-time reminder), reusing the existing overdue
     style. Other dates keep the existing reminder-only accent; done tasks get
     none. No signal is added to any ancestor row. */
  function dateShade(it) {
    if (!it.due || it.done) return '';
    if (it.state === 'overdue') return 'overdue';
    return U.fields.outlineDateState(it.due.day, it.due.rem, it.due.rep, it.done);
  }

  /* Filter choices survive leaving and returning, and across sessions on this
     device. Completed hidden by default. */
  var FILTER_KEY = 'ultima.tasks.filter.v2', LEGACY_FILTER_KEY = 'ultima.tasks.filter';
  function readFilter(key) {
    try {
      var saved = JSON.parse(localStorage.getItem(key) || 'null');
      return saved && saved.status && saved.due && typeof saved.source === 'string' && saved.source ? saved : null;
    } catch (e) { return null; }
  }
  function loadFilter() {
    return readFilter(FILTER_KEY) || readFilter(LEGACY_FILTER_KEY) || { status: 'open', due: 'all', source: 'all' };
  }
  var filter = loadFilter();
  function saveFilter() {
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(filter)); } catch (e) { /* storage blocked */ }
  }
  function clearAccountSource() {
    [FILTER_KEY, LEGACY_FILTER_KEY].forEach(function (key) {
      var saved = readFilter(key);
      if (!saved || saved.source === 'all' || saved.source === 'home:tasks') return;
      saved.source = 'all';
      localStorage.setItem(key, JSON.stringify(saved));
    });
    reloadFilter();
  }
  function reloadFilter() { filter = loadFilter(); }

  function taskDate(it) {
    return U.fields.dateText(it.due.eff) + (it.due.time ? ', ' + U.fields.timeText(it.due.time) : '');
  }

  var renderAbort = null, connectorObserver = null, headObserver = null;
  function leave() {
    if (renderAbort) renderAbort.abort();
    if (headObserver) headObserver.disconnect();
    if (connectorObserver) connectorObserver.disconnect();
    renderAbort = headObserver = connectorObserver = null;
  }
  async function render(box) {
    var seq = U._renderSeq, model = U.tasksModel || await U.loadTasksModel();
    if (seq !== U._renderSeq) return;
    leave();
    var wrap = el('div', null, 'srch tkwrap');
    var head = el('div', null, 'tkhead');
    var counts = el('div', null, 'tkcounts');
    var presetSlot = el('div', null, 'tkcounts-inline');
    var miniSlot = el('div', null, 'tkcounts-mini tkcounts-narrow');
    var bar = el('div', null, 'tkbar');
    var menuSlot = el('div', null, 'tkmenuslot');
    var note = el('p', '', 'srchnote');
    var list = el('div', null, 'srchres tklist');
    var row = el('div', null, 'tkrow');
    row.appendChild(bar);
    counts.appendChild(presetSlot); counts.appendChild(miniSlot);
    var hbarEl = document.getElementById('hbar'), hr = document.getElementById('hright');
    var inlineFilters = matchMedia('(min-width: 600px) and (min-height: 500px), (min-width: 900px) and (pointer: fine)');
    if (hbarEl) {
      var previous = hbarEl.querySelector('.tkcounts');
      if (previous) previous.remove();
      var oldBar = hbarEl.querySelector('.tkbar');
      if (oldBar) oldBar.remove();
      hbarEl.insertBefore(counts, hr);
    }
    head.appendChild(row); head.appendChild(menuSlot);
    wrap.appendChild(head); wrap.appendChild(note); wrap.appendChild(list);
    box.appendChild(wrap);
    /* Keep space under the fixed filter strip while scrolling. */
    function syncHeadSpace() {
      if (openMenu || !head.isConnected) return;
      wrap.style.paddingTop = head.offsetHeight + 'px';
    }
    function placeBar() {
      // Desktop and tablet share the slot before the bell. A short phone in landscape keeps its own row.
      var wide = !!(inlineFilters.matches && hbarEl && hr);
      if (wide && bar.parentNode !== hbarEl) hbarEl.insertBefore(bar, hr);
      if (!wide && bar.parentNode !== row) row.appendChild(bar);
    }
    var data = await model.build(), items = data.items, defs = data.defs, tree = data.tree;
    if (seq !== U._renderSeq) return;
    if (window.ResizeObserver) { headObserver = new ResizeObserver(syncHeadSpace); headObserver.observe(row); }
    var openMenu = null;    /* which filter drop list is open: 'status' | 'due' | 'source' */
    var releaseMenuLayer = null;   /* B22: Escape stack entry while a filter list is open */
    var folded = new Set();
    var byId, visibleGroups, ctx;
    var shownCount = 100;   /* rows drawn at once; Show more adds another page (search caps at 100 too) */

    async function reload() {
      data = await model.build(); items = data.items; defs = data.defs; tree = data.tree;
      draw();
    }
    function sources() {
      var seen = new Set(), out = [];
      function add(key, label) { if (!seen.has(key)) { seen.add(key); out.push({ key: key, label: label }); } }
      data.tabs.forEach(function (t) { add('home:' + t.id, t.name); });
      add('home:tasks', 'Tasks');
      data.defs.forEach(function (t) { if (!t.deleted) add('tag:' + t.id, '# ' + t.name); });
      return out;
    }
    function shown(it) { return model.matchesFilter(it, filter); }
    function groups() {
      return [
        { key: 'status', label: 'Show', icon: 'checkbox', opts: [
          { key: 'open', label: 'Open' }, { key: 'all', label: 'All' }, { key: 'done', label: 'Completed' } ] },
        { key: 'due', label: 'Due', icon: 'date', opts: [
          { key: 'all', label: 'Any date' }, { key: 'overdue', label: 'Overdue' },
          { key: 'today', label: 'Today' }, { key: 'later', label: 'Upcoming' }, { key: 'nodate', label: 'No date' } ] },
        { key: 'source', label: 'From', icon: 'filter', opts: [{ key: 'all', label: 'Everywhere' }].concat(sources()) }
      ];
    }
    /* Three icon buttons; each opens its drop list under the bar. The button carries the
       current choice as a small label, and lights up when the choice is not the default. */
    /* Saved views: one tap sets the three filters. Inbox = captures with no
       date yet, the review queue; counts ride on the label. */
    var PRESETS = [
      { key: 'today', label: 'Today', f: { status: 'open', due: 'today', source: 'all' } },
      { key: 'overdue', label: 'Overdue', f: { status: 'open', due: 'overdue', source: 'all' } },
      { key: 'inbox', label: 'Inbox', f: { status: 'open', due: 'nodate', source: 'home:tasks' } },
      { key: 'all', label: 'All open', f: { status: 'open', due: 'all', source: 'all' } }
    ];
    function presetOn(pr) { return filter.status === pr.f.status && filter.due === pr.f.due && filter.source === pr.f.source; }
    function applyPreset(pr) {
      filter = { status: pr.f.status, due: pr.f.due, source: pr.f.source };
      openMenu = null; shownCount = 100; saveFilter(); draw();
    }
    function drawPresets() {
      var tally = PRESETS.map(function (pr) {
        return items.filter(function (it) {
          if (pr.f.status === 'open' && it.done) return false;
          if (pr.f.due !== 'all' && it.state !== pr.f.due) return false;
          if (pr.f.source !== 'all' && it.tabId !== pr.f.source.slice(5)) return false;
          return true;
        }).length;
      });
      presetSlot.textContent = '';
      PRESETS.forEach(function (pr, i) {
        var b = el('button', pr.label + ' ' + tally[i], 'tkpreset' + (presetOn(pr) ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', presetOn(pr) ? 'true' : 'false');
        b.addEventListener('click', function () { applyPreset(pr); });
        presetSlot.appendChild(b);
      });
      presetSlot.appendChild(el('span', items.length + ' total', 'tktotal'));
      /* Narrow header: the same four presets and the total as small stacked text,
         word above its number, tappable in place - no icon button. */
      miniSlot.textContent = '';
      PRESETS.forEach(function (pr, i) {
        var b = el('button', null, 'tkmini' + (presetOn(pr) ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', presetOn(pr) ? 'true' : 'false');
        b.setAttribute('aria-label', pr.label + ' ' + tally[i]);
        b.appendChild(el('span', pr.label, 'tkmini-lab'));
        b.appendChild(el('span', String(tally[i]), 'tkmini-num'));
        b.addEventListener('click', function () { applyPreset(pr); });
        miniSlot.appendChild(b);
      });
      var tot = el('span', null, 'tkmini tkmini-total');
      tot.appendChild(el('span', 'Total', 'tkmini-lab'));
      tot.appendChild(el('span', String(items.length), 'tkmini-num'));
      miniSlot.appendChild(tot);
    }

    function drawBar() {
      if (openMenu && !releaseMenuLayer) {
        releaseMenuLayer = U.layers.push(function () { openMenu = null; draw(); },
          { isOpen: function () { return !!openMenu && wrap.isConnected; } });
      } else if (!openMenu && releaseMenuLayer) { releaseMenuLayer(); releaseMenuLayer = null; }
      drawPresets();
      bar.textContent = '';
      var activeAnchor = null;
      groups().forEach(function (g) {
        var cur = g.opts.filter(function (o) { return o.key === filter[g.key]; })[0] || g.opts[0];
        var b = U.fields.filterChip({ active: filter[g.key] !== g.opts[0].key,
          label: g.label + ': ' + cur.label, text: cur.label, icon: g.icon, popup: 'listbox', expanded: openMenu === g.key });
        b.addEventListener('click', function (e) {
          /* draw() rebuilds this button, detaching the tap target; without stopping the tap
             here it reaches the document handler as an outside tap and closes the list */
          e.stopPropagation();
          openMenu = menuToggle(openMenu, g.key);
          draw();
        });
        var anchor = el('div', null, 'tool-anchor');
        anchor.appendChild(b); bar.appendChild(anchor);
        if (openMenu === g.key) activeAnchor = anchor;
      });
      menuSlot.textContent = '';
      var g = groups().filter(function (x) { return x.key === openMenu; })[0];
      if (!g) return;
      var menu = el('div', null, 'abpick tkmenu');
      menu.style.display = 'block';
      menu.setAttribute('role', 'listbox');
      menu.setAttribute('aria-label', g.label);
      g.opts.forEach(function (o) {
        var r = U.fields.filterPickRow({ label: o.label, hint: g.label, selected: filter[g.key] === o.key });
        r.addEventListener('click', function (e) { e.stopPropagation(); filter[g.key] = o.key; openMenu = null; shownCount = 100; saveFilter(); draw(); });
        menu.appendChild(r);
      });
      (bar.parentNode === hbarEl && activeAnchor ? activeAnchor : menuSlot).appendChild(menu);
    }
    ctx = {
      hub: true, host: list,
      kids: function (id) { return tree.children(id); },
      draw: reload,
      removeLine: function (id) { return U.tree.remove(id); },
      moveTo: async function (expected, dest, tab, stillHere) {
        var batch = expected.map(function (e) {
          var it = byId.get(e.id);
          if (!it) throw new Error('The selected tasks changed. Open Move again. No selected lines moved.');
          return Object.assign({}, e, { capture: it.captureOnly });
        });
        await U.data.moveSelectedNodes(batch, dest, stillHere, tab, true);
        if (stillHere()) await reload();
      },
      arrow: async function (name, ids) {
        if (name !== 'up' && name !== 'down') return;
        var currentFilter = Object.assign({}, filter), plan = model.rankPlan(visibleGroups, ids, name === 'up' ? -1 : 1);
        if (!plan.updates.length) return;
        function stillHere() { return seq === U._renderSeq && list.isConnected; }
        var error;
        try {
          await U.data.rankTasks(function (snapshot, tabs) {
            var groups = model.rankCurrentGroups(snapshot, tabs, currentFilter);
            var unchanged = Array.from(plan.expected).every(function (pair) {
              return groups.has(pair[0]) && model.rankGroupState(groups.get(pair[0])) === pair[1];
            });
            return unchanged ? plan.updates : null;
          }, stillHere);
        } catch (e) { error = e; }
        if (!stillHere()) return;
        await reload();
        if (error && stillHere()) {
          var warning = el('p', error.message, 'split-status');
          warning.setAttribute('role', 'alert'); list.prepend(warning);
        }
      },
      refreshButtons: function (toolbar, ids) {
        toolbar.querySelector('#sel_up').disabled = !model.rankPlan(visibleGroups, ids, -1).updates.length;
        toolbar.querySelector('#sel_down').disabled = !model.rankPlan(visibleGroups, ids, 1).updates.length;
      }
    };
    list.taskSelection = ctx;
    if (window.ResizeObserver) {
      connectorObserver = new ResizeObserver(function () { U.outline.connectRows(list); });
      connectorObserver.observe(list);
    }

    function renderRow(it, host, state) {
      if (state.count >= shownCount) return;
      state.count++;
      var item = el('div', null, 'oitem tkitem'); item.dataset.id = it.id;
      var row = el('div', null, 'oline');
      var kids = visibleGroups.get(it.id) || [], shut = folded.has(it.id);
      var arrow = el('button', null, 'arrowbtn' + (kids.length ? '' : ' none'));
      arrow.type = 'button'; arrow.disabled = !kids.length;
      arrow.setAttribute('aria-label', shut ? 'Show sub pages' : 'Hide sub pages');
      arrow.setAttribute('aria-expanded', shut ? 'false' : 'true');
      arrow.appendChild(U.fields.svg(shut ? 'chevr' : 'chevd'));
      arrow.addEventListener('click', function (e) {
        e.stopPropagation();
        if (shut) folded.delete(it.id); else folded.add(it.id);
        draw();
      });
      row.appendChild(arrow);
      var opens = U.outline.isRealPage(tree.nodes[it.id], it.tags.length);
      var bul = el(opens ? 'button' : 'span', null, 'bul' + (opens ? '' : ' noopen'));
      var col = it.tags[0] && it.tags[0].color || '#9aa0a6';
      bul.style.setProperty('--c', col); bul.style.setProperty('--cs', col + '2e');
      function open() { U.go('p/' + it.id); }
      if (opens) { bul.type = 'button'; bul.setAttribute('aria-label', 'Open page'); bul.addEventListener('click', open); }
      else bul.setAttribute('aria-hidden', 'true');
      row.tabIndex = -1; row.appendChild(bul);
      var main = el('div', null, 'tkmain');
      var heading = el('div', null, 'tkheading');
      var title = el(opens ? 'button' : 'span', U.pageLabel.text(it.title), 'tktitle' + (it.done ? ' tkdone' : ''));
      title.setAttribute('dir', 'auto');
      if (opens) { title.type = 'button'; title.addEventListener('click', open); }
      heading.appendChild(title);
      it.tags.forEach(function (t) { heading.appendChild(U.fields.tagChip(t)); });
      main.appendChild(heading);
      var meta = el('div', null, 'tvals tkmeta'); meta.dir = 'ltr';
      var textLine = el('span', null, 'tktextline');
      var path = el('span', null, 'tkpath');
      [it.tab].concat(it.path).filter(Boolean).forEach(function (segment, i) {
        if (i) path.appendChild(document.createTextNode(' › '));
        var text = el('bdi', segment); path.appendChild(text);
      });
      textLine.appendChild(path);
      if (it.due) {
        var shade = dateShade(it);
        var due = el('span', taskDate(it), 'tv tkdate' + (shade ? ' d-' + shade : ''));
        if (it.due.tag) due.title = it.due.tag.name;
        textLine.appendChild(due);
      }
      it.values.forEach(function (value) {
        var text = el('bdi', value.text, 'tkvalue');
        text.title = [value.tag, value.name].filter(Boolean).join(' / ');
        textLine.appendChild(text);
      });
      meta.appendChild(textLine);
      if (it.due) {
        meta.style.setProperty('--c', col);
        var icons = el('span', null, 'tvicons');
        [['clock', it.due.time], ['bell', it.due.rem], ['repeat', it.due.rep]].forEach(function (state) {
          icons.appendChild(U.fields.svg(state[0], 'tvi' + (state[1] ? ' on' : '')));
        });
        meta.appendChild(icons);
      }
      main.appendChild(meta); row.appendChild(main); row.appendChild(U.select.dot(it.id));
      item.appendChild(row); host.appendChild(item);
      if (kids.length && !shut) {
        var nest = el('div', null, 'ochildren tknest'); item.appendChild(nest);
        kids.forEach(function (child) { renderRow(child, nest, state); });
      }
    }
    function draw() {
      var available = sources();
      if (filter.source.indexOf('tab:') === 0) {
        var oldName = filter.source.slice(4);
        var matches = available.filter(function (s) { return s.key.indexOf('home:') === 0 && s.label === oldName; });
        filter.source = matches.length === 1 ? matches[0].key : 'all';
        saveFilter();
      } else if (filter.source !== 'all' && !available.some(function (s) { return s.key === filter.source; })) {
        filter.source = 'all'; saveFilter();
      }
      drawBar();
      var rows = items.filter(shown);
      byId = new Map(items.map(function (it) { return [it.id, it]; }));
      visibleGroups = model.groupsOf(rows);
      ctx.tree = tree; ctx.nodes = tree.nodes; ctx.defList = defs;
      note.hidden = rows.length > 0;
      note.textContent = rows.length ? '' : items.length ? 'Nothing matches these filters.'
        : 'No tasks yet. Lines with a checkbox, a task tag or a reminder date gather here.';
      list.textContent = '';
      var state = { count: 0 };
      /* Label runs in the existing order; never reshuffle manual ranks or separate a child from its parent. */
      var labels = { overdue: 'Overdue', today: 'Today', later: 'Upcoming', nodate: 'No date', done: 'Completed', scheduled: 'Scheduled' };
      var lastState = '';
      (visibleGroups.get(null) || []).forEach(function (it) {
        if (state.count >= shownCount) return;
        var currentState = model.sectionState(it, visibleGroups);
        if (currentState !== lastState) {
          lastState = currentState;
          var section = el('h2', labels[currentState], 'tk-section');
          section.dataset.state = currentState;
          list.appendChild(section);
        }
        renderRow(it, list, state);
      });
      if (state.count === shownCount && rows.length > shownCount) {
        var more = el('button', 'Show more', 'rbtn sm tkmore'); more.type = 'button';
        more.addEventListener('click', function () { shownCount += 100; draw(); }); list.appendChild(more);
      }
      syncHeadSpace();
      U.select.place();
    }
    /* Close the filters on an outside tap; Escape goes through the layer stack (B22). */
    renderAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var sig = renderAbort ? { signal: renderAbort.signal } : undefined;
    document.addEventListener('click', function (e) {
      if (!wrap.isConnected) return;
      var t = e.target;
      if (!openMenu) return;
      if (t && !t.isConnected) return;   /* a redraw detached it: the tap was inside, not outside */
      if (t && t.closest && t.closest('.tkbar, .tkmenu, .selbar, .seldot')) return;
      openMenu = null; draw();
    }, sig);
    window.addEventListener('resize', syncHeadSpace, sig);
    inlineFilters.addEventListener('change', function () {
      if (!wrap.isConnected) return;
      placeBar(); draw();
    }, sig);
    placeBar(); draw();
  }

  U.tasksHub = { leave: leave, menuToggle: menuToggle, dateShade: dateShade,
    clearAccountSource: clearAccountSource, reloadFilter: reloadFilter };
  U.register({ id: 'tasks', title: 'Tasks', parent: 'home', render: render });
})();
;
/* js/home-tabs-view.js */
/* Stored tabs, independent dock shortcut order, and saved tab pages. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var TPATH = '/home-tabs.json';
  var ND = '';   /* the stored tab value of "Not defined": no field, like the lines before tabs */

  var cache = null, newestRead = 0, publishedRead = 0;   /* parsed settings, re-read after every save */

  function norm(t, i) {
    return {
      id: t && t.id != null && String(t.id) !== '' ? String(t.id) : 'nd' + i,
      name: t && t.name != null ? String(t.name) : 'Tab',
      order: isFinite(+((t || {}).order)) ? +t.order : i
    };
  }
  function decode(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { /* use the default */ }
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = { v: U.format.FMT };
    var raw = Array.isArray(data.tabs) ? data.tabs : [];
    data.tabs = raw.map(function (t, i) { return Object.assign({}, t, norm(t, i)); });
    if (!data.tabs.length) data.tabs = [{ id: 'nd', name: 'Not defined', order: 0 }];
    data.tabs.sort(function (a, b) { return a.order - b.order; });
    return data;
  }
  function checkComposerTab(record, value, reviewedName) {
    var data = null, text = record && !record.deleted ? record.content : null;
    if (text !== null) {
      try { data = JSON.parse(text); } catch (e) { /* unavailable below */ }
    }
    var id = value || 'nd';
    var unreadable = text !== null && (!data || typeof data !== 'object' || Array.isArray(data));
    var ambiguous = unreadable || (record && record.conflict && Object.keys(record.conflict).length);
    var matches = ambiguous ? [] : decode(text).tabs.filter(function (t) { return t.id === id; });
    if (matches.length === 1 && (reviewedName === undefined || matches[0].name === reviewedName)) return;
    var error = new Error(ambiguous ? 'The current Home tabs could not be checked.' : matches.length ?
      'The selected Home tab changed again.' : 'This Home tab was deleted in another tab.');
    error.kind = 'home-composer-stale'; throw error;
  }
  async function load() { return (await readTabs()).tabs; }
  /* Serialize the tab list, v stamped and unknown keys (top level and per tab) kept. */
  function encodeTabs(data) { return U.format.encode(data); }
  function editTabs(doEdit, keepTabRanks) {
    return U.data.change(TPATH, function (text) {
      /* A corrupt home-tabs file reads as the default tab but is never overwritten
         by an edit; a newer-format one is refused by the data API. */
      if (text != null) {
        var raw = null;
        try { raw = JSON.parse(text); } catch (e) { /* refused below */ }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new Error('"home-tabs.json" is unreadable, so it was not overwritten. Nothing was changed.');
        }
      }
      var data = decode(text);
      if (doEdit(data.tabs, data) === false) return;
      if (!keepTabRanks) data.tabs.forEach(function (t, i) { t.order = i; });
      return encodeTabs(data);
    });
  }
  /* Reading the destination never creates a tab. Persist a fallback only on an
     explicit create action, and keep its resulting ID when the tab is renamed. */
  function defaultCandidate(data) {
    function byId(id) {
      var matches = data.tabs.filter(function (t) { return t.id === id; });
      return matches.length === 1 && matches[0].name.trim() ? matches[0] : null;
    }
    function named(name) {
      var choices = data.tabs.filter(function (t) { return t.name.trim().toLowerCase() === name; });
      return choices.length === 1 ? byId(choices[0].id) : null;
    }
    return byId(data.composerDefaultTab) || (!data.composerDefaultTab && named('dump')) || named('default') || null;
  }
  async function composerDefault(check, reviewed) {
    function requireSame(candidate) {
      if (!reviewed || (!candidate && !reviewed.id) ||
          (candidate && candidate.id === reviewed.id && candidate.name === reviewed.name)) return;
      var error = new Error('The default tab changed.');
      error.kind = 'home-composer-stale'; throw error;
    }
    var data = await readTabs(), current;
    check();
    current = defaultCandidate(data);
    requireSame(current);
    if (current && current.id === data.composerDefaultTab) return current;
    return editTabs(function (tabs, latest) {
      check();
      current = defaultCandidate(latest);
      requireSame(current);
      if (current && current.id === latest.composerDefaultTab) return false;
      if (!current) {
        current = { id: U.tree.rid(), name: 'Default', order: tabs.length ? tabs[tabs.length - 1].order + 1 : 0 };
        tabs.push(current);
      }
      latest.composerDefaultTab = current.id;
    }, true).then(async function () { await load(); check(); return current; });
  }

  function targetId(t) { return t.id === 'nd' ? ND : t.id; }

  /* The filing destination (not the Tabs navigator) keeps its neutral marker.
     Old saved icon/tint fields round-trip untouched for older clients. */
  function composerTabDot() {
    var dot = el('span', null, 'abp-dot');
    dot.setAttribute('aria-hidden', 'true');
    return dot;
  }

  /* Use only routes this surface knows. Preserve saved order for those routes,
     then add new/missing defaults in order. Branch and dock still have different
     routes and stored preferences; Home itself is fixed in the dock. */
  function orderRoutes(entries, savedOrder) {
    var byRoute = new Map(entries.map(function (d) { return [d.route, d]; }));
    var ordered = [];
    if (Array.isArray(savedOrder)) savedOrder.forEach(function (route) {
      if (!byRoute.has(route)) return;
      ordered.push(byRoute.get(route));
      byRoute.delete(route);
    });
    return ordered.concat(Array.from(byRoute.values()));
  }
  function shortcutEntries(data) {
    return orderRoutes(data.tabs.map(function (t) { return { route: 'h/' + t.id, tab: true }; }).concat([
      { route: 'tasks', tab: true }, { route: 'search' }, { route: 'graph' }, { route: 'tags' }
    ]), data.shortcutOrder);
  }
  var dockDefaults = [{route:'search',name:'Search'}, {route:'tasks',name:'Tasks'},
    {route:'graph',name:'Graph'}, {route:'tags',name:'Tags'}];
  function dockEntries(data) {
    return orderRoutes(dockDefaults, Array.isArray(data.dockOrder) ? data.dockOrder : data.shortcutOrder);
  }
  async function readTabs() {
    var seq = ++newestRead;
    var binding = U.outline && U.session.signedIn() ? U.outline.recoveryContext() : null;
    var data = decode(await U.data.read(TPATH));
    if (binding) U.outline.checkRecoveryAccount(binding);
    if (seq > publishedRead) {
      publishedRead = seq;
      cache = data;
      if (U.outline && U.outline.addbar) U.outline.addbar.previewDefault(defaultCandidate(data));
      if (U.home.onTabsLoaded) U.home.onTabsLoaded(shortcutEntries(data), data.tabs, dockEntries(data));
    }
    return data;
  }
  function moveShortcut(route, neighbor, step, check) {
    return editTabs(function (_tabs, data) {
      check();
      var entries = dockEntries(data).map(function (d) { return d.route; });
      var at = entries.indexOf(route), to = entries.indexOf(neighbor);
      if (at >= 0 && to >= 0 && to - at === -step) return false;
      if (at < 0 || to < 0 || to - at !== step) {
        var error = new Error('The shortcuts changed in another tab. No shortcut moved. Review the current order and try again.');
        error.kind = 'home-shortcut-stale'; throw error;
      }
      entries.splice(to, 0, entries.splice(at, 1)[0]);
      data.dockOrder = entries;
    }, true);
  }

  function render(box) {
    box.appendChild(el('section', null, 'home-overview'));
  }

  /* ---------- a tab as a full page (#/h/<id>): the usual list, add bar at the bottom ---------- */
  async function renderTab(box, args) {
    var tabs = await load();
    if (args.seq !== U._renderSeq) return;
    var t = tabs.find(function (entry) { return entry.id === args.id; });
    if (!t) { box.appendChild(el('p', 'This tab is no longer available.', 'gate')); return; }
    var wrap = el('div', null, 'home');
    box.appendChild(wrap);
    await U.outline.mount(wrap, null, { tab: targetId(t), tabName: t.name, homeTabs: tabs }, args.seq);
  }

  /* ---------- Settings > View: the "Home tabs" section ---------- */
  function settingsBuild(box, done, previous) {
    var sec = el('div', null, 'stsec home-tab-settings'), binding = U.outline.recoveryContext();
    sec.appendChild(el('div', 'Home tabs', 'stsechead'));

    async function saved(fn) {
      try { await fn(); await load(); done(); }
      catch (e) {
        await U.modal.ask('Could not save Home tabs', e && (e.kind === 'format' || e.kind === 'move-stale' || e.kind === 'home-delete') ? e.message : 'Try the change again.', [{ label: 'OK', value: true }], true);
        done();
      }
    }

    cache.tabs.forEach(function (t, index) {
      var row = el('div', null, 'sttabrow');

      var inp = U.fields.nameInput({ cls: 'sttabin', label: 'Tab name', value: t.name, dir: 'auto' });
      inp.addEventListener('change', function () {
        var name = inp.value.trim() || t.name;
        if (name === t.name) return;
        inp.disabled = true;
        saved(function () {
          return U.outline.saveReviewedName(binding, t.name, name, async function () {
            var latest = (await load()).find(function (item) { return item.id === t.id; });
            return latest && latest.name;
          }, function (check) {
            return editTabs(function (tabs) {
              var latest = tabs.find(function (item) { return item.id === t.id; });
              check(latest && latest.name);
              latest.name = name;
            });
          });
        });
      });
      row.appendChild(inp);
      [-1, 1].forEach(function (step) {
        var other = cache.tabs[index + step], move = el('button', null, 'stmv');
        move.type = 'button';
        move.title = 'Move tab ' + t.name + (step < 0 ? ' up' : ' down');
        move.setAttribute('aria-label', move.title);
        move.appendChild(U.fields.svg(step < 0 ? 'chevu' : 'chevd'));
        move.disabled = !other;
        move.onclick = function () {
          saved(function () { return editTabs(function (tabs) {
            U.outline.checkRecoveryAccount(binding);
            var at = tabs.findIndex(function (entry) { return entry.id === t.id; });
            var to = tabs.findIndex(function (entry) { return entry.id === other.id; });
            if (at >= 0 && to >= 0 && to - at === -step) return false;
            if (at < 0 || to < 0 || to - at !== step) {
              var error = new Error('The tabs changed in another window. No tab moved. Review the order and try again.');
              error.kind = 'move-stale'; throw error;
            }
            tabs.splice(to, 0, tabs.splice(at, 1)[0]);
          }); });
        };
        row.appendChild(move);
      });

      var del = el('button', null, 'stmv');
      del.type = 'button';
      del.title = 'Delete tab';
      del.setAttribute('aria-label', 'Delete ' + t.name);
      del.appendChild(U.fields.svg('trash'));
      del.disabled = cache.tabs.length <= 1;   /* the last tab cannot be deleted */
      del.addEventListener('click', async function () {
        var view = U._renderSeq, home0 = cache.tabs.find(function (x) { return x.id !== t.id; });
        if (!home0) return;
        var details = document.createDocumentFragment();
        details.append(document.createTextNode('Delete '), el('bdi', t.name), document.createTextNode('? Its lines move to '), el('bdi', home0.name), document.createTextNode('.'));
        var v = await U.modal.ask('Delete tab', details,
          [{ label: 'Cancel', value: 'no' }, { label: 'Delete', value: 'yes', primary: true }], 'no');
        if (v !== 'yes') { done(); return; }
        saved(async function () {
          await U.data.deleteHomeTab(t, home0, function () {
            if (view !== U._renderSeq) return false;
            U.outline.checkRecoveryAccount(binding);
            return true;
          });
        });
      });
      row.appendChild(del);

      sec.appendChild(row);
    });

    var add = el('button', '+ Add a tab', 'stadd');
    add.type = 'button';
    add.addEventListener('click', function () {
      var id = 'tab' + U.tree.rid();
      saved(function () { return editTabs(function (tabs) {
        tabs.push({ id: id, name: 'New tab', order: tabs.length });
      }); });
    });
    sec.appendChild(add);
    sec.appendChild(el('div', 'The last tab cannot be deleted.', 'note'));
    if (previous) previous.replaceWith(sec);
    else box.appendChild(sec);
  }

  function shortcutSettings(box, done, previous, warning) {
    var sec = el('div', null, 'stsec shortcut-order'), binding = U.outline.recoveryContext();
    sec.appendChild(el('div', 'Home shortcut order', 'stsechead'));
    var note = el('p', warning || 'Reorders the four shortcuts around Home. Home stays centered. Use Home tabs above to order the Tabs list.', 'note');
    note.setAttribute('role', warning ? 'alert' : 'status');
    sec.appendChild(note);
    var entries = dockEntries(cache);
    var busy = false;
    entries.forEach(function (d, i) {
      var row = el('div', null, 'sttabrow');
      row.dataset.route = d.route;
      row.appendChild(el('bdi', d.name, 'shortcut-label'));
      [-1, 1].forEach(function (step) {
        var b = el('button', null, 'stmv');
        b.type = 'button';
        var label = 'Move ' + d.name + (step < 0 ? ' up' : ' down');
        b.title = label;
        b.setAttribute('aria-label', label);
        b.appendChild(U.fields.svg(step < 0 ? 'chevu' : 'chevd'));
        var neighbor = entries[i + step];
        b.disabled = !neighbor;
        b.addEventListener('click', async function () {
          if (busy) return;
          busy = true;
          var warning;
          try { await moveShortcut(d.route, neighbor.route, step, function () { U.outline.checkRecoveryAccount(binding); }); }
          catch (e) {
            if (e && e.kind === 'home-shortcut-stale') warning = e.message;
            else {
              note.textContent = e && e.kind === 'format' ? e.message : 'Could not save shortcut order. Try the change again.';
              busy = false; return;
            }
          }
          try { await load(); }
          catch (e) { note.textContent = 'Could not read the current shortcut order. Reopen Settings to check it.'; busy = false; return; }
          if (!sec.isConnected) return;
          settingsBuild(box, done, box.querySelector('.home-tab-settings'));
          shortcutSettings(box, done, sec, warning);
          var current = Array.from(box.querySelectorAll('.shortcut-order .sttabrow')).find(function (r) { return r.dataset.route === d.route; });
          if (!current) return;
          var arrows = current.querySelectorAll('button');
          var focused = arrows[step < 0 ? 0 : 1];
          (focused.disabled ? arrows[step < 0 ? 1 : 0] : focused).focus({ preventScroll: true });
        });
        row.appendChild(b);
      });
      sec.appendChild(row);
    });
    if (previous) previous.replaceWith(sec);
    else box.appendChild(sec);
  }

  U.home = { composerDefault: composerDefault, checkComposerTab: checkComposerTab, shortcutEntries: shortcutEntries, dockEntries: dockEntries, shortcutSettings: shortcutSettings, composerTabDot: composerTabDot, render: render, renderTab: renderTab, settingsBuild: settingsBuild, load: load, decode: decode, encodeTabs: encodeTabs, editTabs: editTabs, TPATH: TPATH };
})();
;
/* js/datepick.js */
/* Ultima date picker: the panel a Date field opens. A month calendar, then three toggles: Time, Reminder, Repeat.
   U.datepick.open(anchor, st, onChange, onClose)
     st = { d: 'YYYY-MM-DD' or '', t: 'HH:MM' or '' (empty = no time), rem: boolean, rep: '' | 'day' | 'week' | 'month' | 'year' }
   onChange(st) runs after every change (the caller saves it). onClose() runs when the panel closes. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var cur = null;
  var releaseLayer = null;   /* B22: Escape stack entry while the panel is open */

  function pad(n) { return ('0' + n).slice(-2); }
  function iso(y, m, d) { var x = new Date(y, m, d); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); }

  function close() {
    if (!cur) return;
    var c = cur; cur = null;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    document.removeEventListener('mousedown', c.away, true);
    window.removeEventListener('hashchange', c.nav);
    window.removeEventListener('popstate', c.nav);
    window.removeEventListener('resize', c.place);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', c.place);
      window.visualViewport.removeEventListener('scroll', c.place);
    }
    var hadFocus = c.box.contains(document.activeElement);
    c.box.remove();
    if (c.back) c.back.remove();
    if (c.onClose) c.onClose();
    /* Never leave focus inside the removed panel: hand it back to the anchor when that
       anchor is still on the page (after navigation it usually is not, and focus then
       simply rests on the body of the new page). */
    if (hadFocus && c.anchor && c.anchor.isConnected && typeof c.anchor.focus === 'function') {
      try { c.anchor.focus({ preventScroll: true }); } catch (e) { c.anchor.focus(); }
    }
  }

  function open(anchor, st, onChange, onClose) {
    close();
    var box = el('div', null, 'dpanel');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Date');
    var mob = window.innerWidth < 600;
    if (mob) box.classList.add('dmob');
    var T0 = U.fields.today(), base = /^\d{4}-\d{2}-\d{2}$/.test(st.d) ? st.d : T0;
    var vy = +base.slice(0, 4), vm = +base.slice(5, 7) - 1;

    /* A change from a panel that is already closed (or replaced by a newer one) must
       never save: a late clock callback or a second synthetic click ends here. */
    function changed() {
      if (!cur || cur.box !== box) return;
      onChange({ d: st.d, t: st.t, rem: st.rem, rep: st.rep });
    }
    function toggle(name, icon, on, fn) {
      var b = el('button', null, 'dtg' + (on ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.appendChild(U.fields.svg(icon));
      b.appendChild(el('span', name));
      b.addEventListener('click', fn);
      return b;
    }
    function row(icon, content) {
      var r = el('div', null, 'drow');
      r.appendChild(U.fields.svg(icon));
      r.appendChild(content);
      return r;
    }

    function draw() {
      box.textContent = '';
      var hd = el('div', null, 'dmh');
      var pv = el('button', '\u2039', 'dnav'); pv.type = 'button'; pv.setAttribute('aria-label', 'Previous month');
      var nx = el('button', '\u203a', 'dnav'); nx.type = 'button'; nx.setAttribute('aria-label', 'Next month');
      pv.addEventListener('click', function () { vm--; if (vm < 0) { vm = 11; vy--; } draw(); });
      nx.addEventListener('click', function () { vm++; if (vm > 11) { vm = 0; vy++; } draw(); });
      hd.appendChild(pv); hd.appendChild(el('span', U.fields.ltr(U.fields.MONTHS[vm] + ' ' + String(vy).slice(2)))); hd.appendChild(nx);
      box.appendChild(hd);
      var wk = el('div', null, 'dwk');
      ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(function (x) { wk.appendChild(el('div', x)); });
      box.appendChild(wk);
      var gr = el('div', null, 'dgr');
      var lead = (new Date(vy, vm, 1).getDay() + 6) % 7, days = new Date(vy, vm + 1, 0).getDate();
      var cells = Math.ceil((lead + days) / 7) * 7;
      for (var c = 0; c < cells; c++) {
        (function (c) {
          var key = iso(vy, vm, 1 - lead + c), dn = +key.slice(8, 10), inM = key.slice(0, 7) === vy + '-' + pad(vm + 1);
          var b = el('button', String(dn), 'dday' + (inM ? '' : ' dout') + (key === T0 ? ' dtoday' : '') + (key === st.d ? ' dsel' : ''));
          b.type = 'button';
          b.setAttribute('aria-label', key);
          b.addEventListener('click', function () { st.d = key; vy = +key.slice(0, 4); vm = +key.slice(5, 7) - 1; changed(); draw(); });
          gr.appendChild(b);
        })(c);
      }
      box.appendChild(gr);

      var strip = el('div', null, 'dstrip');
      strip.appendChild(toggle('Time', 'clock', !!st.t, function () { st.t = st.t ? '' : '09:00'; changed(); draw(); }));
      strip.appendChild(toggle('Reminder', 'bell', st.rem, function () {
        st.rem = !st.rem;
        if (st.rem && 'Notification' in window && Notification.permission === 'default') {
          try { Notification.requestPermission().then(function () { if (cur) draw(); }); } catch (e) { /* older browsers */ }
        }
        changed(); draw();
      }));
      strip.appendChild(toggle('Repeat', 'repeat', !!st.rep, function () { st.rep = st.rep ? '' : '1:week'; changed(); draw(); }));
      box.appendChild(strip);

      if (st.t) {
        var ti;
        if (mob) {                                           /* phones keep their own time input */
          ti = el('input', null, 'dbx'); ti.type = 'time'; ti.value = st.t;
          ti.addEventListener('change', function () {
            /* Reject anything that is not a real HH:MM (e.g. 25:99): keep the old time. */
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(ti.value)) { ti.value = st.t; return; }
            st.t = ti.value; changed();
          });
        } else {                                             /* desktop: the big clock */
          ti = el('button', U.fields.timeText(st.t), 'dbx dtime'); ti.type = 'button';
          ti.addEventListener('click', function () {
            U.clock.open(box, st.t, function (v) {
              if (!cur || cur.box !== box) return;          /* panel closed meanwhile: no save, no redraw */
              box.classList.remove('tclk');
              if (v) { st.t = v; changed(); }
              draw();
            });
            place();                                         /* the clock is taller: fit it in the viewport too */
          });
        }
        ti.setAttribute('aria-label', 'Time');
        box.appendChild(row('clock', ti));
      }
      if (st.rem) {
        var perm = 'Notification' in window ? Notification.permission : 'denied';
        box.appendChild(el('div', !st.t ? 'Set a time to get a notification.'
          : perm === 'granted' ? 'Notifies while the web app is running.'
          : perm === 'denied' ? 'Notifications are blocked in this browser. The alerts list still works.'
          : 'Allow notifications in the browser prompt to get a notification.', 'dnote'));
      }
      if (st.rep) {
        /* Repeat is one thing: Every [N] [unit]. Older saved values like 'week' read as every 1 week. */
        var m0 = /^(\d+):(day|week|month|year)$/.exec(st.rep) || [0, '1', st.rep];
        var cr = el('div', null, 'dcus');
        var ni = el('input', null, 'dnum'); ni.type = 'number'; ni.min = '1'; ni.max = '999'; ni.value = m0[1]; ni.setAttribute('aria-label', 'Number');
        var us = el('select', null, 'dunit'); us.setAttribute('aria-label', 'Unit');
        [['day', 'days'], ['week', 'weeks'], ['month', 'months'], ['year', 'years']].forEach(function (u) { var o = el('option', u[1]); o.value = u[0]; us.appendChild(o); });
        us.value = m0[2];
        var setRep = function () { st.rep = Math.max(1, Math.min(999, parseInt(ni.value, 10) || 1)) + ':' + us.value; changed(); };
        ni.addEventListener('change', setRep);
        us.addEventListener('change', setRep);
        var lab = el('span', 'Every');
        cr.appendChild(lab); cr.appendChild(ni); cr.appendChild(us);
        box.appendChild(row('repeat', cr));
      }
      var foot = el('div', null, 'dfoot');
      var clr = el('button', 'Clear date', 'dclear'); clr.type = 'button';
      clr.addEventListener('click', function () {
        if (!cur || cur.box !== box) return;                 /* double-confirm saves/closes once */
        st.d = ''; st.t = ''; st.rem = false; st.rep = ''; changed(); close();
      });
      var done = el('button', 'Done', 'ddone'); done.type = 'button';
      done.addEventListener('click', function () { if (cur && cur.box === box) close(); });
      foot.appendChild(clr); foot.appendChild(done);
      box.appendChild(foot);
      place();
    }

    /* Fit the whole panel inside the part of the screen that is actually visible
       (visualViewport: browser zoom, enlarged text and an on-screen keyboard all
       shrink it), in layout pixels, so the app zoom on <html> is divided back out.
       Below the anchor when it fits, above it when that fits, otherwise clamped to
       the visible area; taller than the screen means the panel scrolls with its
       Done footer stuck to the bottom (see .dfoot), so Done is always reachable. */
    function place() {
      var Z = parseFloat(document.documentElement.style.zoom) || 1;
      var vv = window.visualViewport;
      var vl = (vv ? vv.offsetLeft : 0) / Z, vt = (vv ? vv.offsetTop : 0) / Z;
      var vw = (vv ? vv.width : window.innerWidth) / Z, vh = (vv ? vv.height : window.innerHeight) / Z;
      var m = 10, w = Math.min(mob ? 340 : 360, Math.max(160, vw - 2 * m));
      box.style.transform = 'none';
      box.style.width = w + 'px';
      box.style.maxHeight = 'none';
      box.style.left = vl + m + 'px';
      box.style.top = vt + m + 'px';
      var h = Math.min(box.getBoundingClientRect().height / Z, Math.max(120, vh - 2 * m));
      box.style.maxHeight = h + 'px';
      var left, top;
      if (mob) {
        left = vl + Math.max(m, (vw - w) / 2);
        top = vt + Math.max(m, (vh - h) / 2);
      } else {
        var r = anchor.getBoundingClientRect();
        left = Math.max(vl + m, Math.min(r.left / Z, vl + vw - w - m));
        var below = r.bottom / Z + 6, above = r.top / Z - 6 - h;
        if (below + h <= vt + vh - m) top = below;
        else if (above >= vt + m) top = above;
        else top = Math.max(vt + m, Math.min(below, vt + vh - m - h));
      }
      box.style.left = left + 'px';
      box.style.top = top + 'px';
    }

    var back = null;
    if (mob) { back = el('div', null, 'dback'); document.body.appendChild(back); }
    document.body.appendChild(box);
    cur = {
      back: back, box: box, anchor: anchor, onClose: onClose, place: place,
      away: function (e) { if (!box.contains(e.target) && (mob || !anchor.contains(e.target))) close(); },
      nav: function () { close(); }                          /* page change or Back: never float over the next screen */
    };
    document.addEventListener('mousedown', cur.away, true);
    releaseLayer = U.layers.push(close, { isOpen: function () { return !!cur; } });
    window.addEventListener('hashchange', cur.nav);
    window.addEventListener('popstate', cur.nav);
    window.addEventListener('resize', place);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', place);
      window.visualViewport.addEventListener('scroll', place);
    }
    draw();
  }

  U.datepick = { open: open, close: close, isOpen: function () { return !!cur; } };
})();
;
/* js/clock.js */
/* Ultima clock: the desktop time picker. It draws into a panel: a big clock face, hour first, then minutes on the same face.
   U.clock.open(box, 'HH:MM', done) runs done('HH:MM') on OK and done(null) on Cancel. Phones keep their own time input.
   The face is built once per mode (background, ticks, numbers); while dragging, only the hand, the knob and the
   selection move, and the moves are drawn once per frame, so a drag never rebuilds the SVG. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el, NS = 'http://www.w3.org/2000/svg';

  function svg(name, attrs, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function pad(n) { return ('0' + n).slice(-2); }

  function open(box, t0, done) {
    /* Only a real HH:MM seeds the clock; 25:99 and friends fall back to 09:00
       instead of producing an invalid time on OK. */
    var m0 = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t0 || '') || [0, '09', '00'];
    var h24 = +m0[1], s = { h: h24 % 12 || 12, m: +m0[2], pm: h24 >= 12, mode: 'h' };
    var finished = false;
    function finish(v) { if (finished) return; finished = true; done(v); }   /* double OK/Cancel finishes once */
    box.textContent = '';
    box.classList.add('tclk');

    var head = el('div', null, 'tc-head'), read = el('div', null, 'tc-read');
    /* Hour and minutes are text inputs: type a value (hour 1-12, minutes 0-59)
       or use ArrowUp/ArrowDown. Invalid entries are marked and rejected, never saved. */
    var hb = el('input', null, 'tc-h'), mb = el('input', null, 'tc-m');
    hb.type = mb.type = 'text';
    hb.inputMode = mb.inputMode = 'numeric';
    hb.autocomplete = mb.autocomplete = 'off';
    hb.setAttribute('aria-label', 'Hour');
    mb.setAttribute('aria-label', 'Minutes');
    function commit(inp, kind) {
      var txt = inp.value.trim(), n = /^\d{1,2}$/.test(txt) ? +txt : NaN;
      var ok = kind === 'h' ? (n >= 1 && n <= 12) : (n >= 0 && n <= 59);
      inp.dataset.dirty = '';
      if (!ok) { inp.setAttribute('aria-invalid', 'true'); return false; }
      inp.removeAttribute('aria-invalid');
      if (kind === 'h') s.h = n; else s.m = n;
      paintDyn();
      return true;
    }
    function wire(inp, kind) {
      inp.addEventListener('focus', function () {
        if (s.mode !== kind) { s.mode = kind; paint(); }
        inp.select();
      });
      inp.addEventListener('input', function () { inp.dataset.dirty = '1'; inp.removeAttribute('aria-invalid'); });
      inp.addEventListener('change', function () { commit(inp, kind); });
      inp.addEventListener('blur', function () {
        /* A typed value is checked on the way out; an invalid one stays visible and
           marked (and blocks OK) until it is fixed, so it can never slip into a save. */
        if (inp.dataset.dirty) commit(inp, kind);
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (commit(inp, kind)) inp.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          var d = e.key === 'ArrowUp' ? 1 : -1;
          if (kind === 'h') s.h = ((s.h - 1 + d + 12) % 12) + 1;
          else s.m = (s.m + d + 60) % 60;
          inp.dataset.dirty = ''; inp.removeAttribute('aria-invalid');
          paintDyn(); inp.select();
        }
      });
    }
    wire(hb, 'h'); wire(mb, 'm');
    read.appendChild(hb); read.appendChild(el('span', ':')); read.appendChild(mb);
    var ap = el('div', null, 'tc-ap'), am = el('button', 'AM'), pm = el('button', 'PM');
    am.type = pm.type = 'button';
    am.onclick = function () { s.pm = false; paintDyn(); };
    pm.onclick = function () { s.pm = true; paintDyn(); };
    ap.appendChild(am); ap.appendChild(pm);
    head.appendChild(read); head.appendChild(ap);
    box.appendChild(head);

    var face = svg('svg', { viewBox: '0 0 300 300', 'class': 'tc-face', role: 'img' });
    var gStat = svg('g', {}), gDyn = svg('g', {}), gNum = svg('g', {});
    face.appendChild(gStat); face.appendChild(gDyn); face.appendChild(gNum);
    box.appendChild(face);

    var foot = el('div', null, 'tc-foot');
    var cancel = el('button', 'Cancel', 'dclear'), ok = el('button', 'OK', 'ddone');
    cancel.type = ok.type = 'button';
    cancel.onclick = function () { finish(null); };
    ok.onclick = function () {
      /* An uncommitted typed value is checked first; an invalid one (25, 99, ...)
         keeps the clock open and marked instead of saving an invalid time. */
      if (hb.dataset.dirty || hb.getAttribute('aria-invalid')) { if (!commit(hb, 'h')) { hb.focus(); hb.select(); return; } }
      if (mb.dataset.dirty || mb.getAttribute('aria-invalid')) { if (!commit(mb, 'm')) { mb.focus(); mb.select(); return; } }
      finish(pad(s.h % 12 + (s.pm ? 12 : 0)) + ':' + pad(s.m));
    };
    foot.appendChild(cancel); foot.appendChild(ok);
    box.appendChild(foot);

    function pos(deg, r) {
      var a = deg * Math.PI / 180;
      return [150 + r * Math.sin(a), 150 - r * Math.cos(a)];
    }

    /* Moving parts: the hand, the centre dot and the knob. Built once, repositioned per frame. */
    var hand = svg('line', { x1: 150, y1: 150, x2: 150, y2: 46, 'class': 'tc-hand' });
    var dot = svg('circle', { cx: 150, cy: 150, r: 5, 'class': 'tc-dot' });
    var knob = svg('circle', { cx: 150, cy: 46, r: 21, 'class': 'tc-knob' });
    gDyn.appendChild(hand); gDyn.appendChild(dot); gDyn.appendChild(knob);
    var nums = [];

    /* Still parts: the face, the minute ticks and the numbers. Rebuilt only when the mode changes. */
    function paintStat() {
      gStat.textContent = '';
      gNum.textContent = '';
      nums = [];
      gStat.appendChild(svg('circle', { cx: 150, cy: 150, r: 148, 'class': 'tc-bg' }));
      var i, p, q;
      if (s.mode === 'm') {
        for (i = 0; i < 60; i++) {
          p = pos(i * 6, i % 5 ? 140 : 132);
          q = pos(i * 6, 146);
          gStat.appendChild(svg('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], 'class': i % 5 ? 'tc-tk' : 'tc-tk five' }));
        }
      }
      for (i = 0; i < 12; i++) {
        p = pos(i * 30, 104);
        var t = svg('text', { x: p[0], y: p[1], 'class': 'tc-n' }, s.mode === 'h' ? String(i || 12) : pad(i * 5));
        gNum.appendChild(t);
        nums.push(t);
      }
    }

    /* Per-frame update: the header, the hand, the knob and the selected number. No nodes are added or removed. */
    function paintDyn() {
      if (!hb.dataset.dirty && !hb.getAttribute('aria-invalid')) hb.value = String(s.h);         /* never overwrite a value being typed */
      if (!mb.dataset.dirty && !mb.getAttribute('aria-invalid')) mb.value = pad(s.m);
      hb.classList.toggle('on', s.mode === 'h');
      mb.classList.toggle('on', s.mode === 'm');
      am.classList.toggle('on', !s.pm);
      pm.classList.toggle('on', s.pm);
      am.setAttribute('aria-pressed', s.pm ? 'false' : 'true');
      pm.setAttribute('aria-pressed', s.pm ? 'true' : 'false');
      var deg = s.mode === 'h' ? (s.h % 12) * 30 : s.m * 6;
      var hp = pos(deg, 104);
      hand.setAttribute('x2', hp[0]); hand.setAttribute('y2', hp[1]);
      knob.setAttribute('cx', hp[0]); knob.setAttribute('cy', hp[1]);
      for (var i = 0; i < 12; i++) {
        nums[i].setAttribute('class', 'tc-n' + ((s.mode === 'h' ? (i || 12) === s.h : i * 5 === s.m) ? ' sel' : ''));
      }
    }

    function paint() { paintStat(); paintDyn(); }

    /* Click or drag on the face: hour snaps to the nearest hour (then the face turns to minutes), minutes to the nearest minute.
       Moves are coalesced: at most one draw per frame, and the face box is measured once per drag. */
    var down = false, raf = 0, rect = null;
    function pick(e, last) {
      if (!rect) rect = face.getBoundingClientRect();
      var dx = e.clientX - (rect.left + rect.width / 2), dy = e.clientY - (rect.top + rect.height / 2);
      var deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
      if (s.mode === 'h') {
        s.h = Math.round(deg / 30) % 12 || 12;
      } else {
        s.m = Math.round(deg / 6) % 60;
      }
      if (last && s.mode === 'h') {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        s.mode = 'm';
        paint();
        return;
      }
      if (last) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        paintDyn();
      } else if (!raf) {
        raf = requestAnimationFrame(function () { raf = 0; paintDyn(); });
      }
    }
    face.addEventListener('pointerdown', function (e) {
      down = true;
      rect = face.getBoundingClientRect();
      try { face.setPointerCapture(e.pointerId); } catch (x) { /* not capturable */ }
      pick(e, false);
    });
    face.addEventListener('pointermove', function (e) { if (down) pick(e, false); });
    face.addEventListener('pointerup', function (e) {
      if (!down) return;
      down = false;
      pick(e, true);
      rect = null;
    });
    face.addEventListener('pointercancel', function () { down = false; rect = null; if (raf) { cancelAnimationFrame(raf); raf = 0; } });
    paint();
  }

  U.clock = { open: open };
})();
;
/* js/alerts.js */
/* Timed reminders from any Date field, whether on a tag or directly on a line.
   The page schedules delivery while running; a service worker handles system notification taps.
   A closed web app has no timer and cannot guarantee background delivery. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var btn = document.getElementById('bellbtn'), badge = document.getElementById('bellbadge');
  var panel = null, list = null, permissionButton = null, permissionNote = null, listKey = null;
  var releaseLayer = null;   /* B22: Escape stack entry while the panel is open */
  var asking = false, rows = [], timers = [], busy = false, again = false, dirtyT = 0;
  var sending = {}, retries = {}, retryT = 0;   /* B12: in-flight displays, and bounded retries after a failed one */
  var KEY = 'ultima.notified', DKEY = 'ultima.dismissed', INLINE = '@inline';

  /* Dismissed = seen on this device. Kept per device, per page + field + the exact date and time shown:
     moving the date or the time brings the alert back, and a repeat comes back on its next day. */
  function dkey(r) { return [r.id, r.tag ? r.tag.id : INLINE, r.p.f.id, r.p.eff + 'T' + r.p.time].join('|'); }
  /* A task that was checked is handled: dismissals against it are spent. Uncheck it later and a still-due alert comes back. */
  function alertInputs() {
    var tabs = U.home ? U.data.read(U.home.TPATH).then(function (raw) { return U.home.decode(raw).tabs; }).catch(function () { return []; }) : [];
    return Promise.all([U.tree.load(), U.tags.list(), U.data.list(U.tags.TDIR), tabs]);
  }
  function spendDone(ds, parts) {
    var ids = {};
    Object.keys(ds).forEach(function (k) { ids[k.split('|')[0]] = 1; });
    ids = Object.keys(ids);
    if (!ids.length) return;
    var tree = parts[0], defs = parts[1], ch = false, tdata = {};
    parts[2].forEach(function (r) { var d = U.tags.parseData(r); tdata[d.id] = d; });
    function purge(id) { Object.keys(ds).forEach(function (k) { if (k.split('|')[0] === id) { delete ds[k]; ch = true; } }); }
    for (var i = 0; i < ids.length; i++) {
      var node = tree.get(ids[i]);
      if (!node || node.deleted) continue;
      if (node.cb === 2) { purge(ids[i]); continue; }
      var data = tdata[ids[i]] || { values: {} };
      for (var j = 0; j < defs.length; j++) {
        var def = defs[j], vals = data.values[def.id];
        if (def.deleted || !vals || !U.fields.isDone(def, vals, node)) continue;
        if (def.task) purge(node.id);
        Object.keys(ds).forEach(function (k) {
          var parts = k.split('|');
          if (parts[0] === node.id && (parts[1] === def.id || (parts.length === 3 && def.fields.some(function (f) { return f.id === parts[1]; })))) { delete ds[k]; ch = true; }
        });
      }
    }
    if (ch) dsave(ds);
  }
  function dset() { try { return JSON.parse(localStorage.getItem(DKEY) || '{}'); } catch (e) { return {}; } }
  function dsave(s) {
    var cut = Date.now() - 60 * 86400000, n = {};
    Object.keys(s).forEach(function (k) { if (s[k] > cut) n[k] = s[k]; });
    try { localStorage.setItem(DKEY, JSON.stringify(n)); } catch (e) { /* storage blocked */ }
  }
  /* Dismiss taps made on the system notification are saved by the service worker in its own cache: bring them in. */
  async function pullDismissed() {
    try {
      if (!window.caches) return;
      var c = await caches.open('dismiss-v1'), ks = await c.keys(), s = dset(), ch = false;
      for (var i = 0; i < ks.length; i++) {
        var k = decodeURIComponent(ks[i].url.split('__dismiss/')[1] || '');
        if (k && !s[k]) { s[k] = Date.now(); ch = true; }
        await c.delete(ks[i]);
      }
      if (ch) dsave(s);
    } catch (e) { /* no cache access */ }
  }
  async function closeSystem(keep) {
    try {
      var reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (!reg || !reg.getNotifications) return;
      /* The welcome (B13) is not an alert row: never close it here, or granting
         permission would dismiss it before it can be read. */
      (await reg.getNotifications()).forEach(function (n) { if (!keep[n.tag] && n.tag !== 'welcome') n.close(); });
    } catch (e) { /* none open */ }
  }
  function dismiss(r) {
    var s = dset(); s[dkey(r)] = Date.now(); dsave(s);
    refresh();
  }

  function days(a, b) {
    function t(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
    return Math.round((t(b) - t(a)) / 86400000);
  }

  function itemRoute(id) { return 'p/' + id; }
  function openItem(r) { U.go(itemRoute(r.id)); }

  /* Only an explicit reminder and a real local date/time can schedule an alert.
     Repeat still advances the date, but cannot send a reminder on its own. */
  function timedDate(value, reminder) {
    if (reminder !== 'at' || typeof value !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d$/.exec(value);
    if (!m || +m[1] < 100) return null;
    var stamp = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (stamp.getUTCMonth() !== +m[2] - 1 || stamp.getUTCDate() !== +m[3]) return null;
    return { day: U.fields.dpart(value), time: U.fields.tpart(value) };
  }
  function itemPlace(tree, locations, node) {
    var loc = locations.forNode(tree, node.id), parts = loc.source ? ['Home', loc.source.name] : ['Home'];
    return parts.concat(loc.path.slice(0, -1).map(function (id) { return U.pageLabel.title(tree.get(id), true); })).join(' › ');
  }
  function collect(parts) {
    var out = [];
    if (!parts || !U.session.signedIn()) return out;
    var tree = parts[0], t0 = U.fields.today(), byTag = new Map(), fieldsByItem = new Map();
    var locations = U.tree.locationIndex(parts[3]);
    parts[1].forEach(function (d) { if (!d.deleted) byTag.set(d.id, d); });
    parts[2].forEach(function (r) { var d = U.tags.parseData(r); fieldsByItem.set(d.id, d); });
    Object.keys(tree.nodes).forEach(function (id) {
      var node = tree.get(id), td = fieldsByItem.get(id), place;
      if (!tree.visible(id) || node.cb === 2 || !/^[\w-]+$/.test(id)) return;
      if (td && td.tags.some(function (tid) {
        var d = byTag.get(tid);
        return d && d.task && U.fields.isDone(d, td.values[tid], node);
      })) return;
      function add(f, value, reminder, repeat, tag) {
        var stamp = timedDate(value, reminder);
        if (!stamp) return;
        var eff = U.fields.nextDay(stamp.day, repeat), state = U.fields.dateState(eff, false);
        if (!place) place = itemPlace(tree, locations, node);
        var p = { f: f, eff: eff, time: stamp.time, rep: repeat };
        out.push({ id: id, title: U.pageLabel.describe(node, [['field', f.name]], true).text, place: place, tag: tag, p: p,
          late: Math.max(0, days(eff, t0)), state: state });
      }
      node.fl.forEach(function (f) { if (f.type === 'date') add(f, f.value, f.reminder, f.repeat, null); });
      if (td) td.tags.forEach(function (tid) {
        var d = byTag.get(tid), vals = td.values[tid] || {};
        if (!d || U.fields.isDone(d, vals, node)) return;
        d.fields.forEach(function (f) {
          if (f.type === 'date') add(f, vals[f.id], vals[U.fields.remKey(f)], vals[U.fields.repKey(f)], d);
        });
      });
    });
    return out;
  }

  function fireTime(r) {
    var t = r.p.time;
    return new Date(+r.p.eff.slice(0, 4), +r.p.eff.slice(5, 7) - 1, +r.p.eff.slice(8, 10), +t.slice(0, 2), +t.slice(3, 5)).getTime();
  }
  function seen() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function mark(k) {
    var s = seen(), cut = Date.now() - 14 * 86400000, n = {};
    Object.keys(s).forEach(function (x) { if (s[x] > cut) n[x] = s[x]; });
    n[k] = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch (e) { /* storage blocked */ }
  }
  async function notify(r) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var key = dkey(r);
    var prior = seen(), legacy = r.id + '|' + r.p.f.id + '|' + r.p.eff + 'T' + r.p.time;
    if (prior[key] || prior[legacy] || sending[key]) return;
    sending[key] = 1;
    var body = r.place + ' · ' + (r.p.f.name || 'Date') + ' · ' + U.fields.timeText(r.p.time);
    var o = { body: body, tag: key, data: { url: '#/' + itemRoute(r.id), key: key }, actions: [{ action: 'dismiss', title: 'Dismiss' }] };
    try {
      var reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg && reg.showNotification) await reg.showNotification(r.title, o);
      else {
        var notification = new Notification(r.title, { body: o.body, tag: o.tag });
        notification.onclick = function () { notification.close(); window.focus(); openItem(r); };
      }
      /* B12: record as shown only after the display actually succeeded, so a
         failure stays unmarked and a later refresh (or the retry below) shows it.
         sending[] above keeps overlapping refreshes from showing it twice meanwhile. */
      mark(key);
      delete retries[key];
    } catch (e) {
      /* Not marked: retry on a timer (bounded, so a permanently failing display
         does not loop forever), and any later refresh retries it too. */
      if ((retries[key] || 0) < 3) {
        retries[key] = (retries[key] || 0) + 1;
        clearTimeout(retryT);
        retryT = setTimeout(refresh, 60000);
      }
    } finally {
      delete sending[key];
    }
  }
  function schedule(list) {
    timers.forEach(clearTimeout); timers = [];
    var now = Date.now(), sod = new Date(); sod.setHours(0, 0, 0, 0);
    var checkNextDay = false;
    list.forEach(function (r) {
      var at = fireTime(r);
      if (r.p.rep || at > now) checkNextDay = true;
      if (at < sod.getTime()) return;
      if (at <= now) { notify(r); return; }
      if (at - now > 86400000) return;
      timers.push(setTimeout(function () { refresh(); }, at - now + 500));
    });
    // A page left open must recheck distant reminders when their local day
    // arrives. One midnight timer is enough, including 23- and 25-hour days.
    if (checkNextDay) {
      var midnight = new Date(sod); midnight.setHours(24, 0, 0, 0);
      timers.push(setTimeout(refresh, Math.max(500, midnight.getTime() - now + 500)));
    }
  }

  function draw() {
    var n = rows.filter(function (r) { return r.state; }).length;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = !n;
    btn.setAttribute('aria-label', n ? 'Alerts, ' + n : 'Alerts');
    if (panel) fill();
  }

  function group(box, name, cls, list) {
    if (!list.length) return;
    box.appendChild(el('div', name + ' (' + list.length + ')', 'alg ' + cls));
    list.forEach(function (r) {
      var b = el('div', null, 'alr');
      var dot = r.tag && U.fields.dot ? U.fields.dot(r.tag.color) : null;
      if (dot) b.appendChild(dot);
      var tx = el('span', null, 'alt');
      var title = el('b', r.title);
      title.dir = 'auto';
      tx.appendChild(title);
      var detail = el('i');
      detail.appendChild(el('bdi', r.place));
      detail.appendChild(document.createTextNode(' · '));
      detail.appendChild(el('bdi', r.p.f.name || 'Date'));
      detail.appendChild(document.createTextNode(' · ' + (r.state === 'overdue' ? r.late + (r.late === 1 ? ' day late' : ' days late') : 'Due today, ' + U.fields.timeText(r.p.time))));
      tx.appendChild(detail);
      b.appendChild(tx);
      var go = el('button', null, 'alo'); go.type = 'button'; go.setAttribute('aria-label', 'Open ' + r.title);
      go.appendChild(U.fields.svg('chevr', 'alc'));
      go.addEventListener('click', function () { close(); openItem(r); });
      tx.addEventListener('click', function () { close(); openItem(r); });
      b.appendChild(go);
      var dm = el('button', null, 'ald'); dm.type = 'button'; dm.setAttribute('aria-label', 'Dismiss ' + (r.p.f.name || 'reminder'));
      dm.appendChild(U.fields.svg('x', 'aldx'));
      dm.addEventListener('click', function () { dismiss(r); });
      b.appendChild(dm);
      box.appendChild(b);
    });
  }
  function permission() {
    if (!window.Notification || !Notification.requestPermission) return 'unsupported';
    return Notification.permission;
  }
  function updatePermission() {
    if (!permissionButton) return;
    var state = permission();
    var label = state === 'granted' ? 'Device notifications are on' : state === 'denied'
      ? 'Device notifications are blocked' : state === 'unsupported'
        ? 'Device notifications are unavailable' : 'Enable device notifications';
    permissionButton.classList.toggle('on', state === 'granted');
    permissionButton.setAttribute('aria-label', label);
    permissionButton.title = label;
    if (state === 'granted') permissionNote.textContent = '';
  }
  function requestPermission() {
    var state = permission();
    if (state === 'granted' || asking) return;
    if (state === 'unsupported' || state === 'denied') {
      permissionNote.textContent = state === 'unsupported' ? 'This browser does not support device notifications.'
        : 'Notifications are blocked. Allow them in the browser or app site settings.';
      return;
    }
    asking = true;
    permissionNote.textContent = 'Waiting for browser permission…';
    var note = permissionNote;
    var settled = false, timer = setTimeout(function () {
      asking = false;
      if (permissionNote === note) note.textContent = 'No answer from the browser. Check its site settings.';
    }, 6000);
    function finish(result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      asking = false;
      updatePermission();
      if (result === 'granted') {
        /* B13: say what will arrive, and keep it up until the user dismisses it
           (requireInteraction; closeSystem also exempts the welcome tag). */
        var welcome = {
          body: 'Notifications are on. Ultima can show timed reminders while the web app is running.',
          tag: 'welcome', requireInteraction: true
        };
        if (navigator.serviceWorker) navigator.serviceWorker.ready.then(function (reg) {
          return reg.showNotification('Ultima', welcome);
        }).catch(function () { /* the next reminder can still show */ });
        else try { new Notification('Ultima', welcome); } catch (e) { /* the next reminder can still show */ }
        refresh();
      } else if (permissionNote === note) {
        note.textContent = result === 'denied' ? 'Notifications are blocked. Allow them in the browser or app site settings.'
          : 'Notifications are still off. Check the browser’s site settings.';
      }
    }
    try {
      var p = Notification.requestPermission(finish);
      if (p && p.then) p.then(finish, function () { finish(); });
    } catch (e) { finish(); }
  }
  function fill() {
    updatePermission();
    var late = rows.filter(function (r) { return r.state === 'overdue'; }).sort(function (a, b) { return b.late - a.late; });
    var td = rows.filter(function (r) { return r.state === 'today'; });
    /* Opening and focusing the app refreshes data. Do not swap out a tapped button
       while that refresh is in flight if the visible alerts have not changed. */
    var key = JSON.stringify(late.concat(td).map(function (r) {
      return [dkey(r), r.title, r.place, r.p.f.name, r.state, r.late, r.tag && r.tag.color];
    }));
    if (key === listKey) return;
    listKey = key;
    list.textContent = '';
    if (!late.length && !td.length) {
      var em = el('div', null, 'ale');
      em.appendChild(U.fields.svg('bell'));
      em.appendChild(el('span', 'Nothing is due. You are all caught up.'));
      list.appendChild(em);
    } else {
      group(list, 'OVERDUE', 'red', late);
      group(list, 'DUE TODAY', 'blue', td);
    }
  }
  function open() {
    if (panel) return;
    panel = el('div', null, 'alp');
    panel.id = 'alp';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Alerts');
    var hd = el('div', null, 'alh');
    hd.appendChild(el('b', 'Alerts'));
    var actions = el('div', null, 'alactions');
    permissionButton = el('button', null, 'alx alperm');
    permissionButton.type = 'button';
    permissionButton.appendChild(U.fields.svg('bell'));
    permissionButton.addEventListener('click', requestPermission);
    actions.appendChild(permissionButton);
    var x = el('button', null, 'alx'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    x.appendChild(U.fields.svg('x'));
    x.addEventListener('click', close);
    actions.appendChild(x);
    hd.appendChild(actions);
    panel.appendChild(hd);
    permissionNote = el('div', null, 'alnote');
    permissionNote.setAttribute('role', 'status');
    panel.appendChild(permissionNote);
    list = el('div', null, 'alb');
    panel.appendChild(list);
    document.body.appendChild(panel);
    releaseLayer = U.layers.push(close, { isOpen: function () { return !!panel; } });
    btn.setAttribute('aria-expanded', 'true');
    fill();
    refresh();
  }
  function close() {
    if (!panel) return;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    panel.remove(); panel = list = permissionButton = permissionNote = listKey = null;
    btn.setAttribute('aria-expanded', 'false');
  }

  async function refresh() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      await pullDismissed();
      var ds = dset(), keep = {};
      /* Read both views from one snapshot. This avoids listing node, tag and
         tagdata files twice when there are remembered dismissals. A later
         edit still schedules another refresh, as before. */
      var parts = U.session.signedIn() || Object.keys(ds).length ? await alertInputs() : null;
      if (parts) spendDone(ds, parts);
      rows = collect(parts).filter(function (r) {
        /* Keys saved before the exact-time change hold only the day: they still dismiss that day at any time. */
        var k = dkey(r), legacy = r.id + '|' + r.p.f.id + '|' + r.p.eff;
        return !ds[k] && !ds[legacy] && !ds[legacy + 'T' + r.p.time];
      });
      rows.forEach(function (r) { keep[dkey(r)] = 1; });
      closeSystem(keep);
      schedule(rows);
      draw();
    } catch (e) { /* storage not ready; try again on the next refresh */ }
    busy = false;
    if (again) { again = false; refresh(); }
  }
  function later() { clearTimeout(dirtyT); dirtyT = setTimeout(refresh, 400); }

  btn.addEventListener('click', function () { if (panel) close(); else open(); });
  document.addEventListener('mousedown', function (e) { if (panel && !panel.contains(e.target) && !btn.contains(e.target)) close(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  window.addEventListener('focus', function () { updatePermission(); if (!document.hidden) refresh(); });
  window.addEventListener('hashchange', function () { close(); later(); });
  /* Recompute on data changes: every sync redraw and edit save routes through U.refresh or U.alerts.refresh,
     and schedule() sets a timer at each reminder's own fire time. No minute poll. */
  U.onRefresh(later);
  setTimeout(refresh, 800);

  U.alerts = { refresh: refresh };
})();
;
/* js/pathbar.js */
/* Ultima path bar: the box at the top left of the header, e.g. Home > Work > Weekly plan.
   It only reads (the page tree, tag names, the view registry) and draws; it never changes data.
   - The page names are links; the last one identifies the current page.
   - Page paths include their Home tab and offer a full-path disclosure when space is tight.
   - It is redrawn each time the page is drawn (U.refresh), so a renamed page shows its new name. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var box = document.getElementById('pathbox');
  if (!box) return;
  var open = false, shownKey = '', item = null;
  var header = document.getElementById('hbar'), right = document.getElementById('hright');
  var pageList = null, displayed = null, compact = false;
  var disclosed = el('nav', null, 'page-path-details');
  disclosed.id = 'page-path-details';
  disclosed.setAttribute('aria-label', 'Full page path');
  disclosed.hidden = true;
  box.after(disclosed);
  U.itemHeader = function (next) {
    if (!item && !next) return;
    if (item) { item.tools.remove(); item.title.remove(); }
    item = next;
    if (next) header.insertBefore(next.tools, right);
    if (next && /^#[0-9a-f]{6}$/i.test(next.tint || '')) {
      document.body.style.setProperty('--item-tint', next.tint);
    } else document.body.style.removeProperty('--item-tint');
    document.body.classList.toggle('item-open', !!next);
    update();
  };
  /* On the Search page the path is the search box alone - no Home part before it.
     It is one input kept for the whole session, so a redraw of the path never loses what was typed. */
  var sin = el('input', null, 'pseg pcur psearch');
  sin.type = 'text'; sin.placeholder = 'search'; sin.autocomplete = 'off'; sin.spellcheck = false;
  sin.setAttribute('dir', 'auto'); sin.setAttribute('enterkeyhint', 'search'); sin.setAttribute('aria-label', 'Search');
  U.searchInput = sin;

  function chev() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'pchev'); s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M9 6l6 6-6 6'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
    s.appendChild(p);
    return s;
  }

  /* The parts of the path for the current address: [{ t: text, go: view or page address or null }]. */
  async function parts() {
    var h = location.hash, page = (h.match(/^#\/p\/([\w-]+)$/) || [])[1], tag = (h.match(/^#\/t\/([\w-]+)$/) || [])[1], htab = (h.match(/^#\/h\/([\w-]+)$/) || [])[1];
    var out = [{ t: 'Home', go: 'home' }];
    if (!U.session.signedIn()) return out;
    /* Search, Graph and Tags stand alone in the bar: the view name is the whole path. */
    if (U.current === 'search' || U.current === 'graph' || U.current === 'tags') return [{ t: U.views[U.current].title, go: U.current }];
    if (htab) {
      var tname = 'Not defined';
      if (U.home && U.home.load) {
        var tabs = await U.home.load();
        var td = tabs.filter(function (t) { return t.id === htab; })[0];
        if (td) tname = td.name;
      }
      out.push({ t: tname, go: 'h/' + htab });
    } else if (page) {
      var tree = await U.tree.load(), ids = tree.path(page);
      if (!ids.length) { out.push({ t: U.pageLabel.reference(null), go: null }); return out; }
      if (U.home && U.home.load) {
        try {
          var homeTabs = await U.home.load();
          var source = U.tree.locationIndex(homeTabs).forNode(tree, page).source;
          if (source) out.push({ t: source.name, go: source.route });
        } catch (e) { /* The loaded page chain is still available locally. */ }
      }
      ids.forEach(function (id) { var n = tree.nodes[id]; out.push({ t: U.pageLabel.title(n), go: 'p/' + id }); });
    } else if (tag) {
      var def = null;
      try { def = await U.tags.get(tag); } catch (e) { /* unknown tag */ }
      /* A tag page belongs to the standalone Tags view: Tags > Name, no Home part. */
      return [{ t: 'Tags', go: 'tags' }, { t: (def && def.name) || 'Tag', go: 't/' + tag }];
    } else if (U.current && U.current !== 'home' && U.views[U.current]) {
      U.path(U.current).slice(1).forEach(function (id) { out.push({ t: U.views[id].title, go: id }); });
    }
    return out;
  }

  function pathLink(p, current) {
    var link = el(p.go ? 'a' : 'span', p.t, current ? 'pseg pcur' : 'pseg');
    link.dir = 'auto';
    if (p.go) {
      link.href = p.go === 'home' ? location.pathname + location.search : '#/' + p.go;
      link.addEventListener('click', function (e) {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        closeDetails(false);
        U.go(p.go);
      });
    }
    if (current) link.setAttribute('aria-current', 'page');
    return link;
  }

  function closeDetails(restore) {
    disclosed.hidden = true;
    var fold = box.querySelector('.pfold[aria-controls]');
    if (fold) {
      fold.setAttribute('aria-expanded', 'false');
      if (restore) fold.focus({ preventScroll: true });
    }
  }

  function fitPage(force) {
    if (!pageList || !item || document.activeElement === item.title) return;
    var sample = el('div', null, 'page-path-measure');
    sample.setAttribute('aria-hidden', 'true');
    pageList.forEach(function (part, i) {
      var current = i === pageList.length - 1;
      if (i) sample.appendChild(chev());
      sample.appendChild(el('span', part.t, current ? 'pseg pcur ptitle' : 'pseg'));
    });
    box.appendChild(sample);
    var more = pageList.length > 2 && Math.ceil(sample.getBoundingClientRect().width) > box.clientWidth;
    sample.remove();
    if (!force && displayed === pageList && more === compact) return;
    var wasOpen = !disclosed.hidden;
    var focusWasInPath = box.contains(document.activeElement) || disclosed.contains(document.activeElement);
    if (!more || force) closeDetails(false);
    displayed = pageList;
    compact = more;
    var bits = document.createDocumentFragment();
    var end = pageList.length - 1;
    var visible = more ? pageList.slice(0, 1) : pageList.slice(0, end);
    visible.forEach(function (p, i) { if (i) bits.appendChild(chev()); bits.appendChild(pathLink(p, false)); });
    if (more) {
      bits.appendChild(chev());
      var fold = el('button', '\u2026', 'pseg pfold');
      fold.type = 'button';
      fold.title = 'Show the whole path';
      fold.setAttribute('aria-label', 'Show the whole path');
      fold.setAttribute('aria-controls', disclosed.id);
      fold.setAttribute('aria-expanded', String(wasOpen && !force));
      fold.addEventListener('click', function () {
        if (!disclosed.hidden) { closeDetails(true); return; }
        disclosed.replaceChildren();
        pageList.forEach(function (p, i) {
          if (i) disclosed.appendChild(chev());
          disclosed.appendChild(pathLink(i === end ? { t: p.t } : p, i === end));
        });
        disclosed.hidden = false;
        fold.setAttribute('aria-expanded', 'true');
      });
      bits.appendChild(fold);
    }
    if (visible.length) bits.appendChild(chev());
    bits.appendChild(item.title);
    box.replaceChildren(bits);
    if (focusWasInPath && !force) (box.querySelector('.pfold') || item.title).focus({ preventScroll: true });
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(function () { fitPage(false); }).observe(box);
  document.addEventListener('focusout', function (ev) {
    if (pageList && ev.target === item?.title) requestAnimationFrame(function () { fitPage(false); });
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || disclosed.hidden) return;
    ev.preventDefault(); closeDetails(true);
  });
  document.addEventListener('pointerdown', function (ev) {
    if (!disclosed.hidden && !disclosed.contains(ev.target) && !ev.target.closest('#pathbox .pfold')) closeDetails(false);
  });

  function draw(list) {
    if (U.current === 'search' && sin.parentNode === box) return;   /* keep the focused box as it is */
    if (item && item.route === U.current && document.activeElement === item.title && item.title.parentNode === box) return;
    if (item && item.route === U.current) {
      if (!pageList) box.classList.remove('open');
      var same = pageList && pageList.length === list.length && pageList.every(function (p, i) { return p.t === list[i].t && p.go === list[i].go; });
      if (!same) pageList = list;
      box.title = list.map(function (p) { return p.t; }).join(' > ');
      if (!same || item.title.parentNode !== box) fitPage(true);
      return;
    }
    if (pageList) { closeDetails(false); pageList = displayed = null; }
    box.textContent = '';
    var folded = list.length > 3 && !open;
    box.classList.toggle('open', list.length > 3 && open);
    var shown = folded ? [list[0], { t: '\u2026', fold: true }, list[list.length - 1]] : list;
    shown.forEach(function (p, i) {
      if (i) box.appendChild(chev());
      var b, current = i === shown.length - 1;
      if (p.fold) {
        b = el('button', '\u2026', 'pseg pfold');
        b.title = 'Show the whole path';
        b.setAttribute('aria-label', 'Show the whole path');
        b.addEventListener('click', function () { open = true; draw(list); box.scrollLeft = box.scrollWidth; });
      } else if (current && U.current === 'search') {
        b = sin;
      } else {
        b = pathLink(p, current);
      }
      box.appendChild(b);
    });
    box.title = list.map(function (p) { return p.t; }).join(' > ');
  }

  var seq = 0;
  async function update() {
    var my = ++seq, list;
    try { list = await parts(); } catch (e) { list = [{ t: 'Home', go: 'home' }]; }
    if (my !== seq) return;
    var key = location.hash;
    if (key !== shownKey) { open = false; shownKey = key; }
    draw(list);
    var counts = document.querySelector('#hbar .tkcounts');
    if (U.current !== 'tasks' || !U.session.signedIn()) {
      if (counts) counts.remove();
      var taskBar = document.querySelector('#hbar .tkbar');
      if (taskBar) taskBar.remove();
    }
    var sfilters = document.querySelector('#hbar .srchfilters');
    if (sfilters && (U.current !== 'search' || !U.session.signedIn())) sfilters.remove();
    var gbar = document.querySelector('#hbar .gbar');
    if (gbar && (U.current !== 'graph' || !U.session.signedIn())) gbar.remove();
    var cur = U.current === 'home' ? 'homebtn' : U.current === 'tags' || /^t\//.test(U.current) ? 'tagsbtn' : U.current === 'graph' ? 'graphbtn' : U.current === 'search' ? 'searchbtn' : '';
    ['homebtn', 'tagsbtn', 'graphbtn', 'searchbtn'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) { b.classList.toggle('cur', id === cur); if (id === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    });
  }

  U.onRefresh(update);
  update();
})();
;
/* js/app.js */
/* App shell: header, Settings, sync timer and wave ring. Provider work goes through Session and Sync. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var network = el('span', 'Offline', 'net-badge');
  network.setAttribute('role', 'status');
  document.getElementById('hright').prepend(network);
  function paintNetwork() { network.hidden = navigator.onLine; }
  addEventListener('online', paintNetwork);
  addEventListener('offline', paintNetwork);
  paintNetwork();

  var SY = 'ultima.sync', SS = 'ultima.sync.s';
  function syncPrefOn() { return localStorage.getItem(SY) !== '0'; }
  function secs() {
    var raw = localStorage.getItem(SS);
    /* Default to five minutes, without changing the saved interval on this device. */
    if (raw === null) return 300;
    var n = Math.round(+raw);
    return !isFinite(n) || n < 10 ? 10 : n;
  }

  /* One Dropbox long poll; the timer handles OneDrive, missing cursors and long-poll failures. */
  var lpGen = 0, longpoll = null;
  function stopWatcher() {
    ++lpGen;
    if (longpoll) { longpoll.abort(); longpoll = null; }
  }
  function sleep2(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function watchDbx() {
    stopWatcher();
    if(U.generationRuntime.selected())return;
    var g = lpGen;
    for (;;) {
      await sleep2(1500);
      if (g !== lpGen || !syncOn() || document.hidden || !navigator.onLine) return;
      var st = U.session.active().filter(function (r) { return r.id === 'dbx'; })[0];
      if (!st) return;
      var c1;
      try { c1 = await U.store.getMeta('cursor.dbx'); } catch (e) { return; }
      if (!c1) return;                          /* no cursor yet: the timer's cycle makes one, schedule() restarts us */
      try {
        var request = new AbortController();
        longpoll = request;
        var r;
        try { r = await st.api.longpoll(c1, 120, request.signal); }
        finally { if (longpoll === request) longpoll = null; }
        if (g !== lpGen) return;
        if (r && r.changes) {
          await U.runSync();                     /* lands the change and advances the cursor */
          var c2 = await U.store.getMeta('cursor.dbx');
          if (c2 === c1) { if (g === lpGen) stopWatcher(); return; }    /* the cycle could not move the cursor: leave it to the timer */
        }
        if (r && r.backoff) await sleep2(r.backoff * 1000);
      } catch (e) { return; }
    }
  }
  U.onDropboxCursorReady = watchDbx;

  var btn = document.getElementById('signin');
  var pop = document.getElementById('pop');
  var releasePopLayer = null;   /* B22: Escape stack entry while the popover is open */
  function closePop() {
    if (releasePopLayer) { releasePopLayer(); releasePopLayer = null; }
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  /* Theme */
  var root = document.documentElement;

  /* Wave ring (shown while a sync runs, at least 1.4 s) */
  var wv = document.getElementById('wv'), raf = 0, w0 = 0, waveSince = 0, waveTimer = 0;
  function wdraw(t) {
    var cyc = (t % 1333) / 1333, len = 130 + 140 * (0.5 - 0.5 * Math.cos(cyc * 2 * Math.PI));
    var st = t * 360 / 1100, ph = t * 0.011, d = '', n = Math.max(2, Math.round(len / 2));
    for (var i = 0; i <= n; i++) {
      var a = (st + len * i / n) * Math.PI / 180, r = 21 + 2.6 * Math.sin(10 * a - ph);
      d += (i ? 'L' : 'M') + (22 + r * Math.cos(a)).toFixed(2) + ' ' + (22 + r * Math.sin(a)).toFixed(2);
    }
    wv.setAttribute('d', d);
  }
  function wstart() {
    if (raf) return;
    w0 = performance.now();
    var f = function (n) { wdraw(n - w0); raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
  }
  function wstop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  function waveStart() {
    clearTimeout(waveTimer);
    waveSince = Date.now();
    btn.classList.add('sync');
    wstart();
  }
  function waveStop() {
    var left = 1400 - (Date.now() - waveSince);
    if (left > 0) { waveTimer = setTimeout(waveStop, left); return; }
    btn.classList.remove('sync');
    wstop();
  }

  /* OneDrive sign-in estimate (this browser only) */
  var odArc = document.querySelector('#od-clock-ring .remaining');
  var odClock = 0, odNote, odNoteText, odSignIn, odBadge, odRenewMessage = '';
  var MINUTE = 60000, OD_WARNING = 5 * MINUTE;
  var odDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  var odTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

  function updateOneDrive() {
    clearTimeout(odClock);
    var signedIn = U.odAuth.signedIn(), guess = signedIn ? U.odAuth.renewalEstimate() : null;
    var denied = signedIn && U.sync.providerHasError('OneDrive', 'auth');
    var left = guess ? guess.end - Date.now() : Infinity;
    /* If the local clock jumped backwards, don't show a countdown from a future sign-in. */
    if (guess && left > guess.end - guess.start) { guess = null; left = Infinity; }
    var due = !denied && left <= 0, soon = !denied && left > 0 && left <= OD_WARNING;
    var warning = denied || due || soon;
    btn.classList.toggle('od-timed', !!guess || denied);
    btn.classList.toggle('od-warning', warning);
    btn.classList.toggle('od-soon', soon);
    if (guess && !warning) {
      odArc.setAttribute('stroke-dasharray', (left * 100 / (guess.end - guess.start)).toFixed(3) + ' 100');
    }
    var label = denied ? 'OneDrive needs sign-in' : due ? 'Estimated OneDrive renewal time reached' : soon ? 'OneDrive renewal estimated within 5 minutes' : '';
    /* Include the sync status in the account tooltip. */
    var syncText = U.sync && U.sync.text ? U.sync.text() : '';
    btn.setAttribute('aria-label', label ? 'Account: ' + label : btn.classList.contains('on') ? 'Account, connected' : 'Sign in, not connected');
    btn.title = label || syncText || (btn.classList.contains('on') ? 'Connected' : 'Not connected');

    if (odBadge && odBadge.isConnected) {
      odBadge.classList.toggle('needs-signin', denied);
      odBadge.title = 'OneDrive: ' + (denied ? 'needs sign-in' : signedIn ? 'connected' : 'not connected');
      odBadge.setAttribute('aria-label', odBadge.title);
    }
    if (odNote && odNote.isConnected) {
      var msg = '';
      if (denied) msg = 'OneDrive needs sign-in again.';
      else if (guess) {
        var when = odDate.format(guess.end) + ', ' + odTime.format(guess.end);
        if (due) msg = 'OneDrive: you may need to sign in again. Estimated renewal time was ' + when + '.';
        else msg = 'OneDrive: you may need to sign in again around ' + when + ' (' + leftText(left) + ').';
      } else if (signedIn) msg = 'No OneDrive estimate yet. It starts after your next OneDrive sign-in here.';
      odNote.hidden = !msg;
      odNote.classList.toggle('od-warning', warning);
      var text = odRenewMessage || msg;
      if (odNoteText.textContent !== text) odNoteText.textContent = text;
      odSignIn.hidden = !signedIn || (!!guess && !warning);
    }
    if (signedIn && !document.hidden && left > 0 && Number.isFinite(left)) {
      /* Wake on the next displayed minute or state boundary, independently of sync. */
      odClock = setTimeout(updateOneDrive, left % MINUTE || MINUTE);
    }
  }
  function leftText(ms) {
    var minutes = Math.ceil(ms / MINUTE), h = Math.floor(minutes / 60), m = minutes % 60;
    return (h ? h + 'h' + (m ? ' ' : '') : '') + (m ? m + 'm' : '') + ' left';
  }
  function makeOdNote() {
    odRenewMessage = '';
    odNote = el('div', null, 'od-renewal');
    odNoteText = el('span');
    odSignIn = el('button', 'Sign in to OneDrive again');
    odSignIn.type = 'button';
    odSignIn.onclick = async function () {
      var b = this;
      odRenewMessage = '';
      if (U.session.changing) return;
      b.disabled = true;
      try {
        if (U.record.isBusy()) { odRenewMessage = 'Stop the recording and wait for it to save before signing in again.'; return; }
        var a = document.activeElement;
        if (a && a !== b && a.blur) a.blur();
        if (!await U.outline.flushAndCheck(true)) { odRenewMessage = 'An edit is still not saved. Retry the edit before signing in again.'; return; }
        if (U.record.isBusy()) { odRenewMessage = 'Stop the recording and wait for it to save before signing in again.'; return; }
        if (!U.session.changing) await U.session.login('od');
      } catch (e) {
        odRenewMessage = 'Could not start OneDrive sign-in. Try again.';
      } finally {
        if (b.isConnected) { b.disabled = false; updateOneDrive(); }
      }
    };
    odNote.append(odNoteText, odSignIn);
    return odNote;
  }

  /* Sign-in button state */
  function paint() {
    U.outline.syncRecovery();
    var on = U.session.signedIn();
    btn.classList.toggle('on', on);
    btn.removeAttribute('data-starting');
    updateOneDrive();
  }

  /* Zoom (View tab) */
  function getZoom() { var z = parseInt(localStorage.getItem('ultima.zoom'), 10); return z >= 50 && z <= 150 ? z : 100; }
  function setZoom(z) {
    z = Math.max(50, Math.min(150, Math.round(z / 10) * 10));
    root.style.zoom = z === 100 ? '' : String(z / 100);
    try { localStorage.setItem('ultima.zoom', String(z)); } catch (e) { /* storage blocked */ }
    /* the layout moved: redraw the tree connectors and re-place the bars */
    setTimeout(function () {
      var o = U.outline && U.outline.current;
      if (o && o.connect) o.connect();
      if (U.outline && U.outline.addbar && U.outline.addbar.el) U.outline.addbar.sync();
    }, 60);
    return z;
  }
  /* A - value + control. onStep runs after each press. */
  function zoomCtl(onStep) {
    var node = el('span', null, 'zctl');
    var minus = el('button', '\u2212', 'zbtn'), val = el('span', getZoom() + '%', 'zval'), plus = el('button', '+', 'zbtn');
    minus.type = plus.type = 'button';
    minus.setAttribute('aria-label', 'Zoom out');
    plus.setAttribute('aria-label', 'Zoom in');
    function step(d) { return function (e) { e.stopPropagation(); val.textContent = setZoom(getZoom() + d) + '%'; if (onStep) onStep(); }; }
    minus.onclick = step(-10);
    plus.onclick = step(10);
    node.appendChild(minus); node.appendChild(val); node.appendChild(plus);
    return { node: node };
  }
  /* The settings list fades away; only the zoom control stays over the live page. A tap on an empty spot closes the control and stays on the page. */
  var zlayer = null;
  function exitZoom() {
    if (zlayer) { zlayer.remove(); zlayer = null; }
    document.getElementById('sets').classList.remove('zfade');
  }
  function enterZoom() {
    var sets = document.getElementById('sets');
    if (zlayer || !sets) return;
    sets.classList.add('zfade');
    zlayer = el('div', null, 'zlayer');
    var c = zoomCtl(function () { fix(); });
    c.node.classList.add('zfloat');
    function fix() { c.node.style.zoom = String(100 / getZoom()); }
    fix();
    zlayer.appendChild(c.node);
    zlayer.addEventListener('click', function (e) {
      if (c.node.contains(e.target)) return;
      U.modal.close();   /* Settings onClose removes the zoom layer for every exit path. */
    });
    document.body.appendChild(zlayer);
  }

  /* Settings panel */
  /* Stable destinations. Ordinary web releases must not replace these downloads. */
  var HTML_DOWNLOAD = 'https://raw.githubusercontent.com/Hshabaka/Ultima/standalone-download/build/Ultima.html';
  var ANDROID_DOWNLOAD = 'https://github.com/Hshabaka/Ultima/releases/download/android-download/Ultima.apk';

  function buildDownloads(box) {
    var android = el('div', null, 'row download-row');
    android.appendChild(el('span', 'Android APK'));
    if (ANDROID_DOWNLOAD) {
      var apk = el('a', 'Download', 'download-link');
      apk.href = ANDROID_DOWNLOAD;
      apk.target = '_blank';
      apk.rel = 'noopener noreferrer';
      apk.setAttribute('aria-label', 'Download Android APK');
      android.appendChild(apk);
    } else {
      android.appendChild(el('span', 'Not available yet', 'download-unavailable'));
    }

    var html = el('div', null, 'row download-row');
    html.appendChild(el('span', 'Standalone HTML'));
    var save = el('button', 'Download');
    save.type = 'button';
    save.setAttribute('aria-label', 'Download standalone HTML');
    html.appendChild(save);
    var status = el('div', '', 'note');
    status.setAttribute('role', 'status');
    save.onclick = async function () {
      save.disabled = true;
      status.textContent = 'Getting Ultima.html…';
      try {
        /* Raw GitHub serves text inline. Save the bytes without navigating to or running the HTML. */
        var response = await fetch(HTML_DOWNLOAD, {
          credentials: 'omit', redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(20000)
        });
        if (!response.ok) throw new Error('HTML download unavailable');
        var bytes = await response.arrayBuffer();
        if (!bytes.byteLength) throw new Error('HTML download empty');
        var url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        var a = el('a');
        a.href = url;
        a.download = 'Ultima.html';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
        status.textContent = '';
      } catch (e) {
        status.textContent = 'Could not download Ultima.html. Check your internet connection and try again.';
      } finally {
        save.disabled = false;
      }
    };
    box.appendChild(android);
    box.appendChild(html);
    box.appendChild(status);
  }

  /* Add a new setting by adding one entry here. build(box) fills its section. */
  var activationBusy=false, stEl = null, refreshDevicePanel = null, refreshDropboxReview = null, reviewRow = null, guardRow = null;

  /* Review replaces Settings, then restores it unless sign-in started. */
  async function reviewGuardsFromSettings(tab) {
    U.modal.close();
    try { await U.sync.reviewGuards(true); }
    catch (e) {
      if (!U.modal.isOpen()) await U.modal.ask('Could not review the paused store', 'Try again from Settings.', [{ label: 'Back to Settings', value: true, primary: true }], true);
    } finally { if (!U.modal.isOpen() && U.session.signedIn() && !U.session.changing) openSettings(tab); }
  }
  var SETTINGS = [{
    id: 'login', title: 'Login', build: function (box) {
      U.remotes.forEach(function (r) {
        var on = r.auth.signedIn(), a = on ? r.auth.account() : null;
        var expired = on && U.sync.providerHasError(r.name, 'auth');
        var guard = U.sync.status.guards.filter(function (g) { return g.id === r.id; })[0];
        var row = el('div', null, 'row provider-row');
        var mark = el('span', null, 'provider-mark');
        mark.appendChild(U.cloudUI.icon(r.id));
        var left = el('div', null, 'provider-info');
        left.appendChild(el('span', r.name));
        var email = !expired && a && a.email;
        var accountNote = el('div', expired ? 'Sign-in expired' : on ? 'Connected' : 'Not connected', 'note');
        if (email) accountNote.replaceChildren(el('bdi', email));
        left.appendChild(accountNote);
        if (guard) left.appendChild(el('div', U.sync.guardText(guard), 'note guardwarn'));
        row.appendChild(mark);
        row.appendChild(left);
        if (guard) {
          var gb = el('button', 'Review');
          gb.type = 'button';
          gb.onclick = function () { reviewGuardsFromSettings('login'); };
          row.appendChild(gb);
        }
        var b = el('button', expired ? 'Sign in again' : on ? 'Disconnect' : 'Connect');
        b.type = 'button';
        b.onclick = async function () {
          if (on && !expired) { disconnect(r); return; }
          b.disabled = true;
          try {
            var a = document.activeElement;
            if (a && a !== b && a.blur) a.blur();
            if (U.record.isBusy() || !await U.outline.flushAndCheck() || U.record.isBusy()) {
              await U.modal.ask('Finish saving first', 'Retry any unsaved changes and finish any recording before signing in.', [{ label: 'OK', value: true }], true);
              openSettings('login'); return;
            }
            await U.session.login(r.id);
          } catch (e) {
            await U.modal.ask('Could not start sign-in', 'Try signing in again.', [{ label: 'OK', value: true }], true);
            openSettings('login');
          } finally { b.disabled = false; }
        };
        row.appendChild(b);
        box.appendChild(row);
      });
      var lo = el('button', 'Log out', 'ubtn lout');
      lo.type = 'button';
      lo.onclick = function () { U.modal.close(); logout(); };
      box.appendChild(lo);
    }
  }, {
    id: 'sync', title: 'Sync', build: function (box) {
      var r1 = el('label', null, 'row');
      r1.appendChild(el('span', 'Auto sync'));
      var cb = el('input');
      cb.type = 'checkbox';
      cb.checked = syncPrefOn();
      r1.appendChild(cb);
      box.appendChild(r1);
      box.appendChild(el('div', 'Off pauses automatic sync. Pull down to refresh or choose Sync now to sync manually. On a registered device, new recordings still upload when you stop.', 'note'));

      var r2 = el('label', null, 'row');
      r2.appendChild(el('span', 'Every'));
      var both = el('span', null, 'ival');
      var num = el('input');
      num.type = 'number';
      num.min = '1';
      num.setAttribute('inputmode', 'numeric');
      num.setAttribute('aria-label', 'Sync interval');
      var unit = el('select');
      unit.setAttribute('aria-label', 'Seconds or minutes');
      [['1', 'seconds'], ['60', 'minutes']].forEach(function (u) {
        var o = el('option', u[1]);
        o.value = u[0];
        unit.appendChild(o);
      });
      /* The saved value is seconds; whole minutes show as minutes. */
      var cur = secs();
      if (cur % 60 === 0) { num.value = String(cur / 60); unit.value = '60'; }
      else { num.value = String(cur); unit.value = '1'; }
      num.disabled = unit.disabled = !cb.checked;
      both.appendChild(num);
      both.appendChild(unit);
      r2.appendChild(both);
      box.appendChild(r2);

      stEl = el('div', U.sync.presentStatus().settings, 'note sync-status');
      stEl.setAttribute('aria-live', 'polite');
      var syncNote = stEl;
      var manual = el('button', 'Sync now', 'ubtn');
      manual.type = 'button';
      manual.onclick = async function () {
        manual.disabled = true;
        try {
          if (!await U.outline.flushAndCheck()) { syncNote.textContent = 'Retry unsaved changes before syncing.'; return; }
          if (!navigator.onLine) { syncNote.textContent = 'You are offline. Try again when connected.'; return; }
          await U.runSync(true);
        } catch (e) { if (manual.isConnected) syncNote.textContent = 'Could not sync. Try again.'; }
        finally { manual.disabled = false; }
      };
      var manualRow = el('div', null, 'row sync-manual');
      manualRow.appendChild(stEl);
      manualRow.appendChild(manual);
      box.appendChild(manualRow);
      var weeklyNote=el('div',null,'note');weeklyNote.setAttribute('role','status');weeklyNote.hidden=true;
      var reviewWeekly=actionButton('Check weekly retirement',async function () {
        try {
          var r=await U.generationRuntime.open();
          if(!U.generationRuntime.mounted(r))throw Error('Workspace not verified');
          var row=await r.coordinator.read(), w=row.state.weekly?.pending;
          if(!w) {
            if(await r.workspace.store.getMeta('generation.coordinator.pending'))await r.coordinator.recover();
            else await r.coordinator.recoverConfirmedWeeklyGuard();
            U.sync.weeklyStatus(row.state.weekly?.refused?'OneDrive refused a marker removal and the original was verified intact. Normal Sync can continue. Weekly retirement is paused for review.':null);return;
          }
          var retirement=row.state.retirement;
          var exposed=retirement?.frontierDigest!==undefined&&(!retirement.shared||retirement.done!==0||retirement.inFlight!==null)||row.state.lastRetired?.claim===w.id;
          if(exposed) {
            if(!retirement?.shared&&!row.state.weekly.recent?.shared) {
              U.sync.weeklyStatus('Weekly retirement needs an exact removal check. Sync is held. No removal was retried.');return;
            }
            var recover=await U.modal.ask('Check and recover the weekly pass?','This checks previously attempted removals without resending them. It can finish unattempted copies of the same reviewed marker group. Other groups will be kept.',
              [{label:'Cancel',value:false},{label:'Check and recover',value:true}],true);
            if(!recover||!U.generationRuntime.mounted(r))return;
            var result=await U.generationWeekly.recover(r,{claim:w.id,rev:row.rev});
            if(result.refused){U.sync.weeklyStatus('OneDrive refused a marker removal. Normal Sync can continue. Weekly retirement is paused for review.');return;}
          } else {
            var yes=await U.modal.ask('Release the weekly pass?','No marker removal can have started. Releasing the pass lets Sync continue.',[{label:'Keep held',value:false},{label:'Release pass',value:true}],true);
            if(!yes||!U.generationRuntime.mounted(r))return;
            await r.requireAdmission();
            if(await r.workspace.store.getMeta('generation.coordinator.pending'))await r.coordinator.recover();
            else await r.coordinator.recoverConfirmedWeeklyGuard();
            await r.coordinator.releaseUnexposedWeekly(r.device,{claim:w.id,rev:row.rev});
          }
          U.sync.weeklyStatus(null);
        } catch(e) {U.sync.weeklyStatus('Could not confirm the weekly pass. No additional marker removal was allowed.');}
      });
      function updateWeekly() {
        var message=U.generationWeekly.enabled&&U.generationRuntime.selected()&&U.sync.status.weeklyHold;
        weeklyNote.hidden=!message;reviewWeekly.hidden=!U.generationWeekly.enabled||!U.generationRuntime.selected();weeklyNote.textContent=message||'';
      }
      updateWeekly();
      if(U.generationWeekly.enabled)box.append(weeklyNote,reviewWeekly);
      var collisionButton=actionButton('Review notes with the same ID',async function () {
        var path=U.sync.status.generationCollision;
        if(!path||collisionButton.disabled)return;
        collisionButton.disabled=true;
        var modal=el('dialog',null,'sync-rejoin-dialog'), heading=el('h2','Two notes share an ID'), status=el('div','Checking both copies…','note');
        heading.id='ultima-collision-heading';modal.setAttribute('aria-labelledby',heading.id);status.setAttribute('role','status');
        var working=false, close=actionButton('Cancel',function () {modal.close();});
        function current() {return modal.open&&modal.isConnected&&U.store.workspaceCurrent();}
        modal.addEventListener('cancel',function (e) {if(working)e.preventDefault();});
        modal.addEventListener('close',function () {modal.remove();collisionButton.disabled=false;if(collisionButton.isConnected)collisionButton.focus();},{once:true});
        modal.append(heading,status,close);document.body.append(modal);modal.showModal();
        function paused(e) {if(current())status.textContent=e.kind==='device-hold'?e.message:'Could not finish checking both notes. Neither copy was removed.';}
        try {
          if(!await U.outline.flushAndCheck()) {status.textContent='Retry unsaved changes first. Both copies were kept.';return;}
          var reviewed=await U.generationSync.reviewCollision(path,null,current);
          if(!current())return;
          var keep=actionButton('Keep both notes',async function () {
            working=true;keep.disabled=true;close.disabled=true;
            try {
              if(!await U.outline.flushAndCheck())throw Error('Unsaved changes');
              await U.generationSync.reviewCollision(path,reviewed.proof,current);
              history.replaceState(null,'',location.pathname+location.search+'#/home');location.reload();
            } catch(e) {paused(e);} finally {working=false;close.disabled=false;}
          });
          keep.classList.add('sync-rejoin-primary');
          status.textContent='OneDrive keeps its note. This device’s note gets a new ID and can upload on the next Sync.';
          close.before(el('p','OneDrive: '+(reviewed.oneDrive||'Untitled')),el('p','This device: '+(reviewed.device||'Untitled')),keep);
        } catch(e) {paused(e);}
      });
      function updateCollision() {collisionButton.hidden=!U.generationActivation?.enabled||!U.sync.status.generationCollision;}
      updateCollision();box.appendChild(collisionButton);
      var dbxReview = el('section', null, 'stsec sync-devices');
      dbxReview.hidden = true;
      var dbxHeader = el('div', null, 'sync-device-title');
      var dbxLabel = el('div', '', 'note');
      dbxLabel.setAttribute('aria-live','polite');
      var dbxShow = el('button', 'Review items', 'ubtn');
      var dbxItems = el('div', null, 'note');
      dbxShow.type = 'button';
      dbxShow.setAttribute('aria-expanded', 'false');
      dbxItems.hidden = true;
      dbxShow.onclick = function () {
        dbxItems.hidden = !dbxItems.hidden;
        dbxShow.setAttribute('aria-expanded', String(!dbxItems.hidden));
        dbxShow.textContent = dbxItems.hidden ? 'Review items' : 'Hide items';
      };
      dbxHeader.append(el('h3', 'Dropbox review', 'stsechead'), dbxShow);
      dbxReview.append(dbxHeader, dbxLabel, dbxItems);
      box.appendChild(dbxReview);
      var dbxRequest = 0;
      refreshDropboxReview = async function () {
        var seq = ++dbxRequest;
        dbxReview.hidden = true;
        var rows = await U.sync.reviewDropboxCopies().catch(function () { return []; });
        if (seq !== dbxRequest || !dbxReview.isConnected) return;
        dbxItems.replaceChildren();
        if (!rows.length) return;
        dbxLabel.textContent = rows.some(function (item) { return item.saved; }) ?
          'Dropbox copies are still held for review. Nothing was imported or deleted.' :
          rows.length + (rows.length === 1 ? ' item' : ' items') + ' waiting. Nothing imported or deleted.';
        rows.sort(function (a,b) { return a.review.path.localeCompare(b.review.path); }).forEach(function (item) {
          var row = item.review, entry = el('div', null, 'sync-review-entry');
          var line = el('div', null, 'row sync-review-file');
          var status = item.saved ? 'Local copy in OneDrive' : item.terminal === 'conflict' ? 'OneDrive refused the save' :
            item.terminal === 'protocol' ? 'OneDrive reply not verified' :
            item.pending ? 'OneDrive copy not confirmed' : row.reason === 'dropbox-only' ? 'Dropbox only' :
            row.reason === 'device-only' ? 'Kept on this device' : 'OneDrive not verified';
          line.append(el('span', row.path), el('span', status, 'note'));
          entry.append(line);
          if (item.title && (item.version !== null || item.saved)) entry.append(el('div','Local copy: ' + item.title,'note sync-review-copy'));
          if (!item.saved && (item.copy || item.check)) {
            var send = el('button',item.check ? 'Check OneDrive copy' : 'Put my copy in OneDrive','ubtn');
            send.type = 'button';
            send.onclick = async function () {
              send.disabled = true;
              try {
                if (item.check) await U.sync.checkDropboxReviewCopyInOneDrive(row,item.check);
                else {
                  if (!await U.outline.flushAndCheck()) throw Error('Save your edits first.');
                  await U.sync.putDropboxReviewCopyInOneDrive(row,item.copy);
                }
                await refreshDropboxReview();
              } catch (e) {
                await refreshDropboxReview();
                if (e.reviewChanged || e.reviewPending) {
                  dbxLabel.textContent = e.reviewChanged === 'copy' ? 'The local copy changed. Review it again before sending.' :
                    e.reviewChanged === 'attempt' ? 'This OneDrive attempt changed. Nothing was sent.' :
                    e.reviewPending === 'folder' ? 'The OneDrive app folder changed. The original save is still unconfirmed.' :
                    'The previous OneDrive save is still unconfirmed. Nothing was sent again.';
                } else {
                  dbxLabel.textContent = e.kind === 'conflict' ? 'OneDrive refused the save. Nothing was overwritten.' :
                    e.kind === 'protocol' ? 'OneDrive returned an unexpected file. The save was not confirmed.' :
                    'Could not confirm the copy in OneDrive. Check Sync and try again.';
                }
              } finally { send.disabled = false; }
            };
            entry.append(send);
          }
          dbxItems.appendChild(entry);
        });
        dbxReview.hidden = false;
      };
      refreshDropboxReview();
      var devices = el('section', null, 'stsec sync-devices');
      devices.appendChild(el('h3', 'Devices', 'stsechead'));
      var list = el('div', 'Checking devices…', 'note'), deviceNote = el('div', '', 'note');
      var archives = el('div', null, 'sync-device-actions');
      var actions = el('div', null, 'sync-device-actions'), actionNote = el('div', '', 'note');
      deviceNote.hidden = true;
      list.setAttribute('aria-live', 'polite');
      actionNote.setAttribute('role', 'status');
      devices.append(list, actions, deviceNote, actionNote, archives);
      box.appendChild(devices);
      var oldDrive = el('section',null,'stsec sync-devices');oldDrive.hidden=true;
      var compareOld = el('button','Compare old OneDrive','ubtn');compareOld.type='button';
      oldDrive.append(el('h3','Old OneDrive','stsechead'),el('div','Read only. Nothing here is imported or changed.','note'),compareOld);
      box.append(oldDrive);
      function refreshOldDrive(waiting) {
        U.generationRuntime.hasAuthority().catch(function () {return false;}).then(function (active) {
          if(waiting===request&&oldDrive.isConnected)oldDrive.hidden=!active;
        });
      }
      if(U.generationActivation.enabled)oldDrive.after(actionButton('Set up verified OneDrive',async function () {
        if(activationBusy)return;
        activationBusy=true;
        var route=location.href, session=U.data.replaceSession();
        function current() {return location.href===route&&session()&&!document.hidden&&!U.session.changing;}
        async function work(title,fn) {
          var marker=el('p','Close to stop unsent requests.','ptext');
          U.modal.open(title,marker);
          try {return await fn(function () {return current()&&marker.isConnected;});}
          finally {if(marker.isConnected)U.modal.close();}
        }
        try {
          if(await U.generationRuntime.hasAuthority()) {
            await U.generationActivation.recoverCurrent();
            openPop('OneDrive is active. Choose Check device.');return;
          }
          var seed=U.generationSeed, review=await seed.review();
          var confirm=[{label:'Cancel',value:false},{label:'Stage copy',value:true,primary:true}];
          if(!box.isConnected||!current()||!await U.modal.ask('Set up OneDrive','Stage '+review.rows.length+' files? Old OneDrive stays readable.',confirm,false))return;
          var staged, bootstrap=await work('Staging OneDrive',async function (guard) {
            function approved(s) {return guard()&&s.review===review.commit&&s.epoch===review.epoch;}
            staged=await seed.stage(review,approved);return seed.stageCoordinator(review,staged,approved);
          });
          var action=await U.generationActivation.open(bootstrap);
          confirm[1].label='Activate';
          if(!current()||!await U.modal.ask('Use the verified copy','Use this copy for Sync? Later old edits are not imported.',confirm,false))return;
          await work('Activating OneDrive',async function (guard) {
            try {return await action.activate(review,staged,function (p) {
              return guard()&&p.proposal.commit===review.commit&&p.coordinator.id===bootstrap.coordinator.id&&p.frontier.digest===bootstrap.frontier.digest;
            });} catch(e) {if(!guard())throw e;return action.recover();}
          });
          openPop('OneDrive is active. Choose Check device.');
        } catch(e) {if(current())openPop(e.message);} finally {activationBusy=false;}
      }));
      compareOld.onclick=function () {
        var modal=el('dialog',null,'sync-rejoin-dialog sync-old-dialog'), top=el('div',null,'sync-rejoin-dialog-top');
        var title=el('h2','Compare old OneDrive'), close=actionButton('×',function () {modal.close();});
        title.id='ultima-old-onedrive-heading';close.setAttribute('aria-label','Close');modal.setAttribute('aria-labelledby',title.id);
        top.append(title,close);
        var status=el('div','Checking old OneDrive and the saved baseline…','note');status.setAttribute('role','status');
        modal.append(top,el('p','Compare old OneDrive with the copy saved when the new workspace was set up. Nothing is imported, restored or changed.','note'),status);
        document.body.append(modal);modal.showModal();
        modal.addEventListener('close',function () {modal.remove();if(compareOld.isConnected)compareOld.focus();},{once:true});
        U.generationLegacyReview.review().then(function (result) {
          if(!modal.isConnected)return;
          status.textContent=result.changes.length?result.changes.length+(result.changes.length===1?' file differs':' files differ')+' from the saved baseline.':'No differences from the saved baseline.';
          var baseline=new Map(result.baseline.map(function (row) {return [row.path.toLowerCase(),row.path];}));
          var saved=el('details'), more=el('summary','Other saved baseline files');saved.append(more);
          function entry(path,description,legacy,prior,host) {
            var section=el('div',null,'sync-review-entry'), line=el('div',null,'row sync-review-file');
            line.append(el('strong',path,'sync-old-path'),el('span',description,'note'));section.append(line);host.append(section);
            function copy(label,selected,kind) {
              var readout=el('div','','note');readout.setAttribute('aria-live','polite');
              var button=actionButton(label,async function () {
                button.disabled=true;readout.replaceChildren();readout.textContent='Checking copy…';
                try {
                  var bytes=await U.generationLegacyReview.readSelected(result,selected,kind);
                  if(!modal.isConnected)return;
                  if(/\.webm$/i.test(selected)) {
                    var href=URL.createObjectURL(new Blob([bytes],{type:'audio/webm'})), link=el('a','Download recording');
                    link.href=href;link.download=selected.split('/').pop();readout.replaceChildren(link);
                    modal.addEventListener('close',function () {URL.revokeObjectURL(href);},{once:true});
                  } else {
                    var text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
                    readout.replaceChildren(el('pre',text,'sync-old-copy'));
                  }
                }catch(e) {readout.textContent='Could not verify this copy. Close and check again.';}
                finally {button.disabled=false;}
              });
              section.append(button,readout);
            }
            if(legacy)copy('View old OneDrive copy',path,'legacy');
            if(prior)copy('View saved baseline',prior,'baseline');
          }
          result.changes.forEach(function (row) {
            var k=row.path.toLowerCase();
            entry(row.path,row.kind==='legacy-edited'?'Changed in old OneDrive':row.kind==='legacy-added'?'Added in old OneDrive':'Missing from old OneDrive',
              row.kind!=='legacy-missing',baseline.get(k),modal);baseline.delete(k);
          });
          baseline.forEach(function (path) {entry(path,'Saved at cutover',false,path,saved);});
          if(baseline.size)modal.append(saved);
        }).catch(function () {status.textContent='Could not verify the old OneDrive copies. Close and check again.';});
      };
      var request = 0, selected = null, busy = false, deactivationReport = null, joinReview = null;
      var returning=null, selection=new Map(), chosen=null, checkFailed=false, generationPaused=false, pendingReturn=false;
      function actionButton(text, fn) {
        var button = el('button', text, 'ubtn');
        button.type = 'button'; button.onclick = fn;
        return button;
      }
      async function deviceAction(fn, confirmed) {
        if (busy) return;
        busy = true;
        deactivationReport = null;
        actionNote.textContent = '';
        drawActions();
        try {
          if (!generationPaused&&!await U.outline.flushAndCheck()) { actionNote.textContent = 'Retry unsaved changes before changing device registration.'; return; }
          var result = await fn();
          selected = null;
          if (result?.reload||result?.self) {location.reload();return;}
          if(result?.generation) {actionNote.textContent='Device deactivated. Its files and sign-in stayed on that device.';return;}
          if (confirmed) { joinReview = null; actionNote.textContent = confirmed; U.record.stopPlay(); U.refresh(); }
          else { deactivationReport = result; actionNote.textContent = 'Checking devices on OneDrive…'; }
        } catch (e) {
          selected = null; joinReview = null;
          actionNote.textContent = e.kind === 'device-hold' ? e.message : e.kind === 'conflict' ?
            'The device record changed. Check the list and try again.' : 'Could not confirm the device change on OneDrive. Check the list before retrying.';
        } finally { busy = false; refreshDevices(); }
      }
      function localCount(files, recordings) {
        return files + (files === 1 ? ' file' : ' files') + ', ' + recordings + (recordings === 1 ? ' queued recording' : ' queued recordings');
      }
      function cardTime(card) {
        var at = card.lastOk && new Date(card.lastOk);
        return at ? 'Last sync: ' + odDate.format(at) + ', ' + odTime.format(at) : 'No successful sync yet.';
      }
      function chooseStep() {
        var step=chosen ? 3 : returning ? 2 : 1;
        var steps=el('div',null,'sync-rejoin-steps');
        ['Check','Compare','Rejoin'].forEach(function (label,i) {
          var n=i+1, tile=el('span',n+' '+label,'sync-rejoin-step'+(step===n?' current':n<step?' done':''));
          if(step===n) tile.setAttribute('aria-current','step');
          steps.append(tile);
        });
        actions.append(steps);
        function heading(text) { actions.append(el('h4',text,'sync-rejoin-heading')); }
        function primary(text,fn) { var b=actionButton(text,fn); b.classList.add('sync-rejoin-primary'); actions.append(b); return b; }
        async function runCheck() {
          busy=true; checkFailed=false; returning=null; chosen=null; selection.clear(); drawActions();
          try {
            if (!generationPaused&&!await U.outline.flushAndCheck()) throw Error('Unsaved notes');
            returning=await U.devices.reviewReturning();
            if (!returning.rows.length && !returning.files && !returning.recordings) chosen=await U.devices.confirmReturning(returning.id,[],'notes');
          } catch(e) {
            try {
              var earlier=await U.devices.checkNewDevice();
              if (earlier.pending) joinReview=earlier;
              else checkFailed=true;
            } catch (ignored) { checkFailed=true; }
          } finally { busy=false; drawActions(); }
        }
        if (step===1) {
          heading('Old, untrusted device');
          actions.append(el('div',checkFailed?'Check failed. Download only.':'Download only. Uploads blocked.',checkFailed?'note sync-rejoin-error':'note'));
          primary(checkFailed?'Check again':'Check device',runCheck);
          return;
        }
        if (step===3) {
          heading('Ready to rejoin');
          var restored=chosen.choices.filter(function (r) {return r.action==='restore' || r.action==='restore-new';}).length;
          var deleted=chosen.choices.length-restored;
          if (chosen.mode==='cloud') {
            actions.append(el('div','Replace all local app data with OneDrive.','note'));
            actions.append(el('div',localCount(chosen.files,chosen.recordings)+' go to this device’s Recycle Bin.','note'));
          } else {
            actions.append(el('div',deleted+' to delete locally · '+restored+' to restore','note'));
            chosen.choices.forEach(function (r) {
              var entry=el('div',null,'sync-review-entry'), row=el('div',null,'row sync-review-file');
              row.append(el('strong',r.title),el('span',r.action==='restore'?'Restore':r.action==='restore-new'?'Restore as new note':'Delete Local','note'));
              entry.append(row);actions.append(entry);
            });
            if (restored) actions.append(el('div','Restores upload on the first sync.','note'));
          }
          primary('Rejoin device',function () {
            var id=returning.id, mode=chosen.mode, plan=mode==='cloud'?[]:Array.from(selection);
            returning=null; chosen=null; selection.clear();
            deviceAction(function () {return U.devices.rejoinReturning(id,plan,mode);},'The first OneDrive download is complete.');
          });
          actions.append(actionButton('Back',function () {chosen=null;drawActions();}));
          return;
        }
        heading('Compare');
        var modes=el('div',null,'sync-rejoin-modes');
        var wipe=actionButton('Delete all local and use cloud version',function () {confirmMode('cloud');});
        wipe.classList.add('sync-rejoin-wipe'); modes.append(wipe);
        var compare=actionButton('Compare Data',showCompare);
        compare.classList.add('sync-rejoin-primary');modes.append(compare);actions.append(modes);
        async function confirmMode(mode) {
          busy=true;drawActions();
          try { chosen=await U.devices.confirmReturning(returning.id,mode==='cloud'?[]:Array.from(selection),mode); }
          catch (e) { returning=null;chosen=null;selection.clear();checkFailed=true; }
          finally {busy=false;drawActions();}
        }
        function showCompare() {
          var modal=el('dialog',null,'sync-rejoin-dialog'), top=el('div',null,'sync-rejoin-dialog-top');
          var title=el('h2','Compare Data'), close=actionButton('×',function () {modal.close();});
          title.id='ultima-compare-data-heading';modal.setAttribute('aria-labelledby',title.id);close.setAttribute('aria-label','Close');
          top.append(title,close);modal.append(top);
          modal.append(el('div',returning.rows.length+(returning.rows.length===1?' note needs a choice.':' notes need a choice.'),'note'));
          var done=actionButton('Done',function () {modal.close();confirmMode('notes');});done.classList.add('sync-rejoin-primary');
          returning.rows.forEach(function (r) {
            var entry=el('div',null,'sync-review-entry'), line=el('div',null,'row sync-review-file');
            var status=r.state==='different'?'Different':r.state==='held'?'Could not verify':'Device only';
            line.append(el('strong',r.title),el('span',status,'note'));entry.append(line);
            if(r.state==='different') {
              entry.append(el('div','Device: '+r.title,'note'),el('div','OneDrive: '+r.cloudTitle,'note'));
              if(r.detail)entry.append(el('div',r.detail,'note'));
            }
            var buttons=el('div',null,'sync-rejoin-choices');
            var restore=r.state==='local'?['restore-new','Restore as new note']:['restore','Restore'];
            [['delete-local','Delete Local'],restore].forEach(function (choice) {
              var b=actionButton(choice[1],function () {
                selection.set(r.key,choice[0]);
                buttons.querySelectorAll('button').forEach(function (btn) {btn.setAttribute('aria-pressed',String(btn===b));});
                done.disabled=selection.size!==returning.rows.length;
              });
              b.disabled=!r.choices.includes(choice[0]);b.setAttribute('aria-pressed',String(selection.get(r.key)===choice[0]));
              buttons.append(b);
            });
            entry.append(buttons);
            if (!r.choices.includes(restore[0])) entry.append(el('div','Restore could not be verified.','note'));
            modal.append(entry);
          });
          done.disabled=selection.size!==returning.rows.length;
          modal.append(done);document.body.append(modal);
          modal.addEventListener('close',function () {modal.remove();if(compare.isConnected)compare.focus();},{once:true});
          modal.showModal();
        }
      }
      function drawActions() {
        actions.replaceChildren();
        if (busy) { actions.appendChild(el('div', 'Checking device registration…', 'note')); return; }
        if(U.generationRuntime.selected()&&!U.generationActivation?.enabled)return;
        if(generationPaused) {
          if(pendingReturn) {
            actions.append(el('div','The checked workspace and note choices are saved on this device.','note'),actionButton('Finish pending Rejoin',function () {deviceAction(U.devices.recoverGenerationReturn); }));
          } else chooseStep();
          return;
        }
        if (selected) {
          var target = selected;
          actions.appendChild(el('div', target.thisDevice ? 'Deactivate this device?' : 'Deactivate this ' + target.label.toLowerCase() + '?', 'sync-device-question'));
          if (!target.thisDevice) actions.appendChild(el('div', cardTime(target), 'note'));
          actions.appendChild(el('div',target.generation?'Verified OneDrive Sync will stop on that device. Its files and sign-in stay. It must check and rejoin before uploading again.':'Its sync record will be removed. Files and sign-in stay on the device. Older app versions may still sync.', 'note'));
          var confirm = actionButton('Deactivate device', function () { deviceAction(async function () {
            if(!target.generation)return U.devices.deactivate(target.id,target.rev);
            return Object.assign({generation:true},await U.devices.deactivateGeneration(target));
          }); });
          var cancel = actionButton('Cancel', function () { selected = null; drawActions(); refreshDevices(); });
          actions.append(confirm, cancel);
        } else if(U.generationRuntime.selected())return;
        else if (joinReview) {
          actions.appendChild(el('div', 'Start again from OneDrive?', 'sync-device-question'));
          actions.appendChild(el('div', joinReview.hasOld ?
            'This will move your previous workspace (' + localCount(joinReview.files,joinReview.recordings) + ', and any saved drafts) to a Recycle Bin on this device. It will not be synced or backed up.' :
            joinReview.pending ? 'Finish the first OneDrive download. Upload is still paused.' :
            'OneDrive will supply the first download. No existing device files will be uploaded.', 'note'));
          actions.append(actionButton('Start from OneDrive', function () {
            deviceAction(function () { return U.devices.rejoin(); }, 'The first OneDrive download is complete. Choose Sync now to resume normal sync.');
          }), actionButton('Cancel', function () { joinReview = null; drawActions(); }));
        } else if (U.devices.paused() || U.devices.needsReview()) chooseStep();
      }
      function refreshDevices() {
        updateCollision();updateWeekly();
        var waiting = ++request;
        refreshOldDrive(waiting);
        drawActions();
        var opened=localStorage.getItem(U.workspaceChoice)!==null;
        if(!opened)U.devices.inspectMembership().then(function () { if (waiting === request && actions.isConnected) drawActions(); });
        var preserved=U.legacyStore.localArchives().then(function (rows) {return rows.map(function (row) {return {row:row,read:U.legacyStore.localArchive};});});
        var generationArchives=opened?U.generationRuntime.archives().then(function (rows) {return rows.map(function (row) {return {row:row,read:U.generationRuntime.archives};});}):Promise.resolve([]);
        Promise.all([preserved,generationArchives.catch(function () {return null;})]).then(function (lists) {
          var rows=lists.filter(Boolean).flat(), partial=!lists[1];
          if (waiting !== request || !archives.isConnected) return;
          archives.replaceChildren();
          if (!rows.length&&!partial) return;
          archives.append(el('strong', 'Device-only Recycle Bin'), el('div', 'Old workspaces are kept in this browser, separate from sync and ordinary backups. Sign in to the original OneDrive account to open them.', 'note'));
          if(partial)archives.append(el('div','Could not read the selected OneDrive workspace’s device-only copies.','note'));
          rows.sort(function (a,b) { return b.row.created-a.row.created; }).forEach(function (entry) {
            var row=entry.row;
            archives.append(el('div', odDate.format(new Date(row.created)) + ': ' + localCount(row.counts.files,row.counts.queue), 'note'));
            archives.append(actionButton('Download local copy', async function () {
              try {
                var data = await entry.read(row.id);
                if (!data.length) throw Error('Local archive could not be read.');
                var href = URL.createObjectURL(new Blob([JSON.stringify({format:'ultima-device-local-archive',version:1,entries:data})], {type:'application/json'}));
                var link = el('a'); link.href = href; link.download = 'Ultima-local-archive-' + row.id + '.json';
                link.click(); setTimeout(function () { URL.revokeObjectURL(href); }, 5000);
              } catch (e) { actionNote.textContent = 'Could not download the local copy. Nothing was removed.'; }
            }));
          });
        }).catch(function () { if (waiting === request && archives.isConnected) archives.textContent = 'Could not read the device-only Recycle Bin.'; });
        deviceNote.textContent = U.devices.note();
        deviceNote.hidden = !deviceNote.textContent;
        if(opened&&U.generationActivation?.enabled)U.generationRuntime.open().then(async function (r) {
          if(waiting!==request||!actions.isConnected)return;
          generationPaused=r.state==='paused';
          pendingReturn=generationPaused&&await U.generationRuntime.returnPending().catch(function () {return false;});
          if(waiting!==request||!actions.isConnected)return;
          if(generationPaused) {
            list.textContent='This device is deactivated. Its local files and recordings were kept.';
            deviceNote.hidden=true;
          } else if(!U.store.workspaceCurrent())list.textContent='Reload to verify the new workspace.';
          drawActions();
        }).catch(function () {if(waiting===request&&list.isConnected&&!U.store.workspaceCurrent())list.textContent='Reload to verify the new workspace.';});
        if(opened&&!U.store.workspaceCurrent()) {list.textContent=U.generationActivation?.enabled?'Checking the verified OneDrive workspace…':'Reload to verify the new workspace.';return;}
        U.devices.list().then(function (cards) {
          if (!list.isConnected || waiting !== request || box.dataset.tab !== 'sync') return;
          list.textContent = cards === null ? 'Could not verify devices on OneDrive.' : cards.length ? '' : 'No active devices.';
          if (deactivationReport) {
            if (!cards || !deactivationReport.verifyScope()) actionNote.textContent = 'Could not confirm deactivation in the current OneDrive device list.';
            else actionNote.textContent = cards.some(function (card) { return card.id === deactivationReport.id; }) ?
              deactivationReport.returned : deactivationReport.message;
          }
          if (!cards) return;
          var canManage = cards.some(function (card) { return card.thisDevice; });
          cards.forEach(function (card) {
            var row = el('div', null, 'sync-device');
            var heading = el('div', null, 'sync-device-title');
            heading.appendChild(el('strong', card.label));
            if (card.thisDevice) heading.appendChild(el('span', 'This device', 'sync-device-own'));
            if (canManage && (card.generation?U.generationActivation?.enabled:!U.devices.paused() || card.thisDevice && U.devices.pauseMatchesCard())) {
              var deactivate = actionButton('Deactivate', function () {
                if (busy) return;
                selected = card;
                deactivationReport = null;
                actionNote.textContent = '';
                drawActions();
                actions.querySelector('button').focus();
              });
              deactivate.setAttribute('aria-label', card.thisDevice ? 'Deactivate this device' : 'Deactivate ' + card.label.toLowerCase() + ', ' + cardTime(card));
              heading.appendChild(deactivate);
            }
            row.appendChild(heading);
            if (card.joined !== null) row.appendChild(el('div', 'Joined: ' + odDate.format(new Date(card.joined)), 'note'));
            row.appendChild(el('div', cardTime(card), 'note'));
            list.appendChild(row);
          });
        });
      }
      refreshDevicePanel = refreshDevices;
      refreshDevices();

      /* Files waiting for the user's choice. Only visible when there are any. */
      reviewRow = el('div', null, 'row');
      reviewRow.appendChild(el('span', 'Files waiting for your choice'));
      var rb = el('button', 'Review');
      rb.type = 'button';
      rb.onclick = async function () {
        U.modal.close();
        try {
          var reviewed = await U.sync.review(true);
          if (reviewed === 0 && !U.modal.isOpen()) await U.modal.ask('No conflicts to review',
            'No connected files currently need a choice.', [{ label: 'Back to Sync', value: true, primary: true }], true);
        } catch (e) {
          if (!U.modal.isOpen()) await U.modal.ask('Could not review conflicts', 'Try again from Sync settings.', [{ label: 'Back to Sync', value: true, primary: true }], true);
        } finally { if (!U.modal.isOpen() && U.session.signedIn() && !U.session.changing) openSettings('sync'); }
      };
      reviewRow.appendChild(rb);
      reviewRow.hidden = !U.sync.status.conflicts;
      box.appendChild(reviewRow);

      /* A paused store (different account, empty folder, mass deletion) waits for a decision. */
      guardRow = el('div', null, 'row');
      guardRow.appendChild(el('span', 'Paused store needs your decision'));
      var grb = el('button', 'Review');
      grb.type = 'button';
      grb.onclick = function () { reviewGuardsFromSettings('sync'); };
      guardRow.appendChild(grb);
      guardRow.hidden = !U.sync.status.guards.length;
      box.appendChild(guardRow);

      cb.onchange = function () {
        localStorage.setItem(SY, cb.checked ? '1' : '0');
        num.disabled = unit.disabled = !cb.checked;
        schedule();
      };
      function apply() {
        var v = Math.round((+num.value || 0) * (+unit.value));
        if (!isFinite(v) || v < 10) v = 10;
        localStorage.setItem(SS, String(v));
        if (v % 60 === 0) { num.value = String(v / 60); unit.value = '60'; }
        else { num.value = String(v); unit.value = '1'; }
        schedule();
      }
      num.onchange = apply;
      unit.onchange = apply;
      if (U.session.active().length > 1) {
        var vr = el('div', null, 'row'), vl = el('div'), vn = el('div', 'Check that both stores match this device', 'note');
        vl.appendChild(el('span', 'Check copy'));
        vl.appendChild(vn);
        vr.appendChild(vl);
        var vb = el('button', 'Check');
        vb.type = 'button';
        vb.onclick = async function () {
          vb.disabled = true;
          vn.textContent = 'Checking';
          var res = await U.sync.verify();
          vn.textContent = res.map(function (o) {
            if (o.error) return o.name + ': could not check (' + o.error + ')';
            var bad = o.missing + o.differ;
            return o.name + ': ' + o.ok + ' of ' + o.total + ' match' + (bad ? ', ' + o.missing + ' missing, ' + o.differ + ' different' : '') +
              (o.waiting ? ', ' + o.waiting + ' waiting' : '') + (o.extra ? ', ' + o.extra + ' only there' : '');
          }).join('. ');
          vb.disabled = false;
        };
        vr.appendChild(vb);
        box.appendChild(vr);
      }
    }
  }, {
    id: 'view', title: 'View', build: function (box) {
      var row = el('div', null, 'row');
      row.appendChild(el('span', 'Zoom'));
      var ctl = zoomCtl(function () { enterZoom(); });
      row.appendChild(ctl.node);
      box.appendChild(row);
      box.appendChild(el('div', 'Saved on this device only, with the theme. Tap + or - to see the page behind; tap an empty spot to go back.', 'note'));
      /* Home tabs and the shortcut dial share the cloud-backed Home settings. */
      if (U.home) U.home.load().then(function () {
        if (box.firstChild !== row) return;
        function redraw() { openSettings('view'); }
        U.home.settingsBuild(box, redraw);
        U.home.shortcutSettings(box, redraw);
      }, function () {});
    }
  }, {
    id: 'backup', title: 'Backup', build: function (box) {
      var storage = el('div', 'Persistent storage: checking…', 'note');
      box.appendChild(storage);
      U.store.persistenceStatus().then(function (granted) {
        var label = granted === true ? 'on. Manual clearing still removes local data.'
          : granted === false ? 'off.' : 'status unavailable.';
        storage.textContent = 'Persistent storage: ' + label;
      });
      if (U.backup) { U.backup.settingsBuild(box, function () { openSettings('backup'); }); return; }
      var status = el('div', 'Loading Backup…', 'note'); status.setAttribute('role', 'status'); box.appendChild(status);
      U.loadBackup(false).then(function (backup) {
        if (!status.isConnected) return;
        status.remove(); backup.settingsBuild(box, function () { openSettings('backup'); });
      }).catch(function () {
        if (!status.isConnected) return;
        status.textContent = 'Backup could not load. ';
        var retry = el('button', 'Try Backup again'); retry.type = 'button';
        retry.onclick = function () { openSettings('backup'); }; status.appendChild(retry);
      });
    }
  }, {
    id: 'bin', title: 'Delete', build: function (box) { U.bin.build(box, function () { openSettings('bin'); }); }
  }, {
    id: 'download', title: 'Download', build: buildDownloads
  }];

  var lastTab = 'login';
  function openSettings(tab) {
    var body = el('div', null, 'stbody'), tabs = el('div', null, 'stabs'), pane = el('div', null, 'spane');
    function show(st) {
      lastTab = st.id;
      stEl = null;
      refreshDropboxReview = null;
      refreshDevicePanel = null;
      reviewRow = null;
      guardRow = null;
      Array.prototype.forEach.call(tabs.children, function (b) {
        var on = b.getAttribute('data-tab') === st.id;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      pane.dataset.tab = st.id;
      pane.textContent = '';
      st.build(pane);
    }
    SETTINGS.forEach(function (st) {
      var b = el('button', null, 'stab');
      var symbol = { login: 'user', sync: 'sync', view: 'sliders', backup: 'backup', bin: 'trash', download: 'download' };
      b.append(U.fields.svg(symbol[st.id]), el('span', st.title));
      b.type = 'button';
      b.setAttribute('data-tab', st.id);
      b.onclick = function () { show(st); };
      tabs.appendChild(b);
    });
    body.appendChild(tabs);
    body.appendChild(pane);
    U.modal.open('Settings', body, { cls: 'st', onClose: exitZoom });
    show(SETTINGS.filter(function (st) { return st.id === (tab || lastTab); })[0] || SETTINGS[0]);
  }

  /* Menu */
  function ibtn(label, node) {
    var b = el('button', null, 'ib');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.appendChild(node);
    return b;
  }

  /* Menu footer: last sync on the left; Theme and Settings on the right. */
  function menuBar(withSettings) {
    var bar = el('div', null, 'mbar');
    if (withSettings) {
      bar.appendChild(el('span', U.sync.presentStatus().compact, 'mlast'));
    }
    var themes = window.UltimaTheme, tb = ibtn('Theme', U.fields.svg(themes.current().icon));
    function describeTheme() {
      tb.title = 'Theme: ' + themes.current().name;
      tb.setAttribute('aria-description', 'Current theme: ' + themes.current().name);
    }
    describeTheme();
    tb.onclick = function (e) {
      e.stopPropagation();
      tb.replaceChildren(U.fields.svg(themes.next().icon));
      describeTheme();
    };
    tb.classList.add('first');
    bar.appendChild(tb);
    if (withSettings) {
      var gb = ibtn('Settings', U.fields.svg('gear'));
      gb.onclick = function () { closePop(); openSettings(); };
      bar.appendChild(gb);
    }
    return bar;
  }

  function openPop(err) {
    pop.textContent = '';
    var act = U.session.active();
    if (err) {
      var m = el('span', err);
      m.id = 'msg';
      m.setAttribute('role', 'alert');
      pop.appendChild(m);
    }
    if (act.length) {
      var cl = el('div', null, 'mclouds');
      U.remotes.forEach(function (r) {
        var on = r.auth.signedIn(), av = el('div', null, 'av' + (on ? '' : ' off'));
        av.appendChild(U.fields.svg(r.id === 'od' ? 'onedrive' : 'dropbox'));
        av.setAttribute('role', 'img');
        av.setAttribute('aria-label', r.name + (on ? ': connected' : ': not connected'));
        av.title = av.getAttribute('aria-label');
        if (r.id === 'od') odBadge = av;
        cl.appendChild(av);
      });
      pop.appendChild(cl);
      if (U.odAuth.signedIn()) pop.appendChild(makeOdNote());
      pop.appendChild(menuBar(true));
    } else {
      pop.appendChild(menuBar(false));
      U.remotes.forEach(function (r) {
        var c = el('button', 'Continue with ' + r.name);
        c.type = 'button';
        c.onclick = function () { c.disabled = true; U.session.login(r.id); };
        pop.appendChild(c);
      });
    }
    if (pop.hidden) releasePopLayer = U.layers.push(closePop, { isOpen: function () { return !pop.hidden; } });
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    updateOneDrive();
  }

  /* Log out (warns when edits have not reached a store) */
  function withSyncLock(fn) {
    return navigator.locks && navigator.locks.request ? navigator.locks.request('ultima.sync', fn) : fn();
  }

  /* Disconnect a provider without clearing device data or racing a sync acknowledgement. */
  async function disconnect(r) {
    if (U.session.active().length <= 1) { U.modal.close(); logout(); return; }
    if (U.session.changing) return;
    if(localStorage.getItem(U.workspaceChoice)!==null) {
      await U.modal.ask('Cloud account kept connected','This workspace cannot safely change accounts yet. Nothing was changed.',[{label:'OK',value:true}],true);return;
    }
    U.session.changing = true;
    stopWatcher();
    var originalIdentity = JSON.stringify(r.auth.identity());
    try {
      await U.sync.running;
      await U.audio.idle();
      for (;;) {
        var reviewed = await U.sync.pendingFor(r.id);
        if (reviewed.edits || reviewed.deletes) {
          U.modal.close();
          var choice = await U.modal.ask('Disconnect ' + r.name + '?',
            reviewed.edits + ' edit(s) and ' + reviewed.deletes + ' permanent deletion(s) have not reached ' + r.name + '. ' +
            'Local edits stay here. Pending deletions can retry when this same account reconnects.',
            [{ label: 'Stay connected', value: false, primary: true }, { label: 'Disconnect', value: true }], false);
          if (!choice) { openSettings('login'); return; }
        }
        var done = await withSyncLock(async function () {
          if (!r.auth.signedIn() || JSON.stringify(r.auth.identity()) !== originalIdentity) throw new Error('The connected account changed.');
          var current = await U.sync.pendingFor(r.id);
          if (current.key !== reviewed.key) return false;
          await U.cloudUI.clear(r.id).catch(function () {});
          await U.session.logout(r.id);
          await U.sync.forget(r.id);
          return true;
        });
        if (done) break;
      }
      paint(); openSettings();
    } catch (e) {
      paint(); U.refresh();
      await U.modal.ask('Could not finish disconnecting', 'Check which accounts are connected in Settings.', [{ label: 'OK', value: true }], true);
    } finally { U.session.changing = false; schedule(); }
  }

  async function logout() {
    if (U.session.changing) return;
    if(localStorage.getItem(U.workspaceChoice)!==null) {
      await U.modal.ask('Cloud account kept connected','This workspace cannot safely change accounts yet. Nothing was changed.',[{label:'OK',value:true}],true);return;
    }
    U.session.changing = true;
    stopWatcher();
    closePop();
    try {
      var rootView = document.getElementById('view');
      var active = document.activeElement;
      if (active && active.blur) active.blur();
      if (rootView) rootView.inert = true;
      if (!await U.outline.flushAndCheck()) {
        await U.modal.ask('Changes are not saved', 'Retry the unsaved changes before logging out.', [{ label: 'Stay logged in', value: true, primary: true }], true);
        return;
      }
      if (U.record.isBusy()) {
        await U.modal.ask('Finish your recording first', 'Stop the recording before you log out.', [{ label: 'OK', value: true }], true);
        return;
      }
      await U.sync.running;
      await U.audio.idle();
      var state = await U.store.logoutState();
      for (;;) {
        if (state.imported) {
          var backupChoice = await U.modal.ask('Download imported recordings before logging out?',
            state.imported + (state.imported === 1 ? ' imported recording copy is' : ' imported recording copies are') +
              ' only on this device. Logging out removes these copies. Download keeps you signed in so you can check the ZIP first.',
            [{ label: 'Stay logged in', value: 'stay' }, { label: 'Download and stay logged in', value: 'download', primary: true },
             { label: 'Log out without downloading copies', value: 'out' }], 'stay');
          if (backupChoice === 'download') {
            try { await (await U.loadBackup(true)).downloadImportedAudio(); }
            catch (e) {
              await U.modal.ask('Download failed', String(e && e.message || e) + ' You are still signed in.',
                [{ label: 'OK', value: true, primary: true }], true);
            }
            return;
          }
          if (backupChoice !== 'out') return;
        }
        if (state.edits || state.recordings || state.drafts) {
          var waiting = 'Waiting to sync: ' + state.edits + ' edit(s) and ' + state.recordings + ' recording(s).';
          var recovery = state.drafts ? ' Unsaved recovery copies will also be removed.' : '';
          var answer = await U.modal.ask('Log out',
            waiting + ' Logging out removes the local copies.' + recovery,
            [{ label: 'Stay logged in', value: 'stay', primary: true }, { label: 'Log out anyway', value: 'out' }], 'stay');
          if (answer !== 'out') return;
        }
        state = await withSyncLock(async function () {
          var result = await U.store.logoutState(state.key);
          if (result.cleared) {
            U.sync.stop(); U.record.stopPlay();
            U.tasksHub.clearAccountSource();
            U.searchCore.clearHistory();
            await U.session.logout();
            await U.outline.finishRecoveryLogout();
            await U.cloudUI.clear();
          }
          return result;
        });
        if (state.cleared) { paint(); U.refresh(); return; }
      }
    } catch (e) {
      paint(); U.refresh();
      await U.modal.ask('Could not finish logging out', 'Check your sign-in and try again. Ultima cannot confirm that local storage was cleared.', [{ label: 'OK', value: true }], true);
    } finally {
      if (rootView) rootView.inert = false;
      U.session.changing = false;
      U.outline.syncRecovery(true);
      schedule();
    }
  }

  /* Sync timer */
  var timer = null;
  function syncOn() { return !U.session.changing && syncPrefOn() && U.session.signedIn(); }

  /* The one entry point used by the timer, by edits, and by the conflict dialog. */
  U.runSync = function (manual) {
    if (!U.store.workspaceCurrent() || U.session.changing || !U.session.signedIn() || document.hidden || !navigator.onLine || (manual !== true && !syncPrefOn())) return Promise.resolve();
    if(U.generationRuntime.selected())return U.sync.run(manual);
    return U.sync.run(manual).then(function () {
      if (U.sync.status.deviceHeld) return;
      /* A store paused by this cycle asks for its decision now, outside the sync lock.
         It is asked once per app open; Settings keeps the Review button after that. */
      return U.sync.reviewGuards(false);
    }).then(function () {
      if (!U.sync.status.deviceHeld && (manual === true || syncPrefOn())) return U.audio.flush();
    }).then(function () {
      if (U.sync.status.deviceHeld) return;
      if (U.backup) return U.backup.confirmSnapshotRotation();
      return U.store.getMeta('backup.rotation').then(function (pending) {
        if (pending) return U.loadBackup(false).then(function (backup) { return backup.confirmSnapshotRotation(); });
      });
    }).catch(function (e) { console.error(e); });
  };

  function tick() { if (syncOn()) U.runSync(); }

  function schedule() {
    if (timer) { clearInterval(timer); timer = null; }
    stopWatcher();
    if (syncOn()) { timer = setInterval(tick, secs() * 1000); tick(); watchDbx(); }
  }

  document.addEventListener('visibilitychange', function () { if (document.hidden) stopWatcher(); else { tick(); watchDbx(); } });
  addEventListener('offline', stopWatcher);
  addEventListener('online', function () { tick(); watchDbx(); });
  document.addEventListener('visibilitychange', updateOneDrive);
  addEventListener('pageshow', paint);
  addEventListener('storage', function (e) {
    if (e.storageArea !== localStorage) return;
    if ((e.key === U.store.workspaceKey || e.key === U.workspaceChoice) && !U.store.workspaceCurrent()) {
      clearTimeout(timer);
      stopWatcher();
      U.record.stopPlay();
      if (!document.getElementById('workspace-outdated')) {
        var notice = el('div',null,'upd'), reload = el('button','Reload Ultima');
        notice.id='workspace-outdated'; notice.setAttribute('role','alert');
        notice.append(el('span','This tab shows the previous workspace and can no longer save or sync. Copy any unsaved text you want to keep before reloading.'),reload);
        reload.type='button'; reload.onclick=function () { location.reload(); };
        document.body.appendChild(notice);
      }
      return;
    }
    if (e.key === SY || e.key === SS) { schedule(); return; }
    if (U.searchCore.isHistoryReset(e.key)) {
      U.searchCore.clearQueryHere(); U.tasksHub.reloadFilter(); U.refresh(); return;
    }
    if (e.key && e.key !== 'ultima.dbx.token' && e.key !== 'ultima.od.token') return;
    if (refreshDevicePanel && stEl && stEl.isConnected) refreshDevicePanel();
    if (refreshDropboxReview) refreshDropboxReview();
    paint();
    if (!pop.hidden && (!e.key || !e.oldValue || !e.newValue)) openPop();
    if (!e.newValue) { schedule(); U.refresh(); }
  });

  /* Status changes drive the wave ring, the Settings note and the Review row. */
  U.sync.onChange(function (s) {
    var summary = U.sync.presentStatus(s);
    if (summary.syncing) waveStart(); else waveStop();
    updateOneDrive();
    if (stEl) stEl.textContent = summary.settings;
    if (refreshDropboxReview && !summary.syncing) refreshDropboxReview();
    if (refreshDevicePanel && stEl && stEl.isConnected && !summary.syncing && (s.phase === 'idle' || s.kind === 'device-hold')) refreshDevicePanel();
    if (reviewRow) reviewRow.hidden = !summary.needsReview;
    if (guardRow) guardRow.hidden = !summary.hasPausedStores;
  });

  /* Menu events */
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (pop.hidden) openPop(); else closePop();
  });
  document.addEventListener('click', function (e) { if (!pop.contains(e.target)) closePop(); });
  document.getElementById('tagsbtn').addEventListener('click', function () { U.go('tags'); });
  document.getElementById('homebtn').addEventListener('click', function () { U.go('home'); });
  document.getElementById('tasksbtn').addEventListener('click', function () { U.go('tasks'); });
  document.getElementById('graphbtn').addEventListener('click', function () {
    var current = location.hash, from = /^#\/(?:p|h|t)\/[\w-]+$/.test(current) ? current.slice(2) : null;
    U.go('graph', {graphOrigin:from});
  });
  document.getElementById('searchbtn').addEventListener('click', function () { U.go('search'); });

  /* Touch pull at the top of the main scroller saves, syncs and redraws. It never reloads the page. */
  (function () {
    var view = document.getElementById('view');
    if (!view || !('ontouchstart' in window)) return;
    /* Only Home and the tag pages refresh this way (his call, Dec 9); Graph, Search, Bin and item pages do not. */
    function allowed() { var c = U.current || 'home'; return c === 'home' || c === 'tags' || c.slice(0, 2) === 't/'; }
    var THRESH = 70, MAXY = 64;
    var bar = el('div', null, ''); bar.id = 'ptr';
    bar.setAttribute('aria-live', 'polite');
    var circ = el('span', null, 'ptrc');
    circ.appendChild(U.fields.svg('down'));
    circ.appendChild(el('span', null, 'ptrspin'));
    bar.appendChild(circ);
    document.body.appendChild(bar);
    var tracking = false, startY = 0, dy = 0, firing = false;
    function show(y) { bar.style.transform = 'translate(-50%,' + (y - 52) + 'px)'; }
    function hide() { bar.style.transform = ''; bar.classList.remove('ready'); }
    view.addEventListener('touchstart', function (e) {
      if (firing || !allowed() || e.touches.length !== 1 || view.scrollTop > 0) return;
      tracking = true; startY = e.touches[0].clientY; dy = 0;
    }, { passive: true });
    view.addEventListener('touchmove', function (e) {
      if (!tracking || firing) return;
      dy = e.touches[0].clientY - startY;
      if (view.scrollTop > 0 || dy <= 0) { tracking = false; dy = 0; hide(); return; }
      show(8 + Math.min(dy * 0.6, MAXY));
      bar.classList.toggle('ready', dy >= THRESH);
    }, { passive: true });
    function end() {
      if (!tracking) return;
      tracking = false;
      var go = dy >= THRESH; dy = 0;
      if (go) fire(); else hide();
    }
    view.addEventListener('touchend', end, { passive: true });
    view.addEventListener('touchcancel', function () { tracking = false; dy = 0; if (!firing) hide(); }, { passive: true });
    async function fire() {
      firing = true;
      bar.classList.remove('ready'); bar.classList.add('busy');
      show(58);
      try {
        var a = document.activeElement;
        if (a && a !== document.body && a.blur) a.blur();          /* blur flushes the open edit */
        if (await U.outline.flushAndCheck()) await U.runSync(true);                          /* push my edits, pull theirs */
      } catch (e) { /* a sync problem must never break the redraw */ }
      U.refresh();
      bar.classList.remove('busy');
      firing = false;
      hide();
    }
  })();

  async function showCloudDeletionNotice() {
    if (!U.cloudUI || !U.cloudUI.pendingDeletes) return;
    var pending = await U.cloudUI.pendingDeletes();
    var cloud = pending.some(function (job) {
      return job.entries.some(function (entry) { return entry.state === 'checking' || entry.state === 'removed'; });
    });
    var device = (await U.cloudUI.pendingDeviceDeletes()).some(function (job) { return !job.finished; });
    if (!U.session.signedIn() || !cloud && !device) return;
    var bar = el('div', null, 'upd cl-delete-notice');
    bar.setAttribute('role', 'status');
    bar.appendChild(el('span', cloud ? 'Cloud deletion needs a status check.' : 'Device deletion needs a status check.'));
    var check = el('button', 'Check status'), dismiss = el('button', '×', 'x');
    check.type = dismiss.type = 'button';
    dismiss.setAttribute('aria-label', cloud ? 'Hide cloud deletion notice' : 'Hide device deletion notice');
    check.onclick = function () { bar.remove(); U.bin.selectData(); openSettings('bin'); };
    dismiss.onclick = function () { bar.remove(); };
    bar.append(check, dismiss); document.body.appendChild(bar);
  }

  /* Start */
  async function init() {
    var bar = document.getElementById('bbar'), fin = 'none', generation=false;
    try {
      /* A chosen generation has no fallback to the old workspace. */
      if(U.store.workspaceCurrent()) {paint();bar.hidden=false;U.refresh();}
      /* Transcription was removed: drop what it left on the device. */
      if (window.caches) caches.keys().then(function (ks) { ks.forEach(function (k) { if (/^whisper/.test(k)) caches.delete(k); }); }).catch(function () {});
      localStorage.removeItem('ultima-txq'); localStorage.removeItem('ultima-txlog');
      localStorage.removeItem('ultima.dbx.cursor');   /* old version kept it in localStorage; sync now keeps it in the store */
      fin = await U.session.finishLogin();
      generation=await U.generationRuntime.attach();
      if(generation===true)U.refresh();
    } catch (e) {
      fin = 'failed';
      if(!U.generationRuntime.selected())console.error(e);
    } finally {
      bar.hidden = false;
      paint();
      if (fin !== 'none'&&generation!=='paused') U.refresh();
    }
    if(generation==='paused') {openPop('This device is deactivated for OneDrive. Open Settings and choose Sync to check it.');return;}
    if(!U.store.workspaceCurrent()) {openPop('This OneDrive workspace could not be reopened. Reload to check again.');return;}
    if (fin === 'failed') openPop('Sign-in did not finish. Try again.');
    schedule();
    if (U.session.signedIn()) {
      U.store.persist();                            /* ask the browser not to clear our data */
      showCloudDeletionNotice().catch(function () {});
      try { await U.session.loadAccount(); paint(); } catch (e) { /* offline is fine */ }
      await U.sync.recount().catch(function () {});
      if(generation) {
        if(U.generationActivation.enabled&&U.generationWeekly.enabled) {
          function weekly() {
            if(document.hidden||!navigator.onLine)return;
            U.generationRuntime.open().then(U.generationWeekly.run).then(function () {U.sync.weeklyStatus(null);})
              .catch(function () {U.sync.weeklyStatus('Weekly retirement is held. Check its status before trying again. No additional marker removal was allowed.');});
          }
          weekly();setInterval(weekly,3600000);
        }
        return;
      }
      /* A paused store is asked first, even with auto sync off; then conflict choices. */
      function backgroundBackup() {
        if (!U.session.signedIn()) return;
        try {
          var mode = localStorage.getItem('ultima.autobackup');
          if (mode === 'off') return;
          var last = +localStorage.getItem('ultima.autobackup.last') || 0;
          if (Date.now() - last < (mode === 'daily' ? 86400000 : 7 * 86400000)) return;
        } catch (e) { /* defer to Backup when preferences are unavailable */ }
        U.devices.requireAdmission().then(function () { return U.loadBackup(false); })
          .then(function (backup) { return backup.maybeAutoSnapshot(); }).catch(function () {});
      }
      setTimeout(backgroundBackup, 15000);
      setInterval(backgroundBackup, 3600000);
      U.sync.reviewGuards(false).then(function () {
        if (syncPrefOn()) return U.sync.review(false);                         /* files marked "Decide later" are asked again at each open */
      }).catch(function (e) { console.error(e); });
    }
  }
  init();
})();
