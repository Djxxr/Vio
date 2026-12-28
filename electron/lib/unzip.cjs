'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');

const inflateRaw = promisify(zlib.inflateRaw);
const MAX_ENTRY = 256 * 1024 * 1024;

/**
 * Unpack a ZIP (stored / deflated entries, which is what extensions use). Replaces
 * PowerShell's Expand-Archive: that blocked the whole browser for seconds per extension.
 * Entries that point outside `destDir` are refused.
 * @param {string} zipPath
 * @param {string} destDir
 */
async function unzip(zipPath, destDir) {
  const buf = await fs.promises.readFile(zipPath);
  // End of central directory: the last 22 bytes plus an optional comment.
  let end = buf.length - 22;
  const lowest = Math.max(0, end - 0xffff);
  while (end >= lowest && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < lowest || end < 0) throw new Error('Not a zip archive');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error('Unsupported zip archive (zip64)');
  const root = path.resolve(destDir);
  await fs.promises.mkdir(root, { recursive: true });
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('Damaged zip archive');
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const packed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen).replace(/\\/g, '/');
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);

    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Error(`Unsafe path in zip archive: ${name}`);
    }
    if (name.endsWith('/')) {
      await fs.promises.mkdir(target, { recursive: true });
      continue;
    }
    if (flags & 1) throw new Error('Unsupported zip archive (encrypted)');
    if (size > MAX_ENTRY) throw new Error('Unsupported zip archive (file too large)');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + packed);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw, { maxOutputLength: size || 1 });
    else throw new Error(`Unsupported zip archive (method ${method})`);
    if (data.length !== size || zlib.crc32(data) !== crc) throw new Error('Damaged zip archive');
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, data);
  }
}

module.exports = { unzip };
