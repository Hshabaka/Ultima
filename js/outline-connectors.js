/* Shared SVG connectors for the outline, page pickers, and Tasks. */
(function () {
  'use strict';
  window.Ultima.outlineConnectors = function (Zf) {
    // Tasks retains its own row connectors. The thread layer never takes pointer input.
    var threadSeq = 0;
    function threadLayer(svg, center, group) {
      var ns = svg.namespaceURI, defs = document.createElementNS(ns, 'defs');
      var id = 'outline-thread-' + (++threadSeq) + '-', i = 0;
      svg.classList.add('reference-thread');
      svg.appendChild(defs);
      function point(item) {
        var b = group.dot(item);
        return b && b.getClientRects().length ? center(b) : null;
      }
      function draw(kind, d, a, b, color, start, middle, end) {
        var g = document.createElementNS(ns, 'linearGradient'), key = id + (++i);
        g.id = key;
        g.setAttribute('gradientUnits', 'userSpaceOnUse');
        Object.entries({ x1: a.x, x2: b.x, y1: a.y, y2: b.y }).forEach(function (v) { g.setAttribute(v[0], v[1]); });
        [start, middle, end].forEach(function (opacity, j) {
          var stop = document.createElementNS(ns, 'stop');
          stop.setAttribute('offset', j / 2);
          stop.setAttribute('stop-color', color);
          stop.setAttribute('stop-opacity', opacity);
          g.appendChild(stop);
        });
        defs.appendChild(g);
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('class', kind);
        path.setAttribute('d', d);
        path.setAttribute('stroke', 'url(#' + key + ')');
        svg.appendChild(path);
      }
      function ends(rows) {
        var a = 0, z = rows.length - 1, first, last;
        while (a <= z && !(first = point(rows[a]))) a++;
        while (z > a && !(last = point(rows[z]))) z--;
        return first ? [first, last || first] : [];
      }
      var roots = group.rootSpine ? ends(group.roots) : [];
      if (roots[0] !== roots[1]) {
        var a = roots[0], z = roots[1];
        draw('thread-spine', 'M' + a.x + ' ' + a.y + 'V' + z.y, a, z, 'var(--outline-spine)', .41, .21, .34);
      }
      group.rows.forEach(function (item) {
        var kids = ends(group.children(item));
        if (!kids.length) return;
        var a = point(item);
        if (!a) return;
        var b = kids[0], z = kids[1];
        var color = group.dot(item).style.getPropertyValue('--c').trim() || 'var(--muted)';
        var start = { x: a.x, y: a.y + 3.4 }, dir = Math.sign(b.x - a.x);
        var r = Math.max(0, Math.min(13, Math.abs(b.x - a.x) * .59, (b.y - start.y) * .63));
        var d = 'M' + a.x + ' ' + start.y + 'V' + (b.y - r) + 'C' + a.x + ' ' + (b.y - r * .39) + ' ' +
          (a.x + dir * r * .46) + ' ' + b.y + ' ' + (a.x + dir * r) + ' ' + b.y + 'H' + b.x;
        draw('thread-elbow', d, start, b, color, .23, .11, .23);
        if (b !== z) draw('thread-siblings', 'M' + b.x + ' ' + b.y + 'V' + z.y, b, z, color, .18, .14, .038);
      });
      return i > 0;
    }
    function connectorCanvas(wrap) {
      var old = wrap.querySelector(':scope > svg.conn');
      if (old) old.remove();
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'conn');
      svg.setAttribute('aria-hidden', 'true');
      var w0 = wrap.getBoundingClientRect(), zoom = Zf();
      function center(dot) {
        var rect = dot.getBoundingClientRect();
        return { x: (rect.left + rect.width / 2 - w0.left) / zoom, y: (rect.top + rect.height / 2 - w0.top) / zoom };
      }
      return { svg: svg, center: center };
    }
    function drawThreads(wrap, group) {
      if (!wrap.isConnected) return;
      var layer = connectorCanvas(wrap);
      if (threadLayer(layer.svg, layer.center, group)) wrap.prepend(layer.svg);
    }
    function connectRows(wrap) {
      if (!wrap || !wrap.isConnected) return;
      if (wrap.classList.contains('outline')) {
        drawThreads(wrap, {
          rows: wrap.querySelectorAll('.oitem'), roots: wrap.querySelectorAll(':scope > .oitem'),
          dot: function (row) { return row.querySelector(':scope > .oline > .bul'); },
          children: function (row) { return row.querySelectorAll(':scope > .ochildren > .oitem'); },
          rootSpine: true
        });
        return;
      }
      var layer = connectorCanvas(wrap), svg = layer.svg, ctr = layer.center, any = false;
      Array.prototype.forEach.call(wrap.querySelectorAll('.oitem'), function (it) {
        var box = it.querySelector(':scope > .ochildren');
        if (!box) return;
        var pb = it.querySelector(':scope > .oline > .bul');
        var kids = Array.prototype.filter.call(box.children, function (c) { return c.classList.contains('oitem'); });
        if (!pb || !kids.length) return;
        var P0 = ctr(pb), color = pb.style.getPropertyValue('--c') || '#9aa0a6', d = '', last = null;
        var y0 = P0.y + 6.5;
        kids.forEach(function (k) {
          var cb = k.querySelector(':scope > .oline > .bul');
          if (!cb) return;
          var c = ctr(cb), tip = c.x - 6.5, R = Math.max(2, Math.min(7, tip - P0.x - 5));
          d += 'M' + P0.x + ' ' + (c.y - R) + 'Q' + P0.x + ' ' + c.y + ' ' + (P0.x + R) + ' ' + c.y + 'L' + tip + ' ' + c.y;
          d += 'M' + (tip - 4.5) + ' ' + (c.y - 3.2) + 'L' + tip + ' ' + c.y + 'L' + (tip - 4.5) + ' ' + (c.y + 3.2);
          last = { y: c.y - R, R: R };
        });
        if (!last) return;
        d = 'M' + P0.x + ' ' + y0 + 'L' + P0.x + ' ' + last.y + d;
        var path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', d);
        path.setAttribute('stroke', color.trim());
        svg.appendChild(path);
        any = true;
      });
      if (any) wrap.insertBefore(svg, wrap.firstChild);
    }

    return { drawThreads: drawThreads, connectRows: connectRows };
  };
})();
