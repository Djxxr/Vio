'use strict';

function mayWriteToDisk(wc) {
  try {
    return wc?.session?.isPersistent() === true;
  } catch {
    return false;
  }
}

module.exports = { mayWriteToDisk };
