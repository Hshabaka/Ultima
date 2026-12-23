/* Optional Cloud attachment chooser. Its account and data actions are unchanged. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;
  U.cloudPicker = function (provider, deps, sameSession) {
    var { heading, button, warn, reason, names, fileName, ibtn, option, linkPath, valid, SAVED } = deps;
    async function forgetReviewed(row, check) {
      if (row.path !== await linkPath(row.item)) return false;
      var removed = false;
      await U.data.change(row.path, function (text, record) {
        check();
        if (!record || record.v !== row.version || text !== row.text || record.conflict && Object.keys(record.conflict).length) return;
        removed = true;
        return null;
      });
      return removed;
    }
    async function saved(provider) {
      var records = await U.data.list(SAVED + provider + '-'), rows = [];
      records.forEach(function (r) {
        try {
          var j = JSON.parse(r.content), v = valid(j.item);
          if (v && v.provider === provider) rows.push({ item: v, place: String(j.place || 'Home'), path: r.path, version: r.v, text: r.content });
        } catch (e) { /* invalid record */ }
      });
      return rows;
    }
    return new Promise(function (resolve) {
      var flow = 0, done = false;
      function accountCurrent() {
        if (U.session.changing || !sameSession()) {
          var error = new Error('The cloud account changed. Open the file picker again.'); error.kind = 'picker-account'; throw error;
        }
      }
      function finish(item) { if (done) return; done = true; resolve(item || null); }
      function screen(title, body, onCancel, extra) { var f = ++flow; heading(title, provider, body, function () { if (flow === f) { if (onCancel) onCancel(); finish(); } }, extra); }
      function picked(item) { if (done) return; finish(item); ++flow; U.modal.close(); }
      function startUpload(file) {
        if (done || !file) return;
        try { accountCurrent(); }
        catch (e) { ++flow; U.modal.close(); finish(); warn('Upload not started', e.message); return; }
        var body = el('div'), meter = el('progress', null, 'cl-meter'), ctl = new AbortController();
        meter.max = 100; meter.value = 0; meter.setAttribute('aria-label', 'Upload progress');
        var filename = el('p', null, 'cl-current'); fileName(filename, file.name);
        body.appendChild(filename); body.appendChild(meter);
        var cancel = button('Cancel upload', 'ubtn'); cancel.onclick = function () { U.modal.close(); }; body.appendChild(cancel);
        screen('Uploading to ' + names[provider], body, function () { ctl.abort(); });
        U.cloudFiles.upload(provider, file, function (n, total) { meter.value = total ? 100 * n / total : 100; }, ctl.signal, accountCurrent)
          .then(function (item) {
            if (done) return;
            try { accountCurrent(); }
            catch (e) {
              ++flow; U.modal.close(); finish();
              warn('Uploaded file not linked', 'The cloud account changed. The file was uploaded to the original account, but it was not linked here.'); return;
            }
            picked(item);
          }).catch(function (e) {
            if (done) return;
            ++flow; U.modal.close(); finish();
            warn('Upload did not finish', e && e.kind === 'picker-account' ?
              'The cloud account changed. The file was not linked. Check the app folder in the original account before trying again.' :
              reason(e, 'The file was not linked. Check the app folder before trying again.'));
          });
      }
      /* The provider window: the app's cloud folder and the saved links, with Upload file beside the close X. */
      function browser(f) {
        var body = el('div'), tabs = el('div', null, 'cl-tabs'), list = el('div', null, 'picklist cl-list'), serialId = 0;
        var folder = button('App folder'), remembered = button('Saved links');
        tabs.appendChild(folder); tabs.appendChild(remembered); body.appendChild(tabs); body.appendChild(list);
        body.appendChild(f);
        var up = ibtn('Upload file', 'upload'); up.classList.add('cl-headbtn');
        up.onclick = function () { f.click(); };
        screen(names[provider], body, null, up);
        async function load(showSaved) {
          var id = ++serialId;
          folder.setAttribute('aria-pressed', showSaved ? 'false' : 'true'); remembered.setAttribute('aria-pressed', showSaved ? 'true' : 'false');
          list.replaceChildren(el('p', 'Loading files…', 'cl-current'));
          try {
            var rows = showSaved ? await saved(provider) : (await U.cloudFiles.list(provider)).map(function (item) { return { item: item }; });
            if (done || id !== serialId) return;
            rows.sort(function (a, b) { return U.fields.compareDisplayName(a.item.name, b.item.name); });
            list.replaceChildren();
            if (!rows.length) list.appendChild(el('p', showSaved ? 'No saved links.' : 'No files in the Ultima Cloud files folder.', 'cl-current'));
            rows.forEach(function (r) {
              var link = option(r.item.name, showSaved ? 'Last linked in ' + r.place : 'Link file', provider, function () {
                function check() {
                  accountCurrent();
                  if (done || id !== serialId) throw new Error('The file picker was closed.');
                }
                if (!showSaved) {
                  try { check(); picked(r.item); }
                  catch (e) { list.replaceChildren(el('p', reason(e, 'Could not link this file.'), 'cl-error')); }
                  return;
                }
                link.disabled = true;
                (async function () {
                  try {
                    check(); var item = await U.cloudFiles.metadata(r.item, check); check(); picked(item);
                  } catch (e) {
                    if (done || id !== serialId) return;
                    var old = list.querySelector('.cl-error'); if (old) old.remove();
                    if (e && e.kind === 'notfound') {
                      var removed;
                      try { removed = await forgetReviewed(r, check); }
                      catch (err) { if (!done && id === serialId) list.appendChild(el('p', reason(err, 'Could not update the saved link. It was kept.'), 'cl-error')); return; }
                      if (done || id !== serialId) return;
                      if (removed) {
                        link.remove();
                        if (!list.querySelector('.cl-action')) list.appendChild(el('p', 'No saved links.', 'cl-current'));
                      }
                      list.appendChild(el('p', removed ? 'Cloud file not found. The saved link was removed.' : 'Cloud file not found. The saved link changed and was kept. Reopen Saved links to review it.', 'cl-error'));
                    } else list.appendChild(el('p', reason(e, 'Could not link this file.'), 'cl-error'));
                  } finally { link.disabled = false; }
                })();
              });
              fileName(link.querySelector('.cl-label'), r.item.name);
              if (showSaved) {
                var place = link.querySelector('.cl-detail');
                place.replaceChildren('Last linked in ', el('bdi', r.place));
              }
              link.appendChild(el('span', 'Link', 'cl-link-hint'));
              link.setAttribute('aria-label', r.item.name + ' ' + (showSaved ? 'Last linked in ' + r.place : 'Link file'));
              list.appendChild(link);
            });
          } catch (e) { if (!done && id === serialId) list.replaceChildren(el('p', reason(e, 'Could not list the files.'), 'cl-error')); }
        }
        folder.onclick = function () { load(false); }; remembered.onclick = function () { load(true); }; load(false);
      }
      var r = U.session.get(provider), f = document.createElement('input');
      if (!r || !r.auth.signedIn()) { var b0 = el('div'); b0.appendChild(el('p', 'Connect ' + names[provider] + ' in Settings first.', 'cl-current')); screen(names[provider], b0); return; }
      f.type = 'file'; f.className = 'filein'; f.tabIndex = -1; f.setAttribute('aria-label', 'File or photo to upload');
      f.onchange = function () { startUpload(f.files && f.files[0]); };
      browser(f);
    });
  };
})();
