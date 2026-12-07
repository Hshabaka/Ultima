/* Ultima supertags data layer (part B).
   A tag is data, not code: one small JSON file per tag definition in /tags/, and one small JSON
   file per item that carries tags in /tagdata/. The items themselves stay tree nodes (/nodes/).
   Everything goes through U.data and U.tree, so the approved sync rules apply unchanged:
   rev-based, conditional push, offline-first, conflicts surface to the user.

   Tag definition file, /tags/<id>.json:
     { v, id, name, color, fields, views, order, deleted }
     v       format version (FMT)
     color   validated hex
     fields  [{ id, name, type, options? }]   type is one of U.fields.TYPES; options: [{ id, label, color }]
     views   [{ id, type: 'list'|'calendar'|'cards'|'tiles', range: 'agenda'|'week'|'month' (calendar), name, groupBy: fieldId|null, filters: [{ field, op, value }] }]
     deleted soft delete: the file stays so every device learns the tag is gone

   Item tag data file, /tagdata/<nodeId>.json:
     { v, id, tags: [tagId], values: { tagId: { fieldId: value } } } */
(function () {
  'use strict';
  var U = window.Ultima;

  var FMT = 1;
  var DIR = '/tags/', TDIR = '/tagdata/';

  function rid() {
    var a = new Uint8Array(9), s = '';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  var VNAME = { list: 'List', calendar: 'Calendar', cards: 'Cards', tiles: 'Tiles' };
  function hex(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : '#34a46c'; }
  function path(id) { return DIR + id + '.json'; }
  function tpath(nodeId) { return TDIR + nodeId + '.json'; }

  function parseDef(rec) {
    var n;
    try { n = JSON.parse(rec.content); } catch (e) { return null; }
    if (!n || typeof n !== 'object' || Array.isArray(n) || !n.id) return null;
    return {
      id: String(n.id),
      name: n.name != null ? String(n.name) : '',
      color: hex(n.color),
      fields: Array.isArray(n.fields) ? n.fields.map(function (f) {
        return {
          id: String(f.id || rid()),
          name: String(f.name || ''),
          type: U.fields.def(f.type === 'due' ? 'date' : f.type).id,   /* older files: the retired type 'due' is a Date, values unchanged */
          options: Array.isArray(f.options) ? f.options.map(function (o) {
            return { id: String(o.id || rid()), label: String(o.label || ''), color: hex(o.color) };
          }) : undefined
        };
      }) : [],
      views: Array.isArray(n.views) ? n.views.map(function (w) {
        return {
          id: String(w.id || rid()),
          type: ['calendar', 'cards', 'tiles'].indexOf(w.type) >= 0 ? w.type : 'list',
          name: String(w.name || VNAME[w.type] || 'List'),
          range: ['agenda', 'week', 'month'].indexOf(w.range) >= 0 ? w.range : 'agenda',
          groupBy: w.groupBy != null ? String(w.groupBy) : null,
          filters: Array.isArray(w.filters) ? w.filters : []
        };
      }) : [],
      order: isFinite(+n.order) ? +n.order : 0,
      task: !!n.task,
      deleted: !!n.deleted
    };
  }

  function saveDef(d) {
    return U.data.save(path(d.id), JSON.stringify({
      v: FMT, id: d.id, name: d.name, color: d.color, fields: d.fields, views: d.views, order: d.order, task: !!d.task, deleted: !!d.deleted
    }));
  }

  function parseData(rec) {
    var n = null;
    try { n = JSON.parse(rec.content); } catch (e) { /* fall through */ }
    if (!n || typeof n !== 'object' || Array.isArray(n)) n = {};
    return {
      id: String(n.id || rec.path.slice(TDIR.length, -'.json'.length)),
      tags: Array.isArray(n.tags) ? n.tags.map(String) : [],
      values: n.values && typeof n.values === 'object' ? n.values : {}
    };
  }

  function saveData(d) {
    return U.data.save(tpath(d.id), JSON.stringify({ v: FMT, id: d.id, tags: d.tags, values: d.values }));
  }

  async function list() {
    var recs = await U.data.list(DIR), out = [];
    recs.forEach(function (r) {
      if (r.deleted) return;
      var d = parseDef(r);
      if (d && !d.deleted) out.push(d);
    });
    return out.sort(function (a, b) { return a.order - b.order || (a.id < b.id ? -1 : 1); });
  }

  async function get(id) {
    var rec = await U.data.read(path(id));
    if (!rec) return null;
    var d = parseDef({ content: rec, path: path(id) });
    return d && !d.deleted ? d : null;
  }

  /* Item ids carrying a tag (from the tagdata files, not the tree). */
  async function items(tagId) {
    var recs = await U.data.list(TDIR), out = [];
    recs.forEach(function (r) {
      if (r.deleted) return;
      var d = parseData(r);
      if (d.tags.indexOf(tagId) >= 0) out.push(d.id);
    });
    return out;
  }

  async function dataOf(nodeId) {
    var rec = await U.data.read(tpath(nodeId));
    return rec ? parseData({ content: rec, path: tpath(nodeId) }) : { id: nodeId, tags: [], values: {} };
  }

  /* Add a tag to an item. The content template applies: every field starts at its empty value. */
  async function tag(nodeId, tagId) {
    var def0 = await get(tagId);
    if (!def0) throw new Error('unknown tag ' + tagId);
    var d = await dataOf(nodeId);
    if (d.tags.indexOf(tagId) < 0) d.tags.push(tagId);
    if (!d.values[tagId]) d.values[tagId] = {};
    def0.fields.forEach(function (f) {
      if (d.values[tagId][f.id] === undefined) d.values[tagId][f.id] = U.fields.empty(f.type);
    });
    await saveData(d);
    return d;
  }

  async function untag(nodeId, tagId) {
    var d = await dataOf(nodeId);
    d.tags = d.tags.filter(function (t) { return t !== tagId; });
    delete d.values[tagId];
    if (!d.tags.length) await U.data.remove(tpath(nodeId));
    else await saveData(d);
  }

  async function setValue(nodeId, tagId, fieldId, value) {
    var d = await dataOf(nodeId);
    if (d.tags.indexOf(tagId) < 0) throw new Error('item does not carry tag ' + tagId);
    if (!d.values[tagId]) d.values[tagId] = {};
    d.values[tagId][fieldId] = value;
    await saveData(d);
  }

  U.tags = {
    FMT: FMT, DIR: DIR, TDIR: TDIR,
    saveDef: saveDef, saveData: saveData, parseData: parseData, parseDef: parseDef, tpath: tpath,
    list: list, get: get, items: items, dataOf: dataOf, tag: tag, untag: untag, setValue: setValue,

    /* New tag with one default List view, placed after its siblings. */
    create: async function (opts) {
      opts = opts || {};
      var all = await list();
      var d = {
        id: rid(),
        name: opts.name || 'New tag',
        color: hex(opts.color),
        fields: [],
        views: [{ id: rid(), type: 'list', name: 'List', groupBy: null, filters: [] }],
        order: all.length ? all[all.length - 1].order + 1 : 0,
        task: !!opts.task,
        deleted: false
      };
      await saveDef(d);
      return d;
    },

    /* Same as create() but the definition is returned at once (not after the save), so a screen can use it
       in the same click and keep the keyboard open. The save goes on in the background; the promise is d.saved. */
    build: function (opts, existing) {
      opts = opts || {};
      var d = {
        id: rid(), name: opts.name || 'New tag', color: hex(opts.color), fields: [],
        views: [{ id: rid(), type: 'list', name: 'List', groupBy: null, filters: [] }],
        order: existing.length ? existing[existing.length - 1].order + 1 : 0, task: !!opts.task, deleted: false
      };
      return d;
    },

    /* patch: plain object with any of name/color/fields/views/order. */
    update: async function (id, patch) {
      var d = await get(id);
      if (!d) throw new Error('unknown tag ' + id);
      ['name', 'color', 'fields', 'views', 'order', 'task'].forEach(function (k) {
        if (patch[k] !== undefined) d[k] = k === 'color' ? hex(patch[k]) : patch[k];
      });
      await saveDef(d);
      return d;
    },

    /* Soft delete. The items keep their pages; only the tag comes off (their tagdata files are
       cleaned too, so nothing half-deleted stays behind). */
    remove: async function (id) {
      var d = await get(id);
      if (!d) throw new Error('unknown tag ' + id);
      d.deleted = true;
      await saveDef(d);
      var ids = await items(id);
      for (var i = 0; i < ids.length; i++) await untag(ids[i], id);
    },

    /* New item: a tree node plus this tag (template applied). preset sets field values
       (used by "+ New item" inside a group, so the item lands in that group). */
    createItem: async function (opts) {
      opts = opts || {};
      var node = await U.tree.create({ title: opts.title || '', parent: opts.parent || null });
      await tag(node.id, opts.tagId);
      if (opts.preset) {
        for (var f in opts.preset) await setValue(node.id, opts.tagId, f, opts.preset[f]);
      }
      return node;
    },

    used: async function (id) { return (await items(id)).length; },
    rid: rid
  };
})();
