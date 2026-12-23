/* Ultima modal: the one overlay window used by Settings, the log out warning and the sync choice dialog.
   It draws into <div id="sets">. Only one is open at a time. Closes with the x, a tap outside, or Esc.
   This is app chrome, not a page component; page components (lists, cards, forms) come later. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var box = document.getElementById('sets');
  var onClose = null;
  var releaseLayer = null;   /* B22: this dialog's place in the Escape stack */
  var opener = null;   /* element focus returns to when the dialog closes */

  /* The on-screen keyboard shrinks the visible part of the page, not the fixed overlay. Pinning the
     overlay to the visual viewport keeps the card (and its field and buttons) above the keyboard. */
  var vv = window.visualViewport || null;
  function pin() {
    if (!vv || box.hidden) return;
    /* Visual viewport measurements are screen CSS pixels. The overlay sits under Ultima's
       root CSS zoom, so convert those measurements back to layout pixels. */
    var z = parseFloat(document.documentElement.style.zoom) || 1;
    box.style.inset = 'auto';
    box.style.top = vv.offsetTop / z + 'px';
    box.style.left = vv.offsetLeft / z + 'px';
    box.style.width = vv.width / z + 'px';
    box.style.height = vv.height / z + 'px';
  }
  function unpin() {
    if (vv) { vv.removeEventListener('resize', pin); vv.removeEventListener('scroll', pin); }
    box.style.inset = ''; box.style.top = ''; box.style.left = ''; box.style.width = ''; box.style.height = '';
  }

  /* Keyboard focus: Tab/Shift+Tab cycle inside the open dialog instead of
     escaping to the page behind it, and closing hands focus back to the
     element that opened the dialog. When that opener is gone, disabled or
     hidden, focus falls back to the Home button, then to any visible
     control outside the dialog, then to the main view, so it never rests
     on the body with no accessible place. */
  var FOCUSABLE = 'a[href],area[href],button,input,select,textarea,summary,' +
    'audio[controls],video[controls],[tabindex],[contenteditable]:not([contenteditable="false"])';
  function shown(e) {
    if (!e || !e.isConnected || e.matches(':disabled') || e.type === 'hidden') return false;
    if (e.closest('[hidden],[inert]')) return false;
    if (e.checkVisibility) return e.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    var r = e.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }
  function tabbables() {
    var list = Array.prototype.filter.call(box.querySelectorAll(FOCUSABLE), function (e) {
      return e.tabIndex >= 0 && e.type !== 'hidden' && shown(e);
    });
    /* A radio group is a single Tab stop: the checked radio, or the first. */
    var keepRadio = Object.create(null);
    list.forEach(function (e) {
      if (e.type === 'radio' && e.name && (!(e.name in keepRadio) || e.checked)) keepRadio[e.name] = e;
    });
    list = list.filter(function (e) {
      return e.type !== 'radio' || !e.name || keepRadio[e.name] === e;
    });
    /* Sequential order: positive tabindex first, then DOM order. */
    return list.map(function (e, i) { return [e, i]; }).sort(function (a, b) {
      var pa = a[0].tabIndex > 0 ? a[0].tabIndex : Infinity;
      var pb = b[0].tabIndex > 0 ? b[0].tabIndex : Infinity;
      return pa !== pb ? pa - pb : a[1] - b[1];
    }).map(function (p) { return p[0]; });
  }
  function trapTab(e) {
    if (box.hidden || e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    var list = tabbables();
    e.preventDefault();
    if (!list.length) {
      /* Nothing tabbable (not even the close button): hold focus on the card. */
      if (box.firstElementChild) box.firstElementChild.focus();
      return;
    }
    var i = list.indexOf(document.activeElement);
    if (i >= 0) {
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
      return;
    }
    /* Focus is outside the dialog, or on a non-tabbable element inside it:
       re-enter at the end Tab is heading for, honouring DOM position when
       the current element is inside. */
    var cur = document.activeElement, target = null;
    if (cur && box.contains(cur)) {
      for (var j = 0; j < list.length; j++) {
        var pos = cur.compareDocumentPosition(list[j]);
        if (!e.shiftKey && (pos & Node.DOCUMENT_POSITION_FOLLOWING)) { target = list[j]; break; }
        if (e.shiftKey && (pos & Node.DOCUMENT_POSITION_PRECEDING)) target = list[j];
      }
    }
    (target || list[e.shiftKey ? list.length - 1 : 0]).focus();
  }
  function restoreFocus(target) {
    var candidates = [target, document.getElementById('homebtn')];
    var outside = document.querySelectorAll(FOCUSABLE);
    for (var i = 0; i < outside.length; i++) {
      if (!box.contains(outside[i]) && outside[i].tabIndex >= 0) candidates.push(outside[i]);
    }
    for (var j = 0; j < candidates.length; j++) {
      var c = candidates[j];
      if (!shown(c)) continue;
      c.focus();
      if (document.activeElement === c) return;
    }
    var view = document.getElementById('view');
    if (view) { view.tabIndex = -1; view.focus(); }
  }

  function close() {
    if (box.hidden) return;
    if (releaseLayer) { releaseLayer(); releaseLayer = null; }
    unpin();
    box.hidden = true;
    box.textContent = '';
    var f = onClose, target = opener;
    onClose = null;
    try {
      if (f) f();
    } finally {
      /* A replacement opened from onClose owns focus (and the opener) now;
         focus deliberately placed outside the dialog is left where it is. */
      if (box.hidden) {
        opener = null;
        var ae = document.activeElement;
        if (!ae || ae === document.body || box.contains(ae)) restoreFocus(target);
      }
    }
  }

  /* open(title, bodyNode, { onClose }) */
  function open(title, body, opts) {
    var previous = opener;
    close();
    /* Replacing an open dialog inherits its opener: the element that opened
       the replacement sat inside the old dialog and is about to be removed,
       while close() above has already handed focus back to the real opener. */
    var ae = document.activeElement;
    opener = ae && ae !== document.body && !box.contains(ae) ? ae : previous;
    box.textContent = '';
    var card = el('div', null, 'card'), top = el('div', null, 'top');
    card.tabIndex = -1;
    var heading = el('h2', title);
    if (opts && opts.userTitle) heading.dir = 'auto';
    if (opts && opts.subject) heading.appendChild(el('bdi', opts.subject));
    top.appendChild(heading);
    var x = el('button', '\u00d7', 'x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close ' + heading.textContent.toLowerCase());
    x.onclick = close;
    top.appendChild(x);
    card.appendChild(top);
    card.appendChild(body);
    box.appendChild(card);
    box.setAttribute('aria-label', heading.textContent);
    box.className = (opts && opts.cls) || '';
    box.hidden = false;
    releaseLayer = U.layers.push(close, { isOpen: function () { return !box.hidden; } });
    onClose = opts && opts.onClose;
    if (vv) { vv.addEventListener('resize', pin); vv.addEventListener('scroll', pin); pin(); }
    x.focus();
  }

  /* ask(title, text or a locally built detail fragment, buttons, valueIfClosed) -> chosen value. */
  function ask(title, text, buttons, valueIfClosed, cls) {
    return new Promise(function (resolve) {
      var body = el('div'), bar = el('div', null, 'bar'), done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      var structured = text instanceof DocumentFragment;
      var detail = el('p', structured ? null : text, 'ptext');
      if (structured) detail.appendChild(text.cloneNode(true));
      body.appendChild(detail);
      buttons.forEach(function (b) {
        var e = el('button', b.userLabel ? null : b.label, 'ubtn' + (b.primary ? ' pri' : ''));
        if (b.userLabel) e.appendChild(el('bdi', b.label));
        e.type = 'button';
        e.onclick = function () { finish(b.value); close(); };
        bar.appendChild(e);
      });
      body.appendChild(bar);
      open(title, body, { cls: cls, onClose: function () { finish(valueIfClosed); } });
    });
  }

  /* A notice only acknowledges. A delete review only accepts the explicit
     Delete click; Esc, backdrop, and the close button always cancel it. */
  function acknowledge(title, text) {
    return ask(title, text, [{ label: 'OK', value: true, primary: true }], true);
  }
  function confirmDelete(title, details, opts) {
    opts = opts || {};
    return ask(title, details, [
      { label: 'Cancel', value: false, primary: !opts.primaryDelete },
      { label: 'Delete', value: true, primary: !!opts.primaryDelete }
    ], false, opts.cls);
  }

  /* A field value or type picker, using the same card and rows as Move. */
  function fieldPicker(cls, title, choices, value, onPick, opts) {
    var trigger = el('button', null, cls + ' fieldpickbtn');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    var current = choices.find(function (o) { return o.id === value; });
    var text = current ? current.label : '';
    trigger.setAttribute('aria-label', text ? title + ': ' + text : title);
    function caption(text) {
      var label = el('span', text, 'pkt');
      if (opts && opts.userLabels) label.dir = 'auto';
      return label;
    }
    trigger.appendChild(caption(text));
    trigger.appendChild(U.fields.svg('chevd', 'fpkicon'));
    trigger.addEventListener('click', function () {
      var list = el('div', null, 'picklist fpklist' + (opts && opts.columns ? ' fpkcolumns' : '')), active;
      choices.forEach(function (o) {
        var row = el('button', null, 'pkrow fpkrow');
        row.type = 'button';
        if ((o.id === 'od' || o.id === 'dbx') && U.cloudUI) {   /* brand mark beside the cloud field types */
          var bd = el('span', null, 'fpkbrand');
          bd.appendChild(U.cloudUI.icon(o.id));
          row.appendChild(bd);
        }
        row.appendChild(caption(o.label));
        if (o === current) {
          row.setAttribute('aria-current', 'true');
          row.appendChild(U.fields.svg('check', 'fpkicon'));
          active = row;
        }
        row.addEventListener('click', function () {
          close();
          if (trigger.isConnected && o.id !== value) onPick(o.id);
        });
        list.appendChild(row);
      });
      open(title, list, { cls: 'pick', userTitle: opts && opts.userLabels, onClose: function () {
        trigger.setAttribute('aria-expanded', 'false');
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
      } });
      trigger.setAttribute('aria-expanded', 'true');
      if (active) active.focus();
    });
    return trigger;
  }

  U.modal = { open: open, close: close, ask: ask, acknowledge: acknowledge, confirmDelete: confirmDelete, fieldPicker: fieldPicker, isOpen: function () { return !box.hidden; } };
  box.addEventListener('click', function (e) { if (e.target === box) close(); });
  document.addEventListener('keydown', trapTab);
})();
