/* Ultima file viewer: fills the whole window with a file the app already holds on this device
   (a download, or bytes fetched for this session). It renders one same-origin blob without navigating
   to it. The service worker keeps the viewer offline and prepares PDF dependencies when first used. */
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
  if (type === 'text/plain') { renderText(); return; }
  var n;
  if (type.indexOf('image/') === 0) { n = document.createElement('img'); n.alt = name; }
  else if (type.indexOf('video/') === 0) { n = document.createElement('video'); n.controls = true; }
  else if (type.indexOf('audio/') === 0) { n = document.createElement('audio'); n.controls = true; }
  if (!n) { document.getElementById('bad').hidden = false; return; }
  n.className = 'view';
  n.src = src;
  document.getElementById('m').appendChild(n);

  async function renderText() {
    // Bound the read before decoding. Large or unsupported text remains available as a download.
    var maxPreviewBytes = 1024 * 1024;
    try {
      var response = await fetch(src);
      if (!response.ok) throw new Error('Text preview unavailable');
      var length = Number(response.headers.get('Content-Length'));
      if (length > maxPreviewBytes) {
        if (response.body) await response.body.cancel().catch(function () {});
        throw new Error('Text preview too large');
      }
      var reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
      var size = 0, chunks = [];
      try {
        while (true) {
          var chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > maxPreviewBytes) throw new Error('Text preview too large');
          chunks.push(decoder.decode(chunk.value, { stream: true }));
        }
        chunks.push(decoder.decode());
      } catch (e) {
        await reader.cancel().catch(function () {});
        throw e;
      } finally {
        reader.releaseLock();
      }
      var contents = chunks.join('');
      var text = document.createElement('pre');
      text.className = 'textview';
      text.textContent = contents;
      document.getElementById('m').appendChild(text);
    } catch (e) {
      downloadFallback('This text file cannot be shown here.');
    }
  }

  /* PDFs: Chrome and other browsers refuse to render blob: PDFs in subframes, and the
     native full-tab viewer showed quarter-height on the user's phone. So the viewer renders
     the document itself with pdf.js onto full-width canvases that fill the window. If that
     is impossible (very old browser, corrupt file), show a message with a download button. */
  function downloadFallback(message) {
    var m = document.getElementById('m');
    if (m.querySelector('.pdfalt')) return;
    m.textContent = '';
    var fb = document.createElement('div');
    fb.className = 'pdfalt';
    var msg = document.createElement('p');
    msg.textContent = message;
    var dl = document.createElement('a');
    dl.className = 'dl';
    dl.href = src;
    dl.setAttribute('download', name);
    dl.textContent = 'Download ' + name;
    fb.appendChild(msg);
    fb.appendChild(dl);
    m.appendChild(fb);
  }

  function pdfResponse(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('PDF resource could not be read');
      return r;
    });
  }

  async function layoutPdf(pdf, task) {
    var wrap = document.createElement('div');
    wrap.className = 'pdfwrap';
    document.getElementById('m').appendChild(wrap);
    var records = [], near = new Set(), filling = false, stopped = false;
    var watch = new IntersectionObserver(function (changes) {
      changes.forEach(function (change) {
        var row = records[Number(change.target.dataset.pdfPage) - 1];
        if (change.isIntersecting) near.add(row);
        else { near.delete(row); release(row); }
      });
      if (near.size) void paintNext();
    }, { root: wrap, rootMargin: '90% 0px' });
    function release(row) {
      if (row.task) { row.task.cancel(); return; }
      if (!row.canvas.width) return;
      row.canvas.width = row.canvas.height = 0;
      row.page.cleanup();
    }
    function closeViewer() {
      if (stopped) return;
      stopped = true;
      watch.disconnect();
      near.clear();
      records.forEach(release);
      void task.destroy().catch(function () {});
    }
    async function paintNext() {
      if (filling || stopped) return;
      filling = true;
      try {
        while (!stopped) {
          var top = wrap.getBoundingClientRect().top, from = Math.max(0, wrap.clientHeight / 2);
          var row = Array.from(near).filter(function (r) { return !r.canvas.width; }).sort(function (a, b) {
            return Math.abs(a.canvas.getBoundingClientRect().top - top - from) - Math.abs(b.canvas.getBoundingClientRect().top - top - from);
          })[0];
          if (!row) break;
          var width = wrap.clientWidth || window.innerWidth;
          var vp = row.page.getViewport({ scale: width / row.width });
          var dpr = Math.min(window.devicePixelRatio || 1, 2, 8192 / Math.max(vp.width, vp.height),
            Math.sqrt(4194304 / (vp.width * vp.height)));
          row.canvas.width = Math.max(1, Math.round(vp.width * dpr));
          row.canvas.height = Math.max(1, Math.round(vp.height * dpr));
          var cancelled = false;
          try {
            row.task = row.page.render({ canvasContext: row.canvas.getContext('2d'), viewport: vp, transform: dpr === 1 ? null : [dpr, 0, 0, dpr, 0, 0] });
            await row.task.promise;
          } catch (error) {
            if (error.name !== 'RenderingCancelledException') throw error;
            cancelled = true;
          } finally {
            row.task = null;
            if (cancelled || !near.has(row) || stopped) release(row);
          }
        }
      } catch (error) {
        closeViewer();
        downloadFallback('This PDF cannot be shown here.');
      } finally { filling = false; }
    }
    window.addEventListener('pagehide', function (event) { if (!event.persisted) closeViewer(); });
    try {
      for (var i = 1; i <= pdf.numPages && !stopped; i++) {
        var page = await pdf.getPage(i), full = page.getViewport({ scale: 1 });
        if (stopped) break;
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 0;
        canvas.dataset.pdfPage = i;
        canvas.style.aspectRatio = full.width + ' / ' + full.height;
        records.push({ page: page, width: full.width, canvas: canvas, task: null });
        wrap.appendChild(canvas);
        watch.observe(canvas);
      }
    } catch (error) { closeViewer(); throw error; }
  }

  function prepareOfflinePdf() {
    var worker = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!worker) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var channel = new MessageChannel();
      function done(ready) { clearTimeout(timer); channel.port1.close(); resolve(ready); }
      var timer = setTimeout(function () { done(false); }, 12000);
      channel.port1.onmessage = function (event) { done(event.data === true); };
      try { worker.postMessage('prepare-pdf', [channel.port2]); }
      catch (e) { done(false); }
    });
  }

  async function renderPdf() {
    var status = document.createElement('p');
    status.className = 'pdfstatus';
    status.setAttribute('role', 'status');
    document.body.classList.add('pdf-viewer');
    document.body.prepend(status);
    status.textContent = navigator.onLine ? 'Preparing the PDF viewer for offline use…' : 'Checking offline PDF availability…';
    var ready = await prepareOfflinePdf();
    if (!ready && !navigator.onLine) {
      status.textContent = 'Open a PDF while online to prepare the viewer for offline use.';
      downloadFallback('This PDF cannot be shown here.');
      return;
    }
    status.textContent = ready ? 'PDF viewer ready offline for files saved on this device.' :
      'Offline viewing is not ready. Open a PDF online again to prepare it.';
    if (ready) setTimeout(function () { status.remove(); }, 4500);
    /* pdf.js 6.5.438 ships only as an ES module (no window.pdfjsLib global), so it is
       loaded with a dynamic import; the vendored file keeps its historical .js name.
       The old isEvalSupported option no longer exists upstream: the eval-based glyph
       path it guarded was removed in the 4.2.67 security fix. This viewer also never
       builds an annotation layer, so embedded PDF scripting never runs. */
    import('./vendor/pdf.min.js').then(function (lib) {
      /* The pdf.js worker ships as text parts joined here into a blob: module worker,
         with the prepared parts supplied by the service worker when available. */
      return Promise.all([1, 2, 3].map(function (i) {
        return pdfResponse('js/vendor/pdf.worker.part' + i + '.txt').then(function (r) { return r.text(); });
      })).then(function (parts) {
        lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob(parts, { type: 'text/javascript' }));
        return pdfResponse(src);
      }).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
        /* JPEG2000 (JPXDecode) and JBIG2/CCITT images are decoded by pdf.js from
           decoder assets under vendor/wasm/ (OpenJPEG and JBIG2, vendored from
           the same pdfjs-dist release); without wasmUrl those images render
           blank, as they did before this was provisioned. The URL must be
           absolute: the worker runs from a blob:, so a relative path would
           resolve against the blob. The optional asset group includes both decoders, so prepared PDFs
           can render even if the decoders were not previously used.
           useWasm stays off on purpose: the viewer CSP (unchanged, no
           wasm-unsafe-eval) refuses WebAssembly compilation, so the .wasm
           builds could never run here; pdf.js instead loads the vendored
           *_nowasm_fallback.js builds of the same decoders, which is the
           upstream-supported no-Wasm path. */
        var task = lib.getDocument({
          data: buf,
          useWasm: false,
          wasmUrl: new URL('js/vendor/wasm/', location.href).href
        });
        return task.promise.then(function (pdf) { return layoutPdf(pdf, task); });
      });
    }).catch(function () { downloadFallback('This PDF cannot be shown here.'); });
  }
})();
