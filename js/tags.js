/* Ultima supertags data layer (part B).
   A tag is data, not code: one small JSON file per tag definition in /tags/, and one small JSON
   file per item that carries tags in /tagdata/. The items themselves stay tree nodes (/nodes/).
   Everything goes through U.data and U.tree, so the approved sync rules apply unchanged:
   rev-based, conditional push, offline-first, conflicts surface to the user.

   Full specification: FORMAT.md. A file with a newer v is read-only here, never rewritten older.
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

  var FMT = U.format.FMT;
  var DIR = '/tags/', TDIR = '/tagdata/';

  var rid = U.tree.rid;
  var VNAME = { list: 'List', calendar: 'Calendar', cards: 'Cards', tiles: 'Tiles' };
  function hex(c) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : '#34a46c'; }
  function path(id) { return DIR + id + '.json'; }
  function tpath(nodeId) { return TDIR + nodeId + '.json'; }

  function objects(list) {
    return (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === 'object' && !Array.isArray(x); });
  }

  function parseDef(rec) {
    var n;
    try { n = JSON.parse(rec.content); } catch (e) { return null; }
    if (!n || typeof n !== 'object' || Array.isArray(n) || !n.id) return null;
    var dknown = { v: 1, id: 1, name: 1, color: 1, fields: 1, views: 1, order: 1, task: 1, deleted: 1 }, dx = {};
    for (var dk in n) if (!dknown[dk]) dx[dk] = n[dk];   // keys from a newer version are kept and written back (same policy as tree.js)
    return {
      id: String(n.id),
      name: n.name != null ? String(n.name) : '',
      color: hex(n.color),
      fields: objects(n.fields).map(function (f) {
        var fknown = { id: 1, name: 1, type: 1, options: 1 }, fx = {};
        for (var fk in f) if (!fknown[fk]) fx[fk] = f[fk];
        return {
          id: String(f.id || rid()),
          name: String(f.name || ''),
          type: U.fields.def(f.type).id,
          options: Array.isArray(f.options) ? objects(f.options).map(function (o) {
            var oknown = { id: 1, label: 1, color: 1 }, ox = {};
            for (var ok in o) if (!oknown[ok]) ox[ok] = o[ok];
            return { id: String(o.id || rid()), label: String(o.label || ''), color: hex(o.color), _x: ox };
          }) : undefined,
          _x: fx
        };
      }),
      views: objects(n.views).map(function (w) {
        var wknown = { id: 1, type: 1, name: 1, range: 1, groupBy: 1, filters: 1 }, wx = {};
        for (var wk in w) if (!wknown[wk]) wx[wk] = w[wk];
        return {
          id: String(w.id || rid()),
          type: ['calendar', 'cards', 'tiles'].indexOf(w.type) >= 0 ? w.type : 'list',
          name: String(w.name || VNAME[w.type] || 'List'),
          range: ['agenda', 'week', 'month'].indexOf(w.range) >= 0 ? w.range : 'agenda',
          groupBy: w.groupBy != null ? String(w.groupBy) : null,
          filters: Array.isArray(w.filters) ? w.filters : [],
          _x: wx
        };
      }),
      order: isFinite(+n.order) ? +n.order : 0,
      task: !!n.task,
      deleted: !!n.deleted,
      fmt: U.format.version(n),
      _x: dx
    };
  }

  function encodeDef(d) {
    var o = {};
    for (var k in (d._x || {})) o[k] = d._x[k];
    o.id = d.id; o.name = d.name; o.color = d.color;
    o.fields = (d.fields || []).map(function (f) {
      var fo = {};
      for (var fk in (f._x || {})) fo[fk] = f._x[fk];
      fo.id = f.id; fo.name = f.name; fo.type = f.type;
      if (f.options) fo.options = f.options.map(function (op) {
        var oo = {};
        for (var ok in (op._x || {})) oo[ok] = op._x[ok];
        oo.id = op.id; oo.label = op.label; oo.color = op.color;
        return oo;
      });
      return fo;
    });
    o.views = (d.views || []).map(function (w) {
      var wo = {};
      for (var wk in (w._x || {})) wo[wk] = w._x[wk];
      wo.id = w.id; wo.type = w.type; wo.name = w.name; wo.range = w.range; wo.groupBy = w.groupBy; wo.filters = w.filters;
      return wo;
    });
    o.order = d.order; o.task = !!d.task; o.deleted = !!d.deleted;
    return U.format.encode(o);
  }

  function saveDef(d) {
    return U.data.change(path(d.id), function (text) { if (text === null) return encodeDef(d); },false,null,null,null,null,null,'tag');
  }

  /* Definition editors change the latest record, not a snapshot from the open panel. */
  async function editDef(id, edit) {
    var def, p = path(id);
    await U.data.change(p, function (text) {
      def = text === null ? null : parseDef({ path: p, content: text });
      if (!def || def.deleted) throw new Error('Unknown tag ' + id);
      if (edit(def) !== false) return encodeDef(def);
    });
    return def;
  }

  function parseData(rec) {
    var n = null, bad = false;
    try { n = JSON.parse(rec.content); } catch (e) { bad = rec.content != null; }
    if (!n || typeof n !== 'object' || Array.isArray(n)) { if (rec.content != null && n !== null) bad = true; n = {}; }
    var known = { v: 1, id: 1, tags: 1, values: 1 }, x = {};
    for (var k in n) if (!known[k]) x[k] = n[k];   // keys from a newer version are kept and written back
    return {
      id: String(n.id || rec.path.slice(TDIR.length, -'.json'.length)),
      tags: Array.isArray(n.tags) ? n.tags.map(String) : [],
      values: n.values && typeof n.values === 'object' ? n.values : {},
      fmt: U.format.version(n),
      _bad: bad,          // stored text exists but is not a tagdata object: reads as empty, edits refuse
      _x: x
    };
  }

  function encodeData(d) {
    var o = {};
    for (var k in (d._x || {})) o[k] = d._x[k];
    o.id = d.id; o.tags = d.tags; o.values = d.values;
    return U.format.encode(o);
  }

  function saveData(d) {
    return U.data.save(tpath(d.id), encodeData(d));
  }

  async function list(includeDeleted) {
    var recs = await U.data.list(DIR), out = [];
    recs.forEach(function (r) {
      if (r.deleted) return;
      var d = parseDef(r);
      if (d && (!d.deleted || includeDeleted === true)) out.push(d);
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

  function checkFieldDefinition(record, witness) {
    var def = record && !record.deleted && !U.format.isNewer(record.content) && parseDef(record);
    var field = def && !def.deleted && def.id === witness.tag && def.fields.find(function (f) { return f.id === witness.id && f.type === witness.type; });
    var missingOption = field && field.type === 'options' && witness.value != null && witness.value !== '' &&
      !(field.options || []).some(function (o) { return o.id === witness.value; });
    if (field && !missingOption) return;
    var message = missingOption ? 'That option was removed in another tab. The stored value was not changed.' :
      'This field was changed or removed. The stored value was not changed.';
    var error = new Error(message); error.kind = 'inline-field-state';
    error.review = async function () {
      var choice = await U.modal.ask('Field changed', message, [{ label: 'Refresh field', value: 'cancel', primary: true }], null);
      return choice === 'cancel' ? 'cancel' : undefined;
    };
    error.review.label = 'Reopen field';
    throw error;
  }

  async function changeTags(nodeId, update, localAttachment, witness, guardNode) {
    var target = tpath(nodeId), d;
    var edit = function (text, liveDef) {
      if (witness) checkFieldDefinition(liveDef, witness);
      d = parseData({ content: text, path: target });
      /* A corrupt tagdata file reads as empty but is never overwritten by an edit:
         the original may be repairable, and it stays visible in the raw export. */
      if (d._bad) throw new Error('"' + target.replace(/^\//, '') + '" is unreadable, so it was not overwritten. Nothing was changed.');
      if (update(d) === false) return;
      return d.tags.length ? encodeData(d) : null;
    };
    if (witness) await U.data.changeTagField(target, path(witness.tag), edit, localAttachment);
    else if (guardNode) await U.data.change(target, function (text, record, related, linked) {
      if (!guardNode(linked)) return;
      return edit(text);
    }, false, null, null, null, null, U.tree.path(nodeId));
    else await U.data.change(target, edit);
    return d;
  }

  function attachFile(nodeId, tagId, fieldId, previous, media, check) {
    var id = U.tree.rid();
    var attachment = { path: '/media/' + id + '.json', content: U.format.encode({ id: id, name: media.name, mime: media.mime, data: media.data }) };
    return changeTags(nodeId, function (d) {
      check();
      var fields = d.values[tagId];
      if (d.tags.indexOf(tagId) < 0 || ((fields && fields[fieldId]) || null) !== (previous || null)) {
        var error = new Error('The saved attachment changed. Reopen the Item before replacing it.');
        error.kind = 'inline-field-state'; throw error;
      }
      if (!fields) fields = d.values[tagId] = {};
      fields[fieldId] = id;
    }, attachment, { tag: tagId, id: fieldId, type: 'file' });
  }

  function tagChoiceUnavailable(message, reason) {
    var error = new Error(message); error.kind = 'tag-choice-stale'; error.reason = reason; throw error;
  }

  function liveTagChoice(nodeRecord, tagRecord, nodeId, tagId) {
    function available(r) { return r && !r.deleted && !(r.conflict && Object.keys(r.conflict).length); }
    var node = available(nodeRecord) && U.tree.parse(nodeRecord), def = available(tagRecord) && parseDef(tagRecord);
    if (U.session.changing || !node || node.problem || !node.node || node.node.id !== nodeId || node.node.deleted) {
      tagChoiceUnavailable('This item is no longer available for editing. Nothing was changed.', 'item');
    }
    if (!def || def.deleted || def.id !== tagId || def.fmt > FMT) {
      tagChoiceUnavailable('This tag is no longer available. Choose a current tag.', 'tag');
    }
    return { node: node.node, def: def };
  }

  function tagDataForEdit(target, text) {
    var data = parseData({ content: text, path: target });
    if (data._bad) throw new Error('"' + target.replace(/^\//, '') + '" is unreadable, so it was not overwritten. Nothing was changed.');
    return data;
  }

  function chooseTag(data, def) {
    var tagId = def.id, changed = false;
    if (data.tags.indexOf(tagId) < 0) { data.tags.push(tagId); changed = true; }
    if (!data.values[tagId]) { data.values[tagId] = {}; changed = true; }
    def.fields.forEach(function (f) {
      if (data.values[tagId][f.id] === undefined) { data.values[tagId][f.id] = U.fields.empty(f.type); changed = true; }
    });
    if (changed) return encodeData(data);
  }

  /* A picker can outlive either record. Read the current line, definition,
     and tagdata in the same write transaction, using only live field defaults. */
  async function tag(nodeId, tagId, check) {
    var target = tpath(nodeId);
    return U.data.change(target, function (text, record, related, linked) {
      if (check) check();
      var data = tagDataForEdit(target, text), current = liveTagChoice(linked[0], linked[1], nodeId, tagId);
      return chooseTag(data, current.def);
    }, false, null, null, null, null, [U.tree.path(nodeId), path(tagId)],'tagdata');
  }

  async function tagOnLine(id, tagId, checkTitle, checkAccount) {
    var saved;
    await U.data.addLineTag(id, tagId, function (nodeRecord, tagData, definition) {
      checkAccount();
      var current = liveTagChoice(nodeRecord, definition, id, tagId);
      saved = current.node;
      var patch = checkTitle(saved), next;
      if (patch && patch.title !== undefined) { saved.title = patch.title; next = U.tree.encode(saved); }
      var data = tagDataForEdit(tpath(id), tagData && !tagData.deleted ? tagData.content : null);
      return { node: next, tags: chooseTag(data, current.def) };
    }, true);
    return saved;
  }

  async function tagSelection(ids, tagId, stillHere) {
    return U.data.tagSelection(ids, tagId, function (definition, nodes, records) {
      if (!stillHere()) tagChoiceUnavailable('The selection changed. Choose the lines again.');
      return ids.map(function (id, i) {
        var current = liveTagChoice(nodes[i], definition, id, tagId), r = records[i];
        var data = tagDataForEdit(tpath(id), r && !r.deleted ? r.content : null);
        return chooseTag(data, current.def);
      });
    });
  }

  async function untag(nodeId, tagId, displayedValues, check) {
    var refused = false;
    function shape(values) {
      return JSON.stringify(Object.keys(values || {}).sort().map(function (key) { return [key, values[key]]; }));
    }
    var data = await changeTags(nodeId, function (d) {
      if (d.tags.indexOf(tagId) < 0) return false;
      if (shape(d.values[tagId]) !== shape(displayedValues)) { refused = true; return false; }
      d.tags = d.tags.filter(function (t) { return t !== tagId; });
      delete d.values[tagId];
    }, null, null, function (r) {
      check();
      var node = r && !r.deleted && U.tree.parse(r).node;
      if (!node || node.id !== nodeId || node.deleted) { refused = true; return false; }
      return true;
    });
    return refused ? null : data;
  }

  /* Changing a checkbox exposed by a task tag depends on both the node and
     the task tag still being present when the write runs. */
  async function setItemDone(nodeId, displayedTags, before, desired, check) {
    var nodePath = U.tree.path(nodeId), witnesses = [tpath(nodeId)].concat(displayedTags.map(path)), stale = false;
    function available(r) { return r && !r.deleted && !(r.conflict && Object.keys(r.conflict).length); }
    await U.data.change(nodePath, function (text, record, related, linked) {
      check();
      var node = available(record) && U.tree.parse(record).node;
      var tags = available(linked[0]) && parseData(linked[0]);
      var sameTask = tags && !tags._bad && tags.fmt <= FMT && displayedTags.some(function (id, i) {
        var def = available(linked[i + 1]) && parseDef(linked[i + 1]);
        return tags.tags.indexOf(id) >= 0 && def && def.id === id && !def.deleted && def.fmt <= FMT && def.task;
      });
      if (!node || node.id !== nodeId || node.deleted || !sameTask || (node.cb !== before && node.cb !== desired)) { stale = true; return; }
      if (node.cb === desired) return;
      var raw = JSON.parse(text); raw.cb = desired;
      return U.format.encode(raw);
    }, false, null, null, null, null, witnesses);
    return !stale;
  }

  async function setValues(nodeId, tagId, values, check, seenField) {
    var witness = seenField && { tag: tagId, id: seenField.id, type: seenField.type, value: values[seenField.id] };
    await changeTags(nodeId, function (d) {
      if (check && check(d) === false) return false;
      if (d.tags.indexOf(tagId) < 0) throw new Error('item does not carry tag ' + tagId);
      if (!d.values[tagId]) d.values[tagId] = {};
      Object.keys(values).forEach(function (id) { d.values[tagId][id] = values[id]; });
    }, null, witness);
  }

  function setValue(nodeId, tagId, fieldId, value, check, seenField) {
    var values = Object.create(null);
    values[fieldId] = value;
    return setValues(nodeId, tagId, values, check, seenField);
  }

  function carried(d, id) {
    return d.tags.indexOf(id) >= 0 || Object.prototype.hasOwnProperty.call(d.values, id);
  }

  function reviewRecords(id, recs) {
    var definition = null, related = [];
    recs.forEach(function (rec) {
      if (rec.deleted) return;
      if (rec.path.toLowerCase() === path(id).toLowerCase()) {
        definition = { rec: rec, def: parseDef(rec) };
      } else if (rec.path.indexOf(TDIR) === 0) {
        var data = parseData(rec);
        if (carried(data, id)) related.push({ rec: rec, data: data });
      }
    });
    if (!definition || !definition.def || definition.def.id !== id) throw new Error('This tag is no longer available.');
    related.sort(function (a, b) { return a.rec.path.localeCompare(b.rec.path); });
    var values = related.reduce(function (sum, item) {
      return sum + Object.keys(item.data.values[id] || {}).filter(function (key) { return key.indexOf('~') < 0; }).length;
    }, 0);
    var signature = [definition.rec].concat(related.map(function (x) { return x.rec; })).map(function (r) {
      return [r.path, r.v, r.content, r.conflict];
    });
    return { id: id, definition: definition, related: related, values: values, signature: JSON.stringify(signature) };
  }

  async function reviewRemoval(id) {
    var tokens = [localStorage.getItem('ultima.dbx.token'), localStorage.getItem('ultima.od.token')];
    var preview = reviewRecords(id, (await U.data.list(DIR)).concat(await U.data.list(TDIR)));
    preview.stillHere = function () {
      return localStorage.getItem('ultima.dbx.token') === tokens[0] && localStorage.getItem('ultima.od.token') === tokens[1];
    };
    return preview;
  }

  async function removeReviewed(preview) {
    return U.data.applyReviewedTagEdit(path(preview.id), preview.stillHere, function (recs) {
      var latest = reviewRecords(preview.id, recs);
      if (latest.signature !== preview.signature) throw new Error('The tag or its values changed after the preview. Review the updated counts and try again.');
      var writes = [];
      var def = latest.definition.def;
      if (!def.deleted) {
        def.deleted = true;
        writes.push({ path: latest.definition.rec.path, text: encodeDef(def) });
      }
      latest.related.forEach(function (item) {
        var d = item.data;
        d.tags = d.tags.filter(function (tagId) { return tagId !== preview.id; });
        delete d.values[preview.id];
        /* Keep unrelated fields and even an empty data record; other tag values
           and unknown keys are not part of this removal. */
        writes.push({ path: item.rec.path, text: encodeData(d) });
      });
      return writes;
    });
  }

  async function confirmRemoval(id) {
    try {
      if (!await U.outline.flushAndCheck()) return false;
      var preview = await reviewRemoval(id), definition = preview.definition.def;
      var title = definition.deleted ? 'Finish tag cleanup' : 'Delete tag';
      var n = preview.related.length, values = preview.values, details = document.createDocumentFragment();
      details.append('"', U.el('bdi', definition.name), '": removes this tag from ' + n + (n === 1 ? ' page' : ' pages') +
        ' and removes ' + values + (values === 1 ? ' stored field value.' : ' stored field values.') +
        ' The pages, other tags, and their values stay.');
      var answer = await U.modal.ask(title, details,
        [{ label: 'Cancel', value: 'cancel', primary: true }, { label: title, value: 'delete' }], 'cancel');
      if (answer !== 'delete') return false;
      await removeReviewed(preview);
      return true;
    } catch (e) {
      await U.modal.ask('Could not finish deleting this tag', (e && e.message || 'Nothing was removed.') + ' Review and try again.', [{ label: 'OK', value: true }], true);
      return false;
    }
  }

  U.tags = {
    FMT: FMT, DIR: DIR, TDIR: TDIR,
    saveDef: saveDef, saveData: saveData, parseDef: parseDef, encodeDef: encodeDef,
    parseData: parseData, encodeData: encodeData, tpath: tpath, path: path,
    list: list, get: get, items: items, editDef: editDef, dataOf: dataOf, tag: tag, tagOnLine: tagOnLine, tagSelection: tagSelection, untag: untag, setValue: setValue, setValues: setValues, attachFile: attachFile, setItemDone: setItemDone,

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
       in the same click and keep the keyboard open. The caller saves it in the background (saveDef). */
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
      return editDef(id, function (d) {
        ['name', 'color', 'fields', 'views', 'order', 'task'].forEach(function (k) {
          if (patch[k] !== undefined) d[k] = k === 'color' ? hex(patch[k]) : patch[k];
        });
      });
    },

    reviewRemoval: reviewRemoval, removeReviewed: removeReviewed,
    confirmRemoval: confirmRemoval,

    /* The new node and the tag values are committed locally in one write. */
    createItem: async function (opts) {
      var title = String(opts.title || '').trim(), id = rid(), node;
      if (!title) throw new Error('Enter a title before creating the item.');
      await U.data.createTaggedPair(path(opts.tagId), function (def, siblings) {
        if (opts.check) opts.check();
        var definition = def && !def.deleted && parseDef(def), parent = opts.parent || null;
        var parentOk = !parent, order = 0;
        siblings.forEach(function (r) {
          var p = r.deleted ? null : U.tree.parse(r), n = p && p.node;
          if (!n || n.deleted) return;
          if (n.id === parent) parentOk = true;
          if (n.parent === parent) order = Math.max(order, n.order + 1);
        });
        function refuse(message) { var e = new Error(message); e.kind = 'tag-create-stale'; throw e; }
        if (!parentOk || !definition || definition.deleted || definition.fmt > FMT) {
          refuse('This tag or parent is no longer available. Nothing was saved. Your typed name is still here.');
        }
        var group = opts.reviewGroup;
        if (group) {
          var view = definition.views.find(function (v) { return v.id === group.view; });
          var field = definition.fields.find(function (f) { return f.id === group.field; });
          var matchingOption = field && (field.type !== 'options' || !group.key || (field.options || []).some(function (o) {
            return o.id === group.key && o.label === group.label;
          }));
          if (!view || view.groupBy !== group.field || !field || field.type !== group.type || field.name !== group.name || !matchingOption) {
            refuse('This group changed. Nothing was saved. Your typed name is still here; copy it before reopening the view.');
          }
        }
        node = { id: id, parent: parent, title: title, order: order, fl: [] };
        var vals = Object.create(null);
        definition.fields.forEach(function (f) {
          vals[f.id] = opts.preset && Object.prototype.hasOwnProperty.call(opts.preset, f.id) ? opts.preset[f.id] : U.fields.empty(f.type);
        });
        var values = Object.create(null); values[definition.id] = vals;
        return [{ path: U.tree.path(id), text: U.tree.encode(node) },
                { path: tpath(id), text: encodeData({ id: id, tags: [definition.id], values: values }) }];
      });
      return node;
    },

    /* The stored title check, optional title edit, tag definition and
       item tag data succeed or fail together. */
    createOnLine: async function (id, def, checkTitle) {
      var saved;
      await U.data.addLineTag(id, def.id, function (rec, currentTags) {
        var parsed = rec && !rec.deleted && U.tree.parse(rec);
        saved = parsed && !parsed.problem ? parsed.node : null;
        var patch = checkTitle(saved), next;
        if (patch && patch.title !== undefined) { saved.title = patch.title; next = U.tree.encode(saved); }
        var data = parseData({ content: currentTags && !currentTags.deleted ? currentTags.content : null, path: tpath(id) });
        if (data._bad) throw new Error('This line has unreadable tag data. Nothing was saved.');
        data.tags.push(def.id); data.values[def.id] = {};
        return { node: next, tags: encodeData(data), def: encodeDef(def) };
      });
      return saved;
    },

    used: async function (id) { return (await items(id)).length; },
    rid: rid
  };
})();
