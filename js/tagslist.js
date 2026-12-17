/* Ultima Tags page (#/tags): every tag, each opening its tag page, and "+ New tag".
   Opened by the hash icon in the bottom bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  async function render(box) {
    var wrap = el('div', null, 'home tagshome');
    wrap.appendChild(el('h1', 'Tags', 'hometitle'));
    var tags = await U.tags.list();
    /* One pass over the tagdata counts every tag (used() per tag would scan all of it once per tag). */
    var counts = {};
    (await U.data.list(U.tags.TDIR)).forEach(function (r) {
      if (r.deleted) return;
      U.tags.parseData(r).tags.forEach(function (t) { counts[t] = (counts[t] || 0) + 1; });
    });
    var grid = el('div', null, 'tag-grid');
    tags.forEach(function (d) {
      var row = el('button', null, 'hrow');
      row.type = 'button';
      var dw = el('span', null, 'gdotw');
      dw.appendChild(U.fields.dot(d.color, 'dotsvg'));
      row.appendChild(dw);
      row.appendChild(el('span', d.name, 'hname'));
      row.appendChild(el('span', String(counts[d.id] || 0), 'hcount'));
      row.addEventListener('click', function () { U.go('t/' + d.id); });
      grid.appendChild(row);
    });
    wrap.appendChild(grid);
    var add = el('button', null, 'newitem');
    add.append(U.fields.svg('plus'), el('span', 'New tag'));
    add.type = 'button';
    add.addEventListener('click', async function () {
      var d = await U.tags.create({});
      U.go('t/' + d.id);
    });
    wrap.appendChild(add);
    box.appendChild(wrap);
  }

  U.register({ id: 'tags', title: 'Tags', parent: 'home', render: render });
})();
