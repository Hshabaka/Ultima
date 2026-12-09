/* Ultima: apply the saved theme before the first paint (no white flash in dark mode).
   Loaded in the <head>, on purpose before the page is drawn. The toggle button lives in app.js. */
try {
  var t0 = localStorage.getItem('ultima.theme');
  if (t0 === 'dark' || t0 === 'oled') {
    document.documentElement.setAttribute('data-theme', t0);
  }
} catch (e) { /* storage blocked: stay light */ }

/* The saved page zoom (50 to 150 percent, 100 by default). It is kept on this device only, so a phone and a computer can differ. */
try {
  var z = parseInt(localStorage.getItem('ultima.zoom'), 10);
  if (z >= 50 && z <= 150 && z !== 100) document.documentElement.style.zoom = String(z / 100);
} catch (e) { /* storage blocked: stay at 100 */ }

/* The status area and browser bar take the page color, so the header never looks like a separate band.
   The color is read from the page itself and follows the light/dark toggle. */
(function () {
  function paint() {
    var bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (!bg) return;
    var all = document.querySelectorAll('meta[name=theme-color]');
    for (var i = all.length - 1; i > 0; i--) all[i].parentNode.removeChild(all[i]);
    var m = all[0];
    if (!m) { m = document.createElement('meta'); m.setAttribute('name', 'theme-color'); document.head.appendChild(m); }
    m.removeAttribute('media');
    m.setAttribute('content', bg);
  }
  function start() {
    paint();
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
