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
    var known = { v: 1, id: 1, parent: 1, title: 1, order: 1, deleted: 1, cb: 1, t: 1, ref: 1, url: 1, img: 1, fl: 1, lk: 1, dt: 1, a: 1 }, x = {};
    for (var k in n) if (!known[k]) x[k] = n[k];            // keys from a newer version are kept and written back
    return {
      node: {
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
        dt: isFinite(+n.dt) ? +n.dt : 0,                    // when it was deleted (ms); pages deleted together share it
        a: n.a && typeof n.a === 'object' && !Array.isArray(n.a) && +n.a.dur > 0      // voice record on the line: { dur seconds }; audio is in the cloud (audio.js)
          ? { dur: +n.a.dur } : null,
        _strip: !!(n.a && typeof n.a === 'object' && (n.a.tx !== undefined || n.a.hide !== undefined || !(+n.a.dur > 0))),   // saved by the removed transcription feature: rewritten below
        lk: n.lk === true,                                 // page lock: no editing of the content of this page
        fl: Array.isArray(n.fl) ? n.fl.map(function (f) {  // fields typed on the line itself: { id, name, type, value }
          return { id: String(f.id || rid()), name: String(f.name || ''), type: ['text', 'date', 'number', 'url'].indexOf(f.type) >= 0 ? f.type : 'text', value: f.value == null ? '' : f.value };
        }) : [],
        fmt: isFinite(+n.v) ? +n.v : 0,      // 0 = written before format versions existed
        _x: x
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

  /* The pages deleted together with id: id itself and every deleted page under it that went at the same time. */
  Tree.prototype.group = function (id) {
    var nodes = this.nodes, root = nodes[id], out = [], stack = [id], guard = 0;
    if (!root || !root.deleted) return out;
    while (stack.length && guard++ < 10000) {
      var cur = stack.pop();
      out.push(cur);
      for (var k in nodes) if (nodes[k].parent === cur && nodes[k].deleted && nodes[k].dt === root.dt) stack.push(k);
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
    for (var sid in nodes) if (nodes[sid]._strip) { nodes[sid]._strip = false; await saveNode(nodes[sid]); }   /* drop old transcripts from the stored file */
    var t = new Tree(nodes, problems);
    t._recovered = recovered;
    return t;
  }

  /* Serialize and save through the data API (sync does the rest). */
  function saveNode(n) {
    var o = {};
    for (var k in (n._x || {})) o[k] = n._x[k];
    o.v = FMT; o.id = n.id; o.parent = n.parent; o.title = n.title; o.order = n.order; o.deleted = !!n.deleted;
    if (n.cb) o.cb = n.cb;
    if (n.t) o.t = n.t;
    if (n.ref) o.ref = n.ref;
    if (n.url) o.url = n.url;
    if (n.img) o.img = n.img;
    if (n.fl && n.fl.length) o.fl = n.fl;
    if (n.a) o.a = n.a;
    if (n.lk) o.lk = true;
    if (n.deleted && n.dt) o.dt = n.dt;
    return U.data.save(nodePath(n.id), JSON.stringify(o));
  }

  /* The lock, enforced here for every saved change to a page or a line, so no screen can skip it.
     Who governs a change is said by the caller (opts.by):
       'parent'   a line: the flag of the page it sits in (Home for a top-level line); a move needs both places open
       'self'     the content of a page on its own screen: the page's own flag
       'cascade'  the rest of a subtree delete whose first page was already checked
     Changing only the lock flag itself is always allowed. Tag data and creating items from a tag page are not checked here. */
  async function flagOf(parentId) {
    if (!parentId) { await U.lock.loadHome(); return !!U.lock.home; }
    var r = await U.store.get(nodePath(parentId)), p = r && !r.deleted ? parse(r) : null;
    return !!(p && p.node && p.node.lk);
  }
  async function guard(node, patch, by) {
    return;   /* the page lock feature was removed: nothing is refused any more. Old lk flags stay in the data, untouched. */
    if (by === 'cascade') return;
    var content = Object.keys(patch).some(function (k) { return k !== 'lk' && patch[k] !== undefined; });
    if (!content) return;
    var bad = false;
    if (by === 'self') bad = !!(node && node.lk);
    else {
      if (node) bad = await flagOf(node.parent);
      if (!bad && patch.parent !== undefined && (!node || patch.parent !== node.parent)) bad = await flagOf(patch.parent);
      if (!bad && !node && patch.parent === undefined) bad = await flagOf(null);
    }
    if (bad) { var e = new Error('This page is locked'); e.kind = 'locked'; throw e; }
  }

  U.tree = {
    FMT: FMT,
    DIR: DIR,
    rid: rid,
    path: nodePath,
    load: load,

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
        deleted: false, cb: opts.cb || 0, t: opts.t || '', ref: opts.ref || '', url: opts.url || '', img: opts.img || '', fl: opts.fl || [], _x: {}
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

    /* Change some fields of ONE node file, starting from what is in the device store right now
       (not from a tree loaded earlier), so an edit to one field never undoes a change pulled in the meantime.
       patch: any of title, parent, order, cb, t, ref, url, img, fl, deleted. A node not in the store is created from the patch. */
    patch: async function (id, patch, opts) {
      var rec = await U.store.get(nodePath(id)), n;
      var p = rec && !rec.deleted ? parse(rec) : null;
      await guard(p && p.node, patch, opts && opts.by);
      if (p && p.node) n = p.node;
      else n = { id: id, parent: null, title: '', order: 0, deleted: false, cb: 0, t: '', ref: '', url: '', img: '', fl: [], _x: {} };
      ['title', 'parent', 'order', 'cb', 't', 'ref', 'url', 'img', 'fl', 'deleted', 'lk', 'dt', 'a'].forEach(function (k) {
        if (patch[k] !== undefined) n[k] = patch[k];
      });
      await saveNode(n);
      return n;
    },

    /* Soft delete id and everything under it. Returns how many nodes were marked,
       so the caller can ask "delete N items?" first via count(). */
    remove: async function (id, opts) {
      var t = await load(), done = 0, stack = [id], loops = 0;
      var first = t.get(id), dt = Date.now();
      if (first) await guard(first, { deleted: true }, (opts && opts.by) || 'parent');
      while (stack.length && loops++ < 10000) {
        var cur = t.get(stack.pop());
        if (!cur || cur.deleted) continue;
        cur.deleted = true; cur.dt = dt;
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
