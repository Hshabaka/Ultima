/* Load the saved theme before first paint. The menu uses this same mode list. */
(function () {
  var key = 'ultima.theme', root = document.documentElement;
  var modes = [
    { id: 'light', name: 'Light', icon: 'sun' },
    { id: 'dark', name: 'Dark', icon: 'moon' },
    { id: 'oled', name: 'OLED', icon: 'oled' },
    { id: 'night', name: 'Night', icon: 'night' }
  ];
  function index(id) {
    var i = modes.findIndex(function (mode) { return mode.id === id; });
    return i < 0 ? 0 : i;
  }
  function apply(id) {
    var mode = modes[index(id)];
    if (mode.id === 'light') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', mode.id);
    return mode;
  }
  function current() { return modes[index(root.getAttribute('data-theme'))]; }
  window.UltimaTheme = {
    current: current,
    next: function () {
      var mode = apply(modes[(index(current().id) + 1) % modes.length].id);
      try { localStorage.setItem(key, mode.id); } catch (e) { /* storage blocked */ }
      return mode;
    }
  };
  try { apply(localStorage.getItem(key)); } catch (e) { /* storage blocked: stay light */ }
})();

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
