/* Ultima modal: the one overlay window used by Settings, the log out warning and the sync choice dialog.
   It draws into <div id="sets">. Only one is open at a time. Closes with the x, a tap outside, or Esc.
   This is app chrome, not a page component; page components (lists, cards, forms) come later. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  var box = document.getElementById('sets');
  var onClose = null;

  function close() {
    if (box.hidden) return;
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
    x.focus();
  }

  /* ask(title, text, [{label, value, primary}], valueIfClosed) -> promise of the chosen value. */
  function ask(title, text, buttons, valueIfClosed) {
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
      open(title, body, { onClose: function () { finish(valueIfClosed); } });
    });
  }

  U.modal = { open: open, close: close, ask: ask, isOpen: function () { return !box.hidden; } };
  box.addEventListener('click', function (e) { if (e.target === box) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
})();
