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
