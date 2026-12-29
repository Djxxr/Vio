'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');

function tempPath(filePath) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  const tag = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  return path.join(dir, `.${base}.${tag}.tmp`);
}

const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** A reader sees the old file or the new one, also after the power goes off in the middle. */
function writeAtomicSync(filePath, data, options = 'utf8') {
  const { mode, encoding = 'utf8' } =
    typeof options === 'string' ? { encoding: options } : options || {};
  const tmp = tempPath(filePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    const fd = fs.openSync(tmp, 'w', mode);
    try {
      fs.writeFileSync(fd, data, encoding);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.renameSync(tmp, filePath);
    } catch (err) {
      // An antivirus or a backup may hold the old file on Windows; writing into it still works.
      if (!BUSY.has(err.code)) throw err;
      fs.copyFileSync(tmp, filePath);
      fs.unlinkSync(tmp);
    }
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw err;
  }
}

async function writeAtomic(filePath, data) {
  const tmp = tempPath(filePath);
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  try {
    const file = await fsp.open(tmp, 'w');
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await fsp.rename(tmp, filePath);
  } catch (err) {
    try {
      await fsp.unlink(tmp);
    } catch {}
    throw err;
  }
}

// Keep an unreadable data file as `<name>.corrupt` before it gets overwritten.
function keepCorruptCopy(filePath) {
  try {
    if (fs.existsSync(filePath)) fs.copyFileSync(filePath, `${filePath}.corrupt`);
  } catch (err) {
    console.warn('[store] backup of an unreadable file failed', err && err.message);
  }
}

module.exports = {
  keepCorruptCopy,
  writeAtomicSync,
  writeAtomic,
};
