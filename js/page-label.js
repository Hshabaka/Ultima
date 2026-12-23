/* A page title is stored as typed. Presentation can choose whether to trim it,
   and whether an unnamed or missing page gets a different label. */
(function () {
  'use strict';
  var U = window.Ultima;
  var untitled = 'Untitled', missing = 'Missing page';
  function display(value, trim) {
    return typeof value === 'string' ? (trim ? value.trim() : value) : '';
  }
  function text(value, trim) { return display(value, trim) || untitled; }
  function title(node, trim) { return text(node && node.title, trim); }
  function reference(node, unavailable) {
    return !node || node.deleted ? (unavailable === undefined ? missing : unavailable) : title(node);
  }
  /* Keep ranking, fallback order and what gets indexed for Search in Search.
     This descriptor identifies the source independently of its displayed text. */
  function describe(node, candidates, trim) {
    var value = display(node && node.title, trim);
    if (value) return { text: value, status: 'named', source: 'title' };
    var status = node ? 'empty' : 'missing';
    for (var i = 0; candidates && i < candidates.length; i++) {
      value = display(candidates[i][1], trim);
      if (value) return { text: value, status: status, source: candidates[i][0] };
    }
    return { text: untitled, status: status, source: 'placeholder' };
  }
  U.pageLabel = { untitled: untitled, text: text, title: title, reference: reference, describe: describe };
})();
