/* Ultima modal: the one overlay window used by Settings, the log out warning and the sync choice dialog.
   It draws into <div id="sets">. Only one is open at a time. Closes with the x, a tap outside, or Esc.
   This is app chrome, not a page component; page components (lists, cards, forms) come later. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var box = document.getElementById('sets');
  var onClose = null;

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

  function close() {
    if (box.hidden) return;
    unpin();
    box.hidden = true;
    box.textContent = '';
    var f = onClose;
    onClose = null;
    if (f) f();
  }

  /* open(title, bodyNode, { onClose }) */
  function open(title, body, opts) {
    close();
    box.textContent = '';
    var card = el('div', null, 'card'), top = el('div', null, 'top');
    top.appendChild(el('h2', title));
    var x = el('button', '\u00d7', 'x');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close ' + title.toLowerCase());
    x.onclick = close;
    top.appendChild(x);
    card.appendChild(top);
    card.appendChild(body);
    box.appendChild(card);
    box.setAttribute('aria-label', title);
    box.className = (opts && opts.cls) || '';
    box.hidden = false;
    onClose = opts && opts.onClose;
    if (vv) { vv.addEventListener('resize', pin); vv.addEventListener('scroll', pin); pin(); }
    x.focus();
  }

  /* ask(title, text, [{label, value, primary}], valueIfClosed) -> promise of the chosen value. */
  function ask(title, text, buttons, valueIfClosed, cls) {
    return new Promise(function (resolve) {
      var body = el('div'), bar = el('div', null, 'bar'), done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      body.appendChild(el('p', text, 'ptext'));
      buttons.forEach(function (b) {
        var e = el('button', b.label, 'ubtn' + (b.primary ? ' pri' : ''));
        e.type = 'button';
        e.onclick = function () { finish(b.value); close(); };
        bar.appendChild(e);
      });
      body.appendChild(bar);
      open(title, body, { cls: cls, onClose: function () { finish(valueIfClosed); } });
    });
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
    trigger.appendChild(el('span', text, 'pkt'));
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
        row.appendChild(el('span', o.label, 'pkt'));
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
      open(title, list, { cls: 'pick', onClose: function () {
        trigger.setAttribute('aria-expanded', 'false');
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
      } });
      trigger.setAttribute('aria-expanded', 'true');
      var first = box.querySelector('.x'), last = list.lastElementChild || first;
      box.firstElementChild.addEventListener('keydown', function (e) {
        if (e.key === 'Tab' && ((!e.shiftKey && e.target === last) || (e.shiftKey && e.target === first))) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      });
      if (active) active.focus();
    });
    return trigger;
  }

  U.modal = { open: open, close: close, ask: ask, fieldPicker: fieldPicker, isOpen: function () { return !box.hidden; } };
  box.addEventListener('click', function (e) { if (e.target === box) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
})();
