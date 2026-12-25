/* Ultima backup: export, import, and the signed-out read-only view (Phase 0, item 2).
   Three exports, one click for the first:
     full      one zip: raw/ (every local file exactly as stored + waiting recordings,
               restorable by Import) and markdown/ (the same content readable by a person,
               media and on-device recordings as real files).
     raw       only the restorable part.  markdown  only the readable part.
   Import accepts a raw or full export, validates the manifest and every checksum before
   touching anything, and defaults to merge: files missing here are added, identical files
   skipped, different local files kept. Replace is explicit and confirmed with counts.
   Never downgrade (FORMAT.md): a file from a newer Ultima imports exactly as stored and
   stays read-only here; Replace refuses up front rather than overwrite or delete a
   newer-format file already on this device.
   Signed out, the local copy stays readable and exportable here; nothing edits.
   Content is read through the data API snapshot (sync.js) and parsed locally: this module
   never talks to a store and never writes except through U.data.restore on import.
   Voice audio and cloud files live in the cloud only: the Markdown says so where they
   belong instead of pretending they are in the zip. Waiting (not yet uploaded) recordings
   and /media images are on this device, so those are included as real files. */
(function () {
  'use strict';
  var U = window.Ultima, el = U.el;

  var FORMAT = 1, MANIFEST = 'ultima-export.json';
  var enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });

  /* ---------- small helpers ---------- */
  function b64decode(s) {
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function b64encode(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(s);
  }
  /* 'data:<mime>;base64,....' -> { mime, bytes } or null. */
  function dataUrl(text) {
    var m = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(String(text || ''));
    if (!m || !m[2]) return null;
    try { return { mime: m[1] || 'application/octet-stream', bytes: b64decode(m[3].replace(/\s/g, '')) }; }
    catch (e) { return null; }
  }
  /* A recording's real format, from its bytes first: Safari records MP4/AAC, which older
     exports wrote under a .webm name and import then registered as audio/webm. Import
     registers the real type, including for legacy .webm entries whose bytes are MP4 and
     for real .m4a entries. Unknown bytes keep the declared type when it is a known audio
     type, else the historical .webm default.
     Reader-first, two steps (B17): published #310 rejects a whole archive whose queue
     entry is not .webm or whose recordings entry is not recordings/<id>.webm, so step 1
     (this code) only widens the reader and keeps export naming at the legacy .webm names
     #310 imports — an export made here still rolls back. Step 2, only after this reader
     is live in a published release, flips EXPORT_TYPED_EXTENSIONS so export entries carry
     the real extension (.m4a stays .m4a); until then the bytes are preserved exactly and
     this reader recovers the real type from them on import. */
  function sniffAudio(b) {
    function tag(at, s) {
      if (b.length < at + s.length) return false;
      for (var i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
      return true;
    }
    if (tag(4, 'ftyp')) return 'audio/mp4';
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
    if (tag(0, 'OggS')) return 'audio/ogg';
    if (tag(0, 'RIFF') && tag(8, 'WAVE')) return 'audio/wav';
    if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
    if (tag(0, 'ID3') || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return 'audio/mpeg';
    return '';
  }
  var AUDIO_EXT = { 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3', 'audio/aac': 'aac' };
  var EXT_MIME = { m4a: 'audio/mp4', webm: 'audio/webm', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', aac: 'audio/aac' };
  function audioFormat(bytes, declared) {
    var mime = sniffAudio(bytes) || String(declared || '').toLowerCase().split(';')[0].trim();
    if (!AUDIO_EXT[mime]) mime = 'audio/webm';
    return { mime: mime, ext: AUDIO_EXT[mime] };
  }
  function audioData(bytes, declared) {
    return 'data:' + audioFormat(bytes, declared).mime + ';base64,' + b64encode(bytes);
  }
  var EXPORT_TYPED_EXTENSIONS = false;   /* step 2 gate: see the reader-first note above */
  function exportExt(bytes, declared) {
    return EXPORT_TYPED_EXTENSIONS ? audioFormat(bytes, declared).ext : 'webm';
  }
  /* A stored legacy recording whose name carries a typed extension (/records/<id>.m4a
     and friends). The current recorder never creates one, but such an entry can already
     exist, and carrying it into an export as-is makes published #310/#313/#317 refuse
     the whole archive — ordinary notes included — because their reader only restores
     /records/<id>.webm and derives the note id from that name. So export/backup
     serialization renames a lone typed recording to the legacy .webm name (content
     byte-for-byte, so the declared type survives even there) and records the original
     path as origPath, which published readers ignore and this reader uses to attribute
     the recording to its real id/type. When that legacy name is already taken (a stored
     /records/<id>.webm, or an earlier typed copy renamed onto it) there is no second
     /records name a published reader can bind to the same id: a -2 fallback name is
     itself a note id there, so /records/n1.m4a beside /records/n1.webm would bind the
     AAC copy to a separate note n1-2 on rollback. Those copies therefore travel in the
     queue section instead, the one place published readers already take the note id
     from the manifest (queue nid) rather than from a file name; the manifest entry
     also carries origPath and the real mime, which published readers ignore and this
     reader uses to keep the exact id/bytes/type. Stored data itself is never renamed. */
  function typedRecord(path) {
    var m = /^\/records\/([\w-]+)\.([A-Za-z0-9]+)$/i.exec(String(path || ''));
    if (!m) return null;
    var ext = m[2].toLowerCase();
    return ext === 'webm' || ext === 'json' ? null : { id: m[1], ext: ext };
  }
  /* files -> { renamed: {storedPath: exportedPath}, queued: [{path, id, ext}] }:
     typed recordings that fit the legacy name, and the rest, which must travel
     as queue entries carrying their id explicitly (see above). */
  function exportRecordPaths(files) {
    var reserved = {}, renamed = {}, queued = [], seen = {};
    files.forEach(function (f) { if (!typedRecord(f.path)) reserved[f.path.toLowerCase()] = 1; });
    files.forEach(function (f) {
      var rec = typedRecord(f.path);
      if (!rec || seen[f.path]) return;
      seen[f.path] = 1;
      var path = '/records/' + rec.id + '.webm';
      if (reserved[path.toLowerCase()]) { queued.push({ path: f.path, id: rec.id, ext: rec.ext }); return; }
      reserved[path.toLowerCase()] = 1;
      renamed[f.path] = path;
    });
    return { renamed: renamed, queued: queued };
  }
  function hex(n) { return ('0000000' + n.toString(16)).slice(-8); }
  function stamp(d) {
    function p(n) { return ('0' + n).slice(-2); }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function safeName(name, fallback) {
    var s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim();
    return s || fallback;
  }
  function mdText(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>])/g, '\\$1').replace(/\s*\n\s*/g, ' '); }
  function durText(sec) {
    sec = Math.round(+sec || 0);
    return Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2);
  }

  /* ---------- the local copy, as stored ---------- */
  /* Live files only: a record flagged deleted is a deletion waiting to sync, and exporting
     its stale content would resurrect it on import. It is counted, not included. */
  function collect(snapshot) {
    var files = [], pending = 0, conflicts = 0, dirty = 0;
    (snapshot.files || []).forEach(function (r) {
      if (/^\/backups\//i.test(r.path)) return;   /* auto snapshots never nest inside an export */
      if (r.deleted) { pending++; return; }
      if (r.conflict) conflicts++;
      if (r.dirty) dirty++;
      files.push({ path: r.path, content: r.content == null ? '' : String(r.content) });
    });
    files.sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
    var queue = (snapshot.queue || []).filter(function (x) { return x && x.nid && x.data; })
      .map(function (x) { return { nid: String(x.nid), data: String(x.data) }; });
    return { files: files, queue: queue, pendingDeletes: pending, conflicts: conflicts, dirty: dirty };
  }

  function rawPart(snapshot) {
    var c = collect(snapshot), entries = [], files = [], queue = [], used = {}, waiting = 0;
    var plan = exportRecordPaths(c.files), renamed = plan.renamed, queuedPaths = {};
    plan.queued.forEach(function (q) { queuedPaths[q.path] = q; });
    c.files.forEach(function (f) {
      if (queuedPaths[f.path]) return;     /* travels as a queue entry below, id explicit */
      var path = renamed[f.path] || f.path;
      var data = enc.encode(f.content), name = 'files' + path;
      entries.push({ name: name, data: data });
      var meta = { path: path, entry: name, size: data.length, crc32: hex(U.zip.crc32(data)) };
      if (renamed[f.path]) meta.origPath = f.path;
      files.push(meta);
    });
    function addQueue(nid, bytes, mime, origPath) {
      var ext = exportExt(bytes, mime);
      var base = 'queue/' + safeName(nid, 'recording'), name = base + '.' + ext, n = 2;
      while (used[name]) name = base + '-' + n++ + '.' + ext;
      used[name] = 1;
      entries.push({ name: name, data: bytes });
      /* mime: the real type, for this reader when the bytes alone do not say it
         (the entry name stays the legacy .webm published readers accept, and
         they ignore the extra field). origPath likewise, for a typed stored
         recording carried here because its legacy name was taken. */
      var meta = { nid: nid, entry: name, size: bytes.length, crc32: hex(U.zip.crc32(bytes)),
        mime: audioFormat(bytes, mime).mime };
      if (origPath) meta.origPath = origPath;
      queue.push(meta);
    }
    c.queue.forEach(function (q) {
      var d = dataUrl(q.data);
      if (!d) return;                       /* not audio bytes we can carry; counted below */
      waiting++;
      addQueue(q.nid, d.bytes, d.mime);
    });
    plan.queued.forEach(function (q) {
      var content = '';
      c.files.forEach(function (f) { if (f.path === q.path) content = f.content; });
      var d = dataUrl(content);
      /* Unreadable content keeps its exact bytes as the entry body rather than
         poisoning the archive or binding to a fallback name; the declared type
         falls back to the stored extension. */
      var declared = d && AUDIO_EXT[String(d.mime).toLowerCase().split(';')[0].trim()] ? d.mime
        : EXT_MIME[q.ext] || (d && d.mime);
      addQueue(q.id, d ? d.bytes : enc.encode(content), declared, q.path);
    });
    return {
      entries: entries, files: files, queue: queue,
      counts: { files: files.length, queue: queue.length, queueUnreadable: c.queue.length - waiting,
        pendingDeletes: c.pendingDeletes, conflicts: c.conflicts, unsynced: c.dirty }
    };
  }

  /* ---------- parsing the local copy for reading (Markdown + signed-out view) ---------- */
  function parseJson(text) { try { return JSON.parse(text); } catch (e) { return null; } }

  function parseSnapshot(snapshot) {
    var c = collect(snapshot);
    var out = { nodes: {}, defs: {}, defList: [], deletedDefs: [], tdata: {}, media: {}, tabs: [],
      cloudLinks: [], other: [], unreadable: [], queue: c.queue, counts: c };
    c.files.forEach(function (f) {
      var m;
      if ((m = /^\/nodes\/([\w-]+)\.json$/i.exec(f.path))) {
        var n = parseJson(f.content);
        if (!n || typeof n !== 'object' || Array.isArray(n)) { out.unreadable.push(f.path); return; }
        n.id = String(n.id || m[1]);
        out.nodes[n.id] = n;
      } else if ((m = /^\/tags\/([\w-]+)\.json$/i.exec(f.path))) {
        var d = parseJson(f.content);
        if (!d || typeof d !== 'object') { out.unreadable.push(f.path); return; }
        d.id = String(d.id || m[1]);
        if (d.deleted) out.deletedDefs.push(d); else { out.defs[d.id] = d; out.defList.push(d); }
      } else if ((m = /^\/tagdata\/([\w-]+)\.json$/i.exec(f.path))) {
        var t = parseJson(f.content);
        if (t && typeof t === 'object') out.tdata[String(t.id || m[1])] = t;
      } else if ((m = /^\/media\/([\w-]+)\.json$/i.exec(f.path))) {
        var md = parseJson(f.content);
        if (md && typeof md === 'object') out.media[String(md.id || m[1])] = md;
        else out.unreadable.push(f.path);
      } else if (f.path === '/home-tabs.json') {
        var h = parseJson(f.content);
        if (h && Array.isArray(h.tabs)) out.tabs = h.tabs.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      } else if (/^\/cloud-links\//i.test(f.path)) {
        var cl = parseJson(f.content);
        out.cloudLinks.push(cl && cl.item ? cl.item : { name: f.path });
      } else if (!/^\/records\/[\w-]+\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.test(f.path)) {
        out.other.push(f.path);
      }
    });
    out.defList.sort(function (a, b) { return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1); });
    /* children map + which nodes cannot be placed (missing parent or a loop) */
    out.kids = {};
    Object.keys(out.nodes).forEach(function (id) {
      var p = out.nodes[id].parent;
      if (p != null) (out.kids[p] = out.kids[p] || []).push(out.nodes[id]);
    });
    Object.keys(out.kids).forEach(function (p) {
      out.kids[p].sort(function (a, b) { return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1); });
    });
    out.orphans = [];
    Object.keys(out.nodes).forEach(function (id) {
      var seen = {}, n = out.nodes[id], bad = false, guard = 0;
      while (n && n.parent != null && guard++ < 1000) {
        if (seen[n.id]) { bad = true; break; }
        seen[n.id] = 1;
        n = out.nodes[n.parent];
        if (!n) { bad = true; break; }
      }
      if (bad || guard >= 1000) out.orphans.push(out.nodes[id]);
    });
    out.orphanIds = {};
    out.orphans.forEach(function (n) { out.orphanIds[n.id] = 1; });
    return out;
  }

  function titleOf(p, n) {
    if (n.title) return String(n.title);
    if (n.t === 'ref' && p.nodes[n.ref]) return String(p.nodes[n.ref].title || '(untitled)');
    if (n.url) return String(n.url);
    if (n.cloud && n.cloud.name) return String(n.cloud.name);
    return '(untitled)';
  }

  /* Markdown keeps ISO dates; the device view uses the same display format as pages. */
  function valueText(p, f, v, vals, onScreen) {
    if (v == null || v === '') return '';
    if (f.type === 'date') {
      var s = (onScreen && U.fields.dateTimeText(v)) || String(v).replace('T', ' ');
      if (vals && vals[f.id + '~r'] === 'at') s += ', reminder';
      if (vals && vals[f.id + '~p']) s += ', repeats ' + String(vals[f.id + '~p']).replace(/^1:/, 'every ').replace(/^(\d+):/, 'every $1 ');
      return s;
    }
    if (f.type === 'checkbox') return v ? 'yes' : 'no';
    if (f.type === 'options') {
      var ids = Array.isArray(v) ? v : [v], labels = [];
      ids.forEach(function (id) {
        var o = (f.options || []).filter(function (x) { return x.id === id; })[0];
        labels.push(o ? o.label : String(id));
      });
      return labels.join(', ');
    }
    if (f.type === 'node') return p.nodes[v] ? titleOf(p, p.nodes[v]) : '(missing page)';
    if (f.type === 'od' || f.type === 'dbx') return v && v.name ? String(v.name) + ' (' + (f.type === 'od' ? 'OneDrive' : 'Dropbox') + ' file, not included)' : '';
    if (f.type === 'file') return p.media[v] ? String(p.media[v].name || 'file') : '(file not on this device)';
    return String(v);
  }

  /* Tag + field summary for one node: [{ tag, parts: ['Due: 2027-01-06, reminder'] }] */
  function tagSummary(p, n, onScreen) {
    var td = p.tdata[n.id], out = [];
    if (!td || !Array.isArray(td.tags)) return out;
    td.tags.forEach(function (tid) {
      var def = p.defs[tid];
      if (!def) { out.push({ tag: '(deleted tag)', parts: [] }); return; }
      var vals = (td.values && td.values[tid]) || {}, parts = [];
      (def.fields || []).forEach(function (f) {
        var s = valueText(p, f, vals[f.id], vals, onScreen);
        if (s) parts.push((f.name || f.type) + ': ' + s);
      });
      out.push({ tag: String(def.name || 'tag'), parts: parts });
    });
    return out;
  }

  /* ---------- Markdown export ---------- */
  function markdownPart(snapshot, now) {
    var p = parseSnapshot(snapshot), entries = [], stats = { media: 0, recordings: 0, cloudRecordings: 0, cloudFiles: 0 };
    /* media as real files, every local one, referenced or not */
    var mediaEntry = {};
    Object.keys(p.media).sort().forEach(function (id) {
      var m = p.media[id], d = dataUrl(m.data);
      if (!d) return;
      var name = 'media/' + id + '-' + safeName(m.name, 'file');
      mediaEntry[id] = name;
      entries.push({ name: name, data: d.bytes });
      stats.media++;
    });
    /* recordings that are on this device: waiting queue + legacy /records files */
    var recEntry = {}, recUsed = {};
    function addRecording(nid, bytes, mime) {
      var ext = exportExt(bytes, mime);
      var base = 'records/' + safeName(nid, 'recording'), name = base + '.' + ext, k = 2;
      /* A second copy of the same note must not be named like another note
         (records/n1-2.webm reads as note n1-2's recording); the dotted real
         extension keeps it visibly a copy of nid. */
      while (recUsed[name]) name = base + '.' + audioFormat(bytes, mime).ext + '-' + k++ + '.' + ext;
      recUsed[name] = 1;
      entries.push({ name: name, data: bytes });
      if (!recEntry[nid]) recEntry[nid] = name;
      stats.recordings++;
    }
    p.queue.forEach(function (q) { var d = dataUrl(q.data); if (d) addRecording(q.nid, d.bytes, d.mime); });
    collect(snapshot).files.forEach(function (f) {
      var m = /^\/records\/([\w-]+)\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.exec(f.path);
      if (m) { var d = dataUrl(f.content); if (d) addRecording(m[1], d.bytes, d.mime); }
    });

    function nodeLine(n) {
      var head = n.cb === 2 ? '- [x] ' : n.cb === 1 ? '- [ ] ' : '- ';
      var title = mdText(titleOf(p, n)), s;
      if (n.t === 'link' && /^https?:\/\//i.test(n.url || '')) s = head + '[' + title + '](' + n.url + ')';
      else if (n.t === 'h') s = head + '**' + title + '**';
      else s = head + title;
      var extra = [];
      if (n.t === 'link' && n.url && !/^https?:\/\//i.test(n.url)) extra.push(mdText(n.url));
      if (n.t === 'ref') extra.push(p.nodes[n.ref] && !p.nodes[n.ref].deleted ? 'reference' : 'reference to a missing page');
      if (n.t === 'img' || n.img) {
        if (mediaEntry[n.img]) extra.push('![' + mdText(titleOf(p, n)) + '](' + mediaEntry[n.img] + ')');
        else extra.push('image/file not on this device');
      }
      if (n.t === 'cloud' || n.cloud) {
        stats.cloudFiles++;
        var prov = n.cloud && n.cloud.provider === 'od' ? 'OneDrive' : n.cloud && n.cloud.provider === 'dbx' ? 'Dropbox' : 'cloud';
        extra.push('cloud file in ' + prov + ', not included in this export' + (n.cloud && n.cloud.id ? ' (id ' + n.cloud.id + ')' : ''));
      }
      if (n.a && +n.a.dur > 0) {
        if (recEntry[n.id]) extra.push('[recording ' + durText(n.a.dur) + '](' + recEntry[n.id] + ')');
        else { stats.cloudRecordings++; extra.push('recording ' + durText(n.a.dur) + ' — audio is in your cloud at records/' + n.id + '.webm, not in this export'); }
      }
      if (n.lk) extra.push('locked page');
      (n.fl || []).forEach(function (f) {
        if (f.value != null && f.value !== '') extra.push(mdText(f.name || f.type) + ': ' + mdText(String(f.value).replace('T', ' ')));
      });
      tagSummary(p, n).forEach(function (t) {
        extra.push('#' + mdText(t.tag.replace(/\s+/g, '-')) + (t.parts.length ? ' (' + t.parts.map(mdText).join('; ') + ')' : ''));
      });
      if (extra.length) s += ' — ' + extra.join(' · ');
      return s;
    }

    function walk(n, depth, lines, seen) {
      if (seen[n.id]) { lines.push(new Array(depth + 1).join('  ') + '- (loop back to ' + mdText(titleOf(p, n)) + ')'); return; }
      seen[n.id] = 1;
      lines.push(new Array(depth + 1).join('  ') + nodeLine(n));
      (p.kids[n.id] || []).forEach(function (k) { if (!k.deleted) walk(k, depth + 1, lines, seen); });
      delete seen[n.id];
    }

    var roots = Object.keys(p.nodes).map(function (id) { return p.nodes[id]; })
      .filter(function (n) { return n.parent == null && !n.deleted && !p.orphanIds[n.id]; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1); });
    var tabName = {};
    p.tabs.forEach(function (t) { tabName[t.id] = t.name; });
    var groups = [], byTab = {};
    roots.forEach(function (n) {
      var key = n.tab || '';
      if (!byTab[key]) {
        byTab[key] = { name: key === 'tasks' ? 'Tasks' : key ? (tabName[key] || 'Tab ' + key) : (tabName.nd || 'Not defined'), roots: [] };
        groups.push(byTab[key]);
      }
      byTab[key].roots.push(n);
    });
    /* tabs in their saved order first, then Tasks, then anything else */
    var tabOrder = {};
    p.tabs.forEach(function (t, i) { tabOrder[t.id === 'nd' ? '' : t.id] = i; });
    groups.sort(function (a, b) {
      var ka = a.roots[0].tab || '', kb = b.roots[0].tab || '';
      var oa = ka in tabOrder ? tabOrder[ka] : ka === 'tasks' ? 900 : 950;
      var ob = kb in tabOrder ? tabOrder[kb] : kb === 'tasks' ? 900 : 950;
      return oa - ob;
    });

    var idx = ['# Ultima export', '',
      'Readable copy exported ' + now.toISOString() + '. The raw export is the restorable one;',
      'this Markdown is for reading without Ultima. Media and recordings that were on the',
      'device are real files next to this one; cloud-only audio and cloud files are named',
      'where they belong and are not in this zip.', ''];
    if (p.tabs.length) {
      idx.push('Home tabs: ' + p.tabs.map(function (t) { return mdText(t.name); }).join(', '), '');
    }
    if (!groups.length) idx.push('(No pages on this device.)', '');
    groups.forEach(function (g) {
      idx.push('## ' + mdText(g.name), '');
      var lines = [];
      g.roots.forEach(function (n) { walk(n, 0, lines, {}); });
      idx.push.apply(idx, lines);
      idx.push('');
    });
    var placedOrphans = p.orphans.filter(function (n) { return !n.deleted; });
    if (placedOrphans.length || p.unreadable.length) {
      idx.push('## Recovered / unplaced', '');
      var olines = [];
      placedOrphans.forEach(function (n) { walk(n, 0, olines, {}); });
      idx.push.apply(idx, olines);
      p.unreadable.forEach(function (path) { idx.push('- (unreadable file ' + path + ' — kept as-is in the raw export)'); });
      idx.push('');
    }
    idx.push('## Also in this export', '',
      '- [Tags](tags.md) — tag definitions and fields',
      '- [Deleted pages](deleted.md) — pages in the Recycle Bin', '');
    var notes = [];
    if (stats.cloudRecordings) notes.push(stats.cloudRecordings + ' recording(s) live in the cloud only and are not in this zip (named inline above).');
    if (stats.cloudFiles) notes.push(stats.cloudFiles + ' cloud file line(s) point at Dropbox/OneDrive files that are not in this zip.');
    if (p.cloudLinks.length) notes.push(p.cloudLinks.length + ' saved cloud link(s): ' + p.cloudLinks.map(function (x) { return mdText(x.name || 'file'); }).join(', ') + '.');
    if (p.other.length) notes.push(p.other.length + ' other local file(s) have no readable form and are only in the raw export: ' + p.other.join(', ') + '.');
    if (p.counts.pendingDeletes) notes.push(p.counts.pendingDeletes + ' file deletion(s) were waiting to sync and were left out, so they stay deleted.');
    if (p.counts.conflicts) notes.push(p.counts.conflicts + ' file(s) were waiting for a conflict choice; the version on this device is the one exported.');
    if (notes.length) { idx.push('## Not included / notes', ''); notes.forEach(function (s) { idx.push('- ' + s); }); idx.push(''); }

    var tagLines = ['# Tags', ''];
    if (!p.defList.length) tagLines.push('(No tags.)', '');
    p.defList.forEach(function (d) {
      var count = Object.keys(p.tdata).filter(function (id) {
        return p.tdata[id].tags && p.tdata[id].tags.indexOf(d.id) >= 0;
      }).length;
      tagLines.push('## ' + mdText(d.name || 'tag') + (d.task ? ' (task tag)' : ''), '',
        count + ' item(s).', '');
      (d.fields || []).forEach(function (f) {
        tagLines.push('- ' + mdText(f.name || f.type) + ' — ' + f.type +
          (f.options && f.options.length ? ' (' + f.options.map(function (o) { return mdText(o.label); }).join(', ') + ')' : ''));
      });
      if ((d.views || []).length) tagLines.push('- Views: ' + d.views.map(function (w) { return mdText(w.name || w.type); }).join(', '));
      tagLines.push('');
    });
    if (p.deletedDefs.length) {
      tagLines.push('## Deleted tags', '');
      p.deletedDefs.forEach(function (d) { tagLines.push('- ' + mdText(d.name || 'tag')); });
      tagLines.push('');
    }

    var delLines = ['# Deleted pages', '', 'Pages in the Recycle Bin when this export was made.', ''];
    var delRoots = Object.keys(p.nodes).map(function (id) { return p.nodes[id]; }).filter(function (n) {
      if (!n.deleted) return false;
      var up = n.parent && p.nodes[n.parent];
      return !(up && up.deleted && up.dt === n.dt);
    }).sort(function (a, b) { return (b.dt || 0) - (a.dt || 0); });
    if (!delRoots.length) delLines.push('(None.)', '');
    delRoots.forEach(function (n) {
      delLines.push('## ' + mdText(titleOf(p, n)) + (n.dt ? ' — deleted ' + new Date(n.dt).toISOString() : ''), '');
      var lines = [], seen = {};
      (function walkDel(x, depth) {
        if (seen[x.id]) return;
        seen[x.id] = 1;
        lines.push(new Array(depth + 1).join('  ') + nodeLine(x));
        (p.kids[x.id] || []).forEach(function (k) { walkDel(k, depth + 1); });
      })(n, 0);
      delLines.push.apply(delLines, lines);
      delLines.push('');
    });

    entries.unshift(
      { name: 'index.md', data: enc.encode(idx.join('\n')) },
      { name: 'tags.md', data: enc.encode(tagLines.join('\n')) },
      { name: 'deleted.md', data: enc.encode(delLines.join('\n')) });
    stats.pages = Object.keys(p.nodes).length;
    stats.tags = p.defList.length;
    return { entries: entries, stats: stats };
  }

  /* ---------- building an export zip ---------- */
  function prefixed(entries, prefix) {
    return entries.map(function (e) { return { name: prefix + e.name, data: e.data }; });
  }
  function prefixedMeta(list, prefix) {
    return list.map(function (x) {
      var y = {};
      Object.keys(x).forEach(function (k) { y[k] = x[k]; });
      y.entry = prefix + x.entry;
      return y;
    });
  }

  /* kind: 'full' | 'raw' | 'markdown'. -> { bytes, filename, manifest } */
  function build(kind, snapshot, now, extra) {
    now = now || new Date();
    var manifest = { app: 'ultima', kind: kind, format: FORMAT, v: FORMAT, created: now.toISOString() };
    var entries = [];
    if (kind === 'raw' || kind === 'full') {
      var raw = rawPart(snapshot), rp = kind === 'full' ? 'raw/' : '';
      manifest.raw = { files: prefixedMeta(raw.files, rp), queue: prefixedMeta(raw.queue, rp), counts: raw.counts };
      if (kind === 'raw') { manifest.files = manifest.raw.files; manifest.queue = manifest.raw.queue; manifest.counts = raw.counts; }
      entries = entries.concat(prefixed(raw.entries, rp));
    }
    if (kind === 'markdown' || kind === 'full') {
      var md = markdownPart(snapshot, now), mp = kind === 'full' ? 'markdown/' : '';
      manifest.markdown = { counts: md.stats };
      entries = entries.concat(prefixed(md.entries, mp));
    }
    manifest.notes = [
      'Raw files are the local files exactly as stored (nodes, tags, tagdata, home tabs, media, cloud links); a stored typed recording (/records/<id>.m4a) is listed under the legacy .webm name with origPath, content unchanged, so older Ultima can import this zip — or, when that name is already taken by another copy of the same recording, under queue/ with its note id in the manifest, never under a fallback name that older Ultima would read as a different note.',
      'Sign-in tokens, sync revs, cursors and account bindings are not exported.',
      'Voice audio already uploaded and cloud files live in Dropbox/OneDrive only and are not in this zip; recordings still waiting on the device are under queue/.'
    ];
    if (extra && extra.recordings && extra.recordings.length) {
      manifest.recordings = extra.recordings.map(function (r) { return { id: r.id, entry: 'recordings/' + r.id + '.' + exportExt(r.bytes, r.mime), bytes: r.bytes.length, size: r.bytes.length, crc32: hex(U.zip.crc32(r.bytes)) }; });
      extra.recordings.forEach(function (r) { entries.push({ name: 'recordings/' + r.id + '.' + exportExt(r.bytes, r.mime), data: r.bytes }); });
      manifest.notes.push('recordings/ holds the uploaded voice audio fetched from your cloud for this export.');
    }
    entries.unshift({ name: MANIFEST, data: enc.encode(JSON.stringify(manifest, null, 1) + '\n') });
    var base = kind === 'full' ? 'ultima-export-' : kind === 'raw' ? 'ultima-raw-' : 'ultima-markdown-';
    return { bytes: U.zip.write(entries, now), filename: base + stamp(now) + '.zip', manifest: manifest };
  }

  /* ---------- import: validate first, touch nothing until it all checks out ---------- */
  function restorablePath(path) {
    return typeof path === 'string' &&
      ((/\.json$/i.test(path) && !/^\/cloud files(?:\/|$)/i.test(path)) || /^\/records\/[\w-]+\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.test(path)) &&
      path.charAt(0) === '/' && path.indexOf('..') < 0 && path.indexOf('\\') < 0 && path.indexOf('\0') < 0;
  }

  /* bytes -> { manifest, files: [{path, content}], queue: [{nid, data}], warnings: [] }
     Throws a plain-language Error for a foreign, corrupt, or newer export. */
  var IMPORT_BYTES = U.fileSizePolicy.importPayloadBytes;
  function parseImport(bytes) {
    var archive = U.zip.inspect(bytes), entries = archive.entries, byName = {};
    entries.forEach(function (e) { byName[e.name] = e; });
    var manEntry = byName[MANIFEST];
    if (!manEntry) throw new Error('This zip has no ' + MANIFEST + ', so it is not an Ultima export. Nothing was imported.');
    var manifest, manifestBytes = archive.data(manEntry);
    try { manifest = JSON.parse(dec.decode(manifestBytes)); }
    catch (e) { throw new Error('The export manifest in this zip is unreadable. Nothing was imported.'); }
    if (!manifest || manifest.app !== 'ultima') throw new Error('This zip is not an Ultima export. Nothing was imported.');
    if (manifest.format !== FORMAT || U.format.version(manifest) > FORMAT) {
      var mf = Math.max(+manifest.format || 0, U.format.version(manifest));
      throw new Error(mf > FORMAT
        ? 'This export was made by a newer Ultima (format ' + mf + '). Update Ultima first. Nothing was imported.'
        : 'This export format is not supported. Nothing was imported.');
    }
    if (manifest.kind === 'markdown') throw new Error('This is the readable Markdown export; it cannot be imported. Import the raw or full export instead.');
    if (manifest.kind !== 'raw' && manifest.kind !== 'full') throw new Error('This zip is not a restorable Ultima export. Nothing was imported.');
    var raw = manifest.kind === 'full' ? manifest.raw : manifest;
    if (!raw || !Array.isArray(raw.files) || !Array.isArray(raw.queue)) {
      throw new Error('The export manifest is incomplete. Nothing was imported.');
    }
    if (raw.files.length > 100000) throw new Error('This export has too many files to import safely. Nothing was imported.');
    var recordings = Array.isArray(manifest.recordings) ? manifest.recordings : [];
    /* Count the same entries as the existing import limit, including repeated
       queue references but excluding the manifest and full export's Markdown.
       Only the manifest was read so far. Entry sizes come from ZIP headers,
       and the original per-entry validation and size check still run below. */
    var projected = 0;
    function countEntry(ref) {
      var entry = ref && typeof ref.entry === 'string' && byName[ref.entry];
      if (entry && typeof entry.size === 'number') projected += entry.size;
      if (projected > IMPORT_BYTES) throw new Error('This export is too large to import safely. Nothing was imported.');
    }
    raw.files.forEach(countEntry);
    raw.queue.forEach(countEntry);
    recordings.forEach(countEntry);
    /* Keep checking all CRCs, including Markdown, without copying its bytes. */
    entries.forEach(function (entry) { archive.data(entry); });
    var prefix = manifest.kind === 'full' ? 'raw/' : '';
    var used = {}, files = [], queue = [], warnings = [], total = 0, unreadable = 0;
    used[MANIFEST] = 1;
    var seenPaths = {};
    raw.files.forEach(function (f) {
      if (!f || !restorablePath(f.path)) throw new Error('The export lists a file Ultima will not restore: ' + (f && f.path) + '. Nothing was imported.');
      var key = f.path.toLowerCase();
      if (seenPaths[key]) throw new Error('The export lists ' + f.path + ' twice. Nothing was imported.');
      seenPaths[key] = 1;
      if (f.entry !== prefix + 'files' + f.path) throw new Error('The export manifest does not line up with the zip (' + f.path + '). Nothing was imported.');
      var e = byName[f.entry];
      if (!e || e.size !== f.size || hex(e.crc) !== f.crc32) throw new Error('The export is corrupt or incomplete (' + f.path + '). Nothing was imported.');
      used[f.entry] = 1;
      total += e.size;
      var content;
      try { content = dec.decode(archive.data(e)); }
      catch (x) { throw new Error('A file in this export is not readable text (' + f.path + '). Nothing was imported.'); }
      if (/\.json$/i.test(f.path) && parseJson(content) === null && content.trim() !== 'null') unreadable++;
      var legacy = /^\/records\/([\w-]+)\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.exec(f.path);
      if (legacy) {
        var ld = dataUrl(content);
        if (!ld) throw new Error('A legacy recording is not readable. Nothing was imported.');
        /* origPath: a typed stored recording exported under the legacy .webm name
           (see exportRecordPaths); recover its real id, and its extension as the
           declared type when the content itself declares nothing usable. */
        var orig = typedRecord(f.origPath);
        var declared = AUDIO_EXT[String(ld.mime).toLowerCase().split(';')[0].trim()] ? ld.mime
          : (orig && EXT_MIME[orig.ext]) || ld.mime;
        queue.push({ nid: orig ? orig.id : legacy[1], data: audioData(ld.bytes, declared) });
      } else files.push({ path: f.path, content: content });
    });
    raw.queue.forEach(function (q) {
      if (!q || !/^[\w-]+$/.test(q.nid || '') || typeof q.entry !== 'string' ||
          q.entry.indexOf(prefix + 'queue/') !== 0 || !/\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.test(q.entry)) {
        throw new Error('The export lists a waiting recording Ultima will not restore. Nothing was imported.');
      }
      /* origPath: a typed stored recording carried in the queue because its
         legacy /records name was taken (see exportRecordPaths); it must agree
         with the manifest nid published readers bind by. */
      var qOrig = q.origPath === undefined ? null : typedRecord(q.origPath);
      if (q.origPath !== undefined && (!qOrig || qOrig.id !== q.nid)) {
        throw new Error('The export lists a waiting recording Ultima will not restore. Nothing was imported.');
      }
      var e = byName[q.entry];
      if (!e || e.size !== q.size || hex(e.crc) !== q.crc32) throw new Error('The export is corrupt or incomplete (a waiting recording). Nothing was imported.');
      used[q.entry] = 1;
      total += e.size;
      /* mime: the real type recorded at export, for bytes that do not declare
         it themselves; older exports have none and fall back to the entry name. */
      var qMime = typeof q.mime === 'string' ? q.mime.toLowerCase().split(';')[0].trim() : '';
      var qDeclared = AUDIO_EXT[qMime] ? qMime
        : (qOrig && EXT_MIME[qOrig.ext]) || EXT_MIME[q.entry.split('.').pop().toLowerCase()];
      queue.push({ nid: q.nid, data: audioData(archive.data(e), qDeclared) });
    });
    /* Old exports have only bytes in the manifest; zip.read already verified
       their embedded CRC. New ones must also agree with the manifest checksum. */
    var recorded = new Set();
    recordings.forEach(function (r) {
      if (!r || !/^[\w-]+$/.test(r.id || '') || recorded.has(r.id) ||
          !new RegExp('^recordings/' + r.id + '\\.(?:webm|m4a|ogg|wav|mp3|aac)$', 'i').test(r.entry || '')) {
        throw new Error('The export lists a recording Ultima will not restore. Nothing was imported.');
      }
      var e = byName[r.entry], legacy = r.size === undefined && r.crc32 === undefined;
      if (!e || !e.size || e.size !== r.bytes || (!legacy && (e.size !== r.size || hex(e.crc) !== r.crc32))) {
        throw new Error('The export is corrupt or incomplete (a recording). Nothing was imported.');
      }
      if (legacy && !recorded.size) warnings.push('Older recording metadata had no separate checksum; the ZIP checksum was verified.');
      recorded.add(r.id);
      used[r.entry] = 1;
      total += e.size;
      var data = audioData(archive.data(e), EXT_MIME[r.entry.split('.').pop().toLowerCase()]);
      if (!queue.some(function (q) { return q.nid === r.id && q.data === data; })) queue.push({ nid: r.id, data: data });
    });
    if (total > IMPORT_BYTES) throw new Error('This export is too large to import safely. Nothing was imported.');
    entries.forEach(function (e) {
      if (used[e.name]) return;
      if (manifest.kind === 'full' && e.name.indexOf('markdown/') === 0) return;   /* the readable half rides along */
      throw new Error('This zip contains a file the manifest does not list (' + e.name + '). Nothing was imported.');
    });
    if (unreadable) warnings.push(unreadable + ' file(s) in the export are not readable JSON; they are restored as-is and will show under Recovered.');
    var newer = U.format.newerIn(files);
    if (newer.length) warnings.push(newer.length + ' file(s) in the export are from a newer Ultima; they are restored exactly as stored and stay read-only here (listed in Settings > Delete > Recovered) until Ultima is updated.');
    if (raw.counts && raw.counts.pendingDeletes) warnings.push(raw.counts.pendingDeletes + ' pending deletion(s) were left out of the export and stay deleted.');
    return { manifest: manifest, files: files, queue: queue, warnings: warnings };
  }

  /* What importing would do to this device, for the choice dialog. */
  function planImport(imported, snapshot) {
    var reviewed = { files: U.data && U.data.replaceScope ? U.data.replaceScope(snapshot) : snapshot.files || [], queue: snapshot.queue || [] };
    var local = Object.create(null), tombstones = new Set(), c = collect(reviewed);
    c.files.forEach(function (f) { local[f.path.toLowerCase()] = f; });
    reviewed.files.forEach(function (f) { if (f.deleted) tombstones.add(f.path.toLowerCase()); });
    var plan = { add: [], same: [], differ: [], localOnly: [], pendingDeletes: [], blocked: [], queueAdd: 0, queueSame: 0, reviewed: reviewed };
    var incoming = {};
    imported.files.forEach(function (f) {
      var key = f.path.toLowerCase();
      incoming[key] = 1;
      if (tombstones.has(key)) plan.pendingDeletes.push(f.path);
      else if (!local[key]) plan.add.push(f.path);
      else if (local[key].content === f.content) plan.same.push(f.path);
      else {
        plan.differ.push(f.path);
        /* Replace would downgrade this newer local file with an older copy. */
        if (U.format.version(local[key].content) > U.format.FMT &&
            U.format.version(f.content) < U.format.version(local[key].content)) plan.blocked.push(f.path);
      }
    });
    c.files.forEach(function (f) {
      if (!incoming[f.path.toLowerCase()]) {
        plan.localOnly.push(f.path);
        /* Replace would delete this newer local file. */
        if (U.format.isNewer(f.content)) plan.blocked.push(f.path);
      }
    });
    imported.queue.forEach(function (q) {
      if (c.queue.some(function (x) { return x.nid === q.nid && x.data === q.data; })) plan.queueSame++;
      else plan.queueAdd++;
    });
    return plan;
  }

  /* Merge stays additive. Replace is bound to the exact files and revisions reviewed. */
  async function applyImport(imported, mode, api, plan) {
    if (mode === 'replace') {
      if (!plan || !plan.reviewed) throw new Error('Review the import before Replace.');
      if (!U.zip && U.loadBackup) await U.loadBackup(true);
      var recovery = build('raw', plan.reviewed, new Date());
      var raw = recovery.manifest.raw;
      var bytes = raw.files.concat(raw.queue).reduce(function (n, f) { return n + f.size; }, 0);
      if (raw.counts.queueUnreadable || raw.files.length > 100000 || bytes > U.fileSizePolicy.recoveryRawPayloadBytes ||
          raw.files.some(function (f) { return !restorablePath(f.path); }) ||
          raw.queue.some(function (q) { return !/^[\w-]+$/.test(q.nid); })) {
        throw new Error('A restorable recovery point could not be prepared.');
      }
      return api.replaceImport(imported, plan.reviewed, { filename: recovery.filename, bytes: recovery.bytes, created: recovery.manifest.created });
    }
    // A delete shown on the preview stays skipped even if a provider confirms it before Merge.
    var reviewed = new Set((plan && plan.pendingDeletes || []).map(function (path) { return path.toLowerCase(); }));
    return api.mergeImport(imported, reviewed, plan && plan.reviewed && plan.reviewed.session);
  }

  /* ---------- device glue: download, dialogs, Settings, signed-out view ---------- */
  function download(bytes, filename) {
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  async function downloadImportedAudio() {
    var items = await U.data.importedAudio();
    if (!items.length) throw new Error('No imported recording copies on this device.');
    if (!U.zip && U.loadBackup) await U.loadBackup(true);
    var zip = build('raw', { files: [], queue: items });
    download(zip.bytes, 'ultima-imported-recordings-' + stamp(new Date()) + '.zip');
  }

  async function exportNow(kind, note, opts) {
    var same = U.data.replaceSession ? U.data.replaceSession() : function () { return true; };
    try {
      if (U.session.signedIn() && U.outline && U.outline.flushAndCheck && !await U.outline.flushAndCheck()) {
        if (note) note.textContent = 'An edit is still not saved. Retry it, then export.';
        return false;
      }
      if (!U.zip && U.loadBackup) await U.loadBackup(true);
      if (!same()) throw new Error('The signed-in account changed. Try again.');
      var snapshot = await U.data.snapshot();
      var extra = null, fetched = 0, missed = 0;
      if (opts && opts.recordings && U.audio && U.audio.fetchData) {
        var ids = [];
        (snapshot.files || []).forEach(function (r) {
          if (!/^\/nodes\//i.test(r.path) || r.deleted) return;
          try { var n = JSON.parse(r.content); if (n && n.a && +n.a.dur > 0 && n.id) ids.push(String(n.id)); } catch (e) { /* unreadable node: no recording to fetch */ }
        });
        var recs = [];
        for (var i = 0; i < ids.length; i++) {
          var data = await U.audio.fetchData(ids[i]);
          var du = data && dataUrl(data);
          if (du) { recs.push({ id: ids[i], bytes: du.bytes, mime: du.mime }); fetched++; } else missed++;
        }
        extra = { recordings: recs };
      }
      if (!same()) throw new Error('The signed-in account changed. Try again.');
      var built = build(kind, snapshot, new Date(), extra);
      download(built.bytes, built.filename);
      if (note) {
        var c = built.manifest.raw ? built.manifest.raw.counts : null;
        note.textContent = 'Exported ' + built.filename + (c ? ' — ' + c.files + ' files' +
          (c.queue ? ', ' + c.queue + ' waiting recording(s)' : '') +
          (c.pendingDeletes ? '. ' + c.pendingDeletes + ' pending deletion(s) left out.' : '.') : '.') +
          (fetched ? ' ' + fetched + ' cloud recording(s) included.' : '') +
          (missed ? ' ' + missed + ' recording(s) could not be fetched.' : '');
      }
      return true;
    } catch (e) {
      if (note) note.textContent = 'Export failed: ' + (e && e.message || e);
      return false;
    }
  }

  function countText(plan, imported) {
    return imported.files.length + ' files in the export: ' + plan.add.length + ' new here, ' +
      plan.same.length + ' already identical, ' + plan.differ.length + ' different from this device, ' +
      plan.localOnly.length + ' only on this device, ' + plan.pendingDeletes.length + ' pending deletion(s)' +
      (imported.queue.length ? ', ' + imported.queue.length + ' backup recording(s) to keep separately' : '') + '.';
  }

  /* again(): reopen the Backup settings tab after a dialog replaced the modal. */
  async function importFlow(file, again) {
    var imported, same = U.data.replaceSession();
    try {
      if (!U.zip && U.loadBackup) await U.loadBackup(true);
      var bytes = new Uint8Array(await file.arrayBuffer());
      if (!same()) throw new Error('The signed-in account changed. Choose the file again.');
      imported = parseImport(bytes);
    }
    catch (e) { return importStopped(e, again); }
    return reviewImport(imported, again);
  }

  async function importStopped(e, again) {
    await U.modal.ask('Import stopped', String(e && e.message || e), [{ label: 'OK', value: true, primary: true }], true);
    if (again) again();
  }

  async function reviewImport(imported, again) {
    var plan;
    try {
      if (U.outline && !await U.outline.flushAndCheck()) throw new Error('An edit is still not saved. Retry it, then import.');
      var session = U.data.replaceSession();
      plan = planImport(imported, await U.data.snapshot());
      plan.reviewed.session = session;
    }
    catch (e) { return importStopped(e, again); }
    var warn = imported.warnings.length ? '\n' + imported.warnings.join('\n') : '';
    if (U.sync && U.sync.status.guards.length) {
      warn += '\nA store is paused and will not receive the import until you review it in Settings.';
    }
    var choice = await U.modal.ask('Import export',
      countText(plan, imported) + warn + '\n\nMerge adds new files, keeps different local files and skips pending deletions. ' +
      'Replace overwrites different files, deletes the ones only on this device and can restore pending deletions. Imported files then sync like edits.',
      [{ label: 'Merge (safe)', value: 'merge', primary: true },
       { label: 'Replace…', value: 'replace' },
       { label: 'Cancel', value: 'cancel' }], 'cancel');
    if (choice === 'cancel') { if (again) again(); return; }
    if (choice === 'replace' && plan.blocked.length) {
      await U.modal.ask('Replace stopped',
        plan.blocked.length + ' file(s) on this device are from a newer Ultima and Replace would overwrite or delete them: ' +
        plan.blocked.join(', ') + '. Nothing was imported. Merge keeps them, or update Ultima first.',
        [{ label: 'OK', value: true, primary: true }], true);
      if (again) again();
      return;
    }
    if (choice === 'replace') {
      var sure = await U.modal.ask('Replace this device\'s copy?',
        plan.differ.length + ' file(s) will be overwritten and ' + plan.localOnly.length +
        ' file(s) only on this device will be deleted. Those deletions sync to your connected stores. ' +
        (plan.pendingDeletes.length ? plan.pendingDeletes.length + ' file(s) with pending deletions will be restored. ' : '') +
        'Current recordings stay as they are. Imported recordings are kept separately in Backup settings and are not uploaded. ' +
        'The latest pre-Replace export will be available in Backup settings until the next Replace or sign-out. ' +
        'It does not include pending deletion records, uploaded audio, or cloud attachment files. Export a separate copy of any files you need.',
        [{ label: 'Cancel', value: 'cancel', primary: true },
         { label: 'Replace', value: 'replace' }], 'cancel');
      if (sure !== 'replace') { if (again) again(); return; }
    }
    var report;
    try {
      if (choice === 'replace' && U.outline && !await U.outline.flushAndCheck()) throw new Error('An edit is still not saved. Retry it, then import.');
      report = await applyImport(imported, choice, U.data, plan);
    } catch (e) {
      if (choice === 'replace' && e && e.kind === 'replace-stale') {
        var review = await U.modal.ask('Preview out of date', e.message + ' Review an updated preview before deciding again.',
          [{ label: 'Review updated preview', value: true, primary: true }, { label: 'Cancel', value: false }], false);
        if (review) return reviewImport(imported, again);
      } else if (choice === 'replace') {
        await U.modal.ask('Replace stopped', String(e && e.message || e) + ' No files were replaced.',
          [{ label: 'OK', value: true, primary: true }], true);
      } else {
        await U.modal.ask('Merge stopped',
          'No files or recording copies were imported. (' + (e && e.message || e) + ')',
          [{ label: 'OK', value: true, primary: true }], true);
      }
      if (again) again();
      return;
    }
    U.refresh();
    await U.modal.ask('Import done',
      report.added + ' added, ' + report.same + ' already identical, ' +
      (choice === 'merge' ? report.kept + ' kept as they were on this device, ' + report.pendingDelete + ' pending deletion(s) skipped' :
        report.replaced + ' overwritten, ' + report.removed + ' deleted. A local recovery export is available in Backup settings') +
      (imported.queue.length ? '. ' + report.queueAdded + ' backup recording copy/copies kept separately in Backup settings, ' + report.queueSame + ' already present' : '') +
      '. Imported files sync like edits.',
      [{ label: 'OK', value: true, primary: true }], true);
    if (again) again();
  }

  function exportRow(box, label, noteText, kind, note, recBox) {
    var row = el('div', null, 'row');
    var left = el('div');
    left.appendChild(el('span', label));
    left.appendChild(el('div', noteText, 'note'));
    row.appendChild(left);
    var b = el('button', 'Export');
    b.type = 'button';
    b.onclick = async function () { b.disabled = true; await exportNow(kind, note, { recordings: !!(recBox && recBox.checked) }); b.disabled = false; };
    row.appendChild(b);
    box.appendChild(row);
    return b;
  }


  /* ---------- automatic snapshots to the connected app folder ----------
     One JSON file per snapshot under /backups/, holding every live file's text
     (the same set a raw export carries; tokens/revs never included). It syncs
     like any file, so it lands in OneDrive/Dropbox beside the data. Snapshots
     are excluded from exports and from later snapshots. Retention limits
     both count and UTF-8 bytes after the replacement reaches all stores. */
  var SNAP_DIR = '/backups/', SNAP_KEEP = 5, AUTO_KEY = 'ultima.autobackup', AUTO_LAST = 'ultima.autobackup.last';
  function autoMode() {
    try { var m = localStorage.getItem(AUTO_KEY); return m === 'off' || m === 'daily' ? m : 'weekly'; }
    catch (e) { return 'weekly'; }
  }
  function snapshotName(now) { return SNAP_DIR + 'ultima-' + stamp(now) + '.json'; }
  function snapshotPath(path) { return /^\/backups\/ultima-\d{8}-\d{4}\.json$/i.test(path); }

  function unpackSavedSnapshot(content) {
    var raw = parseJson(content);
    if (!raw || raw.app !== 'ultima' || raw.kind !== 'snapshot' || !Number.isInteger(raw.v) || raw.v < 1 || raw.v > FORMAT ||
        !raw.files || typeof raw.files !== 'object' || Array.isArray(raw.files) || !Array.isArray(raw.queue)) {
      throw new Error('This snapshot is missing or uses an unsupported format.');
    }
    var files = Object.keys(raw.files).map(function (path) {
      if (!restorablePath(path) || /^\/backups\//i.test(path) || typeof raw.files[path] !== 'string') throw new Error('This snapshot contains an unrecognized file.');
      /* renamed: typed stored recordings held under the legacy .webm name so the
         published reader can restore the snapshot too (see exportRecordPaths);
         hand the original path back to the export builder, which re-derives it. */
      var orig = raw.renamed && typeof raw.renamed === 'object' ? raw.renamed[path] : null;
      return { path: typedRecord(orig) ? orig : path, content: raw.files[path] };
    });
    if (raw.queue.some(function (q) { return !q || !/^[\w-]+$/.test(q.nid || '') || !dataUrl(q.data); })) {
      throw new Error('This snapshot has an unreadable recording.');
    }
    var imported = parseImport(build('raw', { files: files, queue: raw.queue }).bytes);
    imported.warnings.push('This snapshot includes local notes, fields, relationships, embedded media and cloud attachment references. Cloud attachment files and uploaded audio are not included. Any saved recordings are kept as separate device copies in Backup, not uploaded.');
    return imported;
  }

  async function restoreSavedSnapshot(path, again) {
    var imported, same = U.data.replaceSession();
    try {
      if (!snapshotPath(path)) throw new Error('Choose a saved snapshot first.');
      if (!U.zip && U.loadBackup) await U.loadBackup(true);
      var content = await U.data.read(path);
      if (!same()) throw new Error('The signed-in account changed. Choose the snapshot again.');
      imported = unpackSavedSnapshot(content);
    } catch (e) { return importStopped(e, again); }
    return reviewImport(imported, again);
  }
  // Count UTF-8 without cloning the JSON.
  function snapshotBytes(text) {
    var bytes = text.length;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) continue;
      if (c < 0x800) bytes++;
      else {
        bytes += 2;
        if (c >= 0xD800 && c <= 0xDBFF && text.charCodeAt(i + 1) >= 0xDC00 && text.charCodeAt(i + 1) <= 0xDFFF) i++;
      }
    }
    return bytes;
  }
  function snapshotDate(text, order) {
    var h = typeof text === 'string' && /^\{"app":"ultima","kind":"snapshot","v":(\d+),"created":"([^"]+)"/.exec(text.slice(0, 160));
    return h && (order || +h[1] >= 1 && +h[1] <= FORMAT) ? Date.parse(h[2]) : NaN;
  }
  function autoRows(rows) {
    return rows.filter(function (r) { return !r.deleted && snapshotPath(r.path); }).sort(function (a, b) {
      return snapshotDate(a.content, true) - snapshotDate(b.content, true) || a.path.localeCompare(b.path);
    });
  }
  function pruneSnapshots(sorted, keep, cap, replacement) {
    var sizes = sorted.map(function (r) { return snapshotBytes(r.content || ''); });
    var total = sizes.reduce(function (sum, n) { return sum + n; }, 0), i = 0;
    while (sorted.length - i > keep || total > cap) {
      var r = sorted[i];
      if (!r || r.path === replacement || r.uploading || r.conflict || U.format.isNewer(r.content) ||
          !Number.isFinite(snapshotDate(r.content, true))) return null;
      total -= sizes[i++];
    }
    return sorted.slice(0, i);
  }
  async function snapshotNow(now, automatic) {
    now = now || new Date();
    var path = snapshotName(now);
    function buildSnapshot(snapshot, confirmed) {
      var c = collect(snapshot), files = Object.create(null), renamed = Object.create(null);
      if (automatic && (autoMode() === 'off' || !c.files.length || c.dirty || c.conflicts || c.pendingDeletes || c.queue.length)) return null;
      var plan = exportRecordPaths(c.files), queuedPaths = {};
      plan.queued.forEach(function (q) { queuedPaths[q.path] = q; });
      c.files.forEach(function (f) {
        if (queuedPaths[f.path]) return;   /* travels in the snapshot queue, id explicit */
        files[plan.renamed[f.path] || f.path] = f.content;
        if (plan.renamed[f.path]) renamed[plan.renamed[f.path]] = f.path;
      });
      /* A typed recording whose legacy name is taken goes in the snapshot queue
         ({nid, data}, the shape published readers already restore by nid), never
         under a -2 file key they would bind to a different note. Content that is
         not a data URL keeps its exact bytes inside one typed by its extension. */
      var queue = c.queue.slice();
      plan.queued.forEach(function (q) {
        var content = '';
        c.files.forEach(function (f) { if (f.path === q.path) content = f.content; });
        queue.push({ nid: q.id, data: dataUrl(content) ? content
          : 'data:' + (EXT_MIME[q.ext] || 'audio/webm') + ';base64,' + b64encode(enc.encode(content)) });
      });
      var snap = { app: 'ultima', kind: 'snapshot', v: FORMAT, created: now.toISOString(), files: files, queue: queue };
      if (Object.keys(renamed).length) snap.renamed = renamed;
      var text = JSON.stringify(snap);
      if (automatic) {
        var rows = autoRows(snapshot.files), last = rows.at(-1), kind;
        if (snapshotBytes(text) > U.fileSizePolicy.autoSnapshotTotalBytes) kind = 'snapshot-too-large';
        else if (last && (!confirmed(last) || !(snapshotDate(last.content) <= now.getTime()))) kind = 'newest';
        else if (!pruneSnapshots(rows.concat({ path: path, content: text }), SNAP_KEEP, U.fileSizePolicy.autoSnapshotTotalBytes, path)) kind = 'protected';
        if (kind) throw Object.assign(new Error(kind), { kind: kind });
      }
      return text;
    }
    if (automatic) path = await U.sync.captureBackup(path, buildSnapshot);
    else if (!await U.data.read(path)) await U.data.save(path, buildSnapshot(await U.data.snapshot()));
    else return null;
    if (path) try { localStorage.setItem(AUTO_LAST, String(now.getTime())); } catch (e) { /* storage blocked */ }
    return path;
  }
  async function confirmSnapshotRotation() {
    var panel = snapshotPanel, paths;
    try {
      var rotated = await U.sync.rotateBackups(function () { return autoMode() !== 'off'; }, function (rows, newest) {
        var drop = pruneSnapshots(autoRows(rows), SNAP_KEEP, U.fileSizePolicy.autoSnapshotTotalBytes, newest);
        if (drop && panel && panel.last.isConnected) {
          var removed = new Set(drop.map(function (r) { return r.path; }));
          paths = rows.filter(function (r) { return !r.deleted && snapshotPath(r.path) && !removed.has(r.path); })
            .map(function (r) { return r.path; });
        }
        return drop;
      }, snapshotDate);
      if (rotated && paths && snapshotPanel === panel && panel.last.isConnected) showSnapshotPaths(panel, paths);
      return rotated;
    } catch (e) {
      await U.sync.noteSnapshotFailure('cleanup', e);
      return false;
    } finally { refreshSnapshotStatus(); }
  }
  var autoBusy = false;
  async function maybeAutoSnapshot() {
    if (autoBusy || !U.session.signedIn()) return false;
    var mode = autoMode();
    if (mode === 'off') return false;
    var last = 0;
    try { last = +localStorage.getItem(AUTO_LAST) || 0; } catch (e) { /* storage blocked */ }
    var due = mode === 'daily' ? 86400000 : 7 * 86400000;
    if (Date.now() - last < due) return false;
    autoBusy = true;
    try { return !!(await snapshotNow(new Date(), true)); }
    catch (e) { await U.sync.noteSnapshotFailure('create', e); return false; }
    finally { autoBusy = false; refreshSnapshotStatus(); }
  }

  var snapshotPanel, snapshotStatusVersion = 0;
  function snapshotMessage(issue, pending, cleaning) {
    if (issue) {
      var stage = issue.stage === 'cleanup' ? 'Old snapshot cleanup failed' : issue.stage === 'upload' ? 'Snapshot upload failed' : 'Automatic snapshot failed';
      if (issue.kind === 'snapshot-too-large') return stage + ': this snapshot exceeds the size limit. No older snapshots were removed. Use Export everything for a manual backup.';
      if (issue.kind === 'locks') return stage + ': this browser cannot coordinate snapshots. Use Export everything.';
      if (issue.kind === 'quota') return stage + ': storage is full. Free space or use Export everything.';
      if (issue.kind === 'network') return stage + ' on ' + issue.store + ': connection interrupted. Ultima will retry when sync resumes.';
      if (issue.kind === 'auth' || issue.kind === 'scope') return stage + ' on ' + issue.store + ': check your sign-in and retry sync.';
      if (issue.kind === 'limit') return stage + ' on ' + issue.store + ': request limit reached. Ultima will retry.';
      if (issue.kind === 'conflict') return stage + ': a copy changed. Review the conflict in Settings > Sync.';
      if (issue.kind === 'missing') return stage + ': the replacement could not be verified. Ultima stopped cleanup. Use Export everything for a manual backup.';
      if (issue.kind === 'protected' || issue.kind === 'newest') return 'Automatic snapshots paused: ' + (issue.kind === 'newest' ? 'the newest copy is not verified.' : 'a protected copy blocks cleanup.') + ' Use Export everything.';
      if (issue.store) return stage + ' on ' + issue.store + ': request failed. Check Settings > Sync.';
      return stage + (issue.stage === 'cleanup' ? ': could not update snapshots. Retry sync.' : ': could not save on this device. Check device storage or use Export everything.');
    }
    return pending ? (cleaning ? 'Waiting for old snapshot cleanup to finish syncing.' : 'Waiting for connected stores to confirm the new snapshot.') : '';
  }
  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  async function refreshSnapshotStatus(status) {
    if (!snapshotPanel || !snapshotPanel.last.isConnected || (status && status.phase === 'syncing')) return;
    var panel = snapshotPanel, version = ++snapshotStatusVersion;
    var lastOk = status && status.phase === 'idle' && status.lastOk;
    if (lastOk && lastOk !== panel.lastOk && (!panel.lastOk || U.sync.changed)) loadSnapshotPaths(panel);
    if (status) panel.lastOk = lastOk;
    function current() { return version === snapshotStatusVersion && panel.last.isConnected; }
    try {
      var result = await U.sync.snapshotStatus(panel.known);
      if (!current()) return;
      if (result.lost !== panel.lost) {
        panel.lost = result.lost; loadSnapshotPaths(panel);
      }
      var last = result.last, date = last && new Date(last.created);
      setText(panel.last, last ? 'Last successful snapshot: ' + last.path.slice(SNAP_DIR.length) + ' · ' + date.toLocaleString()
        : 'No cloud-confirmed snapshot recorded yet.');
      setText(panel.message, snapshotMessage(result.error, result.pending, result.cleaning));
    } catch (e) {
      if (!current()) return;
      setText(panel.last, 'Could not check the last successful snapshot.');
      setText(panel.message, '');
    }
  }

  function showSnapshotPaths(panel, paths) {
    var list = panel.list, selected = list.value;
    var sorted = paths.slice().sort(function (a, b) { return b.localeCompare(a); });
    list.replaceChildren();
    sorted.forEach(function (path) {
      var opt = el('option', path.slice(SNAP_DIR.length).replace(/\.json$/i, ''));
      opt.value = path; list.appendChild(opt);
    });
    if (paths.indexOf(selected) >= 0) list.value = selected;
    panel.restore.disabled = !paths.length;
    if (panel.restore.disabled) list.appendChild(el('option', 'No saved snapshots'));
  }

  async function loadSnapshotPaths(panel) {
    var version = panel.load = (panel.load || 0) + 1;
    try {
      var rows = (await U.data.list(SNAP_DIR)).filter(function (r) { return snapshotPath(r.path); });
      if (panel.load !== version || panel !== snapshotPanel) return;
      showSnapshotPaths(panel, rows.map(function (r) { return r.path; }));
      var known = await U.sync.knownSnapshot(rows, snapshotDate);
      if (known !== false && panel.load === version) { panel.known = known; refreshSnapshotStatus(); }
    } catch (e) { setText(panel.message, 'Could not read saved snapshots.'); }
  }

  function settingsBuild(box, again) {
    var note = el('div', '', 'note');
    var recRow = el('div', null, 'row');
    recRow.appendChild(el('span', 'Include cloud voice recordings'));
    var recBox = el('input'); recBox.type = 'checkbox';
    recBox.setAttribute('aria-label', 'Include cloud voice recordings in exports');
    recRow.appendChild(recBox);
    box.appendChild(recRow);
    box.appendChild(el('div', 'Adds uploaded audio to the ZIP.', 'note'));
    exportRow(box, 'Export everything', 'Raw files and readable Markdown.', 'full', note, recBox);
    exportRow(box, 'Raw only', 'Library files for restoring Ultima.', 'raw', note, recBox);
    var recovery = el('button', 'Download pre-Replace export');
    recovery.type = 'button'; recovery.disabled = true;
    var recoveryRow = el('div', null, 'row');
    recoveryRow.hidden = true;
    recoveryRow.appendChild(el('div', 'Latest pre-Replace copy'));
    recoveryRow.appendChild(recovery);
    box.appendChild(recoveryRow);
    U.data.replaceRecovery().then(function (saved) {
      if (!saved) return;
      recoveryRow.hidden = false; recovery.disabled = false;
      recovery.onclick = async function () {
        try {
          var latest = await U.data.replaceRecovery();
          if (latest) download(latest.bytes, latest.filename);
          else note.textContent = 'This device no longer has a pre-Replace export.';
        } catch (e) { note.textContent = 'Recovery export unavailable: ' + (e && e.message || e); }
      };
    }).catch(function () { note.textContent = 'Could not check for a pre-Replace export.'; });
    var soundRow = el('div', null, 'row'); soundRow.hidden = true;
    var soundLabel = el('div', 'Imported recordings on this device');
    var sound = el('button', 'Download imported recordings'); sound.type = 'button';
    soundRow.appendChild(soundLabel); soundRow.appendChild(sound); box.appendChild(soundRow);
    U.data.importedAudio().then(function (items) {
      if (!items.length) return;
      soundLabel.textContent = items.length + (items.length === 1 ? ' imported recording copy' : ' imported recording copies') + ', kept separately until sign-out. Not uploaded.';
      soundRow.hidden = false;
    }).catch(function () { note.textContent = 'Could not check for imported recording copies.'; });
    sound.onclick = async function () {
      try { await downloadImportedAudio(); }
      catch (e) { note.textContent = 'Recording download failed: ' + (e && e.message || e); }
    };
    exportRow(box, 'Markdown only', 'Readable notes and their media.', 'markdown', note, recBox);
    var autoRow = el('div', null, 'row');
    autoRow.appendChild(el('span', 'Automatic snapshot'));
    var autoSel = el('select');
    autoSel.setAttribute('aria-label', 'Automatic snapshot schedule');
    [['weekly', 'Weekly'], ['daily', 'Daily'], ['off', 'Off']].forEach(function (x) {
      var o = el('option', x[1]); o.value = x[0]; autoSel.appendChild(o);
    });
    autoSel.value = autoMode();
    autoSel.onchange = function () {
      try { localStorage.setItem(AUTO_KEY, autoSel.value); } catch (e) { /* storage blocked */ }
      if (autoSel.value !== 'off') maybeAutoSnapshot();
    };
    autoRow.appendChild(autoSel);
    box.appendChild(autoRow);
    box.appendChild(el('div', 'Saves local notes and media after all stores sync.', 'note'));
    var lastSnapshot = el('div', 'Checking the last successful snapshot…', 'note');
    var snapshotIssue = el('div', '', 'note'); snapshotIssue.setAttribute('role', 'status');
    if (!snapshotPanel) U.sync.onChange(refreshSnapshotStatus);
    var panel = snapshotPanel = { last: lastSnapshot, message: snapshotIssue, lastOk: U.sync.status.lastOk };
    box.append(lastSnapshot, snapshotIssue);
    refreshSnapshotStatus();
    var savedRow = el('div', null, 'row saved-snapshot-row'), savedLabel = el('label', 'Saved snapshots');
    var savedList = el('select'); savedList.id = 'saved-snapshot-list'; savedLabel.htmlFor = savedList.id;
    var restoreButton = el('button', 'Restore snapshot'); restoreButton.type = 'button'; restoreButton.disabled = true;
    panel.list = savedList; panel.restore = restoreButton;
    savedRow.append(savedLabel, savedList, restoreButton); box.appendChild(savedRow);
    loadSnapshotPaths(panel);
    restoreButton.onclick = function () { U.modal.close(); restoreSavedSnapshot(savedList.value, again); };
    var row = el('div', null, 'row');
    var left = el('div');
    left.appendChild(el('span', 'Import'));
    left.appendChild(el('div', 'Choose a raw or full ZIP. Merge is safest.', 'note'));
    row.appendChild(left);
    var input = el('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.hidden = true;
    input.setAttribute('aria-label', 'Choose an Ultima export zip');
    var b = el('button', 'Choose file…');
    b.type = 'button';
    b.onclick = function () { input.click(); };
    input.onchange = function () {
      var f = input.files && input.files[0];
      input.value = '';
      if (f) { U.modal.close(); importFlow(f, again); }
    };
    row.appendChild(b);
    box.appendChild(row);
    box.appendChild(input);
    box.appendChild(note);
    box.appendChild(el('div',
      'Exports include unsynced edits and waiting recordings; cloud attachments stay in your cloud.', 'note'));
  }

  async function hasLocal() {
    try {
      var s = await U.data.snapshot();
      return s.files.some(function (r) { return !r.deleted; }) || (s.queue || []).length > 0;
    } catch (e) { return false; }
  }

  /* Signed out: the local copy, read-only. No inputs, no edit affordances; the only
     actions are export and sign-in. Clearly labeled so it never looks like the live app. */
  async function renderReadOnly(box) {
    var snapshot = await U.data.snapshot();
    var p = parseSnapshot(snapshot);
    var wrap = el('div', null, 'ro');
    var banner = el('div', null, 'ro-banner');
    banner.appendChild(el('h2', 'Signed out — read-only local copy'));
    banner.appendChild(el('p',
      'This is what is stored on this device. You can read and export it; editing and sync ' +
      'need a sign-in. Nothing here changes your data.'));
    var actions = el('div', null, 'ro-actions');
    var note = el('div', '', 'note');
    [['Export everything', 'full'], ['Raw only', 'raw'], ['Markdown only', 'markdown']].forEach(function (x) {
      var b = el('button', x[0], 'ubtn' + (x[1] === 'full' ? ' pri' : ''));
      b.type = 'button';
      b.onclick = async function () { b.disabled = true; await exportNow(x[1], note); b.disabled = false; };
      actions.appendChild(b);
    });
    (U.remotes || []).forEach(function (rm) {
      var b = el('button', 'Continue with ' + rm.name, 'ubtn');
      b.type = 'button';
      b.onclick = function () { U.session.login(rm.id); };
      actions.appendChild(b);
    });
    banner.appendChild(actions);
    banner.appendChild(note);
    wrap.appendChild(banner);

    function meta(n) {
      var parts = [];
      tagSummary(p, n, true).forEach(function (t) {
        parts.push('#' + t.tag + (t.parts.length ? ' (' + t.parts.join('; ') + ')' : ''));
      });
      if (n.a && +n.a.dur > 0) parts.push('recording ' + durText(n.a.dur) + ' (audio in your cloud)');
      if (n.t === 'cloud' || n.cloud) parts.push('cloud file');
      if (n.t === 'img' || n.img) parts.push(p.media[n.img] ? String(p.media[n.img].name || 'image/file') : 'image/file');
      return parts.join(' · ');
    }
    function item(n, seen) {
      var li = el('li');
      var kids = (p.kids[n.id] || []).filter(function (k) { return !k.deleted; });
      var label = (n.cb === 2 ? '☑ ' : n.cb === 1 ? '☐ ' : '') + titleOf(p, n);
      var m = meta(n);
      if (kids.length && !seen[n.id]) {
        var det = el('details');
        det.open = true;
        var sum = el('summary'); sum.appendChild(el('bdi', label, 'ro-title'));
        if (m) sum.appendChild(el('span', ' — ' + m, 'ro-meta'));
        det.appendChild(sum);
        var ul = el('ul', null, 'ro-tree');
        seen[n.id] = 1;
        kids.forEach(function (k) { ul.appendChild(item(k, seen)); });
        delete seen[n.id];
        det.appendChild(ul);
        li.appendChild(det);
      } else {
        var div = el('div'); div.appendChild(el('bdi', label, 'ro-title'));
        if (m) div.appendChild(el('span', ' — ' + m, 'ro-meta'));
        li.appendChild(div);
      }
      return li;
    }
    var roots = Object.keys(p.nodes).map(function (id) { return p.nodes[id]; })
      .filter(function (n) { return n.parent == null && !n.deleted && !p.orphanIds[n.id]; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1); });
    if (!roots.length && !p.orphans.length) wrap.appendChild(el('p', 'No pages are stored on this device.', 'note'));
    var byTab = {}, order = [];
    roots.forEach(function (n) {
      var key = n.tab || '';
      if (!byTab[key]) { byTab[key] = []; order.push(key); }
      byTab[key].push(n);
    });
    var tabName = {};
    p.tabs.forEach(function (t) { tabName[t.id] = t.name; });
    order.forEach(function (key) {
      var head = el('h3', key === 'tasks' ? 'Tasks' : key ? (tabName[key] || 'Tab ' + key) : (tabName.nd || 'Not defined'), 'ro-h');
      head.dir = 'auto'; wrap.appendChild(head);
      var ul = el('ul', null, 'ro-tree');
      byTab[key].forEach(function (n) { ul.appendChild(item(n, {})); });
      wrap.appendChild(ul);
    });
    var orphans = p.orphans.filter(function (n) { return !n.deleted; });
    if (orphans.length || p.unreadable.length) {
      wrap.appendChild(el('h3', 'Recovered / unplaced', 'ro-h'));
      var oul = el('ul', null, 'ro-tree');
      orphans.forEach(function (n) { oul.appendChild(item(n, {})); });
      p.unreadable.forEach(function (path) { oul.appendChild(el('li', '(unreadable file ' + path + ')')); });
      wrap.appendChild(oul);
    }
    var deleted = Object.keys(p.nodes).map(function (id) { return p.nodes[id]; }).filter(function (n) { return n.deleted; });
    if (deleted.length) {
      var det = el('details', null, 'ro-deleted');
      det.appendChild(el('summary', 'Deleted pages (' + deleted.length + ')'));
      var dul = el('ul', null, 'ro-tree');
      deleted.forEach(function (n) { var li = el('li'); li.appendChild(el('bdi', titleOf(p, n), 'ro-title')); dul.appendChild(li); });
      det.appendChild(dul);
      wrap.appendChild(det);
    }
    box.appendChild(wrap);
  }

  U.backup = {
    FORMAT: FORMAT, collect: collect, parseSnapshot: parseSnapshot, build: build,
    parseImport: parseImport, planImport: planImport, applyImport: applyImport,
    exportNow: exportNow, downloadImportedAudio: downloadImportedAudio, settingsBuild: settingsBuild, maybeAutoSnapshot: maybeAutoSnapshot, snapshotNow: snapshotNow, confirmSnapshotRotation: confirmSnapshotRotation, pruneSnapshots: pruneSnapshots, snapshotBytes: snapshotBytes, hasLocal: hasLocal, renderReadOnly: renderReadOnly
  };
})();
