/* Ultima file viewer: fills the whole window with a file the app already holds on this device
   (a download, or bytes fetched for this session). It frames one same-origin blob: no network,
   no storage, nothing else. The service worker keeps this page available without a connection,
   so a downloaded file opens fully offline. */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var src = q.get('src') || '', name = (q.get('name') || 'File').slice(0, 200), type = (q.get('type') || '').toLowerCase();
  /* The same list the app uses before it opens anything: nothing that could run script. */
  var SAFE = /^(?:image\/(?!svg\+xml)[\w.+-]+|video\/[\w.+-]+|audio\/[\w.+-]+|application\/pdf|text\/plain)$/;
  var ok = false;
  try {
    var u = new URL(src);
    ok = u.protocol === 'blob:' && u.origin === location.origin && SAFE.test(type);
  } catch (e) { ok = false; }
  if (name) document.title = name;
  if (!ok) { document.getElementById('bad').hidden = false; return; }
  var n;
  if (type.indexOf('image/') === 0) { n = document.createElement('img'); n.alt = name; }
  else if (type.indexOf('video/') === 0) { n = document.createElement('video'); n.controls = true; }
  else if (type.indexOf('audio/') === 0) { n = document.createElement('audio'); n.controls = true; }
  else { n = document.createElement('iframe'); n.title = name; }
  n.className = 'view';
  n.src = src;
  document.getElementById('m').appendChild(n);
})();
