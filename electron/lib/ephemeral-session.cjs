'use strict';

/**
 * May a page's activity (history, …) be written to disk? Only for guests on a persistent
 * session. Private and Tor sessions live in memory (`isPersistent()` is false).
 * Electron's Session has no `partitionName`, so do not test for that.
 * Unknown state counts as private.
 * @param {import('electron').WebContents | null | undefined} wc
 */
function mayWriteToDisk(wc) {
  try {
    return wc?.session?.isPersistent() === true;
  } catch {
    return false;
  }
}

module.exports = { mayWriteToDisk };
