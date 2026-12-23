/* Workspace task membership and completion. This module never reads, writes or renders.
   Date alerts and per-tag display keep their own narrower rules in their callers. */
(function () {
  'use strict';
  var U = window.Ultima;
  function classify(node, tags, values, withDue) {
    var checkbox = node.cb === 1 || node.cb === 2;
    var capture = !node.parent && node.tab === U.tree.tasksSource.id;
    var taskTag = tags.some(function (tag) { return !!tag.task; });
    var done = node.cb === 2, reminded = false, due = null, plain = null;
    tags.forEach(function (tag) {
      var vals = values && values[tag.id] || {};
      if (!done && U.fields.isDone(tag, vals, node)) done = true;
      if (!withDue && (checkbox || taskTag || reminded)) return;
      (tag.fields || []).forEach(function (f) {
        if (f.type !== 'date') return;
        var value = vals[f.id], day = U.fields.dpart(value);
        if (!day) return;
        var rep = vals[U.fields.repKey(f)] || '', rem = vals[U.fields.remKey(f)] === 'at';
        if (rem || rep) reminded = true;
        if (!withDue) return;
        var date = { eff: U.fields.nextDay(day, rep), time: U.fields.tpart(value), rem: rem, rep: rep,
          tag: tag, tagId: tag.id, fieldId: f.id, value: value, day: day };
        if (rem || rep) { if (!due || date.eff < due.eff) due = date; }
        else if (!plain || date.eff < plain.eff) plain = date;
      });
    });
    return { isTask: checkbox || capture || taskTag || reminded, done: done,
      captureOnly: capture && !node.cb && !taskTag && !reminded, due: due || plain };
  }
  U.taskState = { classify: classify };
})();
