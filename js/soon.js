/* Ultima Graph page: an empty placeholder until the view is built (no data, no fake results). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  function soon(title, text) {
    return function (box) {
      var w = el('div', null, 'soon');
      w.appendChild(el('h2', title));
      w.appendChild(el('p', text));
      box.appendChild(w);
    };
  }
  U.register({ id: 'graph', title: 'Graph', parent: 'home', render: soon('Graph', 'Coming soon.') });
})();
