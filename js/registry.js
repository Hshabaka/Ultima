/* Ultima view registry and router.
   Rules:
   - One list of views. Every view has an id, a title, a parent and a render function.
   - "home" is the only root. Every other view must name a parent that exists (no orphans, no loops).
   - One page (index.html). The address uses #/view-id, so the back button works and no extra HTML files exist.
   - Editing needs a sign-in (any store). Signed out with a local copy on this device, every
     address shows that copy read-only with export (backup.js); signed out with nothing
     stored, a sign-in card instead of the view.
   No page content or design lives here yet; views are added later with U.register(). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  U.views = {};
  U.current = 'home';
  U._renderSeq = 0;

  /* Escape layers (B22): every overlay/menu that Escape can dismiss pushes
     itself here when it opens and releases when it closes, in opening order.
     One Escape closes only the last-opened (top) layer and is then consumed,
     so no other layer or editing handler sees the same keypress; the next
     Escape closes the next layer. A layer opened from another's onClose is a
     new top layer and survives the Escape that closed its predecessor.
     push(close, { isOpen, canDismiss }) returns an idempotent release().
     isOpen lets a stale entry (closed by a path that missed its release) be
     pruned instead of swallowing an Escape; canDismiss(event) returning
     false (e.g. selection while typing) leaves the keypress to the local
     editing handler and closes nothing underneath either. One physical
     press closes one layer: auto-repeat keydowns from holding Escape down
     are swallowed here, so they close neither the next layer nor reach a
     local Escape handler underneath; only a fresh press acts again. */
  var escapeStack = [];
  U.layers = {
    push: function (close, opts) {
      var entry = { close: close, isOpen: opts && opts.isOpen, canDismiss: opts && opts.canDismiss };
      escapeStack.push(entry);
      return function release() {
        var i = escapeStack.indexOf(entry);
        if (i >= 0) escapeStack.splice(i, 1);
      };
    },
    count: function () { return escapeStack.length; }
  };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.isComposing) return;
    if (e.repeat) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.defaultPrevented) return;
    while (escapeStack.length) {
      var top = escapeStack[escapeStack.length - 1];
      if (top.isOpen && !top.isOpen()) { escapeStack.pop(); continue; }
      if (top.canDismiss && !top.canDismiss(e)) return;
      escapeStack.pop();
      e.preventDefault();
      e.stopPropagation();
      top.close();
      return;
    }
  }, true);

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

  var afterSwap = null, pendingGraphOrigin = null, graphVisit = null;
  U.go = function (id, reveal, options) {
    var hash = id === 'home' ? '' : '#/' + id;
    if (hash === location.hash) { if (reveal) reveal(); return; }
    pendingGraphOrigin = id === 'graph' && options && options.graphOrigin || null;
    if (reveal) afterSwap = reveal; // Keep the dial backdrop until the new content is in place.
    location.hash = hash;
  };
  function finishSwap() {
    U._fade = false;
    if (!afterSwap) return;
    var reveal = afterSwap;
    afterSwap = null;
    reveal();
  }

  /* Draw the view named by the address. Called on address change and when the sign-in state changes.
     Three address forms:
       #/<view-id>   a registered view
       #/p/<id>      a page the user created (a node in the tree), drawn by U.page
       #/t/<id>      a tag page (a supertag definition), drawn by U.tagpage */
  function refreshView() {
    var box = document.getElementById('view');
    if (!box) return;
    var page = (location.hash.match(/^#\/p\/([\w-]+)$/) || [])[1];
    var tag = (location.hash.match(/^#\/t\/([\w-]+)$/) || [])[1];
    var htab = (location.hash.match(/^#\/h\/([\w-]+)$/) || [])[1];
    var id = page ? 'p/' + page : tag ? 't/' + tag : htab ? 'h/' + htab : (location.hash.match(/^#\/([\w-]+)$/) || [])[1] || 'home';
    if (!page && !tag && !htab && (!U.views[id] || U.check().length)) id = 'home';
    var v = U.views[id];
    var previous = U.current;
    U.current = id;
    var seq = ++U._renderSeq;
    var signedIn = U.session.signedIn();
    if (id !== 'graph' || !signedIn) graphVisit = null;
    else if (!graphVisit) graphVisit = { origin: pendingGraphOrigin, isolation: null, initialized: false };
    pendingGraphOrigin = null;
    if (previous === 'tasks' && (id !== 'tasks' || !signedIn) && U.tasksHub) U.tasksHub.leave();
    function retireConnectedOutline() { if (U.outline) U.outline.retireConnected(); }
    document.title = id === 'home' || !signedIn ? 'Ultima' : (v ? 'Ultima \u00b7 ' + v.title : 'Ultima');
    if (!signedIn) {
      if (U.itemHeader) U.itemHeader(null);
      retireConnectedOutline();
      box.textContent = '';
      /* The cleared view no longer backs the add bar: free it and hide it, or it floats over the sign-in card */
      if (U.outline && U.outline.addbar) { U.outline.addbar.unpark(); U.outline.addbar.sync(); }
      var gate = function () {
        if (seq !== U._renderSeq || U.session.signedIn()) return;
        box.textContent = '';
        finishSwap();
        var card = el('div', null, 'gate');
        card.appendChild(el('h1', 'Sign in to Ultima'));
        card.appendChild(el('p', 'Open your workspace with Dropbox or OneDrive.'));
        U.remotes.forEach(function (rm) {
          var b = el('button', 'Continue with ' + rm.name);
          b.type = 'button';
          b.onclick = function () { U.session.login(rm.id); };
          card.appendChild(b);
        });
        box.appendChild(card);
      };
      /* A local copy must stay reachable when a provider sign-in is down or expired:
         read + export only, clearly labeled, no edits queued (backup.js). */
      U.data.snapshot().then(function (local) {
        if (seq !== U._renderSeq || U.session.signedIn()) return;
        if (!local.files.some(function (r) { return !r.deleted; }) && !(local.queue || []).length) { gate(); return; }
        var hint = el('p', 'Loading the read-only local copy…', 'gate');
        hint.setAttribute('role', 'status'); box.appendChild(hint); finishSwap();
        return U.loadBackup(false).then(function (backup) {
          if (seq !== U._renderSeq || U.session.signedIn()) return;
          var ready = document.createDocumentFragment();
          return Promise.resolve(backup.renderReadOnly(ready)).then(function () {
            if (seq === U._renderSeq && !U.session.signedIn()) hint.replaceWith(ready);
          });
        }).catch(function () {
          if (!hint.isConnected || seq !== U._renderSeq || U.session.signedIn()) return;
          hint.textContent = 'The local copy could not open. Your files were not changed. ';
          var retry = el('button', 'Try local copy again'); retry.type = 'button';
          retry.onclick = function () { U.refresh(); }; hint.appendChild(retry);
        });
      }, gate);
      return;
    }
    try {
      /* Views render asynchronously. Render into a detached box and swap in only if this is still
         the latest render, so two quick renders (address change + refresh) never double the page. */
      /* Free a bar parked by the previous view before its box is cleared; the new view re-parks it if it wants it. */
      if (U.outline && U.outline.addbar) U.outline.addbar.unpark();
      var host = document.createElement('div'), itemHeader = null;
      var swap = function () {
        if (seq !== U._renderSeq) return;
        retireConnectedOutline();
        box.textContent = '';
        while (host.firstChild) box.appendChild(host.firstChild);
        if (U.itemHeader) U.itemHeader(itemHeader);
        if (afterSwap) box.classList.remove('vfade');
        if (U._fade && !afterSwap) { box.classList.remove('vfade'); void box.offsetWidth; box.classList.add('vfade'); }   /* a short fade when the page changes, not on a redraw (class kept apart from .vin, the value-input style) */
        /* Selection can survive a refresh on this route; its new host was detached during draw. */
        if (U.select) {
          var list = id === 'tasks' && box.querySelector('.tklist');
          U.select.setTaskView(list ? list.taskSelection : null);
          U.select.place();
        }
        /* The add bar reads the outline host's connected state, which is only true now that the host is in the page. */
        if (U.outline && U.outline.addbar) U.outline.addbar.sync();
        finishSwap();
      };
      var fail = function () {
        if (seq !== U._renderSeq) return;
        if (U.itemHeader) U.itemHeader(null);
        retireConnectedOutline();
        box.textContent = '';
        box.appendChild(el('p', 'This page could not load.', 'gate'));
        if (U.outline && U.outline.addbar) U.outline.addbar.sync();
        finishSwap();
      };
      var r;
      if (page) { if (U.page && U.page.render) r = U.page.render(host, { id: page, seq: seq, setHeader: function (next) { itemHeader = next; } }); }
      else if (tag) r = renderTagPage(host, { id: tag, seq: seq });
      else if (htab) { if (U.home && U.home.renderTab) r = U.home.renderTab(host, { id: htab, seq: seq }); }
      else r = v.render(host, { id: id, seq: seq, graphVisit: id === 'graph' ? graphVisit : null });
      if (r && typeof r.then === 'function') r.then(swap, fail); else swap();
    } catch (e) {
      if (U.itemHeader) U.itemHeader(null);
      retireConnectedOutline();
      box.textContent = '';
      box.appendChild(el('p', 'This page could not load.', 'gate'));
      finishSwap();
    }
  }

  /* Keep routes, alerts and breadcrumbs on the same refresh entry point.
     Listeners run after render is scheduled, in their existing registration order. */
  var refreshListeners = [];
  U.onRefresh = function (listen) { refreshListeners.push(listen); };
  U.refresh = function () {
    refreshView();
    refreshListeners.forEach(function (listen) { listen(); });
  };
  /* In-app navigation marker: every address the app itself opens gets a numbered history state, so a
     Back button can tell a real in-app step from an entry that would leave the app (see itempage.js). */
  var navN = 0;
  if (!history.state || !history.state.u) history.replaceState({ u: 1, n: 0 }, '');
  addEventListener('hashchange', function () {
    if (!history.state || !history.state.u) history.replaceState({ u: 1, n: ++navN }, '');
    U._fade = true; U.refresh();
  });

  /* A normal tap on a link to an Ultima page stays in this app's history, even if
     the link is rendered with target=_blank. Modified clicks still open a new tab. */
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target !== '_blank' || a.hasAttribute('download')) return;
    var dest = new URL(a.href);
    if (dest.origin !== location.origin || dest.pathname !== location.pathname || dest.search !== location.search) return;
    if (!/^#\/p\/[\w-]+$/.test(dest.hash)) return;
    e.preventDefault();
    U.go(dest.hash.slice(2));
  }, true);

  /* Preserve the route and its place in the path bar without loading the Graph
     screen for Home, sign-in or any other view. The shell pins the bytes it
     expects, so an already-open tab cannot execute a different Graph version. */
  var graphIntegrity = document.currentScript && document.currentScript.dataset.graphIntegrity;
  var graphLoad;
  function loadGraph() {
    if (U.graphRender) return Promise.resolve(U.graphRender);
    if (!graphLoad) {
      graphLoad = new Promise(function (resolve, reject) {
        if (!graphIntegrity) { reject(new Error('Graph version is missing')); return; }
        var script = document.createElement('script');
        script.integrity = graphIntegrity;
        script.src = 'js/graph.js';
        var timer = setTimeout(function () { finish(false); }, 12000);
        function finish(loaded) {
          clearTimeout(timer);
          script.onload = script.onerror = null;
          script.remove();
          if (loaded && U.graphRender) resolve(U.graphRender);
          else reject(new Error('Graph version did not load'));
        }
        script.onload = function () { finish(true); };
        script.onerror = function () { finish(false); };
        document.head.appendChild(script);
      }).catch(function (err) { graphLoad = null; throw err; });
    }
    return graphLoad;
  }
  U.register({ id: 'graph', title: 'Graph', parent: 'home', render: function (box, ctx) {
    if (U.graphRender) return U.graphRender(box, ctx.graphVisit);
    /* Swap in an explicit loading state immediately so the Home dial releases
       its backdrop even when fetching the optional module takes a while. */
    var card = el('div', null, 'gate'), text = el('p', 'Loading Graph…');
    text.setAttribute('role', 'status');
    card.appendChild(text); box.appendChild(card);
    function active() { return card.isConnected && ctx.seq === U._renderSeq; }
    function failed() {
      if (!active()) return;
      text.textContent = 'Graph could not load. Try again, or refresh after saving your edits.';
      var retry = el('button', 'Try Graph again');
      retry.type = 'button';
      retry.onclick = function () { U.refresh(); };
      card.appendChild(retry);
    }
    loadGraph().then(function (render) {
      if (!active()) return;
      var ready = document.createDocumentFragment();
      render(ready, ctx.graphVisit);
      card.replaceWith(ready);
    }).catch(failed);
  } });

  /* The Tags overview stays eager. Load the detail only on #/t/ and keep the
     exact release's script in the existing precache for a first offline visit. */
  var tagpageIntegrity = document.currentScript && document.currentScript.dataset.tagpageIntegrity;
  var tagpageLoad;
  function loadTagPage() {
    if (!tagpageLoad) {
      tagpageLoad = new Promise(function (resolve, reject) {
        if (!tagpageIntegrity) { reject(new Error('Tag page version is missing')); return; }
        var script = document.createElement('script');
        script.integrity = tagpageIntegrity;
        script.src = 'js/tagpage.js';
        var timer = setTimeout(function () { finish(false); }, 12000);
        function finish(loaded) {
          clearTimeout(timer);
          script.onload = script.onerror = null;
          script.remove();
          if (loaded && U.tagpage && U.tagpage.render) resolve(U.tagpage.render);
          else reject(new Error('Tag page version did not load'));
        }
        script.onload = function () { finish(true); };
        script.onerror = function () { finish(false); };
        document.head.appendChild(script);
      }).catch(function (err) { tagpageLoad = null; throw err; });
    }
    return tagpageLoad;
  }
  function renderTagPage(box, ctx) {
    if (U.tagpage && U.tagpage.render) return U.tagpage.render(box, ctx);
    var card = el('div', null, 'gate'), text = el('p', 'Loading tag…');
    text.setAttribute('role', 'status');
    card.appendChild(text); box.appendChild(card);
    function active() { return card.isConnected && ctx.seq === U._renderSeq; }
    loadTagPage().then(async function (render) {
      if (!active()) return;
      var ready = document.createDocumentFragment();
      await render(ready, ctx);
      if (active()) card.replaceWith(ready);
    }).catch(function () {
      if (!active()) return;
      text.textContent = 'This tag could not load. Try again, or refresh after saving your edits.';
      var retry = el('button', 'Try tag again');
      retry.type = 'button'; retry.onclick = function () { U.refresh(); };
      card.appendChild(retry);
    });
  }

  /* Backup readers and ZIP code are both in the release cache. Load only the
     parts a workflow needs, matching the exact signed-out or signed-in shell. */
  var registryData = document.currentScript && document.currentScript.dataset;
  function pinnedLoader(name, pin, installed, label) {
    var pending;
    return function () {
      if (installed()) return Promise.resolve(installed());
      if (!pending) {
        pending = new Promise(function (resolve, reject) {
          if (!pin) { reject(new Error('The ' + label + ' version is missing.')); return; }
          var script = document.createElement('script');
          script.src = 'js/' + name + '.js'; script.integrity = pin;
          var timer = setTimeout(function () { finish(false); }, 12000);
          function finish(loaded) {
            clearTimeout(timer);
            script.onload = script.onerror = null; script.remove();
            if (loaded && installed()) resolve(installed());
            else reject(new Error('The ' + label + ' could not load. Try again.'));
          }
          script.onload = function () { finish(true); };
          script.onerror = function () { finish(false); };
          document.head.appendChild(script);
        }).catch(function (err) { pending = null; throw err; });
      }
      return pending;
    };
  }
  var loadBackup = pinnedLoader('backup', registryData && registryData.backupIntegrity, function () { return U.backup; }, 'backup tools');
  var loadZip = pinnedLoader('zip', registryData && registryData.zipIntegrity, function () { return U.zip; }, 'backup tools');
  U.loadCloudPicker = pinnedLoader('cloud-picker', registryData && registryData.cloudPickerIntegrity, function () { return U.cloudPicker; }, 'cloud file picker');
  U.loadBackup = function (zip) {
    if (!zip) return loadBackup();
    return Promise.all([loadBackup(), loadZip()]).then(function (parts) { return parts[0]; });
  };

  /* The signed-in Home outline is supplied by home.js. */
  U.register({ id: 'home', title: 'Home', parent: null, render: function (box, ctx) { if (U.home && U.home.render) return U.home.render(box, ctx); } });
})();
