/* Ultima file format versioning (see FORMAT.md for the written specification).
   Every JSON file the app writes carries "v": the format version of that file.
   This module is the one place that knows the version this build writes (FMT) and
   the never-downgrade rule: a file whose v is newer than FMT is read-only here.
   It may be read, synced and exported exactly as stored, and a newer copy may be
   restored over an older one, but no edit, delete or older restore may rewrite it
   at FMT and lose keys this build does not understand. The rule is enforced in
   the data API (sync.js changeFile), the one door every view writes through,
   so no writer can forget it. Pure functions, no DOM, no store. */
(function () {
  'use strict';
  var U = window.Ultima;

  var FMT = 1;                 // the format version this build writes

  /* The v of a stored file's text (or an already-parsed object).
     0 = no usable v: written before versions existed, or unreadable. Both load
     with v1 rules and are stamped v:FMT on their next ordinary edit. */
  function version(text) {
    var n = text;
    if (typeof text === 'string') {
      try { n = JSON.parse(text); } catch (e) { return 0; }
    }
    if (!n || typeof n !== 'object' || Array.isArray(n)) return 0;
    var v = +n.v;
    return isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  function isNewer(text) { return version(text) > FMT; }

  /* The one refusal wording, so every surface says the same thing. */
  function refusal(path, v) {
    var e = new Error('"' + String(path || 'This file').replace(/^\//, '') + '" was written by a newer Ultima ' +
      '(format v' + v + '; this app writes v' + FMT + '), so it is read-only here. ' +
      'Update Ultima to edit it. Nothing was changed.');
    e.kind = 'format';
    return e;
  }

  /* May `next` replace `current` at path? Only a downgrade is refused:
     rewriting or deleting a newer file with anything older (or nothing).
     Writing a newer file verbatim over an older or absent one is allowed:
     that is import/restore bringing a quarantined file in untouched, and
     from then on this same rule keeps it read-only. */
  function assertWritable(path, current, next) {
    if (current == null) return;
    var cur = version(current);
    if (cur <= FMT) return;
    if (next != null && version(next) >= cur) return;
    throw refusal(path, cur);
  }

  /* Stamp an object the app is about to write. Unknown keys already on the
     object are left alone; only v is set. Returns the object. */
  function stamp(obj) { obj.v = FMT; return obj; }

  /* Serialize one file the app writes, v first. Every writer goes through
     here (or an encoder that does), so no file leaves without its version. */
  function encode(obj) { return JSON.stringify(Object.assign({ v: FMT }, obj, { v: FMT })); }

  /* The newer-than-this-build files in a list of { path, content } records
     (a data API snapshot), for the Recovered list: [{ path, v }], path order. */
  function newerIn(files) {
    var out = [];
    (files || []).forEach(function (r) {
      if (!r || r.deleted || !/\.json$/i.test(r.path || '')) return;
      var v = version(r.content);
      if (v > FMT) out.push({ path: r.path, v: v });
    });
    return out.sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
  }

  function importKey(path, quiet) {
    var reason = typeof path !== 'string' || path[0] !== '/' ? 'expected a path starting with /'
      : /[\\\0]|\.\./.test(path) ? 'invalid path characters'
      : /^\/cloud files(?:\/|$)/i.test(path) ? 'Cloud Files are outside the backup'
      : /\.json$/i.test(path) || /^\/records\/[\w-]+\.(?:webm|m4a|ogg|wav|mp3|aac)$/i.test(path) ? '' : 'unsupported file type';
    if (!reason) return path.toLowerCase();
    if (!quiet) throw new Error('Ultima will not restore this file: ' + reason + '. Nothing was imported.');
  }

  U.format = {
    FMT: FMT, importKey: importKey, version: version, isNewer: isNewer, refusal: refusal,
    assertWritable: assertWritable, stamp: stamp, encode: encode, newerIn: newerIn
  };
})();
