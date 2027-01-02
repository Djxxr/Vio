'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Up to 0.5.2 some files of the profile were called "djxxr-<name>". Each one gets its plain name the first
// time it is asked for, by a rename: there is never a moment with half of a file. While it cannot be renamed,
// Vio goes on using it under the old name.

const OLD_PREFIX = 'djxxr-';

function dataFile(dir, name) {
  const file = path.join(dir, name);
  if (fs.existsSync(file)) return file;
  const old = path.join(dir, OLD_PREFIX + name);
  if (!fs.existsSync(old)) return file;
  try {
    fs.renameSync(old, file);
    return file;
  } catch (err) {
    console.warn('[profile] keeps the old name of', name, err && err.code);
    return old;
  }
}

module.exports = { dataFile };
