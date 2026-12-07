/* Ultima home: the landing when signed in. It is the outline of the top-level lines (see outline.js).
   Signed out the landing stays blank (the registry owns that rule). The list of tags lives on the Tags
   page (#/tags, the hash icon in the bottom bar). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  async function render(box) {
    var wrap = el('div', null, 'home');
    box.appendChild(wrap);
    await U.lock.loadHome();
    await U.outline.mount(wrap, null);
  }

  U.home = { render: render };
})();
