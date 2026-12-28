'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Up to 0.3.3 the profile was in "moja-przegladarka". It moves once, by a rename: all of it or nothing,
// and no copy that could stop halfway. While it cannot move, Vio goes on using it where it is.

const FOLDER = 'vio-browser';
const OLD_FOLDER = 'moja-przegladarka';
/** Chromium keeps this file in every profile that was ever used (its keys to the cookies are here). */
const MARK = 'Local State';

/** Linux and macOS let a folder in use be renamed. The lock is a link named "<computer>-<process>". */
function inUse(dir) {
  let target;
  try {
    target = fs.readlinkSync(path.join(dir, 'SingletonLock'));
  } catch {
    return false;
  }
  const pid = Number(/-(\d+)$/.exec(target)?.[1]);
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** The folder of the profile, moved out of the old place if it was still there. */
function profileFolder(appData) {
  const now = path.join(appData, FOLDER);
  const old = path.join(appData, OLD_FOLDER);
  const has = (dir) => fs.existsSync(path.join(dir, MARK));
  if (has(now) || !has(old)) return now;
  if (inUse(old)) return old;
  try {
    // Only an empty folder may be in the way; one with anything inside makes this throw.
    if (fs.existsSync(now)) fs.rmdirSync(now);
    fs.renameSync(old, now);
    return now;
  } catch (err) {
    console.warn('[profile] stays in the old folder', err && err.code);
    return old;
  }
}

module.exports = { profileFolder, FOLDER, OLD_FOLDER };
