/* Ultima Tags page (#/tags): every tag, each opening its tag page, and "+ New tag".
   Opened by the hash icon in the bottom bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  async function render(box) {
    var wrap = el('div', null, 'home tagshome');
    var data = await Promise.all([U.tags.list(true), U.data.list(U.tags.TDIR), U.tree.load()]);
    var tags = data[0], tree = data[2], affected = new Set();
    /* One pass over the tagdata counts every tag (used() per tag would scan all of it once per tag). */
    var counts = Object.create(null);
    data[1].forEach(function (r) {
      if (r.deleted) return;
      var saved = U.tags.parseData(r);
      new Set(saved.tags).forEach(function (t) {
        if (tree.visible(saved.id)) counts[t] = (counts[t] || 0) + 1;
        affected.add(t);
      });
      Object.keys(saved.values).forEach(function (t) { affected.add(t); });
    });
    var list = el('div', null, 'tag-list');
    tags.forEach(function (d) {
      if (d.deleted) return;
      var row = el('button', null, 'hrow');
      row.type = 'button';
      var dw = el('span', null, 'gdotw');
      dw.appendChild(U.fields.dot(d.color, 'dotsvg'));
      row.appendChild(dw);
      row.appendChild(el('bdi', d.name, 'hname'));
      row.appendChild(el('span', String(counts[d.id] || 0), 'hcount'));
      row.addEventListener('click', function () { U.go('t/' + d.id); });
      list.appendChild(row);
    });
    wrap.appendChild(list);
    tags.forEach(function (d) {
      if (!d.deleted || !affected.has(d.id)) return;
      var retry = el('button', 'Finish cleanup: ' + d.name, 'dangerbtn');
      retry.type = 'button';
      retry.addEventListener('click', async function () {
        if (await U.tags.confirmRemoval(d.id)) U.refresh();
      });
      wrap.appendChild(retry);
    });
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
