/* Distinct window-side size guards. Counts have different units and purposes:
   never use an upload chunk size as a local storage or preview budget. */
(function () {
  'use strict';
  var U = window.Ultima || (window.Ultima = {});
  var MiB = 1024 * 1024;
  U.fileSizePolicy = Object.freeze({
    textPreviewBytes: MiB,
    attachmentDataUrlChars: 2800000,
    oneDriveSimpleUpdateBytes: 4 * MiB,
    oneDriveChunkBytes: 12 * 327680,  /* OneDrive requires multiples of 320 KiB. */
    dropboxChunkBytes: 4 * MiB,
    autoSnapshotTotalBytes: 512 * MiB,
    importPayloadBytes: 512 * MiB,
    recoveryRawPayloadBytes: 512 * MiB
  });
})();
