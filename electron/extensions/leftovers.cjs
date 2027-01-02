'use strict';

const fs = require('node:fs');
const path = require('node:path');

// What an extension kept stays in these folders after it is removed, and Electron has no call for it.
const KEPT = ['Local Extension Settings', 'Sync Extension Settings', 'Managed Extension Settings'];

/** Deletes what removed extensions left. Only at the start: later Chromium holds the files. */
function wipe(storagePath, ids) {
  const left = [];
  for (const id of ids) {
    if (!/^[a-p]{32}$/.test(id)) continue;
    try {
      for (const folder of KEPT)
        fs.rmSync(path.join(storagePath, folder, id), { recursive: true, force: true });
    } catch {
      left.push(id);
    }
  }
  return left;
}

module.exports = { wipe };
