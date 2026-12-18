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
  if (type === 'application/pdf') { renderPdf(); return; }
  var n;
  if (type.indexOf('image/') === 0) { n = document.createElement('img'); n.alt = name; }
  else if (type.indexOf('video/') === 0) { n = document.createElement('video'); n.controls = true; }
  else if (type.indexOf('audio/') === 0) { n = document.createElement('audio'); n.controls = true; }
  else { n = document.createElement('iframe'); n.title = name; }
  n.className = 'view';
  n.src = src;
  document.getElementById('m').appendChild(n);

  /* PDFs: Chrome and other browsers refuse to render blob: PDFs in subframes, and the
     native full-tab viewer showed quarter-height on the user's phone. So the viewer renders
     the document itself with pdf.js onto full-width canvases that fill the window. If that
     is impossible (very old browser, corrupt file), show a message with a download button. */
  function pdfFallback() {
    var m = document.getElementById('m');
    if (m.querySelector('.pdfalt')) return;
    m.textContent = '';
    var fb = document.createElement('div');
    fb.className = 'pdfalt';
    var msg = document.createElement('p');
    msg.textContent = 'This PDF cannot be shown here.';
    var dl = document.createElement('a');
    dl.className = 'dl';
    dl.href = src;
    dl.setAttribute('download', name);
    dl.textContent = 'Download ' + name;
    fb.appendChild(msg);
    fb.appendChild(dl);
    m.appendChild(fb);
  }

  function renderPdf() {
    /* pdf.js 6.5.438 ships only as an ES module (no window.pdfjsLib global), so it is
       loaded with a dynamic import; the vendored file keeps its historical .js name.
       The old isEvalSupported option no longer exists upstream: the eval-based glyph
       path it guarded was removed in the 4.2.67 security fix. This viewer also never
       builds an annotation layer, so embedded PDF scripting never runs. */
    import('./vendor/pdf.min.js').then(function (lib) {
      /* The pdf.js worker ships as text parts joined here into a blob: module worker,
         because the app must stay fully offline: every part is precached by the
         service worker. */
      return Promise.all([1, 2, 3].map(function (i) {
        return fetch('js/vendor/pdf.worker.part' + i + '.txt').then(function (r) { return r.text(); });
      })).then(function (parts) {
        lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob(parts, { type: 'text/javascript' }));
        return fetch(src);
      }).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
        /* JPEG2000 (JPXDecode) and JBIG2/CCITT images are decoded by pdf.js from
           decoder assets under vendor/wasm/ (OpenJPEG and JBIG2, vendored from
           the same pdfjs-dist release); without wasmUrl those images render
           blank, as they did before this was provisioned. The URL must be
           absolute: the worker runs from a blob:, so a relative path would
           resolve against the blob. Every asset is precached by the service
           worker, so decoding works offline too.
           useWasm stays off on purpose: the viewer CSP (unchanged, no
           wasm-unsafe-eval) refuses WebAssembly compilation, so the .wasm
           builds could never run here; pdf.js instead loads the vendored
           *_nowasm_fallback.js builds of the same decoders, which is the
           upstream-supported no-Wasm path. */
        return lib.getDocument({
          data: buf,
          useWasm: false,
          wasmUrl: new URL('js/vendor/wasm/', location.href).href
        }).promise;
      }).then(async function (pdf) {
        var m = document.getElementById('m');
        var wrap = document.createElement('div');
        wrap.className = 'pdfwrap';
        m.appendChild(wrap);
        var dpr = window.devicePixelRatio || 1;
        for (var i = 1; i <= pdf.numPages; i++) {
          var page = await pdf.getPage(i);
          var vp1 = page.getViewport({ scale: 1 });
          var vp = page.getViewport({ scale: (wrap.clientWidth || window.innerWidth) / vp1.width });
          var canvas = document.createElement('canvas');
          canvas.width = Math.round(vp.width * dpr);
          canvas.height = Math.round(vp.height * dpr);
          /* CSS owns the on-screen size (100% of the wrap, height by the page ratio): the sheet's
             always-on vertical scrollbar keeps that width stable, so no crop and no horizontal scroll. */
          wrap.appendChild(canvas);
          var params = { canvasContext: canvas.getContext('2d'), viewport: vp };
          if (dpr !== 1) params.transform = [dpr, 0, 0, dpr, 0, 0];
          await page.render(params).promise;
        }
      });
    }).catch(function () { pdfFallback(); });
  }
})();
