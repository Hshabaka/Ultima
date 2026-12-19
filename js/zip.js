/* Ultima zip: the smallest honest zip writer/reader, no dependencies (the CSP forbids CDNs).
   Writer: store method only (no compression), CRC-32 per entry, UTF-8 names, one fixed
   timestamp for the whole archive. Reader: store-method entries only, central directory
   is authoritative, every entry's CRC and size are verified, duplicates and unsafe names
   (absolute, "..", backslash) are refused. Anything else (deflate, zip64, encryption,
   multi-disk) is refused with a plain message instead of being half-read.
   Pure bytes in/out: no DOM, no store, so build/backup.test.mjs tests it directly. */
(function () {
  'use strict';
  var U = window.Ultima;

  var MAX_ENTRIES = 0xffff;  /* maximum classic ZIP entry count */
  var TABLE = null;
  function crc32(bytes) {
    if (!TABLE) {
      TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  var enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });

  function dosTime(date) {
    var d = date instanceof Date && isFinite(date.getTime()) ? date : new Date();
    var y = Math.min(2107, Math.max(1980, d.getFullYear()));
    return {
      time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
    };
  }

  /* entries: [{ name, data: Uint8Array }] -> Uint8Array (the whole .zip file). */
  function write(entries, date) {
    if (!entries || entries.length > MAX_ENTRIES) throw new Error('Too many files for one export zip.');
    var dt = dosTime(date), chunks = [], central = [], offset = 0, seen = {};
    entries.forEach(function (e) {
      var name = enc.encode(String(e.name)), data = e.data;
      if (!name.length || seen[e.name]) throw new Error('Bad or duplicate zip entry name: ' + e.name);
      seen[e.name] = 1;
      if (data.length >= 0xffffffff || offset >= 0xffffffff) throw new Error('Export is too large for one zip file.');
      var crc = crc32(data);
      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);            /* version needed */
      local.setUint16(6, 0x0800, true);        /* UTF-8 names */
      local.setUint16(8, 0, true);             /* store */
      local.setUint16(10, dt.time, true);
      local.setUint16(12, dt.date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      chunks.push(new Uint8Array(local.buffer), name, data);
      var cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, 20, true);              /* version made by */
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true);
      cen.setUint16(12, dt.time, true);
      cen.setUint16(14, dt.date, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, data.length, true);
      cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var cdStart = offset, cdSize = 0;
    central.forEach(function (c) { cdSize += c.length; });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, cdStart, true);
    var all = chunks.concat(central, [new Uint8Array(end.buffer)]);
    var total = 0;
    all.forEach(function (c) { total += c.length; });
    var out = new Uint8Array(total), at = 0;
    all.forEach(function (c) { out.set(c, at); at += c.length; });
    return out;
  }

  function bad(msg) { throw new Error(msg); }

  /* Read header metadata without touching entry contents. */
  function inspect(bytes) {
    if (!bytes || bytes.length < 22) bad('This file is not a zip archive.');
    var v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    /* End of central directory: scan back over the longest possible comment. */
    var eocd = -1, floor = Math.max(0, bytes.length - 22 - 65535);
    for (var i = bytes.length - 22; i >= floor; i--) {
      if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
    }
    if (eocd < 0) bad('This file is not a zip archive (or it is truncated).');
    if (v.getUint16(eocd + 4, true) || v.getUint16(eocd + 6, true)) bad('Multi-part zip archives are not supported.');
    var count = v.getUint16(eocd + 10, true);
    var cdSize = v.getUint32(eocd + 12, true), cdStart = v.getUint32(eocd + 16, true);
    /* 0xffff can mean exactly 65,535 classic entries. Only accept it if the
       classic directory ends at the EOCD and all 65,535 records validate. A
       Zip64 archive has intervening Zip64 records and/or size sentinels. */
    if (cdSize === 0xffffffff || cdStart === 0xffffffff) bad('Zip64 archives are not supported.');
    if (v.getUint16(eocd + 8, true) !== count) bad('This zip archive is corrupt (entry counts do not match).');
    if (cdStart + cdSize !== eocd) bad('This zip archive is corrupt (directory does not line up).');

    var out = [], seen = {}, at = cdStart;
    for (var n = 0; n < count; n++) {
      if (at + 46 > eocd || v.getUint32(at, true) !== 0x02014b50) bad('This zip archive is corrupt (bad directory entry).');
      var flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true);
      var crc = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
      var nameLen = v.getUint16(at + 28, true), extraLen = v.getUint16(at + 30, true), commentLen = v.getUint16(at + 32, true);
      var localAt = v.getUint32(at + 42, true);
      if (at + 46 + nameLen + extraLen + commentLen > eocd) bad('This zip archive is corrupt (directory overruns the file).');
      var name;
      try { name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen)); }
      catch (e) { bad('This zip archive has a file name that is not UTF-8.'); }
      if (!name || name.charAt(0) === '/' || name.indexOf('\\') >= 0 || name.split('/').indexOf('..') >= 0 || name.indexOf('\0') >= 0) {
        bad('This zip archive contains an unsafe file name: ' + name);
      }
      if (seen[name]) bad('This zip archive contains the same file twice: ' + name);
      seen[name] = 1;
      if (flags & 1) bad('Encrypted zip archives are not supported.');
      if (method !== 0) bad('This zip uses compression Ultima cannot read (' + name + '). Export again from Ultima, or re-zip it stored (no compression).');
      if (packed !== size || packed === 0xffffffff) bad('This zip archive is corrupt (size mismatch for ' + name + ').');
      /* The local header must agree with the directory before any bytes are trusted. */
      if (localAt + 30 > cdStart || v.getUint32(localAt, true) !== 0x04034b50) bad('This zip archive is corrupt (bad local header for ' + name + ').');
      var lNameLen = v.getUint16(localAt + 26, true), lExtraLen = v.getUint16(localAt + 28, true);
      var lName;
      try { lName = dec.decode(bytes.subarray(localAt + 30, localAt + 30 + lNameLen)); }
      catch (e) { bad('This zip archive has a file name that is not UTF-8.'); }
      if (lName !== name || v.getUint16(localAt + 8, true) !== 0 || v.getUint32(localAt + 14, true) !== crc) {
        bad('This zip archive is corrupt (headers disagree for ' + name + ').');
      }
      var dataAt = localAt + 30 + lNameLen + lExtraLen;
      if (dataAt + size > cdStart) bad('This zip archive is truncated (' + name + ').');
      out.push({ name: name, start: dataAt, crc: crc, size: size });
      at += 46 + nameLen + extraLen + commentLen;
    }
    if (at !== eocd) bad('This zip archive is corrupt (directory size mismatch).');
    var verified = new Set();
    function data(entry) {
      var view = bytes.subarray(entry.start, entry.start + entry.size);
      if (!verified.has(entry)) {
        if (crc32(view) !== entry.crc) bad('This zip archive is corrupt (checksum mismatch for ' + entry.name + ').');
        verified.add(entry);
      }
      return view;
    }
    return { entries: out, data: data };
  }

  /* Preserve the ordinary reader's copied entries and full checksum validation. */
  function read(bytes) {
    var directory = inspect(bytes);
    return directory.entries.map(function (e) {
      return { name: e.name, data: directory.data(e).slice(), crc: e.crc, size: e.size };
    });
  }

  U.zip = { crc32: crc32, write: write, read: read, inspect: inspect };
})();
