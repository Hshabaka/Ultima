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
    var c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#9aa0a6';
    node.style.setProperty('--c', c);
    node.style.setProperty('--cs', c + '2e');
    node.style.setProperty('--cb', c + '22');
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
          var t = n.title || 'Untitled';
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
          var row = treeRow(n.id, n.title || 'Untitled', depth, false, kids.length > 0);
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
          b.appendChild(U.home.ticon(t));
          b.appendChild(el('span', t.name));
          b.addEventListener('click', function () { selectTab(i); });
          tabsBar.appendChild(b);
          return b;
        });
        function selectTab(i) {
          var tab = opts.tabs[i];
          activeTab = tab.id;
          if (moveRoot) {
            moveRoot.replaceChildren(U.home.ticon(tab), moveLabel);
            moveLabel.textContent = 'Move to ' + tab.name;
          }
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

  /* Attachments are kept as data URLs of at most this many characters. The
     size is checked before FileReader starts (B26): reading a huge file
     whole just to refuse it afterwards spikes memory for nothing. */
  var MEDIA_LIMIT = 2800000;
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
      var kind = ascii(12, 4), ww = 0, wh = 0;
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
    var info = null;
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
      var bm = null;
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
    var owner = outlineOwner(), snapshot = JSON.stringify(owner);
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
    if (!owner || U.session.changing) {
      durableCount = 0;
      saveMsg();
      return;
    }
    return U.store.readOutlineDrafts().then(function (rows) {
      if (scan !== recoveryScan || !sameOwner(owner, outlineOwner()) || U.session.changing) return;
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
  function byOrder(a, b) { return a.order - b.order || (a.id < b.id ? -1 : 1); }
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
      out.sort(byOrder);
    }
    /* a Home tab page shows only the root lines that belong to its tab ('' belongs to Not defined) */
    if (p === null && this.opts && this.opts.tab != null) {
      var tid = this.opts.tab, tabs = this.opts.homeTabs;
      out = out.filter(function (n) {
        if (n.tab === 'tasks') return tid === 'tasks';   /* captures live in the Tasks hub, not in a stored tab */
        var tab = tabs && U.home.effectiveTab(tabs, n.tab);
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
    for (var k in idx) idx[k].sort(byOrder);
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

  /* Number each visible sibling group in its actual render order, restarting
     after any non-numbered line. A full draw visits every sibling only once. */
  P.appendItems = function (host, siblings, visible) {
    var me = this, ordinal = 0;
    siblings.forEach(function (n) {
      ordinal = n.t === 'ol' ? ordinal + 1 : 0;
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
    /* the observer reports once when it starts: connect again only when the size really differs from the last connect */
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
      var ordinal = 0;
      if (n.t === 'ol') {
        var siblings = this.kids(n.parent);
        for (var i = 0; i < siblings.length && siblings[i].id !== n.id; i++) {
          ordinal = siblings[i].t === 'ol' ? ordinal + 1 : 0;
        }
        ordinal++;
      }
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
    var roots = group.rootSpine ? Array.from(group.roots, point).filter(Boolean) : [];
    if (roots.length > 1) {
      var a = roots[0], z = roots[roots.length - 1];
      draw('thread-spine', 'M' + a.x + ' ' + a.y + 'V' + z.y, a, z, 'var(--outline-spine)', .41, .21, .34);
    }
    group.rows.forEach(function (item) {
      var a = point(item);
      if (!a) return;
      var kids = Array.from(group.children(item), point).filter(Boolean);
      if (!kids.length) return;
      var b = kids[0], z = kids[kids.length - 1];
      var color = group.dot(item).style.getPropertyValue('--c').trim() || 'var(--muted)';
      var start = { x: a.x, y: a.y + 3.4 }, dir = Math.sign(b.x - a.x);
      var r = Math.max(0, Math.min(13, Math.abs(b.x - a.x) * .59, (b.y - start.y) * .63));
      var d = 'M' + a.x + ' ' + start.y + 'V' + (b.y - r) + 'C' + a.x + ' ' + (b.y - r * .39) + ' ' +
        (a.x + dir * r * .46) + ' ' + b.y + ' ' + (a.x + dir * r) + ' ' + b.y + 'H' + b.x;
      draw('thread-elbow', d, start, b, color, .23, .11, .23);
      if (kids.length > 1) draw('thread-siblings', 'M' + b.x + ' ' + b.y + 'V' + z.y, b, z, color, .18, .14, .038);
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
    var ar = el('button', null, 'arrowbtn' + (hasBody && !inputRow ? '' : ' none'));
    ar.type = 'button';
    /* three states (down, right, up) only when the line has a sub page; otherwise just down and right */
    var cyc = kids.length ? 3 : 2, fs = fold(n.id);
    if (fs >= cyc) fs = cyc - 1;
    ar.setAttribute('aria-label', fs === 0 ? 'Fields and sub pages shown' : fs === 1 ? 'Only sub pages shown' : 'Everything hidden');
    ar.dataset.fold = String(fs);
    ar.appendChild(icon(fs === 0 ? 'chevd' : fs === 1 ? 'chevr' : 'chevu'));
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

    var main = el('div', null, 'lmain');
    if (n.t === 'cloud') {
      var place = ['Home'].concat(this.tree.path(n.parent || '').map(function (id) { return me.nodes[id] && me.nodes[id].title || 'Untitled'; })).join(' › ');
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
      var grow = el('div', null, 'agrow');
      grow.setAttribute('data-v', n.title + ' ');
      var ta = el('textarea', null, 'ltxt' + (n.t === 'h' ? ' head' : '') + (n.t === 'c' ? ' call' : '') + (n.cb === 2 ? ' done' : ''));
      ta.rows = 1;
      ta.value = n.title;
      ta.dataset.id = n.id;
      ta.placeholder = n.a ? 'Untitled' : HINT;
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
              txt = target && !target.deleted ? target.title || 'Untitled' : 'Missing page';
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
    var me = this, c = el('span', null, 'chip');
    setColor(c, def.color);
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
    var nm = el('button', null, 'cname'); nm.append(document.createTextNode('# '), el('bdi', def.name));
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
      v.textContent = t && !t.deleted ? t.title || 'Untitled' : 'Missing page';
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
  var attachmentSizes = [20, 40, 60, 80, 100];
  function attachmentSize(n) {
    var settings = n._x && n._x.inlineAttachment;
    if (!settings || settings.id !== n.img) return 100;
    if (attachmentSizes.includes(settings.size) || settings.size === 'name') return settings.size;
    return settings.size === 'small' ? 20 : settings.size === 'medium' ? 40 : 100;
  }
  async function renameAttachment(name) {
    var input = el('input', null, 'inp');
    input.type = 'text'; input.dir = 'auto'; input.maxLength = 200; input.value = name;
    input.setAttribute('aria-label', 'File name');
    return new Promise(function (resolve) {
      var form = el('form'), bar = el('div', null, 'bar');
      var cancel = el('button', 'Cancel', 'ubtn'), submit = el('button', 'Rename', 'ubtn pri');
      cancel.type = 'button'; submit.type = 'submit';
      cancel.onclick = function () { U.modal.close(); };
      form.onsubmit = function (e) { e.preventDefault(); resolve(input.value.trim()); U.modal.close(); };
      bar.append(cancel, submit); form.append(input, bar);
      U.modal.open('Rename file', form, { onClose: function () { resolve(null); } });
    });
  }
  async function editAttachment(n, media, action, stillHere) {
    var binding = itemRecoveryContext(), id = n.id, mediaId = n.img;
    var name = attachmentName(n, media.name), size = attachmentSize(n), rename = action === 'rename';
    var choice = rename ? await renameAttachment(name) : attachmentSizes[(attachmentSizes.indexOf(size) + 1) % attachmentSizes.length];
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

  function attachmentContent(n, updateTitle) {
    var box = el('div', null, 'imgline');
    var route = location.hash, binding = itemRecoveryContext();
    function stillHere() { return route === location.hash && itemRecoveryCurrent(binding) && box.isConnected; }
    loadMedia(n.img).then(function (media) {
      if (!media) { box.appendChild(el('span', n._storedTitle === undefined ? 'File not saved yet' : 'File not found', 'dim')); return; }
      var content = el('div', null, 'attachment-content'), controls = el('div', null, 'attachment-controls');
      var zoom;
      if (media.preview) box.classList.add('image-attachment');
      function renderMedia() {
        var name = attachmentName(n, media.name), size = attachmentSize(n), shown = Object.assign({}, media, { name: name });
        if (zoom) {
          var label = 'Image size: ' + (size === 'name' ? 'name only' : size + '%') + '. Change size';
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
      if (media.preview) zoom = control('size', 'imagezoom', 'Change image size');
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
      var refLabel = el('span', t && !t.deleted ? t.title || 'Untitled' : 'Missing page');
      refLabel.dir = 'auto'; a.appendChild(refLabel);
      a.addEventListener('click', function () { if (t && !t.deleted) U.go('p/' + t.id); });
      w.appendChild(a);
    } else if (n.t === 'link') {
      var l = U.fields.link(n.url);
      l.textContent = n.title || n.url; l.dir = 'auto';
      l.classList.add('linkline');
      w.appendChild(l);
    } else {
      w.appendChild(attachmentContent(n));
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
      prepareSelectedTab: async function () {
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
      var old = me.host.querySelector('.split-status');
      if (old) old.remove();
      if (message) {
        var status = U.el('p', message, 'split-status');
        status.setAttribute('role', 'alert');
        me.host.insertBefore(status, me.host.firstChild);
      }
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
    var old = this.host.querySelector('.keyboard-delete-status'); if (old) old.remove();
    var note = el('p', message, 'split-status keyboard-delete-status'); note.setAttribute('role', 'alert'); this.host.prepend(note);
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
      var old = me.host.querySelector('.position-status'); if (old) old.remove();
      var note = el('p', text, 'split-status position-status');
      note.setAttribute('role', 'alert'); me.host.prepend(note);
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
      var old = me.host.querySelector('.checkbox-status'); if (old) old.remove();
      var note = el('p', 'The checkbox changed in another tab. Your change was not applied.', 'split-status checkbox-status');
      note.setAttribute('role', 'alert'); me.host.prepend(note);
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
      tool.el.style.bottom = kb > 0 ? bottom + 'px' : 'calc(' + bottom + 'px + var(--compact-dock-lift, 0px))';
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
    b.appendChild(el('i'));
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('click', function () { click(b); });
    return b;
  }

  var addbar = {
    el: null, inp: null, outline: null, binding: null,
    entryRoute: null, entryDrafts: new Map(), open: false,
    dock: document.getElementById('bbar'), launcher: document.getElementById('dock-add'),
    build: function () {
      var bar = el('div', null, 'addbar');
      bar.id = 'dock-composer'; bar.hidden = true;
      var blocks = blockButton('abdot', addbar.blocks);
      var inp = lineInput('abin', 'Add a line to the selected tab', addbar.add, function () { addbar.blocks(); });
      var go = el('button', null, 'abgo');
      go.type = 'button'; go.setAttribute('aria-expanded','false');
      var lead = el('span', 'To', 'abto'), label = el('bdi', 'Choose tab', 'abtarget'), arrow = el('span', null, 'abarrow');
      arrow.appendChild(U.fields.svg('chevd'));
      go.append(lead, label, arrow);
      go.onclick = addbar.togglePicker;
      var note = el('div', null, 'home-composer-status');
      note.hidden = true; note.setAttribute('role', 'status');
      var drafts = el('div', null, 'dock-composer-drafts');
      drafts.setAttribute('aria-label', 'Block drafts for the selected tab');
      var close = el('button', '×', 'abclose');
      close.type = 'button'; close.setAttribute('aria-label', 'Close composer');
      close.onclick = function () { addbar.close(true); };
      addbar.launcher.onclick = addbar.show;
      bar.append(blocks, inp, go, close, note);
      document.body.append(bar, drafts);
      addbar.el = bar; addbar.inp = inp; addbar.go = go; addbar.label = label; addbar.lead = lead; addbar.note = note; addbar.drafts = drafts; addbar.blockButton = blocks;
      addbar.showTarget();
      bar.addEventListener('focusout', function (e) { if (!bar.contains(e.relatedTarget)) addbar.closePicker(false); });
      if (window.visualViewport) {
        visualViewport.addEventListener('resize', addbar.place);
        visualViewport.addEventListener('scroll', addbar.place);
      }
      addEventListener('resize', addbar.place);
    },
    show: async function () {
      addbar.sync();
      if (!addbar.binding || addbar.launcher.parentNode.hidden || addbar.open) return;
      var binding = addbar.binding, seq = U._renderSeq, route = addbar.entryRoute, request = ++addbar.pageRequest;
      var hasDraft = !!addbar.drafts.querySelector('.home-block-line');
      var useDefault = U.current === 'home' && !hasDraft;
      addbar.open = true;
      if (!hasDraft) {
        addbar.pageTarget = null;
        addbar.target = route || useDefault ? null : addbar.sharedTarget;
      }
      if (useDefault) addbar.loadingDefault = true;
      addbar.sync();
      addbar.releaseComposer = U.layers.push(function () { addbar.close(true); }, {isOpen:function () { return addbar.open; }});
      if (useDefault) {
        try {
          var tab = await U.home.composerDefault(function () { checkItemRecoveryAccount(binding); });
          if (request === addbar.pageRequest && seq === U._renderSeq && addbar.open) addbar.target = tab;
        } catch (e) {
          if (request === addbar.pageRequest && addbar.open) addbar.say('Could not check the default tab. Choose a saved tab or try again.');
        }
        if (request !== addbar.pageRequest || seq !== U._renderSeq || !addbar.open) return;
        addbar.loadingDefault = false;
        addbar.sync();
      }
      if (!addbar.inp.disabled) addbar.inp.focus({preventScroll:true});
      else addbar.el.querySelector('.abclose').focus({preventScroll:true});
    },
    close: function (restore) {
      if (!addbar.open) return;
      addbar.open = false;
      addbar.loadingDefault = false;
      ++addbar.pageRequest;
      addbar.closePicker(false);
      var o = activeMenu();
      if (o && o.menu.anchor === addbar.inp) o.dismissMenu();
      if (addbar.el.contains(document.activeElement)) document.activeElement.blur();
      if (addbar.releaseComposer) { addbar.releaseComposer(); addbar.releaseComposer = null; }
      addbar.sync();
      if (restore) addbar.launcher.focus({preventScroll:true});
    },
    say: function (text) { addbar.note.textContent = text; addbar.note.hidden = !text; },
    showTarget: function () {
      var page = addbar.pageTarget || addbar.localTarget, tab = addbar.target;
      var target = tab || page, type = !tab && addbar.entryRoute && addbar.entryRoute.startsWith('p/') ? 'page' : 'tab';
      addbar.label.textContent = target ? target.name || 'Untitled' : addbar.loadingDefault ? 'Loading…' : 'Choose tab';
      addbar.lead.hidden = !!addbar.entryRoute;
      addbar.go.setAttribute('aria-label', target ? 'Choose where the line goes (current ' + type + ': ' + addbar.label.textContent + ')' : 'Choose where the line goes');
    },
    context: function (route) {
      var page = U.outline.current;
      return page && page.composerRoute === route && page.composerSeq === U._renderSeq && outlineVisible(page) ? page : null;
    },
    syncEntry: function () {
      // Only tab pages and ordinary item pages own contextual destinations.
      // Other views keep the existing shared selected-tab composer.
      var contextual = /^[hp]\//.test(U.current), route = contextual ? U.current : '';
      if (route !== addbar.entryRoute) {
        if (addbar.entryRoute !== null && addbar.inp.value) addbar.entryDrafts.set(addbar.entryRoute, addbar.inp.value);
        else addbar.entryDrafts.delete(addbar.entryRoute);
        addbar.entryRoute = route;
        addbar.pageTarget = addbar.target = null;
        addbar.loadingDefault = false;
        ++addbar.pageRequest;
        addbar.inp.value = addbar.entryDrafts.get(route) || '';
        addbar.say(''); addbar.closePicker(false);
      }
      var page = contextual && addbar.context(route), root = page && page.root && page.nodes[page.root];
      var name = page ? (root ? root.title : page.opts && page.opts.tabName) : '';
      addbar.localTarget = page ? { name: name } : null;
      addbar.inp.disabled = addbar.blockButton.disabled = !addbar.binding || addbar.loadingDefault || (contextual && !page);
      addbar.go.disabled = addbar.loadingDefault || (contextual && !page);
      addbar.inp.setAttribute('aria-label', contextual ? (route[0] === 'h' ? 'Add a line to this tab' : 'Add a child line to this item') : 'Add a line to the selected tab');
      addbar.showTarget();
      return route;
    },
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
      if (route && !here || addbar.loadingDefault || addbar.preparing) return;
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
        row.append(el('span', null, 'abp-dot'), el('bdi', name, 'abp-lab'));
        row.onclick = function () {
          if (!itemRecoveryCurrent(binding)) { addbar.reset(); return; }
          addbar.closePicker(true); addbar.say(''); chosen();
          addbar.showTarget();
        };
        pick.appendChild(row);
      }
      var itemRoute = route.startsWith('p/'), tabId = route.startsWith('h/') && route.slice(2);
      if (itemRoute) option(here.nodes[here.root].title || 'Untitled', !addbar.pageTarget && !addbar.target, function () {
        addbar.target = addbar.pageTarget = null;
      });
      tabs.forEach(function (t) {
        if (!t.name.trim() || tabs.filter(function (tab) { return tab.id === t.id; }).length !== 1) return;
        var on = addbar.target ? addbar.target.id === t.id : t.id === tabId;
        option(t.name, on, function () {
          addbar.pageTarget = null;
          addbar.target = t.id === tabId ? null : { id:t.id, name:t.name };
          if (!route) addbar.sharedTarget = addbar.target;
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
        addbar.pageTarget = chosen === here.root ? null : { id: chosen, name: loaded[0].get(chosen).title || 'Untitled' };
        addbar.syncEntry(); addbar.say('');
      } catch (e) { if (valid()) addbar.say('Could not open the page picker. Try again.'); }
    },
    prepareDestination: async function (route) {
      if (!route || addbar.target) return addbar.prepareSelectedTab();
      if (!addbar.pageTarget) return addbar.context(route);
      var target = addbar.pageTarget, binding = addbar.binding, seq = U._renderSeq;
      var existing = addbar.outline, hasDraft = addbar.drafts.querySelector('.home-block-line');
      if (existing && hasDraft) {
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
      if (!node || !chosen.tree.visible(node.id) || !isRealPage(node, chosen.tagsOf(node.id).length) || (node.title || 'Untitled') !== target.name) {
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
      addbar.open = false;
      addbar.loadingDefault = false;
      if (addbar.releaseComposer) { addbar.releaseComposer(); addbar.releaseComposer = null; }
      ++addbar.pageRequest;
      addbar.binding = null; addbar.target = addbar.sharedTarget = null; addbar.pageTarget = null; addbar.entryDrafts.clear(); addbar.entryRoute = null;
      if (addbar.inp) { addbar.inp.value = ''; addbar.say(''); addbar.showTarget(); }
    },
    prepareSelectedTab: async function () {
      if (!addbar.binding || addbar.committing) return null;
      if (!addbar.target) { addbar.say('Choose a saved tab first.'); addbar.togglePicker(); return null; }
      var binding = addbar.binding, target = addbar.target, seq = U._renderSeq;
      var o = addbar.outline || new Outline(addbar.drafts, null);
      try {
        checkItemRecoveryAccount(binding);
        if (!addbar.outline || !addbar.drafts.querySelector('.home-block-line')) {
          await o.load();
          checkItemRecoveryAccount(binding);
        }
        var tabs = await U.home.load();
        checkItemRecoveryAccount(binding);
        if (target !== addbar.target || binding !== addbar.binding || seq !== U._renderSeq) return null;
        var matches = tabs.filter(function (t) { return t.id === target.id && t.name === target.name; });
        if (matches.length !== 1 || tabs.filter(function (t) { return t.id === target.id; }).length !== 1) {
          if (addbar.sharedTarget && addbar.sharedTarget.id === target.id) addbar.sharedTarget = null;
          addbar.target = null; addbar.showTarget();
          addbar.say('The chosen tab changed or was removed. Your text is still here. Choose a saved tab again.');
          return null;
        }
        o.opts = { tab: target.id === 'nd' ? '' : target.id, tabName:target.name, homeTabs:tabs, compactHome:true, dockComposer:true };
        addbar.outline = o;
        return o;
      } catch (e) {
        if (binding === addbar.binding && seq === U._renderSeq) addbar.say('Could not check the selected tab. Your text is still here. Try again.');
        return null;
      }
    },
    add: async function () {
      if (!addbar.binding || addbar.committing || addbar.preparing) return;
      var route = addbar.syncEntry(), v = addbar.inp.value, seq = U._renderSeq, binding = addbar.binding;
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
      var stillHere = route === addbar.entryRoute;
      if (moved) {
        if (stillHere) { addbar.pageTarget = addbar.target = null; addbar.syncEntry(); }
        if (stillHere) addbar.say(moved + ' Your text is still here. Choose a destination again.');
        return;
      }
      if (stillHere && addbar.inp.value === v) addbar.inp.value = '';
      if (addbar.entryDrafts.get(route) === v) addbar.entryDrafts.delete(route);
      if (stillHere) addbar.say(ok ? '' : 'The line did not save. Check the save warning.');
      if (!route || override || !outlineVisible(o)) return;
      o.draw();
      var row = o.rowOf(n.id);
      if (row) row.scrollIntoView({block:'nearest'});
    },
    blocks: async function (control) {
      if (!addbar.binding || addbar.preparing || addbar.committing) return;
      var route = addbar.syncEntry(), v = addbar.inp.value, seq = U._renderSeq, binding = addbar.binding;
      if (addbar.inp.disabled) return;
      addbar.preparing = true;
      var o;
      try { o = await addbar.prepareDestination(route); }
      finally { addbar.preparing = false; }
      if (o && seq === U._renderSeq && itemRecoveryCurrent(binding) && !addbar.el.hidden && v === addbar.inp.value) {
        addbar.say(''); openBlocks(o, addbar.inp, control, !route || !!(addbar.pageTarget || addbar.target));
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
      addbar.launcher.parentNode.hidden = !signedIn;
      addbar.dock.querySelector('.dock-end-control').hidden = !signedIn;
      if (addbar.open && !signedIn) { addbar.close(false); return; }
      var show = signedIn && addbar.open && !(tool.on && tool.el && !tool.el.hidden);
      addbar.dock.inert = show;
      addbar.launcher.setAttribute('aria-expanded', String(show));
      addbar.el.hidden = !show;
      if (!show && addbar.pick) addbar.closePicker(false);
      if (signedIn) addbar.syncEntry();
      addbar.place();
    }
  };
  var syncBar = function () { [30, 300, 900].forEach(function (ms) { setTimeout(addbar.sync, ms); }); };
  addEventListener('hashchange', function () {
    if (addbar.el) {
      addbar.close(false);
      addbar.sync();
    }
    syncBar();
  });
  addEventListener('resize', function () { setTimeout(addbar.sync, 100); });
  syncBar();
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
