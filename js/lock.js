/* Ultima lock: REMOVED. The page lock feature is gone (nothing is locked, every page is editable).
   Old lock flags (lk in each page file, and /prefs/home.json) are left in the data untouched, so nothing is lost.
   This stub only keeps the old names that other files call. */
(function () {
  'use strict';
  var U = window.Ultima;
  U.lock = {
    home: false,
    loadHome: async function () { return false; },
    setHome: function () { return Promise.resolve(); },
    sync: function () { return Promise.resolve(); },
    toggle: function () { return Promise.resolve(); }
  };
})();
