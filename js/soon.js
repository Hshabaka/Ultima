/* Ultima Search and Graph pages: empty placeholders until those views are built (no data, no fake results).
   They exist so the bottom bar can show the Search and Graph icons now. */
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
  U.register({ id: 'search', title: 'Search', parent: 'home', render: soon('Search', 'Coming soon.') });
  U.register({ id: 'graph', title: 'Graph', parent: 'home', render: soon('Graph', 'Coming soon.') });
})();
