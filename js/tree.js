/* Ultima tree module: the structure of the pages and folders the user creates (no screens yet).

   Decision (owner-approved): flat, id-based. Every page or folder is one small JSON file,
   /nodes/<id>.json, and the tree is built on the device from those files. The names of files
   and folders in Dropbox do not matter; the id in the file name is the identity. A rename or a
   move changes one field in one file, never a Dropbox path.

   Node file format:
     { v, id, parent, title, order, deleted }
     v        format version (FMT below). Every JSON the app writes carries it.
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

  var FMT = 1;                 // current node format version
  var DIR = '/nodes/';         // the one Dropbox folder for all nodes

  /* Random id: 9 bytes, base64url, e.g. "k3Q9x1Ab2zR8". */
  function rid() {
    var a = new Uint8Array(9), s = '';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function nodePath(id) { return DIR + id + '.json'; }

  /* Parse one stored record into a node. Returns { node, problem } (only one is set). */
  function parse(rec) {
    var n;
    try { n = JSON.parse(rec.content); } catch (e) { return { problem: 'unreadable ' + rec.path }; }
    if (!n || typeof n !== 'object' || Array.isArray(n)) return { problem: 'not a node ' + rec.path };
    if (!n.id) n.id = rec.path.slice(DIR.length, -'.json'.length);
    return {
      node: {
        id: String(n.id),
        parent: n.parent != null ? String(n.parent) : null,
        title: n.title != null ? String(n.title) : '',
        order: isFinite(+n.order) ? +n.order : 0,
        deleted: !!n.deleted,
        fmt: isFinite(+n.v) ? +n.v : 0      // 0 = written before format versions existed
      }
    };
  }

  function byOrder(a, b) { return a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }

  /* A loaded tree: use through the methods, the fields are implementation. */
  function Tree(nodes, problems) { this.nodes = nodes; this.problems = problems; }

  /* Sorted children of a parent id (null = top level). Recovered nodes are kept apart:
     they are listed by recovered() only, so a broken file never lands silently among real pages. */
  Tree.prototype.children = function (parent) {
    var out = [], nodes = this.nodes;
    for (var id in nodes) if (nodes[id].parent === (parent || null) && !nodes[id].deleted && !nodes[id]._recovered) out.push(nodes[id]);
    return out.sort(byOrder);
  };

  Tree.prototype.get = function (id) { return this.nodes[id] || null; };

  /* Chain of ids from the top down to id (empty when id is unknown). */
  Tree.prototype.path = function (id) {
    var out = [], n = this.nodes[id], guard = 0;
    while (n && guard++ < 1000) { out.unshift(n.id); n = n.parent && this.nodes[n.parent]; }
    return out;
  };

  /* Nodes that could not be placed (missing parent, loop, or unreadable file).
     Each entry: { id, reason } with reason 'missing parent', 'loop' or 'unreadable'. */
  Tree.prototype.recovered = function () { return this._recovered || []; };

  /* How many nodes go away when id is removed: itself plus everything under it. */
  Tree.prototype.subtreeCount = function (id) {
    var count = 0, stack = [id], nodes = this.nodes, guard = 0;
    while (stack.length && guard++ < 10000) {
      var cur = stack.pop();
      if (!nodes[cur] || nodes[cur].deleted) continue;
      count++;
      for (var k in nodes) if (nodes[k].parent === cur && !nodes[k].deleted) stack.push(k);
    }
    return count;
  };

  /* Read every node file from the device store and build the tree. */
  async function load() {
    var recs = await U.store.list(DIR), nodes = {}, problems = [], orphans = [];
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.deleted) continue;                       // file-level delete not yet synced
      var p = parse(r);
      if (p.problem) { problems.push(p.problem); orphans.push({ id: r.path.slice(DIR.length, -'.json'.length), reason: 'unreadable' }); continue; }
      if (p.node.fmt > FMT) problems.push('newer format v' + p.node.fmt + ' in ' + r.path + ' (read with v' + FMT + ' rules)');
      nodes[p.node.id] = p.node;
    }
    /* Detach nodes whose chain to the top is missing or loops. */
    var recovered = orphans.slice();
    for (var id in nodes) {
      var seen = {}, n = nodes[id], bad = null, guard = 0;
      while (n && n.parent && guard++ < 1000) {
        if (seen[n.id]) { bad = 'loop'; break; }
        seen[n.id] = 1;
        var up = nodes[n.parent];
        if (!up) { bad = 'missing parent'; break; }
        n = up;
      }
      if (guard >= 1000) bad = 'loop';
      if (bad) { recovered.push({ id: id, reason: bad }); nodes[id].parent = null; nodes[id]._recovered = true; }
    }
    var t = new Tree(nodes, problems);
    t._recovered = recovered;
    return t;
  }

  /* Serialize and save through the data API (sync does the rest). */
  function saveNode(n) {
    return U.data.save(nodePath(n.id), JSON.stringify({ v: FMT, id: n.id, parent: n.parent, title: n.title, order: n.order, deleted: !!n.deleted }));
  }

  U.tree = {
    FMT: FMT,
    DIR: DIR,
    path: nodePath,
    load: load,

    /* New node under parent (null = top level), placed after its siblings. Returns the node. */
    create: async function (opts) {
      opts = opts || {};
      var t = await load();
      var sibs = t.children(opts.parent || null);
      var n = {
        id: rid(),
        parent: opts.parent || null,
        title: opts.title || '',
        order: sibs.length ? sibs[sibs.length - 1].order + 1 : 0,
        deleted: false
      };
      await saveNode(n);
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
      await saveNode(n);
      return n;
    },

    /* Soft delete id and everything under it. Returns how many nodes were marked,
       so the caller can ask "delete N items?" first via count(). */
    remove: async function (id) {
      var t = await load(), done = 0, stack = [id], guard = 0;
      while (stack.length && guard++ < 10000) {
        var cur = t.get(stack.pop());
        if (!cur || cur.deleted) continue;
        cur.deleted = true;
        await saveNode(cur);
        done++;
        t.children(cur.id).forEach(function (c) { stack.push(c.id); });
      }
      return done;
    },

    /* How many nodes remove(id) would mark. Ask first, then remove. */
    count: async function (id) { var t = await load(); return t.subtreeCount(id); }
  };
})();
