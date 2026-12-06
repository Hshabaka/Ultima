/* Ultima: apply the saved theme before the first paint (no white flash in dark mode).
   Loaded in the <head>, on purpose before the page is drawn. The toggle button lives in app.js. */
try {
  if (localStorage.getItem('ultima.theme') === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch (e) { /* storage blocked: stay light */ }
