/* Ultima home (supertags, part E): the landing when signed in.
   Minimal glue, deliberately plain: the list of tags, each opening its tag page (#/t/<id>),
   and a "+ New tag" button. Signed out the landing stays blank (the registry owns that rule). */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  async function render(box) {
    var wrap = el('div', null, 'home');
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

  U.home = { render: render };
})();
