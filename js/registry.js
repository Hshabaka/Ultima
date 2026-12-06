/* Ultima view registry and router (part 4).
   Rules:
   - One list of views. Every view has an id, a title, a parent and a render function.
   - "home" is the only root. Every other view must name a parent that exists (no orphans, no loops).
   - One page (index.html). The address uses #/view-id, so the back button works and no extra HTML files exist.
   - Every view needs a Dropbox sign-in. Signed out: a sign-in card instead of the view.
     The landing (home) stays blank when signed out.
   No page content or design lives here yet; views are added later with U.register(). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  U.views = {};
  U.current = 'home';

  /* Add a view: U.register({ id, title, parent, render(container, ctx) }) */
  U.register = function (v) {
    if (!v || !v.id || typeof v.render !== 'function') throw new Error('view needs an id and a render function');
    if (U.views[v.id]) throw new Error('duplicate view ' + v.id);
    if (v.id !== 'home' && !v.parent) throw new Error('view ' + v.id + ' needs a parent');
    U.views[v.id] = v;
  };

  /* Returns a list of problems (empty list = the registry is sound). */
  U.check = function () {
    var bad = [];
    if (!U.views.home) bad.push('missing home');
    Object.keys(U.views).forEach(function (id) {
      var v = U.views[id], seen = {}, p = v.parent, guard = 0;
      if (id !== 'home' && !U.views[v.parent]) bad.push('orphan ' + id + ' (parent ' + v.parent + ')');
      while (p && U.views[p] && guard++ < 50) {
        if (seen[p]) { bad.push('cycle at ' + id); break; }
        seen[p] = 1;
        p = U.views[p].parent;
      }
    });
    return bad;
  };

  /* The chain from home down to a view, e.g. ['home', 'lists', 'groceries']. */
  U.path = function (id) {
    var out = [], v = U.views[id], guard = 0;
    while (v && guard++ < 50) { out.unshift(v.id); v = v.parent && U.views[v.parent]; }
    return out;
  };

  U.go = function (id) { location.hash = id === 'home' ? '' : '#/' + id; };

  /* Draw the view named by the address. Called on address change and when the sign-in state changes.
     Two address forms:
       #/<view-id>   a registered view
       #/p/<id>      a page the user created (a node in the tree). No page screen exists yet:
                     the form is accepted and handed to U.page when it arrives. */
  U.refresh = function () {
    var box = document.getElementById('view');
    if (!box) return;
    var page = (location.hash.match(/^#\/p\/([\w-]+)$/) || [])[1];
    var id = page ? 'p/' + page : (location.hash.match(/^#\/([\w-]+)$/) || [])[1] || 'home';
    if (!page && (!U.views[id] || U.check().length)) id = 'home';
    var v = U.views[id];
    U.current = id;
    box.textContent = '';
    var signedIn = U.session.signedIn();
    document.title = id === 'home' || !signedIn ? 'Ultima' : (v ? 'Ultima \u00b7 ' + v.title : 'Ultima');
    if (!signedIn) {
      if (id !== 'home') {
        var gate = el('div', null, 'gate');
        gate.appendChild(el('p', 'Sign in with Dropbox to see this page.'));
        var b = el('button', 'Continue with Dropbox');
        b.type = 'button';
        b.onclick = function () { U.session.login(); };
        gate.appendChild(b);
        box.appendChild(gate);
      }
      return;
    }
    try {
      if (page) { if (U.page && U.page.render) U.page.render(box, { id: page }); }
      else v.render(box, { id: id });
    } catch (e) {
      box.textContent = '';
      box.appendChild(el('p', 'This page could not load.', 'gate'));
    }
  };
  addEventListener('hashchange', function () { U.refresh(); });

  /* The landing. Nothing on it yet. */
  U.register({ id: 'home', title: 'Home', parent: null, render: function () {} });
})();
