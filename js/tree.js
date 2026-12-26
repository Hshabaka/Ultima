/* Ultima tree module: the structure of the pages and folders the user creates.

   Decision (owner-approved): flat, id-based. Every page or folder is one small JSON file,
   /nodes/<id>.json, and the tree is built on the device from those files. The names of files
   and folders in Dropbox do not matter; the id in the file name is the identity. A rename or a
   move changes one field in one file, never a Dropbox path.

   Node file format (full specification: FORMAT.md):
     { v, id, parent, title, order, deleted }
     v        format version (format.js FMT). Every JSON the app writes carries it.
              A node with a newer v is read-only here, never rewritten older.
     id       random, made once by create(); also the file name
     parent   id of the parent node, null = top level
     title    what the user sees
     order    position among siblings; ties are broken by id so the order is stable
     deleted  soft delete: the file stays so every device learns the node is gone

   Broken files never break the app: unreadable JSON or a node whose parent chain is missing or
   loops lands in "recovered", a virtual top-level list, instead of vanishing. */
(function () {
  'use strict';
  var U = window.Ultima;

  var FMT = U.format.FMT;      // current node format version (format.js)
  var DIR = '/nodes/';         // the one Dropbox folder for all nodes

  /* Random id: 9 bytes, base64url, e.g. "k3Q9x1Ab2zR8". */
  function rid() {
    var a = new Uint8Array(9), s = '';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function nodePath(id) { return DIR + id + '.json'; }

  /* A single opaque id is copied into every member newly sent to Trash.
     Older clients preserve the unknown JSON field; it is not a format bump. */
  function trashPatch() {
    return { deleted: true, dt: Date.now(), trashGroup: rid() };
  }


  /* Parse one stored record into a node. Returns { node, problem } (only one is set). */
  function parse(rec) {
    var n;
    try { n = JSON.parse(rec.content); } catch (e) { return { problem: 'unreadable ' + rec.path }; }
    if (!n || typeof n !== 'object' || Array.isArray(n)) return { problem: 'not a node ' + rec.path };
    if (!n.id) n.id = rec.path.slice(DIR.length, -'.json'.length);
    var known = { v: 1, id: 1, parent: 1, title: 1, order: 1, deleted: 1, cb: 1, t: 1, ref: 1, url: 1, img: 1, fl: 1, lk: 1, dt: 1, a: 1, cloud: 1, plain: 1, tab: 1, tk: 1 }, x = {};
    for (var k in n) if (!known[k]) x[k] = n[k];            // keys from a newer version are kept and written back
    var node = {
      id: String(n.id),
        parent: n.parent != null ? String(n.parent) : null,
        title: n.title != null ? String(n.title) : '',
        order: isFinite(+n.order) ? +n.order : 0,
        deleted: !!n.deleted,
        cb: n.cb === 2 ? 2 : n.cb === 1 ? 1 : 0,          // line checkbox: 0 none, 1 open, 2 done
        t: typeof n.t === 'string' && n.t !== 'rec' ? n.t : '',  // line kind: '' text, h heading, c callout, ref, link, img (old 'rec' lines are plain lines with a record)
        ref: n.ref ? String(n.ref) : '',                  // ref lines: the page they point to
        url: n.url ? String(n.url) : '',                  // link lines: the address
        img: n.img ? String(n.img) : '',                  // img lines: id of the file in /media/
        cloud: n.cloud || null,
        dt: isFinite(+n.dt) ? +n.dt : 0,                    // when it was deleted (ms); pages deleted together share it
        a: n.a && typeof n.a === 'object' && !Array.isArray(n.a) && +n.a.dur > 0      // voice record on the line: { dur seconds }; audio is in the cloud (audio.js)
          ? Object.assign({}, n.a, { dur: +n.a.dur }) : null,   // unknown keys in a{} ride along; tx/hide are stripped below
        lk: n.lk === true,                                 // page lock: no editing of the content of this page
        plain: n.plain === true || n.plain === 1,          // slash-made line: its dot opens no page
        tab: n.tab != null && n.tab !== '' ? String(n.tab) : '',   // Home tab the line belongs to; '' = Not defined
        tk: isFinite(+n.tk) && n.tk != null && n.tk !== '' ? +n.tk : null,   // Tasks hub order; null = never moved there
        fl: Array.isArray(n.fl) ? n.fl.filter(function (f) {
          return f && typeof f === 'object' && !Array.isArray(f);
        }).map(function (f) {  // fields typed on the line itself: { id, name, type, value }; unknown keys ride along in _x
          var fknown = { id: 1, name: 1, type: 1, value: 1 }, fx = {};
          if (f.type === 'date') { fknown.reminder = 1; fknown.repeat = 1; }
          for (var fk in f) if (!fknown[fk]) fx[fk] = f[fk];
          var field = { id: String(f.id || rid()), name: String(f.name || ''), type: ['text', 'date', 'number', 'url'].indexOf(f.type) >= 0 ? f.type : 'text', value: f.value == null ? '' : f.value, _x: fx };
          if (f.type === 'date') {
            field.reminder = typeof f.reminder === 'string' ? f.reminder : '';
            field.repeat = typeof f.repeat === 'string' ? f.repeat : '';
          }
          return field;
        }) : [],
        fmt: U.format.version(n),            // 0 = written before format versions existed
        _x: x
    };
    if (node.a) { delete node.a.tx; delete node.a.hide; }   // the removed transcription feature never comes back
    return { node: node };
  }

  function byOrder(a, b) { return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }

  /* A loaded tree: use through the methods, the fields are implementation.
     The by-parent index is built once here: children() used to scan every node
     on every call, which made page pickers and the Bin quadratic at a few
     thousand nodes (20k synthetic nodes: ~1s of children() calls alone). */
  function Tree(nodes, problems) {
    this.nodes = nodes; this.problems = problems;
    this._kids = Object.create(null);    // parent id ('' = top) -> every child, deleted included
    this._visible = Object.create(null); // id -> bool, filled lazily by visible()
    for (var id in nodes) {
      var key = nodes[id].parent || '';
      (this._kids[key] || (this._kids[key] = [])).push(nodes[id]);
    }
    for (var k in this._kids) this._kids[k].sort(byOrder);
  }

  /* Sorted children of a parent id (null = top level). Recovered nodes are kept apart:
     they are listed by recovered() only, so a broken file never lands silently among real pages. */
  Tree.prototype.children = function (parent) {
    var all = this._kids[parent || ''] || [];
    return all.filter(function (n) { return !n.deleted && !n._recovered; });
  };

  Tree.prototype.get = function (id) { return this.nodes[id] || null; };

  /* True when id and every ancestor are present, not deleted and not recovered.
     Memoized, so search/tasks can ask for every node in linear total time. */
  Tree.prototype.visible = function (id) {
    var memo = this._visible, chain = [], n = this.nodes[id], ok = true, guard = 0;
    while (n) {
      if (memo[n.id] !== undefined) { ok = memo[n.id]; break; }
      if (n.deleted || n._recovered) { ok = false; memo[n.id] = false; break; }
      chain.push(n.id);
      if (!n.parent) break;
      n = this.nodes[n.parent];
      if (!n || guard++ >= 1000) { ok = false; break; }
    }
    if (!this.nodes[id]) return false;
    for (var i = 0; i < chain.length; i++) memo[chain[i]] = ok;
    return ok;
  };

  /* Chain of ids from the top down to id (empty when id is unknown). */
  Tree.prototype.path = function (id) {
    var out = [], n = this.nodes[id], guard = 0;
    while (n && guard++ < 1000) { out.push(n.id); n = n.parent && this.nodes[n.parent]; }
    return out.reverse();
  };

  /* Source provenance is separate from the Home reader's legacy placement fallback.
     Only a known tab or the built-in Tasks view can own a real source route. */
  var TASKS_SOURCE = Object.freeze({ kind: 'tasks', id: 'tasks', name: 'Tasks', route: 'tasks' });
  function locationIndex(tabs) {
    var byId = new Map();
    tabs.forEach(function (t) { if (!byId.has(t.id)) byId.set(t.id, t); });
    function forTab(raw) {
      if (raw === 'tasks') return TASKS_SOURCE;
      var key = raw || 'nd', tab = byId.get(key);
      if (tab) return { kind: 'home-tab', id: tab.id, name: tab.name, route: 'h/' + tab.id };
      return key === 'nd' ? { kind: 'default', id: '', name: 'Not defined', route: null } :
        { kind: 'missing-tab', id: '', name: 'Unknown tab', route: null };
    }
    function forNode(tree, id) {
      var path = tree.path(id), root = tree.nodes[path[0]], source = null;
      if (root && !root.parent) source = forTab(root.tab);
      var placement = source && !source.route ? homePlacement(root.tab) : null;
      return { path: path, source: source, openRoute: source && source.route || (placement ? 'h/' + placement.id : 'home') };
    }
    function homePlacement(raw) { return raw === 'tasks' ? undefined : byId.get(raw || 'nd') || tabs[0]; }
    return { forNode: forNode, forTab: forTab, homePlacement: homePlacement };
  }

  /* Nodes that could not be placed (missing parent, loop, or unreadable file), plus
     newer-format nodes: those stay readable in place but are read-only, and are listed
     here so Recovered can show them. Each entry: { id, reason, v? } with reason
     'missing parent', 'loop', 'unreadable' or 'newer-format'. */
  Tree.prototype.recovered = function () { return this._recovered || []; };

  /* The pages deleted together with id: id itself and every deleted page under it that went at the same time. */
  Tree.prototype.group = function (id) {
    var nodes = this.nodes, root = nodes[id], out = [], stack = [id], seen = Object.create(null);
    if (!root || !root.deleted) return out;
    while (stack.length) {
      var cur = stack.pop();
      if (seen[cur]) continue;
      seen[cur] = 1;
      out.push(cur);
      var kids = this._kids[cur] || [];
      for (var i = 0; i < kids.length; i++) if (kids[i].deleted && kids[i].dt === root.dt) stack.push(kids[i].id);
    }
    return out;
  };

  /* The Recycle Bin: the first page of each deleted group, newest first. count = pages in the group. */
  Tree.prototype.bin = function () {
    var nodes = this.nodes, out = [], self = this;
    for (var id in nodes) {
      var n = nodes[id];
      if (!n.deleted) continue;
      var up = n.parent && nodes[n.parent];
      if (up && up.deleted && up.dt === n.dt) continue;
      out.push({ id: id, title: n.title || n.url || '', dt: n.dt, count: self.group(id).length });
    }
    return out.sort(function (a, b) { return b.dt - a.dt || (a.id < b.id ? -1 : 1); });
  };

  /* The exact active pages in a soft-delete group, in the existing write order. */
  Tree.prototype.subtree = function (id) {
    var out = [], stack = [id], nodes = this.nodes, seen = Object.create(null);
    while (stack.length) {
      var cur = stack.pop();
      if (seen[cur] || !nodes[cur] || nodes[cur].deleted) continue;
      seen[cur] = 1;
      out.push(cur);
      var kids = this._kids[cur] || [];
      for (var i = 0; i < kids.length; i++) if (!kids[i].deleted) stack.push(kids[i].id);
    }
    return out;
  };

  Tree.prototype.subtreeCount = function (id) { return this.subtree(id).length; };

  var REMOVE_LIMIT = 10000;
  function removeLimitMessage() {
    return 'This group contains more than 10,000 pages. Nothing was moved to the Recycle Bin. Move smaller groups separately.';
  }

  async function reviewDeleteGroup(id) {
    var records = await U.store.list(DIR), tree = fromRecords(records), root = tree.get(id);
    if (!root || !tree.visible(id)) return null;
    var ids = tree.subtree(id);
    if (ids.length > REMOVE_LIMIT) {
      var error = new Error(removeLimitMessage()); error.kind = 'soft-delete-limit'; throw error;
    }
    var byPath = new Map(records.map(function (r) { return [r.path.toLowerCase(), r]; }));
    return { root: root, entries: ids.map(function (key) {
      var n = tree.get(key), record = byPath.get(nodePath(key).toLowerCase());
      return { id: key, parent: n.parent, type: n.t, content: record && !record.deleted ? record.content : null };
    }) };
  }

  /* Build the view without rewriting the stored notes. */
  async function load() {
    return fromRecords(await U.store.list(DIR));
  }

  function fromRecords(recs) {
    var nodes = {}, problems = [], orphans = [], newer = [];
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.deleted) continue;                       // file-level delete not yet synced
      var p = parse(r);
      if (p.problem) { problems.push(p.problem); orphans.push({ id: r.path.slice(DIR.length, -'.json'.length), reason: 'unreadable' }); continue; }
      if (p.node.fmt > FMT) {
        problems.push('newer format v' + p.node.fmt + ' in ' + r.path + ' (read-only; update Ultima to edit it)');
        newer.push({ id: p.node.id, reason: 'newer-format', v: p.node.fmt });
      }
      nodes[p.node.id] = p.node;
    }
    /* Detach nodes whose chain to the top is missing or loops. Each chain is
       resolved once and memoized, so validation stays linear in node count
       instead of walking every ancestor chain from scratch. */
    var recovered = orphans.slice(), verdict = Object.create(null);   // id -> '' (placed) or the recovery reason
    function resolve(start) {
      if (verdict[start] !== undefined) return verdict[start];
      var chain = [], seen = Object.create(null), n = nodes[start], bad = '';
      while (n) {
        if (verdict[n.id] !== undefined) { bad = verdict[n.id]; break; }
        if (seen[n.id]) { bad = 'loop'; break; }
        seen[n.id] = 1; chain.push(n.id);
        if (!n.parent) break;
        if (!nodes[n.parent]) { bad = 'missing parent'; break; }
        if (chain.length >= 1000) { bad = 'loop'; break; }
        n = nodes[n.parent];
      }
      for (var i = 0; i < chain.length; i++) verdict[chain[i]] = bad;
      return bad;
    }
    for (var id in nodes) {
      var bad = resolve(id);
      if (bad) { recovered.push({ id: id, reason: bad }); nodes[id].parent = null; nodes[id]._recovered = true; }
    }
    var t = new Tree(nodes, problems);
    t._recovered = recovered.concat(newer);
    return t;
  }

  /* Serialize and save through the data API (sync does the rest). */
  function encodeNode(n) {
    var o = {};
    for (var k in (n._x || {})) o[k] = n._x[k];
    o.id = n.id; o.parent = n.parent; o.title = n.title; o.order = n.order; o.deleted = !!n.deleted;
    if (n.cb) o.cb = n.cb;
    if (n.t) o.t = n.t;
    if (n.ref) o.ref = n.ref;
    if (n.url) o.url = n.url;
    if (n.img) o.img = n.img;
    if (n.cloud) o.cloud = n.cloud;
    if (n.fl && n.fl.length) o.fl = n.fl.map(function (f) {
      var fo = {};
      for (var fk in (f._x || {})) fo[fk] = f._x[fk];
      fo.id = f.id; fo.name = f.name; fo.type = f.type; fo.value = f.value;
      if (f.type === 'date') {
        if (f.reminder) fo.reminder = f.reminder;
        if (f.repeat) fo.repeat = f.repeat;
      }
      return fo;
    });
    if (n.a) o.a = n.a;
    if (n.lk) o.lk = true;
    if (n.plain) o.plain = true;
    if (n.deleted && n.dt) o.dt = n.dt;
    if (n.tab) o.tab = n.tab;
    if (n.tk != null) o.tk = n.tk;
    return U.format.encode(o);   // stamps v:FMT; a newer node never reaches here (data API refuses)
  }

  function saveNode(n) {
    return U.data.save(nodePath(n.id), encodeNode(n));
  }

  async function changeNode(id, edit, intent, outlineDraft, checkHomeDestination, media, parentId) {
    var path = nodePath(id), n, relatedPath = parentId ? nodePath(parentId) : checkHomeDestination && U.home.TPATH;
    function prepare(text, record, related, witness) {
      var p = text !== null ? parse({ path: path, content: text }) : null;
      if (p && p.problem) throw new Error(p.problem);
      if (intent === 'create' && record) {
        var collision = new Error('This new line could not be saved because that page already exists.');
        collision.kind = 'node-exists'; throw collision;
      }
      if (text === null && outlineDraft) throw new Error('The saved line is no longer available.');
      if (text === null && intent !== 'create') {
        if (intent !== 'patch') return;
        var missing = new Error('This page is no longer available. Reopen the list to continue.');
        missing.kind = 'node-missing'; throw missing;
      }
      n = p ? p.node : { id: id, parent: null, title: '', order: 0, deleted: false, cb: 0, t: '', ref: '', url: '', img: '', fl: [], tab: '', _x: {} };
      var patch = edit(n);
      if (!patch) return;
      if (parentId) {
        var parent = witness && !witness.deleted && !(witness.conflict && Object.keys(witness.conflict).length) && parse(witness).node;
        if (!parent || parent.id !== parentId || parent.deleted) {
          var stale = new Error('The parent page is no longer available to file under.'); stale.kind = 'parent-composer-stale'; throw stale;
        }
      } else if (checkHomeDestination) checkHomeDestination(witness);
      if (patch.deleted === false) delete n._x.trashGroup;
      else if (patch.deleted === true && /^[A-Za-z0-9_-]{12}$/.test(patch.trashGroup || '')) n._x.trashGroup = patch.trashGroup;
      ['title', 'parent', 'order', 'cb', 't', 'ref', 'url', 'img', 'fl', 'deleted', 'lk', 'dt', 'a', 'cloud', 'plain', 'tab', 'tk'].forEach(function (k) {
        if (patch[k] !== undefined) n[k] = patch[k];
      });
      return encodeNode(n);
    }
    if (media) await U.data.changeNewBlock(path, prepare, media, relatedPath);
    else await U.data.change(path,prepare,false,null,null,null,outlineDraft,relatedPath,intent==='create');
    return n;
  }

  U.tree = {
    FMT: FMT,
    byOrder: byOrder,
    DIR: DIR,
    rid: rid,
    path: nodePath,
    trashPatch: trashPatch,
    load: load,
    locationIndex: locationIndex,
    tasksSource: TASKS_SOURCE,
    fromRecords: fromRecords,
    parse: parse,          // one stored record -> { node } or { problem }; encode is its inverse
    encode: encodeNode,
    splitLine: function (n, expectedTitle, before, child, stillHere) {
      var path = nodePath(n.id);
      return U.data.splitLine(path, nodePath(child.id), function (text) {
        var parsed = parse({path: path, content: text}), current = parsed && parsed.node;
        if (!current || current.title !== expectedTitle || current.parent !== n.parent || current.order !== n.order || current.t !== n.t || current.cb !== n.cb || current.tab !== n.tab || !!current.plain !== !!n.plain) {
          throw new Error('This line changed. Open it again before splitting.');
        }
        current.title = before;
        return [encodeNode(current), encodeNode(child)];
      }, stillHere);
    },

    /* New node under parent (null = top level), placed after its siblings. Returns the node. */
    create: async function (opts) {
      opts = opts || {};
      var t = await load();
      var sibs = t.children(opts.parent || null);
      var n = {
        id: opts.id || rid(),
        parent: opts.parent || null,
        title: opts.title || '',
        order: opts.order != null ? opts.order : sibs.length ? sibs[sibs.length - 1].order + 1 : 0,
        deleted: false, cb: opts.cb || 0, t: opts.t || '', ref: opts.ref || '', url: opts.url || '', img: opts.img || '', fl: opts.fl || [], tab: opts.tab || '', _x: {}
      };
      if(!opts.id&&U.generationRuntime?.selected()) {
        await U.data.change(nodePath(n.id),function (text,prior) {
          if(prior)throw Error('The new note ID is already used. Retry creating the note.');
          return encodeNode(n);
        },false,null,null,null,null,null,true);
      } else await saveNode(n);
      return n;
    },

    /* Change one field. move() refuses to place a node under itself or its children. */
    update: async function (id, patch) {
      var t = await load(), n = t.get(id);
      if (!n) throw new Error('unknown node ' + id);
      if (patch.parent !== undefined && patch.parent !== n.parent) {
        var up = patch.parent, guard = 0;
        while (up && guard++ < 1000) {
          if (up === id) throw new Error('a folder cannot go inside itself');
          var p = t.get(up);
          up = p && p.parent;
        }
        n.parent = patch.parent;
      }
      if (patch.title !== undefined) n.title = String(patch.title);
      if (patch.order !== undefined) n.order = +patch.order || 0;
      var fields = {};
      if (patch.parent !== undefined) fields.parent = n.parent;
      if (patch.title !== undefined) fields.title = n.title;
      if (patch.order !== undefined) fields.order = n.order;
      return U.tree.patch(id, fields);
    },

    /* Change only the selected fields in one device-store transaction. */
    patch: function (id, patch, check) { return changeNode(id, function () { if (check) check(); return patch; }, 'patch'); },

    /* Initial writes only: no existing page or pending deletion can be overwritten. */
    createFromDraft: function (id, fields, check, checkHomeDestination, media, verifyParent) {
      return changeNode(id, function () { if (check) check(); return fields; }, 'create', null, checkHomeDestination, media, verifyParent && fields.parent);
    },

    /* Reuse an existing blank row only if it still has no content. Read its
       own bytes, tag data and children in the same IndexedDB transaction. */
    convertEmptyBlock: function (shown, block) {
      function changed() { var e = new Error('This line changed. Reopen it before choosing the ' + block.label + ' again.'); e.kind = 'block-line-changed'; return e; }
      return U.data.changeEmptyBlock(shown.id, function (text, record, related) {
        var parsed = text == null ? null : parse({path: nodePath(shown.id), content: text}), n = parsed && parsed.node;
        var tags = related.tags && !related.tags.deleted ? U.tags.parseData(related.tags) : null;
        if (!n || n.deleted || n.title !== shown.title || n.title.trim() || n.t || n.cb || n.a || n.url || n.img || n.cloud || n.ref || n.fl.length ||
            n.parent !== shown.parent || n.order !== shown.order || n.tab !== shown.tab || tags && (tags._bad || tags.tags.length)) throw changed();
        var children = related.nodes.some(function (row) {
          if (row.deleted || row.path === record.path) return false;
          var child;
          try { child = JSON.parse(row.content); } catch (e) { return false; }
          return child && !child.deleted && child.parent != null && String(child.parent) === shown.id;
        });
        if (children) throw changed();
        Object.assign(n, block.fields, { plain: true });
        return encodeNode(n);
      }, block.media);
    },

    /* For edits derived from another screen, verify their precondition against the current node. */
    change: function (id, edit) { return changeNode(id, edit); },
    restoreOutlineTitle: function (id, edit, draft) { return changeNode(id, edit, null, draft); },

    /* Soft delete id and everything under it. Returns how many nodes were marked,
       so the caller can ask "delete N items?" first via count(). */
    reviewDeleteGroup: reviewDeleteGroup,
    remove: async function (id) {
      var t = await load(), ids = t.subtree(id);
      if (ids.length > REMOVE_LIMIT) {
        var e = new Error(removeLimitMessage()); e.kind = 'soft-delete-limit'; throw e;
      }
      var trash = trashPatch();
      for (var i = 0; i < ids.length; i++) await U.tree.patch(ids[i], trash);
      return ids.length;
    },

    /* How many nodes remove(id) would mark. Ask first, then remove. */
    count: async function (id) { var t = await load(); return t.subtreeCount(id); },
    removeLimit: REMOVE_LIMIT,
    removeLimitMessage: removeLimitMessage
  };
})();
