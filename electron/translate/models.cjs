'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { app, net } = require('electron');
const { baseUrl, models } = require('./models.json');

const dir = () => path.join(app.getPath('userData'), 'translate');
const partsOf = (key) =>
  Object.entries(models[key]).map(([name, x]) => ({
    ...x,
    name,
    file: path.join(dir(), `${x.sha256}.gz`),
  }));
const have = ({ file, size }) => {
  try {
    return fs.statSync(file).size === size;
  } catch {
    return false;
  }
};

/** Pairs that lead from one language to the other, through English when there is no direct one. */
function routeKeys(from, to) {
  if (from === to) return null;
  if (models[`${from}-${to}`]) return [`${from}-${to}`];
  const via = [`${from}-en`, `en-${to}`];
  return via.every((key) => models[key]) ? via : null;
}

const route = (keys) =>
  keys.map((key) => ({
    key,
    files: Object.fromEntries(
      partsOf(key).map(({ name, file, sha256 }) => [name, { file, sha256 }]),
    ),
  }));

const missing = (keys) => keys.flatMap(partsOf).filter((part) => !have(part));
const missingBytes = (keys) => missing(keys).reduce((sum, x) => sum + x.size, 0);

async function fetchPart(part, signal, onBytes) {
  const res = await net.fetch(`${baseUrl}/${part.path}`, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const tmp = `${part.file}.${process.pid}.tmp`;
  const hash = crypto.createHash('sha256');
  const out = fs.openSync(tmp, 'w', 0o600);
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > part.size) break;
      hash.update(chunk);
      fs.writeSync(out, chunk);
      onBytes(chunk.length);
    }
    fs.fsyncSync(out);
    if (size !== part.size || hash.digest('hex') !== part.sha256)
      throw new Error('The file is not the expected one');
    fs.closeSync(out);
    fs.renameSync(tmp, part.file);
  } catch (err) {
    try {
      fs.closeSync(out);
    } catch {}
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

async function download(keys, { signal, onProgress }) {
  const parts = missing(keys);
  const total = parts.reduce((sum, x) => sum + x.size, 0);
  let done = 0;
  fs.mkdirSync(dir(), { recursive: true });
  for (const part of parts) {
    await fetchPart(part, signal, (n) => onProgress({ done: (done += n), total }));
  }
}

/** Files that failed the check when they were read. */
function dropDamaged(keys) {
  for (const { file, sha256 } of keys.flatMap(partsOf)) {
    try {
      const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      if (hash !== sha256) fs.rmSync(file, { force: true });
    } catch {}
  }
}

const list = () =>
  Object.keys(models)
    .filter((key) => partsOf(key).every(have))
    .map((key) => ({ key, bytes: partsOf(key).reduce((sum, x) => sum + x.size, 0) }));

function remove(key) {
  if (!Object.hasOwn(models, key)) return;
  for (const { file } of partsOf(key)) fs.rmSync(file, { force: true });
}

module.exports = { routeKeys, route, missingBytes, download, dropDamaged, list, remove };
