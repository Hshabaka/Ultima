/* Ultima Tags page (#/tags): every tag, each opening its tag page, and "+ New tag".
   Opened by the hash icon in the bottom bar. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  async function render(box) {
    var wrap = el('div', null, 'home tagshome');
    wrap.appendChild(el('h1', 'Tags', 'hometitle'));
    var tags = await U.tags.list();
    var counts = {};
    await Promise.all(tags.map(async function (d) { counts[d.id] = await U.tags.used(d.id); }));
    tags.forEach(function (d) {
      var row = el('button', null, 'hrow');
      row.type = 'button';
      var dw = el('span', null, 'gdotw');
      dw.appendChild(U.fields.dot(d.color, 'dotsvg'));
      row.appendChild(dw);
      row.appendChild(el('span', d.name, 'hname'));
      row.appendChild(el('span', String(counts[d.id] || 0), 'hcount'));
      row.addEventListener('click', function () { U.go('t/' + d.id); });
      wrap.appendChild(row);
    });
    var add = el('button', '+ New tag', 'newitem');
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
